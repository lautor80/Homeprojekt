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

| App | Wofür |
| --- | --- |
| Änderungsbelege | Jede Änderung an Daten mit altem und neuem Wert, Benutzer, Zeitpunkt und Grund. Lückenlos und unveränderlich. Du siehst nur Belege der Anwendungen, für die du Rechte hast. |
| E-Mail-Protokoll | Alle E-Mails des Portals mit Empfänger, Betreff und Stand. Unzustellbar-Meldungen und Antworten stehen an der E-Mail. **Erneut senden** schickt sie noch einmal. Der Inhalt wird nicht angezeigt. |
| Statistik | Anmeldungen je Benutzer und Monat, Aufrufe je App und die Nutzung jeder einzelnen Funktion mit den Personen, die sie genutzt haben. So siehst du, welche Apps und Knöpfe gebraucht werden und welche nicht. |

## System

| App | Wofür |
| --- | --- |
| Sicherung | Daten und Einstellungen sichern und zurücksichern, die nächtlichen Datenbanksicherungen ansehen und den Export in die Nextcloud überwachen. |
| Sperren | Wer gerade welchen Datensatz bearbeitet. Eine hängende Sperre hebst du hier auf. |
| Tabellenansicht | Alle Tabellen der Datenbank zum Ansehen, geordnet wie die Rollenpflege. Löschen nur mit eigenem Recht und Papierkorb. |
| Jobs | Alle Hintergrundläufe, etwa Mahnwesen, Sammelversand, Erinnerungen und Sicherung. Je Job Plan, letzter Lauf und **Jetzt ausführen**. |

## Änderungsbelege im Einzelnen

Filter: **Anwendung**, **Objekt**, **Schlüssel**, **Benutzer**, **Von**, **Bis**, dann **Suchen** (höchstens 500 Belege je Suche). Je Beleg: Zeitpunkt, Benutzer, Objekt, Feld, alter und neuer Wert und Grund.

## E-Mail-Protokoll im Einzelnen

Filter: **Suche (Name, Adresse, Vorgang, Betreff)**, **Anwendung / Vorgang**, **Status**, **Von**/**Bis**, **Sammeln nach**; **Suchen**, **Zurücksetzen**, **Aktualisieren**.

Spalten: **Zeit**, **Anwendung**, **Vorgang**, **Empfänger**, **Person**, **Betreff**, **Absender**, **Ausgelöst von**, **Status**, **Rückmeldung** (Unzustellbar-Meldung oder Antwort) und **Fehler / Hinweis**. Ein Klick öffnet die Einzelheiten mit **Alle E-Mails an diese Adresse**, **Alle E-Mails zum Vorgang** und **Erneut senden** (mit Rückfrage).

## Statistik im Einzelnen

Oben wählst du den Zeitraum (**letzte 3, 6, 12 oder 24 Monate**) und ob **Administratoren ausblenden** gilt. Darunter stehen vier Abschnitte:

| Abschnitt | Inhalt |
| --- | --- |
| Anmeldungen je Benutzer und Monat | Wie oft sich jemand angemeldet hat. **Funktionen → anzeigen** listet, welche Knöpfe, Menüeinträge und Reiter diese Person in welcher App genutzt hat. |
| Aufrufe je App | Wie oft eine App geöffnet wurde und von wie vielen Benutzern. |
| Nutzung je Funktion | Jeder Knopf, Menüeintrag, Reiter und Umschalter je App, benannt mit dem Text, den du in der App siehst, zum Beispiel **Hallenabrechnung → Als Einzelabrechnung**. Spalten **App**, **Funktion**, **Art**, **Aufrufe**, **Benutzer** und je Monat. |
| Nutzung je Recht | Gröbere Sicht über die Rechte der Rollenpflege, mit **davon Ändern**. **Ungenutzte Funktionen zeigen** blendet auch Rechte ein, die im Zeitraum niemand genutzt hat. |

Ein Klick auf eine Zahl zeigt, wer die Funktion wie oft und zuletzt wann genutzt hat.

## Sicherung im Einzelnen

| Bereich | Inhalt |
| --- | --- |
| Sicherung erstellen | **Bereiche** wählen, **Format**, **Passwort (optional, verschlüsselt die Datei)**, **Notiz (optional)**, **Sicherung erstellen und herunterladen** |
| Zurücksichern | **Sicherung hochladen**, **Passwort der Sicherung**, **Bereiche zurücksichern**, zur Bestätigung **WIEDERHERSTELLEN** eingeben, **Jetzt zurücksichern**. Werden Benutzer ersetzt, meldest du dich mit den Zugangsdaten aus der Sicherung neu an |
| Nächtliche Sicherungen | Liste mit **Erstellt**, **Art**, **Format**, **Größe**, **Inhalt**, **Von**; **Herunterladen**, Löschen |
| Export in die Nextcloud | **Zielordner** (z. B. /Vorstand/Portal-Sicherungen), **Uhrzeit**, **Aufbewahrung (Tage, 0 = nie löschen)**, **Format**, **Datei-Passwort**; **Verbindung testen**, **Jetzt exportieren**, **Speichern**. Den **Zugang zur Nextcloud** änderst du unter Schnittstellen |

ZIP/XML ist unverschlüsselt – der Zielordner darf nur dem Vorstand zugänglich sein.

## Jobs im Einzelnen

Die Liste zeigt **Job**, **Bereich**, **Plan**, **Eingeplant**, **Läuft**, **Letzter Lauf**, **Ergebnis**, **Nächster Lauf** und **Aktionen**. Suche (Job, Beschreibung, Bereich).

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
