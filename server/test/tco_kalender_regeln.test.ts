/**
 * Vereinskalender – Regeln ohne Datenbank: Nachrücken von der Warteliste und Plan der Teilnahmegebühren.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gebuehrPlanen, nachrueckerWaehlen } from '../../modules/tco/server/kalender/regeln.js';

test('Warteliste: Reihenfolge der Anmeldung; wer mit Begleitung nicht passt, wird übersprungen und bleibt vorn', () => {
  const wl = [
    { adrnr: 'C', begleitung: 0, wartet_seit: '2026-05-03T10:00:00Z' },
    { adrnr: 'A', begleitung: 2, wartet_seit: '2026-05-01T10:00:00Z' },
    { adrnr: 'B', begleitung: 0, wartet_seit: '2026-05-02T10:00:00Z' },
  ];
  assert.deepEqual(nachrueckerWaehlen(wl, 0), []);
  assert.deepEqual(nachrueckerWaehlen(wl, 1), ['B'], 'A braucht drei Plätze und wartet weiter');
  assert.deepEqual(nachrueckerWaehlen(wl, 2), ['B', 'C']);
  assert.deepEqual(nachrueckerWaehlen(wl, 3), ['A']);
  assert.deepEqual(nachrueckerWaehlen(wl, 4), ['A', 'B']);
  assert.deepEqual(nachrueckerWaehlen(wl, null), ['A', 'B', 'C'], 'ohne Begrenzung rücken alle nach');
  assert.deepEqual(nachrueckerWaehlen([], 5), []);
});

test('Teilnahmegebühr: je Person mit Begleitung; gestellt, im Lauf, bezahlt, abweichend und entfallen', () => {
  const zusagen = [
    { adrnr: 'A', name: 'Anna', begleitung: 0 }, { adrnr: 'B', name: 'Ben', begleitung: 2 }, { adrnr: 'C', name: 'Caro', begleitung: 1 }, { adrnr: 'D', name: 'Dora', begleitung: 0 },
  ];
  const plan = gebuehrPlanen(12.5, zusagen, [
    { id: 1, adrnr: 'B', betrag: 37.5, status: 'OFFEN', laufid: null },
    { id: 2, adrnr: 'C', betrag: 12.5, status: 'OFFEN', laufid: '0000000004' },
    { id: 3, adrnr: 'D', betrag: 12.5, status: 'BEZAHLT', laufid: null },
    { id: 4, adrnr: 'E', betrag: 12.5, status: 'OFFEN', laufid: null },
  ], new Map([['E', 'Emil']]));
  assert.deepEqual(plan.map((z) => [z.name, z.personen, z.betrag, z.status, z.gestellt, z.abweichend]), [
    ['Anna', 1, 12.5, 'NEU', null, false], ['Ben', 3, 37.5, 'GESTELLT', 37.5, false], ['Caro', 2, 25, 'IM_LAUF', 12.5, true],
    ['Dora', 1, 12.5, 'BEZAHLT', 12.5, false], ['Emil', 0, 0, 'ENTFAELLT', 12.5, true],
  ]);
});
