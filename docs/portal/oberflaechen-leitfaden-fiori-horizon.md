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

## Geräte: Handy, Tablet, Rechner (08.12.2026)

Zentrale Regeln in `web/src/styles.css`, Abschnitt „Geräte“ – in den Apps nichts davon nachbauen:

- **Breiten:** Handy bis 600 px, Tablet bis 1024 px, Rechner darüber (wie die Größenklassen der DynamicPage).
- **Seitentitel** (AppPage) auf dem Handy eine Stufe kleiner und mit Silbentrennung.
- **Umschalter** (SegmentedButton) auf dem Handy so breit wie ihr Text; reicht der Platz nicht, wischt man seitlich.
- **Kennzahl-Kacheln:** Raster mit `grid-template-columns: var(--portal-kennzahl-spalten)` oder Klasse
  `.portal-kennzahlen` – am Rechner so viele 11rem-Spalten wie Platz ist, auf dem Handy immer zwei nebeneinander.
- **Seitenrand** der DynamicPage auf dem Handy 1rem (UI5 hat dort seitlich 0).
- **Dichte:** kompakt mit Maus, groß mit Finger – siehe `dichte-kompakt-mit-maus.md`.
- Browser-Test: `e2e/tests/darstellung.spec.ts`.
