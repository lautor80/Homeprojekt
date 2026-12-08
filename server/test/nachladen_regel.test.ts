/** Nachladen von Seiten (web/src/nachladen-regel.ts): einmal neu laden nach einem Update, keine Schleife */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NEUVERSUCH_ABSTAND_MS, UPDATE_HINWEIS, ladefehler, ladefehlerText, neuLadenErlaubt } from '../../web/src/nachladen-regel.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('nach einem Update einmal neu laden – höchstens ein Versuch je Minute', () => {
  const jetzt = Date.parse('2026-12-07T20:00:00Z');
  assert.equal(neuLadenErlaubt(null, jetzt), true, 'erster Fehler');
  assert.equal(neuLadenErlaubt(String(jetzt - 5_000), jetzt), false, 'eben erst neu geladen: Meldung statt Schleife');
  assert.equal(neuLadenErlaubt(String(jetzt - NEUVERSUCH_ABSTAND_MS - 1), jetzt), true);
  assert.equal(neuLadenErlaubt('kein Zeitpunkt', jetzt), true);
  assert.equal(neuLadenErlaubt('', jetzt), true);
});

test('nur Ladefehler führen zum Neuladen, Fehler in der Seite selbst nicht', () => {
  for (const m of ['Failed to fetch dynamically imported module: https://portal/assets/Kalender-abc.js', 'error loading dynamically imported module',
    'Importing a module script failed.', 'Unable to preload CSS for /assets/x.css', "Expected a JavaScript module script but the server responded with a MIME type of \"text/html\". 'text/html' is not a valid JavaScript MIME type"])
    assert.equal(ladefehler(new Error(m)), true, m);
  assert.equal(ladefehler(new TypeError("Cannot read properties of undefined (reading 'map')")), false);
  assert.equal(ladefehler(null), false);
});

test('Seiten, Kapitel und öffentliche Seiten der Module werden nachgeladen; Menü und Wächter bleiben in der Startdatei', () => {
  const tco = fs.readFileSync(path.join(ROOT, 'modules/tco/web/index.ts'), 'utf8');
  const nach = [...tco.matchAll(/^const (\w+) = nachSeite\(\(\) => import\('(\.\/[^']+)'\), '(\w+)'\);$/gm)];
  assert.ok(nach.length >= 50, `nur ${nach.length} Seiten nachladbar`);
  for (const [, name, datei, exportName] of nach) {
    assert.equal(name, exportName, `${name}: Name und Export stimmen überein`);
    // dieselbe Datei nicht zugleich fest eingebunden – sonst entstünde kein eigenes Stück
    assert.ok(!new RegExp(`^import [^;]*from '${datei.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}';$`, 'm').test(tco), `${datei} ist zusätzlich fest eingebunden`);
    assert.ok(new RegExp(`component: ${name}\\b`).test(tco), `${name} wird als Route, Kapitel oder öffentliche Seite verwendet`);
    assert.ok(['.tsx', '.ts'].some((e) => fs.existsSync(path.join(ROOT, 'modules/tco/web', datei + e))), `${datei} fehlt`);
    assert.match(fs.readFileSync(['.tsx', '.ts'].map((e) => path.join(ROOT, 'modules/tco/web', datei + e)).find((p) => fs.existsSync(p))!, 'utf8'),
      new RegExp(`export (?:function|const|class) ${name}\\b|export \\{[^}]*\\b${name}\\b`), `${datei} exportiert ${name} nicht`);
  }
  const shell = fs.readFileSync(path.join(ROOT, 'web/src/shell/Shell.tsx'), 'utf8');
  assert.match(shell, /<SeitenRahmen><C \/><\/SeitenRahmen>/, 'jede Seite steht im Rahmen (Ladeanzeige, Fehler abfangen)');
  // nachgeladene Teile einer Seite (08.12.2026): Kapitel und Schnittstellen-Abschnitte mit eigener Ladeanzeige
  assert.match(fs.readFileSync(path.join(ROOT, 'web/src/pages/EinstellungenPage.tsx'), 'utf8'), /<Nachladen><Kapitel /);
  assert.match(fs.readFileSync(path.join(ROOT, 'web/src/pages/SchnittstellenPage.tsx'), 'utf8'), /<Nachladen><A \/><\/Nachladen>/);
  assert.match(fs.readFileSync(path.join(ROOT, 'web/src/App.tsx'), 'utf8'), /<SeitenRahmen><Seite /, 'öffentliche Seiten im Rahmen');
});

test('Dialog „Versionen“ nach einem Update: neu laden statt „Failed to fetch dynamically imported module“', () => {
  // so stand es am 07.12.2026 im Dialog einer seit Stunden geöffneten Oberfläche
  const e = new TypeError('Failed to fetch dynamically imported module: https://portal.tc-oberthal.de/assets/versionen-Ch5R9Mo-.js');
  assert.equal(ladefehler(e), true);
  assert.equal(ladefehlerText(e), UPDATE_HINWEIS);
  assert.match(UPDATE_HINWEIS, /aktualisiert.*neu laden/);
  assert.equal(ladefehlerText(new Error('Zeitüberschreitung')), 'Zeitüberschreitung', 'andere Fehler bleiben, wie sie sind');
  const dialog = fs.readFileSync(path.join(ROOT, 'web/src/shell/VersionenDialog.tsx'), 'utf8');
  assert.match(dialog, /nachgeladen\(\(\) => import\('\.\.\/versionen\.json'\)\)/, 'Daten des Dialogs über nachgeladen() holen');
  // kein weiteres ungeschütztes Nachladen in der Oberfläche
  const quellen = ['web/src', 'modules'].flatMap((d) => fs.readdirSync(path.join(ROOT, d), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f) && !f.includes('node_modules') && !f.includes(`${path.sep}server${path.sep}`)).map((f) => path.join(d, f)));
  const offen: string[] = [];
  for (const q of quellen) {
    const text = fs.readFileSync(path.join(ROOT, q), 'utf8');
    for (const z of text.split('\n')) {
      if (!/(^|[^.\w])import\(/.test(z) || /^\s*(\/\/|\*)/.test(z) || /typeof import\(|: import\(|<import\(|\?: import\(/.test(z)) continue;
      if (!/nachSeite\(|nachgeladen\(/.test(z)) offen.push(`${q}: ${z.trim().slice(0, 90)}`);
    }
  }
  assert.deepEqual(offen, [], 'import() ohne nachSeite()/nachgeladen() – nach einem Update bliebe die Stelle mit einer Fehlermeldung stehen');
});
