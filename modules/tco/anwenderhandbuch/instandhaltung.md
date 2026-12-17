---
titel: Schadensmeldungen bearbeiten und Inventar
teil: 4
reihenfolge: 180
apps: /tco/instandhaltung, /tco/inventar
fuer: Platzwart, Vorstand
stand: 2026-12-17
---
In der **Instandhaltung** bearbeitest du die Schäden, die Mitglieder melden – vom Sichten über die Reparatur bis zum Abschluss mit Kosten und Formular. Im **Inventar** führst du die Gegenstände des Vereins mit Standort, Wert, Prüftermin und Ausleihen.

Du findest beide Apps im Menü unter **Instandhaltung**.

![Schadensmeldungen: offene Meldungen mit Priorität, Auswirkung, Status, Ort und Melder (Beispiel mit erfundenen Namen, Testdaten)](bilder/instandhaltung.png)

## Instandhaltung: die Seite auf einen Blick

Zwei Reiter: **Meldungen** und **Stammdaten**.

![Reiter Stammdaten: Orte und Anlagen mit QR-Codes drucken und Ort anlegen, darunter die Kategorien (Testdaten)](bilder/instandhaltung-stammdaten.png)

### Meldungen

Oben: **Offene** oder **Alle**, Suche und **Zurücksetzen** (Filter und Sortierung). Spalten mit Auswahlfeld im Kopf lassen sich filtern, ein Klick auf den Kopf sortiert.

| Spalte | Inhalt |
| --- | --- |
| **Nummer** | – |
| **Priorität** | z. B. sofort, hoch, normal |
| **Auswirkung** | rot bei Sicherheitsrisiko, orange wenn unbespielbar |
| **Status** | Neu, Gesichtet, Zugewiesen, In Arbeit, Wartet, Erledigt, Abgelehnt, Duplikat |
| **Gruppe**, **Wo**, **Kategorie** | Ort und Art des Schadens |
| **Beschreibung** | Text des Melders |
| **Gemeldet**, **Melder** | – |
| **Zuständig** | – |
| **Geplantes Ende**, **Tatsächl. Ende** | – |

Ein Klick öffnet die Meldung.

### Eine Meldung bearbeiten

1. Prüfe Beschreibung und Fotos des Melders.
2. Setze **Status**, **Priorität** und **Zuständig**. Ablehnen braucht einen Grund, ein Duplikat **Duplikat von** (die ursprüngliche Meldung).
3. Trage **Geplantes Enddatum** ein und schreib Kommentare – wahlweise sieht sie auch der Melder.
4. **Platzbuchung**: Ist ein Platz unbespielbar, **Platz sperren (bis auf Weiteres)**; nach der Reparatur **Sperre aufheben**.
5. **Paperless-Dokumente**: Angebote und Rechnungen mit **Dokumente verknüpfen …** zuordnen. Die Suche läuft beim Tippen im ganzen Text (ab 3 Zeichen, die Paperless-Nummer schon ab einer Ziffer); ohne Suchbegriff stehen die neuesten Dokumente da.
6. Zum Abschluss: **Erledigung / Grund (geht an den Melder)**, **Tatsächliches Enddatum**, **Istkosten (€)** und **Foto nach der Reparatur hinzufügen**. **Sichern**.
7. **Formular …** (unten links): Anlass wählen (Meldung, Abschluss), **Drucken / Vorschau** oder **In Paperless ablegen**.

Braucht ein Schaden eine Entscheidung des Vorstands, zum Beispiel weil die Reparatur teuer wird, wählst du **An den Vorstand geben**. Das Portal legt ein Thema im Themenparkplatz an, mit Text und Fotos der Meldung, und schlägt Ressort und Betrag vor. An der Meldung steht danach **Beim Vorstand** mit dem Stand des Themas. Dafür brauchst du zusätzlich das Recht, die Vorstandssitzungen anzusehen.

```ablauf
Mitglied: Schaden melden
Zuständiger: Sichten und zuweisen
Zuständiger: Beheben
Zuständiger: Erledigt mit Kosten
```

Jeder Schritt steht im Protokoll der Meldung.

### Stammdaten

| Abschnitt | Inhalt |
| --- | --- |
| **Wo? – Orte und Anlagen** | Orte mit Kürzel, Bezeichnung, Gruppe, Typ und ggf. verknüpftem Platz; **Ort anlegen**, **QR-Codes drucken** (Aufkleber je Ort, die direkt zum Meldeformular führen) |
| **Kategorien** | z. B. Netz, Beleuchtung, Belag; **Kategorie anlegen** |
| **Matrix: welche Kategorie an welchem Ort** | Haken, was wo gemeldet werden kann |
| **Zuständigkeiten** | wer für welchen Ort und welche Kategorie zuständig ist (oder alle Orte bzw. alle Kategorien); **Zuständigkeit anlegen** |
| **Benachrichtigung, Fotos und Paperless** | E-Mail des Vorstands für Meldungen ohne Zuständigen, Aufbewahrung der Fotos, Paperless-Dokumenttypen und -Pfade |

## Inventar

![Inventar: Gegenstände mit Kategorie, Standort, Anzahl, Zustand, Ausleihe und Prüfung (Testdaten)](bilder/inventar.png)

Oben: **Gegenstand anlegen**, **CSV-Export**; Filter Kategorie, Standort, Status (**Im Bestand** oder **Alle (mit Ausgesonderten)**) und Suche.

| Spalte | Inhalt |
| --- | --- |
| **Inventarnr.**, **Bezeichnung**, **Kategorie**, **Standort** | – |
| **Anzahl**, **Zustand** | – |
| **Status** | im Bestand, (teilweise) ausgeliehen, ausgesondert |
| **Ausgeliehen an** | – |
| **Prüfung/Wartung** | nächster Termin, rot wenn fällig |
| **Anschaffungswert** | – |

Ein Klick öffnet den Gegenstand:

- **Ausgeben** an ein Mitglied oder Dritte, auch eine Teilmenge; unter **Ausleihen** mit **Rückgabe** zurücknehmen.
- **Ändern**: Bezeichnung, Kategorie, Standort, Anzahl, Anschaffung, Zustand, Prüfintervall.
- **Aussondern** statt löschen, mit Datum und Grund (erst nach Rückgabe aller Ausleihen); **Wieder aufnehmen** holt ihn zurück.

## Funktionen im Einzelnen: Instandhaltung

Jede Funktion mit Weg, Berechtigung und Folge. **Wer darf** nennt die übliche Rolle; maßgeblich sind die Rechte, die der Vorstand unter **Administration → Rollen** vergibt. Ansehen braucht *Alle Schadensmeldungen ansehen*, Bearbeiten *Schadensmeldungen bearbeiten …* (nur wer es hat, kann zuständig sein), die Stammdaten *Stammdaten der Instandhaltung pflegen …*. Jeder Schritt steht im Protokoll der Meldung.

![Eine Meldung bearbeiten: An den Vorstand geben, Paperless-Dokumente, Status, Priorität, Zuständig, Termine, Kosten, Kommentar und Foto (erfundene Namen, Testdaten)](bilder/instandhaltung-meldung.png)

### Meldung bearbeiten und sichern
- **So geht es:** Meldung öffnen → Status, Priorität, Zuständig, Geplantes Enddatum, Kommentar (wahlweise für den Melder sichtbar) → **Sichern**.
- **Wer darf:** Platzwart oder Zuständige mit dem Bearbeitungsrecht.
- **Danach:** Ein neuer Zuständiger bekommt eine E-Mail mit Link. Bei **Erledigt**, **Abgelehnt** oder **Duplikat** bekommt der Melder eine E-Mail mit dem Text aus **Erledigung / Grund**. Offene Meldungen stehen im Arbeitsvorrat.

### Platz sperren / Sperre aufheben
- **So geht es:** Meldung → **Platzbuchung** → **Platz sperren bis … und Termine absagen** bzw. **Sperre aufheben**.
- **Wer darf:** wie oben; nur, wenn der Ort mit einem Platz verknüpft ist (Stammdaten).
- **Danach:** Der Platz ist ab heute bis zum **Geplanten Ende** gesperrt (ohne Datum bis auf Weiteres). Alle Termine darin werden abgesagt – Buchungen, Abo-Termine und Termine von Training, Medenspiel und Veranstaltungen. Die Buchenden bekommen die Nachricht „Absage durch den Verein“; über abgesagtes Training und Medenspiele werden die Zuständigen und der Vorstand per E-Mail informiert. Änderst du das **Geplante Ende**, folgt die Sperre; schließt du die Meldung ab, endet die Sperre.

### Platzzustand melden und Platzampel
- **So geht es:** **Platzzustand melden** (oben rechts, auch in „Schaden melden“): Plätze wählen, **Gelb: eingeschränkt** oder **Rot: nicht bespielbar**, kurz **Warum?** und **Geplant bis**, dann **Melden**.
- **Wer darf:** jedes Mitglied, das Schäden melden darf. Sofort sperren kann nur, wer Schadensmeldungen bearbeiten darf (z. B. Platzwart) – mit **Platz sofort sperren und alle Termine bis dahin absagen**. Alle anderen beantragen die Sperre beim Vorstand.
- **Danach:** Je Platz entsteht eine Zustandsmeldung (Nummer ZM-…), die Platzampel auf der Startseite (Kachel **Platz buchen**), in „Platz buchen“ und hier zeigt Gelb bzw. Rot. Nach dem Datum **Geplant bis** schließt sich die Meldung von selbst und die Ampel springt auf Grün.
- Die Ampel je Platz ergibt sich aus allen offenen Meldungen: **Rot** bei Sicherheitsrisiko, „unbespielbar“ oder Sperre, **Gelb** bei „eingeschränkt nutzbar“, sonst **Grün**. Hier in den Schadensmeldungen stehen auch Plätze, die heute laut Verfügbarkeit geschlossen sind (Zusatz „geschlossen“); in „Platz buchen“ und auf der Startseite fehlen sie.

### Sperrvorschlag annehmen oder ablehnen
- **So geht es:** Meldung mit **Sperre beantragt** öffnen → **Annehmen und sperren** oder **Ablehnen …** mit Begründung und **danach Gelb** bzw. **danach Grün**.
- **Wer darf:** wer Schadensmeldungen bearbeiten darf (Vorstand, Platzwart). Neue Anträge kommen per E-Mail und stehen im Arbeitsvorrat als „Sperre beantragt“.
- **Danach:** Annehmen sperrt wie oben. Ablehnen lässt alle Termine bestehen; „danach Grün“ schließt die Meldung, „danach Gelb“ stellt sie auf „eingeschränkt nutzbar“.

### Abgesagte Termine wieder anbieten
- **So geht es:** Meldung → **Abgesagte Termine**: Termine wählen (oder **Alle wählbaren**) → **Wieder anbieten**.
- **Wer darf:** wer Schadensmeldungen bearbeiten darf. Wählbar sind nur kommende Termine, deren Platz an dem Tag nicht mehr gesperrt und deren Zeit noch frei ist; zu kurzfristige sind gekennzeichnet.
- **Danach:** Die Zeit ist für den Buchenden reserviert. Er bekommt eine Nachricht und nimmt in „Platz buchen“ an oder lehnt ab. Das Angebot gilt einstellbar lange (Standard 24 Stunden), höchstens bis 4 Stunden vor Beginn – danach ist die Zeit wieder frei. Training und Medenspiel nimmst du hier mit ✓ bzw. ✗ an oder ab. Fristen: Einstellungen → Instandhaltung.

### Dokumente verknüpfen / lösen
- **So geht es:** **Dokumente verknüpfen …** → Suchbegriff oder Paperless-Nummer tippen (Treffer mit markierter Fundstelle, Titel anklicken zeigt das Dokument) → anhaken → Art wählen → **Verknüpfen**; Symbol **Verknüpfung lösen**. Gefunden werden nur Dokumente der Instandhaltung und FI-Belege, wie in der [Dokumentensuche](kapitel:tco-dokumentensuche).
- **Wer darf:** wie oben.
- **Danach:** Angebote und Rechnungen aus Paperless hängen an der Meldung; in Paperless ändert sich nichts.

### Foto nach der Reparatur hinzufügen
- **So geht es:** **Foto nach der Reparatur hinzufügen** → Bild wählen.
- **Wer darf:** wie oben.
- **Danach:** Das Foto hängt an der Meldung; Fotos werden nach der Frist aus den Stammdaten gelöscht.

### Formular drucken oder ablegen
- **So geht es:** **Formular …** → Anlass → **Drucken / Vorschau** oder **In Paperless ablegen**.
- **Wer darf:** Drucken mit Leserecht, Ablegen mit Bearbeitungsrecht.
- **Danach:** Das Formular liegt in Paperless mit dem Dokumenttyp aus den Stammdaten.

### An den Vorstand geben
- **So geht es:** **An den Vorstand geben** → Titel, Betrag → **Thema anlegen**.
- **Wer darf:** wie oben.
- **Danach:** Im Themenparkplatz der Vorstandssitzungen steht ein Thema mit Text und Fotos der Meldung.

### Schaden melden (aus der Liste)
- **So geht es:** **Schaden melden**.
- **Wer darf:** mit dem Recht *Schäden an der Anlage melden*.
- **Danach:** öffnet das Meldeformular, siehe [Schaden melden](kapitel:tco-schaden-melden).

### Ort, Kategorie, Matrix pflegen
- **So geht es:** Reiter **Stammdaten** → **Ort anlegen** / **Kategorie anlegen** / Bearbeiten-Symbol; in der Matrix Haken → **Matrix sichern**.
- **Wer darf:** mit dem Stammdatenrecht.
- **Danach:** Im Meldeformular sind nur Kombinationen aus der Matrix wählbar; inaktive Orte verschwinden dort.

### QR-Codes drucken
- **So geht es:** Stammdaten → **QR-Codes drucken** (alle) oder Symbol **QR-Code drucken** je Ort.
- **Wer darf:** wie oben.
- **Danach:** PDF mit Aufklebern, die direkt zum Meldeformular des Ortes führen.

### Zuständigkeit anlegen / löschen
- **So geht es:** **Zuständigkeit anlegen** → Person, Ort, Kategorie → sichern; **Löschen** (Symbol).
- **Wer darf:** wie oben.
- **Danach:** Neue Meldungen für Ort und Kategorie gehen per E-Mail an diese Person; ohne Zuständigen an die E-Mail des Vorstands.

### Benachrichtigung, Fotos und Paperless
- **So geht es:** Stammdaten → E-Mail des Vorstands, Löschfrist der Fotos bzw. Dokumenttypen und Pfade → **Sichern**.
- **Wer darf:** wie oben.
- **Danach:** gilt für neue Meldungen und den nächsten Lauf der Fotolöschung.

## Funktionen im Einzelnen: Inventar

Ansehen und Export braucht *Inventar ansehen …*, alles andere *Inventar pflegen …*.

![Ein Gegenstand im Inventar mit offener Ausleihe, Rückgabe sowie Ausgeben, Ändern und Aussondern (erfundene Namen, Testdaten)](bilder/inventar-gegenstand.png)

### Gegenstand anlegen / ändern
- **So geht es:** **Gegenstand anlegen** bzw. Gegenstand öffnen → **Ändern** → Angaben → sichern.
- **Wer darf:** Platzwart, Vorstand mit dem Pflegerecht.
- **Danach:** Der Gegenstand steht mit Inventarnummer in der Liste; mit Prüfintervall wird der nächste Termin rot, wenn er fällig ist.

### Ausgeben / Rückgabe
- **So geht es:** Gegenstand → **Ausgeben** → Person oder Dritter, Anzahl → bestätigen; unter **Ausleihen** **Rückgabe** → Zustand → bestätigen.
- **Wer darf:** wie oben.
- **Danach:** Status und **Ausgeliehen an** zeigen den Stand; der Verlauf bleibt am Gegenstand.

### Verleih an Mitglieder

- **So geht es:** Gegenstand öffnen, Abschnitt **Verleih an Mitglieder**: **für Mitglieder ausleihbar**, **Produkt** (Preis je Ausleihe aus Produkte und Preise, 0 = kostenlos, zeitabhängig), **Standarddauer der Reservierung** (Ballmaschine: 60 Minuten), **Ablageort**, **Verleih sichern**. **QR-Code drucken** erzeugt das Schild zum Aufkleben.
- **Danach:** Mitglieder reservieren und leihen in der App [Ausleihe](kapitel:tco-ausleihe) selbst aus; die Ausleihe steht hier unter **Ausleihen**. Solche Ausleihen nimmst du in der Ausleihe → Verwaltung zurück, nicht hier.
- **Defekt zurückgegeben:** Es entsteht eine Schadensmeldung, der Gegenstand ist für den Verleih gesperrt, bis sie erledigt ist (oder **Sperre aufheben**).

### Aussondern / Wieder aufnehmen
- **So geht es:** Gegenstand → **Aussondern** → Datum, Grund; **Wieder aufnehmen**.
- **Wer darf:** wie oben; Aussondern erst, wenn alles zurückgegeben ist.
- **Danach:** Ausgesonderte Gegenstände stehen nur noch unter **Alle (mit Ausgesonderten)**.

### CSV-Export
- **So geht es:** **CSV-Export**.
- **Wer darf:** mit Leserecht.
- **Danach:** Die angezeigten Gegenstände als CSV-Datei für Excel.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Neue Meldungen gehen an den Vorstand statt an mich. | Für Ort und Kategorie ist niemand zuständig eingetragen. Ergänze es in den Stammdaten. |
| Ich kann nicht als zuständig gewählt werden. | Zuständig sein kann nur, wer über seine Rolle Schadensmeldungen bearbeiten darf. |
| **Ausgeben** ist grau. | Alles ist schon ausgeliehen. |
