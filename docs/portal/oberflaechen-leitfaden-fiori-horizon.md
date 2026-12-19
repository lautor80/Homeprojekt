# Oberflächen-Leitfaden (Fiori Horizon)

Die Oberfläche folgt den SAP-Fiori-Floorplans; die Gestaltungsschicht liegt in `web/src/styles.css`
(Klassen `portal-*`, ausschließlich Theme-Variablen → Hell/Dunkel und Akzentfarbe automatisch) und den
Kernbausteinen in `web/src/components/`. In Modulseiten **keine eigenen Layouts** mit festen Breiten bauen,
sondern diese Bausteine verwenden:

| Baustein | Zweck (Fiori-Entsprechung) |
|---|---|
| `AppPage` | Seitenrahmen (Dynamic Page): Titel, Untertitel, Aktionen rechts, einklappbarer Kopfbereich, Fußleiste. Nur ein Rollbereich: Steht ein `TabContainer` direkt im Inhalt, enden die Reiter am Rand und rollen innen, die Seite nicht (ab 901 px Breite und 34 rem Höhe; darunter rollt die Seite). Tabellen in solchen Reitern (`portal-tabrahmen`, `hh-roll`) haben dort keinen eigenen Höhenrahmen – der Reiter rollt in beide Richtungen, die Kopfzeile bleibt stehen. Die saisonale Leiste erzeugt keinen eigenen Rollbalken – Test `server/test/ein_rollbereich.test.ts` |
| `Filters` / `Filter` / `HeaderKpi` | Filterzeile im Kopfbereich (Filter Bar) mit Beschriftung über dem Feld; Kennzahlen (`HeaderKpi`) sammelt `Filters` selbst in einer Gruppe rechts (Handy: Raster mit zwei Spalten, Tablet ab vier Kennzahlen gleichmäßig verteilt) – `HeaderKpi` daher direkt in `Filters` setzen, nicht in eigene Hüllen. Felder (Select, Input, Datum) füllen genau die `width` ihres Filters, Checkboxen fluchten links mit der Beschriftung |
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

- **Breiten** (`web/src/geraet.ts`, `BREITE`): 480 sehr kleines Handy · 600 Handy hochkant (Dialoge Vollbild, kleinerer Titel) ·
  700 Handy auch quer (Tabellen als Karten) · 900 Tablet hochkant (Navigation eingeklappt, Raster einspaltig) · 1024 Tablet quer
  (Liste/Objekt untereinander). In CSS nur diese Stufen; in TypeScript `istKlein(px)` bzw. `useKlein(px)` aus `@core/geraet`
  statt eigener `matchMedia`-/`innerWidth`-Abfragen. Ausnahmen nur für Raster mit fester Mindestbreite (Baukasten 1100,
  Eigene Werte 1400, Posteingang 1100).
- **Tabellen als Karten** (`ResponsiveTable`, bis 900 px): Felder, deren Zelle leer ist (`''`/`null`), fallen in der Karte weg;
  Zeilenstatus (`withRowHighlight` + `highlightField`) erscheint als farbiger Rand links; Eingaben werden nie breiter als die
  Karte, Auswahllisten/Textfelder bekommen eine volle Zeile. Feste Breiten an Eingaben in Spalten sind daher unbedenklich.
  `aktionenImTitel` setzt Aktionen (z. B. Papierkorb) rechts in die Titelzeile statt in eine eigene Fußzeile.
- **Seitentitel** (AppPage) auf dem Handy eine Stufe kleiner und mit Silbentrennung. Bis 600 px steht er über die volle
  Breite, darunter der Untertitel und erst dann die Knöpfe (12.12.2026, `seitentitelAnpassen()` in `web/src/geraet.ts` über
  UI5 `addCustomCSS`) – vorher drückten die Knöpfe, die nie ins „…“-Menü wandern, den Titel auf einen Buchstaben je Zeile zusammen.
- **Kennzahlen im Kopfbereich** (`HeaderKpi` in `Filters`): am Rechner rechts neben den Filtern, auf dem Handy als Raster mit
  zwei gleich breiten Spalten (linksbündig, Beschriftung oben, Wert unten), auf dem Tablet ab vier Kennzahlen in eigener Zeile
  gleichmäßig verteilt (6 → 3 + 3).
- **Umschalter** (SegmentedButton) auf dem Handy so breit wie ihr Text; reicht der Platz nicht, wischt man seitlich.
- **Kennzahl-Kacheln:** Raster mit `grid-template-columns: var(--portal-kennzahl-spalten)` oder Klasse
  `.portal-kennzahlen` – am Rechner so viele 11rem-Spalten wie Platz ist, auf dem Handy immer zwei nebeneinander.
- **Seitenrand** der DynamicPage auf dem Handy 1rem (UI5 hat dort seitlich 0).
- **Dichte:** kompakt mit Maus, groß mit Finger – siehe `dichte-kompakt-mit-maus.md`.
- Browser-Test: `e2e/tests/darstellung.spec.ts`.
