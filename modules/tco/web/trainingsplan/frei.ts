/**
 * Trainingsfreie Tage laut Trainingsplan (Server: trainingsfreiLesen in server/trainingsplan/logik.ts) – gemeinsam für alle
 * Oberflächen, die sie anzeigen (z. B. Meine Trainingszeiten).
 */
export type Tagart = 'FERIEN' | 'FEIERTAG' | 'FREI' | 'SONDER' | 'SONNTAG' | 'NORMAL';
export interface Trainingsfrei { datum: string; art: Tagart; text: string }

/** Gruppe für Farbe und Legende: Feiertag, Ferien (inkl. Sonntag in den Ferien und freies Wochenende davor/danach), Sondertermin */
export type FreiGruppe = 'feiertag' | 'ferien' | 'sonder';
export const freiGruppe = (art: Tagart): FreiGruppe => (art === 'FEIERTAG' ? 'feiertag' : art === 'SONDER' ? 'sonder' : 'ferien');
/** ObjectStatus-Farbe je Gruppe */
export const FREI_STATE = { feiertag: 'Indication01', ferien: 'Indication07', sonder: 'Indication05' } as const;

const vortag = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);

/** Aufeinanderfolgende Tage mit demselben Grund zu Abschnitten zusammenfassen (z. B. „12.10.–23.10.2026 Herbstferien“) */
export function freiAbschnitte(frei: Trainingsfrei[]): { text: string; von: string; bis: string; gruppe: FreiGruppe }[] {
  const erg: { text: string; von: string; bis: string; gruppe: FreiGruppe }[] = [];
  for (const f of [...frei].sort((a, b) => a.datum.localeCompare(b.datum))) {
    const l = erg[erg.length - 1];
    if (l && l.text === f.text && l.bis === vortag(f.datum)) l.bis = f.datum;
    else erg.push({ text: f.text, von: f.datum, bis: f.datum, gruppe: freiGruppe(f.art) });
  }
  return erg;
}
