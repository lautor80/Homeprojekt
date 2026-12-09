/**
 * Titel der Inhalte des Präsentations-Katalogs nach Schlüssel – ohne Datenbank, für Kurztexte (z. B. Folien in
 * Vorstandssitzungen). Grundbestand fest; bausteine.ts trägt Diagramme, Tabellen und jede berechnete Kennzahl nach.
 */
const TITEL = new Map<string, string>([
  ['MTG_GESAMT', 'Mitglieder gesamt'], ['MTG_EINTRITT', 'Eintritte'], ['MTG_AUSTRITT', 'Austritte'], ['MTG_JUBILAEUM', 'Beitragsstufenwechsel'],
  ['CLUB_FORD', 'Forderungen'], ['CLUB_EINZ', 'Einzahlungen'], ['CLUB_UMSATZ', 'Rohertrag'], ['FIN_OHNE_BELEG', 'Buchungen ohne Beleg'],
  ['FIN_GEWINN', 'Gewinn'], ['FIN_SALDO', 'Saldo Konten'], ['JUG_TRAINING', 'Trainingsstunden'], ['JUG_MITGL', 'Aktive Jugendliche'],
  ['HAL_BELEGUNG', 'Belegungsquote'], ['HAL_ABR', 'Offene Hallenstunden'], ['HAL_GUTSCHEIN', 'Offenes Gutschein-Guthaben'],
  ['PORTAL_BENUTZER', 'Registrierte Benutzer'], ['PORTAL_MITGLIEDER', 'davon Mitglieder'], ['PORTAL_QUOTE', 'Mitglieder mit Zugang'], ['PORTAL_HALLE', 'Reine Hallennutzer'],
]);

export const titelMerken = (key: string, titel: string) => { TITEL.set(key, titel); };
/** Titel zum Schlüssel, sonst der Schlüssel selbst */
export const katalogTitel = (key: string) => TITEL.get(key) ?? key;
