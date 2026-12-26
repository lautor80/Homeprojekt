# Modul `tco` (TC Oberthal – Vereinsportal)

System- und Prozesslandschaft in vier Ebenen (Systeme, Prozesse, Prozessschritte, Datenbank): [docs/landschaft](../landschaft/README.md) –
wird mit `npm run doku:landschaft` aus dem Code erzeugt und nach jedem Push auf `main` automatisch aktualisiert (#118).

**Haushaltsplan:** Budget je Konto mit Vorschlag aus den Vorjahren, Soll-Ist-Vergleich und Liquiditätsvorschau – umgesetzt als App *Finanzen → Haushaltsplan*
(Zeile „Haushaltsplan“ in der Tabelle unten). Konzept, Entscheidungen und Umsetzungsstand: [docs/haushaltsplan/konzept.md](../haushaltsplan/konzept.md).

Portierung der abap2UI5-Apps des Vereinsportals. Einschalten mit `PORTAL_MODULES=tco`.

**Jobs** (*Administration → System → Jobs*, `modules/tco/server/jobs.ts`): Alle Hintergrundläufe des Vereinsmoduls sind Jobs – nach Plan und von Hand
(*Jetzt ausführen*, zusätzlich mit dem Recht der Fach-App), jeder Lauf mit Protokoll. Eingeplant wie bisher: `tco.platz.abolauf` (Abo-Bewerbungen, stündlich, `tco.platz:admin`),
`tco.instandhaltung.lauf` (Schadensmeldungen: Erinnerung, Fotofrist, stündlich, `tco.instandhaltung:admin`), `tco.mitglieder.austritt` (Benutzer ausgetretener Mitglieder sperren,
alle 6 h, `core.users:edit`), `tco.benutzer.rollenabgleich` (alle 6 h, `core.users:edit`), `tco.mahnung.automatik` (jede Minute, `tco.mahnung:execute` – die Automatik der
Mahnwesen-Einstellungen gilt zusätzlich zum Job-Plan), `tco.rundschreiben.wiederaufnahme` (alle 5 Min., `tco.rundschreiben:execute`), `tco.umfragen.lauf` (Umfragen: Einladungen nachholen, Erinnerung 3 Tage vor dem Ende, Ende nach der Frist, stündlich, `tco.umfragen:edit` – siehe [Umfragen](umfragen.md)), `tco.veroeffentlichen.planen` (geplante Beiträge auf die Homepage und auf Facebook übertragen, alle 5 Min., `tco.veroeffentlichen:freigeben` – siehe [Veröffentlichen](veroeffentlichen.md)), `tco.veroeffentlichen.facebook` (Facebook-Zugang prüfen, täglich 06:40, `tco.veroeffentlichen:freigeben`), `tco.platz.erinnerung` (Erinnerung vor dem gebuchten Termin, alle 15 Min., `tco.platz:admin` – siehe [Platz buchen → Benachrichtigungen](platz-buchen-benachrichtigungen.md)), `tco.platz.frei` (vorgemerkte Zeit frei geworden, alle 5 Min., `tco.platz:admin` – siehe [Freie Zeit suchen und vormerken](platz-buchen-freie-zeit-und-vormerken.md)), `tco.platz.angebot` (freie Hallenstunden für morgen anbieten, täglich 17:30, `tco.platz:admin` – siehe [Freie Stunden anbieten lassen](platz-buchen-freie-stunden-anbieten.md)), `tco.halle.preisteile` (Hallenstunden je Preisklasse für die Auswertungen, täglich 04:30, `tco.halle:edit` – siehe [Auswertungen](auswertungen.md)).

Nicht eingeplant (nur von Hand bzw.
bewusst einplanen): `tco.jt.ferien` (Schulferien laufendes und nächstes Jahr, `tco.jt:edit`), `tco.halle.ep3import` (EP3-Import über n8n, `tco.halle:edit`),
`tco.halle.autozuordnung` (Hallenbuchungen automatisch zuordnen – alle erlaubten Zuordnungen wie die Vorauswahl im Dialog *Automatisch zuordnen*, `tco.halle:edit`),
`tco.eingang.mailabruf` (Posteingang abrufen, `tco.eingang:edit`), `tco.halle.sammelversand` (Hallenrechnungen: Sammelversand per E-Mail ab einem Mindestbetrag je Empfänger, Vorgabe montags 09:00, `tco.halle:versand` – siehe [Rechnungen verwalten](hallenabrechnung.md)). Abgeschaltete Apps laufen nach Plan nicht; von Hand nur das Sperren ausgetretener Mitglieder (Schutzfunktion).
Das Datenmodell (Schema `tco`) enthält alle Vereinstabellen aus SAP; alle Apps der SAP-Navigation (`Z2UI5_TCO_MAINPAGE_V2`) sind übernommen.

Die einzelnen Funktionen stehen je in einer eigenen Datei in diesem Ordner (56 Dateien, alphabetisch nach Thema).

Gegenüber SAP behoben: Rechnungsbetrag = Summe der Positionen (manuelle Positionen mit Menge), Status springt beim Neudruck
nicht mehr zurück, Preis eines Einzeltermins aus dem eigenen Datum, robuste Namenszuordnung, keine 999er-Grenze der Rechnungsnummer.
FI: Storno nimmt die Rechnungszahlung zurück, Notizen gehen nicht mehr verloren, Bankdatei wird über die IBAN gegen das Konto geprüft,
eine einzige Saldenrechnung, Paperless-Fehler werden angezeigt, Nummernvergabe mit Sperre, Belegzuordnungen mit Begründung rücknehmbar.

**Übernahme aus SAP:** Report `ZTCO_ARCHIVE` exportiert die Tabellen als CSV → *TC Oberthal → Stammdaten → Übernahme aus SAP*
(mehrere Dateien auf einmal, Tabelle aus dem Dateinamen, Prüfung vor dem Schreiben).
