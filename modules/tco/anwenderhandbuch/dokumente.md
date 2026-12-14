---
titel: Dokumenteneingang und Upload
teil: 4
reihenfolge: 190
apps: /tco/dokumenteneingang, /tco/upload
fuer: Vorstand, Kassenwart
stand: 2026-12-14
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

**Regel anlegen** bzw. eine Regel öffnen:

- **Name**, **Beschreibung**, **Einstellungen**: gilt für die E-Mail oder je Anhang; Status **Testlauf**, **aktiv** oder **aus**.
- **Priorität**: Kleinere Priorität wird zuerst geprüft; die erste passende Regel gewinnt.
- **Es müssen** alle bzw. eine der Bedingungen zutreffen (Absender, Betreff, Dateiname … enthält, beginnt mit, gleich …); **Bedingung** hinzufügen.
- Werte herauslesen (Extraktion), z. B. Rechnungsnummer oder Betrag aus dem Text.
- **Ablage**: **Reihenfolge**, **Dateiname**, **Titel**, **Korrespondent**, **Dokumenttyp**, **Speicherpfad**, **Tags (Komma)**, **Dokumentdatum**, **Notiz** und **Benutzerdefinierte Felder**.
- **Behandlung der E-Mail**: **Ordner**, in den sie verschoben wird.

Im **Testlauf** wird nichts abgelegt – der Vorschlag steht in der Prüfliste. So probierst du neue Regeln aus, bevor sie gelten.

### Korrespondenten

Je Absender Name, Kurzname und E-Mail-Adressen; **Korrespondent anlegen** bzw. ändern. Darüber erkennt das Regelwerk Absender.

## Dokumenten-Upload

1. Fülle **Metadaten für alle Dateien** aus: Dokumenttyp, Korrespondent, Speicherpfad, Tags und **Dokumentdatum (Vorschlag je Datei)**. Mit den Symbolen übernimmst du die **Voreinstellung** bzw. speicherst die Angaben **Als Voreinstellung** für das Ablagefeld.
2. Zieh eine oder mehrere Dateien in das Feld **Dateien hier ablegen**, klicke zum Auswählen oder füge einen Screenshot mit Strg+V ein.
3. Prüfe die Liste: **Dateiname**, **Titel in Paperless** und **Dokumentdatum** sind je Datei änderbar; **Größe** und **Status**. Das X entfernt eine Datei.
4. Klicke **n Datei(en) übertragen**. **Liste zurücksetzen** leert die Liste.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Nichts kommt im Eingang an. | Prüfe den Ablauf in n8n und die Verbindung zu Paperless, siehe [Technik: Einstellungen und Schnittstellen](kapitel:tco-anhang-technik). |
| Eine Regel greift nicht. | Steht sie im Testlauf oder auf aus? Prüfe Priorität und Bedingungen; **Neu bewerten** wendet sie erneut an. |
| Hinweis „Paperless ist nicht eingerichtet“. | Ein Administrator richtet Paperless unter Administration → Schnittstellen ein. |
