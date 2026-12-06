/**
 * Spielbericht-PDF und Erfassungsbogen öffnen im PDF-Dialog des Portals (Drucken, Teilen, Herunterladen, Schließen) statt
 * in einem neuen Fenster – in der installierten App gab es dort keinen Rückweg.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lies = (p: string) => readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), 'utf8');

test('PDF-Dialog: Drucken, Teilen, Herunterladen, Schließen', () => {
  const d = lies('web/src/components/PdfDialog.tsx');
  for (const k of ['>Drucken<', '>Teilen<', '>Herunterladen<', '>Schließen<']) assert.ok(d.includes(k), k);
  assert.match(d, /export function pdfDrucken/);
  assert.match(d, /navigator\.share\(\{ files: \[datei\]/);
});

test('Spielbericht: PDF und Erfassungsbogen im Dialog, kein neues Fenster', () => {
  const sb = lies('modules/tco/web/sport/Spielbericht.tsx');
  const wz = lies('modules/tco/web/sport/SpielberichtWerkzeuge.tsx');
  assert.ok(!/window\.open\([^)]*\/pdf/.test(sb), 'Spielbericht-PDF nicht per window.open');
  assert.ok(!/window\.open\([^)]*\/bogen/.test(wz), 'Erfassungsbogen nicht per window.open');
  assert.match(sb, /<PdfDialog url=\{`\$\{SB\}\/\$\{id\}\/pdf`\}/);
  assert.match(wz, /<PdfDialog url=\{`\$\{SB\}\/\$\{id\}\/bogen/);
});
