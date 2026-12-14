---
titel: Jahresabschluss und Kassenprüfung
teil: 5
reihenfolge: 80
apps: /tco/abschluss, /tco/kassenpruefung
fuer: Kassenwart, Kassenprüfer
stand: 2026-12-14
---
Am Ende des Geschäftsjahres erstellt der Kassenwart den **Jahresabschluss**: Einnahmen-Ausgaben-Rechnung je Tätigkeitsbereich, Überschussrechnung, Bankbestände und Anlagevermögen. Die Kassenprüfer prüfen in der **Kassenprüfung** Bestände und eine Stichprobe der Belege, halten Feststellungen fest und erstellen den Prüfbericht für die Generalversammlung.

Du findest beide Apps im Menü unter **Finanzen**. Beide lesen die Buchhaltung nur und ändern sie nicht.

![Jahresabschluss: Jahresergebnis, Tätigkeitsbereiche und Überschussrechnung (Beispiel mit erfundenen Namen, Beträge verfremdet)](bilder/jahresabschluss.png)

## Jahresabschluss: die Seite auf einen Blick

| Bereich | Was du dort findest |
| --- | --- |
| Kopf rechts | Geschäftsjahr, **PDF erzeugen**, Neu berechnen (Pfeile) |
| Umschalter | **Baumansicht** (aufklappbar) oder **Tabellenansicht** (alles in einer Liste); in der Baumansicht **Alle aufklappen** und **Alle zuklappen** |
| **Jahresergebnis** | **Einnahmen gesamt**, **Ausgaben gesamt**, **Ergebnis**, **Zeitraum** |
| **Tätigkeitsbereiche und Konten** | ideeller Bereich, Vermögensverwaltung, Zweckbetrieb, wirtschaftlicher Geschäftsbetrieb – je mit **Einnahmen**, **Ausgaben** und **Saldo**; aufgeklappt die Konten |
| **Überschussrechnung** | das Jahr mit zwei Vorjahren: Einnahmen und Ausgaben je Bereich, **Überschuss / Fehlbetrag** und die Gesamtzeilen |
| **Bankkonten – Anfangs- und Endbestand** | je Geldkonto Anfangsbestand, Endbestand, **Veränderung** und **Herkunft Anfangsbestand** |
| **Anlagevermögen und Abschreibungen** | der Anlagenspiegel (siehe unten) |

Grün = Überschuss, rot = Fehlbetrag. Welches Konto zu welchem Bereich gehört, steht im [Kontenstamm](kapitel:tco-konten-produkte).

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

Oben rechts wählst du das Geschäftsjahr (✓ = abgeschlossen), legst mit **Neue Prüfung** eine an und öffnest den **Prüfbericht** als PDF.

**Neue Prüfung**: Geschäftsjahr und **Kassenprüfer (aus dem Mitgliederstamm)** wählen, dann anlegen.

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

### Stichprobe der Belege

1. Trage ein, wie viele **Größte Beträge** und **Zufällige** Belege gezogen werden sollen, und klicke **Stichprobe ziehen**. Einzelne Belege fügst du mit **Beleg von Hand (interne Nr.)** und **Hinzufügen** dazu.
2. Je Beleg: **Beleg**, **Dokumente** (grün mit, rot ohne Dokument – ein Klick zeigt sie), **Datum**, **Text**, **Betrag**, **Grund** (größter Betrag, Zufall, von Hand) und **Ergebnis**.
3. Prüfe jeden Beleg und klicke **In Ordnung** (Haken) oder **Beanstanden** (mit Grund). **Wieder offen** nimmt das zurück, der Papierkorb nimmt einen offenen Beleg aus der Stichprobe.

### Feststellungen

Halte Hinweise und Mängel fest: Text eingeben, **Hinweis** oder **Mangel** wählen, hinzufügen. Der Kassenwart antwortet je Feststellung mit einer **Stellungnahme** (**Stellungnahme sichern**). Mit **Erledigt** bzw. **Wieder offen** hakst du sie ab.

### Abschließen und bestätigen

1. Klicke **Abschließen**. Wähle das Ergebnis (**ohne Beanstandungen** oder **mit Beanstandungen**) und ob **Die Kassenprüfer empfehlen, den Vorstand zu entlasten**.
2. Jeder Kassenprüfer bestätigt: im Portal mit **Prüfung bestätigen** oder am Handy über **QR-Code zum Bestätigen** (scannen, mit eigenem Zugang anmelden, bestätigen).
3. Öffne den **Prüfbericht** für die Generalversammlung.

```ablauf
Kassenwart: Abschluss fertigstellen
Kassenprüfer: Bestände prüfen
Kassenprüfer: Stichprobe prüfen
Kassenwart: Stellung nehmen
Kassenprüfer: Abschließen und bestätigen
```

## Gut zu wissen

- Vor der Prüfung sollten alle Kontoauszüge importiert und die Perioden in den [FI-Belegen](kapitel:tco-fi-belege) abgeschlossen sein.
- Der Anfangsbestand eines Jahres ist der Endbestand des Vorjahres; die Spalte **Herkunft Anfangsbestand** zeigt, woher er stammt.
- Eine abgeschlossene Prüfung lässt sich mit **Wieder öffnen** korrigieren; die Bestätigungen gelten dann neu.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Der Endbestand weicht vom Kontoauszug ab. | Fehlende oder doppelte Buchungen in den FI-Belegen suchen (Bankimport mit **Differenz zur Bank**). |
| Ein Konto steht im falschen Tätigkeitsbereich. | Im Kontenstamm den Bereich des Kontos ändern und neu berechnen. |
| Ein Kassenprüfer kann nicht bestätigen. | Er braucht einen eigenen Portalzugang und muss als Prüfer eingetragen sein. |
