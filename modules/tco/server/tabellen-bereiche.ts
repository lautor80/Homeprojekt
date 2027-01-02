import type { TabellenBereich, TabellenSchluessel } from '../../../server/src/tabellen-bereiche.js';

/**
 * Tabellen des TC Oberthal nach Bereich und App wie in der Rollenpflege (#641, Baum der Tabellenansicht).
 * Neue Tabelle: hier eintragen (exakter Name oder Präfix mit „*“) – sonst schlägt tabellen.test.ts fehl.
 * Tabellen, die mehrere Apps nutzen, stehen bei der App, die sie pflegt.
 */
export const TCO_TABELLEN: TabellenBereich[] = [
  // Mein Bereich
  { bereich: 'Mein Bereich', app: 'Platz buchen', tabellen: ['bookings*', 'abo_*', 'aushaenge', 'aushang_*', 'buchungssperre_gesehen', 'platz_*', 'platzbelegung*'] },
  { bereich: 'Mein Bereich', app: 'Mannschaftsmeldung', tabellen: ['mm_*'] },
  { bereich: 'Mein Bereich', app: 'Ideenbox', tabellen: ['idee*'] },
  // tennis_*: Stand des Tennissimulators (Reiter „Training“ der Club-Tour)
  { bereich: 'Mein Bereich', app: 'Club-Tour', tabellen: ['tour_*', 'tennis_*'] },
  { bereich: 'Mein Bereich', app: 'Spielpartner finden', tabellen: ['sp_*'] },
  { bereich: 'Mein Bereich', app: 'Meine Aufgaben', tabellen: ['kal_helfer', 'kal_helfer_aufgaben'] },
  // Mitglieder
  { bereich: 'Mitglieder', app: 'Ankommen im Verein', tabellen: ['ea_*'] },
  { bereich: 'Mitglieder', app: 'Mitglieder', tabellen: ['mitglieder', 'bild_einwilligung*', 'mitgliedera', 'mgnotiz', 'mg_aenderungen', 'mitglied_benutzer', 'vorstand_rollen', 'gruppe_portalrollen', 'kommpref', 'vorkasse_person', 'kuendigungen', 'einladungen',
    'vertraege', 'vertragsangebote', 'familienverknuepfungen', 'antrag_map', 'bankleitzahlen'] },
  { bereich: 'Mitglieder', app: 'Mitgliedsanträge', tabellen: ['mitgliedsantraege'] },
  { bereich: 'Mitglieder', app: 'Mitgliedsbeiträge', tabellen: ['beitrag', 'beitrag_pr', 'sepa'] },
  { bereich: 'Mitglieder', app: 'Arbeitsstunden', tabellen: ['as_*'] },
  { bereich: 'Mitglieder', app: 'Datenauskunft', tabellen: ['da_*'] },
  { bereich: 'Mitglieder', app: 'Geburtstage und Jubiläen', tabellen: ['ehrungen', 'glueckwuensche', 'kein_glueckwunsch', 'jubilaeen_cfg'] },
  { bereich: 'Mitglieder', app: 'Mitgliedergruppen', tabellen: ['gruppen_rollen', 'kal_gruppe*'] },
  { bereich: 'Mitglieder', app: 'Mitglieder-Analyse', tabellen: ['rpt_variant'] },
  { bereich: 'Mitglieder', app: 'Rundschreiben', tabellen: ['rundschreiben*', 'email_sperren'] },
  { bereich: 'Mitglieder', app: 'Umfragen', tabellen: ['umfrage*'] },
  { bereich: 'Mitglieder', app: 'Veröffentlichen', tabellen: ['pub_*', 'bild_schlagwort'] },
  { bereich: 'Mitglieder', app: 'Zugänge', tabellen: ['registrierungen'] },
  // Allgemein
  { bereich: 'Allgemein', app: 'Vereinskalender', tabellen: ['kal_*', 'spielorte', 'spielort_route', 'spielort_geocode', 'karten_kacheln'] },
  { bereich: 'Allgemein', app: 'Cockpits', tabellen: ['cockpit*', 'baukasten_*', 'werte_*'] },
  { bereich: 'Allgemein', app: 'Vereinshandbuch', tabellen: ['hb_*'] },
  // Finanzen
  { bereich: 'Finanzen', app: 'FI-Belege', tabellen: ['fi*', 'paperless', 'bank_*'] },
  { bereich: 'Finanzen', app: 'Onlinezahlungen', tabellen: ['su_*'] },
  { bereich: 'Finanzen', app: 'Zahlungslauf', tabellen: ['zahlungslauf*', 'zahlungslaeufe', 'erechnungen', 'vereinsrechnungen', 'rechnung_*'] },
  { bereich: 'Finanzen', app: 'Kontenstamm', tabellen: ['fikonten', 'fikontojahr'] },
  { bereich: 'Finanzen', app: 'Haushaltsplan', tabellen: ['hh_*'] },
  { bereich: 'Finanzen', app: 'Projekte', tabellen: ['hh_projekt*', 'projekte', 'foe_*'] },
  { bereich: 'Finanzen', app: 'Jahresabschluss', tabellen: ['anlagen'] },
  { bereich: 'Finanzen', app: 'Kassenprüfung', tabellen: ['kp_*'] },
  { bereich: 'Finanzen', app: 'Mahnwesen', tabellen: ['mahn_*'] },
  { bereich: 'Finanzen', app: 'Sollstellungen', tabellen: ['soll_*'] },
  { bereich: 'Finanzen', app: 'Sponsoren', tabellen: ['spo_*'] },
  { bereich: 'Finanzen', app: 'Zuwendungsbestätigungen', tabellen: ['zuw_*'] },
  // Tennishalle
  { bereich: 'Tennishalle', app: 'Rechnungen verwalten', tabellen: ['kunden', 'rgkopf', 'rgpos', 'rgtz', 'halle_*'] },
  { bereich: 'Tennishalle', app: 'Hallen-Lastschrift', tabellen: ['halle_ls_cfg', 'halle_zahlart'] },
  { bereich: 'Tennishalle', app: 'Hallenpreise', tabellen: ['prmatrix'] },
  { bereich: 'Tennishalle', app: 'Produkte und Preise', tabellen: ['produkte'] },
  { bereich: 'Tennishalle', app: 'Platzverwaltung', tabellen: ['plaetze'] },
  { bereich: 'Tennishalle', app: 'Gutscheine', tabellen: ['gs_*'] },
  { bereich: 'Tennishalle', app: 'Hallenschlüssel', tabellen: ['schluessel*'] },
  // Clubhaus
  { bereich: 'Clubhaus', app: 'Clubhausabrechnung', tabellen: ['ch_*', 'ford', 'forderungen', 'werg*'] },
  { bereich: 'Clubhaus', app: 'Verzehrbuch', tabellen: ['vz_*'] },
  { bereich: 'Clubhaus', app: 'Fundsachen verwalten', tabellen: ['fund*'] },
  // Jugend
  { bereich: 'Jugend', app: 'Abrechnung Jugendtraining', tabellen: ['jrueckm', 'jt_*', 'trentgelt', 'pauschale_erklaerung'] },
  { bereich: 'Jugend', app: 'Teilnehmer Jugendtraining', tabellen: ['tn_*'] },
  { bereich: 'Jugend', app: 'Trainingsplan erstellen', tabellen: ['trainingsplan*', 'tplan', 'tfrei', 'ferien'] },
  { bereich: 'Jugend', app: 'Schnuppertraining', tabellen: ['schnupper*'] },
  // Sport
  { bereich: 'Sport', app: 'Spielberichte', tabellen: ['sb_*'] },
  { bereich: 'Sport', app: 'Doppel-Check', tabellen: ['dc_*'] },
  { bereich: 'Sport', app: 'Spielerdaten (nuLiga)', tabellen: ['nuliga_*', 'mitglieder_lk'] },
  { bereich: 'Sport', app: 'LSVS-Bestandsmeldung', tabellen: ['lsvs_*'] },
  { bereich: 'Sport', app: 'Turniere', tabellen: ['turnier*'] },
  // Instandhaltung
  { bereich: 'Instandhaltung', app: 'Schadensmeldungen', tabellen: ['ih_*'] },
  { bereich: 'Instandhaltung', app: 'Inventar', tabellen: ['inv_*'] },
  { bereich: 'Mein Bereich', app: 'Ausleihe', tabellen: ['verleih_*'] },
  { bereich: 'Instandhaltung', app: 'Zählerstände', tabellen: ['zaehler*', 'versorgung*'] },
  // Vorstand
  { bereich: 'Vorstand', app: 'Vorstandssitzungen', tabellen: ['vs_*'] },
  { bereich: 'Vorstand', app: 'Checklisten', tabellen: ['cl_*'] },
  { bereich: 'Vorstand', app: 'Präsentationen', tabellen: ['praesentation_*'] },
  { bereich: 'Vorstand', app: 'Prozesslandschaft', tabellen: ['prozessplan'] },
  // Dokumente
  { bereich: 'Dokumente', app: 'Dokumenteneingang', tabellen: ['eing_*'] },
  { bereich: 'Dokumente', app: 'Dokumenten-Upload', tabellen: ['upload_folge'] },
  { bereich: 'Dokumente', app: 'Dokumentensuche', tabellen: ['ds_bereich'] },
  // Einstellungen
  { bereich: 'Einstellungen', app: 'Stammdaten', tabellen: ['verein', 'mailtexte'] },
  { bereich: 'Einstellungen', app: 'Vereinsunterlagen', tabellen: ['vereinsunterlagen'] },
  { bereich: 'Einstellungen', app: 'Online-Zahlung', tabellen: ['oz_*'] },
];

/**
 * Fachliche Schlüssel der alten TCO-Tabellen (Beziehungsgrafik #641): wer z. B. eine Spalte adrnr hat, gehört zu einem Mitglied.
 * Echte Fremdschlüssel kommen zusätzlich automatisch aus der Datenbank.
 */
export const TCO_SCHLUESSEL: TabellenSchluessel[] = [
  { tabelle: 'mitglieder', spalte: 'adrnr', auch: ['adrnr', 'mitglied_adrnr'] },
  { tabelle: 'fikonten', spalte: 'konto' },
  { tabelle: 'fibuchungen', spalte: 'internenr' },
  { tabelle: 'rgkopf', spalte: 'rgnr_txt' },
  { tabelle: 'soll_kopf', spalte: 'laufid' },
  { tabelle: 'projekte', spalte: 'projektnr' },
  { tabelle: 'produkte', spalte: 'prod_key' },
  { tabelle: 'bookings', spalte: 'bid' },
  { tabelle: 'kunden', spalte: 'zuid' },
];
