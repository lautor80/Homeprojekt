# Auswertungen als Ablauf (Workflow-Editor, Issue #704)

Status: **Stufen L1, L2 und L3 fertig** (12.12.2026). Torsten hat die **freie Leinwand in Schritten** gewählt (statt der geführten
Flussgrafik). Mockup im Projektordner `Konzepte/workflow-704/`, Bilder der Umsetzung unter `Screenshots/ablauf-704/`.

## Bedienung (Stufe L1)

Im Designer (Vorstand → Auswertungen) oben **Formular | Ablauf** umschalten; die Wahl merkt sich der Browser. Beide Ansichten
bearbeiten dieselbe Auswertung.

- **Leinwand** (React Flow): Spalten *Tabellen* (Start, „gehört zu“, „hat viele“) → *Filter* über *Gruppieren* → *Werte*
  (je Kennzahl und Berechnung ein Knoten) → *Ergebnis*. Gestrichelte Pfeile zeigen, aus welcher verknüpften Tabelle ein Feld in
  Filter, Gruppe oder Wert fließt. Chips im Knoten = verwendete Felder bzw. Einstellungen.
- **Knoten anklicken**: Rechts erscheinen dessen Einstellungen mit denselben Bausteinen wie im Formular – Tabellen-Knoten zeigen
  Datenquelle, Felder und Datenbaum; Werte-, Gruppen- und Berechnungs-Knoten öffnen ihre Pille direkt; der Ergebnis-Knoten zeigt
  Darstellung und Zeitraum. Darunter immer die Live-Vorschau.
- **Frei verschieben** (Maus/Touch), Zoom und *Einpassen* unten rechts, **Anordnen** setzt die automatische Anordnung zurück. Die
  Lage wird mit der Auswertung gesichert (`definition.ablauf.pos`), rechnet aber nicht mit.
- **Schritt** fügt hinzu: Filter, Wert, Berechnung direkt; *Gruppieren*, *Gehört zu* und *Hat viele* führen zum passenden Knoten
  (Datenbaum) – verknüpft wird nur über die bekannten Beziehungen.
- **Handy** (bis 700 px): Knoten untereinander, die Seite scrollt normal (kein Verschieben/Zoomen auf der Leinwand).
- **Verbindungen ziehen (L2)**: Am blauen Punkt rechts einer Tabelle ziehen –
  - auf *Filter*, *Gruppieren* oder einen *Wert*: Feld der Tabelle wählen (neuer Filter, Gruppe, Feld des Werts). Aus einer Tabelle
    „hat viele“: neuer Wert je Zeile zusammengefasst bzw. Filter „hat Einträge“.
  - ins Leere: verknüpfte Tabellen dieser Tabelle wählen (nur bekannte Beziehungen, gesperrte grau mit Grund; ab der Start-Tabelle
    auch „hat viele“).
  - Was nicht geht, sagt ein Hinweis: Tabelle an Tabelle (nur über Beziehungen), an Ergebnis oder Berechnung, „hat viele“ an Gruppe
    (würde mehrfach zählen), Verbindungen ab Filter/Gruppe/Wert.
- **Feldhaken (L2)**: *Felder (n)* im Tabellen-Knoten aufklappen; Haken setzen legt das Feld dort ab, wo es meist hingehört (wie
  Anklicken im Formular), Haken entfernen nimmt es überall heraus (Kennzahlen darüber fallen weg, die letzte wird „Anzahl“).
- **Ergebnis „Liste“ (L3)**: Unter *Darstellung* (Ergebnis-Knoten oder Formular) **Liste** wählen. Statt zusammenzufassen zeigt
  die Auswertung einzelne Zeilen mit den gewählten **Spalten** (bis 12, auch aus „gehört zu“-Tabellen), sortierbar nach einem Feld
  (auf-/absteigend), höchstens 500 Zeilen (mit Hinweis, wenn abgeschnitten). Spalten kommen per Feldhaken, Anklicken eines Felds,
  Verbindung Tabelle → Ergebnis oder über die Spaltenliste; Gruppe und Werte zählen bei einer Liste nicht. Beim Umschalten schlägt
  das Portal Gruppenfeld und Kennzahl-Felder als Spalten vor. Die Liste geht wie jede Tabelle in Cockpits, auf Folien (Tabelle)
  und in den CSV-Export.
- **Rechte bei Listen**: Sobald eine beteiligte Tabelle Personenbezug hat, zeigt der Server die Liste nur, wenn an der Auswertung
  *Einzelwerte* eingeschaltet ist **und** der Betrachter das Recht `tco.werte:einzeln` hat; sonst erscheint ein Hinweis statt der
  Zeilen. Leserecht und Freigabe der Tabellen prüft der Server wie immer bei jeder Berechnung.
- Knoten löschen per Taste gibt es nicht (Löschen über das × der Pille rechts).

Code: `modules/tco/server/werte/ablauf.ts` (Knoten/Kanten/Anordnung aus der Definition, ohne Abhängigkeiten),
`modules/tco/web/auswertungen/Ablauf.tsx` (Leinwand, wird erst beim Umschalten geladen), Test
`server/test/tco_auswertungen_ablauf.test.ts`.

## Wunsch

Berichte und Auswertungen in einem Ablauf-Editor wie n8n bauen: Jeder Knoten ist eine Tabelle, im Knoten (oder im Detail) werden die
am Ende benötigten Felder gewählt. Am Ende steht ein Wert oder eine Tabelle, die Kacheln und Listen füllt. Das Übergabeformat an die
bestehende Auswertung schlägt Claude vor.

## Was es schon gibt

- **Auswertungen-Designer** (`modules/tco/web/auswertungen`, Regeln `modules/tco/server/werte/designer.ts`) mit Datenbaum über
  verknüpfte Tabellen bis 3 Ebenen, „hat viele“ zusammengefasst, Rechte auf dem ganzen Pfad, Datenmodelle, Verbleib (#656).
- **Engine** `werte/abfrage.ts`, `formel.ts`, `ergebnis.ts`: rechnet aus *einer* Definition (Quelle → Filter → Gruppe → Kennzahlen →
  berechnete Felder → Ausgabe Kachel/Diagramm/Tabelle).
- **Flussgrafik** (`web/src/components/Flussgrafik.tsx`, #641): Knoten-und-Pfeil-Darstellung mit Zoom und automatischer Anordnung.
- **n8n** läuft für Abläufe zwischen Systemen (Mail, Paperless, Clubhaus-Produktliste).

## Hinterfragt

1. **Ein zweiter Designer?** Nein. Die Definition ist bereits ein Ablauf (Quelle → … → Ausgabe). Der Ablauf wird eine **zweite Ansicht
   derselben Auswertung** mit Umschalter *Formular ⇄ Ablauf*. Jede bestehende Auswertung lässt sich sofort als Ablauf öffnen.
2. **Frei wie n8n?** Nein. Freie Verbindungen zwischen Tabellen führen zu Doppelzählungen (1:n-Joins) und zu Wegen an Rechten vorbei.
   Das „+“ bietet nur sinnvolle nächste Schritte an, die Anordnung macht das Portal, genau ein Start und ein Ergebnis.
3. **Auswertungen in n8n bauen?** Nein. n8n kennt weder Leserechte, Freigaben noch Mindestgruppe.
4. **„Listen füllen“** ist neu: Heute fasst eine Auswertung immer zusammen. Eine Liste einzelner Zeilen aus personenbezogenen Tabellen
   zeigt Einzelpersonen und braucht deshalb das Recht *Einzelwerte sehen* (`tco.werte:einzeln`).

## Übergabeformat

Keine neue Engine, kein neues Format: Der Ablauf schreibt die vorhandene Definition (`EW_<id>`, Schema `werte/schema.ts`). Feldbezüge
über Verknüpfungen bleiben Pfade wie `rgkopf.mitglieder.name`. Neu und optional nur:

- `ablauf` – reine Anzeige (Notizen je Knoten, eingeklappte Knoten); die Knoten werden aus der Definition abgeleitet.
- ab W2 `ausgabe.art = "LISTE"` mit `ausgabe.spalten` (Feldbezüge), `sortierung`, höchstens 500 Zeilen.

Damit wirken Kacheln (`EW_<id>_<n>`), Cockpits, Folien, Abos und CSV-Export ohne Änderung.

## Knoten

| Knoten | entspricht in der Definition |
|---|---|
| Start · Tabelle (mit Feldhaken) | `quelle` |
| Gehört zu … (n:1, bis 3 Ebenen) | Pfad in Feldbezügen |
| Hat viele … (zusammengefasst) | `kennzahlen[].ueber` / Filter `HAT` |
| Filter | `filter`, `zeitraum` |
| Gruppieren | `gruppierung` |
| Werte / Berechnung / Verbleib | `kennzahlen`, `berechnet` |
| Ergebnis | `ausgabe`, `einzeln` |

Ein Feldhaken legt das Feld dort ab, wo es meist hingehört (gleiche Regel wie das Anklicken im Designer).

## Stufen freie Leinwand (Entscheidung Torsten 12.12.2026)

- **L1** ✓ Leinwand mit Knoten aus der Auswertung, frei verschiebbar, Einstellungen per Klick, Umschalter Formular/Ablauf.
- **L2** ✓ Verbindungen selbst ziehen – das Portal prüft jede Verbindung (nur bekannte Beziehungen, 1:n nur zusammengefasst, gesperrte
  Tabellen mit Grund) –, Feldhaken im Tabellen-Knoten.
- **L3** ✓ Ergebnis *Liste* (Zeilen mit gewählten Spalten) für Cockpits, Folien, CSV; Personenbezug nur mit `tco.werte:einzeln`.
- optional: zweite Quelle über die Zeitachse, Auswertung als Start einer anderen.

Schutz bleibt in allen Stufen: Rechte, Freigabe und Mindestgruppe prüft der Server bei jeder Berechnung; freie 1:n-Joins gibt es nicht.

## Ursprüngliche Stufen (Konzept, Claude-Arbeitszeit)

- **W1** Ablauf-Ansicht: Knoten aus der Definition, „+“-Auswahl, Einstellungen über die vorhandenen Dialoge, Feldhaken im
  Tabellen-Knoten, Live-Vorschau, Flussgrafik um Auswahl und „+“ erweitert, Handy untereinander – 2–2,5 h
- **W2** Ergebnis *Liste* mit Rechteprüfung, Cockpit-Kachel Liste, Tabellen-Folie, CSV – 1,5–2 h
- **W3** optional: zweite Quelle über die Zeitachse als Knoten, Ergebnis einer Auswertung als Start einer anderen – 2–3 h

Empfehlung W1 + W2 (3,5–4,5 h). Alternative: freie Leinwand mit React Flow (MIT) näher am n8n-Look, +1 h und neue Abhängigkeit.
