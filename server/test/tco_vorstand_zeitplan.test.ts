/**
 * Vorstandssitzungen – Zeitplan der Tagesordnung (ohne Datenbank): voraussichtlicher Beginn je Punkt, verplant gegen verfügbar.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dauerText, zeitplan } from '../../modules/tco/server/vorstand/zeitplan.js';

test('Zeitplan: Beginn je Punkt aus den Dauern davor, Summe, verfügbar und Stand', () => {
  const p = zeitplan('19:30', '21:30', [10, null, 45, 30]);
  assert.deepEqual(p.start, ['19:30', '19:40', '19:40', '20:25']);
  assert.equal(p.geplant, 85);
  assert.equal(p.verfuegbar, 120);
  assert.equal(p.ende, '20:55');
  assert.equal(p.ohne, 1);
  assert.equal(p.stand, 'OK');
  assert.equal(zeitplan('19:30', '21:30', [60, 50]).stand, 'KNAPP', 'über 90 %');
  assert.equal(zeitplan('19:30', '21:30', [60, 60]).stand, 'KNAPP', 'genau 100 %');
  assert.equal(zeitplan('19:30', '21:30', [60, 61]).stand, 'ZU_VIEL');
});

test('Zeitplan: ohne Beginn keine Uhrzeiten, ohne Ende kein Stand, ohne Dauer nichts; über Mitternacht', () => {
  assert.deepEqual(zeitplan(null, null, [10, 20]).start, [null, null]);
  const o = zeitplan('19:30', null, [10, 20]);
  assert.deepEqual([o.verfuegbar, o.stand, o.ende], [null, null, '20:00']);
  const n = zeitplan('19:30', '21:00', [null, null]);
  assert.deepEqual([n.start, n.geplant, n.stand, n.ende], [[null, null], 0, null, null]);
  const m = zeitplan('23:00', '00:30', [60, 45]);
  assert.deepEqual([m.verfuegbar, m.start, m.ende, m.stand], [90, ['23:00', '00:00'], '00:45', 'ZU_VIEL']);
  assert.equal(dauerText(45), '45 Min.');
  assert.equal(dauerText(60), '1 Std.');
  assert.equal(dauerText(95), '1 Std. 35 Min.');
});
