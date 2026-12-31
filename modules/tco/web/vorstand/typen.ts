import { TCO } from '../util';
import type { FolieDaten } from '../../server/praesentation/layouts';

export const VS = `${TCO}/vorstand`;

/** Projekt aus der App Projekte (Issue 692) */
export interface ProjektKurz { id: number; nr: string | null; bezeichnung: string; status: string; /** geplante Kosten (nur am Thema und in der Auswahl) */ kosten?: number | null }

export type Status = 'GEPLANT' | 'LAEUFT' | 'ENTWURF' | 'FREIGEGEBEN';
export type Teilnahme = 'OFFEN' | 'ANWESEND' | 'ENTSCHULDIGT' | 'FEHLT';
export type Ergebnis = 'ANGENOMMEN' | 'ABGELEHNT';
export type Stand = 'ERLEDIGT' | 'UEBERFAELLIG' | 'BALD' | 'OFFEN';

export interface EventKurz { id: number; titel: string; beginn: string; ende: string | null; ort: string | null; abgesagt: boolean; zusagen: number; absagen: number }
/** Sitzungsarten: Vorstandssitzung, erweiterte Vorstandssitzung, (außerordentliche) Generalversammlung */
export type Art = 'VORSTAND' | 'ERWEITERT' | 'GV' | 'AO_GV';
export const ART_TEXT: Record<Art, string> = {
  VORSTAND: 'Vorstandssitzung', ERWEITERT: 'Erweiterte Vorstandssitzung', GV: 'Generalversammlung', AO_GV: 'Außerordentliche Generalversammlung',
};
export const istGv = (a: Art | string | null | undefined) => a === 'GV' || a === 'AO_GV';

export interface Sitzung {
  id: number; nr: string; jahr: number; lfd: number; titel: string; art: Art; art_text: string; reihe: 'VS' | 'GV';
  datum: string; beginn: string | null; ende: string | null; ort: string | null;
  /** Link zur Online-Teilnahme (z. B. Teams): aus der Veranstaltung, sonst aus der Sitzung */
  online_link: string | null;
  status: Status; status_text: string; leitung: string | null; protokoll_von: string | null; bemerkung: string | null; importiert: boolean;
  freigegeben_am: string | null; freigegeben_von: string | null; geaendert_am: string; geaendert_von: string | null; event: EventKurz | null;
}
export interface SitzungZeile extends Sitzung { tops: number; beschluesse: number; aufgaben_offen: number; anlagen: number; anwesend: number; vorstand: number }
export interface Teilnehmer { id: number; adrnr: string | null; name: string; rolle: string | null; art: 'VORSTAND' | 'GAST'; status: Teilnahme; rueckmeldung: string | null }
export interface Eintrag {
  /** FOLIE: Folie für die Präsentation in der Sitzung – `text` ist der Folientitel, Inhalt in `folie` */
  id: number; top_id: number; pos: number; art: 'BESCHLUSS' | 'AUFGABE' | 'INFO' | 'FOLIE'; text: string;
  nr: string | null; ja: number | null; nein: number | null; enthaltung: number | null; ergebnis: Ergebnis | null;
  verantwortlich: string | null; faellig: string | null; erledigt_am: string | null; erledigt_von: string | null;
  folie: FolieDaten | null;
  /** Art AUFGABE: die vollwertige Aufgabe am Thema zu dieser Protokollzeile; null = nur Protokollzeile (alt oder „Präsentation“) */
  schritt_id?: number | null;
  /** Kurztext der Folie mit Titeln aus dem Katalog („L06 · 3 Kennzahlen + Diagramm · A Mitglieder gesamt · …“) */
  folie_kurz: string | null;
  /** wer hat erfasst bzw. zuletzt inhaltlich geändert, und wann */
  erstellt_am: string | null; erstellt_von: string | null; geaendert_am: string | null; geaendert_von: string | null;
  /** aus einem Umlaufbeschluss übertragen: Umlauf und Thema (Anlagen, Anmerkungen, Stimmen) aus dem TOP erreichbar */
  umlauf?: { id: number; thema_id: number; titel: string } | null;
}
export const EINTRAG_ART_TEXT: Record<Eintrag['art'], string> = { BESCHLUSS: 'Beschluss', AUFGABE: 'Aufgabe', INFO: 'Info', FOLIE: 'Folie' };
export interface Top {
  id: number; pos: number; nr: number; titel: string; verantwortlich: string | null; text: string | null; status: 'OFFEN' | 'ERLEDIGT' | 'VERTAGT'; eintraege: Eintrag[];
  /** aus dem Themenparkplatz */
  thema_id: number | null;
  /** Projekt des Themas (Issue 692) */
  projekt: ProjektKurz | null;
  /** Projekt ist noch beantragt und es gibt einen Beschluss dazu: Entscheidung steht aus */
  projekt_entscheidung?: import('../../server/vorstand/projekt-beschluss').ProjektEntscheidung | null;
  /** Ressort des Themas (Issue 687) mit der Person, die heute handelt */
  ressort: { id: number; name: string; handelt_adrnr: string | null; handelt: string | null; vertretung_aktiv: boolean } | null;
  /** geplante Dauer in Minuten */
  dauer_min: number | null;
  /** Verlauf über mehrere Sitzungen: frühere und spätere Behandlungen desselben Themas */
  kette: number; verlauf_vorher: VerlaufPunkt[]; verlauf_nachher: VerlaufPunkt[];
}
/** Behandlung eines Themas in einer Sitzung (Verlauf) */
export interface VerlaufPunkt {
  top_id: number; sitzung_id: number; sitzung_nr: string; sitzung_titel: string; sitzung_status: Status; sitzung_status_text: string;
  datum: string; titel: string; status: Top['status']; verantwortlich: string | null; text: string | null; eintraege: Eintrag[];
}
/** Punkt einer anderen Sitzung zur Auswahl beim Verketten */
export interface PunktWahl { id: number; titel: string; status: Top['status']; kette: number; gleichnamig: boolean; sitzung_id: number; sitzung_nr: string; datum: string }
export const TOP_STATUS_TEXT: Record<Top['status'], string> = { OFFEN: 'offen', ERLEDIGT: 'abgeschlossen', VERTAGT: 'vertagt' };
export interface Anlage {
  id: number; top_id: number | null; dateiname: string; mime: string; groesse: number; url: string | null; erstellt_am: string; erstellt_von: string | null; paperless_id?: number | null; ablage_fehler?: string | null;
  /** 'PROTOKOLL' = das in Paperless abgelegte Protokoll (jüngste Version, ältere über „Versionen“) */
  /** 'BILD' = in einer Folie hochgeladenes Bild (Ablage in Immich, sonst im Portal) */
  art?: 'PROTOKOLL' | 'BILD' | null;
  immich_id?: string | null;
}
export interface SitzungDetail extends Sitzung {
  teilnehmer: Teilnehmer[]; tops: Top[]; anlagen: Anlage[];
  beschlussfaehig: { anwesend: number; gesamt: number; ok: boolean | null };
  naechste: Status[]; pflege: boolean; freigabe: boolean;
}
export interface EventWahl { id: number; titel: string; kategorie: string; beginn: string; ort: string | null; abgesagt: boolean; sitzung_id: number | null }
export interface Uebersicht {
  sitzungen: SitzungZeile[]; jahre: number[];
  cfg: { gruppe_id: number | null; gruppe: string | null; automatisch: boolean; wahl_letzte: number; wahl_turnus: number; gv_frist_tage: number; gv_checkliste_id: number | null };
  vorstand: { adrnr: string; name: string; rolle: string | null }[];
  events: EventWahl[]; gruppen: { id: number; name: string; parent_id: number | null }[];
  status_text: Record<Status, string>; teilnahme_text: Record<Teilnahme, string>; pflege: boolean; freigabe: boolean;
  /** Themenparkplatz: geparkte Themen, davon verspätet (Beginn erreicht) und bald fällig (Beginn in 7 Tagen) */
  themen: { geparkt: number; verspaetet: number; bald: number };
  /** Checklistenschritte der Themen: offen, davon überfällig */
  schritte: { offen: number; ueberfaellig: number };
  /** Umlaufbeschlüsse: laufend, davon wartet auf meine Stimme, abgeschlossen und noch nicht im Protokoll */
  umlauf: { offen: number; meine: number; uebertrag: number };
  /** Kacheln: unabhängig von Suche und Jahresfilter der Liste (nur Beschlüsse im gewählten Jahr) */
  kennzahlen: { naechste: SitzungZeile | null; entwurf: number; aufgaben_offen: number; beschluesse: number };
}
export interface BeschlussZeile extends Eintrag { sitzung_id: number; sitzung_nr: string; sitzung_titel: string; datum: string; top: string }
export interface AufgabeZeile extends Eintrag { sitzung_id: number; sitzung_nr: string; datum: string; top: string; stand: Stand }

// ---------------------------------------------------------------- Themenparkplatz
export type ThemaStand = 'GEPARKT' | 'EINGEPLANT' | 'BESPROCHEN' | 'ABGESCHLOSSEN' | 'ZUSAMMENGEFUEHRT';
export interface ThemaAnlage { id: number; dateiname: string; mime: string; groesse: number; url: string | null; erstellt_am: string; erstellt_von: string | null; schritt_id: number | null; paperless_id?: number | null; ablage_fehler?: string | null }
export interface ThemaTeil {
  id: number; titel: string; beschreibung: string | null; einreicher: string; anlagen: ThemaAnlage[];
  schritte_stand: { gesamt: number; erledigt: number; offen: number; ueberfaellig: number }; am: string | null; von: string | null;
}
export interface Thema {
  id: number; titel: string; beschreibung: string | null; prioritaet: 1 | 2 | 3; prioritaet_text: string;
  einreicher: string; eigenes: boolean; von: string; bis: string; helfer_info: string | null; dauer_min: number | null;
  /** Projekt aus der App Projekte (Issue 692) – gilt auch für den Tagesordnungspunkt */
  projekt: ProjektKurz | null;
  projekt_entscheidung?: import('../../server/vorstand/projekt-beschluss').ProjektEntscheidung | null;
  /** Checklistenthema (Issue 713): nur aus einer Checkliste entstanden, steht (noch) nicht im Themenparkplatz */
  nur_checkliste?: boolean;
  schritte_stand: { gesamt: number; erledigt: number; offen: number; ueberfaellig: number };
  stand: ThemaStand; stand_text: string; ueberfaellig: boolean; frist: 'VERSPAETET' | 'BALD' | null;
  sitzung: { id: number; nr: string; datum: string; status: Status; top_id: number | null; vertagt: boolean } | null;
  abgeschlossen_am: string | null; abgeschlossen_von: string | null; abschluss_grund: string | null;
  anlagen: ThemaAnlage[];
  /** in dieses Hauptthema zusammengeführt bzw. hierher zusammengeführte Themen */
  zusammengefuehrt_in: { id: number; titel: string; am: string | null; von: string | null } | null; teile: ThemaTeil[];
  /** Zuständigkeit (Issue 687): Ressort, voraussichtlicher Betrag und wer darüber entscheidet */
  ressort: { id: number; name: string; adrnr: string | null; zustaendig: string | null; vertretung_adrnr: string | null; vertretung: string | null; grenze: number | null;
    handelt_adrnr: string | null; handelt: string | null; vertretung_aktiv: boolean } | null;
  betrag: number | null; entscheidung: { stufe: 'RESSORT' | 'UMLAUF' | 'SITZUNG'; text: string } | null;
  /** laufender oder letzter Umlaufbeschluss zu diesem Thema */
  umlauf: { id: number; status: 'OFFEN' | 'ANGENOMMEN' | 'NICHT_ZUSTANDE' | 'SITZUNG' | 'ZURUECKGEZOGEN'; nr: string | null; frist: string } | null;
  kette: number | null; verlauf?: VerlaufPunkt[]; erstellt_am: string; erstellt_von: string | null; geaendert_am: string; geaendert_von: string | null;
}
// ---------------------------------------------------------------- Checklistenschritte und Anmerkungen (Themenparkplatz)
export type SchrittStatus = 'OFFEN' | 'IN_ARBEIT' | 'ERLEDIGT' | 'ENTFAELLT';
export type SchrittArt = 'VORSTAND' | 'HELFER' | 'EXTERN';
export interface SchrittAnlage { id: number; dateiname: string; groesse: number; url: string | null; erstellt_am: string; erstellt_von: string | null; paperless_id?: number | null; ablage_fehler?: string | null }
export interface Schritt {
  id: number; thema_id: number; thema_titel: string; pos: number; titel: string; beschreibung: string | null;
  art: SchrittArt; art_text: string; adrnr: string | null; verantwortlich: string; login: boolean;
  betreuer: string | null; faellig: string | null; status: SchrittStatus; status_text: string; frist: 'UEBERFAELLIG' | 'BALD' | null;
  erledigt_am: string | null; erledigt_von: string | null; sitzung: { id: number; nr: string } | null; beschluss: string | null; vorlage_id: number | null;
  anlagen: SchrittAnlage[]; benachrichtigt_am: string | null;
  /** Projekt (Issue 692): vom Thema geerbt, änderbar */
  projekt: ProjektKurz | null;
  /** Fortschritt in % (Vorgang im Projekt) und ob die Aufgabe nur im Projekt angelegt wurde (Projektthema) */
  fertig?: number; nur_projekt?: boolean;
  /** nur aus einer Checkliste entstanden (Checklistenthema, nicht im Themenparkplatz – Issue 713); Herkunft aus einer Checkliste */
  nur_checkliste?: boolean; checkliste?: { id: number; titel: string; bezug_id: number | null } | null;
  /** eine Aufgabenliste: Herkunft, Gruppe für „nach Thema“ („Ohne Thema“ für frei angelegte), Ressort des Themas */
  herkunft?: { art: 'SITZUNG' | 'PROJEKT' | 'CHECKLISTE' | 'FREI' | 'THEMA'; text: string }; gruppe?: string; ressort?: string | null;
  /** geschätzter Aufwand in Stunden (Kapazitätsplanung); leer = Pauschale */
  aufwand?: number | null;
  /** Plan/Ist im Projekt: Planstunden aus dem Ressourcenplan, bestätigte Stunden */
  stunden?: { plan: number; ist: number } | null;
  link?: string | null; link_bis?: string | null; whatsapp?: string | null; email?: boolean;
  /** Antworten zum Schritt (ohne Systemeinträge) und davon neu seit dem letzten Öffnen */
  antworten?: number; neu?: number;
}
export interface Anmerkung {
  id: number; thema_id: number; schritt_id: number | null; schritt_titel: string | null;
  art: 'NOTIZ' | 'SYSTEM' | 'KORREKTUR' | 'RUECKNAHME'; sichtbarkeit: 'INTERN' | 'GETEILT'; text: string; bezug_id: number | null;
  weg: 'PORTAL' | 'LINK' | 'SYSTEM'; erstellt_am: string; erstellt_von: string; zurueckgenommen: boolean; korrekturen: number[]; eigene?: boolean;
}
export interface Pruefung { ok: boolean; anzahl: number; fehler_ab: number | null }
export interface ThemaDetail extends Thema { schritte: Schritt[]; schritte_pflege: boolean; anmerkungen: Anmerkung[]; pruefung: Pruefung; weg?: import('../../server/vorstand/weg-regeln').WegStation[] }
export interface PersonWahl { adrnr: string; name: string; login: boolean; rolle?: string | null }
export const SCHRITT_STATUS_TEXT: Record<SchrittStatus, string> = { OFFEN: 'offen', IN_ARBEIT: 'in Arbeit', ERLEDIGT: 'erledigt', ENTFAELLT: 'entfällt' };
export const SCHRITT_STATE: Record<SchrittStatus, 'None' | 'Information' | 'Positive' | 'Indication05'> = {
  OFFEN: 'None', IN_ARBEIT: 'Information', ERLEDIGT: 'Positive', ENTFAELLT: 'Indication05',
};
/** Datum und Uhrzeit für den Verlauf: „08.12.2026 09:22“ */
export const zeitpunkt = (iso: string) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });

/** Zuständigkeiten (Reiter „Zuständigkeiten“, Ressorts.tsx) */
export interface Ressort {
  id: number; name: string; beschreibung: string | null; position: number; aktiv: boolean; adrnr: string | null; zustaendig: string | null; rolle: string | null;
  vertretung_adrnr: string | null; vertretung: string | null; betrag_max: number | null; grenze: number | null; hinweis: string | null; themen_offen: number;
  /** Abwesenheit der zuständigen Person: in dieser Zeit handelt die Vertretung */
  abwesend_von: string | null; abwesend_bis: string | null; vertretung_aktiv: boolean; handelt_adrnr: string | null; handelt: string | null;
}
export interface RessortDaten { ressorts: Ressort[]; grenzen: { ressort: number | null; umlauf: number | null }; pflege: boolean; /** Ressorts, in denen ich zuständig bin oder vertrete */ mein?: number[]; vorstand: { adrnr: string; name: string; rolle: string | null }[] }
export interface ThemenDaten { themen: Thema[]; vorstand: string[]; ich: string; pflege: boolean; freigabe: boolean }
export const PRIO_STATE: Record<number, 'Negative' | 'Critical' | 'None'> = { 1: 'Negative', 2: 'Critical', 3: 'None' };
export const THEMA_STATE: Record<ThemaStand, 'None' | 'Information' | 'Positive' | 'Indication05' | 'Indication07'> = {
  GEPARKT: 'None', EINGEPLANT: 'Information', BESPROCHEN: 'Positive', ABGESCHLOSSEN: 'Indication05', ZUSAMMENGEFUEHRT: 'Indication07',
};
/** „01.03.–30.04.2087“ */
export const zeitraum = (von: string, bis: string) => {
  const d = (x: string) => `${x.slice(8, 10)}.${x.slice(5, 7)}.`;
  return von === bis ? `${d(von)}${von.slice(0, 4)}` : `${d(von)}${von.slice(0, 4) === bis.slice(0, 4) ? '' : von.slice(0, 4)}–${d(bis)}${bis.slice(0, 4)}`;
};

export const STATUS_STATE: Record<Status, 'None' | 'Information' | 'Critical' | 'Positive'> = {
  GEPLANT: 'None', LAEUFT: 'Information', ENTWURF: 'Critical', FREIGEGEBEN: 'Positive',
};
export const STAND_STATE: Record<Stand, 'Positive' | 'Negative' | 'Critical' | 'None'> = { ERLEDIGT: 'Positive', UEBERFAELLIG: 'Negative', BALD: 'Critical', OFFEN: 'None' };
export const STAND_TEXT: Record<Stand, string> = { ERLEDIGT: 'erledigt', UEBERFAELLIG: 'überfällig', BALD: 'bald fällig', OFFEN: 'offen' };

export const uhrzeit = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
export const tagIso = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
/** „25.11.2026 14:05“ (Europe/Berlin) */
export const datumZeit = (iso: string) => new Date(iso).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
/** Erfasser und letzte Änderung eines Eintrags: „Torsten Laub · 25.11.2026 14:05 · geändert 26.11.2026 09:10 von Erika Muster“ */
export function erfasstText(e: { erstellt_am: string | null; erstellt_von: string | null; geaendert_am: string | null; geaendert_von: string | null }): string {
  const teile = [e.erstellt_von, e.erstellt_am && datumZeit(e.erstellt_am)].filter(Boolean);
  if (e.geaendert_am) teile.push(`geändert ${datumZeit(e.geaendert_am)}${e.geaendert_von && e.geaendert_von !== e.erstellt_von ? ` von ${e.geaendert_von}` : ''}`);
  return teile.join(' · ');
}
export const abstimmung = (e: { ja: number | null; nein: number | null; enthaltung: number | null; ergebnis: Ergebnis | null }) => {
  const z = [e.ja != null && `Ja ${e.ja}`, e.nein != null && `Nein ${e.nein}`, e.enthaltung != null && `Enth. ${e.enthaltung}`].filter(Boolean).join(' · ');
  return z;
};

// ---------------------------------------------------------------- Generalversammlung und Einladung
export interface EhrungVorschlag { adrnr: string; name: string; mitglnrn: string; jahre: number; datum: string; eintritt: string; geehrt_am: string | null }
export interface ChecklistenSchritt {
  id: number; titel: string; beschreibung: string | null; verantwortlich: string | null; termin_text: string; ebene: number; nr: string; blatt: boolean;
  faellig: string | null; stand: 'ERLEDIGT' | 'UEBERFAELLIG' | 'BALD' | 'OFFEN' | string; erledigt: { am: string; von: string | null; notiz: string | null } | null;
}
export interface EinladungStand {
  id: number; betreff: string; status: string; hinweis: string | null; geplant_am: string | null; geplant_von: string | null;
  gesendet_am: string | null; gesendet_von: string | null;
  zaehler: { gesamt: number; gesendet: number; offen: number; fehler: number; ohne_mail: number; unzustellbar: number } | null;
}
export interface GvDaten {
  gv: boolean;
  ehrungen: { zeitraum: { von: string; bis: string }; letzte_gv: { id: number; nr: string; datum: string } | null; vorschlaege: EhrungVorschlag[]; vermerkbar: boolean } | null;
  checkliste: { checkliste_id: number; titel: string; bezug_id: number; schritte: ChecklistenSchritt[]; fortschritt: { erledigt: number; gesamt: number } } | null;
  einladung: { vorschlag: { betreff: string; text: string; an: 'MITGLIEDER' | 'TEILNEHMER' }; rundschreiben: EinladungStand | null; frist_tage: number; datum: string };
  darf: { ehren: boolean; einladen: boolean; senden: boolean; rundschreiben: boolean };
}

/** Wahljahr im Turnus ab der letzten Wahl (wie server/vorstand/regeln.ts) */
type Turnus = { wahl_letzte: number; wahl_turnus: number };
const istWahljahr = (jahr: number, w: Turnus) => { const t = Math.max(1, w.wahl_turnus); return (((jahr - w.wahl_letzte) % t) + t) % t === 0; };
export const wahljahr = Object.assign(istWahljahr, {
  naechstes: (jahr: number, w: Turnus) => { let j = jahr; while (!istWahljahr(j, w)) j++; return j; },
});
