---
titel: Protokolle und System
teil: 7
reihenfolge: 30
apps: /admin/aenderungsbelege, /admin/mailprotokoll, /admin/statistik, /admin/sicherung, /admin/sperren, /admin/tabellen, /admin/jobs
fuer: Administratoren
stand: 2026-12-13
---
Diese Apps zeigen, was im Portal passiert: wer was geändert hat, welche E-Mails hinausgingen, welche Hintergrundläufe laufen und ob die Sicherung funktioniert.

Du findest sie im Menü unter **Administration → Protokolle** und **Administration → System**.

![Jobs: Hintergrundläufe mit Plan, nächstem und letztem Lauf](bilder/jobs.png)

## Protokolle

| App | Wofür |
| --- | --- |
| Änderungsbelege | Jede Änderung an Daten mit altem und neuem Wert, Benutzer, Zeitpunkt und Grund. Lückenlos und unveränderlich. Du siehst nur Belege der Anwendungen, für die du Rechte hast. |
| E-Mail-Protokoll | Alle E-Mails des Portals mit Empfänger, Betreff und Stand. Unzustellbar-Meldungen und Antworten stehen an der E-Mail. **Erneut senden** schickt sie noch einmal. Der Inhalt wird nicht angezeigt. |
| Statistik | Anmeldungen je Benutzer und Monat und Aufrufe je App. So siehst du, welche Apps genutzt werden. |

## System

| App | Wofür |
| --- | --- |
| Sicherung | Daten und Einstellungen sichern und zurücksichern, die nächtlichen Datenbanksicherungen ansehen und den Export in die Nextcloud überwachen. |
| Sperren | Wer gerade welchen Datensatz bearbeitet. Eine hängende Sperre hebst du hier auf. |
| Tabellenansicht | Alle Tabellen der Datenbank zum Ansehen, geordnet wie die Rollenpflege. Löschen nur mit eigenem Recht und Papierkorb. |
| Jobs | Alle Hintergrundläufe, etwa Mahnwesen, Sammelversand, Erinnerungen und Sicherung. Je Job Plan, letzter Lauf und **Jetzt ausführen**. |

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

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Job läuft nicht. | Prüfe, ob er eingeplant ist, und sieh dir den letzten Lauf an. |
| Ich komme nicht in einen Datensatz, er ist gesperrt. | Warte zwei Minuten oder heb die Sperre unter Sperren auf, wenn der andere nicht mehr arbeitet. |
