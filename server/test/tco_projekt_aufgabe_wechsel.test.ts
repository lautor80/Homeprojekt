/**
 * Aufgabe = Vorgang (Issue 692), zwei Fehler: (1) Eine Sitzungsaufgabe nur mit Fälligkeit sprang beim Sichern der Planung auf den
 * Projektbeginn. (2) Wechselte eine Aufgabe das Projekt, blieben geplante Arbeit, Material und Stunden beim alten Projekt und
 * dessen Planung ließ sich nicht mehr sichern.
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
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  const ct = String(res.headers['content-type'] ?? '');
  return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body };
}
const V = '/api/m/tco/vorstand';
const P = '/api/m/tco/projekte';

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await call('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
});
after(async () => {
  await app?.close();
  await sql.end();
});

const projekt = async (name: string, status = 'GENEHMIGT') =>
  Number((await sql`insert into tco.hh_projekt (bezeichnung, beginn, ende, status) values (${name}, '2091-01-01', '2091-06-01', ${status}) returning id`)[0].id);
const thema = async (projekt_id: number | null) => {
  const r = await call('POST', `${V}/themen`, { titel: 'Thema', prioritaet: 1, von: '2091-01-01', bis: '2091-03-31', projekt_id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id as number;
};
const aufgabe = async (th: number, titel: string, mehr: object = {}) => {
  const r = await call('POST', `${V}/themen/${th}/schritte`, { titel, extern: 'Firma', benachrichtigen: false, ...mehr });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id as number;
};
const planung = async (p: number) => (await call('GET', `${P}/${p}`)).body.planung;
/** Planung so sichern, wie sie die Oberfläche zurückschickt; aendern greift vorher ein */
const eingabe = (pl: any) => ({
  stundensatz: pl.stundensatz,
  vorgaenge: pl.vorgaenge.map((v: any) => ({ key: String(v.id), bezeichnung: v.bezeichnung, beginn: v.beginn_fix, dauer: v.dauer, fertig: v.fertig, adrnr: v.adrnr,
    verantwortlich: v.verantwortlich, notiz: v.notiz, faellig: v.faellig, vorgaenger: v.vorgaenger.map((x: any) => ({ key: String(x.id), abstand: x.abstand })) })),
  arbeit: pl.arbeit.map((a: any) => ({ vorgang: a.vorgang_id == null ? null : String(a.vorgang_id), name: a.name, personen: a.personen, stunden: a.stunden, satz: a.satz })),
  material: pl.material.map((m: any) => ({ vorgang: m.vorgang_id == null ? null : String(m.vorgang_id), bezeichnung: m.bezeichnung, menge: m.menge, preis: m.preis })),
});
const sichern = async (p: number, aendern: (e: any) => void = () => {}) => {
  const e = eingabe(await planung(p));
  aendern(e);
  const r = await call('PUT', `${P}/${p}/planung`, e);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.planung;
};
const finde = (pl: any, id: number) => pl.vorgaenge.find((v: any) => v.id === id);

test('Aufgabe nur mit Fälligkeit bleibt beim Sichern der Planung an ihrem Termin', async () => {
  const p = await projekt('Termin');
  const th = await thema(p);
  const mit = await aufgabe(th, 'Mit Termin', { faellig: '2091-03-15' });
  const ohne = await aufgabe(th, 'Ohne Termin');
  const vorher = finde(await planung(p), mit).beginn;
  assert.equal(vorher, '2091-03-15');
  let pl = await sichern(p);
  assert.equal(finde(pl, mit).beginn, '2091-03-15', 'nach dem Sichern unverändert');
  assert.equal(finde(pl, ohne).dauer, 1);
  // neue Fälligkeit: der Meilenstein zieht mit
  pl = await sichern(p, (e) => { e.vorgaenge.find((v: any) => v.key === String(mit)).faellig = '2091-04-10'; });
  assert.equal(finde(pl, mit).beginn, '2091-04-10');
  // geplant: eigene Dauer und eigener Beginn gelten
  pl = await sichern(p, (e) => Object.assign(e.vorgaenge.find((v: any) => v.key === String(mit)), { beginn: '2091-02-02', dauer: 4 }));
  assert.deepEqual([finde(pl, mit).beginn, finde(pl, mit).dauer], ['2091-02-02', 4]);
});

test('Schon verrutschte Aufgabe (Dauer 0 gespeichert) steht wieder an ihrem Termin', async () => {
  const p = await projekt('Verrutscht');
  const id = await aufgabe(await thema(p), 'Verrutscht', { faellig: '2091-03-15' });
  await sql`update tco.vs_schritte set dauer = 0 where id = ${id}`;
  assert.equal(finde(await planung(p), id).beginn, '2091-03-15');
});

async function mitStunden(p: number, id: number) {
  await sichern(p, (e) => {
    e.arbeit = [{ vorgang: String(id), name: 'Helfer', personen: 2, stunden: 4 }, { vorgang: null, name: 'Allgemein', personen: 1, stunden: 1 }];
    e.material = [{ vorgang: String(id), bezeichnung: 'Sand', menge: 2, preis: 10 }];
  });
  await sql`insert into tco.hh_projekt_zeit (projekt_id, vorgang_id, name, datum, stunden, status) values
    (${p}, ${id}, 'Helfer', '2026-05-02', 3, 'BESTAETIGT'), (${p}, ${id}, 'Helfer', '2026-05-03', 2, 'GEMELDET'), (${p}, null, 'Helfer', '2026-05-04', 1, 'BESTAETIGT')`;
}

test('Aufgabe wechselt das Projekt: Arbeit, Material und Stunden ziehen mit, beide Planungen lassen sich sichern', async () => {
  const [a, b] = [await projekt('A'), await projekt('B')];
  const th = await thema(a);
  const id = await aufgabe(th, 'Wechselt'), bleibt = await aufgabe(th, 'Bleibt');
  await mitStunden(a, id);
  await sichern(a, (e) => { e.vorgaenge.find((v: any) => v.key === String(bleibt)).vorgaenger = [{ key: String(id), abstand: 0 }]; });
  assert.equal((await call('PUT', `${V}/schritte/${id}`, { titel: 'Wechselt', extern: 'Firma', benachrichtigen: false, projekt_id: b })).status, 200);

  const neu = await sichern(b);
  assert.deepEqual(finde(neu, id).stunden, { plan: 8, ist: 3, gemeldet: 2 });
  assert.deepEqual(neu.material.map((m: any) => [m.bezeichnung, m.vorgang_id]), [['Sand', id]]);
  const alt = await sichern(a);
  assert.deepEqual(alt.arbeit.map((x: any) => x.name), ['Allgemein']);
  assert.deepEqual([alt.material.length, alt.ist.stunden, alt.ist.gemeldet], [0, 1, 0]);
  assert.equal((await sql`select 1 from tco.vs_schritte_vor where vorgaenger_id = ${id}`).length, 0, 'keine Abhängigkeit über Projekte hinweg');
});

test('Thema wechselt das Projekt: Stunden und Abhängigkeiten der Aufgaben ziehen mit', async () => {
  const [a, b] = [await projekt('A2'), await projekt('B2')];
  const th = await thema(a);
  const eins = await aufgabe(th, 'Eins'), zwei = await aufgabe(th, 'Zwei');
  await mitStunden(a, eins);
  await sichern(a, (e) => { e.vorgaenge.find((v: any) => v.key === String(zwei)).vorgaenger = [{ key: String(eins), abstand: 2 }]; });
  assert.equal((await call('PUT', `${V}/themen/${th}`, { titel: 'Thema', prioritaet: 1, von: '2091-01-01', bis: '2091-03-31', projekt_id: b })).status, 200);
  const neu = await sichern(b);
  assert.equal(finde(neu, eins).stunden.ist, 3);
  assert.deepEqual(finde(neu, zwei).vorgaenger.map((x: any) => [x.id, x.abstand]), [[eins, 2]]);
  await sichern(a);
});

test('Projekt gelöst oder abgeschlossen: Stunden bleiben beim bisherigen Projekt, ohne Vorgang', async () => {
  const a = await projekt('A3');
  const id = await aufgabe(await thema(a), 'Gelöst');
  await mitStunden(a, id);
  assert.equal((await call('PUT', `${V}/schritte/${id}`, { titel: 'Gelöst', extern: 'Firma', benachrichtigen: false, projekt_id: null })).status, 200);
  const alt = await sichern(a);
  assert.deepEqual([alt.arbeit.length, alt.material.length, alt.ist.stunden, alt.zeiten.filter((z: any) => z.vorgang_id).length], [2, 1, 4, 0]);

  const [zu, offen] = [await projekt('Zu'), await projekt('Offen')];
  const id2 = await aufgabe(await thema(zu), 'Aus abgeschlossenem Projekt');
  await mitStunden(zu, id2);
  await sql`update tco.hh_projekt set status = 'ABGESCHLOSSEN' where id = ${zu}`;
  assert.equal((await call('PUT', `${V}/schritte/${id2}`, { titel: 'Aus', extern: 'Firma', benachrichtigen: false, projekt_id: offen })).status, 200);
  assert.equal((await planung(zu)).ist.stunden, 4, 'abgeschlossenes Projekt behält seine Stunden');
  assert.equal((await planung(offen)).ist.stunden, 0);
});

test('Altbestand: verweist Arbeit auf eine Aufgabe eines anderen Projekts, lässt sich die Planung trotzdem sichern', async () => {
  const [a, b] = [await projekt('A4'), await projekt('B4')];
  const id = await aufgabe(await thema(a), 'Alt');
  await mitStunden(a, id);
  await sql`update tco.vs_schritte set projekt_id = ${b} where id = ${id}`;
  assert.deepEqual((await sichern(a)).arbeit.map((x: any) => x.vorgang_id), [null, null]);
});
