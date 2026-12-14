import { PH, PH_DOKID, type KontextDef } from '../../../server/src/lib/paperless-mapping.js';

/**
 * Ablagekontexte des Vereins für die zentrale Paperless-Zuordnung (Administration → Schnittstellen → Paperless).
 * Die Standardregeln entsprechen dem bisherigen Verhalten der Apps.
 */
const mitglied = [
  { name: 'mitglied', text: 'Mitglied „Nachname Vorname“ (Korrespondent)', beispiel: 'Muster Max' },
  { name: 'vorname', text: 'Vorname', beispiel: 'Max' },
  { name: 'nachname', text: 'Nachname', beispiel: 'Muster' },
  { name: 'adrnr', text: 'Adressnummer', beispiel: '0000000123' },
  { name: 'mitglnr', text: 'Mitgliedsnummer', beispiel: '000123' },
];

export const K = {
  upload: {
    id: 'upload', text: 'Dokumenten-Upload / Ablagefeld',
    beschreibung: 'Dateien aus „Dokumenten-Upload“ und dem Ablagefeld der Navigation. Dokumenttyp, Korrespondent, Tags und Speicherpfad wählt der Benutzer; die Regel liefert Titel, Datum, Notiz und Custom Fields.',
    platzhalter: [PH.datei, { name: 'titel', text: 'vom Benutzer eingegebener Titel', beispiel: 'Rechnung Stadtwerke' }, { name: 'datum', text: 'vom Benutzer gewähltes Datum', beispiel: '2026-11-08' }, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: '{titel}', datum: '{datum}', notiz: '' },
    benutzerwahl: ['dokumenttyp', 'korrespondent', 'speicherpfad', 'tags'],
  },
  fiBeleg: {
    id: 'fi.beleg', text: 'FI-Beleg (Ablage auf Buchung, Bankimport, Strg+V)',
    beschreibung: 'Belege, die in den FI-Belegen abgelegt werden. Belegnummer und SAP-Kennzeichen setzt die Zuordnung zur Buchung weiterhin selbst.',
    platzhalter: [PH.datei, { name: 'buchungen', text: 'interne Belegnummern (kommagetrennt), leer bei offenem Beleg', beispiel: '0000001234' },
      { name: 'fi_belegtyp', text: 'erster FI-Belegtyp aus den Stammdaten', beispiel: 'Eingangsrechnung' }, { name: 'fi_belegpfad', text: 'FI-Speicherpfad aus den Stammdaten', beispiel: 'Buchhaltung' },
      PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: '{datei|ohneEndung}', dokumenttyp: '{fi_belegtyp}', speicherpfad: '{fi_belegpfad}', datum: '{heute}', notiz: '' },
  },
  mitgliedDatei: {
    id: 'mitglied.datei', text: 'Mitglied – Datei ablegen',
    beschreibung: 'Dateien und Screenshots in der Mitgliederakte (Reiter Dokumente, Ablagefeld, Strg+V). Den Dokumenttyp wählt der Benutzer.',
    platzhalter: [...mitglied, PH.datei, { name: 'titel', text: 'eingegebener Titel', beispiel: 'Beitrittserklärung' }, { name: 'doktyp', text: 'gewählter Dokumenttyp', beispiel: 'Beitrittserklärung' },
      { name: 'notiz', text: 'eingegebene Notiz', beispiel: 'per Post erhalten' }, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: '{titel}', korrespondent: '{mitglied}', dokumenttyp: '{doktyp}', speicherpfad: 'Mitglieder', datum: '{heute}', notiz: '{notiz}' },
    benutzerwahl: ['dokumenttyp', 'titel', 'notiz'],
  },
  mitgliedUnterlage: {
    id: 'mitglied.unterlage', text: 'Mitglied – erzeugte Unterlage (Beitrittserklärung, SEPA-Mandat …)',
    beschreibung: 'PDFs, die das Portal aus den Mitgliedsdaten erzeugt und ablegt.',
    platzhalter: [...mitglied, { name: 'art', text: 'Art der Unterlage', beispiel: 'Beitrittserklaerung' }, { name: 'doktyp', text: 'Dokumenttyp laut Art', beispiel: 'Beitrittserklärung' }, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: '{art}_{nachname}_{vorname}', korrespondent: '{mitglied}', dokumenttyp: '{doktyp}', speicherpfad: 'Mitglieder', datum: '{heute}', notiz: '{art} erzeugt ({benutzer}, Vereinsportal)' },
  },
  mitgliedAntrag: {
    id: 'mitglied.antrag', text: 'Aufnahmeantrag (PDF aus n8n/Upload)',
    platzhalter: [PH.datei, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: '{datei|ohneEndung}', dokumenttyp: 'Aufnahmeantrag', speicherpfad: 'Mitglieder', datum: '{heute}' },
  },
  halleRechnung: {
    id: 'halle.rechnung', text: 'Hallenrechnung',
    platzhalter: [{ name: 'rgnr', text: 'Rechnungsnummer', beispiel: '2026_015' }, { name: 'kunde', text: 'Kunde (Korrespondent)', beispiel: 'Meier Max' },
      { name: 'betrag', text: 'Rechnungsbetrag', beispiel: 160 }, { name: 'angelegt_am', text: 'Rechnungsdatum', beispiel: '2026-11-01' }, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: 'Hallenrechnung {rgnr}', korrespondent: '{kunde}', dokumenttyp: 'Hallenrechnung', speicherpfad: 'Buchhaltung', datum: '{angelegt_am}', felder: { Betrag: '{betrag}', DOKID: '{rgnr}' } },
  },
  jtNachweis: {
    id: 'jt.nachweis', text: 'Zeitnachweis Jugendtraining',
    platzhalter: [{ name: 'belegnr', text: 'Belegnummer', beispiel: 'JT_2026_10_MUSTER' }, { name: 'trainer', text: 'Trainer „Nachname Vorname“', beispiel: 'Muster Max' },
      { name: 'monat', text: 'Monat (JJJJMM)', beispiel: '202610' }, { name: 'betrag', text: 'Betrag', beispiel: 240 }, { name: 'stunden', text: 'Stunden', beispiel: 12 }, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: '{belegnr}', korrespondent: '{trainer}', dokumenttyp: 'Abrechnung Jugendtraining', speicherpfad: 'Buchhaltung', datum: '{heute}', felder: { Betrag: '{betrag}', DOKID: '{dokid}' } },
  },
  sollLauf: {
    id: 'soll.lauf', text: 'Sollstellung (Lastschriftlauf)',
    platzhalter: [{ name: 'titel', text: 'Titel laut Lauf', beispiel: '2026_01_TCO_SOLLSTELLUNG_LAUF12' }, { name: 'laufid', text: 'Laufnummer', beispiel: '12' },
      { name: 'periode', text: 'Sollperiode (JJJJMM)', beispiel: '202601' }, { name: 'summe', text: 'Summe', beispiel: 12345.67 }, { name: 'anzahl', text: 'Anzahl Lastschriften', beispiel: 210 }, PH.verein, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: '{titel}', korrespondent: '{verein}', dokumenttyp: 'Lastschrifteinzug', speicherpfad: 'Buchhaltung', datum: '{heute}', felder: { Betrag: '{summe}', DOKID: '{dokid}' } },
  },
  verzehr: {
    id: 'clubhaus.verzehr', text: 'Verzehrbeleg Clubhaus (Gastbeleg / Sammelabrechnung)',
    platzhalter: [{ name: 'rgnr', text: 'Belegnummer', beispiel: 'VZM-2026-11-0001' }, { name: 'person', text: 'Mitglied bzw. Gast „Nachname Vorname“ (Korrespondent)', beispiel: 'Muster Max' },
      { name: 'art', text: 'Gastbeleg / Sammelabrechnung', beispiel: 'Sammelabrechnung' }, { name: 'monat', text: 'Monat (JJJJMM, Sammelabrechnung)', beispiel: '202611' },
      { name: 'betrag', text: 'Betrag', beispiel: 38.5 }, { name: 'datum', text: 'Belegdatum', beispiel: '2026-11-30' }, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: 'Verzehr {rgnr}', korrespondent: '{person}', dokumenttyp: 'Verzehrbeleg', speicherpfad: 'Buchhaltung', datum: '{datum}', felder: { Betrag: '{betrag}', DOKID: '{rgnr}' } },
  },
  clubhaus: {
    id: 'clubhaus.abrechnung', text: 'Clubhausabrechnung (Forderungsliste)',
    platzhalter: [{ name: 'titel', text: 'Titel laut Abrechnung', beispiel: 'Clubhausabrechnung 2026_10' }, { name: 'jahr', text: 'Jahr', beispiel: 2026 }, { name: 'monat', text: 'Monat', beispiel: 10 },
      { name: 'kontostand', text: 'offener Betrag', beispiel: 1234.5 }, { name: 'wirt', text: 'Pächter (Korrespondent)', beispiel: 'Wirt Willi' }, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: '{titel}', korrespondent: '{wirt}', speicherpfad: 'Buchhaltung', datum: '{heute}', felder: { Betrag: '{kontostand}', DOKID: '{dokid}' } },
  },
  abschluss: {
    id: 'abschluss.jahr', text: 'Jahresabschluss',
    platzhalter: [{ name: 'titel', text: 'Titel laut Abschluss', beispiel: 'Jahresabschluss 2026' }, { name: 'jahr', text: 'Jahr', beispiel: 2026 }, { name: 'ergebnis', text: 'Ergebnis', beispiel: 4321 }, PH.verein, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: '{titel}', korrespondent: '{verein}', speicherpfad: 'Buchhaltung', datum: '{jahr}-12-31', felder: { Betrag: '{ergebnis}', DOKID: '{dokid}' } },
  },
  haushalt: {
    id: 'haushalt.plan', text: 'Haushaltsplan',
    beschreibung: 'PDF des Haushaltsplans für die Mitgliederversammlung (App Haushaltsplan → PDF → In Paperless ablegen).',
    platzhalter: [{ name: 'titel', text: 'Titel laut Plan', beispiel: 'Haushaltsplan 2027' }, { name: 'jahr', text: 'Geschäftsjahr des Plans', beispiel: 2027 }, { name: 'fassung', text: 'Fassung', beispiel: 1 },
      { name: 'status', text: 'Status der Fassung', beispiel: 'vom Vorstand beschlossen' }, { name: 'ergebnis', text: 'geplantes Ergebnis', beispiel: 4321 }, PH.verein, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: '{titel}', korrespondent: '{verein}', speicherpfad: 'Buchhaltung', datum: '{heute}', felder: { Betrag: '{ergebnis}', DOKID: '{dokid}' } },
  },
  projekt: {
    id: 'projekt.antrag', text: 'Projektantrag',
    beschreibung: 'PDF des Projektantrags mit Kosten, Finanzierung, Terminplan, Arbeitseinsatz und Material (App Projekte → Antrag → In Paperless ablegen).',
    platzhalter: [{ name: 'titel', text: 'Titel des Antrags', beispiel: 'Projektantrag Flutlicht Platz 3' }, { name: 'projekt', text: 'Bezeichnung des Projekts', beispiel: 'Flutlicht Platz 3' },
      { name: 'projektnr', text: 'Projektnummer der FI-Buchungen', beispiel: 'P2027-01' }, { name: 'status', text: 'Status des Projekts', beispiel: 'beantragt' },
      { name: 'kosten', text: 'geplante Kosten', beispiel: 18500 }, PH.verein, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: '{titel}', korrespondent: '{verein}', speicherpfad: 'Buchhaltung', datum: '{heute}', felder: { Betrag: '{kosten}', DOKID: '{dokid}' } },
  },
  foerderung: {
    id: 'projekt.foerderung', text: 'Förderschreiben (Antrag, Verwendungsnachweis)',
    beschreibung: 'Fertige Fassung eines Förderschreibens zu einem Projekt (App Projekte → Reiter Förderung → Schreiben → In Paperless ablegen).',
    platzhalter: [{ name: 'titel', text: 'Titel des Schreibens', beispiel: 'Antrag Zuschuss Hallenbeleuchtung – Ministerium' }, { name: 'projekt', text: 'Bezeichnung des Projekts', beispiel: 'Hallenbeleuchtung' },
      { name: 'projektnr', text: 'Projektnummer der FI-Buchungen', beispiel: 'P2025-03' }, { name: 'foerderstelle', text: 'Förderstelle', beispiel: 'Ministerium für Inneres, Bauen und Sport' },
      { name: 'art', text: 'Art des Schreibens', beispiel: 'Antrag' }, { name: 'aktenzeichen', text: 'Aktenzeichen der Förderstelle', beispiel: 'SPK-2025-0147' },
      { name: 'datum', text: 'Datum des Schreibens', beispiel: '2025-05-15' }, PH.verein, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: '{titel}', korrespondent: '{foerderstelle}', speicherpfad: 'Buchhaltung', datum: '{datum}', felder: { DOKID: '{dokid}' } },
  },
  lsvs: {
    id: 'lsvs.bestandsmeldung', text: 'LSVS-Bestandsmeldung (Ausdruck eines Laufs)',
    beschreibung: 'Ausdruck der Zahlen, die mit einem Lauf der LSVS-Bestandsmeldung als Austauschdatei für das LSVSnet erzeugt wurden.',
    platzhalter: [{ name: 'titel', text: 'Titel laut Lauf', beispiel: 'LSVS-Bestandsmeldung 2027 (Lauf 3)' }, { name: 'jahr', text: 'Jahr des Stichtags', beispiel: 2027 },
      { name: 'stichtag', text: 'Stichtag', beispiel: '2027-01-01' }, { name: 'lauf', text: 'Laufnummer', beispiel: 3 }, { name: 'anzahl', text: 'gemeldete Mitglieder', beispiel: 312 },
      PH.verein, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: '{titel}', korrespondent: '{verein}', speicherpfad: 'Mitglieder', datum: '{stichtag}', notiz: 'LSVS-Bestandsmeldung Lauf {lauf}: {anzahl} Mitglieder ({benutzer}, Vereinsportal)', felder: { DOKID: '{dokid}' } },
  },
  rundschreiben: {
    id: 'rundschreiben', text: 'Rundschreiben (Ausdruck mit Versandprotokoll)',
    beschreibung: 'Ausdruck eines per E-Mail versandten Rundschreibens: Text, Anhänge, Versandprotokoll je Empfänger und die nicht per E-Mail Erreichten.',
    platzhalter: [{ name: 'titel', text: 'Titel „Rundschreiben <Nr.> – <Betreff>“', beispiel: 'Rundschreiben 12 – Einladung zur Mitgliederversammlung' },
      { name: 'nummer', text: 'Nummer des Rundschreibens', beispiel: 12 }, { name: 'betreff', text: 'Betreff', beispiel: 'Einladung zur Mitgliederversammlung' },
      { name: 'datum', text: 'Tag des Versands', beispiel: '2026-11-15' }, { name: 'gesendet', text: 'gesendete E-Mails', beispiel: 214 },
      { name: 'fehler', text: 'fehlgeschlagene E-Mails', beispiel: 2 }, { name: 'ohne_mail', text: 'Personen ohne E-Mail-Adresse', beispiel: 9 },
      PH.verein, PH.heute, PH.benutzer, PH_DOKID],
    standard: { titel: '{titel}', korrespondent: '{verein}', speicherpfad: 'Mitglieder', datum: '{datum}', notiz: 'Rundschreiben {nummer}: {gesendet} E-Mails gesendet, {fehler} Fehler, {ohne_mail} ohne E-Mail-Adresse ({benutzer}, Vereinsportal)', felder: { DOKID: '{dokid}' } },
  },
  zuwendung: {
    id: 'zuwendung.bestaetigung', text: 'Zuwendungsbestätigung (Doppel)',
    beschreibung: 'Doppel jeder ausgestellten Zuwendungsbestätigung (Einzel- bzw. Sammelbestätigung über Geldspenden) – es ist nach § 50 Abs. 7 EStDV aufzubewahren.',
    platzhalter: [{ name: 'nummer', text: 'Nummer der Bestätigung', beispiel: 'ZB-2026-0007' }, { name: 'spender', text: 'Spender „Nachname Vorname“ (Korrespondent)', beispiel: 'Muster Max' },
      { name: 'name', text: 'Spender, wie gedruckt', beispiel: 'Max Muster' }, { name: 'art', text: 'Einzelbestätigung / Sammelbestätigung', beispiel: 'Sammelbestätigung' },
      { name: 'jahr', text: 'Jahr der Zuwendung', beispiel: 2026 }, { name: 'betrag', text: 'bestätigter Betrag', beispiel: 250 }, { name: 'datum', text: 'Datum der Ausstellung', beispiel: '2027-01-15' },
      PH.verein, PH.heute, PH.benutzer, PH_DOKID],
    standard: {
      titel: 'Zuwendungsbestätigung {nummer} {name}', korrespondent: '{spender}', dokumenttyp: 'Zuwendungsbestätigung', speicherpfad: 'Buchhaltung',
      datum: '{datum}', notiz: '{art} {jahr} ausgestellt ({benutzer}, Vereinsportal)', felder: { Betrag: '{betrag}', DOKID: '{dokid}' },
    },
  },
  ihMeldung: {
    id: 'instandhaltung.meldung', text: 'Schadensmeldung (Formular Instandhaltung)',
    beschreibung: 'Formular einer Schadensmeldung mit Protokoll und Fotos – abgelegt beim Abschluss oder bei der Weitergabe (z. B. an eine Fremdfirma); jede weitere Ablage wird eine neue Version desselben Dokuments.',
    platzhalter: [{ name: 'nummer', text: 'Meldungsnummer', beispiel: 'SM-2026-0007' }, { name: 'anlage', text: 'Wo (Ort/Anlage)', beispiel: 'Platz 3' },
      { name: 'gruppe', text: 'Gruppe des Orts', beispiel: 'Außenplätze' }, { name: 'kategorie', text: 'Kategorie', beispiel: 'Netz/Pfosten' },
      { name: 'auswirkung', text: 'Auswirkung', beispiel: 'Sicherheitsrisiko' }, { name: 'status', text: 'Status beim Ablegen', beispiel: 'Erledigt' },
      { name: 'anlass', text: 'Abschluss bzw. Weitergabe (mit Empfänger)', beispiel: 'Weitergabe an Sportplatzbau Muster GmbH' }, { name: 'empfaenger', text: 'Empfänger bei Weitergabe', beispiel: 'Sportplatzbau Muster GmbH' },
      { name: 'melder', text: 'gemeldet von', beispiel: 'Mia Matchball' }, { name: 'zustaendig', text: 'Zuständiger', beispiel: 'Paul Platzwart' },
      { name: 'kosten', text: 'Istkosten (leer, wenn keine)', beispiel: 80 }, { name: 'prioritaet', text: 'Priorität', beispiel: 'Hoch' },
      { name: 'geplant_bis', text: 'geplantes Enddatum', beispiel: '2026-11-20' }, { name: 'ende_ist', text: 'tatsächliches Enddatum', beispiel: '2026-11-19' }, { name: 'eingang', text: 'Meldedatum', beispiel: '2026-11-12' },
      PH.verein, PH.heute, PH.benutzer, PH_DOKID],
    standard: {
      titel: 'Schadensmeldung {nummer} {anlage} – {kategorie}', korrespondent: '{verein}', dokumenttyp: 'Schadensmeldung', speicherpfad: 'Instandhaltung',
      tags: 'Instandhaltung', datum: '{heute}', notiz: '{anlass}: {status} ({benutzer}, Vereinsportal)', felder: { DOKID: '{dokid}' },
    },
  },
  vsProtokoll: {
    id: 'vorstand.protokoll', text: 'Protokoll einer Vorstandssitzung (bei Freigabe)',
    beschreibung: 'Das Protokoll-PDF mit Signaturen wird bei der Freigabe abgelegt; nach Rücknahme und erneuter Freigabe als neue Version desselben Dokuments. Korrespondent ist, wer freigibt; Datum ist der Tag der Sitzung.',
    platzhalter: [{ name: 'nummer', text: 'Sitzungsnummer', beispiel: 'VS 2026/06' }, { name: 'titel', text: 'Titel der Sitzung', beispiel: 'Vorstandssitzung Juni' },
      { name: 'art', text: 'Art der Sitzung', beispiel: 'Vorstandssitzung' }, { name: 'datum', text: 'Tag der Sitzung', beispiel: '2026-06-12' },
      { name: 'freigeber', text: 'wer freigibt „Nachname Vorname“ (Korrespondent)', beispiel: 'Muster Max' },
      { name: 'signaturen', text: 'Stand der Signaturen', beispiel: '5 von 7 signiert · 5 Zustimmung' }, PH.verein, PH.heute, PH.benutzer, PH_DOKID],
    standard: {
      titel: '{nummer}', korrespondent: '{freigeber}', dokumenttyp: 'Protokoll Vorstandsitzung', speicherpfad: 'Vorstandsprotokolle',
      datum: '{datum}', notiz: '', felder: { SAP: 'true' },
    },
  },
  vsUmlauf: {
    id: 'vorstand.umlauf', text: 'Umlaufbeschluss des Vorstands (Stimmliste)',
    beschreibung: 'Nach dem Abschluss eines Umlaufbeschlusses wird die Stimmliste (Wortlaut, Stimme und Zeitpunkt je Vorstandsmitglied, Ergebnis) als PDF abgelegt. Datum ist der Tag des Abschlusses.',
    platzhalter: [{ name: 'nummer', text: 'Beschlussnummer (nur angenommen)', beispiel: 'B 2026/014' }, { name: 'titel', text: 'Titel des Umlaufs', beispiel: 'Neue Netze Platz 1–3' },
      { name: 'ergebnis', text: 'Ergebnis', beispiel: 'angenommen' }, { name: 'datum', text: 'Tag des Abschlusses', beispiel: '2026-12-19' },
      { name: 'antragsteller', text: 'wer den Umlauf gestartet hat', beispiel: 'Max Muster' }, PH.verein, PH.heute, PH.benutzer, PH_DOKID],
    standard: {
      titel: 'Umlaufbeschluss {nummer} {titel}', korrespondent: '{verein}', dokumenttyp: 'Protokoll Vorstandsitzung', speicherpfad: 'Vorstandsprotokolle',
      datum: '{datum}', notiz: 'Umlaufbeschluss „{titel}“: {ergebnis} (gestartet von {antragsteller}, Vereinsportal)', felder: { SAP: 'true' },
    },
  },
  vsAnlage: {
    id: 'vorstand.anlage', text: 'Anlage der Vorstands-App (Sitzung, TOP, Thema, Aufgabe, Checkliste) und Dokumente der Projekte',
    beschreibung: 'Dateien und Bilder, die an eine Sitzung, einen Tagesordnungspunkt, ein Thema oder eine Aufgabe gehängt werden (Hochladen, Hineinziehen, Strg+V). '
      + 'Die Datei liegt danach nur in Paperless, das Portal speichert die Verknüpfung (Issue 639). Datum ist der Tag des Hochladens.',
    platzhalter: [PH.datei, { name: 'bezug', text: 'woran die Anlage hängt', beispiel: 'VS 2026/06 Vorstandssitzung Juni – TOP „Flutlicht Platz 3“' },
      { name: 'art', text: 'Sitzung, Tagesordnungspunkt, Thema, Aufgabe, Projekt, Checkliste oder Checklistenpunkt', beispiel: 'Tagesordnungspunkt' },
      { name: 'von', text: 'wer hochgeladen hat', beispiel: 'Max Muster' }, { name: 'datum', text: 'Tag des Hochladens', beispiel: '2026-12-11' },
      PH.verein, PH.heute, PH_DOKID],
    standard: {
      titel: '{datei|ohneEndung}', korrespondent: '{verein}', dokumenttyp: 'Anhänge', speicherpfad: 'Vorstandsprotokolle',
      datum: '{datum}', notiz: 'Anlage zu {bezug}, hochgeladen von {von} (Vereinsportal)', felder: { DOKID: '{dokid}' },
    },
  },
  schluesselAusgabe: {
    id: 'schluessel.ausgabe', text: 'Schlüsselausgabe (Hallenschlüssel)',
    beschreibung: 'Beleg zur Ausgabe eines Hallenschlüssels mit der Online-Quittung des Empfängers; nach der Quittung wird derselbe Beleg als neue Version abgelegt.',
    platzhalter: [{ name: 'nummer', text: 'Vorgangsnummer', beispiel: 'SV-2026-0007' }, { name: 'person', text: 'Person „Nachname Vorname“ (Korrespondent)', beispiel: 'Muster Max' },
      { name: 'name', text: 'Person „Vorname Nachname“', beispiel: 'Max Muster' }, { name: 'adrnr', text: 'Adressnummer', beispiel: '0000000042' },
      { name: 'datum', text: 'Datum der Übergabe', beispiel: '2026-11-13' }, { name: 'pfand', text: 'Pfand (leer, wenn keines)', beispiel: 25 },
      { name: 'tco', text: 'ausgegeben bzw. empfangen von (TCO)', beispiel: 'Ben Hartyniuk' }, { name: 'status', text: 'Status beim Ablegen', beispiel: 'Quittiert' },
      { name: 'rgnr', text: 'Hallenrechnung', beispiel: '2026_123' }, { name: 'schluessel_nr', text: 'Schlüsselnummer (optional)', beispiel: '' },
      PH.verein, PH.heute, PH.benutzer, PH_DOKID],
    standard: {
      titel: 'Hallenschlüssel Ausgabe {nummer} {name}', korrespondent: '{person}', dokumenttyp: 'Hallenschlüssel', speicherpfad: 'Tennishalle',
      tags: 'Hallenschlüssel', datum: '{datum}', notiz: 'Ausgabe durch {tco}: {status} ({benutzer}, Vereinsportal)', felder: { DOKID: '{dokid}' },
    },
  },
  schluesselRueckgabe: {
    id: 'schluessel.rueckgabe', text: 'Schlüsselrückgabe (Hallenschlüssel)',
    beschreibung: 'Beleg zur Rückgabe eines Hallenschlüssels mit der Empfangsbestätigung des TCO.',
    platzhalter: [{ name: 'nummer', text: 'Vorgangsnummer', beispiel: 'SV-2026-0007' }, { name: 'person', text: 'Person „Nachname Vorname“ (Korrespondent)', beispiel: 'Muster Max' },
      { name: 'name', text: 'Person „Vorname Nachname“', beispiel: 'Max Muster' }, { name: 'adrnr', text: 'Adressnummer', beispiel: '0000000042' },
      { name: 'datum', text: 'Datum der Übergabe', beispiel: '2026-11-13' }, { name: 'pfand', text: 'Pfand (leer, wenn keines)', beispiel: 25 },
      { name: 'tco', text: 'ausgegeben bzw. empfangen von (TCO)', beispiel: 'Ben Hartyniuk' }, { name: 'status', text: 'Status beim Ablegen', beispiel: 'Quittiert' },
      { name: 'rgnr', text: 'Hallenrechnung', beispiel: '2026_123' }, { name: 'schluessel_nr', text: 'Schlüsselnummer (optional)', beispiel: '' },
      PH.verein, PH.heute, PH.benutzer, PH_DOKID],
    standard: {
      titel: 'Hallenschlüssel Rückgabe {nummer} {name}', korrespondent: '{person}', dokumenttyp: 'Hallenschlüssel', speicherpfad: 'Tennishalle',
      tags: 'Hallenschlüssel', datum: '{datum}', notiz: 'Rückgabe an {tco}: {status} ({benutzer}, Vereinsportal)', felder: { DOKID: '{dokid}' },
    },
  },
} satisfies Record<string, KontextDef>;

export const TCO_KONTEXTE: KontextDef[] = Object.values(K);
