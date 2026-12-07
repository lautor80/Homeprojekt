import test from 'node:test';
import assert from 'node:assert/strict';
import { zeitraumAusWert } from '../../modules/tco/web/fi/zeitraumwert.js';

test('FI-Belege: Zeitraum mit doppelten Leerzeichen um den Gedankenstrich (UI5-Ausgabe)', () => {
  assert.deepEqual(zeitraumAusWert('2026-06-01  –  2026-07-31'), ['2026-06-01', '2026-07-31']);
});

test('FI-Belege: Zeitraum mit einfachem Trenner und Bindestrich', () => {
  assert.deepEqual(zeitraumAusWert('2026-06-01 – 2026-07-31'), ['2026-06-01', '2026-07-31']);
  assert.deepEqual(zeitraumAusWert('2026-06-01 - 2026-07-31'), ['2026-06-01', '2026-07-31']);
  assert.deepEqual(zeitraumAusWert(' 2026-06-01–2026-07-31 '), ['2026-06-01', '2026-07-31']);
});

test('FI-Belege: unvollständiger oder leerer Zeitraum ergibt null', () => {
  assert.equal(zeitraumAusWert(''), null);
  assert.equal(zeitraumAusWert(undefined), null);
  assert.equal(zeitraumAusWert('2026-06-01'), null);
  assert.equal(zeitraumAusWert('01.06.2026 – 31.07.2026'), null);
});
