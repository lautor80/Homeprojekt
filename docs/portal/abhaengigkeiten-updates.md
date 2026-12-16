# Abhängigkeiten aktualisieren (Dependabot)

Dependabot schlägt wöchentlich Updates vor. Kleine Updates kommen gebündelt („klein“-Gruppe),
große Versionssprünge als eigener Pull Request. Große Sprünge werden vor dem Mergen geprüft.

## Dezember 2026: postgres.js 4.2 und UI5 Web Components 2.29

**UI5 2.29:** `@ui5/webcomponents-base` wird von uns direkt importiert (`web/src/main.tsx`,
`web/src/theme.ts`, `scripts/fonts.mjs`), stand aber nicht in `package.json`. Bis 2.28 lag das Paket
zufällig oben in `node_modules`; mit 2.29 legt npm es nur noch verschachtelt ab, Build und Typecheck
schlugen fehl. Lösung: `@ui5/webcomponents-base` als eigene devDependency eintragen. Die Importpfade
selbst sind unverändert gültig.

**postgres.js 4:** Geprüft gegen die Liste „Upgrading from v3“ der Version 4.0.0.

- `sql.array()` wird nicht verwendet, `sql.begin` ist die einzige Transaktionsform.
- Datumswerte: Spalten `date` lesen wir weiter als Text `JJJJ-MM-TT` (eigener Parser in `server/src/db.ts`).
- Spalten `timestamp` (ohne Zeitzone, z. B. `core.sperren.von/bis`) liest Version 4 als UTC.
  Bis Version 3 kamen sie als Ortszeit. Damit sich unter `TZ=Europe/Berlin` (Produktion) nichts um
  eine bzw. zwei Stunden verschiebt, liest `server/src/db.ts` sie jetzt ausdrücklich als Ortszeit.
- `timestamptz`-Werte und `Date`-Parameter verhalten sich wie vorher (geprüft unter `TZ=Europe/Berlin`).

**vite 8.4 (zurückgehalten):** Mit vite 8.4 wächst das Hauptskript von 0,86 MB auf 2,46 MB, weil
gemeinsam genutzte Teile (Button, Dialog, Tabelle usw.) nicht mehr in eigene Nachlade-Pakete kommen.
Der Browsertest `e2e/tests/startpaket.spec.ts` (Grenze 1 MB) schlägt deshalb an. vite bleibt vorerst
auf `~8.3.6`, Dependabot schlägt für vite nur noch Patch-Updates vor (`.github/dependabot.yml`).
Später prüfen: neue vite-Version oder `build.rolldownOptions` für die Aufteilung, dann die Sperre entfernen.

## Dezember 2026: zod 4 (PR 592 ersetzt)

zod prüft alle Eingaben der Server-Schnittstellen. Umstellung von 3.25 auf 4.6:

- Eigene Fehlermeldungen heißen jetzt einheitlich `error`: aus `invalid_type_error`, `required_error`
  und `errorMap: () => ({ message })` wurde `{ error: '…' }`. Die deutschen Texte sind unverändert.
- `z.record(wert)` braucht den Schlüssel ausdrücklich: `z.record(z.string(), wert)`.
- `z.ZodType<T, z.ZodTypeDef, unknown>` heißt jetzt `z.ZodType<T, unknown>` (Auswertungen, Diagramm-Baukasten).
- **Standardwerte von Objekten:** `.default({…})` übernimmt den Wert in zod 4 unverändert, ohne die
  inneren Standardwerte zu ergänzen. Wo das gebraucht wird (Auswertungen: Zeitraum, Gruppierung, Ausgabe;
  Analyse: Filter), steht jetzt `.prefault({…})` – das verhält sich wie früher `.default`.
- **`.partial()` setzt Standardwerte ein:** zod 4 füllt bei `.partial()` fehlende Felder mit ihrem
  `.default(…)`. Bei der Massenänderung der Plätze hätte das z. B. „gültig bis“ auf 31.12.9999 gesetzt,
  obwohl nur der Hinweis geändert werden sollte (Test `tco_platz` schlug an). Dafür gibt es
  `teilweise(schema)` in `server/src/teilweise.ts`: wie `.partial()`, nur ohne Standardwerte.
  **Regel:** für Teil-Änderungen (PATCH, Massenänderung) `teilweise(…)` statt `.partial()` nehmen.
- Die englischen Standardmeldungen von zod (wenn kein eigener Text gesetzt ist) lauten etwas anders,
  z. B. „Invalid input: expected string, received undefined“ statt „Required“. Fachliche Meldungen sind deutsch
  und unverändert.

## Dezember 2026: TypeScript 6.0 statt 7 (PR 735 ersetzt)

TypeScript 7 ist die neu in Go geschriebene Fassung. `typescript-eslint` (Lint) unterstützt sie noch nicht
(Peer-Abhängigkeit `typescript >=4.8.4 <6.1.0`), `npm ci` bricht deshalb ab. Dependabot schlägt TypeScript 7
nicht mehr vor (`.github/dependabot.yml`), bis typescript-eslint es unterstützt.

Stattdessen läuft jetzt TypeScript 6.0 (letzte JavaScript-Fassung, von typescript-eslint unterstützt).
Nötige Anpassungen: `baseUrl` aus `tsconfig.json` entfernt (in 6.0 veraltet; die `paths` beginnen mit `./`
und gelten ohne baseUrl gleich), und in `modules/transport/web/ordner.ts` die eigene Angabe von
`values()` entfernt, weil die DOM-Typen sie jetzt selbst mitbringen. Gebaut wird weiter mit vite/esbuild;
TypeScript prüft nur die Typen.

## Zurückgestellt

- TypeScript 7 (PR 735): wartet auf Unterstützung durch typescript-eslint.
