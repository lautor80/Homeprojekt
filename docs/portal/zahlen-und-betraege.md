# Zahlen und Beträge in deutscher Schreibweise (Prüfung 08.12.2026)

**Eine Regel für alle Apps:** `zahlLesen`, `betragLesen`, `betragText`, `eur`, `zahlText`, `zahlEingabe` und `zahlOder0` stehen in `server/src/zahlen.ts`. Die Oberfläche bindet dieselbe Datei als `@core/zahlen` ein.

**Lesen:**
- Komma ist das Dezimalzeichen, Punkte sind Tausenderpunkte („1.234,56“).
- Ohne Komma gelten Punkte vor genau drei Ziffern als Tausenderpunkte („1.000“ = tausend). Sonst ist ein einzelner Punkt das Dezimalzeichen („65.50“ vom Ziffernblock am Handy).
- €, EUR, Leerzeichen und ein führendes + fallen weg.
- Leer ergibt null, keine Zahl ergibt NaN. So kann eine Eingabe „leer“ von „falsch“ unterscheiden.

**Vorher** las jede App selbst, mit verschiedenen Ergebnissen:
- „1.000“ war in FI 1.000 €, bei Beiträgen, Hallenschlüssel und Miete aber 1 €.
- An gut 40 Eingabestellen wurde aus „1.200,50“ keine Zahl, zum Beispiel bei Vertragsbeträgen der Mitglieder, Entgelten, Gebühren, Preisen im Clubhaus und Verzehr sowie Werten im Hallenschlüssel.

Die Anzeige („1.234,56 €“) kommt ebenfalls von hier. Die bisherigen Namen in den Modulen (`betrag`, `eur`, `zahl` …) verweisen auf den Kern.

**Eigene Regel behalten** (begründet):
- SAP- und Bankimporte (Minus hinten, Währungskürzel)
- Texterkennung und Excel-Import (auch englische Schreibweise)
- Zählerstände (ein Punkt ist dort immer Dezimalzeichen, bis drei Stellen)
- Stunden mit Einheit, LK-Werte, Formel-Zerlegung

Test: `server/test/zahlen.test.ts`. Eine Sperrklinke im Test lässt keine neuen eigenen Umwandlungen zu.

# Prüfung des Quelltexts und Abhängigkeiten

**ESLint** (`npm run lint`, läuft in der CI nach der Typprüfung, Einstellungen in `eslint.config.js`). Geprüft werden:
- die Hooks-Regeln von React (Fehler bei falsch platzierten Hooks, Warnung bei fehlenden Abhängigkeiten)
- typische Fallen wie unerreichbarer Code, doppelte Schlüssel und Vergleiche mit NaN
- ungenutzte Ausnahme-Kommentare, die als Fehler gelten

Warnungen (fehlende Hook-Abhängigkeiten, ungenutzte Variablen) werden angezeigt, halten die CI aber nicht an. Eine feste Obergrenze ließ parallele Pull Requests scheitern. Beim Einrichten wurden 38 veraltete `eslint-disable`-Kommentare entfernt und eine doppelte `return`-Zeile in den Checklisten.

**Dependabot** (`.github/dependabot.yml`) bringt montags einen gebündelten PR für kleine Updates, einzelne PRs für große Versionssprünge und monatlich Updates für GitHub Actions und das Docker-Image.

**Dabei behoben:** `@fastify/static` 8 → 11. Die alte Fassung hatte mehrere Sicherheitslücken (Pfad-Tricks an Zugriffsprüfungen vorbei). Darüber kam auch das kritisch eingestufte `cross-spawn`, das allerdings nur unter Windows ausnutzbar ist. Das Portal liefert damit nur die öffentliche Oberfläche aus, das Risiko war also gering.

**Offen:** `zod` 3 → 4. Die gemeldete Lücke ist hoher Speicherverbrauch bei übergroßen Listen in der Prüfung. Das ist ein großer Versionssprung mit Anpassungen an vielen Stellen und braucht einen eigenen PR.

**Node-Hauptversion:** Dependabot schlägt für das Docker-Image und `@types/node` keine neue Hauptversion vor. Die Laufzeit bleibt Node 22, bis sie bewusst gewechselt wird.
