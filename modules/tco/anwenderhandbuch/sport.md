---
titel: Spielerdaten, Bestandsmeldung und Anmeldematrix
teil: 4
reihenfolge: 100
apps: /tco/spielerdaten, /tco/lsvs, /tco/anmeldematrix
fuer: Sportwart
stand: 2026-12-13
---
Drei Apps für den Sportwart: den Abgleich mit nuLiga, die jährliche Bestandsmeldung an den Landessportverband und die Auswertung der Mannschaftsmeldung.

Du findest sie im Menü unter **Sport**.

![Spielerdaten (nuLiga): Abgleich von ID-Nr. und Leistungsklasse](bilder/spielerdaten.png)

## Spielerdaten (nuLiga)

1. Lade in nuLiga unter „Mitglieder“ die Mitgliederdaten als CSV herunter.
2. Zieh die Datei in die App.
3. Das Portal gleicht sie mit den aktiven Mitgliedern ab und übernimmt Leistungsklasse und ID-Nummer.
4. Prüffälle, etwa ein abweichendes Geburtsdatum oder ein ähnlicher Name, übernimmst du nur nach Anhaken. Wer keinen Treffer hat, ordnest du von Hand zu.

In der Sicht **Austritte (Januar)** sammelst du einmal im Jahr die ausgetretenen Mitglieder, die in nuLiga gelöscht werden müssen. Wer noch in einer Mannschaftsmeldung steht, bleibt.

## LSVS-Bestandsmeldung

1. Wähle den Stichtag, meist der 1. Januar.
2. Prüfe die Übersicht: Mitglieder je Jahrgang und Geschlecht. Mitglieder ohne Geburtsdatum oder Geschlecht stehen gesondert, mit Absprung zum Mitglied.
3. Sieh dir die **Voransicht** an, kreuze die Bestätigung an und erzeuge den Lauf.

Das Portal erzeugt die Datei für den Verband und legt den Ausdruck in Paperless ab.

## Anmeldematrix

Hier legst du je Saison die Abfrage für die [Mannschaftsmeldung](kapitel:tco-mannschaftsmeldung) an: Titel, Frist, Hinweis und die Mannschaften. Die Matrix zeigt danach je Person und Mannschaft fest, Ersatz oder nicht, mit Summen. Angaben auf Papier trägst du hier selbst nach. Mit CSV geht die Matrix nach Excel.

```ablauf
Sportwart: Abfrage öffnen
Mitglied: Teilnahme angeben
Sportwart: Matrix auswerten
Sportwart: In nuLiga melden
```

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Die nuLiga-Datei wird nicht gelesen. | Lade sie neu als CSV herunter. Das Portal liest die Spalten über die Kopfzeile. |
| Die Bestandsmeldung lässt sich nicht erzeugen. | Die Zahlen haben sich seit der Übersicht geändert. Lade die Übersicht neu. |
