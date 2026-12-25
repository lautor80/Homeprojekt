/**
 * Portalrollen der Vorstandsämter (mitglieder/rollen.ts): Amt in der Gruppe „Vorstand“ gibt und nimmt die zugeordneten Rollen sofort,
 * nur bei geschützter Gruppe, nie Administratorrechte; Vorschau ändert nichts. Dazu die Checkliste „Vorstandswechsel“.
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
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body };
  };
}
const admin = client();
const T = '/api/m/tco', V = `${T}/benutzer/vorstandsrollen`;
const ANNA = '0000000701', BERT = '0000000702';
let gruppe = 0;
const ids: Record<string, string> = {};
const rollen = async (n: string) => (await sql`select role_id from core.user_roles where user_id = ${ids[n]} order by role_id`).map((r) => r.role_id as string);
const setzen = (adrnr: string, body: object) => admin('POST', `${T}/gruppen/${gruppe}/mitglieder`, { adrnrs: [adrnr], ...body });

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await admin('POST', '/api/admin/roles', { id: 'KASSE', name: 'Kasse', permissions: ['tco.fi:display'] });
  await admin('POST', '/api/admin/roles', { id: 'BENUTZERPFLEGE', name: 'Benutzerpflege', permissions: ['core.users:edit'] });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${ANNA}, 'Anna', 'Amt', '2010-01-01'), (${BERT}, 'Bert', 'Bisher', '2010-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}), (${BERT}) on conflict do nothing`;
  for (const [n, a] of [['anna', ANNA], ['bert', BERT]]) {
    assert.equal((await admin('POST', '/api/admin/users', { username: n, displayName: n, password: 'start-passwort', roles: ['MITGLIED', 'HALLENNUTZER'] })).status, 200);
    ids[n] = (await sql`select id from core.users where username = ${n}`)[0].id;
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) values (${ids[n]}, ${a}) on conflict do nothing`;
  }
  await sql`insert into core.user_roles (user_id, role_id) values (${ids.bert}, 'KASSE')`;
  gruppe = (await sql`select id from tco.kal_gruppen where lower(name) = 'vorstand'`)[0]?.id ?? (await sql`insert into tco.kal_gruppen (name) values ('Vorstand') returning id`)[0].id;
  await sql`update tco.kal_gruppen set zuordnen_rollen = '{}' where id = ${gruppe}`;
});
after(async () => { await app.close(); await sql.end(); });

test('Zuordnung nur bei geschützter Gruppe und ohne Administratorrechte; die Vorschau ändert nichts', async () => {
  const z = [{ amt: 'KassenwartIn', role_id: 'KASSE' }];
  let r = await admin('PUT', V, { zuordnung: z });
  assert.equal(r.status, 400, 'ungeschützt');
  assert.match(JSON.stringify(r.body), /nicht geschützt/);
  await sql`update tco.kal_gruppen set zuordnen_rollen = '{ADMIN}' where id = ${gruppe}`;
  for (const role_id of ['ADMIN', 'BENUTZERPFLEGE', 'MITGLIED']) assert.equal((await admin('PUT', V, { zuordnung: [{ amt: 'KassenwartIn', role_id }] })).status, 400, role_id);
  r = await admin('GET', V);
  assert.ok(r.body.geschuetzt && !r.body.rollen.some((x: any) => ['ADMIN', 'BENUTZERPFLEGE', 'MITGLIED'].includes(x.id)));
  r = await admin('PUT', V, { vorschau: true, zuordnung: z });
  assert.deepEqual(r.body.aenderungen.map((a: any) => [a.username, a.ergaenzt, a.entzogen]), [['bert', [], ['Kasse']]], 'Bert hat die Rolle ohne Amt');
  assert.deepEqual(await rollen('bert'), ['HALLENNUTZER', 'KASSE', 'MITGLIED']);
});

test('Amt gibt die Rolle sofort, Wechsel und Ausscheiden nehmen sie – Mitglied und Hallennutzer bleiben', async () => {
  assert.equal((await setzen(BERT, { rolle: 'KassenwartIn' })).status, 200);
  assert.equal((await admin('PUT', V, { zuordnung: [{ amt: 'KassenwartIn', role_id: 'KASSE' }] })).status, 200);
  assert.deepEqual(await rollen('bert'), ['HALLENNUTZER', 'KASSE', 'MITGLIED']);
  assert.equal((await setzen(ANNA, { rolle: 'KassenwartIn' })).status, 200);
  assert.deepEqual(await rollen('anna'), ['HALLENNUTZER', 'KASSE', 'MITGLIED']);
  assert.equal((await setzen(BERT, { rolle: 'BeisitzerIn' })).status, 200);
  assert.deepEqual(await rollen('bert'), ['HALLENNUTZER', 'MITGLIED'], 'anderes Amt');
  assert.equal((await setzen(ANNA, { entfernen: true })).status, 200);
  assert.deepEqual(await rollen('anna'), ['HALLENNUTZER', 'MITGLIED'], 'nicht mehr im Vorstand');
  // dasselbe Amt in einer anderen Gruppe zählt nicht
  const [g] = await sql`insert into tco.kal_gruppen (name) values ('Förderkreis') returning id`;
  assert.equal((await admin('POST', `${T}/gruppen/${g.id}/mitglieder`, { adrnrs: [ANNA], rolle: 'KassenwartIn' })).status, 200);
  await admin('POST', `${T}/benutzer/rollenabgleich`);
  assert.deepEqual(await rollen('anna'), ['HALLENNUTZER', 'MITGLIED']);
});

test('Umbenannte Schreibweise eines Amts behält die Rollen; Checkliste „Vorstandswechsel“ ist angelegt', async () => {
  const werte = (await admin('GET', `${T}/gruppen/rollenwerte`)).body as string[];
  assert.equal((await admin('PUT', `${T}/gruppen/rollenwerte`, { werte: werte.map((w) => (w === 'KassenwartIn' ? 'Kassenwartin' : w)) })).status, 200);
  assert.deepEqual((await sql`select amt, role_id from tco.vorstand_rollen`).map((r) => ({ ...r })), [{ amt: 'Kassenwartin', role_id: 'KASSE' }]);
  const l = await sql`select s.titel, s.parent_id from tco.cl_schritte s join tco.cl_checklisten c on c.id = s.checkliste_id where c.titel = 'Vorstandswechsel'`;
  assert.deepEqual([l.filter((s) => !s.parent_id).length, l.filter((s) => s.parent_id).length], [4, 16]);
});

test('Eigene Gruppe außerhalb des Vorstands gibt ihre Rollen zusätzlich, ohne Vorstandsrechte', async () => {
  await sql`insert into core.roles (id, name) values ('PRUEFER', 'Prüfer')`;
  const g = Number((await sql`insert into tco.kal_gruppen (name) values ('Prüfgruppe') returning id`)[0].id);
  const pfad = `${T}/gruppen/${g}/mitglieder`;
  const amt = [{ amt: 'Kassenwartin', role_id: 'KASSE' }], gr = [{ gruppe_id: g, role_id: 'PRUEFER' }];
  assert.equal((await admin('PUT', V, { zuordnung: amt, gruppen: gr })).status, 400, 'ungeschützt');
  await sql`update tco.kal_gruppen set zuordnen_rollen = '{ADMIN}' where id = ${g}`;
  assert.equal((await admin('PUT', V, { zuordnung: amt, gruppen: [{ gruppe_id: g, role_id: 'ADMIN' }] })).status, 400, 'keine Administratorrechte');
  await sql`insert into core.user_roles (user_id, role_id) values (${ids.bert}, 'PRUEFER')`;
  let r = await admin('PUT', V, { vorschau: true, zuordnung: amt, gruppen: gr });
  assert.deepEqual(r.body.aenderungen.map((a: any) => [a.username, a.entzogen]), [['bert', ['Prüfer']]]);
  // Aufnahme ohne Rolle in der Gruppe genügt; Bert behält die Rolle
  assert.equal((await admin('POST', pfad, { adrnrs: [BERT] })).status, 200);
  r = await admin('PUT', V, { zuordnung: amt, gruppen: gr });
  assert.deepEqual([r.status, r.body.aenderungen], [200, []]);
  assert.equal((await admin('POST', pfad, { adrnrs: [ANNA] })).status, 200);
  assert.deepEqual(await rollen('anna'), ['HALLENNUTZER', 'MITGLIED', 'PRUEFER'], 'sofort bei der Aufnahme');
  r = await admin('GET', V);
  assert.deepEqual(r.body.gruppen.find((x: any) => x.id === g), { id: g, name: 'Prüfgruppe', geschuetzt: true, rollen: ['PRUEFER'], personen: ['Anna Amt', 'Bert Bisher'] });
  assert.ok(!r.body.aemter.some((a: any) => /kassenprüfer/i.test(a.amt)), 'Kassenprüfer ist kein Vorstandsamt');
  assert.equal((await admin('DELETE', `${T}/gruppen/${g}`)).status, 400, 'Gruppe mit Portalrollen');
  assert.equal((await admin('POST', pfad, { adrnrs: [ANNA], entfernen: true })).status, 200);
  assert.deepEqual(await rollen('anna'), ['HALLENNUTZER', 'MITGLIED']);
  // ohne „gruppen“ bleibt die Zuordnung stehen
  assert.equal((await admin('PUT', V, { zuordnung: amt })).status, 200);
  assert.deepEqual(await rollen('bert'), ['HALLENNUTZER', 'MITGLIED', 'PRUEFER']);
});

test('Migration: Kassenprüfer kommen in eine eigene geschützte Gruppe und behalten ihre Rolle', async () => {
  const { readFile } = await import('node:fs/promises');
  await sql`insert into core.roles (id, name) values ('TCO_KASSENPRUEFER', 'Kassenprüfer') on conflict do nothing`;
  await sql`insert into core.user_roles (user_id, role_id) values (${ids.anna}, 'TCO_KASSENPRUEFER')`;
  await sql`insert into tco.vorstand_rollen (amt, role_id) values ('KassenprüferIn', 'TCO_KASSENPRUEFER')`;
  const m = await readFile(new URL('../../modules/tco/server/migrations/270_gruppe_portalrollen.sql', import.meta.url), 'utf8');
  await sql.unsafe(m.slice(m.indexOf('do $$')));
  const [g] = await sql`select id, zuordnen_rollen from tco.kal_gruppen where name = 'Kassenprüfer'`;
  assert.deepEqual([...g.zuordnen_rollen], ['ADMIN']);
  assert.deepEqual((await sql`select adrnr from tco.kal_gruppe_mitglieder where gruppe_id = ${g.id}`).map((x) => x.adrnr), [ANNA]);
  assert.equal((await sql`select 1 from tco.vorstand_rollen where role_id = 'TCO_KASSENPRUEFER'`).length, 0);
  await admin('POST', `${T}/benutzer/rollenabgleich`);
  assert.deepEqual(await rollen('anna'), ['HALLENNUTZER', 'MITGLIED', 'TCO_KASSENPRUEFER']);
});

test('Mehrere Ämter je Person zählen zusammen; die Vorstandsgruppe gibt Rollen auch ohne Amt', async () => {
  const G = `${T}/gruppen`;
  await sql`insert into core.roles (id, name) values ('BASIS', 'Basis'), ('SPORT', 'Sport')`;
  await sql`delete from tco.gruppe_portalrollen`;
  await sql`delete from core.user_roles where role_id not in ('MITGLIED', 'HALLENNUTZER', 'ADMIN')`;
  for (const a of [ANNA, BERT]) await setzen(a, { entfernen: true });
  const zuordnung = [{ amt: 'Kassenwartin', role_id: 'KASSE' }, { amt: 'SportwartIn', role_id: 'SPORT' }];
  assert.ok((await admin('GET', V)).body.gruppen.some((x: any) => x.id === gruppe), 'Vorstandsgruppe steht zur Auswahl');
  assert.equal((await admin('PUT', V, { zuordnung, gruppen: [{ gruppe_id: gruppe, role_id: 'BASIS' }] })).status, 200);
  assert.equal((await setzen(ANNA, {})).status, 200);
  assert.deepEqual(await rollen('anna'), ['BASIS', 'HALLENNUTZER', 'MITGLIED'], 'ohne Amt');

  assert.equal((await setzen(ANNA, { rolle: 'sportwartin, Kassenwartin, SportwartIn' })).status, 200);
  const gespeichert = async () => (await sql`select rolle from tco.kal_gruppe_mitglieder where gruppe_id = ${gruppe} and adrnr = ${ANNA}`)[0].rolle;
  assert.equal(await gespeichert(), 'SportwartIn, Kassenwartin');
  assert.deepEqual(await rollen('anna'), ['BASIS', 'HALLENNUTZER', 'KASSE', 'MITGLIED', 'SPORT']);
  assert.deepEqual((await admin('GET', V)).body.aemter.filter((a: any) => a.personen.includes('Anna Amt')).map((a: any) => a.amt).sort(), ['Kassenwartin', 'SportwartIn']);
  assert.equal((await setzen(ANNA, { rolle: 'SportwartIn, Gibtesnicht' })).status, 400);
  // Werteliste: ein zweites Amt gilt als verwendet, Umbenennen zieht es mit, Komma ist nicht erlaubt
  const werte = (await admin('GET', `${G}/rollenwerte`)).body as string[];
  assert.equal((await admin('PUT', `${G}/rollenwerte`, { werte: werte.filter((w) => w !== 'Kassenwartin') })).status, 400);
  assert.equal((await admin('PUT', `${G}/rollenwerte`, { werte: [...werte, 'A, B'] })).status, 400);
  assert.equal((await admin('PUT', `${G}/rollenwerte`, { werte: werte.map((w) => (w === 'Kassenwartin' ? 'KassenwartIn' : w)) })).status, 200);
  assert.equal(await gespeichert(), 'SportwartIn, KassenwartIn');
  // ein Amt abgeben, dann den Vorstand verlassen
  assert.equal((await setzen(ANNA, { rolle: 'SportwartIn' })).status, 200);
  assert.deepEqual(await rollen('anna'), ['BASIS', 'HALLENNUTZER', 'MITGLIED', 'SPORT']);
  assert.equal((await setzen(ANNA, { entfernen: true })).status, 200);
  assert.deepEqual(await rollen('anna'), ['HALLENNUTZER', 'MITGLIED']);
});
