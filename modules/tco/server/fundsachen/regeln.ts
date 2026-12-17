/**
 * Fundsachen (Issue #808) – reine Regeln ohne Datenbank: Frist, Sichtbarkeit des Ablageorts, erlaubte Übergänge.
 */
import { addTage } from '../format.js';

export const P_FUND = { melden: 'tco.fundsachen:melden', edit: 'tco.fundsachen:edit' } as const;

export const STATUS = {
  OFFEN: 'liegt im Verein', ANGEFRAGT: '„Gehört mir“ gemeldet', BESTAETIGT: 'Besitzer bestätigt – wartet auf Abholung',
  ZURUECK: 'zurückgegeben', GESPENDET: 'gespendet', ENTSORGT: 'entsorgt', BESTAND: 'in den Vereinsbestand übernommen',
} as const;
export type Status = keyof typeof STATUS;
/** in der Fundliste der Mitglieder: liegt noch im Verein */
export const STATUS_LISTE: Status[] = ['OFFEN', 'ANGEFRAGT', 'BESTAETIGT'];
export const ABSCHLUSS = { GESPENDET: 'spenden', ENTSORGT: 'entsorgen', BESTAND: 'in den Vereinsbestand übernehmen' } as const;
export type Abschluss = keyof typeof ABSCHLUSS;

/** letzter Tag der Aufbewahrung: Funddatum + Frist */
export const fristEnde = (fundDatum: string, fristTage: number) => addTage(fundDatum, fristTage);
/** Frist abgelaufen (am Tag nach dem letzten Aufbewahrungstag) */
export const fristAbgelaufen = (fundDatum: string, fristTage: number, heute: string) => heute > fristEnde(fundDatum, fristTage);

/** nur über einen Verantwortlichen übergeben: Wertsachen und Sachen, die bei einer Person liegen */
export const nurUebergabe = (f: { wertsache: boolean; ablage_person: string | null }) => f.wertsache || !!f.ablage_person?.trim();

/**
 * Wer sieht, wo die Sache liegt? Verwalter immer; der Besitzer erst nach der Bestätigung und nur, wenn er sie selbst
 * abholen darf (keine Wertsache, nicht bei einer Person). Alle anderen nie.
 */
export function ablageSichtbar(f: { status: string; wertsache: boolean; ablage_person: string | null; anspruch_id: string | null },
  o: { verwalten: boolean; benutzer: string | null }): boolean {
  if (o.verwalten) return true;
  return f.status === 'BESTAETIGT' && !!o.benutzer && f.anspruch_id === o.benutzer && !nurUebergabe(f);
}

/** selbst abholen (und als abgeholt vermerken) darf der bestätigte Besitzer, wenn keine Übergabe nötig ist */
export const selbstAbholen = (f: { status: string; wertsache: boolean; ablage_person: string | null; anspruch_id: string | null }, benutzer: string | null) =>
  f.status === 'BESTAETIGT' && !!benutzer && f.anspruch_id === benutzer && !nurUebergabe(f);

/** Fundnummer F-<Jahr>-<lfd. Nr. dreistellig> */
export const fundNummer = (jahr: number, lfd: number) => `F-${jahr}-${String(lfd).padStart(3, '0')}`;
