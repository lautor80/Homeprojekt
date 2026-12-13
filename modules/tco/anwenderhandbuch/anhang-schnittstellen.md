---
titel: Technik: Schnittstellen im Einzelnen
teil: 8
reihenfolge: 20
apps: /admin/schnittstellen
fuer: Administratoren
stand: 2026-12-13
---
Die App **Schnittstellen** verbindet das Portal mit anderen Systemen. Je System gibt es einen Reiter. In jedem Reiter trägst du den Zugang ein und prüfst ihn mit dem **Verbindungstest**. Zugangsdaten werden verschlüsselt gespeichert und nur maskiert angezeigt.

Du findest die App im Menü unter **Administration → Schnittstellen**.

## Die Reiter

| Reiter | Was du einträgst | Was es bewirkt |
| --- | --- | --- |
| Paperless | Adresse(n) und Token von Paperless, die Adresse für Freigabelinks, darunter die Ablageregeln: Dokumenttyp, Speicherpfad, Korrespondent und Felder je Vorgang. | Rechnungen, Protokolle, Mitgliederdokumente und Belege werden dort abgelegt. Ohne Zugang bleibt die Ablage aus, Links in E-Mails fehlen. |
| E-Mail | Webhook-Adresse und Schlüssel des n8n-Ablaufs „Mailversand“, Ersatzabsender je Anwendung, dazu der Abruf des Maileingangs. | Alle E-Mails des Portals gehen darüber hinaus: Kennwort-Links, Rechnungen, Bestätigungen, Rundschreiben. Ohne Zugang wird keine E-Mail versucht. |
| EP3 | Webhook für den Export des alten Buchungssystems. | Nur noch für Altdaten. Neue Buchungen entstehen im Portal. |
| Trainerstunden | Webhook, der die Stundenzettel der Trainer aus der Nextcloud liest. | Knopf „Importieren“ in der Abrechnung Jugendtraining. |
| Schulferien | Webhook für Ferien und Feiertage des Saarlands. | Trainingsfreie Tage im Trainingsplan und in der Kalenderprüfung. |
| Nextcloud | Adresse, Benutzer und App-Passwort (WebDAV). | Tägliche Sicherung in die Nextcloud, Arbeitsablage des Dokumenteneingangs. |
| Immich | Adresse, API-Schlüssel und Album für neue Bilder. | Bilder aus Folien und Beiträgen liegen in Immich. Der Knopf „Aus Immich“ erscheint. |
| Homepage | Adresse der WordPress-Seite, Benutzer „Portal“ (Rolle Autor) und ein Anwendungspasswort aus WordPress. | Freigegebene Beiträge aus „Veröffentlichen“ erscheinen auf der Homepage. |
| Facebook | Seiten-Token der Facebook-Seite des Vereins. | Beiträge gehen auch auf die Facebook-Seite. Der Token wird täglich geprüft. |
| Online-Zahlung | Zugangsdaten von SumUp und PayPal. | Mitglieder können Rechnungen, Gebühren und Gutscheine sofort bezahlen. Eingeschaltet wird das in den Einstellungen. |
| SAP | Übernahme von Altdaten aus dem früheren SAP-System. | Nur für die einmalige Übernahme. |
| API-Schlüssel | Schlüssel für Fremdsysteme, je Schlüssel mit ausgewählten Rechten. | n8n und Skripte dürfen damit genau diese Dinge im Portal tun, etwa E-Mails in den Dokumenteneingang liefern oder Erklärvideos hochladen. |

## So richtest du eine Schnittstelle ein

1. Öffne den Reiter und trag Adresse und Zugangsdaten ein.
2. Tippe auf **Verbindungstest**. Die Meldung sagt, was geklappt hat oder was fehlt.
3. Sichere. Ab jetzt nutzt das Portal die Verbindung.

```ablauf
Administrator: Zugang eintragen
Administrator: Verbindung testen
Portal: Verbindung nutzen
Portal: Fehler im Arbeitsvorrat
```

## Gut zu wissen

- Paperless hat zwei Arten von Adressen: die interne für die Ablage und die externe für Links in E-Mails. Ohne externe Adresse lehnt das Portal E-Mails mit Freigabelink ab, statt einen Link zu schicken, der nur im Heimnetz geht.
- Änderungen an Zugängen stehen in den Änderungsbelegen, aber ohne das Geheimnis.
- Ein API-Schlüssel wird nur einmal angezeigt. Bewahre ihn sicher auf, etwa in einer Datei auf dem Rechner, nie im Chat.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Der Verbindungstest meldet „nicht erreichbar“. | Prüfe die Adresse. Läuft das System im selben Docker-Netz, gilt der interne Name, etwa „paperless“. |
| E-Mails gehen nicht hinaus. | Prüfe im Reiter E-Mail den Test und im E-Mail-Protokoll die Fehlermeldung. Läuft der n8n-Ablauf? |
| Facebook meldet einen abgelaufenen Zugang. | Die Person hinter dem Token hat ihr Passwort geändert. Erzeuge einen neuen Seiten-Token. |
