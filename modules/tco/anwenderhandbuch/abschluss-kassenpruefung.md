---
titel: Jahresabschluss und Kassenprüfung
teil: 5
reihenfolge: 80
apps: /tco/abschluss, /tco/kassenpruefung
fuer: Kassenwart, Kassenprüfer
stand: 2026-12-27
---
Am Ende des Geschäftsjahres erstellt der Kassenwart den **Jahresabschluss**: Einnahmen-Ausgaben-Rechnung je Tätigkeitsbereich, Überschussrechnung, Bankbestände und Anlagevermögen. Die Kassenprüfer prüfen in der **Kassenprüfung** Bestände und eine Stichprobe der Belege, halten Feststellungen fest und erstellen den Prüfbericht für die Generalversammlung.

Du findest beide Apps im Menü unter **Finanzen**. Beide lesen die Buchhaltung nur und ändern sie nicht.

![Jahresabschluss: Jahresergebnis, Tätigkeitsbereiche und Überschussrechnung (Beispiel mit erfundenen Namen, Beträge verfremdet)](bilder/jahresabschluss.png)

## Jahresabschluss: die Seite auf einen Blick

![Bereich Anlagevermögen und Abschreibungen mit Buchwerten und AfA des Jahres (Beträge verfremdet)](bilder/abschluss-anlagevermoegen.png)

| Bereich | Was du dort findest |
| --- | --- |
| Kopf rechts | Geschäftsjahr, **PDF erzeugen**, Neu berechnen (Pfeile) |
| Umschalter | **Baumansicht** (aufklappbar) oder **Tabellenansicht** (alles in einer Liste); in der Baumansicht **Alle aufklappen** und **Alle zuklappen** |
| **Jahresergebnis** | **Einnahmen gesamt**, **Ausgaben gesamt**, **Ergebnis**, **Zeitraum** |
| **Konten, Kasse und Darlehen zum Gewinn** | Anfangs- und Endbestand je Konto, darunter der Saldo zum Gewinn (siehe unten) |
| **Tätigkeitsbereiche und Konten** | ideeller Bereich, Vermögensverwaltung, Zweckbetrieb, wirtschaftlicher Geschäftsbetrieb – je mit **Einnahmen**, **Ausgaben** und **Saldo**; aufgeklappt die Konten |
| **Überschussrechnung** | das Jahr mit zwei Vorjahren: Einnahmen und Ausgaben je Bereich, **Überschuss / Fehlbetrag** und die Gesamtzeilen |
| **Anlagevermögen und Abschreibungen** | der Anlagenspiegel (siehe unten) |

Grün = Überschuss, rot = Fehlbetrag. Welches Konto zu welchem Bereich gehört, steht im [Kontenstamm](kapitel:tco-konten-produkte).

### Konten, Kasse und Darlehen zum Gewinn

![Aufstellung je Konto, Kasse und Darlehen mit Anfangs- und Endbestand, Gewinn und Saldo (Testdaten)](bilder/abschluss-soll-haben.png)

Die Aufstellung zeigt jedes Konto, die Kasse und jedes Darlehen mit **Anfangsbestand 01.01.**, **Endbestand 31.12.** und **Veränderung**. Unter dem Kontonamen steht, woher der Anfangsbestand stammt. Darlehen sind negativ, eine Tilgung ist deshalb eine positive Veränderung.

Darunter steht der **Gewinn** und der **Saldo (Gewinn − Veränderung)**. Er **muss 0,00 € sein**. Ist er das nicht, stehen darunter die Buchungen, bei denen Soll und Haben nicht gleich hoch sind. Mit Zugriff auf die FI-Belege öffnet ein Klick auf die Nummer den Buchungssatz. Stornierte Buchungen erscheinen nicht. Dieselbe Aufstellung steht in der **Kassenprüfung** und im **Prüfbericht**.

So zählen Rückzahlungen: Eine Erstattung auf einem Ausgabenkonto **mindert die Ausgaben**, eine Rückzahlung auf einem Einnahmekonto **mindert die Einnahmen**. Ein Konto kann dadurch einen negativen Betrag zeigen. Ausnahme ist das Konto 8012: Dort zählt nur die Habenseite.

### Anlagevermögen

| Spalte | Inhalt |
| --- | --- |
| **Nr.**, **Bezeichnung** | Anlageobjekt |
| **Anschaffung**, **Anschaffungswert** | Datum und Wert netto |
| **ND Jahre**, **AfA-Satz** | Nutzungsdauer und jährlicher Abschreibungssatz |
| **Buchwert 01.01.**, **Zugang**, Abschreibung, **Buchwert 31.12.** | Wertentwicklung im Jahr |
| **Status** | aktiv, voll abgeschrieben, Abgang |

Ein Klick auf ein Objekt öffnet es. Knöpfe über der Tabelle: **Neues Objekt**, **Formular drucken** (nur das Anlagevermögen) und – solange noch nichts erfasst ist – **Bestand aus Excel übernehmen**.

**Neues Anlageobjekt**: **Bezeichnung**, **Anschaffungsdatum**, **Anschaffungswert netto (EUR)**, **Nutzungsdauer in Jahren** und **AfA-Monate im Anschaffungsjahr** (Vorschlag nach Monatsregel; 0 = Abschreibung beginnt im Folgejahr). **Speichern**, bei bestehenden Objekten auch **Löschen** mit Begründung. Im gewählten Jahr bereits voll abgeschriebene Objekte erscheinen nicht mehr.

### PDF erzeugen

1. Klicke auf **PDF erzeugen**.
2. Wähle die Teile; alle kommen in ein Dokument:
   - **EAR** – Einnahmen-Ausgaben-Rechnung, Überschussrechnung, Vermögensübersicht
   - **Steuererklärung** – Bereiche, Konten und Bankkonten des Jahres und der zwei Vorjahre (mit Anlagevermögen)
   - **Anlagevermögen** – Anlagenspiegel und Wertentwicklung
3. In der Voransicht kannst du drucken, herunterladen und das PDF in Paperless ablegen.

## Kassenprüfung: die Seite auf einen Blick

![Kassenprüfung mit Beständen der Geldkonten (Beträge verfremdet, erfundene Namen)](bilder/kassenpruefung.png)

Oben rechts wählst du das Geschäftsjahr (✓ = abgeschlossen), legst mit **Neue Prüfung** eine an und öffnest den **Prüfbericht** und die **Kontoblätter** als PDF.

**Neue Prüfung**: Geschäftsjahr wählen, unter **Kassenprüfer** eine oder mehrere Personen ankreuzen, dann **Anlegen**. Zur Auswahl stehen die Mitglieder der Gruppe **Kassenprüfer**; tippe einen Teil des Namens, um zu suchen. Mit dem x am Namen nimmst du jemanden wieder heraus. Fehlt jemand, nimm die Person zuerst in den [Mitgliedergruppen](kapitel:tco-mitglieder) in die Gruppe **Kassenprüfer** auf.

![Neue Kassenprüfung: Kassenprüfer aus der Gruppe ankreuzen, mehrere sind möglich (Testdaten)](bilder/kassenpruefung-neu.png)

### Kopf der Prüfung

Zeigt die Kassenprüfer, das Prüfdatum, nach dem Abschluss die Empfehlung (Entlastung ja/nein) und den Fortschritt: Bestände abgeglichen, Stichprobe geprüft, beanstandet, offene Mängel. Darunter, wer die Prüfung schon bestätigt hat.

Knöpfe: **Prüfer, Datum, Bericht** (mit freiem Text für den Prüfbericht), **Abschließen**, **Wieder öffnen**, **Löschen**, **Prüfung bestätigen** und **QR-Code zum Bestätigen**.

### Bestände der Geldkonten

| Spalte | Inhalt |
| --- | --- |
| **Konto** | Geldkonto; darunter der Endbestand des Vorjahres und seine Quelle |
| **Anfangsbestand 01.01.**, **Bewegungen**, **Endbestand 31.12.** | aus der Buchhaltung |
| **Laut Auszug / Zählung** | was der Kontoauszug bzw. die Kassenzählung sagt (Eingabefeld) |
| **Differenz** | rot, wenn etwas nicht stimmt |
| **Bemerkung** | frei |

Der Haken übernimmt den Endbestand als „laut Auszug“, wenn er übereinstimmt. Bei einer Abweichung trägst du den Wert ein und klickst **Sichern**. Das Pfeilsymbol über der Tabelle liest die Salden neu aus der Buchhaltung (eingetragene Auszugswerte bleiben).

### Konten, Kasse und Darlehen zum Gewinn (Kassenprüfung)

Dieselbe Aufstellung wie im Jahresabschluss: jedes Konto mit Anfangs- und Endbestand, darunter der Gewinn und der Saldo, der 0,00 € sein muss. Sie rechnet immer mit den aktuellen Buchungen. Einen anderen Saldo hältst du als Feststellung fest.

### Stichprobe der Belege

1. Trage ein, wie viele **Größte Beträge** und **Zufällige** Belege gezogen werden sollen, und klicke **Stichprobe ziehen**. Einzelne Belege fügst du mit **Beleg von Hand (interne Nr.)** und **Hinzufügen** dazu.
2. Je Beleg: **Beleg**, **Dokumente** (grün mit, rot ohne Dokument – ein Klick zeigt sie), **Datum**, **Text**, **Betrag**, **Grund** (größter Betrag, Zufall, von Hand) und **Ergebnis**.
3. Prüfe jeden Beleg und klicke **In Ordnung** (Haken) oder **Beanstanden** (mit Grund). **Wieder offen** nimmt das zurück, der Papierkorb nimmt einen offenen Beleg aus der Stichprobe.

### Kontoblätter

Mit **Kontoblätter** oben rechts druckst du alle Einzelposten je Konto nach Buchungsdatum, für das ganze Geschäftsjahr oder einen Monat, für einzelne oder alle Konten. Für die Prüfung passt die Fassung **Ausführlich**: Sie zeigt Soll und Haben, Monatssummen und Buchungen ohne Beleg. Die **Int. Nr.** im PDF ist die Nummer, die du bei der Stichprobe unter **Beleg von Hand (interne Nr.)** einträgst.

![Kassenprüfung: Auswahl der Kontoblätter mit Geschäftsjahr, Zeitraum, Konten und Fassung (Testdaten)](bilder/kassenpruefung-kontoblaetter.png)

Die beiden Fassungen und die Regeln zum Saldo stehen im Kapitel [FI-Belege](kapitel:tco-fi-belege).

### Kassenstürze

![Kassenstürze des Geschäftsjahres mit Buchbestand, gezähltem Geld, Differenz und Protokoll-PDF (Testdaten)](bilder/kassenpruefung-kassenstuerze.png)

Hier stehen alle Kassenstürze, die der Kassenwart im Geschäftsjahr in den [FI-Belegen](kapitel:tco-fi-belege) gespeichert hat: **Stichtag**, **Konto**, **Gezählt von / Zeuge** mit dem Grund einer Differenz, **Buchbestand**, **Gezählt** und **Differenz** (grün **stimmt**). **PDF** öffnet das Zählprotokoll mit jeder Schein- und Münzzeile. Die Kassenstürze stehen auch im **Prüfbericht**. Hier wird nichts geändert.

### Feststellungen

Halte Hinweise und Mängel fest: Text eingeben, **Hinweis** oder **Mangel** wählen, hinzufügen. Der Kassenwart antwortet je Feststellung mit einer **Stellungnahme** (**Stellungnahme sichern**). Mit **Erledigt** bzw. **Wieder offen** hakst du sie ab.

### Abschließen und bestätigen

1. Sind alle Bestände abgeglichen und alle Belege der Stichprobe geprüft, bestätigt jeder Kassenprüfer die Prüfung: im Portal mit **Prüfung bestätigen** oder am Handy über **QR-Code zum Bestätigen** (scannen, mit eigenem Zugang anmelden, bestätigen).
2. Erst wenn alle Prüfer bestätigt haben, klickst du **Abschließen**. Wähle das Ergebnis (**ohne Beanstandungen** oder **mit Beanstandungen**) und ob **Die Kassenprüfer empfehlen, den Vorstand zu entlasten**.
3. Öffne den **Prüfbericht** für die Generalversammlung.

```ablauf
Kassenwart: Abschluss fertigstellen
Kassenprüfer: Bestände prüfen
Kassenprüfer: Stichprobe prüfen
Kassenwart: Stellung nehmen
Kassenprüfer: Abschließen und bestätigen
```

## Funktionen im Einzelnen

Jede Funktion mit Weg, Berechtigung und Folge. **Wer darf** nennt die übliche Rolle; maßgeblich sind die Rechte unter **Administration → Rollen**: Jahresabschluss *anzeigen* und *pflegen*; Kassenprüfung *ansehen*, *Kasse prüfen* (Kassenprüfer) und *Stellung nehmen* (Kassenwart).

![Dialog „PDF erzeugen“: EAR, Steuererklärung und Anlagevermögen in einem Dokument](bilder/abschluss-pdf.png)

### Anlageobjekt anlegen, ändern, löschen

- **So geht es:** **Jahresabschluss**, Bereich Anlagevermögen: **Neues Objekt** (Dialog **Neues Anlageobjekt**) bzw. Objekt anklicken (**Anlageobjekt … bearbeiten**), **Speichern**; **Löschen** mit Rückfrage **Anlageobjekt löschen** und Begründung.
- **Wer darf:** Kassenwart (Recht *pflegen*).
- **Danach:** Anlagenspiegel, Abschreibung und Vermögensübersicht rechnen sofort neu, auch im PDF.

### Bestand aus Excel übernehmen

- **So geht es:** **Bestand aus Excel übernehmen** (nur solange noch kein Objekt erfasst ist).
- **Wer darf:** Recht *pflegen*.
- **Danach:** Die hinterlegte Anfangsliste wird als Anlageobjekte angelegt; danach pflegst du einzeln weiter.

### Neu berechnen

- **So geht es:** Pfeil-Symbol **Neu berechnen**.
- **Wer darf:** alle mit *anzeigen*.
- **Danach:** liest die Buchungen neu, z. B. nach einer Korrektur in den FI-Belegen.

### PDF erzeugen und ablegen

- **So geht es:** **PDF erzeugen** (Dialog **PDF erzeugen – …**), Teile wählen, **Voransicht**, dort **In Paperless ablegen**. **Formular drucken** druckt nur das Anlagevermögen.
- **Wer darf:** ansehen alle mit *anzeigen*; ablegen mit *pflegen*.
- **Danach:** Das PDF liegt in Paperless; ein erneutes Ablegen erzeugt eine neue Fassung.

### Neue Kassenprüfung anlegen

- **So geht es:** **Kassenprüfung**, **Neue Prüfung** (Dialog **Neue Kassenprüfung**), Geschäftsjahr wählen, Kassenprüfer aus der Gruppe **Kassenprüfer** ankreuzen (mehrere möglich), **Anlegen**.
- **Wer darf:** Kassenprüfer (Recht *Kasse prüfen*), nicht zusammen mit Buchungsrechten.
- **Danach:** Die Prüfung steht offen mit den Geldkonten des Jahres; die Prüfer erscheinen im Kopf.

### Prüfer, Datum, Bericht

- **So geht es:** **Prüfer, Datum, Bericht** (Dialog **Kassenprüfung …**), Prüfer in der Liste an- oder abwählen, Prüfdatum und Berichtstext; sichern.
- **Wer darf:** Recht *Kasse prüfen*, solange offen.
- **Danach:** Der Bericht steht im Prüfbericht. Ein entfernter Prüfer verliert seine Bestätigung.

### Bestände abgleichen

- **So geht es:** Je Konto den Haken (**Stimmt mit Auszug bzw. Zählung überein**) oder abweichenden Wert und Bemerkung eintragen, **Sichern**. **Salden neu lesen** holt die Salden zum 01.01. und 31.12. neu.
- **Wer darf:** Recht *Kasse prüfen*, solange offen.
- **Danach:** Der Fortschritt „Bestände abgeglichen“ steigt; Abweichungen sind rot und verhindern ein Ergebnis „ohne Beanstandungen“.

### Stichprobe ziehen und Belege prüfen

- **So geht es:** **Stichprobe ziehen** bzw. **Hinzufügen** (Beleg von Hand); je Beleg **In Ordnung**, **Beanstanden** (Rückfrage **Beleg beanstanden** mit Grund), **Wieder offen**, **Aus der Stichprobe nehmen**.
- **Wer darf:** Recht *Kasse prüfen*, solange offen.
- **Danach:** Jeder Beleg zählt im Fortschritt. Beanstandete Belege stehen im Prüfbericht und verhindern „ohne Beanstandungen“. Eine erneute Stichprobe ergänzt nur, was noch fehlt.

### Feststellung erfassen und Stellung nehmen

- **So geht es:** Text, **Hinweis** oder **Mangel** wählen, hinzufügen; **Feststellung löschen** mit dem Papierkorb. Der Kassenwart schreibt seine **Stellungnahme** und klickt **Stellungnahme sichern**. **Erledigt**/**Wieder offen** hakt ab.
- **Wer darf:** erfassen und abhaken Recht *Kasse prüfen*; Stellungnahme Recht *Stellung nehmen* (Kassenwart).
- **Danach:** Feststellung und Stellungnahme stehen im Prüfbericht. Offene Mängel verhindern „ohne Beanstandungen“.

### Prüfung bestätigen

- **So geht es:** **Prüfung bestätigen** (Dialog **Kassenprüfung … bestätigen**, **Bestätigen**) oder **QR-Code zum Bestätigen** (Dialog **… am Handy bestätigen**).
- **Wer darf:** jeder eingetragene Kassenprüfer für sich, mit seinem eigenen Zugang; erst wenn alle Bestände abgeglichen und alle Belege geprüft sind, und solange die Prüfung offen ist.
- **Danach:** Die Bestätigung steht mit Weg und Zeitpunkt im Kopf und im Prüfbericht.

### Abschließen

- **So geht es:** **Abschließen** (Dialog **Kassenprüfung … abschließen**), Ergebnis und Entlastungsempfehlung wählen, bestätigen.
- **Wer darf:** Recht *Kasse prüfen*; erst wenn Prüfer und Prüfdatum eingetragen sind, alles geprüft ist und alle Prüfer bestätigt haben.
- **Danach:** Die Prüfung ist abgeschlossen und schreibgeschützt; das Jahr zeigt ✓. Der Prüfbericht enthält Ergebnis und Empfehlung.

### Wieder öffnen

- **So geht es:** **Wieder öffnen**.
- **Wer darf:** Recht *Kasse prüfen*.
- **Danach:** Alles ist wieder änderbar. Alle Bestätigungen der Prüfer werden gelöscht; sie bestätigen den neuen Stand erneut, bevor du wieder abschließt.

### Kassenprüfung löschen

- **So geht es:** **Löschen**, Rückfrage **Kassenprüfung löschen**.
- **Wer darf:** Recht *Kasse prüfen*; nur solange noch kein Beleg geprüft ist.
- **Danach:** Die Prüfung mit Stichprobe und Feststellungen ist weg.

### Protokoll eines Kassensturzes ansehen

- **So geht es:** im Bereich **Kassenstürze** in der Zeile auf **PDF**.
- **Wer darf:** alle mit *ansehen*.
- **Danach:** nur Anzeige; drucken oder herunterladen im PDF-Fenster.

### Kontoblätter als PDF

- **So geht es:** **Kontoblätter** → Geschäftsjahr, Zeitraum, Konten und Fassung wählen → **PDF anzeigen**.
- **Wer darf:** alle mit *ansehen*.
- **Danach:** PDF zum Drucken oder Herunterladen; an der Prüfung ändert sich nichts.

### Prüfbericht

- **So geht es:** **Prüfbericht**.
- **Wer darf:** alle mit *ansehen*.
- **Danach:** PDF mit Beständen, Aufstellung der Konten zum Gewinn, Stichprobe, Kassenstürzen, Feststellungen, Stellungnahmen, Ergebnis und Bestätigungen, zum Drucken oder Ablegen.

## Gut zu wissen

- Vor der Prüfung sollten alle Kontoauszüge importiert und die Perioden in den [FI-Belegen](kapitel:tco-fi-belege) abgeschlossen sein.
- Der Anfangsbestand eines Jahres ist der Endbestand des Vorjahres; in der Aufstellung zum Gewinn steht unter jedem Konto, woher er stammt.
- Eine abgeschlossene Prüfung lässt sich mit **Wieder öffnen** korrigieren; die Bestätigungen gelten dann neu.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Der Endbestand weicht vom Kontoauszug ab. | Fehlende oder doppelte Buchungen in den FI-Belegen suchen (Bankimport mit **Differenz zur Bank**). |
| Der **Saldo** zum Gewinn ist nicht 0,00 €. | Die genannte Buchung in den FI-Belegen öffnen und mit [Kontierung ändern](kapitel:tco-fi-belege) das fehlende Gegenkonto ergänzen; ist die Periode abgeschlossen, sie vorher öffnen. Ohne genannte Buchung Kennzahlen im Kontenstamm und Anfangsbestände prüfen. |
| Ein Konto steht im falschen Tätigkeitsbereich. | Im Kontenstamm den Bereich des Kontos ändern und neu berechnen. |
| Bei **Kassenprüfer** fehlt eine Person in der Auswahl. | Sie steht nicht in der Gruppe **Kassenprüfer** oder ist ausgetreten. Nimm sie in den Mitgliedergruppen in die Gruppe auf. |
| Ein Kassenprüfer kann nicht bestätigen. | Er braucht einen eigenen Portalzugang und muss als Prüfer eingetragen sein. |
