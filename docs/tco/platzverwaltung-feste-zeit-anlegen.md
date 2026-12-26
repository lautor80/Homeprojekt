# Platzverwaltung → Feste Zeit anlegen

Seit 26.12.2026. **Ein Dialog für alles, was einen Platz fest oder wiederkehrend belegt.** Vorher gab es zwei Einstiege mit eigenen Begriffen: **Serie buchen** im Kopf der App und **Training hinzufügen** bzw. **Neue Belegung** im Reiter „Training & Sperrzeiten“. Beide fragten im Kern dasselbe ab (wer, welche Plätze, welcher Wochentag, von–bis, Uhrzeit, Ferien). Torsten hat die Zusammenlegung an der Oberfläche gewählt; die Daten bleiben getrennt.

## Aufbau

| Schritt | Inhalt |
| --- | --- |
| **1 · Was ist es?** | vier Kacheln: **Training**, **Sperrzeit / Veranstaltung**, **Mannschaft**, **Mitglied**; darunter die Angaben dazu (Bezeichnung, Art, Gruppe bzw. Mannschaft oder Mitglied) |
| **2 · Wann und wo?** | Zeitraum, Wochentage, Wiederholung, Uhrzeit, Plätze, **In den Ferien frei** |
| **3 · Prüfung** | Termine, Überschneidungen bzw. freie Plätze |

Die Kachel entscheidet, was entsteht und wie Überschneidungen behandelt werden:

| Kachel | entsteht | Überschneidung | Rechnung |
| --- | --- | --- | --- |
| Training (Training, Schnuppertraining) | feste Belegung, `tco.platzbelegungen` | Hinweis, Sichern geht trotzdem; die Belegung hat Vorrang | nein |
| Sperrzeit / Veranstaltung | feste Belegung, `tco.platzbelegungen` | wie Training | nein |
| Mannschaft | Serie, `tco.bookings` mit `gruppe_id` | gebucht wird nur, was frei ist | nein |
| Mitglied | Abo bzw. Einzelbuchung, `tco.bookings` | gebucht wird nur, was frei ist | ja |

Beim Wechsel der Kachel wandern Zeitraum, Wochentage, Uhrzeit und Plätze mit (`GemeinsamerStand`). Uhrzeiten werden dabei auf das Raster der Serie gebracht (halbe Stunden ab 06:00).

## Einstiege

| Wo | Vorbelegung |
| --- | --- |
| Kopf der Platzverwaltung → **Feste Zeit anlegen** | keine – der Dialog fragt zuerst „Was ist es?“. Ist der **Wochenplan** offen: Kachel Training, Saison und Plätze der gewählten Platzart; in einer künftigen Saison als Entwurf |
| Wochenplan → **Doppelklick auf eine freie Zeit** | Kachel Training, Wochentag und Uhrzeit der Stelle |
| Reiter **Belegung** → freie Zeit → **Wiederkehrend anlegen…** | Platz, Tag, Uhrzeit; Mitglied → Kachel Mitglied, vereinsinterner Name → Kachel Sperrzeit / Veranstaltung mit dem Namen als Bezeichnung |
| Reiter **Abos** → **Abo anlegen**, Saisonplan → **Abo sofort anlegen** | Kachel Mitglied |
| Reiter **Abos** → **Verlängern** | Mannschaft, Mitglied oder – bei einem vereinsinternen Abo – Sperrzeit / Veranstaltung mit Platz, Wochentag und Uhrzeit |
| alte Adresse `/tco/serienbuchung` | Dialog ohne Vorwahl |

Die Knöpfe **Serie buchen**, **Training hinzufügen** und **Neue Belegung** gibt es nicht mehr. Der Reiter „Training & Sperrzeiten“ heißt **Feste Zeiten**, weil dort auch Serien und Abos im Wochenplan stehen.

## „Verein (ohne Rechnung)“ entfällt als Serie

Regel: **Eine Serie hat immer einen Empfänger** (Mitglied oder Mannschaft). Alles Vereinseigene ist eine Sperrzeit bzw. Veranstaltung.

- Der Dialog bietet „Verein (ohne Rechnung)“ nicht mehr an. Wer n Plätze braucht, aber keine bestimmten (Medenspiel im Sommer), nutzt in der Kachel Sperrzeit / Veranstaltung **Freie Plätze suchen**.
- **Bestand bleibt unverändert:** Vereinsinterne Serien, die es schon gibt (z. B. „Vorabreservierung Halle“), bleiben Buchungen und stehen weiter im Wochenplan und in der Abo-Liste. Es gibt keine Umwandlung der Daten. **Verlängern** eines solchen Abos öffnet die Kachel Sperrzeit / Veranstaltung.
- Der Server nimmt `intern` bei `POST /platz/serie` weiter an: **Ins Folgejahr weiterrollen** bucht bestehende vereinsinterne Serien wie bisher (`platz/weiterrollen.ts`).
- Einzelne vereinsinterne Buchungen in der Belegung („oder Name (vereinsintern, ohne Rechnung)“) sind nicht betroffen.

## Neu in „Wann und wo?“

**Freie Plätze suchen** (Training, Sperrzeit / Veranstaltung): Anzahl und Platzart wählen, **Suchen**. Der Server prüft die Termine ab heute und schlägt Kombinationen vor, wie bei der Serie („Platz 1, 2 – an allen 9 Terminen frei“). Ein Klick übernimmt die Plätze als feste Plätze in den Zeitraum; gesichert wird erst mit **Sichern**. `POST /platz/admin/planer/freie-plaetze` (`freiePlaetzeSuchen` in `platz/planer.ts`), sichert nichts. Die eigenen Zeiträume des Trainings zählen nicht als belegt (`ids`), alte Abos „Jugendtraining“ ebenfalls nicht.

**Wiederholung** bei festen Belegungen: **jede Woche**, **alle zwei Wochen**, **monatlich** (gleicher Wochentag im Monat, z. B. jeder 2. Dienstag). Feste Belegungen kennen in der Datenbank nur „jede Woche“. Darum werden die beiden anderen beim Sichern zu **einzelnen Terminen**: ein Zeitraum je Termin, verbunden über `training_id` (`einzelTermine`, `ausgeben` in `web/platz/training.ts`). Höchstens 40 Termine je Zeitraum. Folgen:

- Kalender, Statistik und Abrechnung brauchen keine Änderung, sie lesen einzelne Tage wie bisher.
- Die Termine stehen in der **Liste** und in der Belegung, nicht im Wochenplan (der zeigt nur wiederkehrende Belegungen).
- Die Ferienfreigabe gilt nicht für einzelne Tage. Jeder Termin lässt sich danach einzeln ändern oder löschen.

**Mehrere Wochentage** bei Mannschaft und Mitglied (wöchentlich und alle zwei Wochen): `wochentage` in der Anfrage, z. B. `"13"`. Je Wochentag beginnt die Serie am ersten passenden Tag ab dem Startdatum. Gebucht wird **je Platz und Wochentag eine eigene Abo-Serie** mit eigener Nummer und eigenem Abo-Preis (Wochenende kann anders kosten). Damit bleiben Abo-Liste, Termine-Dialog, Abrechnung und Weiterrollen unverändert, sie kennen ein Abo als einen Wochentag. `serienStarts`, `serienTermine` in `platz/serie.ts`; höchstens 60 Termine je Wochentag, 180 insgesamt.

**In den Ferien frei** heißt der Schalter jetzt in beiden Teilen gleich, mit demselben Text (`FERIEN_LABEL`, `FERIEN_TEXT` in `TrainingDialog.tsx`). Bei der Serie hieß er „Ferien und Feiertage → Termine auslassen“.

## Behobener Fehler

**Verlängern** erkannte ein Mitglieder-Abo nicht: Der Buchende steht in der Abo-Liste in Großschrift („ANNA ACKER“), verglichen wurde mit „Anna Acker“. Das Abo wurde darum als vereinsintern vorbelegt, also ohne Rechnung. Der Vergleich ist jetzt unabhängig von Groß- und Kleinschreibung (`vorbelegen` in `Serienbuchung.tsx`).

## Technik

- Oberfläche: `modules/tco/web/platz/FesteZeitDialog.tsx` (Kacheln, Wechsel, Vorbelegung) rahmt die beiden bestehenden Dialoge: `TrainingDialog.tsx` (Training, Sperrzeit / Veranstaltung; auch weiter der Dialog zum Ändern) und `SerienbuchungDialog` in `Serienbuchung.tsx` (Mannschaft, Mitglied). Beide bekommen die Kacheln als `kopf`.
- Eingebunden in `Platzverwaltung.tsx`. Der Wochenplan meldet Saison und Plätze nach oben (`onKontext`), Wochenplan und Liste laden nach dem Sichern neu (`neu`).
- Server: `GET /platz/admin/planer/stamm` (Plätze mit Art, Trainer, laufende Saison), `POST /platz/admin/planer/freie-plaetze`, `wochentage` in `POST /platz/serie[/pruefen]`. Keine Migration.
- Tests: `server/test/tco_feste_zeit.test.ts` (Datenbank), `tco_training_logik.test.ts` (Terminerzeugung).

## Rechte

- Training und Sperrzeit / Veranstaltung: `tco.platz:admin` (die App selbst).
- Mannschaft und Mitglied: zusätzlich `tco.platz:serie`. Ohne das Recht fehlen die beiden Kacheln.

## Nicht enthalten

- **Weiterer Zeitraum** für Serien. Eine Serie ist eine Reihe von Buchungen; ein zweiter Zeitraum ist eine zweite Serie.
- Eine laufende Serie im selben Dialog ändern. Klick auf eine Serie im Wochenplan öffnet weiter deren Termine; für eine andere Uhrzeit: Abo beenden und neu anlegen.
- Echte zweiwöchentliche oder monatliche Belegungen als eine Zeile in der Datenbank.
