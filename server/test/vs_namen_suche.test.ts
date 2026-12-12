/** Namensfeld der Vorstandssitzung (Issue 667): Suchbegriff bei mehreren Namen und Namensform „Vorname Nachname“ */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suchbegriff, vorNach } from '../../modules/tco/web/vorstand/namenSuche.js';

test('gesucht wird der Name nach dem letzten Komma, die vorderen bleiben', () => {
  assert.deepEqual(suchbegriff('Mar'), { vorne: '', begriff: 'Mar' });
  assert.deepEqual(suchbegriff('Claudia Vogt, Ma'), { vorne: 'Claudia Vogt, ', begriff: 'Ma' });
  assert.deepEqual(suchbegriff('Claudia Vogt,'), { vorne: 'Claudia Vogt, ', begriff: '' });
  assert.deepEqual(suchbegriff('A, B , Cl '), { vorne: 'A, B , ', begriff: 'Cl' });
});

test('Teilnehmer- und Mitgliedernamen erscheinen als „Vorname Nachname“', () => {
  assert.equal(vorNach('Muster, Martina'), 'Martina Muster');
  assert.equal(vorNach('Gemeinde Oberthal'), 'Gemeinde Oberthal');
});
