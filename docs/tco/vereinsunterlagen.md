# Vereinsunterlagen: Register der wichtigen Dokumente

Stand 27.12.2026 · Entscheidung Torsten: neues Register mit Ablage in Paperless, sichtbar für den Vorstand.

**Administration → Einstellungen → TC Oberthal → Vereinsunterlagen** (Kapitel `tco.unterlagen`, Migration `274_foerderschreiben_pdf.sql`, Code `modules/tco/server/unterlagen`, Oberfläche `modules/tco/web/unterlagen/Vereinsunterlagen.tsx`). Hier liegen die Dokumente, die der Verein immer wieder braucht und die bisher jedes Mal gesucht wurden: Freistellungs- bzw. Feststellungsbescheid, Satzung, Vereinsregisterauszug, Vorstandsliste, Versicherungsnachweis, Bankbestätigung, Sonstiges.

## Was das Register führt

Je Unterlage: **Art**, **Bezeichnung** (so steht sie in der Anlagenliste eines Schreibens), **Datum der Unterlage**, **gültig bis** (leer = unbefristet), Notiz, **aktiv** und **eine Datei**.

- **Die Datei liegt in Paperless**, das Portal speichert nur die Verknüpfung (`docs/portal/dateiablage.md`). Ablage über den Anlagen-Rahmen im Dialog: hineinziehen, klicken, Strg+V, Scannen oder „Paperless-Dokument verknüpfen“ für ein Dokument, das schon in Paperless liegt (Ablagekontext „Vereinsunterlage“, Administration → Schnittstellen → Paperless). Bei einer neuen Unterlage wird die Datei vorgemerkt und mit dem Sichern abgelegt.
- Eine neue Datei ersetzt die Verknüpfung; das alte Dokument bleibt in Paperless. „Entfernen“ löst nur die Verknüpfung bzw. den Eintrag im Register. Das Portal löscht nichts in Paperless.
- **Stand** aus Gültigkeit und „aktiv“: gültig, läuft ab (90 Tage vor „gültig bis“), abgelaufen, nicht mehr aktiv. Gibt es eine neuere Fassung, setzt man die alte auf „nicht mehr aktiv“.
- Bei Bescheiden schlägt der Dialog „gültig bis“ vor: dieselbe Dauer wie bei den Zuwendungsbestätigungen (`zuwendung/logik.ts`, `BESCHEID`). Der Vorschlag ist änderbar und am Bescheid zu prüfen.

## Wo die Unterlagen verwendet werden

- **Förderschreiben** (`docs/tco/foerderung.md`): Gültige Unterlagen stehen im Dialog zum Ankreuzen und kommen als Zeile in die Anlagenliste. Der neueste gültige Bescheid steht schon im Vorschlag.
- **Arbeitsvorrat** (Vorstand): ein Eintrag „Vereinsunterlage läuft ab / abgelaufen“ mit Absprung ins Register.
- **Zuwendungsbestätigungen**: Finanzamt, Steuernummer und Datum des Bescheids stehen weiter unter Einstellungen → Finanzen → Zuwendungsbestätigungen, weil sie auf Steuerbescheinigungen gedruckt werden. Weicht das Datum des neuesten Bescheids im Register davon ab, weist das Register darauf hin; geändert wird dort nichts von selbst.

## Rechte

- `tco.unterlagen:display`: ansehen und Datei öffnen. Die Migration gibt es allen Rollen, die die Vorstandssitzungen sehen (`tco.vorstand:display`) oder die Vereinsdaten pflegen.
- `tco.unterlagen:edit`: anlegen, ändern, Datei ablegen oder verknüpfen, entfernen. Die Migration gibt es den Rollen mit `tco.stammdaten:edit`.

Die Datei wird über das Portal geöffnet (`GET /unterlagen/:id/datei`), ein eigener Paperless-Zugang ist nicht nötig.

## Technik

- Tabelle `tco.vereinsunterlagen` (Änderungsbelege `VEREINSUNTERLAGE`).
- Routen `GET/POST /unterlagen`, `PUT /unterlagen/:id`, `POST /unterlagen/:id/loeschen`, `GET/POST/DELETE /unterlagen/:id/datei`, `POST /unterlagen/:id/verknuepfen`.
- Test `server/test/tco_foerderung.test.ts` (Register, Gültigkeit, Auswahl als Anlage, Arbeitsvorrat).

Offen (Vorschläge): angekreuzte Unterlagen als Seiten an das Förderschreiben hängen, Unterlagen auch in anderen Schreiben anbieten (Sponsoren, Bank).
