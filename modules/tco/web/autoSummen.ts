/**
 * Automatische Zuordnung: Summen je Tag, Person und gesamt – reine Funktionen ohne React.
 * „erwartet“ = alle angezeigten Buchungen (das, was eingehen wird, auch künftige Termine),
 * „gewaehlt“ = nur die angekreuzten (das, was jetzt gebucht würde).
 */
export interface SummenBuchung { betrag: number | null; auswahl: boolean; fehler?: string | null }
export interface Summen { anzahl: number; erwartet: number; anzahlGewaehlt: number; gewaehlt: number }

const cent = (v: number | null | undefined) => Math.round((Number(v) || 0) * 100);

/** Buchungen mit Preisfehler haben keinen verlässlichen Betrag und zählen nicht zum erwarteten Betrag. */
export function summen(buchungen: SummenBuchung[]): Summen {
  let erwartet = 0, gewaehlt = 0, anzahlGewaehlt = 0;
  for (const b of buchungen) {
    if (!b.fehler) erwartet += cent(b.betrag);
    if (b.auswahl) { gewaehlt += cent(b.betrag); anzahlGewaehlt++; }
  }
  return { anzahl: buchungen.length, erwartet: erwartet / 100, anzahlGewaehlt, gewaehlt: gewaehlt / 100 };
}

/** Zusatzzeile unter der Summe: nur nötig, wenn die Auswahl vom erwarteten Betrag abweicht. */
export const auswahlAbweichend = (s: Summen) => s.anzahlGewaehlt !== s.anzahl || s.gewaehlt !== s.erwartet;
