/**
 * Wert eines DateRangePicker (valueFormat JJJJ-MM-TT) in Von/Bis zerlegen.
 *
 * UI5 setzt um das Trennzeichen zusätzlich Leerzeichen („2026-06-01  –  2026-07-31“).
 * Ein starres `split(' – ')` ließ dann Leerzeichen an den Daten stehen, und der Server
 * lehnte die Abfrage mit „Datum im Format JJJJ-MM-TT“ ab. Darum hier tolerant:
 * beliebige Leerzeichen, Gedanken- oder Bindestrich als Trenner.
 */
export function zeitraumAusWert(wert: string | null | undefined): [string, string] | null {
  const m = /^\s*(\d{4}-\d{2}-\d{2})\s*[–—-]\s*(\d{4}-\d{2}-\d{2})\s*$/.exec(wert ?? '');
  return m ? [m[1], m[2]] : null;
}

/** Vorbelegung der Kontoblätter aus der Liste: ein Zeitraum innerhalb eines Monats → dieser Monat, sonst das ganze Jahr des Zeitraumendes */
export function blattStart(von: string, bis: string, konto: string): { jahr: number; monat: number | null; konto: string } {
  return { jahr: Number(bis.slice(0, 4)) || new Date().getFullYear(), monat: von.slice(0, 7) === bis.slice(0, 7) ? Number(bis.slice(5, 7)) || null : null, konto };
}
