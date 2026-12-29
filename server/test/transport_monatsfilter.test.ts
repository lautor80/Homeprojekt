/** Auftragsliste Euroflex: Filter „Monat“ nach Anlagedatum (modules/transport/web/monat.ts). Ohne Datenbank. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MONATE_ALLE, imMonat, monatsAuswahl } from '../../modules/transport/web/monat.js';

test('Monat: Anlagedatum entscheidet, „Alle Monate“ zeigt alles, auch ohne Datum', () => {
  assert.equal(imMonat('2026-03-31', '03'), true);
  assert.equal(imMonat('2025-03-01', '03'), true, 'mit „Alle Jahre“ in jedem Jahr');
  assert.equal(imMonat('2026-04-01', '03'), false);
  assert.equal(imMonat(null, '03'), false);
  assert.equal(imMonat(null, MONATE_ALLE), true);
});

test('Auswahl: „Alle Monate“ und zwölf Monate mit Anzahl', () => {
  const a = monatsAuswahl(['2026-01-05', '2026-01-31', '2026-12-24', null]);
  assert.equal(a.length, 13);
  assert.deepEqual([a[0], a[1], a[2], a[12]], [
    { key: 'ALL', text: 'Alle Monate' }, { key: '01', text: 'Januar (2)' }, { key: '02', text: 'Februar (0)' }, { key: '12', text: 'Dezember (1)' },
  ]);
});
