---
titel: Protokolle und System
teil: 7
reihenfolge: 30
apps: /admin/aenderungsbelege, /admin/mailprotokoll, /admin/statistik, /admin/sicherung, /admin/sperren, /admin/tabellen, /admin/jobs
fuer: Administratoren
stand: 2026-12-15
---
Diese Apps zeigen, was im Portal passiert: wer was geändert hat, welche E-Mails hinausgingen, welche Hintergrundläufe laufen und ob die Sicherung funktioniert.

Du findest sie im Menü unter **Administration → Protokolle** und **Administration → System**.

![Jobs: Hintergrundläufe mit Plan, nächstem und letztem Lauf](bilder/jobs.png)

## Protokolle

![Statistik, Bereich „Aufrufe je App“: welche Apps wie oft und von wie vielen Benutzern aufgerufen werden](bilder/statistik-apps.png)

| App | Wofür |
| --- | --- |
| Änderungsbelege | Jede Änderung an Daten mit altem und neuem Wert, Benutzer, Zeitpunkt und Grund. Lückenlos und unveränderlich. Du siehst nur Belege der Anwendungen, für die du Rechte hast. |
| E-Mail-Protokoll | Alle E-Mails des Portals mit Empfänger, Betreff und Stand. Unzustellbar-Meldungen und Antworten stehen an der E-Mail. **Erneut senden** schickt sie noch einmal. Die Einzelheiten zeigen den Zeitverlauf und die Antwort des Mailservers; den Inhalt sieht nur, wer E-Mails erneut senden darf. |
| Statistik | Anmeldungen je Benutzer und Monat, Aufrufe je App und die Nutzung jeder einzelnen Funktion mit den Personen, die sie genutzt haben. So siehst du, welche Apps und Knöpfe gebraucht werden und welche nicht. |

## System

![System → Sperren: Objekte, die gerade bearbeitet werden, mit Benutzer und Ablaufzeit](bilder/sperren.png)

| App | Wofür |
| --- | --- |
| Sicherung | Daten und Einstellungen sichern und zurücksichern, die tägliche Sicherung in die Nextcloud (nur Änderungen, verschlüsselt) einrichten, prüfen und Stände zurücksichern, die nächtlichen Datenbanksicherungen ansehen. |
| Sperren | Wer gerade welchen Datensatz bearbeitet. Eine hängende Sperre hebst du hier auf. |
| Tabellenansicht | Alle Tabellen der Datenbank zum Ansehen, geordnet wie die Rollenpflege. Löschen nur mit eigenem Recht und Papierkorb. |
| Jobs | Alle Hintergrundläufe, etwa Mahnwesen, Sammelversand, Erinnerungen und Sicherung. Je Job Plan, letzter Lauf und **Jetzt ausführen**. |

## Änderungsbelege im Einzelnen

Filter: **Anwendung**, **Objekt**, **Schlüssel**, **Benutzer**, **Von**, **Bis**, dann **Suchen** (höchstens 500 Belege je Suche). Je Beleg: Zeitpunkt, Benutzer, Objekt, Feld, alter und neuer Wert und Grund.

![Änderungsbelege: Suche nach Anwendung, Objekt, Schlüssel, Benutzer und Zeitraum, darunter jede einzelne Änderung](bilder/aenderungsbelege.png)

## E-Mail-Protokoll im Einzelnen

![E-Mail-Protokoll (erfundene Namen und Adressen)](bilder/mailprotokoll.png)

Filter: **Suche (Name, Adresse, Vorgang, Betreff)**, **Anwendung / Vorgang**, **Status**, **Von**/**Bis**, **Sammeln nach**; **Suchen**, **Zurücksetzen**, **Aktualisieren**.

Spalten: **Zeit**, **Anwendung**, **Vorgang**, **Empfänger**, **Person**, **Betreff**, **Absender**, **Ausgelöst von**, **Status**, **Rückmeldung** (Unzustellbar-Meldung oder Antwort) und **Fehler / Hinweis**. Ein Klick öffnet die Einzelheiten mit **Alle E-Mails an diese Adresse**, **Alle E-Mails zum Vorgang**, **Inhalt anzeigen** und **Erneut senden** (mit Rückfrage).

Die Einzelheiten zeigen außerdem:

- **Was bedeutet das?**: Fehlermeldungen wie `ENETUNREACH` in Klartext, mit dem Hinweis, ob es an der Adresse liegt oder nicht.
- **Message-ID** und **Queue-ID**: Damit findest du die E-Mail im Protokoll des Mailservers wieder.
- **Antwort des Mailservers**, **Angenommen für** und **Abgelehnt für**: was der Mailserver beim Einliefern gesagt hat.
- **Zeitverlauf**: Übergabe, jede Wiederholung (von Hand oder automatisch), Unzustellbar-Meldungen, Abwesenheitsnotizen und Antworten, nach Zeit geordnet, dazu der nächste automatische Versuch.

**Automatisch erneut senden:** Scheitert eine E-Mail an einem vorübergehenden Fehler (Internet oder Mailserver kurz nicht erreichbar, Zeitüberschreitung, „später erneut versuchen“), sendet das Portal sie nach 5, 15 und 60 Minuten noch einmal (Job *E-Mails nach vorübergehendem Fehler erneut senden*). Erst wenn alle drei Versuche scheitern, steht sie im Arbeitsvorrat. Fehler bei Anmeldung, Einrichtung oder Empfängeradresse werden nie automatisch wiederholt.

## Statistik im Einzelnen

Oben wählst du den Zeitraum (**letzte 3, 6, 12 oder 24 Monate**) und ob **Administratoren ausblenden** gilt. Darunter stehen vier Abschnitte:

![Statistik: Anmeldungen je Benutzer und Monat, Klick auf eine Zahl zeigt die Einzelheiten (Beispiel mit erfundenen Namen)](bilder/statistik.png)

| Abschnitt | Inhalt |
| --- | --- |
| Anmeldungen je Benutzer und Monat | Wie oft sich jemand angemeldet hat. **Funktionen → anzeigen** listet, welche Knöpfe, Menüeinträge und Reiter diese Person in welcher App genutzt hat. |
| Aufrufe je App | Wie oft eine App geöffnet wurde und von wie vielen Benutzern. |
| Nutzung je Funktion | Jeder Knopf, Menüeintrag, Reiter und Umschalter je App, benannt mit dem Text, den du in der App siehst, zum Beispiel **Rechnungen verwalten → Als Einzelabrechnung**. Spalten **App**, **Funktion**, **Art**, **Aufrufe**, **Benutzer** und je Monat. |
| Nutzung je Recht | Gröbere Sicht über die Rechte der Rollenpflege, mit **davon Ändern**. **Ungenutzte Funktionen zeigen** blendet auch Rechte ein, die im Zeitraum niemand genutzt hat. |

Ein Klick auf eine Zahl zeigt, wer die Funktion wie oft und zuletzt wann genutzt hat.

## Sicherung im Einzelnen

![Sicherung erstellen: Bereiche wählen, Format .portal oder ZIP mit XML, optional mit Passwort](bilder/sicherung-erstellen.png)

| Bereich | Inhalt |
| --- | --- |
| Sicherung in die Nextcloud | Kennzahlen **Verbindung zur Nextcloud** (Verbunden / Keine Verbindung / Noch nicht geprüft, mit Zeitpunkt des letzten Tests oder der letzten Sicherung), **Letzte Sicherung**, **Zuletzt übertragen (nur Änderungen)**, **Belegt in der Nextcloud**, **Letzte Prüfung**; Liste der Stände mit **Stand**, **Art**, **Gesamt**, **Neu übertragen**, **Dauer**, **Behalten als**; je Stand Herunterladen, **Testen**, **Zurücksichern**; oben **Einrichten**, **Jetzt prüfen**, **Jetzt sichern** |
| Sicherung erstellen | **Bereiche** wählen, **Format**, **Passwort (optional, verschlüsselt die Datei)**, **Notiz (optional)**, **Sicherung erstellen und herunterladen** |
| Zurücksichern | **Sicherung hochladen**, **Passwort der Sicherung**, **Bereiche zurücksichern**, zur Bestätigung **WIEDERHERSTELLEN** eingeben, **Jetzt zurücksichern**. Werden Benutzer ersetzt, meldest du dich mit den Zugangsdaten aus der Sicherung neu an |
| Nächtliche Sicherungen | Liste mit **Erstellt**, **Art**, **Format**, **Größe**, **Inhalt**, **Von**; **Herunterladen**, Löschen |
| Export in die Nextcloud | **Zielordner** (z. B. /Vorstand/Portal-Sicherungen), **Uhrzeit**, **Aufbewahrung (Tage, 0 = nie löschen)**, **Format**, **Datei-Passwort**; **Verbindung testen**, **Jetzt exportieren**, **Speichern**. Den **Zugang zur Nextcloud** änderst du unter Schnittstellen |

ZIP/XML ist unverschlüsselt – der Zielordner darf nur dem Vorstand zugänglich sein.

## Jobs im Einzelnen

Die Liste zeigt **Job**, **Bereich**, **Plan**, **Eingeplant**, **Läuft**, **Letzter Lauf**, **Ergebnis**, **Nächster Lauf** und **Aktionen**. Suche (Job, Beschreibung, Bereich).

![Reiter Läufe: jeder Lauf mit Auslöser, Dauer, Status, Ergebnis und Warnungen](bilder/jobs-laeufe.png)

- **Jetzt ausführen** startet einen Lauf nach Rückfrage.
- Plan ändern: **Täglich** mit **Uhrzeit** und **Wochentage** (keiner gewählt = jeden Tag) oder **Intervall** **Alle … Minuten**; **Sichern**. **Auf Standard zurücksetzen** stellt den **Standardplan** wieder her. Zeiten gelten in deutscher Zeit.
- **Läufe** zeigt die Historie mit **Start**, **Dauer**, **Auslöser**, **Status**, **Warnungen / Fehler**; ein Lauf öffnet das Protokoll mit **Zeit**, **Stufe** und **Text**.
- **Lauf abbrechen** hält einen laufenden Job an der nächsten sicheren Stelle an; Erledigtes bleibt bestehen.

```ablauf
Portal: Job läuft nach Plan
Portal: Fehler im Arbeitsvorrat
Administrator: Lauf im Protokoll prüfen
Administrator: Jetzt ausführen
```

## Funktionen im Einzelnen

Jede App hat eigene Rechte (Administration → Rollen, Bereiche „Protokolle“ und „System“). Üblich haben sie nur Administratoren; Änderungsbelege sieht jeder nur für die Anwendungen, in denen er weitere Rechte hat.

![Tabellenansicht einer Tabelle: Selektion mit Bedingungen, Feldern und Gruppierung, darunter Daten, Struktur und Beziehungen](bilder/tabellenansicht-daten.png)

### Änderungsbelege: Suchen
- **So geht es:** Filter setzen, **Suchen**.
- **Wer darf:** Recht *Änderungsbelege durchsuchen*.
- **Danach:** Bis zu 500 Belege erscheinen. Es ändert sich nichts.

### E-Mail-Protokoll: Suchen, Zurücksetzen, Aktualisieren
- **So geht es:** Filter setzen und **Suchen**; **Zurücksetzen** leert die Filter; **Aktualisieren** lädt neu.
- **Wer darf:** Recht *E-Mail-Protokoll anzeigen*.
- **Danach:** Die Liste zeigt die passenden E-Mails, ohne Inhalt.

### E-Mail-Protokoll: Inhalt anzeigen
- **So geht es:** Zeile anklicken und in den Einzelheiten **Inhalt anzeigen**.
- **Wer darf:** Recht *E-Mails erneut senden*.
- **Danach:** Du siehst Empfänger, Betreff, Text und die Namen der Anhänge. Gespeichert ist der Inhalt 30 Tage; E-Mails mit Zugangslinks oder Kennwörtern werden nie gespeichert.

### E-Mail-Protokoll: Erneut senden
- **So geht es:** In der Zeile oder in den Einzelheiten **Erneut senden** und bestätigen.
- **Wer darf:** Recht *E-Mails erneut senden*.
- **Danach:** Die E-Mail geht noch einmal hinaus, auch wenn sie schon gesendet war, mit Kopie an den Absender; enthaltene Zugangslinks werden neu erzeugt. Eine neue Zeile steht im Protokoll.

### E-Mail-Protokoll: Protokoll leeren bzw. Gefilterte Einträge löschen
- **So geht es:** Den Knopf im Kopf und **Löschen** bestätigen. Mit Filter nach Anwendung oder Zeitraum löscht er nur diese Einträge; mit Suche oder Status geht es nicht.
- **Wer darf:** Recht *Systemeinstellungen ändern*.
- **Danach:** Die Einträge sind endgültig gelöscht. Die E-Mails selbst sind davon nicht betroffen.

### Statistik: Zeitraum und Zahl anklicken
- **So geht es:** Zeitraum und **Administratoren ausblenden** wählen; auf eine Zahl oder **Funktionen → anzeigen** klicken.
- **Wer darf:** Recht *Nutzungsstatistik anzeigen*.
- **Danach:** Ein Dialog zeigt, wer die Funktion wie oft und zuletzt wann genutzt hat. Es ändert sich nichts.

### Sicherung erstellen und herunterladen
- **So geht es:** Bereiche, Format, optional Passwort und Notiz wählen, **Sicherung erstellen und herunterladen**.
- **Wer darf:** Recht *Sicherungen erstellen*.
- **Danach:** Die Datei wird heruntergeladen und steht unter **Sicherungen im Portal**. Sie enthält alle Daten der Bereiche, auch Kennwort-Hashes und Bankdaten; ohne Passwort unverschlüsselt.

### Herunterladen, Als XML (ZIP), Löschen (Sicherung)
- **So geht es:** In der Liste das Download-Symbol, **Als XML (ZIP) herunterladen** (Passwort eingeben, **Herunterladen**) bzw. Papierkorb und **Sicherung löschen** bestätigen.
- **Wer darf:** Recht *Sicherungen erstellen*.
- **Danach:** Die Datei wird geladen bzw. endgültig gelöscht.

### Sicherung hochladen und Zurücksichern
- **So geht es:** **Sicherung hochladen** (oder **Zurücksichern** in der Liste), Passwort eingeben und **Öffnen**, Bereiche wählen, **WIEDERHERSTELLEN** eintippen, **Jetzt zurücksichern**.
- **Wer darf:** Recht *Sicherungen hochladen und zurücksichern* (setzt *Sicherungen erstellen* voraus).
- **Danach:** Die gewählten Bereiche werden durch den Stand der Sicherung ersetzt; spätere Änderungen sind weg. Werden Benutzer ersetzt, bist du abgemeldet und meldest dich mit den Zugangsdaten aus der Sicherung an. Eine neuere Sicherung als das Portal lässt sich nicht zurücksichern.

### Sicherung in die Nextcloud einrichten
- **So geht es:** **Einrichten**, **Zielordner** eintragen (eigener Ordner nur für diese Sicherung), Aufbewahrung prüfen, **Passwort** eintragen oder **Vorschlagen**, **Notfallblatt drucken**, Haken **Passwort ist außerhalb des Portals hinterlegt** setzen, **Verbindung testen**, Schalter **Tägliche Sicherung** einschalten, **Speichern**. Danach einmal **Jetzt sichern**.
- **Wer darf:** Recht *Sicherungen erstellen*. Das Passwort anzeigen und das Notfallblatt mit Passwort drucken darf nur, wer auch zurücksichern darf.
- **Während es läuft:** Oben im Dialog steht, was gerade passiert (Speichern, Verbindungstest, Notfallblatt); so lange sind die Knöpfe gesperrt. Der Verbindungstest dauert etwa 20 Sekunden. Das Ergebnis bleibt oben stehen, bis du etwas Neues startest, und unter dem Nextcloud-Zugang steht **Verbunden** mit Zeitpunkt bzw. **Keine Verbindung** mit Ursache.
- **Ungespeichert:** Solange etwas geändert, aber nicht gespeichert ist, zeigt ein gelber Hinweis das an und sagt, was zum Speichern noch fehlt (z. B. das Häkchen zur Aufbewahrung des Passworts). Nach geändertem Ordner oder Passwort geht **Verbindung testen** erst nach dem Speichern.
- **Danach:** Die Seite zeigt den gespeicherten Stand sofort. Jede Nacht entsteht ein Stand; ist die Uhrzeit des Jobs schon vorbei, kann der erste Lauf direkt nach dem Einschalten starten. Der erste Lauf überträgt alles, danach nur noch die Änderungen. Ohne das Sicherungs-Passwort ist keine Sicherung lesbar, auch nicht für den Betreiber der Nextcloud. Ein anderes Passwort braucht einen neuen Zielordner.

### Jetzt sichern, Jetzt prüfen
- **So geht es:** **Jetzt sichern** legt sofort einen Stand an. **Jetzt prüfen** lädt eine Stichprobe der gesicherten Blöcke zurück und spielt den jüngsten Stand probeweise ein.
- **Wer darf:** Recht *Sicherungen erstellen*.
- **Danach:** Das Ergebnis steht in den Kennzahlen. Scheitert ein Lauf oder ist der letzte Stand älter als 36 Stunden, steht ein Hinweis im Arbeitsvorrat.

### Stand herunterladen, Testen
- **So geht es:** Am Stand das Download-Symbol bzw. **Testen**.
- **Wer darf:** Recht *Sicherungen erstellen*.
- **Danach:** Herunterladen liefert den Datenbank-Abzug (portal.dump, unverschlüsselt, für pg_restore). **Testen** spielt den Stand in eine eigene Prüf-Datenbank ein, vergleicht Tabellen, Datensätze und Migrationen mit den Werten vom Sichern und löscht die Prüf-Datenbank wieder. Die echten Daten bleiben unberührt.

### Stand zurücksichern
- **So geht es:** Am Stand **Zurücksichern**, **WIEDERHERSTELLEN** eintippen, **Jetzt zurücksichern**.
- **Wer darf:** Recht *Sicherungen hochladen und zurücksichern*.
- **Danach:** Das Portal sichert zuerst den jetzigen Stand („vor Rücksicherung“), sperrt sich für alle, ersetzt die ganze Datenbank durch den gewählten Stand und startet neu. Alle sind abgemeldet, es gelten Benutzer und Kennwörter des Stands. Alles, was danach eingegeben wurde, ist weg, lässt sich aber über den Stand „vor Rücksicherung“ wiederholen. Die Einrichtung der Sicherung bleibt erhalten.

### Nextcloud: Verbindung testen, Jetzt exportieren, Speichern
- **So geht es:** Im Abschnitt **Täglicher Export in die Nextcloud** die Felder ausfüllen, **Verbindung testen**, **Jetzt exportieren** bzw. **Speichern**.
- **Wer darf:** Recht *Sicherungen erstellen*.
- **Danach:** Der Test meldet, ob der Zielordner erreichbar ist. Exportieren legt sofort eine Sicherung dort ab und löscht ältere nach der Aufbewahrung. Gespeicherte Einstellungen gelten ab dem nächsten täglichen Lauf.

### Sperre aufheben
- **So geht es:** In **Sperren** bei der Sperre **Aufheben** und bestätigen.
- **Wer darf:** Recht *Sperreinträge aller Benutzer anzeigen und aufheben*.
- **Danach:** Der Datensatz ist wieder frei. Wer ihn noch offen hatte, kann seine Eingaben nicht mehr sichern; frag vorher nach.

### Tabellenansicht: Ausführen, CSV, Beziehungen
- **So geht es:** Tabelle wählen, Bedingungen, Sortierung und Kennzahlen setzen, **Ausführen**; **CSV** lädt das Ergebnis; im Eintrag **Beziehungen** zeigt verknüpfte Sätze als Grafik.
- **Wer darf:** Recht *Tabellenansicht* (lesen). Bankdaten nur mit Bankdaten-Recht im Klartext; Kennwort-Hashes und Schlüssel nie.
- **Danach:** Nur Anzeige bzw. Datei. Es ändert sich nichts.

### Tabellenansicht: Werte ändern
- **So geht es:** Eintrag öffnen, **Werte ändern**, **Speichern**.
- **Wer darf:** Recht *Tabellenansicht: Werte ändern*.
- **Danach:** Der Wert steht sofort in der Datenbank, ohne Änderungsbeleg und ohne die Prüfungen der App. Nur für Notfälle; Benutzer, Rollen, Schlüssel und Geheimnisse sind ausgenommen.

### Tabellenansicht: Löschen und Papierkorb
- **So geht es:** Sätze markieren, **Löschen**, Grund eingeben und bestätigen; über **Papierkorb** wiederherstellen oder **Endgültig entfernen**.
- **Wer darf:** Recht *Tabellenansicht: löschen*.
- **Danach:** Gelöschte Sätze liegen 7 Tage im Papierkorb und lassen sich wiederherstellen. Sätze mit abhängigen Einträgen werden nicht gelöscht. Endgültig entfernt ist nicht rückgängig zu machen.

### Jobs: Einplanen, Ausplanen, Plan ändern
- **So geht es:** In der Zeile unter **Aktionen** **Einplanen** bzw. **Ausplanen**; **Plan ändern**, Plan wählen, **Sichern** oder **Auf Standard zurücksetzen**.
- **Wer darf:** Recht *Jobs ein- und ausplanen*.
- **Danach:** Der Job läuft ab sofort nach dem neuen Plan bzw. gar nicht mehr, bis er wieder eingeplant wird.

### Jobs: Jetzt ausführen
- **So geht es:** **Jetzt ausführen** und **Ausführen** bestätigen.
- **Wer darf:** Recht *Jobs von Hand ausführen*; manche Jobs verlangen zusätzlich das Recht ihrer App.
- **Danach:** Der Job läuft sofort mit allen Folgen, z. B. E-Mails oder Buchungen. Der Lauf erscheint unter **Läufe**.

### Jobs: Läufe und Lauf abbrechen
- **So geht es:** **Läufe** in der Zeile oder Reiter **Läufe**, filtern und **Suchen**; Lauf öffnen; bei laufendem Job **Lauf abbrechen** bestätigen.
- **Wer darf:** Ansehen mit *Jobs ansehen*, abbrechen mit *Jobs von Hand ausführen*.
- **Danach:** Das Protokoll zeigt jeden Schritt. Abbrechen hält den Lauf an der nächsten sicheren Stelle an; Erledigtes bleibt bestehen.

## Gut zu wissen

- Ist die Sicherung nicht aktuell, steht ein Hinweis mit der Ursache im Arbeitsvorrat.
- Eine Sperre läuft nach 2 Minuten ohne Lebenszeichen oder 15 Minuten ohne Eingabe von selbst ab.
- Jobs, die E-Mails senden, haben eigene Schalter in den Einstellungen, etwa die Automatik im Mahnwesen.
- Die Statistik ist erst ab dem Tag gefüllt, an dem die Erfassung eingeführt wurde (steht über jedem Abschnitt). Ziffern in Knopftexten werden als **#** gespeichert, damit keine Rechnungs- oder Mitgliedsnummern in der Statistik landen. Alle Daten werden nach 25 Monaten gelöscht.
- Die Statistik sieht nur, wer das Recht **Nutzungsstatistik anzeigen** hat.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Knopf fehlt in „Nutzung je Funktion“. | Er wurde im Zeitraum nicht geklickt, oder es ist ein Link in einer Tabelle (Namen, Zahlen) – die zählen nicht. |
| Ein Job läuft nicht. | Prüfe, ob er eingeplant ist, und sieh dir den letzten Lauf an. |
| Ich komme nicht in einen Datensatz, er ist gesperrt. | Warte zwei Minuten oder heb die Sperre unter Sperren auf, wenn der andere nicht mehr arbeitet. |
