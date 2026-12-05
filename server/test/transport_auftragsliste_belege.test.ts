/**
 * Auftragsliste Euroflex – Belege in Paperless je Auftrag (modules/transport/server/belege.ts, web/belege.ts), reine Funktionen.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { belegeJeAuftrag } from '../../modules/transport/server/belege.js';
import { belegeSumme, belegeText } from '../../modules/transport/web/belege.js';
import { TRANSPORT_FUNKTIONEN } from '../../modules/transport/server/funktionen.js';

test('belegeJeAuftrag: Zahlen aus der Datenbank, Aufträge ohne Beleg fehlen', () => {
  const m = belegeJeAuftrag([
    { auftragsnr: '2099_9001', eingang: 2, eigen: '3' },
    { auftragsnr: '2099_9002', eingang: '0', eigen: 1 },
    { auftragsnr: '2099_9003', eingang: 0, eigen: 0 },
  ]);
  assert.deepEqual(m.get('2099_9001'), { eingang: 2, eigen: 3 });
  assert.deepEqual(m.get('2099_9002'), { eingang: 0, eigen: 1 });
  assert.equal(m.has('2099_9003'), false);
});

test('belegeText: Posteingang und eigene Ablage getrennt, Einzahl/Mehrzahl', () => {
  assert.equal(belegeText({ eingang: 2, eigen: 1 }), '2 Belege aus dem Posteingang · 1 eigener Beleg (Paperless)');
  assert.equal(belegeText({ eingang: 1, eigen: 0 }), '1 Beleg aus dem Posteingang (Paperless)');
  assert.equal(belegeText({ eingang: 0, eigen: 4 }), '4 eigene Belege (Paperless)');
  assert.equal(belegeText({ eingang: 0, eigen: 0 }), 'Keine Belege in Paperless');
  assert.equal(belegeText(null), 'Keine Belege in Paperless');
  assert.equal(belegeSumme({ eingang: 2, eigen: 3 }), 5);
  assert.equal(belegeSumme(undefined), 0);
});

test('Funktionsschalter transport.liste.belege mit Recht transport.belege:display', () => {
  const f = TRANSPORT_FUNKTIONEN.find((x) => x.id === 'transport.liste.belege');
  assert.ok(f);
  assert.deepEqual(f.permissions, ['transport.belege:display']);
});
