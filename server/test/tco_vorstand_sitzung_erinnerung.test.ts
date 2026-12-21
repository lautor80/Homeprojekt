/**
 * Integrationstest Erinnerung vor der Vorstandssitzung (Job tco.vorstand.sitzung): zwei Tage vorher Push und E-Mail an jedes
 * Vorstandsmitglied mit Links zur Sitzung und zum neuen Thema, der Tagesordnung und – nur wer noch nicht signiert hat – der Bitte,
 * das Protokoll der vorigen Sitzung (Entwurf) zu unterschreiben. Je Person und Termin einmal, nach Verschieben erneut; GV, abgesagte
 * und fernere Sitzungen nicht. Der Mailversand ist nie echt: Ein lokaler Server spielt den n8n-Webhook.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { heute } = await import('../src/datum.js');
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
const { addTage } = await import('../../modules/tco/server/format.js');
const E = await import('../../modules/tco/server/vorstand/sitzung-erinnerung.js');
const { DB } = await import('../../modules/tco/server/verein.js');

interface Mail { an: string; betreff: string; text: string; anwendung: string }
const mails: Mail[] = [];
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    mails.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Mail);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'gesendet', message_id: `se${mails.length}` }));
  });
});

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
const V = '/api/m/tco/vorstand';
const ANNA = '0000000951', BEN = '0000000952', CORA = '0000000953';
const H = heute();
const ok = (r: { status: number; body: unknown }, code = 200) => assert.equal(r.status, code, JSON.stringify(r.body));
const still = { warn: () => undefined };
let alt = 0, neu = 0;

async function sitzung(titel: string, datum: string, art = 'VORSTAND') {
  const r = await admin('POST', `${V}/sitzungen`, { titel, art, datum, ort: 'Clubhaus', vorlage: false });
  ok(r);
  return r.body.id as number;
}

before(async () => {
  await new Promise<void>((res) => server.listen(0, '127.0.0.1', res));
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  ok(await admin('PUT', '/api/settings', { 'portal.url': 'https://portal.example.org/' }));
  const port = (server.address() as { port: number }).port;
  await sql`insert into core.verbindungen (id, url, auth_art, header_name, geheimnis) values ('mail', ${`http://127.0.0.1:${port}/webhook/mail`}, 'header', 'X-TCO-Key', 'k')
            on conflict (id) do update set url = excluded.url`;
  verbindungenCacheLeeren();
  // Cora hat keine E-Mail-Adresse
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, email, eintritt) values
    (${ANNA}, 'Anna', 'Aufschlag', 'anna@example.org', '2020-01-01'), (${BEN}, 'Ben', 'Breakball', 'ben@example.org', '2020-01-01'),
    (${CORA}, 'Cora', 'Cross', null, '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}), (${BEN}), (${CORA}) on conflict do nothing`;
  const [{ id: g }] = await sql`insert into tco.kal_gruppen (name) values ('Vorstand') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${g}, ${ANNA}, 'Präsidentin'), (${g}, ${BEN}, 'Kassenwart'), (${g}, ${CORA}, 'Sportwartin')`;
  ok(await admin('POST', '/api/admin/users', { username: 'se-anna', displayName: 'se-anna', password: 'start-passwort', roles: ['MITGLIED'] }));
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${ANNA} from core.users where username = 'se-anna'`;

  // vorige Sitzung: Protokoll im Entwurf, Anna und Ben stehen als Vorstand in der Teilnehmerliste, Anna hat schon signiert
  alt = await sitzung('Vorstandssitzung November', addTage(H, -30));
  await sql`delete from tco.vs_teilnehmer where sitzung_id = ${alt}`;
  await sql`insert into tco.vs_teilnehmer (sitzung_id, adrnr, name, art, status) values
    (${alt}, ${ANNA}, 'Anna Aufschlag', 'VORSTAND', 'ANWESEND'), (${alt}, ${BEN}, 'Ben Breakball', 'VORSTAND', 'ANWESEND')`;
  await sql`update tco.vs_sitzungen set status = 'ENTWURF' where id = ${alt}`;
  const anna = client();
  ok(await anna('POST', '/api/auth/login', { username: 'se-anna', password: 'start-passwort' }));
  ok(await anna('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' }));
  ok(await anna('POST', `${V}/sitzungen/${alt}/signatur`, { votum: 'ZUSTIMMUNG' }));

  neu = await sitzung('Vorstandssitzung Dezember', addTage(H, 2));
  ok(await admin('POST', `${V}/sitzungen/${neu}/tops`, { titel: 'Hallenbelegung Winter' }));
});
after(async () => { await app?.close(); await sql.end(); server.close(); });

test('Texte ohne Datenbank: Termin, Ort, Tagesordnung, Protokolle, Push', () => {
  assert.equal(E.terminText('2026-12-24', '19:00'), 'Donnerstag, 24.12.2026, 19:00 Uhr');
  assert.equal(E.ortText('Clubhaus', 'https://teams.example/x'), 'Clubhaus · online: https://teams.example/x');
  assert.equal(E.ortText(null, null), 'noch offen');
  assert.match(E.tagesordnungText([]), /noch keine Punkte/);
  assert.equal(E.protokolleText([], 'https://p'), '');
  assert.equal(E.protokolleText([{ id: 7, nr: 'VS 2026/11', datum: '2026-11-20' }], 'https://p/'),
    'Bitte unterschreibe vorher das Protokoll (Zustimmung, Enthaltung oder Ablehnung, gern mit Kommentar):\n- VS 2026/11 vom 20.11.2026: https://p/tco/protokoll-signieren?s=7');
  assert.equal(E.pushInhalt({ id: 3, nr: 'VS 2026/12', datum: '2026-12-24' }, [{ id: 7, nr: 'VS 2026/11', datum: '2026-11-20' }]).pfad, '/tco/protokoll-signieren?s=7');
  assert.equal(E.pushInhalt({ id: 3, nr: 'VS 2026/12', datum: '2026-12-24' }, []).pfad, '/tco/vorstand/3');
});

test('fällig sind nur geplante Vorstandssitzungen in 1–2 Tagen – keine GV, keine fernere, keine abgesagte', async () => {
  const gv = await sitzung('Generalversammlung', addTage(H, 2), 'GV');
  const spaeter = await sitzung('Vorstandssitzung Januar', addTage(H, 3));
  const f = await E.faelligeSitzungen(DB, H);
  assert.deepEqual(f, [neu]);
  assert.ok(!f.includes(gv) && !f.includes(spaeter) && !f.includes(alt));
  await sql`delete from tco.vs_sitzungen where id in (${gv}, ${spaeter})`;
});

test('Job: jedes Vorstandsmitglied erinnert, Signaturbitte nur an wen sie fehlt, Links und Tagesordnung', async () => {
  const r = await E.sitzungErinnerungLauf('Test', still, H);
  assert.deepEqual([r.sitzungen, r.personen, r.mails, r.pushs], [1, 3, 2, 1]);
  assert.match(r.hinweise.join(' '), /Cora Cross: keine E-Mail-Adresse und kein Portalzugang/);
  const an = (x: string) => mails.find((m) => m.an === x)!;
  const ben = an('ben@example.org');
  assert.match(ben.betreff, /Vorstandssitzung VS \d{4}\/\d{2} am/);
  assert.match(ben.text, /^Hallo Ben,/);
  assert.match(ben.text, new RegExp(`https://portal\\.example\\.org/tco/vorstand/${neu}\\b`));
  assert.match(ben.text, /https:\/\/portal\.example\.org\/tco\/vorstand\?tab=themen&thema=neu/);
  assert.match(ben.text, /1\. Hallenbelegung Winter/);
  assert.match(ben.text, new RegExp(`Bitte unterschreibe vorher das Protokoll[^]*protokoll-signieren\\?s=${alt}`));
  const anna = an('anna@example.org');
  assert.doesNotMatch(anna.text, /unterschreibe/, 'Anna hat schon signiert');
  assert.match(anna.text, /Themenparkplatz/);
  const z = await sql`select adrnr, push, email, protokolle from tco.vs_sitzung_erinnerung where sitzung_id = ${neu} order by adrnr`;
  assert.deepEqual(z.map((x) => [x.adrnr, x.push, x.email, x.protokolle]),
    [[ANNA, true, 'anna@example.org', 0], [BEN, false, 'ben@example.org', 1], [CORA, false, null, 0]]);
});

test('je Termin nur einmal; nach dem Verschieben erneut', async () => {
  const vorher = mails.length;
  let r = await E.sitzungErinnerungLauf('Test', still, H);
  assert.equal(r.sitzungen, 0);
  assert.equal(mails.length, vorher);
  await sql`update tco.vs_sitzungen set datum = ${addTage(H, 1)}::date where id = ${neu}`;
  r = await E.sitzungErinnerungLauf('Test', still, H);
  assert.deepEqual([r.sitzungen, r.mails], [1, 2]);
});

test('Job über den Planer: Eintrag vorhanden und ausführbar', async () => {
  const r = await admin('POST', '/api/admin/jobs/tco.vorstand.sitzung/ausfuehren', {});
  ok(r);
  let l = { status: 'LAEUFT', ergebnis: '' };
  for (let i = 0; i < 50 && l.status === 'LAEUFT'; i++) {
    await new Promise((res) => setTimeout(res, 100));
    l = (await admin('GET', `/api/admin/jobs/laeufe/${r.body.laufId}`)).body.lauf;
  }
  assert.match(String(l.ergebnis), /Keine Vorstandssitzung in den nächsten zwei Tagen/);
});
