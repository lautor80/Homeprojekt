---
titel: Zahlungsauswertung
teil: 5
reihenfolge: 36
apps: /tco/zahlungsauswertung
fuer: Kassenwart, Vorstand
stand: 2026-12-29
---
Die **Zahlungsauswertung** zeigt die Karten- und Online-Zahlungen des Vereins über **mehrere Jahre**: wie viel eingegangen ist, wie sich das laufende Jahr gegenüber dem Vorjahr entwickelt, wofür und wie bezahlt wurde und wie viele Zahlungen noch zu klären sind. Sie rechnet mit denselben Daten und demselben Abgleich wie [Zahlungen](kapitel:tco-zahlungen) – nur über beliebig viele Jahre statt höchstens eines.

Du findest die App im Menü unter **Finanzen → Zahlungsauswertung** oder in **Zahlungen** über den Knopf **Auswertung**.

Die Auswertung liest nur, was im Portal gespeichert ist. SumUp wird dabei nicht gefragt. Ältere SumUp-Daten holst du in **Zahlungen** mit **Von SumUp abholen** nach – dort weiter höchstens ein Jahr auf einmal.

## Die Seite auf einen Blick

| Bereich | Was du dort findest |
| --- | --- |
| **Kopf rechts** | **Von** und **Bis** (Jahre), **Quelle** (alle, SumUp, PayPal, Theke), Umschalter **Euro** / **Anzahl**, Knopf **Zahlungen** |
| **Hinweis** | erscheint, wenn SumUp-Transaktionen erst ab einem Tag im gewählten Zeitraum gespeichert sind |
| **Kacheln** | **Eingang netto**, **… bis heute** (bzw. **… gesamt**), **Zahlungen**, **Erstattet**, **Zuordnungsquote**, **Zu klären** |
| **Eingang netto je Jahr nach Quelle** | Säulen je Jahr, gestapelt nach SumUp, PayPal und Theke |
| **Jahre im Vergleich** | Tabelle je Jahr mit Zahlungen, Erstattet, Netto, Ø je Zahlung, Zuordnung, Zu klären und SumUp-Datenstand |
| **Eingang netto je Monat nach Quelle** | Säulen je Monat; die gestrichelte Linie ist der gleiche Monat im Vorjahr |
| **Wofür wurde bezahlt?** | Theke, Hallenrechnung, Hallenbuchung (Vorkasse), Teilnahmegebühr, Gutschein-Kauf, ohne Beleg im Portal – je Jahr, Summe und Anteil |
| **Wie wurde bezahlt?** | Kartenterminal, Karte (Theke), Online (Jetzt bezahlen), Online, … – je Jahr, Summe und Anteil |
| **Eingang netto je Wochentag** | an welchen Tagen am meisten bezahlt wird |

| Kachel | Inhalt |
| --- | --- |
| **Eingang netto** | Summe aller erfolgreichen Zahlungen im Zeitraum minus Erstattungen; unten der Durchschnitt je Jahr |
| **2026 bis heute** | das letzte Jahr des Zeitraums vom 01.01. bis heute, mit Veränderung gegenüber dem Vorjahr bis zum gleichen Tag. Liegt das Jahr in der Vergangenheit, heißt sie **… gesamt** und vergleicht ganze Jahre |
| **Zahlungen** | Zahl der erfolgreichen Zahlungen, unten der Durchschnittsbetrag |
| **Erstattet** | Erstattungen und Rückbuchungen, unten ihr Anteil am Eingang |
| **Zuordnungsquote** | Anteil der geprüften Zahlungen, zu denen es den Beleg im Portal gibt (zugeordnet oder von PayPal bestätigt). Grün ab 95 %, orange ab 80 %, sonst rot |
| **Zu klären** | Zahlungen *nur bei SumUp*, *nur im Portal* oder *bezahlt – zu klären*, unten die Jahre, in denen sie liegen |

## Funktionen im Einzelnen

### Jahre und Quelle wählen
- **So geht es:** Oben rechts **Von** und **Bis** wählen (bis zu 15 Jahre), dazu bei Bedarf eine **Quelle**. Die Seite rechnet sofort neu. Ohne Auswahl zeigt sie die letzten fünf Jahre, in denen es Zahlungen gibt.
- **Wer darf:** alle mit *Zahlungsauswertung ansehen*. Rollen, die **Zahlungen** sehen dürfen, haben es von Anfang an.
- **Danach:** Kacheln, Diagramme und Tabellen zeigen nur noch diese Jahre und diese Quelle. Liegt **Von** nach **Bis**, wird das andere Jahr mitgezogen.

### Euro oder Anzahl
- **So geht es:** Umschalter **Euro** / **Anzahl** oben rechts.
- **Wer darf:** wie oben.
- **Danach:** Die Diagramme und die Tabellen **Wofür** und **Wie** zeigen Nettobeträge oder die Zahl der Zahlungen. Die Kachel **… bis heute** vergleicht dann die Anzahl. Die übrigen Kacheln bleiben gleich.

### Ins Detail springen
- **So geht es:** In **Eingang netto je Jahr** auf eine Säule klicken, in **Jahre im Vergleich** auf ein Jahr oder die Zahl unter **Zu klären**, in **Eingang netto je Monat** auf einen Monat, oder auf die Kachel **… bis heute** bzw. **Zu klären**.
- **Wer darf:** nur wer zusätzlich *Online-Zahlungen ansehen* hat; ohne dieses Recht fehlen die Absprünge und der Knopf **Zahlungen**.
- **Danach:** **Zahlungen** öffnet sich mit diesem Jahr bzw. Monat und der gewählten Quelle; über **Zu klären** ist der Filter **Abgleich: Zu klären** schon gesetzt. Dort siehst du die einzelnen Zahlungen und kannst sie mit **Von SumUp abholen** aktualisieren oder als CSV exportieren.

### Ältere SumUp-Daten nachholen
- **So geht es:** Im Hinweis oben auf **Zahlungen** klicken (öffnet das Jahr vor dem ersten gespeicherten Tag) → **Von SumUp abholen**. Für jedes weitere Jahr in **Zahlungen** **Von** und **Bis** auf das Jahr setzen und erneut abholen.
- **Wer darf:** alle mit *Online-Zahlungen ansehen*; SumUp muss unter **Administration → Schnittstellen → Online-Zahlung** eingerichtet sein.
- **Danach:** Die Transaktionen sind gespeichert. In der Auswertung steht das Jahr unter **SumUp** dann auf *vollständig*, und die Kartenzahlungen der Theke werden gegen SumUp geprüft.

## Gut zu wissen

- Gezählt werden nur erfolgreiche Zahlungen. Fehlgeschlagene und abgebrochene Zahlungen tauchen nirgends auf, Erstattungen mindern den Nettobetrag.
- **Theke** in den Diagrammen sind Thekenbelege mit Zahlart *Karte* oder *PayPal*, zu denen es keine SumUp-Zahlung gibt. Hat der Kartenleser die Zahlung erfasst, steht sie unter **SumUp** und unter **Wofür** bei **Theke**.
- **SumUp** in **Jahre im Vergleich**: *vollständig* = ab dem 01.01. gespeichert, *teilweise* = erst ab einem Tag im Jahr, *keine* = nichts gespeichert. Vor dem ersten gespeicherten Tag wird nicht gegen SumUp abgeglichen; diese Zahlungen gelten als *nicht geprüft* und zählen weder in die Zuordnungsquote noch unter **Zu klären**.
- Erstattungen von SumUp sind wie in **Zahlungen** ein Klärfall (*nur bei SumUp*), zählen aber nicht in die Zuordnungsquote.
- Ein Thekenbeleg, dessen Kartenzahlung vermutlich an einem Nachbartag steht (gleicher Betrag, höchstens drei Tage Abstand), zählt als Klärfall, aber nicht noch einmal als Eingang.
- Bargeld und Banküberweisungen stehen nicht hier, sondern in **Einnahmen und Ausgaben** und in den **FI-Belegen**.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Die App fehlt im Menü | Das Recht *Zahlungsauswertung ansehen* fehlt – ein Administrator gibt es in der Rollenpflege (Bereich Finanzen). |
| Klick auf ein Jahr tut nichts | Das Recht *Online-Zahlungen ansehen* fehlt – ohne es gibt es keinen Absprung in **Zahlungen**. |
| Ein Jahr zeigt keine SumUp-Zahlungen | Für das Jahr sind keine Transaktionen gespeichert (Spalte **SumUp**: *keine*). In **Zahlungen** das Jahr wählen und **Von SumUp abholen**. |
| **Zu klären** ist hoch | Auf die Zahl klicken und in **Zahlungen** nacherfassen; Thekenbelege mit falscher Zahlart korrigiert der Thekendienst. |
| „Bitte höchstens 15 Jahre auf einmal auswerten.“ | **Von** und **Bis** näher zusammenlegen. |
