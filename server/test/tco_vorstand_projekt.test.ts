/**
 * Projekt im Vorstand (Issue 692, Stufe 1): Projekt am Thema, damit am Tagesordnungspunkt; Aufgaben erben es; ein Projekt
 * bedient mehrere Themen; „Im Vorstand besprechen“ aus der App Projekte.
 *
 * Eigene Testdaten: Mitglieder „VSP-…“, Projekte „Flutlicht“ und „Platz 4“, Sitzung im Jahr 2091.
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
const call = client();
const V = '/api/m/tco/vorstand';

const P = '/api/m/tco/projekte';
let p1 = 0;
let p2 = 0;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await call('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname) values ('VSP-1', 'Torsten', 'Laub')`;
  const [{ id: g }] = await sql`insert into tco.kal_gruppen (name) values ('Vorstand') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${g}, 'VSP-1')`;
  [{ id: p1 }] = await sql`insert into tco.hh_projekt (projektnr, bezeichnung, beschreibung, beginn, ende, status) values ('P-91-1', 'Flutlicht', 'LED auf Platz 1-3', '2091-01-01', '2091-06-01', 'GENEHMIGT') returning id`;
  [{ id: p2 }] = await sql`insert into tco.hh_projekt (bezeichnung, beginn, ende, status) values ('Platz 4', '2091-01-01', '2091-03-01', 'IDEE') returning id`;
  await sql`insert into tco.hh_projekt (bezeichnung, beginn, ende, status) values ('Alt', '2080-01-01', '2080-03-01', 'ABGESCHLOSSEN')`;
});
after(async () => {
  await app?.close();
  await sql.end();
});

test('Auswahl: offene Projekte, ein gewähltes abgeschlossenes bleibt', async () => {
  const r = (await call('GET', `${V}/projekte`)).body.projekte;
  assert.deepEqual(r.map((p: any) => p.bezeichnung).sort(), ['Flutlicht', 'Platz 4']);
  const [{ id: alt }] = await sql`select id from tco.hh_projekt where bezeichnung = 'Alt'`;
  assert.ok((await call('GET', `${V}/projekte?auch=${alt}`)).body.projekte.some((p: any) => p.id === alt));
});

test('Thema mit Projekt, Aufgaben erben, beim Wechsel ziehen nur geerbte mit', async () => {
  const t = await call('POST', `${V}/themen`, { titel: 'Flutlicht erneuern', prioritaet: 1, von: '2091-01-01', bis: '2091-03-31', projekt_id: p1 });
  assert.equal(t.status, 200, JSON.stringify(t.body));
  const thema = t.body.id;
  let d = (await call('GET', `${V}/themen/${thema}`)).body;
  assert.deepEqual(d.projekt, { id: p1, nr: 'P-91-1', bezeichnung: 'Flutlicht', status: 'GENEHMIGT' });

  const neu = (b: object) => call('POST', `${V}/themen/${thema}/schritte`, { benachrichtigen: false, extern: 'Elektriker', ...b });
  const geerbt = (await neu({ titel: 'Angebote einholen' })).body.id;
  const ohne = (await neu({ titel: 'Gemeinde fragen', projekt_id: null })).body.id;
  const anders = (await neu({ titel: 'Platz 4 vermessen', projekt_id: p2 })).body.id;
  d = (await call('GET', `${V}/themen/${thema}`)).body;
  const pj = (id: number) => d.schritte.find((s: any) => s.id === id).projekt?.id ?? null;
  assert.deepEqual([pj(geerbt), pj(ohne), pj(anders)], [p1, null, p2]);

  // Projekt des Themas wechseln: die geerbte Aufgabe zieht mit, die anderen bleiben
  const [{ id: p3 }] = await sql`insert into tco.hh_projekt (bezeichnung, beginn, ende) values ('Flutlicht neu', '2091-01-01', '2091-06-01') returning id`;
  assert.equal((await call('PUT', `${V}/themen/${thema}`, { titel: 'Flutlicht erneuern', prioritaet: 1, von: '2091-01-01', bis: '2091-03-31', projekt_id: p3 })).status, 200);
  d = (await call('GET', `${V}/themen/${thema}`)).body;
  assert.deepEqual([d.projekt.id, pj(geerbt), pj(ohne), pj(anders)], [p3, p3, null, p2]);
  assert.ok(d.anmerkungen.some((a: any) => a.text === 'Projekt „Flutlicht neu“ zugeordnet'), 'steht im Verlauf');
  // ohne projekt_id bleibt es unverändert, Aufgabe einzeln ändern
  assert.equal((await call('PUT', `${V}/themen/${thema}`, { titel: 'Flutlicht erneuern', prioritaet: 1, von: '2091-01-01', bis: '2091-03-31' })).status, 200);
  assert.equal((await call('PUT', `${V}/schritte/${ohne}`, { titel: 'Gemeinde fragen', extern: 'Elektriker', benachrichtigen: false, projekt_id: p1 })).status, 200);
  d = (await call('GET', `${V}/themen/${thema}`)).body;
  assert.deepEqual([d.projekt.id, pj(ohne)], [p3, p1]);
  assert.equal((await call('POST', `${V}/themen`, { titel: 'x', von: '2091-01-01', bis: '2091-01-02', projekt_id: 999999 })).status, 404);
});

test('Projekt am Tagesordnungspunkt: landet am Thema, ein Projekt bedient mehrere Punkte', async () => {
  const s = await call('POST', `${V}/sitzungen`, { titel: 'Sitzung', datum: '2091-02-10' });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const sid = s.body.id;
  const top = (await call('POST', `${V}/sitzungen/${sid}/tops`, { titel: 'Platz 4 Sanierung' })).body.id;
  const top2 = (await call('POST', `${V}/sitzungen/${sid}/tops`, { titel: 'Platz 4 Finanzierung' })).body.id;
  for (const id of [top, top2]) assert.equal((await call('PUT', `${V}/tops/${id}/projekt`, { projekt_id: p2 })).status, 200);
  let tops = (await call('GET', `${V}/sitzungen/${sid}`)).body.tops;
  const t = tops.find((x: any) => x.id === top);
  assert.equal(t.projekt?.bezeichnung, 'Platz 4');
  assert.ok(t.thema_id, 'Thema wurde angelegt');
  // neue Aufgabe im Punkt erbt das Projekt
  const a = await call('POST', `${V}/tops/${top}/schritte`, { titel: 'Angebot Platzbau', extern: 'Firma', benachrichtigen: false });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  const [{ projekt_id }] = await sql`select projekt_id from tco.vs_schritte where id = ${a.body.id}`;
  assert.equal(projekt_id, p2);

  // Projekte-App: beide Punkte erscheinen am Projekt
  const v = (await call('GET', `${P}/${p2}`)).body.vorstand;
  assert.deepEqual(v.map((x: any) => x.top?.id).sort(), [top, top2].sort());
  assert.equal(v[0].top.sitzung_nr, 'VS 2091/01');

  // lösen
  assert.equal((await call('PUT', `${V}/tops/${top2}/projekt`, { projekt_id: null })).status, 200);
  tops = (await call('GET', `${V}/sitzungen/${sid}`)).body.tops;
  assert.equal(tops.find((x: any) => x.id === top2).projekt, null);
});

test('Im Vorstand besprechen: Thema im Themenparkplatz mit dem Projekt', async () => {
  const r = await call('POST', `${P}/${p1}/vorstand`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const d = (await call('GET', `${V}/themen/${r.body.thema_id}`)).body;
  assert.deepEqual([d.titel, d.beschreibung, d.projekt.id, d.stand], ['Flutlicht', 'LED auf Platz 1-3', p1, 'GEPARKT']);
  assert.ok((await call('GET', `${P}/${p1}`)).body.vorstand.some((x: any) => x.id === r.body.thema_id && x.top === null));
});
