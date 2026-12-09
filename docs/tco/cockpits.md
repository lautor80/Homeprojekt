# Cockpits

fertig (Menü TC Oberthal → **Cockpits**, `/tco/cockpits`; Rechte `tco.cockpit:display` ansehen, `tco.cockpit:edit` anlegen/teilen – Migration `171_cockpits.sql` gibt *ansehen* allen Rollen mit „Vereinsübersicht anzeigen“ und *pflegen* allen Rollen mit „Eigene Werte definieren“; Code `modules/tco/server/cockpit`, `modules/tco/web/cockpit`; BI-Stufe B1, 09.12.2026): eigene Übersichten aus **Bausteinen** des Katalogs der Präsentationen – Kennzahlen, Diagramme und Tabellen der Vereinsübersicht und der Finanzberichte sowie **Auswertungen** (Eigene Werte `EW_…`, Eigene Diagramme `ED_…`).

**Ansehen:** Cockpit oben wählen (wird gemerkt), **Jahr** gilt für alle Bausteine (wird für die Sitzung gemerkt). Raster aus vier Spalten, Breite je Baustein ¼, ½, ¾ oder ganz; Tablet zwei Spalten, Handy eine. Kennzahlen springen wie in der Vereinsübersicht in ihre App. Tabellen erscheinen auf dem Handy als Karten.

**Bearbeiten** (*Neues Cockpit*, *Bearbeiten*, *Kopieren*): links der Katalog nach Art (Kennzahlen, Diagramme, Tabellen) und Bereich, mit Suche – anklicken hängt an, Ziehen setzt an eine Stelle. Bausteine per Ziehen oder Pfeil verschieben, Breite wählen, entfernen (höchstens 40). *Für alle freigeben* macht das Cockpit für jeden mit „Cockpits ansehen“ sichtbar; geteilte Cockpits darf jeder mit Pflegerecht ändern, privat machen kann es nur der Besitzer.

**Rechte je Baustein:** Jeder Baustein zeigt nur, was der Betrachter sehen darf – Bereiche der Vereinsübersicht über ihr Bereichsrecht (`tco.dashboard:mitglieder`, `…:finanzen`, `…:clubhaus`, `…:jugend`, `…:halle`, `…:instandhaltung`, `…:benutzer` für „Portal“), Eigene Werte/Diagramme über das Leserecht ihrer Quellen, „Einnahmen und Ausgaben“ über das Recht der App. Sonst steht im Baustein ein Hinweis; der Katalog beim Bearbeiten zeigt solche Bausteine gar nicht.

**Server:** `GET /cockpits`, `GET /cockpits/katalog`, `GET/POST/PUT/DELETE /cockpits/:id`, `POST /cockpits/inhalt` (Bausteine berechnen – die Oberfläche lädt Kennzahlen zusammen und jedes Diagramm/jede Tabelle einzeln). Diagramme über `katalogDiagramm` (`praesentation/folien.ts`, dieselbe Darstellung wie in Folien). Gespeichert wird nur der Aufbau (`tco.cockpits`, Änderungsbeleg `COCKPIT`).

Tests `server/test/tco_cockpits_logik.test.ts` (ohne Datenbank) und `server/test/tco_cockpits.test.ts`.

## Standard-Cockpit „Verein“ (BI-Stufe B4)

Die Vereinsübersicht steht in den Cockpits als erstes, festes Cockpit **„Verein“** (Id 0, nicht in der Datenbank): je Bereich die Kennzahlen und Diagramme der Vereinsübersicht – nur die Bereiche, für die der Betrachter das Bereichsrecht hat (ohne jedes Bereichsrecht erscheint es nicht). Es lässt sich nicht ändern, aber **kopieren** („Mein Verein“) und dann frei anpassen. In der Vereinsübersicht führt **Als Cockpit** dorthin; im Cockpit „Verein“ führt **Vereinsübersicht** zurück (dort bleiben Details, Auswahl der Jahre/Konten und der Beitragsstufenwechsel). Aufbau in `standardBausteine` (`modules/tco/server/cockpit/modell.ts`).

## Drilldown und Export (BI-Stufe B2)

- **Diagramm anklicken** (oder Knopf oben rechts): Werte als Tabelle (Zeitraum × Reihe), **Als Excel (CSV)** und **… öffnen** – Sprung in die App mit den Einzelheiten (`DIAGRAMM_ZIEL` in `modules/tco/web/cockpit/DrillDialog.tsx`, z. B. Mitglieder, Einnahmen und Ausgaben, Haushaltsplan, Clubhaus, Halle; Auswertungen → App Auswertungen).
- **Aufschlüsseln** bei Auswertungen (`EW_<id>`, bzw. `ED_<id>` mit Basis) nach Zeit: einen Zeitraum anklicken → derselbe Wert für diesen Monat/dieses Quartal/Jahr nach einem **Merkmal** der Quelle (Text- und Ja/Nein-Felder, bekannte wie Geschlecht zuerst). Fluss-Werte filtern das Datumsfeld auf den Zeitraum, Bestände nehmen das Ende des Zeitraums als Stichtag; Formeln mit VORJAHR/KUMULIERT entfallen. Es rechnet die normale Engine – mit den Rechten der Quelle und der **Mindestgruppe 3** (kleinere Gruppen zusammengefasst). Server `POST /cockpits/aufschluesseln`, Regeln `modules/tco/server/werte/aufschluesseln.ts`.
- **Export:** jedes Diagramm und jede Tabelle im Cockpit und die Vorschau in *Auswertungen* als CSV für Excel (Semikolon, UTF-8 mit BOM, Zahlen im deutschen Format) – gemeinsame Funktion `csvHerunterladen` (`web/src/csv.ts`), auch für Tabellenansicht und Startkennwörter.

## Abos und Alarme (BI-Stufe B3)

Knopf **Abos und Alarme** (Glocke) im Cockpit. Meldungen kommen **nur im Portal** als persönliche Meldung unter der Glocke „Was ist neu“ (markiert „für dich“, mit „Öffnen“ ins Cockpit) – keine Mail, kein Push (Entscheidung 09.12.2026).

- **Abo:** Kennzahlen eines Cockpits **wöchentlich (montags)** oder **monatlich (am 1.)** – je Kennzahl eine Zeile (höchstens 8, Rest im Cockpit). Ein Abo je Cockpit; ein neues meldet sich beim nächsten Lauf. Fällt ein Lauf aus, kommt die Meldung beim nächsten Lauf derselben Woche/desselben Monats.
- **Alarm:** eine Kennzahl des Cockpits **über** oder **unter** einer Schwelle. Gemeldet wird beim Überschreiten (Wechsel auf „erfüllt“), nicht täglich erneut; fällt der Wert zurück, ist der Alarm wieder scharf. Pausieren und wieder einschalten macht ihn ebenfalls neu scharf.
- **Rechte:** Der Lauf rechnet mit den heutigen Rechten des Benutzers – ohne „Cockpits ansehen“, ohne Sicht auf ein privates Cockpit oder ohne Bereichsrecht der Kennzahl kommt nichts. Abos gelöschter Cockpits verschwinden. Höchstens 50 je Benutzer; man sieht und ändert nur die eigenen.
- **Lauf:** Job **„Cockpit-Abos und Alarme prüfen“** (`tco.cockpit.abos`, täglich 07:00, Administration → System → Jobs).
- **Technik:** Tabelle `tco.cockpit_abos` (Migration 172), Regeln `modules/tco/server/cockpit/abos.ts`, Lauf `abolauf.ts`, Routen `GET/POST/PUT/DELETE /cockpits/abos`, Oberfläche `modules/tco/web/cockpit/AboDialog.tsx`. Die Meldung schreibt `benachrichtigen()` aus `server/src/lib/benachrichtigung.ts` (`core.benachrichtigungen`, `docs/portal/hilfe-und-neuigkeiten.md`) – nutzbar auch für andere Module.
