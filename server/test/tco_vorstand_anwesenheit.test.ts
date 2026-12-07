/**
 * Integrationstest „Anwesenheit per QR-Code“ (Sitzungen und Generalversammlung): Erfassung öffnen, QR-Code und Adresse nur für
 * die Pflege, Mitglied bestätigt mit der eigenen Anmeldung (nie für andere), falscher oder geschlossener Code, neuer Code,
 * Eintrag von Hand, Vorstandsmitglied gilt in der Teilnehmerliste als anwesend, Protokoll-PDF.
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
type Client = ReturnType<typeof client>;
const admin = client();
let greta: Client, hans: Client, ohne: Client;
const V = '/api/m/tco/vorstand';
const GRETA = '0000000861', HANS = '0000000862', IDA = '0000000863';
let sitzung = 0;

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
/** Sitzung und Code aus der Adresse im QR-Code */
const ausLink = (link: string) => { const u = new URL(link); return { s: Number(u.searchParams.get('s')), c: u.searchParams.get('c')! }; };

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  assert.equal((await admin('PUT', '/api/settings', { 'portal.url': 'https://portal.example.org' })).status, 200);
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values
    (${GRETA}, 'Greta', 'Grundlinie', '2020-01-01'), (${HANS}, 'Hans', 'Halbvolley', '2020-01-01'), (${IDA}, 'Ida', 'Inside', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${GRETA}), (${HANS}), (${IDA}) on conflict do nothing`;
  for (const [u, a] of [['qr-greta', GRETA], ['qr-hans', HANS], ['qr-ohne', null]] as const) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
    if (a) await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${a} from core.users where username = ${u}`;
  }
  greta = await anmelden('qr-greta'); hans = await anmelden('qr-hans'); ohne = await anmelden('qr-ohne');
  const r = await admin('POST', `${V}/sitzungen`, { titel: 'Generalversammlung 2027', art: 'GV', datum: '2027-03-12', ort: 'Clubhaus', vorlage: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  sitzung = r.body.id;
});
after(async () => { await app?.close(); await sql.end(); });

test('Erfassung öffnen: QR-Code und Adresse nur für die Pflege; ohne Öffnen trägt nichts ein', async () => {
  const A = `${V}/sitzungen/${sitzung}/anwesenheit`;
  let r = await admin('GET', A);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.offen, r.body.anzahl, r.body.link, r.body.qr, r.body.pflege], [false, 0, null, null, true]);
  assert.ok(r.body.mitglieder.some((m: { adrnr: string }) => m.adrnr === IDA), 'Mitglieder zur Auswahl für den Eintrag von Hand');
  // Mitglieder haben kein Vorstandsrecht: weder Liste noch Erfassung
  assert.equal((await greta('GET', A)).status, 403);
  assert.equal((await greta('POST', `${A}/erfassung`, { offen: true })).status, 403);

  r = await admin('POST', `${A}/erfassung`, { offen: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', A);
  assert.equal(r.body.offen, true);
  assert.match(r.body.link, /^https:\/\/portal\.example\.org\/tco\/anwesenheit\?s=\d+&c=[A-Za-z0-9_-]{16}$/);
  assert.match(r.body.qr, /^data:image\/png;base64,/);
  assert.equal(ausLink(r.body.link).s, sitzung);
});

test('Mitglied scannt: Sitzung sehen, mit der eigenen Anmeldung bestätigen – nie für andere, nicht doppelt', async () => {
  const A = `${V}/sitzungen/${sitzung}/anwesenheit`;
  const { s, c } = ausLink((await admin('GET', A)).body.link);
  const S = `${V}/anwesenheit/scan`;
  // ohne Anmeldung nichts; falscher Code: nicht gefunden
  assert.equal((await client()('GET', `${S}?s=${s}&c=${c}`)).status, 401);
  let r = await greta('GET', `${S}?s=${s}&c=${'x'.repeat(16)}`);
  assert.equal(r.status, 404);
  assert.match(r.body.message, /gilt nicht/);
  r = await greta('GET', `${S}?s=${s}&c=${c}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.sitzung.titel, r.body.sitzung.datum, r.body.mitglied, r.body.eingetragen], ['Generalversammlung 2027', '2027-03-12', 'Greta Grundlinie', false]);

  // eine mitgeschickte fremde Adressnummer gibt es nicht – eingetragen wird die Person der Anmeldung
  r = await greta('POST', S, { s, c, adrnr: IDA });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Greta Grundlinie.*eingetragen/);
  assert.deepEqual((await sql`select adrnr, weg from tco.vs_anwesenheit where sitzung_id = ${sitzung}`).map((x) => [x.adrnr, x.weg]), [[GRETA, 'QR']]);
  r = await greta('POST', S, { s, c });
  assert.match(r.body.text, /bereits/);
  assert.equal((await greta('GET', `${S}?s=${s}&c=${c}`)).body.eingetragen, true);
  assert.equal((await sql`select count(*)::int as n from tco.vs_anwesenheit where sitzung_id = ${sitzung}`)[0].n, 1);

  // Benutzer ohne Mitglied: sieht die Sitzung, kann aber nicht bestätigen
  r = await ohne('GET', `${S}?s=${s}&c=${c}`);
  assert.deepEqual([r.status, r.body.mitglied], [200, null]);
  assert.equal((await ohne('POST', S, { s, c })).status, 403);
});

test('Neuer Code macht den alten ungültig; geschlossene Erfassung trägt niemanden ein', async () => {
  const A = `${V}/sitzungen/${sitzung}/anwesenheit`;
  const S = `${V}/anwesenheit/scan`;
  const alt = ausLink((await admin('GET', A)).body.link);
  assert.equal((await admin('POST', `${A}/erfassung`, { offen: true, neu: true })).status, 200);
  const neu = ausLink((await admin('GET', A)).body.link);
  assert.notEqual(neu.c, alt.c);
  assert.equal((await hans('POST', S, alt)).status, 404, 'der abfotografierte Code gilt nicht mehr');
  assert.equal((await admin('POST', `${A}/erfassung`, { offen: false })).status, 200);
  let r = await hans('POST', S, neu);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /geschlossen/);
  r = await admin('GET', A);
  assert.deepEqual([r.body.offen, r.body.link, r.body.qr, r.body.anzahl], [false, null, null, 1], 'geschlossen: kein Code mehr in der Antwort');
  // wieder öffnen: derselbe Code gilt weiter
  assert.equal((await admin('POST', `${A}/erfassung`, { offen: true })).status, 200);
  assert.equal(ausLink((await admin('GET', A)).body.link).c, neu.c);
  assert.equal((await hans('POST', S, neu)).status, 200);
});

test('Von Hand eintragen und entfernen; Vorstandsmitglied gilt als anwesend; Liste im Protokoll', async () => {
  const A = `${V}/sitzungen/${sitzung}/anwesenheit`;
  let r = await admin('POST', A, { adrnr: IDA, dabei: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match((await admin('POST', A, { adrnr: IDA, dabei: true })).body.text, /schon auf der Liste/);
  assert.equal((await admin('POST', A, { adrnr: '0000009999', dabei: true })).status, 404);
  r = await admin('GET', A);
  assert.deepEqual(r.body.liste.map((a: { name: string; weg: string }) => [a.name, a.weg]), [['Greta Grundlinie', 'QR'], ['Hans Halbvolley', 'QR'], ['Ida Inside', 'HAND']]);
  assert.equal((await admin('POST', A, { adrnr: HANS, dabei: false })).status, 200);
  r = await admin('GET', `${V}/sitzungen/${sitzung}`);
  assert.deepEqual(r.body.anwesende, ['Greta Grundlinie', 'Ida Inside']);

  // Hans steht als Vorstandsmitglied in der Teilnehmerliste (offen) – der Scan setzt ihn dort auf „anwesend“
  await sql`insert into tco.vs_teilnehmer (sitzung_id, adrnr, name, rolle, art) values (${sitzung}, ${HANS}, 'Hans Halbvolley', 'Sportwart', 'VORSTAND')`;
  const { s, c } = ausLink((await admin('GET', A)).body.link);
  assert.equal((await hans('POST', `${V}/anwesenheit/scan`, { s, c })).status, 200);
  assert.equal((await sql`select status from tco.vs_teilnehmer where sitzung_id = ${sitzung} and adrnr = ${HANS}`)[0].status, 'ANWESEND');

  const pdf = await app.inject({ method: 'GET', url: `${V}/sitzungen/${sitzung}/pdf`, headers: { cookie: await adminCookie(), 'x-portal-request': '1' } });
  assert.equal(pdf.statusCode, 200);
  assert.equal(pdf.rawPayload.subarray(0, 4).toString(), '%PDF');
  const belege = await admin('GET', `/api/audit/object/VS_SITZUNG/${sitzung}`);
  assert.equal(belege.status, 200, JSON.stringify(belege.body));
});

/** eigene Anmeldung für den PDF-Abruf (binäre Antwort) */
async function adminCookie(): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'admin', password: 'geheim-geheim' }, headers: { 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  return (Array.isArray(set) ? set : [set ?? '']).map((c) => c.split(';')[0]).join('; ');
}
