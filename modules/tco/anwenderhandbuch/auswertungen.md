---
titel: Auswertungen
teil: 6
reihenfolge: 30
apps: /tco/auswertungen
fuer: Vorstand
stand: 2026-12-17
---
Mit Auswertungen baust du eigene Kennzahlen, Tabellen und Diagramme aus den Daten des Portals, ohne Programmierkenntnisse. Sie lassen sich in Cockpits und Präsentationen verwenden.

Du findest die App im Menü unter **Vorstand → Auswertungen**.

![Auswertungen: gesicherte Auswertungen mit Art und Daten (Beispiel mit erfundenen Namen)](bilder/auswertungen.png)

## Die Übersicht

**Gesicherte Auswertungen** listet alle Auswertungen mit **Name**, **Art** (Kachel, Säulen, Linie, Kombi, Tabelle, Liste), **Daten** (Quelle), **Im Katalog** (Kennung für Präsentationen und Cockpits) und **Geändert**. Ein Klick öffnet sie im Designer. Oben: **Neue Auswertung** und **Aus Excel einfügen** (eine kopierte Excel-Tabelle als Diagramm mit festen Werten direkt auf eine Folie bringen).

![Dialog „Aus Excel einfügen“: kopierten Excel-Bereich einfügen, das Diagramm entsteht mit festen Werten](bilder/auswertungen-excel.png)

## Der Designer

![Designer, Ansicht Formular](bilder/auswertungen-formular.png)

Oben wählst du die Ansicht **Formular** oder **Ablauf**.

**Formular** hat drei Spalten:

| Spalte | Inhalt |
| --- | --- |
| **Daten** | Datenquelle (z. B. Mitglieder, Buchungen) oder „– nur Reihen –“; gesicherte Datenmodelle; **Felder der Quelle** als Chips; **Weitere Quelle dazunehmen** (Zeitreihen der Vereinsübersicht und anderer Auswertungen, verbunden über die Zeitachse) |
| Mitte **Auswertung** | **Häufige Fragen:** als Startpunkt, die Ablagen **Filter**, **Gruppieren nach**, **Gruppen auswählen** und **Werte**, darunter die Vorschau |
| **Darstellung** | **Kachel**, **Säulen**, **Linie**, **Kombi**, **Tabelle** oder **Liste**; **Zeitraum** mit **Raster** (Monat, Quartal, Jahr) und **Datumsfeld des Zeitraums**; Optionen wie **Gesamtzeile**, **Anteil je Kennzahl**, **Bestand am Ende jedes Zeitraums (Stichtag)**; **Diagramm-Extras** |

**Ablauf** zeigt dieselbe Auswertung als Knoten von der Quelle bis zum Ergebnis. Knoten anklicken zum Einstellen und frei verschieben; **Schritt** fügt hinzu, was an dieser Stelle passt; ✕ oder Entf entfernt den gewählten Knoten; **Anordnen** ordnet automatisch. Rechts stehen die Einstellungen des gewählten Knotens und **Ergebnis (Vorschau)**.

## So baust du eine Auswertung

![Eine Auswertung aus Reihen: links die Quellen zum Dazunehmen, rechts Werte und Vorschau, unten Auf Folie, Sichern und Löschen](bilder/auswertungen-reihen.png)

1. Klicke **Neue Auswertung** und wähle unter **Daten** die Quelle. Das Portal schlägt eine häufige Frage vor; weitere stehen unter **Häufige Fragen:**.
2. Tippe ein Feld an. Es landet dort, wo es meist hingehört: ein Datum bei „Gruppe nach Zeit“, ein Text bei **Gruppieren nach**, eine Zahl als Summe unter **Werte**. Oder zieh es auf eine bestimmte Ablage.
3. Stelle die **Werte** ein: Feld, **Berechnung** (Anzahl, Summe, Durchschnitt …), **Name im Diagramm**, **Nur für diese Kennzahl filtern** oder eine **Formel** (VORJAHR(x) = Vorjahreswert, KUMULIERT(x) = laufende Summe, ANTEIL(x) = Anteil in %).
4. Grenze mit **Filter** ein (**Nur Einträge, für die gilt**) und wähle bei Bedarf **Gruppen auswählen: nur Gruppen, bei denen …** – das wirkt auf das fertige Ergebnis.
5. Wähle die **Darstellung** und den Zeitraum; die Vorschau rechnet sofort mit echten Daten.
6. Gib **Name** und **Beschreibung** ein und **Sichern**. **Löschen** entfernt die Auswertung, **Als Excel (CSV)** lädt das Ergebnis herunter.

```ablauf
Vorstand: Datenquelle wählen
Vorstand: Felder anordnen
Vorstand: Auswertung speichern
Vorstand: Im Cockpit oder in Folien zeigen
```

## Funktionen im Einzelnen

Jede Funktion mit Weg, Berechtigung und Folge. **Wer darf** nennt die übliche Rolle; maßgeblich sind die Rechte der App unter **Administration → Rollen**: *ansehen*, *Eigene Werte definieren*, *Eigene Diagramme anlegen*, *Aus Excel einfügen*, *Einzelwerte sehen* und *Datenquellen verwalten*.

### Neue Auswertung anlegen und sichern

- **So geht es:** **Neue Auswertung**, aufbauen wie oben beschrieben, **Name** eingeben und **Sichern**. **Zur Liste** führt zurück.
- **Wer darf:** Vorstand mit *Eigene Werte definieren* bzw. *Eigene Diagramme anlegen*. Ansehen alle mit *ansehen*, aber nur Quellen mit Leserecht.
- **Danach:** Die Auswertung steht unter **Gesicherte Auswertungen** und im Katalog: Sie lässt sich in [Cockpits](kapitel:tco-uebersicht-cockpits) und auf Folien ([Präsentationen](kapitel:tco-praesentationen)) verwenden. Änderungen wirken sofort überall, wo sie verwendet wird.

### Auswertung löschen

- **So geht es:** Im Designer **Löschen**, Rückfrage **Auswertung löschen** bestätigen.
- **Wer darf:** wie Sichern.
- **Danach:** Die Auswertung ist weg. Folien und Cockpit-Bausteine, die sie verwenden, zeigen danach einen Hinweis statt der Werte; entferne sie dort.

### Filter, Gruppen auswählen, Werte und Spalten

- **So geht es:** Unter **Filter** mit **Filter** eine Bedingung hinzufügen (✕ **Filter entfernen**). **Gruppen auswählen …** behält nach der Berechnung nur Gruppen, die Bedingungen erfüllen (**Bedingung entfernen**, **Entfernen**). Werte und Spalten ordnest du mit **Nach vorn** und entfernst sie mit **Spalte entfernen**. **Berechnung** öffnet die Formel.
- **Wer darf:** wer die Auswertung bearbeiten darf; zum Ausprobieren ohne Sichern alle mit *ansehen*.
- **Danach:** Die Vorschau rechnet sofort neu. Gespeichert wird erst mit **Sichern**.

### Zweig und weiteres Ergebnis

![Designer, Ansicht Ablauf](bilder/auswertungen-ablauf.png)

- **So geht es:** Im **Ablauf** **Schritt** → **Zweig (eigene Filter, Gruppe und Werte)** bzw. **Weiteres Ergebnis (eigene Darstellung)**; ein Ergebnis mit **Entfernen** (Tooltip **Ergebnis entfernen**) wieder weg.
- **Wer darf:** wie Sichern.
- **Danach:** Ein Zweig rechnet eine zweite Sicht auf dieselbe Quelle (z. B. aktive und passive Mitglieder getrennt); ein weiteres Ergebnis zeigt sie in eigener Darstellung, z. B. als Tabelle neben einem Diagramm.

### Heatmap: zwei Merkmale gegeneinander

- **So geht es:** In der Pille unter **Gruppieren nach** zusätzlich **und nach (Spalten der Heatmap)** ein zweites Feld wählen, z. B. bei **Hallenbuchungen** **Wochentag** und **Uhrzeit (Stunde des Beginns)**. Die Darstellung springt auf **Tabelle** mit **Als Heatmap (Zeilen × Spalten)**. Ohne Haken zeigt die Tabelle die Paare zeilenweise („4 Do | 19“). **Werte als Tabelle** blendet die Zahlen unter der Heatmap ein.
- **Wer darf:** wie Sichern.
- **Danach:** Jede Zelle zeigt den ersten gezeigten Wert, je dunkler, desto höher. Schraffierte Zellen haben keine Daten oder weniger als 3 Personen (Mindestgruppe). Auf Folien und in Cockpits erscheint die normale Tabelle.

### Diagramm-Extras

- **So geht es:** Unter **Darstellung → Diagramm-Extras** z. B. **Ziellinie**, weitere Reihen und Achse (**linke Achse**/**rechte Achse**); **Extras entfernen** setzt alles zurück.
- **Wer darf:** wie Sichern.
- **Danach:** nur die Darstellung ändert sich, nicht die Zahlen.

### Als Excel (CSV) herunterladen

- **So geht es:** Im Designer das Excel-Symbol (**Als Excel (CSV)**).
- **Wer darf:** alle mit *ansehen*.
- **Danach:** CSV-Datei mit dem aktuellen Ergebnis, mit denselben Einschränkungen (Mindestgruppe) wie die Vorschau.

### Datenmodell sichern und löschen

- **So geht es:** Unter **Daten** **Als Modell** (Dialog **Datenmodell sichern**, Name und Beschreibung, **Sichern**); löschen mit Rückfrage **Datenmodell löschen**.
- **Wer darf:** *Eigene Werte definieren*.
- **Danach:** Der Weg über verknüpfte Tabellen steht als Datenmodell zur Wahl. Löschen ändert gesicherte Auswertungen nicht.

### Nur mit Einträgen

- **So geht es:** Im Datenbaum bei einer verknüpften Tabelle **Nur mit Einträgen**.
- **Wer darf:** alle, die bearbeiten.
- **Danach:** Es zählen nur Zeilen, zu denen es in der verknüpften Tabelle mindestens einen Eintrag gibt (z. B. nur Mitglieder mit Buchungen).

### Aus Excel einfügen

- **So geht es:** **Aus Excel einfügen**, Tabelle aus Excel einfügen, Darstellung wählen und als Folie anlegen.
- **Wer darf:** Recht *Aus Excel einfügen*; Folie anlegen zusätzlich mit *Folien in Sitzungen*.
- **Danach:** Ein Diagramm mit festen Werten (keine Live-Daten) auf einer Folie einer Sitzung.

### Zur Folie

- **So geht es:** Das Symbol **Zur Folie** an der Vorschau, im Dialog **Zur Folie – …** Sitzung und Punkt wählen, **Folie anlegen**.
- **Wer darf:** Recht *Folien in Sitzungen*.
- **Danach:** Die Auswertung hängt als Folie am Tagesordnungspunkt und rechnet bei jedem Herunterladen neu.

## Gut zu wissen

- Datenquellen können verknüpfte Tabellen über mehrere Stufen nutzen, etwa Mitglied, Vertrag und Beitrag.
- Personenbezogene Quellen zeigen nur Gruppen mit mindestens 3 Personen, nie einzelne Zeilen. **Einzelwerte zeigen (ohne Mindestgruppe)** wirkt nur für Benutzer mit dem Recht „Einzelwerte sehen“.
- **Hallenbuchungen** haben fertige Felder für Auswertungen: **Wochentag**, **Uhrzeit (Stunde des Beginns)**, **Stunden**, **Saison (Winter ab Oktober)**, **Vorlauf** (Tage zwischen Buchen und Spielen), **Buchungsart** (Abo, Einzel, Jugendtraining, storniert, entfallen) und **Storniert**; **Preis** liefert die Beträge.
- Mehrstufige Wege (z. B. Hallenrechnung › Mitglied) sicherst du als **Datenmodell** und wählst sie später wieder.
- Welche Datenquellen es gibt, pflegt ein Administrator in den Einstellungen unter Eigene Werte.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Die Vorschau bleibt leer. | Prüfe die Filter. Oft schließt ein Filter alle Zeilen aus. |
| Ein Feld fehlt. | Die Datenquelle liefert es nicht. Frag einen Administrator. |
