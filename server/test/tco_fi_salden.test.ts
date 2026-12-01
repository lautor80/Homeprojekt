/**
 * FI-Belege: Salden zur Buchungsliste – Geldkonten (Bank, Kasse, Kredit) mit Bestand über die Jahre,
 * alle anderen Konten nur mit der Summe des gewählten Zeitraums.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istGeldkonto, saldenBilden } from '../../modules/tco/server/fi/daten.js';

test('Geldkonto: nur Kennzahl BA und BK', () => {
  assert.deepEqual(['BA', 'BK', '', null, undefined, 'XX'].map(istGeldkonto), [true, true, false, false, false, false]);
});

test('Erlöskonto: Summe des Zeitraums ohne Vortrag, laufend je Tag', () => {
  // 97 Positionen zu 28,50 im Haben an einem Tag
  const r = saldenBilden(0, [{ datum: '2026-12-01', s: -2764.5 }]);
  assert.deepEqual(r, { tag: { '2026-12-01': -2764.5 }, aktuell: -2764.5, aktuellDatum: '2026-12-01' });
  assert.deepEqual(saldenBilden(0, [{ datum: '2026-10-05', s: 120 }, { datum: '2026-11-02', s: 120 }]).tag, { '2026-10-05': 120, '2026-11-02': 240 });
});

test('Geldkonto: Jahresanfang wird fortgeschrieben; ohne Buchung bleibt der Startwert', () => {
  assert.deepEqual(saldenBilden(1000, [{ datum: '2026-10-05', s: -120 }, { datum: '2026-11-02', s: -120.1 }]),
    { tag: { '2026-10-05': 880, '2026-11-02': 759.9 }, aktuell: 759.9, aktuellDatum: '2026-11-02' });
  assert.deepEqual(saldenBilden(1000, []), { tag: {}, aktuell: 1000, aktuellDatum: null });
  assert.deepEqual(saldenBilden(0, []), { tag: {}, aktuell: 0, aktuellDatum: null });
});
