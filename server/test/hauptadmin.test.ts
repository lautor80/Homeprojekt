/**
 * Hauptadministrator (Migration 031): wird nie ersetzt. Niemand löscht oder sperrt ihn, entzieht ihm die Rolle ADMIN
 * oder übernimmt seinen Zugang (E-Mail, Kennwort, Einmal-Link, zweiter Faktor) – auch kein zweiter Administrator.
 *   TEST_DATABASE_URL=postgres://portal:portal@localhost:5432/portal_test npm test
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) {
  throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
}
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'beispiel';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;

function client() {
  let cookie = '';
  return async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
}

before(async () => {
  await sql.unsafe(`drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
});

after(async () => {
  await app.close();
  await sql.end();
});

test('Hauptadministrator wird nie ersetzt', async () => {
  const haupt = client();
  assert.equal((await haupt('POST', '/api/setup', { orgName: 'Testverein', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' })).status, 200);
  const hid = (await haupt('GET', '/api/auth/me')).body.user.id as string;

  // zweiter Administrator (Vertretung) und ein Benutzerpfleger ohne Administratorrolle
  assert.equal((await haupt('POST', '/api/admin/users', { username: 'vertretung', displayName: 'Vera Vertretung', password: 'start-passwort', roles: ['ADMIN'] })).status, 200);
  assert.equal((await haupt('POST', '/api/admin/roles', { id: 'PFLEGE', name: 'Benutzerpflege', permissions: ['core.users:display', 'core.users:edit'] })).status, 200);
  assert.equal((await haupt('POST', '/api/admin/users', { username: 'pfleger', displayName: 'Paul Pfleger', password: 'start-passwort', roles: ['PFLEGE'] })).status, 200);

  const liste = (await haupt('GET', '/api/admin/users')).body as { id: string; username: string; hauptadmin: boolean }[];
  assert.deepEqual(liste.filter((u) => u.hauptadmin).map((u) => u.username), ['admin'], 'wer einrichtet, ist Hauptadministrator');
  const pid = liste.find((u) => u.username === 'pfleger')!.id;

  const vertretung = client();
  assert.equal((await vertretung('POST', '/api/auth/login', { username: 'vertretung', password: 'start-passwort' })).status, 200);
  assert.equal((await vertretung('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);

  // der zweite Administrator kann den Hauptadministrator weder löschen, sperren, entmachten noch übernehmen
  assert.equal((await vertretung('DELETE', `/api/admin/users/${hid}`)).status, 400);
  assert.equal((await vertretung('POST', `/api/admin/users/${hid}/aktiv`, { aktiv: false })).status, 403);
  assert.equal((await vertretung('PUT', `/api/admin/users/${hid}`, { displayName: 'Admin', email: 'fremd@example.org', roles: ['ADMIN'], active: true })).status, 403, 'E-Mail ändern');
  assert.equal((await vertretung('POST', `/api/admin/users/${hid}/password`, { password: 'uebernommen-123' })).status, 403);
  assert.equal((await vertretung('POST', `/api/admin/users/${hid}/kennwort-link`)).status, 403);
  assert.equal((await vertretung('POST', `/api/admin/users/${hid}/zwei-faktor/zuruecksetzen`)).status, 403);
  assert.equal((await vertretung('POST', '/api/admin/roles/ADMIN/entziehen', { benutzer: [hid] })).status, 400);

  // auch der Hauptadministrator selbst kann sich nicht sperren oder die Rolle abgeben
  assert.equal((await haupt('PUT', `/api/admin/users/${hid}`, { displayName: 'Admin', email: '', roles: [], active: true })).status, 409);
  assert.equal((await haupt('PUT', `/api/admin/users/${hid}`, { displayName: 'Admin', email: '', roles: ['ADMIN'], active: false })).status, 409);
  // eigene Angaben ändern geht
  assert.equal((await haupt('PUT', `/api/admin/users/${hid}`, { displayName: 'Admin Haupt', email: 'admin@example.org', roles: ['ADMIN'], active: true })).status, 200);

  // die Sperre sitzt in der Datenbank: auch direkte Änderungen (Jobs, Fachmodule) scheitern
  await assert.rejects(sql`delete from core.users where id = ${hid}`, /nicht gelöscht/);
  await assert.rejects(sql`update core.users set active = false where id = ${hid}`, /nicht gesperrt/);
  await assert.rejects(sql`update core.users set hauptadmin = false where id = ${hid}`, /nicht ersetzt/);
  await assert.rejects(sql`delete from core.user_roles where user_id = ${hid} and role_id = 'ADMIN'`, /nicht entzogen/);
  await assert.rejects(sql`update core.users set hauptadmin = true where username = 'vertretung'`, /duplicate key|users_hauptadmin_uq/, 'nur einer');

  // Benutzerpfleger ohne Administratorrolle kann sich nicht selbst zum Administrator machen
  const pfleger = client();
  assert.equal((await pfleger('POST', '/api/auth/login', { username: 'pfleger', password: 'start-passwort' })).status, 200);
  assert.equal((await pfleger('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  assert.equal((await pfleger('PUT', `/api/admin/users/${pid}`, { displayName: 'Paul Pfleger', email: '', roles: ['PFLEGE', 'ADMIN'], active: true })).status, 403);
  assert.equal((await pfleger('POST', '/api/admin/users', { username: 'neuadmin', displayName: 'Neu', password: 'start-passwort', roles: ['ADMIN'] })).status, 403);

  // zweiter Administrator lässt sich weiterhin normal verwalten
  const vid = liste.find((u) => u.username === 'vertretung')!.id;
  assert.equal((await haupt('POST', `/api/admin/users/${vid}/aktiv`, { aktiv: false })).status, 200);
  assert.equal((await haupt('POST', `/api/admin/users/${vid}/aktiv`, { aktiv: true })).status, 200);
});
