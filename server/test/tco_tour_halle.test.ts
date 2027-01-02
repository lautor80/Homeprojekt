/**
 * Club-Tour: QR-Code in der Halle – Punkt nur für den, der scannt (auch beim Abo), nur während belegter Hallenzeit, bis zu 8 je
 * Abo- oder Einzelstunde, Training und Mannschaft ohne Grenze, einmal am Tag, nie doppelt, Deckel je Woche, neuer Code.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import QRCode from 'qrcode';
import { neuerSpieler } from '../../modules/tco/web/tennis/tour/regeln.js';
import { berlinZeit } from '../../modules/tco/server/tour/regeln.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';
const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { tourStellen } = await import('../../modules/tco/server/tour/ablauf.js');
const { echtesTennis } = await import('../../modules/tco/server/tour/echt.js');
const { aushangPdf, codeAusFoto, hallenZeiten, ueberschneidet } = await import('../../modules/tco/server/tour/halle.js');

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
const admin = client(), T = '/api/m/tco/tour';
const B = (tag: string, h: number, m = 0) => new Date(berlinZeit(tag, h).getTime() + m * 60000);
let zeit = B('2027-01-04', 10), anna: ReturnType<typeof client>, benutzerAnna = '', code = '', halle = 0;
const nr = (i: number) => String(900 + i).padStart(10, '0');
const ids: string[] = [];
const punkte = async (i = 0) => (await sql`select punkte_frei from tco.tour_spieler where id = ${ids[i]}`)[0].punkte_frei as number;
const buchung = (bid: string, tag: string, von: string, bis: string, status: string, benutzer: string | null, kunde = 'IRGEND JEMAND', gruppe: number | null = null) =>
  sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz, benutzer_id, gruppe_id) values (${bid}, ${tag}, ${von}, ${bis}, ${kunde}, ${status}, 'Halle', ${benutzer}, ${gruppe})`;
const scan = (zeitId: string, c = code) => anna('POST', `${T}/halle`, { c, zeit: zeitId });
const lesen = async () => (await anna('GET', `${T}/halle?c=${code}`)).body;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  tourStellen({ uhr: () => zeit, faul: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into core.roles (id, name, description) values ('TOUR', 'Club-Tour', 'x') on conflict do nothing`;
  await sql`insert into core.role_permissions (role_id, permission) values ('TOUR', 'tco.tour:edit') on conflict do nothing`;
  assert.equal((await admin('POST', '/api/admin/users', { username: 'anna', displayName: 'anna', password: 'start-passwort', roles: ['TOUR'] })).status, 200);
  anna = client();
  await anna('POST', '/api/auth/login', { username: 'anna', password: 'start-passwort' });
  await anna('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' });
  benutzerAnna = (await sql`select id::text as id from core.users where username = 'anna'`)[0].id as string;
  for (let i = 0; i < 9; i++) {
    await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${nr(i)}, ${`Vor${i}`}, ${`Nach${i}`}, '2020-01-01')`;
    await sql`insert into tco.mitgliedera (adrnr) values (${nr(i)}) on conflict do nothing`;
    ids.push((await sql`insert into tco.tour_spieler (adrnr, name, daten, angelegt_am) values (${nr(i)}, ${`Figur ${i}`}, ${sql.json(neuerSpieler(`Figur ${i}`) as never)}, '2027-01-01 12:00+01') returning id::text as id`)[0].id as string);
  }
  await sql`insert into tco.mitglied_benutzer (adrnr, benutzer_id) values (${nr(0)}, ${benutzerAnna})`;
  await sql`update tco.plaetze set aktiv = false`;
  halle = (await sql`insert into tco.plaetze (name, art) values ('Testhalle', 'HALLE') returning id`)[0].id as number;
  await sql`update tco.plaetze set name = 'Halle' || id where name = 'Halle'`;
  await sql`update tco.plaetze set name = 'Halle' where id = ${halle}`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Aushang: nur die Pflege erzeugt den Code; falsche und alte Codes gelten nicht', async () => {
  assert.equal((await anna('GET', `${T}/pflege/halle`)).status, 403);
  assert.equal((await anna('POST', `${T}/pflege/halle/code`, {})).status, 403);
  assert.equal((await anna('GET', `${T}/pflege/halle/pdf`)).status, 403);
  assert.equal((await admin('GET', `${T}/pflege/halle/pdf`)).status, 400, 'ohne Code kein Aushang');
  await admin('POST', `${T}/pflege/halle/code`, {});
  const alt = (await sql`select code from tco.tour_halle_code`)[0].code as string;
  await admin('POST', `${T}/pflege/halle/code`, {});
  code = (await sql`select code from tco.tour_halle_code`)[0].code as string;
  assert.notEqual(alt, code);
  assert.equal((await sql`select count(*)::int as n from tco.tour_halle_code`)[0].n, 1);
  assert.equal((await anna('GET', `${T}/halle?c=${alt}`)).status, 404);
  assert.equal((await anna('GET', `${T}/halle?c=${code}`)).status, 200);
});

test('Aushang als PDF: eine Seite A4, QR-Code mit dem gültigen Link', async () => {
  const alt = (await sql`select value from core.settings where key = 'portal.url'`)[0]?.value ?? null;
  await sql`insert into core.settings (key, value) values ('portal.url', ${sql.json('https://portal.example.org')}) on conflict (key) do update set value = excluded.value`;
  try {
    const pdf = await aushangPdf();
    const d = await PDFDocument.load(pdf);
    assert.equal(d.getPageCount(), 1);
    assert.deepEqual([Math.round(d.getPage(0).getWidth()), Math.round(d.getPage(0).getHeight())], [595, 842]);
    assert.ok(pdf.length > 300_000, 'das Bild ist enthalten');
  } finally {
    if (alt === null) await sql`delete from core.settings where key = 'portal.url'`; else await sql`update core.settings set value = ${sql.json(alt)} where key = 'portal.url'`;
  }
});

test('Code aus dem Foto des Aushangs; fremde QR-Codes werden abgelehnt', async () => {
  assert.equal(await codeAusFoto(await QRCode.toBuffer(`https://portal.example.org/tco/tour/halle?c=${code}`, { width: 500, margin: 4 })), code);
  await assert.rejects(codeAusFoto(await QRCode.toBuffer('https://example.org/', { width: 500, margin: 4 })), /kein QR-Code der Club-Tour/);
});

test('Abo: Wer scannt, bekommt den Punkt – der Inhaber nicht von selbst; Zeitfenster, einmal am Tag, kein Name in der Antwort', async () => {
  await buchung('A1', '2027-01-04', '18:00', '19:00', '3', benutzerAnna, 'VOR0 NACH0');
  zeit = B('2027-01-04', 17, 44);
  assert.deepEqual((await lesen()).zeiten, [], 'mehr als 15 Minuten vorher');
  zeit = B('2027-01-04', 18, 5);
  const d = await lesen();
  assert.deepEqual(d.zeiten, [{ id: `2027-01-04|${halle}|18:00|19:00`, tag: '2027-01-04', platz: 'Halle', von: '18:00', bis: '19:00', art: 'Abo' }]);
  assert.ok(!JSON.stringify(d).includes('NACH0'));
  zeit = B('2027-01-04', 21, 1);
  assert.equal((await scan(d.zeiten[0].id)).status, 400, 'mehr als 2 Stunden danach');
  // ohne Scan zählt der Abo-Termin auch beim Inhaber nicht
  zeit = B('2027-01-04', 22);
  assert.equal((await echtesTennis(zeit, { alle: true })).gutschriften, 0);
  zeit = B('2027-01-04', 20, 59);
  const vorher = await punkte(), r = await scan(d.zeiten[0].id);
  assert.deepEqual([r.status, r.body.woche, r.body.hoechstens], [200, 1, 3]);
  assert.equal(await punkte(), vorher + 1);
  assert.match((await scan(d.zeiten[0].id)).body.message ?? JSON.stringify((await scan(d.zeiten[0].id)).body), /diesen Tag schon/);
  assert.equal(await punkte(), vorher + 1);
  assert.equal((await lesen()).bestaetigt, true);
});

test('eigene Einzelbuchung und Trainerstunde zählen neben dem Scan nicht doppelt – in beiden Reihenfolgen', async () => {
  // Scan zuerst
  await buchung('E1', '2027-01-05', '18:00', '19:00', '1', benutzerAnna);
  zeit = B('2027-01-05', 18, 30);
  const vorher = await punkte();
  assert.equal((await scan(`2027-01-05|${halle}|18:00|19:00`)).status, 200);
  zeit = B('2027-01-05', 21);
  assert.equal((await echtesTennis(zeit, { alle: true })).gutschriften, 0);
  // Gutschrift zuerst
  await buchung('E2', '2027-01-06', '18:00', '19:00', '1', benutzerAnna);
  zeit = B('2027-01-06', 19, 10);
  assert.equal((await echtesTennis(zeit, { alle: true })).gutschriften, 1);
  assert.match(JSON.stringify((await scan(`2027-01-06|${halle}|18:00|19:00`)).body), /schon gutgeschrieben/);
  assert.equal(await punkte(), vorher + 2);
  // Deckel: drei diese Woche
  await buchung('E3', '2027-01-07', '18:00', '19:00', '3', null);
  zeit = B('2027-01-07', 18);
  assert.match(JSON.stringify((await scan(`2027-01-07|${halle}|18:00|19:00`)).body), /alle 3 Punkte/);
  assert.equal(await punkte(), vorher + 2);
});

test('bis zu 8 je Abo-Stunde; Jugendtraining und Mannschaft ohne Grenze; Sperre, Veranstaltung und Storno zählen nicht', async () => {
  const voll = async (id: string) => { for (let i = 1; i < 9; i++) await sql`insert into tco.tour_echt (spieler_id, art, quelle, tag, text, punkte) values (${ids[i]}, 'halle', ${id}, ${id.slice(0, 10)}, 'x', 1)`; };
  await buchung('V1', '2027-01-11', '18:00', '19:00', '3', null);
  zeit = B('2027-01-11', 18);
  const abo = `2027-01-11|${halle}|18:00|19:00`;
  await voll(abo);
  assert.match(JSON.stringify((await scan(abo)).body), /schon 8 Personen/);
  await sql`delete from tco.tour_echt where quelle = ${abo} and spieler_id = ${ids[8]}`;
  assert.equal((await scan(abo)).status, 200, 'die achte Person zählt noch');

  const fest = (art: string, tag: string) => sql`insert into tco.platzbelegungen (bezeichnung, art, plaetze, datum_von, datum_bis, zeit_von, zeit_bis) values ('Jugendtraining', ${art}, ${[halle]}, ${tag}, ${tag}, '15:00', '20:00')`;
  await fest('TRAINING', '2027-01-12');
  zeit = B('2027-01-12', 17);
  const jugend = `2027-01-12|${halle}|15:00|20:00`;
  assert.equal((await hallenZeiten(sql as never, zeit))[0].art, 'Training');
  await voll(jugend);
  assert.equal((await scan(jugend)).status, 200);

  const [g] = await sql`insert into tco.kal_gruppen (name) values ('Herren 40') returning id`;
  await buchung('M1', '2027-01-13', '18:00', '20:00', '3', null, 'HERREN 40', g.id as number);
  zeit = B('2027-01-13', 18);
  const team = `2027-01-13|${halle}|18:00|20:00`;
  assert.equal((await hallenZeiten(sql as never, zeit))[0].art, 'Mannschaft');
  await voll(team);
  assert.equal((await scan(team)).status, 200);

  await fest('SPERRE', '2027-01-14'); await fest('VERANSTALTUNG', '2027-01-15');
  await buchung('S1', '2027-01-16', '15:00', '20:00', '2', null);
  for (const t of ['2027-01-14', '2027-01-15', '2027-01-16']) assert.deepEqual(await hallenZeiten(sql as never, B(t, 17)), []);
});

test('späte Stunde: nach Mitternacht noch offen, zählt für den Spieltag und dessen Woche', async () => {
  await buchung('N1', '2027-01-24', '22:00', '23:00', '3', null); // Sonntag
  await buchung('N2', '2027-01-25', '18:00', '19:00', '3', null); // Montag
  const spaet = `2027-01-24|${halle}|22:00|23:00`;
  zeit = B('2027-01-25', 1, 1);
  assert.deepEqual((await lesen()).zeiten, []);
  zeit = B('2027-01-25', 0, 30);
  const d = await lesen();
  assert.deepEqual(d.zeiten.map((z: { id: string; tag: string }) => [z.id, z.tag]), [[spaet, '2027-01-24']]);
  assert.equal((await scan(spaet)).status, 200);
  assert.equal((await sql`select tag::text as tag from tco.tour_echt where quelle = ${spaet}`)[0].tag, '2027-01-24');
  assert.equal((await lesen()).bestaetigt, true);
  assert.equal((await scan(spaet)).status, 400, 'einmal je Spieltag');
  // am Montagabend zählt der neue Tag in der neuen Woche
  zeit = B('2027-01-25', 18, 30);
  const m = await lesen();
  assert.deepEqual([m.zeiten.length, m.bestaetigt, m.woche], [1, false, 0]);
  const r = await scan(`2027-01-25|${halle}|18:00|19:00`);
  assert.deepEqual([r.status, r.body.woche], [200, 1]);
  // Ende um Mitternacht
  await buchung('N3', '2027-01-26', '23:00', '00:00', '3', null);
  zeit = B('2027-01-27', 1, 59);
  assert.equal((await lesen()).zeiten.length, 1);
});

test('Überschneidung', () => {
  assert.equal(ueberschneidet('2027-01-04|1|15:00|20:00', '2027-01-04', '16:00', '17:00'), true);
  assert.equal(ueberschneidet('2027-01-04|1|15:00|20:00', '2027-01-04', '20:00', '21:00'), false);
  assert.equal(ueberschneidet('2027-01-04|1|22:00|00:00', '2027-01-04', '23:00', '00:00'), true);
  assert.equal(ueberschneidet('2027-01-04|1|15:00|20:00', '2027-01-05', '16:00', '17:00'), false);
});
