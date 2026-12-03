/**
 * Härtung nach außen gegen den laufenden Server (leere Test-Datenbank, wie api.test.ts): Sicherheits-Header,
 * Anmeldesperren, Sitzungsende beim Kennwortwechsel, Client-IP hinter dem Reverse Proxy.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) {
  throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
}
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'beispiel';
delete process.env.TRUST_PROXY;
delete process.env.SECURE_COOKIES;

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { CSP, F_CSP, proxyEinstellung, proxyVertrauen } = await import('../src/sicherheit.js');
const { schalterSetzen, schalterZustand } = await import('../src/funktionsschalter.js');
const { MAX_JE_IP, MAX_JE_KONTO } = await import('../src/routes/auth.js');

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;

/** Client mit Cookies; `ip` = Adresse der Verbindung, `kopf` = zusätzliche Header */
function client(ip = '198.51.100.1', kopf: Record<string, string> = {}) {
  let cookie = '';
  return async (method: string, pfad: string, payload?: unknown) => {
    const res = await app.inject({
      method: method as 'GET', url: pfad, payload: payload as object, remoteAddress: ip,
      headers: { cookie, 'x-portal-request': '1', ...kopf },
    });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, headers: res.headers, body: res.body && String(res.headers['content-type']).includes('json') ? JSON.parse(res.body) : null };
  };
}

before(async () => {
  await sql.unsafe(`drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  // Stellvertreter für die Oberfläche (web/dist gibt es im Test nicht): eine HTML-Seite und eine mit eigener CSP
  app.get('/__seite', async (_req, reply) => reply.type('text/html; charset=utf-8').send('<!doctype html><title>x</title>'));
  app.get('/__eigen', async (_req, reply) => reply.type('text/html').header('content-security-policy', 'sandbox').send('<p>x</p>'));
  const c = client();
  assert.equal((await c('POST', '/api/setup', { orgName: 'Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' })).status, 200);
});

after(async () => {
  await app?.close();
  await sql.end();
});

test('jede Antwort trägt den Grundschutz; die CSP nur HTML-Seiten, HSTS nicht über HTTP', async () => {
  const c = client();
  const daten = await c('GET', '/api/health');
  assert.equal(daten.status, 200);
  assert.equal(daten.headers['x-content-type-options'], 'nosniff');
  assert.equal(daten.headers['x-frame-options'], 'SAMEORIGIN');
  assert.equal(daten.headers['referrer-policy'], 'same-origin');
  assert.equal(daten.headers['content-security-policy'], undefined);
  assert.equal(daten.headers['strict-transport-security'], undefined);

  const seite = await c('GET', '/__seite');
  assert.equal(seite.headers['content-security-policy'], CSP);
  assert.equal(seite.headers['x-frame-options'], 'SAMEORIGIN');
  // auch Fehlerantworten
  assert.equal((await c('GET', '/api/gibt-es-nicht')).headers['x-content-type-options'], 'nosniff');
  // eine Route mit eigener CSP (Vorschau fremder Dateien) behält sie
  assert.equal((await c('GET', '/__eigen')).headers['content-security-policy'], 'sandbox');
});

test('Funktionsschalter „Content-Security-Policy“: aus = keine CSP, der Grundschutz bleibt', async () => {
  const vorher = schalterZustand();
  schalterSetzen({ ...vorher, ids: new Set([...vorher.ids, F_CSP]) });
  try {
    const seite = await client()('GET', '/__seite');
    assert.equal(seite.headers['content-security-policy'], undefined);
    assert.equal(seite.headers['x-frame-options'], 'SAMEORIGIN');
  } finally { schalterSetzen(vorher); }
  assert.equal((await client()('GET', '/__seite')).headers['content-security-policy'], CSP);
});

test('Kennwort ändern beendet die anderen Sitzungen des Benutzers, die eigene bleibt', async () => {
  const a = client('198.51.100.10');
  const b = client('198.51.100.11');
  assert.equal((await a('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' })).status, 200);
  assert.equal((await b('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' })).status, 200);
  assert.equal((await b('GET', '/api/auth/me')).status, 200);
  assert.equal((await a('POST', '/api/auth/password', { current: 'geheim-geheim', next: 'geheim-geheim-2' })).status, 200);
  assert.equal((await a('GET', '/api/auth/me')).status, 200, 'eigene Sitzung bleibt');
  assert.equal((await b('GET', '/api/auth/me')).status, 401, 'andere Sitzung ist beendet');
  assert.equal((await b('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' })).status, 401, 'altes Kennwort gilt nicht mehr');
});

test('Anmeldung: Sperre je Konto und Adresse nach 10 Fehlversuchen – von einer anderen Adresse bleibt das Konto erreichbar', async () => {
  const c = client('198.51.100.20');
  for (let i = 0; i < MAX_JE_KONTO; i++) assert.equal((await c('POST', '/api/auth/login', { username: 'admin', password: 'falsch' })).status, 401);
  assert.equal((await c('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim-2' })).status, 429, 'gesperrt, auch mit richtigem Kennwort');
  assert.equal((await client('198.51.100.21')('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim-2' })).status, 200, 'kein Aussperren von außen');
});

test('Anmeldung: viele Konten von einer Adresse durchprobieren sperrt die Adresse', async () => {
  const c = client('198.51.100.30');
  for (let i = 0; i < MAX_JE_IP; i++) assert.equal((await c('POST', '/api/auth/login', { username: `gibt-es-nicht-${i}`, password: 'Sommer2026!' })).status, 401);
  assert.equal((await c('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim-2' })).status, 429);
  assert.equal((await client('198.51.100.31')('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim-2' })).status, 200);
});

test('Anmeldung hinter einem Proxy ohne TRUST_PROXY: keine Sperre je Adresse (sie träfe alle Besucher)', async () => {
  const c = client('198.51.100.40', { 'x-forwarded-for': '203.0.113.9' });
  for (let i = 0; i < MAX_JE_IP + 5; i++) assert.equal((await c('POST', '/api/auth/login', { username: `unbekannt-${i}`, password: 'Sommer2026!' })).status, 401);
  assert.equal((await c('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim-2' })).status, 200);
});

test('Anmeldung: überlange Eingaben werden abgewiesen', async () => {
  const c = client('198.51.100.50');
  assert.equal((await c('POST', '/api/auth/login', { username: 'x'.repeat(201), password: 'falsch' })).status, 400);
  assert.equal((await c('POST', '/api/auth/login', { username: 'admin', password: 'x'.repeat(1001) })).status, 400);
});

test('TRUST_PROXY=true: es zählt die Adresse, die der Proxy einträgt – nicht, was der Besucher mitschickt', async () => {
  const f = Fastify({ trustProxy: proxyEinstellung(proxyVertrauen('true')) });
  f.get('/ip', async (req) => ({ ip: req.ip }));
  // Besucher schickt „1.2.3.4“ mit, der Proxy (Verbindung von 10.0.0.2) hängt die echte Adresse an
  const r = await f.inject({ method: 'GET', url: '/ip', remoteAddress: '10.0.0.2', headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.77' } });
  assert.equal(r.json().ip, '203.0.113.77');
  const ohne = Fastify({ trustProxy: proxyEinstellung(proxyVertrauen('false')) });
  ohne.get('/ip', async (req) => ({ ip: req.ip }));
  const r2 = await ohne.inject({ method: 'GET', url: '/ip', remoteAddress: '10.0.0.2', headers: { 'x-forwarded-for': '1.2.3.4' } });
  assert.equal(r2.json().ip, '10.0.0.2');
  // zwei Stationen (z. B. CDN + Proxy)
  const zwei = Fastify({ trustProxy: proxyEinstellung(proxyVertrauen('2')) });
  zwei.get('/ip', async (req) => ({ ip: req.ip }));
  const r3 = await zwei.inject({ method: 'GET', url: '/ip', remoteAddress: '10.0.0.2', headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.77, 10.0.0.9' } });
  assert.equal(r3.json().ip, '203.0.113.77');
  await f.close(); await ohne.close(); await zwei.close();
});
