/**
 * Platz buchen → „Freie Stunden anbieten lassen“: nur nach eigenem Einschalten, passende Zeiten am Vorabend, Wochengrenze,
 * keine Nachricht an Spieler von morgen; Preisklasse für schwache Zeiten (Schlüssel 013).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { pushTransport } = await import('../src/lib/push.js');
const { entschluesseln } = await import('../src/lib/webpush.js');
const { preisBerechnen, KEY_NEBENZEIT } = await import('../../modules/tco/server/halle/preis.js');
const A = await import('../../modules/tco/server/platz/angebot.js');
const B = await import('../../modules/tco/server/platz/benachrichtigung.js');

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
const admin = client();
const P = '/api/m/tco/platz';
const userId = async (name: string) => (await sql`select id::text as id from core.users where username = ${name}`)[0].id as string;
let anna: ReturnType<typeof client>, bert: ReturnType<typeof client>;
let push: { titel: string; text: string; pfad: string; art: string; geraet: string }[] = [];
const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
const keys = { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') };

// Montag 16.11.2026, 17:30 Uhr – „morgen“ ist Dienstag, der 17.11.2026
const MO = new Date('2026-11-16T16:30:00Z');
const lauf = async (d = MO) => { push = []; return A.angebotLauf(sql as never, d); };

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'SPIELER', name: 'Spieler', permissions: ['tco.platzbuchung:edit'] })).status, 200);
  const r = await admin('POST', `${P}/admin/plaetze`, {
    name: 'Halle', art: 'HALLE', aliase: '', sort: 1, gueltig_von: '2026-01-01', gueltig_bis: '9999-12-31', wochentage: '1234567', zeit_von: '08:00', zeit_bis: '22:00',
    raster: 60, dauer_min: 60, dauer_max: 120, vorlauf_min: 1, vorlauf_max: 14, storno_frist: 2, max_offen: 0, abrechnen: true, aktiv: true, hinweis: null,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const [name, adrnr] of [['anna', '0000000601'], ['bert', '0000000602']]) {
    await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${adrnr}, ${name}, 'Test', '2020-01-01')`;
    assert.equal((await admin('POST', '/api/admin/users', { username: name, displayName: name, password: 'start-passwort', roles: ['SPIELER'] })).status, 200);
    assert.equal((await admin('PUT', `${P}/admin/benutzer`, { benutzer_id: await userId(name), adrnr })).status, 200);
  }
  const anmelden = async (name: string) => {
    const c = client();
    await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' });
    assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
    assert.equal((await c('POST', '/api/push/geraet', { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, name, keys })).status, 200);
    return c;
  };
  anna = await anmelden('anna');
  bert = await anmelden('bert');
  pushTransport(async (a) => {
    const n = JSON.parse(entschluesseln(a.rumpf, { ...keys, privat: ecdh.getPrivateKey().toString('base64url') }).toString());
    if (n.art === 'tco:PLATZ_ANGEBOT') push.push({ ...n, geraet: a.endpoint });
    return 201;
  });
  // Dienstag 8–14 Uhr 12 €, 14–22 Uhr 16 €; Nebenzeit 10–12 Uhr 9 €
  await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ) values ('007', '2023-10-01', '9999-12-31', 'PG3', 12, '2'), ('006', '2023-10-01', '9999-12-31', 'PG2', 16, '2'),
            (${KEY_NEBENZEIT}, '2023-10-01', '9999-12-31', 'NEBENZEIT', 9, '2') on conflict do nothing`;
  await sql`delete from tco.prmatrix`;
  await sql`insert into tco.prmatrix (prod_key, valid_from, valid_to, tag, zeit_von, zeit_bis) values ('007', '2023-10-01', '9999-12-31', 'DIENSTAG', '08:00', '10:00'),
            ('007', '2023-10-01', '9999-12-31', 'DIENSTAG', '12:00', '14:00'), ('006', '2023-10-01', '9999-12-31', 'DIENSTAG', '14:00', '22:00'),
            (${KEY_NEBENZEIT}, '2023-10-01', '9999-12-31', 'DIENSTAG', '10:00', '12:00')`;
});
after(async () => { pushTransport(); await app?.close(); await sql.end(); });

test('Ohne Einschalten keine Nachricht; Einschalten nur mit Wunschzeit und nur für sich selbst', async () => {
  assert.deepEqual(await lauf(), { angeboten: 0, geprueft: 0, frei: 0 });
  assert.equal(push.length, 0);
  let r = await anna('GET', `${P}/angebot`);
  assert.deepEqual([r.body.an, r.body.felder, r.body.geraet, r.body.kanal], [false, [], true, 'push']);
  assert.equal((await anna('PUT', `${P}/angebot`, { felder: [], je_woche: 1 })).status, 400);
  assert.equal((await anna('PUT', `${P}/angebot`, { felder: ['8V'], je_woche: 1 })).status, 400);
  r = await anna('PUT', `${P}/angebot`, { felder: ['2V', '4A'], je_woche: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await anna('GET', `${P}/angebot`)).body.an, true);
  assert.equal((await bert('GET', `${P}/angebot`)).body.an, false);
});

test('Vorabend: freie Wunschzeiten mit Preis, je Tag einmal, Wochengrenze', async () => {
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, preis, erstellt, platz) values ('X1', '2026-11-17', '09:00', '10:00', 'FREMD', '1', 12, '2026-11-01', 'Halle')`;
  assert.equal((await lauf()).angeboten, 1);
  assert.equal(push.length, 1);
  assert.equal(push[0].titel, 'Morgen Halle frei: 08:00–09:00, 10:00–12:00 Uhr');
  assert.match(push[0].text, /^Dienstag, 17\.11\.2026: 08:00–09:00, 10:00–12:00 Uhr\. Ab 9,00 € je Stunde\./);
  assert.equal(push[0].pfad, '/tco/platz-buchen?datum=2026-11-17');
  await lauf();
  assert.equal(push.length, 0, 'zweiter Lauf am selben Abend');
  // Mittwochabend → Donnerstagabend passt, aber die Wochengrenze (1) ist erreicht; eine Woche später wieder
  await lauf(new Date('2026-11-18T16:30:00Z'));
  assert.equal(push.length, 0);
  await lauf(new Date('2026-11-25T16:30:00Z'));
  assert.equal(push.length, 1);
});

test('Keine Nachricht an Spieler von morgen, außerhalb der Saison, nach dem Ausschalten oder wenn der Verein es abschaltet', async () => {
  assert.equal((await bert('PUT', `${P}/angebot`, { felder: ['2V'], je_woche: 3 })).status, 200);
  const naechsterMo = new Date('2026-12-07T16:30:00Z'); // morgen: Di 08.12.2026
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, preis, erstellt, platz, benutzer_id)
            values ('X2', '2026-12-08', '19:00', '20:00', 'BERT TEST', '1', 16, '2026-12-01', 'Halle', ${await userId('bert')})`;
  assert.equal((await lauf(naechsterMo)).angeboten, 1, 'nur Anna – Bert spielt morgen schon');
  assert.equal((await lauf(new Date('2027-06-14T15:30:00Z'))).geprueft, 0, 'Sommer');
  const cfg = async (angebot: string) => assert.equal((await admin('PUT', `${P}/admin/benachrichtigung`, { ...B.VORGABE, angebot })).status, 200);
  await cfg('aus');
  assert.equal((await lauf(new Date('2027-01-11T16:30:00Z'))).angeboten, 0);
  assert.equal((await bert('PUT', `${P}/angebot`, { felder: ['2V'], je_woche: 1 })).status, 400);
  await cfg('push');
  assert.equal((await anna('DELETE', `${P}/angebot`)).status, 200);
  assert.equal((await lauf(new Date('2027-01-11T16:30:00Z'))).angeboten, 1, 'nur noch Bert');
  assert.equal((await sql`select count(*)::int as n from tco.platz_angebot`)[0].n, 1);
});

test('Preis für schwache Zeiten gilt für Einzelbuchungen im Winter, unabhängig vom Buchungszeitpunkt', async () => {
  const immer = { valid_from: '2020-01-01', valid_to: '9999-12-31' };
  const p = {
    produkte: [{ prod_key: '007', ...immer, text: 'PG3', preis: 12, typ: null, menge: null }, { prod_key: KEY_NEBENZEIT, ...immer, text: 'NEBENZEIT', preis: 9, typ: null, menge: null }],
    matrix: [{ prod_key: '007', ...immer, tag: 'DIENSTAG', zeit_von: '08:00:00', zeit_bis: '10:00:00' }, { prod_key: KEY_NEBENZEIT, ...immer, tag: 'DIENSTAG', zeit_von: '10:00:00', zeit_bis: '12:00:00' }],
  };
  const preis = (s: string, e: string, status = '1') => preisBerechnen({ datum: '2026-11-17', time_start: s, time_ende: e, status }, p);
  assert.equal(preis('10:00', '11:00').betrag, 9);
  assert.equal(preis('09:00', '11:00').betrag, 21, 'über beide Preisklassen anteilig');
  assert.ok(preis('10:00', '11:00', '3').fehler, 'kein Abo-Preis');
  assert.deepEqual(A.zusammenfassen([{ von: '10:00', bis: '11:00' }, { von: '08:00', bis: '09:00' }, { von: '10:30', bis: '11:30' }]), ['08:00–09:00', '10:00–11:30']);
});
