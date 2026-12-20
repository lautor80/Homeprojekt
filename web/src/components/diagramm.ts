import type { CSSProperties } from 'react';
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

/** Semantische Diagrammfarben (gut/schlecht) und Text in dunkel – ebenfalls aus dem Theme */
export const GUT = 'var(--sapChart_Good, #188918)';
export const SCHLECHT = 'var(--sapChart_Bad, #bb0000)';
export const DUNKEL = 'var(--sapTextColor, #32363a)';
export const HINTERGRUND = 'var(--sapGroup_ContentBackground, #fff)';
export const SCHRIFT = 'var(--sapFontFamily, "72", Arial, sans-serif)';

/** Gezeichnete Breite eines Diagramms: gemessene Breite, nicht schmaler als `min` (darunter rollt der Rahmen) und nicht breiter als `max` */
export const zeichenBreite = (gemessen: number, max: number, min = 300) => Math.max(min, Math.min(max, gemessen || max));

/**
 * Rahmen um ein Diagramm, dessen Breite mit `useBreite` gemessen wird: rollt quer, wenn das Diagramm breiter ist als der Platz,
 * und zählt mit seinem Inhalt nicht zur Breite der Umgebung (`contain: inline-size`). Ohne das schaukelte sich die Breite auf
 * dem Handy in einem Reiter auf: Der Reiter ist dort ein Flex-Element und wächst mit seinem Inhalt – das zuerst in voller
 * Breite gezeichnete Diagramm machte ihn 1400 px breit, die Messung meldete 1400 px, und dabei blieb es (21.12.2026).
 */
export const DIAGRAMM_RAHMEN: CSSProperties = { overflowX: 'auto', contain: 'inline-size' };

const MONATE_KURZ = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
/** Beschriftung der zwölf Monate für ein Feld von `feld` Pixeln Breite: „Jan“ …, auf dem Handy nur der Anfangsbuchstabe */
export const monatsNamen = (feld: number): string[] => (feld >= 26 ? MONATE_KURZ : MONATE_KURZ.map((m) => m[0]));

/** Jede wievielte Beschriftung der x-Achse, damit Texte von etwa `zeichen` Zeichen sich nicht überlappen (10 px Schrift ≈ 6 px je Zeichen) */
export const beschriftungsSchritt = (anzahl: number, flaeche: number, zeichen: number) =>
  Math.max(1, Math.ceil(anzahl / Math.max(1, Math.floor(flaeche / (zeichen * 6 + 8)))));

/**
 * Legende im Fluss: Einträge nebeneinander, Umbruch, sobald die Breite nicht reicht. Liefert je Eintrag die Position (x, y = Grundlinie)
 * und die Höhe, die die Legende unter `y0` belegt. Textbreite geschätzt (11 px Schrift ≈ 6 px je Zeichen), Symbol 20 px, Abstand 18 px.
 */
export function legende(texte: string[], links: number, rechts: number, y0: number, zeile = 18): { pos: { x: number; y: number }[]; hoehe: number } {
  const pos: { x: number; y: number }[] = [];
  let x = links, y = y0;
  for (const t of texte) {
    const w = 20 + t.length * 6 + 18;
    if (x + w > rechts && x > links) { x = links; y += zeile; }
    pos.push({ x, y });
    x += w;
  }
  return { pos, hoehe: y - y0 + zeile };
}

/** Titel auf Zeilen verteilen, die in `breite` passen (13 px fett ≈ 7,5 px je Zeichen) – höchstens drei Zeilen, sonst gekürzt */
export function titelZeilen(titel: string, breite: number, proZeichen = 7.5): string[] {
  const max = Math.max(10, Math.floor(breite / proZeichen));
  const zeilen: string[] = [];
  let z = '';
  for (const wort of titel.split(' ')) {
    if (z && (z + ' ' + wort).length > max) { zeilen.push(z); z = wort; } else z = z ? `${z} ${wort}` : wort;
  }
  if (z) zeilen.push(z);
  return zeilen.length > 3 ? [...zeilen.slice(0, 2), `${zeilen.slice(2).join(' ').slice(0, max - 1)}…`] : zeilen;
}
