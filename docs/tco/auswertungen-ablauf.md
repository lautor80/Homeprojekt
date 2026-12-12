# Auswertungen als Ablauf (Workflow-Editor, Issue #704)

Status: **Konzept** (12.12.2026), wartet auf Torstens Entscheidung. Mockup mit Bildern im Projektordner
`Konzepte/workflow-704/` (mockup.html, 01–05 als PNG).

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

## Stufen (Claude-Arbeitszeit)

- **W1** Ablauf-Ansicht: Knoten aus der Definition, „+“-Auswahl, Einstellungen über die vorhandenen Dialoge, Feldhaken im
  Tabellen-Knoten, Live-Vorschau, Flussgrafik um Auswahl und „+“ erweitert, Handy untereinander – 2–2,5 h
- **W2** Ergebnis *Liste* mit Rechteprüfung, Cockpit-Kachel Liste, Tabellen-Folie, CSV – 1,5–2 h
- **W3** optional: zweite Quelle über die Zeitachse als Knoten, Ergebnis einer Auswertung als Start einer anderen – 2–3 h

Empfehlung W1 + W2 (3,5–4,5 h). Alternative: freie Leinwand mit React Flow (MIT) näher am n8n-Look, +1 h und neue Abhängigkeit.
