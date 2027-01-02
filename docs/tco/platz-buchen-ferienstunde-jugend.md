# Platz buchen → Ferienstunde für Trainingskinder

Seit 02.01.2027 (Torsten). Fällt das Jugendtraining wegen der Ferien aus, ist die Halle für alle buchbar. Mitglieder und Gäste zahlen den normalen Preis, Kinder im Jugendtraining 0 €. Sie bekommen trotzdem eine Rechnung, mit 0 € und dem Hinweis auf den Trainingstermin.

## Regel (`platz/jugendfrei.ts`)

0 € gelten für eine **Einzelbuchung**, wenn beides zutrifft:

1. Die Person, für die gebucht wird, hat am Spieltag einen laufenden Vertrag der Art 90 (Jugendtraining) und ist nicht ausgetreten.
2. Die Buchung liegt **ganz** in Zeiten, die ein Training (`art = TRAINING`, Bezeichnung mit „Jugend“, `ferien_frei`) an diesem Tag frei lässt. Aneinandergrenzende Trainings zählen zusammen. Die eigene Trainingszeit des Kindes spielt keine Rolle (Torsten, 02.01.2027): Jede freigegebene Jugendtrainingsstunde ist für jedes Trainingskind kostenfrei.

Sonst gilt der normale Preis. Ragt die Buchung eines Trainingskinds nur hinaus, nennt der Dialog die freie Zeit (`hinweis` aus `/platz/pruefen`).

Die Regel gilt beim Buchen und Ändern durch Mitglieder, beim Eintragen, Verlegen und Kopieren durch die Verwaltung und bei der Einzelbuchung durch den Hallenwart. Abos und Serien sind ausgenommen. Mit 0 € entsteht keine Vorkasse. Eine Buchungssperre aus dem Mahnwesen gilt weiter.

## Daten (Migration `294_jugend_ferienstunde.sql`)

| Feld | Bedeutung |
| --- | --- |
| `tco.bookings.jugend_adrnr` | Adressnummer des Kindes, wenn die Buchung 0 € kostet; leer = normaler Preis |
| `tco.rgpos.jugendfrei` | Rechnungsposition mit 0 € und Hinweis |

Der Anspruch wird beim Buchen festgehalten. Endet der Vertrag später oder wird die Freigabe zurückgenommen, bleibt die gebuchte Stunde bei 0 €.

## Abrechnung

- `offeneBuchungen` und `zuordnen` (`halle/daten.ts`) setzen 0 € statt des Hallenpreises; `positionenLesen` liefert den `hinweis`, den PDF, Meine Rechnungen und Rechnungen verwalten zeigen.
- Eine Rechnung über insgesamt 0 € zeigt „Nichts zu zahlen“ statt Zahlungsziel, Einzug und GiroCode. E-Mail und WhatsApp bitten nicht um Überweisung; an einen eigenen Mailtext des Vereins hängt das Portal einen Satz an (`ohneZahlbetrag`). Das gilt auch für Rechnungen, die ein Gutschein ausgleicht.
- Mit dem Versand ist eine solche Rechnung abgeschlossen (`durchGuthabenAusgeglichen`).
- `tco.halle_preisteile`: Die Stunde zählt, der Betrag ist 0 €.

Tests: `server/test/tco_jugend_ferienstunde.test.ts`.
