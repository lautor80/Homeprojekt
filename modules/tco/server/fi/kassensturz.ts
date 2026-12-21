import type { Db } from '../verein.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { runden } from '../../../../server/src/zahlen.js';
import { istGeldkonto, kontostand } from './daten.js';

/**
 * Kassensturz in den FI-Belegen: Bargeld eines Geldkontos (Vereinskasse, Konto 1000) zählen und mit dem Buchbestand
 * zum Stichtag vergleichen. Die Zählliste ist dieselbe wie an der Theke (modules/tco/web/kasse/Zaehlliste.tsx),
 * hier mit jeder Münze einzeln. Gespeichert wird ein Protokoll – gebucht wird nichts.
 */

/** Scheine und Münzen der Zählliste (Wert in Euro) – wie ALLE_STUECKE im Web */
export const KASSE_STUECKE = [200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01] as const;

export type KasseStueckelung = Record<string, number>;

/** Summe einer Stückelung; unbekannte Stücke oder ungültige Anzahlen → BusinessError */
export function kasseStueckelungSumme(s: KasseStueckelung): number {
  let summe = 0;
  for (const [k, n] of Object.entries(s)) {
    const w = Number(k);
    if (!KASSE_STUECKE.includes(w as never)) throw new BusinessError(`Unbekannter Schein oder unbekannte Münze: ${k}`);
    if (!Number.isInteger(n) || n < 0) throw new BusinessError('Bitte bei den Scheinen und Münzen nur ganze Anzahlen eingeben.');
    summe += w * n;
  }
  return runden(summe);
}

export interface Kassensturz {
  id: number; konto: string; stichtag: string; soll: number; gezaehlt: number; differenz: number;
  stueckelung: KasseStueckelung | null; bemerkung: string | null; gezaehlt_von: string; zeuge: string | null;
  erfasst_von: string; erfasst_am: string;
  /** Paperless-Dokument des Protokolls (null: noch nicht abgelegt) */
  doc_id: number | null;
  /** 1 = Original, je Korrektur +1; Kommentar und wer/wann der letzten Korrektur */
  fassung: number; korrektur_grund: string | null; korrigiert_von: string | null; korrigiert_am: string | null;
  /** bei der Korrektur schon gebuchte Kassendifferenz (in soll enthalten) */
  gebucht: number;
  /** frühere Fassungen, neueste zuerst */
  fassungen: Fassung[];
}

export interface Fassung {
  fassung: number; soll: number; gezaehlt: number; differenz: number; gebucht: number; stueckelung: KasseStueckelung | null; bemerkung: string | null;
  gezaehlt_von: string; zeuge: string | null; erfasst_von: string; erfasst_am: string; korrektur_grund: string | null;
}

export interface KassensturzEingabe {
  konto: string; stichtag: string; gezaehlt: number; stueckelung?: KasseStueckelung | null;
  bemerkung?: string | null; gezaehlt_von: string; zeuge?: string | null;
}

/** Buchbestand zum Stichtag – nur für Geldkonten */
export async function kassenSoll(db: Db, konto: string, stichtag: string): Promise<number> {
  const [k] = await db`select kennzahl from tco.fikonten where konto = ${konto}`;
  if (!k) throw new BusinessError(`Konto ${konto} gibt es nicht.`);
  if (!istGeldkonto(k.kennzahl)) throw new BusinessError(`Konto ${konto} ist kein Geldkonto – ein Kassensturz ist nur für Kasse und Geldkonten möglich.`);
  return kontostand(db, konto, stichtag);
}

export async function kassensturzSpeichern(tx: Db, d: KassensturzEingabe, heute: string, wer: string): Promise<Kassensturz> {
  if (d.stichtag > heute) throw new BusinessError('Der Stichtag darf nicht in der Zukunft liegen.');
  if (!Number.isFinite(d.gezaehlt) || d.gezaehlt < 0) throw new BusinessError('Bitte das gezählte Bargeld angeben.');
  if (!d.gezaehlt_von.trim()) throw new BusinessError('Bitte angeben, wer gezählt hat.');
  const stueck = d.stueckelung && Object.keys(d.stueckelung).length ? d.stueckelung : null;
  if (stueck && Math.abs(kasseStueckelungSumme(stueck) - d.gezaehlt) >= 0.01) throw new BusinessError('Die Zählliste ergibt eine andere Summe als „Gezählt“.');
  const soll = await kassenSoll(tx, d.konto, d.stichtag);
  const differenz = runden(d.gezaehlt - soll);
  if (Math.abs(differenz) >= 0.01 && !d.bemerkung?.trim()) throw new BusinessError('Bei einer Differenz bitte kurz den Grund eintragen.');
  const [r] = await tx`
    insert into tco.fikassensturz (konto, stichtag, soll, gezaehlt, differenz, stueckelung, bemerkung, gezaehlt_von, zeuge, erfasst_von)
    values (${d.konto}, ${d.stichtag}, ${soll}, ${runden(d.gezaehlt)}, ${differenz}, ${stueck ? tx.json(stueck) : null},
            ${d.bemerkung?.trim() || null}, ${d.gezaehlt_von.trim()}, ${d.zeuge?.trim() || null}, ${wer})
    returning id`;
  return (await kassenstuerze(tx, d.konto, r.id as number))[0];
}

/** Protokolle eines Kontos, neueste zuerst (oder ein einzelnes) */
export async function kassenstuerze(db: Db, konto: string, id?: number): Promise<Kassensturz[]> {
  const rows = await db`
    select id, konto, stichtag::text as stichtag, soll::float8 as soll, gezaehlt::float8 as gezaehlt, differenz::float8 as differenz,
           stueckelung, bemerkung, gezaehlt_von, zeuge, erfasst_von, to_char(erfasst_am, 'YYYY-MM-DD"T"HH24:MI') as erfasst_am, doc_id,
           fassung, korrektur_grund, korrigiert_von, to_char(korrigiert_am, 'YYYY-MM-DD"T"HH24:MI') as korrigiert_am, gebucht::float8 as gebucht
      from tco.fikassensturz
     where konto = ${konto} ${id ? db`and id = ${id}` : db``}
     order by stichtag desc, id desc limit 100`;
  return fassungenAnhaengen(db, rows as unknown as Kassensturz[]);
}

async function fassungenAnhaengen<T extends { id: number }>(db: Db, liste: T[]): Promise<(T & { fassungen: Fassung[] })[]> {
  if (!liste.length) return [];
  const f = await db`
    select kassensturz_id, fassung, soll::float8 as soll, gezaehlt::float8 as gezaehlt, differenz::float8 as differenz, gebucht::float8 as gebucht,
           stueckelung, bemerkung, gezaehlt_von, zeuge, erfasst_von, to_char(erfasst_am, 'YYYY-MM-DD"T"HH24:MI') as erfasst_am, korrektur_grund
      from tco.fikassensturz_fassung where kassensturz_id in ${db(liste.map((k) => k.id))} order by fassung desc`;
  return liste.map((k) => ({ ...k, fassungen: f.filter((x) => Number(x.kassensturz_id) === k.id).map(({ kassensturz_id: _, ...x }) => x as unknown as Fassung) }));
}

/** Kassendifferenz, die schon gebucht ist: Buchungen auf dem Konto, an denen das Protokoll-PDF als Beleg hängt (ohne stornierte) */
export async function differenzGebucht(db: Db, konto: string, docId: number | null): Promise<number> {
  if (!docId) return 0;
  const [r] = await db`
    select coalesce(sum(coalesce(b.soll, 0) - coalesce(b.haben, 0)), 0)::float8 as s from tco.fibuchungen b
     where b.konto = ${konto} and b.storno_zu is null
       and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
       and b.internenr in (select internenr from tco.fipapermap where ltrim(doknr, '0') = ${String(docId)})`;
  return runden(Number(r?.s ?? 0));
}

export interface KorrekturEingabe {
  grund: string; gezaehlt: number; stueckelung?: KasseStueckelung | null; bemerkung?: string | null; gezaehlt_von: string; zeuge?: string | null;
}

/**
 * Korrektur eines gespeicherten Kassensturzes: nur mit Kommentar, nicht in abgeschlossenen Perioden. Die bisherige Fassung bleibt
 * unverändert in fikassensturz_fassung; Soll wird zum selben Stichtag neu gelesen (enthält eine schon gebuchte Kassendifferenz),
 * Differenz = noch zu buchender Rest.
 */
export async function kassensturzKorrigieren(tx: Db, id: number, d: KorrekturEingabe, wer: string, abgeschlossenBis: string | null): Promise<Kassensturz> {
  const alt = await kassensturzLesen(tx, id);
  if (!d.grund.trim()) throw new BusinessError('Bitte kurz begründen, warum der Kassensturz korrigiert wird.');
  if (abgeschlossenBis && alt.stichtag.slice(0, 7) <= abgeschlossenBis) {
    throw new BusinessError(`Der Stichtag ${alt.stichtag.split('-').reverse().join('.')} liegt in einer abgeschlossenen Periode – keine Korrektur mehr möglich.`);
  }
  if (!Number.isFinite(d.gezaehlt) || d.gezaehlt < 0) throw new BusinessError('Bitte das gezählte Bargeld angeben.');
  if (!d.gezaehlt_von.trim()) throw new BusinessError('Bitte angeben, wer gezählt hat.');
  const stueck = d.stueckelung && Object.keys(d.stueckelung).length ? d.stueckelung : null;
  if (stueck && Math.abs(kasseStueckelungSumme(stueck) - d.gezaehlt) >= 0.01) throw new BusinessError('Die Zählliste ergibt eine andere Summe als „Gezählt“.');
  const soll = await kassenSoll(tx, alt.konto, alt.stichtag);
  const gebucht = await differenzGebucht(tx, alt.konto, alt.doc_id);
  const differenz = runden(d.gezaehlt - soll);
  if (Math.abs(differenz) >= 0.01 && !d.bemerkung?.trim()) throw new BusinessError('Bei einer Differenz bitte kurz den Grund eintragen.');
  await tx`
    insert into tco.fikassensturz_fassung (kassensturz_id, fassung, soll, gezaehlt, differenz, gebucht, stueckelung, bemerkung, gezaehlt_von, zeuge, erfasst_von, erfasst_am, korrektur_grund)
    select id, fassung, soll, gezaehlt, differenz, gebucht, stueckelung, bemerkung, gezaehlt_von, zeuge,
           coalesce(korrigiert_von, erfasst_von), coalesce(korrigiert_am, erfasst_am), korrektur_grund
      from tco.fikassensturz where id = ${id}`;
  await tx`
    update tco.fikassensturz set soll = ${soll}, gezaehlt = ${runden(d.gezaehlt)}, differenz = ${differenz}, gebucht = ${gebucht},
           stueckelung = ${stueck ? tx.json(stueck) : null}, bemerkung = ${d.bemerkung?.trim() || null}, gezaehlt_von = ${d.gezaehlt_von.trim()},
           zeuge = ${d.zeuge?.trim() || null}, fassung = fassung + 1, korrektur_grund = ${d.grund.trim()}, korrigiert_von = ${wer}, korrigiert_am = now()
     where id = ${id}`;
  return kassensturzLesen(tx, id);
}

/** ein Protokoll nach Nummer (für PDF und Ablage) */
export async function kassensturzLesen(db: Db, id: number): Promise<Kassensturz> {
  const [k] = await db`select konto from tco.fikassensturz where id = ${id}`;
  if (!k) throw new BusinessError(`Kassensturz ${id} gibt es nicht.`);
  return (await kassenstuerze(db, k.konto as string, id))[0];
}

/**
 * Kassenstürze eines Kontos im Zeitraum (Übersicht FI-Belege, Torsten 21.12.2026: Hinweis in der Tageszeile, dass zu diesem
 * Tag schon gezählt wurde), nach Stichtag und Erfassung aufsteigend – je Tag zählt der zuletzt gespeicherte.
 */
export async function kassenstuerzeZeitraum(db: Db, konto: string, von: string, bis: string): Promise<Kassensturz[]> {
  const rows = await db`
    select id, konto, stichtag::text as stichtag, soll::float8 as soll, gezaehlt::float8 as gezaehlt, differenz::float8 as differenz,
           stueckelung, bemerkung, gezaehlt_von, zeuge, erfasst_von, to_char(erfasst_am, 'YYYY-MM-DD"T"HH24:MI') as erfasst_am, doc_id
      from tco.fikassensturz
     where konto = ${konto} and stichtag between ${von} and ${bis}
     order by stichtag, id`;
  return rows as unknown as Kassensturz[];
}

/** alle Kassenstürze eines Geschäftsjahres (Kassenprüfung), nach Stichtag aufsteigend */
export async function kassenstuerzeJahr(db: Db, jahr: number) {
  const rows = await db`
    select s.id, s.konto, coalesce(k.name, '') as konto_name, s.stichtag::text as stichtag, s.soll::float8 as soll, s.gezaehlt::float8 as gezaehlt,
           s.differenz::float8 as differenz, s.stueckelung, s.bemerkung, s.gezaehlt_von, s.zeuge, s.erfasst_von,
           to_char(s.erfasst_am, 'YYYY-MM-DD"T"HH24:MI') as erfasst_am, s.doc_id, s.fassung, s.korrektur_grund, s.korrigiert_von,
           to_char(s.korrigiert_am, 'YYYY-MM-DD"T"HH24:MI') as korrigiert_am, s.gebucht::float8 as gebucht
      from tco.fikassensturz s left join tco.fikonten k on k.konto = s.konto
     where s.stichtag between ${`${jahr}-01-01`} and ${`${jahr}-12-31`}
     order by s.stichtag, s.id`;
  return fassungenAnhaengen(db, rows as unknown as (Kassensturz & { konto_name: string })[]);
}
