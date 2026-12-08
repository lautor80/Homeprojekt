/**
 * Zahlen und Beträge in deutscher Schreibweise – eine Stelle für Server, Module und Oberfläche (Prüfung 08.12.2026).
 * Die Oberfläche bindet dieselbe Datei über `@core/zahlen` ein; diese Datei hat deshalb keine Importe.
 *
 * Vorher las jede App selbst – mit verschiedenen Ergebnissen: „1.000“ war in FI 1.000 €, bei Beiträgen, Hallenschlüssel
 * und Miete 1 €; „1.200,50“ wurde an vielen Eingabestellen zu „keine Zahl“.
 *
 * Regel für `zahlLesen`:
 *   - Leerzeichen, €, EUR und ein führendes + fallen weg, „−“ (Minuszeichen) gilt als -.
 *   - Mit Komma: Komma ist das Dezimalzeichen, Punkte sind Tausenderpunkte („1.234,56“ → 1234.56).
 *   - Ohne Komma: Punkte vor genau drei Ziffern sind Tausenderpunkte („1.000“, „12.345.678“), sonst ist ein einzelner
 *     Punkt das Dezimalzeichen („65.50“ vom Ziffernblock am Handy, „12.5“).
 *   - Leer → null, keine Zahl → NaN (so kann die Eingabe „leer“ von „falsch“ unterscheiden).
 * Ausnahmen mit eigener Regel: Zählerstände (bis drei Nachkommastellen, ein Punkt ist immer Dezimalzeichen), Texterkennung
 * und Excel-Import (auch englische Schreibweise).
 */

/** Zahl aus deutscher Eingabe; null = leer, NaN = keine Zahl. Zahlen werden unverändert zurückgegeben. */
export function zahlLesen(v: string | number | null | undefined): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  let t = String(v ?? '').replace(/[\s  €]|EUR/gi, '').replace(/^\+/, '').replace(/^[−–]/, '-');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  if (!/^-?(\d+(\.\d*)?|\.\d+)$/.test(t)) return NaN;
  return Number(t);
}

/** wie zahlLesen, aber leer oder ungültig → 0 (für Summen und Vorschauen während der Eingabe) */
export const zahlOder0 = (v: string | number | null | undefined): number => {
  const n = zahlLesen(v);
  return n === null || Number.isNaN(n) ? 0 : n;
};

/** Betrag auf Cent runden (kaufmännisch) */
export const runden = (v: number): number => Math.round((v + Number.EPSILON) * 100) / 100;

/** Betrag aus Eingabe, auf Cent gerundet; null = leer, NaN = keine Zahl */
export function betragLesen(v: string | number | null | undefined): number | null {
  const n = zahlLesen(v);
  return n === null || Number.isNaN(n) ? n : runden(n);
}

/** 1.234,56 – feste Nachkommastellen (Standard 2), leer → 0 */
export const zahlText = (v: number | null | undefined, nk = 2): string =>
  (v ?? 0).toLocaleString('de-DE', { minimumFractionDigits: nk, maximumFractionDigits: nk });

/** Betrag ohne Währung: 1.234,56 */
export const betragText = (v: number | null | undefined): string => zahlText(v, 2);

/** Betrag mit Währung: 1.234,56 € */
export const eur = (v: number | null | undefined): string => `${betragText(v)} €`;

/** Zahl als Text für ein Eingabefeld: deutsches Komma, ohne Tausenderpunkte; null → leer */
export const zahlEingabe = (v: number | null | undefined): string =>
  (v === null || v === undefined || !Number.isFinite(v) ? '' : String(v).replace('.', ','));
