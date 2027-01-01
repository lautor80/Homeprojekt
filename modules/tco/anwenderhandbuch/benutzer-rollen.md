---
titel: Benutzer und Rollen
teil: 7
reihenfolge: 10
apps: /admin/benutzer, /admin/rollen, /admin/rollenmatrix
fuer: Administratoren
stand: 2027-01-01
---
Hier legst du fest, wer sich anmelden darf und was er im Portal sehen und tun darf. Jeder Benutzer hat Rollen, jede Rolle bündelt Berechtigungen.

Du findest die Apps im Menü unter **Administration → Benutzerverwaltung**.

![Rollen mit Berechtigungen und Zahl der Benutzer](bilder/rollen.png)

## Benutzer

![Benutzerliste (erfundene Namen und Anmeldenamen)](bilder/benutzer.png)

Die Liste zeigt **Name**, **Benutzer** (Anmeldename), **E-Mail**, **Rollen**, **Status** (Aktiv, Gesperrt, Hauptadmin), **2FA** und **Letzte Anmeldung**. Dazu kommen **Letzte Buchung**, **Buchungen** und **Gutscheine gekauft**, wenn du die Rechte dafür hast. Darüber: Suche (Name, Benutzer, E-Mail, Rolle), Filter und Varianten.

| Knopf oben | Wirkung |
| --- | --- |
| **Anlegen** | neuer Benutzer von Hand |
| **Aus Mitglied/EP3 anlegen** | Benutzer zu einem Mitglied oder Hallenkunden ohne Benutzer anlegen (Suche nach Name, Nr., E-Mail) |
| **Mitglieder als Benutzer anlegen** | alle aktiven Mitglieder ohne Benutzer auf einmal; Startkennwörter per E-Mail senden, Nicht-Versendbare als Liste herunterladen |
| Einladen (QR-Code) | Dialog **Einladen & Zugangslinks**, siehe unten |
| **Initiale Zuordnung** | Benutzer und Mitglieder bzw. Hallenkunden einander zuordnen |

### Der Benutzer-Dialog

![Der Benutzer-Dialog](bilder/benutzer-dialog.png)

| Feld | Inhalt |
| --- | --- |
| **Benutzername**, **Name**, **E-Mail** | Anmeldedaten |
| **Mitglied** | das zugeordnete Mitglied bzw. der Hallenkunde |
| **Rollen** | eine oder mehrere Rollen |
| **Aktiv** | ausgeschaltet = gesperrt; der Benutzer kann sich nicht mehr anmelden, seine Daten bleiben |
| **Startpasswort (mind. 10 Zeichen)** | nur beim Anlegen; **Startkennwort per E-Mail senden**, wenn der Mailversand eingerichtet ist |

Unter den Feldern steht der Abschnitt **Aktivität**: Buchungen, Gutscheine und Rechnungen der Person (siehe unten **Aktivität ansehen**).

Am Benutzer: **Einmal-Link senden** (Link zum Setzen des Kennworts), **Passwort zurücksetzen** (neues Startpasswort), **Zwei-Faktor zurücksetzen** (mit Rückfrage), **Löschen** bzw. **Endgültig löschen**. Kennwörter sieht niemand, auch kein Administrator.

### Einladen & Zugangslinks

- **Mitglieder ohne Benutzer einladen**: Brief oder E-Mail mit QR-Code zur Registrierung; Filter **nur noch nicht eingeladene**, **nur mit E-Mail-Adresse**, **alle als Brief (statt E-Mail)**; **E-Mail-Text ansehen und anpassen**; **Briefe (PDF) herunterladen**.
- **Zugangslink an Personen aus Liste**: Namen oder E-Mail-Adressen einfügen, **Abgleichen**, dann **Einmal-Link per E-Mail** senden (gültig einige Tage, einmal verwendbar).

Neue Benutzer entstehen sonst meist von selbst: durch die Übernahme eines Mitgliedsantrags oder durch Registrierung. Ausgetretene Mitglieder werden nach dem Austrittsdatum automatisch gesperrt.

## Rollen

![Dialog einer Rolle: Bezeichnung, Deaktivierung für einen Zeitraum, zugeordnete Benutzer und darunter die Berechtigungen (Beispiel mit erfundenen Namen)](bilder/rollen-dialog.png)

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
| **Berechtigungen** | nach Bereich und App; eine Berechtigung ist Objekt + Aktivität, z. B. „Kontakte anzeigen“; Voraussetzungen werden mitgesetzt. Rechte unter **Mein Bereich** (z. B. Meine Gutscheine, Mein Verzehr) brauchen kein Recht der zugehörigen Verwaltungs-App |
| **Benutzer** | wer die Rolle hat; **Entziehen** nimmt sie einem Benutzer weg (braucht „Benutzer anlegen und ändern“) |
| **Deaktivierung** | **Inaktiv von**, **Inaktiv bis (leer = unbefristet)**, **Grund (optional, z. B. „Winterpause“)**; **Zeitraum entfernen** hebt sie auf |

**Sichern** speichert, **Löschen** entfernt die Rolle nach Rückfrage. **Rollenmatrix** springt in die Matrix.

## Rollenmatrix

![Rollenmatrix: Rechte als Zeilen, Rollen als Spalten](bilder/rollenmatrix.png)

Vier Reiter:

| Reiter | Inhalt |
| --- | --- |
| **Matrix** | Berechtigungen als Zeilen, Rollen als Spalten; Suche (Recht, App oder Bereich), Rollenauswahl, **nur vergebene**, **nur Unterschiede**. Änderungen werden gelb markiert und erst mit **Sichern** geschrieben, **Verwerfen** nimmt sie zurück. Die Zahl am Recht nennt, in wie vielen Rollen es steckt |
| **Prüfung** | Befunde, z. B. fehlende Voraussetzungen oder Rechte **Nicht im Katalog** – Stand einschließlich der ungesicherten Änderungen; **Vergleichen** stellt betroffene Rollen nebeneinander. Befunde verhindern das Sichern nicht |
| **Verprobung** | einen oder mehrere Benutzer wählen und sehen, was sie mit ihren Rollen tatsächlich dürfen; optional mit den ungesicherten Änderungen; **Einzelheiten** je Recht |
| **Rollen (Liste)** | die Rollenliste wie oben |

## Funktionen im Einzelnen

Jede Funktion mit Weg, Berechtigung und Folge. **Wer darf** nennt die übliche Rolle; maßgeblich sind die Rechte *Benutzer anzeigen*, *Benutzer anlegen und ändern*, *Rollen anzeigen …* und *Rollen anlegen und ändern …*. Jede Änderung steht in den Änderungsbelegen.

### Benutzer anlegen
- **So geht es:** **Anlegen** → Benutzername, Name, E-Mail, Mitglied, Rollen, Startpasswort, ggf. **Startkennwort per E-Mail senden** → **Sichern**.
- **Wer darf:** Administrator mit *Benutzer anlegen und ändern*.
- **Danach:** Der Benutzer kann sich anmelden und muss beim ersten Mal ein eigenes Kennwort setzen.

### Aus Mitglied/EP3 anlegen
- **So geht es:** **Aus Mitglied/EP3 anlegen** → Person suchen → **Anlegen**.
- **Wer darf:** wie oben.
- **Danach:** Benutzer mit den Daten und der Zuordnung der Person; Rollen kommen über den Rollenabgleich.

### Mitglieder als Benutzer anlegen
- **So geht es:** **Mitglieder als Benutzer anlegen** → **Jetzt anlegen** → ggf. **Liste mit Startkennwörtern herunterladen**.
- **Wer darf:** wie oben.
- **Danach:** Alle aktiven Mitglieder ohne Benutzer haben einen; wer eine E-Mail-Adresse hat, bekommt das Startkennwort per E-Mail, die anderen stehen in der Liste.

### Einladen & Zugangslinks
- **So geht es:** Symbol QR-Code → Mitglieder ohne Benutzer einladen (E-Mail oder **Briefe (PDF) herunterladen**) oder Namen/E-Mails einfügen → **Abgleichen** → **Einmal-Link per E-Mail**.
- **Wer darf:** wie oben.
- **Danach:** Eingeladene registrieren sich per QR-Code; ein Einmal-Link ist einige Tage gültig und nur einmal verwendbar. Versand steht im E-Mail-Protokoll.

### Initiale Zuordnung
- **So geht es:** **Initiale Zuordnung** → je Benutzer Mitglied bzw. EP3-Kunde wählen; Symbol **Zuordnung entfernen** hebt sie auf.
- **Wer darf:** wie oben.
- **Danach:** Der Benutzer sieht in **Meine Daten**, **Platz buchen** usw. die Daten dieser Person.

### Rollen prüfen (Rollenabgleich)
- **So geht es:** Benutzerliste → **Rollen prüfen** → Änderungen ansehen → **Jetzt anpassen**.
- **Wer darf:** wie oben.
- **Danach:** Mitglieder bekommen „Mitglied“ und „Hallennutzer“, Nichtmitglieder verlieren „Mitglied“; Mannschaftsführer laut Gruppenrolle bekommen „Mannschaftsführer“. Andere Rollen bleiben. Läuft auch automatisch etwa alle 6 Stunden.

### Rollen an Vorstandsämter und Gruppen knüpfen
- **So geht es:** Benutzerliste → **Rollen prüfen** → **Ämter und Gruppen** → je Amt bzw. Gruppe die Rollen wählen → **Vorschau** → **Sichern**.
- **Wer darf:** wer Benutzer pflegen darf. Vorher muss die Gruppe („Vorstand“ bzw. die eigene Gruppe) geschützt sein (Mitgliedergruppen → Gruppe **Ändern** → **Zuordnung nur durch Berechtigungsgruppen**).
- **Danach:** Änderst du in der Gruppe „Vorstand“ ein Amt, ändern sich die Rollen sofort mit. Wer ausscheidet, behält nur **Mitglied** und **Hallennutzer** und Rollen, die keinem Amt zugeordnet sind. Administratorrechte vergibst und entziehst du von Hand. Für alles Weitere gibt es die Checkliste **Vorstandswechsel**.
- **Mehrere Ämter:** Hat jemand zwei Ämter, z. B. Vizepräsident und Sportwart, wählst du sie in den Mitgliedergruppen über das **Plus** neben der Rolle. Die Rollen beider Ämter gelten zusammen.
- **Alle Vorstandsmitglieder:** Unter **Ganze Gruppen** gibst du der Gruppe „Vorstand“ Rollen, die jeder im Vorstand bekommt, auch ohne Amt.
- **Kassenprüfer und andere Gruppen außerhalb des Vorstands:** Unter **Ganze Gruppen** gibst du einer geschützten Mitgliedergruppe eigene Rollen. Wer in der Gruppe steht, bekommt sie zusätzlich zu **Mitglied** und **Hallennutzer**, aber keine Vorstandsrechte; wer ausgetragen wird, verliert sie sofort. Die Gruppe **Kassenprüfer** pflegst du unter Mitgliedergruppen; eine Rolle in der Gruppe brauchst du dort nicht zu wählen.

### Benutzer ändern / sperren
- **So geht es:** Benutzer öffnen → Felder, Rollen, **Aktiv** → **Sichern**.
- **Wer darf:** wie oben; den Hauptadministrator kann niemand sperren oder herabstufen.
- **Danach:** Rechte wirken sofort, auch in offenen Sitzungen. Gesperrt kann er sich nicht mehr anmelden, die Daten bleiben.

### Aktivität ansehen
- **So geht es:** Benutzer öffnen → Abschnitt **Aktivität**. Für alle auf einmal: in der Liste nach **Letzte Buchung**, **Buchungen** oder **Gutscheine gekauft** sortieren oder den Filter **Nie gebucht** bzw. **Gutschein** wählen.
- **Wer darf:** *Benutzer anzeigen* und dazu das Recht der App, aus der die Angabe kommt: Halle mit *Rechnungen verwalten* oder *Platzverwaltung*, Freiplätze mit *Platzverwaltung*, Gutscheine und Guthaben mit *Gutscheine*, Rechnungen mit *Rechnungen verwalten*. Ohne Recht fehlen Zeile und Spalte.
- **Danach:** nur Anzeige. Ein Datum öffnet die Belegung an diesem Tag, **Gutscheine** und **Rechnungen** öffnen die App mit dieser Person.
- **Was zählt:** Ein Abo zählt als eine Buchung, stornierte Buchungen stehen getrennt. „ab 05.01.2027“ heißt: gebucht, aber noch nicht gespielt. Gutscheine zählen beim Käufer nur, wenn er sie selbst im Portal gekauft oder bestellt hat. Gutscheine, die der Verein ausstellt, kennen kein Käufer-Konto.

### Passwort zurücksetzen / Einmal-Link senden
- **So geht es:** Benutzer öffnen → **Passwort zurücksetzen** → neues Startpasswort (mind. 10 Zeichen) → **Zurücksetzen**, oder **Einmal-Link senden**.
- **Wer darf:** wie oben; Link nur mit hinterlegter E-Mail.
- **Danach:** Der Benutzer meldet sich mit dem Startpasswort an bzw. setzt über den Link ein eigenes Kennwort.

### Zwei-Faktor zurücksetzen
- **So geht es:** Benutzer öffnen → **Zwei-Faktor zurücksetzen** → **Zurücksetzen**.
- **Wer darf:** wie oben.
- **Danach:** Die Zwei-Faktor-Anmeldung ist aus; der Benutzer richtet sie bei Bedarf neu ein.

### Benutzer löschen
- **So geht es:** Benutzer öffnen → **Löschen** → **Endgültig löschen**.
- **Wer darf:** wie oben; nur, solange über den Benutzer noch nichts gebucht wurde (sonst sperren).
- **Danach:** Benutzer, Rollen und Sitzungen sind gelöscht, die Zuordnung zur Person ist gelöst. Die Änderungshistorie bleibt.

### Rolle anlegen / ändern
- **So geht es:** **Rollen** → **Anlegen** oder Rolle anklicken → Stammdaten, Berechtigungen, ggf. Deaktivierung → **Sichern**.
- **Wer darf:** Administrator mit *Rollen anlegen und ändern*.
- **Danach:** Alle Benutzer mit der Rolle haben sofort die neuen Rechte; Voraussetzungen werden mitgesetzt. Im Deaktivierungszeitraum wirkt die Rolle nicht; **Zeitraum entfernen** hebt das auf. Systemrollen ändert nur das Portal.

### Rolle einem Benutzer entziehen
- **So geht es:** Rolle öffnen → Bereich **Benutzer** → **Entziehen** → bestätigen.
- **Wer darf:** mit *Rollen anlegen und ändern* und *Benutzer anlegen und ändern*.
- **Danach:** Der Benutzer verliert die Rechte der Rolle sofort.

### Rolle löschen
- **So geht es:** Rolle öffnen oder Symbol **Rolle löschen** → **Löschen**.
- **Wer darf:** mit *Rollen anlegen und ändern*.
- **Danach:** Die Rolle wird allen Benutzern entzogen; sie verlieren deren Berechtigungen.

### Rollenmatrix bearbeiten

![Reiter Prüfung mit Befunden](bilder/rollenmatrix-pruefung.png)
- **So geht es:** **Rollenmatrix** → Häkchen setzen → Reiter **Prüfung** ansehen → **Sichern** (oder **Verwerfen**).
- **Wer darf:** ansehen mit *Rollen anzeigen*, sichern mit *Rollen anlegen und ändern*.
- **Danach:** Alle geänderten Rollen werden zusammen geschrieben. Fehler in der Prüfung verhindern das Sichern.

### Verprobung
- **So geht es:** Reiter **Verprobung** → Benutzer wählen (**Auswahl leeren** setzt zurück) → **Einzelheiten** je Recht; Symbol Matrix zeigt deren Rollen nebeneinander.
- **Wer darf:** mit *Rollen anzeigen* und *Benutzer anzeigen*.
- **Danach:** nur Anzeige, auch mit den ungesicherten Änderungen.

## Gut zu wissen

- Rechteänderungen wirken sofort, auch in offenen Sitzungen.
- Es gibt genau einen **Hauptadministrator**. Er kann nicht gelöscht, gesperrt oder herabgestuft werden.
- Mit der Rolle **Weltenwandler** wechseln Tester im Benutzermenü zwischen Testbenutzern, ohne sich neu anzumelden.
- Jede Änderung an Benutzern und Rollen steht in den Änderungsbelegen.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Benutzer sieht eine App nicht. | Prüfe seine Rollen in der Verprobung und ob die App unter Funktionen eingeschaltet ist. |
| Ein Benutzer steht auf „noch nie“, hat aber früher gebucht. | Ältere Buchungen hängen am Namen. Ordne dem Benutzer das Mitglied bzw. den EP3-Kunden zu. |
| Die Einladung kommt nicht an. | Sieh im E-Mail-Protokoll nach und schick einen neuen Einmal-Link. |
