# Rückmeldungen (Sport)

Auswertung der Rückmeldungen aus dem Vereinskalender für Sportwart, Jugendwart, Vorstand und Mannschaftsführer.

## Daten
- Quelle: `tco.kal_events` / `tco.kal_anmeldungen` (neu: Status `ERSATZ` = „Als Ersatz“, nur bei Medenspielen und Mannschaftsterminen).
- `kal_events.ziel_teilnehmer`: gewünschte Teilnehmerzahl. Bedarf = Ziel, sonst Medenspiel-Format (4er → 4, sonst 6), sonst Höchstzahl.
- `tco.kal_ersatz`: wer als Ersatz angefragt wurde (sieht den Termin dann im Kalender und darf antworten).
- `tco.kal_erinnerungen`: Protokoll jeder Erinnerung (Knopf oder automatisch).
- `tco.kal_rm_cfg`: automatische Erinnerung (aus, Tage vorher, nur Gruppentermine).
- Migration 238.

## Sichtbarkeit
| Recht | Sieht |
|---|---|
| `tco.rueckmeldungen:display` | App öffnen; Mannschaftsführer nur eigene Mannschaften |
| `:mannschaften` | alle Mannschaften (Sportwart) |
| `:jugend` | alle Jugendtermine (Jugendwart) |
| `:alle` | alles (Vorstand) |

## Server
- `rueckmeldungen/regeln.ts` reine Regeln (Bereich, Bedarf, Saison, Ersatz-Reihenfolge, Fälligkeit).
- `rueckmeldungen/daten.ts` Lesen, Erinnern, Ersatzvorschlag/-anfrage.
- `rueckmeldungen/routes.ts` GET `/rueckmeldungen`, POST `/:id/erinnern`, GET/POST `/:id/ersatz`, PUT `/einstellungen`.
- Job `tco.rueckmeldungen.erinnerung` (stündlich) erinnert jeden Termin höchstens einmal automatisch.
- Push-Arten `KAL_ERINNERUNG`, `KAL_ERSATZ`; E-Mail zusätzlich, wenn Mailversand eingerichtet ist.

## Web
`modules/tco/web/rueckmeldungen/Rueckmeldungen.tsx`: Reiter Überblick, Mannschaften (Matrix Spieler × Spieltag, Handy: Karten), Termine, Person. Nur der Reiterinhalt rollt (keine doppelten Rollbereiche).

Handbuch: `modules/tco/anwenderhandbuch/rueckmeldungen.md`.
