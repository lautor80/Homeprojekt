---
titel: Onlinezahlungen (SumUp, PayPal, Theke)
teil: 5
reihenfolge: 35
apps: /tco/zahlungen
fuer: Kassenwart, Vorstand
stand: 2026-12-31
---
In **Onlinezahlungen** siehst du alle Karten- und Online-Zahlungen des Vereins: was am **SumUp-Kartenleser** an der Theke kassiert wurde, was Mitglieder und Hallennutzer mit **Jetzt bezahlen** über SumUp oder PayPal bezahlt haben, und wer eine Hallenstunde reserviert, aber noch nicht bezahlt hat (**Vorkasse**). Die App sagt dir bei jeder Zahlung, ob etwas zu tun ist und was.

Du findest die App im Menü unter **Finanzen → Onlinezahlungen**. Bis zum 29.12.2026 waren das zwei Apps: **Zahlungen** und **Zahlungsauswertung**. Suchst du nach einem der alten Namen, findest du die neue App.

Die App hat zwei Reiter:

- **Zahlungen**: eine Liste mit allen Zahlungen, rechts der nächste Schritt und der Weg des Geldes.
- **Auswertung**: Summen und Vergleich über mehrere Jahre.

Die Zahlungen des SumUp-Kontos werden **im Portal gespeichert**. Der Job **SumUp-Zahlungen abholen** holt sie jede Stunde. Bargeld und Banküberweisungen stehen nicht hier, sondern in **Kasse zählen** (Theke) und in den **FI-Belegen**.

## Die Seite auf einen Blick

![Onlinezahlungen am Rechner: Kacheln „Zu klären“, „Wartet auf Zahlung“, „Unterwegs zur Bank“ und „Alle im Zeitraum“, darunter die Liste, rechts der nächste Schritt und der Weg des Geldes (erfundene Daten)](bilder/onlinezahlungen-klaeren.png)

| Bereich | Inhalt |
| --- | --- |
| **Oben** | Reiter **Zahlungen** und **Auswertung**, **Zeitraum** (Vorgabe: letzte 30 Tage), **Wofür** (Halle, Theke, Sonstige) |
| **Kacheln** | was zu tun ist; ein Klick zeigt die Zahlungen dazu |
| **Suche** | nach Name, Betrag, Belegnummer oder Transaktionscode |
| **Liste** | **Wann**, **Betrag**, **Wofür**, **Weg**, **Stand**; über den Spaltenkopf sortieren und filtern |
| **Rechts** | der **nächste Schritt** mit den passenden Knöpfen, der **Kontakt** der Person, der **Weg des Geldes** und die Einzelheiten (Gebühr, Karte, Transaktion, Beleg) |

| Kachel | Bedeutung |
| --- | --- |
| **Zu klären** | Etwas passt nicht zusammen. Hier fängst du an. |
| **Wartet auf Zahlung** | Die Bezahlseite ist offen oder eine Hallenstunde ist nur reserviert. Du musst nichts tun. |
| **Unterwegs zur Bank** | bezahlt, aber von SumUp noch nicht auf das Vereinskonto überwiesen |
| **Alle im Zeitraum** | alles, was im gewählten Zeitraum bezahlt wurde, mit den Summen für Halle, Theke, Sonstige, Erstattungen und Gebühren |

Die ersten drei Kacheln zeigen **immer alle** Fälle, egal welcher Zeitraum gewählt ist. So bleibt nichts Älteres liegen. **Sonstige** sind Teilnahmegebühren und Gutscheine.

## Am Handy

![Onlinezahlungen am Handy: Kacheln zum Wischen und Zahlungen als Karten (erfundene Daten)](bilder/onlinezahlungen-handy.png)

Tippe auf eine Zahlung. Dann siehst du den nächsten Schritt und die Einzelheiten. **Zur Liste** führt zurück.

## Der Weg des Geldes

![Einzelheiten einer Zahlung: vier Stationen von „Bezahlt“ bis „In FI gebucht“ (erfundene Daten)](bilder/onlinezahlungen-weg.png)

| Station | Erledigt, wenn … |
| --- | --- |
| **Bezahlt** | SumUp oder PayPal die Zahlung bestätigt hat |
| **Beleg im Portal** | es dazu eine Rechnung, einen Gutschein oder einen Thekenbeleg gibt |
| **Auf dem Vereinskonto** | SumUp das Geld ausgezahlt hat, mit Datum |
| **In FI gebucht** | der FI-Beleg da ist; der Knopf **FI-Beleg** öffnet ihn |

Die Reihenfolge folgt der Buchung: Bucht das Portal schon bei der Zahlung (Online-Zahlung oder Kartenleser, auf 1360 Geldtransit), steht **In FI gebucht** vor **Auf dem Vereinskonto**. Das Geld ist dann noch bei SumUp. Bucht erst der Bankimport der Auszahlung, steht **In FI gebucht** am Ende.

Ein orange Dreieck zeigt, wo etwas fehlt.

## Von der Buchung bis zum FI-Beleg: der zeitliche Ablauf einer Vorkasse

Lies das Bild von oben nach unten. Orange sind die Jobs, die im Hintergrund laufen, schwarz die Buchungen in den [FI-Belegen](kapitel:tco-fi-belege).

![Zeitlicher Ablauf Vorkasse: Reservierung, Online-Zahlung, Buchung 1360 an 8003, Auszahlung von SumUp, Bankimport mit Buchung von 1200 und 4970 an 1360](bilder/vorkasse-zeitablauf.png)

- **Bezahlt:** Sobald SumUp die Zahlung bestätigt, legt das Portal die Rechnung an, setzt sie auf bezahlt und schickt dem Kunden die E-Mail **Zahlung erhalten – Platz gebucht** mit der Rechnung. Kurz danach liegt die Rechnung in Paperless und hängt als Beleg an der FI-Buchung.
- **Karte abgelehnt:** Der Kunde kann es auf derselben Bezahlseite noch einmal versuchen. Das Portal wartet, solange die Seite gültig ist (30 Minuten), und übernimmt den zweiten Versuch.
- **Seite zu früh geschlossen:** Der Job **Online-Zahlungen prüfen** fragt alle 10 Minuten bei SumUp nach. Eine bestätigte Zahlung wird trotzdem gebucht.
- **Ohne Bankzugang:** Statt des Abrufs um 06:30 liest du den Kontoauszug im Bankimport ein.
- **Zwei Belege:** einer bei der Zahlung, einer bei der Auszahlung. Beide tragen die Rechnungsnummer und die Referenz **TCO-OZ-…**.

## So wird eine Vorkasse gebucht (T-Konten)

Jede Online-Zahlung ist auf **1360 Geldtransit** ein eigener Posten mit ihrer Rechnungsnummer: einmal eingebucht, einmal ausgeglichen. Der Saldo von 1360 zeigt, wie viel bezahlt, aber noch nicht ausgezahlt ist. In der [Vereinsübersicht](kapitel:tco-uebersicht-cockpits) und in [Einnahmen und Ausgaben](kapitel:tco-finanzen-uebersicht) zählt er zum Geldbestand.

![Buchungsbeispiel in T-Konten: drei Vorkassen einzeln auf Geldtransit 1360 an Hallenmiete 8003, die Auszahlung gleicht jede mit ihrer Rechnungsnummer aus, dazu eine Kartenzahlung der Theke und die Gebühr, Geldtransit danach 0 € (erfundene Beträge)](bilder/vorkasse-t-konten.png)

- **Reserviert:** Solange nicht bezahlt ist, wird nichts gebucht. Verfällt die Reservierung, bleibt es dabei.
- **Bezahlt:** Das Portal legt die Rechnung an, setzt sie auf bezahlt und bucht selbst: Verrechnungskonto (im Beispiel 1360 Geldtransit) an 8003 Hallenmiete.
- **Ausgezahlt:** Kommt die Sammelgutschrift von SumUp, schlägt der Bankimport der [FI-Belege](kapitel:tco-fi-belege) je Zahlung eine eigene Zeile auf 1360 vor. Danach ist jede enthaltene Zahlung ausgeglichen. Welche noch offen ist, siehst du auf dem Konto 1360 mit dem Filter **Offen**.
- **Buchung fehlte:** Ist eine ausgezahlte Zahlung noch nicht auf 1360 gebucht, holt das Portal das beim Buchen der Auszahlung nach, mit dem Tag der Zahlung. Ist dieser Monat schon abgeschlossen, gilt der Tag der Auszahlung und an der Buchung steht eine Notiz.
- **Erstattet:** Erstatte bei SumUp. Mit der Auszahlung steht jede Erstattung als eigene Zeile auf 1360, und das Portal nimmt den Erlös auf dem ursprünglichen Konto zurück: bei einer Vorkasse auf der Hallenmiete, bei einem online gekauften Gutschein auf dem Konto des Gutscheins, bei einer Kartenzahlung im Clubhaus auf 8005. Storniere die Buchung der Zahlung nicht zusätzlich.
- **PayPal:** Die Auszahlung von PayPal buchst du von Hand. Schreib die Referenz **TCO-OZ-…** in den Text der Position auf 1360, dann ist die Zahlung ausgeglichen.
- **Zahlungseingang von Hand bestätigt (bar):** Die Stunde kommt auf eine normale Rechnung, die Zahlung buchst du auf 1000 Kasse an 8003.

Bei Vorkasse wird kein Gutschein verrechnet. Wie ein Gutschein gebucht wird, steht unter [Hallenschlüssel und Gutscheine](kapitel:tco-schluessel-gutscheine).

## Zahlungen klären

![Karte und Thekenbeleg passen vermutlich zusammen: „Zuordnen“ und „Erledigt …“ (erfundene Daten)](bilder/onlinezahlungen-zuordnen.png)

| Stand | Was ist los? | Was tust du? |
| --- | --- | --- |
| **Beleg fehlt** | Am Kartenleser kassiert, an der Theke aber nicht erfasst | Beleg an der Theke nacherfassen (Zahlart *Karte*) oder zuordnen |
| **Zahlung fehlt** | An der Theke als *Karte* kassiert, bei SumUp gibt es aber keine Zahlung über diesen Betrag | Zahlart im Verzehrbuch prüfen (war es bar?) oder zuordnen |
| **Nicht verbucht** | Online bezahlt, das Portal konnte das Geld aber nicht zuordnen. Der Grund steht rechts. | **Erneut verbuchen**, oder bei SumUp bzw. PayPal erstatten und **Geklärt** wählen |
| **Buchung fehlt** | Rechnung ist bezahlt, nur die FI-Buchung klappte nicht (z. B. kein Verrechnungskonto) | Einstellung unter **Einstellungen → Finanzen → Online-Zahlung** berichtigen; das Portal bucht dann selbst nach |
| **Erstattung prüfen** | Bei SumUp wurde Geld zurückgegeben | prüfen, ob Rechnung oder Beleg noch stimmt, dann **Erledigt …** |

Eine Kartenzahlung findet ihren Thekenbeleg von selbst, wenn Betrag und Tag gleich sind. Kartenzahlungen aus der Zeit, bevor die Theke im Portal genutzt wurde, sind nicht zu klären.

## Die Person hinter der Zahlung erreichen

![Kontakt einer Person am Handy: Telefon, E-Mail und Anschrift, darunter „WhatsApp“, „E-Mail“, „Ändern“ und „Zum Hallenkunden“ (erfundene Daten)](bilder/onlinezahlungen-kontakt.png)

Unter dem Betrag stehen Telefon, E-Mail und Anschrift. So fragst du zum Beispiel nach, wenn jemand eine Stunde reserviert, aber noch nicht bezahlt hat.

## Funktionen im Einzelnen

### Person per WhatsApp oder E-Mail anschreiben
- **So geht es:** Zahlung wählen → **WhatsApp** oder **E-Mail**. Zum Anrufen tippst du auf die Telefonnummer.
- **Wer darf:** bei Mitgliedern alle mit *Mitglieder anzeigen*, bei Hallenkunden alle mit *Rechnungen verwalten anzeigen*, jeweils zusätzlich zu *Online-Zahlungen ansehen*.
- **Danach:** WhatsApp oder dein E-Mail-Programm öffnet sich mit Anrede, Betrag und Zweck. Du ergänzt den Text und sendest selbst. **WhatsApp** erscheint nur mit einer Handynummer, **E-Mail** nur mit einer Adresse. Das Portal protokolliert diese Nachrichten nicht.

### Kontaktdaten ändern
- **So geht es:** Zahlung wählen → **Ändern** → Daten berichtigen → **Sichern**.
- **Wer darf:** bei Mitgliedern, wer Mitglieder bearbeiten darf; bei Hallenkunden, wer in *Rechnungen verwalten* bearbeiten darf.
- **Danach:** Die Daten gelten im ganzen Portal, auch für Rechnungen. Die E-Mail-Adresse für die Anmeldung ändert sich dabei nicht. Bearbeitet gerade jemand anderes das Mitglied, siehst du einen Hinweis.

### Zur Person springen
- **So geht es:** Zahlung wählen → **Zum Mitglied** oder **Zum Hallenkunden**.
- **Wer darf:** wer die Kontaktdaten sehen darf.
- **Danach:** Es öffnet sich die Person in [Mitglieder](kapitel:tco-mitglieder) oder in [Rechnungen verwalten](kapitel:tco-hallenabrechnung) mit ihren Buchungen und Rechnungen.

### Kartenzahlung und Thekenbeleg zuordnen
- **So geht es:** **Zu klären** → Zahlung wählen. Gibt es ein Gegenstück mit gleichem Betrag, das höchstens 14 Tage entfernt ist, steht rechts **Passt vermutlich zusammen**. Bei mehreren wählst du das richtige aus → **Zuordnen**.
- **Wer darf:** wer *Online-Zahlung einrichten* darf. Die Liste sehen alle mit *Online-Zahlungen ansehen*.
- **Danach:** Beide Fälle sind erledigt und stehen als eine Zahlung in der Liste. Der Betrag zählt nur einmal.

### Fall von Hand abhaken
- **So geht es:** **Zu klären** → Zahlung wählen → **Erledigt …** → kurz begründen (z. B. „war bar, Beleg storniert“) → **Erledigt**.
- **Wer darf:** wer *Online-Zahlung einrichten* darf.
- **Danach:** Der Fall ist nicht mehr zu klären. Der Grund steht rechts, mit Name und Tag. Gebucht wird dabei nichts. **Zurücknehmen** macht das Zuordnen oder Abhaken rückgängig; du findest den Fall dafür unter **Alle im Zeitraum**.

### Online-Zahlung verbuchen oder als geklärt vermerken
- **So geht es:** **Zu klären** → Zahlung mit **Nicht verbucht** wählen (dorthin führt auch **Online-Zahlung klären** im Arbeitsvorrat). **Erneut verbuchen** versucht die Zuordnung noch einmal. Oder du erstattest bei SumUp bzw. PayPal und wählst danach **Geklärt**.
- **Wer darf:** wer *Online-Zahlung einrichten* darf.
- **Danach:** Klappt **Erneut verbuchen**, entstehen Rechnung und Buchung wie beim Zahlungseingang, und der Kunde bekommt „Zahlung erhalten“. War die Stunde schon freigegeben, trag sie vorher in der [Platzverwaltung](kapitel:tco-platzverwaltung) für dieselbe Person neu ein.

### Zahlungseingang einer Vorkasse bestätigen
- **So geht es:** **Wartet auf Zahlung** → Hallenstunde wählen → **Zahlungseingang bestätigen**, Begründung eintragen (z. B. „bar beim Hallenwart“) → **Bestätigen**. Den Knopf gibt es auch in den Details der Buchung in der [Platzverwaltung](kapitel:tco-platzverwaltung).
- **Wer darf:** wer *Online-Zahlung einrichten* darf.
- **Danach:** Die Buchung gilt und wird nicht mehr freigegeben. Abgerechnet wird sie wie jede andere über **Rechnungen verwalten**; online bezahlen kann der Kunde sie nicht mehr. Kommt später doch noch eine SumUp-Zahlung an, bezahlt sie diese Buchung, solange du sie noch nicht abgerechnet hast.

### Zahlung prüfen
- **So geht es:** **Wartet auf Zahlung** → Zahlung wählen → **Prüfen**. Fehlgeschlagene und abgelaufene Versuche findest du unter **Alle im Zeitraum** mit dem Haken **auch nicht bezahlte**.
- **Wer darf:** alle mit *Online-Zahlungen ansehen*.
- **Danach:** Das Portal fragt den Stand sofort beim Anbieter ab. Ist bezahlt, wird gleich verbucht. Bei SumUp fragt das Portal nicht bezahlte Versuche sieben Tage lang jede Stunde selbst noch einmal ab.

### Zeitraum wählen und suchen
![Alle Zahlungen im Zeitraum mit den Summen für Halle, Theke und Sonstige (erfundene Daten)](bilder/onlinezahlungen-alle.png)
- **So geht es:** **Alle im Zeitraum**, dann oben **Zeitraum** wählen, z. B. **Letzter Monat** oder **Eigener Zeitraum** (höchstens ein Jahr). Dazu bei Bedarf **Wofür** und die Suche.
- **Wer darf:** alle mit *Online-Zahlungen ansehen* (üblich: Kassenwart, Vorstand, FI, Sollstellung).
- **Danach:** Die Liste zeigt die gespeicherten Zahlungen. SumUp wird dabei nicht gefragt.

### Von SumUp abholen
- **So geht es:** Zeitraum wählen → **Von SumUp abholen**. Der Knopf erscheint nur, wenn SumUp unter **Administration → Schnittstellen → Online-Zahlung** eingerichtet ist. Fährst du mit der Maus darüber, siehst du, wann zuletzt abgeholt wurde.
- **Wer darf:** alle mit *Online-Zahlungen ansehen*. Der API-Schlüssel muss bei SumUp Transaktionen lesen dürfen. Für Gebühren und Auszahlungstag braucht er zusätzlich das Recht für Auszahlungen (*payouts.read*).
- **Danach:** Neue Zahlungen werden gespeichert, bekannte bekommen ihren neuen Stand (z. B. erstattet). Die Meldung sagt, wie viele neu sind. Gebucht wird nichts.

### CSV-Export
- **So geht es:** **CSV-Export**.
- **Wer darf:** alle mit *Online-Zahlungen ansehen*.
- **Danach:** Du bekommst alle Zahlungen des Zeitraums als CSV-Datei für Excel (Semikolon, Komma als Dezimalzeichen).

### Zur bisherigen Ansicht wechseln
- **So geht es:** **Bisherige Ansicht** oben rechts. Zurück geht es mit **Neue Ansicht**.
- **Wer darf:** alle, die die App sehen.
- **Danach:** Das Portal merkt sich deine Wahl auf allen Geräten. In der bisherigen Ansicht gibt es die Reiter **Alle Zahlungen**, **Vorkasse Halle** und **Online-Zahlungen** und den Knopf **Auswertung**. Die Daten sind dieselben.

## Auswertung über mehrere Jahre

![Reiter „Auswertung“: Kacheln, Eingang je Jahr nach Halle, Theke und Sonstige, Aufteilung und Jahre im Vergleich (erfundene Daten)](bilder/onlinezahlungen-auswertung.png)

| Bereich | Inhalt |
| --- | --- |
| **Eingang** | bezahlt minus erstattet, mit dem Vergleich zum Vorjahr bis zum gleichen Tag |
| **Zahlungen** | Zahl der erfolgreichen Zahlungen und der Schnitt je Zahlung |
| **Gebühren** | SumUp-Gebühren, soweit schon ausgezahlt; sie sind im Eingang nicht abgezogen |
| **Zu klären** | offene Fälle in den gewählten Jahren |
| **Eingang je Jahr / Monat** | Säulen für Halle, Theke und Sonstige; bei **Monate** zeigt die gestrichelte Linie den gleichen Monat im Vorjahr |
| **Aufteilung** | die letzten drei Jahre nach **Wofür** oder **Zahlweg**, dazu der Anteil |
| **Jahre im Vergleich** | je Jahr Zahlungen, Eingang, Erstattungen, Gebühren, Anteil mit Beleg und offene Fälle |

### Jahre, Zweck und Anzahl wählen
- **So geht es:** Oben **Zeitraum** (letzte 5 Jahre, alle Jahre oder ein einzelnes Jahr), **Wofür** und **Euro** oder **Anzahl** wählen. **Jahre** und **Monate** schaltest du am Diagramm um.
- **Wer darf:** alle mit *Zahlungsauswertung ansehen*. Ohne *Online-Zahlungen ansehen* siehst du nur diesen Reiter.
- **Danach:** Die Seite rechnet sofort neu.

### Zahlungen hinter einer Säule ansehen
- **So geht es:** Auf eine Säule, ein Jahr in der Tabelle oder die Kacheln **Eingang** und **Zu klären** klicken.
- **Wer darf:** wer beide Reiter sehen darf.
- **Danach:** Der Reiter **Zahlungen** öffnet sich mit diesem Zeitraum.

### Ältere SumUp-Zahlungen nachholen
- **So geht es:** Steht oben „SumUp-Zahlungen sind erst ab … gespeichert“: im Reiter **Zahlungen** einen eigenen Zeitraum davor wählen (höchstens ein Jahr) → **Von SumUp abholen**. Für weitere Jahre wiederholen.
- **Wer darf:** alle mit *Online-Zahlungen ansehen*.
- **Danach:** Die Auswertung rechnet mit diesen Zahlungen.

## Gut zu wissen

- **Nach der Freigabe bezahlt:** Hat der Kunde dieselbe Hallenstunde inzwischen neu gebucht, bezahlt das Geld die neue Buchung. Sonst wird die Zahlung ein Klärfall.
- Die Auszahlung von SumUp auf das Vereinskonto (Sammelgutschrift, meist wöchentlich) bucht der **Bankimport** in den [FI-Belegen](kapitel:tco-fi-belege). Er gleicht damit jede enthaltene Zahlung auf 1360 aus und bucht die Gebühren.
- **Kartenleser:** Jede Kartenzahlung bucht das Portal am Zahltag 1360 an 8005, spätestens eine Stunde nach der Zahlung. Brichst du sie bei SumUp noch vor der Auszahlung ab, storniert das Portal die Buchung. Zahlungen über einen Zahlungslink bucht es nicht von selbst.
- Die Konten stehen in **Einstellungen → Kontenfindung**.
- Steht ein Thekenbeleg höchstens drei Tage neben einer Kartenzahlung mit gleichem Betrag, ist es vermutlich dasselbe Geld. Es zählt nur einmal als Eingang, auch wenn du noch nicht zugeordnet hast.
- Vor dem ersten gespeicherten SumUp-Tag wird nicht abgeglichen. Diese Zahlungen gelten nicht als Klärfall.
- Gespeichert werden keine Kartennummern, nur Kartentyp, Betrag, Stand, Transaktionscode und der SumUp-Benutzer, der kassiert hat.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Der Reiter **Auswertung** fehlt | Das Recht *Zahlungsauswertung ansehen* fehlt. Ein Administrator gibt es in der Rollenpflege (Bereich Finanzen, App Onlinezahlungen). |
| **Zuordnen**, **Erledigt …** und **Geklärt** fehlen | Dafür brauchst du *Online-Zahlung einrichten*. |
| Der Kontakt fehlt | Zahlungen am Kartenleser und Gäste der Theke sind keiner Person zugeordnet. Sonst fehlt dir das Recht für Mitglieder oder *Rechnungen verwalten*. |
| Gebühr und Auszahlungstag fehlen | Der SumUp-Schlüssel darf Auszahlungen nicht lesen (*payouts.read*). Oben steht dann ein Hinweis. |
| Eine Zahlung vom Kartenleser fehlt | Zeitraum wählen und **Von SumUp abholen**. |
