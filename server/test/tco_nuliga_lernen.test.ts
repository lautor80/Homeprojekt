/**
 * Integrationstest nuLiga-Abgleich ohne Netz (Stand von Hand gebaut): Heim- und Auswärtsspiele im Vereinskalender,
 * Mannschaft → Mitgliedergruppe gelernt (Name bzw. Spieler der Meldeliste), Handzuordnung bleibt, Mannschaftsführer aus
 * nuLiga bekommt die Gruppenrolle nur ohne vorhandenen, Meldelisten als PDF am Kalendertermin.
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
const { medenspieleAbgleichen } = await import('../../modules/tco/server/kalender/nuliga-abgleich.js');
type Stand = Parameters<typeof medenspieleAbgleichen>[1];

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  const json = (res.headers['content-type'] ?? '').includes('json');
  return { status: res.statusCode, body: json && res.body ? JSON.parse(res.body) : res.body, raw: res.rawPayload };
}

const HEUTE = '2026-12-06';
const spieler = (id0: number, n: number, ms = 1) => Array.from({ length: n }, (_, i) => ({
  rang: i + 1, lk: 12, id_nr: String(id0 + i), nachname: `Lern${id0 + i}`, vorname: 'Paul', nation: 'GER', mannschaft: ms,
}));
const portrait = (verein: string, konkurrenz: string, nr: number, sp: ReturnType<typeof spieler>) =>
  ({ verein, konkurrenz, nr, saison: 'Winter 2026/2027', liga: `${konkurrenz} Bezirksliga`, spieler: sp, meldung: null });

function stand(): Stand {
  const h55 = { id: '901', saison: 'Winter 2026/2027', name: 'Herren 55 1', altersklasse: 'Herren 55', groesse: 4 as const };
  const mid = { id: '902', saison: 'Winter 2026/2027', name: 'Midcourt U10 1', altersklasse: 'Midcourt U10', groesse: 4 as const };
  const b = (nr: string, datum: string, liga: string, heim: string, gast: string, ht: string, gt: string) => ({
    datum, uhrzeit: '14:00', nr, ort: '', platz: '', liga, heim, gast, bemerkung: '', entfaellt: false,
    heimTeam: { team: ht, championship: 'STB Winter 2026/2027' }, gastTeam: { team: gt, championship: 'STB Winter 2026/2027' },
  });
  return {
    mannschaften: [h55, mid],
    spiele: [
      { m: h55, b: b('7701', '2026-12-12', 'Herren 55 Bezirksliga', 'TC Oberthal 1', 'TC Lernstadt 1', 't1', 't2') },
      { m: h55, b: b('7702', '2027-01-16', 'Herren 55 Bezirksliga', 'TC Lernstadt 1', 'TC Oberthal 1', 't2', 't1') },
      { m: mid, b: b('7703', '2027-01-23', 'Midcourt U10 Bezirksliga', 'TC Oberthal 1', 'TC Lernstadt 1', 't3', 't4') },
    ],
    vollstaendig: true, fehler: [],
    portraits: new Map([
      ['t1', portrait('TC Oberthal', 'Herren 55', 1, spieler(88001, 6))], ['t2', portrait('TC Lernstadt', 'Herren 55', 1, spieler(88101, 6))],
      ['t3', portrait('TC Oberthal', 'Midcourt U10', 1, spieler(88201, 4))], ['t4', portrait('TC Lernstadt', 'Midcourt U10', 1, spieler(88301, 4))],
    ]),
    meldungen: new Map(),
    fuehrer: [
      { konkurrenz: 'Herren 55', nr: 1, name: 'Lern88003 Paul', team: null },
      { konkurrenz: 'Midcourt U10', nr: 1, name: 'Lern88201 Paul', team: null },
    ],
  } as Stand;
}

let gH55 = 0, gMid = 0, gAndere = 0;
before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`update tco.verein set name = 'TC Oberthal' where id = 1`;
  // Mitglieder 88001–88006 (Herren 55) und 88201–88204 (Midcourt) mit ID-Nr.
  const ids = [...Array.from({ length: 6 }, (_, i) => 88001 + i), ...Array.from({ length: 4 }, (_, i) => 88201 + i)];
  for (const i of ids) {
    await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, geschlecht) values (${`L${i}`}, 'Paul', ${`Lern${i}`}, '2020-01-01', '1')`;
    await sql`insert into tco.mitgliedera (adrnr, id_nr) values (${`L${i}`}, ${String(i)}) on conflict (adrnr) do update set id_nr = excluded.id_nr`;
  }
  [{ id: gH55 }] = await sql`insert into tco.kal_gruppen (name) values ('Herren 55') returning id`;
  [{ id: gMid }] = await sql`insert into tco.kal_gruppen (name) values ('Kleine Lernfeldler') returning id`;
  [{ id: gAndere }] = await sql`insert into tco.kal_gruppen (name) values ('Lern-Sonstige') returning id`;
  // Midcourt-Spieler stehen in „Kleine Lernfeldler“ (Name passt nicht – gelernt über die Spieler)
  for (const i of [88201, 88202, 88203]) await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${gMid}, ${`L${i}`})`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${gAndere}, 'L88204')`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Abgleich: Heim- und Auswärtsspiele im Kalender, Gruppen gelernt, Mannschaftsführer aus nuLiga', async () => {
  const r = await sql.begin((tx) => medenspieleAbgleichen(tx as never, stand(), HEUTE, 'Test', HEUTE));
  assert.equal(r.neu, 3, JSON.stringify(r));
  assert.equal(r.heim, 2);
  assert.equal(r.auswaerts, 1);
  const ev = await sql`select titel, ort, beschreibung, gruppen, anmeldung from tco.kal_events where nuliga_id is not null order by beginn`;
  assert.equal(ev.length, 3);
  assert.equal(ev[1].titel, 'Medenspiel Herren 55 (auswärts): TC Lernstadt 1 – TC Oberthal 1');
  assert.equal(ev[1].ort, 'TC Lernstadt');
  assert.match(ev[1].beschreibung, /google\.com\/maps/);
  assert.equal(ev[1].anmeldung, true);
  assert.deepEqual(ev[0].gruppen, [gH55], 'Herren 55 über den Namen');
  assert.deepEqual(ev[2].gruppen, [gMid], 'Midcourt über die Spieler der Meldeliste');
  // keine Platzsperre bei Auswärtsspielen (Winter: ohnehin keine)
  assert.equal((await sql`select count(*)::int as n from tco.platzbelegungen where quelle = 'NULIGA'`)[0].n, 0);
  // Zuordnung gelernt, Mannschaftsführer eingetragen
  const m = await sql`select konkurrenz, nr, gruppe_id, auto, nuliga_mf from tco.sb_mannschaften order by konkurrenz`;
  assert.deepEqual(m.map((x) => [x.konkurrenz, x.gruppe_id, x.auto, x.nuliga_mf]), [['Herren 55', gH55, true, 'Lern88003 Paul'], ['Midcourt U10', gMid, true, 'Lern88201 Paul']]);
  const mf = await sql`select gruppe_id, adrnr, rolle from tco.kal_gruppe_mitglieder where rolle is not null order by gruppe_id`;
  assert.deepEqual(mf.map((x) => [x.gruppe_id, x.adrnr, x.rolle]), [[gH55, 'L88003', 'MannschaftsführerIn'], [gMid, 'L88201', 'MannschaftsführerIn']]);
  // Spieltage für alle Spiele (auch auswärts)
  assert.equal((await sql`select count(*)::int as n from tco.sb_spieltage`)[0].n, 3);
});

test('Handzuordnung und vorhandener Mannschaftsführer bleiben beim nächsten Lauf', async () => {
  // Sportwart ordnet Midcourt von Hand „Lern-Sonstige“ zu; in Herren 55 ist jetzt ein anderer Mannschaftsführer
  const put = await call('PUT', '/api/m/tco/sport/spielberichte/mannschaften', { konkurrenz: 'Midcourt U10', nr: 1, gruppe_id: gAndere });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  await sql`update tco.kal_gruppe_mitglieder set rolle = null where gruppe_id = ${gH55}`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${gH55}, 'L88005', 'MannschaftsführerIn')`;
  const r = await sql.begin((tx) => medenspieleAbgleichen(tx as never, stand(), HEUTE, 'Test', HEUTE));
  const [mid] = await sql`select gruppe_id, auto from tco.sb_mannschaften where konkurrenz = 'Midcourt U10'`;
  assert.deepEqual([mid.gruppe_id, mid.auto], [gAndere, false]);
  const mf = await sql`select adrnr from tco.kal_gruppe_mitglieder where gruppe_id = ${gH55} and rolle is not null`;
  assert.deepEqual(mf.map((x) => x.adrnr), ['L88005']);
  assert.ok(r.warnungen.some((w) => /Herren 55 1: in nuLiga ist Lern88003 Paul Mannschaftsführer/.test(w)), r.warnungen.join('\n'));
});

test('Kalender: Meldelisten beider Mannschaften als PDF am Medenspiel-Termin', async () => {
  const [ev] = await sql`select id from tco.kal_events where nuliga_id is not null order by beginn limit 1`;
  const d = await call('GET', `/api/m/tco/kalender/${ev.id}`);
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(d.body.event.medenspiel, true);
  const p = await call('GET', `/api/m/tco/kalender/${ev.id}/meldelisten`);
  assert.equal(p.status, 200, typeof p.body === 'string' ? p.body.slice(0, 300) : JSON.stringify(p.body));
  assert.equal(p.raw.subarray(0, 4).toString(), '%PDF');
  // gewöhnlicher Termin: keine Meldelisten
  const [{ id: eigen }] = await sql`insert into tco.kal_events (titel, kategorie, beginn) values ('Lernfest', 'VERANSTALTUNG', now() + interval '3 days') returning id`;
  assert.equal((await call('GET', `/api/m/tco/kalender/${eigen}`)).body.event.medenspiel, false);
  assert.equal((await call('GET', `/api/m/tco/kalender/${eigen}/meldelisten`)).status, 404);
});
