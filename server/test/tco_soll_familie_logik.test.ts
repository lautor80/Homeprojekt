/**
 * Sollstellung: Der Familienbeitrag wird je Familie nur einmal eingezogen (reine Logik, ohne Datenbank).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familienGruppen, familienbeitragEnthalten, istFamilienbeitrag, type FamilienVertrag } from '../../modules/tco/server/soll/logik.js';

const v = (key: string, familie: string, o: Partial<FamilienVertrag> = {}): FamilienVertrag =>
  ({ key, familie, indiv: false, vertragBetrag: 0, selbstzahler: false, beginn: '2026-01-01', erledigt: false, ...o });

test('Familienbeitrag wird am Namen der Beitragsart erkannt', () => {
  assert.ok(istFamilienbeitrag('Mitgliedsbeitrag Familien'));
  assert.ok(istFamilienbeitrag('Mitgliedsbeitrag Familien bis 2011'));
  assert.ok(!istFamilienbeitrag('Mitgliedsbeitrag Aktiv'));
  assert.ok(!istFamilienbeitrag(null));
});

test('Familien: verbunden über Zahler und Familienverknüpfung, auch über mehrere Schritte', () => {
  // Kind 2 zahlt über Mutter 1, Vater 3 ist mit der Mutter verknüpft, Kind 4 zahlt über den Vater; 5 steht allein
  const f = familienGruppen([['0000000002', '0000000001'], ['1', '3'], ['0000000004', '0000000003'], ['0000000005', ''], ['0000000005', '0000000000']]);
  assert.equal(f('2'), f('0000000001'));
  assert.equal(f('4'), f('1'));
  assert.equal(f('3'), f('2'));
  assert.notEqual(f('5'), f('1'));
  assert.equal(f(''), '');
});

test('Familienbeitrag: je Familie trägt genau ein Vertrag', () => {
  // wie nach Mitgliedsantrag/Vertragsangebot: Hauptperson mit Betrag, weitere Personen mit 0 € am Vertrag
  let e = familienbeitragEnthalten([v('B|1', 'F1'), v('A|1', 'F1', { vertragBetrag: 125, selbstzahler: true }), v('C|1', 'F1', { selbstzahler: true })]);
  assert.deepEqual([...e].sort(), [['B|1', 'A|1'], ['C|1', 'A|1']]);

  // alle mit Betrag am Vertrag: der Selbstzahler trägt, bei Gleichstand der älteste Vertrag
  e = familienbeitragEnthalten([v('B|1', 'F1', { vertragBetrag: 125 }), v('A|1', 'F1', { vertragBetrag: 125, selbstzahler: true })]);
  assert.deepEqual([...e], [['B|1', 'A|1']]);
  e = familienbeitragEnthalten([v('A|1', 'F1', { beginn: '2026-05-01' }), v('B|1', 'F1', { beginn: '2020-01-01' })]);
  assert.deepEqual([...e], [['A|1', 'B|1']]);

  // schon eingezogen: der Lauf zählt, auch wenn ein anderer Vertrag sonst getragen hätte
  e = familienbeitragEnthalten([v('A|1', 'F1', { vertragBetrag: 125, selbstzahler: true }), v('B|1', 'F1', { erledigt: true })]);
  assert.deepEqual([...e], [['A|1', 'B|1']]);

  // individueller Betrag ist eine bewusste Ausnahme und bleibt; zwei eingezogene bleiben beide „bereits eingezogen“
  e = familienbeitragEnthalten([v('A|1', 'F1', { indiv: true, vertragBetrag: 60 }), v('B|1', 'F1', { indiv: true, vertragBetrag: 60 }), v('C|1', 'F1')]);
  assert.deepEqual([...e], [['C|1', 'A|1']]);
  assert.equal(familienbeitragEnthalten([v('A|1', 'F1', { erledigt: true }), v('B|1', 'F1', { erledigt: true })]).size, 0);

  // andere Familien und Einzelne bleiben unberührt
  e = familienbeitragEnthalten([v('A|1', 'F1'), v('X|1', 'F2'), v('Y|1', '')]);
  assert.equal(e.size, 0);
});
