/**
 * Online-Zahlung – ohne Datenbank: Regeln (Stand auswerten, Sitzung, Buchungstext, Gutscheinwert) und die Adapter für SumUp und
 * PayPal gegen aufgezeichnete Antworten (Anfragen, Kopfzeilen, Statusübersetzung, Einziehen bei PayPal, Fehlermeldungen).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paypal, sumup, type Abruf } from '../../modules/tco/server/zahlung/anbieter.js';
import { buchungstext, gutscheinWertFehler, referenz, sitzungLaeuft, standAuswerten } from '../../modules/tco/server/zahlung/regeln.js';
import { WEBHOOK_PFAD } from '../src/auth.js';
import type { Verbindung } from '../src/lib/verbindungen.js';

const v = (o: Partial<Verbindung>): Verbindung => ({ id: 'x', url: '', auth_art: 'header', auth_user: null, header_name: 'Authorization', geheimnis: null, einstellungen: {}, ...o });
/** Aufzeichnung: je Aufruf Methode, Adresse, Kopf, Inhalt; Antworten der Reihe nach */
function band(antworten: { status?: number; json: unknown }[]) {
  const aufrufe: { method: string; url: string; headers: Record<string, string>; body: any }[] = [];
  const abruf: Abruf = async (url, init) => {
    aufrufe.push({ method: init.method, url, headers: init.headers, body: init.body && init.body.startsWith('{') ? JSON.parse(init.body) : init.body });
    const a = antworten.shift();
    if (!a) throw new Error(`unerwarteter Aufruf ${init.method} ${url}`);
    return { status: a.status ?? 200, text: async () => JSON.stringify(a.json) };
  };
  return { abruf, aufrufe };
}

test('Stand auswerten: bezahlt nur mit genau dem Betrag in EUR', () => {
  assert.deepEqual(standAuswerten(50, { stand: 'BEZAHLT', betrag: 50, waehrung: 'EUR' }), { status: 'BEZAHLT', fehler: null });
  assert.deepEqual(standAuswerten(50, { stand: 'BEZAHLT', betrag: 49.99, waehrung: 'EUR' }).status, 'OFFEN');
  assert.match(standAuswerten(50, { stand: 'BEZAHLT', betrag: 49.99, waehrung: 'EUR' }).fehler!, /49\.99 € statt 50\.00 €/);
  assert.match(standAuswerten(50, { stand: 'BEZAHLT', betrag: 50, waehrung: 'USD' }).fehler!, /USD/);
  assert.equal(standAuswerten(50, { stand: 'BEZAHLT', betrag: null, waehrung: null }).status, 'OFFEN');
  assert.deepEqual(standAuswerten(50, { stand: 'ABGELAUFEN', betrag: 50, waehrung: 'EUR' }), { status: 'ABGELAUFEN', fehler: null });
  assert.deepEqual(standAuswerten(0.1 + 0.2, { stand: 'BEZAHLT', betrag: 0.3, waehrung: 'EUR' }).status, 'BEZAHLT', 'auf den Cent');
});

test('Referenz, Sitzung, Buchungstext, Gutscheinwert, Webhook-Pfade', () => {
  assert.equal(referenz(42), 'TCO-OZ-000042');
  const jetzt = new Date('2026-12-08T10:00:00Z');
  assert.equal(sitzungLaeuft(new Date('2026-12-08T09:40:00Z'), jetzt), true);
  assert.equal(sitzungLaeuft(new Date('2026-12-08T09:20:00Z'), jetzt), false);
  assert.equal(buchungstext('SUMUP', 'RECHNUNG', '2026_012', 'Gustav Gutschein'), 'Online SumUp: Rechnung 2026_012 Gustav Gutschein');
  assert.ok(buchungstext('PAYPAL', 'GUTSCHEIN', null, 'x'.repeat(80)).length <= 60);
  assert.equal(gutscheinWertFehler(50, 10, 300), null);
  assert.match(gutscheinWertFehler(5, 10, 300)!, /von 10 bis 300/);
  assert.match(gutscheinWertFehler(12.5, 10, 300)!, /ganzen Euro/);
  assert.match(gutscheinWertFehler(Number.NaN, 10, 300)!, /Wert/);
  assert.ok(WEBHOOK_PFAD.test('/api/m/tco/zahlung/webhook/sumup'));
  assert.ok(!WEBHOOK_PFAD.test('/api/m/tco/zahlung/start'));
  assert.ok(!WEBHOOK_PFAD.test('/api/admin/webhook/x'), 'nur Modulrouten');
  assert.ok(!WEBHOOK_PFAD.test('/api/m/tco/zahlung/webhook/sumup/../../start'));
});

test('SumUp: Hosted Checkout anlegen und Stand abfragen', async () => {
  const b = band([
    { json: { id: 'chk-1', status: 'PENDING', hosted_checkout_url: 'https://checkout.sumup.com/pay/chk-1' } },
    { json: { id: 'chk-1', status: 'PENDING', amount: 50, currency: 'EUR', transactions: [] } },
    { json: { id: 'chk-1', status: 'PAID', amount: 50, currency: 'EUR', transactions: [{ status: 'SUCCESSFUL', transaction_code: 'TX99' }] } },
    { status: 404, json: { message: 'Resource not found' } },
  ]);
  const a = sumup(v({ geheimnis: 'Bearer sup_sk_test', einstellungen: { merchant_code: 'MC1' } }), b.abruf);
  const r = await a.anlegen({ referenz: 'TCO-OZ-000001', betrag: 50, text: 'Hallenrechnung', zurueck: 'https://p/z', abbruch: 'https://p/z?abbruch=1', webhook: 'https://p/w' });
  assert.deepEqual(r, { extern_id: 'chk-1', url: 'https://checkout.sumup.com/pay/chk-1' });
  assert.equal(b.aufrufe[0].url, 'https://api.sumup.com/v0.1/checkouts');
  assert.equal(b.aufrufe[0].headers.Authorization, 'Bearer sup_sk_test', 'ohne doppeltes „Bearer“');
  assert.deepEqual(b.aufrufe[0].body, {
    checkout_reference: 'TCO-OZ-000001', amount: 50, currency: 'EUR', merchant_code: 'MC1', description: 'Hallenrechnung',
    redirect_url: 'https://p/z', return_url: 'https://p/w', hosted_checkout: { enabled: true },
  });
  assert.equal((await a.abfragen('chk-1', { einziehen: true, referenz: 'x' })).stand, 'OFFEN');
  const p = await a.abfragen('chk-1', { einziehen: true, referenz: 'x' });
  assert.deepEqual([p.stand, p.betrag, p.waehrung, p.transaktion], ['BEZAHLT', 50, 'EUR', 'TX99']);
  await assert.rejects(a.abfragen('chk-1', { einziehen: true, referenz: 'x' }), /SumUp: Stand abfragen: Anbieter meldet 404 – Resource not found/);
  await assert.rejects(sumup(v({ geheimnis: 'k' }), b.abruf).anlegen({ referenz: 'r', betrag: 1, text: 't', zurueck: 'z', abbruch: 'a', webhook: 'w' }), /Händlercode/);
});

test('PayPal: Bestellung anlegen, nach der Freigabe einziehen (idempotent), Abbruch und Ablehnung', async () => {
  const b = band([
    { json: { access_token: 'AT', expires_in: 32000 } },
    { json: { id: 'ORD-1', status: 'PAYER_ACTION_REQUIRED', links: [{ rel: 'self', href: 'x' }, { rel: 'payer-action', href: 'https://www.sandbox.paypal.com/checkoutnow?token=ORD-1' }] } },
    { json: { id: 'ORD-1', status: 'APPROVED', purchase_units: [{ amount: { currency_code: 'EUR', value: '24.00' } }] } },
    { json: { id: 'ORD-1', status: 'COMPLETED', purchase_units: [{ payments: { captures: [{ id: 'CAP-1', status: 'COMPLETED', amount: { currency_code: 'EUR', value: '24.00' } }] } }] } },
    { json: { id: 'ORD-2', status: 'PAYER_ACTION_REQUIRED', purchase_units: [{ amount: { currency_code: 'EUR', value: '5.00' } }] } },
    { json: { id: 'ORD-3', status: 'COMPLETED', purchase_units: [{ payments: { captures: [{ id: 'CAP-3', status: 'DECLINED', amount: { currency_code: 'EUR', value: '5.00' } }] } }] } },
  ]);
  const a = paypal(v({ auth_art: 'basic', auth_user: 'cid', geheimnis: 'sec' }), b.abruf);
  const r = await a.anlegen({ referenz: 'TCO-OZ-000002', betrag: 24, text: 'Teilnahme', zurueck: 'https://p/z', abbruch: 'https://p/z?abbruch=1', webhook: 'https://p/w' });
  assert.deepEqual(r, { extern_id: 'ORD-1', url: 'https://www.sandbox.paypal.com/checkoutnow?token=ORD-1' });
  assert.equal(b.aufrufe[0].url, 'https://api-m.sandbox.paypal.com/v1/oauth2/token');
  assert.equal(b.aufrufe[0].headers.Authorization, `Basic ${Buffer.from('cid:sec').toString('base64')}`);
  assert.equal(b.aufrufe[1].headers.Authorization, 'Bearer AT');
  assert.equal(b.aufrufe[1].headers['PayPal-Request-Id'], 'TCO-OZ-000002-anlegen');
  assert.deepEqual(b.aufrufe[1].body.purchase_units[0].amount, { currency_code: 'EUR', value: '24.00' });
  assert.equal(b.aufrufe[1].body.payment_source.paypal.experience_context.cancel_url, 'https://p/z?abbruch=1');
  // freigegeben → einziehen; das Zugriffsschlüssel wird wiederverwendet
  const p = await a.abfragen('ORD-1', { einziehen: true, referenz: 'TCO-OZ-000002' });
  assert.deepEqual([p.stand, p.betrag, p.transaktion], ['BEZAHLT', 24, 'CAP-1']);
  assert.deepEqual(b.aufrufe.slice(2).map((x) => `${x.method} ${x.url.replace('https://api-m.sandbox.paypal.com', '')}`), ['GET /v2/checkout/orders/ORD-1', 'POST /v2/checkout/orders/ORD-1/capture']);
  assert.equal(b.aufrufe[3].headers['PayPal-Request-Id'], 'TCO-OZ-000002-einziehen');
  assert.equal((await a.abfragen('ORD-2', { einziehen: false, referenz: 'r' })).stand, 'OFFEN');
  assert.equal((await a.abfragen('ORD-3', { einziehen: true, referenz: 'r' })).stand, 'FEHLGESCHLAGEN');
  await assert.rejects(paypal(v({ auth_art: 'basic' })).pruefen(), /Client-ID und Secret/);
});
