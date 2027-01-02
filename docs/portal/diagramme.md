# Diagramme (gemeinsame Bausteine)

SVG-Diagramme ohne Zusatzbibliothek. Gemeinsame Bausteine im Kern:

| Baustein | Datei | wofür |
|---|---|---|
| Farben, Achse | `web/src/components/diagramm.ts` | `FARBE(n)` aus `--sapChart_OrderedColor_1…11` (hell/dunkel), `GUT`/`SCHLECHT`, `GRID`, `TEXT`, `DUNKEL`, `achse()` für runde Rasterlinien |
| Breite | `web/src/components/useBreite.ts` | misst den Platz (ResizeObserver) – das Diagramm wird **in dieser Breite gezeichnet** |
| Layout | `diagramm.ts` | `zeichenBreite()` (min. 300 px, max. je Diagramm), `beschriftungsSchritt()` (jede n-te Achsenbeschriftung, ohne Überlappung), `legende()` (Legende im Fluss mit Umbruch), `titelZeilen()` (langer Titel auf bis zu drei Zeilen) |
| Zähler | `web/src/components/zaehler/Diagramme.tsx` | gruppierte Säulen je Zähler, Linien je Jahr, Stand-Verlauf, Sparkline (Verein und Vermietung, noch feste Breite); über `huelle` legt der Verein „Zur Folie“ darum |
| Säulen | `web/src/components/Saeulen.tsx` | einfaches Säulendiagramm einer Reihe (Claude-Verbrauch) |

**Regel:** Ein Diagramm misst seinen Platz und zeichnet mit `viewBox = gemessene Breite`. Früher wurde ein 800–1.200 px breites
Bild per `viewBox` auf das Handy verkleinert – die Schrift schrumpfte auf etwa 4 px. Jetzt bleibt sie bei 10–13 px; Legende und
Titel brechen um, die x-Achse beschriftet nur jede n-te Stelle, Werte über Säulen erscheinen nur, wenn sie hineinpassen.
Unter 300 px rollt der Rahmen seitlich.

**Umgestellt (Dezember 2026):** Vereinsübersicht (`modules/tco/web/dashboard/Chart.tsx`: Linie, Säulen, Kombi, gestapelte Säulen,
Finanzen) und `Saeulen.tsx`. Die Reihenfarben der Folien (`REIHEN_FARBEN` in `folien/ZurFolie.tsx`) kommen aus `DIAGRAMM_ERSATZ`.

**Noch eigene Umsetzungen** (ziehen nach, wenn die App ohnehin angefasst wird): `tco/web/clubhaus/Diagramme.tsx`,
`finanz/Diagramme.tsx`, `analyse/Diagramme.tsx`, `haushalt/Diagramm.tsx`, `forecast/Diagramm.tsx`,
`folien/FolienDiagramm.tsx` (Voransicht einer Folie, feste Größe – bleibt so).
