/**
 * Gemeinsame Hilfen der SVG-Diagramme ohne Zusatzbibliothek (Kern und Module) – reine Logik ohne Importe:
 * Farben ausschließlich aus den Theme-Variablen `--sapChart_OrderedColor_1…11` (hell/dunkel) und eine „schöne“ Werteachse.
 */
export const DIAGRAMM_ERSATZ = ['#0070F2', '#E76500', '#188918', '#7800A4', '#E04F81', '#00A3A3', '#A93E00', '#5D36FF', '#4C6F00', '#C0399F', '#0057D2'];
/** Farbe n (1…11) der geordneten Diagrammfarben; Reihe 12 ff. beginnt wieder vorn */
export const FARBE = (n: number) => { const i = ((n - 1) % 11) + 1; return `var(--sapChart_OrderedColor_${i}, ${DIAGRAMM_ERSATZ[i - 1]})`; };
export const GRID = 'var(--sapList_BorderColor, #D5DAE0)';
export const TEXT = 'var(--sapContent_LabelColor, #556B82)';

/** „Schöne“ Schrittweite für etwa vier Rasterlinien */
export function achse(lo: number, hi: number): { lo: number; hi: number; schritt: number; linien: number[] } {
  const roh = (hi - lo || 1) / 4, p = 10 ** Math.floor(Math.log10(roh));
  const schritt = [1, 2, 2.5, 5, 10].map((f) => f * p).find((s) => s >= roh) ?? roh;
  const a = Math.floor(lo / schritt) * schritt, b = Math.ceil(hi / schritt) * schritt || schritt;
  const linien: number[] = [];
  for (let v = a; v <= b + schritt / 2; v += schritt) linien.push(Math.round(v / schritt) * schritt);
  return { lo: a, hi: b, schritt, linien };
}
