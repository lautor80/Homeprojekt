/**
 * Platz buchen → Benachrichtigungen: Einstellungen je Anlass, Bestätigung mit Kalendereintrag, Erinnerung (Job),
 * Absage durch den Verein, Plätze sperren (Regen) und „In Kalender übernehmen“. Push wird abgefangen und entschlüsselt,
 * E-Mails gehen an einen Test-Webhook.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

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
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
const { zeitpunkt } = await import('../src/datum.js');
const { icsKalender } = await import('../src/lib/ics.js');
const B = await import('../../modules/tco/server/platz/benachrichtigung.js');
const F = await import('../../modules/tco/server/platz/frei.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, typ: ct };
  };
}
const admin = client();
const P = '/api/m/tco/platz';
const A = `${P}/admin`;
const ANNA = '0000000501';

function tag(n: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + n, 12)).toISOString().slice(0, 10);
}
async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
const userId = async (name: string) => (await sql`select id::text as id from core.users where username = ${name}`)[0].id as string;
const warten = async (bis: () => boolean, ms = 3000) => { const ende = Date.now() + ms; while (!bis() && Date.now() < ende) await new Promise((x) => setTimeout(x, 20)); };
const ruhe = () => new Promise((x) => setTimeout(x, 300));

const PLATZ = {
  name: 'Platz 1', art: 'FREI', aliase: '', sort: 1, gueltig_von: '2026-01-01', gueltig_bis: '9999-12-31', wochentage: '1234567',
  zeit_von: '08:00', zeit_bis: '22:00', raster: 60, dauer_min: 60, dauer_max: 120, vorlauf_min: 1, vorlauf_max: 14, storno_frist: 2,
  max_offen: 0, abrechnen: false, aktiv: true, hinweis: null,
};
let platzId = 0;
let platz2Id = 0;
let anna: ReturnType<typeof client>;
let bert: ReturnType<typeof client>;

// abgefangene Push-Nachrichten (nur Platz-Arten) und E-Mails
let push: { titel: string; text: string; pfad: string; art: string }[] = [];
let mails: { an: string; betreff: string; text: string; anwendung: string; anhaenge: { dateiname: string; inhalt_base64: string }[] }[] = [];
let server: http.Server;
const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
const handy = { endpoint: 'https://fcm.googleapis.com/fcm/send/anna-handy', name: 'anna-handy',
  keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`update tco.verein set name = 'TC Test', strasse = 'Am Sportplatz 1', plz_ort = '66649 Oberthal' where id = 1`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, email) values (${ANNA}, 'Anna', 'Spielerin', '2020-01-01', 'anna@example.org')`;
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'SPIELER', name: 'Spieler', permissions: ['tco.platzbuchung:edit'] })).status, 200);
  for (const u of ['anna', 'bert']) assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['SPIELER'] })).status, 200);
  let r = await admin('POST', `${A}/plaetze`, PLATZ);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  platzId = r.body.id;
  r = await admin('POST', `${A}/plaetze`, { ...PLATZ, name: 'Platz 2', sort: 2 });
  platz2Id = r.body.id;
  assert.equal((await admin('PUT', `${A}/benutzer`, { benutzer_id: await userId('anna'), adrnr: ANNA })).status, 200);
  anna = await anmelden('anna');
  bert = await anmelden('bert');

  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      mails.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'gesendet', message_id: `m${mails.length}` }));
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const port = (server.address() as { port: number }).port;
  await sql`insert into core.verbindungen (id, url, auth_art, header_name, geheimnis) values ('mail', ${`http://127.0.0.1:${port}/webhook/mail`}, 'header', 'X-TCO-Key', 'k')
            on conflict (id) do update set url = excluded.url, auth_art = excluded.auth_art, header_name = excluded.header_name, geheimnis = excluded.geheimnis`;
  verbindungenCacheLeeren();
  assert.equal((await admin('PUT', '/api/settings', { 'portal.url': 'https://portal.example.org/' })).status, 200);

  pushTransport(async (a) => {
    const n = JSON.parse(entschluesseln(a.rumpf, { ...handy.keys, privat: ecdh.getPrivateKey().toString('base64url') }).toString());
    if (String(n.art).startsWith('tco:PLATZ_')) push.push(n);
    return 201;
  });
  assert.equal((await anna('POST', '/api/push/geraet', handy)).status, 200);
});
after(async () => {
  pushTransport();
  server?.close();
  await app?.close();
  await sql.end();
});

const einstellen = async (c: Partial<typeof B.VORGABE>) => {
  const r = await admin('PUT', `${A}/benachrichtigung`, { ...B.VORGABE, ...c });
  assert.equal(r.status, 200, JSON.stringify(r.body));
};
const leeren = async () => { await ruhe(); push = []; mails = []; };
const ics = (m: (typeof mails)[number]) => Buffer.from(m.anhaenge[0].inhalt_base64, 'base64').toString('utf8');

test('Zeitpunkt in Oberthal und Kalenderdatei (Sommer-/Winterzeit, Falten, Maskieren)', () => {
  assert.equal(zeitpunkt('2026-07-01', 18 * 60).toISOString(), '2026-07-01T16:00:00.000Z');
  assert.equal(zeitpunkt('2026-12-08', 18 * 60).toISOString(), '2026-12-08T17:00:00.000Z');
  assert.equal(zeitpunkt('2026-03-29', 10 * 60).toISOString(), '2026-03-29T08:00:00.000Z', 'Tag der Umstellung');
  assert.equal(zeitpunkt('2026-12-08', 1440).toISOString(), '2026-12-08T23:00:00.000Z', 'Mitternacht');
  const t = icsKalender([{ uid: 'x@y', beginn: new Date('2026-12-08T17:00:00Z'), ende: new Date('2026-12-08T18:00:00Z'), titel: 'Tennis; Platz, 1',
    beschreibung: `Zeile 1\n${'ä'.repeat(80)}`, sequenz: 3 }], { jetzt: new Date('2026-12-01T00:00:00Z') });
  assert.match(t, /DTSTART:20261208T170000Z\r\nDTEND:20261208T180000Z\r\nSEQUENCE:3\r\nSUMMARY:Tennis\\; Platz\\, 1\r\nSTATUS:CONFIRMED/);
  assert.ok(t.split('\r\n').every((z) => Buffer.byteLength(z) <= 75), 'Zeilen höchstens 75 Byte');
  assert.ok(t.includes('Zeile 1\\n'));
  assert.ok(t.endsWith('END:VCALENDAR\r\n'));
});

test('Einstellungen: Vorgabe, Sichern, nur Platzverwaltung', async () => {
  let r = await admin('GET', `${A}/benachrichtigung`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.cfg, B.VORGABE);
  assert.ok(r.body.kanaele.push_mail);
  assert.equal((await anna('GET', `${A}/benachrichtigung`)).status, 403);
  r = await admin('PUT', `${A}/benachrichtigung`, { ...B.VORGABE, erinnerung_stunden: 0 });
  assert.equal(r.status, 400);
  await einstellen({ erinnerung_stunden: 3, absage: 'push' });
  r = await admin('GET', `${A}/benachrichtigung`);
  assert.deepEqual([r.body.cfg.erinnerung_stunden, r.body.cfg.absage], [3, 'push']);
  // Push-Arten stehen beim Mitglied in „Benachrichtigungen“
  const arten = ((await anna('GET', '/api/push')).body.arten as { id: string; gruppe: string }[]).filter((a) => a.gruppe === 'Platz buchen').map((a) => a.id);
  assert.deepEqual(arten, ['tco:PLATZ_BUCHUNG', 'tco:PLATZ_ERINNERUNG', 'tco:PLATZ_ABSAGE', 'tco:PLATZ_FREI', 'tco:PLATZ_ANGEBOT']);
});

test('Bestätigung: Weg je Einstellung, Kalendereintrag, Storno, Abwahl', async () => {
  await einstellen({ bestaetigung: 'beide', aenderung: 'aus' });
  await leeren();
  const d = tag(3);
  let r = await anna('POST', `${P}/buchungen`, { platz_id: platzId, datum: d, von: '18:00', bis: '19:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bid = r.body.bid as string;
  await warten(() => push.length > 0 && mails.length > 0);
  assert.equal(push.length, 1);
  assert.equal(push[0].art, 'tco:PLATZ_BUCHUNG');
  assert.match(push[0].titel, /^Platz gebucht: Platz 1, .. \d{2}\.\d{2}\.\d{4}, 18:00–19:00 Uhr$/);
  assert.equal(push[0].pfad, `/tco/platz-buchen?datum=${d}`);
  assert.equal(mails.length, 1);
  assert.deepEqual([mails[0].an, mails[0].anwendung], ['anna@example.org', 'Platz buchen']);
  assert.match(mails[0].text, /^Hallo anna,/);
  assert.match(mails[0].text, /Zum Portal: https:\/\/portal\.example\.org\/tco\/platz-buchen\?datum=/);
  const k = ics(mails[0]);
  assert.match(k, /METHOD:PUBLISH/);
  assert.ok(k.includes(`UID:platz-${bid}-${d}@tco-portal`));
  assert.ok(k.includes(`DTSTART:${zeitpunkt(d, 18 * 60).toISOString().replace(/[-:]/g, '').replace('.000', '')}`));
  assert.ok(k.includes('LOCATION:TC Test – Platz 1\\, Am Sportplatz 1\\, 66649 Oberthal'));

  // eigene Stornierung: ausgeschaltet – nichts
  await leeren();
  assert.equal((await anna('DELETE', `${P}/buchungen/${bid}`)).status, 200);
  await ruhe();
  assert.deepEqual([push.length, mails.length], [0, 0]);

  // „Push, ohne Push-Gerät E-Mail“: Anna hat ein Gerät – nur Push; abgewählt – gar nichts (keine Ersatz-Mail)
  await einstellen({ bestaetigung: 'push_mail' });
  r = await anna('POST', `${P}/buchungen`, { platz_id: platzId, datum: d, von: '19:00', bis: '20:00' });
  await warten(() => push.length > 0);
  await ruhe();
  assert.deepEqual([push.length, mails.length], [1, 0]);
  assert.equal((await anna('PUT', '/api/push/arten', { aus: ['tco:PLATZ_BUCHUNG'] })).status, 200);
  await leeren();
  r = await anna('POST', `${P}/buchungen`, { platz_id: platzId, datum: d, von: '20:00', bis: '21:00' });
  assert.equal(r.status, 200);
  await ruhe();
  assert.deepEqual([push.length, mails.length], [0, 0]);
  assert.equal((await anna('PUT', '/api/push/arten', { aus: [] })).status, 200);

  // Storno mit Mail: Kalendereintrag wird abgesagt
  await einstellen({ aenderung: 'mail' });
  await leeren();
  assert.equal((await anna('DELETE', `${P}/buchungen/${r.body.bid}`)).status, 200);
  await warten(() => mails.length > 0);
  assert.match(mails[0].betreff, /^Platz storniert:/);
  assert.match(ics(mails[0]), /METHOD:CANCEL[\s\S]*STATUS:CANCELLED/);
});

test('Absage durch den Verein: Grund, nur kommende Termine, Ausschalten', async () => {
  await einstellen({ bestaetigung: 'aus', absage: 'beide' });
  const d = tag(4);
  let r = await anna('POST', `${P}/buchungen`, { platz_id: platz2Id, datum: d, von: '10:00', bis: '11:00' });
  const bid = r.body.bid as string;
  await leeren();
  r = await admin('POST', `${A}/storno`, { bid, datum: d, grund: 'Platz wird abgezogen' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await warten(() => push.length > 0 && mails.length > 0);
  assert.equal(push[0].art, 'tco:PLATZ_ABSAGE');
  assert.match(push[0].titel, /^Platzbuchung abgesagt: Platz 2/);
  assert.match(mails[0].text, /Grund: Platz wird abgezogen/);
  assert.match(mails[0].text, /nicht berechnet/);

  // vergangener Termin (Korrektur): keine Nachricht
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz, benutzer_id, quelle)
            values ('9888000001', ${tag(-2)}, '10:00', '11:00', 'ANNA SPIELERIN', '1', 'Platz 2', ${await userId('anna')}, 'PORTAL')`;
  await leeren();
  assert.equal((await admin('POST', `${A}/storno`, { bid: '9888000001', datum: tag(-2) })).status, 200);
  await ruhe();
  assert.deepEqual([push.length, mails.length], [0, 0]);
  // ohne Portalbenutzer: über den Namen des Mitglieds (z. B. Abo der Platzverwaltung, EP3)
  assert.deepEqual(await B.empfaengerVon(sql as never, { benutzer_id: null, kunde: 'ANNA  SPIELERIN' }), { benutzerId: await userId('anna'), email: 'anna@example.org', name: 'anna' });
});

test('Plätze sperren (Regen): Vorschau, Storno, Sperrzeit, Nachricht, Rechte', async () => {
  await einstellen({ bestaetigung: 'aus', absage: 'push' });
  const d = tag(5);
  let r = await anna('POST', `${P}/buchungen`, { platz_id: platzId, datum: d, von: '15:00', bis: '16:00' });
  const bid = r.body.bid as string;
  const e = { plaetze: [platzId, platz2Id], datum_von: d, datum_bis: tag(6), von: '14:00', bis: '22:00', grund: 'Regen' };
  r = await admin('POST', `${A}/sperre/vorschau`, e);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.betroffen.map((b: { bid: string; von: string }) => [b.bid, b.von]), [[bid, '15:00']]);
  assert.equal((await admin('POST', `${A}/sperre`, { ...e, grund: ' ' })).status, 400);
  assert.equal((await admin('POST', `${A}/sperre`, { ...e, datum_von: tag(-1) })).status, 400);
  assert.equal((await anna('POST', `${P}/verwalten/sperre`, e)).status, 403, 'Mitglied darf nicht sperren');
  await leeren();
  r = await admin('POST', `${A}/sperre`, e);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /2 Plätze vom .* gesperrt, 1 Buchung\(en\) storniert/);
  const [b] = await sql`select status, storno_grund from tco.bookings where bid = ${bid}`;
  assert.deepEqual([b.status, b.storno_grund], ['2', 'Platzsperre: Regen']);
  await warten(() => push.length > 0);
  assert.equal(push[0].art, 'tco:PLATZ_ABSAGE');
  assert.equal(mails.length, 0, 'nur Push eingestellt');
  // die Sperrzeit gilt: Buchen geht nicht mehr
  r = await anna('POST', `${P}/buchungen`, { platz_id: platz2Id, datum: tag(6), von: '18:00', bis: '19:00' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Gesperrt: Regen/);
});

test('Erinnerung: im Fenster einmal, nicht bei kurzfristiger Buchung, Abo nur wenn eingestellt', async () => {
  await einstellen({ erinnerung: 'beide', erinnerung_stunden: 2, erinnerung_abo: false });
  const d = tag(7);
  const u = await userId('anna');
  const start = zeitpunkt(d, 10 * 60);
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz, benutzer_id, quelle, erstellt_um) values
    ('9888000010', ${d}, '10:00', '11:00', 'ANNA SPIELERIN', '1', 'Platz 1', ${u}, 'PORTAL', ${new Date(start.getTime() - 3 * 86_400_000)}),
    ('9888000011', ${d}, '11:00', '12:00', 'ANNA SPIELERIN', '1', 'Platz 2', ${u}, 'PORTAL', ${new Date(start.getTime() - 30 * 60_000)}),
    ('9888000012', ${d}, '10:30', '11:30', 'ANNA SPIELERIN', '3', 'Platz 2', ${u}, 'PORTAL', ${new Date(start.getTime() - 9 * 86_400_000)})`;
  await leeren();
  // 3 Stunden vorher: noch nichts
  let r = await B.erinnerungLauf(sql as never, new Date(start.getTime() - 3 * 3_600_000));
  assert.equal(r.erinnert, 0);
  // 90 Minuten vorher: 10-Uhr-Termin (rechtzeitig gebucht); 11-Uhr-Termin kurzfristig gebucht; Abo ausgeschaltet
  r = await B.erinnerungLauf(sql as never, new Date(start.getTime() - 90 * 60_000));
  assert.deepEqual(r, { erinnert: 1, geprueft: 1 });
  await warten(() => push.length > 0 && mails.length > 0);
  assert.equal(push[0].art, 'tco:PLATZ_ERINNERUNG');
  assert.match(mails[0].betreff, /^Erinnerung: Platz 1, .*10:00–11:00 Uhr$/);
  // zweiter Lauf: nicht doppelt
  r = await B.erinnerungLauf(sql as never, new Date(start.getTime() - 60 * 60_000));
  assert.equal(r.erinnert, 0);
  // Abo eingeschaltet: der Abo-Termin kommt dazu
  await einstellen({ erinnerung: 'push', erinnerung_abo: true });
  r = await B.erinnerungLauf(sql as never, new Date(start.getTime() - 30 * 60_000));
  assert.equal(r.erinnert, 1);
  // ausgeschaltet: der Job tut nichts
  await einstellen({ erinnerung: 'aus' });
  assert.deepEqual(await B.erinnerungLauf(sql as never), { erinnert: 0, geprueft: 0 });
});

test('In Kalender übernehmen: alle kommenden eigenen Termine, fremde nicht', async () => {
  const r = await anna('GET', `${P}/kalender.ics`);
  assert.equal(r.status, 200);
  assert.match(r.typ, /text\/calendar/);
  assert.match(r.body, /X-WR-CALNAME:TC Test: Meine Platzbuchungen/);
  assert.ok(r.body.includes('UID:platz-9888000010-'), 'eigener Termin');
  assert.ok(!r.body.includes('9888000001'), 'vergangen/storniert nicht');
  const b = await bert('GET', `${P}/kalender.ics`);
  assert.equal(b.status, 403, 'ohne Mitgliedszuordnung keine Buchungen');
});

test('Warteliste ohne Einzelangebot (Frist 0): eintragen, Storno meldet sofort allen, einmal, Grenzen, ausschaltbar', async () => {
  await einstellen({ bestaetigung: 'aus', aenderung: 'aus', frei: 'mail', warteliste_frist: 0 });
  const CARL = '0000000502';
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, email) values (${CARL}, 'Carl', 'Wartend', '2020-01-01', 'carl@example.org')`;
  assert.equal((await admin('POST', '/api/admin/users', { username: 'carl', displayName: 'carl', password: 'start-passwort', roles: ['SPIELER'] })).status, 200);
  assert.equal((await admin('PUT', `${A}/benutzer`, { benutzer_id: await userId('carl'), adrnr: CARL })).status, 200);
  const carl = await anmelden('carl');
  const d = tag(8);
  let r = await anna('POST', `${P}/buchungen`, { platz_id: platzId, datum: d, von: '18:00', bis: '19:00' });
  const bid = r.body.bid as string;
  assert.equal((await carl('GET', `${P}/tag?datum=${d}`)).body.vormerken, true);
  // für eine freie Zeit gibt es keine Warteliste
  r = await carl('POST', `${P}/vormerkungen`, { platz_id: platzId, datum: d, von: '12:00', bis: '13:00' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /frei/);
  r = await carl('POST', `${P}/vormerkungen`, { platz_id: platzId, datum: d, von: '18:00', bis: '19:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /^Auf der Warteliste \(Position 1\): Platz 1/);
  assert.equal((await carl('POST', `${P}/vormerkungen`, { platz_id: platzId, datum: d, von: '18:00', bis: '19:00' })).body.text, 'Du stehst schon auf der Warteliste.');
  assert.equal((await carl('GET', `${P}/vormerkungen`)).body.liste.length, 1);
  assert.equal((await anna('GET', `${P}/vormerkungen`)).body.liste.length, 0, 'nur eigene');
  // solange belegt: nichts
  assert.deepEqual(await F.freiPruefen(sql as never) as unknown, { angeboten: 0, gemeldet: 0, offen: 1 });
  // Anna storniert → Carl bekommt sofort eine E-Mail
  await leeren();
  assert.equal((await anna('DELETE', `${P}/buchungen/${bid}`)).status, 200);
  await warten(() => mails.some((m) => m.an === 'carl@example.org'));
  const m = mails.find((x) => x.an === 'carl@example.org')!;
  assert.match(m.betreff, /^Platz frei: Platz 1, .* 18:00–19:00 Uhr$/);
  assert.match(m.text, /Wer zuerst bucht/);
  // einmal: gemeldet ist erledigt
  assert.deepEqual(await F.freiPruefen(sql as never) as unknown, { angeboten: 0, gemeldet: 0, offen: 0 });
  assert.equal((await carl('GET', `${P}/vormerkungen`)).body.liste.length, 0);

  // „jeder Platz“: Platz 1 bleibt belegt, Platz 2 wird frei
  r = await anna('POST', `${P}/buchungen`, { platz_id: platzId, datum: d, von: '20:00', bis: '21:00' });
  const b2 = await anna('POST', `${P}/buchungen`, { platz_id: platz2Id, datum: d, von: '20:00', bis: '21:00' });
  r = await carl('POST', `${P}/vormerkungen`, { platz_id: platzId, datum: d, von: '20:00', bis: '21:00', jeder_platz: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await leeren();
  assert.equal((await anna('DELETE', `${P}/buchungen/${b2.body.bid}`)).status, 200);
  await warten(() => mails.length > 0);
  assert.match(mails[0].betreff, /^Platz frei: Platz 2/);

  // höchstens 5 offene Vormerkungen; Löschen nur eigene
  r = await anna('POST', `${P}/buchungen`, { platz_id: platzId, datum: tag(9), von: '08:00', bis: '09:00' });
  await ruhe();
  for (let h = 0; h < F.MAX_VORMERKUNGEN; h++) {
    await sql`insert into tco.platz_vormerkung (benutzer_id, platz_id, datum, von, bis) values (${await userId('carl')}, ${platzId}, ${tag(9)}, ${`${10 + h}:00`}, ${`${11 + h}:00`})`;
  }
  r = await carl('POST', `${P}/vormerkungen`, { platz_id: platzId, datum: tag(9), von: '08:00', bis: '09:00' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /höchstens auf 5/);
  const id = (await carl('GET', `${P}/vormerkungen`)).body.liste[0].id;
  assert.equal((await anna('DELETE', `${P}/vormerkungen/${id}`)).status, 404);
  assert.equal((await carl('DELETE', `${P}/vormerkungen/${id}`)).status, 200);

  // ausgeschaltet: kein Vormerken, Kalender bietet es nicht an
  await einstellen({ frei: 'aus' });
  assert.equal((await carl('GET', `${P}/tag?datum=${d}`)).body.vormerken, false);
  r = await carl('POST', `${P}/vormerkungen`, { platz_id: platzId, datum: tag(9), von: '08:00', bis: '09:00' });
  assert.equal(r.status, 400);
});

test('Freie Zeit suchen: Raster, Belegung, Dauer, Wochentage, Grenzen', async () => {
  const d = tag(10);
  const wt = String(((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1);
  await anna('POST', `${P}/buchungen`, { platz_id: platzId, datum: d, von: '18:00', bis: '19:00' });
  let r = await anna('POST', `${P}/suche`, { ab: d, tage: 1, wochentage: wt, zeit_von: '17:00', zeit_bis: '20:00', dauer: 60, art: 'FREI' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const z = (r.body.treffer as { platz: string; von: string; bis: string }[]).map((t) => `${t.platz} ${t.von}`);
  assert.deepEqual(z, ['Platz 1 17:00', 'Platz 2 17:00', 'Platz 2 18:00', 'Platz 1 19:00', 'Platz 2 19:00']);
  // Dauer über der Höchstdauer der Plätze: nichts
  r = await anna('POST', `${P}/suche`, { ab: d, tage: 1, wochentage: wt, zeit_von: '08:00', zeit_bis: '22:00', dauer: 180, art: 'ALLE' });
  assert.deepEqual(r.body.treffer, []);
  // anderer Wochentag: nichts an diesem Tag
  r = await anna('POST', `${P}/suche`, { ab: d, tage: 1, wochentage: wt === '1' ? '2' : '1', zeit_von: '17:00', zeit_bis: '20:00', dauer: 60 });
  assert.deepEqual(r.body.treffer, []);
  // Vorlauf: über 14 Tage hinaus wird nichts angeboten
  r = await anna('POST', `${P}/suche`, { ab: tag(20), tage: 3, zeit_von: '17:00', zeit_bis: '20:00', dauer: 60 });
  assert.deepEqual(r.body.treffer, []);
  r = await anna('POST', `${P}/suche`, { ab: d, tage: 1, zeit_von: '20:00', zeit_bis: '19:00', dauer: 60 });
  assert.equal(r.status, 400);
  assert.equal((await bert('POST', `${P}/suche`, { ab: d, tage: 1, zeit_von: '17:00', zeit_bis: '20:00', dauer: 60 })).status, 403);
});
