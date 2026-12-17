/**
 * Fundsachen (Issue #808): Frist, Sichtbarkeit des Ablageorts, melden, „Gehört mir“, bestätigen, selbst abholen bzw. Übergabe
 * bei Wertsachen, Abschluss erst nach der Frist, Lauf (Erinnerung einmal, Fotos löschen), Arbeitsvorrat.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ablageSichtbar, fristAbgelaufen, fristEnde, fundNummer, selbstAbholen } from '../../modules/tco/server/fundsachen/regeln.js';

test('Regeln: Frist und Sichtbarkeit des Ablageorts', () => {
  assert.equal(fristEnde('2026-01-01', 60), '2026-03-02');
  assert.equal(fristAbgelaufen('2026-01-01', 60, '2026-03-02'), false, 'letzter Tag zählt noch');
  assert.equal(fristAbgelaufen('2026-01-01', 60, '2026-03-03'), true);
  assert.equal(fundNummer(2026, 7), 'F-2026-007');
  const f = { status: 'BESTAETIGT', wertsache: false, ablage_person: null, anspruch_id: 'u1' };
  assert.equal(ablageSichtbar(f, { verwalten: false, benutzer: 'u1' }), true, 'bestätigter Besitzer');
  assert.equal(ablageSichtbar(f, { verwalten: false, benutzer: 'u2' }), false, 'andere nie');
  assert.equal(ablageSichtbar({ ...f, status: 'ANGEFRAGT' }, { verwalten: false, benutzer: 'u1' }), false, 'erst nach Bestätigung');
  assert.equal(ablageSichtbar({ ...f, wertsache: true }, { verwalten: false, benutzer: 'u1' }), false, 'Wertsache nur über Verantwortlichen');
  assert.equal(ablageSichtbar({ ...f, ablage_person: 'Clubwirt' }, { verwalten: false, benutzer: 'u1' }), false, 'bei Person nur über Verantwortlichen');
  assert.equal(ablageSichtbar({ ...f, status: 'OFFEN', anspruch_id: null }, { verwalten: true, benutzer: 'x' }), true, 'Verwalter immer');
  assert.equal(selbstAbholen(f, 'u1'), true);
  assert.equal(selbstAbholen({ ...f, wertsache: true }, 'u1'), false);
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
const F = '/api/m/tco/fundsachen';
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
  await sql`insert into core.roles (id, name, description) values ('CLUBWIRT', 'Clubwirt', 'Clubhaus') on conflict do nothing`;
  await sql`insert into core.role_permissions (role_id, permission) values ('CLUBWIRT', 'tco.fundsachen:melden'), ('CLUBWIRT', 'tco.fundsachen:edit') on conflict do nothing`;
  for (const [u, rollen] of [['anna', ['MITGLIED']], ['ben', ['MITGLIED']], ['wirt', ['CLUBWIRT']]] as const) {
    const r = await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: rollen });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
});
after(async () => { await app?.close(); await sql.end(); });

test('Fund melden, „Gehört mir“, bestätigen, abholen; Wertsache nur per Übergabe; Abschluss nach der Frist', async () => {
  const [anna, ben, wirt] = [await anmelden('anna'), await anmelden('ben'), await anmelden('wirt')];
  const stamm = (await anna('GET', `${F}/stamm`)).body;
  assert.equal(stamm.frist_tage, 60);
  const kiste = stamm.ablageorte.find((o: any) => o.name === 'Fundkiste Clubhaus').id;

  // Ablageort ist Pflicht
  assert.equal((await anna('POST', F, { beschreibung: 'Blaue Trinkflasche', fundort: 'Platz 3', fund_datum: tag(0) })).status, 400);
  let r = await anna('POST', F, { beschreibung: 'Blaue Trinkflasche', fundort: 'Platz 3', fund_datum: tag(0), ablage_id: kiste, fotos: [{ name: 'f.png', data: FOTO }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const flasche = r.body.id;
  assert.match(r.body.nummer, /^F-\d{4}-001$/);
  r = await wirt('POST', F, { beschreibung: 'Uhr', fundort: 'Umkleide', fund_datum: tag(-1), wertsache: true, ablage_person: 'Wirt' });
  const uhr = r.body.id;

  // Mitglieder sehen keine Ablage, Verwalter schon
  r = await ben('GET', `${F}/liste`);
  assert.deepEqual(r.body.funde.map((f: any) => [f.beschreibung, f.ablage]), [['Blaue Trinkflasche', null], ['Uhr', null]]);
  assert.equal(r.body.funde[0].fotos.length, 1);
  assert.equal((await ben('GET', `${F}/foto/${r.body.funde[0].fotos[0]}`)).status, 200);
  r = await wirt('GET', `${F}/liste`);
  assert.deepEqual(r.body.funde.map((f: any) => f.ablage), ['Fundkiste Clubhaus', 'bei Wirt']);
  assert.equal((await ben('GET', `${F}?alle=1`)).status, 403);

  // Ben: Gehört mir → Arbeitsvorrat; zweiter Anspruch geht nicht
  assert.equal((await ben('POST', `${F}/${flasche}/meins`)).status, 200);
  assert.equal((await anna('POST', `${F}/${flasche}/meins`)).status, 400);
  r = await wirt('GET', '/api/arbeitsvorrat');
  assert.ok(JSON.stringify(r.body).includes(`FUND:${flasche}`), JSON.stringify(r.body).slice(0, 300));
  assert.equal((await ben('POST', `${F}/${flasche}/abgeholt`)).status, 403, 'erst nach Bestätigung');
  assert.equal((await ben('GET', `${F}/${flasche}`)).body.fund.ablage, null);

  // Wirt übernimmt und bestätigt → Ben sieht den Ablageort und holt selbst ab
  assert.equal((await wirt('POST', `${F}/${flasche}/uebernehmen`, {})).status, 200);
  assert.equal((await wirt('POST', `${F}/${flasche}/entscheiden`, { ok: true })).status, 200);
  r = await ben('GET', `${F}/${flasche}`);
  assert.deepEqual([r.body.fund.ablage, r.body.fund.selbst_abholen], ['Fundkiste Clubhaus', true]);
  assert.equal((await anna('GET', `${F}/${flasche}`)).body.fund.ablage, null, 'nur der Besitzer');
  assert.equal((await ben('POST', `${F}/${flasche}/abgeholt`)).status, 200);
  assert.equal((await anna('GET', `${F}/${flasche}`)).status, 404, 'verschwindet aus der Liste');
  assert.deepEqual((await sql`select status, empfaenger from tco.fund where id = ${flasche}`).map((x) => [x.status, x.empfaenger]), [['ZURUECK', 'ben']]);

  // Wertsache: bestätigter Besitzer sieht den Ort nicht und kann nicht selbst abholen; Verantwortlicher übergibt
  assert.equal((await anna('POST', `${F}/${uhr}/meins`)).status, 200);
  assert.equal((await wirt('POST', `${F}/${uhr}/entscheiden`, { ok: true })).status, 200);
  r = await anna('GET', `${F}/${uhr}`);
  assert.deepEqual([r.body.fund.ablage, r.body.fund.nur_uebergabe], [null, true]);
  assert.equal((await anna('POST', `${F}/${uhr}/abgeholt`)).status, 403);
  // umlagern und Verlauf
  assert.equal((await wirt('POST', `${F}/${uhr}/umlagern`, { ablage_id: kiste })).status, 200);
  r = await wirt('GET', `${F}/${uhr}`);
  assert.ok(r.body.historie.some((h: any) => h.aktion === 'UMGELAGERT' && /bei Wirt → Fundkiste Clubhaus/.test(h.text)));
  assert.equal((await wirt('POST', `${F}/${uhr}/zurueck`, {})).status, 200);
  assert.equal((await sql`select empfaenger from tco.fund where id = ${uhr}`)[0].empfaenger, 'anna');

  // Abschluss erst nach der Frist; Lauf meldet einmal; Fotos abgeschlossener Funde werden nach der Fotofrist gelöscht
  r = await anna('POST', F, { beschreibung: 'Cap', fundort: 'Halle', fund_datum: tag(-61), ablage_id: kiste });
  const cap = r.body.id;
  r = await anna('POST', F, { beschreibung: 'Schal', fundort: 'Halle', fund_datum: tag(-10), ablage_id: kiste });
  assert.equal((await wirt('POST', `${F}/${r.body.id}/abschliessen`, { art: 'GESPENDET' })).status, 400, 'Frist läuft noch');
  const { lauf } = await import('../../modules/tco/server/fundsachen/logik.js');
  let l = await lauf(sql as never);
  assert.deepEqual(l.abgelaufen.map((x) => x.beschreibung), ['Cap']);
  assert.deepEqual((await lauf(sql as never)).abgelaufen, [], 'nur einmal');
  assert.equal((await wirt('POST', `${F}/${cap}/abschliessen`, { art: 'GESPENDET', notiz: 'Kleiderkammer' })).status, 200);
  await sql`update tco.fund set abschluss_am = now() - interval '200 days' where id = ${flasche}`;
  l = await lauf(sql as never);
  assert.equal(l.fotosGeloescht, 1);
});
