/**
 * T-Konten – Abschluss je Konto: Summe je Seite ohne Saldo (Vortrag eingeschlossen), Saldo als eigene Zeile
 * auf der ausgleichenden Seite. Ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { tkontoAbschluss } from '../../modules/tco/web/fi/tkontoabschluss.js';

test('Aufwandskonto: Summe Soll = Buchungen, Haben-Summe 0, Saldo auf der Habenseite', () => {
  const a = tkontoAbschluss({ vortrag: null, summeSoll: 3578.4, summeHaben: 0, saldo: 3578.4 });
  assert.deepEqual(a, { vortragSoll: 0, vortragHaben: 0, summeSoll: 3578.4, summeHaben: 0, saldo: { seite: 'haben', betrag: 3578.4 } });
});

test('Erlöskonto: Saldo steht auf der Sollseite, Summen ohne Saldo', () => {
  const a = tkontoAbschluss({ vortrag: null, summeSoll: 0, summeHaben: 139, saldo: -139 });
  assert.equal(a.summeSoll, 0);
  assert.equal(a.summeHaben, 139);
  assert.deepEqual(a.saldo, { seite: 'soll', betrag: 139 });
});

test('Geldkonto mit Vortrag: Vortrag zählt zur Sollsumme, Saldo nicht', () => {
  const a = tkontoAbschluss({ vortrag: 18038.54, summeSoll: 2933.17, summeHaben: 4254.2, saldo: 16717.51 });
  assert.equal(a.vortragSoll, 18038.54);
  assert.equal(a.summeSoll, 20971.71);
  assert.equal(a.summeHaben, 4254.2);
  assert.deepEqual(a.saldo, { seite: 'haben', betrag: 16717.51 });
});

test('negativer Vortrag steht im Haben, ausgeglichenes Konto ohne Saldozeile', () => {
  const a = tkontoAbschluss({ vortrag: -50, summeSoll: 50, summeHaben: 0, saldo: 0 });
  assert.equal(a.vortragHaben, 50);
  assert.equal(a.summeHaben, 50);
  assert.equal(a.saldo, null);
});

test('Oberfläche: Summen in eigener Gitterzeile, Saldo darunter', () => {
  const src = readFileSync(path.resolve(import.meta.dirname, '../../modules/tco/web/fi/FiTKonten.tsx'), 'utf8');
  assert.match(src, /tkontoAbschluss\(k\)/);
  const summe = src.indexOf('betrag={a.summeSoll}');
  const saldo = src.indexOf("a.saldo.seite === 'soll'");
  assert.ok(summe > 0 && saldo > summe, 'Saldo steht unter den Summen');
});
