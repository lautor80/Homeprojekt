---
titel: Schadensmeldungen bearbeiten und Inventar
teil: 4
reihenfolge: 180
apps: /tco/instandhaltung, /tco/inventar
fuer: Platzwart, Vorstand
stand: 2026-12-14
---
In der **Instandhaltung** bearbeitest du die Schäden, die Mitglieder melden – vom Sichten über die Reparatur bis zum Abschluss mit Kosten und Formular. Im **Inventar** führst du die Gegenstände des Vereins mit Standort, Wert, Prüftermin und Ausleihen.

Du findest beide Apps im Menü unter **Instandhaltung**.

## Instandhaltung: die Seite auf einen Blick

Zwei Reiter: **Meldungen** und **Stammdaten**.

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
5. **Paperless-Dokumente**: Angebote und Rechnungen mit **Dokumente verknüpfen …** zuordnen (suchen oder **Per ID hinzufügen**).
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

- **Ausleihen** an ein Mitglied, auch eine Teilmenge; unter **Ausleihen** mit **Rückgabe** zurücknehmen.
- **Ändern**: Bezeichnung, Kategorie, Standort, Anzahl, Anschaffung, Zustand, Prüfintervall.
- **Aussondern** statt löschen, mit Datum und Grund (erst nach Rückgabe aller Ausleihen); **Wieder aufnehmen** holt ihn zurück.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Neue Meldungen gehen an den Vorstand statt an mich. | Für Ort und Kategorie ist niemand zuständig eingetragen. Ergänze es in den Stammdaten. |
| Ich kann nicht als zuständig gewählt werden. | Zuständig sein kann nur, wer über seine Rolle Schadensmeldungen bearbeiten darf. |
| **Ausleihen** ist grau. | Alles ist schon ausgeliehen. |
