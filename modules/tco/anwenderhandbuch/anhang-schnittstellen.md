---
titel: Technik: Schnittstellen im Einzelnen
teil: 8
reihenfolge: 20
apps: /admin/schnittstellen
fuer: Administratoren
stand: 2026-12-15
---
Die App **Schnittstellen** verbindet das Portal mit anderen Systemen. Je System gibt es einen Reiter. In jedem Reiter trägst du den Zugang ein und prüfst ihn mit **Verbindung prüfen**. Zugangsdaten werden verschlüsselt gespeichert und nur maskiert angezeigt.

Du findest die App im Menü unter **Administration → Schnittstellen**.

## Die Reiter

![Schnittstellen, Reiter Paperless (Adressen durch Beispiele ersetzt)](bilder/schnittstellen.png)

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
| Facebook | Seiten-Token der Facebook-Seite des Vereins; optional die Kennung des Instagram-Kontos (leer = das mit der Seite verknüpfte). | Beiträge gehen auch auf die Facebook-Seite und zu Instagram (Business-Konto, mit der Seite verknüpft; Rechte instagram_basic und instagram_content_publish). Der Token wird täglich geprüft. |
| Online-Zahlung | Zugangsdaten von SumUp und PayPal. | Mitglieder können Rechnungen, Gebühren und Gutscheine sofort bezahlen. Eingeschaltet wird das in den Einstellungen. |
| SAP | Übernahme von Altdaten aus dem früheren SAP-System. | Nur für die einmalige Übernahme. |
| API-Schlüssel | Schlüssel für Fremdsysteme, je Schlüssel mit ausgewählten Rechten. | n8n und Skripte dürfen damit genau diese Dinge im Portal tun, etwa E-Mails in den Dokumenteneingang liefern oder Erklärvideos hochladen. |

## So richtest du eine Schnittstelle ein

![Eine Schnittstelle einrichten am Beispiel Schulferien: Adresse, Anmeldung, Sichern und Verbindung prüfen (Adresse verfremdet)](bilder/schnittstellen-einrichten.png)

1. Öffne den Reiter und trag Adresse und Zugangsdaten ein.
2. Tippe auf **Verbindung prüfen**. Die Meldung sagt, was geklappt hat oder was fehlt.
3. **Sichern**. Ab jetzt nutzt das Portal die Verbindung.

```ablauf
Administrator: Zugang eintragen
Administrator: Verbindung testen
Portal: Verbindung nutzen
Portal: Fehler im Arbeitsvorrat
```

## Funktionen im Einzelnen

Jede Funktion mit Weg, Berechtigung und Folge. **Wer darf** nennt die übliche Rolle; maßgeblich sind die Rechte, die unter **Administration → Rollen** vergeben werden. Zugänge kann immer nur eine Person gleichzeitig bearbeiten.

![Reiter API-Schlüssel: je Projekt/Modul eigene Schlüssel mit Berechtigungen, Gültigkeit und letzter Nutzung (Schlüssel gekürzt)](bilder/schnittstellen-api-schluessel.png)

### Zugang eintragen und sichern
- **So geht es:** Reiter des Systems → Adresse, Benutzer, Token oder Passwort eintragen → **Sichern**.
- **Wer darf:** Administrator mit dem Recht *Systemeinstellungen ändern*.
- **Danach:** Das Portal nutzt die Verbindung sofort. Geheimnisse werden verschlüsselt gespeichert und nur maskiert angezeigt; die Änderung steht in den Änderungsbelegen ohne das Geheimnis.

### Verbindung prüfen
- **So geht es:** im Reiter **Verbindung prüfen** (nur bei Systemen, die sich prüfen lassen).
- **Wer darf:** wie Zugang eintragen.
- **Danach:** Eine Meldung sagt, ob das System erreichbar ist und der Zugang gilt. Es wird nichts verändert.

### Ersatzabsender je Anwendung (Reiter E-Mail)
- **So geht es:** Reiter **E-Mail** → **Absender hinzufügen** → Anwendung (* = alle), E-Mail, Name, Antwort an → **Sichern**. **Entfernen** (Symbol) löscht eine Zeile.
- **Wer darf:** wie Zugang eintragen.
- **Danach:** E-Mails dieser Anwendung gehen mit diesem Absender hinaus.

### Testmail senden
- **So geht es:** Reiter **E-Mail** → Empfängeradresse → **Testmail senden**. **E-Mail-Protokoll öffnen** zeigt das Ergebnis.
- **Wer darf:** wie Zugang eintragen.
- **Danach:** Eine Testmail geht über den n8n-Ablauf hinaus und steht im E-Mail-Protokoll.

### Paperless-Ablageregel ändern
- **So geht es:** Reiter **Paperless** → Ablagekontext wählen → Felder wie **Titel**, **Korrespondent**, **Dokumenttyp**, **Speicherpfad**, **Tags**, **Dokumentdatum**, Rechte setzen; eigene Felder mit **Hinzufügen**, **Feld entfernen** löscht eines. **Ergebnis mit Beispielwerten** zeigt die Wirkung → **Speichern**.
- **Wer darf:** wie Zugang eintragen.
- **Danach:** Neue Ablagen dieses Vorgangs verwenden die Regel; schon abgelegte Dokumente bleiben unverändert. **Auf Standard zurücksetzen** stellt die mitgelieferte Regel wieder her.

### API-Schlüssel anlegen
- **So geht es:** Reiter **API-Schlüssel** → **Anlegen** → Modul, Name, Rechte, Ablaufdatum → **Anlegen** → Schlüssel **Kopieren** → **Ich habe den Schlüssel gesichert**.
- **Wer darf:** Administrator mit dem Recht *Schnittstellen: API-Schlüssel anlegen, ändern und sperren*; ansehen mit *… API-Schlüssel anzeigen*.
- **Danach:** Der Schlüssel wird nur in diesem Dialog angezeigt. Das Fremdsystem darf damit genau die gewählten Rechte im gewählten Modul nutzen.

### API-Schlüssel ändern
- **So geht es:** Schlüssel öffnen → Rechte, Name oder Ablaufdatum ändern → **Sichern**.
- **Wer darf:** wie Anlegen.
- **Danach:** Die neuen Rechte gelten beim nächsten Aufruf.

### Neuer Schlüssel (erneuern)
- **So geht es:** Schlüssel öffnen → **Neuer Schlüssel** → **Erzeugen**.
- **Wer darf:** wie Anlegen.
- **Danach:** Der bisherige Schlüssel ist **sofort ungültig**; trag den neuen im Fremdsystem (z. B. n8n) ein.

### Zugriffe des KI-Assistenten ansehen
- **So geht es:** Reiter **API-Schlüssel** → Spalte **KI-Zugriffe (30 Tage)** zeigt, wie oft ein Schlüssel über den KI-Zugang (MCP-Server, z. B. Claude) gelesen hat → Schlüssel öffnen → **Zugriffe**.
- **Wer darf:** Administrator mit dem Recht *… API-Schlüssel anzeigen*.
- **Danach:** Eine Liste zeigt jeden Aufruf der letzten 180 Tage mit Zeit, Modul, Werkzeug (Übersicht, Abfragen suchen, Daten lesen, Handbuch), gelesenem Pfad, Ergebnis und IP. So siehst du genau, welche Daten der Assistent abgefragt hat. Ändern kann der KI-Zugang nichts; bei Verdacht den Schlüssel **sperren**.

![Dialog „Zugriffe über den KI-Zugang“: jeder Leseaufruf mit Zeit, Werkzeug, Pfad und Ergebnis (Testdaten)](bilder/schnittstellen-ki-zugriffe.png)

### API-Schlüssel sperren / entsperren
- **So geht es:** Schlüssel öffnen → **Sperren** bzw. **Entsperren** → Begründung → bestätigen.
- **Wer darf:** wie Anlegen.
- **Danach:** Gesperrt werden Aufrufe mit dem Schlüssel sofort abgewiesen. Die Begründung steht im Änderungsbeleg.

## Gut zu wissen

- Paperless hat zwei Arten von Adressen: die interne für die Ablage und die externe für Links in E-Mails. Ohne externe Adresse lehnt das Portal E-Mails mit Freigabelink ab, statt einen Link zu schicken, der nur im Heimnetz geht.
- Änderungen an Zugängen stehen in den Änderungsbelegen, aber ohne das Geheimnis.
- Ein API-Schlüssel wird nur einmal angezeigt. Bewahre ihn sicher auf, etwa in einer Datei auf dem Rechner, nie im Chat.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| **Verbindung prüfen** meldet „nicht erreichbar“. | Prüfe die Adresse. Läuft das System im selben Docker-Netz, gilt der interne Name, etwa „paperless“. |
| E-Mails gehen nicht hinaus. | Prüfe im Reiter E-Mail den Test und im E-Mail-Protokoll die Fehlermeldung. Läuft der n8n-Ablauf? |
| Facebook meldet einen abgelaufenen Zugang. | Die Person hinter dem Token hat ihr Passwort geändert. Erzeuge einen neuen Seiten-Token. |
| Instagram kann das Bild nicht laden. | Instagram holt die Bilder selbst aus dem Portal: Portal-Adresse unter Einstellungen eintragen, das Portal muss aus dem Internet erreichbar sein. |
