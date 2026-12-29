---
titel: Zahlungen (SumUp, PayPal, Theke)
teil: 5
reihenfolge: 35
apps: /tco/zahlungen
fuer: Kassenwart, Vorstand
stand: 2026-12-29
---
In **Zahlungen** siehst du alle Karten- und Online-Zahlungen des Vereins in einer Tabelle: was am **SumUp-Kartenleser** an der Theke kassiert wurde, was Mitglieder und Hallennutzer mit **Jetzt bezahlen** über SumUp oder PayPal bezahlt haben, und was der Thekendienst als **Karte** kassiert hat. Zu jeder Zahlung steht, ob es im Portal den passenden Beleg gibt.

Du findest die App im Menü unter **Finanzen → Zahlungen**.

Für Auswertungen über mehrere Jahre gibt es die [Zahlungsauswertung](kapitel:tco-zahlungsauswertung) (Knopf **Auswertung**).

Die Transaktionen des SumUp-Kontos werden **im Portal gespeichert**. Der Job **SumUp-Zahlungen abholen** holt sie jede Stunde; mit **Von SumUp abholen** holst du einen Zeitraum sofort. Bargeld und Banküberweisungen stehen nicht hier, sondern in **Kasse zählen** (Theke) und in den **FI-Belegen**.

Die App hat drei Reiter:

- **Alle Zahlungen**: die Tabelle mit dem Abgleich.
- **Vorkasse Halle**: alle Hallenbuchungen, die gleich online bezahlt werden, mit Stand und Frist.
- **Online-Zahlungen**: jeder Zahlversuch aus dem Portal, auch die fehlgeschlagenen und die zu klärenden.

Die beiden letzten Listen standen bis zum 27.12.2026 in den Einstellungen.

## Die Seite auf einen Blick

```ablauf
SumUp: Zahlung am Kartenleser oder online
Portal: stündlich abholen und speichern
Portal: mit Online-Zahlungen und Thekenbelegen abgleichen
Kassenwart: „Zu klären“ ansehen und nacherfassen
```

| Bereich | Inhalt |
| --- | --- |
| **Kopf** | Zeitraum **Von**/**Bis**, Filter **Quelle**, **Abgleich**, **Stand**; rechts die Summen **Eingang**, davon **Halle** (Hallenrechnungen und Vorkasse, Erlös 8003), **Theke** (Theke-Belege und Kartenleser ohne Beleg im Portal, Erlös 8005) und **Sonstige** (Teilnahmegebühren, Gutscheine – nur wenn vorhanden), **Erstattet**, **SumUp-Gebühren** und die Zahl der Zahlungen **Zu klären**; Knöpfe **Anzeigen**, **Von SumUp abholen**, **CSV-Export**, **Auswertung** |
| **Reiter** | **Alle Zahlungen**, **Vorkasse Halle**, **Online-Zahlungen**; Zeitraum, Filter und Summen im Kopf gehören zu **Alle Zahlungen** |
| **Zahlungen** | die Tabelle; über jeden Spaltenkopf sortieren und filtern; unten, wann zuletzt von SumUp abgeholt wurde |

| Spalte | Inhalt |
| --- | --- |
| **Zeitpunkt** | Datum und Uhrzeit der Zahlung (Thekenbelege nur mit Datum) |
| **Betrag** | Erstattungen und Rückbuchungen mit Minus |
| **Gebühr**, **Netto** | SumUp-Gebühr der Zahlung und Betrag nach Gebühr; leer, solange SumUp noch nicht ausgezahlt hat |
| **Ausgezahlt** | Tag, an dem SumUp die Zahlung mit der Sammelgutschrift aufs Vereinskonto überwiesen hat |
| **Quelle** | SumUp, PayPal oder Theke |
| **Weg** | Kartenterminal, Online (Jetzt bezahlen), Karte (Theke) …, mit Kartentyp |
| **Wofür** | Rechnung, Gebühr, Gutschein oder Theke mit Namen |
| **Beleg im Portal** | TCO-OZ-… (Online-Zahlung) oder VZG-… (Thekenbeleg); der Mauszeiger zeigt den FI-Beleg |
| **Abgleich** | siehe unten |
| **Art**, **Stand**, **Transaktion**, **Kassiert von** | wie bei SumUp: Zahlung/Erstattung, erfolgreich/fehlgeschlagen, Transaktionscode vom Kartenbeleg, SumUp-Benutzer |

**Abgleich** bedeutet:

- **zugeordnet** – zur Zahlung gibt es den Beleg im Portal. Eine Kartenzahlung am Terminal gilt als zugeordnet, wenn an der Theke am selben Tag ein Beleg mit Zahlart *Karte* über genau denselben Betrag kassiert wurde.
- **Kartenterminal Clubheim** – am mobilen Kartenterminal kassiert, bevor die Theke im Portal mit Zahlart *Karte* genutzt wurde. Das ist Erlös der Theke (8005) und nichts zu klären. Ab dem ersten Thekenbeleg mit Karte braucht jede Terminalzahlung einen Beleg.
- **nur bei SumUp** – bei SumUp bezahlt, im Portal kein Beleg, z. B. am Kartenleser kassiert, aber in der Theke nicht erfasst, oder eine Erstattung. Der Mauszeiger zeigt den Grund.
- **nur im Portal** – an der Theke als *Karte* kassiert, bei SumUp aber keine Zahlung gleichen Betrags an diesem Tag (z. B. falsche Zahlart gewählt).
- **bezahlt – zu klären** – online bezahlt, aber noch nicht verbucht. Den Grund zeigt der Mauszeiger; erledigen kannst du den Fall im Reiter **Online-Zahlungen**.
- **vom Anbieter bestätigt** – PayPal-Zahlung aus „Jetzt bezahlen“; PayPal hat sie beim Bezahlen bestätigt.
- **nicht geprüft** – Theke mit PayPal, SumUp nicht eingerichtet, oder die Zahlung liegt vor dem ersten Tag, ab dem SumUp-Transaktionen im Portal gespeichert sind (dann steht oben ein Hinweis mit diesem Tag).

**Thekenbeleg erst später erfasst:** Haben eine Kartenzahlung *nur bei SumUp* und ein Thekenbeleg *nur im Portal* denselben Betrag und liegen höchstens drei Tage auseinander, ist es vermutlich dasselbe Geld. Beide bleiben zu klären, und der Mauszeiger nennt das Gegenstück. In den Summen zählt der Betrag nur einmal.

## Von der Buchung bis zum FI-Beleg: der zeitliche Ablauf einer Vorkasse

Lies das Bild von oben nach unten. Orange sind die Jobs, die im Hintergrund laufen, schwarz die Buchungen in den [FI-Belegen](kapitel:tco-fi-belege).

![Zeitlicher Ablauf Vorkasse: Reservierung, Online-Zahlung, Buchung 1360 an 8003, Auszahlung von SumUp, Bankimport mit Buchung von 1200 und 4970 an 1360 und 8005](bilder/vorkasse-zeitablauf.png)

- **Bezahlt:** Sobald SumUp die Zahlung bestätigt, legt das Portal die Rechnung an, setzt sie auf bezahlt und schickt dem Kunden die E-Mail **Zahlung erhalten – Platz gebucht** mit der Rechnung. Kurz danach liegt die Rechnung in Paperless und hängt als Beleg an der FI-Buchung.
- **Karte abgelehnt:** Der Kunde kann es auf derselben Bezahlseite noch einmal versuchen. Das Portal wartet, solange die Seite gültig ist (30 Minuten), und übernimmt den zweiten Versuch.
- **Seite zu früh geschlossen:** Der Job **Online-Zahlungen prüfen** fragt alle 10 Minuten bei SumUp nach. Eine bestätigte Zahlung wird trotzdem gebucht.
- **Ohne Bankzugang:** Statt des Abrufs um 06:30 liest du den Kontoauszug im Bankimport ein.
- **Zwei Belege:** einer bei der Zahlung, einer bei der Auszahlung. Bei der Einstellung „erst mit der SumUp-Auszahlung“ gibt es nur den zweiten.

## So wird eine Vorkasse gebucht (T-Konten)

Eine Vorkasse liegt auf **1360 Geldtransit**, bis SumUp das Geld überwiesen hat.

![Buchungsbeispiel Vorkasse in T-Konten: Zahlung auf Geldtransit 1360 an Hallenmiete 8003, Auszahlung mit Theke und Gebühr, Geldtransit danach 0 € (erfundene Beträge)](bilder/vorkasse-t-konten.png)

- **Reserviert:** Solange nicht bezahlt ist, wird nichts gebucht. Verfällt die Reservierung, bleibt es dabei.
- **Bezahlt:** Das Portal legt die Rechnung an, setzt sie auf bezahlt und bucht selbst: Verrechnungskonto (im Beispiel 1360 Geldtransit) an 8003 Hallenmiete.
- **Ausgezahlt:** Kommt die Sammelgutschrift von SumUp, teilt der Bankimport der [FI-Belege](kapitel:tco-fi-belege) sie auf. Danach ist die Zahlung auf 1360 ausgeglichen. Bleibt dort etwas stehen, ist die Auszahlung noch unterwegs oder falsch aufgeteilt.
- **Erstattet:** Erstatte bei SumUp. Mit der Auszahlung nimmt der Bankimport den Betrag vom ursprünglichen Konto zurück: bei einer Vorkasse von der Hallenmiete, bei einem online gekauften Gutschein vom Konto des Gutscheins. Die Theke bleibt unverändert. Die Buchung der Zahlung nicht zusätzlich stornieren.
- **Zahlungseingang von Hand bestätigt (bar):** Die Stunde kommt auf eine normale Rechnung, die Zahlung buchst du auf 1000 Kasse an 8003.
- **Einstellung „erst mit der SumUp-Auszahlung“:** Die Buchung bei der Zahlung entfällt. Die Hallenmiete steht dann direkt in der Buchung der Gutschrift.

Bei Vorkasse wird kein Gutschein verrechnet. Wie ein Gutschein gebucht wird, steht unter [Hallenschlüssel und Gutscheine](kapitel:tco-schluessel-gutscheine).

## Vorkasse Halle

![Reiter „Vorkasse Halle“: Termin, Person, Betrag, Stand und Rechnung je Hallenbuchung, mit „Zahlungseingang bestätigen“ (Testdaten)](bilder/zahlungen-vorkasse.png)

| Stand | Bedeutung |
| --- | --- |
| **Zahlung offen bis …** | vorläufig reserviert, der Kunde muss bis dahin bezahlen |
| **online bezahlt** | Buchung gilt, Rechnung ist angelegt und bezahlt |
| **Zahlungseingang bestätigt** | von Hand bestätigt (z. B. bar); die Stunde kommt auf eine normale Rechnung |
| **nicht bezahlt – freigegeben** | Frist abgelaufen, die Stunde ist wieder frei |
| **storniert** | vom Kunden oder vom Verein storniert |

Offene Vorkassen stehen oben, darunter die der letzten 60 Tage. Denselben Stand siehst du auch direkt an der Buchung: [Platzverwaltung](kapitel:tco-platzverwaltung), Doppelklick auf den Termin.

## Online-Zahlungen

![Reiter „Online-Zahlungen“: Zahlversuche mit Referenz, Stand und Ergebnis, dazu „Prüfen“, „Erneut verbuchen“ und „Geklärt“ (Testdaten)](bilder/zahlungen-online.png)

| Stand | Bedeutung |
| --- | --- |
| **wartet auf Zahlung** | Die Bezahlseite ist offen. Steht darunter „Ein Zahlversuch wurde abgelehnt“, kann der Kunde es dort noch einmal versuchen. |
| **bezahlt** | vom Anbieter bestätigt; rechts steht, was damit bezahlt wurde |
| **bezahlt – zu klären** | Das Geld ist da, ließ sich aber nicht zuordnen. Der Grund steht rechts. |
| **fehlgeschlagen**, **abgelaufen**, **abgebrochen** | nicht bezahlt. Bei SumUp fragt das Portal sieben Tage lang jede Stunde noch einmal nach. |

**Zahlung kommt nach der Freigabe an:** Hat der Kunde dieselbe Stunde inzwischen neu gebucht, bezahlt das Geld diese neue Buchung. Hat er nicht neu gebucht, wird die Zahlung ein Klärungsfall.

## Funktionen im Einzelnen

### Zahlungseingang einer Vorkasse bestätigen
- **So geht es:** Reiter **Vorkasse Halle**: bei einer Buchung mit **Zahlung offen bis …** auf **Zahlungseingang bestätigen**, eine Begründung eintragen (z. B. „bar beim Hallenwart“) → **Bestätigen**. Den Knopf gibt es auch in den Details der Buchung in der [Platzverwaltung](kapitel:tco-platzverwaltung).
- **Wer darf:** wer *Online-Zahlung einrichten* darf. Die Liste sehen alle mit *Online-Zahlungen ansehen*.
- **Danach:** Die Buchung gilt und wird nicht mehr freigegeben. Abgerechnet wird sie wie jede andere über die App „Rechnungen verwalten“; online bezahlen kann der Kunde sie nicht mehr. Erkennt das Portal später doch eine SumUp-Zahlung, die es schon abgeschrieben hatte, bezahlt sie diese Buchung – solange du sie noch nicht abgerechnet hast.

### Zahlung prüfen
- **So geht es:** Reiter **Online-Zahlungen**: **Prüfen** in der Zeile. In den Details der Buchung in der Platzverwaltung heißt der Knopf **Zahlung prüfen**.
- **Wer darf:** alle mit *Online-Zahlungen ansehen*.
- **Danach:** Das Portal fragt den Stand sofort beim Anbieter ab, auch bei einer fehlgeschlagenen oder abgelaufenen Zahlung. Ist sie bezahlt, wird sie gleich verbucht.

### Klärungsfall erledigen
- **So geht es:** Reiter **Online-Zahlungen**, **Stand** auf **zu klären** (dorthin führt auch **Online-Zahlung klären** im Arbeitsvorrat). **Erneut verbuchen** versucht die Zuordnung noch einmal. Oder du erstattest bei SumUp bzw. PayPal und wählst danach **Geklärt**.
- **Wer darf:** wer *Online-Zahlung einrichten* darf.
- **Danach:** Klappt **Erneut verbuchen**, entstehen Rechnung und Buchung wie beim Zahlungseingang und der Kunde bekommt „Zahlung erhalten“. Bei einer freigegebenen Stunde klappt es, wenn sie für dieselbe Person neu gebucht ist. Trag sie sonst vorher in der Platzverwaltung ein.
- **Nur die Buchung fehlt:** Steht dort, dass nur die Buchung fehlt (z. B. kein Verrechnungskonto), bleibt die Stunde reserviert und der Kunde bekommt keine Absage. Berichtige die Einstellung unter **Einstellungen → Finanzen → Online-Zahlung** und wähle **Sichern**; das Portal bucht dann selbst nach.

### Zeitraum anzeigen
- **So geht es:** **Von** und **Bis** wählen (Vorgabe: die letzten 30 Tage, höchstens ein Jahr auf einmal) → **Anzeigen**.
- **Wer darf:** alle mit *Online-Zahlungen ansehen* (üblich: Kassenwart, Vorstand, FI, Sollstellung).
- **Danach:** Die Tabelle zeigt die gespeicherten SumUp-Transaktionen und die Belege des Portals im Zeitraum. SumUp wird dabei nicht gefragt.

### Von SumUp abholen
- **So geht es:** Zeitraum wählen → **Von SumUp abholen**. Der Knopf erscheint nur, wenn SumUp unter **Administration → Schnittstellen → Online-Zahlung** eingerichtet ist.
- **Wer darf:** alle mit *Online-Zahlungen ansehen*. Der API-Schlüssel muss bei SumUp Transaktionen lesen dürfen, sonst meldet SumUp einen Berechtigungsfehler. Für Gebühren und Auszahlungstag braucht er zusätzlich das Recht für Auszahlungen (*payouts.read*); fehlt es, holt das Portal trotzdem die Transaktionen und nennt den Grund in der Meldung.
- **Danach:** Neue Transaktionen werden gespeichert, bekannte bekommen ihren neuen Stand (z. B. fehlgeschlagen oder erstattet). Dazu kommen die Auszahlungen mit Gebühr je Zahlung. Die Meldung sagt, wie viele neu sind. Gebucht wird nichts. Bei sehr vielen Transaktionen bittet die Meldung, einen kürzeren Zeitraum abzuholen.

### Filtern und Varianten
- **So geht es:** Oben **Quelle**, **Abgleich** (z. B. **Zu klären** = nur bei SumUp, nur im Portal oder bezahlt und nicht verbucht) und **Stand** (Vorgabe: nur erfolgreiche) wählen; dazu Filter und Sortierung im Spaltenkopf. Die Auswahl als Variante sichern, z. B. „Theke zu klären“.
- **Wer darf:** alle mit *Online-Zahlungen ansehen*; Varianten für alle nur mit *Einstellungen bearbeiten*.
- **Danach:** Die Tabelle und die **Summe der angezeigten** passen sich an.

### Auswertung über mehrere Jahre
- **So geht es:** **Auswertung**.
- **Wer darf:** alle mit *Zahlungsauswertung ansehen* (sonst fehlt der Knopf).
- **Danach:** Die [Zahlungsauswertung](kapitel:tco-zahlungsauswertung) öffnet sich mit Kacheln und Diagrammen über die letzten Jahre. Ein Klick dort auf ein Jahr, einen Monat oder **Zu klären** führt mit Zeitraum und Filter hierher zurück.

### CSV-Export
- **So geht es:** **CSV-Export**.
- **Wer darf:** alle mit *Online-Zahlungen ansehen*.
- **Danach:** Du bekommst alle Zahlungen des Zeitraums als CSV-Datei für Excel (Semikolon, Komma als Dezimalzeichen), mit Abgleich und Hinweis.

## Gut zu wissen

- Eine Online-Zahlung **nur bei SumUp** mit „TC Oberthal – Halle …“ gehört zu einem Zahlversuch im Reiter **Online-Zahlungen**. Such ihn dort und wähle **Prüfen**.
- Eine Zahlung **nur bei SumUp** an der Theke erfasst der Thekendienst nach (Sofort kassieren, Zahlart *Karte*); beim nächsten Anzeigen ist sie zugeordnet.
- Die Auszahlung von SumUp auf das Vereinskonto (Sammelgutschrift, meist wöchentlich) bucht der **Bankimport** in den FI-Belegen. Er teilt sie mit den abgeholten Auszahlungen automatisch auf: Kartenzahlungen der Theke, Online-Zahlungen und Gebühren. Die Konten stehen in **Einstellungen → Kontenfindung**.
- Gespeichert werden keine Kartennummern, nur Kartentyp, Betrag, Stand, Transaktionscode und der SumUp-Benutzer, der kassiert hat.
- Der Job **SumUp-Zahlungen abholen** steht unter **Administration → Jobs**. Er holt ab der jüngsten gespeicherten Transaktion mit drei Tagen Überlappung, beim ersten Lauf die letzten 90 Tage.
