/**
 * Vermietung – Kostenbeleg per Drag&Drop/Strg+V: nur PDF oder Bild, genau eine Datei je Position. Ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { belegWaehlen, istBeleg } from '../../modules/miete/web/belegDatei.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const d = (name: string, type: string) => ({ name, type });

test('PDF und Bilder sind Belege, andere Dateien nicht; ohne Typ zählt die Endung', () => {
  assert.equal(istBeleg(d('Rechnung.pdf', 'application/pdf')), true);
  assert.equal(istBeleg(d('Screenshot.png', 'image/png')), true);
  assert.equal(istBeleg(d('Foto.JPG', '')), true);
  assert.equal(istBeleg(d('Liste.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')), false);
  assert.equal(istBeleg(d('notiz.txt', '')), false);
});

test('erste passende Datei wird übernommen, Übergangenes wird gemeldet', () => {
  assert.deepEqual(belegWaehlen([d('a.pdf', 'application/pdf')]), { datei: d('a.pdf', 'application/pdf'), hinweis: null });
  const r = belegWaehlen([d('x.txt', 'text/plain'), d('b.pdf', 'application/pdf'), d('c.png', 'image/png')]);
  assert.equal(r.datei?.name, 'b.pdf');
  assert.match(r.hinweis!, /1 Datei\(en\) übergangen/);
  assert.match(r.hinweis!, /Nur ein Beleg je Position/);
  assert.deepEqual(belegWaehlen([d('x.txt', 'text/plain')]).datei, null);
  assert.deepEqual(belegWaehlen([]), { datei: null, hinweis: null });
});

test('Kostendialog nutzt die Ablagefläche statt des Datei-Buttons', () => {
  const src = readFileSync(path.join(ROOT, 'modules/miete/web/Kosten.tsx'), 'utf8');
  assert.match(src, /<AblageFlaeche ziel=\{belegZiel\}/);
  assert.match(src, /useAblageZiel\(paperless && !beleg \? belegZiel : null\)/);
  assert.doesNotMatch(src, /<input type="file"/);
});
