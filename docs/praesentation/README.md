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
| `{{liq.geld}}`, `{{liq.forderung}}`, `{{liq.rechnungen}}`, `{{liq.kredit}}`, `{{liq.summe}}`, `{{liq.monat}}` | Liquidität (Geldkonten, Forderungen Clubhaus, fällige Rechnungen, Kredite, Summe, Stichmonat) |
| `{{liq.rechnungen_spaeter}}`, `{{liq.summe_ausblick}}` | gestellte, noch nicht fällige Rechnungen; Liquidität einschließlich dieser Rechnungen |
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
| `CLUBHAUS` | Clubhaus je Monat: Verkaufswert der Einkäufe, Rohertrag, Einzahlungen |
| `HAL_JAHRE` | Hallenbuchungen der letzten fünf Jahre (Stunden) |
| `BENUTZER` | registrierte Portal-Benutzer (24 Monate) |

| Tabellen-KEY | Inhalt |
|---|---|
| `HAL_ABR` | offene Hallenstunden |
| `CLUB_OP` | offene Posten Clubhaus |
| `CLUB_UMSATZ` | Clubhausumsatz je Monat |
| `MTG_JUBILAEUM` | Beitragsstufenwechsel (Jugendliche → Erwachsene) |
| `FIN_GELDKARTE` | Karte „Kontostände Geldkonten“ aus „Einnahmen und Ausgaben“ (siehe unten) |
| `FIN_TOP5`, `FIN_TOP5_EIN`, `FIN_TOP5_AUS` | Top 5 Einnahmen- und Ausgabenkonten mit Vorjahr und Veränderung (beide Blöcke bzw. einzeln) |

Die Liste der verfügbaren Kennzahlen/Diagramme/Tabellen liefert `GET /api/m/tco/praesentation/katalog?jahr=`.

## Einnahmen und Ausgaben (Bereich „Einnahmen und Ausgaben“)

Die Werte der App **Einnahmen und Ausgaben** (`/tco/finanz`) stehen im Katalog unter eigenen Schlüsseln – berechnet mit
derselben Server-Logik wie die App (`uebersicht()` in `modules/tco/server/finanz/logik.ts`), Jahr = Jahr der Folie bzw. der
Präsentation. Code `modules/tco/server/finanz/praesentation.ts` (Katalog, Rechte), Regeln ohne Datenbank in
`modules/tco/server/finanz/folien-logik.ts` (auch von der App genutzt).

| Kennzahl | Titel · Untertitel · Fußzeile (Status) |
|---|---|
| `FIN_EINNAHMEN` | Einnahmen · Geschäftsjahr JJJJ · Konten 8001 – 8999 (grün), Veränderung zum Vorjahr |
| `FIN_AUSGABEN` | Ausgaben · Geschäftsjahr JJJJ · Konten 2001 – 7999 (orange), Veränderung zum Vorjahr |
| `FIN_GEWINN_JAHR` | Gewinn · Einnahmen − Ausgaben JJJJ · Buchungen bis … (grün, negativ rot), Veränderung zum Vorjahr |
| `FIN_GELDBESTAND` | Geldbestand · Summe Geldkonten · Veränderung … |
| `FIN_GELD_AB` | Anfangsbestand der Geldkonten zum 01.01. |
| `FIN_GELD_DELTA` | Veränderung Geldbestand (Anfangsbestand → Kontostand), Fußzeile Gewinn und Differenz |
| `FIN_LIQUIDITAET` | Liquidität · Stand MM/JJJJ (grün, negativ rot) |
| `FIN_OFFEN` | Offene Rechnungen · Anzahl und Stand · Halle · Verzehr · Beitragsläufe |
| `FIN_FORDERUNG` | Forderungen Clubhaus (Stand MM/JJJJ) |
| `FIN_KREDIT` | Kredite (Darlehen), Saldo der Kreditkonten (negativ rot) |

`FIN_GEWINN` und `FIN_SALDO` (Bereich *Finanzen*, Vereinsübersicht) bleiben unverändert – sie rechnen nach den Regeln der
Vereinsübersicht; die neuen Schlüssel zeigen genau die Kacheln der App. Der Vorjahresvergleich („(+1.234,56 € zu 2025)“)
entfällt, wenn das Vorjahr keine Buchungen hat.

Tabellen: `FIN_GELDKARTE` – die Karte „Kontostände Geldkonten“ der App: Kopfstatus „Buchungen bis …“, alle Geldkonten mit
Endbestand (negativ rot), Trennlinie, **Gesamt**; + Forderungen Clubhaus (Stand), + Offene Rechnungen (Anzahl) mit kleiner
grauer Zeile Halle · Verzehr · Beitragsläufe (blau), + Kredite; Trennlinie, **Liquidität MM/JJJJ** (Betrag grün/rot); klein
grau „Anfangsbestand JJJJ: …“. Ohne Kopfzeile, randlos, Beträge rechtsbündig – in PowerPoint sieht sie aus wie die Karte.
`FIN_TOP5` – je fünf Einnahmen- und Ausgabenkonten nach Betrag (Zwischenzeilen „Einnahmen“/„Ausgaben“ fett): Konto,
Bezeichnung, Jahr, Vorjahr, Veränderung €, Veränderung % (Vorzeichen; Einnahmen mehr = grün, Ausgaben mehr = rot; Vorjahr 0 =
„neu“); `FIN_TOP5_EIN`/`FIN_TOP5_AUS` je ein Block. Dieselbe Tabelle zeigt die App als Abschnitt **Top 5 Konten**.
Geeignete Layouts: L08 Tabelle, L05, L07, L19, L20, L23 (Bereiche mit Typ Tabelle).

**Rechte:** nur mit dem Leserecht der App (`tco.finanz:display`) des Betrachters (Anfragekontext `aktuelleAnfrage()`). Ohne
Recht stehen die Schlüssel nicht im Katalog; vorhandene Folien zeigen „–“ bzw. „Keine Berechtigung für „Einnahmen und
Ausgaben““ statt der Werte. **Funktionsschalter** `tco.finanz.praesentation` („Einnahmen und Ausgaben in Präsentationen und
Folien“, App *Einnahmen und Ausgaben*): abgeschaltet keine Schlüssel und keine Knöpfe „Zur Folie“/„Zur Präsentation“ in der App.

**In der App:** „Zur Folie“ an den vier Kacheln (Kennzahl) und an der Karte „Kontostände Geldkonten“, „Zur Präsentation“ im
Kopf der Seite (Sammelkorb, Bereich „Einnahmen und Ausgaben“). Im Kopf von „Top 5 Konten“: **Einnahmen kommentieren** /
**Ausgaben kommentieren** (Layout L26: Kennzahlen `FIN_TOP_E1` … `FIN_TOP_E5` bzw. `FIN_TOP_A1` … `FIN_TOP_A5` untereinander,
je ein Kommentar daneben) und **Tabelle zur Folie** (`FIN_TOP5`, Vorgabe L05 mit Kommentar rechts).

**Top-Konten als Kennzahlen** (`topKacheln` in `finanz/folien-logik.ts`): je Platz das Konto (Titel „Konto Bezeichnung“,
Untertitel „Platz n Einnahmen 2026“), Betrag des Jahres, Veränderung „+5,0 % · +2.412,50 €“, Fußzeile
„Vorjahr 2025: 48.250,00 €“; Farbe wie die Tabelle (Einnahmen mehr bzw. Ausgaben weniger = grün). Fehlt ein Platz: „–“. Die Kennzahl
hängt am Platz, nicht am Konto – im nächsten Jahr steht dort das dann größte Konto.

## Zeilenstile in Tabellen

`Tabelle` (`pptx.ts`) trägt optional die `TabellenForm` aus `praesentation/tabelle-stil.ts` (ohne Datenbank, auch von der
Voransicht genutzt). `tabelleFuellen` setzt sie in PowerPoint um, `FolieVoransicht.tsx` in der Voransicht; der Sammelkorb und
eigene Vorlagen nutzen dieselbe Funktion.

| Angabe | Wirkung |
|---|---|
| `stile[i]` | Stil der Datenzeile i: `fett`, `farbe` (RRGGBB), `klein` (≈ 80 %), `grau`, `linieOben` (Trennlinie), `einzug`, `spannen` (erste Zelle über alle Spalten: `gridSpan`/`hMerge`), `zellen[j]` (je Zelle, überschreibt die Zeile) |
| `ohneKopf` | keine Kopfzeile (`kopf` bestimmt nur die Spaltenzahl) |
| `karte` | randlose Zeilen (Linien der Vorlage entfernt, keine Füllung), etwas niedrigere Zeilen |
| `rechts` | rechtsbündige Spalten (sonst Ausrichtung der Vorlage) |
| `breiten` | Anteile der Spaltenbreiten (z. B. `[68, 32]`) |
| `maxZeilen` | statt 14 Zeilen höchstens so viele (darüber „… und n weitere“) |

Tabellen ohne diese Angaben sehen aus wie bisher.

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
Voransicht, Download). Die 26 Layouts und ihre Bereiche stehen in `modules/tco/server/praesentation/layouts.ts`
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
grün, Ausgaben orange, Kontostand blau, „inkl. fälliger Rechnungen“ blau gestrichelt – nur wenn es fällige Rechnungen gibt;
nur Monate bis heute). Die Vorlage hat je Diagrammbereich die Variante „Z Diagramm Kombi {{DIAGRAMM:Z}}“ (2 Säulen- +
2 Linienreihen, Linien auf der Sekundärachse); sie bleibt nur bei Art KOMBI. `pptx.ts` füllt Säulenreihen in den
`<c:barChart>`-, Linienreihen in den `<c:lineChart>`-Block (je Block überzählige Reihen weg, fehlende angehängt) und färbt
je Block. Im **Sammelkorb** (Standardvorlage ohne Kombidiagramm) kommt ein KOMBI-Diagramm auf den Säulen-Baustein – alle
Reihen als Säulen; eigene Vorlagen (Option B) mit einem Kombidiagramm werden wie oben gefüllt.

**Eigene Diagramme** (`ED_<id>`, Diagramm-Baukasten, [docs/baukasten/README.md](../baukasten/README.md)): Reihen mit Achse L/R,
gestapelte Säulen, Datenbeschriftungen, Vorjahr und Ziellinie – `Diagramm.aufbau`; `pptx.ts` (`aufbauFuellen`) baut dafür die
Zeichenfläche der Vorlage neu auf (Säulenblock, Linienblöcke links/rechts, Sekundärachse bei Bedarf aus den Hauptachsen).

**Festwerte**: Diagramme, die nicht im Katalog stehen (z. B. über „Zur Folie“ aus einer App), stehen als
`FolieBereich.daten` (`FolieDiagrammDaten`: Titel, Art, Kategorien, Reihen mit Werten und optional Typ/Farbe/Strichart,
`stand`, `quelle`) in der Folie – nur bei Typ DIAGRAMM; ein Schlüssel aus dem Katalog hat Vorrang (die Festwerte fallen
dann beim Normalisieren weg). Grenzen: 120 Kategorien, 8 Reihen, Werte nur Zahlen (`folieNormalisieren` und das Schema der
Route). Der Kurztext nennt den Diagrammtitel; mit `stand` heißt der Titel „… (Stand 04.12.2026)“. Fehlende Farben nach
Art (`stilVorgabe` in `praesentation/stil.ts`): Linie Blau/Orange gestrichelt/Grün/Rot, Säulen Blau/Orange/Grün/Rot,
Kombi-Säulen Grün/Orange/Rot/Blau und Kombi-Linien wie Linie; eine Kombi-Reihe ohne Typ ist eine Säule.
**Gestapelte Festwerte** (`FolieDiagrammDaten.gestapelt`): Säulen übereinander statt nebeneinander – wirksam bei Säulen
und Kombi ab zwei Säulenreihen. `festwerteAufloesen` baut dann einen Aufbau wie der Diagramm-Baukasten (alle Reihen linke
Achse; PowerPoint `grouping="stacked"`, `overlap=100`), die Voransicht stapelt ebenso. „Zur Folie“ aus gestapelten Balken
der Vereinsübersicht (Hallenbuchungen, Jugendtraining mit einem Jahr) setzt es von selbst; in der Pflegemaske schaltet
**Säulen gestapelt** am Festwerte-Diagramm um (auch für bestehende Folien).

### Layouts L01–L26

| Code | Name | Bereiche (Typen) |
|---|---|---|
| L01 | Text | A Text |
| L02 | Kapitel (dunkel) | A Text |
| L03 | 4 Kennzahlen + Text | A–D Kennzahl, E Text |
| L04 | Diagramm groß | A Diagramm/Tabelle |
| L05 | Diagramm + Kommentar | A Diagramm/Tabelle, B Text |
| L06 | 3 Kennzahlen + Diagramm | A–C Kennzahl, D Diagramm/Tabelle |
| L07 | Zwei Spalten | A, B frei (Diagramm, Tabelle, Text, Kennzahl, Bild) |
| L08 | Tabelle | A Tabelle |
| L09 | 2 Kennzahlen + Diagramm | A, B Kennzahl, C Diagramm/Tabelle |
| L10 | Bild + Text | A Bild, B Text |
| L11 | Titel (dunkel) | Titel leer = Sitzungstitel, Kopf = Sitzungsnummer; A Text – leer = „Wochentag, Datum · Uhrzeit · Ort“ der Sitzung (bei verknüpfter Veranstaltung von dort) |
| L12 | Tagesordnung | A Tagesordnung (alle TOPs der Sitzung, der TOP der Folie fett/orange, Schriftgröße nach Anzahl) |
| L13 | Große Zahl | A Große Zahl, B Text |
| L14 | Zahl + Trend | A Große Zahl/Kennzahl, B Diagramm |
| L15 | Vorjahresvergleich | A, B Diagramm/Kennzahl/Tabelle – A standardmäßig Vorjahr (`versatz` −1) |
| L16 | Zeitstrahl | A Zeitstrahl (bis 6 Meilensteine) |
| L17 | Personen | A Personen (bis 24, in bis zu 3 Spalten) |
| L18 | Beschluss | A Beschluss, B Text/Tabelle |
| L19 | Drei Spalten | A, B, C frei (Kennzahl, Große Zahl, Diagramm, Tabelle, Text, Bild) |
| L20 | Vier Quadranten | A–D frei wie L19 (2 × 2) |
| L21 | Bildergalerie | A–D Bild |
| L22 | Aufgaben | A Aufgaben |
| L23 | Tabelle + Kennzahlen | A Tabelle, B, C Kennzahl |
| L24 | Schluss (dunkel) | A Text – leer = „Vielen Dank für die Aufmerksamkeit!“, B Bild (z. B. QR-Code als Anlage) |
| L25 | Deckblatt (Vereinsorange) | Titel leer = Sitzungstitel; A Text – leer = Art der Sitzung in Großbuchstaben, B Text – leer = „Fr., 19. März 2027 · 19:30 Uhr · Ort“, C Text – leer = „Berichtszeitraum 01.01.–31.12.<Vorjahr>“ (nur GV) · „Versammlungsleitung: …“ |
| L26 | 5 Kennzahlen + Kommentare | A–E Kennzahl untereinander, halbe Breite (flache Kachel: Titel, Untertitel, Fußzeile z. B. „Vorjahr 2025: …“ links, Wert mit Einheit und Veränderung rechts; Voransicht `FlacheKachel`), F–J Text je daneben (A↔F … E↔J) – z. B. Top-Konten Platz 1–5 mit Kommentar je Konto |

### Eigene Aufteilung (#655)

Neben L01–L26 kann eine Folie ihre Bereiche **frei aufteilen** – Anzahl, Lage, Größe und Inhalt je Bereich. In der
Pflegemaske unter *Layout* die Kachel **Eigene Aufteilung** wählen: Sie startet mit der Aufteilung des gerade gewählten
Layouts (Inhalte bleiben erhalten). Darunter erscheint der Abschnitt **Aufteilung** mit einem Raster von 12 × 6 Feldern
(`AufteilungEditor.tsx`):

- auf freier Fläche **ziehen** legt einen Bereich an (bis 12, Buchstaben A … L), einen Bereich ziehen verschiebt ihn, die
  **Ecke unten rechts** ändert die Größe; Überlappungen werden nicht übernommen (rot gestrichelt).
- Tastatur: Bereich mit Tab wählen, **Pfeiltasten** verschieben, **Umschalt + Pfeiltasten** ändern die Größe, **Entf** entfernt.
- **Schnellstart**: Zeilen mit je n Spalten („3 oben, 1 unten“, „2 × 2“, „3 × 3“ …) oder „wie L06 …“ (Aufteilung eines festen Layouts).
- Jeder Bereich kann jeden Typ tragen (`EIGEN_TYPEN`: Text, Kennzahl, Große Zahl, Diagramm, Tabelle, Bild, Tagesordnung,
  Aufgaben, Beschluss, Personen, Zeitstrahl); Inhalt wie bei den festen Layouts in der Liste *Bereiche*.
- **Als Layout sichern** (Name): Aufteilung mit den gewählten Typen als *eigenes Layout* sichern – es steht danach für alle
  Folien neben L01–L26 in der Auswahl (gleicher Name = aktualisieren, *Layout löschen*). Recht: `tco.vorstand:edit` und
  `tco.vorstand:folie`.

Daten: Layout-Code `FREI`, die Aufteilung steht **in der Folie selbst** (`FolieDaten.eigen = { name, bereiche: [{ z, x, y, w, h,
vorgabe }] }`, Lage in Prozent wie `LAYOUTS`). Eine Folie bleibt deshalb unverändert, wenn das gesicherte Layout später
geändert oder gelöscht wird; „Folien aus Vorjahr“ übernimmt sie mit. Gesicherte Layouts: Tabelle `tco.vs_folien_layouts`
(Migration 181, Änderungsbelege `VS_FOLIEN_LAYOUT`), Routen `GET/POST /vorstand/folien/layouts`, `DELETE …/layouts/:id`; der
Katalog (`GET /vorstand/folien/katalog`) liefert sie als `eigene` mit. Regeln ohne Datenbank in `layouts.ts`
(`eigeneNormalisieren`: Buchstaben A–L, 0–100 %, Mindestgröße 8 % × 10 %, höchstens 12 Bereiche; `rasterZuProzent` /
`prozentZuRaster`: Raster mit 2 % bzw. 4 % Abstand an inneren Kanten; `aufteilungAusZeilen`, `aufteilungAusLayout`).

**PowerPoint:** Die Vorlage braucht keine eigene Folie. `folien-bau.ts` (`eigeneFolie`) nimmt Kopf, Titel, Fuß und Logo von
L01 und holt je gefülltem Bereich die Formen seines Typs aus dem **passenden Baustein** der Vorlage (`bausteinFuer`: Bereich
eines festen Layouts mit diesem Typ und der ähnlichsten Breite und Höhe, ohne dunkle Folien und Deckblatt).
`formenUebernehmen` (`pptx.ts`) rechnet Lage und Größe um (Tabellen mit Spaltenbreiten und Zeilenhöhen), verkleinert Schriften
mit (höchstens auf 60 %), benennt Formen und Platzhalter auf den Buchstaben des Bereichs um und legt die Beziehungen
(Diagramme, Bilder) in der Zielfolie neu an. Danach füllt `folieEinsetzen` die Folie wie jede andere. Leere Bereiche bleiben frei.

**Bereichstypen** (`BEREICH_TYPEN`) und Angaben in `FolieBereich`:

| Typ | Inhalt | Angaben |
|---|---|---|
| `KENNZAHL` | Kachel aus dem Katalog | `schluessel`, `versatz` |
| `ZAHL` | Große Zahl: Kennzahl aus dem Katalog riesig mit Titel, Einheit, Veränderung | `schluessel`, `versatz` |
| `DIAGRAMM` | Katalog-Diagramm oder Festwerte | `schluessel` bzw. `daten`, `versatz` |
| `TABELLE` | Katalog-Tabelle | `schluessel`, `versatz` |
| `TEXT` / `BILD` | Text bzw. Bild aus den Anlagen | `text` / `anlage_id` |
| `AGENDA` | Tagesordnung der Sitzung (automatisch) | – |
| `AUFGABEN` | offene Aufgaben als Tabelle Aufgabe · Verantwortlich · Fällig | `quelle` `TOP` (Vorgabe) oder `SITZUNG` (mit „TOP n:“) |
| `BESCHLUSS` | ein Beschluss des TOP: Nummer, Text, Ja/Nein/Enthaltung, Ergebnis (grün/rot) | `eintrag_id` (nur Beschlüsse dieses TOP) |
| `PERSONEN` | Name und Zusatz je Person | `quelle` `JUBILARE` (Vereinsjubiläen seit der letzten GV bis zum Sitzungstag, `jubilareSeitGv` in `vorstand/gv.ts`), `VORSTAND` (Vorstandsgruppe mit Rolle) oder `TEXT` (Zeilen „Name – Zusatz“) |
| `ZEITSTRAHL` | bis 6 Meilensteine, gleichmäßig verteilt | `quelle` `KALENDER` (Termine des Vereinskalenders ab dem Sitzungstag für 6 Monate, ohne Training, Mannschaftsspiele, Abgesagtes und die Sitzung selbst) oder `TEXT` (Zeilen „TT.MM.JJJJ Text“) |

`versatz` −1 zeigt die Zahlen des Vorjahres (Jahr der Folie − 1). Zeigt ein Bereich der Folie das Vorjahr, tragen alle
Katalog-Inhalte der Folie ihr Jahr im Titel („Mitglieder gesamt · 2092“). Gespeichert wird `versatz` nur, wenn er −1 ist
oder vom Layout abweicht; `eintrag_id` und `quelle` nur bei den Typen, die sie nutzen – gespeicherte Folien L01–L10
bleiben unverändert. Automatische Inhalte (Tagesordnung, Aufgaben, Jubilare, Vorstand, Kalender, Termin/Dank bei
L11/L24) gelten als gefüllt (`leereBereiche`). „Folien aus Vorjahr“ übernimmt Folien ohne Beschluss-Auswahl (der Beschluss
gehört zum alten TOP). Objektnamen der neuen Typen in der Vorlage: „Z Zahl Rahmen/Akzent/Titel/Untertitel/Wert/Einheit/Delta/Fuss“,
„Z Agenda“ (+ „Z Agenda Linie“), „Z Aufgaben Titel“, „Z Aufgaben {{TABELLE:Z}}“ (Spaltenbreiten der Vorlage bleiben),
„Z Beschluss Rahmen/Akzent/Nr/Text/Ja/Nein/Enthaltung/Ergebnis“, „Z Personen Titel“, „Z Personen 1/2/3“, „Z Zeit Linie“,
„Z Zeit i Punkt/Datum/Text“ (i = 1 … 6; unbenutzte entfernt, übrige verschoben).

### Bild direkt in der Folie hochladen, Ablage in Immich

Jeder Bereich vom Typ **Bild** hat in der Pflegemaske die Schaltfläche **„Bild hochladen“** (PNG, JPEG, GIF). Am Handy
bietet der Dateidialog die Kamera an – ein Foto landet ohne Umweg in der Folie. Das Bild wird Anlage des
Tagesordnungspunkts (`tco.vs_anlagen`, `art = 'BILD'`), ist sofort im Bereich ausgewählt und steht auch anderen Folien
des Punkts zur Wahl.

- **Ablage:** Folienbilder gehen **nicht nach Paperless** (kein Archivdokument). Ist die Schnittstelle **Immich**
  eingerichtet (Administration → Schnittstellen → Reiter „Immich“: Adresse, API-Schlüssel, Album – Vorgabe
  „Vereinsportal“), legt der Ablagelauf der Vorstands-Anlagen das Bild dort ab, ordnet es dem Album zu und das Portal
  behält nur die Kennung (`immich_id`, `inhalt` wird geleert). Ohne Immich bleibt das Bild im Portal; sobald Immich
  eingerichtet ist, ziehen vorhandene Folienbilder beim nächsten Lauf um.
- **Abruf:** Voransicht, PowerPoint und „Öffnen“ holen das Original aus Immich (`anlageInhalt`).
- **Störung:** Ist Immich nicht erreichbar, bleibt das Bild im Portal, der Fehler steht an der Anlage und als Hinweis im
  Arbeitsvorrat (Schnittstelle `tco.immich`); der nächste Lauf holt es nach. Dasselbe Bild wird in Immich nur einmal
  gespeichert (Prüfsumme).
- **API-Schlüssel in Immich:** Rechte `asset.upload`, `asset.download` (bzw. `asset.read`), `album.read`, `album.create`,
  `albumAsset.create`, `user.read` genügen. Der Verbindungstest meldet den angemeldeten Benutzer und legt das Album an.
- **Löschen** einer Anlage im Portal löst nur die Verknüpfung; das Bild bleibt in Immich.
- Code: `server/src/lib/immich.ts` (Client, wiederverwendbar), `modules/tco/server/immich.ts` (Verbindung),
  `vorstand/anlagen-ablage.ts` (`bilderNachImmich`), Migration `187_vs_anlagen_immich.sql`,
  Test `server/test/tco_vorstand_anlagen_immich.test.ts` (Immich-Attrappe).

### Vorhandenes Foto aus Immich wählen

Neben „Bild hochladen“ steht im Bild-Bereich **„Aus Immich wählen“** (nur wenn die Schnittstelle Immich eingerichtet ist):
Album wählen (oder „Neueste Fotos“), Miniaturen ansehen, nach Dateiname oder Datum filtern, Foto übernehmen.

- **Nur Verknüpfung:** Das Foto bleibt in Immich, nichts wird kopiert oder erneut hochgeladen. Die Anlage trägt
  `immich_id = 'vorschau:<Kennung>'` (`IMMICH_VORSCHAU`). Voransicht, PowerPoint und „Öffnen“ holen dann die **verkleinerte
  Fassung** von Immich (JPEG, ohne Orts- und Kameradaten) – so passen auch Handyfotos (HEIC) in die Folie und die Datei
  bleibt klein. Vom Portal hochgeladene Bilder (ohne Vorsatz) kommen weiter als Original.
- **Grenzen:** je Album die neuesten 200 Fotos, keine Videos. Liefert Immich die Vorschau nicht als JPEG (Einstellung
  „Vorschauformat“ auf WebP), lehnt das Portal das Foto mit einem Hinweis auf diese Einstellung ab.
- **Rechte des API-Schlüssels zusätzlich:** `asset.read` (Suche) und `asset.view` (Miniaturen, Vorschau).
- **Wiederverwendung:** Derselbe Dialog (`modules/tco/web/immich/ImmichAuswahl.tsx`, Routen `/immich/alben`,
  `/immich/bilder`, `/immich/bilder/:id/miniatur` in `immich-routes.ts`) steht auch in „Veröffentlichen“ unter
  „Aus Immich“ („Aus den Alben wählen“, der Link auf ein Foto geht weiterhin). Zugriff mit `tco.vorstand:folie` oder
  `tco.veroeffentlichen:edit`; der Browser spricht nie selbst mit Immich.
- Immich-Schnittstelle geprüft gegen die veröffentlichte API-Beschreibung (Stand 13.12.2026): Die Album-Antwort enthält
  keine Fotos mehr, deshalb läuft die Liste über `POST /api/search/metadata`.

### Eigene Layouts in „Zur Folie“ und im Sammelkorb (#655, Stufe 2)

- **„Zur Folie“** (Knopf an Diagrammen, Kennzahlen, Tabellen): Unter den festen Layouts stehen die gesicherten eigenen
  Layouts, die einen Bereich der passenden Art haben (`eigenePassend`). Es zählt der Typ, der beim Sichern je Bereich
  gewählt war (`eigenesLayoutFest`): Das Diagramm landet im Diagrammbereich, der Kommentar im freien Textbereich, sonst
  in den Notizen. Die Folie bekommt wie in der Pflegemaske eine Kopie der Aufteilung.
- **Sammelkorb** (App „Präsentationen“): Auswahl „Aufteilung der Folien“ – *Standard* (ein Inhalt je Folie,
  Standardvorlage) oder ein eigenes Layout. Mit eigenem Layout (`praesentation/korb-eigen.ts`, Folienvorlage der
  Vorstandssitzungen):
  - Die Einträge füllen der Reihe nach die Bereiche ihrer Art (Kennzahl → Kennzahl/Große Zahl, Diagramm, Tabelle,
    Textfolie → Text). Ist kein passender Bereich mehr frei oder hat ein Eintrag einen eigenen Folientitel, beginnt
    eine neue Folie.
  - Kommentare stehen im ersten freien Textbereich, sonst in den Notizen.
  - Hat das Layout gar keinen Bereich dieser Art, bekommt der Eintrag eine eigene Folie (L13, L04/L05, L08, L01);
    Kapitel = L02. Titelfolie (L11) und Schluss (L24) kommen automatisch dazu.
  - Routen: `GET /praesentation/korb/layouts`, `POST /praesentation/korb/erzeugen` mit `layout_id`.
- Tests: `tco_praesentation.test.ts` (Sammelkorb mit eigenem Layout), `tco_folien_eigen.test.ts`.

### Deckblatt (L25) beim Export der Sitzung

Regeln in `modules/tco/server/praesentation/deckblatt.ts` (ohne Datenbank). Aussehen (16:9): ganze Folie TCO-Orange
`E2701F`, oben links das weiße Vereinslogo, oben rechts zwei angeschnittene weiße Kreisringe (Linie 25 % bzw. 18 % Deckkraft),
unten links in Weiß:

- **A** Kopfzeile in Großbuchstaben, gesperrt (14 pt fett) – leer = Art der Sitzung: „ORDENTLICHE MITGLIEDERVERSAMMLUNG“ (GV),
  „AUSSERORDENTLICHE MITGLIEDERVERSAMMLUNG“, „VORSTANDSSITZUNG“, „ERWEITERTE VORSTANDSSITZUNG“; die Vorlage setzt
  `cap="all"`, auch eigener Text erscheint in Großbuchstaben.
- **Titel** 54 pt fett (Arial wie die übrigen Titel) – leer = Sitzungstitel.
- **B** „Fr., 19. März 2027 · 19:30 Uhr · Clubhaus TC Oberthal“ (getrennt durch Geviertleerzeichen; Datum, Uhrzeit, Ort wie bei
  L11 aus der Sitzung bzw. der verknüpften Veranstaltung).
- **C** klein: „Berichtszeitraum 01.01.–31.12.<Sitzungsjahr − 1>“ (nur ordentliche GV) · „Versammlungsleitung: <Leitung>“
  (Feld *Leitung* der Sitzung, „Nachname, Vorname“ wird umgedreht; bei Vorstandssitzungen „Sitzungsleitung“). Ohne beides
  bleibt C leer und wird entfernt (kein Hinweis).

Download **Alle Folien der Sitzung** (`POST /api/m/tco/vorstand/sitzungen/:id/folien/pptx`): Das Deckblatt kommt automatisch an
den Anfang, wenn die erste Folie nicht schon L11 oder L25 ist. Abschalten mit `{"deckblatt": false}` im Body oder
`?deckblatt=false`. Hat die Sitzung keine Folien, entsteht nur das Deckblatt (mit `deckblatt: false` wie bisher der Fehler
„Diese Sitzung hat keine Folien.“). In der Sitzung öffnet **Alle Folien (n)** eine kleine Auswahl „mit Deckblatt“ (vorausgewählt).
Je TOP und je Folie gibt es kein Deckblatt. L25 lässt sich auch als normale Folie im TOP anlegen.

### „Zur Folie“ an jedem Diagramm

`web/folien/ZurFolie.tsx` (`ZurFolie`, `FolienEcke`): Knopf oben rechts an jeder Grafik (nur mit `tco.vorstand:folie`
und `tco.vorstand:edit`). Dialog: Sitzung (nicht freigegeben, `GET /vorstand/folien/ziele`), TOP, Layout mit
Diagrammbereich (L04, L05, L06, L07, L09, L14, L15, L19, L20; bei L15 kommt ein Katalog-Diagramm links als Vorjahr und
rechts aktuell, Festwerte nur rechts), Titel → `POST /vorstand/tops/:id/eintraege` mit einer Folie. Zuordnung zum Katalog (Live-Daten):
Mitglieder je Monat → `MTG_KOMBI`, Mitglieder Jahre → `MTG_JAHRE`, Clubhaus → `CLUBHAUS`, Halle Jahre → `HAL_JAHRE`,
Finanzen (ein Jahr, alle Konten) → `FIN_KOMBI`, Portal-Benutzer (Monate) → `BENUTZER`, Haushalt Soll-Ist Ausgaben →
`HH_SOLLIST`, Geldbestand → `HH_LIQ`. Alle anderen Grafiken (Jugend, Halle Monate/Einzelbuchungen, Clubhaus-Details,
Forecast, Mitglieder-Analyse, Finanzen, Zähler) übergeben ihre Werte als Festwerte (`daten`, Stand = Tag des Anlegens).
Gestapelte Säulen: eine Reihe je Segment (über 8 → „Übrige“). Ausgenommen: Gantt, Prozessplan, Fortschrittsbalken,
Sparklines in Tabellen.

**Kennzahlen und Tabellen:** `ZurFolie`/`FolienEcke` mit `typ` `KENNZAHL` bzw. `TABELLE` (immer mit Katalog-Schlüssel) –
Layouts Kennzahl L13 (als Große Zahl), L03, L06, L09; Tabelle L08, L05, L07, L23; der Inhalt kommt in den ersten passenden
Bereich. Genutzt in „Einnahmen und Ausgaben“ (Kacheln `FIN_EINNAHMEN`, `FIN_AUSGABEN`, `FIN_GEWINN_JAHR`, `FIN_GELDBESTAND`,
Karte `FIN_GELDKARTE`, Tabelle `FIN_TOP5`). `FolienEcke fuellen` lässt die Karte die Höhe der Rasterzelle füllen.

**Kommentar:** Der Dialog hat ein Feld *Kommentar (optional)*; er kommt in den ersten freien Textbereich des Layouts
(`kommentarBereiche`/`mitKommentar` in `praesentation/layouts.ts`), ohne Textbereich in die Notizen der Folie (Hinweis mit
Knopf auf ein Layout mit Text). `layout` gibt ein vorgewähltes Layout mit (Top-5-Tabelle: L05). **Mehrere Kennzahlen mit je
einem Kommentar:** `kennzahlen: [{ schluessel, text }]` (Layout L26) – Kennzahl i in Bereich A … E, Kommentar i daneben in
F … J; leere Kommentare lassen ihren Bereich leer, damit die Zuordnung bleibt.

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
apply_theme): Folie n = Layout L01 … L26 aus `modules/tco/server/praesentation/layouts.ts` (die Layout-Daten stehen als
Kopie im Skript und müssen mit `layouts.ts` übereinstimmen), je Bereich alle erlaubten Typen übereinander mit den
Objektnamen aus dem Vertrag (`Z Kachel …`, `Z Diagramm Linie/Saeulen/Kombi {{DIAGRAMM:Z}}`, `Z Tabelle {{TABELLE:Z}}`, `Z Text`, `Z Bild`,
`Z Zahl …`, `Z Agenda`, `Z Aufgaben …`, `Z Beschluss …`, `Z Personen …`, `Z Zeit …`). Das Deckblatt (L25) hat eigene Objekte:
`Logo`, `Ring 1`, `Ring 2`, `A Text`, `Titel`, `B Text`, `C Text` (ohne Kopf- und Fußzeile); das Skript setzt dort `cap="all"`
für A und `<a:noFill/>` für die Ringe nach.

Die Standardvorlage enthält je Folienart eine Musterfolie (Titel, Kennzahlen, Linie, Säulen, Tabelle, Text, Kapitel,
Ende), die beim Erzeugen geklont wird; die Formnamen (`Kachel n …`, `Kommentar`, `{{DIAGRAMM}}`, `{{TABELLE}}`) dürfen
bei Änderungen nicht umbenannt werden.

## Weitere Ideen

Vergleich mit dem Vorjahr als zweite Datenreihe, Jahresabschluss (EAR) als Tabellenfolie, Ablage der fertigen
Präsentation in Paperless, Versand an den Vorstand.
