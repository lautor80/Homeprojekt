/**
 * Platzbuchung (Freiplätze und Halle): Platzpflege mit Regeln, eigene Buchungen mit Preisen,
 * Isolation (fremde Buchungen nur „belegt“), Fristen, Abos nur über die Platzverwaltung.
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
const P = '/api/m/tco/platz';
const A = `${P}/admin`;
const ANNA = '0000000401';
const BERT = '0000000402';

/** heute in Oberthal + n Tage */
function tag(n: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const d = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + n, 12));
  return d.toISOString().slice(0, 10);
}

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
/** erneut anmelden (das Kennwort ist nach anmelden() schon geändert) – frische Sitzung mit den aktuellen Rechten */
async function anmelden2(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'neues-passwort' })).status, 200);
  return c;
}
const userId = async (name: string) => (await sql`select id::text as id from core.users where username = ${name}`)[0].id as string;

const HALLE = {
  name: 'Halle', art: 'HALLE', aliase: 'Tennishalle', sort: 1, gueltig_von: '2026-01-01', gueltig_bis: '9999-12-31', wochentage: '1234567',
  zeit_von: '08:00', zeit_bis: '22:00', raster: 60, dauer_min: 60, dauer_max: 120, vorlauf_min: 1, vorlauf_max: 14, storno_frist: 24,
  max_offen: 0, abrechnen: true, aktiv: true, hinweis: 'Hallenschuhe!',
};
const PLATZ1 = { ...HALLE, name: 'Platz 1', art: 'FREI', aliase: '', sort: 2, raster: 30, dauer_min: 60, dauer_max: 90, storno_frist: 2, abrechnen: false, hinweis: null };
let halleId = 0;
let platz1Id = 0;
let anna: ReturnType<typeof client>;
let bert: ReturnType<typeof client>;
let ohne: ReturnType<typeof client>;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${ANNA}, 'Anna', 'Spielerin', '2020-01-01'), (${BERT}, 'Bert', 'Spieler', '2020-01-01')`;
  // Hallenpreise: Einzel 20 €/Std. (Winter und Sommer), Abo 18 €/Std., täglich 07–23 Uhr
  for (const [key, preis] of [['001', 18], ['005', 20], ['010', 20]] as const) {
    await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ) values (${key}, '2020-01-01', '9999-12-31', ${`Test ${key}`}, ${preis}, '2')`;
    for (const t of ['MONTAG', 'DIENSTAG', 'MITTWOCH', 'DONNERSTAG', 'FREITAG', 'SAMSTAG', 'SONNTAG']) {
      await sql`insert into tco.prmatrix (prod_key, valid_from, valid_to, tag, zeit_von, zeit_bis) values (${key}, '2020-01-01', '9999-12-31', ${t}, '07:00', '23:00')`;
    }
  }
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'SPIELER', name: 'Spieler', permissions: ['tco.platzbuchung:edit'] })).status, 200);
  for (const u of ['anna', 'bert', 'ohne']) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['SPIELER'] })).status, 200);
  }
  anna = await anmelden('anna');
  bert = await anmelden('bert');
  ohne = await anmelden('ohne');
});
after(async () => {
  await app?.close();
  await sql.end();
});

test('Platzverwaltung: Plätze mit Regeln anlegen, Prüfungen, Benutzer zuordnen', async () => {
  let r = await admin('POST', `${A}/plaetze`, { ...HALLE, dauer_min: 45 });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Vielfaches des Zeitrasters/);
  r = await admin('POST', `${A}/plaetze`, { ...HALLE, zeit_von: '22:00', zeit_bis: '08:00' });
  assert.equal(r.status, 400);
  r = await admin('POST', `${A}/plaetze`, HALLE);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  halleId = r.body.id;
  r = await admin('POST', `${A}/plaetze`, PLATZ1);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  platz1Id = r.body.id;
  r = await admin('POST', `${A}/plaetze`, { ...PLATZ1, name: 'halle' });
  assert.equal(r.status, 400, 'Bezeichnung eindeutig');

  // Benutzer ↔ Mitglied
  assert.equal((await admin('PUT', `${A}/benutzer`, { benutzer_id: await userId('anna'), adrnr: ANNA })).status, 200);
  assert.equal((await admin('PUT', `${A}/benutzer`, { benutzer_id: await userId('bert'), adrnr: BERT })).status, 200);
  r = await admin('GET', `${A}/benutzer`);
  assert.equal(r.body.benutzer.find((b: { username: string }) => b.username === 'anna').adrnr, ANNA);

  // Ein Mitglied kann mehreren Benutzern zugeordnet sein; ein Benutzer gehört zu höchstens einem Mitglied
  const benutzerVon = async (adrnr: string) => (await sql`select u.username from tco.mitglied_benutzer mb join core.users u on u.id = mb.benutzer_id
                                                          where mb.adrnr = ${adrnr} order by u.username`).map((x) => x.username as string);
  r = await admin('PUT', `${A}/benutzer`, { benutzer_id: await userId('ohne'), adrnr: ANNA });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await benutzerVon(ANNA), ['anna', 'ohne']);
  r = await admin('PUT', `${A}/benutzer`, { benutzer_id: await userId('ohne'), adrnr: BERT });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([await benutzerVon(ANNA), await benutzerVon(BERT)], [['anna'], ['bert', 'ohne']], 'neue Zuordnung ersetzt die bisherige des Benutzers');
  r = await admin('PUT', `${A}/benutzer`, { benutzer_id: await userId('ohne'), adrnr: null });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await benutzerVon(BERT), ['bert'], 'Lösen betrifft nur diesen Benutzer');

  // Mitglied mit altem und neuem Zugang
  const INA = '0000000491';
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${INA}, 'Ina', 'Altkonto', '2020-01-01')`;
  for (const u of ['ina_alt', 'ina_neu']) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['SPIELER'] })).status, 200);
    r = await admin('PUT', `${A}/benutzer`, { benutzer_id: await userId(u), adrnr: INA });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  assert.deepEqual(await benutzerVon(INA), ['ina_alt', 'ina_neu']);
  r = await admin('PUT', `${A}/benutzer`, { benutzer_id: await userId('ina_neu'), adrnr: INA });
  assert.equal(r.status, 200, 'erneutes Zuordnen ändert nichts');
  assert.deepEqual(await benutzerVon(INA), ['ina_alt', 'ina_neu']);

  // ohne Verwaltungsrecht keine Verwaltung
  assert.equal((await bert('GET', `${A}/plaetze`)).status, 403);
  assert.equal((await bert('GET', `${A}/tag?datum=${tag(1)}`)).status, 403);
});

test('ohne Mitgliedszuordnung keine Buchung', async () => {
  const r = await ohne('GET', `${P}/tag?datum=${tag(1)}`);
  assert.equal(r.status, 403);
  assert.match(r.body.message, /keinem Mitglied zugeordnet/);
});

let annaBid = '';
test('Einzelbuchung mit Preis; fremde Buchungen nur als „belegt“', async () => {
  const d = tag(3);
  let r = await anna('POST', `${P}/pruefen`, { platz_id: halleId, datum: d, von: '10:00', bis: '11:00' });
  assert.equal(r.status, 200);
  assert.equal(r.body.fehler, null);
  assert.equal(r.body.preis.betrag, 20);

  r = await anna('POST', `${P}/buchungen`, { platz_id: halleId, datum: d, von: '10:00', bis: '11:00', text: 'Training mit Bert' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  annaBid = r.body.bid;
  assert.match(annaBid, /^9\d{9}$/);
  const [b] = await sql`select kunde, status, preis::float8 as preis, coalesce(assigned, '') as assigned, quelle, platz from tco.bookings where bid = ${annaBid}`;
  assert.deepEqual(b, { kunde: 'ANNA SPIELERIN', status: '1', preis: 20, assigned: '', quelle: 'PORTAL', platz: 'Halle' });

  // Überschneidung
  r = await bert('POST', `${P}/buchungen`, { platz_id: halleId, datum: d, von: '10:00', bis: '12:00' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /bereits belegt/);

  // Berts Kalender: nur Zeitraum, keine Details
  r = await bert('GET', `${P}/tag?datum=${d}`);
  const halle = r.body.plaetze.find((p: { id: number }) => p.id === halleId);
  assert.deepEqual(halle.belegt, [{ von: '10:00', bis: '11:00', eigen: false }]);
  assert.ok(!JSON.stringify(r.body).includes('Training mit Bert'));
  assert.ok(!JSON.stringify(r.body).includes('ANNA'));
  // Annas Kalender: eigene Buchung mit Preis
  r = await anna('GET', `${P}/tag?datum=${d}`);
  const eigen = r.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt[0];
  assert.equal(eigen.eigen, true);
  assert.equal(eigen.bid, annaBid);
  assert.equal(eigen.betrag, 20);
  assert.equal(eigen.aenderbar, true);

  // fremde Buchung weder änderbar noch stornierbar
  assert.equal((await bert('PUT', `${P}/buchungen/${annaBid}`, { platz_id: halleId, datum: d, von: '12:00', bis: '13:00' })).status, 404);
  assert.equal((await bert('DELETE', `${P}/buchungen/${annaBid}`)).status, 404);
  // Admin sieht den Namen
  r = await admin('GET', `${A}/tag?datum=${d}`);
  assert.equal(r.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt[0].kunde, 'ANNA SPIELERIN');
});

test('Regeln: Dauer, Raster, Vorlauf, Öffnungszeit', async () => {
  const d = tag(3);
  const fall = async (body: object, muster: RegExp) => {
    const r = await anna('POST', `${P}/buchungen`, { platz_id: halleId, datum: d, ...body });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.match(r.body.message, muster);
  };
  await fall({ von: '14:00', bis: '17:00' }, /Höchstdauer/);
  await fall({ von: '14:30', bis: '15:30' }, /Raster/);
  await fall({ von: '21:00', bis: '23:00' }, /von 08:00 bis 22:00/);
  await fall({ datum: tag(20), von: '10:00', bis: '11:00' }, /höchstens 14 Tage/);
  await fall({ datum: tag(-1), von: '10:00', bis: '11:00' }, /Vergangenheit/);
});

test('Ändern, Freiplatz kostenfrei, Stornofrist', async () => {
  const d = tag(3);
  let r = await anna('PUT', `${P}/buchungen/${annaBid}`, { platz_id: halleId, datum: d, von: '12:00', bis: '14:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await anna('GET', `${P}/meine`);
  assert.equal(r.body.einzel.length, 1);
  assert.equal(r.body.einzel[0].von, '12:00');
  assert.equal(r.body.einzel[0].preis.betrag, 40);
  assert.equal(r.body.einzel[0].aenderbar, true);

  // Freiplatz: kostenfrei, ohne Rechnung (ASSIGNED = X)
  r = await bert('POST', `${P}/buchungen`, { platz_id: platz1Id, datum: d, von: '10:00', bis: '11:30' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [b] = await sql`select coalesce(assigned, '') as assigned from tco.bookings where bid = ${r.body.bid}`;
  assert.equal(b.assigned, 'X');
  r = await bert('GET', `${P}/meine`);
  assert.equal(r.body.einzel.length, 1, 'Bert sieht nur die eigene Buchung');
  assert.equal(r.body.einzel[0].preis.kostenfrei, true);

  // Stornofrist verlängern → Annas Buchung nicht mehr änderbar
  assert.equal((await admin('PUT', `${A}/plaetze/${halleId}`, { ...HALLE, storno_frist: 24 * 14 })).status, 200);
  r = await anna('DELETE', `${P}/buchungen/${annaBid}`);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nur bis 336 Stunde/);
  assert.equal((await admin('PUT', `${A}/plaetze/${halleId}`, HALLE)).status, 200);
  r = await anna('DELETE', `${P}/buchungen/${annaBid}`);
  assert.equal(r.status, 200);
  const [s] = await sql`select status from tco.bookings where bid = ${annaBid}`;
  assert.equal(s.status, '2');
});

test('Abos nur über die Platzverwaltung', async () => {
  const ab = tag(7);
  const body = { platz_id: halleId, adrnr: ANNA, ab, bis_datum: tag(35), von: '18:00', bis: '19:00', text: 'Medenspiel-Training' };
  let r = await admin('POST', `${A}/abos/vorschau`, body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.termine.length, 5);
  assert.equal(r.body.preis.betrag, 18);

  // Mitglieder können keine Abos anlegen
  assert.equal((await anna('POST', `${A}/abos`, body)).status, 403);

  r = await admin('POST', `${A}/abos`, body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const aboBid = r.body.bid;
  const [n] = await sql`select count(*)::int as n from tco.bookings where bid = ${aboBid} and status = '3'`;
  assert.equal(n.n, 5);

  // zweites Abo zur gleichen Zeit: Konflikte
  r = await admin('POST', `${A}/abos`, { ...body, adrnr: BERT });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nicht frei/);

  // Anna sieht ihr Abo mit Preis, kann es aber nicht stornieren
  r = await anna('GET', `${P}/meine`);
  assert.equal(r.body.abos.length, 1);
  assert.equal(r.body.abos[0].termine, 5);
  assert.equal(r.body.abos[0].preis.betrag, 18);
  r = await anna('DELETE', `${P}/buchungen/${aboBid}`);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Abos werden über die Platzverwaltung/);
  // Bert sieht den Abo-Termin nur als belegt
  r = await bert('GET', `${P}/tag?datum=${ab}`);
  assert.deepEqual(r.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt, [{ von: '18:00', bis: '19:00', eigen: false }]);
  assert.equal((await bert('GET', `${P}/meine`)).body.abos.length, 0);

  // Abo beenden
  r = await admin('POST', `${A}/abos/${aboBid}/beenden`, { ab: tag(21) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /3 Termin/);
  r = await admin('GET', `${A}/abos`);
  assert.equal(r.body.find((a: { bid: string }) => a.bid === aboBid).termine, 2);
  assert.equal(r.body.find((a: { bid: string }) => a.bid === aboBid).quelle, 'Portal');

  // aus EP3 übernommene Abos stehen ebenfalls in der Liste und lassen sich beenden (bleibt beim EP3-Import storniert)
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, description, preis, erstellt, assigned, platz, quelle) values
    ('8880000071', ${tag(-7)}, '07:00', '08:00', 'EVA EP3', '3', 'Abo', 15, '2025-09-01', 'Y', 'Halle', null),
    ('8880000071', ${tag(7)}, '07:00', '08:00', 'EVA EP3', '3', 'Abo', 15, '2025-09-01', '', 'Halle', null),
    ('8880000071', ${tag(14)}, '07:00', '08:00', 'EVA EP3', '3', 'Abo', 15, '2025-09-01', '', 'Halle', null),
    ('8880000072', '2020-01-07', '07:00', '08:00', 'ALT EP3', '3', 'Abo', 15, '2019-09-01', 'Y', 'Halle', null)`;
  r = await admin('GET', `${A}/abos`);
  const eva = r.body.find((a: { bid: string }) => a.bid === '8880000071');
  assert.deepEqual([eva?.quelle, eva?.termine, eva?.kommend, eva?.kunde], ['EP3', 3, 2, 'EVA EP3']);
  assert.equal(r.body.some((a: { bid: string }) => a.bid === '8880000072'), false, 'längst beendete Abos nicht');
  assert.ok(r.body.findIndex((a: { kommend: number }) => !a.kommend) === -1 || r.body.findIndex((a: { kommend: number }) => !a.kommend) > r.body.findIndex((a: { bid: string }) => a.bid === '8880000071'), 'laufende zuerst');
  r = await admin('POST', `${A}/abos/8880000071/beenden`, { ab: tag(10) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /1 Termin/);
  assert.deepEqual((await sql`select status, storno_portal is not null as portal from tco.bookings where bid = '8880000071' and datum = ${tag(14)}`)[0], { status: '2', portal: true });
  // EP3-Abo als ganze Serie abgerechnet (alle Termine gekennzeichnet): Beenden nur mit Kommentar, dann auch die abgerechneten
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, description, preis, erstellt, assigned, platz) values
    ('8880000073', ${tag(-7)}, '09:00', '10:00', 'SONNTAG EP3', '3', 'Abo', 15, '2025-09-01', 'Y', 'Halle'),
    ('8880000073', ${tag(7)}, '09:00', '10:00', 'SONNTAG EP3', '3', 'Abo', 15, '2025-09-01', 'Y', 'Halle'),
    ('8880000073', ${tag(14)}, '09:00', '10:00', 'SONNTAG EP3', '3', 'Abo', 15, '2025-09-01', 'Y', 'Halle')`;
  r = await admin('POST', `${A}/abos/8880000073/beenden`, { ab: tag(1) });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /2 Termin\(e\) ab .* sind bereits abgerechnet – zum Beenden bitte einen Kommentar angeben/);
  assert.equal((await admin('POST', `${A}/abos/8880000073/beenden`, { ab: tag(1), grund: '  ' })).status, 400, 'leerer Kommentar zählt nicht');
  r = await admin('POST', `${A}/abos/8880000073/beenden`, { ab: tag(1), grund: 'Abo entfällt' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /2 Termin\(e\) .* storniert\. 2 davon waren bereits abgerechnet/);
  assert.deepEqual((await sql`select status, storno_grund from tco.bookings where bid = '8880000073' order by datum`).map((x) => [x.status, x.storno_grund]),
    [['3', null], ['2', 'Abo entfällt'], ['2', 'Abo entfällt']]);
  assert.equal((await admin('POST', `${A}/abos/8880000073/beenden`, { ab: tag(1), grund: 'nochmal' })).status, 400, 'keine Termine mehr');
  await sql`delete from tco.bookings where bid in ('8880000071', '8880000072', '8880000073')`;
});

test('#83: Abo mit Einzelabrechnung – Nutzer storniert einzelne Termine selbst, das Abo bleibt', async () => {
  const body = { platz_id: halleId, adrnr: ANNA, ab: tag(8), bis_datum: tag(36), von: '20:00', bis: '21:00', text: null };
  let r = await admin('POST', `${A}/abos`, body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bid = r.body.bid as string;
  const [t1, t2] = (await sql`select datum::text as d from tco.bookings where bid = ${bid} order by datum`).map((x) => x.d as string);

  // Abo wird mit dem Abo abgerechnet: kein Einzelstorno
  r = await anna('DELETE', `${P}/buchungen/${bid}/termine/${t1}`);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /mit dem Abo abgerechnet/);

  // als Einzelbuchungen abrechnen (Rechnungen verwalten)
  await sql`insert into tco.bookings_ch (bid, status_abw) values (${bid}, '1')`;
  r = await anna('GET', `${P}/meine`);
  let abo = r.body.abos.find((a: { bid: string }) => a.bid === bid);
  assert.equal(abo.einzelabrechnung, true);
  assert.equal(abo.kommende_termine.length, 5);
  assert.ok(abo.kommende_termine.every((t: { stornierbar: boolean }) => t.stornierbar));
  assert.equal(abo.preis.betrag, 20, 'Einzelpreis je Termin');

  // fremde Nutzer: nicht gefunden
  assert.equal((await bert('DELETE', `${P}/buchungen/${bid}/termine/${t1}`)).status, 404);

  r = await anna('DELETE', `${P}/buchungen/${bid}/termine/${t1}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Abo bleibt bestehen/);
  const st = await sql`select datum::text as d, status, storno_portal is not null as portal from tco.bookings where bid = ${bid} order by datum`;
  assert.deepEqual(st.map((x) => x.status), ['2', '3', '3', '3', '3']);
  assert.equal(st[0].portal, true);
  assert.equal((await anna('DELETE', `${P}/buchungen/${bid}/termine/${t1}`)).body.message, 'Der Termin ist bereits storniert.');

  // das Abo bleibt mit 4 Terminen, der stornierte Termin steht beim Abo (nicht bei den Einzelbuchungen)
  r = await anna('GET', `${P}/meine`);
  abo = r.body.abos.find((a: { bid: string }) => a.bid === bid);
  assert.equal(abo.termine, 4);
  assert.equal(abo.storniert, 1);
  assert.equal(abo.naechster, t2);
  assert.equal(abo.kommende_termine.find((t: { datum: string }) => t.datum === t1).storniert, true);
  assert.ok(!r.body.einzel.some((e: { bid: string }) => e.bid === bid));
  // der Platz ist an dem Tag wieder frei
  r = await bert('GET', `${P}/tag?datum=${t1}`);
  assert.ok(!r.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt.some((b: { von: string }) => b.von === '20:00'));
  await admin('POST', `${A}/abos/${bid}/beenden`, { ab: tag(0) });
});

test('Platzverwaltung → Abos → Termine: einzelnen Termin der Serie stornieren, das Abo läuft weiter', async () => {
  // aus EP3 übernommenes Abo mit Einzelabrechnung: ein vergangener und drei kommende Termine (weit voraus, eigene Uhrzeit)
  const BID = '0000004790';
  const [alt, k1, k2, k3] = [tag(-9), tag(61), tag(68), tag(75)];
  for (const d of [alt, k1, k2, k3]) {
    await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz) values (${BID}, ${d}, '21:00', '22:00', 'RITA TERMIN', '3', 'Tennishalle')`;
  }
  await sql`insert into tco.bookings_ch (bid, status_abw) values (${BID}, '1')`;
  const T = `${A}/abos/${BID}/termine`;

  // eigenes Recht: Mitglieder nicht, die Platzverwaltung allein auch nicht
  assert.equal((await anna('GET', T)).status, 403);
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'PLATZ_OHNE_T', name: 'Platzverwaltung ohne Abo-Termine', permissions: ['tco.platz:admin'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'platz790', displayName: 'Platz 790', password: 'start-passwort', roles: ['PLATZ_OHNE_T'] })).status, 200);
  const nurPlatz = await anmelden('platz790');
  assert.equal((await nurPlatz('GET', `${A}/abos`)).status, 200);
  assert.equal((await nurPlatz('GET', T)).status, 403);
  assert.equal((await nurPlatz('POST', `${T}/storno`, { datum: k1 })).status, 403);

  let r = await admin('GET', T);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.kunde, r.body.einzelabrechnung, r.body.quelle], ['RITA TERMIN', true, 'EP3']);
  assert.deepEqual(r.body.termine.map((t: { datum: string; vergangen: boolean; storniert: boolean; von: string }) => [t.datum, t.vergangen, t.storniert, t.von]),
    [[alt, true, false, '21:00'], [k1, false, false, '21:00'], [k2, false, false, '21:00'], [k3, false, false, '21:00']]);
  assert.equal((await admin('GET', `${A}/abos/0000009999/termine`)).status, 404);

  // einen Termin mitten in der Serie stornieren: nur dieser, das Abo bleibt
  r = await admin('POST', `${T}/storno`, { datum: k2, grund: 'Absage wegen Krankheit' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /storniert/);
  assert.match(r.body.text, /Das Abo läuft weiter \(2 kommende Termin\(e\)\)/);
  assert.deepEqual((await sql`select datum::text as d, status, storno_grund from tco.bookings where bid = ${BID} order by datum`).map((x) => [x.d, x.status, x.storno_grund]),
    [[alt, '3', null], [k1, '3', null], [k2, '2', 'Absage wegen Krankheit'], [k3, '3', null]]);
  const [gesperrt] = await sql`select storno_portal is not null as j from tco.bookings where bid = ${BID} and datum = ${k2}`;
  assert.equal(gesperrt.j, true, 'bleibt auch bei einem erneuten EP3-Import storniert');
  r = await admin('GET', T);
  assert.deepEqual(r.body.termine.find((t: { datum: string }) => t.datum === k2).storniert, true);
  assert.equal(r.body.termine.find((t: { datum: string }) => t.datum === k2).storno_grund, 'Absage wegen Krankheit');
  assert.equal((await admin('GET', `${A}/abos`)).body.find((a: { bid: string }) => a.bid === BID).kommend, 2);
  // der Platz ist an dem Tag wieder frei
  const frei = (await admin('GET', `${A}/tag?datum=${k2}`)).body.plaetze.find((p: { id: number }) => p.id === halleId).belegt;
  assert.ok(!frei.some((b: { bid?: string }) => b.bid === BID));

  // nicht doppelt, nur Termine der Serie
  r = await admin('POST', `${T}/storno`, { datum: k2 });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /bereits storniert/);
  assert.equal((await admin('POST', `${T}/storno`, { datum: tag(62) })).status, 404);

  // abgerechneter Termin: nur mit Kommentar
  await sql`update tco.bookings set assigned = 'Y' where bid = ${BID} and datum = ${k3}`;
  assert.equal((await admin('GET', T)).body.termine.find((t: { datum: string }) => t.datum === k3).abgerechnet, true);
  r = await admin('POST', `${T}/storno`, { datum: k3 });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /bitte einen Kommentar angeben/);
  assert.equal((await admin('POST', `${T}/storno`, { datum: k3, grund: 'Halle gesperrt' })).status, 200);

  // die Migration gibt das Recht allen Rollen, die die Platzverwaltung haben (hier nachgestellt)
  await sql`insert into core.role_permissions (role_id, permission)
            select distinct role_id, 'tco.platz:abotermine' from core.role_permissions where permission = 'tco.platz:admin' on conflict do nothing`;
  const mitRecht = await anmelden2('platz790');
  assert.equal((await mitRecht('GET', T)).status, 200);

  await sql`delete from tco.bookings where bid = ${BID}`;
  await sql`delete from tco.bookings_ch where bid = ${BID}`;
});

test('EP3-Buchungen belegen den Platz über die Aliase', async () => {
  const d = tag(4);
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz) values ('0000004711', ${d}, '09:00', '11:00', 'CARLA EXTERN', '1', 'Tennishalle')`;
  const r = await anna('POST', `${P}/buchungen`, { platz_id: halleId, datum: d, von: '10:00', bis: '11:00' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /09:00 bis 11:00 Uhr bereits belegt/);
  const t = await anna('GET', `${P}/tag?datum=${d}`);
  assert.deepEqual(t.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt, [{ von: '09:00', bis: '11:00', eigen: false }]);
});

test('EP3-Buchungen in der Platzverwaltung ändern und stornieren – auch nachträglich; storniert zählt nicht mehr als belegt', async () => {
  const { ep3Importieren } = await import('../../modules/tco/server/halle/ep3.js');
  const { belegungsquote } = await import('../../modules/tco/server/dashboard/kpi.js');
  const d1 = tag(-3);
  const d2 = tag(-2);
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz) values
            ('0000004721', ${d1}, '09:00', '11:00', 'FRIDA EXTERN', '1', 'Tennishalle'), ('0000004722', ${d2}, '12:00', '13:00', 'GUSTAV EXTERN', '1', 'Tennishalle')`;
  const belegtAm = async (d: string) => (await admin('GET', `${A}/tag?datum=${d}`)).body.plaetze.find((p: { id: number }) => p.id === halleId).belegt
    .map((b: { von: string; bid?: string }) => `${b.von} ${b.bid ?? ''}`.trim());
  const quote = async (d: string) => (await belegungsquote(sql as never, { von: d, bis: d })).belegt;
  const vorher = await quote(d1);
  assert.ok((await belegtAm(d1)).includes('09:00 0000004721'));

  // stornieren (vergangen, aus EP3): Platz frei, zählt nicht mehr als belegt
  let r = await admin('POST', `${A}/storno`, { bid: '0000004721', datum: d1 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /bleibt auch beim nächsten EP3-Import storniert/);
  assert.ok(!(await belegtAm(d1)).includes('09:00 0000004721'), 'Stunden wieder frei');
  assert.equal(vorher - (await quote(d1)), 120, 'zwei Stunden weniger belegt');
  assert.equal((await admin('POST', `${A}/storno`, { bid: '0000004721', datum: d1 })).status, 400, 'nur einmal');

  // ändern (vergangen, aus EP3): andere Uhrzeit
  r = await admin('PUT', `${A}/buchung/0000004722`, { platz_id: halleId, datum: d2, von: '14:00', bis: '15:00', alt_datum: d2 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok((await belegtAm(d2)).includes('14:00 0000004722'));

  // ein erneuter EP3-Import setzt weder den Storno noch die Änderung zurück
  const csv = 'BID;DATUM;TIME_START;TIME_ENDE;KUNDE;TEXT;STATUS;PREIS\n'
    + `4721;${d1};09:00;11:00;Frida Extern;;single;0\n4722;${d2};12:00;13:00;Gustav Extern;;single;0\n`;
  await sql.begin((tx) => ep3Importieren(tx as never, csv));
  const [a, b] = await sql`select status, time_start::text as s from tco.bookings where bid in ('0000004721', '0000004722') order by bid`;
  assert.deepEqual([a.status, b.status, b.s.slice(0, 5)], ['2', '1', '14:00']);

  // abgerechnete Buchungen: nur mit Kommentar – der steht an der Buchung (storno_grund)
  await sql`update tco.bookings set assigned = 'Y' where bid = '0000004722'`;
  r = await admin('POST', `${A}/storno`, { bid: '0000004722', datum: d2 });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /bereits abgerechnet enthalten – zum Stornieren bitte einen Kommentar angeben/);
  assert.equal((await admin('POST', `${A}/storno`, { bid: '0000004722', datum: d2, grund: '   ' })).status, 400, 'leerer Kommentar zählt nicht');
  r = await admin('POST', `${A}/storno`, { bid: '0000004722', datum: d2, grund: 'Halle wegen Wasserschaden gesperrt' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /bereits abgerechnet – die Rechnung bitte in der App „Rechnungen verwalten“ prüfen/);
  const [g] = await sql`select status, storno_grund from tco.bookings where bid = '0000004722'`;
  assert.deepEqual([g.status, g.storno_grund], ['2', 'Halle wegen Wasserschaden gesperrt']);
  assert.ok(!(await belegtAm(d2)).includes('14:00 0000004722'), 'Stunde wieder frei');
});

test('EP3-Buchungen ohne Platzangabe belegen den einzigen Hallenplatz', async () => {
  const d = tag(5);
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status) values ('0000004712', ${d}, '15:00', '16:00', 'DORA EXTERN', '1')`;
  const t = await anna('GET', `${P}/tag?datum=${d}`);
  assert.deepEqual(t.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt, [{ von: '15:00', bis: '16:00', eigen: false }]);
  assert.deepEqual(t.body.plaetze.find((p: { id: number }) => p.id === platz1Id).belegt, []);
  const r = await anna('POST', `${P}/buchungen`, { platz_id: halleId, datum: d, von: '15:00', bis: '16:00' });
  assert.equal(r.status, 400);
});

test('Serienbuchung (Hallenwart): Verfügbarkeit, Kombinationen, Abo über mehrere Plätze', async () => {
  for (const name of ['Platz 2', 'Platz 3']) {
    assert.equal((await admin('POST', `${A}/plaetze`, { ...PLATZ1, name })).status, 200);
  }
  const p2 = (await admin('GET', `${A}/plaetze`)).body.plaetze.find((p: { name: string }) => p.name === 'Platz 2').id;
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz) values ('0000004713', ${tag(15)}, '18:00', '19:00', 'EVA EXTERN', '1', 'Platz 2')`;
  const S = `${P}/serie`;
  const anfrage = { ab: tag(8), bis_datum: tag(22), von: '18:00', bis: '20:00', rhythmus: 'WOECHENTLICH', anzahl: 2, art: 'FREI' };

  // nur Hallenwart (hier: Admin), nicht Mitglieder
  assert.equal((await anna('POST', `${S}/pruefen`, anfrage)).status, 403);
  let r = await admin('POST', `${S}/pruefen`, anfrage);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.termine.length, 3);
  const v2 = r.body.plaetze.find((p: { id: number }) => p.id === p2);
  assert.equal(v2.frei, 2);
  assert.match(v2.termine[1], /belegt 18:00–19:00/);
  assert.deepEqual(r.body.kombinationen[0].namen, ['Platz 1', 'Platz 3']);
  assert.equal(r.body.kombinationen[0].vollstaendig, true);

  // monatlich am gleichen Wochentag (2. Dienstag)
  r = await admin('POST', `${S}/pruefen`, { ...anfrage, ab: '2026-11-10', bis_datum: '2027-02-28', rhythmus: 'MONATLICH', anzahl: 1 });
  assert.deepEqual(r.body.termine.map((t: { datum: string }) => t.datum), ['2026-11-10', '2026-12-08', '2027-01-12', '2027-02-09']);
  assert.match(r.body.rhythmus, /jeden 2\. Dienstag/);

  // belegter Termin ohne „auslassen“ → Fehler
  const buchung = { ...anfrage, adrnr: ANNA, text: 'Mannschaftstraining' };
  r = await admin('POST', S, { ...buchung, plaetze: [platz1Id, p2] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nicht frei/);
  r = await admin('POST', S, { ...buchung, plaetze: [platz1Id, p2], ueberspringen: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.bids.length, 2);
  assert.match(r.body.text, /5 Buchung\(en\).*1 belegte Termin/);
  const rows = await sql`select status, coalesce(assigned, '') as assigned, kunde from tco.bookings where bid = any(${r.body.bids})`;
  assert.equal(rows.length, 5);
  assert.ok(rows.every((x) => x.status === '3' && x.assigned === 'X' && x.kunde === 'ANNA SPIELERIN'));
  // Anna sieht die Serien als eigene Abos
  const meine = await anna('GET', `${P}/meine`);
  assert.equal(meine.body.abos.filter((a: { bid: string }) => r.body.bids.includes(a.bid)).length, 2);

  // einmalig, vereinsintern über mehrere Stunden in der Halle → ohne Rechnung
  r = await admin('POST', S, { ab: tag(9), von: '10:00', bis: '13:00', rhythmus: 'EINMALIG', anzahl: 1, plaetze: [halleId], intern: 'Medenspiel Herren 40', ueberspringen: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [m] = await sql`select status, coalesce(assigned, '') as assigned, kunde from tco.bookings where bid = ${r.body.bids[0]}`;
  assert.deepEqual(m, { status: '1', assigned: 'X', kunde: 'MEDENSPIEL HERREN 40' });

  // Mannschaft / Gruppe: Serie für eine Mitgliedergruppe – Buchung der Mannschaft, ohne Rechnung, Gruppe am Termin
  const [{ id: gid }] = await sql`insert into tco.kal_gruppen (name) values ('Herren 40 Serie') returning id`;
  await sql`insert into tco.sb_mannschaften (konkurrenz, nr, gruppe_id) values ('Herren 40', 1, ${gid}) on conflict (konkurrenz, nr) do update set gruppe_id = excluded.gruppe_id`;
  const stamm = (await admin('GET', `${S}/stamm`)).body;
  const sg = stamm.gruppen.find((g: { id: number }) => g.id === Number(gid));
  assert.equal(sg.mannschaft, 'Herren 40 I');
  assert.equal(stamm.gruppen[0].mannschaft !== null, true, 'nuLiga-Mannschaften stehen vorn');
  const mann = { ab: tag(30), bis_datum: tag(44), von: '10:00', bis: '12:00', rhythmus: 'WOECHENTLICH', anzahl: 1, plaetze: [p2], ueberspringen: false };
  r = await admin('POST', S, { ...mann, gruppe_id: gid, adrnr: ANNA });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nur für ein Mitglied, eine Mannschaft/);
  r = await admin('POST', S, { ...mann, gruppe_id: gid });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /für die Mannschaft Herren 40 Serie/);
  const mr = await sql`select status, coalesce(assigned, '') as assigned, kunde, preis::float as preis, gruppe_id, benutzer_id from tco.bookings where bid = ${r.body.bids[0]}`;
  assert.equal(mr.length, 3);
  assert.ok(mr.every((x) => x.status === '3' && x.assigned === 'X' && x.kunde === 'HERREN 40 SERIE' && x.preis === 0 && x.gruppe_id === Number(gid) && x.benutzer_id === null));
  // Abos kennen die Gruppe (für „Verlängern“)
  const abo = (await admin('GET', `${A}/abos`)).body.find((a: { bid: string }) => a.bid === r.body.bids[0]);
  assert.equal(abo.gruppe_id, Number(gid));
  // inaktive Gruppe nicht buchbar
  await sql`update tco.kal_gruppen set aktiv = false where id = ${gid}`;
  r = await admin('POST', S, { ...mann, ab: tag(51), bis_datum: tag(51), gruppe_id: gid });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nicht aktiv/);
});

test('Platzverwaltung: Massenänderung und Raster direkt', async () => {
  const plaetze = (await admin('GET', `${A}/plaetze`)).body.plaetze as { id: number; name: string; art: string; storno_frist: number; raster: number; dauer_min: number }[];
  const frei = plaetze.filter((p) => p.art === 'FREI').map((p) => p.id);
  let r = await admin('PUT', `${A}/plaetze-massen`, { ids: frei, felder: { storno_frist: 6, hinweis: 'Nur mit Sandplatzschuhen' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /3 Platz\/Plätze geändert/);
  const neu = (await admin('GET', `${A}/plaetze`)).body.plaetze.filter((p: { art: string }) => p.art === 'FREI');
  assert.ok(neu.every((p: { storno_frist: number; hinweis: string }) => p.storno_frist === 6 && p.hinweis === 'Nur mit Sandplatzschuhen'));
  // Raster 60 passt nicht zur Höchstdauer 90 → nichts gespeichert
  r = await admin('PUT', `${A}/plaetze-massen`, { ids: [frei[0]], felder: { raster: 60 } });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Vielfaches des Zeitrasters/);
  r = await admin('PUT', `${A}/plaetze-massen`, { ids: [frei[0]], felder: { raster: 15 } });
  assert.equal(r.status, 200);
  // Bezeichnung lässt sich nicht per Masse ändern
  r = await admin('PUT', `${A}/plaetze-massen`, { ids: frei, felder: { name: 'X' } });
  assert.equal(r.status, 400);
  assert.equal((await bert('PUT', `${A}/plaetze-massen`, { ids: frei, felder: { aktiv: false } })).status, 403);
});

test('Sperre: ausgewählte Platzzeit ist für andere blockiert, bevor gebucht ist', async () => {
  const d = tag(4);
  const S = '/api/sperren';
  const zeit = (v: string, b: string) => ({ objekt: 'PLATZZEIT', schluessel: String(halleId), von: `${d}T${v}`, bis: `${d}T${b}`, bezeichnung: 'Halle' });
  let r = await anna('POST', S, zeit('15:00', '16:00'));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const annaSperre = r.body.id as number;
  // erneut (z. B. Dialog neu gerendert): gleiche Sperre, nur verlängert
  assert.equal((await anna('POST', S, zeit('15:00', '16:00'))).body.id, annaSperre);

  // Bert: überlappende Auswahl abgelehnt – ohne Namen
  r = await bert('POST', S, zeit('15:00', '17:00'));
  assert.equal(r.status, 423);
  assert.match(r.body.message, /wird gerade von jemand anderem gebucht/);
  assert.ok(!JSON.stringify(r.body).toLowerCase().includes('anna'));
  // angrenzende Zeit geht
  r = await bert('POST', S, zeit('16:00', '17:00'));
  assert.equal(r.status, 200);
  const bertSperre = r.body.id as number;

  // Kalender: bei Bert als „wird gerade gebucht“, bei Anna nicht (eigene Auswahl)
  r = await bert('GET', `${P}/tag?datum=${d}`);
  type B = { von: string; reserviert?: boolean };
  const res = (body: { plaetze: { id: number; belegt: B[] }[] }) => body.plaetze.find((p) => p.id === halleId)!.belegt.filter((b) => b.von >= '15:00');
  assert.deepEqual(res(r.body), [{ von: '15:00', bis: '16:00', eigen: false, reserviert: true }]);
  assert.ok(!JSON.stringify(r.body).toLowerCase().includes('anna'));
  r = await anna('GET', `${P}/tag?datum=${d}`);
  assert.deepEqual(res(r.body), [{ von: '16:00', bis: '17:00', eigen: false, reserviert: true }]);
  // Verwaltung sieht, wer gerade bucht
  r = await admin('GET', `${A}/tag?datum=${d}`);
  assert.equal(r.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt.filter((b: { reserviert?: boolean }) => b.reserviert).length, 2);

  // Bert kann die von Anna ausgewählte Zeit weder prüfen noch buchen
  r = await bert('POST', `${P}/pruefen`, { platz_id: halleId, datum: d, von: '15:00', bis: '16:00' });
  assert.match(r.body.fehler, /jemand anderem/);
  r = await bert('POST', `${P}/buchungen`, { platz_id: halleId, datum: d, von: '15:00', bis: '16:00' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /wird gerade von jemand anderem gebucht/);
  // Anna bucht ihre Auswahl
  r = await anna('POST', `${P}/pruefen`, { platz_id: halleId, datum: d, von: '15:00', bis: '16:00' });
  assert.equal(r.body.fehler, null);
  r = await anna('POST', `${P}/buchungen`, { platz_id: halleId, datum: d, von: '15:00', bis: '16:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // Lebenszeichen und Freigabe
  r = await anna('POST', `${S}/verlaengern`, { ids: [annaSperre, bertSperre] });
  assert.deepEqual(r.body.aktiv, [annaSperre], 'fremde Sperren werden nicht verlängert');
  assert.equal((await bert('POST', `${S}/freigeben`, { ids: [annaSperre] })).body.freigegeben, 0, 'fremde Sperre nicht freigebbar');
  assert.equal((await anna('POST', `${S}/freigeben`, { ids: [annaSperre] })).body.freigegeben, 1);
  assert.equal((await bert('POST', `${S}/freigeben`, { ids: [bertSperre] })).body.freigegeben, 1);
  r = await bert('GET', `${P}/tag?datum=${d}`);
  assert.deepEqual(res(r.body), [{ von: '15:00', bis: '16:00', eigen: false }]);

  // abgelaufene Sperre blockiert nicht mehr
  r = await anna('POST', S, zeit('18:00', '19:00'));
  await sql`update core.sperren set ablauf = now() - interval '1 second' where id = ${r.body.id}`;
  assert.equal((await bert('POST', S, zeit('18:00', '19:00'))).status, 200);
  // ohne Buchungsrecht keine Platzsperre; unbekannte Objekte abgelehnt
  const leer = client();
  assert.equal((await leer('POST', S, zeit('20:00', '21:00'))).status, 401);
  assert.equal((await bert('POST', S, { objekt: 'GIBTSNICHT', schluessel: '1' })).status, 400);
  assert.equal((await bert('POST', S, { objekt: 'MITGLIED', schluessel: ANNA })).status, 403);
});

test('Sperre: Objekt in Bearbeitung – Änderungen anderer werden in der Datenbank abgelehnt', async () => {
  assert.equal((await admin('POST', '/api/admin/users', { username: 'wart', displayName: 'Hallenwart Willi', password: 'start-passwort', roles: ['ADMIN'] })).status, 200);
  const wart = await anmelden('wart');
  const S = '/api/sperren';
  let r = await wart('POST', S, { objekt: 'PLATZ', schluessel: String(halleId), bezeichnung: 'Platz Halle' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.id as number;
  // Admin will denselben Platz bearbeiten: Sperre und Speichern abgelehnt
  r = await admin('POST', S, { objekt: 'PLATZ', schluessel: String(halleId) });
  assert.equal(r.status, 423);
  assert.match(r.body.message, /Platz Halle wird gerade von Hallenwart Willi bearbeitet/);
  assert.equal(r.body.inhaber.benutzer, 'Hallenwart Willi');
  r = await admin('POST', S, { objekt: 'PLATZ', schluessel: '*' });
  assert.equal(r.status, 423, 'Tabellensperre kollidiert mit Einzelsperre');
  r = await admin('PUT', `${A}/plaetze/${halleId}`, { ...HALLE, hinweis: 'vom Admin' });
  assert.equal(r.status, 423, JSON.stringify(r.body));
  assert.match(r.body.message, /Hallenwart Willi/);
  assert.equal((await sql`select hinweis from tco.plaetze where id = ${halleId}`)[0].hinweis, 'Hallenschuhe!');
  // anderer Platz ist frei
  r = await admin('PUT', `${A}/plaetze/${platz1Id}`, { ...PLATZ1, hinweis: 'frei bearbeitbar' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Inhaber darf speichern
  r = await wart('PUT', `${A}/plaetze/${halleId}`, { ...HALLE, hinweis: 'vom Hallenwart' });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // Administration: Sperrliste und Aufheben
  r = await admin('GET', S);
  assert.equal(r.status, 200);
  assert.ok(r.body.some((s: { id: number; objektText: string }) => s.id === id && s.objektText === 'Platz'));
  assert.equal((await bert('GET', S)).status, 403);
  r = await admin('DELETE', `${S}/${id}`);
  assert.equal(r.status, 200);
  r = await admin('PUT', `${A}/plaetze/${halleId}`, { ...HALLE });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // Abmelden gibt alle Sperren der Sitzung frei
  r = await wart('POST', S, { objekt: 'PLATZ', schluessel: '*' });
  assert.equal(r.status, 200);
  assert.equal((await admin('POST', S, { objekt: 'PLATZ', schluessel: String(platz1Id) })).status, 423);
  await wart('POST', '/api/auth/logout');
  assert.equal((await admin('POST', S, { objekt: 'PLATZ', schluessel: String(platz1Id) })).status, 200);
});

test('Registrierung: Freigabe mit Mitgliedszuordnung, Rolle Hallennutzer nur Einzelbuchung', async () => {
  const R = `${P}/registrierung`;
  const gast = client();
  let r = await gast('GET', R);
  assert.equal(r.status, 200);
  assert.equal(r.body.ep3, false, 'noch keine EP3-Kennwörter importiert');
  // Anmeldeseite kennt die Registrierung
  r = await gast('GET', '/api/settings/public');
  assert.equal(r.body.registrierung?.pfad, R);

  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, email, eintritt) values ('0000000403', 'Carla', 'Neu', 'carla@example.org', '2024-01-01')`;
  const eingabe = { anrede: 'Frau', strasse: 'Hauptstr. 3', plz: '66649', ort: 'Oberthal', vorname: 'Carla', nachname: 'Neu', email: 'Carla@example.org', benutzername: 'carla.neu', passwort: 'ganz-geheim-123', datenschutz: true, nachricht: 'Bin seit 2024 Mitglied' };
  assert.equal((await gast('POST', R, { ...eingabe, passwort: 'kurz' })).status, 400);
  assert.equal((await gast('POST', R, { ...eingabe, datenschutz: false })).status, 400);
  assert.equal((await gast('POST', R, { ...eingabe, benutzername: 'anna' })).status, 409, 'vorhandener Benutzer');
  r = await gast('POST', R, eingabe);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ep3, false);
  assert.equal((await gast('POST', R, eingabe)).status, 409, 'doppelte Registrierung');
  assert.equal((await gast('GET', `${R}/frei?benutzername=carla.neu`)).body.frei !== null, true);
  // noch kein Benutzer, keine Anmeldung
  assert.equal((await client()('POST', '/api/auth/login', { username: 'carla.neu', password: 'ganz-geheim-123' })).status, 401);

  // Platzverwaltung sieht die Registrierung mit Vorschlag (gleiche E-Mail und gleicher Name)
  assert.equal((await bert('GET', `${A}/registrierungen`)).status, 403);
  r = await admin('GET', `${A}/registrierungen`);
  assert.equal(r.status, 200);
  const reg = r.body.find((x: { benutzername: string }) => x.benutzername === 'carla.neu');
  assert.ok(reg);
  assert.equal(reg.vorschlaege[0].art, 'MITGLIED');
  assert.equal(reg.vorschlaege[0].schluessel, '0000000403');
  assert.ok(!JSON.stringify(r.body).includes('passwort_hash'));

  r = await admin('POST', `${A}/registrierungen/${reg.id}/bestaetigen`, { zuordnung: { art: 'MITGLIED', adrnr: '0000000403' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Rolle Hallennutzer/);
  assert.equal((await admin('POST', `${A}/registrierungen/${reg.id}/bestaetigen`, { zuordnung: { art: 'NEU' } })).status, 400, 'nur einmal');

  // genau eine Rolle mit genau einer Berechtigung
  const [u] = await sql`select id from core.users where username = 'carla.neu'`;
  assert.deepEqual((await sql`select role_id from core.user_roles where user_id = ${u.id}`).map((x) => x.role_id), ['HALLENNUTZER']);
  assert.deepEqual((await sql`select permission from core.role_permissions where role_id = 'HALLENNUTZER' order by 1`).map((x) => x.permission), ['tco.gutschein:einloesen', 'tco.meinkonto:edit', 'tco.platzbuchung:edit', 'tco.spielpartner:edit']);
  // Rolle „nur Admin“: der Administrator kann die Rechte ändern (aber keine Administrationsrechte), löschen geht nicht
  r = await admin('PUT', '/api/admin/roles/HALLENNUTZER', { name: 'Hallennutzer', permissions: ['tco.meinkonto:edit', 'tco.platzbuchung:edit', 'tco.mitglieder:display'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await sql`select permission from core.role_permissions where role_id = 'HALLENNUTZER' order by 1`).map((x) => x.permission), ['tco.meinkonto:edit', 'tco.mitglieder:display', 'tco.platzbuchung:edit']);
  assert.equal((await admin('PUT', '/api/admin/roles/HALLENNUTZER', { name: 'Hallennutzer', permissions: ['tco.platzbuchung:edit', 'core.users:display'] })).status, 400);
  assert.equal((await admin('PUT', '/api/admin/roles/HALLENNUTZER', { name: 'Hallennutzer', permissions: ['tco.meinkonto:edit', 'tco.platzbuchung:edit'] })).status, 200);
  assert.deepEqual((await sql`select permission from core.role_permissions where role_id = 'HALLENNUTZER' order by 1`).map((x) => x.permission), ['tco.meinkonto:edit', 'tco.platzbuchung:edit']);
  assert.equal((await admin('DELETE', '/api/admin/roles/HALLENNUTZER')).status, 400);

  // Anmeldung und Zugriff: nur Platz buchen
  const carla = client();
  r = await carla('POST', '/api/auth/login', { username: 'carla.neu', password: 'ganz-geheim-123' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await carla('GET', '/api/auth/me');
  assert.equal(r.body.user.mustChangePassword, false);
  assert.deepEqual([...r.body.permissions].sort(), ['tco.meinkonto:edit', 'tco.platzbuchung:edit']);
  r = await carla('GET', `${P}/tag?datum=${tag(2)}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ich.name, 'Carla Neu');
  assert.equal((await carla('GET', `${A}/plaetze`)).status, 403);
  assert.equal((await carla('GET', `${P}/serie/stamm`)).status, 403);
  assert.equal((await carla('POST', `${A}/abos/vorschau`, {})).status, 403);
  assert.equal((await carla('GET', '/api/m/tco/mitglieder/liste?status=AKTIV')).status, 403);
  // #27: Hallennutzer mit Mitgliedszuordnung pflegt die eigenen Daten im Mitgliedsstamm
  r = await carla('GET', '/api/m/tco/meinkonto');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.quelle, 'MITGLIED');
  r = await carla('PUT', '/api/m/tco/meinkonto', { ...r.body, anrede: 'Frau', strasse: 'Neue Str. 1', plz: '66649', ort: 'Oberthal', telefon: '06854 1' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [cm] = await sql`select strasse, ort, telefon, anrede from tco.mitglieder where adrnr = '0000000403'`;
  assert.deepEqual({ ...cm }, { strasse: 'Neue Str. 1', ort: 'Oberthal', telefon: '06854 1', anrede: 'Frau' });
  assert.equal((await carla('GET', '/api/admin/users')).status, 403);
  assert.equal((await carla('GET', `${A}/registrierungen`)).status, 403);
  r = await carla('POST', `${P}/buchungen`, { platz_id: platz1Id, datum: tag(2), von: '09:00', bis: '10:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('Registrierung mit EP3-Konto: Kennwort wird übernommen, Buchungen zugeordnet, Import erhält die Zuordnung', async () => {
  const { hashSync } = await import('../src/vendor/bcryptjs/index.js');
  const { ep3Importieren } = await import('../../modules/tco/server/halle/ep3.js');
  // EP3-Kundenexport mit Kennwort-Spalte (bs_users.pw, bcrypt $2y$ wie Zend\Crypt Bcrypt in ep3-bs)
  const hash = hashSync('EP3geheim!', 6).replace(/^\$2b\$/, '$2y$');
  const csv = ['ZUID;ZALIAS;STATUS;EMAIL;PW;KEY;VALUE',
    `77;dennis77;enabled;dennis@example.org;${hash};firstname;Dennis`, `77;dennis77;enabled;dennis@example.org;${hash};lastname;Gast`,
    `78;erika;enabled;erika@example.org;${hashSync('erika-pw-1', 6)};firstname;Erika`, `78;erika;enabled;erika@example.org;${hashSync('erika-pw-1', 6)};lastname;Extern`].join('\n');
  // EP3-Buchung von Dennis (Name in Großschrift, wie der Import sie anlegt) – Erika hat keine
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz) values ('0000007701', ${tag(5)}, '18:00', '19:00', 'DENNIS GAST', '1', 'Halle')`;
  let imp = await sql.begin((tx) => ep3Importieren(tx as never, csv));
  assert.match(imp.text, /2 Kennwörter übernommen/);

  // Import legt die Benutzer direkt an (nur mit Buchung in den letzten 12 Monaten): Anmeldename = E-Mail, Anzeigename „Nachname, Vorname“, Rolle Hallennutzer
  assert.match(imp.text, /1 Benutzer angelegt/);
  assert.match(imp.text, /1 ohne Buchung in den letzten 12 Monaten nicht übernommen/);
  assert.equal((await sql`select count(*)::int as n from core.users where username = 'erika@example.org'`)[0].n, 0, 'Erika ohne Buchung wird nicht übernommen');
  const [ud] = await sql`select id, username, display_name, must_change_password from core.users where username = 'dennis@example.org'`;
  assert.ok(ud, 'Benutzer mit E-Mail als Anmeldename');
  assert.equal(ud.display_name, 'Gast, Dennis');
  assert.equal(ud.must_change_password, false);
  assert.deepEqual((await sql`select role_id from core.user_roles where user_id = ${ud.id}`).map((x) => x.role_id), ['HALLENNUTZER']);
  assert.equal((await sql`select benutzer_id from tco.kunden where zuid = '77'`)[0].benutzer_id, ud.id);

  // Registrierung mit diesem EP3-Konto ist nicht mehr nötig – Hinweis auf vorhandenen Zugang
  const R = `${P}/registrierung`;
  const gast = client();
  assert.equal((await gast('GET', R)).body.ep3, true);
  let r = await gast('POST', R, { anrede: 'Herr', strasse: 'Am Weiher 7', plz: '66640', ort: 'Namborn', vorname: 'Dennis', nachname: 'Gast', email: 'dennis@example.org', benutzername: 'dennis.gast', datenschutz: true, ep3_konto: 'dennis77', ep3_passwort: 'falsch' });
  assert.equal(r.status, 401, 'falsches EP3-Kennwort');
  r = await gast('POST', R, { anrede: 'Herr', strasse: 'Am Weiher 7', plz: '66640', ort: 'Namborn', vorname: 'Dennis', nachname: 'Gast', email: 'dennis@example.org', benutzername: 'dennis.gast', datenschutz: true, ep3_konto: 'dennis77', ep3_passwort: 'EP3geheim!' });
  assert.equal(r.status, 409);
  assert.match(r.body.message, /bereits einen Portalzugang/);

  // Anmeldung mit E-Mail und EP3-Kennwort; danach liegt der Hash im Portalverfahren vor
  const dennis = client();
  assert.equal((await dennis('POST', '/api/auth/login', { username: 'dennis@example.org', password: 'anderes' })).status, 401);
  r = await dennis('POST', '/api/auth/login', { username: 'Dennis@Example.org', password: 'EP3geheim!' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [u] = await sql`select password_hash from core.users where username = 'dennis@example.org'`;
  assert.match(u.password_hash, /^\$argon2/);
  assert.equal((await client()('POST', '/api/auth/login', { username: 'dennis@example.org', password: 'EP3geheim!' })).status, 200, 'weiterhin gleiches Kennwort');
  // bucht als EP3-Kunde (Adressnummer 99…), alte EP3-Buchung ist eigene
  r = await dennis('GET', `${P}/tag?datum=${tag(5)}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ich.name, 'Dennis Gast');
  const eigen = r.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt.find((b: { von: string }) => b.von === '18:00');
  assert.equal(eigen.eigen, true);
  assert.equal(eigen.bid, '0000007701');
  r = await dennis('GET', `${P}/meine?zeitraum=kommend`);
  assert.ok(r.body.einzel.some((e: { bid: string }) => e.bid === '0000007701'));
  assert.equal((await dennis('GET', `${A}/plaetze`)).status, 403);
  assert.equal((await dennis('GET', `${A}/registrierungen`)).status, 403);

  // erneuter Kundenimport (ohne PW-Spalte) behält Zuordnung und Kennwort, legt nichts doppelt an
  imp = await sql.begin((tx) => ep3Importieren(tx as never, ['ZUID;ZALIAS;STATUS;EMAIL;KEY;VALUE', '77;dennis77;enabled;dennis@example.org;firstname;Dennis', '77;dennis77;enabled;dennis@example.org;lastname;Gast',
    '78;erika;enabled;erika@example.org;firstname;Erika', '78;erika;enabled;erika@example.org;lastname;Extern'].join('\n')));
  assert.equal(imp.ok, true);
  assert.doesNotMatch(imp.text, /Benutzer angelegt/);
  const [k] = await sql`select benutzer_id, pw_hash from tco.kunden where zuid = '77'`;
  assert.ok(k.benutzer_id && k.pw_hash);
  assert.equal(Number((await sql`select count(*)::int as n from core.users where username like '%@example.org'`)[0].n), 1, 'nur Dennis');

  // Erika bekommt eine Buchung → „Alle mit Buchung anlegen“ legt sie an, Anmeldung mit E-Mail und EP3-Kennwort
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz) values ('0000007801', ${tag(-10)}, '09:00', '10:00', 'ERIKA EXTERN', '1', 'Halle')`;
  r = await admin('POST', `${A}/ep3/anlegen-alle`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.angelegt, 1);
  assert.equal((await sql`select count(*)::int as n from core.users where username = 'erika@example.org'`)[0].n, 1, JSON.stringify(r.body));
  assert.equal((await client()('POST', '/api/auth/login', { username: 'erika@example.org', password: 'erika-pw-1' })).status, 200);
  // Anmeldung per E-Mail-Adresse auch für Benutzer mit anderem Anmeldenamen (Carla aus der Registrierung)
  assert.equal((await client()('POST', '/api/auth/login', { username: 'carla@example.org', password: 'ganz-geheim-123' })).status, 200);

  // Kunde ohne Kennwort und ohne E-Mail: Alias als Anmeldename, Kennwort muss gesetzt werden; ohne Buchung bleibt er außen vor
  await sql`insert into tco.kunden (zuid, zalias, status, vorname, nachname) values ('80', 'fritz.f', 'enabled', 'Fritz', 'Fremd')`;
  r = await admin('POST', `${A}/ep3/anlegen-alle`, {});
  assert.equal(r.body.angelegt, 0);
  assert.equal(r.body.ohneBuchung, 1);
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz) values ('0000008001', ${tag(-3)}, '09:00', '10:00', 'FRITZ FREMD', '1', 'Halle')`;
  r = await admin('POST', `${A}/ep3/anlegen-alle`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.angelegt, 1);
  assert.equal(r.body.ohneKennwort, 1);
  const [uf] = await sql`select username, must_change_password from core.users where username = 'fritz.f'`;
  assert.equal(uf.must_change_password, true);

  // EP3-Abgleich zeigt die Zuordnungen
  r = await admin('GET', `${A}/ep3`);
  assert.equal(r.status, 200);
  assert.equal(r.body.find((x: { zuid: string }) => x.zuid === '77').benutzer, 'dennis@example.org');
  assert.equal(r.body.find((x: { zuid: string }) => x.zuid === '78').benutzer, 'erika@example.org');

  // Verknüpfen eines EP3-Kunden mit vorhandenem Mitglied-Benutzer: ZUID landet am Mitglied
  await sql`insert into tco.kunden (zuid, zalias, status, email, vorname, nachname) values ('79', 'anna.s', 'enabled', null, 'Anna', 'Spielerin')`;
  r = await admin('GET', `${A}/ep3`);
  const k79 = r.body.find((x: { zuid: string }) => x.zuid === '79');
  assert.ok(k79.treffer.some((t: { art: string; grund: string }) => t.art === 'BENUTZER' && t.grund === 'gleicher Name'));
  r = await admin('POST', `${A}/ep3/79/verknuepfen`, { benutzer_id: await userId('anna') });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await sql`select zuid from tco.mitgliedera where adrnr = ${ANNA}`)[0].zuid, '79');
});

test('Feste Belegungen (Jugendtraining) blockieren und erscheinen für alle; nur freigegebene Plätze im Kalender', async () => {
  const d = tag(6);
  const wt = String(((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1);
  // Jugendtraining wöchentlich am Wochentag von d auf Platz 1, 16–18 Uhr
  let r = await admin('POST', `${A}/feste`, { bezeichnung: 'Jugendtraining', art: 'TRAINING', plaetze: [platz1Id], wochentage: wt, datum_von: tag(0), datum_bis: tag(60), zeit_von: '16:00', zeit_bis: '18:00', hinweis: 'U12' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const festId = r.body.id;
  assert.equal((await bert('POST', `${A}/feste`, { bezeichnung: 'X', art: 'SPERRE', wochentage: '1', datum_von: d, datum_bis: d, zeit_von: '10:00', zeit_bis: '11:00' })).status, 403);
  // Sperrzeit für alle Plätze (einmalig)
  r = await admin('POST', `${A}/feste`, { bezeichnung: 'Platzpflege', art: 'SPERRE', plaetze: [], wochentage: '1234567', datum_von: d, datum_bis: d, zeit_von: '08:00', zeit_bis: '09:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  r = await bert('GET', `${P}/tag?datum=${d}`);
  const p1 = r.body.plaetze.find((p: { id: number }) => p.id === platz1Id);
  const training = p1.belegt.find((b: { von: string }) => b.von === '16:00');
  assert.deepEqual(training, { von: '16:00', bis: '18:00', eigen: false, fest: { art: 'TRAINING', bezeichnung: 'Jugendtraining', hinweis: 'U12' } });
  assert.ok(r.body.plaetze.every((p: { belegt: { von: string; fest?: { bezeichnung: string } }[] }) => p.belegt.some((b) => b.von === '08:00' && b.fest?.bezeichnung === 'Platzpflege')), 'Sperrzeit auf allen Plätzen');
  // #672: einmalige Belegung mit der Dialog-Vorgabe „Mo“ an einem anderen Wochentag gilt an ihrem Tag (Vereinsfrühstück am Sonntag)
  const d2 = tag(8);
  const wt2 = String(((new Date(`${d2}T12:00:00Z`).getUTCDay() + 6) % 7) + 1);
  r = await admin('POST', `${A}/feste`, { bezeichnung: 'Vereinsfrühstück', art: 'VERANSTALTUNG', plaetze: [], wochentage: wt2 === '1' ? '2' : '1', datum_von: d2, datum_bis: d2, zeit_von: '11:00', zeit_bis: '14:30' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const fruehId = r.body.id;
  assert.equal((await sql`select wochentage from tco.platzbelegungen where id = ${fruehId}`)[0].wochentage, wt2, 'Wochentag des Tages gespeichert');
  r = await bert('GET', `${P}/tag?datum=${d2}`);
  assert.ok(r.body.plaetze.every((p: { belegt: { von: string; fest?: { bezeichnung: string } }[] }) => p.belegt.some((b) => b.von === '11:00' && b.fest?.bezeichnung === 'Vereinsfrühstück')), 'Veranstaltung auf allen Plätzen');
  // alter Datenstand (falscher Wochentag gespeichert) gilt trotzdem an seinem Tag
  await sql`update tco.platzbelegungen set wochentage = ${wt2 === '1' ? '2' : '1'} where id = ${fruehId}`;
  r = await bert('POST', `${P}/pruefen`, { platz_id: platz1Id, datum: d2, von: '12:00', bis: '13:00' });
  assert.match(r.body.fehler, /Vereinsfrühstück/);
  await admin('DELETE', `${A}/feste/${fruehId}`);
  // Zeitraum ohne einen der gewählten Wochentage: abgelehnt (es gäbe keinen Termin)
  const wt3 = String(((new Date(`${tag(10)}T12:00:00Z`).getUTCDay() + 6) % 7) + 1);
  r = await admin('POST', `${A}/feste`, { bezeichnung: 'Leer', art: 'SPERRE', plaetze: [], wochentage: wt3, datum_von: d2, datum_bis: tag(9), zeit_von: '08:00', zeit_bis: '09:00' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /keiner der gewählten Wochentage/);

  // an einem anderen Wochentag kein Training
  r = await bert('GET', `${P}/tag?datum=${tag(7)}`);
  assert.ok(!r.body.plaetze.find((p: { id: number }) => p.id === platz1Id).belegt.some((b: { fest?: unknown }) => b.fest));

  // Buchung/Prüfung im Training abgelehnt
  r = await bert('POST', `${P}/pruefen`, { platz_id: platz1Id, datum: d, von: '17:00', bis: '18:00' });
  assert.match(r.body.fehler, /Jugendtraining/);
  r = await bert('POST', `${P}/buchungen`, { platz_id: platz1Id, datum: d, von: '16:30', bis: '17:30' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /durch „Jugendtraining“ belegt/);
  // Serienbuchung sieht das Training als belegt
  r = await admin('POST', `${P}/serie/pruefen`, { ab: d, von: '16:00', bis: '17:00', rhythmus: 'EINMALIG', anzahl: 1, plaetze: [platz1Id] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.plaetze.find((p: { id: number }) => p.id === platz1Id).termine[0], /Jugendtraining/);

  // deaktivieren → wieder buchbar
  r = await admin('GET', `${A}/feste`);
  const f = r.body.liste.find((x: { id: number }) => x.id === festId);
  r = await admin('PUT', `${A}/feste/${festId}`, { ...f, aktiv: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await bert('POST', `${P}/pruefen`, { platz_id: platz1Id, datum: d, von: '17:00', bis: '18:00' });
  assert.equal(r.body.fehler, null);

  // nur freigegebene Plätze: Platz nur am Wochenende / erst ab später gültig
  const andererTag = wt === '7' ? '1' : String(Number(wt) + 1);
  r = await admin('POST', `${A}/plaetze`, { ...PLATZ1, name: 'Platz Spezial', wochentage: andererTag });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const spezial = r.body.id;
  r = await admin('POST', `${A}/plaetze`, { ...PLATZ1, name: 'Platz Zukunft', gueltig_von: tag(30) });
  const zukunft = r.body.id;
  r = await bert('GET', `${P}/tag?datum=${d}`);
  assert.ok(!r.body.plaetze.some((p: { id: number }) => p.id === spezial || p.id === zukunft), 'geschlossene Plätze ausgeblendet');
  r = await admin('GET', `${A}/tag?datum=${d}`);
  assert.ok(!r.body.plaetze.some((p: { id: number }) => p.id === spezial));
  r = await bert('GET', `${P}/tag?datum=${tag(7)}`);
  assert.ok(r.body.plaetze.some((p: { id: number }) => p.id === spezial), 'am freigegebenen Wochentag sichtbar');
  await admin('PUT', `${A}/plaetze-massen`, { ids: [spezial, zukunft], felder: { aktiv: false } });
});

test('EP3-Events werden als feste Belegungen übernommen (ersetzen sich beim nächsten Import)', async () => {
  const { ep3Importieren } = await import('../../modules/tco/server/halle/ep3.js');
  const d = tag(8);
  const csv = ['EID;PLATZ;DATETIME_START;DATETIME_END;NAME;STATUS',
    `501;Tennishalle;${d} 15:00;${d} 17:00;Jugendtraining Mittwoch;enabled`,
    `502;;${d} 07:00;${d} 08:00;Hallenreinigung;enabled`,
    `503;Unbekannter Platz;${d} 10:00;${d} 11:00;Turnier;enabled`].join('\n');
  let imp = await sql.begin((tx) => ep3Importieren(tx as never, csv));
  assert.equal(imp.typ, 'EVENTS');
  assert.match(imp.text, /2 als feste Belegungen übernommen, 1 ohne bekannten Platz/);
  let r = await bert('GET', `${P}/tag?datum=${d}`);
  const halle = r.body.plaetze.find((p: { id: number }) => p.id === halleId);
  assert.ok(halle.belegt.some((b: { von: string; fest?: { bezeichnung: string; art: string } }) => b.von === '15:00' && b.fest?.bezeichnung === 'Jugendtraining Mittwoch' && b.fest.art === 'TRAINING'));
  assert.ok(halle.belegt.some((b: { von: string; fest?: { art: string } }) => b.von === '07:00' && b.fest?.art === 'SPERRE'));
  // EP3 gibt es nicht mehr: einzelne Termine lassen sich absagen, die Belegung lässt sich ändern (wird ins Portal übernommen)
  r = await admin('GET', `${A}/feste`);
  const ep3 = r.body.liste.find((x: { ext_id: string }) => x.ext_id === '501');
  const halleUm15 = async () => (await bert('GET', `${P}/tag?datum=${d}`)).body.plaetze.find((p: { id: number }) => p.id === halleId).belegt
    .some((b: { von: string }) => b.von === '15:00');
  r = await admin('POST', `${A}/feste/${ep3.id}/ausfall`, { platz_id: halleId, datum: d });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /abgesagt – der Platz ist frei/);
  assert.equal(await halleUm15(), false, 'abgesagter Termin gibt den Platz frei');
  assert.equal((await admin('POST', `${A}/feste/${ep3.id}/ausfall`, { platz_id: halleId, datum: tag(9) })).status, 400, 'an dem Tag findet sie nicht statt');
  r = await admin('PUT', `${A}/feste/${ep3.id}`, { ...ep3, bezeichnung: 'Jugendtraining Mi (Portal)' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await halleUm15(), false, 'Absage bleibt nach der Übernahme ins Portal');
  r = await admin('POST', `${A}/feste/${ep3.id}/ausfall`, { platz_id: halleId, datum: d, zuruecknehmen: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await halleUm15(), true, 'Absage zurückgenommen');
  // erneuter Import ersetzt nur, was noch aus EP3 stammt – die übernommene Belegung bleibt und wird nicht doppelt angelegt
  imp = await sql.begin((tx) => ep3Importieren(tx as never, ['EID;PLATZ;DATETIME_START;DATETIME_END;NAME;STATUS',
    `501;Tennishalle;${d} 15:00;${d} 17:00;Jugendtraining Mittwoch;enabled`, `601;Halle;${d} 18:00;${d} 19:00;Training Erwachsene;enabled`].join('\n')));
  r = await admin('GET', `${A}/feste`);
  assert.deepEqual(r.body.liste.filter((x: { quelle: string }) => x.quelle === 'EP3').map((x: { ext_id: string }) => x.ext_id), ['601']);
  assert.deepEqual(r.body.liste.filter((x: { ext_id: string }) => x.ext_id === '501').map((x: { quelle: string; bezeichnung: string }) => `${x.quelle} ${x.bezeichnung}`), ['PORTAL Jugendtraining Mi (Portal)']);
  assert.equal((await admin('DELETE', `${A}/feste/${ep3.id}`)).status, 200, 'übernommene Belegung lässt sich löschen');
});

test('Platz buchen für Admin/Hallenwart (#11): Namen sehen, für andere buchen, Schnuppertraining eintragen', async () => {
  const CARL = '0000000411';
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${CARL}, 'Carl', 'Wart', '2020-01-01') on conflict do nothing`;
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'HALLENWART_T', name: 'Hallenwart Test', permissions: ['tco.platzbuchung:edit', 'tco.platzbuchung:verwalten'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'hwart11', displayName: 'Hallenwart 11', password: 'start-passwort', roles: ['HALLENWART_T'] })).status, 200);
  assert.equal((await admin('PUT', `${A}/benutzer`, { benutzer_id: await userId('hwart11'), adrnr: CARL })).status, 200);
  const wart = await anmelden('hwart11');
  const d = tag(11);

  let r = await bert('POST', `${P}/buchungen`, { platz_id: halleId, datum: d, von: '10:00', bis: '11:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Hallenwart sieht den Namen, Mitglieder weiterhin nur „belegt“
  r = await wart('GET', `${P}/tag?datum=${d}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.rechte.verwalten, true);
  let b = r.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt.find((x: { von: string }) => x.von === '10:00');
  assert.equal(b.kunde, 'BERT SPIELER');
  assert.equal(b.eigen, false);
  r = await anna('GET', `${P}/tag?datum=${d}`);
  assert.equal(r.body.rechte.verwalten, false);
  b = r.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt.find((x: { von: string }) => x.von === '10:00');
  assert.deepEqual(b, { von: '10:00', bis: '11:00', eigen: false });

  // Schnuppertraining direkt im Kalender; Überschneidung abgelehnt; ohne Recht 403
  r = await wart('POST', `${P}/verwalten/belegung`, { platz_id: halleId, datum: d, von: '15:00', bis: '16:00', art: 'SCHNUPPER', bezeichnung: 'Schnuppertraining', text: 'Trainer Max' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await wart('POST', `${P}/verwalten/belegung`, { platz_id: halleId, datum: d, von: '10:30', bis: '11:30', art: 'TRAINING', bezeichnung: 'Jugendtraining' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /bereits belegt/);
  assert.equal((await bert('POST', `${P}/verwalten/belegung`, { platz_id: halleId, datum: d, von: '17:00', bis: '18:00', art: 'SPERRE', bezeichnung: 'X' })).status, 403);
  r = await anna('GET', `${P}/tag?datum=${d}`);
  b = r.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt.find((x: { von: string }) => x.von === '15:00');
  assert.deepEqual(b.fest, { art: 'SCHNUPPER', bezeichnung: 'Schnuppertraining', hinweis: 'Trainer Max' });

  // Buchung für ein anderes Mitglied – erscheint bei Anna als eigene Buchung
  assert.equal((await wart('GET', `${P}/verwalten/mitglieder`)).body.some((m: { adrnr: string }) => m.adrnr === ANNA), true);
  r = await wart('POST', `${P}/verwalten/buchung`, { platz_id: halleId, datum: d, von: '12:00', bis: '13:00', adrnr: ANNA });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await anna('GET', `${P}/tag?datum=${d}`);
  b = r.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt.find((x: { von: string }) => x.von === '12:00');
  assert.equal(b.eigen, true);
  // für sich selbst bucht der Hallenwart wie bisher
  r = await wart('POST', `${P}/buchungen`, { platz_id: halleId, datum: d, von: '13:00', bis: '14:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Platzverwaltung: Schnuppertraining auch dort als Art
  r = await admin('POST', `${A}/feste`, { bezeichnung: 'Schnuppertraining Kinder', art: 'SCHNUPPER', plaetze: [], wochentage: '6', datum_von: d, datum_bis: tag(40), zeit_von: '09:00', zeit_bis: '10:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('Platzverwaltung → Belegung: freie Zeit direkt eintragen (#11)', async () => {
  // nicht auf einen Samstag (wiederkehrendes Schnuppertraining 09:00–10:00 kollidiert mit dem Medenspiel 08:00–10:00)
  const d = [12, 16].map(tag).find((x) => new Date(`${x}T12:00:00Z`).getUTCDay() !== 6)!;
  let r = await admin('POST', `${A}/buchung`, { platz_id: halleId, datum: d, von: '08:00', bis: '10:00', intern: 'Medenspiel Damen' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', `${A}/buchung`, { platz_id: halleId, datum: d, von: '10:00', bis: '11:00', adrnr: ANNA, text: 'mit Bert' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', `${A}/belegung`, { platz_id: halleId, datum: d, von: '14:00', bis: '15:30', art: 'VERANSTALTUNG', bezeichnung: 'Vereinsturnier' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', `${A}/belegung`, { platz_id: halleId, datum: d, von: '09:00', bis: '09:30', art: 'SPERRE', bezeichnung: 'Sperrzeit' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /bereits belegt/);
  assert.equal((await bert('POST', `${A}/belegung`, { platz_id: halleId, datum: d, von: '16:00', bis: '17:00', art: 'SPERRE', bezeichnung: 'X' })).status, 403);
  assert.equal((await bert('POST', `${A}/buchung`, { platz_id: halleId, datum: d, von: '16:00', bis: '17:00', intern: 'X' })).status, 403);
  r = await admin('GET', `${A}/tag?datum=${d}`);
  const halle = r.body.plaetze.find((p: { id: number }) => p.id === halleId);
  const zeiten = halle.belegt.map((b: { von: string; kunde?: string; fest?: { bezeichnung: string } }) => `${b.von} ${b.fest?.bezeichnung ?? b.kunde}`);
  assert.ok(zeiten.includes('08:00 MEDENSPIEL DAMEN'), JSON.stringify(zeiten));
  assert.ok(zeiten.includes('10:00 ANNA SPIELERIN'), JSON.stringify(zeiten));
  assert.ok(zeiten.includes('14:00 Vereinsturnier'), JSON.stringify(zeiten));
  // Anna sieht die für sie angelegte Buchung als eigene
  r = await anna('GET', `${P}/tag?datum=${d}`);
  assert.equal(r.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt.find((b: { von: string }) => b.von === '10:00').eigen, true);
});

test('Platzverwaltung → Belegung: Termin ändern und kopieren (#11)', async () => {
  // nicht auf einen Samstag (wiederkehrendes Schnuppertraining 09:00–10:00 kollidiert mit der Buchung um 09:00)
  const d = [13, 17].map(tag).find((x) => new Date(`${x}T12:00:00Z`).getUTCDay() !== 6)!;
  const d2 = tag(14);
  let r = await admin('POST', `${A}/buchung`, { platz_id: halleId, datum: d, von: '09:00', bis: '10:00', adrnr: ANNA, text: 'Einzel' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', `${A}/belegung`, { platz_id: halleId, datum: d, von: '12:00', bis: '13:00', art: 'SCHNUPPER', bezeichnung: 'Schnuppertraining', text: 'Tom' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const belegt = async (datum: string) => (await admin('GET', `${A}/tag?datum=${datum}`)).body.plaetze.find((p: { id: number }) => p.id === halleId).belegt as any[];
  let liste = await belegt(d);
  const buchung = liste.find((b) => b.von === '09:00');
  assert.deepEqual([buchung.portal, buchung.abgerechnet, buchung.kunde], [true, false, 'ANNA SPIELERIN']);
  // Detail (#11): Benutzer der Buchung und Zeitpunkt/angelegt von
  assert.match(buchung.angelegt.benutzer, /\(anna\)$/, JSON.stringify(buchung.angelegt));
  assert.match(buchung.angelegt.um, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.equal(buchung.angelegt.von, 'admin');
  const schnupper = liste.find((b) => b.von === '12:00');
  assert.equal(schnupper.fest.einmalig, true);
  assert.equal(schnupper.fest.portal, true);
  assert.ok(schnupper.fest.id > 0);

  // Buchung verschieben (ohne Buchungsregeln), Überschneidung abgelehnt
  r = await admin('PUT', `${A}/buchung/${buchung.bid}`, { alt_datum: d, platz_id: halleId, datum: d, von: '12:00', bis: '13:00' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Schnuppertraining/);
  r = await admin('PUT', `${A}/buchung/${buchung.bid}`, { alt_datum: d, platz_id: halleId, datum: d, von: '10:00', bis: '12:00', text: 'verlegt' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  liste = await belegt(d);
  assert.ok(liste.some((b) => b.bid === buchung.bid && b.von === '10:00' && b.bis === '12:00' && b.text === 'verlegt'), JSON.stringify(liste));
  assert.equal((await bert('PUT', `${A}/buchung/${buchung.bid}`, { alt_datum: d, platz_id: halleId, datum: d, von: '08:00', bis: '09:00' })).status, 403);

  // Buchung kopieren: neue Einzelbuchung für dieselbe Person, Anna sieht sie als eigene
  r = await admin('POST', `${A}/buchung/${buchung.bid}/kopie`, { alt_datum: d, platz_id: halleId, datum: d2, von: '20:00', bis: '21:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.notEqual(r.body.bid, buchung.bid);
  assert.match(r.body.text, /Kopie angelegt: ANNA SPIELERIN/);
  r = await admin('POST', `${A}/buchung/${buchung.bid}/kopie`, { alt_datum: d, platz_id: halleId, datum: d2, von: '20:00', bis: '21:00' });
  assert.equal(r.status, 400, 'Überschneidung');
  r = await anna('GET', `${P}/tag?datum=${d2}`);
  const kopie = r.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt.find((b: { von: string }) => b.von === '20:00');
  assert.equal(kopie.eigen, true);
  assert.equal(kopie.text, 'verlegt');

  // Schnuppertraining ändern (einzelner Tag) und kopieren
  r = await admin('PUT', `${A}/belegung/${schnupper.fest.id}`, { platz_id: halleId, datum: d, von: '13:00', bis: '14:00', art: 'SCHNUPPER', bezeichnung: 'Schnuppertraining Kinder', text: 'Tom' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', `${A}/belegung`, { platz_id: halleId, datum: d2, von: '13:00', bis: '14:00', art: 'SCHNUPPER', bezeichnung: 'Schnuppertraining Kinder', text: 'Tom' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  liste = await belegt(d);
  assert.ok(liste.some((b) => b.von === '13:00' && b.fest?.bezeichnung === 'Schnuppertraining Kinder'), JSON.stringify(liste));
  assert.ok((await belegt(d2)).some((b) => b.von === '13:00' && b.fest?.art === 'SCHNUPPER'));

  // auf einen anderen Tag verschieben (Buchung und Schnuppertraining)
  // nicht auf einen Samstag (wiederkehrendes Schnuppertraining 09:00–10:00)
  const d3 = [15, 16].map(tag).find((x) => new Date(`${x}T12:00:00Z`).getUTCDay() !== 6)!;
  r = await admin('PUT', `${A}/belegung/${schnupper.fest.id}`, { platz_id: halleId, datum: d3, von: '09:00', bis: '10:00', art: 'SCHNUPPER', bezeichnung: 'Schnuppertraining Kinder', text: 'Tom' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, new RegExp(`am ${d3.split('-').reverse().join('\\.')}`));
  r = await admin('PUT', `${A}/buchung/${buchung.bid}`, { alt_datum: d, platz_id: halleId, datum: d3, von: '10:00', bis: '11:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  liste = await belegt(d);
  assert.ok(!liste.some((b) => b.bid === buchung.bid || b.fest?.id === schnupper.fest.id), JSON.stringify(liste));
  const neu = await belegt(d3);
  assert.ok(neu.some((b) => b.bid === buchung.bid && b.von === '10:00'), JSON.stringify(neu));
  assert.ok(neu.some((b) => b.fest?.id === schnupper.fest.id && b.von === '09:00'), JSON.stringify(neu));

  // wiederkehrende Belegung: nur unter „Training & Sperrzeiten“ änderbar
  r = await admin('POST', `${A}/feste`, { bezeichnung: 'Wintertraining', art: 'TRAINING', plaetze: [halleId], wochentage: '1234567', datum_von: tag(40), datum_bis: tag(41), zeit_von: '08:00', zeit_bis: '09:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const fid = r.body.id;
  r = await admin('PUT', `${A}/belegung/${fid}`, { platz_id: halleId, datum: tag(40), von: '09:00', bis: '10:00', art: 'TRAINING', bezeichnung: 'Wintertraining' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /wiederkehrend/);
  await admin('DELETE', `${A}/feste/${fid}`);
});

test('Halle verschlossen (#11): Hinweis ohne Hallenschlüssel, Push und Arbeitsvorrat für den Hallenwart, Einzelbuchungen heute', async () => {
  await sql`delete from tco.schluessel where adrnr in (${ANNA}, ${BERT})`;
  const d = tag(5);
  // Handy des Hallenwarts (hier: Admin) – der Versand an den Push-Dienst wird abgefangen und entschlüsselt
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const handy = { endpoint: 'https://fcm.googleapis.com/fcm/send/hallenwart-handy', name: 'hallenwart-handy',
    keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
  let post: { titel: string; text: string; pfad: string; art: string }[] = [];
  pushTransport(async (a) => {
    const n = JSON.parse(entschluesseln(a.rumpf, { ...handy.keys, privat: ecdh.getPrivateKey().toString('base64url') }).toString());
    // nur diese Art mitzählen – verzögerte Hinweise aus früheren Tests gehören nicht hierher
    if (n.art === 'tco:HALLE_AUFSPERREN') post.push(n);
    return 201;
  });
  const warten = async (bis: () => boolean, ms = 3000) => { const ende = Date.now() + ms; while (!bis() && Date.now() < ende) await new Promise((x) => setTimeout(x, 20)); };
  const ruhe = () => new Promise((x) => setTimeout(x, 300));
  assert.equal((await admin('POST', '/api/push/geraet', handy)).status, 200);
  // die Art steht nur bei denen in den Einstellungen, die für andere buchen dürfen (Hallenwart) – nicht beim Mitglied
  const arten = async (c: typeof admin) => ((await c('GET', '/api/push')).body.arten as { id: string; gruppe: string }[]);
  assert.deepEqual((await arten(admin)).filter((x) => x.id === 'tco:HALLE_AUFSPERREN').map((x) => x.gruppe), ['Halle']);
  assert.ok(!(await arten(anna)).some((x) => x.id === 'tco:HALLE_AUFSPERREN'));
  // ohne Schlüssel: Hinweis im Kalender und bei der Buchungsbestätigung
  let r = await anna('GET', `${P}/tag?datum=${d}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.hallenhinweis, /grundsätzlich verschlossen.*Ben Hartyniuk \(\+49 1512 1594305\)/);
  r = await anna('POST', `${P}/buchungen`, { platz_id: halleId, datum: d, von: '19:00', bis: '20:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ohne = r.body.bid;
  assert.match(r.body.hinweis, /verschlossen/);
  // … und der Hallenwart bekommt es sofort aufs Handy: wer, wann – Antippen öffnet den Tag in „Platz buchen“
  await warten(() => post.length > 0);
  await ruhe();
  assert.deepEqual(post, [{ titel: 'Halle aufsperren', text: `Anna Spielerin · ${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)} 19:00–20:00 Uhr · kein Hallenschlüssel`,
    pfad: `/tco/platz-buchen?datum=${d}`, art: 'tco:HALLE_AUFSPERREN' }]);
  // Freiplatz: kein Hinweis, keine Nachricht
  r = await anna('POST', `${P}/buchungen`, { platz_id: platz1Id, datum: d, von: '19:00', bis: '20:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.hinweis, undefined);
  await ruhe();
  assert.equal(post.length, 1);

  // Arbeitsvorrat: Tag „Hallenwart“ für die Buchung ohne Schlüssel, Zahl der heute erfassten Hallen-Einzelbuchungen
  r = await admin('GET', '/api/m/tco/dashboard/arbeitsvorrat');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const hw = r.body.find((a: any) => a.key === `HALLENWART:${ohne}:${d}`);
  assert.ok(hw, JSON.stringify(r.body.map((a: any) => a.key)));
  assert.equal(hw.bereich, 'Hallenwart');
  assert.match(hw.titel, /Halle aufsperren: .* 19:00–20:00 Uhr/);
  const heute = r.body.find((a: any) => a.key === 'HALLE_HEUTE');
  const [{ n }] = await sql`select count(*)::int as n from tco.bookings where status = '1' and erstellt = ${tag(0)} and platz = 'Halle'`;
  assert.ok(n >= 1);
  assert.match(heute.titel, new RegExp(`^Heute ${n} Hallenbuchung`));
  // Kassenwart: die einzelnen Buchungen als Unterpunkte mit Absprung in die Buchungsmaske
  assert.equal(heute.bereich, 'Kassenwart');
  assert.equal(heute.kinder.length, n);
  const kind = heute.kinder.find((k: any) => k.key === `HALLE_HEUTE:${ohne}:${d}`);
  assert.ok(kind, JSON.stringify(heute.kinder));
  assert.match(kind.titel, /19:00–20:00 Uhr · /);
  assert.equal(kind.pfad, `/tco/platzverwaltung?tab=belegung&datum=${d}`);
  assert.equal(hw.pfad, `/tco/platzverwaltung?tab=belegung&datum=${d}`);
  // Klärung mit dem Kunden bestätigen: Eintrag verschwindet, bleibt aber bei „heute erfasst“ (Kassenwart)
  assert.deepEqual(hw.erledigen, { text: 'mit dem Kunden geklärt', url: '/dashboard/arbeitsvorrat/halle-geklaert', body: { bid: ohne, datum: d } });
  // Startseite (#232, V2): derselbe Eintrag in der Gruppe der Anwendung, „erledigen“ mit vollständiger Adresse – auch am Unterpunkt
  const start = await admin('GET', '/api/arbeitsvorrat');
  assert.equal(start.status, 200, JSON.stringify(start.body));
  const tcoGruppe = start.body.gruppen.find((g: any) => g.modul === 'tco');
  assert.equal(tcoGruppe.name, 'TC Oberthal');
  const hwStart = tcoGruppe.aufgaben.find((a: any) => a.key === hw.key);
  // auf der Startseite zusätzlich „gelesen“ (je Benutzer ausblenden, #232)
  assert.match(hwStart.gelesen?.stand ?? '', /^[0-9a-f]{24}$/);
  assert.deepEqual(hwStart, { ...hw, gelesen: hwStart.gelesen, erledigen: { ...hw.erledigen, url: '/api/m/tco/dashboard/arbeitsvorrat/halle-geklaert' } });
  assert.deepEqual(tcoGruppe.aufgaben.find((a: any) => a.key === 'HALLE_HEUTE').kinder.map((k: any) => k.key), heute.kinder.map((k: any) => k.key));
  assert.equal((await bert('POST', '/api/m/tco/dashboard/arbeitsvorrat/halle-geklaert', hw.erledigen.body)).status, 403);
  assert.equal((await admin('POST', '/api/m/tco/dashboard/arbeitsvorrat/halle-geklaert', { bid: 'gibtsnicht', datum: d })).status, 404);
  r = await admin('POST', '/api/m/tco/dashboard/arbeitsvorrat/halle-geklaert', hw.erledigen.body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await admin('POST', '/api/m/tco/dashboard/arbeitsvorrat/halle-geklaert', hw.erledigen.body)).status, 200, 'doppelt bestätigen schadet nicht');
  r = await admin('GET', '/api/m/tco/dashboard/arbeitsvorrat');
  assert.ok(!r.body.some((a: any) => a.key === `HALLENWART:${ohne}:${d}`), 'geklärt: nicht mehr im Arbeitsvorrat');
  assert.ok(r.body.find((a: any) => a.key === 'HALLE_HEUTE').kinder.some((k: any) => k.key === `HALLE_HEUTE:${ohne}:${d}`));
  await sql`delete from tco.halle_geklaert where bid = ${ohne}`;
  const rb = await bert('GET', '/api/m/tco/dashboard/arbeitsvorrat');
  assert.ok(rb.status !== 200 || !rb.body.some((a: any) => a.bereich === 'Hallenwart'), 'nur mit Platzverwaltung');

  // Schlüssel ausgegeben: kein Hinweis, kein Arbeitsvorrat-Eintrag; zurückgenommen bzw. erst später ausgegeben: wieder Hinweis
  await sql`insert into tco.schluessel (adrnr, counter, ausgabe) values (${ANNA}, 'H1', ${tag(0)})`;
  r = await anna('GET', `${P}/tag?datum=${d}`);
  assert.equal(r.body.hallenhinweis, null);
  r = await admin('GET', '/api/m/tco/dashboard/arbeitsvorrat');
  assert.ok(!r.body.some((a: any) => a.key === `HALLENWART:${ohne}:${d}`));
  // mit Schlüssel dieselbe Zeit neu gebucht: kein Hinweis, keine Nachricht an den Hallenwart
  await sql`delete from tco.bookings where bid = ${ohne}`;
  post = [];
  r = await anna('POST', `${P}/buchungen`, { platz_id: halleId, datum: d, von: '19:00', bis: '20:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.hinweis, undefined);
  await ruhe();
  assert.deepEqual(post, []);
  // abgewählte Art: ohne Schlüssel wieder der Hinweis, aber keine Nachricht mehr
  await sql`delete from tco.bookings where bid = ${r.body.bid}`;
  await sql`delete from tco.schluessel where adrnr = ${ANNA}`;
  assert.equal((await admin('PUT', '/api/push/arten', { aus: ['tco:HALLE_AUFSPERREN'] })).status, 200);
  r = await anna('POST', `${P}/buchungen`, { platz_id: halleId, datum: d, von: '19:00', bis: '20:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.hinweis, /verschlossen/);
  await ruhe();
  assert.deepEqual(post, []);
  await sql`insert into tco.schluessel (adrnr, counter, ausgabe) values (${ANNA}, 'H1', ${tag(0)})`;
  pushTransport();
  await sql`delete from core.push_abwahl where art = 'tco:HALLE_AUFSPERREN'`;
  await sql`delete from core.push_geraete where endpoint = ${handy.endpoint}`;
  await sql`update tco.schluessel set ruecknahme = ${tag(4)} where adrnr = ${ANNA}`;
  assert.match((await anna('GET', `${P}/tag?datum=${d}`)).body.hallenhinweis, /verschlossen/);
  await sql`insert into tco.schluessel (adrnr, counter, ausgabe) values (${BERT}, 'H2', ${tag(6)})`;
  assert.match((await bert('GET', `${P}/tag?datum=${d}`)).body.hallenhinweis, /verschlossen/);
  assert.equal((await bert('GET', `${P}/tag?datum=${tag(6)}`)).body.hallenhinweis, null);
  await sql`delete from tco.schluessel where adrnr in (${ANNA}, ${BERT})`;
});

test('Meine Rechnungen: nur eigene – jüngste zuerst, aktuelle und frühere; PDF nur für eigene, gestellte', async () => {
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status, angelegt_am, versendet, bezahlt, adrnr) values
    ('2025_007', 2025, 7, 'ANNA SPIELERIN', 40, '4', '2025-03-01', '2025-03-02', '2025-03-20', ${ANNA}),
    ('2026_003', 2026, 3, 'ANNA SPIELERIN', 24, '3', '2026-02-01', '2026-02-02', null, ${ANNA}),
    ('2026_011', 2026, 11, 'ANNA SPIELERIN', 12, '1', '2026-05-01', null, null, ${ANNA}),
    ('2026_012', 2026, 12, 'BERT SPIELER', 99, '3', '2026-05-01', '2026-05-02', null, ${BERT})`;
  let r = await anna('GET', `${P}/rechnungen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // aktuell = noch nicht versendet oder offen; bezahlte sind „frühere“
  assert.deepEqual(r.body.rechnungen.map((x: any) => [x.rgnr, x.jahr, x.betrag, x.status, x.datum, x.dokument, x.aktuell, x.entwurf]),
    [['2026_011', 2026, 12, 'noch nicht versendet', '2026-05-01', false, true, true], ['2026_003', 2026, 24, 'offen', '2026-02-02', false, true, false],
      ['2025_007', 2025, 40, 'bezahlt', '2025-03-02', false, false, false]], 'ohne fremde');
  assert.equal((await anna('GET', `${P}/rechnungen/2026_012/pdf`)).status, 404, 'fremde Rechnung');
  assert.equal((await anna('GET', `${P}/rechnungen/2026_011/pdf`)).status, 404, 'Entwurf');
  // gestellt, aber kein Dokument abgelegt: seit der Vorkasse für säumige Zahler (f031f36) erzeugt das Portal die Rechnung frisch –
  // hier ohne Positionen, also mit Meldung statt PDF
  r = await anna('GET', `${P}/rechnungen/2026_003/pdf`);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /hat keine Positionen/);
  await sql`delete from tco.rgkopf where rgnr_txt in ('2025_007', '2026_003', '2026_011', '2026_012')`;
});

test('Abo-Bewerbung (#11): Bestätigung, Warteliste mit Position, Erinnerung, Nachrücken – ein Abo entsteht nur durch die Freigabe', async () => {
  const { withChange } = await import('../src/db.js');
  const { aboLauf } = await import('../../modules/tco/server/platz/abowunsch.js');
  const lauf = (heute: string) => withChange({ userId: null, username: 'test', action: 'ABO_LAUF' }, (tx) => aboLauf(tx, heute));
  const abos = async (kunde: string) => (await sql`select count(*)::int as n from tco.bookings where status = '3' and kunde = ${kunde} and datum >= ${tag(30)}`)[0].n as number;
  const annaId = await userId('anna');
  // Abos des Vorjahres: Anna dienstags und mittwochs 18–19 Uhr in der Halle
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, description, preis, erstellt, assigned, platz, benutzer_id, quelle) values
    ('9770000001', '2026-01-06', '18:00', '19:00', 'ANNA SPIELERIN', '3', 'Abo', 18, '2025-09-01', '', 'Halle', ${annaId}, 'PORTAL'),
    ('9770000001', '2026-01-13', '18:00', '19:00', 'ANNA SPIELERIN', '3', 'Abo', 18, '2025-09-01', '', 'Halle', ${annaId}, 'PORTAL'),
    ('9770000002', '2026-01-07', '18:00', '19:00', 'ANNA SPIELERIN', '3', 'Abo', 18, '2025-09-01', '', 'Halle', ${annaId}, 'PORTAL'),
    ('9770000009', '2026-01-08', '15:00', '17:00', 'JUGENDTRAINING', '3', 'Abo', 0, '2025-09-01', '', 'Halle', null, 'PORTAL')`;
  // Details eines Abo-Termins (Doppelklick in der Platzverwaltung): Person, Preis, Hallenrechnung, Abo-Serie
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status, angelegt_am) values ('2026_077', 2026, 77, 'ANNA SPIELERIN', 18, '2', '2026-02-01')`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, time_start, time_ende, dauer, preis) values ('2026_077', 1, '9770000001', '2026-01-06', '18:00', '19:00', '60', 18)`;
  let det = await admin('GET', `${P}/admin/buchung/9770000001?datum=2026-01-06`);
  assert.equal(det.status, 200, JSON.stringify(det.body));
  assert.deepEqual([det.body.von, det.body.bis, det.body.platz, det.body.kunde, det.body.status_text, det.body.art, det.body.preis, det.body.quelle, det.body.benutzer?.username],
    ['18:00', '19:00', 'Halle', 'ANNA SPIELERIN', 'Abo-Termin', 'Abo', 18, 'PORTAL', 'anna']);
  assert.deepEqual(det.body.abo, { termine: 2, kommend: 0, storniert: 0, abgerechnet: 0, erster: '2026-01-06', letzter: '2026-01-13' });
  assert.deepEqual(det.body.rechnungen, [{ rgnr: '2026_077', status: '2 – Gedruckt', datum: '2026-02-01', betrag: 18 }]);
  det = await admin('GET', `${P}/admin/buchung/9770000001?datum=2026-01-13`);
  assert.deepEqual(det.body.rechnungen, [], 'Rechnung nur am abgerechneten Termin');
  assert.equal((await admin('GET', `${P}/admin/buchung/9770000001?datum=2026-01-20`)).status, 404);
  assert.equal((await anna('GET', `${P}/admin/buchung/9770000001?datum=2026-01-06`)).status, 403);
  await sql`delete from tco.rgpos where rgnr_txt = '2026_077'`;
  await sql`delete from tco.rgkopf where rgnr_txt = '2026_077'`;
  assert.equal((await anna('GET', `${P}/abowunsch`)).body.saison, null);
  assert.equal((await bert('POST', `${P}/abowunsch`, { platz_id: halleId, wochentag: 2, von: '18:00', bis: '20:00' })).status, 400, 'keine Saison');
  const saison = { name: 'Test 27/28', von: tag(30), bis: tag(90), bestaetigen_bis: tag(10), nachruecken_ab: tag(20), annahme_tage: 7 };
  assert.equal((await anna('POST', `${P}/admin/abosaison`, { ...saison, vorjahr_von: '2026-01-05', vorjahr_bis: '2026-01-20' })).status, 403);
  assert.equal((await admin('POST', `${P}/admin/abosaison`, { ...saison, nachruecken_ab: tag(5), vorjahr_von: '2026-01-05', vorjahr_bis: '2026-01-20' })).status, 400, 'Fristen');
  // ohne E-Mail (Rückfrage verneint): keine Ausnahme im Arbeitsvorrat
  let r = await admin('POST', `${P}/admin/abosaison`, { ...saison, vorjahr_von: '2026-01-05', vorjahr_bis: '2026-01-20', mail: false });
  assert.match(r.body.text, /ohne E-Mail/);
  assert.equal((await sql`select count(*)::int as n from tco.abo_wunsch where mail_fehler is not null`)[0].n, 0);
  r = await admin('POST', `${P}/admin/abosaison`, { ...saison, vorjahr_von: '2026-01-05', vorjahr_bis: '2026-01-20', mail: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /2 Abos des Vorjahres zur Bestätigung vorgemerkt und per E-Mail angeschrieben/);
  // Fristen sind einstellbar
  r = await admin('GET', `${P}/admin/abosaison`);
  assert.equal((await admin('PUT', `${P}/admin/abosaison/${r.body.saison.id}`, { ...saison, annahme_tage: 5 })).status, 200);

  // Anna sieht beide Abos zur Bestätigung; ohne E-Mail-Adresse steht die Ausnahme am Eintrag
  r = await anna('GET', `${P}/abowunsch`);
  assert.deepEqual(r.body.meine.map((m: any) => [m.text, m.status]), [['Dienstag 18:00–19:00 Uhr', 'OFFEN'], ['Mittwoch 18:00–19:00 Uhr', 'OFFEN']]);
  const [di, mi] = r.body.meine.map((m: any) => m.id as number);
  const fo = r.body.felder.find((f: any) => f.platz_id === halleId && f.wochentag === 2 && f.von === 1080);
  assert.deepEqual([fo.status, fo.preis], ['offen', 18], 'vor der Saison: Abo-Preis je Einheit');
  assert.equal((await sql`select count(*)::int as n from tco.abo_wunsch where mail_fehler is not null`)[0].n, 2);
  assert.equal((await anna('POST', `${P}/abowunsch/${mi}/bestaetigen`)).status, 200);
  assert.equal((await bert('POST', `${P}/abowunsch/${mi}/abgeben`)).status, 404, 'fremder Eintrag');
  assert.equal((await admin('POST', `${P}/admin/abowunsch/freigeben`, { id: di })).status, 400, 'unbestätigt wird nicht freigegeben');

  // Bert bewirbt sich für zwei Stunden am Stück; ein Nichtmitglied war früher da – Mitglieder stehen trotzdem vorn
  await sql`insert into tco.abo_wunsch (saison_id, art, adrnr, name, mitglied, platz_id, wochentag, von, bis, status, angelegt)
            select id, 'BEWERBUNG', '9900000555', 'Gabi Gast', false, ${halleId}, 2, 1080, 1140, 'WARTET', now() - interval '1 day' from tco.abo_saison where aktiv`;
  assert.equal((await bert('POST', `${P}/abowunsch`, { platz_id: halleId, wochentag: 2, von: '18:30', bis: '20:00' })).status, 400, 'volle Stunden');
  r = await bert('POST', `${P}/abowunsch`, { platz_id: halleId, wochentag: 2, von: '18:00', bis: '20:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Position 1 von 2/);
  assert.equal((await bert('POST', `${P}/abowunsch`, { platz_id: halleId, wochentag: 2, von: '19:00', bis: '20:00' })).status, 400, 'überschneidet eigene Bewerbung');
  r = await bert('GET', `${P}/abowunsch`);
  const f18 = r.body.felder.find((f: any) => f.platz_id === halleId && f.wochentag === 2 && f.von === 1080);
  const f19 = r.body.felder.find((f: any) => f.platz_id === halleId && f.wochentag === 2 && f.von === 1140);
  assert.deepEqual([f18.status, f18.wartende, f18.position, f19.status, f19.wartende, f19.position], ['bewerbung', 2, 1, 'bewerbung', 1, 1]);
  const bw = r.body.meine[0].id as number;
  assert.equal(await abos('BERT SPIELER'), 0, 'Bewerbung bucht nichts');

  // nach der Frist: Erinnerung genau einmal; vor dem Nachrück-Termin wird nichts angeboten
  assert.deepEqual(await lauf(tag(9)), { erinnert: 0, verfallen: 0, angeboten: 0, gestartet: 0 });
  // E-Mail-Pause: der automatische Lauf ruht bis einschließlich des Datums
  const sid = (await sql`select id from tco.abo_saison where aktiv`)[0].id;
  assert.equal((await admin('PUT', `${P}/admin/abosaison/${sid}`, { ...saison, annahme_tage: 5, mail_pause_bis: tag(11) })).status, 200);
  assert.deepEqual(await lauf(tag(11)), { erinnert: 0, verfallen: 0, angeboten: 0, gestartet: 0 });
  assert.equal((await admin('PUT', `${P}/admin/abosaison/${sid}`, { ...saison, annahme_tage: 5, mail_pause_bis: null })).status, 200);
  assert.deepEqual(await lauf(tag(11)), { erinnert: 1, verfallen: 0, angeboten: 0, gestartet: 0 });
  assert.deepEqual(await lauf(tag(12)), { erinnert: 0, verfallen: 0, angeboten: 0, gestartet: 0 });
  // Ausnahme im Arbeitsvorrat: Erinnerung nicht zustellbar; bestätigtes Abo wartet auf Freigabe
  r = await admin('GET', '/api/m/tco/dashboard/arbeitsvorrat');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const keys = JSON.stringify(r.body);
  assert.ok(keys.includes(`ABO_MAIL:${di}`) && keys.includes(`ABO_FREIGABE:${mi}`), keys.slice(0, 400));
  // Bewerbungen stehen als Gruppe im Arbeitsvorrat (Bert und der Gast)
  const bew = r.body.find((a: any) => a.key === 'ABO_BEWERBUNG');
  assert.equal(bew.kinder.length, 2);
  assert.match(bew.kinder.find((k: any) => /Bert/.test(k.titel)).text, /Position 1/);
  assert.match(bew.kinder.find((k: any) => /Gabi/.test(k.titel)).text, /Position 2/);
  // Ausnahme erledigen: Fehler gelöscht und für diesen Eintrag nicht mehr angezeigt – auch nicht nach einem weiteren Versandversuch
  assert.equal((await anna('POST', `${P}/admin/abowunsch/mail-erledigt`, { id: di })).status, 403);
  assert.equal((await admin('POST', `${P}/admin/abowunsch/mail-erledigt`, { id: di })).status, 200);
  assert.ok(!JSON.stringify((await admin('GET', '/api/m/tco/dashboard/arbeitsvorrat')).body).includes('ABO_MAIL'));
  assert.deepEqual((await sql`select mail_fehler, mail_ignorieren from tco.abo_wunsch where id = ${di}`)[0], { mail_fehler: null, mail_ignorieren: true });

  // Nachrück-Termin: Annas unbestätigter Dienstag verfällt, Bert (Mitglied) bekommt das Angebot, der Gast wartet weiter
  assert.deepEqual(await lauf(tag(20)), { erinnert: 0, verfallen: 1, angeboten: 1, gestartet: 0 });
  assert.deepEqual(await lauf(tag(20)), { erinnert: 0, verfallen: 0, angeboten: 0, gestartet: 0 });
  assert.equal((await sql`select status from tco.abo_wunsch where id = ${bw}`)[0].status, 'ANGEBOTEN');
  assert.equal((await sql`select status from tco.abo_wunsch where name = 'Gabi Gast'`)[0].status, 'WARTET');
  assert.equal((await admin('POST', `${P}/admin/abowunsch/freigeben`, { id: bw })).status, 400, 'Angebot noch nicht angenommen');
  assert.equal((await bert('POST', `${P}/abowunsch/${bw}/annehmen`)).status, 200);
  assert.equal(await abos('BERT SPIELER'), 0, 'auch die Annahme bucht nichts');

  // erst die Freigabe legt das Abo für die ganze Saison an
  r = await admin('POST', `${P}/admin/abowunsch/freigeben`, { id: bw });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok((await abos('BERT SPIELER')) >= 7);
  const [b] = await sql`select to_char(time_start, 'HH24:MI') as von, to_char(time_ende, 'HH24:MI') as bis, min(datum)::text as erster, max(datum)::text as letzter
                          from tco.bookings where status = '3' and kunde = 'BERT SPIELER' and datum >= ${tag(30)} group by 1, 2`;
  assert.deepEqual([b.von, b.bis], ['18:00', '20:00']);
  assert.ok(b.erster >= tag(30) && b.letzter <= tag(90));
  assert.equal((await admin('POST', `${P}/admin/abowunsch/freigeben`, { id: mi })).status, 200);
  assert.ok((await abos('ANNA SPIELERIN')) >= 7);
  assert.equal((await admin('POST', `${P}/admin/abowunsch/freigeben`, { id: mi })).status, 400, 'nicht doppelt');
  // abgelaufenes Angebot verfällt nach der Annahmefrist (hier: der Gast rückt nicht nach, weil die Stunde vergeben ist)
  assert.deepEqual(await lauf(tag(40)), { erinnert: 0, verfallen: 0, angeboten: 0, gestartet: 0 });
  await sql`delete from tco.bookings where bid in ('9770000001', '9770000002', '9770000009') or (status = '3' and datum >= ${tag(30)} and kunde in ('BERT SPIELER', 'ANNA SPIELERIN'))`;
  await sql`delete from tco.abo_saison`;

  // ---- unterjährig: Saison läuft bereits – keine Vormerkung, laufende Abos sind vergeben, freie Stunden zum Einzelpreis je Einheit
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, description, preis, erstellt, assigned, platz, benutzer_id, quelle)
            select '9770000003', d::date, '10:00', '11:00', 'ANNA SPIELERIN', '3', 'Abo', 18, '2026-01-01', '', 'Halle', ${annaId}::uuid, 'PORTAL'
              from generate_series(${tag(20)}::date, ${tag(41)}::date, interval '7 days') d`;
  const laeuft = { name: 'Test laufend', von: tag(-30), bis: tag(45), bestaetigen_bis: tag(-60), nachruecken_ab: tag(-50), annahme_tage: 7 };
  r = await admin('POST', `${P}/admin/abosaison`, { ...laeuft, vorjahr_von: '2026-01-05', vorjahr_bis: '2026-01-20', mail: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /keine Abos zur Bestätigung vorgemerkt/);
  const wt = ((new Date(`${tag(20)}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  r = await bert('GET', `${P}/abowunsch`);
  assert.equal(r.body.unterjaehrig, true);
  const zelle = r.body.felder.find((f: any) => f.platz_id === halleId && f.wochentag === wt && f.von === 660);
  assert.equal(zelle.preis, 20, 'unterjährig: Einzelpreis');
  assert.ok(zelle.einheiten >= 1 && zelle.einheiten <= 7 && zelle.gesamt === zelle.einheiten * 20, `Gesamtwert = Einheiten × Einzelpreis: ${JSON.stringify(zelle)}`);
  // feste Belegung (Jugendtraining) über die ganze Saison: Stunde ist gesperrt und nicht bewerbbar; Training wird nicht vorgemerkt
  await sql`insert into tco.platzbelegungen (bezeichnung, art, plaetze, wochentage, datum_von, datum_bis, zeit_von, zeit_bis, aktiv, quelle)
            values ('Jugendtraining Abo-Test', 'TRAINING', ${[halleId]}, ${String(wt)}, ${tag(-30)}, ${tag(45)}, '15:00', '17:00', true, 'PORTAL')`;
  const g = (await bert('GET', `${P}/abowunsch`)).body.felder.find((f: any) => f.platz_id === halleId && f.wochentag === wt && f.von === 900);
  assert.deepEqual([g.status, g.hinweis], ['gesperrt', 'Jugendtraining Abo-Test']);
  assert.equal((await bert('POST', `${P}/abowunsch`, { platz_id: halleId, wochentag: wt, von: '16:00', bis: '18:00' })).status, 400, 'fest belegt');
  await sql`delete from tco.platzbelegungen where bezeichnung = 'Jugendtraining Abo-Test'`;
  assert.equal(r.body.felder.find((f: any) => f.platz_id === halleId && f.wochentag === wt && f.von === 600).status, 'vergeben', 'laufendes Abo');
  assert.equal((await anna('GET', `${P}/abowunsch`)).body.felder.find((f: any) => f.platz_id === halleId && f.wochentag === wt && f.von === 600).status, 'freigegeben');
  // Bert bewirbt sich auf die freie Stunde danach und – als Warteliste – auf Annas Stunde
  r = await bert('POST', `${P}/abowunsch`, { platz_id: halleId, wochentag: wt, von: '11:00', bis: '12:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Rest der Saison ab .* Einheit(en)? zum Einzelpreis = .*Festbetrag, eine Rechnung/);
  // schon die wartende Bewerbung reserviert die Stunde: keine Einzelbuchung mehr, Anzeige „reserviert“
  const naechster = [1, 2, 3, 4, 5, 6, 7].map((n) => tag(n)).find((d) => ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1 === wt)!;
  assert.match((await anna('POST', `${P}/pruefen`, { platz_id: halleId, datum: naechster, von: '11:00', bis: '12:00' })).body.fehler, /für ein Abo reserviert/, 'Warteliste reserviert');
  assert.equal((await bert('POST', `${P}/abowunsch`, { platz_id: halleId, wochentag: wt, von: '10:00', bis: '11:00' })).status, 200);
  r = await admin('POST', `${P}/admin/abosaison/lauf`, { mail: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.angeboten, 1, 'nur die freie Stunde – Annas Abo läuft');
  const frei = (await sql`select id from tco.abo_wunsch where status = 'ANGEBOTEN'`)[0].id as number;
  // Einzelstorno im laufenden Abo: Annas Stunde (10–11 Uhr, Bert wartet darauf) ist an dem einen Tag wieder frei – nicht „reserviert“
  const zehn = async (d: string) => (await admin('GET', `${P}/admin/tag?datum=${d}`)).body.plaetze.find((p: { id: number }) => p.id === halleId).belegt.filter((x: any) => x.von === '10:00');
  assert.deepEqual((await zehn(tag(27))).map((x: any) => [x.bid, !!x.reserviert]), [['9770000003', false]], 'Abo-Termin belegt die Stunde');
  await sql`update tco.bookings set status = '2' where bid = '9770000003' and datum = ${tag(27)}`;
  assert.deepEqual(await zehn(tag(27)), [], 'einzeln storniert, das Abo läuft weiter: frei');
  assert.doesNotMatch(String((await anna('POST', `${P}/pruefen`, { platz_id: halleId, datum: tag(27), von: '10:00', bis: '11:00' })).body.fehler ?? ''), /reserviert|belegt/i, 'nicht mehr für ein Abo reserviert');
  assert.equal((await zehn(tag(34)))[0].bid, '9770000003', 'die übrigen Termine bleiben');
  // endet das Abo dagegen (kein späterer Termin mehr), bleibt die Stunde für den wartenden Abo-Wunsch reserviert
  await sql`update tco.bookings set status = '2' where bid = '9770000003' and datum = ${tag(41)}`;
  assert.deepEqual((await zehn(tag(41))).map((x: any) => [!!x.reserviert, !!x.abo]), [[true, true]], 'Abo-Ende: Reservierung für die Warteliste');
  await sql`update tco.bookings set status = '3' where bid = '9770000003'`;
  // während der Reservierung (Angebot läuft / angenommen): keine Einzelbuchung auf dieser Zeit, Anzeige „reserviert“
  const termine: string[] = [];
  for (let n = 1; n <= 45; n++) if (((new Date(`${tag(n)}T12:00:00Z`).getUTCDay() + 6) % 7) + 1 === wt) termine.push(tag(n));
  r = await anna('POST', `${P}/pruefen`, { platz_id: halleId, datum: termine[0], von: '11:00', bis: '12:00' });
  assert.match(r.body.fehler, /für ein Abo reserviert/);
  assert.equal((await anna('POST', `${P}/buchungen`, { platz_id: halleId, datum: termine[0], von: '11:00', bis: '12:00' })).status, 400, 'reserviert');
  r = await anna('GET', `${P}/tag?datum=${termine[0]}`);
  assert.ok(JSON.stringify(r.body).includes('"abo":true'), 'Anzeige als reserviert');
  assert.equal(JSON.stringify(r.body).includes('"wunsch"'), false, 'Mitglieder sehen den Abo-Wunsch nicht');
  // Platzverwaltung: die Reservierung trägt den Abo-Wunsch (Details per Klick)
  r = await admin('GET', `${P}/admin/tag?datum=${termine[0]}`);
  const resv = r.body.plaetze.find((p: { id: number }) => p.id === halleId).belegt.find((x: any) => x.reserviert && x.von === '11:00');
  assert.deepEqual([resv.abo, resv.wunsch.id, resv.wunsch.status, resv.wunsch.art, resv.wunsch.name], [true, frei, 'ANGEBOTEN', 'BEWERBUNG', resv.kunde]);
  assert.ok(resv.wunsch.saison && resv.wunsch.saison_von && resv.wunsch.saison_bis);
  assert.equal((await bert('POST', `${P}/abowunsch/${frei}/annehmen`)).status, 200);
  // eine bestehende Einzelbuchung in der Folgewoche: das Abo beginnt erst in der Woche danach
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, description, preis, erstellt, assigned, platz, quelle)
            values ('9770000009', ${termine[0]}, '11:00', '12:00', 'CARLA EINZEL', '1', 'Einzel', 20, '2026-01-01', '', 'Halle', 'PORTAL')`;
  // der Restwert rechnet ab der Woche nach der Einzelbuchung
  const de = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
  r = await admin('GET', `${P}/admin/abosaison`);
  assert.ok(String(r.body.wuensche.find((x: any) => x.id === frei).kosten).startsWith(`ab ${de(termine[1])}: `), JSON.stringify(r.body.wuensche.find((x: any) => x.id === frei)));
  r = await admin('POST', `${P}/admin/abowunsch/freigeben`, { id: frei });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Beginn erst am .* weil bis .* noch Einzelbuchungen bestehen/);
  assert.equal((await sql`select min(datum)::text as d from tco.bookings where status = '3' and kunde = 'BERT SPIELER'`)[0].d, termine[1], 'Beginn in der Woche nach der Einzelbuchung');
  await sql`delete from tco.bookings where bid = '9770000009'`;
  assert.match(r.body.text, /Unterjährig: \d+ Einheit(en)? zum Einzelpreis = .*fester Betrag, einmalige Abrechnung/);
  const neu = await sql`select b.bid, b.datum::text as datum, b.preis::float8 as preis, c.status_abw, c.festpreis::float8 as festpreis
                          from tco.bookings b left join tco.bookings_ch c on c.bid = b.bid
                         where b.status = '3' and b.kunde = 'BERT SPIELER' order by b.datum`;
  assert.ok(neu.length >= 1 && neu.length <= 7, String(neu.length));
  // Rest der Saison: fester Betrag der ganzen Serie (Termine × Einzelpreis) – kein „Abo mit Einzelabrechnung“
  const fest = neu.length * 20;
  assert.ok(neu.every((x) => x.preis === 20 && x.status_abw === null && x.festpreis === fest && x.datum <= tag(45) && x.datum >= tag(0)), JSON.stringify(neu));
  const restBid = neu[0].bid as string;
  const meinRest = async () => (await bert('GET', `${P}/meine`)).body.abos.find((x: { bid: string }) => x.bid === restBid);
  let mr = await meinRest();
  assert.deepEqual([mr.einzelabrechnung, mr.festpreis, mr.preis.betrag, mr.kommende_termine.length], [false, true, fest, 0]);
  // das Mitglied storniert keine einzelnen Termine
  r = await bert('DELETE', `${P}/buchungen/${restBid}/termine/${neu[0].datum}`);
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.match(r.body.message, /mit dem Abo abgerechnet/);
  // Altbestand (früher als „Abo mit Einzelabrechnung“ freigegeben): auch dort kein Selbst-Storno
  await sql`update tco.bookings_ch set status_abw = '1', festpreis = null where bid = ${restBid}`;
  r = await bert('DELETE', `${P}/buchungen/${restBid}/termine/${neu[0].datum}`);
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.match(r.body.message, /gilt fest für die Saison/);
  mr = await meinRest();
  assert.ok(mr.einzelabrechnung && mr.kommende_termine.length === neu.length && mr.kommende_termine.every((t: { stornierbar: boolean }) => !t.stornierbar), JSON.stringify(mr));
  await sql`update tco.bookings_ch set status_abw = null, festpreis = ${fest} where bid = ${restBid}`;
  assert.equal((await sql`select count(*)::int as n from tco.bookings where bid = ${restBid} and status = '3'`)[0].n, neu.length, 'kein Termin storniert');

  // Rechnungen verwalten: die ganze Serie in EINER Position zum festen Betrag – abrechenbar erst nach dem (ersten) Spieltermin
  const HA = '/api/m/tco/halle';
  const offenRest = async () => (await admin('GET', `${HA}/person?kunde=${encodeURIComponent('BERT SPIELER')}`)).body.buchungen.filter((x: { bid: string }) => x.bid === restBid);
  assert.deepEqual((await offenRest()).map((x: any) => [x.art, x.termine, x.betrag, x.fest]), [['Abo', neu.length, fest, true]]);
  r = await admin('POST', `${HA}/zuordnen`, { rgnr: 'NEU', kunde: 'BERT SPIELER', buchungen: [{ bid: restBid, datum: neu[0].datum }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.anzahl, r.body.zukunft], [0, 1], 'vor dem Spieltermin wird nicht abgerechnet');
  const rgRest = r.body.rgnr_txt as string;
  // der erste Termin ist gespielt (zehn Wochen zurückverlegt): jetzt einmalig die ganze Serie
  const [{ d: gespielt }] = await sql`select (${neu[0].datum}::date - 70)::text as d`;
  await sql`update tco.bookings set datum = ${gespielt} where bid = ${restBid} and datum = ${neu[0].datum}`;
  r = await admin('GET', `${HA}/auto`);
  const autoRest = r.body.find((x: { kunde: string }) => x.kunde === 'BERT SPIELER').buchungen.find((x: { bid: string }) => x.bid === restBid);
  assert.equal(autoRest.auswahl, true, 'Vorschlag der automatischen Zuordnung: Spieltermin vorbei');
  assert.match(autoRest.hinweis, /fester Betrag für den Rest der Saison/);
  r = await admin('POST', `${HA}/zuordnen`, { rgnr: rgRest, kunde: 'BERT SPIELER', buchungen: [{ bid: restBid, datum: gespielt }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.anzahl, 1, JSON.stringify(r.body));
  const pos = await sql`select preis::float8 as preis, description from tco.rgpos where rgnr_txt = ${rgRest}`;
  assert.equal(pos.length, 1, 'eine Position für die ganze Serie');
  assert.equal(pos[0].preis, fest);
  assert.ok(String(pos[0].description).startsWith('Abo (Rest)\t') && String(pos[0].description).includes(`\t${neu.length} Termin`), String(pos[0].description));
  assert.equal((await sql`select betrag::float8 as b from tco.rgkopf where rgnr_txt = ${rgRest}`)[0].b, fest);
  assert.equal((await sql`select count(*)::int as n from tco.bookings where bid = ${restBid} and coalesce(assigned, '') <> 'Y'`)[0].n, 0, 'alle Termine der Serie abgerechnet');
  assert.deepEqual(await offenRest(), []);
  // eine Einzelabrechnung lässt sich für dieses Abo nicht einschalten; „wieder als Serie“ lässt den festen Betrag stehen
  r = await admin('POST', `${HA}/buchungen/aktion`, { bid: restBid, datum: gespielt, aktion: 'einzel' });
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.match(r.body.message, /festen Betrag für den Rest der Saison/);
  await sql`update tco.bookings set assigned = '' where bid = ${restBid}`;
  await sql`delete from tco.rgpos where rgnr_txt = ${rgRest}`;
  await sql`delete from tco.rgkopf where rgnr_txt = ${rgRest}`;
  assert.equal((await admin('POST', `${HA}/buchungen/aktion`, { bid: restBid, datum: gespielt, aktion: 'serie' })).status, 200);
  assert.equal((await sql`select festpreis::float8 as f from tco.bookings_ch where bid = ${restBid}`)[0].f, fest);
  await sql`delete from tco.bookings_ch where bid in (select bid from tco.bookings where kunde = 'BERT SPIELER' and status = '3')`;
  await sql`delete from tco.bookings where bid = '9770000003' or (status = '3' and kunde = 'BERT SPIELER')`;
  await sql`delete from tco.abo_saison`;
});

test('Abo-Saison: Übernahme abschließen und zurücknehmen – ohne E-Mail, die laufenden Abos bleiben gebucht', async () => {
  const annaId = await userId('anna');
  // Vorjahr: Anna dienstags und donnerstags 18–19 Uhr; in der neuen Saison läuft nur das Dienstags-Abo als Buchung weiter
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, description, preis, erstellt, assigned, platz, benutzer_id, quelle) values
    ('9771000001', '2026-01-06', '18:00', '19:00', 'ANNA SPIELERIN', '3', 'Abo', 18, '2025-09-01', '', 'Halle', ${annaId}, 'PORTAL'),
    ('9771000002', '2026-01-08', '18:00', '19:00', 'ANNA SPIELERIN', '3', 'Abo', 18, '2025-09-01', '', 'Halle', ${annaId}, 'PORTAL')`;
  const wt = (d: string) => ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const ab = tag(30 + [...Array(7).keys()].find((i) => wt(tag(30 + i)) === 2)!);
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, description, preis, erstellt, assigned, platz, benutzer_id, quelle)
            select '9771000003', d::date, '18:00', '19:00', 'ANNA SPIELERIN', '3', 'Abo', 18, '2026-01-01', '', 'Halle', ${annaId}::uuid, 'PORTAL'
              from generate_series(${ab}::date, ${tag(80)}::date, interval '7 days') d`;
  const gebucht = async () => (await sql`select count(*)::int as n from tco.bookings where status = '3' and kunde = 'ANNA SPIELERIN'`)[0].n as number;
  const saison = { name: 'Test Übernahme', von: tag(30), bis: tag(90), bestaetigen_bis: tag(10), nachruecken_ab: tag(20), annahme_tage: 7 };
  let r = await admin('POST', `${P}/admin/abosaison`, { ...saison, vorjahr_von: '2026-01-05', vorjahr_bis: '2026-01-20', mail: true });
  assert.match(r.body.text, /2 Abos des Vorjahres/);
  assert.equal((await sql`select count(*)::int as n from tco.abo_wunsch where mail_fehler is not null`)[0].n, 2, 'Anna ohne E-Mail-Adresse');
  const vorher = await gebucht();
  const mails = (await sql`select count(*)::int as n from core.mail_protokoll`)[0].n;
  // vor Saisonbeginn hält die offene Bestätigung die Donnerstags-Stunde frei; läuft die Saison, sperrt sie nichts mehr
  const { belegungLesen, plaetzeLesen } = await import('../../modules/tco/server/platz/logik.js');
  const halle = (await plaetzeLesen(sql as never)).filter((p) => p.id === halleId);
  const donnerstag = tag(40 + [...Array(7).keys()].find((i) => wt(tag(40 + i)) === 4)!);
  const reserviert = async () => (await belegungLesen(sql as never, halle, donnerstag, donnerstag)).filter((b) => b.reserviert && b.abo).length;
  assert.equal(await reserviert(), 1);
  await sql`update tco.abo_saison set von = ${tag(-5)}, bestaetigen_bis = ${tag(-20)}, nachruecken_ab = ${tag(-10)} where aktiv`;
  assert.equal(await reserviert(), 0, 'laufende Saison: keine Sperre durch Vorjahres-Bestätigungen');
  await sql`update tco.abo_saison set von = ${tag(30)}, bestaetigen_bis = ${tag(10)}, nachruecken_ab = ${tag(20)} where aktiv`;

  assert.equal((await anna('POST', `${P}/admin/abosaison/uebernahme`, { aktion: 'abschliessen' })).status, 403);
  r = await admin('POST', `${P}/admin/abosaison/uebernahme`, { aktion: 'abschliessen' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /2 Abos des Vorjahres übernommen/);
  assert.match(r.body.text, /Ohne laufendes Abo in dieser Saison: Anna Spielerin \(Donnerstag 18:00–19:00 Uhr\)/);
  assert.doesNotMatch(r.body.text, /Dienstag/);
  assert.equal(await gebucht(), vorher, 'nichts gebucht, nichts storniert');
  assert.equal((await sql`select count(*)::int as n from core.mail_protokoll`)[0].n, mails, 'keine E-Mail');
  r = await admin('GET', `${P}/admin/abosaison`);
  assert.ok(r.body.saison.uebernahme_abgeschlossen);
  assert.deepEqual(r.body.wuensche.map((w: any) => [w.status, w.mail_fehler, !!w.kosten]), [['UEBERNOMMEN', null, false], ['UEBERNOMMEN', null, true]]);
  // Arbeitsvorrat: keine Ausnahme „nicht per E-Mail erreichbar“ mehr; der Lauf lässt nichts verfallen
  assert.ok(!JSON.stringify((await admin('GET', '/api/m/tco/dashboard/arbeitsvorrat')).body).includes('ABO_MAIL'));
  const { withChange } = await import('../src/db.js');
  const { aboLauf } = await import('../../modules/tco/server/platz/abowunsch.js');
  assert.deepEqual(await withChange({ userId: null, username: 'test', action: 'ABO_LAUF' }, (tx) => aboLauf(tx, tag(20))), { erinnert: 0, verfallen: 0, angeboten: 0, gestartet: 0 });
  // Anna sieht ihr Abo weiter als vergeben bzw. übernommen
  r = await anna('GET', `${P}/abowunsch`);
  assert.deepEqual(r.body.meine.map((m: any) => m.status), ['UEBERNOMMEN', 'UEBERNOMMEN']);

  r = await admin('POST', `${P}/admin/abosaison/uebernahme`, { aktion: 'zuruecknehmen' });
  assert.match(r.body.text, /2 Abos des Vorjahres wieder in Bestätigung/);
  r = await admin('GET', `${P}/admin/abosaison`);
  assert.equal(r.body.saison.uebernahme_abgeschlossen, null);
  assert.deepEqual(r.body.wuensche.map((w: any) => w.status), ['OFFEN', 'OFFEN']);
  assert.equal(await gebucht(), vorher);
  assert.equal((await admin('POST', `${P}/admin/abosaison/uebernahme`, { aktion: 'falsch' })).status, 400);
  await sql`delete from tco.bookings where bid in ('9771000001', '9771000002', '9771000003')`;
  await sql`delete from tco.abo_saison`;
});

test('Abo-Saison im Folgejahr (2027/28): Vormerkung, Reservierung und Freigabe über den Jahreswechsel – auch wenn der Platz nur bis 31.12.2027 gültig ist', async () => {
  const annaId = await userId('anna');
  await sql`update tco.plaetze set gueltig_bis = '2027-12-31' where id = ${halleId}`;
  // Abo 2026/27: Anna mittwochs 19–20 Uhr
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, description, preis, erstellt, assigned, platz, benutzer_id, quelle)
            select '9772000001', d::date, '19:00', '20:00', 'ANNA SPIELERIN', '3', 'Abo', 18, '2026-09-01', '', 'Halle', ${annaId}::uuid, 'PORTAL'
              from generate_series('2026-09-16'::date, '2027-04-28'::date, interval '7 days') d`;
  const saison = { name: '2027/28', von: '2027-09-15', bis: '2028-04-30', bestaetigen_bis: '2027-07-30', nachruecken_ab: '2027-08-15', annahme_tage: 7 };
  let r = await admin('POST', `${P}/admin/abosaison`, { ...saison, vorjahr_von: '2026-09-15', vorjahr_bis: '2027-04-30', mail: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Abos? des Vorjahres zur Bestätigung vorgemerkt/);
  // die Vormerkung hält die Stunde auch 2028 frei (Mittwoch 12.01.2028 und 26.04.2028)
  const { belegungLesen, plaetzeLesen } = await import('../../modules/tco/server/platz/logik.js');
  const halle = (await plaetzeLesen(sql as never)).filter((p) => p.id === halleId);
  for (const d of ['2027-12-29', '2028-01-12', '2028-04-26']) {
    assert.equal((await belegungLesen(sql as never, halle, d, d)).filter((b) => b.reserviert && b.abo && b.von === 1140).length, 1, `reserviert am ${d}`);
  }
  r = await anna('GET', `${P}/abowunsch`);
  const id = r.body.meine[0].id as number;
  assert.equal((await anna('POST', `${P}/abowunsch/${id}/bestaetigen`)).status, 200);
  r = await admin('POST', `${P}/admin/abowunsch/freigeben`, { id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [b] = await sql`select min(datum)::text as erster, max(datum)::text as letzter, count(*)::int as n,
                               count(*) filter (where datum >= '2028-01-01')::int as n28
                          from tco.bookings where status = '3' and kunde = 'ANNA SPIELERIN' and datum >= '2027-09-01'`;
  assert.deepEqual([b.erster, b.letzter, b.n, b.n28], ['2027-09-15', '2028-04-26', 33, 17], 'alle Mittwoche der Saison, auch 2028');
  await sql`delete from tco.bookings where bid = '9772000001' or (status = '3' and kunde = 'ANNA SPIELERIN' and datum >= '2027-09-01')`;
  await sql`delete from tco.abo_saison`;
  await sql`update tco.plaetze set gueltig_bis = '9999-12-31' where id = ${halleId}`;
});

test('Abo-Saison mit Folgesaison (20.12.2026): jederzeit bewerben, Reihenfolge Mitglied → Hallenumsatz → Eingang, Verein reserviert, Start automatisch, Teil behalten', async () => {
  const { withChange } = await import('../src/db.js');
  const ab = await import('../../modules/tco/server/platz/abowunsch.js');
  // reine Regeln
  assert.equal(ab.plusJahr('2028-02-29'), '2029-02-28');
  assert.deepEqual([ab.folgeName('2026/27', '2026-09-15', '2027-04-30'), ab.folgeName('Saison 2026/2027', '2026-09-15', '2027-04-30'), ab.folgeName('Winter', '2026-09-15', '2027-04-30')],
    ['2027/28', 'Saison 2027/2028', '2027/28']);
  const w = (mitglied: boolean, umsatz: number, angelegt: string, id: number) => ({ mitglied, umsatz, angelegt, id });
  assert.deepEqual([w(false, 900, '2026-01-01', 1), w(true, 0, '2026-01-01', 2), w(true, 500, '2026-06-01', 3), w(true, 500, '2026-05-01', 4)].sort(ab.reihenfolge).map((x) => x.id), [4, 3, 2, 1]);

  const annaId = await userId('anna');
  // Abos früherer Tests liegen relativ zu heute (z. B. „Abos nur über die Platzverwaltung“ am Wochentag von heute + 7) und träfen
  // je nach Wochentag die Stunden dieses Tests – bis zum Ende des folgenden Tests beiseitelegen (CI lief am Montag rot)
  await sql`update tco.bookings set status = '2', description = 'GEPARKT ' || coalesce(description, '') where status = '3'`;
  const wt = (d: string) => ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  // Der Test arbeitet mit Montag 18 Uhr als freiem Platz. Frühere Tests dieser Datei legen Serien „ab heute in 7 Tagen“ an –
  // läuft die Testreihe an einem Montag, lägen sie genau dort und die Zelle wäre „bisher“ statt „warte“.
  await sql`delete from tco.bookings where platz = 'Halle' and extract(isodow from datum) = 1 and time_start < '19:00' and time_ende > '18:00' and datum >= current_date`;
  // laufende Saison (Nachrücken vorbei): Anna hat donnerstags 18–20 Uhr ein Abo
  const L = { name: 'Test 2026/27', von: tag(-60), bis: tag(120), bestaetigen_bis: tag(-90), nachruecken_ab: tag(-80), annahme_tage: 7 };
  let r = await admin('POST', `${P}/admin/abosaison`, { ...L, vorjahr_von: null, vorjahr_bis: null });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const do1 = tag([...Array(7).keys()].find((i) => wt(tag(i + 1)) === 4)! + 1);
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, description, preis, erstellt, assigned, platz, benutzer_id, quelle)
            select '9773000001', d::date, '18:00', '20:00', 'ANNA SPIELERIN', '3', 'Abo', 36, '2026-09-01', '', 'Halle', ${annaId}::uuid, 'PORTAL'
              from generate_series(${do1}::date, ${tag(110)}::date, interval '7 days') d`;
  // Hallenumsatz: Anna hat in den letzten Jahren viel gespielt
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status, angelegt_am, adrnr) values ('2026_981', 2026, 981, 'ANNA SPIELERIN', 500, '4', ${tag(-100)}, ${ANNA})`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, time_start, time_ende, dauer, preis) values ('2026_981', 1, '9773000001', ${tag(-100)}, '18:00', '20:00', '120', 500)`;

  // die Folgesaison legt das Portal selbst an – ein Jahr später, Bestätigungsphase noch nicht gestartet
  r = await anna('GET', `${P}/abowunsch`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.saisonen.map((s: any) => [s.name, s.art, s.gestartet]), [['Test 2026/27', 'LAUFEND', true], ['Test 2027/28', 'FOLGE', false]]);
  const [lid, fid] = r.body.saisonen.map((s: any) => s.id as number);
  assert.equal(r.body.saison.id, lid, 'ohne Wahl die laufende Saison');
  const F = r.body.saisonen[1];
  assert.deepEqual([F.von, F.start_am], [ab.plusJahr(L.von), ab.startVorschlag(ab.plusJahr(L.bestaetigen_bis))]);
  r = await anna('GET', `${P}/abowunsch?saison=${fid}`);
  const zelle = (b: any, tagNr: number, von: number) => b.felder.find((f: any) => f.platz_id === halleId && f.wochentag === tagNr && f.von === von);
  assert.equal(zelle(r.body, 4, 1080).status, 'bisher', 'eigenes Abo der laufenden Saison – verlängern ab Start');
  // Folgesaison: der Abo-Preis gilt einmal für die ganze Saison (eine Position in der App „Rechnungen verwalten“), nicht je Termin
  const frei = zelle(r.body, 1, 600);
  assert.deepEqual([frei.status, frei.preis, frei.gesamt], ['frei', 18, 18], JSON.stringify(frei));
  assert.ok(frei.einheiten > 20, 'Zahl der Termine steht nur zur Information dabei');
  assert.equal(zelle((await bert('GET', `${P}/abowunsch?saison=${fid}`)).body, 4, 1080).status, 'vergeben');

  // jederzeit bewerben: Folgesaison oder Rest der laufenden Saison – sonst nichts
  assert.equal((await bert('POST', `${P}/abowunsch`, { platz_id: halleId, wochentag: 1, von: '10:00', bis: '11:00', saison_id: 999999 })).status, 400);
  r = await bert('POST', `${P}/abowunsch`, { platz_id: halleId, wochentag: 4, von: '18:00', bis: '19:00', saison_id: fid });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Saison Test 2027\/28/);
  r = await bert('POST', `${P}/abowunsch`, { platz_id: halleId, wochentag: 1, von: '10:00', bis: '11:00', saison_id: lid });
  assert.match(r.body.text, /Rest der Saison ab .*Festbetrag, eine Rechnung/);
  // Reihenfolge der Warteliste Montag 18 Uhr (Folgesaison): Gabi (kein Mitglied, zuerst da), Bert, dann Anna mit Hallenumsatz
  await sql`insert into tco.abo_wunsch (saison_id, art, adrnr, name, mitglied, platz_id, wochentag, von, bis, status, angelegt)
            values (${fid}, 'BEWERBUNG', '9900000555', 'Gabi Gast', false, ${halleId}, 1, 1080, 1140, 'WARTET', now() - interval '2 days')`;
  assert.equal((await bert('POST', `${P}/abowunsch`, { platz_id: halleId, wochentag: 1, von: '18:00', bis: '19:00', saison_id: fid })).status, 200);
  assert.equal((await anna('POST', `${P}/abowunsch`, { platz_id: halleId, wochentag: 1, von: '18:00', bis: '19:00', saison_id: fid })).status, 200);
  r = await admin('GET', `${A}/aboplan?saison=${fid}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const mo18 = zelle(r.body, 1, 1080);
  assert.equal(mo18.status, 'warte');
  assert.deepEqual(mo18.warteliste.map((x: any) => [x.position, x.name, x.umsatz]), [[1, 'Anna Spielerin', 500], [2, 'Bert Spieler', 0], [3, 'Gabi Gast', 0]]);
  assert.deepEqual([zelle(r.body, 4, 1080).status, zelle(r.body, 4, 1080).name], ['bisher', 'Anna Spielerin']);
  assert.equal(zelle((await anna('GET', `${P}/abowunsch?saison=${fid}`)).body, 1, 1080).position, 1);
  assert.equal((await anna('GET', `${A}/aboplan`)).status, 403);

  // Verein überspringt die Reihenfolge: Bert vor Anna anbieten – nur mit Grund
  const bertMo = mo18.warteliste[1].id as number;
  r = await admin('POST', `${A}/abowunsch/anbieten`, { id: bertMo, mail: false });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Grund/);
  r = await admin('POST', `${A}/abowunsch/anbieten`, { id: bertMo, grund: 'Trainingspartner der Herren 40', mail: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await sql`select status, verein_von, grund from tco.abo_wunsch where id = ${bertMo}`)[0], { status: 'ANGEBOTEN', verein_von: 'Admin', grund: 'Trainingspartner der Herren 40' });

  // vereinsintern vormerken (ohne Person, ohne Rechnung) – danach ist die Zeit vergeben
  r = await admin('POST', `${A}/abowunsch/reservieren`, { saison_id: fid, platz_id: halleId, wochentag: 2, von: '20:00', bis: '22:00', art: 'VORMERKEN', bezeichnung: 'Medenspiele', mail: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', `${A}/aboplan?saison=${fid}`);
  assert.deepEqual([zelle(r.body, 2, 1200).status, zelle(r.body, 2, 1260).name], ['verein', 'Medenspiele']);
  assert.equal((await admin('POST', `${A}/abowunsch/reservieren`, { saison_id: fid, platz_id: halleId, wochentag: 2, von: '21:00', bis: '22:00', art: 'ZUSAGE', adrnr: BERT, mail: false })).status, 400, 'vergeben');
  // im Abo der laufenden Saison: der Abonnent darf zuerst verlängern
  r = await admin('POST', `${A}/abowunsch/reservieren`, { saison_id: fid, platz_id: halleId, wochentag: 4, von: '19:00', bis: '20:00', art: 'ZUSAGE', adrnr: BERT, mail: false });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /verlängern/);
  // fest zusagen, obwohl Gabi wartet: Grund Pflicht; das Abo entsteht erst mit der Freigabe – ab Beginn der Folgesaison
  await sql`insert into tco.abo_wunsch (saison_id, art, adrnr, name, mitglied, platz_id, wochentag, von, bis, status)
            values (${fid}, 'BEWERBUNG', '9900000555', 'Gabi Gast', false, ${halleId}, 3, 1140, 1200, 'WARTET')`;
  const zusage = { saison_id: fid, platz_id: halleId, wochentag: 3, von: '19:00', bis: '20:00', art: 'ZUSAGE', adrnr: ANNA, mail: false };
  assert.equal((await admin('POST', `${A}/abowunsch/reservieren`, zusage)).status, 400);
  r = await admin('POST', `${A}/abowunsch/reservieren`, { ...zusage, grund: 'Telefonzusage' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [zw] = await sql`select id, status from tco.abo_wunsch where saison_id = ${fid} and adrnr = ${ANNA} and wochentag = 3`;
  assert.equal(zw.status, 'ANGENOMMEN');
  r = await admin('POST', `${A}/abowunsch/freigeben`, { id: zw.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [fb] = await sql`select min(b.datum)::text as erster, max(b.datum)::text as letzter from tco.bookings b join tco.abo_wunsch w on w.abo_bid = b.bid where w.id = ${zw.id}`;
  assert.ok(fb.erster >= F.von && fb.letzter <= F.bis, `Abo in der Folgesaison: ${fb.erster} – ${fb.letzter}`);
  const zusageBid = (await sql`select abo_bid from tco.abo_wunsch where id = ${zw.id}`)[0].abo_bid as string;

  // automatischer Start der Bestätigungsphase am eingestellten Tag; eine Woche vorher Hinweis im Arbeitsvorrat
  const fs = (await admin('GET', `${A}/abosaison?saison=${fid}`)).body.saison;
  assert.equal((await admin('PUT', `${A}/abosaison/${fid}`, { name: fs.name, von: fs.von, bis: fs.bis, bestaetigen_bis: fs.bestaetigen_bis, nachruecken_ab: fs.nachruecken_ab, annahme_tage: 7, start_am: tag(3) })).status, 200);
  assert.ok(JSON.stringify((await admin('GET', '/api/m/tco/dashboard/arbeitsvorrat')).body).includes(`ABO_START:${fid}`));
  assert.deepEqual(await withChange({ userId: null, username: 'test', action: 'ABO_LAUF' }, (tx) => ab.aboLauf(tx, tag(3), { mail: false })),
    { erinnert: 0, verfallen: 0, angeboten: 1, gestartet: 1 }, 'laufende Saison: Berts freie Montagsstunde angeboten; Folgesaison gestartet');
  r = await anna('GET', `${P}/abowunsch?saison=${fid}`);
  const best = r.body.meine.find((m: any) => m.art === 'BESTAETIGUNG');
  assert.deepEqual([best.text, best.status, best.saison], ['Donnerstag 18:00–20:00 Uhr', 'OFFEN', 'Test 2027/28']);
  // nur einen Teil behalten: 18–19 Uhr bestätigt, 19–20 Uhr geht an die Warteliste
  assert.equal((await anna('POST', `${P}/abowunsch/${best.id}/teilen`, { von: '18:00', bis: '20:00' })).status, 400, 'ganzes Abo = bestätigen');
  r = await anna('POST', `${P}/abowunsch/${best.id}/teilen`, { von: '18:00', bis: '19:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await sql`select von, bis, status from tco.abo_wunsch where saison_id = ${fid} and art = 'BESTAETIGUNG' and vorjahr_bid = '9773000001' order by von`).map((x) => [x.von, x.bis, x.status]),
    [[1080, 1140, 'BESTAETIGT'], [1140, 1200, 'ABGEGEBEN']]);
  assert.equal((await bert('POST', `${P}/abowunsch/${best.id}/teilen`, { von: '18:00', bis: '19:00' })).status, 404, 'fremder Eintrag');

  await sql`delete from tco.rgpos where rgnr_txt = '2026_981'`;
  await sql`delete from tco.rgkopf where rgnr_txt = '2026_981'`;
  await sql`delete from tco.bookings_ch where bid = ${zusageBid}`;
  await sql`delete from tco.bookings where bid in ('9773000001', ${zusageBid})`;
  await sql`delete from tco.abo_saison`;
});

test('Abo-Abrechnung je Termin wählen (nur Folgesaison, nur Verein) und stille Reservierung ohne Frist (20.12.2026)', async () => {
  const { withChange } = await import('../src/db.js');
  const { aboEinzeln } = await import('../../modules/tco/server/halle/daten.js');
  const ab = await import('../../modules/tco/server/platz/aboabrechnung.js');
  // reine Regel: gesperrt bei Festbetrag, Abrechnung, Beginn und in der laufenden Saison
  assert.equal(ab.abrechnungGesperrt({ erster: '2027-10-01', abgerechnet: false, festpreis: null }, '2027-04-30', '2026-12-20'), null);
  assert.match(ab.abrechnungGesperrt({ erster: '2027-10-01', abgerechnet: false, festpreis: 99 }, null, '2026-12-20')!, /festen Betrag/);
  assert.match(ab.abrechnungGesperrt({ erster: '2027-10-01', abgerechnet: true, festpreis: null }, null, '2026-12-20')!, /abgerechnet/);
  assert.match(ab.abrechnungGesperrt({ erster: '2026-12-01', abgerechnet: false, festpreis: null }, null, '2026-12-20')!, /läuft seit/);
  assert.match(ab.abrechnungGesperrt({ erster: '2027-01-07', abgerechnet: false, festpreis: null }, '2027-04-30', '2026-12-20')!, /laufenden Saison/);

  const annaId = await userId('anna');
  const wt = (d: string) => ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const L = { name: 'Test 2026/27', von: tag(-60), bis: tag(120), bestaetigen_bis: tag(-90), nachruecken_ab: tag(-80), annahme_tage: 7 };
  let r = await admin('POST', `${A}/abosaison`, { ...L, vorjahr_von: null, vorjahr_bis: null });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const do1 = tag([...Array(7).keys()].find((i) => wt(tag(i + 1)) === 4)! + 1);
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, description, preis, erstellt, assigned, platz, benutzer_id, quelle, text)
            select '9774000001', d::date, '18:00', '20:00', 'ANNA SPIELERIN', '3', 'Abo', 36, '2026-09-01', '', 'Halle', ${annaId}::uuid, 'PORTAL', 'Spielt mit Bert im Wechsel'
              from generate_series(${do1}::date, ${tag(110)}::date, interval '7 days') d`;
  r = await anna('GET', `${P}/abowunsch`);
  const fid = r.body.saisonen.find((s: any) => s.art === 'FOLGE').id as number;
  const zelle = (b: any, tagNr: number, von: number) => b.felder.find((f: any) => f.platz_id === halleId && f.wochentag === tagNr && f.von === von);
  const plan = async () => (await admin('GET', `${A}/aboplan?saison=${fid}`)).body;

  // bisher: Abrechnung der Verlängerung steht am laufenden Abo, Notiz und Abo-Nummer im Dialog
  let c = zelle(await plan(), 4, 1080);
  assert.equal(c.status, 'bisher');
  assert.deepEqual([c.abo.bid, c.notiz, c.abrechnung], ['9774000001', 'Spielt mit Bert im Wechsel', { einzel: false, sperre: null, ziel: { art: 'folge', bid: '9774000001' } }]);
  assert.equal((await admin('PUT', `${A}/aboplan/abrechnung`, { ziel: { art: 'folge', bid: '9774000001' }, einzel: true })).status, 200);
  assert.equal(zelle(await plan(), 4, 1080).abrechnung.einzel, true);
  assert.equal((await sql`select coalesce(status_abw, '') as s from tco.bookings_ch where bid = '9774000001'`)[0].s, '', 'das laufende Abo bleibt als Serie');
  // das laufende Abo selbst ist gesperrt; Mitglieder dürfen nichts davon
  r = await admin('PUT', `${A}/abos/9774000001/abrechnung`, { einzel: true });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /laufenden Saison/);
  assert.equal((await anna('PUT', `${A}/aboplan/abrechnung`, { ziel: { art: 'folge', bid: '9774000001' }, einzel: false })).status, 403);
  assert.ok(!JSON.stringify((await anna('GET', `${P}/abowunsch?saison=${fid}`)).body).includes('einzel'), 'Mitglieder sehen das Feld nie');

  // stille Reservierung: ohne Frist und ohne Nachricht – das Mitglied sieht nur „vergeben“
  const res = { saison_id: fid, platz_id: halleId, wochentag: 1, von: '10:00', bis: '11:00', art: 'RESERVIEREN', adrnr: BERT, einzel: true, mail: false };
  r = await admin('POST', `${A}/abowunsch/reservieren`, res);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /ohne Frist und ohne Nachricht/);
  const [rw] = await sql`select id, status, einzel from tco.abo_wunsch where saison_id = ${fid} and adrnr = ${BERT} and wochentag = 1`;
  assert.deepEqual([rw.status, rw.einzel], ['RESERVIERT', true]);
  assert.equal(zelle(await plan(), 1, 600).status, 'reserviert');
  const bertSicht = (await bert('GET', `${P}/abowunsch?saison=${fid}`)).body;
  assert.equal(zelle(bertSicht, 1, 600).status, 'vergeben');
  assert.ok(!bertSicht.meine.some((m: any) => m.id === rw.id), 'keine Karte für das Mitglied');
  // läuft nicht ab: der Lauf weit nach der Annahmefrist lässt sie stehen
  await withChange({ userId: null, username: 'test', action: 'ABO_LAUF' }, (tx) => import('../../modules/tco/server/platz/abowunsch.js').then((m) => m.aboLauf(tx, tag(40), { mail: false })));
  assert.equal((await sql`select status from tco.abo_wunsch where id = ${rw.id}`)[0].status, 'RESERVIERT');
  // in der laufenden Saison gibt es keine Einzelabrechnung
  r = await admin('POST', `${A}/abowunsch/reservieren`, { ...res, saison_id: (await sql`select id from tco.abo_saison where name = 'Test 2026/27'`)[0].id, wochentag: 2 });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nur in der Folgesaison/);
  // bestätigen: Abo wird angelegt, je Termin abgerechnet
  r = await admin('POST', `${A}/abowunsch/${rw.id}/reservierung`, { ja: true, mail: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [fw] = await sql`select status, abo_bid from tco.abo_wunsch where id = ${rw.id}`;
  assert.equal(fw.status, 'FREIGEGEBEN');
  assert.equal((await sql`select status_abw from tco.bookings_ch where bid = ${fw.abo_bid}`)[0].status_abw, '1');
  // gebuchtes Abo der Folgesaison: noch änderbar – in der Abo-Liste wie im Saisonplan
  c = zelle(await plan(), 1, 600);
  assert.deepEqual([c.status, c.abrechnung.einzel, c.abrechnung.sperre, c.abrechnung.ziel], ['abo', true, null, { art: 'abo', bid: fw.abo_bid }]);
  assert.equal((await admin('GET', `${A}/abos/${fw.abo_bid}/termine`)).body.abrechnung_sperre, null);
  assert.equal((await admin('PUT', `${A}/abos/${fw.abo_bid}/abrechnung`, { einzel: false })).status, 200);
  assert.equal((await sql`select status_abw from tco.bookings_ch where bid = ${fw.abo_bid}`)[0].status_abw, null);
  // Rechnungen verwalten: Umstellen auf Einzelabrechnung nicht mehr, sobald die Serie abgerechnet ist – dann ist auch das Feld gesperrt
  await sql`update tco.bookings set assigned = 'Y' where bid = ${fw.abo_bid}`;
  await assert.rejects(withChange({ userId: null, username: 'test', action: 'T' }, (tx) => aboEinzeln(tx, fw.abo_bid)), /schon abgerechnet/);
  assert.match((await admin('GET', `${A}/abos/${fw.abo_bid}/termine`)).body.abrechnung_sperre, /abgerechnet/);
  // ablehnen: Stunde frei
  r = await admin('POST', `${A}/abowunsch/reservieren`, { ...res, wochentag: 2, einzel: false });
  const [rw2] = await sql`select id from tco.abo_wunsch where saison_id = ${fid} and adrnr = ${BERT} and wochentag = 2`;
  assert.equal((await admin('POST', `${A}/abowunsch/${rw2.id}/reservierung`, { ja: false, mail: false })).status, 200);
  assert.equal(zelle(await plan(), 2, 600).status, 'frei');
  assert.equal((await admin('POST', `${A}/abowunsch/${rw2.id}/reservierung`, { ja: true, mail: false })).status, 400);
  // Verlauf der Stunde
  r = await admin('GET', `${A}/aboplan/verlauf?ids=${rw.id}&bids=${fw.abo_bid}`);
  assert.equal(r.status, 200);
  assert.ok(r.body.verlauf.some((v: any) => /reserviert \(ohne Frist\) → angenommen|→ freigegeben/.test(v.was)), JSON.stringify(r.body.verlauf));
  assert.ok(r.body.verlauf.some((v: any) => /Abrechnung: je Termin → als Serie/.test(v.was)), JSON.stringify(r.body.verlauf));

  // Start der Bestätigungsphase: die Verlängerung übernimmt die gewählte Abrechnung
  assert.equal((await admin('POST', `${A}/abosaison/${fid}/starten`, { mail: false })).status, 200);
  assert.equal((await sql`select einzel from tco.abo_wunsch where saison_id = ${fid} and vorjahr_bid = '9774000001'`)[0].einzel, true);

  // Serie buchen: je Termin nur außerhalb der laufenden Saison
  const serie = { von: '08:00', bis: '09:00', rhythmus: 'WOECHENTLICH', anzahl: 1, plaetze: [halleId], adrnr: BERT, ueberspringen: false, einzel: true };
  r = await admin('POST', `${P}/serie`, { ...serie, ab: tag(10), bis_datum: tag(30) });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nur für die Folgesaison/);
  r = await admin('POST', `${P}/serie`, { ...serie, ab: tag(130), bis_datum: tag(150) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const sbid = r.body.bids[0] as string;
  assert.equal((await sql`select status_abw from tco.bookings_ch where bid = ${sbid}`)[0].status_abw, '1');

  await sql`delete from tco.bookings_ch where bid in ('9774000001', ${fw.abo_bid}, ${sbid})`;
  await sql`delete from tco.bookings where bid in ('9774000001', ${fw.abo_bid}, ${sbid})`;
  await sql`delete from tco.abo_saison`;
  await sql`update tco.bookings set status = '3', description = substr(description, 9) where status = '2' and description like 'GEPARKT %'`;
});

test('Saisonplan: Freigabe zurücknehmen – Abo stornieren, wieder reservieren oder löschen (21.12.2026)', async () => {
  const L = { name: 'Test Rücknahme', von: tag(-60), bis: tag(120), bestaetigen_bis: tag(-90), nachruecken_ab: tag(-80), annahme_tage: 7 };
  let r = await admin('POST', `${A}/abosaison`, { ...L, vorjahr_von: null, vorjahr_bis: null });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const fid = (await anna('GET', `${P}/abowunsch`)).body.saisonen.find((s: any) => s.art === 'FOLGE').id as number;
  const zelle = async (tagNr: number, von: number) => (await admin('GET', `${A}/aboplan?saison=${fid}`)).body.felder.find((f: any) => f.platz_id === halleId && f.wochentag === tagNr && f.von === von);
  const res = { saison_id: fid, platz_id: halleId, wochentag: 4, von: '09:00', bis: '10:00', art: 'RESERVIEREN', adrnr: BERT, einzel: true, mail: false };
  assert.equal((await admin('POST', `${A}/abowunsch/reservieren`, res)).status, 200);
  const [rw] = await sql`select id from tco.abo_wunsch where saison_id = ${fid} and adrnr = ${BERT} and wochentag = 4`;
  const bestaetigen = async () => {
    assert.equal((await admin('POST', `${A}/abowunsch/${rw.id}/reservierung`, { ja: true, mail: false })).status, 200);
    return (await sql`select abo_bid from tco.abo_wunsch where id = ${rw.id}`)[0].abo_bid as string;
  };
  const zurueck = (body: object) => admin('POST', `${A}/abowunsch/${rw.id}/zuruecknehmen`, body);
  assert.equal((await zurueck({ ziel: 'RESERVIERT' })).status, 400, 'nur freigegebene');

  // auf Reservierung umstellen: Abo storniert (ohne Festbetrag/Einzelabrechnung), Eintrag still reserviert, Stunde nicht frei
  const bid1 = await bestaetigen();
  assert.equal((await anna('POST', `${A}/abowunsch/${rw.id}/zuruecknehmen`, { ziel: 'RESERVIERT' })).status, 403);
  r = await zurueck({ ziel: 'RESERVIERT', grund: 'falsche Stunde' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /wieder reserviert/);
  assert.deepEqual((await sql`select distinct status, storno_grund from tco.bookings where bid = ${bid1}`).map((x) => [x.status, x.storno_grund]), [['2', 'falsche Stunde']]);
  assert.equal((await sql`select count(*)::int as n from tco.bookings_ch where bid = ${bid1}`)[0].n, 0);
  const [w1] = await sql`select status, abo_bid, einzel from tco.abo_wunsch where id = ${rw.id}`;
  assert.deepEqual([w1.status, w1.abo_bid, w1.einzel], ['RESERVIERT', null, true]);
  assert.equal((await zelle(4, 540)).status, 'reserviert');

  // abgerechnete Termine sperren die Rücknahme
  const bid2 = await bestaetigen();
  await sql`update tco.bookings set assigned = 'Y' where bid = ${bid2}`;
  r = await zurueck({ ziel: 'LOESCHEN' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /abgerechnet/);
  await sql`update tco.bookings set assigned = '' where bid = ${bid2}`;

  // löschen: Abo storniert, Stunde wieder frei
  r = await zurueck({ ziel: 'LOESCHEN' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /wieder frei/);
  assert.equal((await sql`select count(*)::int as n from tco.bookings where bid = ${bid2} and status = '3'`)[0].n, 0);
  assert.equal((await sql`select status from tco.abo_wunsch where id = ${rw.id}`)[0].status, 'ABGELEHNT');
  assert.equal((await zelle(4, 540)).status, 'frei');

  await sql`delete from tco.bookings where bid in (${bid1}, ${bid2})`;
  await sql`delete from tco.abo_saison`;
});

test('Arbeitsvorrat Kassenwart: Upload mit Folgeaktion „Überweisung an Einreicher“ – Gruppe mit Dokumenten, erledigen', async () => {
  const { withChange } = await import('../src/db.js');
  const { uploadMerken, istUeberweisungEinreicher } = await import('../../modules/tco/server/upload/logik.js');
  assert.deepEqual([istUeberweisungEinreicher('Überweisung an Einreicher'), istUeberweisungEinreicher('Bezahlen')], [true, false]);
  await withChange({ userId: null, username: 'test', action: 'UPLOAD' }, async (tx) => {
    await uploadMerken(tx, { dok_id: 4711, titel: 'Bälle Sport Müller', datei: 'baelle.pdf', folgeaktion: 'Überweisung an Einreicher', einreicher: 'Anna Spielerin' });
    await uploadMerken(tx, { dok_id: null, titel: '', datei: 'netz.pdf', folgeaktion: 'Überweisung an Einreicher', einreicher: 'Bert Spieler' });
    await uploadMerken(tx, { dok_id: 4712, titel: 'Stromrechnung', datei: 'strom.pdf', folgeaktion: 'Bezahlen', einreicher: 'Bert Spieler' });
    await uploadMerken(tx, { dok_id: 4713, titel: 'Ablage', datei: 'x.pdf', folgeaktion: '', einreicher: 'Bert Spieler' });
  });
  const A = '/api/m/tco/dashboard/arbeitsvorrat';
  let r = await admin('GET', A);
  const g = r.body.find((a: any) => a.key === 'UPLOAD_UEBERWEISUNG');
  assert.equal(g.bereich, 'Kassenwart');
  assert.match(g.titel, /^2 neue Dokumente: Überweisung an Einreicher/);
  assert.deepEqual(g.kinder.map((k: any) => k.titel), ['Überweisung an Anna Spielerin: Bälle Sport Müller', 'Überweisung an Bert Spieler: netz.pdf']);
  assert.match(g.kinder[0].text, /Dokument 4711/);
  // Zahlungsdaten und QR-Code: Bankverbindung des Einreichers aus dem Mitgliederstamm
  assert.deepEqual(g.kinder.map((k: any) => typeof k.zahlung?.id), ['number', 'number']);
  const Z = `${A}/upload-zahlung/${g.kinder[0].zahlung.id}`;
  assert.equal((await anna('GET', Z)).status, 403);
  let z = await admin('GET', Z);
  assert.equal(z.status, 200, JSON.stringify(z.body));
  assert.ok('qr' in z.body && 'empfaenger' in z.body && z.body.titel === 'Bälle Sport Müller');
  // Einreicher mit Benutzer und Bankverbindung im Mitgliederstamm
  const [einreicher] = await sql`insert into core.users (username, display_name, password_hash) values ('vera.vorstand', 'Vera Vorstand', 'x') returning id`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, iban1, bic1, bank1) values ('0000009901', 'Vera', 'Vorstand', '2010-01-01', 'DE89 3704 0044 0532 0130 00', 'COBADEFFXXX', 'Commerzbank')`;
  await sql`insert into tco.mitgliedera (adrnr) values ('0000009901') on conflict (adrnr) do nothing`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) values (${einreicher.id}, '0000009901') on conflict (benutzer_id) do update set adrnr = excluded.adrnr`;
  await withChange({ userId: null, username: 'test', action: 'UPLOAD' }, async (tx) => {
    await uploadMerken(tx, { dok_id: 4720, titel: 'Pokale Sporthaus', datei: 'pokale.pdf', folgeaktion: 'Überweisung an Einreicher', einreicher: 'Vera Vorstand', benutzer_id: einreicher.id });
  });
  const [vf] = await sql`select id from tco.upload_folge where dok_id = 4720`;
  z = await admin('GET', `${A}/upload-zahlung/${vf.id}`);
  assert.equal(z.status, 200, JSON.stringify(z.body));
  assert.deepEqual([z.body.empfaenger, z.body.iban, z.body.iban_text, z.body.bic, z.body.betrag, z.body.zweck],
    ['Vera Vorstand', 'DE89370400440532013000', 'DE89 3704 0044 0532 0130 00', 'COBADEFFXXX', null, 'Erstattung Pokale Sporthaus']);
  assert.equal(z.body.epc, 'BCD\n002\n1\nSCT\nCOBADEFFXXX\nVera Vorstand\nDE89370400440532013000\n\n\n\nErstattung Pokale Sporthaus');
  assert.match(z.body.qr, /^data:image\/png;base64,/);
  z = await admin('GET', `${A}/upload-zahlung/${vf.id}?betrag=1.249,90&zweck=${encodeURIComponent('Pokale Vereinsmeisterschaft')}`);
  assert.deepEqual([z.body.betrag, z.body.hinweis], [1249.9, null]);
  assert.equal(z.body.epc, 'BCD\n002\n1\nSCT\nCOBADEFFXXX\nVera Vorstand\nDE89370400440532013000\nEUR1249.90\n\n\nPokale Vereinsmeisterschaft');
  assert.equal((await admin('GET', `${A}/upload-zahlung/${vf.id}?betrag=abc`)).status, 400);
  assert.equal((await admin('GET', `${A}/upload-zahlung/999999`)).status, 404);
  // ungültige IBAN: Daten ja, QR-Code nein
  await sql`update tco.mitglieder set iban1 = 'DE00123' where adrnr = '0000009901'`;
  z = await admin('GET', `${A}/upload-zahlung/${vf.id}`);
  assert.deepEqual([z.body.qr, z.body.empfaenger], [null, 'Vera Vorstand']);
  assert.match(z.body.hinweis, /IBAN im Mitgliederstamm ist ungültig/);
  // Einreicher ohne Portal-Benutzer: über den Namen des Mitglieds; sonst von Hand gewähltes Mitglied (Live-Suche)
  await sql`update tco.mitglieder set iban1 = 'DE89370400440532013000' where adrnr = '0000009901'`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, iban1) values ('0000009902', 'Karl', 'Kasse', '2010-01-01', 'DE02120300000000202051')`;
  await withChange({ userId: null, username: 'test', action: 'UPLOAD' }, async (tx) => {
    await uploadMerken(tx, { dok_id: 4721, titel: 'Netze', datei: 'netze.pdf', folgeaktion: 'Überweisung an Einreicher', einreicher: 'Kasse, Karl' });
    await uploadMerken(tx, { dok_id: 4722, titel: 'Linien', datei: 'linien.pdf', folgeaktion: 'Überweisung an Einreicher', einreicher: 'Niemand Bekannt' });
  });
  const [kf] = await sql`select id from tco.upload_folge where dok_id = 4721`;
  const [nf] = await sql`select id from tco.upload_folge where dok_id = 4722`;
  z = await admin('GET', `${A}/upload-zahlung/${kf.id}`);
  assert.deepEqual([z.body.empfaenger, z.body.adrnr, z.body.iban], ['Karl Kasse', '0000009902', 'DE02120300000000202051'], 'Name des Mitglieds genügt');
  z = await admin('GET', `${A}/upload-zahlung/${nf.id}`);
  assert.deepEqual([z.body.empfaenger, z.body.qr], [null, null]);
  assert.match(z.body.hinweis, /keinem Mitglied eindeutig zuordnen – bitte das Mitglied wählen/);
  z = await admin('GET', `${A}/upload-zahlung/${nf.id}?adrnr=0000009901`);
  assert.deepEqual([z.body.empfaenger, z.body.adrnr, z.body.einreicher], ['Vera Vorstand', '0000009901', 'Niemand Bekannt']);
  assert.match(z.body.qr, /^data:image\/png;base64,/);
  assert.equal((await admin('GET', `${A}/upload-zahlung/${nf.id}?adrnr=0000000000`)).status, 404);
  const suche = await admin('GET', '/api/m/tco/fi/ueberweisungen/mitglieder?q=kas%20karl');
  assert.equal(suche.status, 200, JSON.stringify(suche.body));
  assert.deepEqual(suche.body.map((m: any) => [m.adrnr, m.name]), [['0000009902', 'Karl Kasse']]);
  assert.deepEqual((await admin('GET', '/api/m/tco/fi/ueberweisungen/mitglieder?q=')).body, []);
  assert.equal((await anna('GET', '/api/m/tco/fi/ueberweisungen/mitglieder?q=karl')).status, 403);
  await sql`delete from tco.upload_folge where dok_id in (4720, 4721, 4722)`;
  assert.equal((await anna('POST', `${A}/upload-erledigt`, g.kinder[0].erledigen.body)).status, 403);
  assert.equal((await admin('POST', `${A}/upload-erledigt`, g.kinder[0].erledigen.body)).status, 200);
  r = await admin('GET', A);
  assert.match(r.body.find((a: any) => a.key === 'UPLOAD_UEBERWEISUNG').titel, /^1 neues Dokument/);
  assert.equal((await admin('POST', `${A}/upload-erledigt`, {})).status, 200);
  assert.ok(!(await admin('GET', A)).body.some((a: any) => a.key === 'UPLOAD_UEBERWEISUNG'));
  assert.equal((await sql`select count(*)::int as n from tco.upload_folge where erledigt_am is null`)[0].n, 1, 'andere Folgeaktionen bleiben unberührt');
  await sql`delete from tco.upload_folge`;
});

test('Platz buchen für die Familie: Rechnung an die Person bzw. ihren abweichenden Zahler, nur für die eigene Familie', async () => {
  // Vera zahlt selbst; Kai zahlt über Vera. Gerd zahlt selbst, Lea zahlt über Gerd – Vera und Gerd sind als Familie verknüpft.
  const VERA = '0000000421', KAI = '0000000422', GERD = '0000000423', LEA = '0000000424';
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, adrnrkih) values
    (${VERA}, 'Vera', 'Volley', '2020-01-01', null), (${KAI}, 'Kai', 'Volley', '2020-01-01', ${VERA}),
    (${GERD}, 'Gerd', 'Grundlinie', '2020-01-01', null), (${LEA}, 'Lea', 'Grundlinie', '2020-01-01', ${GERD})`;
  await sql`insert into tco.familienverknuepfungen (adrnr_a, adrnr_b) values (${VERA}, ${GERD})`;
  for (const [u, a] of [['vera', VERA], ['kai', KAI]] as const) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['SPIELER'] })).status, 200);
    await sql`insert into tco.mitgliedera (adrnr) values (${a}) on conflict (adrnr) do nothing`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) values (${await userId(u)}, ${a}) on conflict (benutzer_id) do update set adrnr = excluded.adrnr`;
  }
  const vera = await anmelden('vera'), kai = await anmelden('kai');
  let r = await admin('POST', `${A}/plaetze`, { ...HALLE, name: 'Familienhalle', aliase: '', sort: 9 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const platz = r.body.id as number;
  const d = tag(5);
  const buchung = async (bid: string) => (await sql`select kunde, spieler, text, benutzer_id::text as benutzer from tco.bookings where bid = ${bid}`)[0];

  // Auswahl „Für wen?“: ich zuerst, dann die Familie – mit dem Namen, an den die Rechnung geht
  r = await vera('GET', `${P}/tag?datum=${d}`);
  assert.deepEqual(r.body.personen, [
    { adrnr: VERA, name: 'Vera Volley', ich: true, rechnung: 'Vera Volley' },
    { adrnr: KAI, name: 'Kai Volley', ich: false, rechnung: 'Vera Volley' },
    { adrnr: GERD, name: 'Gerd Grundlinie', ich: false, rechnung: 'Gerd Grundlinie' },
    { adrnr: LEA, name: 'Lea Grundlinie', ich: false, rechnung: 'Gerd Grundlinie' },
  ]);

  // für mich: wie bisher
  r = await vera('POST', `${P}/buchungen`, { platz_id: platz, datum: d, von: '08:00', bis: '09:00', text: 'Einzel' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await buchung(r.body.bid), { kunde: 'VERA VOLLEY', spieler: null, text: 'Einzel', benutzer: await userId('vera') });

  // für das eigene Kind (zahlt über mich): Rechnung an mich
  r = await vera('POST', `${P}/buchungen`, { platz_id: platz, datum: d, von: '09:00', bis: '10:00', text: 'mit Trainer', fuer: KAI });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /gebucht für Kai Volley – die Rechnung geht an Vera Volley\.$/);
  const kaiBid = r.body.bid as string;
  assert.deepEqual(await buchung(kaiBid), { kunde: 'VERA VOLLEY', spieler: 'Kai Volley', text: 'für Kai Volley – mit Trainer', benutzer: await userId('vera') });

  // für das Kind des anderen Zahlers: Rechnung an dessen Zahler; für den anderen Zahler selbst: Rechnung an ihn
  r = await vera('POST', `${P}/buchungen`, { platz_id: platz, datum: d, von: '10:00', bis: '11:00', fuer: LEA });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await buchung(r.body.bid), { kunde: 'GERD GRUNDLINIE', spieler: 'Lea Grundlinie', text: 'für Lea Grundlinie', benutzer: await userId('vera') });
  r = await vera('POST', `${P}/buchungen`, { platz_id: platz, datum: d, von: '11:00', bis: '12:00', fuer: GERD });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /gebucht für Gerd Grundlinie\.$/);
  assert.deepEqual(await buchung(r.body.bid), { kunde: 'GERD GRUNDLINIE', spieler: 'Gerd Grundlinie', text: 'für Gerd Grundlinie', benutzer: await userId('vera') });

  // nicht für Fremde
  r = await vera('POST', `${P}/buchungen`, { platz_id: platz, datum: d, von: '12:00', bis: '13:00', fuer: BERT });
  assert.equal(r.status, 403);
  assert.match(r.body.message, /gehört nicht zu deiner Familie/);

  // wer selbst über jemanden zahlt, bucht für sich – die Rechnung geht an den Zahler
  r = await kai('POST', `${P}/buchungen`, { platz_id: platz, datum: d, von: '12:00', bis: '13:00' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /gebucht – die Rechnung geht an Vera Volley\.$/);
  assert.deepEqual(await buchung(r.body.bid), { kunde: 'VERA VOLLEY', spieler: 'Kai Volley', text: 'für Kai Volley', benutzer: await userId('kai') });

  // die Buchung gehört dem, der gebucht hat: er sieht und ändert sie – „für …“ bleibt an der Notiz stehen
  const belegt = (await vera('GET', `${P}/tag?datum=${d}`)).body.plaetze.find((p: { id: number }) => p.id === platz).belegt as { von: string; eigen: boolean }[];
  assert.deepEqual(belegt.map((b) => [b.von, b.eigen]), [['08:00', true], ['09:00', true], ['10:00', true], ['11:00', true], ['12:00', false]]);
  r = await vera('PUT', `${P}/buchungen/${kaiBid}`, { platz_id: platz, datum: d, von: '13:00', bis: '14:00', text: 'ohne Trainer' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await buchung(kaiBid), { kunde: 'VERA VOLLEY', spieler: 'Kai Volley', text: 'für Kai Volley – ohne Trainer', benutzer: await userId('vera') });
  r = await vera('PUT', `${P}/buchungen/${kaiBid}`, { platz_id: platz, datum: d, von: '13:00', bis: '14:00', text: 'für Kai Volley – ohne Trainer' });
  assert.equal((await buchung(kaiBid)).text, 'für Kai Volley – ohne Trainer', 'unverändert gesichert: kein doppeltes „für …“');
  assert.equal((await kai('DELETE', `${P}/buchungen/${kaiBid}`)).status, 404, 'das Kind storniert die Buchung der Mutter nicht');

  await sql`delete from tco.bookings where platz = 'Familienhalle'`;
  await sql`delete from tco.plaetze where id = ${platz}`;
  await sql`delete from tco.familienverknuepfungen where adrnr_a = ${VERA}`;
  await sql`delete from tco.mitgliedera where adrnr in (${VERA}, ${KAI})`;
  await sql`delete from tco.mitglieder where adrnr in (${VERA}, ${KAI}, ${GERD}, ${LEA})`;
});

test('Meine Rechnungen: die aktuelle Rechnung kommt mit allen Positionen als Baum, frühere ohne', async () => {
  const { KEY_ABO, KEY_EINZEL } = await import('../../modules/tco/server/halle/preis.js');
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, adrnr, betrag, status, angelegt_am) values
    ('2026_981', 2026, 901, 'BAUM TEST', ${ANNA}, 105, '1', '2026-10-30'), ('2026_900', 2026, 900, 'BAUM TEST', ${ANNA}, 50, '4', '2026-03-01'),
    ('2026_902', 2026, 902, 'FREMD', ${BERT}, 77, '1', '2026-10-30')`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, time_start, time_ende, dauer, prod_key, preis, description) values
    ('2026_981', 1, 'BAUM-ABO', null, '18:00', '19:00', '120', ${KEY_ABO[0]}, 60, null),
    ('2026_981', 2, 'BAUM-E1', '2026-10-05', '10:00', '11:00', '60', ${KEY_EINZEL[0]}, 20, null),
    ('2026_981', 3, 'BAUM-E2', '2026-10-12', '10:00', '11:30', '90', ${KEY_EINZEL[0]}, 30, null),
    ('2026_981', 4, null, null, null, null, '1', '093', -5, 'Kulanz'),
    ('2026_900', 1, 'BAUM-ALT', '2026-02-01', '10:00', '11:00', '60', ${KEY_EINZEL[0]}, 50, null),
    ('2026_902', 1, 'BAUM-FREMD', '2026-10-01', '10:00', '11:00', '60', ${KEY_EINZEL[0]}, 77, null)`;
  try {
    const r = await anna('GET', `${P}/rechnungen`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const rg = (nr: string) => r.body.rechnungen.find((x: { rgnr: string }) => x.rgnr === nr);
    assert.equal(rg('2026_902'), undefined, 'fremde Rechnung nicht sichtbar');
    assert.equal(rg('2026_900').baum, undefined, 'frühere Rechnung ohne Baum');
    const baum = rg('2026_981').baum as { titel: string; summe: number; positionen: { text: string; menge: string; betrag: number }[] }[];
    assert.deepEqual(baum.map((g) => [g.titel, g.positionen.length, g.summe]), [['Abo', 1, 60], ['Einzelbuchungen', 2, 50], ['Weitere Positionen', 1, -5]]);
    assert.equal(baum.reduce((s, g) => s + g.summe, 0), rg('2026_981').betrag, 'die Gruppen ergeben den Rechnungsbetrag');
    assert.match(baum[1].positionen[1].text, /12\.10\.2026.*10:00 - 11:30 Uhr/);
    assert.match(baum[1].positionen[1].menge, /^1,5 Std\. × 20,00 €$/);
    assert.equal(baum[2].positionen[0].text, 'Kulanz');
    assert.equal(JSON.stringify(baum).includes('konto'), false, 'keine Kontierung für das Mitglied');
  } finally {
    await sql`delete from tco.rgpos where rgnr_txt in ('2026_900', '2026_981', '2026_902')`;
    await sql`delete from tco.rgkopf where rgnr_txt in ('2026_900', '2026_981', '2026_902')`;
  }
});

test('EP3-Import: Duplikate werden storniert übernommen – der Bestand im Portal bleibt', async () => {
  const { ep3Importieren } = await import('../../modules/tco/server/halle/ep3.js');
  const d = tag(61), e = tag(62);
  // Bestand: Abo-Termin 10–11 Uhr (wie eine in EP3 verschobene Serie, deren alte Termine abgerechnet stehen blieben)
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz, assigned) values
            ('0000009301', ${d}, '10:00', '11:00', 'YURI DUP', '3', 'Dup-Halle', 'Y'),
            ('0000009302', ${e}, '18:00', '19:00', 'OHNE PLATZ', '1', null, '')`;
  const csv = 'BID;DATUM;TIME_START;TIME_ENDE;KUNDE;TEXT;STATUS;PREIS;PLATZ\n'
    + `9390;${d};10:00;11:00;Yuri Dup;;subscription;0;Dup-Halle\n`       // gleiche Zeit, gleicher Platz → Duplikat
    + `9391;${d};10:30;11:30;Anna Anders;;single;0;Dup-Halle\n`         // überschneidet → Duplikat (anderer Kunde, gleicher Platz)
    + `9392;${d};10:00;11:00;Yuri Dup;;single;0;Dup-Platz-2\n`          // anderer Platz → kein Duplikat
    + `9393;${d};11:00;12:00;Yuri Dup;;single;0;Dup-Halle\n`            // schließt direkt an → kein Duplikat
    + `9394;${e};18:00;19:00;Ohne Platz;;single;0;\n`                  // ohne Platz → nie Duplikat (könnte ein anderer Platz sein)
    + `9395;${e};18:00;19:00;Jemand Anderes;;single;0;Dup-Halle\n`      // Bestand ohne Platz → kein Duplikat
    + `9396;${d};10:00;11:00;Yuri Dup;;cancelled;0;Dup-Halle\n`;        // storniert in EP3 → bleibt einfach storniert
  const imp = await sql.begin((tx) => ep3Importieren(tx as never, csv));
  assert.match(imp.text, /2 Duplikate storniert \(Termin im Portal schon belegt\)/);
  assert.deepEqual(imp.details?.filter((x) => x.art === 'Duplikat storniert').map((x) => x.text.match(/Buchung (\d+), belegt durch (\d+)/)?.slice(1)),
    [['9390', '9301'], ['9391', '9301']]);
  const st = Object.fromEntries((await sql`select bid, status, storno_portal is not null as sp, storno_grund from tco.bookings where bid like '00000093%' order by bid`)
    .map((r) => [r.bid.replace(/^0+/, ''), [r.status, r.sp, r.storno_grund ? 'Grund' : '']]));
  assert.deepEqual(st, {
    9301: ['3', false, ''], 9302: ['1', false, ''],
    9390: ['2', true, 'Grund'], 9391: ['2', true, 'Grund'], 9392: ['1', false, ''], 9393: ['1', false, ''],
    9394: ['1', false, ''], 9395: ['1', false, ''], 9396: ['2', false, ''],
  });
  // ein erneuter Import lässt die Duplikate storniert und den Bestand unverändert
  await sql.begin((tx) => ep3Importieren(tx as never, csv));
  assert.deepEqual((await sql`select bid from tco.bookings where bid like '00000093%' and status = '2' order by bid`).map((r) => r.bid.replace(/^0+/, '')), ['9390', '9391', '9396']);
  assert.equal((await sql`select status from tco.bookings where bid = '0000009301'`)[0].status, '3');
});
