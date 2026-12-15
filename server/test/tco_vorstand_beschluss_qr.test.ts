/**
 * Integrationstest „Abstimmung per QR-Code im Dialog Neuer Beschluss“ (modules/tco/server/vorstand/beschluss-qr.ts):
 * Anlegen mit QR-Code nur für die Pflege und nur, während die Sitzung läuft; Wortlaut als Entwurf, gesperrt ab der ersten Stimme;
 * Stimmen per Handy nur von Anwesenden und nur für sich, änderbar mit Kommentar; Stimme von Hand; Stand mit Version (Polling);
 * Sichern schließt, übernimmt die Stimmen samt Kommentar in die digitalen Stimmen und setzt die Zahlen; Abbrechen verwirft.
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
let greta: Client, hans: Client, ida: Client;
const V = '/api/m/tco/vorstand';
const GRETA = '0000000871', HANS = '0000000872', IDA = '0000000873', ECKHARD = '0000000874';
let sitzung = 0, top = 0;

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
const codeAus = (link: string) => new URL(link).searchParams.get('c')!;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  assert.equal((await admin('PUT', '/api/settings', { 'portal.url': 'https://portal.example.org' })).status, 200);
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values
    (${GRETA}, 'Greta', 'Grundlinie', '2020-01-01'), (${HANS}, 'Hans', 'Halbvolley', '2020-01-01'), (${IDA}, 'Ida', 'Inside', '2020-01-01'),
    (${ECKHARD}, 'Eckhard', 'Einstand', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${GRETA}), (${HANS}), (${IDA}), (${ECKHARD}) on conflict do nothing`;
  for (const [u, a] of [['bq-greta', GRETA], ['bq-hans', HANS], ['bq-ida', IDA]] as const) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${a} from core.users where username = ${u}`;
  }
  greta = await anmelden('bq-greta'); hans = await anmelden('bq-hans'); ida = await anmelden('bq-ida');
  let r = await admin('POST', `${V}/sitzungen`, { titel: 'Vorstandssitzung Dezember', art: 'VORSTAND', datum: '2026-12-15', ort: 'Clubhaus', vorlage: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  sitzung = r.body.id;
  // Ida ist nicht dabei; Eckhard hat keinen Portalzugang
  await sql`insert into tco.vs_teilnehmer (sitzung_id, adrnr, name, rolle, art, status) values
    (${sitzung}, ${GRETA}, 'Greta Grundlinie', 'Präsidentin', 'VORSTAND', 'ANWESEND'), (${sitzung}, ${HANS}, 'Hans Halbvolley', 'Sportwart', 'VORSTAND', 'ANWESEND'),
    (${sitzung}, ${ECKHARD}, 'Eckhard Einstand', 'Beisitzer', 'VORSTAND', 'ANWESEND'), (${sitzung}, ${IDA}, 'Ida Inside', 'Jugendwartin', 'VORSTAND', 'ENTSCHULDIGT')`;
  r = await admin('POST', `${V}/sitzungen/${sitzung}/tops`, { titel: 'Winterhallenrunde Altenkessel' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  top = r.body.id;
});
after(async () => { await app?.close(); await sql.end(); });

const WORTLAUT = 'Der TCO rechnet die zweiten Mannschaften ab, Raphael die ersten.';

test('Anlegen nur mit Pflegerecht und während die Sitzung läuft; QR-Code mit Adresse', async () => {
  let r = await admin('POST', `${V}/tops/${top}/abstimmung`, { text: '' });
  assert.equal(r.status, 400, 'Sitzung noch geplant');
  assert.match(r.body.message, /während die Sitzung läuft/);
  assert.equal((await admin('POST', `${V}/sitzungen/${sitzung}/status`, { status: 'LAEUFT' })).status, 200);
  assert.equal((await greta('POST', `${V}/tops/${top}/abstimmung`, { text: '' })).status, 403);
  r = await admin('POST', `${V}/tops/${top}/abstimmung`, { text: '' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.link, /^https:\/\/portal\.example\.org\/tco\/beschluss\?c=[A-Za-z0-9_-]{16}$/);
  assert.match(r.body.qr, /^data:image\/png;base64,/);
  assert.deepEqual([r.body.status, r.body.ja, r.body.abgegeben, r.body.berechtigt, r.body.version], ['OFFEN', 0, 0, 3, 1], 'drei Anwesende, Ida entschuldigt');
});

test('Wortlaut als Entwurf, Stimmen per Handy, Stand mit Version, Sperre des Wortlauts', async () => {
  const code = codeAus((await admin('POST', `${V}/tops/${top}/abstimmung`, { text: '' })).body.link);
  const A = `${V}/abstimmung/${code}`;
  // ohne Wortlaut wird nicht abgestimmt
  let r = await greta('POST', `${V}/beschluss/scan`, { c: code, stimme: 'JA' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Wortlaut/);
  assert.equal((await admin('PUT', `${A}/text`, { text: WORTLAUT })).status, 200);
  assert.equal((await admin('GET', A)).body.version, 2);
  assert.equal((await admin('GET', `${A}?seit=2`)).body.unveraendert, true, 'nichts Neues seit Version 2');

  r = await greta('GET', `${V}/beschluss/scan?c=${code}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.text, r.body.top, r.body.darf, r.body.moeglich, r.body.meine, r.body.mitglied], [WORTLAUT, 'Winterhallenrunde Altenkessel', true, true, null, 'Greta Grundlinie']);
  // eine mitgeschickte fremde Adressnummer zählt nicht – abgestimmt wird für die Person der Anmeldung
  r = await greta('POST', `${V}/beschluss/scan`, { c: code, stimme: 'NEIN', adrnr: HANS });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await greta('POST', `${V}/beschluss/scan`, { c: code, stimme: 'JA', kommentar: '  Nur wenn Raphael   den Bericht teilt. ' });
  assert.match(r.body.text, /geändert/);
  assert.equal((await hans('POST', `${V}/beschluss/scan`, { c: code, stimme: 'ENTHALTUNG' })).status, 200);
  // Ida ist entschuldigt, ohne Anmeldung geht nichts
  r = await ida('POST', `${V}/beschluss/scan`, { c: code, stimme: 'JA' });
  assert.equal(r.status, 403);
  assert.equal((await ida('GET', `${V}/beschluss/scan?c=${code}`)).body.darf, false);
  assert.equal((await client()('GET', `${V}/beschluss/scan?c=${code}`)).status, 401);
  assert.equal((await greta('GET', `${V}/beschluss/scan?c=${'x'.repeat(16)}`)).status, 404);

  r = await admin('GET', `${A}?seit=2`);
  assert.equal(r.body.unveraendert, false);
  assert.deepEqual([r.body.ja, r.body.nein, r.body.enthaltung, r.body.abgegeben, r.body.offen.map((o: { name: string }) => o.name), r.body.tendenz],
    [1, 0, 1, 2, ['Eckhard Einstand'], 'ANGENOMMEN']);
  assert.equal(r.body.stimmen.find((s: { adrnr: string }) => s.adrnr === GRETA).kommentar, 'Nur wenn Raphael den Bericht teilt.');
  assert.deepEqual((await greta('GET', `${V}/beschluss/scan?c=${code}`)).body.meine, { stimme: 'JA', kommentar: 'Nur wenn Raphael den Bericht teilt.' });

  // ab der ersten Stimme ist der Wortlaut gesperrt (gleicher Wortlaut stört nicht)
  r = await admin('PUT', `${A}/text`, { text: 'Etwas anderes.' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nicht mehr ändern/);
  assert.equal((await admin('PUT', `${A}/text`, { text: ` ${WORTLAUT} ` })).status, 200);

  // Stimme von Hand für Eckhard (ohne Portalzugang), nicht für Abwesende
  assert.equal((await greta('POST', `${A}/stimme`, { adrnr: ECKHARD, stimme: 'NEIN' })).status, 403);
  assert.equal((await admin('POST', `${A}/stimme`, { adrnr: IDA, stimme: 'NEIN' })).status, 400);
  r = await admin('POST', `${A}/stimme`, { adrnr: ECKHARD, stimme: 'NEIN', kommentar: 'Erst auf Altenkessel warten.' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', A);
  assert.deepEqual([r.body.ja, r.body.nein, r.body.enthaltung, r.body.offen.length], [1, 1, 1, 0]);
  assert.equal(r.body.stimmen.find((s: { adrnr: string }) => s.adrnr === ECKHARD).weg, 'HAND');

  // Sichern: neuer Beschluss mit der Abstimmung – Zahlen kommen aus den Stimmen, nicht aus dem Dialog
  r = await admin('POST', `${V}/tops/${top}/eintraege`, { art: 'BESCHLUSS', text: WORTLAUT, ja: 9, nein: 0, enthaltung: 0, abstimmung: code });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [x] = await sql`select ja, nein, enthaltung, ergebnis, nr_lfd from tco.vs_eintraege where id = ${r.body.id}`;
  assert.deepEqual([x.ja, x.nein, x.enthaltung, x.ergebnis], [1, 1, 1, 'ABGELEHNT'], 'Gleichstand: abgelehnt');
  assert.ok(x.nr_lfd, 'Beschlussnummer beim Sichern vergeben');
  const dig = await sql`select adrnr, stimme, weg, kommentar from tco.vs_stimmen where eintrag_id = ${r.body.id} order by adrnr`;
  assert.deepEqual(dig.map((d) => [d.adrnr, d.stimme, d.weg]), [[GRETA, 'JA', 'QR'], [HANS, 'ENTHALTUNG', 'QR'], [ECKHARD, 'NEIN', 'HAND']]);
  // digitale Stimmen der Sitzungsseite zeigen die Kommentare
  const sig = await admin('GET', `${V}/sitzungen/${sitzung}/signaturen`);
  const st = sig.body.stimmen.find((s: { eintrag_id: number }) => s.eintrag_id === r.body.id);
  assert.deepEqual([st.ja, st.nein, st.enthaltung, st.kommentare.length], [1, 1, 1, 2]);

  // danach ist die Abstimmung zu: keine Stimmen mehr, Handy sieht den gesicherten Beschluss
  r = await hans('POST', `${V}/beschluss/scan`, { c: code, stimme: 'JA' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /beendet/);
  r = await hans('GET', `${V}/beschluss/scan?c=${code}`);
  assert.deepEqual([r.body.status, r.body.moeglich, r.body.beschluss_nr], ['GESCHLOSSEN', false, `${x.nr_lfd}/2026`]);
});

test('Ergebnis von Hand gewählt bleibt; Wortlaut nach Abstimmung geändert wird abgelehnt', async () => {
  const code = codeAus((await admin('POST', `${V}/tops/${top}/abstimmung`, { text: 'Hallenpreise bleiben.' })).body.link);
  assert.equal((await greta('POST', `${V}/beschluss/scan`, { c: code, stimme: 'NEIN' })).status, 200);
  let r = await admin('POST', `${V}/tops/${top}/eintraege`, { art: 'BESCHLUSS', text: 'Hallenpreise steigen.', abstimmung: code });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Wortlaut wurde geändert/);
  r = await admin('POST', `${V}/tops/${top}/eintraege`, { art: 'BESCHLUSS', text: 'Hallenpreise bleiben.', ergebnis: 'ANGENOMMEN', abstimmung: code });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [x] = await sql`select ja, nein, ergebnis from tco.vs_eintraege where id = ${r.body.id}`;
  assert.deepEqual([x.ja, x.nein, x.ergebnis], [0, 1, 'ANGENOMMEN']);
});

test('Abbrechen verwirft die Abstimmung samt Stimmen; ohne Stimmen bleibt es bei den Zahlen aus dem Dialog', async () => {
  let code = codeAus((await admin('POST', `${V}/tops/${top}/abstimmung`, { text: 'Weg damit.' })).body.link);
  assert.equal((await greta('POST', `${V}/beschluss/scan`, { c: code, stimme: 'JA' })).status, 200);
  assert.equal((await admin('DELETE', `${V}/abstimmung/${code}`)).status, 200);
  assert.equal((await admin('GET', `${V}/abstimmung/${code}`)).status, 404);
  assert.equal((await sql`select count(*)::int as n from tco.vs_abstimmung_stimmen s join tco.vs_abstimmungen a on a.id = s.abstimmung_id where a.code = ${code}`)[0].n, 0);

  code = codeAus((await admin('POST', `${V}/tops/${top}/abstimmung`, { text: 'Per Handzeichen.' })).body.link);
  const r = await admin('POST', `${V}/tops/${top}/eintraege`, { art: 'BESCHLUSS', text: 'Per Handzeichen.', ja: 4, nein: 0, enthaltung: 1, abstimmung: code });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [x] = await sql`select ja, nein, enthaltung, ergebnis from tco.vs_eintraege where id = ${r.body.id}`;
  assert.deepEqual([x.ja, x.nein, x.enthaltung, x.ergebnis], [4, 0, 1, 'ANGENOMMEN']);
  assert.equal((await sql`select count(*)::int as n from tco.vs_abstimmungen where code = ${code}`)[0].n, 0, 'leere Abstimmung entfällt');
});
