---
titel: Dokumenteneingang und Upload
teil: 4
reihenfolge: 190
apps: /tco/dokumenteneingang, /tco/upload
fuer: Vorstand, Kassenwart
stand: 2027-01-02
---
Belege und Schreiben, die per E-Mail kommen, legt der **Dokumenteneingang** automatisch nach einem Regelwerk in Paperless ab; was keiner Regel entspricht, steht in der Prüfliste. Mit dem **Dokumenten-Upload** legst du Dateien von Hand ab, auch mehrere auf einmal.

Du findest beide Apps im Menü unter **Dokumente**.

![Dokumenteneingang: Prüfliste mit Vorschlag zur Ablage (Beispiel mit erfundenen Namen)](bilder/dokumenteneingang.png)

## Dokumenteneingang: die Seite auf einen Blick

E-Mails an die Belegadresse des Vereins holt n8n ab und gibt sie ans Portal. Das Portal legt sie nach dem **Regelwerk** ab: wer der Absender ist, welcher Dokumenttyp, welche Felder.

| Reiter | Inhalt |
| --- | --- |
| **Prüfliste** | was geprüft oder von Hand abgelegt werden muss, und Fehler |
| **Protokoll** | alle Vorgänge mit Ergebnis |
| **Regeln** | das Regelwerk |
| **Korrespondenten** | Absender mit Kurzname und E-Mail-Adressen |

Über der Liste: Auswahl (**zu prüfen und Fehler**, **nur zu prüfen**, **nur Fehler**; im Protokoll auch **abgelegt**, **ohne Regel**, **nicht abgelegt**), Suche (Absender, Betreff, Datei), Aktualisieren und **Posteingang abrufen** (offene Vorgänge neu bewerten und n8n den Posteingang erneut liefern lassen).

### Ein Vorgang

Jeder Vorgang zeigt Absender, Betreff, Datum, die Anhänge und den Vorschlag des Regelwerks. Knöpfe:

| Knopf | Wirkung |
| --- | --- |
| **Mailtext** | zeigt die E-Mail; **PDF-Vorschau** und **Als PDF in Paperless ablegen** |
| **Neu bewerten** | wendet die Regeln noch einmal an |
| **Regel bearbeiten** / **Regel erstellen** / **Regel zuordnen** | passende Regel ändern, aus dem Vorgang eine neue Regel vorbereiten (Absender und Dateiendung als Bedingungen, zunächst im Testlauf) oder eine Regel auswählen und **Zuordnen und anwenden** |
| **Ablegen …** (je Anhang) | von Hand ablegen: Regel oder **von Hand (Angaben unten)** mit Titel, Korrespondent, Dokumenttyp, Speicherpfad, Tags, Datum, Notiz; **als gelesen markieren** |
| **Spam** | als Spam markieren |
| **Ohne Ablage schließen** | nichts ablegen, Vorgang erledigt |
| **Behandlung ändern** | was mit der E-Mail im Postfach passiert (z. B. verschieben in einen Ordner), solange sie noch nicht ausgeführt ist |

```ablauf
Lieferant: Rechnung per E-Mail
Portal: Nach Regel ablegen
Kassenwart: Prüfliste abarbeiten
Kassenwart: Im FI-Beleg buchen
```

### Regeln

![Reiter Regeln (Absender durch Beispiele ersetzt)](bilder/dokumenteneingang-regeln.png)

**Regel anlegen** bzw. eine Regel öffnen:

- **Name**, **Beschreibung**, **Einstellungen**: gilt für die E-Mail oder je Anhang; Status **Testlauf**, **aktiv** oder **aus**.
- **Priorität**: Kleinere Priorität wird zuerst geprüft; die erste passende Regel gewinnt.
- **Es müssen** alle bzw. eine der Bedingungen zutreffen (Absender, Betreff, Dateiname … enthält, beginnt mit, gleich …); **Bedingung** hinzufügen.
- Werte herauslesen (Extraktion), z. B. Rechnungsnummer oder Betrag aus dem Text.
- **Ablage**: **Reihenfolge**, **Dateiname**, **Titel**, **Korrespondent**, **Dokumenttyp**, **Speicherpfad**, **Tags (Komma)**, **Dokumentdatum**, **Notiz** und **Benutzerdefinierte Felder**.
- **Behandlung der E-Mail**: **Ordner**, in den sie verschoben wird.

Im **Testlauf** wird nichts abgelegt – der Vorschlag steht in der Prüfliste. So probierst du neue Regeln aus, bevor sie gelten.

### E-Rechnungen (XRechnung, ZUGFeRD)

Seit 2025 dürfen Firmen Rechnungen als **E-Rechnung** schicken: entweder als reine XML-Datei (**XRechnung**) oder als PDF mit eingebetteter XML (**ZUGFeRD** bzw. Factur-X). Der Dokumenteneingang erkennt beide Formen selbst, du musst dafür nichts einstellen.

![Zahlungslauf, Reiter Offene Rechnungen: Rechnungen mit Zahlungsweg, Termin und Betrag (Beispiel mit erfundenen Firmen)](bilder/zahlungslauf-offene-rechnungen.png)

```ablauf
Lieferant: schickt E-Rechnung per E-Mail
Portal: erkennt XRechnung oder ZUGFeRD und liest Nummer, Betrag, Fälligkeit, Bankverbindung
Portal: reine XML wird zu einem lesbaren PDF (XML hängt darin) und wie jeder Anhang abgelegt
Portal: merkt die Rechnung für den Zahlungslauf vor
Kassenwart: bezahlt sie im Zahlungslauf oder kennzeichnet sie als anders bezahlt
```

- Am Anhang steht der Hinweis *E-Rechnung … erkannt*. Eine reine XML-Datei kommt als **PDF** in Paperless an: vorne die Rechnung zum Lesen, die maßgebliche XML hängt im PDF. Ein ZUGFeRD-PDF bleibt unverändert.
- In den **Regeln** gibt es die Bedingung **E-Rechnung erkannt (ja/nein)** und die Platzhalter **{rechnung.nummer}**, **{rechnung.datum}**, **{rechnung.faellig}**, **{rechnung.lieferant}** und **{rechnung.betrag}**, z. B. für Titel oder Dateiname.
- Dieselbe Rechnung (gleicher Lieferant, Nummer und Datum) wird nur einmal vorgemerkt, auch wenn sie mit einer Mahnung noch einmal kommt.
- Bezahlt wird im [Zahlungslauf](kapitel:tco-zahlungslauf), Reiter **Offene Rechnungen**.

### Korrespondenten

Je Absender Name, Kurzname und E-Mail-Adressen; **Korrespondent anlegen** bzw. ändern. Darüber erkennt das Regelwerk Absender.

## Dokumenten-Upload

![Dokumenten-Upload: Metadaten für alle Dateien, Ablagefeld und Liste der Dateien](bilder/upload.png)

1. Fülle **Metadaten für alle Dateien** aus: Dokumenttyp, Korrespondent, Speicherpfad, Tags und **Dokumentdatum (Vorschlag je Datei)**. Mit den Symbolen übernimmst du die **Voreinstellung** bzw. speicherst die Angaben **Als Voreinstellung** für das Ablagefeld.
2. Zieh eine oder mehrere Dateien in das Feld **Dateien hier ablegen**, klicke zum Auswählen oder füge einen Screenshot mit Strg+V ein. Mit **Scannen** fotografierst du ein Papier mit mehreren Seiten und bekommst ein PDF in die Liste (siehe *Bedienung → Dokumente mit der Kamera scannen*).
3. Prüfe die Liste: **Dateiname**, **Titel in Paperless** und **Dokumentdatum** sind je Datei änderbar; **Größe** und **Status**. Das X entfernt eine Datei.
4. Klicke **n Datei(en) übertragen**. **Liste zurücksetzen** leert die Liste.

**Soll für den Beleg Geld fließen?** Dann wähle die **Folgeaktion**:

| Folgeaktion | Wann | Wohin |
| --- | --- | --- |
| **Zahlung durch Verein** | Die Rechnung ist noch offen, der Verein soll sie bezahlen | [Zahlungslauf](kapitel:tco-zahlungslauf) → **Rechnungen** |
| **Überweisung an Einreicher** | Du hast schon bezahlt und bekommst das Geld zurück | [FI-Belege](kapitel:tco-fi-belege) → **Überweisung an Einreicher** |

Den Status *Offen* setzt das Portal bei beiden selbst.

## Funktionen im Einzelnen: Dokumenteneingang

Jede Funktion mit Weg, Berechtigung und Folge. **Wer darf** nennt die übliche Rolle; maßgeblich sind die Rechte, die der Vorstand unter **Administration → Rollen** vergibt. Ansehen (ohne Inhalte) braucht *Dokumenteneingang anzeigen*; alles andere *Regelwerk und Korrespondenten … pflegen, Prüfliste bearbeiten*.

![Dialog „Ablegen“ für einen Anhang: Ablage von Hand mit Titel, Korrespondent, Dokumenttyp, Speicherpfad, Tags und Datum](bilder/dokumenteneingang-ablegen.png)

### Mailtext ansehen und als PDF ablegen
- **So geht es:** Vorgang → Symbol **Mailtext** → **PDF-Vorschau** → **Als PDF in Paperless ablegen**.
- **Wer darf:** Kassenwart oder Schriftführer mit dem Pflegerecht.
- **Danach:** Die E-Mail selbst liegt als PDF in Paperless; der Knopf verschwindet danach.

### Neu bewerten
- **So geht es:** offener Vorgang → **Neu bewerten**.
- **Wer darf:** wie oben.
- **Danach:** Das Regelwerk wird erneut auf die offenen Dokumente angewendet, etwa nach einer Regeländerung. Passt jetzt eine aktive Regel, wird abgelegt.

### Regel zuordnen
- **So geht es:** **Regel zuordnen** → Regel wählen → **Zuordnen und anwenden** (oder **Regel bearbeiten …**).
- **Wer darf:** wie oben.
- **Danach:** Die gewählte Regel legt die Dokumente des Vorgangs nach ihren Angaben ab.

### Regel erstellen aus dem Vorgang
- **So geht es:** **Regel erstellen** → vorbelegte Bedingungen prüfen → sichern.
- **Wer darf:** wie oben.
- **Danach:** Neue Regel, vorbelegt mit Absender und Dateinamen. Lege sie zuerst im **Testlauf** an.

### Anhang von Hand ablegen
- **So geht es:** beim Anhang **Ablegen …** → Regel oder **von Hand (Angaben unten)** → **Ablegen**.
- **Gut zu wissen:** Korrespondent, Dokumenttyp und Speicherpfad wählst du aus der Liste oder tippst sie ein; das **×** leert das Feld. Auf dem Handy schließt **Abbrechen** die Liste, ohne etwas zu ändern. Das Dokumentdatum wählst du im Kalender.
- **Wer darf:** wie oben.
- **Danach:** Das Dokument liegt in Paperless mit den Angaben; der Vorgang ist erledigt, wenn alle Anhänge erledigt sind.

### Anhang nicht ablegen
- **So geht es:** beim Anhang Symbol **Dieses Dokument nicht ablegen**.
- **Wer darf:** wie oben.
- **Danach:** Der Anhang gilt als erledigt, ohne Ablage (z. B. Logos in der Signatur).

### Spam
- **So geht es:** **Spam**.
- **Wer darf:** wie oben.
- **Danach:** Die E-Mail wird nach der aktiven Regel „Spam“ behandelt (üblich: Papierkorb), offene Anhänge gelten als nicht abgelegt. Der Absender kommt in die Spam-Regel, damit seine E-Mails künftig von selbst so behandelt werden; Absender, die Mitglieder sind, nie.

### Ohne Ablage schließen
- **So geht es:** **Ohne Ablage schließen** → **Schließen**.
- **Wer darf:** wie oben.
- **Danach:** Nichts wird abgelegt, der Vorgang verschwindet aus der Prüfliste.

### Vorgang verwerfen
- **So geht es:** Papierkorb-Symbol → **Verwerfen**.
- **Wer darf:** wie oben; nicht bei schon abgelegten Vorgängen.
- **Danach:** Der Vorgang wird gelöscht und die E-Mail beim nächsten Abruf neu eingelesen, z. B. nach einer Regelkorrektur.

### Behandlung ändern
- **So geht es:** **Behandlung ändern** → Ordner wählen → sichern.
- **Wer darf:** wie oben; nur, solange die Behandlung noch nicht ausgeführt ist.
- **Danach:** n8n verschiebt die E-Mail im Postfach in den neuen Ordner.

### Regel anlegen, ändern, kopieren, löschen
- **So geht es:** Reiter **Regeln** → **Regel anlegen** bzw. Symbole **Regel ändern**, **Regel kopieren**, **Regel löschen**. Im Dialog Bedingungen, Felder (**Feld**), Ablage, Folgeaufgabe; **Testen** mit Beispielwerten, **Platzhalter** zeigt die Hilfe.
- **Wer darf:** wie oben.
- **Danach:** Neue und geänderte Regeln gelten für künftige Vorgänge; im **Testlauf** wird nur vorgeschlagen. Eine Kopie startet im Testlauf. Löschen lässt bereits abgelegte Dokumente unverändert. Die Folgeaufgabe wird an n8n gemeldet und ist dort zunächst nicht eingeschaltet.

### Korrespondent anlegen, ändern, löschen
- **So geht es:** Reiter **Korrespondenten** → **Korrespondent anlegen** bzw. **Ändern** / **Löschen**.
- **Wer darf:** wie oben.
- **Danach:** Das Regelwerk erkennt Absender über die E-Mail-Adressen. Nach dem Löschen treffen Regeln, die auf diesen Korrespondenten prüfen, nicht mehr zu.

## Funktionen im Einzelnen: Dokumenten-Upload

![Metadaten mit „Voreinstellung laden“ und „Als Voreinstellung speichern“](bilder/upload-metadaten.png)

### Dateien übertragen
- **So geht es:** Metadaten → Dateien hinzufügen → je Datei Titel und Datum prüfen → **n Datei(en) übertragen**.
- **Wer darf:** mit dem Recht *Belege gesammelt nach Paperless übertragen*; nur mit eingerichtetem Paperless.
- **Danach:** Die Dateien liegen in Paperless; der Status je Datei zeigt Erfolg oder Fehler. **Liste zurücksetzen** leert die Liste.

### Als Voreinstellung speichern / übernehmen
- **So geht es:** **Als Voreinstellung speichern** bzw. **Voreinstellung laden**.
- **Wer darf:** wie oben.
- **Danach:** Die Metadaten gelten auch für das Ablagefeld, in das du überall im Portal Dateien ziehen kannst. Gespeichert wird nur für dich und nur in diesem Browser.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Nichts kommt im Eingang an. | Prüfe den Ablauf in n8n und die Verbindung zu Paperless, siehe [Technik: Einstellungen und Schnittstellen](kapitel:tco-anhang-technik). |
| Eine Regel greift nicht. | Steht sie im Testlauf oder auf aus? Prüfe Priorität und Bedingungen; **Neu bewerten** wendet sie erneut an. |
| Hinweis „Paperless ist nicht eingerichtet“. | Ein Administrator richtet Paperless unter Administration → Schnittstellen ein. |
