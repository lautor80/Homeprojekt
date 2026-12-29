---
titel: Posteingang
teil: 3
reihenfolge: 10
apps: /transport/posteingang
fuer: Disposition und Buchhaltung
stand: 2026-12-29
---
Im Posteingang landen die E-Mails aus den Outlook-Postfächern von Euroflex samt Anhängen – Ablieferbelege, CMR, Rechnungen der Unternehmer, Bestellungen der Kunden. Das Portal schlägt zu jeder E-Mail den passenden Auftrag vor; du prüfst den Vorschlag und legst die Dateien am Auftrag ab. **Nichts wird automatisch abgelegt.**

Du findest die App im Menü unter **Euroflex → Posteingang**.

![Posteingang mit Absenderbaum, Liste der E-Mails und der geöffneten E-Mail mit Zuordnungsvorschlag (Testdaten)](bilder/eingang-ueberblick.png)

## Die Seite auf einen Blick

| Bereich | Was du dort findest |
| --- | --- |
| Kopf rechts | **Liste neu laden** (Pfeilkreis), **Posteingang abrufen**, **Hilfe** |
| Reiter | **Posteingang** (vormerken und gesammelt übergeben) und **Prüfliste** (einzeln ablegen, auch Abgelegtes und Ignoriertes) |
| Leiste | Status **Zu prüfen**, **Fehler** (im Reiter Prüfliste zusätzlich **Abgelegt**, **Ignoriert**), Auswahl des Postfachs, **Letzter Abruf** |
| links | **Absender suchen**, **Absender**-Baum (Postfach → Domain → Adresse) und die Liste der E-Mails |
| rechts | die gewählte E-Mail: Anhänge, Absender, Zuordnung, Text, Knöpfe |

## Wie E-Mails hereinkommen

![Einstellungen des Posteingangs: Ablageziel, Schwelle, Outlook-Ordner, Eingangspostfächer und Eingangsrechnungen (Testdaten)](bilder/eingang-einstellungen.png)

```ablauf
Absender: schickt E-Mail an ein Euroflex-Postfach
n8n: holt die E-Mail samt Anhängen aus Outlook 365
Portal: liest Anhänge (Texterkennung), sucht Auftrags- und Rechnungsnummern, bewertet Kandidaten
Disposition: prüft Vorschlag, merkt vor oder legt ab
Portal: legt Dateien im Auftragsordner (Unterordner Eingang) oder in Paperless ab
```

**Posteingang abrufen** bewertet offene E-Mails neu und lässt n8n sofort nach neuen E-Mails sehen; sonst holt n8n sie in festen Abständen. Die E-Mail bleibt in Outlook (sie wird nur als gelesen markiert).

## E-Mails finden

![Suchfeld für Absender, Zeile zu ausgeblendeten Absendern, Absenderbaum und die gefilterte Liste (Testdaten)](bilder/eingang-absender.png)

- **Status**: **Zu prüfen** sind die offenen E-Mails, **Fehler** die, bei denen etwas schiefging (Hinweis in der E-Mail). Die Zahl in Klammern ist die Anzahl.
- **Postfach** (nur bei mehreren Eingangspostfächern): **Alle Postfächer** oder eines, z. B. „Buchhaltung“.
- **Absender**: Ein Klick auf ein Postfach, eine Domain oder eine Adresse filtert die Liste; **Filter aufheben** zeigt wieder alle. Die Zahl rechts nennt die E-Mails.
- **Absender suchen**: Das Feld über dem Baum findet Name oder E-Mail-Adresse, sofort beim Tippen; das **x** leert es. Gesucht wird in den angezeigten E-Mails.
- **Weitere Absender**: Ist für ein Postfach festgelegt, welche Absender gezeigt werden (z. B. nur die Hauptauftraggeber), nennt eine Zeile die übrigen E-Mails, zum Beispiel „3 E-Mails weiterer Absender ausgeblendet, davon 1 mit Auftragsvorschlag“. **Einblenden** zeigt sie, **Ausblenden** nimmt sie wieder weg. Sie werden nicht gelöscht. Vorgemerkte E-Mails und E-Mails unter **Fehler** sind immer zu sehen. Schau ab und zu hinein: Auch ein Ablieferbeleg kann darunter sein. Die Liste pflegst du unter [Einrichtung](kapitel:transport-einrichtung).
- In der Liste steht je E-Mail Absender, Zeit, Betreff, der **Trefferwert** (z. B. „Vorschlag 2026_0153 · 85“ grün = sicher, orange = unsicher, „3 Kandidaten“, „kein Treffer“), ggf. **Vorgemerkt**, **Alte Firmierung** oder **Empfänger prüfen** und die Anzahl der Anhänge.

## Die E-Mail prüfen

![Geöffnete E-Mail: Anhänge mit Häkchen, Vorschlag mit Trefferwert und Begründung, Kandidaten und Auswahl des Auftrags (Testdaten)](bilder/eingang-pruefen.png)

**Links: Anhänge und Dokumente.** Je Datei eine Karte mit Häkchen (abzulegen ja/nein), Größe und Status, Art (z. B. **Rechnung**, **Ablieferbeleg**), Ausschnitt aus der **Texterkennung** (**mehr** zeigt alles), **Vorschau** und **Herunterladen**. Ist eingestellt, liegt die E-Mail selbst als „E-Mail als PDF“ dabei.

**Rechts: Zuordnung.**

- Oben **Vorschlag: Auftrag …**, **Zuordnung nicht eindeutig: … Kandidaten** oder **Kein passender Auftrag gefunden**, daneben **Trefferwert … / Schwelle …**.
- Darunter die **Begründung** mit den Punkten je Fundstelle (z. B. Auftragsnummer im Betreff, im Dateinamen oder im PDF).
- **Kandidaten**: je Auftrag Nummer, Kunde, Datum, Punkte und Fundstellen; **Wählen** übernimmt ihn.
- **Auftrag**: Nummer eintippen oder aus der Liste wählen.
- **Text der E-Mail anzeigen** klappt den Text auf.

## Ablegen: vormerken oder einzeln bestätigen

![Reiter „Posteingang“ mit Leiste „… vorgemerkt“ und Knopf zur gesammelten Übergabe (Testdaten)](bilder/eingang-vormerken.png)

**Reiter Posteingang – vormerken und gesammelt übergeben:**

1. E-Mail wählen, Auftrag und Häkchen der Dateien prüfen.
2. **Vormerken** (bzw. **Vormerkung ändern**). Die E-Mail zeigt „Vorgemerkt für Auftrag …“.
3. Wenn alles vorgemerkt ist: oben **Gesammelt am Auftrag ablegen (n)** bzw. **An Paperless übergeben (n)**, Rückfrage mit **Übergeben** bestätigen.

**Reiter Prüfliste – einzeln:** Auftrag und Dateien prüfen, dann **Ablage in Paperless** (Ablageziel Paperless) bzw. **Ablage bestätigen und in Ordner übertragen** (Ablageziel Lokal; ohne Recht oder ohne Ordner-Browser nur **Ablage bestätigen**).

![Geöffnete E-Mail mit Knopf „Ablage in Paperless“; das Signaturbild ist abgewählt, darüber der Haken „E-Mail danach löschen“ (Testdaten)](bilder/eingang-ablage-paperless.png)

- **E-Mail danach löschen:** Hast du nicht alle offenen Dateien angehakt (zum Beispiel ein Logo aus der Signatur oder die „E-Mail als PDF“), erscheint über den Knöpfen der Haken **E-Mail danach löschen – … wird verworfen** (vorbelegt). Mit Haken werden die nicht gewählten Dateien beim Ablegen verworfen wie bei **Ignorieren** (Inhalt im Portal gelöscht), und die E-Mail verlässt die Prüfliste. Ohne Haken bleibt sie mit den übrigen Dateien in der Prüfliste. Schlägt das Ablegen fehl, wird nichts verworfen. Die E-Mail in Outlook bleibt immer erhalten.

- **Wer darf:** Recht **Posteingang bearbeiten** und **Aufträge anzeigen**; in den Ablageordner übertragen zusätzlich **Aufträge anlegen und ändern**.
- **Danach:** Was mit den Dateien geschieht, bestimmt das **Ablageziel** (Mail-Workflows, Abschnitt Eingang):
  - **Paperless:** Das Portal lädt jede angehakte Datei sofort an das Paperless von Euroflex hoch, mit den Feldern der Paperless-Zuordnung „Dokument zum Auftrag“ (unter anderem Feld **Auftrag** = Auftragsnummer, Kunde, Unternehmer, Kennzeichen, Ordernummer), und verknüpft sie mit dem Auftrag. Kennt Paperless die Datei schon (zum Beispiel den eigenen Transportauftrag, den jemand zurückschickt), wird das vorhandene Dokument mit dem Auftrag verknüpft und die Datei als Dublette geführt. Schlägt das Hochladen fehl, bleibt die E-Mail mit Status **Fehler** im Posteingang und lässt sich erneut übergeben.
  - **Lokal (Ablageordner):** Die Dateien warten im Portal. Sobald jemand den Auftrag auf seinem PC öffnet, landen sie im Ablageordner unter `<Auftrag>\Eingang`.
- Ist eine Rechnung eines Unternehmers dabei und hat der Auftrag mehrere Fahrten, setzt das Portal bei der passenden Fahrt den Haken **Rechnung da** (nur, wenn es eindeutig ist, siehe [Auftrag erfassen und bearbeiten](kapitel:transport-auftrag-bearbeiten)).
- Im Auftrag erscheinen die Dateien unter **Dokumente** (Paperless) bzw. **Aus dem Posteingang**. Die Liste zeigt „Abgelegt · Auftragsnummer“, eine Meldung nennt, wie viele Dateien abgelegt wurden, warten oder Dubletten waren. Nur vorgemerkte E-Mails werden übergeben; alle anderen bleiben im Posteingang.

## Funktionen im Einzelnen

### Ignorieren

![Rückfrage „E-Mail ignorieren“ (Testdaten)](bilder/eingang-ignorieren.png)

- **So geht es:** **Ignorieren**, Rückfrage mit **Ignorieren** bestätigen.
- **Wer darf:** Recht **Posteingang bearbeiten**.
- **Danach:** E-Mail und Anhänge werden nicht abgelegt, ihre Inhalte im Portal gelöscht. Die E-Mail selbst bleibt im Outlook-Postfach. Im Reiter **Prüfliste → Ignoriert** bleibt sie sichtbar.

### Neu bewerten

- **So geht es:** **Neu bewerten**, z. B. nachdem der passende Auftrag angelegt wurde.
- **Wer darf:** Recht **Posteingang bearbeiten**.
- **Danach:** Vorschlag, Kandidaten und Trefferwert werden neu berechnet.

### Vormerkung aufheben

- **So geht es:** in einer vorgemerkten E-Mail **Vormerkung aufheben**.
- **Wer darf:** Recht **Posteingang bearbeiten**.
- **Danach:** Die E-Mail ist wieder nur „zu prüfen“ und wird bei der gesammelten Übergabe nicht abgelegt.

### Auftrag daraus anlegen

- **So geht es:** an der Karte eines Anhangs (Bestellung des Kunden als PDF oder Bild) **Auftrag daraus anlegen**.
- **Wer darf:** Recht **Auftrag aus Posteingang anlegen**; Funktion eingeschaltet.
- **Danach:** Ein neuer Frachtauftrag öffnet sich vorausgefüllt (siehe [Auftrag erfassen und bearbeiten](kapitel:transport-auftrag-bearbeiten)). Erst nach dem **Speichern** wird die E-Mail dem neuen Auftrag zugeordnet; danach kommst du in den Posteingang zurück.

### Aufteilen…

![Dialog „Aufteilen“: je Seite Rechnung, Ablieferbeleg oder Transportauftrag (entfällt) (Testdaten)](bilder/eingang-aufteilen.png)

- **So geht es:** an einem mehrseitigen PDF **Aufteilen…**, je **Seite** die Art wählen (**Rechnung**, **Ablieferbeleg**, **Transportauftrag (entfällt)**); **Seite n** öffnet die Seite zur Kontrolle. **Aufteilen**.
- **Wer darf:** Recht **Posteingang bearbeiten**, solange nichts davon abgelegt ist.
- **Danach:** Es entstehen „Rechnung“ und „Ablieferbelege“ als eigene Dateien; Seiten mit dem eigenen Transportauftrag entfallen. Das Original bleibt unverändert im Portal und wird nicht abgelegt. **Aufteilung ändern…** und **Aufteilung zurücknehmen** machen es rückgängig. Ist es eingestellt, teilt das Portal Eingangsrechnungen schon beim Eingang selbst auf – dann prüfst du nur.

### Reklamation als Entwurf

- **So geht es:** Steht an einer Rechnung **Alte Firmierung** (Rechnung an eine frühere Firmierung adressiert), **Reklamation als Entwurf**.
- **Wer darf:** Recht **Posteingang bearbeiten**.
- **Danach:** Im Postfach liegt unter **Entwürfe** eine Bitte um Rechnungskorrektur an den Absender mit der Rechnung im Anhang. Gesendet wird von Hand in Outlook. Die E-Mail zeigt, wann und von wem der Entwurf angelegt wurde.

### Auftrag ändern (abgelegte E-Mail)

![Dialog vom Auftrag aus: E-Mail mit aufgeklapptem „Neuer Auftrag“ und „Übernehmen“ (Testdaten)](bilder/eingang-auftrag-aendern-dialog.png)

- **So geht es:** am bequemsten direkt im **Auftrag → Dokumente → Aus dem Posteingang**: Dort steht über den Dateien jede E-Mail mit Betreff und **Auftrag ändern**. Der Dialog zeigt die E-Mail wie im Posteingang, **Neuer Auftrag** ist schon aufgeklappt: Auftrag wählen, **Übernehmen**, Rückfrage bestätigen. Alternativ im Reiter **Prüfliste → Abgelegt** die E-Mail wählen und dort **Auftrag ändern**. Geändert wird immer die ganze E-Mail mit allen Dateien, denn eine E-Mail gehört zu genau einem Auftrag.
- **Wer darf:** Recht **Posteingang bearbeiten** und **Aufträge anzeigen**.
- **Danach:** E-Mail und Dateien hängen am neuen Auftrag; im Ablageordner ziehen die Dateien aus `<alter Auftrag>\Eingang` nach `<neuer Auftrag>\Eingang`.

### In Auftragsordner übertragen / Erneut ablegen

- **So geht es:** in einer abgelegten E-Mail, deren Dateien noch nicht im Ablageordner sind (Hinweis „… Dateien warten auf die Übertragung“), **In Auftragsordner übertragen**. **Erneut ablegen** speichert alle Dateien der E-Mail noch einmal (z. B. nach einem neuen PC).
- **Wer darf:** Recht **Aufträge anlegen und ändern**; nur in Edge oder Chrome.
- **Danach:** Die Dateien liegen in `<Ablageordner>\…\<Auftrag>\Eingang`.

## Gut zu wissen

- Sichere Vorschläge (eindeutig, ab der Schwelle) zeigt auch die [Auftragsliste](kapitel:transport-auftraege) als orange Marke am Auftrag. Ein Klick öffnet dort genau diese Detailansicht; markierte Aufträge lassen sich mit **Vorschläge bestätigen** gemeinsam ablegen. Es sind dieselben E-Mails wie hier unter „Zu prüfen“.
- Während eine Ablage oder die gesammelte Übergabe läuft, kannst du schon die nächste E-Mail bearbeiten: Auswahl und Eingaben bleiben erhalten.
- Einstellungen wie Ablageziel (Ablageordner oder Paperless), **Schwelle** für einen sicheren Vorschlag, Eingangspostfächer, frühere Firmierungen und wie lange das Portal zugeordnete Dateien behält, stehen unter [Einrichtung von Euroflex](kapitel:transport-einrichtung).
- Abgelegte Dateien bleiben je nach Einstellung im Portal herunterladbar; fehlt der Inhalt, lädt das Portal ihn aus Paperless.
- Steht „Inhalt nicht mehr im Portal“, verschiebe die E-Mail in Outlook zurück in den Posteingang und markiere sie als ungelesen – dann wird sie neu eingelesen.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Neue E-Mail fehlt | **Posteingang abrufen**; **Letzter Abruf** zeigt, wann n8n zuletzt geliefert hat. Bleibt er alt, den Administrator fragen. |
| **Vormerken** ist grau | Auftrag wählen und mindestens eine Datei anhaken; der Mauszeiger nennt den Grund. |
| „Zum Ablegen fehlt das Recht, Aufträge anzuzeigen“ | Recht **Aufträge anzeigen und drucken** beim Administrator anfragen. |
| Falscher Auftrag abgelegt | Im Auftrag unter **Dokumente → Aus dem Posteingang** bei der E-Mail **Auftrag ändern** (oder **Prüfliste → Abgelegt**, **Auftrag ändern**). |
