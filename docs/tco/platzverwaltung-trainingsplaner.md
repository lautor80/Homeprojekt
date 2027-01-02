# Platzverwaltung → Trainingsplaner (Wochenplan)

> **Stand 26.12.2026:** Der Reiter heißt **Feste Zeiten**. Neues entsteht über [Feste Zeit anlegen](platzverwaltung-feste-zeit-anlegen.md) im Kopf der App oder per Doppelklick im Wochenplan; den Knopf **Training hinzufügen** gibt es nicht mehr. Der Dialog zum Ändern ist derselbe wie bisher.

Seit 25.12.2026. Jugendtraining, Serien und Abos einer Saison in einem Wochenbild planen, Hallenstunden in den Ferien automatisch freigeben und die Einteilung der Trainer als Vorgabe für die Stundenprüfung nutzen. Torsten hat die ausführliche Variante gewählt, mit weiteren Zeiträumen und Trainern im Detaildialog.

## Datenmodell

Keine zweite Datenhaltung: Ein **Zeitraum** ist eine Zeile in `tco.platzbelegungen` (feste Belegung). Kalender, Platz buchen, Statistiken und Abrechnung lesen dieselben Zeilen wie bisher. Migration `269_trainingsplaner.sql`:

| Feld | Bedeutung |
| --- | --- |
| `training_id` | verbindet die Zeiträume eines Trainings (kleinste id); leer bei nur einem Zeitraum |
| `ferien_frei` | an trainingsfreien Tagen belegt die Zeile den Platz nicht; Bestand: aus |
| `entwurf` | nur im Wochenplan sichtbar; dann ist `aktiv` immer falsch, alle Leser überspringen die Zeile |
| `gruppe` | interne Bezeichnung (U12); Mitglieder bekommen sie nicht ausgeliefert |
| `tco.platzbelegung_trainer` | Einteilung je Zeitraum: `adrnr`, optional eigenes Datum und eigene Uhrzeit (leer = ganzer Zeitraum) |

## Ferienfreigabe

- Quelle ist der Trainingsplan (`trainingsfreiLesen`: Schulferien, Feiertage, freie Samstage). `festeLesen` hängt die freien Tage an (`frei`), `festeTermine` lässt sie aus.
- Leser mit eigenem SQL beachten `ferien_frei` ebenso: `halle/auswertung.ts`, `dashboard/kpi.ts`, `dashboard/charts.ts`.
- Ausnahme Abo-Bewerbung (`abowunsch.ts → geblockt`): Trainingszeiten bleiben gesperrt, sonst könnte sich jemand auf eine Trainingsstunde bewerben.
- Trainingskinder zahlen in den freigegebenen Zeiten 0 €: [Ferienstunde für Trainingskinder](platz-buchen-ferienstunde-jugend.md).
- **Alte Abos „JUGENDTRAINING“** (Status 3, aus der Zeit vor den festen Belegungen) belegen dieselben Stunden ein zweites Mal. Der Dialog **Ferienfreigabe einrichten** beendet sie über `aboBeenden` ab heute. Vorausgewählt sind nur Abos, deren Termine vollständig von Trainings gedeckt sind (`ohneTraining = 0`).

## Verhalten

- **Ziehen** (`verschieben` in `web/platz/training.ts`): Ein laufender Zeitraum wird geteilt, die Änderung gilt ab morgen. Bei mehreren Wochentagen ändert sich nur der gezogene. Am Touchgerät gibt es kein Ziehen (die Seite rollt), dort dient der Dialog. Den Dialog öffnet immer der Klick; nur der Klick direkt nach einem Ziehen wird verworfen. Die Zeigerart am Klick auszuwerten, geht nicht: Safari am iPhone liefert sie nicht mit (Fehler bis 26.12.2026, Test `e2e/tests/trainingsplaner.spec.ts`).
- **Einzelbuchungen zeigen** (26.12.2026): `GET /platz/admin/planer/woche?saison&art&montag` (`planerWoche`) liest die Belegung einer Kalenderwoche über `belegungLesen` und trennt sie: Termine der wiederkehrenden Blöcke kommen als `laeuft` zurück (fehlt einer, ruht der Block in dieser Woche und wird nur umrandet), alles andere als `termine`. Was eine Serie ist, entscheidet dieselbe Abfrage wie im Plan (`serienLesen`). Alte Abos „Jugendtraining“ erscheinen nur, wenn das Training selbst nicht läuft. Ein Klick öffnet die Dialoge der Belegung (`TerminDetails`, `TerminDialog`). Die Wahl steht im Browser (`tco.platz.planer.woche`), Vorgabe aus.
- **Überschneidungen** sind ein Hinweis, kein Verbot: Bestehende Buchungen bleiben. Alte Abos „Jugendtraining“ zählen nicht als Überschneidung.
- **Ins Folgejahr weiterrollen** (`platz/weiterrollen.ts`, ersetzt „Vorsaison übernehmen“): Trainings, Stand am Ende der alten Saison, als Entwurf über die ganze neue Saison; Serien ohne Rechnung (Mannschaft, Verein) über `serieBuchen` gleich gebucht, 52 Wochen später, belegte Termine bleiben aus. Den Rhythmus ergibt der kleinste Abstand der Termine (`serieVerschieben`), monatliche Serien behalten den n-ten Wochentag. Mitglieder-Abos (`benutzer_id` oder Rechnung) sind ausgenommen, sie laufen über die Abo-Saison. Serien brauchen `tco.platz:serie`.
- **Entwurf** gibt es für neue und kopierte Trainings. Änderungen an veröffentlichten gelten sofort.

## Stundenprüfung der Abrechnung

`jt/plan.ts → planLesen` rechnet je Tag die Stunden jedes eingeteilten Trainers (Überschneidungen einmal) und die nicht besetzten Stunden. `stundenPruefen` (`jt/pruefung.ts`) nimmt sie als Vorgabe; ohne Einteilung bleibt es beim Vergleich mit dem Kalender. Neuer Hinweis `NICHT_EINGETEILT` (Vertretung?). Es zählen nur aktive Belegungen mit „Jugend…“ in der Bezeichnung, wie bisher.

## Serie buchen

`ferien_auslassen` in der Anfrage: Termine an trainingsfreien Tagen fallen weg, die Antwort nennt sie in `ausgelassen`. Im Dialog heißt der Schalter seit 26.12.2026 **In den Ferien frei**, wie beim Training.

## Technik

- Server: `platz/planer.ts`, Routen `/platz/admin/planer…` (`GET`, `pruefen`, `training`, `training/loeschen`, `weiterrollen` (GET Vorschau, POST), `veroeffentlichen`, `ferienfreigabe`), Recht `tco.platz:admin`.
- Oberfläche: `web/platz/Trainingsplaner.tsx`, gemeinsamer Dialog `TrainingDialog.tsx` für Wochenplan und Liste.
- Datenauskunft: `training_einteilung` im Register.
- Tests: `tco_training_logik.test.ts` (reine Rechnung), `tco_trainingsplaner.test.ts` (Datenbank).

## Nicht enthalten

Teilnehmerliste je Training, Nachricht an Trainer oder Eltern bei Änderungen, Prüfung, ob ein Trainer an zwei Orten gleichzeitig eingeteilt ist.
