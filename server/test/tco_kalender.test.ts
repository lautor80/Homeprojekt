/**
 * Vereinskalender: Berechtigungsobjekte, Veranstaltungen anlegen/ändern/absagen, An-/Abmeldung nur für das
 * eigene Mitglied, Gruppen (Mannschaftsplanung) mit Sichtbarkeit und offenen Rückmeldungen,
 * Anmeldeschluss, Teilnehmerbegrenzung, Teilnehmerliste (CSV), Systemrolle MITGLIED.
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
const { nurMitglied } = await import('../../modules/tco/web/kalender/nurMitglied.js');
const { naechsteTermine } = await import('../../modules/tco/server/kalender/logik.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, text: res.body, ct };
  };
}
const admin = client();
const K = '/api/m/tco/kalender';
const ANNA = '0000000501', BEN = '0000000502', CARL = '0000000503';
const tage = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const tag = (n: number) => tage(n).slice(0, 10);

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${ANNA}, 'Anna', 'Aufschlag', '2020-01-01'), (${BEN}, 'Ben', 'Netz', '2020-01-01'), (${CARL}, 'Carl', 'Linie', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}), (${BEN}), (${CARL})`;
  for (const u of ['anna', 'ben', 'ohne']) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
  }
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}) on conflict (adrnr) do nothing`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${ANNA} from core.users where username = 'anna' on conflict (benutzer_id) do update set adrnr = excluded.adrnr`;
  await sql`insert into tco.mitgliedera (adrnr) values (${BEN}) on conflict (adrnr) do nothing`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${BEN} from core.users where username = 'ben' on conflict (benutzer_id) do update set adrnr = excluded.adrnr`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Berechtigungsobjekte und Systemrolle', async () => {
  const r = await admin('GET', '/api/admin/permissions');
  assert.ok(JSON.stringify(r.body).includes('tco.kalender:anmelden') && JSON.stringify(r.body).includes('tco.kalender:edit'));
  const rechte = (await sql`select permission from core.role_permissions where role_id = 'MITGLIED' order by 1`).map((x) => x.permission);
  assert.ok(rechte.includes('tco.kalender:anmelden') && !rechte.includes('tco.kalender:edit'));
});

let fest = 0, spiel = 0;
test('Veranstaltungen und Gruppen pflegen', async () => {
  let r = await admin('POST', `${K}/pflege/gruppen`, { name: 'Herren 40' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const h40 = r.body.id;
  assert.equal((await admin('POST', `${K}/pflege/gruppen`, { name: 'herren 40' })).status, 400);
  assert.equal((await admin('POST', `${K}/pflege/gruppen/${h40}/mitglieder`, { adrnr: BEN, rolle: 'MannschaftsführerIn' })).status, 200);
  assert.equal((await admin('POST', `${K}/pflege/gruppen/${h40}/mitglieder`, { adrnr: CARL })).status, 200);

  r = await admin('POST', K, { titel: 'Sommerfest', beschreibung: 'Grillen und Doppel', ort: 'Clubhaus', beginn: tage(10), ende: tage(10.25), max_teilnehmer: 3, begleitung: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  fest = r.body.id;
  r = await admin('POST', K, { titel: 'Medenspiel H40', kategorie: 'MANNSCHAFT', beginn: tage(5), gruppen: [h40], teilnehmer_sichtbar: false, anmeldeschluss: tage(3) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  spiel = r.body.id;
  assert.equal((await admin('POST', K, { titel: 'x', beginn: tage(2), ende: tage(1) })).status, 400);
  assert.equal((await admin('POST', K, { titel: 'x', beginn: tage(2), gruppen: [999] })).status, 400);
  assert.equal((await admin('DELETE', `${K}/pflege/gruppen/${h40}`)).status, 400, 'Gruppe noch kommenden Veranstaltungen zugeordnet');
});

test('Mitglieder: nur eigene An-/Abmeldung, Gruppen-Sichtbarkeit, Begrenzung', async () => {
  const anna = await anmelden('anna');
  const ben = await anmelden('ben');
  const ohne = await anmelden('ohne');

  // Anna sieht das Fest, aber nicht das Mannschaftsspiel (nicht in der Gruppe)
  let r = await anna('GET', `${K}?von=${tag(0)}&bis=${tag(30)}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.events.map((e: any) => e.titel), ['Sommerfest']);
  assert.equal(r.body.pflege, false);
  assert.equal((await anna('GET', `${K}/${spiel}`)).status, 404);
  assert.equal((await anna('POST', `${K}/${spiel}/rueckmeldung`, { status: 'ZUSAGE' })).status, 403);
  // Pflege gesperrt
  assert.equal((await anna('POST', K, { titel: 'x', beginn: tage(2) })).status, 403);
  assert.equal((await anna('POST', `${K}/${fest}/teilnehmer`, { adrnr: BEN, status: 'ABSAGE' })).status, 403);
  assert.equal((await anna('GET', `${K}/pflege/mitglieder`)).status, 403);

  // Zusage mit Begleitung; eine mitgeschickte fremde Adressnummer gibt es nicht
  r = await anna('POST', `${K}/${fest}/rueckmeldung`, { status: 'ZUSAGE', begleitung: 1, kommentar: 'mit Partner', adrnr: BEN });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await sql`select adrnr, status, begleitung from tco.kal_anmeldungen`).map((x) => [x.adrnr, x.status, x.begleitung]), [[ANNA, 'ZUSAGE', 1]]);

  // Ben: Mannschaftsspiel sichtbar, Zusage; Fest: Platz 3 von 3 → ausgebucht für weitere
  r = await ben('GET', `${K}?von=${tag(0)}&bis=${tag(30)}`);
  assert.deepEqual(r.body.events.map((e: any) => e.titel), ['Medenspiel H40', 'Sommerfest']);
  assert.equal((await ben('POST', `${K}/${spiel}/rueckmeldung`, { status: 'ZUSAGE' })).status, 200);
  r = await ben('POST', `${K}/${fest}/rueckmeldung`, { status: 'ZUSAGE', begleitung: 1 });
  assert.equal(r.status, 200, 'Anna + 1 + Ben + 1 > 3: Ben kommt auf die Warteliste');
  assert.equal(r.body.status, 'WARTELISTE');
  assert.match(r.body.text, /ausgebucht.*Warteliste/);
  assert.equal((await ben('POST', `${K}/${fest}/rueckmeldung`, { status: 'ZUSAGE' })).status, 200);
  r = await ben('GET', `${K}/${fest}`);
  assert.deepEqual(r.body.teilnehmer.zusagen.map((z: any) => [z.name, z.begleitung]), [['Anna Aufschlag', 1], ['Ben Netz', 0]]);
  assert.deepEqual(r.body.teilnehmer.liste, [], 'Mitglieder sehen keine Kommentare/Absagen');
  assert.ok(!r.text.includes('mit Partner'));
  assert.equal(r.body.event.voll, true);
  // Mannschaftsspiel: Teilnehmer nur für Organisatoren
  r = await ben('GET', `${K}/${spiel}`);
  assert.deepEqual(r.body.teilnehmer.zusagen, []);

  // Benutzer ohne Mitglied: sehen, aber nicht anmelden
  r = await ohne('GET', `${K}?von=${tag(0)}&bis=${tag(30)}`);
  assert.equal(r.body.mitglied, false);
  assert.equal((await ohne('POST', `${K}/${fest}/rueckmeldung`, { status: 'ZUSAGE' })).status, 403);
  assert.equal((await client()('GET', `${K}?von=${tag(0)}&bis=${tag(1)}`)).status, 401);
});

test('Startseite: die nächsten 5 Termine der eigenen Gruppen statt des Arbeitsvorrats', async () => {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: 'ben', password: 'neues-passwort' })).status, 200);
  const titel = async () => { const r = await c('GET', `${K}/naechste`); assert.equal(r.status, 200, r.text); return r.body.termine.map((t: any) => t.titel); };
  // nur Gruppentermine: „Sommerfest“ (für alle) gehört nicht dazu; die eigene Rückmeldung steht dabei
  assert.deepEqual(await titel(), ['Medenspiel H40']);
  const [t] = (await c('GET', `${K}/naechste`)).body.termine;
  assert.deepEqual([t.id, t.mein_status, t.gruppen, t.abgesagt], [spiel, 'ZUSAGE', ['Herren 40'], false]);

  const [g] = await sql`select id from tco.kal_gruppen where name = 'Herren 40'`;
  const neu = async (name: string, von: string, bis: string | null, ganztags = false) =>
    sql`insert into tco.kal_events (titel, beginn, ende, ganztags, gruppen) values (${name}, ${von}, ${bis}, ${ganztags}, ${[g.id]})`;
  await neu('ZZ vorbei', tage(-2), tage(-1.9));
  await neu('ZZ läuft', tage(-0.02), tage(0.1));
  for (const n of [6, 7, 8, 9]) await neu(`ZZ in ${n}`, tage(n), null);
  assert.deepEqual(await titel(), ['ZZ läuft', 'Medenspiel H40', 'ZZ in 6', 'ZZ in 7', 'ZZ in 8'], 'höchstens 5, laufende zählen, vergangene nicht');
  await sql`delete from tco.kal_events where titel like 'ZZ %'`;
  // ganztägig: bis zum Ende des Tages
  await sql`insert into tco.kal_events (titel, beginn, ganztags, gruppen) values ('ZZ heute', (now() at time zone 'Europe/Berlin')::date::timestamp at time zone 'Europe/Berlin', true, ${[g.id]})`;
  assert.deepEqual(await titel(), ['ZZ heute', 'Medenspiel H40']);
  await sql`delete from tco.kal_events where titel like 'ZZ %'`;

  // nicht in der Gruppe bzw. keinem Mitglied zugeordnet: leer
  for (const u of ['anna', 'ohne']) {
    const x = client();
    assert.equal((await x('POST', '/api/auth/login', { username: u, password: 'neues-passwort' })).status, 200);
    assert.deepEqual((await x('GET', `${K}/naechste`)).body.termine, []);
  }
  // nur Mitglieder ohne Vereinsfunktion sehen die Termine statt des Arbeitsvorrats
  assert.equal(nurMitglied(['MITGLIED', 'HALLENNUTZER']), true);
  assert.equal(nurMitglied(['MITGLIED']), true);
  for (const r of [['HALLENNUTZER'], ['MITGLIED', 'MANNSCHAFTSFUEHRER'], ['MITGLIED', 'VORSTAND'], []]) assert.equal(nurMitglied(r), false, r.join());
});

test('Organisator: offene Rückmeldungen, Pflege, CSV, Absage und Anmeldeschluss', async () => {
  let r = await admin('GET', `${K}/${spiel}`);
  assert.deepEqual(r.body.teilnehmer.liste.map((t: any) => [t.name, t.status]), [['Ben Netz', 'ZUSAGE']]);
  assert.deepEqual(r.body.teilnehmer.offen.map((t: any) => t.name), ['Carl Linie']);
  assert.equal((await admin('POST', `${K}/${spiel}/teilnehmer`, { adrnr: CARL, status: 'ABSAGE', kommentar: 'verletzt' })).status, 200);
  r = await admin('GET', `${K}/${spiel}`);
  assert.deepEqual(r.body.teilnehmer.offen, []);
  r = await admin('GET', `${K}/${spiel}/csv`);
  assert.equal(r.status, 200);
  assert.match(r.ct, /text\/csv/);
  assert.match(r.text, /"Carl Linie";"Absage";"0";"verletzt"/);

  // Anmeldeschluss vorbei → Mitglied kann nicht mehr ändern, Organisator schon
  await sql`update tco.kal_events set anmeldeschluss = now() - interval '1 hour' where id = ${spiel}`;
  const ben = client();
  assert.equal((await ben('POST', '/api/auth/login', { username: 'ben', password: 'neues-passwort' })).status, 200);
  r = await ben('POST', `${K}/${spiel}/rueckmeldung`, { status: 'ABSAGE' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Anmeldeschluss/);
  assert.equal((await admin('POST', `${K}/${spiel}/teilnehmer`, { adrnr: BEN, status: 'ABSAGE' })).status, 200);

  // Absage der Veranstaltung
  const e = (await admin('GET', `${K}/${fest}`)).body.event;
  r = await admin('PUT', `${K}/${fest}`, { ...e, abgesagt: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /abgesagt/);
  r = await ben('POST', `${K}/${fest}/rueckmeldung`, { status: 'ABSAGE' });
  assert.match(r.body.message, /abgesagt/);
  // Löschen nur, wenn niemand angemeldet ist (Zusage oder „vielleicht“) – Absagen stehen dem nicht im Weg
  await sql`insert into tco.kal_anmeldungen (event_id, adrnr, status) values (${fest}, '0000000999', 'VIELLEICHT') on conflict do nothing`;
  r = await admin('DELETE', `${K}/${fest}`);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /kann nicht gelöscht werden: \d+ Anmeldung/);
  r = await admin('POST', `${K}/masse/loeschen`, { ids: [fest] });
  assert.deepEqual([r.body.geloescht, r.body.nicht_geloescht], [0, 1]);
  assert.match(r.body.text, /nicht gelöscht, weil Anmeldungen vorliegen/);
  await sql`update tco.kal_anmeldungen set status = 'ABSAGE' where event_id = ${fest}`;
  r = await admin('DELETE', `${K}/${fest}`);
  assert.equal(r.status, 200);
  assert.equal((await sql`select count(*)::int as n from tco.kal_anmeldungen where event_id = ${fest}`)[0].n, 0);
  const [{ n }] = await sql`select count(*)::int as n from core.change_header where object_type in ('KAL_EVENT', 'KAL_ANMELDUNG', 'KAL_GRUPPE')`;
  assert.ok(n >= 6);
});

test('Massenanlage: Spielplan einfügen, Vorschau mit Mapping und Gruppe, anlegen ohne Doppelte (#16)', async () => {
  const { spielplanLesen } = await import('../../modules/tco/server/kalender/spielplan.js');
  const plan = [
    '<!--StartFragment-->',
    'Tag | Datum | Uhrzeit | Nr. | Halle | Platz | Liga | Heimmannschaft | Gastmannschaft',
    '-- | -- | -- | -- | -- | -- | -- | -- | --',
    'Sa | 05.12.2026 | 17:00 | 164 | Halle Homburg | 1+2 | Herren 40 VL | TC Oberthal 1 | TV Scheidt , Abt. Tennis 1',
    'So | 14.03.2027 | 14:00 | 10 | Tennisclub TuS 1860 Neunkirchen | 1+2 | Ju U15 | TC Oberthal 1 | SG Heiligenw/LW-Reden 1',
    'Sa | 31.02.2027 | 17:00 | 1 | Halle | 1 | Damen LL | A | B',
    'Hinweis ohne Datum',
    '<!--EndFragment-->',
  ].join('\n');
  // reine Textlogik: Tabulator ohne Kopfzeile, zweistelliges Jahr, ohne Uhrzeit = ganztägig
  const t = spielplanLesen('Sa\t07.11.26\t\t161\tHalle Homburg\t1+2\tHerren 40 VL\tTC Limbach 1\tTC Oberthal 1');
  assert.deepEqual([t.zeilen[0].datum, t.zeilen[0].uhrzeit, t.zeilen[0].liga, t.zeilen[0].gast, t.zeilen[0].fehler], ['2026-11-07', null, 'Herren 40 VL', 'TC Oberthal 1', null]);

  // Gruppe „Herren 40“ gibt es aus dem Test oben
  const [{ id: h40 }] = await sql`select id from tco.kal_gruppen where name = 'Herren 40'`;
  let r;

  // Vorschau: Mapping laut Anforderung, Gruppe zur Liga, fehlerhafte Zeile markiert, nichts angelegt
  const [{ n: vorher }] = await sql`select count(*)::int as n from tco.kal_events`;
  r = await admin('POST', `${K}/masse/vorschau`, { text: plan });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.zeilen.length, 3);
  assert.equal(r.body.ignoriert, 1);
  const z = r.body.zeilen[0];
  assert.deepEqual([z.titel, z.kategorie, z.ort, z.beginn_lokal, z.ganztags, z.gruppe, z.fehler],
    ['Winterhallenrunde Herren 40 VL', 'MANNSCHAFT', 'Halle Homburg | 1+2', '2026-12-05T17:00', false, h40, null]);
  assert.equal(z.beschreibung, 'TC Oberthal 1 – TV Scheidt , Abt. Tennis 1\nSpiel-Nr. 164');
  assert.deepEqual([r.body.zeilen[1].titel, r.body.zeilen[1].gruppe], ['Winterhallenrunde Ju U15', null]);
  assert.match(r.body.zeilen[2].fehler, /gibt es nicht/);
  assert.equal((await admin('POST', `${K}/masse/vorschau`, { text: plan, praefix: 'Sommerrunde' })).body.zeilen[0].titel, 'Sommerrunde Herren 40 VL');
  assert.equal((await sql`select count(*)::int as n from tco.kal_events`)[0].n, vorher);

  // Anlegen: zwei Veranstaltungen; erneut → als vorhanden übersprungen
  const events = r.body.zeilen.slice(0, 2).map((x: any) => ({
    titel: x.titel, ort: x.ort, kategorie: x.kategorie, beschreibung: x.beschreibung, beginn: new Date(`${x.beginn_lokal}:00+01:00`).toISOString(),
    ganztags: x.ganztags, anmeldung: true, gruppen: x.gruppe ? [x.gruppe] : [],
  }));
  assert.equal((await admin('POST', `${K}/masse`, { events: [] })).status, 400);
  r = await admin('POST', `${K}/masse`, { events });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.angelegt, 2);
  assert.match(r.body.text, /2 Veranstaltung\(en\) angelegt\./);
  assert.deepEqual(r.body.zeilen.map((x: any) => x.ok), [true, true]);
  const [e] = await sql`select titel, ort, kategorie, gruppen, anmeldung, beschreibung from tco.kal_events where titel = 'Winterhallenrunde Herren 40 VL'`;
  assert.deepEqual([e.ort, e.kategorie, e.gruppen.map(Number), e.anmeldung], ['Halle Homburg | 1+2', 'MANNSCHAFT', [h40], true]);
  r = await admin('POST', `${K}/masse`, { events });
  assert.equal(r.body.angelegt, 0);
  assert.match(r.body.zeilen[0].text, /bereits vorhanden/);
  assert.equal((await sql`select count(*)::int as n from tco.kal_events`)[0].n, vorher + 2);

  // nur mit Pflegerecht
  const anna = client();
  assert.equal((await anna('POST', '/api/auth/login', { username: 'anna', password: 'neues-passwort' })).status, 200);
  assert.equal((await anna('POST', `${K}/masse/vorschau`, { text: plan })).status, 403);
  assert.equal((await anna('POST', `${K}/masse`, { events })).status, 403);
});

test('Gruppen-Veranstaltung: Rückmeldungen nur für Mitglieder der Gruppe, Auswahl ohne andere Personen (#16)', async () => {
  // Auswahl zum Eintragen: bei einer Veranstaltung für „Herren 40“ nur deren Mitglieder
  let r = await admin('GET', `${K}/pflege/mitglieder?event=${spiel}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.map((m: any) => m.adrnr).sort(), [BEN, CARL]);
  r = await admin('GET', `${K}/pflege/mitglieder`);
  assert.ok(r.body.some((m: any) => m.adrnr === ANNA), 'ohne Veranstaltung alle Mitglieder');
  // auch der Organisator trägt für Personen außerhalb der Gruppe nichts ein
  r = await admin('POST', `${K}/${spiel}/teilnehmer`, { adrnr: ANNA, status: 'ZUSAGE' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /gehört nicht zu den Gruppen/);
  assert.equal((await sql`select count(*)::int as n from tco.kal_anmeldungen where event_id = ${spiel} and adrnr = ${ANNA}`)[0].n, 0);
  assert.equal((await admin('POST', `${K}/${spiel}/teilnehmer`, { adrnr: CARL, status: 'ZUSAGE' })).status, 200);
});

test('Tabelle: Massenbearbeitung und Regelwerk „Text in Spalte => Gruppe“ (#16)', async () => {
  const R = `${K}/regeln`;
  const [{ id: h40 }] = await sql`select id from tco.kal_gruppen where name = 'Herren 40'`;
  const [{ id: andere }] = await sql`insert into tco.kal_gruppen (name) values ('Tabellentest') returning id`;
  const neu = async (titel: string, beschreibung: string) => {
    const x = await admin('POST', K, { titel, beschreibung, kategorie: 'MANNSCHAFT', beginn: '2027-05-01T10:00:00.000Z' });
    assert.equal(x.status, 200, JSON.stringify(x.body));
    return x.body.id as number;
  };
  const a = await neu('Sommerrunde Herren 40 VL', 'TC Limbach 1 – TC Oberthal 1');
  const b = await neu('Sommerrunde Damen LL', 'TC Oberthal 1 – SG Niedtal 1');
  const ev = async (id: number) => (await sql`select titel, ort, kategorie, anmeldung, gruppen from tco.kal_events where id = ${id}`)[0];

  // Regelwerk pflegen
  assert.equal((await admin('PUT', R, { regeln: [{ feld: 'titel', text: ' ', gruppe_id: h40 }] })).status, 400);
  assert.equal((await admin('PUT', R, { regeln: [{ feld: 'titel', text: 'x', gruppe_id: 99999 }] })).status, 400);
  assert.equal((await admin('PUT', R, { regeln: [{ feld: 'spalte', text: 'x', gruppe_id: h40 }] })).status, 400);
  let r = await admin('PUT', R, { regeln: [{ feld: 'titel', text: 'herren  40', gruppe_id: h40 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', R);
  assert.deepEqual([r.body.regeln.length, r.body.regeln[0].text, typeof r.body.felder.titel], [1, 'herren 40', 'string']);

  // Vorschau ändert nichts; Anwenden ordnet Veranstaltungen ohne Gruppe zu (ohne Rücksicht auf Groß-/Kleinschreibung)
  r = await admin('POST', `${R}/anwenden`, { ids: [a, b], simulation: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.zeilen.map((x: any) => [x.id, x.neu]), [[a, 'Herren 40']]);
  assert.deepEqual((await ev(a)).gruppen, []);
  r = await admin('POST', `${R}/anwenden`, { ids: [a, b] });
  assert.match(r.body.text, /1 Veranstaltung\(en\) einer Gruppe zugeordnet/);
  assert.deepEqual([(await ev(a)).gruppen.map(Number), (await ev(b)).gruppen], [[h40], []]);

  // erste passende Regel gilt; bereits zugeordnete nur mit „überschreiben“
  r = await admin('PUT', R, { regeln: [{ feld: 'beschreibung', text: 'TC Limbach', gruppe_id: andere }, { feld: 'titel', text: 'Herren 40', gruppe_id: h40 }, { feld: 'titel', text: 'Damen', gruppe_id: h40, aktiv: false }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', `${R}/anwenden`, { ids: [a, b] });
  assert.equal(r.body.zeilen.length, 0, 'a ist schon zugeordnet, die Regel für b ist inaktiv');
  r = await admin('POST', `${R}/anwenden`, { ids: [a, b], ueberschreiben: true });
  assert.deepEqual(r.body.zeilen.map((x: any) => [x.id, x.bisher]), [[a, 'Herren 40']]);
  assert.deepEqual((await ev(a)).gruppen.map(Number), [andere]);

  // „Mehrere anlegen“ schlägt die Gruppe nach dem Regelwerk vor
  r = await admin('POST', `${K}/masse/vorschau`, { text: 'Sa | 07.11.2026 | 17:00 | 161 | Halle Homburg | 1+2 | Herren 40 VL | TC Limbach 1 | TC Oberthal 1' });
  assert.equal(r.body.zeilen[0].gruppe, andere, 'Regel auf die Begegnung geht dem Gruppennamen vor');

  // Massenbearbeitung: nur die angegebenen Felder
  assert.equal((await admin('POST', `${K}/masse/aendern`, { ids: [a] })).status, 400, 'kein Feld');
  assert.equal((await admin('POST', `${K}/masse/aendern`, { ids: [a], gruppen: [99999] })).status, 400);
  r = await admin('POST', `${K}/masse/aendern`, { ids: [a, b], ort: 'Halle Illingen', kategorie: 'TRAINING', anmeldung: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.geaendert, 2);
  const [ea, eb] = [await ev(a), await ev(b)];
  assert.deepEqual([ea.titel, ea.ort, ea.kategorie, ea.anmeldung, ea.gruppen.map(Number)], ['Sommerrunde Herren 40 VL', 'Halle Illingen', 'TRAINING', false, [andere]]);
  assert.deepEqual([eb.titel, eb.ort, eb.kategorie], ['Sommerrunde Damen LL', 'Halle Illingen', 'TRAINING']);
  assert.equal((await admin('POST', `${K}/masse/aendern`, { ids: [a, b], gruppen: [] })).status, 200);
  assert.deepEqual((await ev(a)).gruppen, []);

  // nur mit Pflegerecht
  const anna = client();
  assert.equal((await anna('POST', '/api/auth/login', { username: 'anna', password: 'neues-passwort' })).status, 200);
  assert.equal((await anna('GET', R)).status, 403);
  assert.equal((await anna('POST', `${K}/masse/aendern`, { ids: [a], ort: 'x' })).status, 403);

  // Massenlöschung: nur mit Pflegerecht, nur die gewählten Veranstaltungen
  assert.equal((await anna('POST', `${K}/masse/loeschen`, { ids: [a] })).status, 403);
  assert.equal((await admin('POST', `${K}/masse/loeschen`, { ids: [] })).status, 400, 'keine Auswahl');
  r = await admin('POST', `${K}/masse/loeschen`, { ids: [a] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.geloescht, 1);
  assert.deepEqual([await ev(a), (await ev(b))?.titel], [undefined, 'Sommerrunde Damen LL']);
  assert.equal((await admin('POST', `${K}/masse/loeschen`, { ids: [a, b] })).body.geloescht, 1, 'bereits gelöschte zählen nicht');
  assert.equal((await admin('PUT', R, { regeln: [] })).status, 200);
});


test('Weitere Personen: bei Veranstaltung und Arbeitseinsatz immer, sonst nur mit Schalter; zählen bei der Gesamtzahl mit (#16)', async () => {
  const anna = client();
  assert.equal((await anna('POST', '/api/auth/login', { username: 'anna', password: 'neues-passwort' })).status, 200);
  const anlegen = async (kategorie: string, titel: string) => {
    const r = await admin('POST', K, { titel, kategorie, beginn: tage(200), max_teilnehmer: 4 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.id as number;
  };
  const einsatz = await anlegen('ARBEITSEINSATZ', 'Platzaufbau');
  const training = await anlegen('TRAINING', 'Konditionstraining');
  assert.equal((await anna('POST', `${K}/${einsatz}/rueckmeldung`, { status: 'ZUSAGE', begleitung: 2 })).status, 200);
  assert.equal((await anna('POST', `${K}/${training}/rueckmeldung`, { status: 'ZUSAGE', begleitung: 2 })).status, 200);
  const r = await anna('GET', `${K}?von=${tag(199)}&bis=${tag(201)}`);
  const je = Object.fromEntries(r.body.events.map((e: any) => [e.titel, [e.begleitung_moeglich, e.zusagen, e.begleitpersonen]]));
  assert.deepEqual(je, { Platzaufbau: [true, 1, 2], Konditionstraining: [false, 1, 0] });
  // Gesamtzahl inkl. weiterer Personen gegen die Höchstzahl (4): Anna + 4 weitere = 5
  const r2 = await anna('POST', `${K}/${einsatz}/rueckmeldung`, { status: 'ZUSAGE', begleitung: 4 });
  assert.equal(r2.status, 400, 'wer schon dabei ist, verliert seinen Platz nicht – mehr Begleitpersonen werden abgelehnt');
  assert.match(r2.body.message, /nicht mehr frei/);
  await sql`delete from tco.kal_events where id in (${einsatz}, ${training})`;
});

test('Familiensicht: Veranstaltungen aller verknüpften Personen, Rückmeldung per Mehrfachauswahl (alle / keiner)', async () => {
  const KIM = '0000000511', LEO = '0000000512';
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, adrnrkih, geburtsdatum) values
    (${KIM}, 'Kim', 'Netz', '2022-01-01', ${BEN}, '2014-03-03'), (${LEO}, 'Leo', 'Netz', '2022-01-01', ${BEN}, '2016-04-04')`;
  let r = await admin('POST', `${K}/pflege/gruppen`, { name: 'Jugend U12 Familie' });
  const u12 = r.body.id as number;
  assert.equal((await admin('POST', `${K}/pflege/gruppen/${u12}/mitglieder`, { adrnr: KIM })).status, 200);
  r = await admin('POST', K, { titel: 'Jugendturnier U12', kategorie: 'MANNSCHAFT', beginn: tage(40), gruppen: [u12] });
  const turnier = r.body.id as number;
  r = await admin('POST', K, { titel: 'Familientag', beginn: tage(41) });
  const familientag = r.body.id as number;
  const ben = client();
  assert.equal((await ben('POST', '/api/auth/login', { username: 'ben', password: 'neues-passwort' })).status, 200);
  const Z = `von=${tag(39)}&bis=${tag(42)}`;
  // Begrüßung „Hallo <Vorname>“: der Vorname kommt aus dem zugeordneten Mitglied, nicht aus dem Anzeigenamen
  await sql`update core.users set display_name = 'Netz, B. (Vater)' where lower(username) = 'ben'`;
  assert.equal((await ben('GET', '/api/auth/me')).body.user.vorname, 'Ben');
  assert.equal((await admin('GET', '/api/auth/me')).body.user.vorname, 'Admin', 'ohne Mitglied: erstes Wort des Anzeigenamens');
  // Familientermine sind immer dabei: auch das Turnier der Tochter, ohne dass Ben etwas einschaltet;
  // je Veranstaltung nur die Personen, für die sie gilt (der frühere Parameter familie=0 ändert daran nichts)
  r = await ben('GET', `${K}?${Z}`);
  assert.deepEqual(r.body.familie.map((f: any) => f.name), ['Ben Netz', 'Kim Netz', 'Leo Netz']);
  assert.equal(r.body.familiensicht, true);
  assert.equal((await ben('GET', `${K}?${Z}&familie=0`)).body.familiensicht, true);
  assert.deepEqual(r.body.events.map((e: any) => [e.titel, e.familie.map((f: any) => f.name)]),
    [['Jugendturnier U12', ['Kim Netz']], ['Familientag', ['Ben Netz', 'Kim Netz', 'Leo Netz']]]);
  // Mehrfachauswahl: Gewählte sagen zu, die übrigen ab
  r = await ben('POST', `${K}/${familientag}/rueckmeldung-familie`, { dabei: [BEN, LEO] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /angemeldet: Ben Netz, Leo Netz/);
  const stand = async (id: number) => Object.fromEntries((await sql`select adrnr, status from tco.kal_anmeldungen where event_id = ${id}`).map((x) => [x.adrnr, x.status]));
  assert.deepEqual(await stand(familientag), { [BEN]: 'ZUSAGE', [KIM]: 'ABSAGE', [LEO]: 'ZUSAGE' });
  // alle / keiner
  assert.equal((await ben('POST', `${K}/${familientag}/rueckmeldung-familie`, { dabei: [BEN, KIM, LEO] })).status, 200);
  assert.deepEqual(await stand(familientag), { [BEN]: 'ZUSAGE', [KIM]: 'ZUSAGE', [LEO]: 'ZUSAGE' });
  assert.equal((await ben('POST', `${K}/${familientag}/rueckmeldung-familie`, { dabei: [] })).status, 200);
  assert.deepEqual(await stand(familientag), { [BEN]: 'ABSAGE', [KIM]: 'ABSAGE', [LEO]: 'ABSAGE' });
  // Gruppenveranstaltung: nur für Kim; Ben selbst oder Fremde lassen sich nicht anmelden
  assert.equal((await ben('POST', `${K}/${turnier}/rueckmeldung-familie`, { dabei: [KIM] })).status, 200);
  assert.deepEqual(await stand(turnier), { [KIM]: 'ZUSAGE' });
  assert.equal((await ben('POST', `${K}/${turnier}/rueckmeldung-familie`, { dabei: [BEN] })).status, 400, 'nicht in der Gruppe');
  assert.equal((await ben('POST', `${K}/${familientag}/rueckmeldung-familie`, { dabei: [CARL] })).status, 403, 'nicht in der Familie');
  r = await ben('GET', `${K}?${Z}&familie=1`);
  assert.deepEqual(r.body.events[0].familie, [{ adrnr: KIM, name: 'Kim Netz', status: 'ZUSAGE' }]);
  await sql`delete from tco.kal_events where id in (${turnier}, ${familientag})`;
  await sql`delete from tco.mitglieder where adrnr in (${KIM}, ${LEO})`;
});

test('Familie über Zahler und Familienverknüpfung: wer über jemanden zahlt, meldet dessen Kinder an; zwei Zahler gemeinsam', async () => {
  // Fall 1: Gina und Kira zahlen beide über Ben – Gina meldet Kira an, obwohl niemand über sie zahlt
  // Fall 2: Mara zahlt selbst, Milo zahlt über sie – erst die Familienverknüpfung Ben ↔ Mara macht daraus eine Familie
  const GINA = '0000000521', KIRA = '0000000522', MARA = '0000000523', MILO = '0000000524';
  const MG = '/api/m/tco/mitglieder';
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, adrnrkih, geburtsdatum) values
    (${GINA}, 'Gina', 'Netz', '2022-01-01', ${BEN}, '1985-05-05'), (${KIRA}, 'Kira', 'Netz', '2022-01-01', ${BEN}, '2014-03-03'),
    (${MARA}, 'Mara', 'Lob', '2022-01-01', null, '1982-02-02'), (${MILO}, 'Milo', 'Lob', '2022-01-01', ${MARA}, '2015-06-06')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${GINA})`;
  assert.equal((await admin('POST', '/api/admin/users', { username: 'gina', displayName: 'gina', password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
  await sql`insert into tco.mitgliedera (adrnr) values (${GINA}) on conflict (adrnr) do nothing`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${GINA} from core.users where username = 'gina' on conflict (benutzer_id) do update set adrnr = excluded.adrnr`;
  const gina = await anmelden('gina');
  let r = await admin('POST', K, { titel: 'Sommerfest Familie', beginn: tage(51) });
  const fest = r.body.id as number;
  const Z = `von=${tag(50)}&bis=${tag(52)}`;
  const stand = async () => Object.fromEntries((await sql`select adrnr, status from tco.kal_anmeldungen where event_id = ${fest}`).map((a) => [a.adrnr, a.status]));

  r = await gina('GET', `${K}?${Z}`);
  assert.deepEqual(r.body.familie.map((f: any) => f.name), ['Gina Netz', 'Kira Netz', 'Ben Netz'], 'gleicher Zahler = Familie, in beide Richtungen');
  assert.equal(r.body.familiensicht, true);
  assert.equal((await gina('POST', `${K}/${fest}/rueckmeldung-familie`, { dabei: [KIRA, MILO] })).status, 403, 'Milo gehört noch nicht dazu');
  assert.equal((await gina('POST', `${K}/${fest}/rueckmeldung-familie`, { dabei: [KIRA] })).status, 200);
  assert.deepEqual(await stand(), { [GINA]: 'ABSAGE', [KIRA]: 'ZUSAGE', [BEN]: 'ABSAGE' });

  // Familienverknüpfung pflegen: nur mit Änderungsrecht, nicht doppelt, nicht mit sich selbst oder innerhalb der Familie
  assert.equal((await gina('POST', `${MG}/m/${BEN}/familie`, { adrnr: MARA })).status, 403);
  assert.equal((await admin('POST', `${MG}/m/${BEN}/familie`, { adrnr: BEN })).status, 400);
  assert.equal((await admin('POST', `${MG}/m/${BEN}/familie`, { adrnr: GINA })).status, 400, 'zahlt schon über Ben');
  r = await admin('POST', `${MG}/m/${BEN}/familie`, { adrnr: MARA });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Mara Lob/);
  assert.equal((await admin('POST', `${MG}/m/${MARA}/familie`, { adrnr: BEN })).status, 400, 'bereits verknüpft');
  assert.equal((await admin('POST', `${MG}/m/${GINA}/familie`, { adrnr: MILO })).status, 400, 'über Ben ↔ Mara schon eine Familie');

  // Mitgliederverwaltung zeigt die ganze Familie; lösen lässt sich nur die direkte Verknüpfung
  r = await admin('GET', `${MG}/m/${BEN}`);
  assert.deepEqual(r.body.familie.filter((p: any) => p.rolle === 'Familienverknüpfung').map((p: any) => [p.name, p.verknuepft]), [['Mara Lob', true], ['Milo Lob', false]]);
  assert.ok(r.body.familie.some((p: any) => p.name === 'Gina Netz' && p.rolle === 'Zahlt über dieses Mitglied' && !p.verknuepft));

  // jetzt meldet Gina die ganze Familie an – auch das Kind des anderen Zahlers
  r = await gina('GET', `${K}?${Z}`);
  assert.deepEqual(r.body.familie.map((f: any) => f.name), ['Gina Netz', 'Mara Lob', 'Kira Netz', 'Milo Lob', 'Ben Netz']);
  assert.equal((await gina('POST', `${K}/${fest}/rueckmeldung-familie`, { dabei: [GINA, KIRA, MILO] })).status, 200);
  assert.deepEqual(await stand(), { [GINA]: 'ZUSAGE', [KIRA]: 'ZUSAGE', [BEN]: 'ABSAGE', [MARA]: 'ABSAGE', [MILO]: 'ZUSAGE' });

  // Verknüpfung lösen: die Zahler-Familie bleibt, die andere Familie ist wieder getrennt
  assert.equal((await admin('POST', `${MG}/m/${MARA}/familie/loesen`, { adrnr: GINA })).status, 404);
  assert.equal((await admin('POST', `${MG}/m/${MARA}/familie/loesen`, { adrnr: BEN })).status, 200);
  assert.equal((await gina('POST', `${K}/${fest}/rueckmeldung-familie`, { dabei: [MILO] })).status, 403);
  assert.equal((await gina('GET', `${K}?${Z}`)).body.familie.length, 3);

  await sql`delete from tco.kal_events where id = ${fest}`;
  await sql`delete from tco.mitgliedera where adrnr = ${GINA}`;
  await sql`delete from tco.mitglieder where adrnr in (${GINA}, ${KIRA}, ${MARA}, ${MILO})`;
});

test('Einladungslink: Vorschau, Versand je E-Mail-Adresse, Hinweis für Empfänger ohne Zugang, Verlauf', async () => {
  const http = await import('node:http');
  const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
  const mails: { an: string; betreff: string; text: string }[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      mails.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'gesendet', message_id: `kal${mails.length}` }));
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const port = (server.address() as { port: number }).port;
  const mailAn = (an: string) => mails.filter((m) => m.an.toLowerCase() === an);
  try {
    // Anna hat einen Zugang, Carl nicht; Dora und Emil teilen sich eine Adresse (Familie), Finn hat keine
    const DORA = '0000000571', EMIL = '0000000572', FINN = '0000000573';
    await sql`insert into tco.mitglieder (adrnr, vorname, nachname, email, eintritt) values
              (${DORA}, 'Dora', 'Volley', 'familie@example.org', '2020-01-01'), (${EMIL}, 'Emil', 'Volley', 'Familie@Example.org', '2020-01-01'), (${FINN}, 'Finn', 'Ohnemail', null, '2020-01-01')`;
    await sql`insert into tco.mitgliedera (adrnr) values (${DORA}), (${EMIL}), (${FINN})`;
    await sql`update tco.mitglieder set email = 'anna@example.org' where adrnr = ${ANNA}`;
    await sql`update tco.mitglieder set email = 'carl@example.org' where adrnr = ${CARL}`;
    let r = await admin('POST', `${K}/pflege/gruppen`, { name: 'Einladungsrunde' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const g = r.body.id;
    for (const a of [ANNA, CARL, DORA, EMIL, FINN]) assert.equal((await admin('POST', `${K}/pflege/gruppen/${g}/mitglieder`, { adrnr: a })).status, 200);
    r = await admin('POST', K, { titel: 'Saisoneröffnung', ort: 'Clubhaus', beginn: tage(20), gruppen: [g], anmeldeschluss: tage(15) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const ev = r.body.id;
    const E = `${K}/${ev}/einladung`;

    // nur mit Pflegerecht
    const anna = client();
    assert.equal((await anna('POST', '/api/auth/login', { username: 'anna', password: 'neues-passwort' })).status, 200);
    assert.equal((await anna('GET', E)).status, 403);
    assert.equal((await anna('POST', E, { an: 'ALLE', betreff: 'x', text: 'y' })).status, 403);

    // ohne Portal-Adresse: kein Link, kein Versand
    delete process.env.PORTAL_URL;
    await sql`delete from core.settings where key = 'portal.url'`;
    r = await admin('GET', E);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.link, null);
    assert.equal(r.body.senden, false);
    assert.match(r.body.grund, /Portal-Adresse/);
    assert.equal((await admin('POST', E, { an: 'ALLE', betreff: 'x', text: 'y' })).status, 400);

    // mit Portal-Adresse, aber ohne Mailversand: Link zum Kopieren, Versand gesperrt
    assert.equal((await admin('PUT', '/api/settings', { 'portal.url': 'https://portal.example.org' })).status, 200);
    await sql`update core.verbindungen set url = '' where id = 'mail'`;
    verbindungenCacheLeeren();
    const link = `https://portal.example.org/tco/kalender?veranstaltung=${ev}`;
    r = await admin('GET', E);
    assert.equal(r.body.link, link);
    assert.equal(r.body.senden, false);
    assert.match(r.body.grund, /Mailversand/);
    assert.equal((await admin('POST', E, { an: 'ALLE', betreff: 'x', text: link })).status, 400);

    await sql`insert into core.verbindungen (id, url, auth_art, header_name, geheimnis) values ('mail', ${`http://127.0.0.1:${port}/webhook/mail`}, 'header', 'X-TCO-Key', 'k')
              on conflict (id) do update set url = excluded.url, auth_art = 'header', header_name = 'X-TCO-Key', geheimnis = excluded.geheimnis`;
    verbindungenCacheLeeren();
    r = await admin('GET', E);
    assert.equal(r.body.senden, true, JSON.stringify(r.body.grund));
    assert.match(r.body.betreff, /Einladung – Saisoneröffnung/);
    for (const teil of [link, 'Saisoneröffnung', 'Ort: Clubhaus', 'Bitte melde dich bis', '{Vorname}', '{Zugang}']) assert.ok(r.body.text.includes(teil), `Vorbelegung enthält „${teil}“`);
    assert.deepEqual(r.body.personen, [
      { name: 'Anna Aufschlag', mail: true, zugang: true, offen: true }, { name: 'Carl Linie', mail: true, zugang: false, offen: true },
      { name: 'Finn Ohnemail', mail: false, zugang: false, offen: true }, { name: 'Dora Volley', mail: true, zugang: false, offen: true },
      { name: 'Emil Volley', mail: true, zugang: false, offen: true },
    ]);
    assert.deepEqual(r.body.verlauf, []);
    const vorlage = { betreff: r.body.betreff as string, text: r.body.text as string };

    // „ohne Rückmeldung“: Anna hat zugesagt und bekommt nichts; die Familie eine Nachricht; ohne Zugang mit Hinweis auf die Registrierung
    assert.equal((await anna('POST', `${K}/${ev}/rueckmeldung`, { status: 'ZUSAGE' })).status, 200);
    r = await admin('POST', E, { an: 'OFFEN', ...vorlage });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.gesendet, 2);
    assert.deepEqual(r.body.fehler, []);
    assert.deepEqual(r.body.ohneMail, ['Finn Ohnemail']);
    assert.equal(r.body.text, '2 Einladungen gesendet, 1 ohne E-Mail-Adresse.');
    assert.equal(mails.length, 2);
    assert.equal(mailAn('anna@example.org').length, 0);
    const carl = mailAn('carl@example.org')[0];
    assert.match(carl.text, /^Hallo Carl,/);
    assert.ok(carl.text.includes(link));
    assert.match(carl.text, /Noch kein Zugang zum Vereinsportal\?.*registrieren/s);
    assert.doesNotMatch(carl.text, /\{[A-Za-z]+\}/, 'kein Platzhalter bleibt stehen');
    assert.match(mailAn('familie@example.org')[0].text, /^Hallo Dora und Emil,/);

    // der Link muss im Text stehen
    r = await admin('POST', E, { an: 'ALLE', betreff: 'Einladung', text: 'Hallo {Vorname}, kommt alle!' });
    assert.equal(r.status, 400);
    assert.match(r.body.message, /fehlt der Link/);
    assert.equal(mails.length, 2);

    // „alle“ mit eigenem Text: Anna (mit Zugang) ohne den Hinweis
    r = await admin('POST', E, { an: 'ALLE', betreff: 'Erinnerung: {Titel}', text: 'Hallo {Vorname}, bitte hier an- oder abmelden: {Link}\n\n{Zugang}' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.gesendet, 3);
    const an = mailAn('anna@example.org')[0];
    assert.equal(an.betreff, 'Erinnerung: Saisoneröffnung');
    assert.equal(an.text, `Hallo Anna, bitte hier an- oder abmelden: ${link}`);
    assert.match(mailAn('carl@example.org')[1].text, /registrieren/);

    r = await admin('GET', E);
    assert.deepEqual(r.body.verlauf.map((x: any) => [x.an, x.gesendet, x.fehler, x.von]), [['ALLE', 3, 0, 'Admin'], ['OFFEN', 2, 0, 'Admin']]);
    assert.equal(r.body.personen.find((p: any) => p.name === 'Anna Aufschlag').offen, false);

    // abgesagt: keine Einladung mehr
    await sql`update tco.kal_events set abgesagt = true where id = ${ev}`;
    r = await admin('GET', E);
    assert.equal(r.body.senden, false);
    assert.match(r.body.grund, /abgesagt/);
    assert.equal((await admin('POST', E, { an: 'ALLE', ...vorlage })).status, 400);
    assert.equal(mails.length, 5);

    // der Text lässt sich unter Einstellungen → E-Mail-Texte vorbelegen
    await sql`update tco.kal_events set abgesagt = false where id = ${ev}`;
    r = await admin('PUT', '/api/m/tco/mailtexte/kalender.einladung', { betreff: 'Komm zu {Titel}', text: 'Hallo {Vorname},\n\n{Termin}\n\n{Link}' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await admin('GET', E);
    assert.equal(r.body.betreff, 'Komm zu Saisoneröffnung');
    assert.match(r.body.text, new RegExp(`^Hallo \\{Vorname\\},\\n\\n.+ Uhr\\n\\n${link.replace(/[.?]/g, '\\$&')}$`));
    assert.equal((await admin('PUT', '/api/m/tco/mailtexte/kalender.einladung', { betreff: 'x', text: 'ohne Link' })).status, 400, 'der Link ist Pflicht');

    await sql`delete from tco.kal_events where id = ${ev}`;
    assert.equal(Number((await sql`select count(*)::int as n from tco.kal_einladungen where event_id = ${ev}`)[0].n), 0, 'Verlauf geht mit der Veranstaltung');
    await sql`delete from tco.mitglieder where adrnr in (${DORA}, ${EMIL}, ${FINN})`;
  } finally {
    await new Promise<void>((ok) => server.close(() => ok()));
  }
});

test('Warteliste mit Nachrücken, Helferplan und Teilnahmegebühr als Forderung für die Sollstellung', async () => {
  const daten = { titel: 'Grillabend', beginn: tage(300), ende: tage(300.2) };
  const anna = client(), ben = client();
  assert.equal((await anna('POST', '/api/auth/login', { username: 'anna', password: 'neues-passwort' })).status, 200);
  assert.equal((await ben('POST', '/api/auth/login', { username: 'ben', password: 'neues-passwort' })).status, 200);
  let r = await admin('POST', K, { ...daten, max_teilnehmer: 1, gebuehr: 12.5 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ev = r.body.id as number;

  // Warteliste: Anna hat den Platz, Ben wartet; Anna sagt ab → Ben rückt nach
  assert.equal((await anna('POST', `${K}/${ev}/rueckmeldung`, { status: 'ZUSAGE' })).body.status, 'ZUSAGE');
  r = await ben('POST', `${K}/${ev}/rueckmeldung`, { status: 'ZUSAGE' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'WARTELISTE');
  r = await ben('GET', `${K}/${ev}`);
  assert.deepEqual([r.body.event.mein_status, r.body.event.mein_platz, r.body.event.warteliste, r.body.event.zusagen, r.body.event.gebuehr], ['WARTELISTE', 1, 1, 1, 12.5]);
  assert.equal((await anna('POST', `${K}/${ev}/rueckmeldung`, { status: 'ABSAGE' })).status, 200);
  assert.deepEqual((await sql`select adrnr, status, wartet_seit from tco.kal_anmeldungen where event_id = ${ev} order by adrnr`).map((x) => [x.adrnr, x.status, x.wartet_seit]),
    [[ANNA, 'ABSAGE', null], [BEN, 'ZUSAGE', null]]);
  // Pflege setzt Carl auf die Warteliste; mehr Plätze → Carl rückt nach, die Gebühr bleibt unverändert
  assert.equal((await admin('POST', `${K}/${ev}/teilnehmer`, { adrnr: CARL, status: 'WARTELISTE' })).status, 200);
  r = await admin('PUT', `${K}/${ev}`, { ...daten, max_teilnehmer: 2 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await sql`select status from tco.kal_anmeldungen where event_id = ${ev} and adrnr = ${CARL}`)[0].status, 'ZUSAGE');
  assert.equal(Number((await sql`select gebuehr from tco.kal_events where id = ${ev}`)[0].gebuehr), 12.5, 'Gebühr bleibt, wenn die Anfrage sie nicht nennt');

  // Helferplan: Aufgaben anlegen, selbst eintragen, besetzt, Pflege trägt andere ein
  r = await admin('PUT', `${K}/${ev}/helfer`, { aufgaben: [{ titel: 'Grill', zeit: '18–20 Uhr', anzahl: 1 }, { titel: 'Abbau', anzahl: 2 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await anna('GET', `${K}/${ev}/helfer`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.aufgaben.map((a: any) => [a.titel, a.zeit, a.anzahl, a.besetzt, a.ich]), [['Grill', '18–20 Uhr', 1, 0, false], ['Abbau', null, 2, 0, false]]);
  const [grill, abbau] = r.body.aufgaben.map((a: any) => a.id as number);
  assert.equal((await anna('POST', `${K}/${ev}/helfer/${grill}`, { dabei: true })).status, 200);
  r = await ben('POST', `${K}/${ev}/helfer/${grill}`, { dabei: true });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /schon besetzt/);
  assert.equal((await ben('POST', `${K}/${ev}/helfer/${grill}`, { dabei: true, adrnr: CARL })).status, 403, 'andere trägt nur die Pflege ein');
  assert.equal((await admin('POST', `${K}/${ev}/helfer/${abbau}`, { dabei: true, adrnr: CARL })).status, 200);
  r = await ben('GET', `${K}/${ev}/helfer`);
  assert.deepEqual(r.body.aufgaben.map((a: any) => [a.besetzt, a.namen, a.ich, a.helfer]), [[1, ['Anna Aufschlag'], false, []], [1, ['Carl Linie'], false, []]]);
  assert.equal((await anna('POST', `${K}/${ev}/helfer/${grill}`, { dabei: false })).status, 200);
  assert.equal((await admin('PUT', `${K}/${ev}/helfer`, { aufgaben: [{ id: abbau, titel: 'Abbau und Kehren', anzahl: 3 }] })).status, 200);
  r = await admin('GET', `${K}/${ev}/helfer`);
  assert.deepEqual(r.body.aufgaben.map((a: any) => [a.titel, a.anzahl, a.helfer.map((h: any) => h.adrnr)]), [['Abbau und Kehren', 3, [CARL]]]);

  // Teilnahmegebühr: Ben und Carl haben zugesagt
  r = await admin('GET', `${K}/${ev}/gebuehren`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.gebuehr, r.body.konto, r.body.neu, r.body.neu_betrag, r.body.anmeldung_laeuft], [12.5, null, 2, 25, true]);
  assert.match((await admin('POST', `${K}/${ev}/gebuehren`, { bestaetigt: true })).body.message, /Erlöskonto/);
  assert.match((await admin('PUT', `${K}/${ev}`, { ...daten, max_teilnehmer: 2, gebuehr: 12.5, gebuehr_konto: '8999' })).body.message, /Kontenstamm/);
  await sql`insert into tco.fikonten (konto, name) values ('8010', 'Veranstaltungen') on conflict do nothing`;
  r = await admin('PUT', `${K}/${ev}`, { ...daten, max_teilnehmer: 2, gebuehr: 12.5, gebuehr_konto: '8010' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match((await admin('POST', `${K}/${ev}/gebuehren`, {})).body.message, /Anmeldung läuft noch/);
  assert.equal((await anna('POST', `${K}/${ev}/gebuehren`, { bestaetigt: true })).status, 403);
  r = await admin('POST', `${K}/${ev}/gebuehren`, { bestaetigt: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.anzahl, r.body.summe], [2, 25]);
  assert.match((await admin('POST', `${K}/${ev}/gebuehren`, { bestaetigt: true })).body.message, /keine Teilnahmegebühren/);
  // die Forderungen stehen im Vorschlag der Sollstellung (hier ohne Lastschrift: unter „Ausgeschlossen“)
  const sp = new Date().toISOString().slice(0, 7).replace('-', '');
  r = await admin('POST', '/api/m/tco/soll/vorschlag', { sollper: sp, mitMb: false, mitJt: false, mitFo: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const fo = [...r.body.pos, ...r.body.excl].filter((p: any) => p.beitragsart === 'FO');
  assert.deepEqual(fo.map((p: any) => [p.adrnr, p.betrag, p.artname, p.konto]).sort(), [[BEN, 12.5, 'Teilnahme Grillabend', '8010'], [CARL, 12.5, 'Teilnahme Grillabend', '8010']]);
  // Ben sagt ab: seine Gebühr ist „entfallen“ und lässt sich zurücknehmen
  assert.equal((await ben('POST', `${K}/${ev}/rueckmeldung`, { status: 'ABSAGE' })).status, 200);
  r = await admin('GET', `${K}/${ev}/gebuehren`);
  const b = r.body.zeilen.find((z: any) => z.adrnr === BEN);
  assert.deepEqual([b.status, b.gestellt, b.abweichend], ['ENTFAELLT', 12.5, true]);
  assert.equal((await admin('POST', `${K}/${ev}/gebuehren/${b.forderung_id}/zuruecknehmen`, {})).status, 200);
  r = await admin('GET', `${K}/${ev}/gebuehren`);
  assert.deepEqual(r.body.zeilen.map((z: any) => [z.adrnr, z.status]), [[CARL, 'GESTELLT']]);
  await sql`delete from tco.kal_events where id = ${ev}`;
});

test('Papierliste übertragen und Anmeldeliste drucken: alle auf einmal als Zusage, Personen als Begleitung, Fehler nennt die Zeile', async () => {
  // Anna hat ihr Kennwort im Test oben schon geändert
  const anna = client();
  assert.equal((await anna('POST', '/api/auth/login', { username: 'anna', password: 'neues-passwort' })).status, 200);
  let r = await admin('POST', K, { titel: 'Neujahrsempfang', beginn: tage(9), anmeldung: true, begleitung: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ev = Number(r.body.id);
  // nur mit Pflegerecht
  assert.equal((await anna('POST', `${K}/${ev}/teilnehmer/liste`, { eintraege: [{ adrnr: ANNA }] })).status, 403);
  assert.equal((await anna('GET', `${K}/${ev}/anmeldeliste`)).status, 403);
  // doppelt und leer abgelehnt
  assert.equal((await admin('POST', `${K}/${ev}/teilnehmer/liste`, { eintraege: [{ adrnr: ANNA }, { adrnr: ANNA }] })).status, 400);
  assert.equal((await admin('POST', `${K}/${ev}/teilnehmer/liste`, { eintraege: [] })).status, 400);
  // unbekannte Person in Zeile 2: nichts wird eingetragen
  r = await admin('POST', `${K}/${ev}/teilnehmer/liste`, { eintraege: [{ adrnr: ANNA, personen: 2 }, { adrnr: '0000999999' }] });
  assert.equal(r.status, 400);
  assert.match(r.body.message ?? r.body.error ?? JSON.stringify(r.body), /Zeile 2/);
  assert.equal((await sql`select count(*)::int as n from tco.kal_anmeldungen where event_id = ${ev}`)[0].n, 0);
  // gültig: Zusagen mit Begleitung und Bemerkung
  r = await admin('POST', `${K}/${ev}/teilnehmer/liste`, { eintraege: [{ adrnr: ANNA, personen: 3, kommentar: 'mit Enkeln' }, { adrnr: BEN, personen: 1 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /2 Anmeldungen/);
  assert.deepEqual((await sql`select adrnr, status, begleitung, kommentar from tco.kal_anmeldungen where event_id = ${ev} order by adrnr`).map((x) => [x.adrnr, x.status, x.begleitung, x.kommentar]),
    [[ANNA, 'ZUSAGE', 2, 'mit Enkeln'], [BEN, 'ZUSAGE', 0, null]]);
  // Anmeldeliste als PDF
  r = await admin('GET', `${K}/${ev}/anmeldeliste?angemeldete=1`);
  assert.equal(r.status, 200);
  assert.match(String(r.body).slice(0, 5), /%PDF-/);
  await sql`delete from tco.kal_events where id = ${ev}`;
});

test('Ohne „Nur meine Gruppen“: Mitglieder sehen Termine anderer Gruppen nur zum Ansehen, nie Sitzungen und geschützte Gruppen', async () => {
  const mitglied = client();
  assert.equal((await mitglied('POST', '/api/auth/login', { username: 'anna', password: 'neues-passwort' })).status, 200);
  const gruppe = async (name: string, parent_id: number | null = null) => {
    const r = await admin('POST', `${K}/pflege/gruppen`, { name, parent_id });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.id as number;
  };
  const andere = await gruppe('Fremde Mannschaft'), geschuetzt = await gruppe('Fremde Leitung'), darunter = await gruppe('Fremder Ausschuss', geschuetzt);
  await sql`update tco.kal_gruppen set nur_rollen = '{VORSTAND}' where id = ${geschuetzt}`;
  const anlegen = async (titel: string, kategorie: string, gruppen: number[]) => {
    const r = await admin('POST', K, { titel, kategorie, beginn: tage(300), gruppen, anmeldung: true, teilnehmer_sichtbar: true, online_link: 'https://example.org/intern' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.id as number;
  };
  const spielFremd = await anlegen('Fremdes Spiel', 'MANNSCHAFT', [andere]);
  const sitzung = await anlegen('Fremde Sitzung', 'SITZUNG', [andere]);
  const intern = await anlegen('Interner Termin', 'VERANSTALTUNG', [darunter]);
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${andere}, ${CARL})`;
  assert.equal((await admin('POST', `${K}/${spielFremd}/teilnehmer`, { adrnr: CARL, status: 'ZUSAGE' })).status, 200);

  const zeitraum = `von=${tag(299)}&bis=${tag(301)}`;
  assert.deepEqual((await mitglied('GET', `${K}?${zeitraum}`)).body.events, [], 'voreingestellt nur die eigenen');
  let r = await mitglied('GET', `${K}?${zeitraum}&fremde=1`);
  assert.deepEqual(r.body.events.map((e: any) => [e.titel, e.fremd, e.offen, e.online_link]), [['Fremdes Spiel', true, 'Nur für Fremde Mannschaft.', null]]);
  assert.equal((await mitglied('GET', `${K}/${spielFremd}`)).status, 404);
  r = await mitglied('GET', `${K}/${spielFremd}?fremde=1`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.teilnehmer, { zusagen: [], liste: [], offen: [] });
  assert.ok(!r.text.includes('Linie') && !r.text.includes('example.org'), 'weder Namen noch Online-Link');
  for (const x of [sitzung, intern]) assert.equal((await mitglied('GET', `${K}/${x}?fremde=1`)).status, 404);
  assert.equal((await mitglied('POST', `${K}/${spielFremd}/rueckmeldung`, { status: 'ZUSAGE' })).status, 403);
  // Benutzer ohne Mitglied bekommen keine fremden Termine
  const ohne = client();
  assert.equal((await ohne('POST', '/api/auth/login', { username: 'ohne', password: 'neues-passwort' })).status, 200);
  assert.deepEqual((await ohne('GET', `${K}?${zeitraum}&fremde=1`)).body.events, []);
});

test('In nuLiga gemeldete Spieler sehen das Medenspiel ohne Eintrag in der Gruppe und können zusagen, auch über die Familie', async () => {
  const c = client(), b = client();
  assert.equal((await c('POST', '/api/auth/login', { username: 'anna', password: 'neues-passwort' })).status, 200);
  assert.equal((await b('POST', '/api/auth/login', { username: 'ben', password: 'neues-passwort' })).status, 200);
  const KIND = '0000000591', benIdNr = 'NU-BEN';
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, adrnrkih) values (${KIND}, 'Kim', 'Aufschlag', '2020-01-01', ${ANNA})`;
  await sql`insert into tco.mitgliedera (adrnr, id_nr) values (${KIND}, 'NU-KIM')`;
  await sql`update tco.mitgliedera set id_nr = ${benIdNr} where adrnr = ${BEN}`;
  let r = await admin('POST', `${K}/pflege/gruppen`, { name: 'U15 Meldung', parent_id: null });
  const u15 = r.body.id as number;
  r = await admin('POST', K, { titel: 'Medenspiel U15', kategorie: 'MANNSCHAFT', beginn: tage(310), gruppen: [u15], anmeldung: true });
  const e = r.body.id as number;
  await sql`update tco.kal_events set nuliga_id = 'U15#1', nuliga_konkurrenz = 'Junioren U15', nuliga_nr = 1, nuliga_verein = 'TC Oberthal', nuliga_saison = 'Winter 2027' where id = ${e}`;
  const [alt] = await sql`insert into tco.sb_meldelisten (saison, verein, konkurrenz) values ('Winter 2026', 'TC Oberthal', 'Junioren U15') returning id`;
  await sql`insert into tco.sb_meldespieler (liste_id, rang, nachname, id_nr) values (${alt.id}, 1, 'Netz', ${benIdNr})`;
  const zeitraum = `von=${tag(309)}&bis=${tag(311)}`;
  const titel = async (x: typeof c) => (await x('GET', `${K}?${zeitraum}`)).body.events.map((ev: any) => ev.titel);
  assert.deepEqual(await titel(c), [], 'ohne Meldung nicht sichtbar');

  const [l] = await sql`insert into tco.sb_meldelisten (saison, verein, konkurrenz) values ('Winter 2027', 'TC Oberthal', 'Junioren U15') returning id`;
  await sql`insert into tco.sb_meldespieler (liste_id, rang, nachname, id_nr) values (${l.id}, 1, 'Aufschlag', 'NU-KIM')`;
  assert.deepEqual(await titel(c), ['Medenspiel U15'], 'Mutter sieht das Spiel des gemeldeten Kindes');
  assert.deepEqual(await titel(b), [], 'Meldung einer anderen Saison zählt nicht');
  r = await c('GET', `${K}/${e}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.event.fremd, false);
  assert.deepEqual(r.body.event.familie.map((f: any) => f.adrnr), [KIND], 'nur das gemeldete Kind');
  assert.equal((await c('GET', `${K}/${e}/helfer`)).status, 200);
  assert.equal((await b('GET', `${K}/${e}/helfer`)).status, 404);
  assert.equal((await b('POST', `${K}/${e}/rueckmeldung`, { status: 'ZUSAGE' })).status, 403);
  assert.equal((await c('POST', `${K}/${e}/rueckmeldung-familie`, { dabei: [KIND] })).status, 200);
  assert.deepEqual((await sql`select adrnr, status from tco.kal_anmeldungen where event_id = ${e}`).map((x) => [x.adrnr, x.status]), [[KIND, 'ZUSAGE']]);
  assert.deepEqual((await admin('GET', `${K}/pflege/mitglieder?event=${e}`)).body.map((m: any) => m.adrnr), [KIND]);
  // Startseite des gemeldeten Spielers selbst
  await sql`insert into tco.sb_meldespieler (liste_id, rang, nachname, id_nr) values (${l.id}, 2, 'Netz', ${benIdNr})`;
  assert.ok((await naechsteTermine(sql as never, BEN, 50)).some((t) => t.id === e));
});
