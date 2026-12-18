/**
 * Theke: Kartenzahlung am SumUp-Kartenleser (Solo, Cloud API) – koppeln, Betrag an den Leser (Beleg minus Gutschein),
 * Stand abfragen und bei Erfolg kassieren, Fehlschlag und Abbrechen lassen den Beleg offen. SumUp als Attrappe.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
const { abrufUmleiten } = await import('../../modules/tco/server/zahlung/anbieter.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
}
const admin = client();
const V = '/api/m/tco/verzehr';

// ---- SumUp-Attrappe: Leser, Checkouts am Leser, Transaktionen
const aufrufe: { method: string; u: string; body: any }[] = [];
const tx = new Map<string, { status: string; amount: number; code: string }>();
let n = 0;
const antwort = (json: unknown, status = 200) => ({ status, text: async () => JSON.stringify(json) });
abrufUmleiten(async (u, init) => {
  const body = init.body?.startsWith('{') ? JSON.parse(init.body) : null;
  aufrufe.push({ method: init.method, u, body });
  assert.equal(init.headers.Authorization, 'Bearer sk_test');
  const R = 'https://api.sumup.com/v0.1/merchants/MC123/readers';
  if (u === R && init.method === 'POST') {
    if (body.pairing_code !== 'ABCD1234') return antwort({ message: 'invalid pairing code' }, 422);
    return antwort({ id: 'rdr_TEST', name: body.name, status: 'paired', device: { identifier: 'U1', model: 'solo' } }, 201);
  }
  if (u === `${R}/rdr_TEST/checkout` && init.method === 'POST') {
    const id = `ctx-${++n}`;
    tx.set(id, { status: 'PENDING', amount: body.total_amount.value / 100, code: `TC${n}` });
    return antwort({ data: { client_transaction_id: id } }, 201);
  }
  if (u === `${R}/rdr_TEST/terminate` && init.method === 'POST') return antwort({}, 204 as number);
  if (u === `${R}/rdr_TEST` && init.method === 'DELETE') return antwort({}, 200);
  const m = /\/v2\.1\/merchants\/MC123\/transactions\?client_transaction_id=([^&]+)$/.exec(u);
  if (m) {
    const t = tx.get(decodeURIComponent(m[1]));
    if (!t || t.status === 'NEU') return antwort({ message: 'Not found' }, 404);
    return antwort({ status: t.status, amount: t.amount, currency: 'EUR', transaction_code: t.code });
  }
  throw new Error(`unerwarteter Aufruf ${init.method} ${u}`);
});

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis, einstellungen) values ('tco.sumup', '', 'token', 'sk_test', ${sql.json({ merchant_code: 'MC123' })})
            on conflict (id) do update set geheimnis = excluded.geheimnis, einstellungen = excluded.einstellungen`;
  verbindungenCacheLeeren();
  await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, preis_gast, typ, menge) values
    ('100', '2020-01-01', '9999-12-31', 'PILS 0,33', 2.00, 2.50, 'G', '24')`;
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('8400', 'Clubhaus Verzehr', '')`;
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'THEKE', name: 'Theke', permissions: ['tco.verzehr:theke'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'tina', displayName: 'Tina', password: 'start-passwort', roles: ['THEKE'] })).status, 200);
});
after(async () => { abrufUmleiten(null); await app?.close(); await sql.end(); });

test('Kartenleser koppeln: nur Verwaltung, falscher Code abgewiesen, danach an der Theke sichtbar', async () => {
  const tina = await anmelden('tina');
  assert.equal((await tina('POST', `${V}/leser`, { code: 'ABCD1234' })).status, 403);
  assert.equal((await admin('POST', `${V}/leser`, { code: 'XYZ' })).status, 400);
  let r = await admin('POST', `${V}/leser`, { code: 'WRONG123', name: 'Theke' });
  assert.equal(r.status, 502, JSON.stringify(r.body));
  r = await admin('POST', `${V}/leser`, { code: 'abcd1234', name: 'Theke' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await admin('GET', `${V}/leser`)).body, { id: 'rdr_TEST', name: 'Theke' });
  assert.equal((await tina('GET', `${V}/theke`)).body.leser, 'Theke');
});

test('Karte am Leser: Betrag minus Gutschein, offen bis SumUp meldet, dann kassiert mit Gutschein; Fehlschlag und Abbruch lassen offen', async () => {
  const tina = client();
  assert.equal((await tina('POST', '/api/auth/login', { username: 'tina', password: 'neues-passwort' })).status, 200);
  await sql`update tco.gs_cfg set theke = true where id = 1`;
  await sql`insert into tco.gs_gutscheine (nummer, art, wert, preis, code, gueltig_bis, konto, status) values ('G-2026-950', 'WERT', 3, 3, 'ABCD-EFGH-JKMN', '2099-12-31', '8400', 'AUSGESTELLT')`;
  let r = await tina('POST', `${V}/theke/gast`, { gast_name: 'Kartenkunde', positionen: [{ prod_key: '100', anzahl: 4 }] }); // 10 €
  const rgnr = r.body.rgnr as string;
  r = await tina('POST', `${V}/theke/karte`, { rgnr, gutschein: 'ABCD-EFGH-JKMN' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.betrag, 7, '10 € minus 3 € Gutschein');
  assert.equal(aufrufe.at(-1)!.body.total_amount.value, 700);
  const id = r.body.id as number;
  // zweiter Versuch für denselben Beleg geht nicht, solange einer läuft
  assert.equal((await tina('POST', `${V}/theke/karte`, { rgnr })).status, 400);
  assert.equal((await tina('GET', `${V}/theke`)).body.karten.length, 1);
  // noch keine Transaktion (404) bzw. ausstehend → offen
  tx.get('ctx-1')!.status = 'NEU';
  assert.equal((await tina('GET', `${V}/theke/karte/${id}`)).body.status, 'OFFEN');
  tx.get('ctx-1')!.status = 'PENDING';
  assert.equal((await tina('GET', `${V}/theke/karte/${id}`)).body.status, 'OFFEN');
  let [b] = await sql`select status from tco.vz_belege where rgnr = ${rgnr}`;
  assert.equal(b.status, 'OFFEN');
  // erfolgreich → Beleg kassiert: Karte, Gutschein 3 €, SumUp-Code in der Bemerkung, Code nicht mehr gespeichert
  tx.get('ctx-1')!.status = 'SUCCESSFUL';
  r = await tina('GET', `${V}/theke/karte/${id}`);
  assert.equal(r.body.status, 'BEZAHLT', JSON.stringify(r.body));
  assert.equal(r.body.beleg.zahlart, 'KARTE');
  assert.equal(r.body.beleg.gutschein_betrag, 3);
  assert.match(r.body.beleg.bemerkung, /SumUp TC1/);
  [b] = await sql`select gutschein_code, transaktion from tco.vz_kartenzahlung where id = ${id}`;
  assert.deepEqual([b.gutschein_code, b.transaktion], [null, 'TC1']);
  assert.equal((await tina('GET', `${V}/theke`)).body.karten.length, 0);

  // Fehlschlag: Beleg bleibt offen, neuer Versuch möglich
  r = await tina('POST', `${V}/theke/gast`, { gast_name: 'Zweiter', positionen: [{ prod_key: '100', anzahl: 2 }] });
  const rg2 = r.body.rgnr as string;
  r = await tina('POST', `${V}/theke/karte`, { rgnr: rg2 });
  assert.equal(r.body.betrag, 5);
  tx.get('ctx-2')!.status = 'FAILED';
  assert.equal((await tina('GET', `${V}/theke/karte/${r.body.id}`)).body.status, 'FEHLGESCHLAGEN');
  assert.equal((await sql`select status from tco.vz_belege where rgnr = ${rg2}`)[0].status, 'OFFEN');
  // Abbrechen am Leser, solange noch keine Transaktion da ist
  r = await tina('POST', `${V}/theke/karte`, { rgnr: rg2 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  tx.get('ctx-3')!.status = 'NEU';
  r = await tina('POST', `${V}/theke/karte/${r.body.id}/abbrechen`, {});
  assert.equal(r.body.status, 'ABGEBROCHEN');
  assert.ok(aufrufe.some((a) => a.u.endsWith('/rdr_TEST/terminate')));
  assert.equal((await sql`select status from tco.vz_belege where rgnr = ${rg2}`)[0].status, 'OFFEN');
});

test('Ohne gekoppelten Leser keine Kartenzahlung; Entkoppeln', async () => {
  assert.equal((await admin('DELETE', `${V}/leser`, {})).status, 200);
  const tina = client();
  await tina('POST', '/api/auth/login', { username: 'tina', password: 'neues-passwort' });
  const r = await tina('POST', `${V}/theke/gast`, { gast_name: 'Dritter', positionen: [{ prod_key: '100', anzahl: 1 }] });
  assert.equal((await tina('POST', `${V}/theke/karte`, { rgnr: r.body.rgnr })).status, 400);
});
