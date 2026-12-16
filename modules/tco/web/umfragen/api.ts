import { TCO } from '../util';
import type { Auswahl } from '../rundschreiben/EmpfaengerAuswahl';
import type { Frage, FrageArt, FrageErgebnis, Status, Werte } from '../../server/umfragen/logik';

/** Umfragen (Issue 686): Typen und Adressen der Oberfläche – Server: modules/tco/server/umfragen/ */
export const UF = `${TCO}/umfragen`;
export type { Frage, FrageArt, FrageErgebnis, Status, Werte };
export { FRAGE_ART_TEXT, STATUS_TEXT, optionenVon } from '../../server/umfragen/logik';

export interface Zaehler { eingeladen: number; beantwortet: number; ohne_mail: number; fehler: number; antworten: number }
export interface ListenZeile { id: number; titel: string; status: Status; anonym: boolean; frist: string | null; fragen: number; erstellt_von: string | null; gestartet_am: string | null; zaehler: Zaehler }
export interface Umfrage {
  id: number; titel: string; einleitung: string; fragen: Frage[]; auswahl: Auswahl; status: Status; anonym: boolean; frist: string | null;
  mindestzahl: number; ergebnis_teilnehmer: boolean; erinnerung: boolean; aendern: boolean;
  erstellt_von: string | null; gestartet_am: string | null; gestartet_von: string | null; beendet_am: string | null; erinnert_am: string | null; kopie_von: number | null;
}
export interface Sicht { sichtbar: boolean; freitext: boolean; grund: string | null }
export interface Detail {
  umfrage: Umfrage; zaehler: Zaehler; pflege: boolean; start_fehler: string[];
  teilnehmer: { id: number; name: string; email: string | null; eingeladen_am: string | null; fehler: string | null; erinnert_am: string | null; beantwortet: boolean | null; beantwortet_am: string | null }[];
  ergebnis: { anzahl: number; sicht: Sicht; fragen: FrageErgebnis[]; einzeln: { name: string; werte: Werte }[] } | null;
}
export interface Teilnahme {
  verein: string; name: string; beantwortet: boolean; im_portal: boolean; gesperrt: string | null; eigene: Werte | null; freitext_max: number;
  umfrage: { id: number; titel: string; einleitung: string; fragen: Frage[]; anonym: boolean; frist: string | null; status: Status; aendern: boolean };
  ergebnis: { anzahl: number; fragen: FrageErgebnis[] } | null; ergebnis_hinweis: string | null;
}

export const dat = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
export const zeit = (ts: string | null | undefined) => (ts ? new Date(ts).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '');
