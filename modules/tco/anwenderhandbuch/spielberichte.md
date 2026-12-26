---
titel: Spielberichte
teil: 4
reihenfolge: 110
apps: /tco/spielberichte
fuer: Mannschaftsführer, Sportwart
stand: 2026-12-15
---
Hier füllst du den Spielbericht eines Medenspiels digital nach dem DTB-Formular aus. Der Sportwart prüft ihn und überträgt ihn nach nuLiga. Auswärtsspiele und Berichte, die schon in nuLiga stehen, holt das Portal automatisch und zeigt sie an.

Du findest die App im Menü unter **Sport → Spielberichte**.

![Spielberichte: Spieltage mit Meldelisten, Stand des Berichts und Ergebnis](bilder/spielberichte.png)

## Die Übersicht

Über den Reitern: Saison (oder **Alle Saisons**), **nur meine Mannschaften**, **Aktualisieren** und – für den Sportwart – **Aus nuLiga übernehmen** (alle Auswärtsspiele und noch nicht erfassten Heimspiele der laufenden Runde; das macht sonst der nächtliche Abgleich).

![Reiter Meldelisten: je Saison, Verein und Konkurrenz die Zahl der gemeldeten Spieler, zum Aufklappen](bilder/spielberichte-meldelisten.png)

| Reiter | Inhalt |
| --- | --- |
| **Spieltage** | alle Spieltage mit **Datum**, **Liga**, **Heim**, **Gast**, **Ort**, **Meldelisten**, **Spielbericht** (Stand, grün **abgerechnet**, wenn der Spieltag in der App „Rechnungen verwalten“ in Rechnungen übernommen ist), **Ergebnis**; der Pfeil öffnet den Bericht |
| **Prüfung** | nur für den Sportwart: eingereichte und geprüfte Berichte |
| **Mannschaften** | die Mannschaften mit Mannschaftsführern |
| **Meldelisten** | je Verein und Konkurrenz die gemeldeten Spieler (aufklappen) |

## Einen Spielbericht erfassen

![Ein Spielbericht in Arbeit: Begegnung, Foto und nuLiga, Einzel mit Spielerinnen aus der Meldeliste (erfundene Vereine und Namen, Testdaten)](bilder/spielbericht-erfassen.png)

1. Öffne den Spieltag deiner Mannschaft.
2. **Begegnung**: Wettbewerb, Saison, Spielort sind vorgegeben; wähle die **Mannschaftsstärke** und ggf. den **Oberschiedsrichter**.
3. **Foto und nuLiga**: Den Papierbericht kannst du als Foto oder PDF hochladen und übernehmen lassen. Steht der Bericht schon in nuLiga (z. B. vom SG-Partner eingetragen), holt **Aus nuLiga laden** ihn schreibgeschützt.
4. **Einzel** und **Doppel**: Spieler aus der Meldeliste wählen (oder Name ohne Meldeliste eintippen) und Sätze eintragen. Das Portal prüft Reihenfolge und Meldeliste und rechnet die Punkte.
5. **Spielinfos** (Zuschauer, Beginn, Ende), **Bemerkungen** (Vorkommnisse, Verlegungen, Proteste) und **Sieger**.
6. **Sichern**. **Verwerfen** nimmt ungesicherte Änderungen zurück, **PDF** zeigt den Bericht als Formular.

### Freigeben und einreichen

1. **Freigabe statt Unterschrift**: Je Mannschaftsführer Vor- und Nachname eintragen und **Bericht freigeben**. Pflicht ist die Freigabe der eigenen Mannschaft, die des Gegners ist freiwillig. Erst sichern, dann freigeben; **Zurücknehmen** hebt eine Freigabe auf.
2. **Einreichen**: **Beim Sportwart einreichen** geht erst, wenn alle Prüfungen erfüllt sind.
3. Unter **Spielbericht an den Gegner** (bzw. **an den Gast**) hinterlegst du die E-Mail-Adresse; der Bericht geht dann als PDF hinaus.

**Einreichung zurücknehmen** macht einen eingereichten Bericht wieder zum Entwurf, solange er nicht geprüft ist. Gibt der Sportwart den Bericht zurück, steht sein Kommentar oben im Bericht.

```ablauf
Mannschaftsführer: Bericht erfassen
Mannschaftsführer: Freigeben und einreichen
Sportwart: Prüfen
Sportwart: Nach nuLiga übertragen
```

## Für den Sportwart

![Reiter Mannschaften: je Mannschaft die Mitgliedergruppe und der Mannschaftsführer aus nuLiga (Beispiel mit erfundenen Namen)](bilder/spielberichte-mannschaften.png)

- **Importieren** (Reiter Spieltage): Spielplan aus nuLiga kopieren, unter **Spielplan einfügen** einfügen, **Prüfen** und **… übernehmen**.
- **Importieren** (Reiter Meldelisten): **Saison**, **Verein**, **Konkurrenz** angeben, Meldeliste einfügen, **Prüfen**, **Speichern**; **Weitere Meldeliste einfügen**.
- **Prüfung starten** öffnet den ältesten eingereichten Bericht. Unter **Prüfung (Sportwart)**: **Geprüft & nächster**, **Zurückgeben …** (mit „Was ist zu korrigieren?“), **Als in nuLiga übertragen markieren** bzw. zurücknehmen.
- Übertragen wird mit dem Browser-Skript als Sammellauf in nuLiga (**nuLiga-Sammellauf einrichten** erklärt die Einrichtung). Ohne Skript: **Geprüfte für nuLiga kopieren** und in nuLiga „Aus Zwischenablage“.
- Spieltage und Meldelisten löschst du mit dem Papierkorb.

## Funktionen im Einzelnen

Jede Funktion mit Weg, Berechtigung und Folge. **Wer darf** nennt die übliche Rolle; maßgeblich sind die Rechte, die der Vorstand unter **Administration → Rollen** vergibt: *Spielberichte der eigenen Mannschaft erfassen* (Mannschaftsführer, nur Mannschaften, in deren Gruppe man MannschaftsführerIn ist), *Spielberichte aller Mannschaften erfassen*, *Spielberichte prüfen* (Sportwart) und *Mannschaftsspieltage und Meldelisten … importieren*.

![Dialog „Importieren“: Meldeliste aus STB.LIGA.NU einfügen – Saison, Verein, Konkurrenz und die kopierte Tabelle (Beispiel mit erfundenen Namen)](bilder/spielberichte-import.png)

### Spielbericht erfassen und sichern
- **So geht es:** Spieltag öffnen → Begegnung, Einzel, Doppel, Spielinfos, Sieger → **Sichern** (**Verwerfen** nimmt ungesicherte Änderungen zurück).
- **Wer darf:** Mannschaftsführer der Heimmannschaft oder wer alle Mannschaften erfassen darf.
- **Danach:** Der Bericht ist als Entwurf gespeichert; in der Übersicht steht „Entwurf“.

### Bericht aus Foto oder nuLiga übernehmen
- **So geht es:** **Foto und nuLiga** → Foto/PDF des Papierberichts hochladen bzw. aus nuLiga übernehmen.
- **Wer darf:** wie Erfassen.
- **Danach:** Aufstellung und Ergebnisse werden vorbelegt; bitte prüfen und sichern.

### PDF
- **So geht es:** **PDF**.
- **Wer darf:** alle mit *Spielberichte ansehen*.
- **Danach:** zeigt den Bericht im DTB-Formular.

### Bericht freigeben (statt Unterschrift)
- **So geht es:** **Freigabe statt Unterschrift** → Vor- und Nachname → **Bericht freigeben**.
- **Wer darf:** wie Erfassen, für Heim, Gast und ggf. Oberschiedsrichter.
- **Danach:** Die Freigabe steht mit Namen im Bericht. Pflicht ist die der eigenen Mannschaft.

### Beim Sportwart einreichen
- **So geht es:** **Beim Sportwart einreichen**.
- **Wer darf:** wie Erfassen; erst, wenn alle Prüfungen erfüllt sind.
- **Danach:** Der Bericht steht beim Sportwart im Arbeitsvorrat („Spielbericht prüfen“). Ist unter **Spielbericht an den Gegner** eine Adresse hinterlegt, geht der Bericht als PDF an den Gegner.

### Spielbericht an den Gegner
- **So geht es:** **Spielbericht an den Gegner** → E-Mail-Adresse → sichern bzw. senden.
- **Wer darf:** wie Erfassen.
- **Danach:** Der Bericht geht als PDF an diese Adresse und steht im E-Mail-Protokoll.

### Einreichung zurücknehmen
- **So geht es:** **Einreichung zurücknehmen**.
- **Wer darf:** wie Erfassen; nur, solange der Bericht nicht geprüft ist.
- **Danach:** Der Bericht ist wieder Entwurf und verschwindet aus dem Arbeitsvorrat des Sportwarts.

### Prüfen / Zurückgeben
- **So geht es:** Reiter **Prüfung** → **Prüfung starten** → **Geprüft & nächster** oder **Zurückgeben …** mit Kommentar.
- **Wer darf:** Sportwart mit *Spielberichte prüfen*.
- **Danach:** Geprüft wartet der Bericht auf die Übertragung nach nuLiga (Arbeitsvorrat). Zurückgegeben ist er wieder Entwurf, der Kommentar steht oben im Bericht.

### Nach nuLiga übertragen
- **So geht es:** Browser-Skript als Sammellauf in nuLiga (**nuLiga-Sammellauf einrichten**, einmal **Browser-Skript installieren**); ohne Skript **Geprüfte für nuLiga kopieren**.
- **Wer darf:** wie Prüfen.
- **Danach:** Die Berichte stehen in nuLiga; im Portal steht „in nuLiga“.

### Aus nuLiga übernehmen
- **So geht es:** **Aus nuLiga übernehmen** (über den Reitern) bzw. **Jetzt aus nuLiga laden**.
- **Wer darf:** Sportwart.
- **Danach:** Auswärtsspiele und noch nicht erfasste Heimspiele der laufenden Runde stehen nur lesend im Portal; das macht sonst der nächtliche Lauf.

### Abgerechnet (Winterhallenrunde)
- **Was du siehst:** Oben im Bericht der grüne Hinweis **Abgerechnet** mit Datum, wer abgerechnet hat (oder „über Rechnung erkannt“) und den Rechnungsnummern.
- **Wann:** Sobald der Spieltag in der App „Rechnungen verwalten“ in Rechnungen übernommen ist – über **Rechnung ohne Buchung → Aus Spielbericht** oder auf anderem Weg (eine Rechnungsposition, die die Kontrolle Winterhallenrunde dem Spieltag zuordnet). Schon eine Position für einen Spieler genügt.
- **Danach:** Der Spieltag wird in der App „Rechnungen verwalten“ nicht mehr zur Abrechnung angeboten, und die Aufstellung ist fest. Korrigiert der Gastgeber in nuLiga nur das **Ergebnis**, übernimmt es der nächtliche Abgleich (zwei Wochen lang) oder **Jetzt aus nuLiga laden** weiterhin; die Rechnungen bleiben unverändert. Hat sich in nuLiga die **Aufstellung unserer Mannschaft** geändert, bleibt der Bericht gesperrt und das Portal meldet das – dann bitte die Rechnungen prüfen.

### Spielplan / Meldeliste importieren
- **So geht es:** Reiter **Spieltage** bzw. **Meldelisten** → **Importieren** → einfügen → **Prüfen** → übernehmen bzw. **Speichern** (**Weitere Meldeliste einfügen**, **Zurück**).
- **Wer darf:** mit dem Importrecht.
- **Danach:** Spieltage bzw. gemeldete Spieler stehen zur Auswahl in den Berichten.

### Spieltag / Meldeliste löschen
- **So geht es:** Papierkorb → **Löschen**.
- **Wer darf:** wie Importieren; Spieltage nur ohne Bericht.
- **Danach:** Der Eintrag ist entfernt.

## Gut zu wissen

- Auswärtsspiele erfasst der Gastgeber in nuLiga. Das Portal liest diese Berichte nur und zeigt sie an; **Jetzt aus nuLiga laden** holt sie sofort.
- Spiele der Spielgemeinschaft erscheinen ebenfalls.
- Bei der U15 im Winter (2 Einzel + 4 Doppel) zählt das Ergebnis nach Matches wie in nuLiga.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ich sehe den Spieltag meiner Mannschaft nicht. | Du musst in der Mitgliedergruppe der Mannschaft als MannschaftsführerIn stehen. |
| Ein Spieler fehlt in der Auswahl. | Er steht nicht in der Meldeliste. Der Sportwart importiert sie neu. |
| **Beim Sportwart einreichen** ist grau. | Es fehlt eine Pflichtangabe oder die Freigabe der eigenen Mannschaft; die Prüfmeldungen im Bericht nennen sie. |
