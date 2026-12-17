import { ibanGueltig, normalisieren } from '../../../../server/src/lib/sepa.js';
import type { Db } from '../verein.js';
import { runden } from '../format.js';

/**
 * Bankimport: Zahler über die IBAN erkennen (Issue #813).
 *
 * Die IBAN des Zahlungsbeteiligten aus der Bankdatei wird mit den Bankverbindungen der Personen verglichen – Mitgliederstamm
 * (`tco.mitglieder.iban1`) und Zahlungsart der Hallennutzer (`tco.halle_zahlart.iban`). Ein Zahler zahlt auch für die
 * Personen, deren abweichender Zahler er ist (`adrnrkih`). Für diese Personen werden die offenen Hallenrechnungen
 * vorgeschlagen; offene Verzehrabrechnungen werden nur genannt.
 */

export interface Zahler { adrnr: string; name: string; fuer: string[] }
export interface OffenerPosten { art: 'halle' | 'verzehr'; nr: string; kunde: string; offen: number }

/** IBAN aus der Bankdatei: normalisiert, nur gültige (sonst null) */
export function zahlerIban(s: string | null | undefined): string | null {
  const i = normalisieren(s);
  return i && ibanGueltig(i) ? i : null;
}

/**
 * Welche offenen Posten passen zum Betrag? Genau ein Posten mit gleichem Betrag, sonst die kleinste Kombination mehrerer
 * Posten, deren Summe den Betrag ergibt (höchstens 12 Posten werden kombiniert). Bei mehreren gleich großen Kombinationen
 * gilt die mit den ältesten Rechnungen (Nummern aufsteigend). Kein Treffer: leere Liste.
 */
export function postenZumBetrag<P extends { nr: string; offen: number }>(posten: P[], betrag: number): P[] {
  const ziel = runden(betrag);
  if (ziel <= 0) return [];
  const p = posten.filter((x) => x.offen > 0).sort((a, b) => a.nr.localeCompare(b.nr));
  const genau = p.filter((x) => runden(x.offen) === ziel);
  if (genau.length) return [genau[0]];
  const n = Math.min(p.length, 12);
  let best: P[] | null = null;
  for (let m = 1; m < 1 << n; m++) {
    const wahl = p.slice(0, n).filter((_, i) => m & (1 << i));
    if (wahl.length < 2 || (best && wahl.length > best.length)) continue;
    if (runden(wahl.reduce((s, x) => s + x.offen, 0)) !== ziel) continue;
    if (!best || wahl.length < best.length) best = wahl;
  }
  return best ?? [];
}

/** Hinweistext zum erkannten Zahler mit seinen offenen Posten */
export function zahlerText(z: Zahler, posten: OffenerPosten[]): string {
  const eur = (b: number) => `${b.toFixed(2).replace('.', ',')} €`;
  const liste = posten.slice(0, 5).map((p) => `${p.art === 'halle' ? 'Hallenrechnung' : 'Verzehr'} ${p.nr} (${eur(p.offen)})`);
  return `Zahler über IBAN erkannt: ${z.name}`
    + (posten.length ? ` – offen: ${liste.join(', ')}${posten.length > liste.length ? ` und ${posten.length - liste.length} weitere` : ''}` : ' – keine offenen Posten');
}

/** Zahler je IBAN (nur IBANs, die genau einer Person gehören) */
export async function zahlerLesen(db: Db, ibans: string[]): Promise<Map<string, Zahler>> {
  const out = new Map<string, Zahler>();
  const liste = [...new Set(ibans.filter(Boolean))];
  if (!liste.length) return out;
  const rows = await db`
    select x.iban, x.adrnr, x.name from (
      select upper(replace(m.iban1, ' ', '')) as iban, m.adrnr,
             trim(concat_ws(' ', m.vorname, m.nachname)) as name
        from tco.mitglieder m where coalesce(m.iban1, '') <> ''
      union
      select upper(replace(h.iban, ' ', '')) as iban, h.adrnr,
             coalesce((select trim(concat_ws(' ', m.vorname, m.nachname)) from tco.mitglieder m where m.adrnr = h.adrnr), h.kontoinhaber, h.adrnr) as name
        from tco.halle_zahlart h where coalesce(h.iban, '') <> ''
    ) x where x.iban = any(${liste})`;
  const je = new Map<string, { adrnr: string; name: string }[]>();
  for (const r of rows) {
    const l = je.get(r.iban) ?? [];
    if (!l.some((y) => y.adrnr === r.adrnr)) l.push({ adrnr: r.adrnr, name: r.name || r.adrnr });
    je.set(r.iban, l);
  }
  const adrnrs = [...new Set([...je.values()].flat().map((x) => x.adrnr))];
  const kinder = adrnrs.length
    ? await db`select adrnr, adrnrkih from tco.mitglieder where adrnrkih = any(${adrnrs}) and adrnr <> adrnrkih`
    : [];
  for (const [iban, l] of je) {
    if (l.length !== 1) continue;                    // gemeinsames Konto mehrerer Personen: kein eindeutiger Zahler
    const [p] = l;
    out.set(iban, { ...p, fuer: [p.adrnr, ...kinder.filter((k) => k.adrnrkih === p.adrnr).map((k) => k.adrnr as string)] });
  }
  return out;
}

/** offene Posten der Personen (Hallenrechnungen gestellt/teilbezahlt, Verzehr gestellt), älteste zuerst */
export async function offenePostenLesen(db: Db, adrnrs: string[]): Promise<OffenerPosten[]> {
  if (!adrnrs.length) return [];
  const halle = await db`
    select r.rgnr_txt as nr, coalesce(r.kunde, '') as kunde,
           (r.betrag - coalesce((select sum(t.betrag) from tco.rgtz t where t.rgnr_txt = r.rgnr_txt), 0))::float8 as offen
      from tco.rgkopf r
     where r.adrnr = any(${adrnrs}) and r.status in ('2', '3', '5')
     order by r.rgnr_txt`;
  const vz = await db`
    select b.rgnr as nr, coalesce(b.gast_name, '') as kunde, b.betrag::float8 as offen
      from tco.vz_belege b
     where b.adrnr = any(${adrnrs}) and b.status = 'GESTELLT' and b.laufid is null
     order by b.rgnr`;
  return [
    ...halle.map((r) => ({ art: 'halle' as const, nr: r.nr as string, kunde: r.kunde as string, offen: runden(r.offen) })),
    ...vz.map((r) => ({ art: 'verzehr' as const, nr: r.nr as string, kunde: r.kunde as string, offen: runden(r.offen) })),
  ].filter((p) => p.offen > 0);
}
