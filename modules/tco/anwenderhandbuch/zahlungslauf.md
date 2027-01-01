---
titel: Zahlungslauf
teil: 5
reihenfolge: 32
apps: /tco/zahlungslauf
fuer: Kassenwart, Vorstand
stand: 2027-01-01
---
Mit dem **Zahlungslauf** überweist der Verein mehrere Beträge auf einmal: die **Trainerentgelte** aus der Abrechnung Jugendtraining, **Erstattungen** an Mitglieder, die etwas ausgelegt haben, **Rechnungen** von Lieferanten und einzelne Überweisungen. Du stellst die offenen Auszahlungen zu einem Lauf zusammen. Wenn es eingestellt ist, gibt ein zweites Vorstandsmitglied ihn frei. Dann lädst du eine **SEPA-Überweisungsdatei** herunter und lädst sie im Online-Banking hoch. Mit einer TAN führst du alle Überweisungen auf einmal aus. Für eine einzelne Zahlung gibt es **Neue Überweisung**: Das Portal liest den Beleg, du vergleichst und bezahlst per QR-Code in der Banking-App.

Du findest die App im Menü unter **Finanzen → Zahlungslauf**.

![Zahlungslauf: offene Auszahlungen mit einer Rechnung zum Prüfen und Knopf „Neue Überweisung“ (Beispiel mit erfundenen Namen und Beträgen)](bilder/zahlungslauf.png)

## Die Seite auf einen Blick

```ablauf
Portal: offene Auszahlungen sammeln (Trainerentgelte, Erstattungen, Rechnungen)
Kassenwart: Rechnungen prüfen, neue Überweisungen erfassen
Kassenwart: Zahlungslauf zusammenstellen
Portal: Regeln prüfen – Betragsgrenze, freigabefreie Bereiche, Pauschalen
Zweites Vorstandsmitglied: freigeben (nur wo nötig)
Kassenwart: Überweisungsdatei erzeugen und im Online-Banking hochladen
Kassenwart: als ausgeführt kennzeichnen – Zeitnachweise, Belege und E-Rechnungen gelten als bezahlt
```

| Reiter | Inhalt |
| --- | --- |
| **Offene Auszahlungen** | alles, was noch überwiesen werden muss und in keinem Lauf steht; darunter Ausführungstag und **Zahlungslauf anlegen** |
| **Läufe** | alle Zahlungsläufe mit Ausführungstag, Summe und Status; ein Klick öffnet den Lauf |
| **Offene Rechnungen** | alle Eingangsrechnungen aus Paperless, die noch keiner Buchung zugeordnet sind, dazu vorgemerkte Überweisungen und E-Rechnungen; je Zeile Zahlungsweg, Termin und Betrag |
| **Pauschalen** | Stand der Übungsleiter- und Ehrenamtspauschale im laufenden Jahr für Trainer mit offenen Auszahlungen |

Oben steht, welche Freigaberegel gerade gilt. Wer die Einstellungen pflegen darf, springt von dort direkt zu **Einstellungen → Finanzen → Zahlungslauf**.

**Was als offen gilt:**

- **Jugendtraining**: Zeitnachweise, die freigegeben und in Paperless abgelegt, aber noch nicht (vollständig) bezahlt sind. Freigegeben hat sie der Trainer selbst oder der Kassenwart stellvertretend (siehe [Abrechnung Jugendtraining](kapitel:tco-jugendtraining)).
- **Erstattung an Einreicher**: Belege mit der Folgeaktion *Überweisung an Einreicher* und Status *Offen*, wie in den [FI-Belegen](kapitel:tco-fi-belege) unter **Überweisungen**.
- **Zahlung durch Verein**: Rechnungen in Paperless mit der Folgeaktion *Zahlung durch Verein*, noch keiner Buchung zugeordnet und nicht *gezahlt*. Auswählen kannst du sie erst, wenn du die Zahlungsdaten geprüft hast. Andere Rechnungen in Paperless stehen nur unter **Offene Rechnungen**, bis du dort **Überweisen** wählst.
- **E-Rechnung**: Rechnungen, die als XRechnung oder ZUGFeRD per E-Mail kamen (siehe [Dokumenteneingang](kapitel:tco-dokumente)) und noch *Offen* sind. Empfänger, IBAN, Betrag und Verwendungszweck stehen in der Rechnung selbst. Gutschriften erscheinen nicht. Fehlt die Bankverbindung (z. B. bei Lastschrift), lässt sich die Zeile nicht auswählen.
- Bei Trainerentgelten und Erstattungen kommen Empfänger und IBAN aus dem Mitgliederstamm. Ist dort ein abweichender Kontoinhaber eingetragen, steht er auf der Überweisung. Ohne IBAN lässt sich die Zeile nicht auswählen, der Hinweis sagt warum.

**Status eines Laufs:** *Wartet auf Freigabe* → *Freigegeben* → *Datei erzeugt* → *Ausgeführt*. Bis zur Ausführung kann der Lauf *Storniert* werden.

## Offene Rechnungen im Blick behalten

Der Reiter **Offene Rechnungen** zeigt, was der Verein noch zahlen muss. Neue Rechnungen aus Paperless kommen von selbst dazu. Auf der Startseite steht dann im Arbeitsvorrat, für wie viele du den Zahlungsweg noch wählen musst.

![Offene Rechnungen: oben drei Summen, darunter je Rechnung Zahlungsweg, Termin und Betrag (Beispiel mit erfundenen Daten)](bilder/zahlungslauf-offene-rechnungen.png)

```ablauf
Paperless: neue Rechnung, noch keiner Buchung zugeordnet
Portal: Zahlungsweg, Termin und Betrag aus dem Beleg lesen und vorschlagen
Kassenwart: entscheiden – Lastschrift, Überweisung oder nichts zu zahlen
Portal: Lastschrift als Merkposten führen, im Finanz-Ausblick abziehen
Kassenwart: Abbuchung im Bankimport buchen, der Beleg ist schon vorgeschlagen
Portal: Rechnung ist erledigt
```

**Welche Belege hier stehen:** Dokumente in Paperless mit Dokumenttyp und Speicherpfad der Buchhaltung, die noch an keiner Buchung hängen. Eigene Rechnungen des Vereins (z. B. Hallenrechnungen), Gutschriften mit negativem Betrag, Erstattungen an Einreicher, Kontoauszüge und Belege mit Status *gezahlt* blendet das Portal aus. Wie viele das sind, steht unter der Liste.

**Woher der Vorschlag kommt:**

1. **Aus dem Beleg.** Steht dort, dass abgebucht wird, schlägt das Portal *Lastschrift* vor. Bei einer E-Rechnung, einem QR-Code zum Bezahlen oder der Bitte um Überweisung ist es *Überweisung*.
2. **Aus deiner letzten Wahl**, wenn du für den Absender **immer vorschlagen** angehakt hast.
3. **Bitte wählen** steht da, wenn beides nichts ergibt. Widersprechen sich Beleg und gemerkte Wahl, nennt das Portal beides und du entscheidest.

Ein Fragezeichen hinter dem Zahlungsweg heißt: Das ist ein Vorschlag, du hast noch nicht entschieden. Überwiesen oder gebucht wird nie von selbst.

![Dialog zu einer Rechnung: links der Beleg, rechts Lastschrift mit erwartetem Betrag und Tag (Beispiel mit erfundenen Daten)](bilder/zahlungslauf-merkposten.png)

**Der Tag der Abbuchung** kommt aus dem Beleg. Steht dort keiner, nimmt das Portal den Tag der Abbuchung im Vorjahr, sonst 14 Tage nach dem Rechnungsdatum. Unter dem Feld steht, woher der Tag ist.

**Abbuchung fehlt** erscheint rot und auf der Startseite, wenn die Bankumsätze schon eine Woche über den erwarteten Tag hinaus gebucht sind und der Beleg noch an keiner Buchung hängt, spätestens nach 30 Tagen.

Für die **Bank 1 Saar** ist *Nichts zu zahlen* schon gemerkt, weil sie ihre Entgelte selbst abbucht.

## Rechnungen durch den Verein bezahlen

So kommt eine Rechnung in den Zahlungslauf:

- **Beim Hochladen:** im [Dokumenten-Upload](kapitel:tco-dokumente) die Folgeaktion **Zahlung durch Verein** wählen. Den Status *Offen* setzt das Portal selbst.
- **Rechnung liegt schon in Paperless:** in **Offene Rechnungen** auf **Überweisen**, oder **Neue Überweisung** → **Aus Paperless**. Das Portal setzt das Kennzeichen beim Speichern.
- **Rechnung auf Papier oder als Datei:** **Neue Überweisung** → **Foto oder Datei**. Der Beleg wird dabei in Paperless abgelegt.

Hat ein Mitglied die Rechnung schon selbst bezahlt, ist es keine Zahlung durch den Verein. Dann gehört die Folgeaktion *Überweisung an Einreicher* dazu.

```ablauf
Mitglied oder Kassenwart: Rechnung mit „Zahlung durch Verein“ hochladen
Portal: Empfänger, IBAN, Betrag und Verwendungszweck aus dem Beleg lesen
Kassenwart: mit dem Beleg vergleichen und speichern
Kassenwart: gleich überweisen oder mit anderen im Zahlungslauf
Portal: Beleg in Paperless auf „gezahlt“ setzen
```

![Neue Überweisung: links der Beleg mit „Mit KI neu lesen“, rechts die gelesenen Zahlungsdaten (Beispiel mit erfundenen Daten)](bilder/zahlungslauf-neue-ueberweisung.png)

**Woher die Angaben kommen:** zuerst aus einer eingebetteten E-Rechnung, dann aus einem QR-Code zum Bezahlen auf dem Beleg, sonst aus dem Text. Über den Feldern steht, welcher Weg es war. Vergleiche IBAN und Betrag immer mit dem Beleg.

**Warnungen (gelb)** musst du mit **Ich habe das geprüft und will trotzdem überweisen** bestätigen:

- Die IBAN ist anders als bei früheren Zahlungen an diesen Lieferanten. Frag dort nach, aber nicht über die Kontaktdaten auf der Rechnung. Gefälschte Rechnungen mit geänderter IBAN sind ein häufiger Betrug.
- Die IBAN im QR-Code ist eine andere als im Text.
- Die Rechnung gibt es schon, oder derselbe Betrag ging in den letzten 60 Tagen schon an diese IBAN.
- Der Text spricht von einer Lastschrift, oder die Rechnung ist schon bezahlt.

## Freigabe und Vier-Augen-Prinzip

Ob ein Lauf freigegeben werden muss, stellt der Vorstand in **Einstellungen → Finanzen → Zahlungslauf** ein. Standard: Das Vier-Augen-Prinzip ist **aus**, jeder Lauf ist gleich freigegeben.

![Einstellungen des Zahlungslaufs: Vier-Augen-Prinzip, Betragsgrenzen, freigabefreie Bereiche und Jahresgrenzen der Pauschalen](bilder/zahlungslauf-einstellungen.png)

- **Vier-Augen-Prinzip** eingeschaltet: Ein Lauf braucht eine Freigabe, sobald eine Position über der Grenze **Ohne Freigabe bis (je Position)** liegt oder die Summe über **Freigabe ab Laufsumme über**. Leere Grenze je Position heißt: jede Position braucht eine Freigabe.
- **Ohne Freigabe (Bereiche)**: Positionen aus diesen Bereichen brauchen nie eine Freigabe, z. B. **Jugendtraining**. Die Trainer haben ihre Stunden selbst bestätigt.
- **Freigeben** darf nur, wer den Lauf **nicht** angelegt hat.
- **Läufe über Claude**: Bereitet Claude einen Lauf über den Schnittstellen-Zugang vor, muss ihn **immer** ein Mensch freigeben, egal was eingestellt ist. Freigeben, die Datei erzeugen und „ausgeführt“ geht nie über den Schlüssel, nur mit eigener Anmeldung. Das ist fest im Portal eingebaut.

## Direkt an die Bank senden

Ist der Bankzugang eingerichtet (siehe [FI-Belege und Bankimport](kapitel:tco-fi-belege)) und am Zugang **Aufträge an die Bank senden** eingeschaltet, musst du die Datei nicht mehr im Online-Banking hochladen: **An Bank senden** schickt den Lauf als Sammelüberweisung per FinTS an die Bank.

![Zahlungslauf mit Status „Datei erzeugt“: Knopf „An Bank gesendet“ mit Datum und Meldung der Bank (Testdaten)](bilder/zahlungslauf-an-bank-gesendet.png)

1. Lauf freigeben (falls nötig) und **Überweisungsdatei erzeugen** wie gewohnt.
2. **An Bank senden** → die Rückfrage bestätigen. Hast du die Datei schon im Online-Banking hochgeladen, hier **nicht** senden – sonst wird doppelt überwiesen.
3. Bei der Anmeldung und für den Auftrag fragt die Bank nach der Freigabe (TAN bzw. Bestätigung in der App).
4. Vor jeder Überweisung prüft die Bank die Namen der Empfänger (Empfängerüberprüfung). Weicht ein Name ab, zeigt das Portal das Ergebnis je Empfänger:

![Empfängerüberprüfung: „Name stimmt“ grün, „Name ähnlich“ orange mit dem Namen laut Bank; „Trotzdem ausführen“ oder „Abbrechen“ (Testdaten)](bilder/zahlungslauf-empfaengerpruefung.png)

   Prüfe die Namen. **Trotzdem ausführen** schickt den Auftrag ab – dann haftet die Bank nicht, wenn das Geld beim falschen Empfänger landet. **Abbrechen** sendet nichts; korrigiere Name oder IBAN im Mitgliederstamm, storniere den Lauf und lege ihn neu an.
5. Danach heißt der Knopf **An Bank gesendet** mit Datum. Ein zweites Senden lehnt das Portal ab. Wenn die Bank ausgeführt hat: **Als ausgeführt kennzeichnen** wie bisher.

Hat der Lauf mehrere Ausführungstage, geht je Tag ein eigener Auftrag an die Bank, jeder mit eigener Freigabe. Über Claude bzw. einen API-Schlüssel geht nie etwas an die Bank.

## Übungsleiter- und Ehrenamtspauschale

Für jeden Trainer legst du in der Abrechnung Jugendtraining im Reiter **Trainer** die **Vergütungsart** fest: *Übungsleiterpauschale*, *Ehrenamtspauschale*, *Gutschrift* oder *Rechnung*. Für die beiden Pauschalen zählt das Portal je Kalenderjahr, was schon bezahlt ist und was in offenen Läufen steht:

- ab dem eingestellten Anteil der Jahresgrenze (Standard 80 %) ein gelber **Hinweis**,
- über der Grenze eine rote **Warnung** mit dem Betrag darüber. Was über der Grenze liegt, ist steuer- und ggf. sozialversicherungspflichtig.

Die Grenzen (ab 2026: 3.300 € Übungsleiter-, 960 € Ehrenamtspauschale) stehen in den Einstellungen. Welche Regel für welchen Trainer gilt, steht in den *Regeln zur Trainervergütung* (docs/tco/regeln-trainerverguetung.md). Die Warnung sperrt nichts. Ob trotzdem gezahlt wird, entscheidet der Kassenwart.

## Funktionen im Einzelnen

### Offene Auszahlungen auswählen
- **So geht es:** im Reiter **Offene Auszahlungen** die Zeilen anhaken (oder anklicken). Unten stehen Anzahl und Summe.
- **Wer darf:** ansehen alle mit *Zahlungsläufe ansehen*, auswählen nur mit *Zahlungslauf zusammenstellen* (üblich: Kassenwart).
- **Danach:** Unter der Tabelle zeigt ein Hinweis, ob für diese Auswahl eine Freigabe nötig ist und warum.

### Neue Überweisung
- **So geht es:** **Neue Überweisung** → Weg wählen: **Von Hand** (Felder ausfüllen), **Aus Paperless** (Beleg suchen → **Übernehmen**), **Foto oder Datei** (ablegen, auswählen oder mit dem Handy fotografieren) oder **QR-Code** (Bild mit dem Code). Angaben prüfen, **Ausführung am** wählen, dann:
  - **Jetzt überweisen** legt einen Lauf mit dieser einen Zahlung an und öffnet ihn. Dort bezahlst du per QR-Code oder Datei.
  - **Für Zahlungslauf vormerken** stellt die Zahlung zu den offenen Auszahlungen. Du überweist sie später mit anderen zusammen.
- **Wer darf:** *Zahlungslauf zusammenstellen* und *Bankdaten im Klartext anzeigen*, nur mit eigener Anmeldung.
- **Danach:** Foto und Datei liegen mit *Zahlung durch Verein* und Status *Offen* in Paperless. Die Freigaberegeln gelten wie bei jedem Lauf. Das Geld fließt erst mit deiner TAN bei der Bank.

### Zahlungsweg einer Rechnung wählen
- **So geht es:** Reiter **Offene Rechnungen** → **Entscheiden** (oder **Ändern**). Zahlungsweg wählen:
  - **Lastschrift:** erwarteten Betrag und Tag prüfen → **Merkposten anlegen**.
  - **Überweisung:** **Weiter zur Überweisung**. Die Zahlungsdaten sind aus dem Beleg vorbelegt.
  - **Nichts zu zahlen:** z. B. schon einbehalten oder storniert, Grund freiwillig.
  - Mit dem Haken **Für … immer vorschlagen** merkt sich das Portal die Wahl für den Absender. Bei *Nichts zu zahlen* gelten dessen neue Rechnungen damit gleich als erledigt.
- **Wer darf:** *Zahlungslauf zusammenstellen*, nur mit eigener Anmeldung.
- **Danach:** Ein Merkposten zählt im Ausblick auf den Kontostand mit und wird nicht überwiesen. **Ansehen** → **Entscheidung zurücknehmen** macht die Wahl rückgängig. Hängt der Beleg schon an einer Buchung, kannst du trotzdem entscheiden (**Erledigte anzeigen** → **Ändern**), nur nicht überweisen: Das wäre doppelt. Die Buchung bleibt, wie sie ist.

### Abbuchung zum Merkposten buchen
- **So geht es:** in den [FI-Belegen](kapitel:tco-fi-belege) die Bankumsätze einlesen. Bei der Abbuchung steht *Merkposten* mit dem Absender, der Beleg ist vorgeschlagen. Buchen wie gewohnt.
- **Wer darf:** wer Bankumsätze buchen darf (üblich: Kassenwart).
- **Danach:** Die Rechnung ist *Bezahlt*. Weicht der Betrag ab, steht der erwartete Betrag dabei: bitte mit dem Beleg vergleichen. Löst du die Zuordnung zur Buchung wieder, ist auch die Rechnung wieder offen.

### Zahlungsweg mit KI lesen
- **So geht es:** im Dialog zur Rechnung **Mit KI lesen**, wenn der Beleg schlecht erkannt wurde.
- **Wer darf:** *Zahlungslauf zusammenstellen*. Der Knopf erscheint nur, wenn für das Portal ein KI-Schlüssel hinterlegt ist.
- **Danach:** Zahlungsweg, Tag und Betrag sind ausgefüllt, gespeichert ist noch nichts. Der Beleg geht dafür an den Anbieter Anthropic, jeder Aufruf kostet etwas.

### Rechnung prüfen
- **So geht es:** in **Offene Auszahlungen** auf **Prüfen** oder im Reiter **Offene Rechnungen** auf **Überweisen**. Angaben mit dem Beleg vergleichen, wie oben weiter.
- **Wer darf:** wie bei *Neue Überweisung*.
- **Danach:** Die Rechnung ist *Bereit* und auswählbar. Mit **Geprüft, ändern** öffnest du sie noch einmal, solange sie in keinem Lauf steht.

### Beleg mit KI neu lesen
- **So geht es:** im Fenster mit dem Beleg **Mit KI neu lesen**. Das lohnt sich bei schlechten Fotos und Scans, wenn die Felder leer oder falsch sind.
- **Wer darf:** wie bei *Neue Überweisung*. Der Knopf erscheint nur, wenn für das Portal ein KI-Schlüssel hinterlegt ist.
- **Danach:** Die KI füllt die Felder neu und nennt, was sie nicht sicher lesen konnte. Eine IBAN mit falscher Prüfziffer übernimmt das Portal nicht. Der Beleg geht dafür an den Anbieter Anthropic, jeder Aufruf kostet etwas. Von selbst passiert das nie.

### Per QR-Code bezahlen
- **So geht es:** Lauf mit **einer** Zahlung öffnen → **QR-Code für die Banking-App** → in der Banking-App scannen und freigeben → **Als ausgeführt kennzeichnen**.
- **Wer darf:** *Zahlungslauf zusammenstellen* und *Bankdaten im Klartext anzeigen*. Der Lauf muss freigegeben sein.
- **Danach:** Eine Überweisungsdatei brauchst du dann nicht. Nutze nur einen der beiden Wege, sonst wird doppelt überwiesen.

![Lauf mit einer Zahlung: QR-Code mit Empfänger, IBAN, Betrag und Verwendungszweck (Beispiel mit erfundenen Daten)](bilder/zahlungslauf-qr-code.png)

### Rechnung als bezahlt kennzeichnen
- **So geht es:** Reiter **Offene Rechnungen** → **Entscheiden**, **Ändern** oder **Ansehen** → **Schon bezahlt**. Bei Überweisungen ohne Beleg und E-Rechnungen, die nicht in Paperless liegen, stehen **Bezahlt** und **Nicht überweisen** direkt in der Zeile. **Erledigte anzeigen** → **Wieder öffnen** macht es rückgängig. Steht der Beleg in Paperless auf *gezahlt*, ändere den Status zuerst dort.
- **Wer darf:** *Zahlungslauf zusammenstellen*.
- **Danach:** Die Rechnung steht nicht mehr unter *Offene Auszahlungen*. Der Beleg bekommt in Paperless den Status *gezahlt*. Was mit einem Zahlungslauf bezahlt wurde, lässt sich nicht wieder öffnen.

### Zahlungslauf anlegen
- **So geht es:** **Ausführung am** wählen (Vorschlag: nächster Bankarbeitstag), optional eine **Bezeichnung** (z. B. „Trainer November“) → **Zahlungslauf anlegen**.
- **Wer darf:** *Zahlungslauf zusammenstellen*.
- **Danach:** Der Lauf öffnet sich. Betrag, IBAN und Name holt das Portal dabei frisch aus der Quelle. Steht eine Auszahlung schon in einem anderen Lauf, kommt eine Meldung. Zur Pauschale wird der Hinweis je Position festgehalten.

### Freigeben
- **So geht es:** Lauf öffnen → **Freigeben** → bestätigen.
- **Wer darf:** *Zahlungsläufe freigeben* (üblich: Vorsitz, 2. Vorsitz). Nicht, wer den Lauf angelegt hat. Nie über einen API-Schlüssel.
- **Danach:** Status *Freigegeben*, Name und Zeit stehen im Kopf des Laufs und in den Änderungsbelegen.

### Überweisungsdatei erzeugen
- **So geht es:** Lauf öffnen → **Überweisungsdatei erzeugen**. Die Datei `TCO_Zahlungslauf_<Nr>.xml` wird heruntergeladen. Später holst du sie mit **Datei erneut herunterladen** noch einmal.
- **Wer darf:** *Zahlungslauf zusammenstellen* und zusätzlich *Bankdaten im Klartext anzeigen*, weil die Datei alle IBANs enthält.
- **Danach:** Status *Datei erzeugt*. Das Portal prüft vorher IBAN, Betrag, Zeichensatz und Ausführungstag. Bei Fehlern entsteht keine Datei, die Meldungen nennen die Position. Im Online-Banking der Bank die Datei als **Sammelüberweisung / SEPA-Datei** hochladen und mit TAN bestätigen.

### An Bank senden
- **So geht es:** Lauf mit Status *Datei erzeugt* öffnen → **An Bank senden** → **Jetzt senden** → Freigabe in der App bzw. TAN; bei abweichenden Empfängernamen **Trotzdem ausführen** oder **Abbrechen**.
- **Wer darf:** *Zahlungslauf zusammenstellen*, zusätzlich *Aufträge an die Bank senden* (FI-Belege) und *Bankdaten im Klartext anzeigen*; nur mit eigener Anmeldung. Am Bankzugang muss **Aufträge an die Bank senden** eingeschaltet sein.
- **Danach:** Die Bank hat die Sammelüberweisung; das Sendeprotokoll (wer, wann, Antwort der Bank, Ergebnis der Empfängerüberprüfung) steht am Lauf. Der Status bleibt *Datei erzeugt*, bis du **Als ausgeführt kennzeichnen** wählst.

### Als ausgeführt kennzeichnen
- **So geht es:** nachdem die Bank die Sammelüberweisung angenommen hat: Lauf öffnen → **Als ausgeführt kennzeichnen** → bestätigen.
- **Wer darf:** *Zahlungslauf zusammenstellen*, nur mit eigener Anmeldung.
- **Danach:** Status *Ausgeführt*. Jeder Zeitnachweis des Jugendtrainings wird mit dem Ausführungstag als Zahldatum neu in Paperless abgelegt und gilt als bezahlt. Jeder Beleg „Überweisung an Einreicher“ und „Zahlung durch Verein“ bekommt in Paperless den Status *gezahlt*. Klappt das bei einer Position nicht (z. B. Paperless nicht erreichbar), steht ein Hinweis da. Diese Position kennzeichnest du dann in der Quell-App von Hand.

### Stornieren
- **So geht es:** Lauf öffnen → **Stornieren** → Grund eintragen → bestätigen.
- **Wer darf:** *Zahlungslauf zusammenstellen*. Nach dem Erzeugen der Datei nur mit eigener Anmeldung.
- **Danach:** Status *Storniert*, die Positionen sind wieder offen. Hast du die Datei schon im Online-Banking hochgeladen, lösch den Auftrag dort auch. Ein ausgeführter Lauf lässt sich nicht stornieren.

### E-Rechnung als XML herunterladen
- **So geht es:** Reiter **Offene Rechnungen**, Download-Symbol in der Zeile (nur bei E-Rechnungen).
- **Wer darf:** *Zahlungsläufe ansehen*.
- **Danach:** Du bekommst die XML-Datei, so wie sie ankam. Sie ist die maßgebliche Rechnung, z. B. für die Steuerberatung.

### Pauschalen ansehen
- **So geht es:** Reiter **Pauschalen**.
- **Wer darf:** *Zahlungsläufe ansehen*.
- **Danach:** je Trainer mit Pauschale: bezahlt, in offenen Läufen, Grenze und Stand in Prozent (grün, gelb ab der Hinweisgrenze, rot darüber).

### Einstellungen pflegen
- **So geht es:** **Administration → Einstellungen → Finanzen → Zahlungslauf**, Felder ändern → **Speichern**.
- **Wer darf:** *Einstellungen des Zahlungslaufs* (üblich: Vorstand).
- **Danach:** Gilt für neu angelegte Läufe. Schon angelegte Läufe behalten, ob sie eine Freigabe brauchen. Jede Änderung steht in den Änderungsbelegen.

## Gut zu wissen

- Vor dem ersten echten Lauf einmal eine **Testdatei** mit einer kleinen Position bei der Bank hochladen und prüfen, ob die Sammelüberweisung angenommen wird. Die Datei ist im Format *pain.001.001.09* (DFÜ-Abkommen).
- Die Datei enthält nur, was im Lauf steht. Ändern geht nur über **Stornieren** und einen neuen Lauf.
- Bezahlt wird über das Vereinskonto aus **Einstellungen → Finanzen → Beitragseinzug** bzw. **Verein und Bank**.
- Die Gutschrift für selbstständige Trainer kommt in einem späteren Schritt.
