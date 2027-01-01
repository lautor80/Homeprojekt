---
titel: Konten, Produkte und Preise
teil: 5
reihenfolge: 90
apps: /tco/konten, /tco/produkte
fuer: Kassenwart, Hallenwart, Clubhaus
stand: 2026-12-18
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

![Kontenstamm mit Verwendung je Jahr (Beträge verfremdet)](bilder/konten.png)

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

Zum Jahreswechsel musst du nichts eintragen: Ohne gepflegten Anfangsbestand rechnet das Portal den Kontostand vom 31.12. mit allen Buchungen weiter. Der **Endbestand** dient dem Vergleich. Als Anfangsbestand des Folgejahres zählt er nur, wenn im selben Jahr kein Anfangsbestand gepflegt ist.

## Produkte und Preise: die Seite auf einen Blick

Oben wählst du die Sicht (je nach Recht): **Alle Produkte**, **Hallenpreise (Wochenplan)**, **Getränke**, **Speisen und Gästepreise**.

![Reiter Hallenpreise (Wochenplan): Stundenpreise je Preisgruppe, Zeitraum und Wochentag](bilder/hallenpreise-wochenplan.png)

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
4. Klicke oben **Prüfen**. Erst wenn die Prüfung keine Fehler meldet, ist **Speichern** frei. Änderst du danach noch etwas, prüfe erneut.

Der Knopf **Hallenpreise** in der App [Rechnungen verwalten](kapitel:tco-hallenabrechnung) führt direkt hierher.

### Speisen und Gästepreise (Sortiment der Theke)

Hier pflegst du, wie die Produkte an der [Theke](kapitel:tco-theke) und in [Mein Verzehr](kapitel:tco-mein-verzehr) erscheinen: Speisen und Sonstiges mit Preisen, Gästepreise für alle Produkte und für jedes Produkt (auch Getränke) Bild, Gruppe und Reihenfolge.

Die Tabelle **Sortiment (aktuell gültig)** zeigt je Produkt das **Bild**, die **Gruppe**, das **Produkt** (mit Hinweisen wie „ausverkauft“ oder „mit Auswahl“), **Preis Mitglied**, **Preis Gast**, **Gültig ab** und **Schlüssel**. Oben rechts: **Gruppen**, **Beilagen und Extras** und **Speise / Sonstiges anlegen**.

![Produkt bearbeiten: Bild mit Foto hochladen und Aus Immich wählen, Preise, Gruppe an der Theke, Reihenfolge, Beilagen und Extras, An der Theke / In Mein Verzehr zeigen, Ausverkauft (Testdaten, Bild ist ein Platzhalter)](bilder/produkt-theke.png)

- **Bild**: **Foto hochladen** (am Handy auch direkt mit der Kamera) oder **Aus Immich wählen**. Das Portal speichert nur eine kleine Vorschau; ein Foto aus Immich bleibt dort im Original. Ohne Bild zeigt die Kachel das Symbol der Gruppe. Ein Bild geht erst, wenn das Produkt angelegt ist.
- **Gruppe an der Theke**: die Gruppe, unter der die Kachel steht. Ohne eigene Gruppe steht ein Produkt in der Standardgruppe seiner Rubrik (Getränke, Speisen, Sonstiges). Die Gruppen sind nur für die Anzeige; gebucht wird weiter nach Rubrik.
- **Reihenfolge in der Gruppe**: kleine Zahl zuerst, 0 = nach Name.
- **Beilagen und Extras**: welche Auswahl sich beim Antippen öffnet.
- **An der Theke zeigen**, **In „Mein Verzehr“ zeigen**, **Ausverkauft**.

**Gruppen**: Symbol (Pflicht – ein Emoji wie 🍺, antippen aus der Auswahl oder eintippen) und Name, mit den Pfeilen sortieren, neue Gruppe **Hinzufügen**. Die Standardgruppen der Rubriken lassen sich umbenennen, aber nicht löschen; löschst du eine eigene Gruppe, fallen ihre Produkte in die Standardgruppe zurück.

![Beilagen und Extras: je Auswahl wie viele gewählt werden dürfen und die Optionen mit Aufpreis (Testdaten)](bilder/beilagen-extras.png)

**Beilagen und Extras**: Eine Auswahl hat einen Namen (z. B. „Beilage“), eine Regel (**genau eine**, **höchstens eine**, **beliebig viele**, **mindestens eine**) und Optionen mit **Aufpreis**. Zugeordnet wird sie im Produkt.

## Funktionen im Einzelnen

Jede Funktion mit Weg, Berechtigung und Folge. **Wer darf** nennt die übliche Rolle; maßgeblich sind die Rechte, die der Vorstand unter **Administration → Rollen** vergibt. Kontenstamm und Hallenpreise kann immer nur eine Person gleichzeitig bearbeiten; wer zweiter ist, sieht die Seite nur zum Lesen.

![Dialog „Produkt ändern“: Bezeichnung, Preis und Erlöskonto des gewählten Zeitraums](bilder/produkt-aendern.png)

### Konto anlegen
- **So geht es:** Kontenstamm → **Neues Konto** → Nummer (höchstens vier Ziffern), Bezeichnung, Kz., Profit-Center → **Speichern**.
- **Wer darf:** Kassenwart mit dem Recht *Konten anlegen und ändern …*.
- **Danach:** Das Konto steht im Kontenstamm. In den FI-Belegen erscheint es erst in den Jahren, in denen **verwenden** angehakt ist.

### Konto ändern (Bezeichnung, Kennzahl, Profit-Center, Stichprobe)
- **So geht es:** Kontenstamm → Wert in der Zeile ändern → **Speichern**. **Aktualisieren** verwirft ungespeicherte Änderungen.
- **Wer darf:** wie oben.
- **Danach:** Kennzahl und Profit-Center wirken sofort auf Jahresabschluss, Finanzübersicht und Auswertungen, auch für vergangene Jahre. Ohne Haken **Zufallsstichprobe** kommen Belege des Kontos nicht mehr in die Stichprobe der Kassenprüfung.

### Konto für ein Jahr verwenden
- **So geht es:** Kontenstamm → mit **Ein Jahr zurück**/**Ein Jahr vor** das Jahr in die Spalten holen → Haken **verwenden** setzen oder den **Vorschlag** (Glühbirne) übernehmen → **Speichern**.
- **Wer darf:** wie oben.
- **Danach:** Das Konto erscheint in diesem Jahr in den Kontenlisten der FI-Belege. Ohne Haken bleibt es für alte Buchungen erhalten, ist aber nicht mehr auswählbar.

### Anfangs- und Endbestand eines Geldkontos pflegen
- **So geht es:** Reiter **Anfangsbestände Geldkonten** → **Geschäftsjahr** → Werte eintragen → **Speichern** in der Zeile.
- **Wer darf:** wie oben.
- **Danach:** Die FI-Belege und die Kassenprüfung rechnen mit diesem Anfangsbestand; die **Differenz Endbestand** zeigt Abweichungen zu den Buchungen. Die Änderung steht im Protokoll.

### Produkt anlegen
- **So geht es:** Produkte und Preise → **Alle Produkte** → **+ Produkt anlegen …** → Bereich → Bezeichnung, Preis, Gästepreis, Erlöskonto, Gültig ab → **Speichern**.
- **Wer darf:** mit dem Recht *Produkte pflegen …*.
- **Danach:** Das Produkt ist ab dem Stichtag in Theke, Verzehrbuch bzw. Rechnungen verwalten wählbar. Hallenprodukte bekommen ihre Uhrzeiten im Wochenplan.

### Zeitraum ändern
- **So geht es:** in der Zeile Symbol **Zeitraum ändern** → Werte ändern → **Speichern**.
- **Wer darf:** wie Produkt anlegen.
- **Danach:** Ändert nur diesen Zeitraum, ohne neue Gültigkeit. Das Erlöskonto gilt für alle Zeiträume des Produkts. Schon gestellte Rechnungen bleiben unverändert.

### Neuer Preis ab Stichtag
- **So geht es:** Symbol **Neuer Preis ab Stichtag** → neuer Preis und Stichtag → **Speichern**.
- **Wer darf:** wie Produkt anlegen.
- **Danach:** Der bisherige Preis endet am Vortag, der neue gilt ab dem Stichtag. Bisherige Verkäufe behalten ihren alten Preis.

### Produkt beenden
- **So geht es:** Symbol **Produkt beenden** → **Nicht mehr gültig ab** → **Beenden**.
- **Wer darf:** wie Produkt anlegen.
- **Danach:** Das Produkt gilt bis zum Vortag und ist danach nicht mehr wählbar; spätere Zeiträume entfallen.

### Bild, Gruppe und Auswahl eines Produkts
- **So geht es:** Sicht **Speisen und Gästepreise** → Stift am Produkt → Bild (**Foto hochladen**, **Aus Immich wählen**, **Entfernen**), **Gruppe an der Theke**, Reihenfolge, Beilagen und Extras, Haken → **Speichern**.
- **Wer darf:** Recht *Verzehr verwalten*. **Aus Immich wählen** braucht die eingerichtete Schnittstelle Immich.
- **Danach:** Theke und Mein Verzehr zeigen die Kachel sofort mit Bild in der Gruppe. Das Bild wird gleich beim Hochladen gespeichert; Preise ändern sich nur, wenn du sie änderst.

### Gruppen und Beilagen/Extras verwalten
- **So geht es:** Sicht **Speisen und Gästepreise** → **Gruppen** bzw. **Beilagen und Extras** → anlegen, ändern, sortieren, löschen.
- **Wer darf:** Recht *Verzehr verwalten*.
- **Danach:** Die Reiter und Auswahlen an der Theke ändern sich sofort. Bereits gebuchte Positionen behalten ihren Text und Preis.

### Erlöskonto je Bereich
- **So geht es:** **Erlöskonto je Bereich** → je Bereich **unverändert**, **Standard** oder ein Konto → bei Bedarf **nur Produkte ohne eigenes Erlöskonto** → **Übernehmen**.
- **Wer darf:** wie Produkt anlegen.
- **Danach:** Künftige Verkäufe dieser Produkte werden auf das neue Konto gebucht.

### Hallenpreise pflegen (Wochenplan)
- **So geht es:** Sicht **Hallenpreise (Wochenplan)** → Preisgruppe und Zeitraum → Blöcke anlegen, ändern, mit **Mo–Fr**/**Sa/So**/**alle Tage** übernehmen oder **Löschen** → **Fertig** → oben **Prüfen** → **Speichern**. Statt des Wochenplans kannst du mit **Tabellen** die Zeitfenster als Liste bearbeiten.
- **Günstiger Preis für schwache Zeiten:** Bei **Einzelbuchung Winter** zuerst einen neuen Zeitraum anlegen, dann **Preis** (Schlüssel 013), Bezeichnung und Preis eintragen und die schwach gebuchten Zeiten im Plan markieren. Der Preis hängt an der Uhrzeit, nicht daran, wie kurzfristig gebucht wird.
- **Wer darf:** Hallenwart oder Kassenwart mit dem Recht *Hallenpreise pflegen*.
- **Danach:** **Speichern** ist erst nach einer fehlerfreien **Prüfung** frei; nach jeder Änderung musst du erneut prüfen. Die App „Rechnungen verwalten“ rechnet neue Buchungen mit den neuen Preisen, bestehende Rechnungen bleiben.

### Neuer Preiszeitraum
- **So geht es:** Wochenplan → **Neuer Zeitraum ab** Datum → **Anlegen** (in der Tabellenansicht **Neuer Zeitraum** beim Produkt) → anpassen → **Prüfen** → **Speichern**.
- **Wer darf:** wie Hallenpreise pflegen.
- **Danach:** Der neue Zeitraum übernimmt den bisherigen Plan als Vorlage; der alte endet automatisch am Vortag.

### Preis in der Preisgruppe anlegen
- **So geht es:** Wochenplan → **Preise der Gruppe** → **Preis** → **Bezeichnung**, **Preis je Stunde (EUR)** → **Prüfen** → **Speichern**.
- **Wer darf:** wie Hallenpreise pflegen.
- **Danach:** Der Preis kann als Block in den Wochenplan gesetzt werden.

## Gut zu wissen

- Ein Preis gilt erst ab seinem Stichtag. Lege neue Preise rechtzeitig vor der Saison an.
- Buchungen über mehrere Preisblöcke werden anteilig je Minute berechnet.
- Ein Konto ohne Haken bei **verwenden** erscheint im Jahr nicht in den Kontenlisten, bleibt aber für alte Buchungen erhalten.
- Kennzahl und Profit-Center steuern Jahresabschluss und Auswertungen; ändere sie am besten vor dem Jahresabschluss.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Konto fehlt in den FI-Belegen. | Im Kontenstamm für das Jahr **verwenden** anhaken und **Speichern**. |
| In der App „Rechnungen verwalten“ steht ein Preisfehler. | Im Wochenplan fehlt für Tag und Uhrzeit ein Block, oder es gibt für das Datum keinen Zeitraum. |
| Der Anfangsbestand stimmt nicht. | Unter **Anfangsbestände Geldkonten** den Wert prüfen; die **Differenz Endbestand** zeigt Abweichungen zum Vorjahr. |
