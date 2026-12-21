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
           stueckelung, bemerkung, gezaehlt_von, zeuge, erfasst_von, to_char(erfasst_am, 'YYYY-MM-DD"T"HH24:MI') as erfasst_am, doc_id
      from tco.fikassensturz
     where konto = ${konto} ${id ? db`and id = ${id}` : db``}
     order by stichtag desc, id desc limit 100`;
  return rows as unknown as Kassensturz[];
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
export async function kassenstuerzeJahr(db: Db, jahr: number): Promise<(Kassensturz & { konto_name: string })[]> {
  const rows = await db`
    select s.id, s.konto, coalesce(k.name, '') as konto_name, s.stichtag::text as stichtag, s.soll::float8 as soll, s.gezaehlt::float8 as gezaehlt,
           s.differenz::float8 as differenz, s.stueckelung, s.bemerkung, s.gezaehlt_von, s.zeuge, s.erfasst_von,
           to_char(s.erfasst_am, 'YYYY-MM-DD"T"HH24:MI') as erfasst_am, s.doc_id
      from tco.fikassensturz s left join tco.fikonten k on k.konto = s.konto
     where s.stichtag between ${`${jahr}-01-01`} and ${`${jahr}-12-31`}
     order by s.stichtag, s.id`;
  return rows as unknown as (Kassensturz & { konto_name: string })[];
}
