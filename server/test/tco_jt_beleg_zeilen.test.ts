/**
 * Abrechnung Jugendtraining → Trainerübersicht: Spalte „Beleg“ mehrzeilig bei langen Texten
 * (modules/tco/web/jt/belegZeilen.ts) – reine Funktionen und Quelltext, ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { belegZeilen, zeilenHoehe } from '../../modules/tco/web/jt/belegZeilen.js';

test('Beleg: kurze Texte bleiben einzeilig', () => {
  assert.deepEqual(belegZeilen('Keine Stunden'), ['Keine Stunden']);
  assert.deepEqual(belegZeilen('Nicht gedruckt'), ['Nicht gedruckt']);
  assert.deepEqual(belegZeilen('2026_11 abgelegt · DOKID 003323'), ['2026_11 abgelegt · DOKID 003323']);
  assert.deepEqual(belegZeilen(null), ['']);
});

test('Beleg: freigegeben und andere lange Texte stehen auf zwei Zeilen', () => {
  assert.deepEqual(belegZeilen('2026_11 freigegeben am 01.12.2026 – zur Zahlung · DOKID 003323'),
    ['2026_11 freigegeben am 01.12.2026', 'zur Zahlung · DOKID 003323']);
  assert.deepEqual(belegZeilen('2026_11 freigegeben – Trainer bittet um Öffnung · DOKID 003323'),
    ['2026_11 freigegeben', 'Trainer bittet um Öffnung · DOKID 003323']);
  assert.deepEqual(belegZeilen('2026_11 Nachmeldung +2 Std. – bitte neu drucken · DOKID 003323'),
    ['2026_11 Nachmeldung +2 Std.', 'bitte neu drucken · DOKID 003323']);
  assert.deepEqual(belegZeilen('2026_11 abgelegt, bezahlt am 01.12.2026 · DOKID 003323'),
    ['2026_11 abgelegt, bezahlt am 01.12.2026', 'DOKID 003323']);
});

test('Zeilenhöhe: Standard, solange alles einzeilig ist – sonst Platz für die zweite Zeile', () => {
  const z = (status: string, frei = false, oeffnung = false, stunden = 10) =>
    ({ status, stunden, freigegeben_am: frei ? '2026-12-01T06:00:00Z' : null, oeffnung_angefragt_am: oeffnung ? '2026-12-01' : null });
  assert.equal(zeilenHoehe([]), 44);
  assert.equal(zeilenHoehe([z('Keine Stunden', false, false, 0), z('2026_11 abgelegt · DOKID 003323')]), 44);
  assert.equal(zeilenHoehe([z('Nicht gedruckt'), z('2026_11 freigegeben am 01.12.2026 – zur Zahlung · DOKID 003323', true)]), 64);
  assert.equal(zeilenHoehe([z('2026_11 freigegeben – Trainer bittet um Öffnung · DOKID 003323', true, true)]), 84);
});

test('Oberfläche: Trainerübersicht nutzt die Zeilen und die Zeilenhöhe', () => {
  const src = readFileSync(fileURLToPath(new URL('../../modules/tco/web/jt/Jugendtraining.tsx', import.meta.url)), 'utf8');
  assert.match(src, /belegZeilen\(row\.original\.status\)/);
  assert.match(src, /rowHeight=\{zeilenHoehe\(m\.abrechnung\)\}/);
});
