/** Abos und Alarme (B3): Eingaberegeln ohne Oberfläche (server/test/tco_cockpit_abos_logik.test.ts) */

/** Schwelle aus der Eingabe: „1.234,5“ (deutsch) oder „1234.5“ → Zahl, sonst null */
export function schwelleAus(text: string): number | null {
  const t = text.trim().replace(/\s/g, '');
  if (!t) return null;
  const z = Number(/,/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(z) ? z : null;
}
