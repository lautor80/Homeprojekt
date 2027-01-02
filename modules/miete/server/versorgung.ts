/**
 * Versorgungsverträge in den Nebenkosten (19.12.2026): Vertragskosten als Kostenposition der hinterlegten Kostenart; Belege derselben
 * Kostenart werden im Vertragszeitraum ersetzt (keine Doppelzählung von Abschlägen/Rechnungen des Versorgers). Kosten, Fristen,
 * Hochrechnung und Tarifvergleich rechnet der gemeinsame Kern (server/src/versorgung/vertrag.ts).
 */
import { maxDatum, minDatum, plusTage, tage, ueberlappung, type Kosten } from './logik.js';
import { liefernd, preisStaende, versorgungKosten, type MitUmrechnung, type Versorgung } from '../../../server/src/versorgung/vertrag.js';

export * from '../../../server/src/versorgung/vertrag.js';

const de = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const name = (v: Pick<Versorgung, 'anbieter' | 'tarif'>) => `${v.anbieter}${v.tarif ? ` (${v.tarif})` : ''}`;

interface ZaehlerKurz extends MitUmrechnung { id: number; einheit_id: number | null; bezeichnung: string }

/**
 * Kosten eines Zeitraums mit den Versorgungsverträgen: je liefernder Vertrag mit Kostenart eine berechnete Kostenposition
 * (Verbrauch × Preis + Grundpreis − Bonus). Belege derselben Kostenart werden für die Tage ersetzt, die ein Vertrag
 * abdeckt (Belege mit Leistungszeitraum anteilig, ohne Leistungszeitraum ganz, wenn das Belegdatum abgedeckt ist).
 */
export function kostenMitVersorgung<T extends Kosten>(kosten: T[], vertraege: Versorgung[], zaehler: ZaehlerKurz[], von: string, bis: string):
  { kosten: (T | Kosten)[]; hinweise: string[] } {
  const relevant = vertraege.filter((v) => liefernd(v) && v.kostenart_id && ueberlappung(v.beginn, v.ende, von, bis));
  if (!relevant.length) return { kosten, hinweise: [] };
  const hinweise: string[] = [];
  // abgedeckte Tage je Kostenart (sortiert, zusammengefasst)
  const abdeckung = new Map<number, { von: string; bis: string }[]>();
  for (const v of relevant) {
    const u = ueberlappung(v.beginn, v.ende, von, bis)!;
    abdeckung.set(v.kostenart_id!, [...(abdeckung.get(v.kostenart_id!) ?? []), { von: u.von, bis: u.bis }]);
  }
  for (const [k, l] of abdeckung) abdeckung.set(k, l.sort((a, b) => a.von.localeCompare(b.von)));
  const abgedeckt = (ka: number, d: string) => (abdeckung.get(ka) ?? []).some((x) => x.von <= d && d <= x.bis);

  const out: (T | Kosten)[] = [];
  const ersetzt = new Map<number, number>();
  for (const k of kosten) {
    const bereiche = abdeckung.get(k.kostenart_id);
    if (!bereiche) { out.push(k); continue; }
    if (!k.von || !k.bis) {
      if (abgedeckt(k.kostenart_id, k.datum)) ersetzt.set(k.kostenart_id, (ersetzt.get(k.kostenart_id) ?? 0) + 1);
      else out.push(k);
      continue;
    }
    // Leistungszeitraum: nur die nicht abgedeckten Tage bleiben (anteilig)
    const gesamtTage = tage(k.von, k.bis);
    let ab = k.von;
    let getroffen = false;
    const rest: { von: string; bis: string }[] = [];
    for (const b of bereiche) {
      if (b.bis < ab || b.von > k.bis) continue;
      getroffen = true;
      if (b.von > ab) rest.push({ von: ab, bis: minDatum(plusTage(b.von, -1), k.bis) });
      ab = maxDatum(ab, plusTage(b.bis, 1));
    }
    if (ab <= k.bis) rest.push({ von: ab, bis: k.bis });
    if (!getroffen) { out.push(k); continue; }
    ersetzt.set(k.kostenart_id, (ersetzt.get(k.kostenart_id) ?? 0) + 1);
    for (const r of rest) out.push({ ...k, von: r.von, bis: r.bis, betrag: Number(k.betrag) * tage(r.von, r.bis) / gesamtTage });
  }
  for (const v of relevant) {
    const z = zaehler.find((x) => x.id === v.zaehler_id);
    const k = versorgungKosten(v, z ? preisStaende(z) : [], von, bis);
    if (!k) { hinweise.push(`Versorgungsvertrag ${name(v)}: keine Preise hinterlegt – keine Kosten übernommen.`); continue; }
    if (k.verbrauch === null) hinweise.push(`Versorgungsvertrag ${name(v)}${z ? ` (${z.bezeichnung})` : ''}: Verbrauch ${de(k.von)} – ${de(k.bis)} nicht ermittelbar (Ablesungen fehlen) – nur Grundpreis übernommen.`);
    else if (k.geschaetzt) hinweise.push(`Versorgungsvertrag ${name(v)}${z ? ` (${z.bezeichnung})` : ''}: Verbrauch ${de(k.von)} – ${de(k.bis)} teilweise geschätzt (Durchschnitt der letzten 12 Monate) – Ablesung zu Beginn und Ende des Zeitraums erfassen.`);
    out.push({ kostenart_id: v.kostenart_id!, datum: k.bis, von: k.von, bis: k.bis, betrag: k.summe, einheit_id: z?.einheit_id ?? null });
  }
  return { kosten: out, hinweise };
}
