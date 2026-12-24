# Doppel-Check (Sport)

App für Mannschaftsführer am Spieltag: bisherige Doppel des Gegners unter den Anwesenden, abhängig vom Stand nach den Einzeln, mit
Aufstellungswahrscheinlichkeit. Eigene App, unabhängig vom Spielbericht. Nur Aktive und Senioren.

## Entscheidungen (Torsten, 25.12.2026)
- Laden **auf Knopfdruck** je Gegner; der Job `tco.sport.doppelcheck` (alle nächsten Gegner) ist vorhanden, aber nicht eingeplant.
- Keine Löschfrist; Löschen von Hand je Gegner oder komplett.
- nuLiga zeigt personenbezogene Inhalte früherer Spielzeiten nur Angemeldeten. Das Portal meldet sich nicht an und umgeht das nicht: Es
  liest rückwärts, bis eine Runde gesperrt ist (`istGesperrt`).

## Daten (Migration 265)
| Tabelle | Inhalt |
|---|---|
| `tco.dc_runden` | nuLiga-Runden (`Verband 2026`, `STB Winter 2025/2026`), Status gelesen/gesperrt/leer |
| `tco.dc_gruppen` | Gruppen einer Runde mit Konkurrenz in Kurzform |
| `tco.dc_begegnungen` | Begegnungen (nur Mannschaften), Status des Spielberichts, Stand nach den Einzeln |
| `tco.dc_doppel` | gespielte Doppel mit Namen, vergleichbaren Schlüsseln (`nameKey`), Sieger, Sätzen |

Dazu kommen beim Lesen die eigenen Spielberichte (`sb_berichte`) gegen diesen Verein, ohne Doppelzählung.

## Rechte
| Recht | Darf |
|---|---|
| `tco.doppelcheck:display` | App öffnen, laden; Mannschaftsführer nur eigene Mannschaften |
| `tco.doppelcheck:alle` | alle Mannschaften, Doppel löschen (Sportwart) |

## Server (`modules/tco/server/doppel/`)
- `logik.ts`: reine Rechnung, läuft auch im Browser (Bedarf, Prognose, Rückprüfung).
- `nuliga-gruppen.ts`: Seiten `leaguePage` → `groupPage` → `meetingReport` lesen; Spielbericht über den vorhandenen Leser `sport/nuliga-spielbericht.ts`.
- `daten.ts`: Spieltage nach Rechten, Lesen, Laden im Hintergrund (höchstens 200 Seiten je Knopfdruck, 0,3 s Pause), Löschen.
- `routes.ts`: GET `/doppel-check`, GET `/:id`, POST/GET `/:id/laden`, DELETE `/:id/doppel`, DELETE `/doppel` (Löschen mit Änderungsbeleg `DC_LOESCHEN`).

## Wahrscheinlichkeit
Alle Aufstellungen aus den Anwesenden, Reihenfolge nach Platzziffersumme. Gewicht je Aufstellung = Produkt über die Paare aus
0,35 + Summe 0,92^i über die gemeinsamen Spieltage (i = wie viele Spieltage zurück), gleiche Ausgangslage zählt doppelt. Die
Rückprüfung rechnet frühere Spieltage nur mit den Daten davor nach.

## Web
`modules/tco/web/doppel/DoppelCheck.tsx`. Anwesende und Stand liegen im `localStorage` (`tco.doppelcheck.<id>`).

## Offen
- Der Abruf ist nur mit nachgebauten Seiten getestet; aus der Entwicklungsumgebung ist nuLiga nicht erreichbar. Nach dem Einspielen einmal „Doppel laden“ prüfen.

Handbuch: `modules/tco/anwenderhandbuch/doppel-check.md`. Tests: `server/test/tco_doppel_logik.test.ts`, `server/test/tco_doppel_check.test.ts`.
