---
titel: Technik: Schnittstellen im Einzelnen
teil: 8
reihenfolge: 20
apps: /admin/schnittstellen
fuer: Administratoren
stand: 2026-12-23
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
| Immich | Adresse, API-Schlüssel und Album für Folienbilder. Am besten ein eigener Immich-Benutzer „Vereinsportal“: er ist in Immich immer der Hochladende. **Gesichtserkennung** steht ab Werk auf nein: Immich wertet dabei die Gesichter aller Personen auf den Bildern aus, auch von Kindern und Gästen. Das sind biometrische Daten; kläre die Rechtsgrundlage, bevor du ja einträgst. | Bilder zu Veranstaltungen im Vereinskalender liegen in Immich, je Veranstaltung in einem eigenen Album. Bilder aus Folien liegen ebenfalls dort. Der Knopf „Aus Immich“ erscheint. |
| Homepage | Adresse der WordPress-Seite, Benutzer „Portal“ (Rolle Autor) und ein Anwendungspasswort aus WordPress. | Freigegebene Beiträge aus „Veröffentlichen“ erscheinen auf der Homepage. |
| Facebook | Seiten-Token der Facebook-Seite des Vereins; optional die Kennung des Instagram-Kontos (leer = das mit der Seite verknüpfte). | Beiträge gehen auch auf die Facebook-Seite und zu Instagram (Business-Konto, mit der Seite verknüpft; Rechte instagram_basic und instagram_content_publish). Der Token wird täglich geprüft. |
| Online-Zahlung | Zugangsdaten von SumUp und PayPal. | Mitglieder können Rechnungen, Gebühren und Gutscheine sofort bezahlen. Eingeschaltet wird das in den Einstellungen. |
| Bank (FinTS) | Je Bankzugang (bis zu zwei Banken): FinTS-Adresse der Bank, Bankleitzahl, Anmeldename (VR-NetKey oder Alias), ggf. Kunden-ID, die **FinTS-Produkt-ID** des Vereins, optional die PIN, und ob **Aufträge an die Bank senden** erlaubt ist (ja/nein, leer = nein). | Der Bankimport holt Umsätze und PDF-Kontoauszüge selbst, der Job „Kontoumsätze abrufen“ jede Nacht (nur mit gespeicherter PIN). Mit „ja“ gehen Zahlungslauf, Sollstellung und Hallen-Lastschrift auf Knopfdruck als Sammelauftrag an die Bank – jeder Auftrag mit Freigabe (TAN). **Verbindung prüfen** meldet sich ohne PIN an und zeigt, ob Adresse und Produkt-ID stimmen. |
| SAP | Übernahme von Altdaten aus dem früheren SAP-System. | Nur für die einmalige Übernahme. |
| API-Schlüssel | Schlüssel für Fremdsysteme, je Schlüssel mit ausgewählten Rechten. | n8n und Skripte dürfen damit genau diese Dinge im Portal tun, etwa E-Mails in den Dokumenteneingang liefern oder Erklärvideos hochladen. |
| Claude-Zugriff | Nichts einzutragen. Zeigt, wem welcher Claude-Zugriff erteilt ist, und das Protokoll jedes Aufrufs. | Claude kann als Konnektor Daten lesen und, wo freigegeben, ändern. Entziehen wirkt sofort. |

### Bank (FinTS)

![Reiter Bank (FinTS): Adresse, PIN (leer = jedes Mal fragen), Bankleitzahl, Anmeldename, Kunden-ID, Produkt-ID und „Aufträge an die Bank senden“ (Testdaten)](bilder/schnittstellen-bank-fints.png)

- **Produkt-ID**: Jedes Programm, das per FinTS mit Banken spricht, braucht eine kostenlose Registrierung bei der Deutschen Kreditwirtschaft (Formular auf fints.org, Antwort nach 10 bis 15 Werktagen). Ohne gültige ID lehnt die Bank die Anmeldung ab („Produkt-ID wird nicht anerkannt“).
- **Adresse**: steht bei der Bank (Volksbanken meist `https://fints1.atruvia.de/cgi-bin/hbciservlet`).
- **PIN**: Leer lassen, wenn das Portal sie nicht kennen soll – dann fragt es bei jedem Abruf, und der nächtliche Abruf läuft nicht. Eingetragen wird sie verschlüsselt gespeichert (Schlüssel `PORTAL_SCHLUESSEL`).
- **Aufträge an die Bank senden**: erst auf **ja**, wenn der Abruf klappt und ein erster Lauf mit kleinem Betrag getestet ist. Zusätzlich braucht jeder, der sendet, das Recht *Aufträge an die Bank senden* (FI-Belege). Sammellastschriften gehen nur, wenn die Bank sie für den Zugang freigeschaltet hat (Inkassovereinbarung).
- TAN-Verfahren, TAN-Gerät und Konten richtet der Kassenwart im Bankimport unter **Bankzugang** ein.

## Claude verbinden (Konnektor mit Anmeldung)

Claude (Web, Desktop, Handy-App) kann das Portal als **Konnektor** nutzen: Fragen beantworten („Welche Rechnungen sind offen?“) und, wenn du es erlaubst, auch etwas anlegen oder ändern. Der Konnektor braucht **keinen Schlüssel**: Du meldest dich beim Verbinden ganz normal im Portal an und hakst an, was Claude darf.

```ablauf
Du: in Claude unter Einstellungen → Konnektoren die Adresse https://<portal>/api/mcp eintragen und „Verbinden“
Claude: öffnet die Anmeldeseite des Portals
Du: anmelden (Kennwort, ggf. Zwei-Faktor) und je Funktion Anzeigen, Anlegen, Ändern, Löschen anhaken → Erlauben
Portal: gibt Claude einen Zugang, der nie mehr kann als du selbst
Claude: liest und ändert nur, was du angehakt hast; jede Änderung steht im Änderungsbeleg als „über Claude im Auftrag von <du>“
```

![Freigabeseite: Claude möchte zugreifen, je Funktion Anzeigen, Anlegen, Ändern, Löschen anhaken (Testdaten)](bilder/schnittstellen-claude-freigabe.png)

- **Du brauchst das Recht „Claude verbinden“.** Anfangs haben es nur Administratoren, Mitglieder nicht. Ohne das Recht zeigt die Freigabeseite einen Hinweis statt der Auswahl.
- **Standard ist nichts.** Hake nur an, was Claude wirklich braucht. „Überall Anzeigen“ setzt den Lesehaken bei allen Funktionen, die du selbst hast.
- **Anlegen, Ändern, Löschen** schließen Anzeigen ein. Was du selbst nicht darfst, steht gar nicht erst zur Wahl.
- **Zahlungen** kann Claude höchstens vorbereiten: Ein Zahlungslauf, den Claude anlegt, braucht immer die Freigabe eines Menschen (Vier-Augen-Prinzip, auch wenn es sonst ausgeschaltet ist). Freigeben und die Überweisungsdatei herunterladen kann Claude nie.
- Der Zugang gilt eine Stunde und erneuert sich danach selbst, bis du ihn entziehst oder 90 Tage lang nicht genutzt wird.
- Mehr oder weniger Rechte geben: im Reiter **Claude-Zugriff** in der Zeile **Rechte ändern**. Das gilt sofort, Claude muss sich nicht neu verbinden. Beim nächsten Verbinden ist die letzte Auswahl vorbelegt.
- Der alte Weg mit API-Schlüssel in der Adresse funktioniert weiter, bleibt aber nur lesend.

![Reiter Claude-Zugriff: erteilte Zugriffe mit Umfang, letzter Nutzung, „Rechte ändern“ und „Entziehen“, darunter das Protokoll (Testdaten)](bilder/schnittstellen-claude-zugriff.png)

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

### API-Schlüssel sperren / entsperren
- **So geht es:** Schlüssel öffnen → **Sperren** bzw. **Entsperren** → Begründung → bestätigen.
- **Wer darf:** wie Anlegen.
- **Danach:** Gesperrt werden Aufrufe mit dem Schlüssel sofort abgewiesen. Die Begründung steht im Änderungsbeleg.

### Claude-Zugriff erteilen
- **So geht es:** In Claude den Konnektor mit der Adresse `https://<portal>/api/mcp` hinzufügen → **Verbinden** → im Portal anmelden → je Funktion **Anzeigen**, **Anlegen**, **Ändern**, **Löschen** anhaken → **Erlauben**. **Ablehnen** bricht ab.
- **Wer darf:** wer das Recht *Claude verbinden* hat, und nur für seine eigenen Rechte. Anfangs sind das nur Administratoren.
- **Danach:** Claude kann im Rahmen der Haken lesen und ändern. Der Zugriff steht im Reiter **Claude-Zugriff**.

### Recht „Claude verbinden“ vergeben oder entziehen
- **So geht es:** **Administration → Benutzer und Rechte → Rollen** → Rolle öffnen → unter **Schnittstellen** das Recht **Claude verbinden** an- oder abhaken → **Sichern**.
- **Wer darf:** Administrator mit dem Recht *Rollen anlegen und ändern*.
- **Danach:** Mit dem Recht können die Benutzer der Rolle Claude verbinden. Fehlt es, ist auch eine bestehende Verbindung sofort wirkungslos, und im Reiter **Claude-Zugriff** steht **gesperrt (Recht fehlt)**. Gibst du das Recht später wieder, muss die Person Claude meist neu verbinden.

![Freigabeseite ohne das Recht „Claude verbinden“: Hinweis statt Auswahl (Testdaten)](bilder/schnittstellen-claude-ohne-recht.png)

### Rechte eines Claude-Zugriffs ändern
- **So geht es:** Reiter **Claude-Zugriff** → in der Zeile **Rechte ändern** → Haken setzen oder entfernen, wie auf der Freigabeseite → **Sichern**. Was Claude heute darf, steht oben.
- **Wer darf:** jeder seinen eigenen Zugriff; fremde Zugriffe mit *… API-Schlüssel anlegen, ändern und sperren*. Du siehst immer die komplette Auswahl mit Anzeigen, Anlegen, Ändern und Löschen, aber nur für Apps, die der Besitzer des Zugriffs selbst nutzen darf. Mehr als der Besitzer kann Claude nie.
- **Danach:** Die neuen Rechte gelten sofort, auch für eine laufende Verbindung. Die Änderung steht in der **Änderungshistorie** des Dialogs (Aktion „OAUTH_RECHTE“). Zahlungen gibt weiter immer ein Mensch frei. Hat Claude vorher nur gelesen und darf jetzt ändern, zeigt Claude die Werkzeuge zum Ändern nach dem nächsten Neuladen des Konnektors.

![Rechte ändern: dieselben Haken wie beim Verbinden, bisher Freigegebenes oben (Testdaten)](bilder/schnittstellen-claude-rechte-aendern.png)

### Claude-Zugriff entziehen
- **So geht es:** Reiter **Claude-Zugriff** → in der Zeile **Entziehen** → bestätigen.
- **Wer darf:** ansehen mit *… API-Schlüssel anzeigen*; fremde Zugriffe entziehen mit *… API-Schlüssel anlegen, ändern und sperren*.
- **Danach:** Claude kommt sofort nicht mehr ins Portal und muss neu verbunden werden.

### Protokoll ansehen
- **So geht es:** Reiter **Claude-Zugriff** → unter **Protokoll** Zeitraum, Werkzeug, Ergebnis wählen → **Anzeigen**.
- **Wer darf:** *… API-Schlüssel anzeigen*.
- **Danach:** Jede Abfrage und Änderung von Claude mit Zeit, Pfad und Ergebnis, ohne die gelesenen Inhalte. Aufbewahrt 12 Monate.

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
| Claude meldet beim Verbinden einen Fehler oder die Anmeldeseite kommt nicht. | Die Portal-Adresse muss aus dem Internet erreichbar sein (Pangolin), und der Reverse Proxy muss neben `/api/` auch `/.well-known/` durchreichen. |
| Beim Verbinden steht „Dein Benutzer darf Claude nicht mit dem Portal verbinden“, oder eine Verbindung geht plötzlich nicht mehr. | Der Rolle des Benutzers fehlt das Recht **Claude verbinden**. |
| Claude sagt, etwas sei „nicht freigegeben“. | Den Konnektor in Claude trennen, neu verbinden und die Funktion mit der nötigen Art anhaken. |
| Instagram kann das Bild nicht laden. | Instagram holt die Bilder selbst aus dem Portal: Portal-Adresse unter Einstellungen eintragen, das Portal muss aus dem Internet erreichbar sein. |
