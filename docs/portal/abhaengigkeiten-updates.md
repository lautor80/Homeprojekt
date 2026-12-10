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

## Zurückgestellt

- zod 4 (PR 592): größerer Umbau der Prüfschemas, bewusst noch nicht übernommen.
