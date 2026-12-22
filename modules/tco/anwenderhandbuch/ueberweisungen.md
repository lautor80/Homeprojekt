---
titel: Überweisungen mit Vier-Augen-Freigabe
teil: 5
reihenfolge: 37
apps: /tco/ueberweisungen
fuer: Kassenwart, Vorstand
stand: 2026-12-22
---
Mit den **Überweisungen** zahlt der Verein Geld aus: Erstattungen von Auslagen, Trainerentgelte, Übungsleiter- und Ehrenamtspauschalen. Jede Überweisung prüft eine **zweite Person**, bevor sie die Bank erreicht. Dann erstellt das Portal eine **SEPA-Sammelüberweisung** (Datei im Format pain.001), die du im Online-Banking hochlädst und dort mit TAN freigibst.

Du findest die App im Menü unter **Finanzen → Überweisungen**.

![Überweisungen: in Arbeit, mit Status und Freigabe (Testdaten)](bilder/ueberweisungen.png)

## Wofür ist das?

- **Vier-Augen-Prinzip:** Wer eine Überweisung erfasst, kann sie nie selbst freigeben. So schützt sich der Verein vor Irrtümern und Missbrauch – und der Kassenwart ist abgesichert.
- **Eine Datei statt vieler Einzelüberweisungen:** Alle freigegebenen Zahlungen gehen in einem Rutsch zur Bank.
- **Nichts doppelt:** Ein Zeitnachweis kann nur einmal in Arbeit sein; nach der Ausführung ist er als bezahlt gekennzeichnet. Pauschalen zählen automatisch zum Freibetrag der Person.

```ablauf
Kassenwart: Überweisung erfassen
Vorstand: prüfen und freigeben
Kassenwart: Bankdatei erstellen und im Online-Banking hochladen
Kassenwart: Ausführung bestätigen
Portal: Zeitnachweis bezahlt, Pauschale gezählt
```

## Die Seite auf einen Blick

| Bereich | Was du dort findest |
| --- | --- |
| Kopf rechts | **Überweisung erfassen**, **Aus Zeitnachweisen**, **Alle freigeben (n)**, **Bankdatei erstellen (n)** |
| Kennzahlen | **Warten auf Freigabe**, **Davon durch dich** (die du freigeben darfst), **Freigegeben** (Anzahl und Summe), **Bankdateien offen** |
| Reiter | **In Arbeit** (wartet, freigegeben, in Bankdatei), **Zur Freigabe** (nur fremde), **Bankdateien**, **Alle** (mit **auch ältere als 90 Tage**) |

## Die Spalten der Tabelle

| Spalte | Inhalt | Was du anklicken kannst |
| --- | --- | --- |
| **Nr.** | laufende Nummer, steht auch im Kontoauszug (TCO-UEB-Nr.) | Klick auf die Zeile öffnet die Überweisung |
| **Empfänger** | Kontoinhaber | |
| **Art** | Erstattung, Trainerentgelt, Übungsleiter-, Ehrenamtspauschale, Sonstige | |
| **Verwendungszweck** | Text für den Kontoauszug des Empfängers | |
| **Betrag** | in Euro | |
| **Erfasst** / **Freigabe** | wer, wann | |
| **Status** | **wartet auf Freigabe**, **freigegeben**, **in Bankdatei**, **ausgeführt**, **abgelehnt**, **storniert** | |

IBAN und BIC siehst du nur mit dem Recht *Bankdaten von Personen anzeigen*; sonst sind sie maskiert.

## Funktionen im Einzelnen

Jede Funktion mit Weg, Berechtigung und Folge. **Wer darf** nennt die übliche Rolle; maßgeblich sind die Rechte, die unter **Administration → Rollen** vergeben werden.

![Überweisung erfassen: Art, Person, Empfänger, IBAN, Betrag, Zweck und Beleg (Testdaten)](bilder/ueberweisungen-erfassen.png)

### Überweisung erfassen
- **So geht es:** **Überweisung erfassen** → **Art**, optional **Person aus dem Mitgliederstamm** (übernimmt den Namen; bei Pauschalen Pflicht), **Empfänger**, **IBAN**, **BIC** (nur außerhalb des EWR), **Betrag in €**, **Verwendungszweck**, **Paperless-Beleg** (Dokumentnummer der Quittung) → **Sichern**.
- **Wer darf:** Kassenwart mit dem Recht *Überweisungen erfassen*.
- **Danach:** Die Überweisung **wartet auf Freigabe**. Wer freigeben darf, sieht sie im Arbeitsvorrat. Die IBAN wird beim Sichern geprüft (Länge und Prüfziffer).

### Aus Zeitnachweisen
- **So geht es:** **Aus Zeitnachweisen** → beim Trainer **Übernehmen**.
- **Wer darf:** wie Überweisung erfassen.
- **Danach:** Aus dem freigegebenen, noch nicht bezahlten Zeitnachweis Jugendtraining wird eine Überweisung mit Betrag, IBAN aus dem Mitgliederstamm und Zweck. Ohne gültige IBAN ist **Übernehmen** gesperrt – erst im Mitgliederstamm eintragen.

### Ändern
- **So geht es:** Überweisung öffnen → **Ändern** → Felder → **Sichern**.
- **Wer darf:** wie Überweisung erfassen, und nur solange sie **wartet auf Freigabe**. Den Betrag aus einem Zeitnachweis änderst du im Jugendtraining.
- **Danach:** Die Änderung steht in der **Änderungshistorie**.

### Freigeben
- **So geht es:** Reiter **Zur Freigabe** → Überweisung öffnen → prüfen → **Freigeben**. Oder **Alle freigeben (n)** im Kopf.
- **Wer darf:** Vorstand oder Kassenwart mit dem Recht *Überweisungen freigeben* – **nie die selbst erfassten**. Bei eigenen ist der Knopf gesperrt und ein Hinweis erklärt warum.
- **Danach:** Die Überweisung ist **freigegeben** und kommt in die nächste Bankdatei. Name und Zeit der Freigabe stehen an der Überweisung.

![Zur Freigabe: die zweite Person prüft und gibt frei (Testdaten)](bilder/ueberweisungen-freigabe.png)

### Ablehnen
- **So geht es:** Überweisung öffnen → **Ablehnen** → Grund → bestätigen.
- **Wer darf:** wie Freigeben.
- **Danach:** Status **abgelehnt**, der Grund steht an der Überweisung. Sie wird nie ausgeführt; bei Bedarf neu erfassen.

### Stornieren
- **So geht es:** Überweisung öffnen → **Stornieren** → Grund → bestätigen.
- **Wer darf:** wie Überweisung erfassen; möglich bis zur Freigabe und danach, solange sie in keiner Bankdatei steckt.
- **Danach:** Status **storniert**. Ein Zeitnachweis steht wieder unter **Aus Zeitnachweisen** bereit.

### Bankdatei erstellen
- **So geht es:** **Bankdatei erstellen (n)** → **Ausführung am** (Vorschlag: nächster Bankarbeitstag) → **Erstellen**.
- **Wer darf:** wie Überweisung erfassen. Herunterladen nur mit *Bankdaten von Personen anzeigen*, weil die Datei IBANs enthält.
- **Danach:** Alle freigegebenen Überweisungen kommen in eine Datei (pain.001) vom Vereinskonto aus **Einstellungen → Verein und Bank**; sie wird heruntergeladen. Prüfmeldungen (z. B. ungültige IBAN, Datum in der Vergangenheit) stehen im Dialog, dann entsteht keine Datei. Lade die Datei im Online-Banking hoch und gib sie dort mit TAN frei.

### Datei erneut herunterladen
- **So geht es:** Reiter **Bankdateien** → **Datei**.
- **Wer darf:** wie Bankdatei erstellen.
- **Danach:** Dieselbe Datei noch einmal – z. B. wenn der Upload abgebrochen ist. Nicht zweimal bei der Bank einreichen!

### Ausführung bestätigen
- **So geht es:** Reiter **Bankdateien** → **Ausgeführt** → **Tag der Zahlung** → **Bestätigen**.
- **Wer darf:** wie Überweisung erfassen.
- **Danach:** Alle Überweisungen der Datei sind **ausgeführt**. Übungsleiter- und Ehrenamtspauschalen zählen ab jetzt zum Freibetrag der Person (App **Übungsleiter- und Ehrenamtspauschale**); Zeitnachweise Jugendtraining sind als bezahlt gekennzeichnet (dafür brauchst du das Recht zum Bearbeiten des Jugendtrainings – sonst nennt ein Hinweis, was noch zu tun ist).

### Bankdatei verwerfen
- **So geht es:** Reiter **Bankdateien** → **Verwerfen** → bestätigen.
- **Wer darf:** wie Überweisung erfassen.
- **Danach:** Nur wenn die Datei **nicht** bei der Bank ist: Die Überweisungen stehen wieder als **freigegeben** bereit.

## Gut zu wissen

- Der **Arbeitsvorrat** zeigt: Überweisungen, die auf **deine** Freigabe warten (mit den einzelnen Zahlungen), freigegebene ohne Bankdatei und Bankdateien, deren Ausführung noch nicht bestätigt ist.
- Für die Freigabe brauchst du kein Bankdatenrecht; wer IBANs prüfen soll, bekommt zusätzlich *Bankdaten von Personen anzeigen*.
- Die Buchung im FI läuft wie immer über den Kontoauszug (Bankimport). Die Nummer TCO-UEB-… im Auszug zeigt, welche Überweisung es war.
- Über 50.000 € je Überweisung bitte direkt im Online-Banking.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| **Freigeben** ist gesperrt | Du hast sie selbst erfasst. Eine zweite Person mit Freigaberecht muss freigeben. |
| „IBAN des Vereinskontos ist ungültig“ | Unter **Einstellungen → Verein und Bank** die IBAN des Vereins prüfen. |
| Bank lehnt die Datei ab | Datei **verwerfen**, Prüfmeldungen ansehen, ggf. stornieren und neu erfassen. Die Bank muss pain.001.001.09 annehmen (Standard der deutschen Banken seit 2023). |
| Zeitnachweis nicht als bezahlt gekennzeichnet | Im **Jugendtraining** von Hand als bezahlt kennzeichnen (Hinweis nach der Bestätigung). |
