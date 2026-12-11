# Diagramm-Baukasten

Eigene Diagramme aus mehreren Reihen zusammenstellen – aus **Eigenen Werten** (Kennzahlen und berechnete Felder mit
Gruppierung nach Zeit) und aus **Monatsreihen der Vereinsübersicht** (Katalog der Präsentationen) – und in Präsentationen
und Folien der Vorstandssitzungen verwenden. Dazu „Aus Excel einfügen“: eine kopierte Tabelle direkt als Diagramm auf eine Folie.

- App: **TC Oberthal → Vorstand → Auswertungen** (`/tco/auswertungen`; Diagramm-Extras und „Weitere Quelle dazunehmen“ im Designer – siehe [docs/tco/auswertungen.md](../tco/auswertungen.md); `/tco/diagramm-baukasten` führt dorthin)
- Code: `modules/tco/server/baukasten/` (Server), `modules/tco/web/auswertungen/` (Oberfläche; „Aus Excel einfügen“ in `modules/tco/web/baukasten/ExcelDialog.tsx`), Migration `modules/tco/server/migrations/135_diagramm_baukasten.sql`;
  PowerPoint `aufbauFuellen` in `modules/tco/server/praesentation/pptx.ts`, Voransicht `BaukastenDiagramm` in `modules/tco/web/folien/FolienDiagramm.tsx`
- Tests: `server/test/tco_diagramm_baukasten_logik.test.ts` (ohne Datenbank), `server/test/tco_diagramm_baukasten.test.ts` (Datenbank, Testdaten 2094)

## Bedienung

Seit 09.12.2026 im Designer **Auswertungen**: Ein Eigenes Diagramm entsteht dort, sobald eine Auswertung Diagramm-Extras oder Reihen anderer Quellen bekommt – mit `basis` = Id des Eigenen Werts (Reihen `EW:<basis>:<k>`; in der ungesicherten Voransicht `BASIS:<k>`). Die Einstellungen sind dieselben wie unten beschrieben:

1. **Titel** des Diagramms (erscheint in Folien und im Katalog).
2. **Reihen** (bis 8): unten „Reihe hinzufügen …“ – die Liste zeigt nur Reihen, deren Quelle man lesen darf, mit Bereich und Einheit.
   Je Reihe:
   - Schalter **an/aus** (ausgeschaltete Reihen bleiben in der Definition),
   - eigener **Name** (leer = Name der Quelle),
   - **Linie** oder **Säule**,
   - **L/R** – linke oder rechte Achse,
   - **Farbe** aus der Palette der Vereinsübersicht: Blau `#0070F2`, Orange `#E76500`, Grün `#188918`, Rot `#BB0000`, dazu Lila `#7800A4` und Petrol `#00A3A3`,
   - **gestrichelt**.
3. **Zeitraum**: *Jahr* (in Folien das Jahr der Sitzung bzw. in Präsentationen das gewählte Jahr; in der App das Jahr der Voransicht),
   *Letzte 12 Monate* oder *Letzte 24 Monate* (jeweils bis heute, einschließlich des laufenden Monats) oder *Letzte 2 … 10 Jahre*
   (`JAHRE2` … `JAHRE10`: Januar des ersten bis Dezember des Jahres – Folie: Jahr der Sitzung, Cockpit/Präsentation: gewähltes Jahr,
   App: Jahr der Voransicht; die Werte werden je Kalenderjahr gerechnet, Jahre ohne Daten bleiben leer bzw. 0).
   **Raster**: Monat, Quartal, Jahr – bei Quartal/Jahr beginnt der Zeitraum am Anfang des ersten Quartals bzw. Jahres.
4. **Optionen**: *Werte zeigen* (Zahlen an Punkten und Säulen), *Vorjahr gestrichelt* (je Linie eine zusätzliche gestrichelte Reihe
   „… Vorjahr“ in derselben Farbe und an derselben Achse), *Säulen stapeln*, *Ziellinie* (Wert, Achse L/R, Beschriftung; konstante,
   gestrichelte graue Linie ohne Punkte).
5. Voransicht: **Legende anklicken** blendet eine Reihe aus und wieder ein; **Tooltip** mit dem Wert beim Zeigen auf Punkt oder Säule.
   **Werte als Tabelle** zeigt Zeitraum × Reihen (mit Einheit). **Sichern** legt die Definition ab; danach **Auf Folie** (wie „Zur Folie“:
   Sitzung, TOP, Layout wählen) mit `schluessel: ED_<id>`.

### Raster: Bestand und Fluss

| Quelle | Monat | Quartal / Jahr |
|---|---|---|
| Katalog-Reihe, **Bestand** (Mitglieder, Kontostand, Geldbestand laut Plan, aufgelaufene Plan-/Ist-Ausgaben) | Monatswert | **letzter** vorhandener Monat des Zeitraums (am Ende der Achse höchstens bis heute) |
| Katalog-Reihe, **Fluss** (Eintritte, Austritte, Einnahmen, Ausgaben, Clubhaus-Umsatz/Rohertrag) | Monatswert | **Summe** der Monate |
| Eigener Wert | gerechnet von den Eigenen Werten selbst mit Gruppierung = Raster, je Kalenderjahr – also mit deren Regeln: *Stichtag* = Bestand am Ende jedes Zeitraums, Mittelwerte/Formeln je Zeitraum, Mindestgruppe (Zeiträume mit 1–2 Personen bleiben leer) | ebenso |

Der Zeitraum des Eigenen Werts wird dafür ersetzt: *Stichtag* bleibt Stichtag (Bestand am Ende jedes Zeitraums), alles andere gilt als
Kalenderjahr; Filter, Kennzahlen und Datumsfelder bleiben. Verfügbare Katalog-Reihen stehen in `KATALOG_REIHEN` (`baukasten/modell.ts`).

### Darstellungsregeln (Voransicht und PowerPoint gleich)

- **Säulen an der rechten Achse werden als Linie gezeichnet** (Hinweis in der App). Grund: Ein zweiter Säulenblock auf der Sekundärachse
  liegt in PowerPoint *über* den Säulen der linken Achse (keine Gruppierung über Achsen hinweg) und verdeckt sie.
- Liegt keine Reihe an der linken Achse, rückt alles nach links (eine Sekundärachse ohne Hauptachse gibt es nicht).
- Die Ziellinie liegt nur dann rechts, wenn dort auch eine Reihe liegt.
- Stapeln wirkt nur bei mindestens zwei Säulenreihen; Vorjahr nur für Linien.
- Art im Katalog: nur Linien → `LINIE`, nur Säulen → `SAEULEN`, sonst (gemischt, rechte Achse, Ziellinie zu Säulen) → `KOMBI`.
- Fehlende Werte (z. B. Kontostand künftiger Monate) sind Lücken: in der Voransicht unterbrochene Linie, in PowerPoint kein Punkt (`dispBlanksAs gap`).

## PowerPoint

Für `ED_<id>` (und jedes Diagramm mit `Diagramm.aufbau`) baut `aufbauFuellen` die Zeichenfläche des Vorlagen-Diagramms neu auf;
Achsenformat, Legende und Rahmen der Vorlage bleiben. Genutzt wird die Variante zur Art (in Folien: „Z Diagramm Kombi/Linie/Saeulen“
von `folien-erzeugen.cjs`, die Vorlage reicht – sie musste nicht neu erzeugt werden):

| Teil | XML |
|---|---|
| Säulen (linke Achse) | `<c:barChart>` auf den Hauptachsen; gestapelt `<c:grouping val="stacked"/>` + `<c:overlap val="100"/>`, sonst `clustered` |
| Linien links | `<c:lineChart>` auf den Hauptachsen |
| Linien rechts | `<c:lineChart>` auf der Sekundärachse (Werteachse `axPos r`, `crosses max`; Kategorienachse `delete 1`) – aus der Vorlage (Kombi) oder, wenn sie fehlt (Linien-/Säulenvorlage, Sammelkorb, eigene Vorlagen), aus den Hauptachsen abgeleitet |
| Werte zeigen | je Reihe `<c:dLbls>` mit `<c:showVal val="1"/>` (Säulen `outEnd`, gestapelt `ctr` weiß, Linien `t` in Reihenfarbe; Nullen ausgeblendet) |
| Ziellinie | konstante Linienreihe, `prstDash dash`, `<c:marker><c:symbol val="none"/>`, Beschriftung `<c:dLbls><c:delete val="1"/>` |
| Vorjahr | eigene Linienreihe mit `prstDash dash` in der Farbe der Reihe |

Nicht genutzte Achsen fallen weg; `idx`/`order` laufen über alle Blöcke; die eingebettete Tabelle wird wie bei allen Diagrammen entfernt.
Farben setzt bei Baukasten-Diagrammen nicht mehr `reihenFarben`, sondern der Aufbau selbst.

## Präsentationen und Folien

Gesicherte Diagramme stehen im Katalog der Präsentationen (`praesentation/bausteine.ts`, Brücke `baukasten/katalog.ts`) im Bereich
**„Eigene Diagramme“** unter `ED_<id>` – in der Folien-Pflegemaske, im Sammelkorb (Kombi kommt dort wie bisher auf den Säulen-Baustein,
der Aufbau baut die Achsen trotzdem richtig), bei „Zur Folie“/„Auf Folie“ und als Platzhalter `{{DIAGRAMM:ED_<id>}}` eigener Vorlagen.
**Gespeichert wird nur die Definition**; beim Erzeugen und in jeder Voransicht werden die Werte frisch berechnet – mit dem Jahr der Sitzung
bzw. dem gewählten Jahr und **mit den Rechten des Betrachters**: Wer eine eingeschaltete Reihe nicht lesen darf, sieht das Diagramm nicht
im Katalog; in einer vorhandenen Folie steht statt der Werte „Keine Berechtigung für die Reihe …“.

## Aus Excel einfügen

Knopf **Aus Excel einfügen** in der Liste: Bereich in Excel (oder LibreOffice, Google Tabellen) kopieren und einfügen.

- erste Zeile Kopf (erste Zelle = Titel, falls keiner eingegeben ist; dann die Namen der Reihen), erste Spalte Kategorien;
- Zahlen in deutscher Schreibweise: `1.234,5`, `-12,5 %`, `1.000 €`, `(3,5)` = −3,5; `1.5` gilt als 1,5, `1.234` als 1234;
- leere Zellen am Ende einer Reihe lassen die Linie enden, davor zählen sie 0; Texte statt Zahlen werden gemeldet (zählen 0);
- höchstens 120 Kategorien (die letzten) und 8 Reihen (die ersten); Darstellung automatisch (bis 12 Kategorien Säulen, sonst Linie),
  Säulen, Linie oder Kombi (erste Reihe Säulen links, weitere Linien rechts).

Das Ergebnis ist ein **Festwerte-Diagramm** (`FolieDiagrammDaten`, Stand heute, Quelle „Diagramm-Baukasten (aus Excel)“), das mit
**Auf Folie** in einen TOP einer offenen Sitzung kommt. Parser: `baukasten/excel.ts` (ohne Datenbank, auch von der Oberfläche genutzt).

## Rechte und Funktionsschalter

| Recht | Wirkung |
|---|---|
| `tco.baukasten:display` | App öffnen, gesicherte Diagramme ansehen, Voransicht – nur Reihen aus Quellen, deren Leserecht man hat |
| `tco.baukasten:edit` | Diagramme anlegen, ändern, löschen (setzt das Leserecht aller Reihen voraus) |
| `tco.baukasten:excel` | „Aus Excel einfügen“ (die Folie anlegen zusätzlich mit `tco.vorstand:folie` und `tco.vorstand:edit`) |

Leserechte der Reihen: Mitglieder `tco.mitglieder:display`, Finanzen `tco.fi:display`, Haushaltsplan `tco.haushalt:display`,
Clubhaus `tco.clubhaus:display`; Eigene Werte: Leserecht ihrer Datenquelle (siehe [docs/werte/README.md](../werte/README.md)).
In Präsentationen und Folien genügen die Leserechte der Reihen (ohne `tco.baukasten:display`).

Migration 135 vergibt alle drei Rechte an die Rollen mit `tco.vorstand:edit` (wie bei den Eigenen Werten).

Funktionsschalter (*Einstellungen → Funktionen*, App *Diagramm-Baukasten*): die App selbst, **Eigene Diagramme in Präsentationen und Folien**
(`tco.baukasten.praesentation` – abgeschaltet keine ED-Schlüssel im Katalog; Folien zeigen „gibt es nicht“), **Eigene Diagramme anlegen**
(`tco.baukasten.definieren`, Recht `tco.baukasten:edit`), **Aus Excel einfügen** (`tco.baukasten.excel`, Recht `tco.baukasten:excel`).

## API (`/api/m/tco/baukasten/…`)

| Methode | Pfad | Recht |
|---|---|---|
| GET | `/reihen` | `tco.baukasten:display` (Liste nach Leserechten gefiltert) |
| GET | `/diagramme`, `/diagramme/:id` | `tco.baukasten:display` + Leserecht aller eingeschalteten Reihen |
| POST | `/vorschau` (`{ titel, definition, jahr }` → `{ diagramm, tabelle }`) | `tco.baukasten:display` + Leserecht |
| POST, PUT, DELETE | `/diagramme`, `/diagramme/:id` | `tco.baukasten:edit` + Leserecht aller Reihen |

Definition (`tco.baukasten_diagramme.definition`, `baukasten/modell.ts`):
`{ reihen: [{ id: 'EW:<id>:<k1|b1>' | 'KAT:<SCHLUESSEL>:<n>', name, an, typ: 'linie'|'saeulen', achse: 'L'|'R', farbe: '#RRGGBB', gestrichelt }],
zeitraum: 'JAHR'|'LETZTE12'|'LETZTE24'|'JAHRE2' … 'JAHRE10', raster: 'MONAT'|'QUARTAL'|'JAHR', werte, vorjahr, stapeln, ziel: { wert, achse, text } | null }`.
Änderungsbelege: Objekt *Diagramm-Baukasten: eigenes Diagramm* (`BAUKASTEN_DIA`).
