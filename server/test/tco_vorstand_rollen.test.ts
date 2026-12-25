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

test('Portalrollen je Gruppe: alle Mitglieder samt Untergruppen, nur geschützt, ohne Administratorrechte; mehrere Ämter zählen zusammen', async () => {
  const G = `${T}/gruppen`;
  const neu = async (id: string) => assert.equal((await admin('POST', '/api/admin/roles', { id, name: id, permissions: ['tco.fi:display'] })).status, 200);
  for (const r of ['BASIS', 'PRUEFER', 'SPORT']) await neu(r);
  const g = (await sql`select name, parent_id from tco.kal_gruppen where id = ${gruppe}`)[0];
  const speichern = (id: number | null, name: string, x: object, parent_id: number | null = null) => admin('POST', G, { ...(id ? { id } : {}), name, parent_id, ...x });
  // Vorstand gibt BASIS – auch ohne Amt
  assert.equal((await speichern(gruppe, g.name, { portal_rollen: ['ADMIN'] }, g.parent_id)).status, 400);
  assert.equal((await speichern(gruppe, g.name, { portal_rollen: ['BASIS'] }, g.parent_id)).status, 200);
  assert.deepEqual(await rollen('bert'), ['BASIS', 'HALLENNUTZER', 'MITGLIED'], 'schon im Vorstand');
  assert.equal((await setzen(BERT, { entfernen: true })).status, 200);
  assert.deepEqual(await rollen('bert'), ['HALLENNUTZER', 'MITGLIED']);
  assert.equal((await setzen(ANNA, {})).status, 200);
  assert.deepEqual(await rollen('anna'), ['BASIS', 'HALLENNUTZER', 'MITGLIED']);
  // zwei Ämter in derselben Gruppe
  assert.equal((await admin('PUT', V, { zuordnung: [{ amt: 'Kassenwartin', role_id: 'KASSE' }, { amt: 'SportwartIn', role_id: 'SPORT' }] })).status, 200);
  assert.equal((await setzen(ANNA, { rolle: 'sportwartin, Kassenwartin, SportwartIn' })).status, 200);
  assert.equal((await sql`select rolle from tco.kal_gruppe_mitglieder where gruppe_id = ${gruppe} and adrnr = ${ANNA}`)[0].rolle, 'SportwartIn, Kassenwartin');
  assert.deepEqual(await rollen('anna'), ['BASIS', 'HALLENNUTZER', 'KASSE', 'MITGLIED', 'SPORT']);
  assert.equal((await setzen(ANNA, { rolle: 'SportwartIn, Gibtesnicht' })).status, 400);
  assert.deepEqual((await admin('GET', V)).body.aemter.filter((a: any) => a.personen.includes('Anna Amt')).map((a: any) => a.amt).sort(), ['Kassenwartin', 'SportwartIn']);
  // Wert in Verwendung lässt sich nicht entfernen, Umbenennen zieht auch das zweite Amt mit
  const werte = (await admin('GET', `${G}/rollenwerte`)).body as string[];
  assert.equal((await admin('PUT', `${G}/rollenwerte`, { werte: werte.filter((w) => w !== 'Kassenwartin') })).status, 400);
  assert.equal((await admin('PUT', `${G}/rollenwerte`, { werte: werte.map((w) => (w === 'Kassenwartin' ? 'KassenwartIn' : w)) })).status, 200);
  assert.equal((await sql`select rolle from tco.kal_gruppe_mitglieder where gruppe_id = ${gruppe} and adrnr = ${ANNA}`)[0].rolle, 'SportwartIn, KassenwartIn');

  // Funktionen › Kassenprüfer neben dem Vorstand: ungeschützt abgelehnt, geschützt über die obere Gruppe
  assert.equal((await speichern(null, 'Offen', { portal_rollen: ['PRUEFER'] })).status, 400);
  const f = (await speichern(null, 'Funktionen', { zuordnen_rollen: ['ADMIN'] })).body.id as number;
  const k = (await speichern(null, 'Kassenprüfer', { portal_rollen: ['PRUEFER'] }, f)).body.id as number;
  assert.equal((await admin('POST', `${G}/${k}/mitglieder`, { adrnrs: [ANNA, BERT] })).status, 200);
  assert.deepEqual(await rollen('bert'), ['HALLENNUTZER', 'MITGLIED', 'PRUEFER']);
  assert.ok((await rollen('anna')).includes('PRUEFER') && (await rollen('anna')).includes('BASIS'));
  // Schutz lässt sich nicht entfernen, solange Portalrollen daran hängen
  assert.equal((await speichern(k, 'Kassenprüfer', {}, null)).status, 400);
  assert.equal((await admin('POST', `${G}/${k}/mitglieder`, { adrnrs: [BERT], entfernen: true })).status, 200);
  assert.deepEqual(await rollen('bert'), ['HALLENNUTZER', 'MITGLIED']);
  // Vorstand verlassen: Basis und Ämter weg, Kassenprüfer bleibt
  assert.equal((await setzen(ANNA, { entfernen: true })).status, 200);
  assert.deepEqual(await rollen('anna'), ['HALLENNUTZER', 'MITGLIED', 'PRUEFER']);
  assert.deepEqual((await admin('GET', `${T}/benutzer/rollenabgleich`)).body.aenderungen, []);
});
