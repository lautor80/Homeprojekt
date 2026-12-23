/**
 * Foto-Einwilligung nachholen (mitglieder/einwilligung.ts): Frage im Portal nur an Offene (für sich und eigene Kinder), Antwort Nein
 * zählt auch, E-Mail je Adresse mit persönlichem Link, Antwort ohne Anmeldung, Änderung im Stamm gilt als Antwort.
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
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
const { versandWarten } = await import('../../modules/tco/server/mitglieder/einwilligung.js');
const jpeg = (await import('jpeg-js')).default;
const { fuerBeitrag } = await import('../../modules/tco/server/veroeffentlichen/instagram-bild.js');

const mails: { an: string; text: string }[] = [];
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => { mails.push(JSON.parse(Buffer.concat(chunks).toString('utf8'))); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ status: 'gesendet', message_id: `f${mails.length}` })); });
});
let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: String(res.headers['content-type'] ?? '').includes('json') ? JSON.parse(res.body) : res.body };
  };
}
const admin = client(), gast = client();
let anna: ReturnType<typeof client>;
const F = '/api/m/tco/mitglieder/foto-einwilligung';
const ANNA = '0000000911', MAX = '0000000912', PAUL = '0000000913', LENA = '0000000914', TOM = '0000000915', JANA = '0000000916';
const ok = (r: { status: number; body: any }, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.body)); return r.body; };
const kind = `${new Date().getFullYear() - 10}-05-01`;
const feld = async (a: string) => (await sql`select checkbox2 from tco.mitglieder where adrnr = ${a}`)[0].checkbox2;
const stand = async () => Object.fromEntries(ok(await admin('GET', F)).zeilen.map((z: any) => [z.adrnr, z.stand]));

before(async () => {
  await new Promise<void>((fertig) => server.listen(0, '127.0.0.1', fertig));
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  ok(await admin('PUT', '/api/settings', { 'portal.url': 'https://portal.example.org' }));
  await sql`insert into core.verbindungen (id, url, auth_art, header_name, geheimnis) values ('mail', ${`http://127.0.0.1:${(server.address() as { port: number }).port}/m`}, 'header', 'X-TCO-Key', 'k') on conflict (id) do update set url = excluded.url`;
  verbindungenCacheLeeren();
  // Max ist Annas Kind, Lena hat keine E-Mail, Tom ist ausgetreten, Jana hat im Antrag zugestimmt
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, email, eintritt, geburtsdatum, adrnrkih, austritt, checkbox2) values
    (${ANNA}, 'Anna', 'Aufschlag', 'anna@example.org', '2020-01-01', '1980-01-01', null, null, null),
    (${MAX}, 'Max', 'Aufschlag', 'max@example.org', '2020-01-01', ${kind}, ${ANNA}, null, 'N'),
    (${PAUL}, 'Paul', 'Passierschlag', 'paul@example.org', '2020-01-01', '1975-01-01', ${ANNA}, null, 'N'),
    (${LENA}, 'Lena', 'Lob', null, '2020-01-01', '1990-01-01', null, null, null),
    (${TOM}, 'Tom', 'Tiebreak', 'tom@example.org', '2010-01-01', '1970-01-01', null, '2015-12-31', null),
    (${JANA}, 'Jana', 'Ja', 'jana@example.org', '2026-01-01', '1990-01-01', null, null, 'J')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}), (${MAX}), (${PAUL}), (${LENA}), (${TOM}), (${JANA}) on conflict do nothing`;
  ok(await admin('POST', '/api/admin/users', { username: 'anna', displayName: 'Anna Aufschlag', password: 'start-passwort', roles: ['MITGLIED'] }));
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${ANNA} from core.users where username = 'anna'`;
  anna = client();
  ok(await anna('POST', '/api/auth/login', { username: 'anna', password: 'start-passwort' }));
  ok(await anna('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' }));
});
after(async () => { await app?.close(); await sql.end(); server.close(); });

test('E-Mail an Offene: je Adresse eine, Kind über die Eltern, persönlicher Link; nicht zweimal kurz hintereinander', async () => {
  assert.deepEqual(await stand(), { [ANNA]: 'OFFEN', [MAX]: 'OFFEN', [PAUL]: 'OFFEN', [LENA]: 'OFFEN', [JANA]: 'JA' });
  assert.equal((await anna('GET', F)).status, 403);
  assert.equal((await anna('POST', `${F}/anfragen`, {})).status, 403);
  const r = ok(await admin('POST', `${F}/anfragen`, {}));
  assert.deepEqual([r.personen, r.mails], [3, 2]);
  await versandWarten();
  assert.deepEqual(mails.map((m) => m.an).sort(), ['anna@example.org', 'paul@example.org'], 'Max nicht an seine eigene Adresse');
  assert.match(mails.find((m) => m.an.startsWith('anna'))!.text, /Für Anna: https:\/\/portal\.example\.org\/foto-einwilligung\?k=\S+\nFür Max: /);
  assert.equal(ok(await admin('POST', `${F}/anfragen`, {})).mails, 0);
});

test('Antwort über den Link ohne Anmeldung; falscher Link abgewiesen; gespeichert ist nur der Hash', async () => {
  const k = /\?k=(\S+)/.exec(mails.find((m) => m.an.startsWith('paul'))!.text)![1];
  assert.deepEqual(ok(await gast('GET', `${F}/link?k=${k}`)), { verein: ok(await gast('GET', `${F}/link?k=${k}`)).verein, vorname: 'Paul', minderjaehrig: false, antwort: null });
  ok(await gast('POST', `${F}/link`, { k, antwort: true }));
  assert.equal(await feld(PAUL), 'J');
  ok(await gast('POST', `${F}/link`, { k, antwort: false }));
  assert.equal(await feld(PAUL), 'N');
  assert.equal((await stand())[PAUL], 'NEIN', 'Nein ist eine Antwort, nicht offen');
  assert.equal((await gast('GET', `${F}/link?k=${'x'.repeat(32)}`)).status, 404);
  assert.equal((await sql`select count(*)::int as n from tco.bild_einwilligung_link where hash = ${k}`)[0].n, 0);
  await sql`update tco.bild_einwilligung_link set gueltig_bis = now() - interval '1 day' where adrnr = ${PAUL}`;
  assert.equal((await gast('POST', `${F}/link`, { k, antwort: true })).status, 404, 'abgelaufen');
});

test('Frage im Portal: für sich und das Kind, nicht für andere Erwachsene; danach keine Frage mehr', async () => {
  const p = ok(await anna('GET', `${F}/ich`)).personen;
  assert.deepEqual(p.map((x: any) => [x.adrnr, x.ich]), [[ANNA, true], [MAX, false]]);
  assert.equal((await anna('POST', `${F}/ich`, { antworten: [{ adrnr: LENA, antwort: true }] })).status, 403);
  assert.equal(await feld(LENA), null);
  ok(await anna('POST', `${F}/ich`, { antworten: [{ adrnr: ANNA, antwort: true }, { adrnr: MAX, antwort: false }] }));
  assert.deepEqual([await feld(ANNA), await feld(MAX)], ['J', 'N']);
  assert.deepEqual(ok(await anna('GET', `${F}/ich`)).personen, []);
});

test('Widerruf unter „Meine Daten“ gilt als Antwort, das Portal fragt nicht erneut', async () => {
  const k = { strasse: 'Weg 1', plz: '66649', ort: 'Oberthal', telefon: '', mobil: '', email: 'anna@example.org' };
  ok(await anna('PUT', '/api/m/tco/mitglieder/meine/kontakt', { ...k, bildrechte: false }));
  assert.equal((await stand())[ANNA], 'NEIN');
  assert.deepEqual(ok(await anna('GET', `${F}/ich`)).personen, []);
});

test('Bilder in Beiträgen: 1080 Pixel breit, kleinere und WebP unverändert', () => {
  const jpg = (w: number, h: number) => Buffer.from(jpeg.encode({ width: w, height: h, data: Buffer.alloc(w * h * 4, 120) }, 80).data);
  const g = (b: Buffer) => { const d = jpeg.decode(b); return [d.width, d.height]; };
  assert.deepEqual(g(fuerBeitrag(jpg(1440, 960), 'image/jpeg').inhalt), [1080, 720]);
  assert.deepEqual(g(fuerBeitrag(jpg(1200, 1600), 'image/jpeg').inhalt), [1080, 1440]);
  const klein = jpg(800, 600);
  assert.equal(fuerBeitrag(klein, 'image/jpeg').inhalt, klein);
  assert.equal(fuerBeitrag(Buffer.from('RIFF'), 'image/webp').mime, 'image/webp');
});
