/**
 * Nutzungsstatistik: Anmeldungen je Benutzer und Monat, Aufrufe je App (höchstens einmal je Minute),
 * Berechtigung core.statistik:display.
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

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: String(res.headers['content-type']).includes('json') ? JSON.parse(res.body) : res.body };
  };
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await client()('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
});
after(async () => { await app?.close(); await sql.end(); });

test('Anmeldungen und App-Aufrufe werden gezählt', async () => {
  const admin = client();
  assert.equal((await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' })).status, 200);
  const zweit = client();
  assert.equal((await zweit('POST', '/api/auth/login', { username: 'ADMIN', password: 'geheim-geheim' })).status, 200);
  assert.equal((await client()('POST', '/api/auth/login', { username: 'admin', password: 'falsch' })).status, 401);

  for (const pfad of ['/tco/halle', '/tco/halle', '/tco/kalender']) assert.equal((await admin('POST', '/api/nutzung', { pfad })).status, 200);
  assert.equal((await admin('POST', '/api/nutzung', { pfad: '/' })).status, 200);
  assert.equal((await admin('POST', '/api/nutzung', { pfad: 'javascript:alert(1)' })).status, 400);
  assert.equal((await client()('POST', '/api/nutzung', { pfad: '/tco/halle' })).status, 401);

  const r = await admin('GET', '/api/statistik?monate=3');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.monate.length, 3);
  const monat = r.body.monate[0];
  assert.ok(r.body.monate[0] > r.body.monate[2], 'neuester Monat zuerst');
  assert.equal(monat, new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 7), 'laufender Monat enthalten');
  assert.deepEqual(r.body.anmeldungen.map((a: any) => [a.username, a.gesamt, a.monate[monat]]), [['admin', 2, 2]]);
  assert.deepEqual(r.body.apps.map((a: any) => [a.pfad, a.gesamt, a.benutzer]), [['/tco/halle', 1, 1], ['/tco/kalender', 1, 1]]);

  // Zelle aufschlüsseln: wer hat welche App aufgerufen
  let d = await admin('GET', `/api/statistik/details?monate=3&monat=${monat}&pfad=/tco/halle`);
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.deepEqual(d.body.map((x: any) => [x.username, x.pfad, x.anzahl]), [['admin', '/tco/halle', 1]]);
  d = await admin('GET', `/api/statistik/details?monate=3&user=${r.body.anmeldungen[0].id}`);
  assert.deepEqual(d.body.map((x: any) => x.pfad).sort(), ['/tco/halle', '/tco/kalender']);

  // Administratoren ausblenden
  const o = await admin('GET', '/api/statistik?monate=3&ohneAdmin=1');
  assert.deepEqual([o.body.anmeldungen.length, o.body.apps.length], [0, 0]);
  d = await admin('GET', '/api/statistik/details?monate=3&ohneAdmin=1');
  assert.deepEqual(d.body, []);
});

test('Statistik nur mit Berechtigung', async () => {
  const admin = client();
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'LESER', name: 'Leser', permissions: ['core.users:display'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'leser', displayName: 'Leser', password: 'start-passwort', roles: ['LESER'] })).status, 200);
  const leser = client();
  await leser('POST', '/api/auth/login', { username: 'leser', password: 'start-passwort' });
  await leser('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' });
  assert.equal((await leser('GET', '/api/statistik')).status, 403);
  assert.equal((await leser('GET', '/api/statistik/details')).status, 403);
  // Nicht-Admins bleiben beim Ausblenden sichtbar
  await leser('POST', '/api/nutzung', { pfad: '/tco/kalender' });
  const o = await admin('GET', '/api/statistik?ohneAdmin=1');
  assert.deepEqual(o.body.anmeldungen.map((a: any) => a.username), ['leser']);
  assert.deepEqual(o.body.apps.map((a: any) => a.pfad), ['/tco/kalender']);
  const r = await admin('GET', '/api/admin/permissions');
  assert.ok(JSON.stringify(r.body).includes('core.statistik:display'));
});

test('Nutzung je Funktion: Klicks je App und Knopf sowie je Recht, mit Personen', async () => {
  const admin = client();
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  const leser = client();
  assert.equal((await leser('POST', '/api/auth/login', { username: 'leser', password: 'neues-passwort' })).status, 200);

  // Klicks: Ziffern werden nie gespeichert, ungültige Art abgewiesen, ohne Anmeldung 401
  assert.equal((await leser('POST', '/api/nutzung/aktionen', { aktionen: [
    { pfad: '/tco/halle', art: 'Knopf', text: 'Als Einzelabrechnung' },
    { pfad: '/tco/halle', art: 'Knopf', text: 'Als Einzelabrechnung' },
    { pfad: '/tco/halle', art: 'Menü', text: 'Rechnung 2026-123 drucken' },
  ] })).status, 200);
  assert.equal((await leser('POST', '/api/nutzung/aktionen', { aktionen: [{ pfad: '/tco/halle', art: 'Zauber', text: 'x' }] })).status, 400);
  assert.equal((await client()('POST', '/api/nutzung/aktionen', { aktionen: [] })).status, 401);

  const r = await admin('GET', '/api/statistik/aktionen?monate=3&ohneAdmin=1');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.aktionen.map((a: any) => [a.pfad, a.aktion, a.art, a.gesamt, a.benutzer]),
    [['/tco/halle', 'Als Einzelabrechnung', 'Knopf', 2, 1], ['/tco/halle', 'Rechnung #-# drucken', 'Menü', 1, 1]]);
  const d = await admin('GET', `/api/statistik/aktionen/details?monate=3&pfad=/tco/halle&aktion=${encodeURIComponent('Als Einzelabrechnung')}`);
  assert.deepEqual(d.body.map((x: any) => [x.username, x.anzahl]), [['leser', 2]]);

  // je Recht: eine erfolgreiche Anfrage mit Recht zählt (Ansehen höchstens einmal je Minute), 403 zählt nicht
  // gleichzeitig: der zweite Aufruf darf nicht zählen, während der Eintrag des ersten noch geschrieben wird (CI 23.12.2026: 2 statt 1)
  for (const x of await Promise.all(Array.from({ length: 20 }, () => leser('GET', '/api/admin/users')))) assert.equal(x.status, 200);
  assert.equal((await leser('GET', '/api/statistik')).status, 403);
  // Erfasst wird im onResponse-Hook, also erst nachdem die Antwort beim Aufrufer ist – kurz warten, bis der Eintrag steht
  // (in der CI am 22.12.2026 einmal noch 0 statt 1)
  let f = await admin('GET', '/api/statistik/funktionen?monate=3&ohneAdmin=1');
  for (let i = 0; i < 20 && !f.body.funktionen?.find((x: any) => x.recht === 'core.users:display')?.gesamt; i++) {
    await new Promise((r) => setTimeout(r, 100));
    f = await admin('GET', '/api/statistik/funktionen?monate=3&ohneAdmin=1');
  }
  assert.equal(f.status, 200, JSON.stringify(f.body));
  const benutzer = f.body.funktionen.find((x: any) => x.recht === 'core.users:display');
  assert.deepEqual([benutzer.gesamt, benutzer.aendern, benutzer.benutzer, benutzer.app], [1, 0, 1, 'Benutzer']);
  assert.ok(f.body.funktionen.some((x: any) => x.gesamt === 0), 'ungenutzte Rechte werden mitgeliefert');
  assert.equal(f.body.funktionen.find((x: any) => x.recht === 'core.statistik:display').gesamt, 0, 'Statistik zählt sich nicht selbst');
  const fd = await admin('GET', '/api/statistik/funktionen/details?monate=3&recht=core.users:display');
  assert.deepEqual(fd.body.map((x: any) => [x.username, x.route, x.aendern, x.anzahl]), [['leser', 'GET /api/admin/users', false, 1]]);

  assert.equal((await leser('GET', '/api/statistik/aktionen')).status, 403);
  assert.equal((await leser('GET', '/api/statistik/funktionen/details')).status, 403);
});
