---
titel: Drucken, Ablage und Versand
teil: 2
reihenfolge: 40
sichtbar: /transport/auftraege
fuer: Disposition und Buchhaltung
stand: 2026-12-25
---
Zu jedem Auftrag gibt es drei Dokumente: den **Transportauftrag** an den Unternehmer (je Fahrt einer), den **Lieferschein** für den Kunden und die **Rechnung** an den Rechnungsempfänger. Du druckst sie als PDF, speicherst sie im Ablageordner und in Paperless und versendest sie per E-Mail – einzeln aus dem Auftrag oder gesammelt aus der Auftragsliste.

![Menü „Drucken“ der Auftragsliste mit Transportauftrag, Lieferschein und Rechnung (Testdaten)](bilder/versand-drucken.png)

## Wer bekommt was?

| Dokument | Empfänger | Inhalt |
| --- | --- | --- |
| **Transportauftrag** | Unternehmer (je Fahrt) | Auftragsnummer mit „Bitte immer auf der Rechnung angeben“, Stops, Frachtpreis VK, am Ende die Auftragsbedingungen |
| **Lieferschein** | Kunde | Lade- und Entladestellen, Ladung |
| **Rechnung** | abweichender Rechnungsempfänger, sonst Kunde | PDF mit eingebetteter E-Rechnung (ZUGFeRD); auf Wunsch zusätzlich XRechnung (XML) |

Texte und Absender der E-Mails richtet der Administrator ein (siehe [Einrichtung von Euroflex](kapitel:transport-einrichtung)). Deutsch geht an Empfänger in Deutschland, sonst Englisch.

## Drucken

![PDF-Vorschau eines Transportauftrags mit dem Hinweis „Gespeichert im Ablageordner“ (Testdaten)](bilder/versand-vorschau.png)

- **So geht es:** in der Liste Aufträge auswählen, **Drucken → Transportauftrag**, **Lieferschein** oder **Rechnung**; im Auftrag **Drucken** im Kopf.
- **Wer darf:** Recht **Aufträge anzeigen und drucken**.
- **Danach:** Die **PDF-Vorschau** zeigt die Dokumente; oben wählst du unter **Dokument** zwischen ihnen. Eine grüne Zeile nennt den Pfad im Ablageordner, **Herunterladen** speichert sie zusätzlich, **Schließen** beendet. Bei mehreren Fahrten gibt es je Fahrt einen Transportauftrag („Auftrag-1“, „Auftrag-2“). Ist die Funktion eingeschaltet, legt das Portal die Dokumente zugleich in Paperless ab – erneut nur, wenn sich der Auftrag seit der letzten Ablage geändert hat.

## Neu ablegen

![Menü „Neu ablegen“ mit Aufträgen, Rechnungen oder beidem (Testdaten)](bilder/versand-neu-ablegen.png)

- **So geht es:** Aufträge auswählen, **Neu ablegen → Aufträge (Transportauftrag, Lieferschein)**, **Rechnungen** oder **Aufträge und Rechnungen**.
- **Wer darf:** Recht **Aufträge anzeigen und drucken**.
- **Danach:** Das Portal druckt die Dokumente noch einmal und speichert sie im Ablageordner (fehlende Auftragsordner werden angelegt). Mit Posteingang holt es zugleich die Belege aus E-Mails nach. Während es läuft, steht oben „Neu ablegen: …“; am Ende nennt eine Meldung, wie viele PDFs gespeichert wurden, und die Vorschau zeigt sie zum Drucken. Nützlich nach einem neuen PC oder einem anderen Ablageordner.

## Versenden über Outlook 365

![Dialog „Versenden“ mit Dokumentarten links und der Vorschau der E-Mails rechts (Testdaten)](bilder/versand-dialog.png)

Ist der Versand über Outlook 365 eingerichtet, steht neben **Drucken** der Knopf **Versenden…** (Liste und Auftrag).

1. Aufträge auswählen und **Versenden…** klicken.
2. Links die **Dokumente** wählen: **Transportauftrag** (je Fahrt an den Unternehmer), **Lieferschein** (an den Kunden), **Rechnung + ZUGFeRD** (an den Rechnungsempfänger, nur fakturierte). **XRechnung zusätzlich (XML)** hängt die XML-Datei an. Bei einem einzelnen Auftrag kannst du unter **Weitere Auftragsdateien** Dateien aus Ablageordner und Paperless dazunehmen.
3. Rechts steht je E-Mail eine Zeile mit **Auftrag**, **An**, **Betreff**, **Anhänge**, **Modus** und **Status**. Ein Klick auf die Zeile öffnet darunter **An**, **CC**, **Betreff** und **Text** zum Ändern. Rot markiert: **Empfänger fehlt** oder Anhang fehlt.
4. Unten wählen: **In Outlook-Entwürfe legen** oder **Einstellung (senden)** (je Dokumentart wie eingestellt, nur mit Freigabe).
5. Hauptknopf, z. B. **3 Entwürfe erzeugen** oder **2 E-Mails senden**.

- **Wer darf:** Recht **Versenden (E-Mail, Paperless)**; direkt senden zusätzlich **Sammelversand direkt senden**.
- **Danach:** Die E-Mails liegen in deinem Outlook-Postfach unter **Entwürfe** bzw. **Gesendete Elemente**, jede steht im E-Mail-Protokoll. Rechnungen gehen je nach Einstellung aus einem festen Absender-Postfach und mit BCC (z. B. an DATEV). Schlägt etwas fehl, zeigt die Tabelle den Grund; **Fehlgeschlagene erneut senden** wiederholt nur diese. **Als EML herunterladen** erzeugt stattdessen je E-Mail eine Datei für dein Mailprogramm.

> Steht oben „Für deinen Benutzer ist kein Postfach hinterlegt“, trägt der Administrator dein Postfach in der Anbindung ein.

### Eingangsrechnung an DATEV

![Dialog „Versenden“: Die Rechnung des Unternehmers ist angehakt und geht als eigene E-Mail an DATEV (Testdaten)](bilder/versand-datev.png)

- **So geht es:** **einen** Auftrag öffnen oder markieren, **Versenden…**, unter **Weitere Auftragsdateien** die Rechnung des Unternehmers anhaken. Rechnungen, die der Posteingang erkannt hat, tragen den Zusatz **Eingangsrechnung** und stehen gleich auf **An DATEV**; bei jeder anderen Datei wählst du das Ziel darunter selbst. Rechts erscheint eine eigene E-Mail an die DATEV-Adresse. Soll nur sie hinaus, nimm oben die Häkchen bei den Dokumenten weg.
- **Wer darf:** Recht **Versenden (E-Mail, Paperless)**. Der Administrator muss die DATEV-Adresse eingetragen haben (siehe [Einrichtung von Euroflex](kapitel:transport-einrichtung)).
- **Danach:** Die E-Mail liegt als Entwurf in Outlook oder ist gesendet, je nach Einstellung. Sie enthält nur die gewählten Eingangsrechnungen; Kunde und Unternehmer bekommen sie nicht. Gab es zu diesem Auftrag schon eine E-Mail an DATEV, steht das orange in der Vorschau, damit du nichts doppelt übergibst. Dateien mit Ziel **An die Empfänger** hängen wie bisher an den anderen E-Mails.

## Versenden ohne Outlook-Anbindung

![Dialog „Versenden“ mit „E-Mail öffnen“, „ohne Anhang“ und „PDF herunterladen“ je Auftrag (Testdaten)](bilder/versand-eml.png)

Ist **Versenden über Outlook 365** abgeschaltet, heißt das Menü **Versenden** mit **Transportauftrag versenden**, **Lieferschein versenden**, **Rechnung versenden**.

- **E-Mail öffnen** erzeugt eine E-Mail-Datei (.eml) mit Empfänger, Betreff, Standardtext und PDF; sie öffnet sich als Entwurf im Mailprogramm.
- **ohne Anhang** öffnet das Mailprogramm direkt, ohne PDF.
- **PDF herunterladen** und bei Rechnungen **E-Rechnung (XML)** laden die Dateien einzeln.

Damit sich .eml-Dateien sofort öffnen: Downloads öffnen (**Strg+J**), beim Eintrag der .eml-Datei **⋯** bzw. Rechtsklick → **Dateien dieses Typs immer öffnen**. Das ist einmal je Browser nötig.

## E-Mail mit Anhängen… (aus dem Auftrag)

![Dialog „E-Mail zum Auftrag“ mit Vorlage, Empfänger, Text und Auswahl der Anhänge (Testdaten)](bilder/versand-mail-anhaenge.png)

- **So geht es:** im Auftrag unter **Dokumente** auf **E-Mail mit Anhängen…**. **Vorlage** wählen (Transportauftrag, Lieferschein, Rechnung oder freier Text), bei mehreren Fahrten die **Fahrt**, **An**, (mit Outlook) **CC**, **Betreff** und **Nachricht** anpassen, Anhänge aus Ablageordner und Paperless per Häkchen wählen (passende sind vorausgewählt).
- Knöpfe unten: **Senden** und **Entwurf in Outlook** (mit Outlook-Anbindung), **E-Mail-Datei** bzw. **Entwurf öffnen** (.eml), **Teilen…** (Windows-Freigabe an Outlook oder Mail), **Ohne Anhänge** (Mailprogramm direkt), **Abbrechen**.
- **Wer darf:** Recht **Versenden (E-Mail, Paperless)**.
- **Danach:** Bei **Senden** geht die E-Mail an den Empfänger und als eigene E-Mail an die feste Kopie-Adresse der Anbindung. Schlägt nur eine fehl, sendet **Rest senden** die andere.

## Ablageordner und Paperless

![Abschnitt „Ablageordner“ im Auftrag mit den Dateien des Auftragsordners (Testdaten)](bilder/versand-ordner.png)

- Jeder Ausdruck landet in `<Ablageordner>\<Jahr>\<Auftragsnummer>\`, eine Sammelrechnung im Ordner jedes ihrer Aufträge. Gleichnamige Dateien werden überschrieben.
- Den Ordner legst du über **Ablageordner** in der Auftragsliste fest (siehe [Euroflex auf einen Blick](kapitel:transport-einstieg)).
- Im Auftrag zeigt der Abschnitt **Dokumente → Ablageordner** alle Dateien; **Ordner öffnen** zeigt auch die Unterordner (z. B. **Eingang** aus dem Posteingang), **Pfad kopieren** legt den Pfad für den Explorer in die Zwischenablage.
- In Paperless tragen Euroflex-Dokumente das Feld **Auftrag** mit der Auftragsnummer und den Kunden als Korrespondenten.

## Gut zu wissen

- Mit dem Recht **Versand- und Druckdialoge sofort schließen** schließt jeder Knopf, der versendet oder herunterlädt, den Dialog sofort; Ergebnis und Fehler kommen als Meldung unten im Bild.
- Ohne Paperless und ohne Ablageordner gibt es nur die Vorschau – dann **Herunterladen** nicht vergessen.
- Gedruckt wird immer der gespeicherte Stand des Auftrags.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| „Das PDF steht nur in dieser Vorschau“ | Kein Ablageordner oder kein Zugriff: **Ablageordner → Zugriff erlauben**, dann **Neu ablegen**. |
| Versand über Outlook „nicht eingerichtet“ | **Als EML herunterladen** geht trotzdem; die Anbindung richtet der Administrator ein. |
| „Empfänger fehlt“ | Im Kontakt die E-Mail-Adresse eintragen oder in der Zeile **An** ausfüllen. |
| .eml öffnet sich nicht | Einmal „Dateien dieses Typs immer öffnen“ einstellen (Strg+J). |
