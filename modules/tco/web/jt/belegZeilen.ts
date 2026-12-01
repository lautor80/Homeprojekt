/**
 * Abrechnung Jugendtraining → Trainerübersicht: lange Belegtexte („2026_11 freigegeben am 01.12.2026 – zur Zahlung · DOKID 003323“)
 * passen nicht in die Spalte „Beleg“ und wurden abgeschnitten. Sie werden deshalb auf zwei Zeilen verteilt;
 * die Zeilenhöhe der Tabelle richtet sich nach der höchsten Zelle (die Tabelle kennt nur eine Höhe für alle Zeilen).
 */

/** bis zu dieser Länge passt der Text einzeilig in die Spalte (260 px) */
export const BELEG_EINZEILIG = 32;

/** Belegtext in Zeilen: kurze Texte bleiben einzeilig, lange brechen am Gedankenstrich, sonst vor der DOKID um */
export function belegZeilen(status: string | null | undefined): string[] {
  const s = (status ?? '').trim();
  if (s.length <= BELEG_EINZEILIG) return [s];
  for (const [i, trenner] of [[s.indexOf(' – '), ' – '], [s.lastIndexOf(' · '), ' · ']] as const) {
    if (i > 0) return [s.slice(0, i), s.slice(i + trenner.length)];
  }
  return [s];
}

const STANDARD = 44;
type Zeile = { status: string; stunden: number; freigegeben_am: string | null; oeffnung_angefragt_am: string | null };

/** Zeilenhöhe der Trainerübersicht in px: Standard, solange alles einzeilig ist; sonst Platz für Beleg- und Freigabespalte */
export function zeilenHoehe(zeilen: Zeile[]): number {
  let h = STANDARD;
  for (const z of zeilen) {
    h = Math.max(h, 8 + 20 * belegZeilen(z.status).length);
    // Freigabe: Auswahlfeld, darunter „freigegeben am · von“ und ggf. „Öffnung angefragt“
    if (z.stunden || z.freigegeben_am) h = Math.max(h, STANDARD + 20 * ((z.freigegeben_am ? 1 : 0) + (z.oeffnung_angefragt_am ? 1 : 0)));
  }
  return h;
}
