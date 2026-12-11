# Eigene Werte

Kennzahlen, Diagramme und Tabellen aus freigegebenen Tabellen des Vereins selbst definieren – ohne Programmierung – und in
Präsentationen und Folien der Vorstandssitzungen verwenden.

- App: **TC Oberthal → Vorstand → Auswertungen** (`/tco/auswertungen`, ein Designer zusammen mit den Eigenen Diagrammen – siehe [docs/tco/auswertungen.md](../tco/auswertungen.md); `/tco/eigene-werte` führt dorthin)
- Administration: **Einstellungen → TC Oberthal → Eigene Werte: Datenquellen**
- Code: `modules/tco/server/werte/` (Server), `modules/tco/web/auswertungen/` (Oberfläche, Regeln des Designers in `modules/tco/server/werte/designer.ts`), Migration `modules/tco/server/migrations/134_eigene_werte.sql`
- Tests: `server/test/tco_eigene_werte_logik.test.ts` (ohne Datenbank), `server/test/tco_eigene_werte.test.ts` (Datenbank)

## Bedienung

Seit 09.12.2026 im Designer **Auswertungen**: Felder links anklicken oder auf die Ablagen *Gruppen*, *Werte*, *Filter* ziehen, rechts die Darstellung wählen (siehe [docs/tco/auswertungen.md](../tco/auswertungen.md)). Inhaltlich entsteht ein Eigener Wert weiterhin aus:

1. **Datenquelle** – eine freigegebene Tabelle wählen. Links stehen ihre Felder mit Typ (Zahl, Datum, Text, Ja/Nein) und die
   verknüpften Tabellen (über Fremdschlüssel, im Code hinterlegte Verknüpfungen oder fachliche Schlüssel wie in der Tabellenansicht,
   z. B. Verzehr → Mitglied über `adrnr`) – seit #656 über bis zu **3 Ebenen** (Rechnungsposition › Rechnung › Mitglied).
   Das „+“ an einem Feld legt eine Kennzahl dafür an (Zahl: Summe, sonst Anzahl eindeutig).
2. **Wert**
   - **Kennzahlen** (bis 12): Name, Berechnung (*Anzahl, Summe, Mittelwert, Minimum, Maximum, Anzahl eindeutig*) über ein Feld,
     Einheit, Nachkommastellen; je Kennzahl eigene Filter (Trichter-Knopf) – z. B. „Umsatz Damen“ = Summe Betrag mit Filter Geschlecht = W.
   - **Filter** für alle Kennzahlen: Feld, Operator (=, ≠, <, ≤, >, ≥, enthält, beginnt mit, ist leer, ist nicht leer,
     ist einer von „A; B; C“, *in den letzten n Tagen/Monaten/Jahren*), Wert. Datum als `TT.MM.JJJJ`, Zahlen mit Komma oder Punkt, Ja/Nein als „ja“/„nein“.
   - **Zeitraum**: *Gesamter Bestand*, *Jahr* (das Jahr der Sitzung bzw. das in der Präsentation gewählte Jahr; in der App das Jahr der Vorschau),
     *Letzte 12 Monate* (bis heute) oder *Stichtag* (Jahresende, heute oder festes Datum) – Stichtag zählt den **Bestand**: Datumsfeld ≤ Stichtag und
     „gültig bis“ leer oder danach (Mitglieder: Eintritt/Austritt). Vorgaben der Datumsfelder kommen aus der Quelle.
   - **Gruppierung**: keine, *nach Zeit* (Monat, Quartal, Jahr – lückenlos über den Zeitraum; mit Stichtag der Bestand am Ende jedes Zeitraums)
     oder *nach Feld* (z. B. Geschlecht, Konto, Platz).
   - **Berechnete Felder** (Formeln) aus anderen Kennzahlen, siehe unten.
3. **Ausgabe** mit Live-Vorschau:
   - **Kachel** je Kennzahl: Gesamtwert, Vorjahr und Veränderung, **Ampel** (grün ab / rot bei; ist „grün ab“ ≥ „rot bei“, ist höher besser, sonst niedriger).
   - **Diagramm**: Säulen, Linie oder Kombi (Säulen links, gewählte Kennzahlen als Linie rechts); Reihen je Kennzahl, Kategorien = Gruppen.
   - **Tabelle**: Gruppen × Kennzahlen, auf Wunsch Anteil je Kennzahl und Gesamtzeile.

*Sichern* legt den Wert ab (Name Pflicht). Gesicherte Werte stehen in der Liste der App und im Katalog der Präsentationen.

### Formeln

| Element | Beispiel |
|---|---|
| Bezug auf Kennzahlen | `k1`, `b1` (Id) oder der Name: `Umsatz`, `[Umsatz gesamt]` (mit Leerzeichen in eckigen Klammern) |
| Rechnen | `+ − × ÷` bzw. `+ - * /`, Klammern, Zahlen `1,5` oder `1.5` |
| Vergleich | `=  <>  ≠  <  <=  ≤  >  >=  ≥` → 1 (wahr) / 0 (falsch) |
| `WENN(b; x; y)` | `WENN(k1 > 100; 1; 0)` |
| `RUNDEN(x; n)`, `ABS(x)`, `MIN(a; b; …)`, `MAX(a; b; …)` | `RUNDEN(k1 / k2 * 100; 1)` |
| `VORJAHR(x)` | Wert derselben Gruppe im Vorjahr: `k1 - VORJAHR(k1)` |
| `KUMULIERT(x)` | laufende Summe über die Gruppen (z. B. Monate) |
| `ANTEIL(x)` | Anteil der Gruppe an der Summe in % |

Argumente werden mit `;` getrennt. Ein berechnetes Feld darf nur Kennzahlen und **weiter oben** stehende berechnete Felder verwenden.
Division durch 0 und fehlende Werte ergeben „–“. Gerechnet wird mit einem eigenen Parser (kein `eval`).

## Präsentationen und Folien

Gesicherte Werte erscheinen im Katalog der Präsentationen (`modules/tco/server/praesentation/bausteine.ts`) im Bereich **„Eigene Werte“**:

| Schlüssel | Inhalt |
|---|---|
| `EW_<id>` | Diagramm und Tabelle (nur mit Gruppierung) |
| `EW_<id>_<n>` | Kachel der n-ten Kennzahl (n = 1 … in der Reihenfolge Kennzahlen, berechnete Felder) |

Damit stehen sie in der **Folien-Pflegemaske** der Vorstandssitzungen, im **Sammelkorb** der Präsentationen und als Platzhalter
eigener Vorlagen (`{{EW_7_1}}`, `{{DIAGRAMM:EW_7}}`, `{{TABELLE:EW_7}}`) zur Auswahl. Berechnet wird beim Erzeugen bzw. in der Voransicht
mit dem Jahr der Sitzung bzw. dem gewählten Jahr und **mit den Rechten des Betrachters** (Anfragekontext `aktuelleAnfrage()` in
`server/src/kontext.ts`): Wer die Datenquelle nicht lesen darf, sieht den Wert nicht im Katalog; in einer vorhandenen Folie steht statt
der Werte „Keine Berechtigung für die Datenquelle …“.

Kennzahlen und berechnete Felder von Eigenen Werten **mit Gruppierung nach Zeit** stehen außerdem als Reihen im
**Diagramm-Baukasten** zur Verfügung (eigene Diagramme mit mehreren Reihen, Achsen, Vorjahr, Ziellinie – Schlüssel `ED_<id>`,
siehe [docs/baukasten/README.md](../baukasten/README.md)).

Technik: Wo bisher `DIAGRAMME[key]`/`TABELLEN[key]` synchron nachgeschlagen wurden, gibt es die asynchronen Nachschlagefunktionen
`diagrammDef(db, key)` und `tabelleDef(db, key)` (Folien) bzw. `ewKoepfe(db, keys)` (Folienplan des Sammelkorbs); `reihenStil` nimmt die
Beschreibung als viertes Argument. Die Brücke zu den Eigenen Werten steht in `werte/katalog.ts`.

## Rechte und Funktionsschalter

| Recht | Wirkung |
|---|---|
| `tco.werte:display` | App öffnen, gesicherte Werte ansehen und berechnen, Vorschau – nur für Quellen, deren **Leserecht** man hat |
| `tco.werte:edit` | Eigene Werte anlegen, ändern, löschen (setzt das Leserecht der Quelle voraus) |
| `tco.werte:admin` | Datenquellen freigeben/sperren, Leserecht wählen, Felder sperren, Feldtexte |

Leserechte der anfangs freigegebenen Quellen: Mitglieder `tco.mitglieder:display`, Hallenbuchungen `tco.halle:display`,
Finanzbuchungen `tco.fi:display`, Clubhaus-Umsätze `tco.clubhaus:display`, Verkäufe (Verzehr) `tco.verzehr:display`,
Trainingsstunden `tco.jt:display`. In Präsentationen und Folien genügt das Leserecht der Quelle (ohne `tco.werte:display`).

Migration 134 vergibt `tco.werte:display` und `tco.werte:edit` an alle Rollen mit `tco.vorstand:edit` (Vorstand), `tco.werte:display`
und `tco.werte:admin` an Rollen mit `tco.stammdaten:edit`.

Funktionsschalter (*Einstellungen → Funktionen*, App *Eigene Werte*): die App selbst, **Eigene Werte in Präsentationen und Folien**
(`tco.werte.praesentation` – abgeschaltet keine EW-Schlüssel im Katalog), **Eigene Werte definieren** (`tco.werte.definieren`, Recht
`tco.werte:edit`), **Datenquellen freigeben** (`tco.werte.datenquellen`, Recht `tco.werte:admin`).

## Datenquellen und Datenschutz

- **Verzeichnis** (`werte/verzeichnis.ts`): alle Tabellen des Schemas `tco` automatisch aus `information_schema` (Spalten und Typen)
  und `pg_constraint` (Fremdschlüssel). Bekannte Tabellen haben sprechende Namen, Feldtexte, Leserecht, Personenbezug, Vorgabe-Datumsfelder
  und berechnete Felder im Code (`werte/quellen.ts`, z. B. Mitglieder: *Alter am Bezugstag*, *Geburtsjahr*; Hallenbuchungen: *Stunden*, *Wochentag*;
  Clubhaus: *Rohertrag*). Freigaben stehen in `tco.werte_quellen`.
- **Anfangs freigegeben:** Mitglieder, Hallenbuchungen, Finanzbuchungen, Clubhaus (Umsätze je Monat, Verkäufe), Trainingsstunden.
  Alle anderen Tabellen erscheinen in der Administration als „gesperrt“ und lassen sich mit einem Leserecht freigeben.
- **Gesperrte Felder:** immer (nicht freigebbar) – IBAN, BIC, Bankleitzahl/Konto, Kontoinhaber, Mandate, Kennwörter/Hashes, Tokens,
  Schlüssel; vorgabemäßig (freigebbar) – E-Mail, Telefon, Anschrift, Vor- und Nachname, Notizen/Bemerkungen/Freitexte; bei Mitgliedern
  zusätzlich Geburtsdatum (Alter und Geburtsjahr bleiben verwendbar), abweichender Zahler, Mitgliedsnummer.
- **Mindestgruppe** (personenbezogene Quellen – Mitglieder, Verzehr, Hallenbuchungen, Trainingsstunden und Tabellen mit `adrnr`):
  es gibt nie Einzelzeilen, nur Kennzahlen über Gruppen. Gruppen mit 1 oder 2 Personen werden bei Gruppierung nach Feld zu
  „weniger als 3 Personen“ zusammengefasst (hat auch diese Sammelgruppe weniger als 3 Personen, entfällt sie), bei Gruppierung nach Zeit
  ausgeblendet. Der Gesamtwert entfällt, wenn er auf weniger als 3 Personen beruht oder eine Gruppe ganz entfallen ist (sonst ließe sie sich
  als Differenz errechnen). Gezählt werden verschiedene Personen (`count(distinct …)` über die Personenspalte).

## Sicherheit des Abfragebaus

`werte/abfrage.ts` baut aus der Definition SQL-Text und Parameter – ohne Datenbank und vollständig getestet:

- nur Tabellen und Felder aus dem Verzeichnis, nur freigegeben bzw. nicht gesperrt; Bezeichner aus dem Systemkatalog, zusätzlich gequotet;
- alle Werte (Filter, Zeitraum, Stichtag, Listen) als Parameter mit festem Typ (`$n::date`, `$n::numeric`, …);
- Operatoren, Berechnungen, Zeiteinheiten aus festen Listen; Feldbezüge nur `spalte` oder ein Pfad `verknuepfung.….spalte` mit höchstens
  3 Verknüpfungen (`MAX_EBENEN`, geprüft per Muster und Schritt für Schritt gegen das Verzeichnis);
- Verknüpfungen nur „gehört zu“ (n:1) entlang erkannter Fremdschlüssel, der im Code hinterlegten Verknüpfungen oder fachlicher Schlüssel
  (`ServerModule.tabellenSchluessel`, dieselbe Liste wie die Beziehungsgrafik der Tabellenansicht) – Letztere nur, wenn die Zielspalte
  eindeutig ist (Primärschlüssel oder eindeutiger Index), damit sich keine Zeilen vervielfachen; Schlüssel werden als Text verglichen;
- „hat viele“ (1:n, Umkehrung der Verknüpfungen) nur als Unterabfrage je Zeile der Datenquelle (Kennzahl mit `ueber` = `tabelle.spalte`,
  `innen` = Berechnung je Zeile, `funktion` = Zusammenfassung; Funktion `VERBLEIB` mit `jahre`: Anteil je Jahrgang der Gruppierung nach Zeit) bzw. als `exists` (Filter `HAT`/`HAT_NICHT` mit `bedingungen`) – nie als Join;
- jede Tabelle auf dem Pfad muss freigegeben sein, der Betrachter braucht ihr Leserecht, ihre Felder dürfen nicht gesperrt sein;
  ist eine Tabelle des Pfads personenbezogen, gilt die Mindestgruppe – außer die Definition hat `einzeln: true` **und** der Betrachter das
  Recht `tco.werte:einzeln` (#656; dann Hinweis im Ergebnis); der Designer zeigt gesperrte Wege mit Grund (`gesperrt` in `/quellen`);
- Ausführung (`werte/rechnen.ts`) in einer eigenen Transaktion mit `set transaction read only` und `set local statement_timeout = '5s'`;
  höchstens 500 Gruppen.

## API (`/api/m/tco/werte/…`)

| Methode | Pfad | Recht |
|---|---|---|
| GET | `/quellen`, `/quellen/:tabelle` | `tco.werte:display` + Leserecht |
| GET | `/definitionen`, `/definitionen/:id`, `/definitionen/:id/ergebnis?jahr=` | `tco.werte:display` + Leserecht |
| POST | `/vorschau` (`{ definition, jahr }`) | `tco.werte:display` + Leserecht |
| POST, PUT, DELETE | `/definitionen`, `/definitionen/:id` | `tco.werte:edit` + Leserecht |
| GET, PUT | `/datenquellen`, `/datenquellen/:tabelle` | `tco.werte:admin` |
| GET, POST, DELETE | `/modelle`, `/modelle/:id` – Datenmodelle: Start-Tabelle + Wege (`pfade`), gleicher Name ersetzt (#656) | GET `tco.werte:display`, sonst `tco.werte:edit` |
| POST | `/datenquellen/bereich` – alle Tabellen eines Bereichs (`bereich`, optional `app`) mit dem Anzeigerecht der App freigeben (#656) | `tco.werte:admin` |

Änderungsbelege: Objekte *Eigener Wert (Definition)* (`WERTE_DEF`) und *Eigene Werte: Freigabe einer Datenquelle* (`WERTE_QUELLE`).
