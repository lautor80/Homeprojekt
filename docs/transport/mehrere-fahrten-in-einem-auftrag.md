# Mehrere Fahrten in einem Auftrag

Fährt ein Kundentransport mit mehreren Fahrzeugen oder Unternehmern, bleibt es **ein** Auftrag mit **einer** Rechnung. Fahrt 1 steht wie bisher im Auftrag (Unternehmer, Kennzeichen, Fahrzeugtyp, Frachtpreis VK – Bestandsdaten unverändert), weitere Fahrten im Abschnitt **Fahrten** der Objektseite (Tabelle `transport.fahrten`, Migration `010_fahrten.sql`; je Fahrt Unternehmer, Kennzeichen, Fahrzeugtyp, Frachtpreis VK, abweichendes Ladedatum, seit Migration `027_erinnerung.sql` auch abweichendes Entladedatum; die Route gilt für alle Fahrten).

**Transportauftrag je Fahrt:** bei mehreren Fahrten heißt er „Auftrag-Fahrt“ (`2026_1260-1`, `2026_1260-2`; `GET /pdf/T/<Nummer>-<Fahrt>`), geht an den Unternehmer der Fahrt und zeigt deren Frachtpreis VK; *Drucken → Transportauftrag* und *Versenden → Transportauftrag* liefern je Fahrt ein PDF bzw. eine E-Mail, der E-Mail-Dialog im Auftrag hat dafür die Auswahl **Fahrt**. Die Rechnung rechnet weiter allein aus Frachtpreis EK (Preis des Kunden). Liste: Spalte Unternehmer zeigt bei mehreren „n Unternehmer“ (die Suche findet jeden Namen), Fracht VK ist die Summe aller Fahrten; in der App Kontakte zählt ein Auftrag auch für die Unternehmer weiterer Fahrten.

**Zusammenführen** (*Auftrag → Zusammenführen*, `POST /auftraege/zusammenfuehren`, mit `pruefen: true` nur Vorschau): mehrere offene Frachtaufträge desselben Kunden mit derselben Route (gleicher Rechnungsempfänger, gleiche Mehrwertsteuer) werden Fahrten des Auftrags mit der kleinsten Nummer – Frachtpreis EK wird addiert, Besonderheiten und Paperless-Verknüpfungen ziehen um, die übrigen Aufträge entfallen (Nummern werden nicht neu vergeben, Änderungsbeleg `ZUSAMMENGEFUEHRT`; Dateien im lokalen Ablageordner bleiben liegen). **Ausblenden (ohne Rechnung abschließen)** (bis 29.12.2026 „Ohne Rechnung abschließen“; *Auftrag → Ausblenden (ohne Rechnung abschließen) …* in der Liste bzw. Knopf im Auftrag, Pflicht-Grund; `POST /auftraege/abschliessen`, `/auftraege/oeffnen`; Spalten `abgeschlossen_am`, `abgeschlossen_grund`): ersetzt das frühere Ausbuchen mit 0 Euro – der Auftrag steht nicht mehr unter „Offen“, sondern unter dem Status **Ohne Rechnung**, bekommt keine Rechnung und lässt sich wieder öffnen.

Der Datenimport-Neuaufbau erhält weitere Fahrten und Abschlüsse für Aufträge, die in der Datei wieder vorkommen. Regeln als reine Funktionen in `modules/transport/server/fahrten.ts` (Test `server/test/transport_fahrten.test.ts`).

**E-Mail zum Auftrag:** Ist der Auftrag fakturiert, startet der Dialog mit der Vorlage *Rechnung (an Kunde)* statt *Transportauftrag (an Unternehmer)*

## Rechnung des Unternehmers je Fahrt (29.12.2026)

Wunsch aus der Disposition: ein Kundenauftrag für z. B. 4 LKW, die Transportaufträge stehen beieinander, und je Frachtführer lässt sich abhaken, ob seine Rechnung da ist. Bewusst **kein neuer Auftragstyp**: Nummernkreis, Kundenrechnung und DATEV-Versand bleiben unverändert.

- **Tabelle** `transport.fahrt_rechnungen` (Migration 026): Zeile vorhanden = Rechnung da; `dokument` = Datei aus dem Posteingang, leer = von Hand. Beim Speichern wandert der Haken mit seiner Fahrt (`posAlt` in der Anfrage), beim Zusammenführen und beim SAP-Neuaufbau bleibt er erhalten.
- **Objektseite:** Im Abschnitt **Fahrten** stehen alle LKW, auch Fahrt 1; **Anzahl LKW** legt Fahrten an oder entfernt leere. Leere Fahrten bleiben beim Speichern erhalten, weil die Anzahl oft vor den Unternehmern feststeht.
- **Abhaken:** `PUT /auftraege/:nr/fahrten/:pos/rechnung` `{ da }`, Recht Aufträge ändern, sofort gespeichert, auch bei fakturierten und ohne Rechnung abgeschlossenen Aufträgen.
- **Posteingang:** Beim Ablegen einer erkannten Rechnung wird die Fahrt gesucht: Kennung „Auftrag-Fahrt“ in Rechnung, Dateiname oder Betreff, sonst Absender bzw. Name des Unternehmers, wenn er genau eine Fahrt hat. Nicht eindeutig = kein Haken. „Auftrag ändern“ nimmt den Haken mit.
- **Liste:** „n Fahrten“ klappt die Fahrten als Zeilen auf (`mitFahrten`: eigene Zeilen mit den Werten des Auftrags, damit Sortieren und Filtern sie zusammenhält), Stand „2 von 4 Rechnungen da“, Filter **Unternehmerrechnung** (in Varianten gespeichert).
- **Bereit zur Rechnung:** bei mehreren Fahrten erst, wenn alle Haken gesetzt sind (vorher schon beim ersten Papier). Aufträge mit einer Fahrt wie bisher.
- **Umbenannt:** „Ohne Rechnung abschließen“ heißt „Ausblenden (ohne Rechnung abschließen)“, die Funktion ist dieselbe.
- **Bestand:** Bei vorhandenen Aufträgen mit mehreren Fahrten sind die Haken leer und einmal von Hand zu setzen.

Code: `server/fahrtrechnung.ts`, `web/fahrten.ts`, `web/FahrtHaken.tsx`. Test `server/test/transport_fahrt_rechnungen.test.ts`.
