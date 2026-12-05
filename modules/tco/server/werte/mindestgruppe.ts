/**
 * Eigene Werte: Mindestgruppe für personenbezogene Quellen (Mitglieder, Trainingsstunden, Verzehr, Hallenbuchungen …).
 *
 *   - Einzelzeilen gibt es nie – nur Kennzahlen über Gruppen.
 *   - Gruppen mit 1 oder 2 Personen werden nicht einzeln gezeigt:
 *       Gruppierung nach Feld  → zusammengefasst zu „weniger als 3 Personen“ (hat auch diese Sammelgruppe weniger als
 *                                3 Personen, entfällt sie ganz),
 *       Gruppierung nach Zeit  → Werte des Zeitraums ausgeblendet.
 *   - Der Gesamtwert entfällt, wenn er selbst auf weniger als 3 Personen beruht oder wenn eine Gruppe ganz entfallen ist –
 *     sonst ließe sie sich als Differenz aus Gesamtwert und gezeigten Gruppen ausrechnen.
 * Gruppen ohne erkennbare Person (z. B. Gastbelege ohne Mitglied) gelten als anonym und bleiben.
 * Ohne Datenbank.
 */
import { MINDESTGRUPPE } from './modell.js';

export interface GruppenGroesse { key: string; personen: number }

export const zuKlein = (personen: number, min = MINDESTGRUPPE) => personen > 0 && personen < min;

/** Welche Gruppen ausgeblendet (Zeit) bzw. zusammengefasst (Feld) werden */
export function mindestgruppe(gruppen: GruppenGroesse[], art: 'ZEIT' | 'FELD', min = MINDESTGRUPPE): { verborgen: Set<string>; zusammenfassen: string[] } {
  const klein = gruppen.filter((g) => zuKlein(g.personen, min)).map((g) => g.key);
  return art === 'ZEIT' ? { verborgen: new Set(klein), zusammenfassen: [] } : { verborgen: new Set(klein), zusammenfassen: klein };
}

/**
 * Darf der Gesamtwert erscheinen? personen = Personen im Gesamtwert; entfallen = Gruppen, deren Werte nirgends
 * (auch nicht in einer Sammelgruppe) zu sehen sind.
 */
export function gesamtErlaubt(personen: number, entfallen: number, min = MINDESTGRUPPE): boolean {
  return !zuKlein(personen, min) && entfallen === 0;
}

export const KLEIN_KEY = '\u0000klein';
export const kleinLabel = (n: number, min = MINDESTGRUPPE) => `weniger als ${min} Personen (${n} Gruppe${n === 1 ? '' : 'n'})`;
