---
titel: Auftragsliste
teil: 2
reihenfolge: 10
apps: /transport/auftraege
fuer: Disposition und Buchhaltung
stand: 2026-12-21
---
Die Auftragsliste ist der Arbeitsplatz von Euroflex: Hier siehst du alle Fracht- und Holzträgeraufträge eines Jahres, legst neue an, wählst Aufträge aus und rechnest sie ab, druckst und versendest die Dokumente. Ein Klick auf eine Zeile öffnet den Auftrag.

Du findest die App im Menü unter **Euroflex → Aufträge** oder über die Kachel **Auftragsverwaltung**.

![Auftragsliste mit Status, Route mit Lade- und Entladezeit, Beträgen und Abrechnungsstatus (Testdaten)](bilder/auftraege-liste.png)

## Die Seite auf einen Blick

| Bereich | Was du dort findest |
| --- | --- |
| Kopf | Filter **Geschäftsjahr**, **Fakturadatum**, **Status**, **Zahlung** und **Suche**, rechts die Summen **Frachtpreis EK**, **Frachtpreis VK**, **Rechnungsbetrag** (in der Baumansicht zusätzlich **Saldo**) |
| Kopf rechts | Auswahl und Speichern der **Ansicht** (Variante), **Hilfe** |
| Leiste über der Tabelle | links **Aufträge (Anzahl)** und die Auswahl, rechts **Spalten**, **Ablageordner**, Umschalter **Liste / Baum**, **Neu**, **Auftrag**, **Einzelrechnungen**, **Sammelrechnung**, **Rechnung korrigieren**, **Rechnung entfernen**, **Zahlung**, **Drucken**, **Neu ablegen**, **Versenden…**, **E-Rechnung / Paperless** |
| Tabelle | die Aufträge, neueste oben; je Zeile Status, Beteiligte, Route, Preise, Rechnung und Abrechnung |

Welche Knöpfe und Spalten du siehst, hängt von deinen Rechten und den eingeschalteten Funktionen ab (siehe [Euroflex auf einen Blick](kapitel:transport-einstieg)).

## Aufträge finden und filtern

![Filter im Kopf der Auftragsliste und Summen rechts (Testdaten)](bilder/auftraege-filter.png)

| Filter | Wirkung |
| --- | --- |
| **Geschäftsjahr** | Jahr der Auftragsnummer; **Alle Jahre** zeigt alles |
| **Fakturadatum** | **Alle**, **Seit Vortag**, **Letzte 30 Tage**, **Letzte 3 Monate** – nur Aufträge, deren Rechnung in diesem Zeitraum erstellt wurde |
| **Status** | **Alle**, **Offen** (weder Rechnung noch ohne Rechnung abgeschlossen), **Fakturiert**, **Ohne Rechnung** |
| **Zahlung** | **Alle**, **Nur angelegt**, **Abgerechnet, nicht bezahlt**, **Zahlung überfällig**, **Bezahlt** |
| **Suche** | Auftragsnummer, Kennzeichen, Kunde, Unternehmer, Ort der Route oder Rechnungsnummer – sofort beim Tippen; das **x** leert das Feld |

Die Summen rechts im Kopf rechnen immer über die Aufträge, die gerade angezeigt werden. Filter, Suche und Auswahl bleiben erhalten, wenn du einen Auftrag öffnest und zurückkommst.

**Ansicht speichern:** Über das Diskettensymbol im Kopf sicherst du die aktuellen Filter (und mit dem Recht **Tabellen anpassen** auch Spalten, Spaltenfilter und Sortierung) als Variante, z. B. „Offene Rechnungen“. Die Auswahlliste daneben wendet eine gespeicherte Variante an, der Papierkorb löscht sie.

## Die Spalten der Liste

![Spalten Auftrag mit Belegen, Route mit Lade- und Entladezeit, Rechnung und Abrechnung (Testdaten)](bilder/auftraege-spalten.png)

| Spalte | Inhalt | Was du anklicken kannst |
| --- | --- | --- |
| **Status** | **Offen**, **Fakturiert** oder **Ohne Rechnung** | ganze Zeile: Auftrag öffnen |
| **Auftrag** | Auftragsnummer, darunter Kennzeichen bzw. „2 Fahrten“. Kleine Marken zeigen Belege in Paperless: **Posteingang**-Symbol = aus E-Mails abgelegt, **Dokumente**-Symbol = eigene Ablage (Ausdrucke, von Hand abgelegt) | ganze Zeile: Auftrag öffnen |
| **Art** | Fracht oder Holzträger | – |
| **Angelegt** | Anlagedatum | – |
| **Kunde**, **Unternehmer** | Namen aus den Kontakten | – |
| **Route · Laden / Entladen** | Orte, darunter mit Pfeil nach oben der Ladetermin des ersten Stops und mit Pfeil nach unten der Entladetermin der letzten Entladestelle (ohne das Recht dafür nur **Route** und eine eigene Spalte **Ladedatum**) | – |
| **Fracht EK** | Preis des Kunden (geht in die Rechnung) | – |
| **Fracht VK** | Preis des Unternehmers (steht im Transportauftrag) | – |
| **Betrag** | Rechnungsbetrag (Fracht EK bzw. Holzträger) | – |
| **Rechnung** | Rechnungsnummer und Datum, „… in Korrektur“, „ohne Rechnung, Datum“ oder „offen“; darunter ggf. **Dokumente fehlen** | Mauszeiger: Grund bzw. Vermerk |
| **Abrechnung** | drei Symbole **angelegt · abgerechnet · bezahlt**, darunter z. B. „fällig 05.01.“, „12 Tage überfällig“, „bezahlt 03.01.“ | Mauszeiger: Datum bzw. Rechnungsnummer |

Gestrichelte Symbole sind noch offen, ein farbiges Symbol ist erledigt. **Überfällig** (orange) zeigt die Liste erst drei Tage nach der Fälligkeit; ohne Rechnung abgeschlossene Aufträge gelten als bezahlt.

Über den Spaltenkopf sortierst und filterst du einzelne Spalten. Breite Spalten wie **Art**, **Angelegt** und **Fracht VK** blendet die Liste auf kleinen Bildschirmen aus.

### Spalten anpassen

![Dialog „Auftragsliste anpassen“: Spalten ein- und ausblenden, Filter setzen (Testdaten)](bilder/auftraege-spalten-anpassen.png)

Mit dem Recht **Tabellen anpassen** steht über der Tabelle der Knopf **Spalten**. Im Dialog blendest du Spalten ein und aus, setzt Filter je Spalte (**Filter setzen**) und legst die Sortierung fest; **Zurücksetzen** stellt alles wieder her, **Schließen** übernimmt. Aktive Filter stehen als Zeile über der Tabelle und lassen sich dort mit **x** entfernen. Speicherst du danach die Ansicht als Variante, gehören die Spalten dazu. **Status** und **Auftrag** lassen sich nicht ausblenden.

## Baumansicht: Einnahmen und Ausgaben

![Baumansicht nach Auftragsart und Kunde mit Einnahmen, Ausgaben und Saldo (Testdaten)](bilder/auftraege-baum.png)

Der Umschalter **Liste / Baum** (zwei Symbole rechts in der Leiste) zeigt die Aufträge als Baum: Auftragsart → Kunde → Auftrag. Je Ebene stehen **Einnahmen** (Rechnungsbetrag), **Ausgaben** (Fracht EK an den Unternehmer) und **Saldo**, im Kopf der **Saldo** aller angezeigten Aufträge.

- **Alle aufklappen** und **Alle zuklappen** (zwei Symbole neben dem Umschalter) öffnen bzw. schließen alle Ebenen.
- Das Kästchen vor einem Auftrag wählt ihn aus, die Nummer öffnet ihn. Unter der Nummer steht der Rechnungsstand.
- Alle Knöpfe der Leiste wirken auch hier auf die ausgewählten Aufträge.

## Aufträge auswählen

![Leiste mit drei ausgewählten Aufträgen und den Knöpfen für die Auswahl (Testdaten)](bilder/auftraege-auswahl.png)

Die meisten Knöpfe wirken auf die **ausgewählten** Aufträge: Setze das Häkchen vorn in der Zeile (in der Liste) bzw. das Kästchen (im Baum). Links in der Leiste steht „3 ausgewählt, davon 2 offen“; **Auswahl aufheben** leert sie. Ein Knopf ist grau, solange die Auswahl nicht passt, z. B. **Sammelrechnung** erst ab zwei offenen Aufträgen.

## Funktionen im Einzelnen

### Neu → Frachtauftrag / Holzträgerauftrag

![Menü „Neu“ mit Frachtauftrag, Frachtauftrag aus Beleg und Holzträgerauftrag (Testdaten)](bilder/auftraege-neu.png)

- **So geht es:** **Neu** klicken und **Frachtauftrag** oder **Holzträgerauftrag** wählen. Die leere Erfassungsmaske öffnet sich, siehe [Auftrag erfassen und bearbeiten](kapitel:transport-auftrag-bearbeiten).
- **Wer darf:** Disposition, Recht **Aufträge anlegen und ändern**.
- **Danach:** Nach **Speichern** kommst du zurück in die Liste, die Meldung nennt die neue Auftragsnummer.

### Neu → Frachtauftrag aus Beleg…

![Dialog „Frachtauftrag aus Beleg“ mit der Ablagefläche (Testdaten)](bilder/auftraege-aus-beleg.png)

- **So geht es:** **Neu → Frachtauftrag aus Beleg…** wählen und die Bestellung des Kunden (PDF oder Foto) in die Fläche ziehen oder anklicken und auswählen. Das Portal liest den Beleg und öffnet die Erfassungsmaske vorausgefüllt.
- **Wer darf:** Recht **Auftrag aus Beleg**; die Funktion muss eingeschaltet sein.
- **Danach:** Nichts ist gespeichert, bis du **Speichern** klickst. Sieht der Beleg nicht nach einem Frachtauftrag aus, bleibt der Dialog mit einem Hinweis offen; **Abbrechen** schließt ihn. Mehr in [Auftrag erfassen und bearbeiten](kapitel:transport-auftrag-bearbeiten).

### Auftrag → Zusammenführen (mehrere Fahrten) …

![Rückfrage „Aufträge zusammenführen“ (Testdaten)](bilder/auftraege-zusammenfuehren.png)

- **So geht es:** mindestens zwei **offene** Aufträge desselben Transports auswählen, **Auftrag → Zusammenführen (mehrere Fahrten) …**. Die Rückfrage nennt, welcher Auftrag bleibt und wie viele Fahrten er danach hat. **Zusammenführen** bestätigt.
- **Wer darf:** Recht **Aufträge anlegen und ändern**.
- **Danach:** Die anderen Aufträge werden zu weiteren Fahrten (Unternehmer, Kennzeichen, Fahrzeugtyp, Frachtpreis VK, Ladedatum), Frachtpreis EK wird addiert, Besonderheiten und zugeordnete Dokumente ziehen um. Ihre Nummern entfallen und werden nicht neu vergeben. Das lässt sich **nicht automatisch rückgängig** machen. Zusammenführen lassen sich nur Frachtaufträge ohne Holzträger mit demselben Kunden, demselben Rechnungsempfänger, gleicher Mehrwertsteuer und denselben Lade- und Entladestellen; sonst nennt eine Meldung den Grund. Weicht die Auftragsnr. Kunde oder Ladenummer ab, gilt die des bleibenden Auftrags (Hinweis in der Rückfrage).

### Auftrag → Ohne Rechnung abschließen …

![Rückfrage „Ohne Rechnung abschließen“ mit Pflichtfeld Grund (Testdaten)](bilder/auftraege-ohne-rechnung.png)

- **So geht es:** offene Aufträge auswählen, **Auftrag → Ohne Rechnung abschließen …**, einen **Grund** eintragen (Pflicht), **Abschließen**.
- **Wer darf:** Recht **Aufträge anlegen und ändern**.
- **Danach:** Die Aufträge stehen unter Status **Ohne Rechnung**, der Grund im Mauszeiger der Spalte **Rechnung** und im Änderungsbeleg. Für die Abrechnung gelten sie als bezahlt.

### Auftrag → Wieder öffnen

- **So geht es:** ohne Rechnung abgeschlossene Aufträge auswählen, **Auftrag → Wieder öffnen**.
- **Wer darf:** Recht **Aufträge anlegen und ändern**.
- **Danach:** Die Aufträge sind wieder **Offen**.

### Einzelrechnungen, Sammelrechnung, Rechnung korrigieren, Rechnung entfernen, Zahlung

Diese Knöpfe erklärt das Kapitel [Rechnungen und Zahlungen](kapitel:transport-rechnungen).

### Drucken, Neu ablegen, Versenden…, E-Rechnung / Paperless, Ablageordner

Diese Knöpfe erklärt das Kapitel [Drucken, Ablage und Versand](kapitel:transport-drucken-versenden).

### Dateien auf eine Zeile ziehen

![Eine Datei wird auf die Zeile eines Auftrags gezogen, die Zeile ist gestrichelt markiert (Testdaten)](bilder/auftraege-ziehen.png)

- **So geht es:** Eine oder mehrere Dateien (z. B. aus dem Explorer oder Outlook) auf die **Zeile** eines Auftrags ziehen. Die Zeile wird gestrichelt umrandet, loslassen legt ab.
- **Wer darf:** Recht **Aufträge anlegen und ändern**.
- **Danach:** Die Dateien landen wie im Abschnitt **Dokumente** des Auftrags im Ablageordner und, wenn eingerichtet, in Paperless (Feld „Auftrag“). Unten im Bild läuft die Ablage mit Fortschritt. Ist weder Paperless noch ein Ablageordner eingerichtet, kommt eine Fehlermeldung.

## Gut zu wissen

- Die Liste lädt immer das gewählte **Geschäftsjahr**. Suchst du einen alten Auftrag, stelle **Alle Jahre** ein.
- **Fracht EK** ist der Preis des Kunden, **Fracht VK** der des Unternehmers – so heißen die Felder seit der Übernahme aus SAP.
- Fehlen die Firmendaten (Name, Bank), steht oben ein Hinweis mit **Einstellungen öffnen** (nur mit dem Recht **Stammdaten pflegen**).

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Auftrag fehlt | **Geschäftsjahr**, **Status**, **Zahlung** und **Suche** prüfen; ein Spaltenfilter steht als Zeile über der Tabelle. |
| Knopf ist grau | Die Auswahl passt nicht, z. B. **Einzelrechnungen** nur für offene Aufträge, **Zahlung** nur für fakturierte. |
| „Zusammenführen nicht möglich“ | Die Meldung nennt den Grund, z. B. anderer Kunde, andere Route, Holzträger oder schon eine Rechnung. |
| Spalte **Abrechnung** fehlt | Das Recht **Abrechnungsstatus sehen** fehlt oder die Funktion ist abgeschaltet. |
