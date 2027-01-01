/**
 * Offene Rechnungen zum Stichtag (#28) – Forderungen aus dem Portal, die noch nicht bezahlt sind und deshalb (noch) nicht auf
 * den Geldkonten stehen:
 *   Halle      gestellte Hallenrechnungen (gedruckt, versendet, teilbezahlt; bezahlt erst nach dem Stichtag), Betrag abzüglich
 *              Teilzahlungen; „In Bearbeitung“ (noch nicht gestellt) und „Forderung ausgefallen“ zählen nicht
 *   Verzehr    gestellte Verzehrabrechnungen und offene Gastbelege, ohne die per Lastschrift in einem Beitragslauf eingezogenen
 *              (die stecken im Lauf)
 *   Beiträge   Sollstellungsläufe (Lastschrift), die noch nicht in FI verbucht sind bzw. erst nach dem Stichtag
 * Eine Rechnung in einem Hallen-Lastschriftlauf zählt einmal bei der Halle, nicht noch einmal mit dem Lauf.
 * Fälligkeit (dieselbe Regel wie im Mahnwesen): Halle = Versand bzw. Druck + Zahlungsziel, per Lastschrift der Einzugstag;
 * Verzehr = eigene Fälligkeit, Gastbelege sofort; Beiträge = Fälligkeit des Laufs. „fällig“ heißt fällig bis zum Stichtag,
 * „später“ ist gestellt, aber noch nicht fällig.
 * Die Clubhaus-Forderung (Pächter, `tco.forderungen`) bleibt eigene Position der Liquidität.
 * Es wird nur gelesen.
 */
import type { Db } from './verein.js';
import { runden } from './format.js';
import { abgaenge } from './zahlungslauf/rechnung-stand.js';
import { faelligkeit } from './mahnung/logik.js';

export interface OffeneRechnungen { halle: number; verzehr: number; beitraege: number; summe: number; anzahl: number;
  /** Anteil von summe, der bis zum Stichtag fällig ist, und der Rest (gestellt, noch nicht fällig) mit seinen Terminen */
  faellig: number; spaeter: number; termine: { faellig: string; betrag: number }[];
}
/** Monat nach heute; offen = bis zu seinem Ende fällig (aufgelaufen, heutiger Zahlungsstand) */
export interface AusblickMonat { jahr: number; monat: number; offen: number; /** bis dahin fällige eigene Zahlungen: Merkposten und Überweisungen aus „Offene Rechnungen“ */ abgang: number }
interface Posten {
  quelle: 'halle' | 'verzehr' | 'beitraege'; faellig: string | null; ab: string | null; bis: string | null; betrag: number; offenJetzt: boolean;
}

/** alle Posten mit Ausstellungs- und Zahldatum einmal lesen – je Stichtag wird dann nur gefiltert */
async function postenLesen(db: Db): Promise<Posten[]> {
  const [c] = await db`select coalesce((select zahlungsziel_tage from tco.mahn_cfg where id = 1), (select zahlungsziel_tage from tco.verein where id = 1), 14)::int as ziel`;
  const halle = await db`
    select coalesce(k.gedruckt, k.versendet, k.angelegt_am)::text as ab, k.bezahlt::text as bis, k.status,
           coalesce(k.versendet, k.gedruckt, k.angelegt_am)::text as datum,
           coalesce(l.faellig, case when k.zahlart = 'LASTSCHRIFT' then k.einzug_ab end)::text as einzug,
           (k.betrag - coalesce((select sum(z.betrag) from tco.rgtz z where z.rgnr_txt = k.rgnr_txt), 0))::float8 as rest,
           k.betrag::float8 as betrag
      from tco.rgkopf k left join tco.soll_kopf l on l.laufid = k.laufid and l.typ = 'HALLE' and l.status <> 'S'
     where k.status in ('2', '3', '4', '5')`;
  const vz = await db`
    select datum::text as ab, bezahlt_am::text as bis, coalesce(faellig, case when art = 'GAST' then datum end)::text as faellig, status, betrag::float8 as betrag
      from tco.vz_belege
     where laufid is null and (status = 'GESTELLT' or (status = 'OFFEN' and art = 'GAST') or (status = 'BEZAHLT' and bezahlt_am is not null))`;
  const soll = await db`
    select coalesce(erdat, faellig)::text as ab, fi_datum::text as bis, coalesce(faellig, erdat)::text as faellig, status, coalesce(summe, 0)::float8 as betrag
      from tco.soll_kopf where status in ('E', 'Z', 'V') and typ <> 'HALLE'`;
  const am = (datum: string | null, eigen: string | null) => (datum || eigen ? faelligkeit(datum ?? '', eigen, c.ziel) : null);
  return [
    // bezahlte Rechnung: bis zum Zahltag offen (voller Betrag); offene/teilbezahlte: Rest
    ...halle.map((r) => ({ quelle: 'halle' as const, faellig: am(r.datum, r.einzug), ab: r.ab, bis: r.status === '4' ? r.bis : null, betrag: r.status === '4' ? r.betrag : Math.max(0, r.rest), offenJetzt: r.status !== '4' })),
    ...vz.map((r) => ({ quelle: 'verzehr' as const, faellig: am(r.ab, r.faellig), ab: r.ab, bis: r.status === 'BEZAHLT' ? r.bis : null, betrag: r.betrag, offenJetzt: r.status !== 'BEZAHLT' })),
    ...soll.map((r) => ({ quelle: 'beitraege' as const, faellig: r.faellig, ab: r.ab, bis: r.status === 'V' ? r.bis : null, betrag: r.betrag, offenJetzt: r.status !== 'V' })),
  ].filter((p) => p.betrag > 0 && (p.offenJetzt || !!p.bis));
}

/** offen zum Stichtag; fällig zählt bis `faelligBis` (Vorgabe: Stichtag) – ohne Datum gilt als fällig */
function summieren(posten: Posten[], stichtag: string, faelligBis = stichtag): OffeneRechnungen {
  const o: OffeneRechnungen = { halle: 0, verzehr: 0, beitraege: 0, summe: 0, anzahl: 0, faellig: 0, spaeter: 0, termine: [] };
  const termine = new Map<string, number>();
  for (const p of posten) {
    if (p.ab && p.ab > stichtag) continue;                 // erst nach dem Stichtag gestellt
    if (p.bis && p.bis <= stichtag) continue;              // bis zum Stichtag bezahlt
    o[p.quelle] += p.betrag;
    o.anzahl++;
    if (p.faellig && p.faellig > faelligBis) termine.set(p.faellig, (termine.get(p.faellig) ?? 0) + p.betrag);
  }
  o.halle = runden(o.halle); o.verzehr = runden(o.verzehr); o.beitraege = runden(o.beitraege);
  o.summe = runden(o.halle + o.verzehr + o.beitraege);
  o.termine = [...termine].sort(([a], [b]) => a.localeCompare(b)).map(([faellig, betrag]) => ({ faellig, betrag: runden(betrag) }));
  o.spaeter = runden(o.termine.reduce((s, t) => s + t.betrag, 0));
  o.faellig = runden(o.summe - o.spaeter);
  return o;
}

/** offene Rechnungen zu einem Stichtag (JJJJ-MM-TT) */
export async function offeneRechnungen(db: Db, stichtag: string): Promise<OffeneRechnungen> {
  return summieren(await postenLesen(db), stichtag);
}

/** so viele Monate nach heute zeigt der Ausblick mindestens (Torsten, 31.12.2026) */
const AUSBLICK_MONATE = 2;

/** letzter Kalendertag des Monats */
const letzterTag = (jahr: number, monat: number) => new Date(Date.UTC(jahr, monat, 0)).toISOString().slice(0, 10);

/** Monatsende als Stichtag, für den laufenden Monat heute */
export function monatsende(jahr: number, monat: number, heute: string): string {
  const e = letzterTag(jahr, monat);
  return e > heute && heute.slice(0, 7) === e.slice(0, 7) ? heute : e;
}

/**
 * Für den Monatsverlauf – eine Abfrage für alle Monate: `faellig` liefert je Monat die bis Monatsende fälligen, nicht bezahlten
 * Rechnungen (künftige Monate 0), `ausblick` immer die nächsten zwei Monate (länger bis zur letzten Fälligkeit), wenn das laufende Jahr dabei ist.
 */
export async function faelligeJeMonat(db: Db, jahre: number[], heute: string): Promise<{ faellig: (jahr: number, monat: number) => number; ausblick: AusblickMonat[] }> {
  const posten = await postenLesen(db);
  const faellig = (jahr: number, monat: number) =>
    (`${jahr}-${String(monat).padStart(2, '0')}` > heute.slice(0, 7) ? 0 : summieren(posten, monatsende(jahr, monat, heute), letzterTag(jahr, monat)).faellig);
  const ausblick: AusblickMonat[] = [];
  let jahr = Number(heute.slice(0, 4)), monat = Number(heute.slice(5, 7));
  if (!jahre.includes(jahr)) return { faellig, ausblick };
  const ab = await abgaenge(db);
  const letzte = [summieren(posten, heute).termine.at(-1)?.faellig ?? '', ...ab.map((x) => x.termin)].sort().at(-1)!;
  while (ausblick.length < 12 && (ausblick.length < AUSBLICK_MONATE || letzterTag(jahr, monat) < letzte)) {
    if (++monat > 12) { monat = 1; jahr++; }
    ausblick.push({ jahr, monat, offen: summieren(posten, heute, letzterTag(jahr, monat)).faellig,
      abgang: runden(ab.filter((x) => x.termin <= letzterTag(jahr, monat)).reduce((s, x) => s + x.betrag, 0)) });
  }
  return { faellig, ausblick };
}
