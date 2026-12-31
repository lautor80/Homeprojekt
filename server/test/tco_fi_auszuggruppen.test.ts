/** Übersicht der Kontoauszüge je Konto (31.12.2026, docs/tco/kontoauszuege.md) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jeKonto } from '../../modules/tco/web/fi/auszuggruppen.js';

test('Auszüge je Konto: Konten aufsteigend, ohne Konto zuletzt, Hinweise und offene Zeilen beim Konto', () => {
  const a = (id: number, konto: string | null, offen = 0, kontoName = '') => ({ id, konto, kontoName, offen: Array.from({ length: offen }, () => 0) });
  const r = jeKonto([a(1, '1200', 2, 'Volksbank'), a(2, null), a(3, '654', 1), a(4, '1200', 1, 'Volksbank')], ['Konto 1200: Auszug 1/2026 fehlt noch.', 'Konto 12: anderes', 'Allgemein']);
  assert.deepEqual(r.gruppen.map((g) => [g.titel, g.auszuege.map((x) => x.id), g.offen, g.hinweise]), [
    ['Konto 654', [3], 1, []], ['1200 Volksbank', [1, 4], 3, ['Auszug 1/2026 fehlt noch.']], ['Ohne Konto', [2], 0, []]]);
  assert.deepEqual(r.rest, ['Konto 12: anderes', 'Allgemein']);
  assert.deepEqual(jeKonto([], []), { gruppen: [], rest: [] });
});
