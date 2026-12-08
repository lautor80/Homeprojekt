/**
 * Themenparkplatz: Themen zusammenführen und wieder trennen – Regeln ohne Datenbank und der Ablauf über die Schnittstelle
 * (Liste, Thema, Verlauf, Rechte, Einplanen mit Beschreibungen und Anlagen der zusammengeführten Themen).
 *
 * Eigene Testdaten: Themen im Jahr 2093.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const mitDb = !!url && /test/i.test(url.split('/').pop() ?? '');
// vor dem ersten Laden der Logik setzen (die Datenbankverbindung entsteht beim Import)
if (mitDb) {
  process.env.DATABASE_URL = url;
  process.env.PORTAL_MODULES = 'tco';
}
const { textMitTeilen, themaStand, zusammenfuehrenGrund } = await import('../../modules/tco/server/vorstand/themen.js');

test('Regel: nur geparkte Themen, eine Ebene, nicht mit sich selbst', () => {
  const t = (id: number, stand: Parameters<typeof zusammenfuehrenGrund>[0]['stand'], teile = 0) => ({ id, titel: `T${id}`, stand, teile });
  assert.equal(zusammenfuehrenGrund(t(1, 'GEPARKT'), t(2, 'GEPARKT')), null);
  assert.equal(zusammenfuehrenGrund(t(1, 'GEPARKT', 3), t(2, 'GEPARKT')), null, 'Hauptthema darf schon Teile haben');
  assert.match(zusammenfuehrenGrund(t(1, 'GEPARKT'), t(1, 'GEPARKT'))!, /mit sich selbst/);
  assert.match(zusammenfuehrenGrund(t(1, 'EINGEPLANT'), t(2, 'GEPARKT'))!, /„T1“ ist eingeplant/);
  assert.match(zusammenfuehrenGrund(t(1, 'ZUSAMMENGEFUEHRT'), t(2, 'GEPARKT'))!, /zusammengeführt/);
  assert.match(zusammenfuehrenGrund(t(1, 'GEPARKT'), t(2, 'ABGESCHLOSSEN'))!, /„T2“ ist abgeschlossen/);
  assert.match(zusammenfuehrenGrund(t(1, 'GEPARKT'), t(2, 'GEPARKT', 1))!, /erst trennen/);
  assert.equal(themaStand({ abgeschlossen: false, top_status: null, zusammengefuehrt: true }), 'ZUSAMMENGEFUEHRT');
});

test('Regel: Text des Tagesordnungspunkts mit den zusammengeführten Themen', () => {
  assert.equal(textMitTeilen('Haupt', []), 'Haupt');
  assert.equal(textMitTeilen(null, []), null);
  assert.equal(textMitTeilen('Haupt', [{ titel: 'Teil A', einreicher: 'Erika Muster', beschreibung: 'Text A' }, { titel: 'Teil B', einreicher: 'Hans', beschreibung: null }]),
    'Haupt\n\n**Teil A** (Erika Muster)\nText A\n\n**Teil B** (Hans)');
  assert.equal(textMitTeilen(null, [{ titel: 'Teil A', einreicher: 'E', beschreibung: ' ' }]), '**Teil A** (E)');
});

// ---------------------------------------------------------------- mit Datenbank

const { sql } = mitDb ? await import('../src/db.js') : { sql: null as never };
const { migrate } = mitDb ? await import('../src/migrate.js') : { migrate: null as never };
const { activeModules } = mitDb ? await import('../src/modules.js') : { activeModules: null as never };
const { buildApp } = mitDb ? await import('../src/app.js') : { buildApp: null as never };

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
const call = client();
const V = '/api/m/tco/vorstand';
const T = `${V}/themen`;
const b64 = (s: string) => Buffer.from(s).toString('base64');

before(async () => {
  if (!mitDb) return;
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await call('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
});
after(async () => {
  if (!mitDb) return;
  await app?.close();
  await sql.end();
});

async function leser() {
  await sql`insert into core.roles (id, name, description) values ('VS_TEST_ZF', 'VS-Test zusammenführen', '')`;
  await sql`insert into core.role_permissions (role_id, permission) values ('VS_TEST_ZF', 'tco.vorstand:display')`;
  await call('POST', '/api/admin/users', { username: 'vs-zf', displayName: 'VS zf', password: 'geheim-geheim-1', roles: ['VS_TEST_ZF'] });
  await sql`update core.users set must_change_password = false where username = 'vs-zf'`;
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: 'vs-zf', password: 'geheim-geheim-1' })).status, 200);
  return c;
}

test('Zusammenführen und trennen: Liste, Verlauf, Sperren, Rechte, Einplanen mit Teilen', { skip: !mitDb && 'TEST_DATABASE_URL fehlt' }, async () => {
  const neu = async (titel: string, extra: object = {}) => {
    const r = await call('POST', T, { titel, prioritaet: 2, von: '2093-03-01', bis: '2093-04-30', ...extra });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.id as number;
  };
  const haupt = await neu('Hallendach', { beschreibung: 'Dach undicht' });
  const teil = await neu('Regenrinne', { beschreibung: 'Rinne verstopft', einreicher: 'Erika Muster', dateien: [{ name: 'Foto.txt', data: b64('Foto') }] });
  const drittes = await neu('Kühlschrank');
  const offen = async () => (await call('GET', T)).body.themen as any[];

  // nur mit Pflege
  const l = await leser();
  assert.equal((await l('POST', `${T}/${haupt}/zusammenfuehren`, { ids: [teil] })).status, 403);

  let r = await call('POST', `${T}/${haupt}/zusammenfuehren`, { ids: [teil] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let liste = await offen();
  assert.ok(!liste.some((t) => t.id === teil), 'zusammengeführtes Thema steht nicht mehr einzeln im Parkplatz');
  const h = liste.find((t) => t.id === haupt);
  assert.deepEqual(h.teile.map((x: any) => [x.id, x.titel, x.einreicher, x.anlagen.length]), [[teil, 'Regenrinne', 'Erika Muster', 1]]);
  assert.equal((await call('GET', `${V}`)).body.themen.geparkt, 2, 'Kennzahl zählt das zusammengeführte Thema nicht');
  // alle Themen: das Teil mit Stand und Verweis
  const alle = (await call('GET', `${T}?offen=0`)).body.themen as any[];
  assert.deepEqual(alle.filter((t) => t.id === teil).map((t) => [t.stand, t.stand_text, t.zusammengefuehrt_in.id]), [['ZUSAMMENGEFUEHRT', 'zusammengeführt', haupt]]);
  // Verlauf auf beiden Seiten; Teil bleibt unverändert und ist gesperrt
  const t1 = (await call('GET', `${T}/${teil}`)).body;
  assert.deepEqual([t1.beschreibung, t1.anlagen.length, t1.zusammengefuehrt_in.titel], ['Rinne verstopft', 1, 'Hallendach']);
  assert.ok(t1.anmerkungen.some((a: any) => a.art === 'SYSTEM' && a.text === 'Zusammengeführt in „Hallendach“'));
  assert.ok((await call('GET', `${T}/${haupt}`)).body.anmerkungen.some((a: any) => a.text === '„Regenrinne“ hierher zusammengeführt'));
  r = await call('PUT', `${T}/${teil}`, { titel: 'x', prioritaet: 1, von: '2093-03-01', bis: '2093-04-30' });
  assert.equal(r.status, 400);
  assert.match(r.body.error ?? r.body.message ?? JSON.stringify(r.body), /erst trennen/);
  // eine Ebene: Hauptthema nicht weiterreichen, Teil nicht als Ziel
  assert.equal((await call('POST', `${T}/${drittes}/zusammenfuehren`, { ids: [haupt] })).status, 400);
  assert.equal((await call('POST', `${T}/${teil}/zusammenfuehren`, { ids: [drittes] })).status, 400);

  // trennen: wieder eigenes geparktes Thema
  r = await call('POST', `${T}/${teil}/trennen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  liste = await offen();
  assert.deepEqual([liste.find((t) => t.id === teil)?.stand, liste.find((t) => t.id === haupt)?.teile.length], ['GEPARKT', 0]);
  assert.equal((await call('POST', `${T}/${teil}/trennen`)).status, 400);

  // wieder zusammenführen und einplanen: Text und Anlagen des Teils kommen mit, das Teil wird kein eigener Punkt
  assert.equal((await call('POST', `${T}/${haupt}/zusammenfuehren`, { ids: [teil] })).status, 200);
  r = await call('POST', `${V}/sitzungen`, { titel: 'März', datum: '2093-03-15', vorlage: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const s = (await call('GET', `${V}/sitzungen/${r.body.id}`)).body;
  const top = s.tops.find((t: any) => t.thema_id === haupt);
  assert.ok(top, JSON.stringify(s.tops.map((t: any) => t.titel)));
  assert.ok(!s.tops.some((t: any) => t.titel === 'Regenrinne'));
  assert.equal(top.text, 'Dach undicht\n\n**Regenrinne** (Erika Muster)\nRinne verstopft');
  assert.deepEqual(s.anlagen.filter((a: any) => a.top_id === top.id).map((a: any) => a.dateiname), ['Foto.txt']);
  // auch nach dem Einplanen lässt sich das Teil wieder trennen
  assert.equal((await call('POST', `${T}/${teil}/trennen`)).status, 200);
  assert.equal((await offen()).find((t) => t.id === teil)?.stand, 'GEPARKT');
});
