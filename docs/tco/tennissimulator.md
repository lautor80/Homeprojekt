# Tennissimulator (Taktik üben) – Reiter „Training“ der Club-Tour

Kein eigener Menüpunkt mehr: Der Simulator ist der Reiter **Training** der App **Mein Bereich → Club-Tour** (`/tco/tour`,
Recht `tco.tour:edit`, siehe [club-tour.md](club-tour.md)). Ein Tennisspiel im Browser, das die
**taktische Entscheidung** trainiert: Die Figur läuft und trifft von selbst, der Spieler wählt Schlagart, Ziel, den Weg ans Netz
und die eigene Stellung. Bewertet wird die Entscheidung, nicht das Ergebnis.

**Eine App, ein Recht (Migration `268_tour_eine_app.sql`):** Das frühere Recht `tco.tennis:edit` und die App
„Tennissimulator“ in Menü, Kacheln und Rollenpflege gibt es nicht mehr. Die Migration gibt jeder Rolle mit dem alten Recht
`tco.tour:edit` und löscht das alte; in API-Schlüsseln wird es nur entfernt (der Simulator war für Schlüssel nie nutzbar),
ein angepinnter Favorit `/tco/tennis` zeigt danach auf `/tco/tour`, ein Funktionsschalter der alten App entfällt. Die
Adresse `/tco/tennis` bleibt als Route bestehen (alte Links): Sie öffnet die Club-Tour im Reiter „Training“.

Der Reiter ist auch ohne eigenen Tour-Spieler und ohne zugeordnetes Mitglied nutzbar; Trainingspunkte gibt es nur mit
Tour-Spieler.

## Spielarten

| Spielart | Ablauf |
|---|---|
| **Training** | acht Übungen zu typischen Lagen (Cross-Duell, kurzer Ball, Bedrängnis, Passierball, Volley, Stopp, Aufschlag plus eins, Return), je 8 Durchgänge. Das Spiel hält an, bewertet wird die Schlüsselentscheidung; Merksatz nach jedem Punkt, 0 bis 3 Sterne (ab 50, 70, 85) |
| **Coaching** | Match mit Coach: hält vor jedem eigenen Schlag an, zeigt Ampel (Verteidigen, Aufbauen, Angreifen), Zielzonen auf dem Platz und bis zu drei Empfehlungen mit Begründung; „Noch einmal“ wiederholt den Punkt mit demselben Zufall |
| **Match** | freies Spiel, Zeit zum Entscheiden wählbar (Anhalten, Zeitlupe, Echtzeit); der Coach bewertet im Hintergrund, Auswertung am Ende |

Gegner: sieben erfundene Spieler von LK 21 bis LK 4 mit sechs Spielstilen, dazu ein **eigener Gegner** (Spielstärke, Schlaghand,
Spielstil, Stärken und Schwächen). Die eigene Figur ist im Reiter „Training“ der Tour-Spieler: Name, Hand, Rückhand, Spielstil,
Stärken aus den Fähigkeiten (`profil()` der Club-Tour) und Aussehen – ein eigenes „Mein Profil“ gibt es dort nicht mehr
(siehe `docs/tco/club-tour.md`, „Ein Profil“). Ohne Tour-Spieler: Standardfigur und Hinweis „Spieler anlegen“. Plätze: Sandplatz, Tennishalle,
Hartplatz am Abend (unterschiedlicher Absprung). Länge: Tiebreak bis 7, Kurzsatz bis 4, ein Satz, zwei Gewinnsätze mit Match-Tiebreak.

## Aufbau

Alles unter `modules/tco/web/tennis/`. Die Logik kennt weder Browser noch Bildschirm und wird in
`server/test/tco_tennis.test.ts` geprüft.

| Datei | Inhalt |
|---|---|
| `logik/platz.ts` | Maße, Beläge, reproduzierbarer Zufall |
| `logik/flug.ts` | Ballflug mit Schwerkraft, Drall und Luftwiderstand (geschlossen gelöst), Absprung je Belag |
| `logik/spieler.ts` | Profil (LK, Hand, Stärken −2 bis +2, Stil), Lauftempo, die sieben Gegner |
| `logik/taktik.ts` | **Taktikbewertung**: Streuung und Chance „im Feld“ je Schlag, wo der Gegner den Ball erreicht (`abfangen`), seine beste Antwort gegen die eigene Stellung, daraus die Chance auf den Punkt (`bewerten`). Dieselbe Rechnung steuert den Computergegner (`gegnerWahl`) und würfelt den Schlag aus (`ausfuehren`) |
| `logik/coach.ts` | Ampel, Zielzonen, Empfehlungen mit Begründung (`analysieren`), Urteil über die eigene Wahl (`urteilen`), Auswertung (`bilanz`) |
| `logik/ablauf.ts` | ein Punkt in Echtzeit: wer wann schlägt, Laufwege, Aufsprung, Fehler, Punktende |
| `logik/zaehlen.ts` | Zählweise |
| `logik/uebungen.ts` | die Übungen (Zuspiel, Merksatz, Zahl der bewerteten Entscheidungen) |
| `logik/spiel.ts` | Match, Coaching oder Training über mehrere Punkte |
| `szene/` | 3D-Ansicht mit three.js: Platz und Umgebung (`welt.ts`), Spielfigur aus Modelldateien mit aufgenommenen Bewegungen und errechneten Schlägen (`figur.ts`, Lader `figurLader.ts`; einfache errechnete Figur `figurEinfach.ts` für Ballkinder, Linienrichter und als Ersatz, solange oder falls das Modell nicht lädt), Kamera, Ball, Zielzonen (`szene.ts`) |
| `Platz.tsx`, `Tennis.tsx` | Spielfeld mit Bedienung und Anzeigen, Startseite mit Profil und Auswertung. `Tennis` hat die Eigenschaften `eingebettet` (Reiter der Club-Tour: Baustein `Eingebettet` des Seitenrahmens – Untertitel und Ton stehen in einer Kopfzeile, ein laufendes Spiel nutzt die Resthöhe), `onTrainingspunkt` (die Club-Tour lädt danach ihren Stand neu), `tourSpieler` (die eigene Figur; ersetzt eingebettet das gespeicherte Profil), `kopf` (Inhalt über der Startseite: Hinweis „Spieler anlegen“ oder Spruch des Coachs) und `wocheHoechstens` (Wochengrenze der Trainingspunkte). `Platz` bekommt mit `aussehen` das Aussehen der eigenen Figur. Knopf und Dialog „Mein Profil“ gibt es nur noch ohne `eingebettet` |
| `ton.ts` | Geräusche aus dem Browser erzeugt |

**Nichts wird von außen geladen:** Oberflächen des Platzes werden beim Start gezeichnet, die Figuren kommen als Modelldateien vom Portal selbst (`web/public/tennis/figuren/`, zusammen rund 5 MB, erste Figur rund 1,4 MB; erzeugt mit `scripts/tennis-figuren/`, MakeHuman-Daten unter CC0, Lizenz liegt bei), Geräusche entstehen im Browser. Die Content-Security-Policy bleibt unverändert. three.js (Entwicklungsabhängigkeit, wird
mitgebaut) steckt nur im nachgeladenen Stück der App, nicht im Startpaket.

## Server

`GET` und `PUT /api/m/tco/tennis` (`modules/tco/server/tennis/routes.ts`, Recht `tco.tour:edit`): ein Dokument je Benutzer in `tco.tennis_stand`
(Migration 265) mit Profil, eigenem Gegner, Einstellungen, Übungsständen und den letzten 30 Spielen. Das Profil darin wird im
Reiter „Training“ nicht mehr benutzt (die Figur kommt vom Tour-Spieler); das Feld bleibt im Dokument, alte Stände bleiben gültig. Geprüft mit zod, höchstens
40 kB, ohne Änderungsbeleg (Spielstände, keine Vereinsdaten). Keine neue Schnittstelle nach außen, kein neuer Dienst.

## Grenzen

- Der Coach rechnet mit einem Modell: Streuung, Lauftempo und Fehlerquoten sind aus der LK geschätzt, nicht gemessen.
- Einzel, kein Doppel. Kein Spiel zweier Menschen gegeneinander.
- Die Figur trifft immer; Technik und Timing werden bewusst nicht geübt.
