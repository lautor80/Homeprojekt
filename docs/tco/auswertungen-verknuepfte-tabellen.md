# Auswertungen über verknüpfte Tabellen (Konzept, Issue #656)

**Stand:** Vorschlag vom 11.12.2026, noch nicht umgesetzt. Klickbares Mockup: Projektablage `Konzepte/auswertungen-656/mockup.html`
(Reiter *Auswertung bauen*, *Datenmodell ansehen*, *Rechte und Freigaben*, *Vorschlag und Alternativen*).

## Wunsch

In den [Auswertungen](auswertungen.md) mit einer Tabelle starten und über mehrere Ebenen weitere Tabellen dazunehmen; die Rechte
für Tabellen und Felder sollen „nachgelagert“ geprüft werden.

## Heute

- Der Designer kann von der Start-Tabelle genau **eine Ebene** weiter, nur in Richtung „gehört zu“ (n:1), Feldbezug `verknuepfung.spalte`
  (`modules/tco/server/werte/abfrage.ts`, `modell.ts`).
- Beziehungen kennt er aus Fremdschlüsseln und `BEKANNT[…].verknuepfungen` (`werte/quellen.ts`). Die Tabellenansicht kennt seit #641
  mehr: Fremdschlüssel **und** fachliche Schlüssel (`ServerModule.tabellenSchluessel`, `server/src/routes/tabellen-fluss.ts`).
- Rechte werden schon bei jedem Rechnen geprüft: Freigabe und Leserecht jeder verwendeten Tabelle (`ohneRecht`), gesperrte Felder,
  Mindestgruppe 3 bei Personenbezug.

## Vorschlag

1. **Mehrere Ebenen „gehört zu“** (n:1), höchstens 3: Feldbezug `a.b.spalte` (alte Bezüge `a.spalte` bleiben gültig). Beispiele:
   Buchung → Konto → Tätigkeitsbereich, Verkauf → Produkt → Rubrik. Keine Vervielfachung von Zeilen.
2. **„Hat viele“** (1:n) nur zusammengefasst, als Unterabfrage je Zeile der Start-Tabelle: Anzahl, Summe, Mittelwert, Minimum, Maximum –
   oder als Filter „hat mindestens einen / keinen“. Ein freier Join würde Zeilen vervielfachen (Mitglied mit 40 Verkäufen und 3 Verträgen
   = 120 Zeilen), Summen und Anzahlen wären falsch.
3. **Ein Beziehungs-Verzeichnis** für Tabellenansicht und Auswertungen (Fremdschlüssel + fachliche Schlüssel + `BEKANNT`), damit nichts doppelt
   gepflegt wird.
4. **Rechte nicht nachgelagert, sondern immer beim Rechnen** – auf jede Tabelle des Pfads ausgedehnt – und schon beim Bauen sichtbar
   (gesperrte Tabellen/Felder grau mit Grund). Mindestgruppe, sobald irgendeine Tabelle auf dem Pfad personenbezogen ist. Gesicherte
   Auswertungen rechnen mit den Rechten des Betrachters.
5. **Freigabe je Bereich** in der Administration; das Leserecht kommt aus der App-Zuordnung der Tabellenansicht (`tabellen-bereiche.ts`).
   Technische Tabellen bleiben ausgeschlossen, Bank-/Kennwortfelder immer gesperrt.

## Alternativen

| Variante | Kurz | Bewertung |
|---|---|---|
| A Frei im Baum | jeder baut seinen Pfad selbst | empfohlen |
| B Datenmodelle | Admin legt feste Verknüpfungen an, alle wählen daraus | einfacher, aber jede neue Frage braucht den Admin |
| A + B | frei bauen, gelungene Pfade als Datenmodell sichern | Stufe 4, optional |
| C Freies SQL | SQL-Eingabe für Admins | Rechte und Feldsperren nicht prüfbar – nicht empfohlen |

## Stufen (Claude-Zeit)

| Stufe | Inhalt | Aufwand |
|---|---|---|
| 1 | mehrere Ebenen n:1, gemeinsames Beziehungs-Verzeichnis, Baum in der Spalte *Daten*, Pfad an jeder Pille | 1,5–2 h |
| 2 | „hat viele“ als zusammengefasster Wert und Filter „hat mindestens einen / keinen“ | 1,5–2 h |
| 3 | Rechte auf dem ganzen Pfad sichtbar, Mindestgruppe über alle Tabellen, Freigabe je Bereich | 1–1,5 h |
| 4 | optional: Datenmodelle sichern und wiederverwenden | 1 h |

## Offene Fragen

1. Reichen 3 Ebenen?
2. Dürfen personenbezogene Tabellen über Verknüpfungen mit dem normalen Leserecht genutzt werden (Mindestgruppe greift), oder braucht es ein eigenes Recht?
3. Freigabe je Bereich automatisch für alle Tabellen mit App-Zuordnung oder weiter Tabelle für Tabelle?
