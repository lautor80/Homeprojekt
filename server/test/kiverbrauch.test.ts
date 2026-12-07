/**
 * Claude-Verbrauch je Anwendung (Administration → Einstellungen → <Anwendung> → Claude-Verbrauch):
 * Aufbereitung der Usage-API, Zugang je Anwendung getrennt und maskiert, Abruf mit Auswahl der API-Schlüssel,
 * Rechte je Anwendung und Funktionsschalter (App „Claude-Verbrauch“, Funktion „Täglicher Abruf“).
 * Anthropic wird nicht aufgerufen – fetch ist durch eine Attrappe ersetzt.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrufZeitraum, adminSchluesselFehler, auswahlLesen, passt, zeilenAusBericht } from '../src/lib/kiverbrauch-logik.js';
import { zeitraum, kurz } from '../../web/src/pages/einstellungen/claudeZeitraum.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const lesen = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

// ------------------------------------------------------------------ reine Logik (ohne Datenbank)

const BUCKETS = [
  {
    starting_at: '2026-11-30T00:00:00Z', ending_at: '2026-12-01T00:00:00Z',
    results: [
      { api_key_id: 'apikey_kv_A', model: 'claude-opus-5-5', uncached_input_tokens: 100, cache_read_input_tokens: 30, cache_creation: { ephemeral_5m_input_tokens: 5, ephemeral_1h_input_tokens: 7 }, output_tokens: 50 },
      { api_key_id: 'apikey_kv_B', model: 'claude-sonnet-5-5', uncached_input_tokens: 1000, cache_read_input_tokens: 0, cache_creation: null, output_tokens: 200 },
      { api_key_id: null, model: 'claude-haiku-5-5', uncached_input_tokens: 9, output_tokens: 1 },
      { api_key_id: 'apikey_kv_A', model: 'claude-opus-5-5', uncached_input_tokens: 0, output_tokens: 0 },
    ],
  },
  {
    starting_at: '2026-12-01T00:00:00Z',
    results: [{ api_key_id: 'apikey_kv_A', model: 'claude-opus-5-5', uncached_input_tokens: 1, cache_read_input_tokens: 2, cache_creation: { ephemeral_5m_input_tokens: 3 }, output_tokens: 4 }],
  },
];
const NAMEN = new Map([['apikey_kv_A', 'Portal TCO'], ['apikey_kv_B', 'Euroflex Belege']]);

test('Logik: Buckets → Zeilen je Tag, Schlüssel und Modell; Cache-Arten summiert; leere Zeilen entfallen', () => {
  const z = zeilenAusBericht(BUCKETS, NAMEN, []);
  assert.deepEqual(z.map((x) => [x.tag, x.api_key_id, x.api_key_name, x.modell, x.input, x.output, x.cache_schreiben, x.cache_lesen]), [
    ['2026-11-30', '', null, 'claude-haiku-5-5', 9, 1, 0, 0],
    ['2026-11-30', 'apikey_kv_A', 'Portal TCO', 'claude-opus-5-5', 100, 50, 12, 30],
    ['2026-11-30', 'apikey_kv_B', 'Euroflex Belege', 'claude-sonnet-5-5', 1000, 200, 0, 0],
    ['2026-12-01', 'apikey_kv_A', 'Portal TCO', 'claude-opus-5-5', 1, 4, 3, 2],
  ]);
});

test('Logik: Auswahl der API-Schlüssel nach Name oder Id, ohne Groß-/Kleinschreibung; ohne Schlüssel nur ohne Auswahl', () => {
  assert.deepEqual(auswahlLesen(' Portal TCO, apikey_kv_B ;\nportal tco,, '), ['Portal TCO', 'apikey_kv_B']);
  assert.deepEqual(auswahlLesen(['a', ' ', 'A', 'b']), ['a', 'b']);
  assert.equal(passt([], '', null), true);
  assert.equal(passt(['portal tco'], 'apikey_kv_A', 'Portal TCO'), true);
  assert.equal(passt(['APIKEY_KV_A'], 'apikey_kv_A', null), true);
  assert.equal(passt(['Portal TCO'], '', null), false);
  assert.deepEqual(zeilenAusBericht(BUCKETS, NAMEN, ['euroflex belege']).map((x) => x.api_key_id), ['apikey_kv_B']);
});

test('Logik: Abrufzeitraum in ganzen UTC-Tagen, Admin-Schlüssel geprüft', () => {
  const r = abrufZeitraum(7, new Date('2026-12-07T05:30:00Z'));
  assert.deepEqual([r.von.toISOString(), r.bis.toISOString()], ['2026-12-01T00:00:00.000Z', '2026-12-08T00:00:00.000Z']);
  assert.equal(abrufZeitraum(0, new Date('2026-12-07T05:30:00Z')).von.toISOString(), '2026-12-07T00:00:00.000Z');
  assert.equal(adminSchluesselFehler(''), null);
  assert.equal(adminSchluesselFehler('sk-ant-admin01-abc'), null);
  assert.match(adminSchluesselFehler('sk-ant-api03-abc')!, /normaler API-Schlüssel/);
  assert.match(adminSchluesselFehler('irgendwas')!, /sk-ant-admin/);
  assert.match(adminSchluesselFehler('sk-ant-admin01 abc')!, /Leerzeichen/);
});

test('Oberfläche: Zeiträume und Kurzform der Kennzahlen', () => {
  const jetzt = new Date('2026-03-15T10:00:00Z');
  assert.deepEqual(zeitraum('monat', jetzt), { von: '2026-03-01', bis: '2026-03-15' });
  assert.deepEqual(zeitraum('vormonat', jetzt), { von: '2026-02-01', bis: '2026-02-28' });
  assert.deepEqual(zeitraum('7', jetzt), { von: '2026-03-09', bis: '2026-03-15' });
  assert.deepEqual(zeitraum('30', jetzt), { von: '2026-02-14', bis: '2026-03-15' });
  assert.deepEqual(zeitraum('jahr', jetzt), { von: '2026-01-01', bis: '2026-03-15' });
  assert.deepEqual(zeitraum('vormonat', new Date('2026-01-10T00:00:00Z')), { von: '2025-12-01', bis: '2025-12-31' });
  assert.equal(kurz(950), '950');
  assert.equal(kurz(12_345), '12,3 Tsd.');
  assert.equal(kurz(4_560_000), '4,56 Mio.');
});

test('Anwendungen: TC Oberthal, Euroflex und Vermietung melden Rechte, Funktion und Kapitel je für sich an', () => {
  for (const [modul, ordner] of [['tco', 'tco'], ['transport', 'transport'], ['miete', 'miete']]) {
    const server = lesen(`modules/${ordner}/server/index.ts`) + lesen(`modules/${ordner}/server/${ordner === 'miete' ? 'index' : 'funktionen'}.ts`);
    const web = lesen(`modules/${ordner}/web/index.ts`);
    for (const art of ['display', 'edit']) {
      assert.match(server, new RegExp(`area: 'Einstellungen', app: 'Claude-Verbrauch', id: '${modul}\\.kiverbrauch:${art}'`), `${modul}: Recht ${art}`);
    }
    assert.match(server, new RegExp(`id: '${modul}\\.kiverbrauch\\.abruf', app: 'Claude-Verbrauch'`), `${modul}: Funktion „Täglicher Abruf“`);
    assert.match(server, new RegExp(`kiAbrufAktiv: \\(\\) => funktionAktiv\\('${modul}\\.kiverbrauch\\.abruf'\\)`), `${modul}: Job fragt die Funktion ab`);
    assert.match(web, new RegExp(`\\{ id: 'claude', text: 'Claude-Verbrauch',[^}]*permission: '${modul}\\.kiverbrauch:display', component: claudeVerbrauch\\('${modul}', '${modul}\\.kiverbrauch\\.abruf'\\) \\}`), `${modul}: Kapitel`);
  }
});

// ------------------------------------------------------------------ Server mit Datenbank

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco,miete';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { automatischAbrufbar } = await import('../src/lib/kiverbrauch.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, pfad: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: pfad, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: String(res.headers['content-type']).includes('json') ? JSON.parse(res.body) : res.body };
  };
}

/** Attrappe der Admin-API: zwei Seiten Verbrauch, eine Seite Schlüsselnamen; merkt sich die Aufrufe */
const aufrufe: { url: string; key: string | null }[] = [];
let antwortStatus = 200;
const echtesFetch = globalThis.fetch;
function attrappe() {
  globalThis.fetch = (async (eingabe: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(eingabe));
    aufrufe.push({ url: u.toString(), key: new Headers(init?.headers).get('x-api-key') });
    if (antwortStatus !== 200) return new Response(JSON.stringify({ error: { message: 'invalid x-api-key' } }), { status: antwortStatus });
    if (u.pathname === '/v1/organizations/api_keys') {
      return new Response(JSON.stringify({ data: [...NAMEN].map(([id, name]) => ({ id, name })), has_more: false, last_id: 'apikey_kv_B' }));
    }
    const heute = new Date().toISOString().slice(0, 10);
    const seite2 = u.searchParams.get('page') === 'seite-2';
    const data = seite2
      ? [{ starting_at: `${heute}T00:00:00Z`, results: [{ api_key_id: 'apikey_kv_A', model: 'claude-opus-5-5', uncached_input_tokens: 10, output_tokens: 5 }] }]
      : [{ starting_at: `${heute}T00:00:00Z`, results: [
        { api_key_id: 'apikey_kv_A', model: 'claude-sonnet-5-5', uncached_input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 20, cache_creation: { ephemeral_5m_input_tokens: 4 } },
        { api_key_id: 'apikey_kv_B', model: 'claude-sonnet-5-5', uncached_input_tokens: 7000, output_tokens: 3000 },
      ] }];
    return new Response(JSON.stringify({ data, has_more: !seite2, next_page: seite2 ? null : 'seite-2' }));
  }) as typeof fetch;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade;
                    drop schema if exists miete cascade; drop schema if exists core cascade; drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await client()('POST', '/api/setup', { orgName: 'KI Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  attrappe();
});
after(async () => { globalThis.fetch = echtesFetch; await app?.close(); await sql.end(); });

const HEUTE = () => new Date().toISOString().slice(0, 10);

test('Zugang je Anwendung: nur Admin-Schlüssel, maskiert, Anwendungen getrennt, mit Änderungsbeleg', async () => {
  const admin = client();
  assert.equal((await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' })).status, 200);

  let r = await admin('GET', '/api/kiverbrauch/tco');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.zugang.adminKey, r.body.darfPflegen, r.body.schluessel], ['', true, []]);
  assert.equal((await admin('GET', '/api/kiverbrauch/transport')).status, 404, 'Euroflex ist hier nicht aktiv');
  assert.equal((await admin('POST', '/api/kiverbrauch/tco/abrufen', {})).status, 400, 'ohne Admin-Schlüssel kein Abruf');

  r = await admin('PUT', '/api/kiverbrauch/tco/zugang', { adminKey: 'sk-ant-api03-normal', apiKeys: '' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /normaler API-Schlüssel/);

  r = await admin('PUT', '/api/kiverbrauch/tco/zugang', { adminKey: 'sk-ant-admin01-kvtest', apiKeys: 'Portal TCO' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', '/api/kiverbrauch/tco');
  assert.deepEqual([r.body.zugang.adminKey, r.body.zugang.apiKeys], ['********', ['Portal TCO']]);
  assert.equal((await admin('GET', '/api/kiverbrauch/miete')).body.zugang.adminKey, '', 'Vermietung hat ihren eigenen Zugang');

  // Maske = unverändert
  assert.equal((await admin('PUT', '/api/kiverbrauch/tco/zugang', { adminKey: '********', apiKeys: ['Portal TCO', 'apikey_kv_C'] })).status, 200);
  const [z] = await sql`select admin_secret, api_keys from core.ki_zugang where modul = 'tco'`;
  assert.deepEqual([z.admin_secret, z.api_keys], ['sk-ant-admin01-kvtest', ['Portal TCO', 'apikey_kv_C']]);

  const belege = await sql`select i.field, i.old_value, i.new_value from core.change_header h join core.change_item i on i.header_id = h.id
                           where h.object_type = 'KI_ZUGANG' and h.object_key = 'tco'`;
  assert.ok(belege.length > 0, 'Änderungsbeleg geschrieben');
  assert.ok(!JSON.stringify(belege).includes('sk-ant-admin01-kvtest'), 'Admin-Schlüssel im Beleg maskiert');
});

test('Abruf: Seiten der Usage-API, Namen der Schlüssel, nur ausgewählte Schlüssel; Auswertung je Schlüssel, Modell und Tag', async () => {
  const admin = client();
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  aufrufe.length = 0;
  let r = await admin('POST', '/api/kiverbrauch/tco/abrufen', { tage: 7 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(aufrufe.every((a) => a.key === 'sk-ant-admin01-kvtest'), 'Admin-Schlüssel der Anwendung im Header');
  const bericht = aufrufe.filter((a) => a.url.includes('/usage_report/messages'));
  assert.equal(bericht.length, 2, 'zweite Seite geholt');
  const p = new URL(bericht[0].url).searchParams;
  assert.deepEqual([p.getAll('group_by[]'), p.get('bucket_width')], [['api_key_id', 'model'], '1d']);

  r = await admin('GET', `/api/kiverbrauch/tco?von=${HEUTE()}&bis=${HEUTE()}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.schluessel.map((s: any) => [s.api_key_id, s.api_key_name, s.input, s.output, s.cache_schreiben, s.cache_lesen, s.summe]),
    [['apikey_kv_A', 'Portal TCO', 110, 55, 4, 20, 189]], 'Euroflex-Schlüssel gehört nicht zu TC Oberthal');
  assert.deepEqual(r.body.modelle.map((m: any) => [m.modell, m.summe]), [['claude-sonnet-5-5', 174], ['claude-opus-5-5', 15]]);
  assert.deepEqual(r.body.tage, [{ tag: HEUTE(), summe: 189 }]);
  assert.ok(r.body.zugang.abgerufenAm && !r.body.zugang.fehler);

  // Vermietung ohne Auswahl: alle Schlüssel, eigene Daten
  assert.equal((await admin('PUT', '/api/kiverbrauch/miete/zugang', { adminKey: 'sk-ant-admin01-kvmiete', apiKeys: '' })).status, 200);
  assert.equal((await admin('POST', '/api/kiverbrauch/miete/abrufen', { tage: 1 })).status, 200);
  r = await admin('GET', `/api/kiverbrauch/miete?von=${HEUTE()}&bis=${HEUTE()}`);
  assert.deepEqual(r.body.schluessel.map((s: any) => [s.api_key_id, s.summe]), [['apikey_kv_B', 10000], ['apikey_kv_A', 189]]);
  assert.equal((await admin('GET', `/api/kiverbrauch/tco?von=${HEUTE()}&bis=${HEUTE()}`)).body.schluessel.length, 1, 'TC Oberthal unverändert');

  // erneuter Abruf ersetzt den Zeitraum (keine doppelten Zeilen)
  assert.equal((await admin('POST', '/api/kiverbrauch/tco/abrufen', { tage: 7 })).status, 200);
  const [{ n }] = await sql`select count(*)::int as n from core.ki_verbrauch where modul = 'tco'`;
  assert.equal(n, 2);

  // Fehler von Anthropic: verständliche Meldung, steht am Zugang, Daten bleiben
  antwortStatus = 401;
  r = await admin('POST', '/api/kiverbrauch/tco/abrufen', { tage: 7 });
  antwortStatus = 200;
  assert.equal(r.status, 502);
  assert.match(r.body.message, /lehnt den Admin-Schlüssel ab/);
  r = await admin('GET', `/api/kiverbrauch/tco?von=${HEUTE()}&bis=${HEUTE()}`);
  assert.match(r.body.zugang.fehler, /lehnt den Admin-Schlüssel ab/);
  assert.equal(r.body.schluessel.length, 1);

  assert.equal((await admin('GET', '/api/kiverbrauch/tco?von=2026-02-01&bis=2026-01-01')).status, 400);
});

test('Rechte je Anwendung und Funktionsschalter', async () => {
  const admin = client();
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'KI_LESER', name: 'Claude-Verbrauch TCO lesen', permissions: ['tco.kiverbrauch:display'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'kileser', displayName: 'KI Leser', password: 'start-passwort', roles: ['KI_LESER'] })).status, 200);
  const leser = client();
  await leser('POST', '/api/auth/login', { username: 'kileser', password: 'start-passwort' });
  await leser('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' });

  let r = await leser('GET', '/api/kiverbrauch/tco');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.darfPflegen, false);
  assert.equal((await leser('GET', '/api/kiverbrauch/miete')).status, 403, 'Vermietung ist getrennt berechtigt');
  assert.equal((await leser('PUT', '/api/kiverbrauch/tco/zugang', { adminKey: '', apiKeys: '' })).status, 403);
  assert.equal((await leser('POST', '/api/kiverbrauch/tco/abrufen', {})).status, 403);

  // Täglicher Abruf: nur Anwendungen mit Schlüssel und eingeschalteter Funktion
  assert.deepEqual((await automatischAbrufbar()).sort(), ['miete', 'tco']);
  assert.equal((await admin('PUT', '/api/funktionen', { id: 'tco.kiverbrauch.abruf', aktiv: false })).status, 200);
  assert.deepEqual(await automatischAbrufbar(), ['miete']);
  assert.equal((await admin('GET', '/api/kiverbrauch/tco')).status, 200, 'ohne täglichen Abruf bleibt die Anzeige');
  assert.equal((await admin('PUT', '/api/funktionen', { id: 'tco.kiverbrauch.abruf', aktiv: true })).status, 200);

  // App „Claude-Verbrauch“ von TC Oberthal aus: für alle weg, auch für Administratoren – Vermietung bleibt
  assert.equal((await admin('PUT', '/api/funktionen', { id: 'a:tco:Claude-Verbrauch', aktiv: false })).status, 200);
  assert.equal((await admin('GET', '/api/kiverbrauch/tco')).status, 403);
  assert.equal((await admin('GET', '/api/kiverbrauch/miete')).status, 200);
  assert.deepEqual(await automatischAbrufbar(), ['miete']);
  assert.equal((await admin('PUT', '/api/funktionen', { id: 'a:tco:Claude-Verbrauch', aktiv: true })).status, 200);
});
