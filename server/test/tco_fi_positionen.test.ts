// Aufteilung im Bankimport: SumUp – Einzahlung = Clubheimerträge − Kosten des Geldverkehrs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aufteilen } from '../../modules/tco/web/fi/positionen.js';
import { gebuehrZuHoch } from '../../modules/tco/server/fi/sumup-gebuehr.js';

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

test('SumUp: Umsatz statt Gebühr eingetragen fällt auf (Beleg 0000036687), übliche Gebühren nicht', () => {
  const text = 'SUMUP LIMITED SUMUP PID1455131 PAYOUT 081226';
  const pruefe = (bank: number, gebuehr: number) => gebuehrZuHoch(bank, text, aufteilen(bank, [t('8005', 0), t('4970', gebuehr, true)], false).positionen);
  assert.deepEqual(pruefe(10.85, 11), { gebuehr: 11, umsatz: 21.85 });
  assert.equal(pruefe(10.85, 0.15), null);
  assert.equal(pruefe(145.83, 4.07), null, '2,7 % kommt vor');
  assert.equal(pruefe(0.09, 0.01), null, 'ein Cent durch Rundung');
  assert.equal(gebuehrZuHoch(10, 'Volksbank', [{ betrag: 20 }, { betrag: -10 }]), null, 'nur SumUp');
  assert.equal(gebuehrZuHoch(50, text, [{ betrag: 100 }, { betrag: -48.6, text: 'SumUp Erstattung Online-Zahlung' }, { betrag: -1.4, text: 'SumUp Gebühren' }]), null, 'Erstattung ist keine Gebühr');
});
