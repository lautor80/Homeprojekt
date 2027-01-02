/**
 * E-Mail-Texte des Vereins vorbelegen (#232): Administration → Einstellungen → TC Oberthal → E-Mail-Texte.
 *
 * Jeder Anlass, zu dem das Portal eine E-Mail verschickt, steht hier im Verzeichnis – mit Standardtext und den
 * Platzhaltern, die beim Versand ersetzt werden. Legt der Verein einen eigenen Text fest (tco.mailtexte), gilt dieser:
 * als fester Text automatischer E-Mails und als Vorbelegung dort, wo der Text vor dem Senden noch änderbar ist
 * (Einladung, Zugangslink). Ohne eigenen Text bleibt alles wie bisher.
 *
 * Neuer Anlass: hier eintragen und an der Sendestelle mailtext() bzw. mailtextEigen() verwenden.
 */
import { BusinessError } from '../../../server/src/errors.js';
import type { Db, Verein } from './verein.js';
import type { Art } from './mitglieder/pdf.js';
import { mailText as unterlagenText, unterlagenZeilen } from './mitglieder/dokumente.js';
import { einladungVorlage } from './mitglieder/einladung.js';
import { vorlage as zugangVorlage } from './mitglieder/zugangslink.js';
import { mailTexte as hallenrechnungText } from './halle/versand.js';
import { ABSCHLUSS_MAILTEXT, MAHN_MAILTEXTE } from './mahnung/logik.js';
import { GRUSS_PLATZHALTER, GRUSS_VORLAGEN, VORLAGE_SCHLUESSEL, type VorlageArt } from './jubilaeen/grusskarte.js';

export interface MailVorlage { betreff: string; text: string }
export interface MailtextDef {
  schluessel: string;
  /** Fachbereich, unter dem der Text in den Einstellungen steht */
  bereich: string;
  name: string;
  /** wann die E-Mail verschickt wird */
  wann: string;
  /** Platzhalter (ohne Klammern) → Bedeutung */
  platzhalter: Record<string, string>;
  /** Platzhalter, die im Text stehen müssen, damit die E-Mail ihren Zweck erfüllt (z. B. der persönliche Link) */
  pflicht?: string[];
  standard: (v: Verein) => MailVorlage;
}

/** Standardtext der abgelehnten Kündigung – mit Platzhaltern */
export const kuendigungAbgelehntVorlage = (v: Verein): MailVorlage => ({
  betreff: `${v.name}: Deine Kündigung vom {Eingang}`,
  text: `Hallo {Vorname},\n\ndeine Kündigung vom {Eingang} konnten wir nicht freigeben.\n\nEingereicht: {Eingereicht}\nGrund: {Grund}\n\nBei Fragen melde dich bitte beim Vorstand.\n\n${v.name}`,
});

/** Ablehnung eines Beitragswechsels bzw. Jugendtrainings aus „Meine Mitgliedschaft“ */
export const aenderungAbgelehntVorlage = (v: Verein): MailVorlage => ({
  betreff: `${v.name}: Dein Antrag vom {Eingang} ({Vorgang})`,
  text: `Hallo {Vorname},\n\ndeinen Antrag vom {Eingang} ({Vorgang}) konnten wir nicht freigeben.\n\nEingereicht: {Eingereicht}\nGrund: {Grund}\n\nAn deiner Mitgliedschaft hat sich nichts geändert. Bei Fragen melde dich bitte beim Vorstand.\n\n${v.name}`,
});

/** Standardtext der Einladung zu einer Veranstaltung (Vereinskalender → Veranstaltung → Einladen) – mit Platzhaltern */
export const kalenderEinladungVorlage = (v: Verein): MailVorlage => ({
  betreff: `${v.name}: Einladung – {Titel}`,
  text: 'Hallo {Vorname},\n\nwir laden herzlich ein:\n\n{Titel}\n{Termin}\n{Ort}\n\n{Anmeldeschluss}\n\n'
    + 'Über diesen Link meldest du dich im Vereinsportal an oder ab:\n\n{Link}\n\n{Zugang}\n\n'
    + `Viele Grüße\n${v.ansprechpartner || v.name}`,
});

/**
 * Standardtext zum Vertragsangebot (#12) – ohne persönliche Daten außer der Anrede; fehlt {Link} im angepassten Text,
 * hängt die Sendestelle den Link an (antrag/routes.ts).
 */
export const ANGEBOT_MAIL_VORLAGE: MailVorlage = {
  betreff: '{Verein}: Dein persönlicher Mitgliedsantrag',
  text: 'Hallo {Name},\n\nwir haben deinen Mitgliedsantrag mit dem vorgeschlagenen Vertrag bereits vorbereitet. '
    + 'Alle Angaben sind bereits eingetragen – bitte prüfen und bestätigen (ist noch keine Bankverbindung hinterlegt, ergänze sie für das SEPA-Lastschriftmandat):\n\n'
    + '{Link}\n\n'
    + 'Zum Öffnen gib dein Geburtsdatum ein. Der Link ist persönlich, gilt bis {GueltigBis} und kann nur einmal verwendet werden. '
    + 'Deine Daten stehen nicht in dieser E-Mail; sie werden erst nach der Bestätigung über eine verschlüsselte Verbindung (HTTPS) angezeigt.\n\n'
    + 'Viele Grüße\n{Verein}',
};

/** Verzehr: gemeinsamer Betreff und Gruß der drei Belegtexte */
const VERZEHR = { Vorname: 'Vorname bzw. Name des Empfängers', Beleg: '„Verzehrbeleg“ bzw. „Verzehrabrechnung <Monat>“', Nummer: 'Belegnummer', Betrag: 'Betrag mit Währung' };
const verzehr = (v: Verein, satz: string): MailVorlage => ({
  betreff: `{Beleg} {Nummer} – ${v.name}`, text: `Hallo {Vorname},\n\n${satz}\n\nViele Grüße\n${v.ansprechpartner ?? v.name}`,
});

/** Rahmen für Benachrichtigungen, deren Nachricht der Vorgang vorgibt (Hallenschlüssel, Instandhaltung): Betreff und Gruß */
const rahmen = (schluessel: string, bereich: string, wann: string): MailtextDef => ({
  schluessel, bereich, name: 'Rahmen der Benachrichtigungen (Betreff und Gruß)', wann,
  platzhalter: { Betreff: 'Betreff der Benachrichtigung', Nachricht: 'Text der Benachrichtigung – gibt der Vorgang vor' },
  pflicht: ['Nachricht'], standard: (v) => ({ betreff: `${v.name}: {Betreff}`, text: `{Nachricht}\n\nViele Grüße\n${v.name}` }),
});

const UNTERLAGE = { Vorname: 'Vorname des Mitglieds', Unterlagen: 'Liste der Unterlagen mit ihren Links (leer, wenn die Unterlage als Anhang mitgeht)' };
const unterlage = (art: '' | '1' | '2' | '3' | '4' | '5', name: string, wann: string): MailtextDef => ({
  schluessel: `mitglied.unterlage.${art || '0'}`, bereich: 'Mitglieder', name, wann, platzhalter: UNTERLAGE,
  standard: (v) => unterlagenText(v, art, '{Vorname}', [], '{Unterlagen}'),
});

/** Platzhalter der E-Mails zu Aufgaben aus dem Themenparkplatz (Zuweisung, Erinnerung) */
const UMLAUF_PLATZHALTER: Record<string, string> = {
  Vorname: 'Vorname des Vorstandsmitglieds', Titel: 'Titel des Umlaufs', Beschluss: 'Wortlaut des Beschlusses', Begruendung: 'Begründung',
  Betrag: 'Betrag (oder „–“)', Frist: 'letzter Tag der Abstimmung (TT.MM.JJJJ)', Regel: 'Zweidrittelmehrheit', Antragsteller: 'wer den Umlauf gestartet hat',
  Link: 'Absprung zur Abstimmung im Portal', Ergebnis: 'Ergebnis (nur Ergebnis-Mail)', Nummer: 'Beschlussnummer, wenn angenommen', Stimmen: 'Stimmen mit Namen (nur Ergebnis-Mail)',
};
const UMFRAGE_PLATZHALTER: Record<string, string> = {
  Namen: 'Namen der Eingeladenen dieser Adresse (z. B. „Anna“ oder „Anna und Max“)', Titel: 'Titel der Umfrage', Einleitung: 'Einleitungstext der Umfrage',
  Frist: 'letzter Tag zum Antworten (TT.MM.JJJJ)', Anonym: 'Hinweis „anonym“ bzw. „namentlich“', Links: 'persönliche Links (je Person eine Zeile)',
};
const AUFGABE_PLATZHALTER: Record<string, string> = {
  Vorname: 'Vorname des Verantwortlichen', Schritt: 'Titel des Schritts', Thema: 'Titel des Themas', Termin: 'Termin (TT.MM.JJJJ) oder „ohne Termin“',
  Beschreibung: 'Beschreibung des Schritts', Info: 'Kurzinfo zum Thema für Helfer', Betreuer: 'wer die Aufgabe zugewiesen hat (Vorstand)',
  Zugang: 'Weg zur Aufgabe: mit Portalzugang „Meine Aufgaben“ plus persönlicher Link als Rückfallweg, sonst nur der Link',
  Link: 'persönlicher Link (ohne Anmeldung)',
};

/** Erinnerung an die Rückgabe des Hallenschlüssels – eine von drei Vorlagen, im Dialog vor dem Senden wählbar und änderbar */
const schluesselErinnerung = (art: 'ausgetreten' | 'hallennutzer' | 'inaktiv', name: string, anlass: string): MailtextDef => ({
  schluessel: `schluessel.erinnerung.${art}`, bereich: 'Hallenschlüssel', name: `Erinnerung an die Rückgabe: ${name}`,
  wann: 'Hallenschlüssel → Vorgang → An Rückgabe erinnern (Vorbelegung im Dialog, dort noch änderbar)',
  platzhalter: { Vorname: 'Vorname', Pfandsatz: 'Satz zum Pfand mit Betrag – leer, wenn kein Pfand hinterlegt ist', Absender: 'Vorname der Person, die die E-Mail sendet' },
  standard: () => ({
    betreff: 'Dein Hallenschlüssel',
    text: `Hallo {Vorname},\n\n${anlass} Brauchst du ihn noch oder möchtest du ihn zurückgeben?\n\nSchreib mir einfach kurz. {Pfandsatz}\n\nSportliche Grüße\n{Absender}\nTC Oberthal`,
  }),
});

export const MAILTEXTE: MailtextDef[] = [
  // (Namen und Standardtexte bewusst erst beim Aufruf ermittelt – das Verzeichnis hängt an keinem Ladezeitpunkt anderer Dateien)
  unterlage('1', 'Aufnahmebestätigung', 'Mitglieder → Unterlagen versenden; Übernahme eines Mitgliedsantrags'),
  unterlage('2', 'Mitgliederinformation', 'Mitglieder → Unterlagen versenden; nach Beitragswechsel und Anmeldung zum Jugendtraining'),
  unterlage('3', 'Mitgliedschaftsbestätigung', 'Mitglieder → Unterlagen versenden'),
  unterlage('4', 'Kündigungsbestätigung', 'nach der Freigabe einer Kündigung (Arbeitsvorrat → An das Mitglied senden); Austritt in der Mitgliederpflege'),
  unterlage('5', 'SEPA-Lastschriftmandat', 'Mitglieder → Unterlagen versenden'),
  unterlage('', 'Mitgliederunterlagen (mehrere oder ohne Art)', 'Mitglieder → Dokumente per E-Mail senden'),
  {
    schluessel: 'mitglied.kuendigung.abgelehnt', bereich: 'Mitglieder', name: 'Kündigung nicht freigegeben', wann: 'Arbeitsvorrat → Kündigung ablehnen',
    platzhalter: { Vorname: 'Vorname des Mitglieds', Eingang: 'Datum, an dem die Kündigung einging', Eingereicht: 'was gekündigt werden sollte', Grund: 'Grund der Ablehnung' },
    pflicht: ['Grund'], standard: (v) => kuendigungAbgelehntVorlage(v),
  },
  {
    schluessel: 'mitglied.aenderung.abgelehnt', bereich: 'Mitglieder', name: 'Beitragswechsel/Jugendtraining nicht freigegeben', wann: 'Arbeitsvorrat → Antrag ablehnen',
    platzhalter: { Vorname: 'Vorname des Mitglieds', Eingang: 'Datum, an dem der Antrag einging', Vorgang: 'Beitragswechsel oder Abschluss Jugendtraining', Eingereicht: 'was beantragt wurde', Grund: 'Grund der Ablehnung' },
    pflicht: ['Grund'], standard: (v) => aenderungAbgelehntVorlage(v),
  },
  {
    schluessel: 'mitglied.einladung', bereich: 'Zugang zum Portal', name: 'Einladung zum Vereinsportal',
    wann: 'Mitglieder → Einladen (Vorbelegung im Dialog, dort noch änderbar); Registrierung eines bekannten Mitglieds (fester Text)',
    platzhalter: { Vorname: 'Vorname', Name: 'Vor- und Nachname', Link: 'persönlicher Link', GueltigBis: 'Ende der Gültigkeit' },
    pflicht: ['Link'], standard: (v) => einladungVorlage(v),
  },
  {
    schluessel: 'mitglied.zugangslink', bereich: 'Zugang zum Portal', name: 'Zugangslink (neues Kennwort)',
    wann: 'Mitglieder → Zugangslinks senden (Vorbelegung im Dialog, dort noch änderbar)',
    platzhalter: { Vorname: 'Vorname', Name: 'Vor- und Nachname', Benutzername: 'Benutzername im Portal', Link: 'persönlicher Link', GueltigBis: 'Ende der Gültigkeit' },
    pflicht: ['Link'], standard: (v) => zugangVorlage(v),
  },
  // ---- Mitgliedsantrag (automatische E-Mails; die Werte setzt die Sendestelle in antrag/routes.ts)
  {
    schluessel: 'antrag.eingang', bereich: 'Mitgliedsantrag', name: 'Antrag eingegangen', wann: 'sofort nach dem Online-Mitgliedsantrag',
    platzhalter: { Name: 'Antragsteller bzw. Erziehungsberechtigte', Personen: 'Namen der angemeldeten Personen', Nummer: 'Antragsnummer' },
    standard: (v) => ({
      betreff: `${v.name}: Dein Mitgliedsantrag {Nummer} ist eingegangen`,
      text: 'Hallo {Name},\n\nvielen Dank für deinen Mitgliedsantrag ({Personen}). Deine Antragsnummer: {Nummer}.\n\n'
        + 'Der Vorstand prüft den Antrag. Nach der Aufnahme erhältst du eine Bestätigung und die Zugangsdaten zum Mitgliederportal per E-Mail.\n\n'
        + `Viele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'antrag.willkommen', bereich: 'Mitgliedsantrag', name: 'Antrag angenommen (Willkommen)', wann: 'Mitgliedsanträge → Übernehmen (neue Mitglieder)',
    platzhalter: { Name: 'Antragsteller', Nummer: 'Antragsnummer', Mitglieder: 'je Person eine Zeile „Name: Mitgliedsnummer …“', Mandat: 'Satz zum SEPA-Lastschriftmandat (leer ohne Mandat)' },
    standard: (v) => ({
      betreff: `${v.name}: Willkommen im Verein – dein Antrag {Nummer} ist angenommen`,
      text: 'Hallo {Name},\n\nherzlich willkommen! Dein Mitgliedsantrag {Nummer} wurde angenommen.\n\n{Mitglieder}\n\n{Mandat}\n\n'
        + `Die Zugänge zum Mitgliederportal erhältst du in separaten E-Mails.\n\nViele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'antrag.aenderung', bereich: 'Mitgliedsantrag', name: 'Vertragsänderung bestätigt', wann: 'Mitgliedsanträge → Übernehmen (nur bestehende Mitglieder)',
    platzhalter: { Name: 'Antragsteller', Nummer: 'Antragsnummer', Mitglieder: 'je Person eine Zeile „Name: Mitgliedsnummer …“', Mandat: 'Satz zum SEPA-Lastschriftmandat (leer ohne Mandat)' },
    standard: (v) => ({
      betreff: `${v.name}: Deine Vertragsänderung {Nummer} ist bestätigt`,
      text: `Hallo {Name},\n\nvielen Dank – deine Vertragsänderung {Nummer} wurde übernommen.\n\n{Mitglieder}\n\n{Mandat}\n\nViele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'einarbeitung.erinnerung', bereich: 'Mitgliedsantrag', name: 'Startplan: Erinnerung an offene Schritte',
    wann: 'Job „Startplan: automatisch abhaken und erinnern“ (Standard 14 und 42 Tage nach dem Start)',
    platzhalter: { Name: 'Name des Neumitglieds', Vorname: 'Vorname des Neumitglieds', Erledigt: 'Anzahl erledigter Schritte', Gesamt: 'Anzahl aller Schritte',
      Offen: 'je offenem Schritt eine Zeile mit Ansprechpartner', Link: 'Link zum Plan im Portal (leer ohne Portaladresse)' },
    standard: (v) => ({
      betreff: `${v.name}: Wie läuft dein Start im Verein?`,
      text: 'Hallo {Vorname},\n\nschön, dass du dabei bist! In deinem Startplan ({Name}) sind {Erledigt} von {Gesamt} Schritten erledigt. '
        + 'Offen ist noch:\n\n{Offen}\n\nZu jedem Schritt steht im Plan, wen du ansprechen kannst – einfach melden.\n\n{Link}\n\n'
        + `Viele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'antrag.abgelehnt', bereich: 'Mitgliedsantrag', name: 'Antrag abgelehnt', wann: 'Mitgliedsanträge → Ablehnen (mit E-Mail)',
    platzhalter: { Name: 'Antragsteller', Nummer: 'Antragsnummer', Begruendung: 'Zeile „Begründung: …“ (leer ohne Begründung)' },
    standard: (v) => ({
      betreff: `${v.name}: Dein Mitgliedsantrag {Nummer}`,
      text: 'Hallo {Name},\n\ndein Mitgliedsantrag {Nummer} konnte leider nicht angenommen werden.\n\n{Begruendung}\n\n'
        + `Bei Fragen wende dich bitte an den Vorstand.\n\nViele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'antrag.angebot', bereich: 'Mitgliedsantrag', name: 'Vertragsangebot',
    wann: 'Mitgliedsanträge → Vertragsangebot erstellen bzw. erneut senden (Vorbelegung im Dialog, dort noch änderbar)',
    platzhalter: { Name: 'Name des Empfängers', Link: 'persönlicher Link zum Angebot', GueltigBis: 'Ende der Gültigkeit', Verein: 'Name des Vereins' },
    pflicht: ['Link'], standard: () => ANGEBOT_MAIL_VORLAGE,
  },
  {
    schluessel: 'mitglied.startkennwort', bereich: 'Zugang zum Portal', name: 'Zugang mit Startkennwort',
    wann: 'Mitglieder → Benutzer anlegen mit E-Mail (wenn kein Kennwort-Link möglich ist)',
    platzhalter: { Name: 'Vor- und Nachname', Benutzername: 'Anmeldename', Kennwort: 'Startkennwort' },
    pflicht: ['Benutzername', 'Kennwort'],
    standard: (v) => ({
      betreff: `${v.name}: Dein Zugang zum Mitgliederportal`,
      text: 'Hallo {Name},\n\nfür dich wurde ein Zugang zum Mitgliederportal angelegt.\n\nAnmeldename: {Benutzername}\nStartkennwort: {Kennwort}\n\n'
        + 'Bitte melde dich an und vergib ein eigenes Kennwort. Unter „Meine Mitgliedschaft“ siehst und pflegst du deine Daten, '
        + `unter „Platz buchen“ reservierst du Hallen- und Freiplätze.\n\nViele Grüße\n${v.name}`,
    }),
  },
  // ---- Registrierung (platz/routes.ts)
  {
    schluessel: 'registrierung.eingegangen', bereich: 'Registrierung', name: 'Registrierung eingegangen', wann: 'nach einer Registrierung, die der Verein erst prüft',
    platzhalter: { Name: 'Vor- und Nachname', Benutzername: 'gewählter Benutzername', Pruefung: 'Satzanfang „Wir prüfen deine Mitgliedschaft“ bzw. „Wir prüfen deine Angaben“' },
    standard: (v) => ({
      betreff: `${v.name}: Deine Registrierung ist eingegangen`,
      text: 'Hallo {Name},\n\nvielen Dank für deine Registrierung (Benutzername {Benutzername}). {Pruefung} und benachrichtigen dich, sobald dein Zugang freigeschaltet ist.\n\n'
        + `Viele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'registrierung.bestaetigen', bereich: 'Registrierung', name: 'E-Mail-Adresse bestätigen (Hallennutzer)', wann: 'nach der Registrierung eines externen Hallennutzers; Mailprotokoll → Erneut senden',
    platzhalter: { Name: 'Vor- und Nachname', Benutzername: 'gewählter Benutzername', Stunden: 'Gültigkeit des Links in Stunden', Link: 'persönlicher Bestätigungslink' },
    pflicht: ['Link'],
    standard: (v) => ({
      betreff: `${v.name}: Bitte bestätige deine Registrierung`,
      text: 'Hallo {Name},\n\nvielen Dank für deine Registrierung (Benutzername {Benutzername}). '
        + 'Bitte bestätige deine E-Mail-Adresse über diesen Link ({Stunden} Stunden gültig):\n\n{Link}\n\n'
        + 'Danach ist dein Zugang sofort freigeschaltet und du kannst Hallen- und Freiplätze buchen.\n\n'
        + `Hast du dich nicht registriert, ignoriere diese E-Mail – ohne Bestätigung wird nichts angelegt.\n\nViele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'registrierung.freigeschaltet', bereich: 'Registrierung', name: 'Zugang freigeschaltet', wann: 'Registrierungen → Freischalten',
    platzhalter: {
      Name: 'Anzeigename', Adresse: '„ unter <Portal-Adresse>“ – mit führendem Leerzeichen, leer ohne Portal-Adresse',
      Kennwort: 'Satzende zum Kennwort (bisheriges EP3-Kennwort bzw. bei der Registrierung gewähltes)', Hinweis: 'Satz für Mitglieder bzw. für Hallennutzer',
    },
    standard: (v) => ({
      betreff: `${v.name}: Dein Zugang ist freigeschaltet`,
      text: `Hallo {Name},\n\ndein Zugang zum Portal ist freigeschaltet. Du kannst dich jetzt{Adresse} anmelden – {Kennwort}\n\n{Hinweis}\n\nViele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'registrierung.abgelehnt', bereich: 'Registrierung', name: 'Registrierung abgelehnt', wann: 'Registrierungen → Ablehnen',
    platzhalter: { Name: 'Anzeigename', Begruendung: 'Zeile „Begründung: …“ (leer ohne Begründung)' },
    standard: (v) => ({
      betreff: `${v.name}: Deine Registrierung`,
      text: 'Hallo {Name},\n\ndeine Registrierung konnte leider nicht freigeschaltet werden.\n\n{Begruendung}\n\n'
        + `Bei Fragen wende dich bitte an den Verein.\n\nViele Grüße\n${v.name}`,
    }),
  },
  // ---- Schnuppertraining (schnupper/routes.ts)
  {
    schluessel: 'schnupper.eingang', bereich: 'Schnuppertraining', name: 'Anmeldung eingegangen', wann: 'sofort nach der Online-Anmeldung zum Schnuppertraining',
    platzhalter: { Name: 'Vorname bzw. Erziehungsberechtigte', Kind: '„ von <Vorname Nachname>“ – mit führendem Leerzeichen, leer bei eigener Anmeldung', Einheiten: 'Zahl der kostenlosen Einheiten', Nummer: 'Nummer der Anmeldung' },
    standard: (v) => ({
      betreff: `${v.name}: Deine Anmeldung zum Schnuppertraining ({Nummer})`,
      text: 'Hallo {Name},\n\nvielen Dank für die Anmeldung{Kind} zum Schnuppertraining.\n\n'
        + 'Wir bieten {Einheiten} Einheiten Schnuppertraining kostenlos an. Einer unserer Vereinstrainer meldet sich in den nächsten Tagen, '
        + 'um einen Termin abzustimmen. Danach bieten wir gerne an, einer Trainingsgruppe beizutreten.\n\n'
        + 'Die Kontaktdaten nutzen wir nur für die Kontaktaufnahme zum Schnuppertraining.\n\n'
        + `Viele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'schnupper.beitritt', bereich: 'Schnuppertraining', name: 'Beitrittslink nach dem Schnuppertraining', wann: 'Schnuppertraining → Beitrittslink senden',
    platzhalter: { Name: 'Vorname bzw. Erziehungsberechtigte', Dabei: '„du beim Schnuppertraining dabei warst“ bzw. „<Vorname> beim Schnuppertraining dabei war“', Link: 'persönlicher Beitrittslink' },
    pflicht: ['Link'],
    standard: (v) => ({
      betreff: `${v.name}: Jetzt Mitglied werden`,
      text: 'Hallo {Name},\n\nschön, dass {Dabei}! '
        + 'Wenn es gefallen hat, geht die Anmeldung als Mitglied (und zu einer Trainingsgruppe) ganz einfach – die bekannten Angaben sind schon eingetragen:\n\n'
        + `{Link}\n\nViele Grüße\n${v.name}`,
    }),
  },
  // ---- Tennishalle
  {
    schluessel: 'halle.rechnung', bereich: 'Tennishalle', name: 'Hallenrechnung',
    wann: 'Hallenrechnungen → per E-Mail senden und Sammelversand (Vorbelegung im Dialog, dort noch änderbar) sowie der Job „Sammelversand per E-Mail“ (fester Text). Der Standardtext unterscheidet eine und mehrere Rechnungen; ein eigener Text gilt für beides',
    platzhalter: { Vorname: 'Vorname (ohne Angabe „zusammen“)', Rechnungsnummer: 'Rechnungsnummer(n), mit Komma getrennt', Download: 'Satz mit dem Link zum Herunterladen (leer ohne Link, z. B. im Sammelversand)' },
    pflicht: ['Rechnungsnummer'], standard: (v) => hallenrechnungText(v, '{Vorname}', ['{Rechnungsnummer}'], null, '{Download}'),
  },
  {
    schluessel: 'halle.abo', bereich: 'Tennishalle', name: 'Hallenabo: Rahmen der Benachrichtigungen (Anrede und Gruß)',
    wann: 'Hallenabo: Bestätigung anfordern, Erinnerung, frei gewordene Stunde – die Nachricht selbst gibt der Vorgang vor',
    platzhalter: { Betreff: 'Betreff der Benachrichtigung', Name: 'Name des Abonnenten bzw. Interessenten', Nachricht: 'Text der Benachrichtigung', Portal: 'Zeile „Zum Portal: …“ (leer ohne Portal-Adresse)' },
    pflicht: ['Nachricht'], standard: (v) => ({ betreff: '{Betreff}', text: `Hallo {Name},\n\n{Nachricht}\n\n{Portal}\n\nSportliche Grüße\n${v.name}` }),
  },
  {
    schluessel: 'platz.nachricht', bereich: 'Tennishalle', name: 'Platz buchen: Rahmen der Benachrichtigungen (Anrede und Gruß)',
    wann: 'Platz buchen: Bestätigung, Erinnerung, Absage oder Verlegung durch den Verein – ob und wann, steht unter „Platzbuchung: Benachrichtigungen“; die Nachricht selbst gibt der Anlass vor',
    platzhalter: { Betreff: 'Betreff der Benachrichtigung', Name: 'Name des Buchenden', Nachricht: 'Text der Benachrichtigung', Portal: 'Zeile „Zum Portal: …“ (leer ohne Portal-Adresse)' },
    pflicht: ['Nachricht'], standard: (v) => ({ betreff: '{Betreff}', text: `Hallo {Name},\n\n{Nachricht}\n\n{Portal}\n\nSportliche Grüße\n${v.name}` }),
  },
  {
    schluessel: 'gutschein.bestellt', bereich: 'Tennishalle', name: 'Gutschein bestellt: Zahlungsdaten und Rechnung',
    wann: 'Meine Gutscheine → „Bestellen und überweisen“, sofort nach der Bestellung – wenn unter Online-Zahlung → Gutscheine eingeschaltet – oder von Hand im Gutschein; die Rechnung hängt als PDF an',
    platzhalter: { Name: 'Name des Käufers', Gutschein: 'Art und Nummer, z. B. „Gutschein G-2026-004“', Wert: 'Wert in Euro bzw. Stunden', Rechnungsnummer: 'Nummer der Rechnung', Zahlungsdaten: 'Empfänger, IBAN, BIC, Betrag und Verwendungszweck (je eine Zeile)', Rechnung: 'Satz zur angehängten Rechnung (leer, wenn sie fehlt)', Danach: 'Satz, wie der Käufer den Gutschein bekommt (zweite E-Mail bzw. im Portal)', Portal: 'Zeile mit dem Link ins Portal (leer ohne Portal-Adresse)' },
    pflicht: ['Zahlungsdaten'],
    standard: (v) => ({
      betreff: '{Gutschein} bestellt – bitte überweisen',
      text: 'Hallo {Name},\n\ndanke für deine Bestellung: {Gutschein} über {Wert}.\n\nBitte überweise den Betrag mit diesen Angaben:\n\n{Zahlungsdaten}\n\n{Rechnung}\n\n'
        + `{Gutschein} gilt, sobald dein Geld bei uns eingegangen ist. {Danach}\n\n{Portal}\n\nSportliche Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'gutschein.gueltig', bereich: 'Tennishalle', name: 'Gutschein bezahlt: Einlösecode und PDF',
    wann: 'Rund 15 bis 25 Minuten nach dem Zahlungseingang (Überweisung im FI-Beleg zugeordnet oder online bezahlt) – wenn unter Online-Zahlung → Gutscheine eingeschaltet; der Gutschein hängt als PDF an, außer er ist „für mich“ gekauft',
    platzhalter: { Name: 'Name des Käufers', Gutschein: 'Art und Nummer, z. B. „Gutschein G-2026-004“', Wert: 'Wert in Euro bzw. Stunden', GueltigBis: 'letzter Gültigkeitstag', Einloesen: 'Einlösecode mit Hinweisen – bei „für mich“ gekauften der Satz, dass das Guthaben gutgeschrieben ist', Portal: 'Zeile mit dem Link ins Portal (leer ohne Portal-Adresse)' },
    pflicht: ['Einloesen'],
    standard: (v) => ({
      betreff: '{Gutschein} ist bezahlt und gültig',
      text: `Hallo {Name},\n\ndanke, deine Zahlung ist eingegangen. {Gutschein} über {Wert} ist jetzt gültig, und zwar bis {GueltigBis}.\n\n{Einloesen}\n\n{Portal}\n\nSportliche Grüße\n${v.name}`,
    }),
  },
  // ---- Finanzen (zuwendung/routes.ts)
  {
    schluessel: 'zuwendung.bestaetigung', bereich: 'Finanzen', name: 'Zuwendungsbestätigung', wann: 'Zuwendungsbestätigungen → per E-Mail senden (einzeln und im Jahreslauf); die Bestätigung hängt als PDF an',
    platzhalter: { Name: 'Name des Spenders', Nummer: 'Nummer der Bestätigung', Jahr: 'Jahr der Zuwendung', Art: '„Einzelbestätigung“ bzw. „Sammelbestätigung“', Betrag: 'bestätigter Betrag mit Währung', Datum: 'Datum der Ausstellung' },
    standard: (v) => ({
      betreff: `${v.name}: Deine Zuwendungsbestätigung {Jahr}`,
      text: 'Hallo {Name},\n\nherzlichen Dank für deine Spende. Im Anhang erhältst du die Zuwendungsbestätigung {Nummer} ({Art}) über {Betrag} zur Vorlage beim Finanzamt.\n\n'
        + `Bitte bewahre die Bestätigung auf; das Finanzamt kann sie anfordern.\n\nViele Grüße\n${v.ansprechpartner || v.name}`,
    }),
  },
  // ---- Vorstand: Aufgaben aus dem Themenparkplatz (vorstand/schritte-routes.ts)
  {
    schluessel: 'vorstand.aufgabe.zugewiesen', bereich: 'Vorstand', name: 'Aufgabe zugewiesen',
    wann: 'Vorstandssitzungen → Thema → Schritt anlegen bzw. neuer Verantwortlicher (mit „benachrichtigen“) oder „Benachrichtigen“ am Schritt',
    platzhalter: AUFGABE_PLATZHALTER, pflicht: ['Zugang'],
    standard: (v) => ({
      betreff: `${v.name}: Aufgabe „{Schritt}“`,
      text: 'Hallo {Vorname},\n\nfür das Thema „{Thema}“ übernimmst du eine Aufgabe für den Vorstand:\n\n{Schritt}\nTermin: {Termin}\n\n{Beschreibung}\n\n{Info}\n\n'
        + 'Hier siehst du die Aufgabe, kannst den Stand melden und eine Anmerkung schreiben:\n{Zugang}\n\nBei Fragen hilft dir {Betreuer}.\n\n'
        + `Vielen Dank!\n${v.name}`,
    }),
  },
  {
    schluessel: 'vorstand.aufgabe.erinnerung', bereich: 'Vorstand', name: 'Erinnerung an eine Aufgabe',
    wann: 'Job „Erinnerung an Aufgaben aus dem Themenparkplatz“: Termin in höchstens drei Tagen oder überschritten (überfällig mit Kopie an den Betreuer)',
    platzhalter: AUFGABE_PLATZHALTER, pflicht: ['Zugang'],
    standard: (v) => ({
      betreff: `${v.name}: Erinnerung – „{Schritt}“ bis {Termin}`,
      text: 'Hallo {Vorname},\n\nkurze Erinnerung an deine Aufgabe „{Schritt}“ (Thema „{Thema}“), Termin {Termin}.\n\n'
        + 'Ist sie schon erledigt? Dann melde es bitte kurz – sonst gern eine Anmerkung zum Stand:\n{Zugang}\n\nBei Fragen hilft dir {Betreuer}.\n\n'
        + `Viele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'vorstand.aufgabe.erledigt', bereich: 'Vorstand', name: 'Aufgabe erledigt (an den Betreuer)',
    wann: 'der Verantwortliche meldet einen Schritt über „Meine Aufgaben“ oder seinen Link als erledigt',
    platzhalter: { Schritt: 'Titel des Schritts', Thema: 'Titel des Themas', Verantwortlich: 'wer die Aufgabe hatte', Termin: 'Termin (TT.MM.JJJJ)', Status: 'neuer Stand', Link: 'Absprung zu den Aufgaben im Portal' },
    standard: (v) => ({
      betreff: `${v.name}: erledigt – „{Schritt}“`,
      text: 'Hallo,\n\n{Verantwortlich} hat die Aufgabe „{Schritt}“ (Thema „{Thema}“, Termin {Termin}) als {Status} gemeldet.\n\n'
        + 'Verlauf und Anmerkungen stehen beim Thema: {Link}\n\n' + `${v.name}`,
    }),
  },
  // ---- Vorstand: Umlaufbeschluss (vorstand/umlauf-versand.ts)
  {
    schluessel: 'vorstand.umlauf.start', bereich: 'Vorstand', name: 'Umlaufbeschluss: bitte abstimmen',
    wann: 'Vorstandssitzungen → Umlaufbeschluss starten – an jedes Vorstandsmitglied, das abstimmen darf',
    platzhalter: UMLAUF_PLATZHALTER, pflicht: ['Link'],
    standard: (v) => ({
      betreff: `${v.name}: Umlaufbeschluss „{Titel}“ – bitte bis {Frist} abstimmen`,
      text: 'Hallo {Vorname},\n\n{Antragsteller} bittet den Vorstand um einen Umlaufbeschluss:\n\n{Beschluss}\n\nBegründung: {Begruendung}\nBetrag: {Betrag}\n'
        + 'Regel: {Regel}\nAbstimmen bis: {Frist}\n\nHier stimmst du ab (Zustimmung, Ablehnung, Enthaltung oder „In Sitzung besprechen“):\n{Link}\n\n'
        + `Viele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'vorstand.umlauf.erinnerung', bereich: 'Vorstand', name: 'Umlaufbeschluss: Erinnerung am letzten Tag',
    wann: 'Job „Umlaufbeschlüsse: Frist und Erinnerung“ am letzten Tag der Frist – nur an Vorstandsmitglieder ohne Stimme',
    platzhalter: UMLAUF_PLATZHALTER, pflicht: ['Link'],
    standard: (v) => ({
      betreff: `${v.name}: heute letzter Tag – Umlaufbeschluss „{Titel}“`,
      text: 'Hallo {Vorname},\n\nheute endet die Abstimmung über den Umlaufbeschluss „{Titel}“ ({Regel}). Deine Stimme fehlt noch:\n{Link}\n\n'
        + `Viele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'vorstand.sitzung.erinnerung', bereich: 'Vorstand', name: 'Vorstandssitzung: Erinnerung zwei Tage vorher',
    wann: 'Job „Vorstandssitzung: Erinnerung zwei Tage vorher“ – an jedes Vorstandsmitglied, je Sitzungstermin einmal',
    platzhalter: {
      Vorname: 'Vorname des Vorstandsmitglieds', Nummer: 'Nummer der Sitzung (z. B. VS 2027/01)', Titel: 'Titel der Sitzung',
      Termin: 'Wochentag, Datum und Uhrzeit', Ort: 'Ort und ggf. Online-Link', Link: 'Absprung zur Sitzung im Portal',
      ThemaLink: 'Absprung „Neues Thema“ im Themenparkplatz', Tagesordnung: 'bisher geplante Punkte (je Zeile einer)',
      Protokolle: 'Bitte um Signatur mit Link je Protokoll – leer, wenn die Person nichts mehr signieren muss',
    },
    pflicht: ['Link'],
    standard: (v) => ({
      betreff: `${v.name}: Vorstandssitzung {Nummer} am {Termin}`,
      text: 'Hallo {Vorname},\n\nbald ist die nächste Vorstandssitzung {Nummer} „{Titel}“:\n{Termin}\nOrt: {Ort}\n{Link}\n\n{Protokolle}\n\n'
        + 'Hast du Themen für die Sitzung? Trag sie bitte bis dahin im Themenparkplatz ein:\n{ThemaLink}\n\nBisher auf der Tagesordnung:\n{Tagesordnung}\n\n'
        + `Viele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'vorstand.umlauf.ergebnis', bereich: 'Vorstand', name: 'Umlaufbeschluss: Ergebnis',
    wann: 'sobald ein Umlaufbeschluss entschieden ist (alle haben abgestimmt, „In Sitzung besprechen“ oder Fristende) – an alle Vorstandsmitglieder des Umlaufs',
    platzhalter: UMLAUF_PLATZHALTER,
    standard: (v) => ({
      betreff: `${v.name}: Umlaufbeschluss „{Titel}“ – {Ergebnis}`,
      text: 'Hallo {Vorname},\n\nder Umlaufbeschluss „{Titel}“ ist entschieden: {Ergebnis} {Nummer}\n\nStimmen: {Stimmen}\n\n'
        + 'Er kommt in das Protokoll der nächsten Vorstandssitzung. Einzelheiten: {Link}\n\n' + `Viele Grüße\n${v.name}`,
    }),
  },
  // ---- Umfragen (umfragen/versand.ts)
  {
    schluessel: 'umfrage.einladung', bereich: 'Mitglieder', name: 'Umfrage: Einladung',
    wann: 'Umfragen → Starten und einladen – je E-Mail-Adresse eine E-Mail mit dem persönlichen Link jeder eingeladenen Person',
    platzhalter: UMFRAGE_PLATZHALTER, pflicht: ['Links'],
    standard: (v) => ({
      betreff: `${v.name}: Umfrage „{Titel}“ – mach bis {Frist} mit`,
      text: 'Hallo {Namen},\n\n{Einleitung}\n\n{Anonym}\nMitmachen bis {Frist}:\n{Links}\n\n'
        + 'Der Link ist persönlich – bitte nicht weitergeben. Bist du im Portal angemeldet, findest du die Umfrage auch unter „Mein Bereich → Meine Umfragen“.\n\n'
        + `Viele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'umfrage.erinnerung', bereich: 'Mitglieder', name: 'Umfrage: Erinnerung',
    wann: 'Job „Umfragen: Einladung, Erinnerung, Ende“ drei Tage vor Fristende bzw. Knopf „Erinnern“ – nur an Eingeladene ohne Antwort',
    platzhalter: UMFRAGE_PLATZHALTER, pflicht: ['Links'],
    standard: (v) => ({
      betreff: `${v.name}: Erinnerung – Umfrage „{Titel}“ läuft bis {Frist}`,
      text: 'Hallo {Namen},\n\ndie Umfrage „{Titel}“ läuft noch bis {Frist} – wir freuen uns über deine Antwort.\n{Anonym}\n{Links}\n\n'
        + `Viele Grüße\n${v.name}`,
    }),
  },
  {
    schluessel: 'mitglied.fotoeinwilligung', bereich: 'Mitglieder', name: 'Foto-Einwilligung nachholen',
    wann: 'Mitglieder → Foto-Einwilligungen → E-Mail senden – an Mitglieder, die noch nicht geantwortet haben, je Adresse eine E-Mail',
    platzhalter: { Namen: 'Vornamen der Personen, um die es geht', Links: 'persönliche Links zum Antworten' }, pflicht: ['Links'],
    standard: (v) => ({
      betreff: `${v.name}: Dürfen wir Fotos mit dir zeigen?`,
      text: 'Hallo {Namen},\n\nbei Turnieren, Festen und im Training entstehen Fotos, die wir gern auf der Homepage und in den sozialen Medien des Vereins zeigen. '
        + 'Dafür brauchen wir deine Einwilligung, und von dir liegt uns noch keine Antwort vor.\n\nHier antwortest du mit Ja oder Nein, ohne Anmeldung:\n{Links}\n\n'
        + 'Die Einwilligung ist freiwillig. Ein Nein hat keine Nachteile, und du kannst deine Antwort jederzeit ändern. Für Kinder antworten bitte die Eltern.\n'
        + 'Der Link ist persönlich, bitte nicht weitergeben. Er gilt 90 Tage.\n\n'
        + `Viele Grüße\n${v.name}`,
    }),
  },
  rahmen('schluessel.rahmen', 'Hallenschlüssel', 'Hallenschlüssel: Benachrichtigungen an Mitglied und Schlüsselwart zu Antrag, Ausgabe und Rückgabe'),
  schluesselErinnerung('ausgetreten', 'ausgetretene Mitglieder', 'bei der Bearbeitung deiner Kündigung ist uns aufgefallen, dass du noch einen Schlüssel von unserer Tennishalle hast.'),
  schluesselErinnerung('hallennutzer', 'Hallennutzer', 'du hast schon länger keine Hallenstunde mehr bei uns gebucht, hast aber noch einen Hallenschlüssel.'),
  schluesselErinnerung('inaktiv', 'inaktive Mitglieder', 'wir haben uns lange nicht mehr auf dem Platz gesehen, ich hoffe, dir geht es gut! Du hast noch einen Schlüssel von unserer Tennishalle.'),
  rahmen('instandhaltung.rahmen', 'Instandhaltung', 'Schaden melden und Instandhaltung: Benachrichtigungen an Melder und Zuständige'),
  // ---- Verzehr (verzehr/beleg.ts)
  {
    schluessel: 'verzehr.beleg', bereich: 'Verzehr', name: 'Bezahlter Beleg', wann: 'Verzehr → Beleg per E-Mail senden (bereits bezahlt)',
    platzhalter: { ...VERZEHR, Bezahlt: '„bezahlt“ bzw. „bezahlt per <Zahlart>“' },
    standard: (v) => verzehr(v, 'vielen Dank für deinen Besuch in unserem Clubhaus. Anbei dein Beleg {Nummer} über {Betrag} ({Bezahlt}).'),
  },
  {
    schluessel: 'verzehr.abrechnung.lastschrift', bereich: 'Verzehr', name: 'Monatsabrechnung mit Lastschrift', wann: 'Verzehr → Abrechnung per E-Mail senden (Einzug per Lastschrift)',
    platzhalter: { ...VERZEHR, Monat: 'abgerechneter Monat' },
    standard: (v) => verzehr(v, 'anbei deine Verzehrabrechnung {Nummer} für den {Monat} über {Betrag}. Der Betrag wird mit der nächsten Lastschrift eingezogen.'),
  },
  {
    schluessel: 'verzehr.abrechnung.ueberweisung', bereich: 'Verzehr', name: 'Monatsabrechnung zur Überweisung', wann: 'Verzehr → Abrechnung per E-Mail senden (Überweisung)',
    platzhalter: { ...VERZEHR, Monat: 'abgerechneter Monat', Faellig: 'Datum, bis zu dem zu überweisen ist' },
    standard: (v) => verzehr(v, 'anbei deine Verzehrabrechnung {Nummer} für den {Monat} über {Betrag} mit der Bitte um Überweisung bis zum {Faellig} auf unser Vereinskonto (Verwendungszweck: Verzehr {Nummer}).'),
  },
  {
    schluessel: 'kalender.einladung', bereich: 'Vereinskalender', name: 'Einladung zu einer Veranstaltung',
    wann: 'Vereinskalender → Veranstaltung → Einladen (Vorbelegung im Dialog, dort noch änderbar)',
    platzhalter: {
      Vorname: 'Vorname (bei gemeinsamer E-Mail-Adresse einer Familie alle Vornamen)', Titel: 'Titel der Veranstaltung', Termin: 'Wochentag, Datum und Uhrzeit',
      Ort: 'Zeile „Ort: …“ (leer ohne Ort)', Anmeldeschluss: 'Satz mit dem Anmeldeschluss (leer ohne Anmeldeschluss)', Link: 'Link zur Veranstaltung im Portal',
      Zugang: 'Hinweis auf die Registrierung – nur für Empfänger ohne Zugang zum Portal, sonst leer',
    },
    pflicht: ['Link'], standard: (v) => kalenderEinladungVorlage(v),
  },
  // ---- Glückwünsche (jubilaeen/gruss.ts): je Anlass ein Text, Vorbelegung im Dialog „Gratulieren“ (dort noch änderbar)
  ...(Object.keys(GRUSS_VORLAGEN) as VorlageArt[]).map((k): MailtextDef => ({
    schluessel: VORLAGE_SCHLUESSEL[k], bereich: 'Glückwünsche', name: GRUSS_VORLAGEN[k].name,
    wann: 'Mitglieder → Geburtstage und Jubiläen → Gratulieren bzw. „Allen heute gratulieren“ (HTML-E-Mail mit Vereinslogo; im Dialog noch änderbar)',
    platzhalter: GRUSS_PLATZHALTER, standard: (v) => GRUSS_VORLAGEN[k].standard(v.name),
  })),
  // ---- Mahnwesen (mahnung/lauf.ts): je Stufe ein Text
  ...MAHN_MAILTEXTE,
  ABSCHLUSS_MAILTEXT,
  // ---- Sport (sport/spielbericht.ts): Spielbericht als PDF an den Gegner
  {
    schluessel: 'spielbericht.gegner', bereich: 'Sport', name: 'Spielbericht an den Gegner',
    wann: 'Sport → Spielberichte: beim Einreichen bzw. „Jetzt senden“, wenn eine E-Mail-Adresse des Gegners eingetragen ist (PDF im Anhang)',
    platzhalter: {
      Heim: 'Heimmannschaft', Gast: 'Gastmannschaft', Datum: 'Spieltag (TT.MM.JJJJ)', Liga: 'Liga bzw. Wettbewerb',
      Ergebnis: 'Match-Punkte, Sätze und Spiele, z. B. „14:0 (Sätze 12:0, Spiele 72:22)“', Sieger: 'siegreiche Mannschaft oder „Unentschieden“',
    },
    standard: (v) => ({
      betreff: `Spielbericht {Datum}: {Heim} – {Gast}`,
      text: 'Hallo,\n\nvielen Dank für das Spiel. Im Anhang der Spielbericht der Begegnung {Heim} – {Gast} ({Liga}) vom {Datum}.\n\n'
        + 'Ergebnis: {Ergebnis}\nSieger: {Sieger}\n\nDer Bericht wird in nuLiga eingetragen. Falls etwas nicht stimmt, antworte bitte einfach auf diese E-Mail.\n\n'
        + `Sportliche Grüße\n${v.name}`,
    }),
  },
];

const def = (schluessel: string): MailtextDef => {
  const d = MAILTEXTE.find((x) => x.schluessel === schluessel);
  if (!d) throw new BusinessError('Diesen E-Mail-Text gibt es nicht.', 404);
  return d;
};

/** eigener Text des Vereins – null, wenn keiner festgelegt ist */
export async function mailtextEigen(db: Db, schluessel: string): Promise<MailVorlage | null> {
  const [r] = await db`select betreff, text from tco.mailtexte where schluessel = ${schluessel}`;
  return r ? { betreff: r.betreff as string, text: r.text as string } : null;
}

/** Vorbelegung: der eigene Text, sonst der Standardtext – beides mit Platzhaltern */
export async function mailtextVorlage(db: Db, v: Verein, schluessel: string): Promise<MailVorlage> {
  return (await mailtextEigen(db, schluessel)) ?? def(schluessel).standard(v);
}

/** Platzhalter {Name} ersetzen; leere Blöcke hinterlassen keine Lücke aus Leerzeilen */
export function fuellen(vorlage: string, werte: Record<string, string>): string {
  return vorlage.replace(/\{([A-Za-z]+)\}/g, (ganz, k: string) => (k in werte ? werte[k] : ganz)).replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Text einer automatischen E-Mail, deren Standardtext im Verzeichnis steht: eigener Text des Vereins, sonst der
 * Standardtext – mit den Werten der Sendestelle gefüllt. Bedingte Teile (Begründung, Mandat …) liefert die Sendestelle als Wert.
 */
export async function mailtextFuellen(db: Db, v: Verein, schluessel: string, werte: Record<string, string>): Promise<MailVorlage> {
  const t = await mailtextVorlage(db, v, schluessel);
  return { betreff: fuellen(t.betreff, werte), text: fuellen(t.text, werte) };
}

/**
 * Text einer automatischen E-Mail: Hat der Verein einen eigenen Text festgelegt, wird er mit den Werten gefüllt –
 * sonst gilt der Text, den die Sendestelle wie bisher erzeugt hat (standard).
 */
export async function mailtext(db: Db, schluessel: string, werte: Record<string, string>, standard: MailVorlage): Promise<MailVorlage> {
  def(schluessel);
  const eigen = await mailtextEigen(db, schluessel);
  return eigen ? { betreff: fuellen(eigen.betreff, werte), text: fuellen(eigen.text, werte) } : standard;
}

/** Text einer Unterlagen-Mail (Aufnahme, Kündigungsbestätigung …): eigener Text des Vereins, sonst der Standardtext */
export function unterlagenMail(db: Db, v: Verein, art: Art | '', vorname: string, links: { titel: string; link: string }[]): Promise<MailVorlage> {
  return mailtext(db, `mitglied.unterlage.${art || '0'}`, { Vorname: vorname || 'zusammen', Unterlagen: unterlagenZeilen(links).join('\n') }, unterlagenText(v, art, vorname, links));
}

/** Verzeichnis für die Einstellungen: je Anlass Standardtext, eigener Text und Platzhalter */
export async function mailtexteLesen(db: Db, v: Verein) {
  const eigene = new Map((await db`select schluessel, betreff, text, geaendert_von, to_char(geaendert_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as am from tco.mailtexte`)
    .map((r) => [r.schluessel as string, r]));
  return MAILTEXTE.map((d) => {
    const e = eigene.get(d.schluessel);
    return {
      schluessel: d.schluessel, bereich: d.bereich, name: d.name, wann: d.wann, pflicht: d.pflicht ?? [],
      platzhalter: Object.entries(d.platzhalter).map(([name, text]) => ({ name, text })),
      standard: d.standard(v), eigen: e ? { betreff: e.betreff as string, text: e.text as string } : null,
      geaendert: e ? { von: e.geaendert_von as string, am: e.am as string } : null,
    };
  });
}

/** Betreff und Text vollständig, Pflicht-Platzhalter vorhanden, keine unbekannten – sonst BusinessError */
export function mailtextPruefen(schluessel: string, t: MailVorlage): void {
  const d = def(schluessel);
  if (!t.betreff.trim() || !t.text.trim()) throw new BusinessError('Bitte Betreff und Text angeben.');
  const fehlt = (d.pflicht ?? []).filter((p) => !t.text.includes(`{${p}}`));
  if (fehlt.length) throw new BusinessError(`Im Text ${fehlt.length === 1 ? 'fehlt der Platzhalter' : 'fehlen die Platzhalter'} ${fehlt.map((p) => `{${p}}`).join(', ')}.`);
  const unbekannt = [...new Set([...`${t.betreff}\n${t.text}`.matchAll(/\{([A-Za-z]+)\}/g)].map((m) => m[1]))].filter((k) => !(k in d.platzhalter));
  if (unbekannt.length) throw new BusinessError(`Unbekannte Platzhalter: ${unbekannt.map((k) => `{${k}}`).join(', ')}. Möglich sind ${Object.keys(d.platzhalter).map((k) => `{${k}}`).join(', ')}.`);
}

export async function mailtextSichern(tx: Db, schluessel: string, t: MailVorlage, wer: string): Promise<void> {
  mailtextPruefen(schluessel, t);
  await tx`insert into tco.mailtexte (schluessel, betreff, text, geaendert_am, geaendert_von) values (${schluessel}, ${t.betreff.trim()}, ${t.text.trim()}, now(), ${wer})
           on conflict (schluessel) do update set betreff = excluded.betreff, text = excluded.text, geaendert_am = now(), geaendert_von = excluded.geaendert_von`;
}

/** zurück zum Standardtext */
export async function mailtextLoeschen(tx: Db, schluessel: string): Promise<void> {
  def(schluessel);
  await tx`delete from tco.mailtexte where schluessel = ${schluessel}`;
}
