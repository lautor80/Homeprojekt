import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { dat, runden } from '../format.js';
import { zahlungAufteilen } from '../halle/daten.js';
import { TEXT_MAX, umsaetzeBuchen, type Position, type Umsatz } from './buchen.js';
import { offeneVormerkungen } from './vormerkung.js';

/**
 * Online-Zahlungen als einzelne Posten auf dem Verrechnungskonto 1360 (Torsten, 30.12.2026).
 *
 * Jede Zahlung über SumUp oder PayPal steht je Rechnung zweimal auf dem Verrechnungskonto:
 *  - ZAHLUNG (Soll): Verrechnungskonto an Erlöskonto der Rechnung, am Tag der Zahlung,
 *  - AUSZAHLUNG (Haben): Ausgleich, wenn der Anbieter das Geld auf das Bankkonto überweist.
 * Eine Erstattung dreht das um: ERSTATTUNG (Haben) nimmt den Erlös zurück, die Auszahlung gleicht sie im Soll aus.
 * Die Zuordnung steht an der Zeile (fibuchungen.oz_id, oz_art) und kommt aus dem Transaktionscode von SumUp, nie aus dem Betrag.
 * Der Saldo des Verrechnungskontos ist damit die Summe der bezahlten, noch nicht ausgezahlten Online-Zahlungen.
 */
export type OzArt = 'ZAHLUNG' | 'AUSZAHLUNG' | 'ERSTATTUNG';

/** Verrechnungskonto für Online-Zahlungen, solange in den Einstellungen keines steht */
export const KONTO_VERRECHNUNG = '1360';
const HALLENMIETE = '8003';
const REF = /\bTCO-OZ-(\d{6})\b/;
const cent = (b: number) => Math.round(b * 100);
const euro = (b: number) => `${b.toFixed(2).replace('.', ',')} €`;

export async function verrechnungskonto(db: Db, anbieter: string): Promise<string> {
  const [c] = await db`select nullif(trim(konto_sumup), '') as sumup, nullif(trim(konto_paypal), '') as paypal from tco.oz_cfg where id = 1`;
  const k = (anbieter === 'PAYPAL' ? c?.paypal : c?.sumup) as string | null | undefined;
  return k && k !== HALLENMIETE ? k : KONTO_VERRECHNUNG;
}

export interface OzKern {
  id: number; referenz: string; anbieter: string; status: string; ziel: string; bezug: string | null; betrag: number; name: string | null; internenr: string | null;
  bezahlt: string | null; klaerung: string | null; klaerung_art: string | null; geklaert: boolean;
}
const kernAus = (r: Record<string, unknown>): OzKern => ({ ...(r as unknown as OzKern), id: Number(r.id), betrag: Number(r.betrag) });
const KERN = (db: Db) => db`z.id, z.referenz, z.anbieter, z.status, z.ziel, z.bezug, z.betrag::float8 as betrag, z.name, z.internenr,
  (z.bezahlt_am at time zone 'Europe/Berlin')::date::text as bezahlt, z.klaerung, z.klaerung_art, z.geklaert_am is not null as geklaert`;
export async function ozLesen(db: Db, ids: number[]): Promise<Map<number, OzKern>> {
  if (!ids.length) return new Map();
  return new Map((await db`select ${KERN(db)} from tco.oz_zahlungen z where z.id = any(${ids}::bigint[])`).map((r) => [Number(r.id), kernAus(r)]));
}
/** bezahlte SumUp-Zahlungen zu Transaktionscodes */
export async function ozZuCodes(db: Db, codes: string[]): Promise<Map<string, OzKern>> {
  if (!codes.length) return new Map();
  const m = new Map<string, OzKern>();
  for (const r of await db`select z.transaktion, ${KERN(db)} from tco.oz_zahlungen z where z.anbieter = 'SUMUP' and z.status = 'BEZAHLT' and z.transaktion = any(${codes}::text[]) order by z.id`) {
    if (!m.has(r.transaktion as string)) m.set(r.transaktion as string, kernAus(r));
  }
  return m;
}

export interface Posten { konto: string; betrag: number; rgnr: string | null; /** Buchung inzwischen storniert */ storniert: boolean }

/**
 * Einbuchungen einer Zahlung auf dem Verrechnungskonto, je Rechnung ein Posten. Ältere Buchungen mit mehreren Rechnungen (Vorkasse
 * mit angemahnten Rechnungen) haben nur eine Sollzeile – sie wird nach den Erlöszeilen auf die Rechnungen aufgeteilt.
 */
export async function einbuchungen(db: Db, ozId: number): Promise<Posten[]> {
  const rows = await db`
    select b.internenr, b.konto, b.posnr, b.soll::float8 as soll, nullif(trim(b.rgnr_txt), '') as rgnr,
           exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr) as storniert
      from tco.fibuchungen b where b.oz_id = ${ozId} and b.oz_art = 'ZAHLUNG' and b.storno_zu is null order by b.internenr, b.konto, b.posnr`;
  const out: Posten[] = [];
  for (const r of rows) {
    const p: Posten = { konto: r.konto as string, betrag: Number(r.soll), rgnr: (r.rgnr as string | null) ?? null, storniert: r.storniert as boolean };
    const teile = p.rgnr ? [] : await db`
      select nullif(trim(rgnr_txt), '') as rgnr, sum(haben - soll)::float8 as betrag from tco.fibuchungen
       where internenr = ${r.internenr} and not (konto = ${r.konto} and posnr = ${r.posnr}) group by 1 order by 1`;
    if (teile.some((t) => t.rgnr) && teile.every((t) => cent(Number(t.betrag)) > 0) && cent(teile.reduce((s, t) => s + Number(t.betrag), 0)) === cent(p.betrag)) {
      for (const t of teile) out.push({ ...p, betrag: runden(Number(t.betrag)), rgnr: (t.rgnr as string | null) ?? null });
    } else out.push(p);
  }
  return out;
}

const kurz = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX);
const postenText = (z: OzKern, rgnr: string | null, erstattung: boolean) =>
  kurz(`${z.referenz} ${erstattung ? 'Erstattung ' : ''}${rgnr ? `Rechnung ${rgnr}` : `Online ${z.anbieter === 'PAYPAL' ? 'PayPal' : 'SumUp'}`} ${z.name ?? ''}`);

/**
 * Zeilen, die eine Zahlung (oder ihre volle Erstattung) auf dem Verrechnungskonto ausgleichen: je Einbuchung eine, mit deren Konto und
 * Rechnung. Ist noch nichts eingebucht, kommen Konto und Rechnungen aus der Vormerkung bzw. der Zahlung selbst (Vorschlag im Bankimport).
 */
export async function ausgleichsPosten(db: Db, z: OzKern, betrag: number, erstattung = false): Promise<Position[]> {
  const alle = await einbuchungen(db, z.id);
  const aktiv = alle.filter((p) => !p.storniert);
  const passt = (l: { betrag: number }[]) => l.length > 0 && cent(l.reduce((s, p) => s + p.betrag, 0)) === cent(betrag);
  let posten: Omit<Posten, 'storniert'>[] | null = [aktiv, alle].find(passt) ?? null;
  const konto = alle[0]?.konto ?? await verrechnungskonto(db, z.anbieter);
  if (!posten && !alle.length) {
    const je = new Map<string | null, number>();
    for (const v of await offeneVormerkungen(db, z.id)) je.set(v.rgnr ?? null, runden((je.get(v.rgnr ?? null) ?? 0) + v.betrag));
    const vor = [...je].map(([rgnr, b]) => ({ konto, betrag: b, rgnr }));
    posten = passt(vor) ? vor : null;
  }
  if (!posten) {
    const nrn = [...new Set(alle.map((p) => p.rgnr))];
    posten = [{ konto, betrag, rgnr: nrn.length === 1 ? nrn[0] : !alle.length && z.ziel === 'RECHNUNG' ? z.bezug : null }];
  }
  return posten.map((p) => ({ gkonto: p.konto, betrag: runden(p.betrag), text: postenText(z, p.rgnr, erstattung), rgnr: p.rgnr, oz: z.id }));
}

/** FI-Beleg, der die Zahlung schon ausgeglichen hat (nicht storniert) */
async function ausgeglichenDurch(db: Db, ozId: number): Promise<string | null> {
  const [r] = await db`select b.internenr from tco.fibuchungen b where b.oz_id = ${ozId} and b.oz_art = 'AUSZAHLUNG' and b.haben > 0 and b.storno_zu is null
                        and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr) order by b.internenr limit 1`;
  return (r?.internenr as string | undefined) ?? null;
}

/** Buchungsdatum einer nachgeholten Zahlung: ihr eigener Tag – liegt er in einer abgeschlossenen Periode, das Ersatzdatum mit Notiz */
export async function nachbuchungsDatum(db: Db, bezahlt: string | null, ersatz: string): Promise<{ datum: string; notiz: string | null }> {
  if (!bezahlt || bezahlt === ersatz) return { datum: ersatz, notiz: null };
  const [zu] = await db`select 1 from tco.fiperioden where jahr = ${Number(bezahlt.slice(0, 4))} and monat = ${Number(bezahlt.slice(5, 7))}`;
  return zu ? { datum: ersatz, notiz: `Bezahlt am ${dat(bezahlt)}. Diese Periode ist abgeschlossen, deshalb am ${dat(ersatz)} nachgebucht.` }
    : { datum: bezahlt, notiz: null };
}

/** Umsätze einer Zahlung: je Rechnung eine Buchung Verrechnungskonto an Erlös (Positionen ohne Rechnung zusammen in einer) */
export function zahlungsUmsaetze(z: { id: number; referenz: string }, konto: string, datum: string, text: string, positionen: Position[], notiz: string | null): Umsatz[] {
  const je = new Map<string, Position[]>();
  for (const p of positionen) je.set(p.rgnr ?? '', [...(je.get(p.rgnr ?? '') ?? []), p]);
  const mitRef = (t: string) => kurz(t.startsWith(z.referenz) ? t : `${z.referenz} ${t}`);
  return [...je.values()].map((l) => ({
    konto, datum, text: mitRef(text), betrag: runden(l.reduce((s, p) => s + p.betrag, 0)), notiz, oz: { id: z.id, art: 'ZAHLUNG' as const },
    positionen: l.map((p) => ({ ...p, text: mitRef(p.text || text) })),
  }));
}

/** Vorgemerkte Zahlung (frühere Einstellung „erst mit der Auszahlung“) einbuchen; liefert die FI-Belege */
export async function vormerkungBuchen(tx: Db, z: OzKern, ersatz: string, benutzer: string): Promise<string[]> {
  const v = await offeneVormerkungen(tx, z.id);
  if (!v.length) return [];
  const d = await nachbuchungsDatum(tx, z.bezahlt, ersatz);
  const g = await umsaetzeBuchen(tx, zahlungsUmsaetze(z, await verrechnungskonto(tx, z.anbieter), d.datum, v[0].text,
    v.map((p) => ({ gkonto: p.gkonto, betrag: p.betrag, text: p.text, rgnr: p.rgnr ?? null })), d.notiz), benutzer);
  const nrn = g.map((x) => x.internenr);
  await tx`update tco.oz_vormerkung set internenr = ${nrn[0]} where oz_id = ${z.id} and internenr is null`;
  // die Rechnung hängt der Job „Online-Zahlungen prüfen“ als Beleg an, falls sie noch nicht in Paperless liegt
  await tx`update tco.oz_zahlungen set internenr = ${nrn[0]}, daten = daten || '{"beleg_offen": true}',
             ergebnis = replace(ergebnis, ' – Verbuchung mit der SumUp-Auszahlung', '') where id = ${z.id}`;
  return nrn;
}

/** Bezahlte Zahlung ohne Einbuchung nachholen; null = geht nicht (Klärungsfall), dann mit Grund */
async function nachbuchen(tx: Db, z: OzKern, ersatz: string, benutzer: string): Promise<{ belege: string[]; grund: string | null }> {
  try {
    return await tx.savepoint(async (sp) => {
      const t = sp as unknown as Db;
      const v = await vormerkungBuchen(t, z, ersatz, benutzer);
      if (v.length) return { belege: v, grund: null };
      if (z.klaerung_art === 'BUCHUNG' && !z.geklaert && !z.internenr) {
        const { zahlungNachbuchen } = await import('../zahlung/logik.js');
        return { belege: await zahlungNachbuchen(t, z.id, ersatz), grund: null };
      }
      return { belege: [], grund: z.klaerung };
    }) as { belege: string[]; grund: string | null };
  } catch (e) {
    if (!(e instanceof BusinessError)) throw e;
    return { belege: [], grund: e.message };
  }
}

/**
 * Erlös einer erstatteten Zahlung zurücknehmen (Erlös an Verrechnungskonto) – bei einer Teilerstattung anteilig. Nicht, wenn die
 * Zahlung nie verbucht oder ihre Buchung schon storniert ist (dann steht kein Erlös mehr da) oder die Rücknahme schon gebucht ist.
 */
async function erloesZuruecknehmen(tx: Db, z: OzKern, betrag: number, datum: string, benutzer: string): Promise<string | null> {
  const [offen] = await tx`
    select coalesce(sum(case b.oz_art when 'ERSTATTUNG' then b.haben else -b.soll end), 0)::float8 as s from tco.fibuchungen b
     where b.oz_id = ${z.id} and b.oz_art in ('ERSTATTUNG', 'AUSZAHLUNG') and b.storno_zu is null and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)`;
  if (cent(Number(offen.s)) >= cent(betrag)) return null;
  const erloese = (await tx`
    select e.konto, sum(e.haben - e.soll)::float8 as betrag from tco.fibuchungen b
      join tco.fibuchungen e on e.internenr = b.internenr and not (e.konto = b.konto and e.posnr = b.posnr)
     where b.oz_id = ${z.id} and b.oz_art = 'ZAHLUNG' and b.storno_zu is null and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
     group by e.konto order by e.konto`).map((e) => ({ konto: e.konto as string, betrag: Number(e.betrag) })).filter((e) => cent(e.betrag));
  if (!erloese.length) return null;
  const posten = (await ausgleichsPosten(tx, z, betrag, true));
  const rgnr = posten.length === 1 ? posten[0].rgnr ?? null : null;
  const text = postenText(z, rgnr, true);
  const [g] = await umsaetzeBuchen(tx, [{
    konto: posten[0].gkonto, datum, text, betrag: -betrag, oz: { id: z.id, art: 'ERSTATTUNG', rgnr }, notiz: 'Erstattung laut SumUp-Auszahlung: Erlös zurückgenommen. Die Rechnung bleibt bezahlt.',
    positionen: zahlungAufteilen(betrag, erloese).map((t) => ({ gkonto: t.konto, betrag: -t.betrag, text, rgnr: null })),
  }], benutzer);
  return g.internenr;
}

/**
 * Bankgutschrift mit Online-Zahlungen vor dem Buchen vorbereiten: Jede enthaltene Zahlung wird auf dem Verrechnungskonto einzeln
 * ausgeglichen, je Rechnung eine Zeile. Fehlt ihre Einbuchung, wird sie zuerst nachgeholt. Erkannt werden die Positionen am Verweis des
 * Vorschlags (`oz`) oder an der Referenz TCO-OZ-… im Positionstext (angefangene Kontierung, von Hand erfasste Auszahlung).
 * Ersetzt u.positionen und liefert Hinweise für den Bucher.
 */
export async function auszahlungVorbereiten(tx: Db, u: Umsatz, benutzer: string): Promise<string[]> {
  if (u.oz || u.laufid || u.rueck) return [];
  const wahl = u.positionen.map((p) => ({ p, id: p.oz ?? (Number(REF.exec(p.text ?? '')?.[1] ?? 0) || null), vermutet: p.oz == null }));
  const ids = [...new Set(wahl.map((w) => w.id).filter((x): x is number => x != null))];
  if (!ids.length) return [];
  await tx`select 1 from tco.oz_zahlungen where id = any(${ids}::bigint[]) order by id for update`;
  const oz = await ozLesen(tx, ids);
  const sumup = u.betrag > 0 && istSumupGutschrift(u);
  const je = new Map<number, { ein: number; aus: number }>();
  for (const w of wahl) {
    if (w.id == null) continue;
    const z = oz.get(w.id);
    if (w.vermutet && !(z && ((sumup && z.anbieter === 'SUMUP') || w.p.gkonto === await verrechnungskonto(tx, z.anbieter)))) { w.id = null; continue; }
    if (!z) throw new BusinessError(`Online-Zahlung ${w.id} gibt es nicht. Bitte lade die Umsätze neu.`);
    const s = je.get(z.id) ?? { ein: 0, aus: 0 };
    if (w.p.betrag > 0) s.ein = runden(s.ein + w.p.betrag); else s.aus = runden(s.aus - w.p.betrag);
    je.set(z.id, s);
  }
  const hinweise: string[] = [];
  const neu = new Map<number, Position[]>();
  for (const [id, s] of je) {
    const z = oz.get(id)!;
    if (z.status !== 'BEZAHLT') throw new BusinessError(`${z.referenz} ist nicht bezahlt und kann nicht ausgeglichen werden.`);
    const zeilen: Position[] = [];
    if (s.ein) {
      const schon = await ausgeglichenDurch(tx, id);
      if (schon) throw new BusinessError(`${z.referenz} ist schon mit Beleg ${schon} ausgeglichen. Es wurde nichts gebucht.`);
      if (cent(s.ein) !== cent(z.betrag)) {
        throw new BusinessError(`${z.referenz}: Bezahlt wurden ${euro(z.betrag)}, ausgeglichen würden ${euro(s.ein)}. Bitte prüfe die übrigen Beträge (Gebühr, Theke), es wurde nichts gebucht.`);
      }
      if (!(await einbuchungen(tx, id)).length) {
        const n = await nachbuchen(tx, z, u.datum, benutzer);
        hinweise.push(n.belege.length ? `${z.referenz} fehlte auf dem Verrechnungskonto und wurde nachgebucht (Beleg ${n.belege.join(', ')}).`
          : `${z.referenz} ist noch nicht als Erlös gebucht${n.grund ? ` (${n.grund})` : ''}. Der Posten bleibt auf dem Verrechnungskonto offen, bitte kläre ihn unter „Onlinezahlungen“.`);
      }
      zeilen.push(...await ausgleichsPosten(tx, z, s.ein));
    }
    if (s.aus) {
      if (cent(s.aus) > cent(z.betrag)) throw new BusinessError(`${z.referenz}: Die Erstattung (${euro(s.aus)}) ist höher als die Zahlung (${euro(z.betrag)}).`);
      await erloesZuruecknehmen(tx, z, s.aus, u.datum, benutzer);
      zeilen.push(...(await ausgleichsPosten(tx, z, s.aus, true)).map((p) => ({ ...p, betrag: -p.betrag })));
    }
    neu.set(id, zeilen);
  }
  // an der Stelle der ersten Position einer Zahlung stehen jetzt ihre Ausgleichszeilen
  u.positionen = wahl.flatMap((w) => {
    if (w.id == null) return [{ ...w.p, oz: null }];
    const z = neu.get(w.id) ?? [];
    neu.delete(w.id);
    return z;
  });
  return hinweise;
}

export const istSumupGutschrift = (u: Pick<Umsatz, 'text' | 'positionen'>) => /sumup/i.test(u.text) || u.positionen.some((p) => /^SumUp /.test(p.text ?? ''));

/** Bezahlte Zahlungen eines Anbieters bis zu einem Tag, deren Geld noch nicht ausgezahlt ist (offene Posten und noch nicht eingebuchte) */
export async function offenePosten(db: Db, anbieter: string, bis: string): Promise<OzKern[]> {
  return (await db`
    select ${KERN(db)} from tco.oz_zahlungen z
     where z.anbieter = ${anbieter} and z.status = 'BEZAHLT' and (z.bezahlt_am at time zone 'Europe/Berlin')::date <= ${bis}
       and (exists (select 1 from tco.fibuchungen b where b.oz_id = z.id and b.oz_art = 'ZAHLUNG' and b.storno_zu is null and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr))
            or exists (select 1 from tco.oz_vormerkung v where v.oz_id = z.id and v.internenr is null))
       and not exists (select 1 from tco.fibuchungen b where b.oz_id = z.id and b.oz_art = 'AUSZAHLUNG' and b.haben > 0 and b.storno_zu is null and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr))
     order by z.bezahlt_am, z.id`).map(kernAus);
}

/** Stand eines Postens auf dem Verrechnungskonto für die Anzeige */
export interface OnlineStand {
  id: number; referenz: string; anbieter: string; art: OzArt;
  /** noch nicht ausgeglichen */ offen: boolean;
  /** FI-Belege der Gegenseite (Auszahlung bzw. Einbuchung) */ gegen: string[];
}

/** Ausgleich je Zeile: Zahlung und Auszahlung, Erstattung und ihr Abzug stehen sich gegenüber; stornierte Buchungen zählen nicht */
export async function onlineStand(db: Db, ozIds: number[]): Promise<Map<string, OnlineStand>> {
  const ids = [...new Set(ozIds)];
  const out = new Map<string, OnlineStand>();
  if (!ids.length) return out;
  const rows = await db`
    select b.internenr, b.konto, b.posnr, b.oz_id, b.oz_art, b.soll::float8 as soll, b.haben::float8 as haben, z.referenz, z.anbieter,
           exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr) as storniert
      from tco.fibuchungen b join tco.oz_zahlungen z on z.id = b.oz_id
     where b.oz_id = any(${ids}::bigint[]) and b.storno_zu is null order by b.internenr`;
  for (const id of ids) {
    const alle = rows.filter((r) => Number(r.oz_id) === id);
    const seite = (r: (typeof rows)[number]) => (r.oz_art === 'ZAHLUNG' || (r.oz_art === 'AUSZAHLUNG' && Number(r.haben) > 0) ? 'zahlung' : 'erstattung');
    const netto = (l: typeof alle) => cent(l.reduce((s, r) => s + Number(r.soll) - Number(r.haben), 0));
    const aktiv = alle.filter((r) => !r.storniert);
    for (const r of alle) {
      const gegenueber = aktiv.filter((x) => seite(x) === seite(r));
      const rest = !!netto(aktiv) && !!netto(gegenueber);
      out.set(`${r.internenr}|${r.konto}|${r.posnr}`, {
        id, referenz: r.referenz as string, anbieter: r.anbieter as string, art: r.oz_art as OzArt, offen: !r.storniert && rest,
        gegen: r.storniert ? [] : [...new Set((rest ? [] : gegenueber).filter((x) => (Number(x.soll) > 0) !== (Number(r.soll) > 0)).map((x) => x.internenr as string))],
      });
    }
  }
  return out;
}

export interface OffeneOnline { anzahl: number; summe: number; seit: string | null }
/** offene Online-Zahlungen eines Kontos insgesamt, unabhängig vom gewählten Zeitraum; null = auf dem Konto gibt es keine Online-Posten */
export async function onlineOffen(db: Db, konto: string): Promise<OffeneOnline | null> {
  const [da] = await db`select 1 from tco.fibuchungen where konto = ${konto} and oz_id is not null limit 1`;
  if (!da) return null;
  const rows = await db`
    select b.oz_id, sum(b.soll - b.haben)::float8 as s, min(b.datum)::text as seit from tco.fibuchungen b
     where b.konto = ${konto} and b.oz_id is not null and b.storno_zu is null and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
     group by b.oz_id having sum(b.soll - b.haben) <> 0`;
  return { anzahl: rows.length, summe: runden(rows.reduce((s, r) => s + Number(r.s), 0)), seit: rows.length ? rows.map((r) => r.seit as string).sort()[0] : null };
}

