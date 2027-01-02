/**
 * Zeiträume und Verbrauch aus Zählerständen – gemeinsame Grundlage der Versorgungsverträge (Vermietung und TC Oberthal) und der
 * Nebenkostenabrechnung. Ohne Datenbank. Datumswerte sind ISO-Zeichenketten (JJJJ-MM-TT); Zeiträume schließen Anfang und Ende ein,
 * ein Zählerstand gilt am Ende seines Tages.
 */

/** auf Cent runden (kaufmännisch) */
export const r2 = (x: number) => Math.round((x + Math.sign(x) * Number.EPSILON) * 100) / 100;

// ---------------------------------------------------------------- Datum
const ms = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const TAG = 86_400_000;

/** Tage von … bis einschließlich (0, wenn bis vor von liegt) */
export const tage = (von: string, bis: string) => Math.max(0, Math.round((ms(bis) - ms(von)) / TAG) + 1);
export const plusTage = (d: string, n: number) => iso(ms(d) + n * TAG);
export const maxDatum = (a: string, b: string) => (a > b ? a : b);
export const minDatum = (a: string, b: string) => (a < b ? a : b);

/** gemeinsame Tage zweier Zeiträume (bis = null: unbefristet) */
export function ueberlappung(aVon: string, aBis: string | null, bVon: string, bBis: string | null): { von: string; bis: string; tage: number } | null {
  const von = maxDatum(aVon, bVon);
  const bis = aBis && bBis ? minDatum(aBis, bBis) : (aBis ?? bBis ?? '9999-12-31');
  return von <= bis ? { von, bis, tage: tage(von, bis) } : null;
}

export const monatsErster = (d: string) => `${d.slice(0, 7)}-01`;
export function monatsLetzter(d: string): string {
  const y = +d.slice(0, 4), m = +d.slice(5, 7);
  return iso(Date.UTC(y, m, 0));
}
/** die zwölf Monatsersten eines Jahres */
export const monateDesJahres = (jahr: number) => Array.from({ length: 12 }, (_, i) => `${jahr}-${String(i + 1).padStart(2, '0')}-01`);

/** Monatserste aller Monate, die der Zeitraum berührt */
export function monateImZeitraum(von: string, bis: string): string[] {
  const out: string[] = [];
  let y = +von.slice(0, 4), m = +von.slice(5, 7);
  for (;;) {
    const d = `${y}-${String(m).padStart(2, '0')}-01`;
    if (d > bis) break;
    out.push(d);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

export interface Ablesung { datum: string; stand: number }

/** Zählerstand an einem Tag: abgelesen oder linear zwischen der Ablesung davor und danach; null, wenn nicht eingegrenzt */
export function standAm(ablesungen: Ablesung[], datum: string): number | null {
  const a = [...ablesungen].sort((x, y) => x.datum.localeCompare(y.datum));
  const genau = a.find((x) => x.datum === datum);
  if (genau) return Number(genau.stand);
  let vor: Ablesung | null = null, nach: Ablesung | null = null;
  for (const x of a) {
    if (x.datum < datum) vor = x;
    else if (x.datum > datum && !nach) nach = x;
  }
  if (!vor || !nach) return null;
  const f = (ms(datum) - ms(vor.datum)) / (ms(nach.datum) - ms(vor.datum));
  return Number(vor.stand) + (Number(nach.stand) - Number(vor.stand)) * f;
}

/** abgelesener Stand genau an diesem Tag (ohne Schätzung) */
export const abgelesenAm = (ablesungen: Ablesung[], datum: string): number | null => {
  const a = ablesungen.find((x) => x.datum === datum);
  return a ? Number(a.stand) : null;
};

/**
 * Verbrauch von Beginn des ersten bis Ende des letzten Tages. Abgelesene Stände an den Grenzen gehen vor:
 * Beginn = Ablesung am Vortag (z. B. 31.12. für das Folgejahr), sonst Ablesung am ersten Tag (z. B. beim Einzug);
 * Ende = Ablesung am letzten Tag, sonst am Tag danach. Erst ohne solche Ablesung wird linear geschätzt.
 */
export function verbrauch(ablesungen: Ablesung[], von: string, bis: string): number | null {
  const a = abgelesenAm(ablesungen, plusTage(von, -1)) ?? abgelesenAm(ablesungen, von) ?? standAm(ablesungen, plusTage(von, -1));
  const b = abgelesenAm(ablesungen, bis) ?? abgelesenAm(ablesungen, plusTage(bis, 1)) ?? standAm(ablesungen, bis);
  if (a === null || b === null) return null;
  return Math.round((b - a) * 1000) / 1000;
}
