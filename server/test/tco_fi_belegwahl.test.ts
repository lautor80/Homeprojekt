import test from 'node:test';
import assert from 'node:assert/strict';
import { anderweitigBelegt, ohneBelegte } from '../../modules/tco/web/fi/belegwahl.js';

const rows = [
  { uid: 1, belege: [3321], belegText: '', neu: true },
  { uid: 2, belege: [], belegText: '', neu: true },
  { uid: 3, belege: [3291], belegText: 'Rechnung 2026_084', neu: true }, // nur Vorschlag
  { uid: 4, belege: [3100], belegText: '', neu: false }, // schon gebucht
];
const offen = [{ id: 3291 }, { id: 3321 }, { id: 3323 }];

test('Bankimport: fest gewählter Beleg wird beim nächsten Umsatz nicht mehr angeboten', () => {
  const belegt = anderweitigBelegt(rows, 2);
  assert.deepEqual(belegt, [3321]);
  assert.deepEqual(ohneBelegte(offen, belegt, []).map((b) => b.id), [3291, 3323]);
});

test('Bankimport: der eigene Beleg bleibt in der Auswahl des Umsatzes sichtbar', () => {
  const belegt = anderweitigBelegt(rows, 1);
  assert.deepEqual(belegt, []);
  assert.deepEqual(ohneBelegte(offen, belegt, [3321]).map((b) => b.id), [3291, 3321, 3323]);
});

test('Bankimport: eigene Vorauswahl geht vor, auch wenn ein anderer Umsatz denselben Beleg trägt', () => {
  assert.deepEqual(ohneBelegte(offen, [3321, 3323], [3321]).map((b) => b.id), [3291, 3321]);
});
