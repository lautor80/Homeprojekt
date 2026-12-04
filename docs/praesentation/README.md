# App „Präsentationen“ – PowerPoint aus dem Portal (#146)

Präsentationen im TCO-Branding mit **aktuellen Zahlen aus dem Portal**, z. B. für Vorstandssitzungen oder die
Mitgliederversammlung. Umgesetzt sind die Optionen **B** (eigene Vorlagen hochladen und füllen) und **C** (Sammelkorb
„Zur Präsentation“ in der Vereinsübersicht). Menü: **TCO → Präsentationen** (`/tco/praesentationen`).

Berechtigungen: `tco.praesentation:display` (Präsentationen erzeugen, eigener Sammelkorb; erhalten alle Rollen mit
`tco.dashboard:display`), `tco.praesentation:edit` (Vorlagen hochladen und löschen). Die erzeugten Dateien sind normale
PowerPoint-Dateien; Diagramme bleiben **native, bearbeitbare PowerPoint-Diagramme** mit den Portaldaten.

## Option C – Sammelkorb

In der **Vereinsübersicht** hat jeder Bereich (Mitglieder, Clubhaus, Finanzen, Jugend, Halle, Portal) den Knopf
**Zur Präsentation**: Kennzahl, Diagramm oder Tabelle wählen → *Hinzufügen* (oder *Hinzufügen und öffnen*). Der Korb gehört
dem angemeldeten Benutzer (`tco.praesentation_korb`, max. 100 Einträge). In der App, Reiter **Sammelkorb**:

- Reihenfolge ändern (hoch/runter), Einträge entfernen, eigene **Textfolien** und **Kapiteltrenner** ergänzen,
  je Eintrag optional Folientitel und Kommentar.
- Geschäftsjahr, Titel und Untertitel wählen → **PowerPoint erzeugen**.

Aufbau der erzeugten Datei (Standardvorlage `modules/tco/server/assets/praesentation_standard.pptx`):
Titelfolie → Inhalte in Korb-Reihenfolge → Abschlussfolie. Aufeinanderfolgende Kennzahlen werden zu Kachelfolien mit bis zu
vier Kacheln zusammengefasst (eine Kennzahl mit eigenem Folientitel beginnt eine neue Folie). Diagramme (Linie/Säulen),
Tabellen (bis 14 Zeilen) und Texte erhalten je eine Folie; ohne Kommentar wird das Diagramm auf volle Breite gezogen.

## Option B – eigene Vorlagen

Reiter **Vorlagen**: Die Vorlage wird in PowerPoint gestaltet und mit Platzhaltern versehen, dann hochgeladen
(`.pptx`, bis 40 MB). Das Portal erkennt alle Platzhalter und zeigt je Vorlage, welche es selbst füllt (grün) und welche
als **eigene Texte** vor dem Erzeugen einzutragen sind. Die mitgelieferte **Beispielvorlage** zeigt alle Möglichkeiten und
kann heruntergeladen und als Ausgangspunkt genutzt werden.

### Platzhalter

| Platzhalter | Inhalt |
|---|---|
| `{{praesentation.titel}}`, `{{praesentation.untertitel}}` | Eingaben beim Erzeugen |
| `{{jahr}}`, `{{stand.datum}}`, `{{verein.name}}` | Geschäftsjahr, Tagesdatum, Vereinsname |
| `{{SCHLUESSEL}}` | Wert einer Kennzahl der Vereinsübersicht, z. B. `{{MTG_GESAMT}}`, `{{FIN_SALDO}}`, `{{HAL_BELEGUNG}}`, `{{JUG_MITGL}}`, `{{CLUB_UMSATZ}}`, `{{HAL_ABR}}` |
| `{{SCHLUESSEL.einheit}}`, `.titel`, `.text` | Einheit (z. B. `€`, `%`), Kachelüberschrift, Untertitel der Kennzahl |
| `{{liq.geld}}`, `{{liq.forderung}}`, `{{liq.rechnungen}}`, `{{liq.kredit}}`, `{{liq.summe}}`, `{{liq.monat}}` | Liquidität (Geldkonten, Forderungen Clubhaus, offene Rechnungen, Kredite, Summe, Stichmonat) |
| `{{beliebig.name}}` | alles andere ist ein **eigener Text**, der beim Erzeugen abgefragt wird (z. B. `{{kommentar.finanzen}}`) |

Platzhalter dürfen in Textfeldern, Tabellen, Notizen und Layouts stehen und auch über mehrere Formatierungen laufen;
die Formatierung des ersten Zeichens bleibt erhalten. Mehrzeilige Texte werden zu mehreren Absätzen.
Platzhalter ohne Wert bleiben stehen – so fällt auf, was fehlt.

**Diagramme und Tabellen:** Ein beliebiges natives PowerPoint-Diagramm bzw. eine Tabelle bekommt als *Name* oder
*Alternativtext* (Auswahlbereich bzw. Rechtsklick → Alternativtext) den Marker `{{DIAGRAMM:KEY}}` bzw. `{{TABELLE:KEY}}`.
Das Portal tauscht Kategorien und Reihen bzw. die Zeilen aus; Gestaltung, Farben und Achsen bleiben wie in der Vorlage.

| Diagramm-KEY | Inhalt |
|---|---|
| `MTG_MONATE` | Mitgliederentwicklung je Monat |
| `MTG_EIN_AUS` | Eintritte/Austritte je Monat |
| `MTG_JAHRE` | Mitglieder der letzten Jahre |
| `FIN_MONATE` | Einnahmen und Ausgaben je Monat |
| `FIN_BESTAND` | Kontostand je Monatsende |
| `CLUBHAUS` | Clubheimerträge je Monat |
| `HAL_JAHRE` | Hallenbuchungen der letzten fünf Jahre (Stunden) |
| `BENUTZER` | registrierte Portal-Benutzer (24 Monate) |

| Tabellen-KEY | Inhalt |
|---|---|
| `HAL_ABR` | offene Hallenstunden |
| `CLUB_OP` | offene Posten Clubhaus |
| `CLUB_UMSATZ` | Clubhausumsatz je Monat |
| `MTG_JUBILAEUM` | Beitragsstufenwechsel (Jugendliche → Erwachsene) |

Die Liste der verfügbaren Kennzahlen/Diagramme/Tabellen liefert `GET /api/m/tco/praesentation/katalog?jahr=`.

## Folie generieren (Vorstandssitzungen)

Am Tagesordnungspunkt einer Sitzung (und an Aufgaben mit Verantwortlich „Präsentation“) erzeugt der Knopf
**Folie generieren** PowerPoint-Folien in der Standardvorlage – nur die Inhaltsfolien, ohne Titel- und Schlussfolie
(`ausKorb(…, { rahmen: false })`). Route `POST /api/m/tco/vorstand/tops/:id/folie`, Regeln in
`modules/tco/server/praesentation/folie.ts`.

- **Beschreibung:** Texte der Aufgaben des TOP mit Verantwortlich „Präsentation“, sonst der Protokolltext, sonst nur der Titel.
- **Anweisungen** (je Zeile): `Folie: <Titel>` · `Kennzahlen: KEY, KEY` · `Diagramm: KEY` · `Tabelle: KEY`.
  Übrige Zeilen sind Text der aktuellen Folie bzw. Kommentar neben dem Diagramm; `- `, `* `, `1. ` werden Aufzählungspunkte.
  Unbekannte Schlüssel → Hinweis in der Meldung.
- **Thema „Vereinsportal“** (Titel oder Beschreibung, ohne eigene Anweisungen): Kennzahlen `PORTAL_BENUTZER`,
  `PORTAL_MITGLIEDER`, `PORTAL_QUOTE` (Anteil der Mitglieder mit Zugang), `PORTAL_HALLE` · Diagramm `BENUTZER` mit den
  Zeilen der Beschreibung als Meilensteine · Textfolie mit den Funktionen aus *Mein Bereich* (nur eingeschaltete Apps)
  und der Registrierung (Portal-Adresse aus den Einstellungen).
- **Recht** `tco.vorstand:folie` (setzt `tco.vorstand:display` und `tco.praesentation:display` voraus),
  **Funktionsschalter** `tco.vorstand.folie` („Folie generieren“, Administration → Einstellungen → Funktionen).

Die Kennzahlen `PORTAL_*` stehen auch im Katalog (Bereich *Portal*) für Sammelkorb und eigene Vorlagen.

## Folien in Vorstandssitzungen (Eintragsart „Folie“)

Je Tagesordnungspunkt lassen sich Folien als Einträge anlegen (Pflegemaske mit Layout-Auswahl und Inhalt je Bereich,
Voransicht, Download). Die 10 Layouts und ihre Bereiche stehen in `modules/tco/server/praesentation/layouts.ts`
(Prozentlage im Inhaltsbereich 0,6…12,73″ × 1,55…6,65″, erlaubte Typen). Die Vorlage
`assets/praesentation_folien.pptx` enthält je Layout eine Folie (Folie n = Layout n) mit allen Varianten je Bereich
übereinander – Objektnamen „Z Kachel …“, „Z Diagramm Linie/Saeulen/Kombi {{DIAGRAMM:Z}}“, „Z Tabelle {{TABELLE:Z}}“,
„Z Text“, „Z Bild“; `folien-bau.ts` klont die Folie, entfernt die nicht gewählten Varianten, füllt Texte, Diagramme
(Farben/Strichart je Reihe wie in der Vereinsübersicht, `reihenStil` in `bausteine.ts`) und Tabellen, setzt die
Statusfarbe des Kachelwerts, ersetzt das Bild (eingepasst) und füllt die Notizen. Neue Kennzahlen, Diagramme und
Tabellen kommen über den Katalog (`bausteine.ts`) automatisch in die Auswahl; ein neues Layout braucht einen Eintrag in
`layouts.ts` und eine Folie in `folien-erzeugen.cjs` (gleiche Reihenfolge).

**Kombidiagramme** (Art `KOMBI`, wie ComboChart/FinChart der Vereinsübersicht): Säulen an der linken Achse, Linien an der
rechten. Jede Reihe trägt ihren Typ (`Diagramm.serien[].typ` `'saeulen' | 'linie'`, in der Voransicht immer gesetzt).
Katalog: `MTG_KOMBI` (Eintritte grün, Austritte rot und negativ, Mitglieder blau als Linie) und `FIN_KOMBI` (Einnahmen
grün, Ausgaben orange, Kontostand blau, „inkl. offener Rechnungen“ blau gestrichelt – nur wenn es offene Rechnungen gibt;
nur Monate bis heute). Die Vorlage hat je Diagrammbereich die Variante „Z Diagramm Kombi {{DIAGRAMM:Z}}“ (2 Säulen- +
2 Linienreihen, Linien auf der Sekundärachse); sie bleibt nur bei Art KOMBI. `pptx.ts` füllt Säulenreihen in den
`<c:barChart>`-, Linienreihen in den `<c:lineChart>`-Block (je Block überzählige Reihen weg, fehlende angehängt) und färbt
je Block. Im **Sammelkorb** (Standardvorlage ohne Kombidiagramm) kommt ein KOMBI-Diagramm auf den Säulen-Baustein – alle
Reihen als Säulen; eigene Vorlagen (Option B) mit einem Kombidiagramm werden wie oben gefüllt.

**Festwerte**: Diagramme, die nicht im Katalog stehen (z. B. über „Zur Folie“ aus einer App), stehen als
`FolieBereich.daten` (`FolieDiagrammDaten`: Titel, Art, Kategorien, Reihen mit Werten und optional Typ/Farbe/Strichart,
`stand`, `quelle`) in der Folie – nur bei Typ DIAGRAMM; ein Schlüssel aus dem Katalog hat Vorrang (die Festwerte fallen
dann beim Normalisieren weg). Grenzen: 120 Kategorien, 8 Reihen, Werte nur Zahlen (`folieNormalisieren` und das Schema der
Route). Der Kurztext nennt den Diagrammtitel; mit `stand` heißt der Titel „… (Stand 04.12.2026)“. Fehlende Farben nach
Art (`stilVorgabe` in `praesentation/stil.ts`): Linie Blau/Orange gestrichelt/Grün/Rot, Säulen Blau/Orange/Grün/Rot,
Kombi-Säulen Grün/Orange/Rot/Blau und Kombi-Linien wie Linie; eine Kombi-Reihe ohne Typ ist eine Säule.

### „Zur Folie“ an jedem Diagramm

`web/vorstand/ZurFolie.tsx` (`ZurFolie`, `FolienEcke`): Knopf oben rechts an jeder Grafik (nur mit `tco.vorstand:folie`
und `tco.vorstand:edit`). Dialog: Sitzung (nicht freigegeben, `GET /vorstand/folien/ziele`), TOP, Layout mit
Diagrammbereich, Titel → `POST /vorstand/tops/:id/eintraege` mit einer Folie. Zuordnung zum Katalog (Live-Daten):
Mitglieder je Monat → `MTG_KOMBI`, Mitglieder Jahre → `MTG_JAHRE`, Clubhaus → `CLUBHAUS`, Halle Jahre → `HAL_JAHRE`,
Finanzen (ein Jahr, alle Konten) → `FIN_KOMBI`, Portal-Benutzer (Monate) → `BENUTZER`, Haushalt Soll-Ist Ausgaben →
`HH_SOLLIST`, Geldbestand → `HH_LIQ`. Alle anderen Grafiken (Jugend, Halle Monate/Einzelbuchungen, Clubhaus-Details,
Forecast, Mitglieder-Analyse, Finanzen, Zähler) übergeben ihre Werte als Festwerte (`daten`, Stand = Tag des Anlegens).
Gestapelte Säulen: eine Reihe je Segment (über 8 → „Übrige“). Ausgenommen: Gantt, Prozessplan, Fortschrittsbalken,
Sparklines in Tabellen.

## Schnittstellen (`/api/m/tco/praesentation/…`)

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `katalog` | Kennzahlen, Diagramme, Tabellen zur Auswahl |
| GET/PUT/POST | `korb` | Sammelkorb lesen / ersetzen / einen Eintrag anhängen (doppelte werden nicht erneut angehängt) |
| POST | `korb/erzeugen` | PowerPoint aus dem Korb (`{jahr, titel, untertitel}`) |
| GET/POST/DELETE | `vorlagen[/:id]` | Vorlagen auflisten (inkl. Platzhalter mit Status) / hochladen / löschen |
| GET | `vorlagen/:id/datei` | Originaldatei (`beispiel` = Beispielvorlage) |
| POST | `vorlagen/:id/erzeugen` | PowerPoint aus Vorlage (`{jahr, titel, untertitel, texte}`) |

Dateien gehen als Base64 im JSON (`{name, datei}`). Die PPTX-Verarbeitung (`modules/tco/server/praesentation/pptx.ts`)
kommt ohne zusätzliche Bibliotheken aus: ZIP lesen/schreiben (`server/src/lib/zip.ts`), Platzhalter ersetzen, Diagramm-Caches
und Tabellen füllen, Folien klonen/entfernen.

## Vorlagen neu erzeugen

Standard- und Beispielvorlage werden mit `pptxgenjs` erzeugt (16:9, Arial, TCO-Farben Orange `E2701F`, Dunkelorange
`B9561A`, Anthrazit `1F1F1F`, Grau `6B6B6B`, Hintergrund `F6F4F2`, Logo aus `modules/tco/server/assets`):

```bash
APPLY_THEME=<pfad>/apply_theme.js ASSETS=modules/tco/server/assets \
  node docs/praesentation/standard-erzeugen.cjs modules/tco/server/assets/praesentation_standard.pptx
APPLY_THEME=<pfad>/apply_theme.js ASSETS=modules/tco/server/assets \
  node docs/praesentation/beispiel-erzeugen.cjs modules/tco/server/assets/praesentation_beispiel.pptx
PPTXGENJS=<pfad>/node_modules/pptxgenjs node docs/praesentation/folien-erzeugen.cjs   # → praesentation_folien.pptx
```

`folien-erzeugen.cjs` erzeugt die Vorlage für **Folien in Vorstandssitzungen** (`praesentation_folien.pptx`, ohne
apply_theme): Folie n = Layout L01 … L10 aus `modules/tco/server/praesentation/layouts.ts` (die Layout-Daten stehen als
Kopie im Skript und müssen mit `layouts.ts` übereinstimmen), je Bereich alle erlaubten Typen übereinander mit den
Objektnamen aus dem Vertrag (`Z Kachel …`, `Z Diagramm Linie/Saeulen/Kombi {{DIAGRAMM:Z}}`, `Z Tabelle {{TABELLE:Z}}`, `Z Text`, `Z Bild`).

Die Standardvorlage enthält je Folienart eine Musterfolie (Titel, Kennzahlen, Linie, Säulen, Tabelle, Text, Kapitel,
Ende), die beim Erzeugen geklont wird; die Formnamen (`Kachel n …`, `Kommentar`, `{{DIAGRAMM}}`, `{{TABELLE}}`) dürfen
bei Änderungen nicht umbenannt werden.

## Weitere Ideen

Vergleich mit dem Vorjahr als zweite Datenreihe, Jahresabschluss (EAR) als Tabellenfolie, Ablage der fertigen
Präsentation in Paperless, Versand an den Vorstand, „Zur Präsentation“ auch an Berichten wie Einnahmen & Ausgaben.
