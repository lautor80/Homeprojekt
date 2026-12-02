// Aufteilung im Bankimport: SumUp – Einzahlung = Clubheimerträge − Kosten des Geldverkehrs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aufteilen } from '../../modules/tco/web/fi/positionen.js';

const t = (gkonto: string, betrag: number, abzug = false) => ({ gkonto, betrag, text: null, rgnr: null, abzug });

test('SumUp: Gebühr positiv eingetragen erhöht die Clubheimerträge', () => {
  const r = aufteilen(5.92, [t('8005', 0), t('4970', 0.08, true)], false);
  assert.equal(r.betrag, 5.92);
  assert.deepEqual(r.positionen.map((p) => [p.gkonto, p.betrag]), [['8005', 6], ['4970', -0.08]]);
  assert.equal(Math.round(r.positionen.reduce((s, p) => s + p.betrag, 0) * 100) / 100, 5.92, 'Summe der Positionen = Einzahlung');
});

test('SumUp: negativ eingetragene Gebühr führt zum selben Ergebnis, ohne Gebühr bleibt alles auf 8005', () => {
  assert.deepEqual(aufteilen(95.5, [t('8005', 0), t('4970', -4.5, true)], false).positionen.map((p) => p.betrag), [100, -4.5]);
  assert.deepEqual(aufteilen(95.5, [t('8005', 0), t('4970', 0, true)], false).positionen.map((p) => p.betrag), [95.5, 0]);
});

test('gewöhnliche Aufteilung bleibt: weitere Positionen mindern den Rest', () => {
  assert.deepEqual(aufteilen(100, [t('8003', 0), t('8005', 30)], false).positionen.map((p) => p.betrag), [70, 30]);
  assert.deepEqual(aufteilen(0, [t('8003', 40), t('8005', 30)], true), { betrag: 70, positionen: [{ gkonto: '8003', betrag: 40, text: null, rgnr: null }, { gkonto: '8005', betrag: 30, text: null, rgnr: null }] });
});
