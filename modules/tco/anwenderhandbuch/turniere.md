---
titel: Turniere
teil: 4
reihenfolge: 120
apps: /tco/turniere, /tco/meine-turniere
fuer: Sportwart, Turnierleitung, Spielerinnen und Spieler
stand: 2026-12-16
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

Ergebnisse, die Spieler eingetragen haben, tragen bis zur Bestätigung im Tableau bzw. in der Gruppe den Zusatz **vorläufig**; hat die Gegenseite widersprochen, **Widerspruch**. Der Widerspruch steht außerdem im Arbeitsvorrat (Bereich Sport). Ein Klick auf das Spiel zeigt die Begründung: **So bestätigen** übernimmt das Ergebnis, wie es ist; sonst **Ändern** und das richtige Ergebnis speichern. Beides schließt den Hinweis im Arbeitsvorrat.

![Widerspruch im Ergebnisdialog der Turnierleitung mit Begründung und So bestätigen (Beispiel mit erfundenen Namen)](bilder/turniere-widerspruch-leitung.png)

**Wertung** (gespielt, Aufgabe, kampflos (w.o.), nicht gespielt), Sätze eingeben und **Speichern**. Bei kampflos: **Wer gewinnt?** wählen. Gezählt wird im Einzel mit 2 Gewinnsätzen und Match-Tiebreak bis 10 im dritten Satz.

```ablauf
Turnierleitung: Turnier anlegen
Spieler: Online anmelden
Turnierleitung: Auslosen
Spieler: Ergebnisse eintragen
```

## Für Spielerinnen und Spieler

Spielerinnen und Spieler brauchen kein Benutzerkonto im Portal. Alles läuft über ihren **persönlichen Link** (Seite „Mein Turnier“), beim Spaßturnier zusätzlich über den **QR-Code am Platz**. Beides funktioniert auf dem Handy. Mitglieder mit Portalzugang finden dasselbe ohne Link unter **Mein Bereich → Meine Turniere**.

```ablauf
Spieler: Ergebnis eintragen
Gegner: Bestätigen oder widersprechen (48 Stunden)
Turnierleitung: Bei Widerspruch entscheiden
```

### Woher kommt der persönliche Link?

- Wer sich online anmeldet, bekommt ihn mit der Bestätigungs-E-Mail und sieht ihn direkt nach der Anmeldung.
- Wen die Turnierleitung von Hand einträgt, bekommt ihn erst über **Persönlichen Link senden**.
- Ein neuer Link macht den alten ungültig. Wer seinen Link verloren hat, fragt die Turnierleitung.

### Meine Turniere (im Portal)

![Meine Turniere: eigene Meldungen mit offenen Spielen und zu bestätigenden Ergebnissen (Beispiel mit erfundenen Namen)](bilder/meine-turniere.png)

Unter **Mein Bereich → Meine Turniere** stehen alle Turniere, für die du gemeldet bist, mit offenen Spielen und **Ergebnis bestätigen**, wenn der Gegner etwas eingetragen hat. **Öffnen** zeigt dieselbe Ansicht wie der persönliche Link, **Meine Turniere** führt zurück. Darunter stehen unter **Anmeldung offen** Turniere, für die du dich noch melden kannst (**Anmelden**).

![Ein Turnier in Meine Turniere: Spiele mit Bestätigen und Widersprechen (Beispiel mit erfundenen Namen)](bilder/meine-turniere-offen.png)

Das Portal erkennt dich über die Zuordnung deines Benutzers zum Mitglied. Hat dich die Turnierleitung als Gast statt **Aus Mitgliedern** eingetragen, fehlt das Turnier hier; dann gilt der persönliche Link.

### Die Seite „Mein Turnier“

![Mein Turnier auf dem Handy: eigene Spiele mit Ergebnis eintragen (Beispiel mit erfundenen Namen)](bilder/turniere-mein-turnier.png)

Oben stehen Name, LK und Status (gemeldet oder Warteliste). Darunter **Meine Spiele**: je Spiel die Einordnung (zum Beispiel „Hauptrunde · Runde 1“ oder „Gruppe 2 · März 2027“), Partner und Gegner und das Ergebnis mit **Sieg** oder **Niederlage**. Offene Spiele stehen oben.

| Knopf | Wirkung |
| --- | --- |
| **Ergebnis eintragen** | öffnet den Dialog für ein offenes Spiel |
| **Ändern** | nur bei einem Ergebnis, das du selbst eingetragen hast |
| **Bestätigen** | das vom Gegner eingetragene Ergebnis stimmt |
| **Widersprechen** | das Ergebnis stimmt nicht; mit kurzer Begründung an die Turnierleitung |
| **Live-Seite** | alle Spiele, Tableau bzw. Tabellen des Turniers |
| **Vom Turnier abmelden** | nur bis zur Auslosung; danach bei der Turnierleitung |
| **Alle Spiele und Tabellen** | wie **Live-Seite** |

Hat die Turnierleitung das Ergebnis eingetragen, steht darunter „Eingetragen von …“. Stimmt es nicht, korrigiert es die Turnierleitung.

**Gruppenliga**: Zusätzlich erscheinen **Meine Gruppe** mit der Tabelle des laufenden Monats und je offenem Spiel der Knopf **Ich habe mich um einen Termin bemüht**. Danach steht dort „Bemühen vermerkt“, und der Gegner sieht, dass du dich bemüht hast.

**Spaßturnier**: Zusätzlich erscheinen die aktuelle Runde mit Restzeit, Platz, Partner und Gegnern, der Schalter **Ich möchte in der nächsten Runde pausieren** und dein Stand in der Rangliste.

### Ergebnis eintragen auf dem Handy

![Ergebnis eintragen: Sätze je Spieler, das Portal zeigt sofort den Sieger (Beispiel mit erfundenen Namen)](bilder/turniere-ergebnis-handy.png)

1. Bei dem Spiel **Ergebnis eintragen** tippen.
2. **Wertung** wählen: **gespielt** oder **Aufgabe**. Kampflos (w.o.) und „nicht gespielt“ trägt nur die Turnierleitung ein.
3. Die Spiele je Satz eintragen, bei 1:1 Sätzen den Match-Tiebreak. Bei Aufgabe den abgebrochenen Satz mit dem Stand eintragen und **Wer gewinnt?** wählen.
4. Unten steht sofort, wer gewonnen hat. **Speichern** tippen.

Es reicht, wenn **einer** der beiden das Ergebnis einträgt. Hat der Gegner eine E-Mail-Adresse, bekommt er eine Nachricht mit der Bitte, es zu bestätigen.

### Ergebnis bestätigen oder widersprechen

![Der Gegner sieht das Ergebnis mit „Bitte bestätigen“ und den Knöpfen Bestätigen und Widersprechen (Beispiel mit erfundenen Namen)](bilder/turniere-bestaetigen-handy.png)

Ein Ergebnis, das ein Spieler eingetragen hat, zählt sofort (Tabellen, Tableau), bleibt aber **vorläufig**, bis die Gegenseite reagiert:

- **Bestätigen**: Das Ergebnis gilt endgültig.
- **Widersprechen**: kurz schreiben, was nicht stimmt, **Widersprechen**. Das Ergebnis zählt weiter, ist aber als **Widerspruch** markiert, bis die Turnierleitung entscheidet.
- **Keine Reaktion**: Nach **48 Stunden** gilt das Ergebnis von selbst. Wann genau, steht beim Spiel.

![Widersprechen: Begründung eintragen (Beispiel mit erfundenen Namen)](bilder/turniere-widersprechen-handy.png)

Wer eingetragen hat, sieht „Vorläufig – wartet auf Bestätigung durch …“ und kann sein Ergebnis bis dahin noch **Ändern**; damit beginnen die 48 Stunden neu. Beim Doppel bestätigt eine Person der Gegenseite, der eigene Partner kann nicht bestätigen. Das Spaßturnier kennt keine Bestätigung, dort gilt jedes Ergebnis sofort.

![Wer eingetragen hat, sieht „Vorläufig – wartet auf Bestätigung“ (Beispiel mit erfundenen Namen)](bilder/turniere-wartet-handy.png)

### Spaßturnier: Ergebnis am Platz per QR-Code

![Ergebnis am Platz: Platz wählen, Spiele je Team mit Plus und Minus, Ergebnis speichern (Beispiel mit erfundenen Namen)](bilder/turniere-platz-qr.png)

1. Den QR-Code am Platz mit dem Handy scannen, eine Anmeldung ist nicht nötig.
2. Unter **Auf welchem Platz spielt ihr?** die Platznummer tippen. Das Handy merkt sich den Platz für die nächsten Runden.
3. Die gewonnenen Spiele je Team mit **+** und **−** einstellen und **Ergebnis speichern** tippen. Danach heißt der Knopf **Ergebnis ändern**.

Eintragen geht nur, solange die Runde läuft. Ist sie abgeschlossen, trägt die Turnierleitung nach. **Aktualisieren** holt die nächste Runde, das passiert auch von selbst alle 20 Sekunden.

### Wann wird neu gerechnet?

| Was | Wann |
| --- | --- |
| Gruppentabelle, Gesamtwertung (Liga), Rangliste (Spaßturnier) | sofort nach dem Speichern, gleich wer eingetragen hat |
| KO: Sieger ins nächste Spiel, Verlierer der 1. Runde in die Nebenrunde | sofort nach dem Speichern |
| Live-Seite und Beamer | laden alle 15 Sekunden neu; nicht bestätigte Ergebnisse tragen „vorläufig“ bzw. „Widerspruch“ |
| Vorläufiges Ergebnis wird endgültig | mit **Bestätigen**, **So bestätigen** der Turnierleitung oder nach 48 Stunden |
| Liga: Auf- und Abstieg, kampflose Wertung offener Spiele | erst mit **Monat abschließen** durch die Turnierleitung |
| Spaßturnier: nächste Runde | erst mit **Nächste Runde auslosen** durch die Turnierleitung |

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
- **Danach:** Tabellen, Tableau und Live-Seite rechnen sofort neu. Ein Ergebnis der Turnierleitung gilt sofort als bestätigt und schließt einen Widerspruch. Hat das Folgespiel im KO schon ein Ergebnis, muss es zuerst zurückgesetzt werden. Bei beendetem Turnier geht nichts mehr.

### So bestätigen (Widerspruch oder vorläufiges Ergebnis)
- **So geht es:** Spiel mit „vorläufig“ oder „Widerspruch“ anklicken, **So bestätigen**.
- **Wer darf:** Recht *Turniere anlegen und leiten*.
- **Danach:** Das Ergebnis gilt unverändert und endgültig, die Markierung verschwindet, der Hinweis im Arbeitsvorrat ist erledigt.

### Live: Aktualisieren und Öffentlich öffnen
- **So geht es:** Reiter **Live**, **Aktualisieren** bzw. **Öffentlich öffnen**.
- **Wer darf:** Recht *Turniere ansehen*.
- **Danach:** Die Live-Ansicht lädt neu bzw. öffnet die öffentliche Seite. Es ändert sich nichts.

### Spieler: Ergebnis eintragen, Ändern (persönlicher Link)
- **So geht es:** Persönlichen Link oder **Meine Turniere** öffnen, beim Spiel **Ergebnis eintragen** bzw. **Ändern**, Wertung und Sätze eingeben, **Speichern**.
- **Wer darf:** wer in dem Spiel mitspielt, über den Link ohne Benutzerkonto. Nur **gespielt** und **Aufgabe**; ändern nur das eigene Ergebnis, solange Turnier und Runde laufen.
- **Danach:** Das Ergebnis zählt sofort, Tabellen und Tableau rechnen neu; es bleibt vorläufig, bis die Gegenseite bestätigt oder 48 Stunden vergehen. Die Gegenseite bekommt eine E-Mail, wenn eine Adresse hinterlegt ist.

### Spieler: Bestätigen, Widersprechen
- **So geht es:** Persönlichen Link oder **Meine Turniere** öffnen, beim Spiel mit „Bitte bestätigen“ **Bestätigen** bzw. **Widersprechen**, Begründung eintragen, **Widersprechen**.
- **Wer darf:** die Gegenseite dessen, der eingetragen hat, innerhalb von 48 Stunden.
- **Danach:** Bestätigt gilt das Ergebnis endgültig. Ein Widerspruch markiert es und landet im Arbeitsvorrat der Turnierleitung; bis sie entscheidet, zählt das Ergebnis weiter.

### Meine Turniere: Öffnen, Anmelden
- **So geht es:** **Mein Bereich → Meine Turniere**, beim Turnier **Öffnen**; unter **Anmeldung offen** **Anmelden**.
- **Wer darf:** Mitglieder mit Portalzugang (Recht *Meine Turniere*, für Rollen mit „Meine Daten“ vorbelegt), nur für eigene Meldungen.
- **Danach:** Öffnen zeigt die Spiele wie der persönliche Link; der Link bleibt dabei gültig. Anmelden öffnet das Anmeldeformular des Turniers.

### Spieler: Ich habe mich um einen Termin bemüht (Gruppenliga)
- **So geht es:** Persönlichen Link öffnen, beim offenen Spiel den Knopf tippen.
- **Wer darf:** wer in dem Spiel mitspielt, solange der Monat läuft.
- **Danach:** „Bemühen vermerkt“. Beim **Monat abschließen** gewinnt kampflos, wer sich als Einzige/r bemüht hat.

### Spieler: In der nächsten Runde pausieren (Spaßturnier)
- **So geht es:** Persönlichen Link öffnen, Schalter **Ich möchte in der nächsten Runde pausieren** umlegen.
- **Wer darf:** alle Gemeldeten, solange das Turnier nicht fertig ist.
- **Danach:** Die nächste Auslosung lässt dich aus, wenn es aufgeht.

### Spieler: Vom Turnier abmelden
- **So geht es:** Persönlichen Link öffnen, **Vom Turnier abmelden**, **Abmelden** bestätigen.
- **Wer darf:** nur bis zur Auslosung.
- **Danach:** Der Link gilt nicht mehr, die erste Person der Warteliste rückt nach, die Turnierleitung sieht es im Arbeitsvorrat.

### Spieler: Ergebnis am Platz speichern (QR-Code, Spaßturnier)
- **So geht es:** QR-Code scannen, Platz wählen, Spiele je Team mit **+**/**−**, **Ergebnis speichern** bzw. **Ergebnis ändern**.
- **Wer darf:** alle mit dem QR-Code, solange die Runde läuft.
- **Danach:** Die Rangliste rechnet sofort neu.

## Gut zu wissen

- Ist das Feld voll, kommen weitere auf die Warteliste und rücken bei Abmeldungen nach.
- Die **Live-Ansicht** aktualisiert sich alle 15 Sekunden. Namen erscheinen dort nur als „Vorname N.“.
- An- und Abmeldungen sowie Widersprüche gegen Ergebnisse stehen im Arbeitsvorrat.
- Die Bestätigungsfrist läuft ohne Hintergrundlauf: Nach 48 Stunden zeigt das Portal das Ergebnis einfach als bestätigt an.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Spieler hat seinen Link verloren. | **Persönlichen Link senden** erzeugt einen neuen. Sonst trägst du das Ergebnis selbst ein. |
| **Auslosen** ist grau. | Es gibt schon Ergebnisse oder weniger als zwei Teilnehmende. |
| Der QR-Code führt ins Leere. | Die Portal-Adresse ist in den Einstellungen nicht eingetragen. |
| Ein Mitglied findet sein Turnier nicht unter **Meine Turniere**. | Es wurde als Gast eingetragen oder sein Benutzer ist keinem Mitglied zugeordnet. Dann gilt der persönliche Link. |
| Der Gegner hat keine E-Mail zum Bestätigen bekommen. | Beim Teilnehmenden fehlt die E-Mail-Adresse oder die E-Mail-Anbindung ist nicht eingerichtet. Er sieht die Bitte trotzdem auf seiner Seite. |
| Ein Spieler bestreitet ein Ergebnis nach mehr als 48 Stunden. | Es gilt bereits. Du korrigierst es mit **Ändern**. |
