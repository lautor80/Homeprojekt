---
titel: Hallenabrechnung und Hallen-Lastschrift
teil: 5
reihenfolge: 20
apps: /tco/halle, /tco/hallen-lastschrift
fuer: Kassenwart, Hallenwart
stand: 2026-12-14
---
Aus den Platzbuchungen der Halle entstehen Hallenrechnungen. In der **Hallenabrechnung** ordnest du gespielte Buchungen den Rechnungen zu, ergänzt Positionen, druckst und versendest die Rechnungen und behältst offene Beträge im Blick. In der **Hallen-Lastschrift** ziehst du Rechnungen von Hallenbuchern mit SEPA-Mandat ein.

Du findest beide Apps im Menü unter **Tennishalle**.

![Hallenabrechnung: links die Personen mit Rechnungen und offenen Buchungen, rechts die gewählte Person (Beispiel mit erfundenen Namen)](bilder/hallenabrechnung.png)

## Die Seite auf einen Blick

| Bereich | Was du dort findest |
| --- | --- |
| Kopf rechts | Abgleich mit dem Buchungssystem (Symbol mit den zwei Pfeilen), **Importieren**, **CSV-Datei**, **Automatisch zuordnen**, **Rechnung ohne Buchung**, **Kontrolle Winterhallenrunde**, **Sammelversand**, **Hallenpreise** |
| Filter | **Status** der Rechnungen, **Druckdatum**, **Person / Rechnung**, Schalter **Offene Buchungen**, Kennzahl **Gesamt offen** |
| Links | Liste **Personen**, sortierbar nach **Buchungen**, **Name** oder **Betrag** |
| Rechts | die gewählte Person: Kopfdaten, **Rechnungen**, **Positionen**, **Teilzahlungen**, **Offene Buchungen**, **Irrelevant gesetzte Buchungen** |

Welche Knöpfe du siehst, hängt von deinen Rechten ab (Bearbeiten, Versenden) und davon, welche Funktionen in den Einstellungen eingeschaltet sind.

## Personen finden

- **Status**: nur Personen mit Rechnungen in diesen Status, z. B. **3 – Versendet** für alle offenen Forderungen. Leer = alle.
- **Druckdatum**: nur Rechnungen, die in diesem Zeitraum gedruckt wurden.
- **Person / Rechnung**: Name oder Rechnungsnummer eintippen.
- **Offene Buchungen**: blendet Personen ein, die nur gespielte, noch nicht abgerechnete Buchungen haben.
- **Gesamt offen**: Summe aller offenen Beträge in der Auswahl.

Die Personen sind nach Gruppen geordnet. Jede Zeile zeigt den Namen, den Gesamtbetrag und darunter:

| Zeile | Bedeutung |
| --- | --- |
| Symbol + Rechnungsnummer + Betrag | je Rechnung eine Zeile; das Symbol zeigt den Status (Mauszeiger zeigt ihn als Text). Bei **Teilbezahlt** steht „offen … von …“, ein Klick auf das Symbol zeigt die Zahlungen |
| **n×** + Betrag | n gespielte Buchungen ohne Rechnung und ihr erwarteter Betrag. Rot: beim letzten Import neu hinzugekommen |
| Warnzeichen + Text | ein Problem, das den Versand verhindert, z. B. fehlende E-Mail-Adresse, fehlende Anschrift oder ein Preis, der nicht ermittelt werden konnte |

Klicke eine Person an, um rechts ihre Daten zu öffnen. Mit dem **X** oben rechts schließt du sie wieder.

## Die Person im Detail

Im Kopf stehen **Anschrift**, **E-Mail** und **Telefon** (anklickbar), die Zahl der offenen Rechnungen und Buchungen, **Offene Buchungen**, **Offene Rechnungen** (mit bereits gezahltem Anteil) und der **Gesamtbetrag**. Unter **Bevorzugter Versand** legst du fest, ob die Person ihre Rechnungen per **E-Mail** oder **WhatsApp** bekommt; das ist nur wählbar, wenn E-Mail-Adresse bzw. Handynummer gepflegt sind. Probleme der Person stehen darunter als Hinweis.

### Rechnungen

| Spalte | Inhalt | Was du anklicken kannst |
| --- | --- | --- |
| **Rechnung** | Rechnungsnummer (fett = gerade gewählt) | die Zeile: Positionen der Rechnung anzeigen |
| **Pos.** | Anzahl der Positionen | – |
| **Betrag** | Rechnungsbetrag, darunter „offen …“, „überzahlt …“ oder „vollständig gezahlt“ | – |
| **Erstellt**, **Gedruckt**, **Versendet** | Datum des jeweiligen Schritts | – |
| **Paperless** | Dokumentnummer in Paperless | Nummer: PDF öffnen; bei mehreren Fassungen erst die Liste der Fassungen |
| **Status** | In Bearbeitung, Gedruckt, Versendet, Bezahlt, Teilbezahlt oder Forderung ausgefallen; dahinter rot die Mahnstufe, wenn gemahnt wurde | – |
| **Aktionen** | Symbole, Beschreibung beim Darüberfahren | siehe unten |

Über der Tabelle: **Anlegen** legt eine leere Rechnung an, **Alle offenen per E-Mail** schickt alle noch nicht bezahlten Rechnungen der Person in einer E-Mail.

Die **Aktionen** einer Rechnung:

| Aktion | Wozu |
| --- | --- |
| **Druckvoransicht** | PDF ansehen, ohne etwas zu ändern. In der Voransicht kannst du mit **Drucken und ablegen** direkt drucken |
| **Drucken und in Paperless ablegen** | erzeugt das PDF, legt es in Paperless ab (bei erneutem Druck als neue Fassung desselben Dokuments) und setzt den Status **Gedruckt** |
| **Per E-Mail senden** | öffnet den Versanddialog (siehe unten); „(bevorzugt)“ zeigt den bevorzugten Weg |
| **Per WhatsApp senden** | öffnet WhatsApp mit Nachricht und Link zur Rechnung |
| **E-Mail-Text anzeigen** | zeigt den Text, den die E-Mail hätte; **Im Mailprogramm öffnen** übernimmt ihn in dein eigenes Mailprogramm |
| **Als versendet markieren** | für Rechnungen, die du auf anderem Weg übergeben hast |
| **Gezahlt** | schließt die Rechnung als vollständig bezahlt ab, z. B. bei Barzahlung. Sind laut FI-Belegen noch Beträge offen, sagt der Dialog das |
| **Wieder eröffnen** | macht eine versendete Rechnung wieder änderbar – nur mit Begründung, die als Notiz am Paperless-Dokument landet |

### Positionen

Unter **Positionen zu …** siehst du den Inhalt der gewählten Rechnung mit ihrem Status.

| Spalte | Inhalt |
| --- | --- |
| **Pos.** | Positionsnummer |
| **Art** | Buchung, Abo, Produkt, Gutschrift … |
| **Beschreibung** | Text auf der Rechnung; die Büroklammer öffnet einen verknüpften Beleg |
| **Konto** | Erlöskonto; farbig markiert, wenn es vom Konto des Produkts abweicht |
| **Menge**, **Einzelpreis**, **Betrag** | bei Buchungen über mehrere Preisklassen steht der Preis je Klasse da („1,5 × 18,00 € + 0,5 × 22,00 €“); der Mauszeiger zeigt die Uhrzeiten |
| (Symbole) | **Position ändern** (nur bei von Hand erfassten Positionen) und **Position entfernen** |

- **Position hinzufügen**: Produkt wählen (z. B. Bälle, Pfand, Schlüssel, Gutschrift), Menge und ggf. Text, Preis und Konto. Schlüsselausgabe und -rücknahme schreiben die Schlüsselliste fort. Bei **Sonstiges** sind Text, Preis und Konto frei, der Preis darf negativ sein.
- **Neu nummerieren** zählt die Positionen lückenlos durch.
- **Änderungshistorie** zeigt, wer die Rechnung wann geändert hat.

Eine Rechnung nimmt nur im Status **In Bearbeitung** oder **Gedruckt** Positionen auf. Ist sie versendet, steht dort ein Hinweis; über **Wieder eröffnen** wird sie wieder änderbar. Entfernst du dann eine Position, ist eine Begründung Pflicht.

Unter den Positionen steht der **Paperless**-Block: Dokumentnummer, ein **Freigabelink** (30 Tage gültig, mit Kopiersymbol) und die Notizen am Dokument, z. B. Versandvermerke.

### Teilzahlungen

Sobald zur Rechnung Zahlungen eingegangen sind, erscheint ein eigener Abschnitt mit jeder Zahlung aus den FI-Belegen.

### Offene Buchungen

| Spalte | Inhalt | Was du anklicken kannst |
| --- | --- | --- |
| **Buchung** | Buchungsnummer und Art (Einzel oder Abo) | – |
| **Termin** | Wochentag, Datum, Uhrzeit, darunter der Buchungstext | – |
| **Dauer** | Minuten | – |
| **Betrag** | erwarteter Preis; rot darunter ein Preisfehler | – |
| **Zuordnen zu** | Auswahl **Rechnung wählen …** mit allen änderbaren Rechnungen und **+ Neue Rechnung anlegen**. Vor dem Termin steht dort „erst nach dem Termin“ | Auswahl |
| **Aktionen** | **Abo als Einzelbuchungen abrechnen**, **Wieder als Abo-Serie abrechnen**, **Buchung irrelevant setzen** | Symbole |

Über der Tabelle ordnet **Vergangene zu …** bzw. **Vergangene auf neue Rechnung** alle schon gespielten Buchungen auf einmal zu.

**Irrelevant gesetzte Buchungen** (zum Aufklappen) zeigt Buchungen, die nicht abgerechnet werden sollen, z. B. Trainingszeiten des Vereins. **Wieder offen** holt eine davon zurück.

> Eine Rechnung, die gerade jemand anders bearbeitet, ist für dich gesperrt. Ein Hinweis über den Positionen sagt, wer sie geöffnet hat.

## So entsteht eine Hallenrechnung

1. Neue Buchungen kommen aus dem Buchungssystem. Das Portal gleicht automatisch ab; das Symbol mit den zwei Pfeilen startet den Abgleich von Hand. **EP3 abgeglichen** (grün) heißt: alles da. Fehlen Buchungen, nennt ein Hinweis sie, und du lädst sie mit **Importieren** (Standard: letzte 18 Monate, oder **Ab Datum nachladen**) oder mit **CSV-Datei** aus einem Export nach.
2. Ordne die gespielten Buchungen zu – je Person über **Zuordnen zu** oder für alle über **Automatisch zuordnen**.
3. Ergänze weitere Positionen wie Bälle oder Schlüssel. Gutscheine und Zehnerkarten werden automatisch als Minusposition verrechnet.
4. Drucke und versende die Rechnung, einzeln oder im **Sammelversand**.
5. Die Zahlung kommt über den Bankimport der [FI-Belege](kapitel:tco-fi-belege) und setzt die Rechnung auf **Bezahlt** bzw. **Teilbezahlt**.

```ablauf
Mitglied: Platz buchen und spielen
Kassenwart: Buchungen der Rechnung zuordnen
Kassenwart: Rechnung drucken und versenden
Mitglied: Überweisen oder Lastschrift
Kassenwart: Zahlung im Bankimport buchen
```

## Automatisch zuordnen

Ordnet die Buchungen aller Personen in einem Schritt zu.

![Automatische Zuordnung: Kennzahlen, Filter und je Tag die Personen mit Ziel-Rechnung (Beispiel mit erfundenen Namen)](bilder/halle-automatisch.png)

1. Klicke auf **Automatisch zuordnen**. Oben stehen **Ausgewählt**, **Summe**, **Rechnungen** (neu und ergänzt) und **Preisfehler**.
2. Wähle **Bis heute** oder **Inkl. Zukunft** und filtere nach **Alle**, **Einzel**, **Abo** oder **Fehler**; mit **Kunde suchen** findest du eine Person.
3. **Vorschlag** wählt alle schon gespielten Buchungen ohne Preisfehler, **Alle** und **Keine** setzen bzw. entfernen alle Haken. Je Person kannst du aufklappen und einzelne Buchungen ab- oder anwählen und das Ziel ändern (bestehende Rechnung oder **Neue Rechnung**).
4. Klicke auf **Zuordnen und buchen**.

Buchungen von heute sind mit „Heute – noch nicht gespielt“ markiert.

## Rechnung ohne Buchung

Für Rechnungen ohne Hallenbuchung, z. B. die Teilnahme an der Winterhallenrunde, Bälle für eine Mannschaft oder eine Umlage auf mehrere Personen.

1. Klicke auf **Rechnung ohne Buchung**.
2. **1 · Rechnungsposition**: Produkt wählen, Text für die Rechnung und Menge. Wähle **Betrag je Person** oder **Gesamtbetrag aufteilen** (dann den Gesamtbetrag eintragen).
3. **2 · Personen**: Mitglied oder Kunde suchen und hinzufügen, mit **Neuer Kunde** jemanden ohne Eintrag erfassen. Für die Winterhallenrunde wählst du unter **Aus Spielbericht** den Spieltag und klickst **Spieler übernehmen** – der Gesamtbetrag wird anteilig nach Einsätzen verteilt. Alternativ fügst du eine Namensliste ein und klickst **Abgleichen**. Ein Beleg lässt sich über seine **Paperless-Beleg (DOKID)** verknüpfen und lesen.
4. **3 · Zuordnung prüfen**: je Zeile die gefundene Person, ggf. einen abweichenden Zahler, und ob an eine offene Rechnung angehängt oder eine neue angelegt wird. **Auslassen** nimmt jemanden heraus – mit Grund, der in der Kontrolle Winterhallenrunde erscheint.
5. Klicke auf **… Position(en) auf Rechnungen buchen**.

## Kontrolle Winterhallenrunde

Zeigt alle eingesetzten Spieler der eigenen Mannschaften (auch Spielgemeinschaft und Nichtmitglieder) in der gewählten **Saison**: Spieltage, Einzel, Doppel, abgerechnet, offen, ausgelassen und Richtpreis. Ein grüner Haken heißt: alle Rechnungen bezahlt. Filter: **Mannschaften**, **nur offene**, **nur Nichtmitglieder**. Ein Klick auf einen Spieler zeigt seine Einsätze mit Rechnung und Zahler. **Drucken** erzeugt die Liste als PDF für die Mannschaftsführer, **Excel** als Tabelle. Von hier aus springst du in **Rechnung ohne Buchung**, um offene Spieler abzurechnen.

## Rechnungen versenden

### Einzeln per E-Mail

1. Wähle bei der Rechnung **Per E-Mail senden** (oder **Alle offenen per E-Mail**).
2. Prüfe Empfänger, Betreff und Text; die Rechnung hängt als PDF an.
3. Klicke auf **Senden**. Ist der Versand im Testbetrieb, heißt der Knopf **Entwurf ablegen**.

Die Rechnung bekommt den Status **Versendet**, der Versand wird als Notiz am Paperless-Dokument vermerkt.

### Per WhatsApp

1. Wähle **Per WhatsApp senden** und prüfe die **Mobilnummer**.
2. Klicke **WhatsApp öffnen**; WhatsApp öffnet sich mit fertiger Nachricht in einem neuen Fenster.
3. Sende dort die Nachricht und bestätige im Portal **Gesendet – als versendet markieren**. Mit **Nicht gesendet** bleibt alles, wie es war.

### Sammelversand

Für alle Rechnungen im Status **In Bearbeitung** auf einmal.

1. Klicke auf **Sammelversand**. Oben stehen **Ausgewählt**, **Summe**, **Empfänger** und **Ohne E-Mail-Adresse**.
2. Trage die **Wertgrenze** ein (kleinere Rechnungen bleiben liegen) und klicke **Vorschlag**; einzelne Rechnungen wählst du per Haken an oder ab. Mit dem Sperrsymbol nimmst du einen Empfänger dauerhaft vom automatischen Versand aus.
3. **Weiter zur Freigabe**: Prüfe **Betreff** und **Nachricht** und die **Vorschau** für den ersten Empfänger. **Standardtext wiederherstellen** setzt den Text zurück.
4. **Freigeben, drucken und versenden**. Lass das Fenster offen, bis das **Protokoll** erscheint; es zeigt je Empfänger das Ergebnis.

## Hallenpreise

**Hallenpreise** springt zu den Preisen der Halle je Zeitraum, Wochentag und Uhrzeit. Siehe [Konten, Produkte und Preise](kapitel:tco-konten-produkte).

## Hallen-Lastschrift

Hallenbucher können ihre Rechnungen per SEPA-Lastschrift zahlen. Ist das eingeschaltet, fragt das Portal sie beim nächsten Aufruf einmal nach der Zahlart.

Die App hat drei Reiter:

| Reiter | Inhalt |
| --- | --- |
| **Läufe** | alle Lastschriftläufe mit **Lauf**, **Fälligkeit**, **Rechnungen**, **Lastschriften**, **Summe**, **Status** (Datei erzeugt, Zahlung eingegangen, Verbucht, Storniert), **Rücklastschriften**, **Verbucht** (Datum und FI-Beleg) und **Erstellt** |
| **Zahlarten und Mandate** | je Person die Zahlart, Konto, **Mandat** und wann entschieden wurde. **Mandat erfassen** für ein Papiermandat, **Widerrufen** mit Begründung |
| **Einstellungen** | Lastschrift anbieten ja/nein, **Vorabankündigung (Tage)**, **Rücklastschriftgebühr (€)** (leer = tatsächliche Bankgebühr), Konto der Gebühr |

### Neuen Lauf erzeugen

1. Klicke auf **Neuer Lauf** und wähle die **Fälligkeit (Einzugsdatum)**.
2. Vorgeschlagen werden gedruckte bzw. versendete Lastschrift-Rechnungen, deren angekündigter Einzug spätestens an diesem Tag liegt. Der Hinweis nennt Anzahl, Summe und wie viele nicht einziehbar sind; die zweite Tabelle nennt je ausgeschlossener Rechnung den **Grund**.
3. Nimm einzelne Rechnungen per Haken heraus und klicke **Lastschriftdatei erzeugen**.
4. Lade die SEPA-Datei im Online-Banking hoch.

Ein Klick auf einen Lauf zeigt seine Rechnungen mit Stand. Dort lädst du die Datei erneut herunter (nur mit Recht auf Bankdaten) oder **Stornieren** einen noch nicht eingegangenen Lauf. Die Gutschrift der Bank verbuchst du im Bankimport der [FI-Belege](kapitel:tco-fi-belege); Rücklastschriften erkennt der Bankimport und öffnet die Rechnung wieder.

> Fehlen Gläubigerdaten (Gläubiger-ID, IBAN des Vereins), steht oben ein Hinweis mit Link zu **Einstellungen → Finanzen → Beitragseinzug**.

## Gut zu wissen

- Abgerechnet wird erst nach dem Spieltermin.
- Den Preis findet das Portal je Buchungsminute aus den Hallenpreisen; über mehrere Preisklassen wird anteilig gerechnet.
- Eine Rechnung, die durch Guthaben auf 0 € kommt, gilt mit dem Versand als bezahlt.
- Jeder Druck legt eine neue Fassung desselben Paperless-Dokuments an; per E-Mail und WhatsApp geht immer die neueste.
- Mahnungen zu offenen Rechnungen erstellst du im [Mahnwesen](kapitel:tco-mahnwesen).

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Eine Buchung fehlt auf der Rechnung. | Sie ist noch nicht gespielt, noch nicht zugeordnet oder noch nicht importiert. Abgleich starten, ggf. **Importieren**. |
| Bei der Person steht ein Preisfehler. | Für Zeitraum, Wochentag oder Uhrzeit gibt es keinen Hallenpreis. Preis unter **Hallenpreise** ergänzen. |
| **Per E-Mail senden** ist grau. | Für die Person ist keine E-Mail-Adresse gepflegt. |
| Positionen lassen sich nicht ändern. | Die Rechnung ist versendet oder bezahlt. Mit **Wieder eröffnen** wird eine versendete Rechnung änderbar. |
| Eine Rechnung fehlt in **Neuer Lauf**. | Sie ist noch nicht gedruckt, die Person hat kein aktives Mandat oder der angekündigte Einzug liegt nach der Fälligkeit. Der Grund steht in der Tabelle der ausgeschlossenen Rechnungen. |
