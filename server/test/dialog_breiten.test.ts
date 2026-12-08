import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Dialogbreiten (Geräte-Prüfung 08.12.2026, docs/portal/dialoge.md): Dialoge nehmen eine Größe aus DIALOG_BREITE
 * (web/src/geraet.ts: S/M/L/XL/XXL) statt eigener Werte wie `min(36rem, 96vw)` oder `92vw`.
 */
const ROOT = path.resolve(import.meta.dirname, '../..');
const EIGENE_BREITE = /'(?:min\([\d.]+(?:rem|px),\s*[\d.]+vw\)|[\d.]+vw)'/g;

function quellen(): string[] {
  return ['web/src', 'modules'].flatMap((d) => fs.readdirSync(path.join(ROOT, d), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.tsx') && !f.includes('node_modules')).map((f) => path.join(d, f)));
}

test('Dialoge: Breite nur über DIALOG_BREITE', () => {
  const eigen: string[] = [];
  for (const q of quellen()) {
    const s = fs.readFileSync(path.join(ROOT, q), 'utf8');
    for (const m of s.matchAll(EIGENE_BREITE)) {
      const davor = s.slice(0, m.index);
      const tag = [...davor.matchAll(/<([A-Z][\w.]*)\b/g)].at(-1)?.[1];
      if (tag === 'Dialog' || tag === 'Dlg') eigen.push(`${q}:${davor.split('\n').length}: ${m[0]}`);
    }
  }
  assert.deepEqual(eigen, [], 'eigene Dialogbreite – bitte DIALOG_BREITE.S/M/L/XL/XXL aus @core/geraet nehmen');
});

test('DIALOG_BREITE: fünf Stufen, aufsteigend', async () => {
  const { DIALOG_BREITE } = await import('../../web/src/geraet.js');
  const rem = Object.values(DIALOG_BREITE).map((w) => Number(/min\(([\d.]+)rem/.exec(w)?.[1]));
  assert.deepEqual(Object.keys(DIALOG_BREITE), ['S', 'M', 'L', 'XL', 'XXL']);
  assert.deepEqual([...rem].sort((a, b) => a - b), rem);
});
