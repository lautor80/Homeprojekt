/** Nachladen von Seiten (web/src/nachladen-regel.ts): einmal neu laden nach einem Update, keine Schleife */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NEUVERSUCH_ABSTAND_MS, ladefehler, neuLadenErlaubt } from '../../web/src/nachladen-regel.js';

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

test('Seiten der Module werden nachgeladen; Menü, Kapitel und öffentliche Seiten bleiben in der Startdatei', () => {
  const tco = fs.readFileSync(path.join(ROOT, 'modules/tco/web/index.ts'), 'utf8');
  const nach = [...tco.matchAll(/^const (\w+) = nachSeite\(\(\) => import\('(\.\/[^']+)'\), '(\w+)'\);$/gm)];
  assert.ok(nach.length >= 50, `nur ${nach.length} Seiten nachladbar`);
  for (const [, name, datei, exportName] of nach) {
    assert.equal(name, exportName, `${name}: Name und Export stimmen überein`);
    // dieselbe Datei nicht zugleich fest eingebunden – sonst entstünde kein eigenes Stück
    assert.ok(!new RegExp(`^import [^;]*from '${datei.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}';$`, 'm').test(tco), `${datei} ist zusätzlich fest eingebunden`);
    assert.ok(new RegExp(`component: ${name}\\b`).test(tco), `${name} wird als Route verwendet`);
    assert.ok(['.tsx', '.ts'].some((e) => fs.existsSync(path.join(ROOT, 'modules/tco/web', datei + e))), `${datei} fehlt`);
    assert.match(fs.readFileSync(['.tsx', '.ts'].map((e) => path.join(ROOT, 'modules/tco/web', datei + e)).find((p) => fs.existsSync(p))!, 'utf8'),
      new RegExp(`export (?:function|const|class) ${name}\\b|export \\{[^}]*\\b${name}\\b`), `${datei} exportiert ${name} nicht`);
  }
  const shell = fs.readFileSync(path.join(ROOT, 'web/src/shell/Shell.tsx'), 'utf8');
  assert.match(shell, /<SeitenRahmen><C \/><\/SeitenRahmen>/, 'jede Seite steht im Rahmen (Ladeanzeige, Fehler abfangen)');
});
