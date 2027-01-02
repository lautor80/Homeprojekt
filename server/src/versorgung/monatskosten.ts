import { kostenMit, liefernd, monatsAnteil, type Versorgung } from './vertrag.js';
import { monatsLetzter, plusTage, r2, tage, ueberlappung } from './zeitraum.js';

/** Kosten eines Zählers je Monat: aus dem Versorgungsvertrag, für Tage ohne Vertrag mit den Preisen am Zähler (Stammdaten im Verein; die Vermietung kennt keine) */
export interface PreisAmZaehler { arbeitspreis: number | null; grundpreis_monat: number | null }

export const ohnePreis = (x: PreisAmZaehler) => x.arbeitspreis == null && x.grundpreis_monat == null;
/** liefernde Verträge mit Preis, die den Zeitraum berühren */
export const imZeitraum = (eigene: Versorgung[], von: string, bis: string) => eigene.filter((v) => liefernd(v) && v.preise.length && ueberlappung(v.beginn, v.ende, von, bis));
/** Abschnitte des Zeitraums ohne Vertrag */
export function ohneVertrag(vs: Versorgung[], von: string, bis: string): { von: string; bis: string }[] {
  const out: { von: string; bis: string }[] = [];
  let ab = von;
  for (const v of [...vs].sort((a, b) => a.beginn.localeCompare(b.beginn))) {
    if (v.beginn > ab) out.push({ von: ab, bis: plusTage(v.beginn, -1) });
    if (!v.ende || v.ende >= bis) return out;
    if (v.ende >= ab) ab = plusTage(v.ende, 1);
  }
  out.push({ von: ab, bis });
  return out;
}

/** Kosten eines Monats (YYYY-MM) mit gegebenem Verbrauch; null ohne Verbrauch oder ganz ohne Preis */
export function monatKosten(x: PreisAmZaehler, eigene: Versorgung[], monat: string, verbrauch: number | null): number | null {
  if (verbrauch == null) return null;
  const von = `${monat}-01`, bis = monatsLetzter(von);
  const vs = imZeitraum(eigene, von, bis);
  if (!vs.length) return ohnePreis(x) ? null : r2(verbrauch * (x.arbeitspreis ?? 0) + (x.grundpreis_monat ?? 0));
  const anteil = (a: string, b: string) => verbrauch * tage(a, b) / tage(von, bis);
  return r2(vs.reduce((s, v) => s + (kostenMit(v, von, bis, anteil)?.summe ?? 0), 0)
    + ohneVertrag(vs, von, bis).reduce((s, l) => s + anteil(l.von, l.bis) * (x.arbeitspreis ?? 0) + monatsAnteil(x.grundpreis_monat ?? 0, l.von, l.bis), 0));
}
export const vertragImJahr = (eigene: Versorgung[], jahr: string) => imZeitraum(eigene, `${jahr}-01-01`, `${jahr}-12-31`).length > 0;
