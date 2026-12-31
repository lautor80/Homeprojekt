import type { AppZeitraum, FunktionDef } from '../../../server/src/funktionsschalter.js';

/**
 * Einzelne abschaltbare Funktionen des Vereinsmoduls (#232, F1; Administration → Einstellungen → Funktionen).
 * Anwendung, Bereiche und Apps sind von selbst abschaltbar – hier steht nur, was INNERHALB einer App einzeln
 * abschaltbar sein soll. Reine Daten ohne weitere Importe (server/test/funktionen_verzeichnis.test.ts prüft Apps,
 * Rechte und Routen gegen den Quelltext).
 *
 * Eine Funktion wirkt über ihre Rechte (überall, wo das Recht geprüft wird) und über ihre Routen (werden abgewiesen).
 * Was weder eigenes Recht noch eigene Route hat, fragt im Handler funktionAktiv(id) und in der Oberfläche
 * useFunktion(id).
 */
export const F_EP3_IMPORT = 'tco.halle.ep3import';
export const F_HALLE_AUTO = 'tco.halle.auto';
export const F_BANKIMPORT = 'tco.fi.bankimport';
export const F_MANUELL = 'tco.fi.manuell';
export const F_JT_IMPORT = 'tco.jt.import';
export const F_ZAEHLER_IMPORT = 'tco.zaehler.import';
export const F_ROLLENABGLEICH = 'tco.benutzer.rollenabgleich';
export const F_SP_EXTERN = 'tco.spielpartner.extern';
export const F_SP_PRUEFUNG = 'tco.spielpartner.platzpruefung';
export const F_WERTE_PRAES = 'tco.werte.praesentation';
export const F_BK_PRAES = 'tco.baukasten.praesentation';
export const F_FIN_PRAES = 'tco.finanz.praesentation';

export const TCO_FUNKTIONEN: FunktionDef[] = [
  // ---------------------------------------------------------------- öffentliche Formulare (ohne Anmeldung, also ohne Recht)
  {
    id: 'tco.antrag.formular', app: 'Mitgliedsanträge', text: 'Online-Mitgliedsantrag', seite: '/beitritt',
    beschreibung: 'Öffentliches Antragsformular /beitritt samt der Bestätigung eines Vertragsangebots. Abgeschaltet zeigt die Seite einen Hinweis.',
    routen: ['GET /antrag', 'POST /antrag', 'POST /antrag/angebot'],
    hinweis: 'Links und QR-Codes auf Website, Aushang und in bereits verschickten Vertragsangeboten führen dann auf den Hinweis. Eingegangene Anträge bleiben.',
  },
  {
    id: 'tco.mitglieder.einladung', app: 'Mitglieder', text: 'Einladung annehmen', seite: '/einladung', nurMitApp: true,
    beschreibung: 'Öffentliche Seite /einladung: Ein eingeladenes Mitglied wählt Benutzername und Kennwort.',
    routen: ['GET /einladung', 'POST /einladung'],
  },
  {
    id: 'tco.registrierung.formular', app: 'Zugänge', text: 'Registrierung auf der Anmeldeseite', seite: '/registrierung-bestaetigen',
    beschreibung: 'Knopf „Registrieren“ auf der Anmeldeseite samt Bestätigungslink per E-Mail. Abgeschaltet verschwindet der Knopf.',
    routen: ['GET /platz/registrierung', 'GET /platz/registrierung/frei', 'POST /platz/registrierung/pruefen', 'POST /platz/registrierung',
      'POST /platz/registrierung/schnell', 'POST /platz/registrierung/bestaetigen'],
    hinweis: 'Über dasselbe Formular registrieren sich auch externe Hallennutzer. Noch nicht bestätigte Registrierungen lassen sich dann nicht mehr bestätigen; eingegangene bleiben.',
  },
  {
    id: 'tco.schnupper.formular', app: 'Schnuppertraining', text: 'Anmeldeformular Schnuppertraining', seite: '/schnuppertraining',
    beschreibung: 'Öffentliches Anmeldeformular /schnuppertraining. Abgeschaltet zeigt die Seite einen Hinweis.',
    routen: ['GET /schnupper', 'POST /schnupper'],
    hinweis: 'Links und QR-Codes auf Website und Aushang führen dann auf den Hinweis. Eingegangene Anmeldungen bleiben.',
  },
  {
    id: 'tco.schluessel.quittung', app: 'Hallenschlüssel', text: 'Online-Quittung', seite: '/schluessel-quittung', nurMitApp: true,
    beschreibung: 'Öffentliche Seite /schluessel-quittung: Empfang eines Hallenschlüssels über den zugesandten Link bestätigen.',
    routen: ['GET /schluessel/quittung', 'POST /schluessel/quittung'],
  },

  {
    id: 'tco.vorstand.aufgabenlink', app: 'Vorstandssitzungen', text: 'Persönlicher Link für Aufgaben', seite: '/aufgabe', nurMitApp: true,
    beschreibung: 'Öffentliche Seite /aufgabe: Verantwortliche einer Aufgabe des Vorstands sehen ihre Aufgabe über den zugesandten Link, melden den Stand und schreiben eine Anmerkung – auch ohne Portalzugang.',
    routen: ['GET /vorstand/aufgabe', 'POST /vorstand/aufgabe'],
  },

  {
    id: 'tco.umfragen.link', app: 'Umfragen', text: 'Persönlicher Link für Umfragen', seite: '/umfrage', nurMitApp: true,
    beschreibung: 'Öffentliche Seite /umfrage: Eingeladene beantworten eine Umfrage über den persönlichen Link aus der E-Mail – auch ohne Portalzugang.',
    routen: ['GET /umfragen/teilnahme', 'POST /umfragen/teilnahme'],
  },

  // ---------------------------------------------------------------- Funktionen innerhalb der Apps
  {
    id: 'tco.vorstand.folie', app: 'Vorstandssitzungen', text: 'Folien in Sitzungen',
    beschreibung: 'Eintragsart „Folie“ im Tagesordnungspunkt mit 26 Layouts (L25 Deckblatt, L26 5 Kennzahlen + Kommentare) oder eigener Aufteilung (Bereiche frei anordnen, als eigenes Layout sichern), Pflegemaske, Voransicht und PowerPoint-Download (je Folie, TOP, Sitzung, Übernahme aus der letzten Sitzung) sowie „Folie generieren“ aus Aufgaben mit Verantwortlich „Präsentation“.',
    hinweis: 'Gesicherte Folien bleiben als Einträge erhalten und stehen weiter im Protokoll.',
    permissions: ['tco.vorstand:folie'],
  },
  {
    id: F_FIN_PRAES, app: 'Einnahmen und Ausgaben', text: 'Einnahmen und Ausgaben in Präsentationen und Folien',
    beschreibung: 'Kennzahlen (Einnahmen, Ausgaben, Gewinn, Geldbestand, Liquidität …), die Karte „Kontostände Geldkonten“ und die Top-5-Konten (als Tabelle und je Platz 1–5 als Kennzahl) im Katalog der Präsentationen (Bereich „Einnahmen und Ausgaben“) sowie „Zur Folie“ an Kacheln, Karte und Top-5-Konten der App (mit Kommentar, Layout L26 je Konto).',
    hinweis: 'Abgeschaltet zeigen vorhandene Folien „gibt es nicht“ statt der Werte. Die App selbst bleibt nutzbar.',
  },
  {
    id: F_WERTE_PRAES, app: 'Auswertungen', text: 'Eigene Werte in Präsentationen und Folien',
    beschreibung: 'Gesicherte Eigene Werte erscheinen im Katalog der Präsentationen (Bereich „Eigene Werte“): Folien-Pflegemaske, Sammelkorb, eigene Vorlagen.',
    hinweis: 'Abgeschaltet bleiben die Definitionen erhalten; vorhandene Folien zeigen „gibt es nicht“ statt der Werte. Die App selbst (Designer, Vorschau) bleibt nutzbar.',
  },
  {
    id: 'tco.werte.definieren', app: 'Auswertungen', text: 'Eigene Werte definieren',
    beschreibung: 'Definitionen anlegen, ändern und löschen. Abgeschaltet lassen sich gesicherte Eigene Werte nur noch ansehen und berechnen.',
    permissions: ['tco.werte:edit'],
  },
  {
    id: 'tco.werte.datenquellen', app: 'Auswertungen', text: 'Datenquellen freigeben',
    beschreibung: 'Kapitel „Eigene Werte: Datenquellen“ der Einstellungen: Tabellen freigeben oder sperren, Leserecht, Felder sperren, Feldtexte.',
    permissions: ['tco.werte:admin'],
    hinweis: 'Abgeschaltet bleiben die bisherigen Freigaben wirksam; ändern lassen sie sich dann nicht.',
  },
  {
    id: F_BK_PRAES, app: 'Auswertungen', text: 'Eigene Diagramme in Präsentationen und Folien',
    beschreibung: 'Gesicherte Diagramme des Baukastens erscheinen im Katalog der Präsentationen (Bereich „Eigene Diagramme“, ED_<id>): Folien-Pflegemaske, Sammelkorb, „Zur Folie“, eigene Vorlagen.',
    hinweis: 'Abgeschaltet bleiben die Diagramme erhalten; vorhandene Folien zeigen „gibt es nicht“ statt des Diagramms. Die App selbst (Baukasten, Voransicht) bleibt nutzbar.',
  },
  {
    id: 'tco.baukasten.definieren', app: 'Auswertungen', text: 'Eigene Diagramme anlegen',
    beschreibung: 'Diagramme im Baukasten anlegen, ändern und löschen. Abgeschaltet lassen sich gesicherte Diagramme nur noch ansehen.',
    permissions: ['tco.baukasten:edit'],
  },
  {
    id: 'tco.baukasten.excel', app: 'Auswertungen', text: 'Aus Excel einfügen',
    beschreibung: 'Kopierte Tabelle (Tab-getrennt, z. B. aus Excel) als Diagramm mit festen Werten direkt auf eine Folie einer Vorstandssitzung bringen.',
    permissions: ['tco.baukasten:excel'],
  },
  {
    id: 'tco.dashboard.stufenwechsel', app: 'Vereinsübersicht', text: 'Beitragsstufenwechsel Jugend → Erwachsene',
    beschreibung: 'In der Vereinsübersicht den Wechsel der Beitragsstufe von Jugendlichen zu Erwachsenen ausführen.',
    permissions: ['tco.dashboard:edit'],
  },
  {
    id: 'tco.rundschreiben.versand', app: 'Rundschreiben', text: 'Rundschreiben senden',
    beschreibung: 'Rundschreiben per E-Mail an die Mitglieder senden (auch anhalten, fortsetzen und Fehlgeschlagene erneut senden). Abgeschaltet lassen sich Entwürfe weiter verfassen und prüfen.',
    permissions: ['tco.rundschreiben:execute'],
    hinweis: 'Ein laufender Versand hält nach der gerade bearbeiteten E-Mail an; die übrigen Empfänger bleiben offen und gehen nach dem Einschalten über „Versand fortsetzen“ hinaus.',
  },
  {
    id: 'tco.sport.nuliga', app: 'Spielerdaten (nuLiga)', text: 'Abgleich mit nuLiga',
    beschreibung: 'nuLiga-Mitgliederdaten ablegen und ID-Nr. sowie LK in die Mitglieder übernehmen.',
    permissions: ['tco.sport:edit'],
  },
  {
    id: 'tco.stammdaten.sap', app: 'Stammdaten', text: 'Übernahme aus SAP',
    beschreibung: 'Reiter „Übernahme aus SAP“ in den Stammdaten: SAP-Tabellen als CSV einlesen.',
    permissions: ['tco.import:execute'],
  },
  {
    id: F_EP3_IMPORT, app: 'Rechnungen verwalten', text: 'EP3-Import',
    beschreibung: 'Hallenbuchungen aus EP3 holen (über n8n oder als CSV-Datei) und der Abgleich, ob im Portal Buchungen fehlen.',
    routen: ['GET /halle/import/abgleich', 'GET /halle/import/info', 'POST /halle/import/n8n', 'POST /halle/import/datei'],
    hinweis: 'Buchungen aus EP3 kommen dann nicht mehr in die App „Rechnungen verwalten“. Die Anbindung „EP3“ bleibt eingetragen.',
  },
  {
    id: 'tco.halle.auto', app: 'Rechnungen verwalten', text: 'Automatisch zuordnen',
    beschreibung: 'Hallenbuchungen in einem Lauf den Rechnungen der Kunden zuordnen.',
    routen: ['GET /halle/auto', 'POST /halle/auto'],
  },
  {
    id: 'tco.halle.sammelrechnung', app: 'Rechnungen verwalten', text: 'Rechnung ohne Buchung',
    beschreibung: 'Rechnungen für mehrere Personen ohne Hallenbuchung anlegen – aus einer Namensliste, einem Foto, einem Paperless-Dokument oder einem Spielbericht der Winterhallenrunde (Kosten anteilig der Einsätze).',
    routen: ['GET /halle/sammel/kandidaten', 'POST /halle/sammel/namen', 'POST /halle/sammel/rechnungen', 'POST /halle/sammel/bild',
      'POST /halle/sammel/dokid', 'POST /halle/sammel/verwerfen', 'POST /halle/sammel', 'GET /halle/sammel/spieltage', 'POST /halle/sammel/spieltag'],
  },
  {
    id: 'tco.halle.winterkontrolle', app: 'Rechnungen verwalten', text: 'Kontrolle Winterhallenrunde',
    beschreibung: 'Alle eingesetzten Spieler der Winterhallenrunde je Spieler und je Spieltag: abgerechnet (mit Rechnung und Zahler), offen oder ausgelassen – zum Drucken und als Excel.',
    routen: ['GET /halle/winterkontrolle'],
  },
  {
    id: 'tco.halle.versand', app: 'Rechnungen verwalten', text: 'Rechnungen drucken und versenden',
    beschreibung: 'Hallenrechnungen drucken und versenden – in Paperless, per E-Mail und per WhatsApp, einzeln und gesammelt.',
    permissions: ['tco.halle:versand'],
    hinweis: 'Sammelversand und Versand per WhatsApp sind dann ebenfalls nicht nutzbar. Die beiden lassen sich auch einzeln abschalten.',
  },
  {
    id: 'tco.halle.sammelversand', app: 'Rechnungen verwalten', text: 'Sammelversand',
    beschreibung: 'Rechnungen „In Bearbeitung“ gesammelt drucken und per E-Mail versenden – im Dialog und als Job.',
    routen: ['GET /halle/sammelversand', 'GET /halle/sammelversand/mailtext', 'POST /halle/sammelversand', 'PUT /halle/sammelversand/sperren/:adrnr'],
  },
  {
    id: 'tco.halle.whatsapp', app: 'Rechnungen verwalten', text: 'Versand per WhatsApp',
    beschreibung: 'Hallenrechnungen über einen WhatsApp-Link an den Kunden senden.',
    routen: ['POST /halle/whatsapp', 'POST /halle/whatsapp/bestaetigen'],
  },
  {
    id: 'tco.schluessel.altdaten', app: 'Hallenschlüssel', text: 'Altdaten einfügen',
    beschreibung: 'Frühere Schlüsselausgaben per Kopieren und Einfügen übernehmen, auf Wunsch mit Buchung auf das Kassenkonto.',
    routen: ['POST /schluessel/altdaten/pruefen', 'POST /schluessel/altdaten'],
  },
  {
    id: F_ROLLENABGLEICH, app: 'Zugänge', text: 'Rollenabgleich der Vereinsbenutzer',
    beschreibung: 'Prüft regelmäßig (alle 6 Stunden) und auf Knopfdruck in der Benutzerverwaltung: Mitglieder haben die Rollen „Mitglied“ und „Hallennutzer“, Nichtmitglieder nur „Hallennutzer“; die Rolle „Mannschaftsführer“ haben genau die Benutzer, deren Mitglied in einer Mitgliedergruppe als Mannschaftsführer(in) eingetragen ist.',
    routen: ['GET /benutzer/rollenabgleich', 'POST /benutzer/rollenabgleich'],
    hinweis: 'Abgeschaltet ruhen der regelmäßige Lauf und der Knopf „Rollen prüfen“; Rollen vergibt dann nur noch der Administrator.',
  },
  {
    id: 'tco.platz.ep3abgleich', app: 'Platzverwaltung', text: 'EP3-Abgleich',
    beschreibung: 'Reiter „Zugänge“: EP3-Kunden mit Benutzern verknüpfen bzw. als Hallennutzer anlegen.',
    routen: ['GET /platz/admin/ep3', 'POST /platz/admin/ep3/:zuid/verknuepfen', 'POST /platz/admin/ep3/anlegen-alle', 'POST /platz/admin/ep3/:zuid/anlegen'],
  },
  {
    id: 'tco.platz.abotermine', app: 'Platzverwaltung', text: 'Abo: einzelne Termine stornieren',
    beschreibung: 'Reiter „Abos“ → „Termine“: einzelne Termine einer Abo-Serie stornieren, ohne das Abo zu beenden (auch aus dem Termin in der Belegung erreichbar).',
    permissions: ['tco.platz:abotermine'],
    hinweis: 'Abgeschaltet lässt sich ein einzelner Abo-Termin weiterhin über die Belegung (Termin anklicken → „Diesen Termin stornieren“) stornieren.',
  },
  {
    id: 'tco.soll.lastschrift', app: 'Sollstellungen', text: 'Lastschriftlauf',
    beschreibung: 'Lastschriftlauf erzeugen, als SEPA-Datei herunterladen und stornieren.',
    permissions: ['tco.soll:edit'],
  },
  {
    id: 'tco.mahnung.automatik', app: 'Mahnwesen', text: 'Automatischer Mahnlauf',
    beschreibung: 'Zahlungserinnerungen und Mahnungen laufen zeitgesteuert im Hintergrund (Zeitplan und Modus in den Einstellungen des Mahnwesens).',
    hinweis: 'Abgeschaltet ruht nur die Automatik – der Lauf von Hand in der App „Mahnwesen“ bleibt. Unabhängig davon ist die Automatik erst aktiv, wenn sie in den Einstellungen eingeschaltet wurde.',
  },
  {
    id: 'tco.mahnung.paperless', app: 'Mahnwesen', text: 'Mahnungen in Paperless protokollieren',
    beschreibung: 'Jede Mahnstufe (gesendet, nicht zugestellt, per Brief/Anruf vermerkt) wird als Notiz am Paperless-Dokument der Rechnung bzw. Verzehrabrechnung festgehalten; als Anhang der Mahnung dient die abgelegte Fassung aus Paperless.',
    hinweis: 'Abgeschaltet schreibt das Mahnwesen keine Notizen und hängt das PDF wie bisher neu erzeugt an. Posten ohne Paperless-Dokument (Rechnung nie nach Paperless gedruckt) bekommen keine Notiz.',
  },
  {
    id: 'tco.eingang.n8n', app: 'Dokumenteneingang', text: 'E-Mail-Eingang über n8n',
    beschreibung: 'n8n liefert eingegangene E-Mails samt Anhängen an das Portal (API-Schlüssel).',
    permissions: ['tco.eingang:melden'],
    hinweis: 'Die Lieferungen von n8n werden dann abgewiesen; die E-Mails bleiben im Postfach liegen.',
  },
  {
    id: F_JT_IMPORT, app: 'Abrechnung Jugendtraining', text: 'Import Trainerstunden',
    beschreibung: 'Knopf „Importieren“ oben rechts: Stundenrückmeldungen der Trainer aus der Nextcloud bzw. als Datei einlesen.',
    routen: ['POST /jt/import', 'POST /jt/import/nextcloud'],
  },
  {
    id: F_ZAEHLER_IMPORT, app: 'Zählerstände', text: 'CSV-Import',
    beschreibung: 'Zählerstände aus einer CSV-Datei (Zähler; Datum; Stand; Art; Notiz) prüfen und die fehlerfreien Zeilen übernehmen.',
    routen: ['POST /zaehler/import'],
  },
  {
    id: F_BANKIMPORT, app: 'FI-Belege', text: 'Bankimport',
    beschreibung: 'Umsätze aus der Bankdatei oder aus abgelegten Kontoauszügen einlesen und als FI-Belege buchen.',
    routen: ['POST /fi/bank/lesen', 'POST /fi/bank/auszug'],
    hinweis: 'Im Bankimport werden auch Zahlungseingänge zu Hallenrechnungen und die Gutschrift der Sollstellungen verbucht.',
  },
  {
    id: 'tco.fi.bankabruf', app: 'FI-Belege', text: 'Bankabruf per FinTS',
    beschreibung: 'Bankzugang einrichten, Umsätze und PDF-Kontoauszüge von der Bank abrufen und in den Bankimport übernehmen.',
    routen: ['PUT /fi/bank/zugaenge/:id', 'POST /fi/bank/eingang'],
    hinweis: 'Der Job „Kontoumsätze abrufen“ läuft unabhängig davon; für ihn den Plan unter Administration → System → Jobs ausschalten.',
  },
  {
    id: 'tco.fi.banksenden', app: 'FI-Belege', text: 'Aufträge an die Bank senden',
    beschreibung: 'Zahlungslauf, Sollstellung und Hallen-Lastschrift direkt per FinTS als Sammelauftrag an die Bank senden (statt Datei hochladen).',
    permissions: ['tco.fi:bank_senden'],
  },
  {
    id: F_MANUELL, app: 'FI-Belege', text: 'Manuelle Buchung und Umbuchung',
    beschreibung: 'Buchungen ohne Bankdatei erfassen: Kasse, Konten ohne Bankdatei und Umbuchungen zwischen Geldkonten, auch aus fotografierten Auslagenzetteln (KI).',
  },
  {
    id: 'tco.fi.geldkonto', app: 'FI-Belege', text: 'Geldkonto tauschen',
    beschreibung: 'Bereits gebuchte Belege auf ein anderes Geldkonto umkontieren.',
    permissions: ['tco.fi:geldkonto'],
  },
  {
    id: 'tco.fi.kontierung', app: 'FI-Belege', text: 'Kontierung ändern',
    beschreibung: 'Gegenkonten und Teilbeträge einer gebuchten Buchung ändern (mit Grund und Änderungsbeleg, nur bei Soll = Haben).',
    permissions: ['tco.fi:kontieren'],
  },
  {
    id: 'tco.fi.storno', app: 'FI-Belege', text: 'Storno',
    beschreibung: 'FI-Belege stornieren.',
    permissions: ['tco.fi:storno'],
  },
  {
    id: 'tco.haushalt.ueberwachung', app: 'Haushaltsplan', text: 'Überwachung der Budgets',
    beschreibung: 'Überschrittene Budgets des laufenden Jahres im Arbeitsvorrat des Kassenwarts und als Kennzahl auf der Kachel „Haushaltsplan“.',
    hinweis: 'Der Soll-Ist-Vergleich in der App bleibt. In die FI-Buchung greift der Haushaltsplan nie ein.',
  },
  {
    id: 'tco.fi.periode', app: 'FI-Belege', text: 'Perioden abschließen',
    beschreibung: 'FI-Perioden (Monate) abschließen und wieder öffnen.',
    permissions: ['tco.fi:periode'],
  },
  {
    id: 'tco.zuwendung.jahreslauf', app: 'Zuwendungsbestätigungen', text: 'Jahreslauf',
    beschreibung: 'Alle offenen Zuwendungsbestätigungen eines Jahres in einem Schritt ausstellen (je Spender eine Sammelbestätigung).',
    routen: ['POST /zuwendung/jahreslauf'],
  },
  {
    id: 'tco.zuwendung.mail', app: 'Zuwendungsbestätigungen', text: 'Versand per E-Mail',
    beschreibung: 'Zuwendungsbestätigungen als PDF per E-Mail an den Spender senden. Abgeschaltet bleibt der Druck.',
    routen: ['POST /zuwendung/bestaetigungen/:nr/senden'],
  },
  // ---------------------------------------------------------------- Mein Bereich → Spielpartner finden
  {
    id: 'tco.spielpartner.profile', app: 'Spielpartner finden', text: 'Spielerprofile',
    beschreibung: 'Reiter „Spieler“: eigene Wochenzeiten hinterlegen, passende Spieler sehen und anfragen. Abgeschaltet bleiben nur die Gesuche.',
    routen: ['GET /spielpartner/profil', 'PUT /spielpartner/profil', 'POST /spielpartner/spieler/:benutzer/anfrage'],
    hinweis: 'Hinterlegte Profile bleiben gespeichert und erscheinen wieder, sobald die Funktion an ist.',
  },
  {
    id: 'tco.spielpartner.aendern', app: 'Spielpartner finden', text: 'Gesuch ändern',
    beschreibung: 'Eigene Gesuche nachträglich ändern. Abgeschaltet bleibt nur: zurückziehen und neu aufgeben.',
    routen: ['PUT /spielpartner/gesuche/:id'],
    hinweis: 'Ändern sich Termin, Ort oder Spielform, werden offene und angenommene Zusagen zurückgesetzt; die Betroffenen bekommen eine Nachricht.',
  },
  {
    id: F_SP_EXTERN, app: 'Spielpartner finden', text: 'Hallennutzer ohne Mitgliedschaft',
    beschreibung: 'Externe Hallennutzer nehmen an Gesuchen und Profilen für die Halle teil. Abgeschaltet finden nur Mitglieder untereinander Spielpartner.',
    hinweis: 'Freiplätze sind unabhängig davon immer nur für Mitglieder untereinander. Gesuche von Hallennutzern werden ausgeblendet, nicht gelöscht.',
  },
  {
    id: F_SP_PRUEFUNG, app: 'Spielpartner finden', text: 'Platzprüfung beim Gesuch',
    beschreibung: 'Datum und Zeit eines Gesuchs im Tageskalender wählen: nur buchbare Plätze, Buchungszeiten, Raster und Dauer wie in „Platz buchen“, und nur wenn noch ein Platz frei ist. Abgeschaltet gibt es einfache Eingabefelder, und jedes Gesuch wird angenommen.',
    hinweis: 'Es wird in keinem Fall ein Platz reserviert oder gebucht.',
  },
  {
    id: 'tco.kiverbrauch.abruf', app: 'Claude-Verbrauch', text: 'Täglicher Abruf',
    beschreibung: 'Der Job „Claude-Verbrauch abrufen“ holt den Verbrauch von TC Oberthal jede Nacht von Anthropic und, wenn eingerichtet, die Kosten von OpenAI. Abgeschaltet nur noch von Hand („Jetzt abrufen“).',
    hinweis: 'Den ganzen Claude-Verbrauch von TC Oberthal schaltet die App „Claude-Verbrauch“ ab.',
  },
];

/**
 * Apps, die es nur in einem Zeitraum des Jahres gibt (Standard – änderbar unter Administration → Einstellungen → Funktionen).
 * Außerhalb sind sie für alle aus wie mit dem Schalter; die Verwaltung (z. B. Anmeldematrix) ist eine eigene App und bleibt.
 */
export const TCO_ZEITRAEUME: AppZeitraum[] = [
  {
    app: 'Mannschaftsmeldung', von: '11-01', bis: '12-12',
    grund: 'Die Mannschaftsmeldung für die nächste Saison läuft jedes Jahr im November bis Mitte Dezember; der Sportwart pflegt die Anmeldematrix ganzjährig.',
  },
];
