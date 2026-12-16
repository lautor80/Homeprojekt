---
titel: Turniere
teil: 4
reihenfolge: 120
apps: /tco/turniere
fuer: Sportwart, Turnierleitung
stand: 2026-12-15
---
Hier richtest du Vereinsturniere aus: Anmeldung online, Auslosung, Spielplan, Ergebnisse und eine Live-Ansicht für den Bildschirm im Clubhaus. Drei Modi stehen zur Wahl: **KO-Turnier** (Tableau), **Gruppenliga** über mehrere Monate und **Doppel-/Mixed-Spaßturnier** mit wechselnden Partnern je Runde.

Du findest die App im Menü unter **Sport → Turniere**.

![Turniere: Liste mit Modus, Status, Gemeldeten, Warteliste und Meldeschluss (Testdaten)](bilder/turniere.png)

## Die Übersicht

Alle Turniere mit **Turnier**, **Modus**, **Status** (Entwurf, Anmeldung offen, läuft, beendet), **Gemeldet**, **Warteliste** und **Meldeschluss**. **Neues Turnier** legt eines an, ein Klick öffnet es.

![Dialog „Neues Turnier“ mit Name, Kennung, Modus, Meldeschluss, Höchstzahl und Beschreibung (Testdaten)](bilder/turniere-neu.png)

**Neues Turnier**: Name, Kennung für die Links, **Modus**, Meldeschluss, Höchstzahl der Teilnehmenden und Beschreibung.

## Ein Turnier im Detail

Kopf: Modus, gemeldet/Höchstzahl, Warteliste. Knöpfe:

![Ein KO-Turnier im Detail: Knöpfe im Kopf, öffentliche Links und Reiter Teilnehmende (erfundene Namen, Testdaten)](bilder/turniere-detail.png)

| Knopf | Wirkung |
| --- | --- |
| **Anmeldung öffnen** | Entwurf → Anmeldung offen; der Anmeldelink funktioniert |
| **Turnier starten** | Anmeldung → läuft |
| **Turnier beenden** / **Wieder öffnen** | läuft ↔ beendet |
| **Bearbeiten**, **Löschen** | Stammdaten ändern bzw. Turnier löschen |
| **Zur Übersicht** | zurück |

**Öffentliche Links** mit Kopiersymbol: **Anmeldung** (zum Teilen), **Live** (Spiele und Ergebnisse) und **Beamer** (Vollbild für den Bildschirm).

### Reiter Teilnehmende

| Spalte | Inhalt |
| --- | --- |
| **Name** | mit Nummer und Bemerkung (Mauszeiger) |
| **Jahrgang**, **LK**, **Rang**, **Setzplatz** | Stärke |
| **Status** | gemeldet, Warteliste, abgemeldet |
| **Mitglied** | Mitglied oder Gast |
| **E-Mail** | anklickbar |
| **Aktionen** | **Bearbeiten**, **Persönlichen Link senden**, **Nachrücken** bzw. **Auf die Warteliste**, **Abmelden** bzw. **Wieder anmelden**, **Löschen** |

Knöpfe darüber: **Hinzufügen** (Gast von Hand), **Aus Mitgliedern** (Name suchen), **Stärke-Reihenfolge** (Reihenfolge per Pfeilen festlegen, **Nach LK vorsortieren**, **Speichern**); **Abgemeldete zeigen**.

**Persönlicher Link**: Erzeugt einen neuen Link (der alte gilt nicht mehr), optional per E-Mail gesendet. Darüber sieht die Person ihre Spiele, trägt Ergebnisse ein oder meldet sich ab.

### Reiter Tableau (KO-Turnier)

- **Einstellungen** (Feldgröße, Setzungen) mit **Speichern**.
- **Setzliste (Vorschau)** bzw. **Teilnehmende nach Stärke**: **Auslosen** erzeugt das Tableau; **Neu auslosen** geht, solange es keine Ergebnisse gibt.
- **Tableau**: ein Klick auf ein Spiel zeigt das Ergebnis mit **Ändern** und **Zurücksetzen**.

### Reiter Gruppen und Monate (Gruppenliga)

- **Einstellungen**: **Gruppengröße**, **Setzung**, **Startmonat (JJJJ-MM)**, **Anzahl Monate**.
- **Nächster Monat**: Vorschau der Gruppen und **Monat starten**.
- Laufender Monat: Spiele je Gruppe, **Person verschieben** (in eine andere Gruppe), **Monat abschließen** bzw. **Wieder öffnen**. Auf- und Abstieg rechnet das Portal.
- **Gesamtwertung**: nach Siegquote, dann Siege, Satz- und Spieldifferenz.

Wer ein Spiel nicht austragen konnte, meldet über seinen Link **Ich habe mich um einen Termin bemüht**; das zählt bei der Wertung.

### Reiter Runden (Spaßturnier)

- **Einstellungen**: Runden, Plätze, Wertung.
- **Pause in der nächsten Runde**: Wünsche vor dem Auslosen setzen.
- **Erste Runde auslosen** bzw. **Nächste Runde auslosen**, **Neu losen**; je Paarung **Ergebnis eintragen**.
- **QR-Code für die Plätze**: zum Aushängen; darüber tragen die Spieler das Ergebnis am Platz ein.
- **Rangliste**.

### Reiter Live

Die **Live-Ansicht** wie öffentlich, mit **Aktualisieren** und **Öffentlich öffnen**.

### Ergebnis eintragen

**Wertung** (gespielt, Aufgabe, kampflos (w.o.), nicht gespielt), Sätze eingeben und **Speichern**. Bei kampflos: **Wer gewinnt?** wählen. Gezählt wird im Einzel mit 2 Gewinnsätzen und Match-Tiebreak bis 10 im dritten Satz.

```ablauf
Turnierleitung: Turnier anlegen
Spieler: Online anmelden
Turnierleitung: Auslosen
Spieler: Ergebnisse eintragen
```

## Funktionen im Einzelnen

Zwei Rechte steuern die App (Administration → Rollen): **Turniere ansehen** und **Turniere anlegen und leiten** (Teilnehmende, Setzung, Auslosung, Gruppen, Runden, Ergebnisse, persönliche Links). Üblich: Sportwart und Turnierleitung. Spielerinnen und Spieler brauchen kein Recht, sie arbeiten über ihren persönlichen Link.

![Reiter Tableau: Hauptfeld mit Setzplätzen und ersten Ergebnissen, darunter die Nebenrunde (erfundene Namen, Testdaten)](bilder/turniere-tableau.png)

### Neues Turnier, Bearbeiten
- **So geht es:** **Neues Turnier** bzw. im Turnier **Bearbeiten**, Felder ausfüllen, **Sichern**.
- **Wer darf:** Recht *Turniere anlegen und leiten*.
- **Danach:** Das Turnier steht als Entwurf in der Übersicht; die öffentlichen Seiten sind noch nicht erreichbar. Die Kennung muss eindeutig sein; den Modus kann man nicht mehr ändern, sobald es Spiele gibt.

### Anmeldung öffnen, Turnier starten, Turnier beenden, Wieder öffnen
- **So geht es:** Den jeweiligen Knopf im Kopf des Turniers.
- **Wer darf:** Recht *Turniere anlegen und leiten*.
- **Danach:** Anmeldung öffnen schaltet Anmelde-, Live- und Beamer-Link frei. Starten schließt die Anmeldung. Beenden sperrt alle Ergebnisse; **Wieder öffnen** hebt das auf.

### Löschen (Turnier)
- **So geht es:** **Löschen**, **Turnier löschen** bestätigen.
- **Wer darf:** Recht *Turniere anlegen und leiten*.
- **Danach:** Das Turnier ist mit allen Teilnehmenden weg. Gibt es schon Ergebnisse, lehnt das Portal ab; dann **Turnier beenden**.

### Hinzufügen und Aus Mitgliedern
- **So geht es:** Reiter **Teilnehmende**, **Hinzufügen** (Gast) oder **Aus Mitgliedern** (Name suchen), **Sichern**.
- **Wer darf:** Recht *Turniere anlegen und leiten*.
- **Danach:** Die Person steht als gemeldet bzw. bei vollem Feld auf der Warteliste. Eine E-Mail geht erst mit **Persönlichen Link senden** hinaus.

### Bearbeiten, Löschen (Teilnehmende)
- **So geht es:** In der Zeile **Bearbeiten** bzw. **Löschen** und **Teilnehmende/n löschen** bestätigen.
- **Wer darf:** Recht *Turniere anlegen und leiten*.
- **Danach:** Daten geändert bzw. Person entfernt. Wer schon ausgelost ist, lässt sich nicht löschen, nur abmelden.

### Abmelden, Wieder anmelden, Nachrücken, Auf die Warteliste
- **So geht es:** Die Symbole in der Zeile.
- **Wer darf:** Recht *Turniere anlegen und leiten*. Spieler können sich vor der Auslosung über ihren Link selbst abmelden (**Vom Turnier abmelden**).
- **Danach:** Der Status ändert sich. Meldet sich jemand ab, nennt das Portal den Nächsten auf der Warteliste; nachrücken musst du ihn selbst. Eine E-Mail geht dabei nicht hinaus.

### Persönlichen Link senden
- **So geht es:** Papierflieger in der Zeile, optional per E-Mail, **Kopieren** oder senden.
- **Wer darf:** Recht *Turniere anlegen und leiten*.
- **Danach:** Ein neuer Link entsteht, der alte gilt nicht mehr. Mit E-Mail bekommt die Person ihn zugeschickt.

### Stärke-Reihenfolge
- **So geht es:** **Stärke-Reihenfolge**, mit Pfeilen ordnen oder **Nach LK vorsortieren**, **Speichern**.
- **Wer darf:** Recht *Turniere anlegen und leiten*.
- **Danach:** Setzung und Auslosung richten sich nach dieser Reihenfolge.

### Auslosen, Neu auslosen, Auslosung aufheben (KO)
- **So geht es:** Reiter **Tableau**: Einstellungen **Speichern**, dann **Auslosen**; **Neu auslosen** bzw. **Auslosung aufheben** und bestätigen.
- **Wer darf:** Recht *Turniere anlegen und leiten*.
- **Danach:** Das Tableau entsteht (mindestens 2 Gemeldete) bzw. wird neu gelost oder entfernt. Beides geht nur, solange es keine Ergebnisse gibt.

### Monat starten, Person verschieben, Monat abschließen, Wieder öffnen (Gruppenliga)
- **So geht es:** Reiter **Gruppen und Monate**: **Monat starten**; im laufenden Monat **Person verschieben** (Gruppe wählen, **Verschieben**), **Monat abschließen**; **Wieder öffnen**.
- **Wer darf:** Recht *Turniere anlegen und leiten*.
- **Danach:** Starten teilt die Gruppen ein und legt die Spiele an. Verschieben geht nur, solange die betroffenen Gruppen keine Ergebnisse haben. Abschließen wertet Auf- und Abstieg; wieder öffnen geht nur ohne Folgemonat.

### Runde auslosen, Neu losen, Pause (Spaßturnier)
- **So geht es:** Reiter **Runden**: Pausenwünsche setzen, **Erste Runde auslosen** bzw. **Nächste Runde auslosen**; **Neu losen** und bestätigen.
- **Wer darf:** Recht *Turniere anlegen und leiten*.
- **Danach:** Die Paarungen der Runde stehen fest (mindestens 4 Personen). Eine neue Runde geht erst, wenn die vorige abgeschlossen ist.

### QR-Code für die Plätze, Neuen QR-Code erzeugen
- **So geht es:** Reiter **Runden**, **QR-Code für die Plätze** drucken; bei Bedarf **Neuen QR-Code erzeugen** und bestätigen.
- **Wer darf:** Recht *Turniere anlegen und leiten*.
- **Danach:** Über den QR-Code tragen Spieler am Platz Ergebnisse ein. Ein neuer Code macht den alten ungültig.

### Ergebnis eintragen, Ändern, Zurücksetzen
- **So geht es:** Spiel anklicken, Wertung und Sätze eingeben, **Speichern**; bei einem Ergebnis **Ändern** oder **Zurücksetzen**.
- **Wer darf:** Recht *Turniere anlegen und leiten*. Spieler tragen über ihren Link gespielte oder aufgegebene Spiele ein; kampflose wertet nur die Turnierleitung, Korrekturen fremder Einträge auch.
- **Danach:** Tabellen, Tableau und Live-Seite rechnen sofort neu. Hat das Folgespiel im KO schon ein Ergebnis, muss es zuerst zurückgesetzt werden. Bei beendetem Turnier geht nichts mehr.

### Live: Aktualisieren und Öffentlich öffnen
- **So geht es:** Reiter **Live**, **Aktualisieren** bzw. **Öffentlich öffnen**.
- **Wer darf:** Recht *Turniere ansehen*.
- **Danach:** Die Live-Ansicht lädt neu bzw. öffnet die öffentliche Seite. Es ändert sich nichts.

## Gut zu wissen

- Ist das Feld voll, kommen weitere auf die Warteliste und rücken bei Abmeldungen nach.
- Die **Live-Ansicht** aktualisiert sich alle 15 Sekunden. Namen erscheinen dort nur als „Vorname N.“.
- An- und Abmeldungen stehen im Arbeitsvorrat.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Spieler hat seinen Link verloren. | **Persönlichen Link senden** erzeugt einen neuen. Sonst trägst du das Ergebnis selbst ein. |
| **Auslosen** ist grau. | Es gibt schon Ergebnisse oder weniger als zwei Teilnehmende. |
| Der QR-Code führt ins Leere. | Die Portal-Adresse ist in den Einstellungen nicht eingetragen. |
