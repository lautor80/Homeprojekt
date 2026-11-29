/**
 * Mitgliedsantrag einer Person, die schon Mitglied ist – Regeln ohne Datenbank (umstellungPlan):
 * identischer laufender Vertrag ⇒ keine Aktion; neue Mitgliedschaft ⇒ die bisherige steht zur Entscheidung (beenden oder belassen).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { altKey, umstellungPlan } from '../../modules/tco/server/antrag/plan.js';

const AKTIV = { art: '2', name: 'Mitgliedsbeitrag Aktiv' }, FAMILIE = { art: '8', name: 'Mitgliedsbeitrag Familien' }, TRAINING = { art: '90', name: 'Jugendtraining TCO' };
const v = (vertragnr: string, a: { art: string; name: string }, vertragbegin: string, vertragende: string | null = null) => ({ vertragnr, art: a.art, artname: a.name, vertragbegin, vertragende });

test('identischer Vertrag läuft bereits (auch mit anderem Startdatum): keine Aktion, nichts endet', () => {
  const [s] = umstellungPlan([v('1', FAMILIE, '2026-07-01')], [FAMILIE], '2026-11-28');
  assert.equal(s.laeuft?.vertragnr, '1');
  assert.equal(s.beginn, null);
  assert.deepEqual(s.enden, []);
});

test('andere Mitgliedschaft läuft: neue beginnt zum nächsten 1.1./1.7., die bisherige steht zur Entscheidung (Ende am Vortag)', () => {
  const [s] = umstellungPlan([v('1', AKTIV, '2020-01-01'), v('2', TRAINING, '2024-05-01')], [FAMILIE], '2026-11-28');
  assert.equal(s.laeuft, null);
  assert.deepEqual([s.beginn, s.bis], ['2027-01-01', '2026-12-31']);
  assert.deepEqual(s.enden.map((x) => x.vertragnr), ['1'], 'nur die Mitgliedschaft, das Training bleibt');
  assert.equal(altKey('0000001549', s.enden[0].vertragnr), '0000001549:1');
});

test('bisherige Mitgliedschaft endet ohnehin vorher bzw. beginnt erst später: keine Entscheidung nötig', () => {
  const [s] = umstellungPlan([v('1', AKTIV, '2020-01-01', '2026-12-31'), v('2', AKTIV, '2027-07-01')], [FAMILIE], '2026-11-28');
  assert.deepEqual(s.enden, []);
  assert.deepEqual(s.spaeter.map((x) => x.vertragnr), ['2']);
});

test('Training: je laufendem Vertrag eine gewählte Einheit gedeckt – das zweite kommt dazu, ohne dass etwas endet', () => {
  const plan = umstellungPlan([v('1', FAMILIE, '2026-07-01'), v('2', TRAINING, '2026-09-01')], [FAMILIE, TRAINING, TRAINING], '2026-11-28');
  assert.deepEqual(plan.map((s) => s.laeuft?.vertragnr ?? null), ['1', '2', null]);
  assert.equal(plan[2].beginn, '2026-12-01');
  assert.deepEqual(plan[2].enden, []);
});
