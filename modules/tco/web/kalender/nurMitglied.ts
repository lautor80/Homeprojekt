/** Rollen, die jedes Mitglied automatisch hat (server/mitglieder/rollen.ts) */
const MITGLIEDSROLLEN = ['MITGLIED', 'HALLENNUTZER'];

/**
 * Mitglied ohne Vereinsfunktion? Wer eine weitere Rolle hat (Mannschaftsführer, Vorstand, Kassenwart, Administrator …),
 * kann Aufgaben im Arbeitsvorrat haben und behält ihn.
 */
export const nurMitglied = (rollen: string[]): boolean => rollen.includes('MITGLIED') && rollen.every((r) => MITGLIEDSROLLEN.includes(r));
