# Ansichtsvarianten in allen Tabellen-Apps

fertig (Vorbild Hallenschlüssel; Technik: `web/src/components/Varianten.tsx`, `AppPage`-Eigenschaft `varianten`, `server/src/routes/varianten.ts`, Tabelle `core.varianten`, Migration `015_varianten.sql`): Im Titelbereich der App steht die Auswahl **Standardansicht / gespeicherte Varianten**, daneben *sichern* und *löschen*. Gesichert wird die aktuelle Auswahl der App (Filter, Suche, Sortierung, Zeitraum, Reiter) unter einem Namen – je Benutzer, optional **als Standard beim Öffnen** oder **für alle Benutzer** (nur mit `core.settings:edit`); bei einem Absprung mit Vorgaben in der Adresse (z. B. `?buchung=`) wird die Standardvariante nicht geladen.

An den Apps ändert sich sonst nichts. `GET/POST/DELETE /api/varianten/:repid`. Angeschlossen: Mitglieder, Mitglieder-Analyse (ganze Auswertung: Filter, Gruppierung, Details, Spalten, Suche), Schadensmeldungen (Instandhaltung), Hallenschlüssel, Mitgliedergruppen, Vertragsbaum, Mitgliedsanträge, Registrierungen, Mitgliedsbeiträge, Spielerdaten, Teilnehmer Jugendtraining, Schnuppertraining, Abrechnung Jugendtraining, Hallenpreise, Rechnungen verwalten, Platzverwaltung (Reiter, Abo-Verwaltung), Clubhausabrechnung, Verzehrbuch (Reiter, Buch), Vereinskalender (Liste und Tabelle), FI-Belege, Beitragsforecast, Einnahmen und Ausgaben, Jahresabschluss, Kontenstamm, Produkte, Dokumenteneingang (Reiter, Prüfliste/Protokoll), Benutzer, Änderungsbelege, E-Mail-Protokoll, Statistik, Tabellenansicht, Rollenmatrix, Transport: Aufträge und Kontakte, Beispiel-Kontakte.

Seit 12/2026 (B1) gibt es keine eigene Varianten-Bauart mehr: Mitglieder-Analyse, Instandhaltung und Hallenschlüssel speicherten bis dahin in `tco.rpt_variant`; die Migration tco/161 hat die Varianten der Benutzer übernommen (Vorschlagsvariante → Standard, „*“ → für alle; alte SAP-Inhalte im XML-Format nicht). Die Beschreibung der Analyse-Varianten entfällt, Namen bleiben wie gesichert. Ohne Varianten bleiben Apps ohne Auswahl (reine Pflege- und Erfassungsmasken)

## Filter und Sortierung in jeder Tabelle (12/2026)

Jede Tabelle des Portals (`ResponsiveTable`, am Rechner, und `PortalTabelle` für Tabellen, die auch auf dem Telefon Tabelle bleiben)
lässt sich im Spaltenkopf **filtern und sortieren**. Der Stand wandert in die Variante der Seite (Feld `tabellen` der Ansicht,
je Tabelle unter einer Kennung aus ihren Spalten oder `ansichtId`); gesetzte Filter stehen über der Tabelle („Filter: … Filter entfernen“).
Technik: `web/src/components/tabellenSpeicher.ts` (Speicher in `AppPage`), `useTabellenAutomatik` in `ResponsiveTable.tsx`, aufbauend
auf `useTabellenAnsicht` (Euroflex, siehe docs/transport/tabellen-anpassen-und-in-varianten-speichern.md).

- **Apps ohne eigene Varianten** bekommen die Variantenauswahl im Titel von selbst, sobald eine Tabelle auf der Seite steht;
  die Kennung kommt aus der Adresse (`seite.admin.rollen`; Zahlen in der Adresse zählen nicht).
- **Vorgaben der App** (`reactTableOptions.initialState.sortBy`/`filters`) gelten, solange die Variante nichts anderes sagt.
- **Nicht gespeichert** wird der Stand von Tabellen in Dialogen und Popovers (filtern und sortieren geht dort trotzdem).
- **Ausgenommen**: Tabellen, die ihren Zustand selbst führen (`tableInstance`/`tableHooks`, z. B. Baumtabellen, Benutzer, Euroflex),
  `ansicht={false}` (Mitglieder-Analyse: sortiert und gruppiert der Server), einfache HTML-Tabellen (Matrizen, Formulare,
  Vorschauen, Live-Anzeigen). Die Kartenansicht auf dem Telefon filtert und sortiert nicht.
- Was eine App ausdrücklich abschaltet (`sortable={false}`, `filterable={false}`), bleibt aus.
- **Gruppieren**: Tabellen mit `groupable` speichern auch die **Gruppierung** (`gruppierung` im Stand, Spalten-Ids) in der Variante;
  Vorgabe der App über `reactTableOptions.initialState.groupBy`. Gruppen stehen aufgeklappt; in Gruppenzeilen zeigt die gruppierte
  Spalte ihren Wert, die übrigen bleiben leer (Zellen der App sehen dort kein `row.original`). *Gruppierung aufheben* im Dialog
  „Spalten“. Die Kartenansicht auf dem Telefon gruppiert nicht.

Browser-Test: `e2e/tests/tabellen.spec.ts`.
