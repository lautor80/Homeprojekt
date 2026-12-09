/**
 * Kalendertag „heute“ für die Oberfläche – eine Stelle für alle Apps (Prüfung 08.12.2026), wie `heute()` im Server
 * (server/src/datum.ts).
 *
 * Nicht `new Date().toISOString().slice(0, 10)`: Das ist der Tag in UTC, zwischen Mitternacht und 1 Uhr (Sommer: 2 Uhr)
 * also noch der Vortag. Maßgeblich ist der Kalendertag des Vereins (Europe/Berlin), auch auf einem Gerät mit anderer
 * Zeitzone.
 */
export const ZONE = 'Europe/Berlin';

/** heutiger Kalendertag als ISO-Datum (JJJJ-MM-TT) in Europe/Berlin */
export const heute = (jetzt: Date = new Date()): string => jetzt.toLocaleDateString('sv-SE', { timeZone: ZONE });

// ---------------------------------------------------------------- Tag im Jahr („MM-TT“)
// für alles, was sich jedes Jahr wiederholt: Saisonale Gestaltung (saison.ts), Zeitraum einer App (Funktionen)

const TAG = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const gueltigerTag = (t: unknown): t is string => typeof t === 'string' && TAG.test(t);

/** liegt der Tag (MM-TT) im Zeitraum von–bis (beide einschließlich, auch über den Jahreswechsel, z. B. 12-31 bis 01-01)? */
export function imZeitraum(tag: string, von: string, bis: string): boolean {
  return von <= bis ? tag >= von && tag <= bis : tag >= von || tag <= bis;
}

/** „12-01“ ↔ „1.12.“ für Anzeige und Eingabe */
export const tagAnzeige = (t: string): string => (gueltigerTag(t) ? `${Number(t.slice(3))}.${Number(t.slice(0, 2))}.` : t);
export function tagAusEingabe(text: string): string | null {
  const m = /^\s*(\d{1,2})\.\s*(\d{1,2})\.?\s*$/.exec(text);
  if (!m) return null;
  const t = `${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  return gueltigerTag(t) ? t : null;
}

/** „1.11.–12.12.“ */
export const zeitraumAnzeige = (z: { von: string; bis: string }): string => `${tagAnzeige(z.von)}–${tagAnzeige(z.bis)}`;
