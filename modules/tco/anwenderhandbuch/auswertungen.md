---
titel: Auswertungen
teil: 6
reihenfolge: 30
apps: /tco/auswertungen
fuer: Vorstand
stand: 2026-12-14
---
Mit Auswertungen baust du eigene Kennzahlen, Tabellen und Diagramme aus den Daten des Portals, ohne Programmierkenntnisse. Sie lassen sich in Cockpits und Präsentationen verwenden.

Du findest die App im Menü unter **Vorstand → Auswertungen**.

![Auswertungen: gesicherte Auswertungen mit Art und Daten (Beispiel mit erfundenen Namen)](bilder/auswertungen.png)

## Die Übersicht

**Gesicherte Auswertungen** listet alle Auswertungen mit **Name**, **Art** (Kachel, Säulen, Linie, Kombi, Tabelle, Liste), **Daten** (Quelle), **Im Katalog** (Kennung für Präsentationen und Cockpits) und **Geändert**. Ein Klick öffnet sie im Designer. Oben: **Neue Auswertung** und **Aus Excel einfügen** (eine kopierte Excel-Tabelle als Diagramm mit festen Werten direkt auf eine Folie bringen).

## Der Designer

Oben wählst du die Ansicht **Formular** oder **Ablauf**.

**Formular** hat drei Spalten:

| Spalte | Inhalt |
| --- | --- |
| **Daten** | Datenquelle (z. B. Mitglieder, Buchungen) oder „– nur Reihen –“; gesicherte Datenmodelle; **Felder der Quelle** als Chips; **Weitere Quelle dazunehmen** (Zeitreihen der Vereinsübersicht und anderer Auswertungen, verbunden über die Zeitachse) |
| Mitte **Auswertung** | **Häufige Fragen:** als Startpunkt, die Ablagen **Filter**, **Gruppieren nach**, **Gruppen auswählen** und **Werte**, darunter die Vorschau |
| **Darstellung** | **Kachel**, **Säulen**, **Linie**, **Kombi**, **Tabelle** oder **Liste**; **Zeitraum** mit **Raster** (Monat, Quartal, Jahr) und **Datumsfeld des Zeitraums**; Optionen wie **Gesamtzeile**, **Anteil je Kennzahl**, **Bestand am Ende jedes Zeitraums (Stichtag)**; **Diagramm-Extras** |

**Ablauf** zeigt dieselbe Auswertung als Knoten von der Quelle bis zum Ergebnis. Knoten anklicken zum Einstellen und frei verschieben; **Schritt** fügt hinzu, was an dieser Stelle passt; ✕ oder Entf entfernt den gewählten Knoten; **Anordnen** ordnet automatisch. Rechts stehen die Einstellungen des gewählten Knotens und **Ergebnis (Vorschau)**.

## So baust du eine Auswertung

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

## Gut zu wissen

- Datenquellen können verknüpfte Tabellen über mehrere Stufen nutzen, etwa Mitglied, Vertrag und Beitrag.
- Personenbezogene Quellen zeigen nur Gruppen mit mindestens 3 Personen, nie einzelne Zeilen. **Einzelwerte zeigen (ohne Mindestgruppe)** wirkt nur für Benutzer mit dem Recht „Einzelwerte sehen“.
- Mehrstufige Wege (z. B. Hallenrechnung › Mitglied) sicherst du als **Datenmodell** und wählst sie später wieder.
- Welche Datenquellen es gibt, pflegt ein Administrator in den Einstellungen unter Eigene Werte.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Die Vorschau bleibt leer. | Prüfe die Filter. Oft schließt ein Filter alle Zeilen aus. |
| Ein Feld fehlt. | Die Datenquelle liefert es nicht. Frag einen Administrator. |
