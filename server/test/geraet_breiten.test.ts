import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Bildschirmbreiten (Geräte-Prüfung 08.12.2026, web/src/geraet.ts): Die Oberfläche nutzt nur noch die Stufen 480/600/700/900/1024 px
 * (Ausnahmen für Raster mit fester Mindestbreite: 1100, 1400). Vorher gab es zehn verschiedene Werte und achtmal dieselbe
 * kopierte Abfrage `klein()`. Neue Stellen sollen istKlein()/useKlein() aus @core/geraet nehmen.
 */
const ROOT = path.resolve(import.meta.dirname, '../..');
const STUFEN = new Set([480, 600, 700, 900, 1024, 1100, 1400]);

function quellen(muster: RegExp): string[] {
  return ['web/src', 'modules'].flatMap((d) => fs.readdirSync(path.join(ROOT, d), { recursive: true, encoding: 'utf8' })
    .filter((f) => muster.test(f) && !f.includes('node_modules') && !f.includes(`${path.sep}server${path.sep}`)).map((f) => path.join(d, f)));
}

test('CSS: Breiten nur aus den Stufen des Portals', () => {
  const fremd: string[] = [];
  for (const q of quellen(/\.css$/)) {
    for (const m of fs.readFileSync(path.join(ROOT, q), 'utf8').matchAll(/@media[^{]*/g)) {
      for (const w of m[0].matchAll(/(max|min)-width:\s*([\d.]+)(px|rem)|width\s*[<>]=?\s*([\d.]+)px/g)) {
        const px = w[2] ? Number(w[2]) * (w[3] === 'rem' ? 16 : 1) : Number(w[4]);
        const stufe = w[1] === 'min' ? px - 1 : px; // min-width: 701px gehört zur Stufe 700
        if (!STUFEN.has(stufe)) fremd.push(`${q}: ${m[0].trim()}`);
      }
    }
  }
  assert.deepEqual(fremd, [], 'Breite außerhalb der Stufen 480/600/700/900/1024 (web/src/geraet.ts)');
});

test('TypeScript: Breiten über @core/geraet, keine eigenen matchMedia-/innerWidth-Abfragen', () => {
  const eigen: string[] = [];
  for (const q of quellen(/\.tsx?$/)) {
    if (q.endsWith(`${path.sep}geraet.ts`)) continue;
    fs.readFileSync(path.join(ROOT, q), 'utf8').split('\n').forEach((z, i) => {
      if (/matchMedia\?*\.?\(\s*['"`]\(max-width|innerWidth\s*[<>]/.test(z)) eigen.push(`${q}:${i + 1}: ${z.trim().slice(0, 90)}`);
    });
  }
  assert.deepEqual(eigen, [], 'eigene Breitenabfrage – bitte istKlein()/useKlein() aus @core/geraet');
});
