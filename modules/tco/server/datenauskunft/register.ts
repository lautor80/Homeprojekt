/**
 * Datenauskunft (Art. 15 DSGVO): Register der Quellen mit personenbezogenen Daten.
 *
 * Jede Quelle nennt Tabelle, Bezugsspalte, ausgegebene Felder und – wo nötig – eine eigene Bedingung. Daraus entsteht
 * die Abfrage (`abfrageSql`). Neue Tabellen werden hier ergänzt; der Datenbanktest `server/test/tco_datenauskunft.test.ts`
 * fällt auf, wenn eine Tabelle des Schemas `tco` eine Spalte mit „adrnr“ im Namen hat, die weder hier noch in
 * `AUSNAHMEN` steht.
 *
 * Reine Daten und Funktionen (ohne Datenbank, ohne Pakete) – Test `server/test/tco_datenauskunft_regeln.test.ts`.
 */

import type { FeldArt } from './anzeige.js';

export type { FeldArt };

export interface Feld {
  /** Spalte der Tabelle (Alias `t`) bzw. Name in der Ausgabe */
  spalte: string;
  titel: string;
  art?: FeldArt;
  /** eigener SQL-Ausdruck statt `t.<spalte>` (z. B. aus einer verknüpften Tabelle) */
  sql?: string;
}

/** Womit die Bezugsspalte verglichen wird: Adressnummer des Mitglieds, Portal-Benutzer des Mitglieds oder seine E-Mail-Adresse */
export type BezugArt = 'adrnr' | 'benutzer' | 'email';

export interface Quelle {
  id: string;
  /** Abschnitt in Ansicht und PDF */
  gruppe: string;
  titel: string;
  /** Tabelle mit Schema; in der Abfrage unter dem Alias `t` */
  tabelle: string;
  /** Bezugsspalte in der Tabelle */
  bezug: string;
  art: BezugArt;
  /** weitere Tabellen (`left join … on …`) */
  join?: string;
  /** eigene Bedingung statt `t.<bezug> = any({ids})`; `{ids}` = Liste der Adressnummern/Benutzer/Adressen */
  bedingung?: string;
  /** zusätzliche Einschränkung (mit `and` angehängt) */
  filter?: string;
  felder: Feld[];
  sortierung?: string;
  /** Erläuterung unter dem Abschnitt */
  hinweis?: string;
  /** nur in der Auskunft der Verwaltung, nicht in der Selbstauskunft (z. B. interne Notizen – Herausgabe nach Sichtung) */
  nurVerwaltung?: boolean;
}

const G = {
  stamm: 'Stammdaten',
  bank: 'Bankverbindung und Mandate',
  vertrag: 'Verträge und Beiträge',
  rechnung: 'Rechnungen und Verzehr',
  platz: 'Halle und Plätze',
  sport: 'Sport und Jugendtraining',
  verein: 'Vereinsleben',
  komm: 'Kommunikation',
  konto: 'Benutzerkonto im Portal',
};

/** höchstens so viele Zeilen je Quelle; darüber wird gekürzt und das vermerkt */
export const MAX_ZEILEN = 5000;

export const QUELLEN: Quelle[] = [
  // ---------------------------------------------------------------- Stammdaten
  {
    id: 'mitglied', gruppe: G.stamm, titel: 'Mitgliedsstammsatz', tabelle: 'tco.mitglieder', bezug: 'adrnr', art: 'adrnr',
    felder: [
      { spalte: 'adrnr', titel: 'Adressnummer' }, { spalte: 'mitglnrn', titel: 'Mitgliedsnummer' }, { spalte: 'anrede', titel: 'Anrede' },
      { spalte: 'vorname', titel: 'Vorname' }, { spalte: 'nachname', titel: 'Nachname' }, { spalte: 'geschlecht', titel: 'Geschlecht' },
      { spalte: 'geburtsdatum', titel: 'Geburtsdatum', art: 'datum' }, { spalte: 'strasse', titel: 'Straße' }, { spalte: 'plz', titel: 'PLZ' },
      { spalte: 'ort', titel: 'Ort' }, { spalte: 'telefon', titel: 'Telefon' }, { spalte: 'telefon6', titel: 'Mobiltelefon' },
      { spalte: 'email', titel: 'E-Mail' }, { spalte: 'email_unzustellbar_seit', titel: 'E-Mail unzustellbar seit', art: 'zeitpunkt' },
      { spalte: 'email_unzustellbar_grund', titel: 'E-Mail unzustellbar: Grund' },
      { spalte: 'eintritt', titel: 'Eintritt', art: 'datum' }, { spalte: 'austritt', titel: 'Austritt', art: 'datum' },
      { spalte: 'status', titel: 'Status' }, { spalte: 'aktiv', titel: 'Aktiv/Passiv' },
      { spalte: 'zahlungsart', titel: 'Zahlungsart' }, { spalte: 'zahlungsweise', titel: 'Zahlungsweise' },
    ],
  },
  {
    id: 'mitglied_zusatz', gruppe: G.stamm, titel: 'Zusatzdaten (Trainer, Spielerdaten)', tabelle: 'tco.mitgliedera', bezug: 'adrnr', art: 'adrnr',
    felder: [
      { spalte: 'trainer', titel: 'Trainer', art: 'janein' }, { spalte: 'zuid', titel: 'Kundennummer Hallenbuchung (EP3)' },
      { spalte: 'steuernummer', titel: 'Steuernummer' }, { spalte: 'id_nr', titel: 'ID-Nr. (Verband)' }, { spalte: 'lk', titel: 'Leistungsklasse', art: 'zahl' },
      { spalte: 'lk_stand', titel: 'LK-Stand', art: 'datum' }, { spalte: 'meldung_irrelevant', titel: 'Für Meldung irrelevant', art: 'janein' },
      { spalte: 'planung_ausgenommen', titel: 'Von der Planung ausgenommen', art: 'janein' },
      { spalte: 'ust_id', titel: 'USt-IdNr.' }, { spalte: 'gutschrift_vereinbart_am', titel: 'Gutschrift vereinbart am', art: 'datum' },
    ],
  },
  {
    id: 'lk', gruppe: G.stamm, titel: 'Leistungsklasse je Jahr', tabelle: 'tco.mitglieder_lk', bezug: 'adrnr', art: 'adrnr', sortierung: 't.jahr',
    felder: [{ spalte: 'jahr', titel: 'Jahr', art: 'zahl' }, { spalte: 'lk', titel: 'Leistungsklasse', art: 'zahl' }, { spalte: 'stand', titel: 'Stand', art: 'datum' }],
  },
  {
    id: 'nuliga_austritt', gruppe: G.sport, titel: 'Austritt in nuLiga (Verbandsportal)', tabelle: 'tco.nuliga_austritte', bezug: 'adrnr', art: 'adrnr',
    hinweis: 'Ergebnis des jährlichen Austrittslaufs: ob die Mitgliedschaft und Spiellizenz im Verbandsportal nuLiga entfernt wurden.',
    felder: [
      { spalte: 'ergebnis', titel: 'Ergebnis' }, { spalte: 'lizenz', titel: 'Spiellizenz' }, { spalte: 'text', titel: 'Hinweis' },
      { spalte: 'am', titel: 'Am', art: 'zeitpunkt' }, { spalte: 'von', titel: 'Von' },
    ],
  },
  {
    id: 'bereinigung', gruppe: G.stamm, titel: 'Bereinigung nach dem Austritt', tabelle: 'tco.da_bereinigt', bezug: 'adrnr', art: 'adrnr',
    felder: [{ spalte: 'bereinigt_am', titel: 'Kontakt- und Bankdaten entfernt am', art: 'zeitpunkt' }, { spalte: 'anonymisiert_am', titel: 'Anonymisiert am', art: 'zeitpunkt' }],
  },
  {
    id: 'notizen', gruppe: G.stamm, titel: 'Notizen zum Mitglied', tabelle: 'tco.mgnotiz', bezug: 'adrnr', art: 'adrnr', sortierung: 't.erstellt_am',
    nurVerwaltung: true, hinweis: 'Interne Notizen der Verwaltung – vor der Herausgabe sichten (Angaben über Dritte).',
    felder: [{ spalte: 'erstellt_am', titel: 'Erstellt am', art: 'zeitpunkt' }, { spalte: 'erstellt_von', titel: 'Erstellt von' }, { spalte: 'notiz', titel: 'Notiz' }],
  },
  {
    id: 'kommpref', gruppe: G.stamm, titel: 'Bevorzugter Versandweg', tabelle: 'tco.kommpref', bezug: 'adrnr', art: 'adrnr',
    felder: [{ spalte: 'kanal', titel: 'Versandweg' }],
  },
  {
    id: 'vorkasse_person', gruppe: G.stamm, titel: 'Vorkasse bei Hallenbuchungen', tabelle: 'tco.vorkasse_person', bezug: 'adrnr', art: 'adrnr',
    felder: [{ spalte: 'art', titel: 'Vorkasse' }, { spalte: 'geaendert_am', titel: 'geändert am', art: 'zeitpunkt' }],
  },
  {
    id: 'familie', gruppe: G.stamm, titel: 'Familienverknüpfungen', tabelle: 'tco.familienverknuepfungen', bezug: 'adrnr_a', art: 'adrnr',
    bedingung: '(t.adrnr_a = any({ids}) or t.adrnr_b = any({ids}))', sortierung: 't.erstellt_am',
    hinweis: 'Genannt ist nur die Adressnummer der verknüpften Person.',
    felder: [
      { spalte: 'verknuepft_mit', titel: 'Verknüpft mit (Adressnummer)', sql: 'case when t.adrnr_a = any({ids}) then t.adrnr_b else t.adrnr_a end' },
      { spalte: 'erstellt_am', titel: 'Erstellt am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'kontoinhaber_fuer', gruppe: G.stamm, titel: 'Als abweichender Kontoinhaber hinterlegt bei', tabelle: 'tco.mitglieder', bezug: 'adrnrkih', art: 'adrnr',
    filter: 't.adrnr <> t.adrnrkih', sortierung: 't.adrnr',
    felder: [{ spalte: 'adrnr', titel: 'Adressnummer des Mitglieds' }, { spalte: 'vorname', titel: 'Vorname' }, { spalte: 'nachname', titel: 'Nachname' }],
  },
  {
    id: 'kuendigungen', gruppe: G.stamm, titel: 'Kündigungen', tabelle: 'tco.kuendigungen', bezug: 'adrnr', art: 'adrnr', sortierung: 't.id',
    felder: [
      { spalte: 'eingang', titel: 'Eingang', art: 'datum' }, { spalte: 'art', titel: 'Art' }, { spalte: 'grund', titel: 'Grund' },
      { spalte: 'ende', titel: 'Ende', art: 'datum' }, { spalte: 'status', titel: 'Status' }, { spalte: 'benutzer', titel: 'Eingereicht von' },
      { spalte: 'bearbeitet_am', titel: 'Bearbeitet am', art: 'zeitpunkt' }, { spalte: 'ablehnung', titel: 'Ablehnungsgrund' },
    ],
  },
  {
    id: 'aenderungen', gruppe: G.stamm, titel: 'Beitragswechsel und Jugendtraining (Anträge des Mitglieds)', tabelle: 'tco.mg_aenderungen', bezug: 'adrnr', art: 'adrnr',
    sortierung: 't.id',
    felder: [
      { spalte: 'eingang', titel: 'Eingang', art: 'datum' }, { spalte: 'typ', titel: 'Vorgang' }, { spalte: 'artname', titel: 'Beitragsart' },
      { spalte: 'ab', titel: 'Ab', art: 'datum' }, { spalte: 'status', titel: 'Status' }, { spalte: 'antragsteller', titel: 'Antragsteller' },
      { spalte: 'bearbeitet_am', titel: 'Bearbeitet am', art: 'zeitpunkt' }, { spalte: 'ablehnung', titel: 'Ablehnungsgrund' },
    ],
  },
  {
    id: 'belege_mitglied', gruppe: G.stamm, titel: 'Änderungsbelege zum Mitgliedsstammsatz', tabelle: 'core.change_header', bezug: 'object_key', art: 'adrnr',
    filter: "t.object_type = 'MITGLIED'", sortierung: 't.changed_at',
    hinweis: 'Wann und durch wen der Stammsatz geändert wurde; die geänderten Werte stehen in der Änderungshistorie des Mitglieds.',
    felder: [
      { spalte: 'changed_at', titel: 'Zeitpunkt', art: 'zeitpunkt' }, { spalte: 'action', titel: 'Vorgang' }, { spalte: 'table_name', titel: 'Tabelle' },
      { spalte: 'username', titel: 'Geändert von' },
    ],
  },

  // ---------------------------------------------------------------- Bankverbindung und Mandate
  {
    id: 'bank', gruppe: G.bank, titel: 'Bankverbindung im Mitgliedsstammsatz', tabelle: 'tco.mitglieder', bezug: 'adrnr', art: 'adrnr',
    felder: [
      { spalte: 'iban1', titel: 'IBAN', art: 'iban' }, { spalte: 'bic1', titel: 'BIC', art: 'bic' }, { spalte: 'bank1', titel: 'Bank' },
      { spalte: 'abwkontoinh', titel: 'Abweichender Kontoinhaber', art: 'inhaber' }, { spalte: 'adrnrkih', titel: 'Adressnummer des Kontoinhabers' },
      { spalte: 'mandatsrefenz', titel: 'Mandatsreferenz' }, { spalte: 'einzuglastmandliegtvor', titel: 'Lastschriftmandat liegt vor' },
    ],
  },
  {
    id: 'sepa', gruppe: G.bank, titel: 'SEPA-Mandate', tabelle: 'tco.sepa', bezug: 'adrnr', art: 'adrnr', sortierung: 't.mandatsnr',
    felder: [
      { spalte: 'mandatsnr', titel: 'Mandatsnummer' }, { spalte: 'lastschriftart', titel: 'Lastschriftart' }, { spalte: 'typ', titel: 'Typ' },
      { spalte: 'status', titel: 'Status' }, { spalte: 'angelegtam', titel: 'Angelegt am', art: 'datum' }, { spalte: 'gueltigbis', titel: 'Gültig bis', art: 'datum' },
    ],
  },
  {
    id: 'halle_versand_sperre', gruppe: G.rechnung, titel: 'Hallenrechnungen: vom automatischen Versand ausgenommen', tabelle: 'tco.halle_versand_sperre', bezug: 'adrnr', art: 'adrnr',
    hinweis: 'Rechnungen dieser Person verschickt der Job „Sammelversand per E-Mail“ nicht von selbst.',
    felder: [{ spalte: 'grund', titel: 'Grund' }, { spalte: 'gesperrt_am', titel: 'Gesperrt am', art: 'zeitpunkt' }, { spalte: 'gesperrt_von', titel: 'Gesperrt von' }],
  },
  {
    id: 'sb_verrechnung', gruppe: G.rechnung, titel: 'Winterhallenrunde: abgerechnete Einsätze', tabelle: 'tco.sb_verrechnung', bezug: 'adrnr', art: 'adrnr',
    hinweis: 'Auf welcher Rechnung der Einsatz an einem Spieltag abgerechnet wurde (Kontrolle Winterhallenrunde).',
    felder: [{ spalte: 'spieler', titel: 'Spieler' }, { spalte: 'rgnr_txt', titel: 'Rechnung' }, { spalte: 'betrag', titel: 'Betrag', art: 'betrag' }, { spalte: 'angelegt_am', titel: 'Abgerechnet am', art: 'zeitpunkt' }],
  },
  {
    id: 'sb_verrechnung_zahler', gruppe: G.rechnung, titel: 'Winterhallenrunde: Einsätze anderer, die diese Person als Hauptzahler zahlt', tabelle: 'tco.sb_verrechnung', bezug: 'zahler_adrnr', art: 'adrnr',
    felder: [{ spalte: 'spieler', titel: 'Spieler' }, { spalte: 'rgnr_txt', titel: 'Rechnung' }, { spalte: 'betrag', titel: 'Betrag', art: 'betrag' }, { spalte: 'angelegt_am', titel: 'Abgerechnet am', art: 'zeitpunkt' }],
  },
  {
    id: 'halle_zahlart', gruppe: G.bank, titel: 'Zahlart der Hallenrechnungen (Mandat)', tabelle: 'tco.halle_zahlart', bezug: 'adrnr', art: 'adrnr',
    felder: [
      { spalte: 'zahlart', titel: 'Zahlart' }, { spalte: 'kontoinhaber', titel: 'Kontoinhaber', art: 'inhaber' }, { spalte: 'iban', titel: 'IBAN', art: 'iban' },
      { spalte: 'bic', titel: 'BIC', art: 'bic' }, { spalte: 'mandatsref', titel: 'Mandatsreferenz' }, { spalte: 'mandatsdatum', titel: 'Mandatsdatum', art: 'datum' },
      { spalte: 'status', titel: 'Status' }, { spalte: 'erfasst_ueber', titel: 'Erfasst über' }, { spalte: 'entschieden_am', titel: 'Entschieden am', art: 'zeitpunkt' },
      { spalte: 'widerrufen_am', titel: 'Widerrufen am', art: 'zeitpunkt' },
    ],
  },

  // ---------------------------------------------------------------- Verträge und Beiträge
  {
    id: 'vertraege', gruppe: G.vertrag, titel: 'Verträge', tabelle: 'tco.vertraege', bezug: 'adrnr', art: 'adrnr', sortierung: 't.vertragnr',
    felder: [
      { spalte: 'vertragnr', titel: 'Vertrag' }, { spalte: 'artname', titel: 'Beitragsart' }, { spalte: 'vertragbegin', titel: 'Beginn', art: 'datum' },
      { spalte: 'vertragende', titel: 'Ende', art: 'datum' }, { spalte: 'betrag', titel: 'Betrag', art: 'betrag' }, { spalte: 'sollstellung', titel: 'Sollstellung' },
      { spalte: 'zahler_adrnr', titel: 'Zahler (Adressnummer)' },
    ],
  },
  {
    id: 'vertraege_zahler', gruppe: G.vertrag, titel: 'Verträge anderer Mitglieder, die diese Person zahlt', tabelle: 'tco.vertraege', bezug: 'zahler_adrnr', art: 'adrnr',
    filter: 't.adrnr <> t.zahler_adrnr', sortierung: 't.adrnr, t.vertragnr',
    felder: [
      { spalte: 'adrnr', titel: 'Mitglied (Adressnummer)' }, { spalte: 'vertragnr', titel: 'Vertrag' }, { spalte: 'artname', titel: 'Beitragsart' },
      { spalte: 'vertragbegin', titel: 'Beginn', art: 'datum' }, { spalte: 'vertragende', titel: 'Ende', art: 'datum' }, { spalte: 'betrag', titel: 'Betrag', art: 'betrag' },
    ],
  },
  {
    id: 'soll', gruppe: G.vertrag, titel: 'Beitragseinzug (Sollstellungen als Mitglied)', tabelle: 'tco.soll_pos', bezug: 'adrnr', art: 'adrnr',
    sortierung: 't.sollper, t.vertragnr', hinweis: 'Die Bankverbindung des Zahlers steht bei „Beitragseinzug als Zahler“ der zahlenden Person.',
    felder: [
      { spalte: 'sollper', titel: 'Periode' }, { spalte: 'vertragnr', titel: 'Vertrag' }, { spalte: 'artname', titel: 'Beitragsart' },
      { spalte: 'betrag', titel: 'Betrag', art: 'betrag' }, { spalte: 'status', titel: 'Status' }, { spalte: 'zahler_adrnr', titel: 'Zahler (Adressnummer)' },
    ],
  },
  {
    id: 'soll_zahler', gruppe: G.vertrag, titel: 'Beitragseinzug als Zahler (Lastschriftpositionen)', tabelle: 'tco.soll_pos', bezug: 'zahler_adrnr', art: 'adrnr',
    sortierung: 't.sollper, t.adrnr, t.vertragnr',
    felder: [
      { spalte: 'sollper', titel: 'Periode' }, { spalte: 'adrnr', titel: 'Mitglied (Adressnummer)' }, { spalte: 'artname', titel: 'Beitragsart' },
      { spalte: 'betrag', titel: 'Betrag', art: 'betrag' }, { spalte: 'zahler_name', titel: 'Kontoinhaber', art: 'inhaber' }, { spalte: 'iban', titel: 'IBAN', art: 'iban' },
      { spalte: 'bic', titel: 'BIC', art: 'bic' }, { spalte: 'mandatsref', titel: 'Mandatsreferenz' }, { spalte: 'mandatsdatum', titel: 'Mandatsdatum', art: 'datum' },
      { spalte: 'status', titel: 'Status' },
    ],
  },
  {
    id: 'soll_forderungen', gruppe: G.vertrag, titel: 'Sonstige Forderungen (z. B. nicht geleistete Arbeitsstunden)', tabelle: 'tco.soll_forderungen', bezug: 'adrnr', art: 'adrnr',
    sortierung: 't.erfasst_am, t.id',
    felder: [
      { spalte: 'text', titel: 'Forderung' }, { spalte: 'betrag', titel: 'Betrag', art: 'betrag' }, { spalte: 'status', titel: 'Status' },
      { spalte: 'bezahlt_am', titel: 'Bezahlt am', art: 'datum' }, { spalte: 'zahlweg', titel: 'Zahlweg' }, { spalte: 'erfasst_am', titel: 'Gestellt am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'zuwendung', gruppe: G.vertrag, titel: 'Zuwendungsbestätigungen', tabelle: 'tco.zuw_kopf', bezug: 'adrnr', art: 'adrnr', sortierung: 't.jahr, t.lfdnr',
    felder: [
      { spalte: 'zbnr', titel: 'Nummer' }, { spalte: 'jahr', titel: 'Jahr', art: 'zahl' }, { spalte: 'art', titel: 'Art' }, { spalte: 'status', titel: 'Status' },
      { spalte: 'spender_name', titel: 'Name' }, { spalte: 'spender_anschrift', titel: 'Anschrift' }, { spalte: 'spender_email', titel: 'E-Mail' },
      { spalte: 'betrag', titel: 'Betrag', art: 'betrag' }, { spalte: 'tag', titel: 'Tag der Zuwendung', art: 'datum' },
      { spalte: 'ausgestellt_am', titel: 'Ausgestellt am', art: 'datum' }, { spalte: 'versand_status', titel: 'Versand' },
    ],
  },
  {
    id: 'zuwendung_merkmal', gruppe: G.vertrag, titel: 'Spenden: Zuordnung von Buchungen', tabelle: 'tco.zuw_merkmal', bezug: 'adrnr', art: 'adrnr',
    sortierung: 't.internenr, t.posnr',
    felder: [
      { spalte: 'internenr', titel: 'FI-Beleg' }, { spalte: 'konto', titel: 'Konto' }, { spalte: 'verzicht', titel: 'Verzicht auf Erstattung', art: 'janein' },
      { spalte: 'ausschluss', titel: 'Ausschluss' }, { spalte: 'grund', titel: 'Grund' },
    ],
  },

  // ---------------------------------------------------------------- Rechnungen und Verzehr
  {
    id: 'hallenrechnungen', gruppe: G.rechnung, titel: 'Hallenrechnungen', tabelle: 'tco.rgkopf', bezug: 'adrnr', art: 'adrnr', sortierung: 't.jahr, t.rgnr',
    hinweis: 'Status: 1 in Bearbeitung, 2 gedruckt, 3 versendet, 4 bezahlt, 5 teilbezahlt, 6 Forderung ausgefallen.',
    felder: [
      { spalte: 'rgnr_txt', titel: 'Rechnung' }, { spalte: 'kunde', titel: 'Kunde laut Buchungssystem' }, { spalte: 'betrag', titel: 'Betrag', art: 'betrag' },
      { spalte: 'status', titel: 'Status' }, { spalte: 'zahlart', titel: 'Zahlart' }, { spalte: 'angelegt_am', titel: 'Angelegt am', art: 'datum' },
      { spalte: 'versendet', titel: 'Versendet', art: 'datum' }, { spalte: 'bezahlt', titel: 'Bezahlt', art: 'datum' },
    ],
  },
  {
    id: 'teilzahlungen', gruppe: G.rechnung, titel: 'Teilzahlungen auf Hallenrechnungen', tabelle: 'tco.rgtz', bezug: 'adrnr', art: 'adrnr', sortierung: 't.rgnr_txt, t.fibeleg',
    felder: [{ spalte: 'rgnr_txt', titel: 'Rechnung' }, { spalte: 'fibeleg', titel: 'FI-Beleg' }, { spalte: 'betrag', titel: 'Betrag', art: 'betrag' }],
  },
  {
    id: 'verzehr_belege', gruppe: G.rechnung, titel: 'Verzehrabrechnungen (Clubhaus)', tabelle: 'tco.vz_belege', bezug: 'adrnr', art: 'adrnr', sortierung: 't.datum, t.rgnr',
    felder: [
      { spalte: 'rgnr', titel: 'Beleg' }, { spalte: 'art', titel: 'Art' }, { spalte: 'datum', titel: 'Datum', art: 'datum' }, { spalte: 'monat', titel: 'Monat' },
      { spalte: 'betrag', titel: 'Betrag', art: 'betrag' }, { spalte: 'status', titel: 'Status' }, { spalte: 'zahlart', titel: 'Zahlart' },
      { spalte: 'bezahlt_am', titel: 'Bezahlt am', art: 'datum' }, { spalte: 'email', titel: 'E-Mail' }, { spalte: 'mobil', titel: 'Mobil' },
    ],
  },
  {
    id: 'onlinezahlungen', gruppe: G.rechnung, titel: 'Online-Zahlungen (SumUp, PayPal)', tabelle: 'tco.oz_zahlungen', bezug: 'adrnr', art: 'adrnr', sortierung: 't.id',
    hinweis: 'Kartendaten und PayPal-Konten kennt nur der Anbieter; das Portal speichert Betrag, Zweck, Stand und die Kennung der Zahlung beim Anbieter.',
    felder: [
      { spalte: 'referenz', titel: 'Referenz' }, { spalte: 'anbieter', titel: 'Anbieter' }, { spalte: 'text', titel: 'Zweck' }, { spalte: 'betrag', titel: 'Betrag', art: 'zahl' },
      { spalte: 'status', titel: 'Stand' }, { spalte: 'angelegt_am', titel: 'Begonnen', art: 'zeitpunkt' }, { spalte: 'bezahlt_am', titel: 'Bezahlt', art: 'zeitpunkt' },
      { spalte: 'transaktion', titel: 'Kennung beim Anbieter' },
    ],
  },
  {
    id: 'platz_vorkasse', gruppe: G.rechnung, titel: 'Vorkasse für Hallenbuchungen', tabelle: 'tco.platz_vorkasse', bezug: 'adrnr', art: 'adrnr', sortierung: 't.angelegt_am',
    felder: [
      { spalte: 'datum', titel: 'Spieltag', art: 'datum' }, { spalte: 'betrag', titel: 'Betrag', art: 'zahl' }, { spalte: 'status', titel: 'Stand' },
      { spalte: 'frist', titel: 'Zahlen bis', art: 'zeitpunkt' }, { spalte: 'erledigt_am', titel: 'Erledigt', art: 'zeitpunkt' }, { spalte: 'rgnr_txt', titel: 'Rechnung' },
    ],
  },
  {
    id: 'gutscheine', gruppe: G.rechnung, titel: 'Gutscheine und Zehnerkarten (eingelöstes Guthaben)', tabelle: 'tco.gs_gutscheine', bezug: 'adrnr', art: 'adrnr', sortierung: 't.id',
    hinweis: 'Der Einlösecode wird nicht ausgegeben. Der Verbrauch steht als eigene Position auf den Hallenrechnungen.',
    felder: [
      { spalte: 'nummer', titel: 'Nummer' }, { spalte: 'art', titel: 'Art' }, { spalte: 'wert', titel: 'Wert (Euro bzw. Stunden)', art: 'zahl' },
      { spalte: 'gueltig_bis', titel: 'Gültig bis', art: 'datum' }, { spalte: 'status', titel: 'Status' }, { spalte: 'eingeloest_am', titel: 'Eingelöst am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'verzehr_posten', gruppe: G.rechnung, titel: 'Verzehrpositionen (Clubhaus)', tabelle: 'tco.vz_posten', bezug: 'adrnr', art: 'adrnr', sortierung: 't.datum, t.id',
    felder: [
      { spalte: 'datum', titel: 'Datum', art: 'datum' }, { spalte: 'text', titel: 'Artikel' }, { spalte: 'anzahl', titel: 'Anzahl', art: 'zahl' },
      { spalte: 'betrag', titel: 'Betrag', art: 'betrag' }, { spalte: 'selbst', titel: 'Selbst angeschrieben', art: 'janein' }, { spalte: 'rgnr', titel: 'Beleg' },
      { spalte: 'storniert_am', titel: 'Storniert am', art: 'zeitpunkt' },
    ],
  },

  // ---------------------------------------------------------------- Halle und Plätze
  {
    id: 'buchungen', gruppe: G.platz, titel: 'Platzbuchungen über das Portal', tabelle: 'tco.bookings', bezug: 'benutzer_id', art: 'benutzer', sortierung: 't.datum, t.time_start',
    hinweis: 'Enthalten sind Buchungen, die mit dem Portal-Benutzer des Mitglieds verknüpft sind. Ältere Buchungen aus dem externen Buchungssystem führen nur einen Namen und sind hier nicht zugeordnet.',
    felder: [
      { spalte: 'datum', titel: 'Datum', art: 'datum' }, { spalte: 'time_start', titel: 'Von' }, { spalte: 'time_ende', titel: 'Bis' }, { spalte: 'platz', titel: 'Platz' },
      { spalte: 'status', titel: 'Status' }, { spalte: 'preis', titel: 'Preis', art: 'betrag' }, { spalte: 'quelle', titel: 'Quelle' },
      { spalte: 'erstellt_um', titel: 'Gebucht am', art: 'zeitpunkt' }, { spalte: 'storno_portal', titel: 'Storniert am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'ferienstunden', gruppe: G.platz, titel: 'Kostenfreie Ferienstunden (Jugendtraining)', tabelle: 'tco.bookings', bezug: 'jugend_adrnr', art: 'adrnr', sortierung: 't.datum, t.time_start',
    hinweis: 'Hallenstunden in ausgefallenen Trainingszeiten, die für das Kind ohne Stundenbeitrag gebucht wurden – auch wenn ein Elternteil gebucht hat.',
    felder: [
      { spalte: 'datum', titel: 'Datum', art: 'datum' }, { spalte: 'time_start', titel: 'Von' }, { spalte: 'time_ende', titel: 'Bis' }, { spalte: 'platz', titel: 'Platz' },
      { spalte: 'status', titel: 'Status' }, { spalte: 'erstellt_um', titel: 'Gebucht am', art: 'zeitpunkt' }, { spalte: 'storno_portal', titel: 'Storniert am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'abo_wunsch', gruppe: G.platz, titel: 'Abo-Wünsche (Halle)', tabelle: 'tco.abo_wunsch', bezug: 'adrnr', art: 'adrnr', sortierung: 't.id',
    felder: [
      { spalte: 'art', titel: 'Art' }, { spalte: 'name', titel: 'Name' }, { spalte: 'wochentag', titel: 'Wochentag', art: 'zahl' }, { spalte: 'von', titel: 'Von', art: 'minuten' },
      { spalte: 'bis', titel: 'Bis', art: 'minuten' }, { spalte: 'status', titel: 'Status' }, { spalte: 'angelegt', titel: 'Angelegt', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'schluessel', gruppe: G.platz, titel: 'Hallenschlüssel (Bestand)', tabelle: 'tco.schluessel', bezug: 'adrnr', art: 'adrnr', sortierung: 't.counter',
    felder: [{ spalte: 'ausgabe', titel: 'Ausgabe', art: 'datum' }, { spalte: 'ruecknahme', titel: 'Rücknahme', art: 'datum' }],
  },
  {
    id: 'schluessel_vorgang', gruppe: G.platz, titel: 'Hallenschlüssel: Ausgaben und Rückgaben', tabelle: 'tco.schluessel_vorgang', bezug: 'adrnr', art: 'adrnr',
    sortierung: 't.datum, t.id',
    felder: [
      { spalte: 'nummer', titel: 'Vorgang' }, { spalte: 'art', titel: 'Art' }, { spalte: 'person', titel: 'Person' }, { spalte: 'datum', titel: 'Datum', art: 'datum' },
      { spalte: 'schluessel_nr', titel: 'Schlüsselnummer' }, { spalte: 'pfand', titel: 'Pfand', art: 'betrag' }, { spalte: 'status', titel: 'Status' },
      { spalte: 'quittiert_am', titel: 'Quittiert am', art: 'zeitpunkt' }, { spalte: 'quittiert_von', titel: 'Quittiert von' },
    ],
  },
  {
    id: 'spielpartner_gesuche', gruppe: G.platz, titel: 'Spielpartner: Gesuche', tabelle: 'tco.sp_gesuche', bezug: 'adrnr', art: 'adrnr', sortierung: 't.id',
    felder: [
      { spalte: 'created_at', titel: 'Aufgegeben am', art: 'zeitpunkt' }, { spalte: 'name', titel: 'Anzeigename' }, { spalte: 'spielform', titel: 'Spielform' },
      { spalte: 'datum', titel: 'Termin', art: 'datum' }, { spalte: 'zeit_text', titel: 'Zeit (frei)' }, { spalte: 'ort', titel: 'Ort' },
      { spalte: 'nachricht', titel: 'Nachricht' }, { spalte: 'status', titel: 'Status' },
    ],
  },
  {
    id: 'spielpartner_zusagen', gruppe: G.platz, titel: 'Spielpartner: Zusagen', tabelle: 'tco.sp_zusagen', bezug: 'adrnr', art: 'adrnr', sortierung: 't.id',
    felder: [
      { spalte: 'created_at', titel: 'Zugesagt am', art: 'zeitpunkt' }, { spalte: 'gesuch_id', titel: 'Gesuch', art: 'zahl' }, { spalte: 'nachricht', titel: 'Nachricht' },
      { spalte: 'status', titel: 'Status' },
    ],
  },
  {
    id: 'spielpartner_profil', gruppe: G.platz, titel: 'Spielpartner: Spielerprofil', tabelle: 'tco.sp_profile', bezug: 'adrnr', art: 'adrnr',
    felder: [
      { spalte: 'name', titel: 'Anzeigename' }, { spalte: 'aktiv', titel: 'In der Spielerliste sichtbar', art: 'janein' }, { spalte: 'zeiten', titel: 'Wochenzeiten' },
      { spalte: 'einzel', titel: 'Einzel', art: 'janein' }, { spalte: 'doppel', titel: 'Doppel', art: 'janein' }, { spalte: 'updated_at', titel: 'Geändert am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'tour_spieler', gruppe: G.sport, titel: 'Club-Tour: Tour-Spieler', tabelle: 'tco.tour_spieler', bezug: 'adrnr', art: 'adrnr',
    felder: [
      { spalte: 'name', titel: 'Name des Tour-Spielers' }, { spalte: 'angelegt_am', titel: 'Angelegt am', art: 'zeitpunkt' },
      { spalte: 'punkte_frei', titel: 'Freie Trainingspunkte' },
      { spalte: 'turniere', titel: 'Gespielte Turniere', sql: '(select count(*) from tco.tour_punkte p where p.spieler_id = t.id)' },
      { spalte: 'ranglistenpunkte', titel: 'Ranglistenpunkte (alle Turniere)', sql: '(select coalesce(sum(p.punkte), 0) from tco.tour_punkte p where p.spieler_id = t.id)' },
    ],
    hinweis: 'Spielstand der Club-Tour (Simulator): Fähigkeiten, Aussehen, Meldungen und Spiele des Tour-Spielers stehen in der App „Club-Tour“.',
  },
  {
    id: 'spielpartner_anfragen', gruppe: G.platz, titel: 'Spielpartner: gesendete Anfragen', tabelle: 'tco.sp_anfragen', bezug: 'von_benutzer', art: 'benutzer', sortierung: 't.id',
    felder: [{ spalte: 'created_at', titel: 'Gesendet am', art: 'zeitpunkt' }, { spalte: 'nachricht', titel: 'Nachricht' }],
  },
  {
    id: 'schaden', gruppe: G.platz, titel: 'Schadensmeldungen (als Melder)', tabelle: 'tco.ih_meldung', bezug: 'melder_id', art: 'benutzer', sortierung: 't.id',
    felder: [
      { spalte: 'nummer', titel: 'Meldung' }, { spalte: 'eingang', titel: 'Eingang', art: 'zeitpunkt' }, { spalte: 'melder_name', titel: 'Melder' },
      { spalte: 'beschreibung', titel: 'Beschreibung' }, { spalte: 'status', titel: 'Status' },
    ],
  },

  // ---------------------------------------------------------------- Sport und Jugendtraining
  {
    id: 'trainingszeiten', gruppe: G.sport, titel: 'Jugendtraining: Trainingszeiten', tabelle: 'tco.tn_trainingszeit', bezug: 'adrnr', art: 'adrnr',
    sortierung: 't.jahr, t.saison, t.wochentag, t.von',
    felder: [
      { spalte: 'jahr', titel: 'Jahr', art: 'zahl' }, { spalte: 'saison', titel: 'Saison' }, { spalte: 'wochentag', titel: 'Wochentag', art: 'zahl' },
      { spalte: 'von', titel: 'Von' }, { spalte: 'bis', titel: 'Bis' }, { spalte: 'bemerkung', titel: 'Bemerkung' },
    ],
  },
  {
    id: 'trainingsplan_alt', gruppe: G.sport, titel: 'Jugendtraining: Trainingsplan (Altbestand)', tabelle: 'tco.tplan', bezug: 'adrnr', art: 'adrnr', sortierung: 't.datum_von',
    felder: [
      { spalte: 'datum_von', titel: 'Von', art: 'datum' }, { spalte: 'datum_bin', titel: 'Bis', art: 'datum' }, { spalte: 'wochentag', titel: 'Wochentag' },
      { spalte: 'anzahl', titel: 'Anzahl', art: 'zahl' },
    ],
  },
  {
    id: 'jt_rueckmeldung', gruppe: G.sport, titel: 'Jugendtraining: zurückgemeldete Zeiten', tabelle: 'tco.jrueckm', bezug: 'adrnr', art: 'adrnr', sortierung: 't.datum',
    felder: [
      { spalte: 'datum', titel: 'Datum', art: 'datum' }, { spalte: 'trainingsart', titel: 'Trainingsart' }, { spalte: 'anzahl', titel: 'Stunden', art: 'zahl' },
      { spalte: 'abgerechnet', titel: 'Abgerechnet' },
    ],
  },
  {
    id: 'jt_nachweis', gruppe: G.sport, titel: 'Jugendtraining: Zeitnachweise (Trainer)', tabelle: 'tco.jt_doku', bezug: 'adrnr', art: 'adrnr', sortierung: 't.monat',
    felder: [
      { spalte: 'monat', titel: 'Monat' }, { spalte: 'belegnr', titel: 'Beleg' }, { spalte: 'stunden', titel: 'Stunden', art: 'zahl' }, { spalte: 'betrag', titel: 'Betrag', art: 'betrag' },
      { spalte: 'erstellt_am', titel: 'Erstellt am', art: 'datum' }, { spalte: 'bezahlt_am', titel: 'Bezahlt am', art: 'datum' }, { spalte: 'bezahlt_betrag', titel: 'Bezahlt', art: 'betrag' },
    ],
  },
  {
    id: 'pauschale_erklaerung', gruppe: G.bank, titel: 'Jahreserklärung zur Übungsleiter-/Ehrenamtspauschale', tabelle: 'tco.pauschale_erklaerung', bezug: 'adrnr', art: 'adrnr', sortierung: 't.jahr',
    felder: [
      { spalte: 'jahr', titel: 'Jahr' }, { spalte: 'art', titel: 'Pauschale' }, { spalte: 'weg', titel: 'Erfasst als' },
      { spalte: 'erklaert_am', titel: 'Erklärt am', art: 'datum' }, { spalte: 'text', titel: 'Erklärung' },
    ],
  },
  {
    id: 'zahlungslauf', gruppe: G.bank, titel: 'Überweisungen im Zahlungslauf', tabelle: 'tco.zahlungslauf_positionen', bezug: 'adrnr', art: 'adrnr', sortierung: 't.id',
    felder: [
      { spalte: 'empfaenger', titel: 'Empfänger' }, { spalte: 'betrag', titel: 'Betrag', art: 'betrag' }, { spalte: 'zweck', titel: 'Verwendungszweck' },
      { spalte: 'verguetungsart', titel: 'Vergütungsart' },
    ],
  },
  {
    id: 'training_einteilung', gruppe: G.sport, titel: 'Trainingsplaner: Einteilung als Trainer', tabelle: 'tco.platzbelegung_trainer', bezug: 'adrnr', art: 'adrnr',
    join: 'join tco.platzbelegungen b on b.id = t.belegung_id', sortierung: 'b.datum_von',
    felder: [
      { spalte: 'bezeichnung', titel: 'Training', sql: 'b.bezeichnung' }, { spalte: 'von', titel: 'Von', art: 'datum', sql: 'coalesce(t.datum_von, b.datum_von)' },
      { spalte: 'bis', titel: 'Bis', art: 'datum', sql: 'coalesce(t.datum_bis, b.datum_bis)' },
      { spalte: 'uhrzeit', titel: 'Uhrzeit', sql: "to_char(coalesce(t.zeit_von, b.zeit_von), 'HH24:MI') || '–' || to_char(coalesce(t.zeit_bis, b.zeit_bis), 'HH24:MI')" },
    ],
  },
  {
    id: 'trainerentgelt', gruppe: G.sport, titel: 'Trainerentgelt', tabelle: 'tco.trentgelt', bezug: 'adrnr', art: 'adrnr', sortierung: 't.valid_to',
    felder: [{ spalte: 'valid_to', titel: 'Gültig bis', art: 'datum' }, { spalte: 'betrag', titel: 'Entgelt je Stunde', art: 'betrag' }],
  },
  {
    id: 'schnupper', gruppe: G.sport, titel: 'Schnuppertraining: Anmeldung', tabelle: 'tco.schnupper', bezug: 'adrnr', art: 'adrnr',
    felder: [
      { spalte: 'nummer', titel: 'Nummer' }, { spalte: 'eingang', titel: 'Eingang', art: 'zeitpunkt' }, { spalte: 'status', titel: 'Status' },
      { spalte: 'alter_jahre', titel: 'Alter', art: 'zahl' }, { spalte: 'stufe', titel: 'Spielstärke' }, { spalte: 'erziehungsberechtigt', titel: 'Erziehungsberechtigte Person' },
      { spalte: 'mitteilung', titel: 'Mitteilung' }, { spalte: 'einwilligung_am', titel: 'Einwilligung am', art: 'zeitpunkt' }, { spalte: 'einheit1', titel: 'Einheit 1', art: 'datum' },
      { spalte: 'einheit2', titel: 'Einheit 2', art: 'datum' }, { spalte: 'trainer', titel: 'Trainer' }, { spalte: 'notiz', titel: 'Notiz' },
    ],
  },
  {
    id: 'schnupper_einheiten', gruppe: G.sport, titel: 'Schnuppertraining: besuchte Einheiten', tabelle: 'tco.schnupper_einheiten', bezug: 'schnupper_adrnr', art: 'adrnr',
    sortierung: 't.datum', felder: [{ spalte: 'datum', titel: 'Datum', art: 'datum' }],
  },
  {
    id: 'schnupper_trainer', gruppe: G.sport, titel: 'Schnuppertraining: gehaltene Einheiten (Trainer)', tabelle: 'tco.schnupper_einheiten', bezug: 'trainer_adrnr', art: 'adrnr',
    sortierung: 't.datum', felder: [{ spalte: 'datum', titel: 'Datum', art: 'datum' }, { spalte: 'erfasst_am', titel: 'Erfasst am', art: 'zeitpunkt' }],
  },
  {
    id: 'vertragsangebote', gruppe: G.sport, titel: 'Beitrittsangebote nach dem Schnuppertraining', tabelle: 'tco.vertragsangebote', bezug: 'schnupper_adrnr', art: 'adrnr',
    sortierung: 't.id',
    felder: [
      { spalte: 'nummer', titel: 'Nummer' }, { spalte: 'status', titel: 'Status' }, { spalte: 'email', titel: 'E-Mail' }, { spalte: 'gueltig_bis', titel: 'Gültig bis', art: 'datum' },
      { spalte: 'erstellt_am', titel: 'Erstellt am', art: 'zeitpunkt' }, { spalte: 'geoeffnet_am', titel: 'Geöffnet am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'turniere', gruppe: G.sport, titel: 'Turnierteilnahmen', tabelle: 'tco.turnier_teilnehmer', bezug: 'adrnr', art: 'adrnr', sortierung: 't.id',
    felder: [
      { spalte: 'turnier', titel: 'Turnier', sql: '(select x.name from tco.turniere x where x.id = t.turnier_id)' }, { spalte: 'vorname', titel: 'Vorname' },
      { spalte: 'nachname', titel: 'Nachname' }, { spalte: 'geburtsjahr', titel: 'Geburtsjahr', art: 'zahl' }, { spalte: 'geschlecht', titel: 'Geschlecht' },
      { spalte: 'email', titel: 'E-Mail' }, { spalte: 'telefon', titel: 'Telefon' }, { spalte: 'lk', titel: 'Leistungsklasse', art: 'zahl' },
      { spalte: 'status', titel: 'Status' }, { spalte: 'angemeldet_am', titel: 'Angemeldet am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'mannschaftsmeldung', gruppe: G.sport, titel: 'Mannschaftsmeldung: Angaben', tabelle: 'tco.mm_antworten', bezug: 'adrnr', art: 'adrnr',
    sortierung: 't.abfrage_id, t.gruppe_id', hinweis: 'Wahl: 1 fest, 2 Ersatz, 3 nicht.',
    felder: [
      { spalte: 'abfrage_id', titel: 'Abfrage', art: 'zahl' }, { spalte: 'mannschaft', titel: 'Mannschaft', sql: '(select g.name from tco.kal_gruppen g where g.id = t.gruppe_id)' },
      { spalte: 'wahl', titel: 'Wahl', art: 'zahl' }, { spalte: 'geaendert_am', titel: 'Geändert am', art: 'zeitpunkt' }, { spalte: 'geaendert_von', titel: 'Geändert von' },
    ],
  },
  {
    id: 'mannschaftsmeldung_bemerkung', gruppe: G.sport, titel: 'Mannschaftsmeldung: Bemerkungen', tabelle: 'tco.mm_bemerkungen', bezug: 'adrnr', art: 'adrnr',
    sortierung: 't.abfrage_id', felder: [{ spalte: 'abfrage_id', titel: 'Abfrage', art: 'zahl' }, { spalte: 'text', titel: 'Bemerkung' }],
  },

  // ---------------------------------------------------------------- Vereinsleben
  {
    id: 'kassenpruefer', gruppe: G.verein, titel: 'Kassenprüfungen als Kassenprüfer', tabelle: 'tco.kp_pruefungen', bezug: 'pruefer_adrnr', art: 'adrnr',
    bedingung: 't.pruefer_adrnr && {ids}', sortierung: 't.jahr',
    felder: [
      { spalte: 'jahr', titel: 'Geschäftsjahr' }, { spalte: 'datum', titel: 'Tag der Prüfung', art: 'datum' },
      { spalte: 'pruefer', titel: 'Kassenprüfer' }, { spalte: 'status', titel: 'Status' },
    ],
  },
  {
    id: 'kassenpruefer_bestaetigung', gruppe: G.verein, titel: 'Kassenprüfungen: eigene Bestätigungen', tabelle: 'tco.kp_bestaetigungen', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.kp_pruefungen p on p.id = t.pruefung_id', sortierung: 't.erstellt_am',
    felder: [
      { spalte: 'jahr', titel: 'Geschäftsjahr', sql: 'p.jahr' }, { spalte: 'name', titel: 'Name' }, { spalte: 'weg', titel: 'Weg' },
      { spalte: 'erstellt_am', titel: 'Bestätigt am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'gruppen', gruppe: G.verein, titel: 'Mitgliedergruppen und Mannschaften', tabelle: 'tco.kal_gruppe_mitglieder', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.kal_gruppen g on g.id = t.gruppe_id', sortierung: 'g.name',
    felder: [{ spalte: 'gruppe', titel: 'Gruppe', sql: 'g.name' }, { spalte: 'rolle', titel: 'Rolle' }, { spalte: 'regel', titel: 'Über Regelwerk zugeordnet', art: 'janein' }],
  },
  {
    id: 'gruppen_ausschluesse', gruppe: G.verein, titel: 'Mitgliedergruppen: von Hand oder selbst ausgetragen', tabelle: 'tco.kal_gruppe_ausschluesse', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.kal_gruppen g on g.id = t.gruppe_id', sortierung: 'g.name',
    felder: [{ spalte: 'gruppe', titel: 'Gruppe (Regelwerk nimmt nicht wieder auf)', sql: 'g.name' }, { spalte: 'am', titel: 'Ausgetragen am', art: 'zeitpunkt' }],
  },
  {
    id: 'kalender', gruppe: G.verein, titel: 'Vereinskalender: An- und Abmeldungen', tabelle: 'tco.kal_anmeldungen', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.kal_events e on e.id = t.event_id', sortierung: 'e.beginn',
    felder: [
      { spalte: 'veranstaltung', titel: 'Veranstaltung', sql: 'e.titel' }, { spalte: 'beginn', titel: 'Beginn', art: 'zeitpunkt', sql: 'e.beginn' },
      { spalte: 'status', titel: 'Rückmeldung' }, { spalte: 'begleitung', titel: 'Begleitpersonen', art: 'zahl' }, { spalte: 'kommentar', titel: 'Kommentar' },
      { spalte: 'geaendert_am', titel: 'Geändert am', art: 'zeitpunkt' }, { spalte: 'geaendert_von', titel: 'Geändert von' },
    ],
  },
  {
    id: 'verleih', gruppe: G.verein, titel: 'Verleih: Reservierungen und Ausleihen (Ballmaschine, Leihschläger …)', tabelle: 'tco.verleih_reservierung', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.inv_gegenstand g on g.id = t.gegenstand_id', sortierung: 't.von',
    felder: [
      { spalte: 'gegenstand', titel: 'Gegenstand', sql: 'g.bezeichnung' }, { spalte: 'menge', titel: 'Menge' },
      { spalte: 'von', titel: 'Von', art: 'zeitpunkt' }, { spalte: 'bis', titel: 'Bis', art: 'zeitpunkt' }, { spalte: 'status', titel: 'Stand' },
      { spalte: 'zustand', titel: 'Zustand bei Rückgabe' }, { spalte: 'rgnr_txt', titel: 'Rechnung' },
    ],
  },
  {
    id: 'kalender_helfer', gruppe: G.verein, titel: 'Vereinskalender: Einträge im Helferplan', tabelle: 'tco.kal_helfer', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.kal_helfer_aufgaben ha on ha.id = t.aufgabe_id left join tco.kal_events e on e.id = ha.event_id', sortierung: 'e.beginn',
    felder: [
      { spalte: 'veranstaltung', titel: 'Veranstaltung', sql: 'e.titel' }, { spalte: 'beginn', titel: 'Beginn', art: 'zeitpunkt', sql: 'e.beginn' },
      { spalte: 'aufgabe', titel: 'Aufgabe', sql: 'ha.titel' }, { spalte: 'eingetragen_am', titel: 'Eingetragen am', art: 'zeitpunkt' }, { spalte: 'eingetragen_von', titel: 'Eingetragen von' },
    ],
  },
  {
    id: 'foto_einwilligung', gruppe: G.verein, titel: 'Foto-Einwilligung: letzte Antwort', tabelle: 'tco.bild_einwilligung', bezug: 'adrnr', art: 'adrnr', sortierung: 't.am',
    felder: [
      { spalte: 'antwort', titel: 'Veröffentlichung erlaubt', sql: "case when t.antwort then 'Ja' else 'Nein' end" }, { spalte: 'am', titel: 'Geantwortet am', art: 'zeitpunkt' },
      { spalte: 'quelle', titel: 'Weg', sql: "case t.quelle when 'PORTAL' then 'im Portal' when 'LINK' then 'Link aus der E-Mail' else 'Mitgliedsstamm' end" },
    ],
  },
  {
    id: 'foto_anfrage', gruppe: G.verein, titel: 'Foto-Einwilligung: Anfrage per E-Mail', tabelle: 'tco.bild_einwilligung_anfrage', bezug: 'adrnr', art: 'adrnr', sortierung: 't.angefragt_am',
    felder: [{ spalte: 'angefragt_am', titel: 'Angefragt am', art: 'zeitpunkt' }, { spalte: 'fehler', titel: 'Hinweis zum Versand' }],
  },
  {
    id: 'kalender_bilder', gruppe: G.verein, titel: 'Vereinskalender: hochgeladene Bilder (liegen in Immich)', tabelle: 'tco.kal_bilder', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.kal_events e on e.id = t.event_id', sortierung: 't.am',
    felder: [
      { spalte: 'veranstaltung', titel: 'Veranstaltung', sql: 'e.titel' }, { spalte: 'beginn', titel: 'Beginn', art: 'zeitpunkt', sql: 'e.beginn' },
      { spalte: 'dateiname', titel: 'Datei' }, { spalte: 'von', titel: 'Hochgeladen von' }, { spalte: 'am', titel: 'Hochgeladen am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'kalender_fahrer', gruppe: G.verein, titel: 'Vereinskalender: angebotene Fahrten (Fahrgemeinschaft)', tabelle: 'tco.kal_fahrt', bezug: 'fahrer_adrnr', art: 'adrnr',
    join: 'left join tco.kal_events e on e.id = t.event_id', sortierung: 'e.beginn',
    felder: [
      { spalte: 'veranstaltung', titel: 'Veranstaltung', sql: 'e.titel' }, { spalte: 'beginn', titel: 'Beginn', art: 'zeitpunkt', sql: 'e.beginn' },
      { spalte: 'plaetze', titel: 'Freie Plätze' }, { spalte: 'abfahrt', titel: 'Abfahrt' }, { spalte: 'treffpunkt', titel: 'Treffpunkt' }, { spalte: 'notiz', titel: 'Notiz' },
    ],
  },
  {
    id: 'kalender_mitfahrt', gruppe: G.verein, titel: 'Vereinskalender: Mitfahrten (Fahrgemeinschaft)', tabelle: 'tco.kal_mitfahrt', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.kal_events e on e.id = t.event_id left join tco.kal_fahrt f on f.id = t.fahrt_id left join tco.mitglieder fm on fm.adrnr = f.fahrer_adrnr', sortierung: 'e.beginn',
    felder: [
      { spalte: 'veranstaltung', titel: 'Veranstaltung', sql: 'e.titel' }, { spalte: 'beginn', titel: 'Beginn', art: 'zeitpunkt', sql: 'e.beginn' },
      { spalte: 'fahrer', titel: 'Fahrer', sql: "concat_ws(' ', fm.vorname, fm.nachname)" }, { spalte: 'am', titel: 'Eingetragen am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'kalender_selbst', gruppe: G.verein, titel: 'Vereinskalender: „Komme selbst“ (Fahrgemeinschaft)', tabelle: 'tco.kal_fahrt_selbst', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.kal_events e on e.id = t.event_id', sortierung: 'e.beginn',
    felder: [
      { spalte: 'veranstaltung', titel: 'Veranstaltung', sql: 'e.titel' }, { spalte: 'beginn', titel: 'Beginn', art: 'zeitpunkt', sql: 'e.beginn' },
      { spalte: 'am', titel: 'Eingetragen am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'kalender_ersatz', gruppe: G.verein, titel: 'Vereinskalender: als Ersatz angefragt', tabelle: 'tco.kal_ersatz', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.kal_events e on e.id = t.event_id', sortierung: 'e.beginn',
    felder: [
      { spalte: 'veranstaltung', titel: 'Veranstaltung', sql: 'e.titel' }, { spalte: 'beginn', titel: 'Beginn', art: 'zeitpunkt', sql: 'e.beginn' },
      { spalte: 'angefragt_am', titel: 'Angefragt am', art: 'zeitpunkt' }, { spalte: 'angefragt_von', titel: 'Angefragt von' },
    ],
  },
  {
    id: 'vorstand', gruppe: G.verein, titel: 'Vorstandssitzungen: Teilnahme', tabelle: 'tco.vs_teilnehmer', bezug: 'adrnr', art: 'adrnr', sortierung: 't.sitzung_id',
    felder: [
      { spalte: 'sitzung_id', titel: 'Sitzung', art: 'zahl' }, { spalte: 'name', titel: 'Name' }, { spalte: 'rolle', titel: 'Rolle' }, { spalte: 'art', titel: 'Art' },
      { spalte: 'status', titel: 'Teilnahme' },
    ],
  },
  {
    id: 'vorstand_anwesenheit', gruppe: G.verein, titel: 'Sitzungen und Generalversammlung: Anwesenheitsliste', tabelle: 'tco.vs_anwesenheit', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.vs_sitzungen vs on vs.id = t.sitzung_id', sortierung: 'vs.datum',
    felder: [
      { spalte: 'sitzung', titel: 'Sitzung', sql: 'vs.titel' }, { spalte: 'datum', titel: 'Datum', art: 'datum', sql: 'vs.datum' },
      { spalte: 'weg', titel: 'Erfasst über' }, { spalte: 'erfasst_am', titel: 'Erfasst am', art: 'zeitpunkt' }, { spalte: 'erfasst_von', titel: 'Erfasst von' },
    ],
  },
  {
    id: 'vorstand_signaturen', gruppe: G.verein, titel: 'Vorstandssitzungen: Signaturen des Protokolls', tabelle: 'tco.vs_signaturen', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.vs_sitzungen vs on vs.id = t.sitzung_id', sortierung: 't.erstellt_am',
    felder: [
      { spalte: 'sitzung', titel: 'Sitzung', sql: 'vs.titel' }, { spalte: 'votum', titel: 'Meinung' }, { spalte: 'kommentar', titel: 'Kommentar' },
      { spalte: 'weg', titel: 'Abgegeben über' }, { spalte: 'erstellt_am', titel: 'Zeitpunkt', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'vorstand_wahl', gruppe: G.verein, titel: 'Generalversammlung: Kandidatur bei der Vorstandswahl', tabelle: 'tco.vs_wahl_amt', bezug: 'adrnr', art: 'adrnr',
    join: 'join tco.vs_wahl w on w.id = t.wahl_id left join tco.vs_sitzungen vs on vs.id = w.sitzung_id', sortierung: 'vs.datum',
    felder: [
      { spalte: 'datum', titel: 'Versammlung', sql: 'vs.datum', art: 'datum' }, { spalte: 'amt', titel: 'Amt' },
      { spalte: 'einzel', titel: 'Einzelwahl', sql: "case when t.einzel then 'ja' else 'nein' end" },
      { spalte: 'angenommen', titel: 'Wahl angenommen', sql: "case when t.angenommen then 'ja' else 'nein' end" },
    ],
  },
  {
    id: 'vorstand_stimmen', gruppe: G.verein, titel: 'Sitzungen: digitale Stimmen zu Beschlüssen', tabelle: 'tco.vs_stimmen', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.vs_eintraege x on x.id = t.eintrag_id', sortierung: 't.erstellt_am',
    felder: [
      { spalte: 'beschluss', titel: 'Beschluss', sql: 'x.text' }, { spalte: 'stimme', titel: 'Stimme' }, { spalte: 'kommentar', titel: 'Kommentar' },
      { spalte: 'weg', titel: 'Abgegeben über' }, { spalte: 'erstellt_am', titel: 'Zeitpunkt', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'vorstand_abstimmung_stimmen', gruppe: G.verein, titel: 'Sitzungen: laufende Abstimmungen per QR-Code', tabelle: 'tco.vs_abstimmung_stimmen', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.vs_abstimmungen a on a.id = t.abstimmung_id', sortierung: 't.erstellt_am',
    felder: [
      { spalte: 'beschluss', titel: 'Beschluss (Entwurf)', sql: 'a.text' }, { spalte: 'stimme', titel: 'Stimme' }, { spalte: 'kommentar', titel: 'Kommentar' },
      { spalte: 'weg', titel: 'Abgegeben über' }, { spalte: 'geaendert_am', titel: 'Zeitpunkt', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'vorstand_sitzung_erinnerung', gruppe: G.verein, titel: 'Vorstandssitzungen: Erinnerungen vor der Sitzung', tabelle: 'tco.vs_sitzung_erinnerung', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.vs_sitzungen vs on vs.id = t.sitzung_id', sortierung: 't.am',
    felder: [
      { spalte: 'sitzung', titel: 'Sitzung', sql: 'vs.titel' }, { spalte: 'datum', titel: 'Termin', art: 'datum' }, { spalte: 'email', titel: 'E-Mail an' },
      { spalte: 'push', titel: 'Push gesendet', art: 'janein' }, { spalte: 'protokolle', titel: 'Protokolle zum Signieren', art: 'zahl' }, { spalte: 'am', titel: 'Zeitpunkt', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'vorstand_umlauf_stimmen', gruppe: G.verein, titel: 'Vorstand: Stimmen zu Umlaufbeschlüssen', tabelle: 'tco.vs_umlauf_stimmen', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.vs_umlauf u on u.id = t.umlauf_id', sortierung: 't.erstellt_am',
    felder: [
      { spalte: 'umlauf', titel: 'Umlaufbeschluss', sql: 'u.titel' }, { spalte: 'stimme', titel: 'Stimme' }, { spalte: 'kommentar', titel: 'Kommentar' },
      { spalte: 'weg', titel: 'Abgegeben über' }, { spalte: 'erstellt_am', titel: 'Zeitpunkt', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'vorstand_umlauf_folge', gruppe: G.verein, titel: 'Vorstand: vorgesehene Folgeaufgaben aus Umlaufbeschlüssen', tabelle: 'tco.vs_umlauf', bezug: 'folge_adrnr', art: 'adrnr',
    sortierung: 't.id',
    felder: [
      { spalte: 'titel', titel: 'Umlaufbeschluss' }, { spalte: 'folge_titel', titel: 'Aufgabe' }, { spalte: 'folge_faellig', titel: 'Termin', art: 'datum' },
      { spalte: 'status', titel: 'Stand' },
    ],
  },
  {
    id: 'vorstand_ressorts', gruppe: G.verein, titel: 'Vorstand: Zuständigkeit für ein Ressort', tabelle: 'tco.vs_ressorts', bezug: 'adrnr', art: 'adrnr',
    sortierung: 't.position, t.id',
    felder: [{ spalte: 'name', titel: 'Ressort' }, { spalte: 'beschreibung', titel: 'Aufgabenbereich' }, { spalte: 'betrag_max', titel: 'Entscheidet allein bis (€)' }],
  },
  {
    id: 'vorstand_ressorts_vertretung', gruppe: G.verein, titel: 'Vorstand: Vertretung für ein Ressort', tabelle: 'tco.vs_ressorts', bezug: 'vertretung_adrnr', art: 'adrnr',
    sortierung: 't.position, t.id',
    felder: [{ spalte: 'name', titel: 'Ressort' }, { spalte: 'beschreibung', titel: 'Aufgabenbereich' }],
  },
  {
    id: 'vorstand_kapazitaet_standard', gruppe: G.verein, titel: 'Vorstand: Kapazität – üblich verfügbare Stunden je Monat', tabelle: 'tco.vs_kapazitaet_standard', bezug: 'adrnr', art: 'adrnr',
    sortierung: 't.adrnr',
    felder: [{ spalte: 'stunden', titel: 'Stunden je Monat', art: 'zahl' }],
  },
  {
    id: 'vorstand_kapazitaet', gruppe: G.verein, titel: 'Vorstand: Kapazität – abweichende Monate', tabelle: 'tco.vs_kapazitaet', bezug: 'adrnr', art: 'adrnr',
    sortierung: 't.monat',
    felder: [{ spalte: 'monat', titel: 'Monat', art: 'datum' }, { spalte: 'stunden', titel: 'Stunden', art: 'zahl' }],
  },
  {
    id: 'vorstand_schritte', gruppe: G.verein, titel: 'Vorstand: übernommene Aufgaben (Themenparkplatz)', tabelle: 'tco.vs_schritte', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.vs_themen th on th.id = t.thema_id', sortierung: 't.id',
    felder: [
      { spalte: 'thema', titel: 'Thema', sql: 'th.titel' }, { spalte: 'titel', titel: 'Aufgabe' }, { spalte: 'verantwortlich', titel: 'Name' },
      { spalte: 'faellig', titel: 'Termin', art: 'datum' }, { spalte: 'status', titel: 'Stand' }, { spalte: 'erledigt_am', titel: 'Erledigt am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'vorstand_anmerkungen', gruppe: G.verein, titel: 'Vorstand: eigene Anmerkungen zu Aufgaben', tabelle: 'tco.vs_anmerkungen', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.vs_themen th on th.id = t.thema_id', sortierung: 't.erstellt_am',
    felder: [
      { spalte: 'thema', titel: 'Thema', sql: 'th.titel' }, { spalte: 'erstellt_am', titel: 'Geschrieben am', art: 'zeitpunkt' }, { spalte: 'erstellt_von', titel: 'Name' },
      { spalte: 'text', titel: 'Anmerkung' }, { spalte: 'weg', titel: 'Über' },
    ],
  },
  {
    id: 'projekt_arbeit', gruppe: G.verein, titel: 'Projekte: geplanter Arbeitseinsatz', tabelle: 'tco.hh_projekt_arbeit', bezug: 'adrnr', art: 'adrnr', sortierung: 't.id',
    felder: [
      { spalte: 'projekt_id', titel: 'Projekt', art: 'zahl' }, { spalte: 'name', titel: 'Name' }, { spalte: 'taetigkeit', titel: 'Tätigkeit' },
      { spalte: 'stunden', titel: 'Stunden', art: 'zahl' },
    ],
  },
  {
    id: 'projekt_foerderung', gruppe: G.verein, titel: 'Projekte: unterschreibt Förderanträge', tabelle: 'tco.foe_foerderung', bezug: 'unterzeichner_adrnr', art: 'adrnr',
    join: 'left join tco.hh_projekt p on p.id = t.projekt_id left join tco.foe_stellen s on s.id = t.stelle_id', sortierung: 't.id',
    felder: [
      { spalte: 'projekt', titel: 'Projekt', sql: 'p.bezeichnung' }, { spalte: 'stelle', titel: 'Förderstelle', sql: 's.name' },
      { spalte: 'status', titel: 'Stand' }, { spalte: 'antwort_privat', titel: 'Rückantwort an die Privatanschrift' },
    ],
  },
  {
    id: 'projekt_zeit', gruppe: G.verein, titel: 'Projekte: gemeldete Stunden', tabelle: 'tco.hh_projekt_zeit', bezug: 'adrnr', art: 'adrnr', sortierung: 't.datum, t.id',
    felder: [
      { spalte: 'projekt_id', titel: 'Projekt', art: 'zahl' }, { spalte: 'datum', titel: 'Datum', art: 'datum' }, { spalte: 'stunden', titel: 'Stunden', art: 'zahl' },
      { spalte: 'taetigkeit', titel: 'Tätigkeit' }, { spalte: 'status', titel: 'Status' }, { spalte: 'grund', titel: 'Grund' },
    ],
  },
  {
    id: 'arbeitsstunden', gruppe: G.verein, titel: 'Pflicht-Arbeitsstunden', tabelle: 'tco.as_stunden', bezug: 'adrnr', art: 'adrnr', sortierung: 't.datum, t.id',
    felder: [
      { spalte: 'datum', titel: 'Datum', art: 'datum' }, { spalte: 'stunden', titel: 'Stunden', art: 'zahl' }, { spalte: 'taetigkeit', titel: 'Tätigkeit' },
      { spalte: 'quelle', titel: 'Erfasst durch' }, { spalte: 'status', titel: 'Status' }, { spalte: 'grund', titel: 'Grund der Ablehnung' },
      { spalte: 'erfasst_am', titel: 'Erfasst am', art: 'zeitpunkt' }, { spalte: 'entschieden_am', titel: 'Entschieden am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'arbeitsstunden_befreiung', gruppe: G.verein, titel: 'Pflicht-Arbeitsstunden: Befreiungen', tabelle: 'tco.as_befreiungen', bezug: 'adrnr', art: 'adrnr',
    sortierung: 't.jahr',
    felder: [{ spalte: 'jahr', titel: 'Jahr', art: 'zahl' }, { spalte: 'grund', titel: 'Grund' }, { spalte: 'erfasst_am', titel: 'Erfasst am', art: 'zeitpunkt' }],
  },
  {
    id: 'ehrungen', gruppe: G.verein, titel: 'Ehrungen', tabelle: 'tco.ehrungen', bezug: 'adrnr', art: 'adrnr', sortierung: 't.geehrt_am, t.id',
    felder: [
      { spalte: 'art', titel: 'Art' }, { spalte: 'zahl', titel: 'Jahre/Alter', art: 'zahl' }, { spalte: 'jahr', titel: 'Jahr', art: 'zahl' },
      { spalte: 'anlass', titel: 'Anlass' }, { spalte: 'geehrt_am', titel: 'Geehrt am', art: 'datum' }, { spalte: 'geehrt_von', titel: 'Geehrt durch' },
      { spalte: 'notiz', titel: 'Notiz' },
    ],
  },
  {
    id: 'glueckwuensche', gruppe: G.verein, titel: 'Glückwünsche per E-Mail', tabelle: 'tco.glueckwuensche', bezug: 'adrnr', art: 'adrnr', sortierung: 't.gesendet_am, t.id',
    felder: [
      { spalte: 'art', titel: 'Anlass' }, { spalte: 'zahl', titel: 'Jahre/Alter', art: 'zahl' }, { spalte: 'an', titel: 'An' },
      { spalte: 'betreff', titel: 'Betreff' }, { spalte: 'gesendet_am', titel: 'Gesendet am', art: 'zeitpunkt' }, { spalte: 'gesendet_von', titel: 'Gesendet von' },
    ],
  },
  {
    id: 'kein_glueckwunsch', gruppe: G.verein, titel: 'Kein Geburtstagsglückwunsch gewünscht', tabelle: 'tco.kein_glueckwunsch', bezug: 'adrnr', art: 'adrnr',
    felder: [{ spalte: 'geaendert_am', titel: 'Vermerkt am', art: 'zeitpunkt' }, { spalte: 'geaendert_von', titel: 'Vermerkt von' }],
  },
  {
    id: 'inventar_ausleihe', gruppe: G.verein, titel: 'Inventar: Ausleihen', tabelle: 'tco.inv_ausleihe', bezug: 'adrnr', art: 'adrnr',
    join: 'left join tco.inv_gegenstand g on g.id = t.gegenstand_id', sortierung: 't.ausgegeben_am, t.id',
    felder: [
      { spalte: 'inventarnummer', titel: 'Inventarnummer', sql: 'g.nummer' }, { spalte: 'gegenstand', titel: 'Gegenstand', sql: 'g.bezeichnung' },
      { spalte: 'menge', titel: 'Menge', art: 'zahl' },
      { spalte: 'ausgegeben_am', titel: 'Ausgegeben am', art: 'datum' }, { spalte: 'rueckgabe_geplant', titel: 'Rückgabe geplant', art: 'datum' },
      { spalte: 'zurueck_am', titel: 'Zurück am', art: 'datum' }, { spalte: 'zurueck_zustand', titel: 'Zustand bei Rückgabe' }, { spalte: 'notiz', titel: 'Notiz' },
    ],
  },
  {
    id: 'sponsor', gruppe: G.verein, titel: 'Sponsor (verknüpfte Adresse)', tabelle: 'tco.spo_sponsoren', bezug: 'adrnr', art: 'adrnr', sortierung: 't.id',
    nurVerwaltung: true, hinweis: 'Sponsorendaten mit Bezug zum Mitglied; die Notiz ist intern – vor der Herausgabe sichten.',
    felder: [
      { spalte: 'name', titel: 'Name/Firma' }, { spalte: 'ansprechpartner', titel: 'Ansprechpartner' }, { spalte: 'strasse', titel: 'Straße' },
      { spalte: 'plz', titel: 'PLZ' }, { spalte: 'ort', titel: 'Ort' }, { spalte: 'telefon', titel: 'Telefon' }, { spalte: 'email', titel: 'E-Mail' },
      { spalte: 'aktiv', titel: 'Aktiv', art: 'janein' }, { spalte: 'notiz', titel: 'Notiz' },
    ],
  },

  // ---------------------------------------------------------------- Kommunikation
  {
    id: 'veroeffentlichen_bilder', gruppe: G.komm, titel: 'Veröffentlichte Beiträge (auf einem Bild markiert)', tabelle: 'tco.pub_bild_personen', bezug: 'adrnr', art: 'adrnr',
    join: 'join tco.pub_bilder pb on pb.id = t.bild_id join tco.pub_beitraege b on b.id = pb.beitrag_id', sortierung: 'b.id, pb.pos',
    felder: [
      { spalte: 'titel', titel: 'Beitrag', sql: 'b.titel' }, { spalte: 'dateiname', titel: 'Bild', sql: 'pb.dateiname' }, { spalte: 'status', titel: 'Status', sql: 'b.status' },
      { spalte: 'veroeffentlicht_am', titel: 'Veröffentlicht am', art: 'zeitpunkt', sql: 'b.veroeffentlicht_am' },
    ],
    hinweis: 'Beiträge für Homepage und soziale Medien, auf deren Bildern die Person markiert ist.',
  },
  {
    id: 'rundschreiben', gruppe: G.komm, titel: 'Rundschreiben (als Empfänger)', tabelle: 'tco.rundschreiben_empfaenger', bezug: 'adrnrs', art: 'adrnr',
    bedingung: 't.adrnrs && {ids}', join: 'left join tco.rundschreiben r on r.id = t.rundschreiben_id', sortierung: 't.id',
    felder: [
      { spalte: 'betreff', titel: 'Betreff', sql: 'r.betreff' }, { spalte: 'email', titel: 'Gesendet an' }, { spalte: 'weg', titel: 'Weg' }, { spalte: 'status', titel: 'Status' },
      { spalte: 'gesendet_am', titel: 'Gesendet am', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'umfragen', gruppe: G.komm, titel: 'Umfragen (als Eingeladene)', tabelle: 'tco.umfrage_teilnahme', bezug: 'adrnr', art: 'adrnr',
    join: 'join tco.umfragen u on u.id = t.umfrage_id', sortierung: 't.id',
    felder: [
      { spalte: 'titel', titel: 'Umfrage', sql: 'u.titel' }, { spalte: 'art', titel: 'Art', sql: "case when u.anonym then 'anonym' else 'namentlich' end" },
      { spalte: 'email', titel: 'Eingeladen über' }, { spalte: 'eingeladen_am', titel: 'Eingeladen am', art: 'zeitpunkt' },
      { spalte: 'beantwortet', titel: 'Teilgenommen', sql: "case when t.beantwortet then 'ja' else 'nein' end" },
    ],
    hinweis: 'Nur die Teilnahme. Antworten namentlicher Umfragen stehen in der App „Umfragen“; anonyme Antworten sind keiner Person zugeordnet.',
  },
  {
    id: 'startplan', gruppe: G.stamm, titel: 'Startplan (Ankommen im Verein)', tabelle: 'tco.cl_bezuege', bezug: 'adrnr', art: 'adrnr', sortierung: 't.id',
    felder: [
      { spalte: 'termin', titel: 'Gestartet am', art: 'datum' },
      { spalte: 'erledigt', titel: 'Erledigte Schritte', sql: "(select count(*)::text from tco.cl_erledigt x where x.bezug_id = t.id)" },
    ],
    hinweis: 'Checkliste für die ersten Wochen als neues Mitglied; abgehakte Schritte mit Zeitpunkt stehen im Plan (Mitglieder → Ankommen im Verein).',
  },
  {
    id: 'mailprotokoll', gruppe: G.komm, titel: 'E-Mail-Versandprotokoll', tabelle: 'core.mail_protokoll', bezug: 'an', art: 'email',
    bedingung: 'lower(btrim(t.an)) = any({ids})', sortierung: 't.zeit', nurVerwaltung: true,
    hinweis: 'Zugeordnet über die E-Mail-Adresse im Mitgliedsstammsatz. Nutzen mehrere Personen dieselbe Adresse (Familie), stehen hier auch deren E-Mails – vor der Herausgabe sichten.',
    felder: [
      { spalte: 'zeit', titel: 'Zeitpunkt', art: 'zeitpunkt' }, { spalte: 'anwendung', titel: 'Anwendung' }, { spalte: 'betreff', titel: 'Betreff' },
      { spalte: 'an', titel: 'An' }, { spalte: 'status', titel: 'Status' },
    ],
  },
  {
    id: 'emailsperre', gruppe: G.komm, titel: 'Für Rundschreiben gesperrte E-Mail-Adresse', tabelle: 'tco.email_sperren', bezug: 'adresse', art: 'email',
    sortierung: 't.id', hinweis: 'Die Adresse war unzustellbar; Rundschreiben gehen nicht mehr dorthin, bis sie geändert ist.',
    felder: [{ spalte: 'adresse', titel: 'E-Mail' }, { spalte: 'seit', titel: 'Gesperrt seit', art: 'zeitpunkt' }, { spalte: 'grund', titel: 'Meldung des Mailservers' }],
  },
  {
    id: 'dokumenteneingang', gruppe: G.komm, titel: 'Dokumenteneingang: zugeordnete E-Mails', tabelle: 'tco.eing_vorgaenge', bezug: 'mitglied_adrnr', art: 'adrnr',
    sortierung: 't.datum', nurVerwaltung: true, hinweis: 'Eingegangene E-Mails, die dem Mitglied zugeordnet wurden – ohne Inhalt; vor der Herausgabe sichten.',
    felder: [
      { spalte: 'datum', titel: 'Datum', art: 'zeitpunkt' }, { spalte: 'von', titel: 'Von' }, { spalte: 'betreff', titel: 'Betreff' }, { spalte: 'status', titel: 'Status' },
    ],
  },
  {
    id: 'einladungen', gruppe: G.komm, titel: 'Einladungen zum Portal', tabelle: 'tco.einladungen', bezug: 'adrnr', art: 'adrnr', sortierung: 't.id',
    felder: [
      { spalte: 'erstellt', titel: 'Erstellt', art: 'zeitpunkt' }, { spalte: 'weg', titel: 'Weg' }, { spalte: 'gueltig_bis', titel: 'Gültig bis', art: 'zeitpunkt' },
      { spalte: 'verwendet_am', titel: 'Verwendet am', art: 'zeitpunkt' },
    ],
  },

  // ---------------------------------------------------------------- Benutzerkonto im Portal
  {
    id: 'benutzer_zuordnung', gruppe: G.konto, titel: 'Zugeordnete Portal-Benutzer', tabelle: 'tco.mitglied_benutzer', bezug: 'adrnr', art: 'adrnr',
    join: 'left join core.users u on u.id = t.benutzer_id', sortierung: 't.angelegt_am',
    felder: [{ spalte: 'benutzername', titel: 'Benutzername', sql: 'u.username' }, { spalte: 'angelegt_am', titel: 'Zugeordnet am', art: 'zeitpunkt' }],
  },
  {
    id: 'benutzer', gruppe: G.konto, titel: 'Benutzerkonto', tabelle: 'core.users', bezug: 'id', art: 'benutzer', sortierung: 't.username',
    hinweis: 'Das Kennwort ist nur als Prüfwert gespeichert und wird nicht ausgegeben.',
    felder: [
      { spalte: 'username', titel: 'Benutzername' }, { spalte: 'display_name', titel: 'Anzeigename' }, { spalte: 'email', titel: 'E-Mail' },
      { spalte: 'active', titel: 'Aktiv', art: 'janein' }, { spalte: 'created_at', titel: 'Angelegt am', art: 'zeitpunkt' },
      { spalte: 'last_login_at', titel: 'Letzte Anmeldung', art: 'zeitpunkt' },
    ],
  },
  {
    id: 'rollen', gruppe: G.konto, titel: 'Rollen des Benutzers', tabelle: 'core.user_roles', bezug: 'user_id', art: 'benutzer',
    join: 'left join core.roles r on r.id = t.role_id', sortierung: 't.role_id',
    felder: [{ spalte: 'role_id', titel: 'Rolle' }, { spalte: 'name', titel: 'Bezeichnung', sql: 'r.name' }],
  },
  {
    id: 'sitzungen', gruppe: G.konto, titel: 'Anmeldungen (laufende Sitzungen)', tabelle: 'core.sessions', bezug: 'user_id', art: 'benutzer', sortierung: 't.created_at',
    felder: [
      { spalte: 'created_at', titel: 'Angemeldet am', art: 'zeitpunkt' }, { spalte: 'expires_at', titel: 'Gültig bis', art: 'zeitpunkt' }, { spalte: 'ip', titel: 'IP-Adresse' },
      { spalte: 'user_agent', titel: 'Browser' },
    ],
  },
  {
    id: 'push_geraete', gruppe: G.konto, titel: 'Geräte für Benachrichtigungen', tabelle: 'core.push_geraete', bezug: 'user_id', art: 'benutzer', sortierung: 't.erstellt_am',
    felder: [{ spalte: 'name', titel: 'Gerät' }, { spalte: 'erstellt_am', titel: 'Angemeldet am', art: 'zeitpunkt' }, { spalte: 'zuletzt_am', titel: 'Zuletzt benachrichtigt', art: 'zeitpunkt' }],
  },
  {
    id: 'push_abwahl', gruppe: G.konto, titel: 'Abgewählte Benachrichtigungen', tabelle: 'core.push_abwahl', bezug: 'user_id', art: 'benutzer', sortierung: 't.art',
    felder: [{ spalte: 'art', titel: 'Art der Benachrichtigung' }],
  },
  {
    id: 'registrierung', gruppe: G.konto, titel: 'Registrierung zum Portal', tabelle: 'tco.registrierungen', bezug: 'benutzer_id', art: 'benutzer', sortierung: 't.id',
    felder: [
      { spalte: 'erstellt', titel: 'Registriert am', art: 'zeitpunkt' }, { spalte: 'art', titel: 'Art' }, { spalte: 'benutzername', titel: 'Benutzername' },
      { spalte: 'vorname', titel: 'Vorname' }, { spalte: 'nachname', titel: 'Nachname' }, { spalte: 'email', titel: 'E-Mail' }, { spalte: 'telefon', titel: 'Telefon' },
      { spalte: 'geburtsdatum', titel: 'Geburtsdatum', art: 'datum' }, { spalte: 'mitgliedsnr', titel: 'Mitgliedsnummer' }, { spalte: 'strasse', titel: 'Straße' },
      { spalte: 'plz', titel: 'PLZ' }, { spalte: 'ort', titel: 'Ort' }, { spalte: 'nachricht', titel: 'Nachricht' }, { spalte: 'status', titel: 'Status' },
      { spalte: 'ip', titel: 'IP-Adresse' },
    ],
  },
  {
    id: 'kunde', gruppe: G.konto, titel: 'Kundenstammsatz der Hallenbuchung', tabelle: 'tco.kunden', bezug: 'benutzer_id', art: 'benutzer', sortierung: 't.zuid',
    felder: [
      { spalte: 'zuid', titel: 'Kundennummer' }, { spalte: 'zalias', titel: 'Alias' }, { spalte: 'status', titel: 'Status' }, { spalte: 'vorname', titel: 'Vorname' },
      { spalte: 'nachname', titel: 'Nachname' }, { spalte: 'email', titel: 'E-Mail' }, { spalte: 'strasse', titel: 'Straße' }, { spalte: 'plz', titel: 'PLZ' },
      { spalte: 'wohnort', titel: 'Ort' }, { spalte: 'telefonnummer', titel: 'Telefon' },
    ],
  },
  {
    id: 'aushang', gruppe: G.konto, titel: 'Gesehene und bestätigte Aushänge', tabelle: 'tco.aushang_gesehen', bezug: 'user_id', art: 'benutzer', sortierung: 't.gesehen_am',
    felder: [
      { spalte: 'aushang_id', titel: 'Aushang', art: 'zahl' }, { spalte: 'gesehen_am', titel: 'Gesehen am', art: 'zeitpunkt' },
      { spalte: 'bestaetigt_am', titel: 'Bestätigt am', art: 'zeitpunkt' },
    ],
  },
];

/**
 * Spalten mit „adrnr“ im Namen, die bewusst keine eigene Quelle sind – Schlüssel `tabelle.spalte`, Wert = Begründung.
 * (Spalten, die schon als Feld einer Quelle derselben Tabelle ausgegeben werden, stehen hier ebenfalls.)
 */
export const AUSNAHMEN: Record<string, string> = {
  'tco.vs_wahl_amt.bisher_adrnr': 'nur Vorbelegung der Vorstandswahl mit dem bisherigen Amtsinhaber – das Amt selbst steht in den Gruppenrollen (Quelle Mitgliedergruppen)',
  'tco.bild_einwilligung_link.adrnr': 'technischer Schlüssel der persönlichen Links zur Foto-Einwilligung (nur Hash, nach 90 Tagen gelöscht) – Anfrage und Antwort stehen in der Auskunft',
  'tco.kal_fahrt_hinweis.adrnr': 'nur Merker, dass ein Push-Hinweis zur Fahrgemeinschaft schon verschickt wurde – Fahrten und Mitfahrten selbst stehen in der Auskunft',
  'tco.familienverknuepfungen.adrnr_b': 'von der Quelle „Familienverknüpfungen“ über die Bedingung (adrnr_a oder adrnr_b) erfasst',
  'tco.da_protokoll.adrnr': 'Protokoll der Datenauskünfte selbst – erscheint in der App „Datenauskunft“ (Reiter Protokoll), nicht in der Auskunft',
  'tco.halle_preisteile.adrnr': 'abgeleitete Auswertungstabelle (#656), täglich aus Hallenbuchungen und Hallenrechnungen neu aufgebaut – die Buchungen und Rechnungen selbst stehen in der Auskunft',
  'tco.nuliga_austritt_laeufe.adrnrs': 'technischer Einmal-Schlüssel des nuLiga-Austrittslaufs (Liste der freigegebenen Adressnummern, nach spätestens neun Tagen gelöscht) – das Ergebnis je Person steht in der Quelle „Austritt in nuLiga“',
};

/** Daten, die die Auskunft bewusst nicht enthält – stehen als Hinweis in Ansicht, PDF und JSON */
export const NICHT_ENTHALTEN: string[] = [
  'Dokumente im Dokumentenarchiv (Paperless), z. B. Aufnahmeantrag, Rechnungen und Schriftverkehr als PDF',
  'Inhalte von E-Mail-Postfächern des Vereins und der Vorstandsmitglieder',
  'Datensicherungen und Protokolldateien des Servers',
  'Hallenbuchungen aus dem externen Buchungssystem, die nur einen Namen führen (keine sichere Zuordnung zur Person)',
  'Online-Mitgliedsanträge und Formulareingaben, die nicht mit der Adressnummer verknüpft sind',
  'Vermerke, wer als Bearbeiter einen Vorgang erfasst oder geändert hat (Änderungsbelege anderer Objekte, Nutzungsstatistik)',
  'Buchungstexte der Finanzbuchhaltung und Kontoauszüge, in denen der Name vorkommen kann',
];

const NAME = /^[a-z_][a-z0-9_]*$/;
const TABELLE = /^(tco|core)\.[a-z_][a-z0-9_]*$/;

/** SQL-Ausdruck für die Liste der Bezugswerte: ein Textparameter ($1) mit kommagetrennten Werten */
export function idsSql(art: BezugArt): string {
  return art === 'benutzer' ? "string_to_array($1, ',')::uuid[]" : "string_to_array($1, ',')";
}

function feldSql(q: Quelle, f: Feld): string {
  const quelle = (f.sql ?? `t.${f.spalte}`).replaceAll('{ids}', idsSql(q.art));
  const art = f.art ?? 'text';
  const wert = art === 'zeitpunkt' ? `to_char(${quelle} at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI')`
    : art === 'betrag' || art === 'zahl' || art === 'minuten' ? `(${quelle})::float8`
      : art === 'janein' ? `(${quelle})::boolean`
        : `(${quelle})::text`;
  return `${wert} as "${f.spalte}"`;
}

/** Abfrage einer Quelle; einziger Parameter $1 = kommagetrennte Adressnummern, Benutzer-IDs bzw. E-Mail-Adressen */
export function abfrageSql(q: Quelle, max = MAX_ZEILEN): string {
  const ids = idsSql(q.art);
  const wo = (q.bedingung ?? `t.${q.bezug} = any({ids})`).replaceAll('{ids}', ids);
  return [
    `select ${q.felder.map((f) => feldSql(q, f)).join(', ')}`,
    `from ${q.tabelle} t${q.join ? ` ${q.join}` : ''}`,
    `where ${wo}${q.filter ? ` and ${q.filter}` : ''}`,
    q.sortierung ? `order by ${q.sortierung}` : '',
    `limit ${Math.max(1, Math.trunc(max)) + 1}`,
  ].filter(Boolean).join(' ');
}

/** Fehler im Register (leer = in Ordnung): doppelte Ids, unzulässige Namen, Felder ohne Titel */
export function registerPruefen(quellen: Quelle[] = QUELLEN): string[] {
  const fehler: string[] = [];
  const ids = new Set<string>();
  for (const q of quellen) {
    if (ids.has(q.id)) fehler.push(`${q.id}: Id doppelt`);
    ids.add(q.id);
    if (!NAME.test(q.id)) fehler.push(`${q.id}: Id unzulässig`);
    if (!TABELLE.test(q.tabelle)) fehler.push(`${q.id}: Tabelle ${q.tabelle} unzulässig`);
    if (!NAME.test(q.bezug)) fehler.push(`${q.id}: Bezugsspalte ${q.bezug} unzulässig`);
    if (!q.titel.trim() || !q.gruppe.trim()) fehler.push(`${q.id}: Titel oder Gruppe fehlt`);
    if (!q.felder.length) fehler.push(`${q.id}: keine Felder`);
    const spalten = new Set<string>();
    for (const f of q.felder) {
      if (!NAME.test(f.spalte)) fehler.push(`${q.id}.${f.spalte}: Spaltenname unzulässig`);
      if (spalten.has(f.spalte)) fehler.push(`${q.id}.${f.spalte}: Feld doppelt`);
      spalten.add(f.spalte);
      if (!f.titel.trim()) fehler.push(`${q.id}.${f.spalte}: Titel fehlt`);
      if (/passwor|password|token|hash|p256dh|\bauth\b/i.test(f.spalte)) fehler.push(`${q.id}.${f.spalte}: Geheimnisse werden nicht ausgegeben`);
    }
  }
  return fehler;
}

/** Bezugsspalten des Registers als `tabelle.spalte` (für die Vollständigkeitsprüfung gegen das Schema) */
export function registrierteBezuege(quellen: Quelle[] = QUELLEN): Set<string> {
  return new Set(quellen.map((q) => `${q.tabelle}.${q.bezug}`));
}
