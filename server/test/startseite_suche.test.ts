/**
 * Suche auf der Startseite (#646): Fachobjekte nur aus Apps, die der Benutzer lesen darf; Platzhalter im Suchbegriff
 * wirken nicht als Joker; zu kurze Begriffe suchen nichts.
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

interface Treffer { key: string; art: string; titel: string; pfad: string }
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
const inventar = client();
const suche = async (c: ReturnType<typeof client>, q: string): Promise<Treffer[]> => {
  const r = await c('GET', `/api/suche?q=${encodeURIComponent(q)}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.fehler, []);
  return r.body.treffer;
};

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade;
                    drop schema if exists miete cascade; drop schema if exists wca cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'INV', name: 'Inventar', permissions: ['tco.inventar:display'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'inv', displayName: 'Ina Inventar', password: 'start-passwort', roles: ['INV'] })).status, 200);
  assert.equal((await inventar('POST', '/api/auth/login', { username: 'inv', password: 'start-passwort' })).status, 200);
  assert.equal((await inventar('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, ort) values ('4711', 'Mia', 'Matchball', 'Oberthal'), ('4712', 'Ben', 'Netzroller_x', 'Tholey')`;
  await sql`insert into tco.inv_gegenstand (nummer, bezeichnung) values ('INV0001', 'Ballmaschine Matchball 3000')`;
  await sql`insert into tco.spo_sponsoren (name) values ('Bäckerei Matchball')`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Treffer aus allen Apps, die der Benutzer lesen darf – mit Absprung', async () => {
  const t = await suche(admin, 'matchball');
  const keys = t.map((x) => x.key);
  assert.ok(keys.includes('MITGLIED:4711'));
  assert.ok(keys.some((k) => k.startsWith('INVENTAR:')));
  assert.ok(keys.some((k) => k.startsWith('SPONSOR:')));
  assert.equal(t.find((x) => x.key === 'MITGLIED:4711')?.pfad, '/tco/mitglieder?adrnr=4711');
  const spo = t.find((x) => x.key.startsWith('SPONSOR:'));
  assert.equal(spo?.pfad, `/tco/sponsoren?id=${spo?.key.slice(8)}`, 'Sponsor-Treffer öffnet den Sponsor direkt (Issue 654)');
  assert.equal(t.find((x) => x.key === 'MITGLIED:4711')?.titel, 'Mia Matchball');
  // Nachname vor Vorname und Adressnummer
  assert.ok((await suche(admin, 'Matchball Mia')).some((x) => x.key === 'MITGLIED:4711'));
  assert.ok((await suche(admin, '4711')).some((x) => x.key === 'MITGLIED:4711'));
});

test('ohne Leserecht keine Treffer der App', async () => {
  const keys = (await suche(inventar, 'matchball')).map((x) => x.key);
  assert.ok(keys.some((k) => k.startsWith('INVENTAR:')), 'Inventar darf er lesen');
  assert.ok(!keys.some((k) => k.startsWith('MITGLIED:') || k.startsWith('SPONSOR:')), 'Mitglieder und Sponsoren nicht');
});

test('Platzhalter sind normale Zeichen, zu kurze Begriffe suchen nichts', async () => {
  assert.deepEqual((await suche(admin, '_x')).map((x) => x.key), ['MITGLIED:4712'], '„_“ ist kein Joker');
  assert.deepEqual(await suche(admin, '%%'), []);
  assert.deepEqual(await suche(admin, 'm'), []);
  assert.equal((await client()('GET', '/api/suche?q=matchball')).status, 401);
});
