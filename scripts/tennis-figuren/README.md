# Figuren des Tennissimulators

Die Spielfiguren der Club-Tour (`modules/tco/web/tennis`) kommen aus Modelldateien unter `web/public/tennis/figuren/`.
Dieser Ordner enthält alles, um sie neu zu erzeugen. Das läuft **von Hand**, nicht in der CI; ins Repo kommen nur die
erzeugten Dateien. Das Portal lädt alles von sich selbst (kein CDN, kein Dekoder im Browser).

## Quelle und Lizenzen

- Werkzeug: [`ara3d`](https://www.npmjs.com/package/ara3d) 0.34.0 (MIT). Es wird nur hier zum Erzeugen aufgerufen und ist
  keine Abhängigkeit des Portals.
- Figurendaten (Körper, Skelett, Haut, Haare, Kleidung): MakeHuman, **CC0 1.0** (gemeinfrei).
- Bewegungen Gehen, Laufen, Seitschritte: aus der CMU Graphics Lab Motion Capture Database. Verlangte Anerkennung:
  "The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217."
- Der vollständige Text steht in `LIZENZ.txt`; `bauen.mjs` legt ihn neben die Figuren.

## Dateien hier

| Datei | Zweck |
| --- | --- |
| `mann.json`, `frau.json` | Grundfigur je Geschlecht (ara3d-Figurdatei): Körperbau, Größe, weiße Turnschuhe, sonst nichts an |
| `bauen.mjs` | exportiert alle Varianten mit ara3d und zerlegt sie in Laufzeitdateien |
| `LIZENZ.txt` | Lizenztext, wird nach `web/public/tennis/figuren/` kopiert |

## Neu erzeugen

Gebraucht werden Node 22, ara3d und – in einem beliebigen Ordner außerhalb des Repos – die Bibliotheken zum Nachbearbeiten:

```bash
mkdir -p /tmp/gt && cd /tmp/gt && npm init -y && npm i @gltf-transform/core@4 @gltf-transform/extensions@4 meshoptimizer sharp
cd <Repo>
ARA3D="npx -y ara3d@0.34.0" WERKZEUG=/tmp/gt node scripts/tennis-figuren/bauen.mjs
```

- `ARA3D`: Befehl, der ara3d startet (Vorgabe `npx -y ara3d@0.34.0`). Beim ersten Lauf lädt ara3d seine Figurendaten (etwa 50 MB).
- `WERKZEUG`: Ordner mit `node_modules` der vier Bibliotheken oben.
- `--arbeit ORDNER`: Zwischenablage (Vorgabe: Temp-Ordner). `--ohne-export`: die Rohfiguren dort wiederverwenden, nur neu zerlegen.

Ein Lauf dauert unter einer Minute und ersetzt die `.glb`, `figuren.json`, `LIZENZ.txt` und `tex/` im Zielordner.
Danach die Figuren im Spiel ansehen (Vorschau im Spielerprofil und ein Match), dann einchecken.

## Was entsteht

Je Geschlecht (`mann`, `frau`), alles weiß/neutral – Farben setzt der Lader `modules/tco/web/tennis/szene/figurLader.ts`:

| Datei | Inhalt |
| --- | --- |
| `<g>-koerper.glb` | Skelett (65 Knochen, Mixamo-Namen), Haut, Gesicht, Schuhe, Sportsocken, die sieben Bewegungen |
| `<g>-kurzarm.glb`, `<g>-langarm.glb` | Oberteile (Shirt mit Kragen und Bündchen; Jacke mit Stehkragen) |
| `<g>-shorts.glb`, `<g>-hose.glb`, `frau-rock.glb` | Unterteile |
| `<g>-haar-<frisur>.glb` | sieben Frisuren; `glatze` hat keine Datei, `stirnband` = `kurz` + `<g>-stirnband.glb` |
| `tex/*.webp` | Texturen, einmal für alle: drei Hauttexturen je Geschlecht, Haare (grau), Stoff, Schuh, Augen, Brauen, Wimpern |
| `figuren.json` | Verzeichnis: Scheitelhöhe, Hauttexturen mit mittlerer Farbe, vorhandene Frisuren und Teile |

Alle Dateien eines Geschlechts tragen dasselbe Skelett; der Lader hängt Kleidung und Haare über die Knochennamen an den Körper.

## Was `bauen.mjs` an den Rohfiguren ändert

- **Haut unter Kleidung:** ara3d lässt verdeckte Hautflächen weg. Das Skript vergleicht jede Rohfigur mit der unbekleideten
  und ordnet die Haut in Bereiche „verdeckt von …“; der Lader zeichnet nur, was das getragene Outfit frei lässt.
  Ebenso verschwindet der Bund des Unterteils unter dem Saum des Oberteils.
- **Weggelassen:** Zähne und Zunge (der Mund ist zu), Rückennummer des Shirts, Kordel der Shorts, Ringel der Strümpfe.
- **Socken:** aus Kniestrümpfen werden Sportsocken (Schnitt knapp über dem Knöchel).
- **Form:** Rock ausgestellt; Saum der Oberteile etwas länger und weiter; Bund der Unterteile enger; bei der Spielerin der
  Stoff über der Brust geglättet.
- **Stirnband:** ein Ring, der um Kopf und kurze Haare gerechnet wird.
- **Kleiner:** Schuhe, Rock und Haare mit weniger Dreiecken; Normalen, Gewichte und Drehungen als ganze Zahlen
  (`KHR_mesh_quantization`, ohne Dekoder lesbar); Texturen verkleinert als WebP; Haare als Graustufen, Brauen weiß.

Die Einstellungen (Kleidungsstücke, Frisuren, Hauttexturen, Texturgrößen) stehen oben in `bauen.mjs`. Kennt eine neue
ara3d-Fassung ein Material nicht, bricht das Skript mit dem Namen ab – dann die Tabelle `ROLLEN` ergänzen.
