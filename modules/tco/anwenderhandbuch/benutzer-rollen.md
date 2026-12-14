---
titel: Benutzer und Rollen
teil: 7
reihenfolge: 10
apps: /admin/benutzer, /admin/rollen, /admin/rollenmatrix
fuer: Administratoren
stand: 2026-12-13
---
Hier legst du fest, wer sich anmelden darf und was er im Portal sehen und tun darf. Jeder Benutzer hat Rollen, jede Rolle bündelt Berechtigungen.

Du findest die Apps im Menü unter **Administration → Benutzerverwaltung**.

![Rollen mit Berechtigungen und Zahl der Benutzer](bilder/rollen.png)

## Benutzer

- Neue Benutzer entstehen meist von selbst: durch die Übernahme eines Mitgliedsantrags, durch Registrierung oder über **Mitglieder als Benutzer anlegen**.
- Je Benutzer siehst du Anmeldename, E-Mail, Rollen, Status, das zugeordnete Mitglied und ob die Zwei-Faktor-Anmeldung aktiv ist.
- **Einmal-Link senden** schickt einen Link zum Setzen des Kennworts. Kennwörter sieht niemand, auch kein Administrator.
- Sperren statt löschen: Ein gesperrter Benutzer kann sich nicht mehr anmelden, seine Daten bleiben.

## Rollen

| Rolle | Für wen |
| --- | --- |
| Mitglied | Alle Mitglieder: Mein Bereich, Kalender, Vereinshandbuch. |
| Hallennutzer | Externe Hallenbucher: Platz buchen und eigene Daten. |
| Fachrollen | Etwa Kassenwart, Sportwart, Jugendwart, Mannschaftsführer, Helfer, Kassenprüfer. |
| Administrator | Alles, auch die Administration. |

In **Rollen** pflegst du eine Rolle im Dialog: Berechtigungen nach Bereich und App, Voraussetzungen werden mitgesetzt. Eine Rolle lässt sich für einen Zeitraum deaktivieren, etwa für eine Vertretung.

## Rollenmatrix

Die Rollenmatrix zeigt alle Berechtigungen als Zeilen und alle Rollen als Spalten. So vergleichst du Rollen und änderst mehrere auf einmal. Änderungen werden gelb markiert und erst mit **Sichern** geschrieben. Mit der **Verprobung** prüfst du, was ein Benutzer mit seinen Rollen tatsächlich sieht.

## Gut zu wissen

- Rechteänderungen wirken sofort, auch in offenen Sitzungen.
- Es gibt genau einen **Hauptadministrator**. Er kann nicht gelöscht, gesperrt oder herabgestuft werden.
- Mit der Rolle **Weltenwandler** wechseln Tester im Benutzermenü zwischen Testbenutzern, ohne sich neu anzumelden.
- Jede Änderung an Benutzern und Rollen steht in den Änderungsbelegen.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Benutzer sieht eine App nicht. | Prüfe seine Rollen in der Verprobung und ob die App unter Funktionen eingeschaltet ist. |
| Die Einladung kommt nicht an. | Sieh im E-Mail-Protokoll nach und schick einen neuen Einmal-Link. |
