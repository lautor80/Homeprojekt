import { maxDatum, plusTage, r2, tage, ueberlappung, type Kosten } from './logik.js';
import { fristen, monatsAnteil, type Fristen, type FristEinheit } from './versorgung.js';

/**
 * Wiederkehrende Kosten – reine Rechenlogik ohne Datenbank (25.12.2026). Der Betrag je Rhythmus (monatlich … jährlich) wird
 * monatsgenau, angebrochene Monate tageweise, auf den Zeitraum gerechnet. Tage, die ein zugeordneter Beleg abdeckt, zählen nur
 * mit dem Beleg: Ein Jahresbescheid ersetzt so alle vier Raten auf einmal, ohne dass etwas doppelt gebucht wäre.
 */
export interface DauerBetrag { gueltig_ab: string; betrag: number }
export interface Dauerkosten {
  id: number; kostenart_id: number; einheit_id: number | null; bezeichnung: string; anbieter: string | null; geschaetzt: boolean;
  rhythmus: number; beginn: string; ende: string | null; kuendbar: boolean; mindestlaufzeit_monate: number; frist_wert: number;
  frist_einheit: FristEinheit; verlaengerung_monate: number; betraege: DauerBetrag[];
}
export type BelegKurz = Pick<Kosten, 'von' | 'bis'> & { dauerkosten_id?: number | null };
export interface Spanne { von: string; bis: string }

const de = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const eur = (x: number) => `${x.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const sortiert = (d: Pick<Dauerkosten, 'betraege'>) => [...d.betraege].sort((a, b) => a.gueltig_ab.localeCompare(b.gueltig_ab));

/** Tage des Zeitraums, in denen die Kosten laufen, aber kein zugeordneter Beleg vorliegt */
export function ohneBeleg(d: Pick<Dauerkosten, 'id' | 'beginn' | 'ende'>, belege: BelegKurz[], von: string, bis: string): Spanne[] {
  const u = ueberlappung(d.beginn, d.ende, von, bis);
  if (!u) return [];
  const out: Spanne[] = [];
  let ab = u.von;
  for (const b of belege.filter((x) => x.dauerkosten_id === d.id && x.von && x.bis).sort((a, c) => a.von!.localeCompare(c.von!))) {
    if (b.bis! < ab) continue;
    if (b.von! > u.bis) break;
    if (b.von! > ab) out.push({ von: ab, bis: plusTage(b.von!, -1) });
    ab = maxDatum(ab, plusTage(b.bis!, 1));
  }
  if (ab <= u.bis) out.push({ von: ab, bis: u.bis });
  return out;
}

/** Betrag laut Vertrag/Bescheid für einen Zeitraum innerhalb der Laufzeit */
export function betragFuer(d: Dauerkosten, von: string, bis: string): number {
  const p = sortiert(d);
  let s = 0;
  p.forEach((x, i) => {
    const u = ueberlappung(i === 0 ? d.beginn : x.gueltig_ab, p[i + 1] ? plusTage(p[i + 1].gueltig_ab, -1) : null, von, bis);
    if (u) s += monatsAnteil(Number(x.betrag) / d.rhythmus, u.von, u.bis);
  });
  return s;
}

/** Berechnete Kostenpositionen eines Zeitraums; `offen` = geschätzte Kosten, für die im Zeitraum die Rechnung fehlt */
export function kostenAusDauer(liste: Dauerkosten[], belege: BelegKurz[], von: string, bis: string): { kosten: Kosten[]; offen: { d: Dauerkosten; spannen: Spanne[] }[] } {
  const kosten: Kosten[] = [];
  const offen: { d: Dauerkosten; spannen: Spanne[] }[] = [];
  for (const d of liste) {
    const spannen = ohneBeleg(d, belege, von, bis);
    for (const s of spannen) {
      const betrag = r2(betragFuer(d, s.von, s.bis));
      if (betrag) kosten.push({ kostenart_id: d.kostenart_id, datum: s.bis, von: s.von, bis: s.bis, betrag, einheit_id: d.einheit_id });
    }
    if (d.geschaetzt && spannen.length) offen.push({ d, spannen });
  }
  return { kosten, offen };
}

export const spannenText = (l: Spanne[]) => l.map((s) => `${de(s.von)} – ${de(s.bis)}`).join(', ');
export const dauerName = (d: Pick<Dauerkosten, 'bezeichnung' | 'anbieter'>) => `${d.bezeichnung}${d.anbieter ? ` (${d.anbieter})` : ''}`;

/** Kündigungsfristen mit derselben Logik wie die Versorgungsverträge; Bescheide (nicht kündbar) haben keine */
export function dauerFristen(d: Dauerkosten, heute: string): Fristen {
  const vorbei = !!d.ende && d.ende < heute;
  const f: Fristen = d.kuendbar && !vorbei
    ? fristen({ ...d, zaehler_id: 0, status: 'aktiv', anbieter: d.anbieter ?? '', tarif: null, preisgarantie_bis: null, bonus: 0, vorkasse: false, preise: [] }, heute)
    : { naechstesEnde: null, kuendigenBis: null, sonderkuendigung: null, ampel: null, texte: vorbei ? [`Beendet am ${de(d.ende!)}.`] : d.ende ? [`Endet am ${de(d.ende)}.`] : [] };
  f.texte = f.texte.map((t) => (t.startsWith('Folgevertrag') ? `Beginnt am ${de(d.beginn)}.` : t));
  const p = sortiert(d);
  const i = p.findIndex((x, n) => n > 0 && x.gueltig_ab > heute && Number(x.betrag) > Number(p[n - 1].betrag));
  if (i > 0 && !vorbei) {
    f.texte.unshift(`Der Betrag steigt ab ${de(p[i].gueltig_ab)} von ${eur(Number(p[i - 1].betrag))} auf ${eur(Number(p[i].betrag))}.${d.kuendbar ? ' Prüfe dein Sonderkündigungsrecht.' : ''}`);
    if (d.kuendbar && !d.ende && f.ampel === 'gruen' && p[i].gueltig_ab <= plusTage(heute, 90)) f.ampel = 'gelb';
  }
  return f;
}

/** Betrag je Jahr zum Stichtag */
export function jahresBetrag(d: Dauerkosten, stichtag: string): number {
  const p = sortiert(d);
  const x = p.filter((b, i) => i === 0 || b.gueltig_ab <= stichtag).at(-1);
  return x ? r2(Number(x.betrag) * 12 / d.rhythmus) : 0;
}

export const tageAus = (l: Spanne[]) => l.reduce((s, x) => s + tage(x.von, x.bis), 0);
