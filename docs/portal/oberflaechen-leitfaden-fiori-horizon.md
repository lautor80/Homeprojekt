# Oberflächen-Leitfaden (Fiori Horizon)

Die Oberfläche folgt den SAP-Fiori-Floorplans; die Gestaltungsschicht liegt in `web/src/styles.css`
(Klassen `portal-*`, ausschließlich Theme-Variablen → Hell/Dunkel und Akzentfarbe automatisch) und den
Kernbausteinen in `web/src/components/`. In Modulseiten **keine eigenen Layouts** mit festen Breiten bauen,
sondern diese Bausteine verwenden:

| Baustein | Zweck (Fiori-Entsprechung) |
|---|---|
| `AppPage` | Seitenrahmen (Dynamic Page): Titel, Untertitel, Aktionen rechts, einklappbarer Kopfbereich, Fußleiste |
| `Filters` / `Filter` / `HeaderKpi` | Filterzeile im Kopfbereich (Filter Bar) mit Beschriftung über dem Feld; Kennzahl rechts. Felder (Select, Input, Datum) füllen genau die `width` ihres Filters, Checkboxen fluchten links mit der Beschriftung |
| `MasterDetail` | Liste links (bleibt beim Scrollen stehen), Objekt rechts; auf dem Handy eine Spalte mit „Zur Liste“ (Flexible Column Layout) |
| `ObjectHeader` | Objektkopf: Avatar/Initialen, Titel, Untertitel, Statuszeile (`ObjectStatus`), Aktionen, Attribute (Object Page Header) |
| `Section` | Abschnitt als weiße Karte mit Titel, Anzahl, Status und Aktionen; `flush` für Tabellen (Object Page Section) |
| `Attributes` / `Attribute` | Beschriftete Anzeigewerte im Raster (Formular-Anzeige) |
| `Tile` | Kachel der Startseite mit optionaler Kennzahl (Launchpad-Kachel); Kennzahl über `HomeTile.kpi` im Modul. Die Kennzahl ist nie breiter als der Platz neben dem Symbol (Bezeichnung wird gekürzt); auf dem Handy (bis 600px, z. B. Pixel 9 Pro) rutscht sie in eine eigene Zeile unter das Symbol, statt es zu überdecken – Test `server/test/kachel_kennzahl.test.ts` |
| `FormGrid` / `TextField` / `CheckField` | Eingabeformulare in Dialogen |
| `ConfirmDialog`, `PdfDialog`, `MenuButton`, `ChangeHistoryButton`, `toast` | Sicherheitsabfrage mit Begründung, PDF-Vorschau, Menü-Button, Änderungshistorie, Erfolgsmeldung |

Regeln: Beträge rechtsbündig mit `eur()`, Datum mit `dat()`; Status immer als `ObjectStatus` (Positive/Critical/
Negative/Information), nie als freie Farbe; Diagramme als SVG mit `--sapChart_OrderedColor_1…11`; Texte Deutsch
mit den Fachbegriffen der SAP-App. Hell/Dunkel schaltet der Benutzer im Benutzermenü um (`web/src/theme.ts`).

## Dialoge auf dem Handy (08.12.2026)

Bis 600 px Breite füllt jeder Dialog den Bildschirm (Fiori-Verhalten auf dem Telefon), zentral in `web/src/styles.css`.
Die Breite am Rechner gibt die App weiter vor. `stretch={klein()}` ist dafür nicht mehr nötig. Kurze Rückfragen bleiben ein
Fenster: Klasse `portal-dialog--klein` (setzt `ConfirmDialog` selbst). Browser-Test: `e2e/tests/dialoge.spec.ts`.
