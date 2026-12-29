# Sicherung in die Nextcloud mit Delta-Load (Kopia)

Administration → System → **Sicherung** (`/admin/sicherung`), oberster Abschnitt **Sicherung in die Nextcloud**. Das Portal
sichert jede Nacht die **ganze Portal-Datenbank** in einen Ordner der Nextcloud. Übertragen werden nur die **Änderungen**
seit dem letzten Lauf (Delta-Load), alles ist mit einem **Sicherungs-Passwort** verschlüsselt, und jeder Stand lässt sich
einzeln herunterladen, probeweise einspielen oder zurücksichern. Auf dem Server ist dafür nichts einzurichten: Kopia und
die PostgreSQL-Werkzeuge stecken im Portal-Image (`Dockerfile`), der Zugang zur Nextcloud ist die vorhandene Anbindung
(Administration → Schnittstellen → Nextcloud).

**Nicht enthalten:** Dokumente in Paperless (Beschluss 11.12.2026: das Portal sichert Paperless nicht), Zugangsdaten von n8n,
Variablen des Server-Stacks.

## Ablauf einer Sicherung

1. Job *Sicherung (Kopia)* (`core.backup.kopia`, Standard täglich 02:30) oder **Jetzt sichern**.
2. Das Portal zählt in einer Transaktion (repeatable read) die Zeilen je Tabelle und die Migrationen – die **Sollwerte**.
3. `pg_dump --format=custom --compress=0 --snapshot=…` liest denselben Stand und schreibt in einen Datenstrom. Es entsteht
   **keine Datei auf dem Server**, und die Datenbank liegt nie ganz im Arbeitsspeicher.
4. Kopia zerlegt den Strom in Blöcke mit inhaltsabhängigen Grenzen (`DYNAMIC-1M-BUZHASH`), packt (zstd), verschlüsselt und
   lädt nur Blöcke hoch, die es in der Nextcloud noch nicht gibt. Der Abzug ist bewusst unkomprimiert, damit gleiche Daten
   gleiche Blöcke ergeben.
5. Der Stand (`portal.dump`) bekommt die Sollwerte als Tags; danach gilt die Aufbewahrung (Standard 14 Tages-, 8 Wochen-,
   12 Monatsstände, dazu immer die 3 jüngsten).
6. Erst danach räumt Kopia nicht mehr benötigte Blöcke auf (`maintenance run --full`). Misslingt das, bleibt der Stand gültig und der
   nächste Lauf holt es nach. Das automatische Aufräumen von Kopia ist abgeschaltet (`--no-auto-maintenance`): Es lief in der Nacht zum
   25.12.2026 in das Zeitlimit eines vorbereitenden Befehls, und der Lauf scheiterte, bevor etwas gesichert war.
7. Der Lauf steht in `core.kopia_laeufe` (Größe des Abzugs, neu übertragene Menge, Dauer, belegter Platz).

Gemessen auf einer Testdatenbank (527 MB Abzug): erster Lauf 174 MB, Folgetage 0,8 bis 2 MB.

Die Seite zeigt Kennzahlen und letzte Läufe sofort (`GET /api/backup/kopia?schnell=1`, nur Datenbank) und lädt die Liste der Stände aus der
Nextcloud nach (einige Sekunden).

## Prüfen und Rücksicherung testen

- **Jetzt prüfen** bzw. Job *Sicherung prüfen (Kopia)* (`core.backup.kopia_pruefung`, sonntags 04:15): Kopia lädt eine
  Stichprobe der Blöcke zurück und prüft sie (Anteil einstellbar), danach wird der jüngste Stand probeweise eingespielt.
- **Testen** an einem Stand: Der Stand wird in eine eigene Datenbank `portal_pruefung` eingespielt, Tabellen, Zeilen und
  Migrationen werden mit den Sollwerten verglichen, danach wird die Prüf-Datenbank gelöscht. **Das Produktivsystem bleibt
  unberührt.**
- Scheitert Sicherung oder Test, oder ist der letzte Stand älter als 36 Stunden, steht ein Hinweis im Arbeitsvorrat.

## Zurücksichern

**Zurücksichern** an einem Stand (Recht *Sicherungen hochladen und zurücksichern*, Bestätigung `WIEDERHERSTELLEN`):

1. Sicherheitsstand von jetzt („vor Rücksicherung“).
2. Wartungsmodus: alle Aufrufe unter `/api` antworten 503, Jobs laufen nicht (`server/src/wartung.ts`).
3. `kopia show` → `pg_restore --clean --if-exists --file=-` → `psql --single-transaction`. Scheitert etwas, bleibt alles
   wie vorher. Davor werden Schemas entfernt, die der Stand nicht kennt; danach bleiben **Einrichtung und Protokoll der
   Sicherung** wie vor der Rücksicherung, Anmeldungen und Sperren werden gelöscht.
4. Der Server beendet sich, Docker startet ihn neu, Migrationen laufen. Es gelten Benutzer und Kennwörter des Stands.

## Einrichten (einmalig)

**Einrichten**: Zielordner (eigener Ordner nur für diese Sicherung, ohne `% # ? \`), Aufbewahrung, Sicherungs-Passwort
(mindestens 12 Zeichen, **Vorschlagen**), Haken „Passwort ist außerhalb des Portals hinterlegt“, **Notfallblatt drucken**,
**Verbindung testen**, Schalter „Tägliche Sicherung“ an, **Speichern**. Danach einmal **Jetzt sichern**.

- Der Dialog zeigt oben, was gerade läuft (statt nur gesperrter Knöpfe), behält das letzte Ergebnis sichtbar und warnt vor
  ungespeicherten Änderungen samt dem, was zum Speichern fehlt. Nach dem Speichern lädt die Seite dahinter neu.
- **Verbindungsstatus** (`verbindungsStatus` in `web/src/pages/kopiaLogik.ts`): „Verbunden“, wenn der jüngste Verbindungstest
  oder eine gelungene Sicherung/Prüfung die Verbindung belegt; „Keine Verbindung“, wenn der jüngste Test scheiterte oder die
  Stände gerade nicht lesbar sind; „Noch nicht geprüft“ nach geändertem Ordner/Passwort. Jeder Verbindungstest steht dazu als
  Lauf der Art `VERBINDUNG` in `core.kopia_laeufe` (Migration `036_kopia_verbindung.sql`).

- Ohne das Sicherungs-Passwort ist keine Sicherung lesbar. Es gehört in den Passwort-Tresor und auf das Notfallblatt.
- Das Passwort steht in `core.kopia_sicherung.passwort` **im Klartext** (wie die Zugangsdaten der Anbindungen), weil der
  nächtliche Job es braucht. In Änderungsbelegen ist es maskiert, in Portal-Sicherungen des alten Formats leer.
- Ein neues Passwort für ein bestehendes Repository gibt es nicht: neues Passwort heißt neuer Ordner.

## Technik

| Teil | Ort |
|---|---|
| Kopia-Aufrufe (verbinden/anlegen, sichern aus Datenstrom, lesen, prüfen, Richtlinie, Wartung) | `server/src/lib/kopia.ts` |
| Abläufe (Sichern, Prüfen, Test, Rücksicherung, Arbeitsvorrat) | `server/src/kopia-sicherung.ts` |
| Routen `/api/backup/kopia…` | `server/src/routes/kopia.ts` |
| Tabellen `core.kopia_sicherung`, `core.kopia_laeufe` | `server/migrations/035_kopia_sicherung.sql` |
| Oberfläche | `web/src/pages/KopiaSicherung.tsx`, `kopiaLogik.ts` |
| Tests (mit echtem Kopia gegen einen Ordner, `KOPIA_TEST_PFAD`) | `server/test/kopia_sicherung.test.ts`, `kopia_logik.test.ts` |

- Kopia 0.23.1 wird im Build mit Prüfsumme geladen; `pg_dump`, `pg_restore`, `psql` kommen aus `postgres:16-bookworm` und
  müssen zur Hauptversion des Datenbankservers passen (neuere Programme als der Server: Test und Rücksicherung lehnen mit klarer Meldung ab). Scheitert ein Glied der Kette Kopia → pg_restore → psql, werden die anderen beendet. Die CI baut das Image bei Änderungen am `Dockerfile` (Job
  `image-pruefen`).
- Arbeitsordner von Kopia: `/tmp/portal-kopia/…` (Konfiguration und höchstens 200 MB Zwischenspeicher), darf verloren gehen.
- WebDAV-Adresse: `<Nextcloud>/remote.php/dav/files/<Benutzer>/<Ordner>`, unkodiert an Kopia übergeben.
- Der Papierkorb der Nextcloud hält gelöschte Blöcke noch eine Zeit lang; der belegte Platz dort kann höher sein als angezeigt.
- Der bisherige Export (Ordner `portal_<datum>_automatisch`, `core.backup.nextcloud`) läuft unabhängig weiter, bis er unter
  Jobs ausgeplant wird. Empfehlung: nach zwei Wochen mit bestandener Prüfung ausplanen.
- Ohne Portal lässt sich ein Stand mit dem Programm Kopia auf jedem Rechner lesen (WebDAV, Ordner, Passwort) und mit
  `pg_restore` einspielen.

Ein einzelnes Modul in ein eigenes Portal umziehen: [umzug-in-eigenes-portal.md](umzug-in-eigenes-portal.md) (nutzt den bisherigen Export, nicht Kopia).

## Noch offen

- Paperless-Dokumente sind weiterhin nicht außer Haus gesichert.
- Eine zweite Portal-Instanz als Testsystem (Import und Rücksicherung in ein vollständiges Portal) braucht einen eigenen
  Stack auf dem Server und ist nicht Teil dieser Stufe.
