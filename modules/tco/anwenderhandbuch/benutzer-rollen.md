---
titel: Benutzer und Rollen
teil: 7
reihenfolge: 10
apps: /admin/benutzer, /admin/rollen, /admin/rollenmatrix
fuer: Administratoren
stand: 2026-12-14
---
Hier legst du fest, wer sich anmelden darf und was er im Portal sehen und tun darf. Jeder Benutzer hat Rollen, jede Rolle bündelt Berechtigungen.

Du findest die Apps im Menü unter **Administration → Benutzerverwaltung**.

![Rollen mit Berechtigungen und Zahl der Benutzer](bilder/rollen.png)

## Benutzer

Die Liste zeigt **Name**, **Benutzer** (Anmeldename), **E-Mail**, **Rollen**, **Status** (Aktiv, Gesperrt, Hauptadmin), **2FA** und **Letzte Anmeldung**. Darüber: Suche (Name, Benutzer, E-Mail, Rolle) und Varianten.

| Knopf oben | Wirkung |
| --- | --- |
| **Anlegen** | neuer Benutzer von Hand |
| **Aus Mitglied/EP3 anlegen** | Benutzer zu einem Mitglied oder Hallenkunden ohne Benutzer anlegen (Suche nach Name, Nr., E-Mail) |
| **Mitglieder als Benutzer anlegen** | alle aktiven Mitglieder ohne Benutzer auf einmal; Startkennwörter per E-Mail senden, Nicht-Versendbare als Liste herunterladen |
| Einladen (QR-Code) | Dialog **Einladen & Zugangslinks**, siehe unten |
| **Initiale Zuordnung** | Benutzer und Mitglieder bzw. Hallenkunden einander zuordnen |

### Der Benutzer-Dialog

| Feld | Inhalt |
| --- | --- |
| **Benutzername**, **Name**, **E-Mail** | Anmeldedaten |
| **Mitglied** | das zugeordnete Mitglied bzw. der Hallenkunde |
| **Rollen** | eine oder mehrere Rollen |
| **Aktiv** | ausgeschaltet = gesperrt; der Benutzer kann sich nicht mehr anmelden, seine Daten bleiben |
| **Startpasswort (mind. 10 Zeichen)** | nur beim Anlegen; **Startkennwort per E-Mail senden**, wenn der Mailversand eingerichtet ist |

Am Benutzer: **Einmal-Link senden** (Link zum Setzen des Kennworts), **Passwort zurücksetzen** (neues Startpasswort), **Zwei-Faktor zurücksetzen** (mit Rückfrage), **Löschen** bzw. **Endgültig löschen**. Kennwörter sieht niemand, auch kein Administrator.

### Einladen & Zugangslinks

- **Mitglieder ohne Benutzer einladen**: Brief oder E-Mail mit QR-Code zur Registrierung; Filter **nur noch nicht eingeladene**, **nur mit E-Mail-Adresse**, **alle als Brief (statt E-Mail)**; **E-Mail-Text ansehen und anpassen**; **Briefe (PDF) herunterladen**.
- **Zugangslink an Personen aus Liste**: Namen oder E-Mail-Adressen einfügen, **Abgleichen**, dann **Einmal-Link per E-Mail** senden (gültig einige Tage, einmal verwendbar).

Neue Benutzer entstehen sonst meist von selbst: durch die Übernahme eines Mitgliedsantrags oder durch Registrierung. Ausgetretene Mitglieder werden nach dem Austrittsdatum automatisch gesperrt.

## Rollen

| Rolle | Für wen |
| --- | --- |
| Mitglied | Alle Mitglieder: Mein Bereich, Kalender, Vereinshandbuch. |
| Hallennutzer | Externe Hallenbucher: Platz buchen und eigene Daten. |
| Fachrollen | Etwa Kassenwart, Sportwart, Jugendwart, Mannschaftsführer, Helfer, Kassenprüfer. |
| Administrator | Alles, auch die Administration. |

Die Liste zeigt **Rolle**, **Bezeichnung**, **Beschreibung**, **Berechtigungen** und **Benutzer**; **System** kennzeichnet Rollen, die das Portal automatisch vergibt. **Anlegen** bzw. Klick auf eine Rolle öffnet sie:

| Bereich | Inhalt |
| --- | --- |
| **Rollen-ID (GROSS, z. B. KASSENWART)**, **Bezeichnung**, **Beschreibung** | Stammdaten |
| **Berechtigungen** | nach Bereich und App; eine Berechtigung ist Objekt + Aktivität, z. B. „Kontakte anzeigen“; Voraussetzungen werden mitgesetzt |
| **Benutzer** | wer die Rolle hat; **Entziehen** nimmt sie einem Benutzer weg (braucht „Benutzer anlegen und ändern“) |
| **Deaktivierung** | **Inaktiv von**, **Inaktiv bis (leer = unbefristet)**, **Grund (optional, z. B. „Winterpause“)**; **Zeitraum entfernen** hebt sie auf |

**Sichern** speichert, **Löschen** entfernt die Rolle nach Rückfrage. **Rollenmatrix** springt in die Matrix.

## Rollenmatrix

Vier Reiter:

| Reiter | Inhalt |
| --- | --- |
| **Matrix** | Berechtigungen als Zeilen, Rollen als Spalten; Suche (Recht, App oder Bereich), Rollenauswahl, **nur vergebene**, **nur Unterschiede**. Änderungen werden gelb markiert und erst mit **Sichern** geschrieben, **Verwerfen** nimmt sie zurück. Die Zahl am Recht nennt, in wie vielen Rollen es steckt |
| **Prüfung** | Befunde, z. B. fehlende Voraussetzungen oder Rechte **Nicht im Katalog** – Stand einschließlich der ungesicherten Änderungen; **Vergleichen** stellt betroffene Rollen nebeneinander. Befunde verhindern das Sichern nicht |
| **Verprobung** | einen oder mehrere Benutzer wählen und sehen, was sie mit ihren Rollen tatsächlich dürfen; optional mit den ungesicherten Änderungen; **Einzelheiten** je Recht |
| **Rollen (Liste)** | die Rollenliste wie oben |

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
