---
titel: Konten, Produkte und Preise
teil: 5
reihenfolge: 90
apps: /tco/konten, /tco/produkte
fuer: Kassenwart, Hallenwart, Clubhaus
stand: 2026-12-14
---
Die Stammdaten der Finanzen: Der **Kontenstamm** enthält alle Konten der Buchhaltung, legt fest, welche Konten in welchem Jahr verwendet werden, und hält die Anfangsbestände der Geldkonten. **Produkte und Preise** enthält alle Preise des Vereins an einer Stelle – Hallenstunden, Getränke, Speisen und Sonstiges, jeweils ab einem Stichtag.

Du findest den Kontenstamm unter **Finanzen**, die Produkte unter **Tennishalle**.

![Produkte und Preise mit Gültigkeit und Erlöskonto](bilder/produkte.png)

## Kontenstamm: die Seite auf einen Blick

| Bereich | Was du dort findest |
| --- | --- |
| Kopf rechts | Pfeile **Ein Jahr zurück** / **Ein Jahr vor** (welche Jahre die Verwendungsspalten zeigen), **Neues Konto**, **Aktualisieren** (verwirft ungespeicherte Änderungen), **Speichern** |
| Filter | Suche nach Konto oder Bezeichnung, **nur im Zeitraum bebuchte Konten**, **Nur in … verwendete Konten** |
| Reiter | **Konten und Verwendung**, **Anfangsbestände Geldkonten** |

### Konten und Verwendung

Die Konten stehen gruppiert nach Kontenklasse.

| Spalte | Inhalt | Was du anklicken kannst |
| --- | --- | --- |
| **Konto** | Nummer (bei neuen Konten ein Eingabefeld, höchstens vier Ziffern) | – |
| **Bezeichnung** | Name des Kontos | Eingabefeld |
| **Kz.** | Kennzahl: Tätigkeitsbereich A bis D (ideeller Bereich, Vermögensverwaltung, Zweckbetrieb, wirtschaftlicher Geschäftsbetrieb) oder Geldkonto (BA Bank, BK Kasse/Kredit) | Auswahl |
| **Profit-Center** | Jugendarbeit, Vereinsbetrieb, Clubhaus, Halle, Turniere – für das Ergebnis je Profit-Center | Auswahl |
| **Kassenprüfung** | **Zufallsstichprobe**: ob Belege dieses Kontos in die Stichprobe der Kassenprüfung dürfen | Haken |
| **letzte Buchung** | Datum der letzten Buchung | – |
| je Jahr | **verwenden**: ob das Konto im Jahr in den Kontenlisten der FI-Belege steht | Haken |

Im Kopf jeder Jahresspalte macht die Glühbirne einen **Vorschlag**: nur Konten verwenden, die im Vorjahr oder im Jahr selbst bebucht wurden.

Änderungen werden erst mit **Speichern** übernommen. Willst du Jahre wechseln oder neu laden, während etwas ungespeichert ist, weist dich die Seite darauf hin.

### Anfangsbestände Geldkonten

Wähle das **Geschäftsjahr**. Je Bank-, Kassen- und Kreditkonto:

| Spalte | Inhalt |
| --- | --- |
| **Konto**, **Bezeichnung**, **Kz.** | das Geldkonto |
| **Anfangsbestand 01.01.**, **Endbestand 31.12.** | gepflegte Werte (Eingabefelder; leer = „nicht gepflegt“) |
| **Anfangsbestand der Saldenrechnung** | woher die FI-Belege den Anfangsbestand nehmen |
| **Kontostand 31.12. (Buchungen)** | was sich aus den Buchungen ergibt |
| **Differenz Endbestand** | gepflegter Endbestand gegen Buchungen – sollte null sein |

**Speichern** je Zeile übernimmt die Änderung.

## Produkte und Preise: die Seite auf einen Blick

Oben wählst du die Sicht (je nach Recht): **Alle Produkte**, **Hallenpreise (Wochenplan)**, **Getränke**, **Speisen und Gästepreise**.

### Alle Produkte

Über der Tabelle: Bereich (**alle Bereiche** oder einer), **Suchen**, **nur gültige und künftige**. Rechts **Erlöskonto je Bereich** und **+ Produkt anlegen …** (Bereich wählen).

| Spalte | Inhalt | Was du anklicken kannst |
| --- | --- | --- |
| **Schlüssel**, **Bereich**, **Bezeichnung** | das Produkt | – |
| **Gültig ab**, **Gültig bis** | Zeitraum dieses Preises („unbegrenzt“ = offen) | – |
| **Preis**, **Gästepreis** | für Mitglieder und Gäste | – |
| **Erlöskonto** | Konto, auf das der Verkauf gebucht wird | – |
| **Status** | gültig, künftig, abgelaufen | – |
| (Symbole) | **Zeitraum ändern**, **Neuer Preis ab Stichtag**, **Produkt beenden** | Symbole |

**Produkt anlegen / Neuer Preis**: **Bezeichnung**, **Preis (EUR)**, **Gästepreis (EUR)** (leer = wie Mitglieder), bei Getränken **Menge (Liter)**, **Erlöskonto** (leer = Standard des Bereichs, bei der Halle 8003 Hallenmiete) und der Stichtag. Ein neuer Preis beendet den bisherigen am Vortag.

**Erlöskonto je Bereich** setzt für alle Produkte eines Bereichs auf einmal ein neues Erlöskonto (**unverändert**, **Standard** oder ein Konto); mit **nur Produkte ohne eigenes Erlöskonto** bleiben abweichende Konten stehen.

### Hallenpreise (Wochenplan)

Die Preise der Halle hängen von Wochentag und Uhrzeit ab.

1. Wähle oben die **Preisgruppe** (z. B. Einzelbuchung oder Abo) und den **Zeitraum**. Einen neuen Zeitraum legst du mit **Neuer Zeitraum ab** und **Anlegen** an; er übernimmt den bisherigen Plan als Vorlage.
2. **Preise der Gruppe** zeigt die Stundenpreise. **Preis** legt einen neuen an; unter **Ausgewählter Preis** änderst du **Bezeichnung** und **Preis je Stunde (EUR)**.
3. Im **Wochenplan** stehen die Preise als farbige Blöcke je Tag. Klicke in einen Tag, um einen Block anzulegen, oder auf einen Block, um ihn zu ändern: **Preis**, **Von**, **Bis**. Mit **Übernehmen auf** **Mo–Fr**, **Sa/So** oder **alle Tage** kopierst du ihn; vorhandene Zuordnungen in dieser Zeit werden ersetzt. **Löschen** entfernt den Block, **Fertig** schließt.

Der Knopf **Hallenpreise** in der [Hallenabrechnung](kapitel:tco-hallenabrechnung) führt direkt hierher.

## Gut zu wissen

- Ein Preis gilt erst ab seinem Stichtag. Lege neue Preise rechtzeitig vor der Saison an.
- Buchungen über mehrere Preisblöcke werden anteilig je Minute berechnet.
- Ein Konto ohne Haken bei **verwenden** erscheint im Jahr nicht in den Kontenlisten, bleibt aber für alte Buchungen erhalten.
- Kennzahl und Profit-Center steuern Jahresabschluss und Auswertungen; ändere sie am besten vor dem Jahresabschluss.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Konto fehlt in den FI-Belegen. | Im Kontenstamm für das Jahr **verwenden** anhaken und **Speichern**. |
| In der Hallenabrechnung steht ein Preisfehler. | Im Wochenplan fehlt für Tag und Uhrzeit ein Block, oder es gibt für das Datum keinen Zeitraum. |
| Der Anfangsbestand stimmt nicht. | Unter **Anfangsbestände Geldkonten** den Wert prüfen; die **Differenz Endbestand** zeigt Abweichungen zum Vorjahr. |
