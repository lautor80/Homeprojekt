# Tabellenansicht (Administration)

Administration → System → **Tabellenansicht** (Berechtigung `core.tabellen:display`) zeigt alle Tabellen und Sichten der
Schemas `core` und der aktiven Module – wie SE16; Löschen nur mit eigener Berechtigung und Papierkorb (siehe unten).
Die Übersicht ist ein **Baum Schema → Bereich → App → Tabelle** (#641; Umschalter *Nach Bereich*). Bereich und App heißen wie in
der Rollenpflege (z. B. *tco → Finanzen → Haushaltsplan → hh_plan*), so findet man eine Tabelle dort, wo man auch ihre Rechte vergibt.
Jeder Knoten zeigt Anzahl Tabellen, Zeilen und Größe darunter. Beim Öffnen sind die Schemas aufgeklappt (Bereiche sichtbar),
bei einer Suche alles mit Treffern; die Suche findet auch Bereichs- und App-Namen (z. B. „Vorstand“). Der Umschalter *Liste*
zeigt die flache Tabelle mit den Spalten Bereich und App, mit Filtern und Gruppierung.

**Zuordnung pflegen (Entwickler):** Kern in `server/src/tabellen-bereiche.ts`, Module über `tabellenBereiche` im Modul
(TC Oberthal: `modules/tco/server/tabellen-bereiche.ts`). Einträge sind exakte Tabellennamen oder Präfixe mit `*`; ein exakter
Name gewinnt, sonst der längste Präfix. Tabellen, die mehrere Apps nutzen, stehen bei der App, die sie pflegt. Eine neue Tabelle
ohne Zuordnung erscheint unter *Nicht zugeordnet* – der Test `server/test/tabellen.test.ts` schlägt dann fehl. Der Baumaufbau
selbst ist allgemein (`web/src/components/baum.ts`: `baumBauen`, `aufgeklappt`) und für andere gegliederte Listen wiederverwendbar.

**Beziehungen** (#641, Reiter neben *Daten* und *Struktur*, auch aus einem Eintrag über *Beziehungen*):
- *Ohne Wert*: Grafik der verknüpften Tabellen – links die Tabellen, auf die diese verweist, rechts die, die auf sie verweisen;
  Pfeile beschriftet mit den Spalten. Bei mehr als 10 Tabellen auf einer Seite je Bereich gebündelt (anklicken klappt auf);
  eine Tabelle anklicken öffnet sie.
- *Mit Wert* (Spalte wählen, Wert eingeben, *Anzeigen*): Datensatz-Fluss wie ein Belegfluss. In der Mitte die gefundenen Sätze
  (höchstens 10), links/rechts die verknüpften Sätze (je Beziehung höchstens 8, Rest als „+ n weitere“). Karte: App · Tabelle,
  Schlüssel, Name/Titel und Status; die Leiste links zeigt den Status farbig (grün erledigt/bezahlt/aktiv, orange offen,
  rot storniert/gekündigt, grau ohne Status). Satz anklicken klappt seine Verknüpfungen auf, *Nächster Schritt* alle offenen;
  *In der Tabellenansicht öffnen* zeigt den Satz mit allen Feldern. Zoom mit +/−, *Einpassen*.
- Durchgezogene Pfeile = Fremdschlüssel der Datenbank, gestrichelt = fachlicher Schlüssel: Viele alte Tabellen (aus SAP) haben
  keine Fremdschlüssel, hängen aber über gleichnamige Spalten zusammen. Diese Schlüssel sind hinterlegt (Kern
  `KERN_SCHLUESSEL` in `server/src/tabellen-bereiche.ts`: `benutzer_id`/`user_id` → `core.users`; TCO `TCO_SCHLUESSEL` in
  `modules/tco/server/tabellen-bereiche.ts`: `adrnr` → Mitglied, `konto`, `internenr`, `rgnr_txt`, `laufid`, `projektnr`,
  `prod_key`, `bid`, `zuid`). Neue Stammtabelle mit eigenem Schlüssel: dort eintragen.
- Schutz: nur lesend; Werte maskiert wie in der Tabelle; geschützte Spalten (Bankdaten, Geheimnisse) sind kein Startwert;
  Tabellen mit geschütztem Schlüssel (z. B. Sitzungen) erscheinen ohne Schlüssel. Die Grafik ist ein allgemeiner Baustein
  (`web/src/components/Flussgrafik.tsx`) und lässt sich z. B. für einen Rechnungs-Belegfluss wiederverwenden.

- **Übersicht**: Schema, Bereich, App, Tabelle, Art, Beschreibung (Tabellenkommentar), Zeilen (geschätzt), Spalten, Größe – suchbar,
  filter-, sortier- und gruppierbar; Klick oder Auswahlfeld oben öffnet die Tabelle.
- **Struktur**: Spalte, Datentyp, Primärschlüssel (Position), Pflichtfeld, Vorschlagswert, Schutz, Spaltenkommentar.
- **Selektion** (serverseitig, Auswahl je Tabelle für die Sitzung gemerkt; Ausführen auch mit F8/Strg+Enter):
  - Bedingungen je Spalte, UND-verknüpft: `=`, `≠`, `<`, `≤`, `>`, `≥`, von–bis, enthält/Muster (`*` beliebig, `+` ein
    Zeichen, ohne Platzhalter „enthält“, Groß-/Kleinschreibung egal), enthält nicht, Liste (`;`-getrennt), leer, nicht leer.
    Datum als `JJJJ-MM-TT`, Dezimalzahlen mit Punkt; ungültige Eingaben ergeben eine verständliche Meldung.
  - Feldauswahl, bis zu 5 Sortierfelder (ohne Angabe: Primärschlüssel), max. Trefferzahl 100/500/1.000/5.000 mit „Weitere laden“.
  - **Gruppierung** nach bis zu 5 Feldern mit Anzahl und Kennzahlen je Gruppe (Summe, Durchschnitt, Minimum, Maximum,
    Anzahl verschiedene; Summe/Durchschnitt nur über Zahlenfelder).
- **Ergebnis**: zusätzlich Spaltenfilter, Sortierung und Gruppierung in der Tabelle, Klick auf eine Zeile zeigt alle
  Felder untereinander, Export als CSV (Excel, Semikolon, UTF-8).

**Schutz**: Spalten mit Kennwort-Hashes, Tokens, Zugangsschlüsseln und Passwörtern (`*hash*`, `*token*`, `passw*`,
`kennw*`, `*secret*`, `*_auth`, `n8n_*_key`, `core.sperren.sitzung`) kommen immer als `•••` – auch Filter, Sortierung
und Gruppierung arbeiten auf dem maskierten Wert, damit nichts erraten werden kann. Felder aus `sensitiveFields`
(Bankdaten) sind ohne die jeweilige Berechtigung maskiert wie im Rest des Portals, auch in `core.change_item`.
Jede Abfrage läuft in einer lesenden Transaktion mit 20 Sekunden Zeitlimit; Zellen werden nach 2.000 Zeichen gekürzt,
`bytea` erscheint als `[n Bytes]`. Tabellen- und Spaltennamen werden gegen den Systemkatalog geprüft.

**Löschen mit Papierkorb** (Berechtigung `core.tabellen:delete`, #34): Im Ergebnis (ungruppiert) lassen sich Zeilen markieren und
mit „Löschen“ samt Begründung entfernen. Jeder gelöschte Satz wird vorher vollständig in `core.tabellen_papierkorb` gesichert
(Migration `012_tabellen_papierkorb.sql`) und ist **7 Tage** über **Papierkorb** (oben rechts) wiederherstellbar – genau so, wie er
gelöscht wurde; danach entfernt das Portal die Einträge automatisch. Grenzen: nur echte Tabellen mit Primärschlüssel (keine Sichten,
kein Schlüssel mit Geheimnis wie `core.sessions`), nicht `core.change_header`/`core.change_item` und der Papierkorb selbst,
höchstens 1.000 Sätze je Vorgang.

Sätze mit abhängigen Einträgen, die per `ON DELETE CASCADE/SET NULL` still mitgeändert würden,
werden **nicht** gelöscht – die Meldung nennt die Tabellen. Löschen und Wiederherstellen erzeugen Änderungsbelege
(`TABELLE_LOESCHEN`, `TABELLE_WIEDERHERSTELLEN`). Die gesicherte Zeile ist in der Tabellenansicht maskiert. Endpunkte:
`POST /api/admin/tabellen/:schema/:tabelle/loeschen`, `GET /api/admin/tabellen/papierkorb`,
`POST /api/admin/tabellen/papierkorb/wiederherstellen`, `POST /api/admin/tabellen/papierkorb/entfernen`.