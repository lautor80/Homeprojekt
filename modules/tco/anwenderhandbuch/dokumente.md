---
titel: Dokumenteneingang und Upload
teil: 4
reihenfolge: 190
apps: /tco/dokumenteneingang, /tco/upload
fuer: Vorstand, Kassenwart
stand: 2026-12-13
---
Belege und Schreiben, die per E-Mail kommen, legt der Dokumenteneingang automatisch in Paperless ab. Mit dem Dokumenten-Upload legst du Dateien von Hand ab.

Du findest beide Apps im Menü unter **Dokumente**.

![Dokumenteneingang: Prüfliste mit Vorschlag zur Ablage (Beispiel mit erfundenen Namen)](bilder/dokumenteneingang.png)

## Dokumenteneingang

E-Mails an die Belegadresse des Vereins holt n8n ab und gibt sie ans Portal. Das Portal legt sie nach einem **Regelwerk** ab: Wer ist der Absender, welcher Dokumenttyp, welche Felder.

```ablauf
Lieferant: Rechnung per E-Mail
Portal: Nach Regel ablegen
Kassenwart: Prüfliste abarbeiten
Kassenwart: Im FI-Beleg buchen
```

- Was keiner Regel entspricht, steht in der **Prüfliste**. Lege es dort von Hand ab oder ergänze eine Regel.
- Mit **Mailtext** siehst du die E-Mail selbst. Du kannst sie auch als PDF in Paperless ablegen.
- Neue Regeln probierst du mit dem Testlauf aus, bevor sie gelten.

## Dokumenten-Upload

1. Zieh eine oder mehrere Dateien in das Ablagefeld.
2. Wähle die Metadaten für alle Dateien, etwa Dokumenttyp und Korrespondent. Das Dokumentdatum schlägt das Portal je Datei vor.
3. Lege ab. Unten stehen die zuletzt abgelegten Dateien.

Häufige Einstellungen speicherst du als **Voreinstellung**.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Nichts kommt im Eingang an. | Prüfe den Ablauf in n8n und die Verbindung zu Paperless, siehe [Technik: Einstellungen und Schnittstellen](kapitel:tco-anhang-technik). |
