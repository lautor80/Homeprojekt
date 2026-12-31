---
titel: Auftrag erfassen und bearbeiten
teil: 2
reihenfolge: 20
sichtbar: /transport/auftraege
fuer: Disposition
stand: 2026-12-31
---
Ein Auftrag hält alles zu einem Transport zusammen: Kunde, Unternehmer und Rechnungsempfänger, Preise, Fahrzeug und Ladung, Lade- und Entladestellen, Fahrten mit mehreren LKW, bei Holzträgeraufträgen die Positionen, dazu Dokumente und Besonderheiten. Aus diesen Angaben entstehen Transportauftrag, Lieferschein und Rechnung.

Du öffnest einen Auftrag mit einem Klick auf seine Zeile in der [Auftragsliste](kapitel:transport-auftraege), einen neuen über **Neu**. Hilfe zu dieser Seite gibt es über das **Fragezeichen** in der Kopfzeile.

![Frachtauftrag mit Beteiligten, Auftragsdaten und Stops (Testdaten)](bilder/auftrag-ueberblick.png)

## Die Seite auf einen Blick

| Bereich | Was du dort findest |
| --- | --- |
| Kopf | Titel mit Auftragsart und Nummer, rechts **Speichern**, **Einzelrechnung** bzw. **Speichern und Rechnung erzeugen**, **Rechnung korrigieren**, **Ausblenden (ohne Rechnung)**, **Drucken**, **Versenden…**, **Änderungshistorie** und **x** (zurück zur Liste) |
| Beteiligte | Kunde, Unternehmer, abweichender Rechnungsempfänger; Knöpfe **Kontakt anlegen** und **Kontakt bearbeiten** |
| Auftragsdaten | drei Spalten **Auftrag**, **Fahrzeug und Ladung**, **Rechnung** |
| Erster Stop / Zweiter Stop | Lade- und Entladestellen (nur Frachtauftrag) |
| Fahrten | Anzahl LKW, je LKW Unternehmer, Fahrzeug, Preis und Haken „Rechnung da“ (nur Frachtauftrag) |
| Holzträger | Positionen mit Menge und Preis (nur Holzträgerauftrag) |
| Dokumente | Paperless, Ablageordner, Posteingang und Ablagefläche (erst nach dem ersten Speichern) |
| Besonderheiten | freier Text |

Über den Abschnitten springt eine Leiste zu jedem Abschnitt. Ein fakturierter Auftrag ist schreibgeschützt (Hinweis oben); ändern lassen sich dann nur **Dokumente fehlen**, die **Besonderheiten** und die Zuordnung von Dokumenten.

## Beteiligte

![Abschnitt Beteiligte mit Kunde, Unternehmer und abweichendem Rechnungsempfänger (Testdaten)](bilder/auftrag-beteiligte.png)

| Feld | Bedeutung |
| --- | --- |
| **Kunde** | Auftraggeber; bekommt den Lieferschein und, ohne abweichenden Empfänger, die Rechnung |
| **Unternehmer** | Frachtführer der ersten Fahrt; bekommt den Transportauftrag |
| **Abweichender Rechnungsempfänger** | bekommt die Rechnung statt des Kunden (z. B. Zentrale einer Marktkette) |

1. Tippe im Feld **Name** einige Buchstaben des Namens oder Orts und wähle den Kontakt aus der Liste.
2. Straße, Land/PLZ/Ort, Telefon und E-Mail kommen aus dem Kontakt und lassen sich hier nicht ändern.

### Kontakt anlegen

![Dialog „Neuer Kontakt“ mit der Fläche „Kontaktdaten einfügen“ (Testdaten)](bilder/auftrag-kontakt-neu.png)

- **So geht es:** **Kontakt anlegen** und wählen, wofür: **als Kunde**, **als Unternehmer** (bei mehreren Fahrten je Fahrt), **als abw. Rechnungsempfänger** oder **ohne Zuordnung**. Felder ausfüllen oder oben Signatur, Impressum, Visitenkarte oder Screenshot einfügen (siehe [Kontakte](kapitel:transport-kontakte)), dann **Anlegen**.
- **Wer darf:** Recht **Kontakte anlegen und ändern**, solange der Auftrag geändert werden darf.
- **Danach:** Der neue Kontakt steht sofort im gewählten Feld. **Auftrag speichern nicht vergessen** – die Meldung erinnert daran.

### Kontakt bearbeiten

- **So geht es:** **Kontakt bearbeiten** und den Kontakt des Auftrags wählen (z. B. „Kunde: …“), ändern, **Speichern**.
- **Wer darf:** Recht **Kontakte anlegen und ändern**.
- **Danach:** Die Änderung gilt für **alle** Aufträge mit diesem Kontakt.

## Auftragsdaten

![Abschnitt Auftragsdaten mit den Spalten Auftrag, Fahrzeug und Ladung, Rechnung (Testdaten)](bilder/auftrag-daten.png)

| Feld | Bedeutung |
| --- | --- |
| **Auftragsnummer** | wird beim ersten Speichern vergeben; vorher „(vorläufig)“ |
| **Anlagedatum**, **Leistungsdatum** | Leistungsdatum steht auf der Rechnung |
| **Auftragsnr. Kunde** | Bestellnummer des Kunden (bis 40 Zeichen), steht auf Rechnung und Lieferschein |
| **Frachtpreis EK** | Preis an den Kunden, geht in die Rechnung |
| **Frachtpreis VK** | Preis an den Unternehmer, steht im Transportauftrag (bei mehreren Fahrten: Fahrt 1) |
| **Kennzeichen** | Kennzeichen des Fahrzeugs (vorbelegt „Bitte angeben“) |
| **Fahrzeugtyp**, **Ladegut**, **Ladeweise**, **Palettentausch** | Auswahl aus den Wertelisten; **Neu** legt einen fehlenden Wert direkt an |
| **Gewicht** (in T), **Lademeter** (in M) | Angaben zur Ladung |
| **MwSt berechnen** | Häkchen weg = ohne Mehrwertsteuer, dann **Ohne MwSt, weil** wählen |
| **Rechnungsbetrag**, **Faktura** | Betrag und Stand der Rechnung (nur Anzeige) |
| **Dokumente fehlen** | **Ja**, solange Ablieferbeleg oder CMR fehlen; erscheint in der Liste als Warnung |

### Ohne Mehrwertsteuer: Reverse Charge oder Drittland

![Rechnungsspalte mit „Ohne MwSt, weil“: Reverse Charge oder Drittland mit dem Text der Rechnung (Testdaten)](bilder/auftrag-ohne-mwst.png)

- **So geht es:** Häkchen **MwSt berechnen** entfernen und **Reverse Charge** oder **Drittland** wählen. Darunter steht der Text, der auf die Rechnung kommt.
- **Wer darf:** Recht **Aufträge anlegen und ändern**.
- **Danach:** Der Text steht unter dem Rechnungsbetrag und als Befreiungsgrund in der E-Rechnung. Der Grund lässt sich auch nach der Rechnung noch ändern – die Beträge bleiben, die Rechnung wird beim nächsten Druck mit dem neuen Text erzeugt.

## Stops: Laden und Entladen

![Erster und zweiter Stop mit Lade- und Entladestelle, Ladenummer und Zeitvorgabe (Testdaten)](bilder/auftrag-stops.png)

Ein Frachtauftrag hat zwei Stops, jeder mit Ladestelle (Firma, Straße, Land/PLZ Ort, **Ladenummer**, **Zeitvorgabe Laden**) und Entladestelle (Firma, Straße, Land/PLZ Ort, **Zeitvorgabe Entladen**). Bei einem neuen Auftrag ist der Empfänger mit „laut LFS“ (laut Lieferschein) vorbelegt.

- **Vorschläge:** Beim Tippen in Firma, Straße, PLZ/Ort und Zeit schlägt das Portal Werte aus früheren Aufträgen vor. Eine gewählte Firma übernimmt Straße, Land und PLZ/Ort mit.
- **Zeitvorgabe:** Datum und Uhrzeit oder ein Zeitfenster, z. B. „08:00–12:00“ oder „morgens“.
- **Kundenadresse als Absender übernehmen** (rechts über dem Stop) trägt die Anschrift des Kunden als Ladestelle ein.
- **Ladenummer aus der Auftragsnr. Kunde übernehmen** (Symbol neben der Ladenummer) kopiert die Bestellnummer des Kunden (höchstens 30 Zeichen).

## Fahrten: ein Auftrag, mehrere LKW

![Drei Fahrten mit eigenem Unternehmer, Kennzeichen, Lade- und Entladedatum, Frachtpreis VK und dem Haken „Rechnung da“ (Testdaten)](bilder/auftrag-fahrten.png)

Bestellt der Kunde mehrere LKW, bleibt es **ein** Auftrag mit **einer** Rechnung an den Kunden. Jeder LKW ist eine Fahrt mit eigenem Unternehmer und eigenem Transportauftrag.

- **So geht es:** Bei **Anzahl LKW** die Zahl erhöhen, z. B. auf 4. Dann je Fahrt **Unternehmer**, **Kennzeichen**, **Fahrzeugtyp**, **Ladedatum** und **Entladedatum** (nur, wenn sie abweichen; grau steht der Termin der Stops) und **Frachtpreis VK** eintragen – den Unternehmer kannst du auch später nachtragen. Fahrt 1 sind dieselben Felder wie oben in den Auftragsdaten. Der Papierkorb entfernt eine Fahrt; über **Anzahl LKW** verschwinden nur leere Fahrten.
- **Wer darf:** Recht **Aufträge anlegen und ändern**.
- **Danach:** Jede Fahrt bekommt ihren eigenen Transportauftrag, die Nummer endet ab der zweiten Fahrt auf „-2“, „-3“ … Der Frachtpreis VK aller Fahrten steht dabei. Die Route gilt für alle Fahrten.

**Rechnung da:** Hat der Unternehmer seine Rechnung geschickt, setze bei seiner Fahrt den Haken **Rechnung da**. Er ist sofort gespeichert und geht auch noch, wenn der Auftrag fakturiert ist; bei neuen Fahrten erst nach dem Speichern. Darunter steht, ob er von Hand oder aus dem Posteingang kommt. Erst wenn alle Rechnungen da sind, wird der Auftrag in der Liste grün.

**Automatisch aus dem Posteingang:** Legst du eine Rechnung ab, setzt das Portal den Haken, wenn sie die Nummer des Transportauftrags nennt (z. B. „2026_0003-2“) oder der Unternehmer nur eine Fahrt in diesem Auftrag hat. Hat er mehrere und fehlt die Nummer, hakst du selbst ab.

## Rückmeldung der Frachtführer

![Rückmeldung je Fahrt zum Laden und Entladen, rechts „Nicht erinnern“ (Testdaten)](bilder/auftrag-rueckmeldung.png)

Am Lade- und am Entladetag bittet das Portal den Frachtführer per E-Mail um ein Update. Unter den Fahrten hältst du fest, was er geantwortet hat – dieselbe Auswahl wie in der [Auftragsliste](kapitel:transport-auftraege).

- **So geht es:** Je Fahrt bei **Laden** und **Entladen** die Auswahl auf **in Ordnung** oder **Problem** (mit Notiz) stellen. Soll dieser Auftrag gar nicht erinnert werden, z. B. weil ihr ohnehin telefoniert, setze **Nicht erinnern** und klicke **Speichern**.
- **Wer darf:** Recht **Aufträge anlegen und ändern**.
- **Antworten des Frachtführers:** Meldet er sich über seinen Link oder das Formular, steht das hier von selbst. Bei **Antwort: „…“** liest du nach, wählst den Status oder klickst **Geprüft**.
- **Danach:** Die Rückmeldung ist sofort gespeichert, **Nicht erinnern** erst mit **Speichern**. Lädt eine Fahrt später, als der Auftrag entlädt, trage auch ihr **Entladedatum** ein – sonst kennt das Portal ihren Entladetag nicht und fragt nicht nach.

## Holzträger

![Holzträgerauftrag mit Menge, Produkt, Einzelpreis und Gesamtpreis (Testdaten)](bilder/auftrag-holztraeger.png)

Ein neuer Holzträgerauftrag bringt alle gültigen Produkte aus **Produkte und Wertelisten** mit ihrem Preis mit. Trage je Zeile die **Menge** ein; **Produkt** (Text) und **Einzelpreis** lassen sich je Auftrag ändern. Rechts oben steht die **Summe**. Zeilen mit Menge 0 kommen nicht auf die Rechnung. Holzträger und Fracht ergeben zusammen den Rechnungsbetrag.

Auf der Rechnung erscheinen die Holzträger als Unterzeilen „Anzahl x Text à Preis“, dazu die Fracht als eigene Zeile. Ist ein abweichender Rechnungsempfänger eingetragen, nennt die Rechnung in der Spalte Route den belieferten Markt mit seiner GLN. Ein Beispiel steht in [Rechnungen und Zahlungen](kapitel:transport-rechnungen).

## Frachtauftrag aus Beleg

![Neuer Frachtauftrag aus Beleg: Zusammenfassung mit übernommenen Feldern, Rückfragen und Auftraggeber (Testdaten)](bilder/auftrag-aus-beleg.png)

Hat der Kunde seine Bestellung als PDF oder Foto geschickt, liest das Portal sie und füllt die Maske vor (über **Neu → Frachtauftrag aus Beleg…**, die Ablagefläche in einem neuen, leeren Frachtauftrag oder **Auftrag daraus anlegen** im Posteingang).

1. Oben steht die Zusammenfassung: **… übernommen**, **… Rückfragen offen**, **… nicht gefunden**. **Beleg ansehen** zeigt den Beleg und den gelesenen Text.
2. Unter **Rückfragen** wählst du bei mehreren Möglichkeiten **Wählen** bzw. **Aus Beleg übernehmen** oder **Eingabe „…“ behalten**.
3. **Auftraggeber laut Beleg**: Gibt es den Kunden noch nicht, legt **Als Kontakt anlegen…** ihn mit der gelesenen Anschrift an.
4. Unter **Nicht im Beleg gefunden** stehen Felder, die du von Hand nachträgst. Felder aus dem Beleg sind unter dem Feld gekennzeichnet.
5. **Speichern**. Sind noch Rückfragen offen, fragt das Portal nach (**Trotzdem speichern**).

Kam der Beleg aus dem Posteingang, wird die E-Mail erst nach dem Speichern dem neuen Auftrag zugeordnet.

## Dokumente

![Abschnitt Dokumente mit Paperless-Dokumenten, „Paperless-Dokument verknüpfen“, Posteingang, Ablagefläche und „Scannen“ (Testdaten)](bilder/auftrag-dokumente.png)

Erst nach dem ersten Speichern. Von oben nach unten:

- **E-Mail mit Anhängen…** – siehe [Drucken, Ablage und Versand](kapitel:transport-drucken-versenden).
- **Dokumente in Paperless**: Name öffnet Vorschau und Notizen, das Pfeilsymbol öffnet das Dokument in Paperless, **x** löst die Zuordnung (das Dokument bleibt in Paperless).
- **Paperless-Dokument verknüpfen**: ordnet ein Dokument zu, das schon in Paperless liegt (siehe unten).
- **Ablageordner**: Dateien im Auftragsordner auf deinem PC; ein Klick öffnet die Datei, **Neu einlesen** aktualisiert, **Ordner öffnen** zeigt alle Unterordner mit **Pfad kopieren**.
- **Aus dem Posteingang**: Dateien aus E-Mails, die diesem Auftrag zugeordnet sind, je E-Mail mit Betreff, Absender und **Auftrag ändern** (hängt die ganze E-Mail an einen anderen Auftrag, siehe [Posteingang](kapitel:transport-posteingang)).

![Abschnitt „Aus dem Posteingang“: E-Mail mit Knopf „Auftrag ändern“, darunter ihre Dateien (Testdaten)](bilder/auftrag-eingang-auftrag-aendern.png)
- **Ablagefläche**: Dateien hineinziehen (z. B. unterschriebener Lieferschein, CMR, Foto), klicken zum Auswählen oder Screenshot mit **Strg+V** einfügen. Eine aus Outlook gezogene E-Mail (.eml) wird zerlegt: Ihre Anhänge werden einzeln abgelegt, die E-Mail selbst nur im Ablageordner.
- **Scannen** (neben der Ablagefläche): Seiten mit der Kamera fotografieren, das Portal macht daraus ein PDF und legt es am Auftrag ab.

## Funktionen im Einzelnen

### Speichern

- **So geht es:** **Speichern** im Kopf.
- **Wer darf:** Recht **Aufträge anlegen und ändern**.
- **Danach:** Bei einem neuen Auftrag wird die Nummer vergeben und der Auftragsordner im Ablageordner angelegt. Danach kommst du zurück in die Liste (auch beim Ändern); die Meldung nennt die Nummer. Ein Auftrag aus dem Posteingang führt zurück in den Posteingang.

### Paperless-Dokument verknüpfen

![Suche „lieferschein“ im Paperless von Euroflex mit Fundstellen und „Verknüpfen“ (Testdaten)](bilder/auftrag-paperless-verknuepfen.png)

- **So geht es:** Im Abschnitt **Dokumente** auf **Paperless-Dokument verknüpfen** klicken und einen Begriff oder die Dokumentnummer eintippen. Gesucht wird auch im Text der Dokumente, die Fundstelle ist markiert; ohne Begriff stehen die neuesten da. Ein Klick auf den Namen zeigt die Vorschau, **Verknüpfen** ordnet das Dokument zu.
- **Wer darf:** Recht **Aufträge anlegen und ändern**; Paperless muss für Euroflex eingerichtet sein.
- **Danach:** Das Dokument steht am Auftrag, und in Paperless ist im Feld **Auftrag** die Auftragsnummer ergänzt. Es wird nicht kopiert und kann zu mehreren Aufträgen gehören.

### Einzelrechnung / Speichern und Rechnung erzeugen / Rechnung korrigieren

- **So geht es:** im Kopf des Auftrags, Einzelheiten in [Rechnungen und Zahlungen](kapitel:transport-rechnungen).
- **Wer darf:** Recht **Rechnungen erstellen**.
- **Danach:** Die PDF-Vorschau der Rechnung öffnet sich.

### Ausblenden (ohne Rechnung abschließen)

![Rückfrage „Ausblenden (ohne Rechnung abschließen)“ im Auftrag (Testdaten)](bilder/auftrag-abschliessen.png)

- **So geht es:** **Ausblenden (ohne Rechnung)**, Grund eintragen, **Abschließen**.
- **Wer darf:** Recht **Aufträge anlegen und ändern**; nur offene Aufträge ohne Rechnung.
- **Danach:** Oben steht „Ohne Rechnung abgeschlossen am …“ mit dem Link **Wieder öffnen**.

### Drucken und Versenden…

- **So geht es:** **Drucken → Transportauftrag / Lieferschein / Rechnung** bzw. **Versenden…**, siehe [Drucken, Ablage und Versand](kapitel:transport-drucken-versenden).
- **Wer darf:** Drucken: **Aufträge anzeigen und drucken**; Versenden: **Versenden (E-Mail, Paperless)**.
- **Danach:** Gedruckt wird der **gespeicherte** Stand. Hast du Fahrten geändert, aber nicht gespeichert, weist eine Meldung darauf hin.

### Änderungshistorie

- **So geht es:** Uhr-Symbol im Kopf.
- **Wer darf:** wer den Auftrag sieht.
- **Danach:** Liste aller Änderungen mit Benutzer, Zeitpunkt, altem und neuem Wert.

## Gut zu wissen

- Öffnest du einen Auftrag zum Bearbeiten, ist er für andere gesperrt; der Hinweis oben nennt, wer ihn gerade bearbeitet.
- **x** im Kopf führt ohne Speichern zurück (bei einem Auftrag aus dem Posteingang zurück in den Posteingang).
- Die Werte in **Fahrzeugtyp**, **Ladegut**, **Ladeweise** und **Palettentausch** pflegst du in [Produkte und Wertelisten](kapitel:transport-produkte-wertelisten).

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Felder sind grau | Der Auftrag ist fakturiert, gesperrt oder dir fehlt das Recht **Aufträge anlegen und ändern**. Zum Ändern einer Rechnung: **Rechnung korrigieren**. |
| Kunde nicht in der Liste | Namen oder Ort anders tippen; sonst **Kontakt anlegen → als Kunde**. |
| „Bitte zuerst einen Kunden zuordnen“ | **Kundenadresse als Absender übernehmen** braucht einen Kunden. |
| Abschnitt **Dokumente** fehlt | Der Auftrag ist noch nicht gespeichert. |
