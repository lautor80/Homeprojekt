/**
 * Persönliche Einstellungen je Benutzer (#646): Navigation (Kacheln/Seitenleiste) und „gesehen“ im Arbeitsvorrat gelten
 * auf allen Geräten – gespeichert auf dem Server, nur bekannte Schlüssel und Werte. Dazu die Begrüßung mit Vornamen.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'beispiel';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: JSON.parse(res.body || '{}') };
  };
}
const admin = client();
const handy = client(); // derselbe Benutzer auf einem zweiten Gerät

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade;
                    drop schema if exists miete cascade; drop schema if exists wca cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'Test', username: 'admin', displayName: 'Laub, Torsten', password: 'geheim-geheim' });
  assert.equal((await handy('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' })).status, 200);
});
after(async () => { await app?.close(); await sql.end(); });

test('Begrüßung: „Laub, Torsten“ ergibt den Vornamen Torsten', async () => {
  const r = await admin('GET', '/api/auth/me');
  assert.equal(r.body.user.vorname, 'Torsten');
});

test('Vorgaben, solange nichts gespeichert ist', async () => {
  const r = await admin('GET', '/api/auth/me');
  assert.deepEqual(r.body.einstellungen, { navigation: 'auto', 'arbeitsvorrat.gesehen': null });
});

test('gespeichert auf dem einen Gerät, gültig auf dem anderen', async () => {
  assert.equal((await admin('PUT', '/api/auth/einstellungen/navigation', { wert: 'kacheln' })).status, 200);
  assert.equal((await admin('PUT', '/api/auth/einstellungen/arbeitsvorrat.gesehen', { wert: ['A', 'B'] })).status, 200);
  const r = await handy('GET', '/api/auth/me');
  assert.equal(r.body.einstellungen.navigation, 'kacheln');
  assert.deepEqual(r.body.einstellungen['arbeitsvorrat.gesehen'], ['A', 'B']);
  // überschreiben
  await handy('PUT', '/api/auth/einstellungen/navigation', { wert: 'leiste' });
  assert.equal((await admin('GET', '/api/auth/me')).body.einstellungen.navigation, 'leiste');
});

test('unbekannte Schlüssel und ungültige Werte werden abgelehnt', async () => {
  assert.equal((await admin('PUT', '/api/auth/einstellungen/beliebig', { wert: 1 })).status, 400);
  assert.equal((await admin('PUT', '/api/auth/einstellungen/navigation', { wert: 'quer' })).status, 400);
  assert.equal((await admin('PUT', '/api/auth/einstellungen/arbeitsvorrat.gesehen', { wert: 'A' })).status, 400);
  assert.equal((await admin('PUT', '/api/auth/einstellungen/__proto__', { wert: {} })).status, 400);
  assert.equal((await admin('GET', '/api/auth/me')).body.einstellungen.navigation, 'leiste', 'unverändert');
});

test('ohne Anmeldung kein Zugriff', async () => {
  const anonym = client();
  assert.equal((await anonym('PUT', '/api/auth/einstellungen/navigation', { wert: 'kacheln' })).status, 401);
});
