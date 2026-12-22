/**
 * Überweisungen mit Vier-Augen-Freigabe – reine Regeln ohne Datenbank.
 * Wer eine Überweisung erfasst, darf sie nie selbst freigeben. Erst freigegebene Überweisungen kommen in die SEPA-Datei.
 */
export const P_UEB = { display: 'tco.ueberweisung:display', edit: 'tco.ueberweisung:edit', freigeben: 'tco.ueberweisung:freigeben' } as const;

export const ARTEN = {
  ERSTATTUNG: 'Erstattung (Auslage)', TRAINER: 'Trainerentgelt (Jugendtraining)', UL: 'Übungsleiterpauschale',
  EA: 'Ehrenamtspauschale', SONSTIGES: 'Sonstige Auszahlung',
} as const;
export type Art = keyof typeof ARTEN;

export const STATUS = {
  OFFEN: 'wartet auf Freigabe', FREIGEGEBEN: 'freigegeben', IN_DATEI: 'in Bankdatei', AUSGEFUEHRT: 'ausgeführt',
  ABGELEHNT: 'abgelehnt', STORNIERT: 'storniert',
} as const;
export type Status = keyof typeof STATUS;

/** Vier-Augen-Prinzip: freigeben darf nur, wer das Recht hat und die Überweisung nicht selbst erfasst hat */
export function freigabeFehler(u: { id: string | null; darfFreigeben: boolean }, ue: { status: Status; erfasst_von: string | null }): string | null {
  if (!u.darfFreigeben) return 'Dir fehlt das Recht, Überweisungen freizugeben.';
  if (ue.status !== 'OFFEN') return `Die Überweisung ist ${STATUS[ue.status]} und kann nicht mehr freigegeben werden.`;
  if (!u.id) return 'Freigeben kann nur eine angemeldete Person, kein API-Schlüssel.';
  if (ue.erfasst_von && ue.erfasst_von === u.id) return 'Vier-Augen-Prinzip: Du hast diese Überweisung selbst erfasst. Eine zweite Person muss sie freigeben.';
  return null;
}

/** ändern nur, solange niemand freigegeben hat; danach nur stornieren */
export const aenderbar = (s: Status) => s === 'OFFEN';
/** stornieren bis zur Ausführung, aber nicht, solange sie in einer offenen Bankdatei steckt (erst Datei verwerfen) */
export const stornierbar = (s: Status) => s === 'OFFEN' || s === 'FREIGEGEBEN';

/** Pauschalen, die bei der Ausführung in die Übersicht der Übungsleiter-/Ehrenamtspauschale eingehen (Trainer zählt über den Zeitnachweis) */
export const pauschaleArt = (a: Art): 'UL' | 'EA' | null => (a === 'UL' || a === 'EA' ? a : null);

/** End-to-End-Referenz für den Kontoauszug: so findet der Bankimport die Überweisung wieder */
export const endToEnd = (id: number) => `TCO-UEB-${id}`;
