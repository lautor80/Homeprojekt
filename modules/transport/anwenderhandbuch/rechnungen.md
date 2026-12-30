---
titel: Rechnungen und Zahlungen
teil: 2
reihenfolge: 30
sichtbar: /transport/auftraege
fuer: Buchhaltung
stand: 2026-12-30
---
Aus offenen Aufträgen erzeugst du Rechnungen: je Auftrag eine **Einzelrechnung** oder mehrere Aufträge in einer **Sammelrechnung**. Jede Rechnung ist ein PDF mit eingebetteter E-Rechnung (ZUGFeRD); daneben gibt es die XRechnung als XML. Ist das Geld da, erfasst du den Zahlungseingang. Fehler in einer Rechnung korrigierst du mit derselben Rechnungsnummer.

Alle Knöpfe stehen in der [Auftragsliste](kapitel:transport-auftraege) und wirken auf die ausgewählten Aufträge; **Einzelrechnung** und **Rechnung korrigieren** gibt es auch im Auftrag.

![Auftragsliste mit fakturierten Aufträgen, Rechnungsnummer und Abrechnungsstatus (Testdaten)](bilder/rechnung-liste.png)

## So entsteht eine Rechnung

```ablauf
Buchhaltung: offene Aufträge auswählen
Buchhaltung: Einzelrechnungen oder Sammelrechnung
Portal: Rechnungsnummer vergeben, PDF mit ZUGFeRD erzeugen, im Ablageordner speichern
Buchhaltung: Rechnung versenden
Kunde: zahlt bis zum Fälligkeitsdatum
Buchhaltung: Zahlung als bezahlt markieren
```

Die Rechnungsnummer kommt aus dem Nummernkreis des Jahres und wird lückenlos vergeben. Das Rechnungsdatum ist der Tag der Erstellung, das Fälligkeitsdatum ergibt sich aus dem **Zahlungsziel** der Firmendaten. Empfänger ist der abweichende Rechnungsempfänger, sonst der Kunde.

![PDF-Vorschau einer Rechnung mit Rechnungsnummer, Route und Positionen (Testdaten)](bilder/rechnung-pdf.png)

## Funktionen im Einzelnen

### Einzelrechnungen

- **So geht es:** offene Aufträge auswählen, **Einzelrechnungen**. Im Auftrag selbst heißt der Knopf **Einzelrechnung** (speichert vorher).
- **Wer darf:** Buchhaltung, Recht **Rechnungen erstellen**.
- **Danach:** Jeder Auftrag bekommt seine eigene Rechnung. Die **PDF-Vorschau** zeigt die Rechnungen nacheinander (Auswahl **Dokument** oben) und speichert sie im Ordner des Auftrags. Aufträge, die schon eine Rechnung haben, werden übersprungen – die Meldung nennt, wie viele.

### Sammelrechnung

![PDF-Vorschau einer Sammelrechnung über mehrere Aufträge (Testdaten)](bilder/rechnung-sammel.png)

- **So geht es:** mindestens zwei offene Aufträge desselben Kunden auswählen, **Sammelrechnung**.
- **Wer darf:** Recht **Rechnungen erstellen**.
- **Prüfung beim Erstellen:** Haben die markierten Aufträge **verschiedene Rechnungsempfänger**, fragt das Portal nach, bevor die Nummer vergeben wird: Die Rückfrage **Sammelrechnung: verschiedene Rechnungsempfänger** nennt jeden Empfänger mit seinen Aufträgen und sagt, wer mit welcher Anschrift auf der Rechnung steht – und welche Aufträge damit an diesen Empfänger berechnet werden. **Trotzdem erstellen** erzeugt die Sammelrechnung (die Bestätigung steht im Änderungsbeleg), **Abbrechen** erzeugt nichts – dann die Auswahl ändern oder Einzelrechnungen nehmen. Bei nur einem Empfänger kommt keine Rückfrage.
- **Danach:** Eine Rechnung mit einer Position je Auftrag. Empfänger und Anschrift kommen aus dem ersten Auftrag (kleinste Auftragsnummer). Das PDF liegt im Ordner **jedes** beteiligten Auftrags. Alle Aufträge zeigen dieselbe Rechnungsnummer.

![Rückfrage „Sammelrechnung: verschiedene Rechnungsempfänger“ mit „Trotzdem erstellen“ und „Abbrechen“ (Testdaten)](bilder/rechnung-sammel-empfaenger.png)

### Holzträger-Rechnung an eine Marktkette (z. B. Globus)

![Rechnung an die Zentrale: links ihre GLN, in der Spalte Route der belieferte Markt mit GLN und die Holzträger einzeln (Testdaten)](bilder/rechnung-markt.png)

- **So geht es:** Im Holzträgerauftrag den belieferten **Markt** als **Kunde** und die **Zentrale** als **abweichenden Rechnungsempfänger** eintragen, dann die Rechnung wie gewohnt erstellen. Die **GLN** pflegst du bei beiden in den [Kontakten](kapitel:transport-kontakte).
- **Wer darf:** Recht **Rechnungen erstellen**; die GLN mit **Kontakte anlegen und ändern**.
- **Danach:** Die Rechnung geht an die Zentrale, unter ihrer Anschrift steht ihre GLN. In der Spalte Route steht „Lieferung an …“ mit Anschrift und GLN des Markts, darunter jeder Holzträger mit Anzahl, Einzelpreis und Betrag, die Fracht als eigene Zeile. Die E-Rechnung enthält dieselben Angaben. In einer Sammelrechnung nennt jede Position ihren Markt.
- **Fehlt die GLN** auf der Rechnung, ist sie im Kontakt nicht eingetragen. Bei Frachtaufträgen zeigt die Spalte Route wie bisher Lade- und Lieferort.

### Rechnung korrigieren

![Rückfrage „Rechnung korrigieren“ mit Pflichtfeld für den Vermerk (Testdaten)](bilder/rechnung-korrigieren.png)

- **So geht es:** fakturierte Aufträge auswählen (oder im Auftrag), **Rechnung korrigieren**, einen **Vermerk** eintragen, der die Änderung erklärt (Pflicht), **Zur Korrektur öffnen**. Dann den Auftrag ändern und **Speichern und Rechnung erzeugen** (im Auftrag) bzw. **Einzelrechnungen** (in der Liste).
- **Wer darf:** Recht **Rechnungen erstellen**.
- **Danach:** Geöffnet wird immer die ganze Rechnung, bei einer Sammelrechnung mit allen Aufträgen. Die Liste zeigt „*Nummer* in Korrektur“. Die neue Rechnung bekommt **dieselbe Nummer und dasselbe Rechnungsdatum**; der Vermerk steht als „Korrigierte Rechnung vom …: …“ über den Positionen und in der E-Rechnung. In Paperless kommt sie als neue Version an dasselbe Dokument. Ein erfasster Zahlungseingang bleibt.

### Rechnung entfernen

![Rückfrage „Rechnung entfernen“ mit Pflichtfeld Grund (Testdaten)](bilder/rechnung-entfernen.png)

- **So geht es:** fakturierte Aufträge auswählen, **Rechnung entfernen**, **Grund** eintragen, **Entfernen**.
- **Wer darf:** Recht **Rechnungen entfernen** (eigenes Recht, sparsam vergeben).
- **Danach:** Rechnungsnummer und Fakturadatum sind gelöscht, die Aufträge wieder **Offen** – bei einer Sammelrechnung **alle** ihre Aufträge (die Rückfrage nennt sie). Die Nummer wird nicht neu vergeben; versendete oder in Paperless abgelegte Rechnungen bleiben dort. Eine Rechnung in Korrektur wird damit samt vorgemerkter Nummer verworfen.

> Nur für Fehler, die keine Rechnung hätten werden dürfen. Für inhaltliche Fehler ist **Rechnung korrigieren** der richtige Weg.

### Zahlung → Als bezahlt markieren …

![Dialog „Zahlungseingang erfassen“ mit dem Datum „Bezahlt am“ (Testdaten)](bilder/rechnung-zahlung.png)

- **So geht es:** fakturierte, noch nicht bezahlte Aufträge auswählen, **Zahlung → Als bezahlt markieren …**, Datum **Bezahlt am** wählen (vorbelegt heute), **Als bezahlt markieren**.
- **Wer darf:** Recht **Zahlungseingang erfassen und zurücknehmen**.
- **Danach:** Die ganze Rechnung gilt ab diesem Datum als bezahlt, bei einer Sammelrechnung alle ihre Aufträge. In der Spalte **Abrechnung** wird das dritte Symbol grün, darunter „bezahlt TT.MM.“.

### Zahlung → Zahlung zurücknehmen

- **So geht es:** bezahlte Aufträge auswählen, **Zahlung → Zahlung zurücknehmen**.
- **Wer darf:** Recht **Zahlungseingang erfassen und zurücknehmen**.
- **Danach:** Die Rechnung ist wieder offen bzw. überfällig.

### E-Rechnung (ZUGFeRD / XRechnung)

![Dialog „E-Rechnung“ mit Vorschau, XML und Prüfung des ZUGFeRD-PDFs (Testdaten)](bilder/rechnung-erechnung.png)

- **So geht es:** **genau eine** Rechnung auswählen (bei einer Sammelrechnung reicht ein Auftrag), **E-Rechnung / Paperless → E-Rechnung (ZUGFeRD / XRechnung)**.
- **Wer darf:** Recht **Versenden (E-Mail, Paperless)**.
- **Danach:** Der Dialog zeigt drei Reiter: **Vorschau** (lesbar), **XML (XRechnung)** und **Prüfung ZUGFeRD-PDF** (Ergebnis der Prüfung, Hinweise wie fehlende E-Mail des Empfängers). Unten **XRechnung (XML)** und **factur-x.xml** zum Herunterladen, **Schließen**.

### Rechnung an Paperless senden

- **So geht es:** fakturierte Aufträge auswählen, **E-Rechnung / Paperless → Rechnung an Paperless senden**.
- **Wer darf:** Recht **Versenden (E-Mail, Paperless)**; Paperless muss für Euroflex eingerichtet sein.
- **Danach:** Ein Dialog nennt je Rechnung, ob sie abgelegt wurde. Meist ist das nicht nötig, weil Drucken und Versenden automatisch ablegen.

## Abrechnungsstatus lesen

![Spalte „Abrechnung“ mit den Zuständen angelegt, abgerechnet, bezahlt und überfällig (Testdaten)](bilder/rechnung-status.png)

| Symbole | Bedeutung |
| --- | --- |
| nur das erste farbig | Auftrag angelegt, noch keine Rechnung |
| erstes und zweites farbig, darunter „fällig TT.MM.“ | abgerechnet, Zahlung offen |
| drittes orange, „… Tage überfällig“ | mehr als drei Tage nach Fälligkeit nicht bezahlt |
| alle drei farbig, drittes grün, „bezahlt TT.MM.“ | bezahlt |
| „ohne Rechnung“ | ohne Rechnung abgeschlossen, gilt als bezahlt |

Mit dem Filter **Zahlung → Zahlung überfällig** im Kopf hast du die Mahnliste.

## Gut zu wissen

- Die Rechnung druckt Firmendaten, Bank, Logo und USt-Satz aus **Administration → Einstellungen → Euroflex → Firma und Bank**.
- Ohne Mehrwertsteuer steht der Grund (Reverse Charge oder Drittland) unter dem Rechnungsbetrag, siehe [Auftrag erfassen und bearbeiten](kapitel:transport-auftrag-bearbeiten).
- Bei Holzträgeraufträgen stehen die Holzträger als Unterzeilen „Anzahl x Text à Preis“; geht die Rechnung an einen abweichenden Empfänger, nennt die Spalte Route den belieferten Markt mit GLN.
- Rechnungsnummer heißt auf dem PDF ausgeschrieben „Rechnungsnummer“ (so erkennt DATEV sie beim Belegimport).

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| **Sammelrechnung** ist grau | Mindestens zwei **offene** Aufträge auswählen. |
| „Aufgrund bereits bestehender Rechnungen wurden … Aufträge nicht bearbeitet“ | Diese Aufträge hatten schon eine Rechnung; nichts zu tun. |
| E-Rechnung: „Bitte nur eine Rechnung markieren“ | Nur Aufträge **einer** Rechnung auswählen. |
| Prüfung meldet fehlende Angaben | Firmendaten (E-Mail, USt-IdNr., Bank) oder Kontakt des Empfängers ergänzen, dann **Rechnung korrigieren**. |
