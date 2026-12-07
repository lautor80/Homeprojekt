/**
 * Integrationstest nuLiga-Abgleich ohne Netz (Stand von Hand gebaut): Heim- und Auswärtsspiele im Vereinskalender,
 * Mannschaft → Mitgliedergruppe gelernt (Name bzw. Spieler der Meldeliste), Handzuordnung bleibt, Mannschaftsführer aus
 * nuLiga bekommt die Gruppenrolle nur ohne vorhandenen, Meldelisten als PDF am Kalendertermin, Anmeldung zum Medenspiel nur für gemeldete Spieler.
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

test('Weitere nuLiga-Vereine (SG): eigener Verein je Verein, Heim/auswärts, keine Sperre ohne Spielort Oberthal, Handeintrag übernommen', async () => {
  const sg = { id: '951', saison: 'Winter 2026/2027', name: 'Herren 30 2', altersklasse: 'Herren 30', groesse: 4 as const };
  const sgSo = { id: '952', saison: 'Sommer 2027', name: 'Herren 1', altersklasse: 'Herren', groesse: 6 as const };
  const b = (nr: string, datum: string, ort: string, liga: string, heim: string, gast: string) => ({
    datum, uhrzeit: '16:30', nr, ort, platz: '', liga, heim, gast, bemerkung: '', entfaellt: false, heimTeam: null, gastTeam: null,
  });
  // von Hand angelegter Eintrag mit Spiel-Nr. (wie die bisherigen „Winterhallenrunde …“-Einträge)
  const [{ id: hand }] = await sql`insert into tco.kal_events (titel, ort, beschreibung, kategorie, beginn, erstellt_von)
    values ('Winterhallenrunde Herren 30 VL', 'Halle Illingen | 1+2', 'SG Lernk./Oberthal 2 – TC Morscholz 1
Spiel-Nr. 9108', 'MANNSCHAFT', ('2027-01-09'::date + '16:30'::time) at time zone 'Europe/Berlin', 'Torsten') returning id`;
  const s = stand();
  s.mannschaften.push(sg, sgSo);
  s.spiele.push(
    { m: sg, b: b('9108', '2027-01-09', 'Halle Illingen', 'Herren 30 VL', 'SG Lernk./Oberthal 2', 'TC Morscholz 1'), club: '42232' },
    { m: sg, b: b('9109', '2027-02-13', 'Halle Illingen', 'Herren 30 VL', 'TC Rotenlern 1', 'SG Lernk./Oberthal 2'), club: '42232' },
    { m: sgSo, b: b('9110', '2027-06-12', '', 'Herren SL', 'SG Lernk./Oberthal 1', 'TC Sommerlern 1'), club: '42232' },
  );
  const r = await sql.begin((tx) => medenspieleAbgleichen(tx as never, s, HEUTE, 'Test', HEUTE));
  assert.equal(r.gesperrt, 0, 'SG-Heimspiel ohne Spielort „Oberthal“ sperrt keine eigenen Plätze');
  const ev = await sql`select id, titel, nuliga_id from tco.kal_events where titel like '%SG Lernk.%' order by beginn`;
  assert.deepEqual(ev.map((e) => e.titel), [
    'Medenspiel Herren 30: SG Lernk./Oberthal 2 – TC Morscholz 1',
    'Medenspiel Herren 30 (auswärts): TC Rotenlern 1 – SG Lernk./Oberthal 2',
    'Medenspiel Herren: SG Lernk./Oberthal 1 – TC Sommerlern 1',
  ]);
  assert.equal(ev[0].id, hand, 'Handeintrag mit gleicher Spiel-Nr. übernommen statt doppelt');
  // TC-Oberthal-Spiele bleiben richtig erkannt (Auswärtsspiel weiter auswärts)
  const [aw] = await sql`select titel from tco.kal_events where titel like '%TC Lernstadt 1 – TC Oberthal 1%'`;
  assert.match(aw.titel, /\(auswärts\)/);
  assert.equal((await sql`select count(*)::int as n from tco.platzbelegungen where quelle = 'NULIGA' and aktiv`)[0].n, 0);
});

test('Einstellung nuLiga-Vereine: lesen und speichern (normalisiert), leer abgelehnt', async () => {
  const g = await call('GET', '/api/m/tco/kalender/nuliga-vereine');
  assert.equal(g.status, 200, JSON.stringify(g.body));
  assert.deepEqual(g.body.vereine, ['223', '42232']);
  const p = await call('PUT', '/api/m/tco/kalender/nuliga-vereine', { text: '223; https://stb.liga.nu/wa/clubInfoDisplay?federation=STB&club=42232, 9999' });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  assert.equal(p.body.text, '223, 42232, 9999');
  assert.equal((await sql`select nuliga_vereine from tco.verein where id = 1`)[0].nuliga_vereine, '223, 42232, 9999');
  assert.equal((await call('PUT', '/api/m/tco/kalender/nuliga-vereine', { text: '  ' })).status, 400);
});

test('Medenspiel: an- und abmelden nur, wer in nuLiga namentlich gemeldet ist (ganze Meldung der Konkurrenz) – andere Gruppenmitglieder ignoriert', async () => {
  const { medenSpieler, rueckmelden, teilnehmer, eventsLesen, eventLesen, NUR_GEMELDETE } = await import('../../modules/tco/server/kalender/logik.js');
  // Mitglied in der Gruppe Herren 55, aber nicht auf der Meldeliste
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, geschlecht) values ('L88999', 'Otto', 'Lernfremd', '2020-01-01', '1')`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${gH55}, 'L88999')`;
  // die gemeldeten Spieler stehen ebenfalls in der Gruppe
  for (let i = 88001; i <= 88006; i++) await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${gH55}, ${`L${i}`}) on conflict do nothing`;
  const [ev] = await sql`select id, nuliga_konkurrenz, nuliga_nr, nuliga_verein from tco.kal_events
                          where nuliga_id is not null and titel like 'Medenspiel Herren 55:%' order by beginn limit 1`;
  assert.deepEqual([ev.nuliga_konkurrenz, ev.nuliga_nr, ev.nuliga_verein], ['Herren 55', 1, 'tc oberthal']);
  const ms = await medenSpieler(sql as never, ev.id);
  assert.ok(ms, 'Meldeliste der Mannschaft gefunden');
  assert.ok(ms.has('L88002') && ms.has('L88006'), 'gemeldete Spieler');
  // auch ohne Zuordnung zu einer Mannschaft (nuLiga-Rangliste ohne Mannschaft) zählt die Meldung
  await sql`update tco.sb_meldespieler set mannschaft = null where id_nr = '88004'`;
  assert.ok((await medenSpieler(sql as never, ev.id))?.has('L88004'));
  assert.ok(!ms.has('L88999') && !ms.has('L88201'), 'Gruppenmitglied ohne Meldung und Spieler anderer Konkurrenz nicht');

  // Termin in die Zukunft legen, damit die Anmeldung unabhängig vom Testdatum offen ist
  await sql`update tco.kal_events set beginn = now() + interval '5 days', ende = null, anmeldeschluss = null where id = ${ev.id}`;
  const e = await eventLesen(sql as never, ev.id);
  await assert.rejects(sql.begin((tx) => rueckmelden(tx as never, e, 'L88999', { status: 'ZUSAGE' }, 'Test', false)), /nur Spieler, die in nuLiga/);
  await assert.rejects(sql.begin((tx) => rueckmelden(tx as never, e, 'L88999', { status: 'ABSAGE' }, 'Test', true)), /nicht namentlich gemeldet/);
  await sql.begin((tx) => rueckmelden(tx as never, e, 'L88002', { status: 'ZUSAGE' }, 'Test', false));

  // LK aus der Meldung: bessere LK zuerst
  await sql`update tco.sb_meldespieler set lk = 8.5 where id_nr = '88005'`;
  await sql`update tco.sb_meldespieler set lk = 20.1 where id_nr = '88001'`;
  const t = await teilnehmer(sql as never, e, { alles: true });
  assert.equal(t.offen[0].adrnr, 'L88005', JSON.stringify(t.offen));
  assert.equal((t.offen[0] as { lk?: number }).lk, 8.5);
  assert.equal(t.offen.at(-1)?.adrnr, 'L88001', 'schlechteste LK zuletzt');
  // Auswahl „Mitglied eintragen“: nur gemeldete Spieler
  const auswahl = await call('GET', `/api/m/tco/kalender/pflege/mitglieder?event=${ev.id}`);
  assert.equal(auswahl.status, 200, JSON.stringify(auswahl.body));
  const keys = (auswahl.body as { adrnr: string }[]).map((m) => m.adrnr);
  assert.ok(keys.includes('L88003') && !keys.includes('L88999'), JSON.stringify(keys));
  assert.ok(!t.offen.some((x) => x.adrnr === 'L88999'), 'nicht Gemeldete stehen nicht unter „Noch keine Rückmeldung“');
  assert.ok(t.offen.some((x) => x.adrnr === 'L88003'));
  assert.ok(!t.offen.some((x) => x.adrnr === 'L88002'), 'schon zugesagt');

  const z = { von: '2026-01-01', bis: '2032-12-31' };
  const fremd = (await eventsLesen(sql as never, z, { adrnr: 'L88999', alles: false })).find((x) => x.id === ev.id);
  assert.equal(fremd?.offen, NUR_GEMELDETE);
  const gemeldet = (await eventsLesen(sql as never, z, { adrnr: 'L88003', alles: false })).find((x) => x.id === ev.id);
  assert.equal(gemeldet?.offen, null);

  // gewöhnliche Termine (ohne Mannschaft aus nuLiga) bleiben ohne Einschränkung
  const [{ id: frei }] = await sql`insert into tco.kal_events (titel, kategorie, beginn, gruppen) values ('Lern-Training', 'TRAINING', now() + interval '2 days', ${[gH55]}::int[]) returning id`;
  assert.equal(await medenSpieler(sql as never, frei), null);
  await sql.begin(async (tx) => rueckmelden(tx as never, await eventLesen(tx as never, frei), 'L88999', { status: 'ZUSAGE' }, 'Test', false));
});
