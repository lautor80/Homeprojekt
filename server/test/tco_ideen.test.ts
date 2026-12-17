/**
 * Ideenbox (Issue #809): eine Stimme je Mitglied, Anonymität (kein Name, kein Benutzer in Antworten der API und im
 * Änderungsbeleg), Reiter des Vorstands: in Thema umwandeln, antworten, Stand (Ablehnen nur mit Begründung), ausblenden.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sortieren, standFehler } from '../../modules/tco/server/ideen/regeln.js';

test('Regeln: Ablehnen braucht Begründung, Sortierung', () => {
  assert.ok(standFehler('ABGELEHNT', ' '));
  assert.equal(standFehler('UMGESETZT', null), null);
  const l = [{ id: 1, stimmen: 1, eingereicht_am: '2026-01-02', status: 'UMGESETZT' as const }, { id: 2, stimmen: 5, eingereicht_am: '2026-01-01', status: 'EINGEREICHT' as const }];
  assert.deepEqual(sortieren(l, 'zustimmung').map((x) => x.id), [2, 1]);
  assert.deepEqual(sortieren(l, 'datum').map((x) => x.id), [1, 2]);
  assert.deepEqual(sortieren(l, 'stand').map((x) => x.id), [2, 1]);
});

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
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body };
  };
}
const admin = client();
const I = '/api/m/tco/ideen';
const FOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const tag = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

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
  await sql`insert into core.roles (id, name, description) values ('VS', 'Vorstand', 'Vorstand') on conflict do nothing`;
  await sql`insert into core.role_permissions (role_id, permission) values ('VS', 'tco.ideen:edit'), ('VS', 'tco.vorstand:display'), ('VS', 'tco.vorstand:edit') on conflict do nothing`;
  for (const [u, rollen] of [['anna', ['MITGLIED']], ['ben', ['MITGLIED']], ['vorsitz', ['VS']]] as const) {
    const r = await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: rollen });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
});
after(async () => { await app?.close(); await sql.end(); });

test('einreichen, anonym, abstimmen, Vorstand', async () => {
  const [anna, ben, vs] = [await anmelden('anna'), await anmelden('ben'), await anmelden('vorsitz')];
  const [annaId] = (await sql`select id from core.users where username = 'anna'`).map((x) => x.id as string);
  assert.equal((await anna('POST', I, { titel: 'x', text: 'y', kategorie: 'PORTAL' })).status, 400);
  let r = await anna('POST', I, { titel: 'Ballwand am Platz 5', text: 'Für Kinder zum Üben', kategorie: 'PLAETZE', anonym: true, foto: { name: 'f.png', data: FOTO } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const anon = r.body.id;
  r = await ben('POST', I, { titel: 'Kaffeemaschine', text: 'Bitte eine Siebträgermaschine im Clubhaus', kategorie: 'CLUBHAUS' });
  const kaffee = r.body.id;

  // Anonymität: weder Name noch Benutzer in irgendeiner Antwort – auch nicht für den Vorstand
  for (const [c, pfad] of [[ben, I], [vs, `${I}/vorstand`], [anna, I]] as const) {
    const t = JSON.stringify((await c('GET', pfad)).body);
    assert.ok(!t.includes('anna') && !t.includes(annaId), `${pfad}: Einreicher sichtbar`);
  }
  r = await anna('GET', I);
  assert.deepEqual(r.body.ideen.filter((x: any) => x.mein).map((x: any) => [x.id, x.einreicher]), [[anon, 'anonym']], 'nur Anna sieht „mein“');
  assert.equal((await ben('GET', I)).body.ideen.find((x: any) => x.id === kaffee).einreicher, 'ben');
  // kein Änderungsbeleg verbindet Anna mit der anonymen Idee
  const belege = await sql`select h.*, i.new_value, i.old_value from core.change_header h left join core.change_item i on i.header_id = h.id where h.object_type = 'IDEE'`;
  assert.ok(belege.length > 0, 'Belege der Idee von Ben vorhanden');
  assert.ok(!JSON.stringify(belege).includes('anna') && !JSON.stringify(belege).includes(annaId), 'Änderungsbeleg verrät den Einreicher');

  // Stimmen: eine je Mitglied, zurücknehmbar
  assert.equal((await ben('POST', `${I}/${anon}/stimme`, { an: true })).body.stimmen, 1);
  assert.equal((await ben('POST', `${I}/${anon}/stimme`, { an: true })).body.stimmen, 1, 'doppelt zählt nicht');
  assert.equal((await vs('POST', `${I}/${anon}/stimme`, { an: true })).body.stimmen, 2);
  assert.equal((await ben('POST', `${I}/${anon}/stimme`, { an: false })).body.stimmen, 1);
  r = await ben('GET', `${I}?sortierung=zustimmung`);
  assert.equal(r.body.ideen[0].id, anon);

  // Vorstand: nur mit Recht
  assert.equal((await ben('GET', `${I}/vorstand`)).status, 403);
  assert.equal((await ben('POST', `${I}/${kaffee}/thema`)).status, 403);
  r = await vs('GET', '/api/arbeitsvorrat');
  assert.ok(JSON.stringify(r.body).includes(`IDEE:${anon}`));
  // in Thema umwandeln: Thema mit Foto, Stand „im Vorstand“
  r = await vs('POST', `${I}/${anon}/thema`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [t] = await sql`select titel, beschreibung, einreicher, (select count(*)::int from tco.vs_themen_anlagen a where a.thema_id = t.id) as anlagen from tco.vs_themen t where id = ${r.body.thema_id}`;
  assert.equal(t.titel, 'Ballwand am Platz 5');
  assert.match(t.beschreibung, /1 Zustimmung, eingereicht von anonym/);
  assert.equal(t.anlagen, 1);
  assert.equal((await vs('POST', `${I}/${anon}/thema`)).status, 400, 'nur einmal');
  // antworten, Stand, Ablehnen nur mit Begründung
  assert.equal((await vs('POST', `${I}/${anon}/antwort`, { text: 'Gute Idee, wir prüfen die Kosten.' })).status, 200);
  assert.equal((await vs('POST', `${I}/${kaffee}/stand`, { status: 'ABGELEHNT' })).status, 400);
  assert.equal((await vs('POST', `${I}/${kaffee}/stand`, { status: 'ABGELEHNT', begruendung: 'zu teuer' })).status, 200);
  r = await ben('GET', I);
  const a = r.body.ideen.find((x: any) => x.id === anon), k = r.body.ideen.find((x: any) => x.id === kaffee);
  assert.deepEqual([a.status, a.antworten.length, k.status, k.begruendung], ['VORSTAND', 1, 'ABGELEHNT', 'zu teuer']);
  // Moderation: ausblenden mit Begründung – Mitglieder sehen es nicht mehr (der Einreicher schon), der Vorstand schon
  assert.equal((await vs('POST', `${I}/${kaffee}/ausblenden`, { aus: true })).status, 400);
  assert.equal((await vs('POST', `${I}/${kaffee}/ausblenden`, { aus: true, grund: 'Werbung' })).status, 200);
  assert.ok(!(await anna('GET', I)).body.ideen.some((x: any) => x.id === kaffee));
  assert.ok((await ben('GET', I)).body.ideen.some((x: any) => x.id === kaffee && x.ausgeblendet));
  assert.ok((await vs('GET', `${I}/vorstand`)).body.ideen.find((x: any) => x.id === anon).verlauf.some((v: any) => v.aktion === 'EINGANG' && v.von === 'anonym'));
  assert.equal((await anna('POST', `${I}/${kaffee}/stimme`, { an: true })).status, 404);
});
