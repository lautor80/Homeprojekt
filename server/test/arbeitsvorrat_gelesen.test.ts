/**
 * Arbeitsvorrat auf der Startseite (#232): jeder Eintrag lässt sich als gelesen markieren.
 * Berechnete Einträge je Benutzer (erscheinen wieder, wenn sich ihr Inhalt ändert), Hinweise über ihr „gesehen“;
 * „Alle als gelesen markieren“ für alle Anwendungen oder einen Block.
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
const { HINWEIS_DB, hinweisMelden } = await import('../src/lib/hinweise.js');

interface Aufgabe { key: string; titel: string; text: string; erledigen?: { url: string; body: Record<string, unknown> }; gelesen?: { stand: string } }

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
const zweiter = client();
const kern = async (c: ReturnType<typeof client>): Promise<Aufgabe[]> => {
  const r = await c('GET', '/api/arbeitsvorrat');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return (r.body.gruppen as { modul: string; aufgaben: Aufgabe[] }[]).find((g) => g.modul === 'core')?.aufgaben ?? [];
};
const exportFehler = (meldung: string) => sql`update core.backup_export set aktiv = true, letzter_fehler = true, letzte_meldung = ${meldung} where id = 1`;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade;
                    drop schema if exists miete cascade; drop schema if exists wca cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  const [rolle] = await sql`select r.role_id from core.user_roles r join core.users u on u.id = r.user_id where u.username = 'admin'`;
  assert.equal((await admin('POST', '/api/admin/users', { username: 'zweiter', displayName: 'Zoe Zweit', password: 'start-passwort', roles: [rolle.role_id] })).status, 200);
  assert.equal((await zweiter('POST', '/api/auth/login', { username: 'zweiter', password: 'start-passwort' })).status, 200);
  assert.equal((await zweiter('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
});
after(async () => { await app?.close(); await sql.end(); });

test('berechneter Eintrag: „gelesen“ nur für mich, erscheint wieder, wenn sich der Inhalt ändert', async () => {
  await exportFehler('Kein Speicherplatz');
  let [e] = (await kern(admin)).filter((a) => a.key === 'BACKUP_EXPORT');
  assert.ok(e?.gelesen?.stand, 'berechnete Einträge tragen „gelesen“');
  assert.equal(e.erledigen, undefined);

  assert.equal((await admin('POST', '/api/arbeitsvorrat/gelesen', { key: e.key, stand: e.gelesen!.stand })).status, 200);
  assert.ok(!(await kern(admin)).some((a) => a.key === 'BACKUP_EXPORT'), 'für mich ausgeblendet');
  assert.ok((await kern(zweiter)).some((a) => a.key === 'BACKUP_EXPORT'), 'andere Benutzer sehen ihn weiter');

  // derselbe Vorgang mit neuem Inhalt: wieder da
  await exportFehler('Zeitüberschreitung');
  [e] = (await kern(admin)).filter((a) => a.key === 'BACKUP_EXPORT');
  assert.equal(e?.text, 'Zeitüberschreitung', 'geänderter Eintrag erscheint wieder');

  // Vorgang erledigt sich: Markierung wird abgeräumt
  await admin('POST', '/api/arbeitsvorrat/gelesen', { key: e.key, stand: e.gelesen!.stand });
  await sql`update core.backup_export set aktiv = false where id = 1`;
  await kern(admin);
  assert.equal((await sql`select count(*)::int as n from core.arbeitsvorrat_gelesen`)[0].n, 0);
});

test('Hinweise behalten ihr „gesehen“ und bekommen kein „gelesen“', async () => {
  await hinweisMelden(HINWEIS_DB, { modul: 'core', quelle: 'TEST_GELESEN', objekt: 'A', bereich: 'Administration', recht: 'core.settings:edit', art: 'Test', titel: 'A', pfad: '/' });
  const [h] = (await kern(admin)).filter((a) => a.key.startsWith('HINWEIS:TEST_GELESEN'));
  assert.ok(h.erledigen, 'Kästchen „gesehen“');
  assert.equal(h.gelesen, undefined);
});

test('„Alle als gelesen markieren“: Hinweise gesehen, berechnete Einträge gelesen – leere Startseite', async () => {
  await exportFehler('Kein Speicherplatz');
  await hinweisMelden(HINWEIS_DB, { modul: 'core', quelle: 'TEST_GELESEN', objekt: 'B', bereich: 'Administration', recht: 'core.settings:edit', art: 'Test', titel: 'B', pfad: '/' });
  assert.ok((await kern(admin)).length >= 2);
  const r = await admin('POST', '/api/arbeitsvorrat/alle-gelesen', {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /als gelesen markiert/);
  assert.deepEqual((await admin('GET', '/api/arbeitsvorrat')).body.gruppen, [], 'nichts mehr offen');
  assert.equal((await sql`select count(*)::int as n from core.hinweise where erledigt_am is null`)[0].n, 0, 'Hinweise sind gesehen');
  // nur einen Block: anderer Block bleibt
  const r2 = await zweiter('POST', '/api/arbeitsvorrat/alle-gelesen', { modul: 'gibt-es-nicht' });
  assert.equal(r2.body.text, 'Es gab nichts zu markieren.');
  assert.ok((await kern(zweiter)).some((a) => a.key === 'BACKUP_EXPORT'), 'für den zweiten Benutzer noch offen');
});
