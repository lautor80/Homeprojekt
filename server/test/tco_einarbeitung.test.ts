/**
 * Einarbeitungsplan für Neumitglieder (Issue #811): Ansprechpartner je Schritt nach Altersklasse, Mannschaft und
 * Amtswechsel (inkl. Vertretung), Organisator der Veranstaltung, Sicht des Mitglieds und der Eltern, automatisches
 * Abhaken, Vorlage in den Checklisten (ohne die Pläne), Erinnerungen.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ansprechpartner, erinnerungFaellig, erinnerungTage, hinweise, istJugend, type AnsprechKontext } from '../../modules/tco/server/einarbeitung/regeln.js';

test('Regeln: Altersklasse, Ansprechpartner, Erinnerung, Hinweise', () => {
  assert.equal(istJugend('2010-06-01', '2026-12-17'), true);
  assert.equal(istJugend('2008-12-17', '2026-12-17'), false, 'am 18. Geburtstag erwachsen');
  assert.equal(istJugend(null, '2026-12-17'), false);
  const k: AnsprechKontext = {
    jugend: false, ressortJugendId: null, ressortSportId: null, checkliste: { adrnr: null, name: 'Vera Vorlage' },
    ressorts: [
      { id: 1, name: 'Sport', handelt_adrnr: 'S', handelt: 'Sina Sport', vertretung_aktiv: false },
      { id: 2, name: 'Jugend', handelt_adrnr: 'J', handelt: 'Jan Jugend', vertretung_aktiv: true },
      { id: 3, name: 'Vorsitz', handelt_adrnr: null, handelt: null, vertretung_aktiv: false },
    ],
    mannschaft: [{ adrnr: 'M', name: 'Max Führer', rolle: 'Mannschaftsführer', gruppe: 'Herren 40' }, { adrnr: 'S', name: 'Sina Sport', rolle: 'Trainer', gruppe: 'Herren 40' }],
    veranstaltungen: [{ adrnr: 'O', name: 'Olga Org', titel: 'Sommerfest', datum: '2027-07-12' }],
  };
  assert.deepEqual(ansprechpartner('SPORT', null, k).map((p) => [p.name, p.rolle]), [['Sina Sport', 'Sport'], ['Max Führer', 'Mannschaftsführer Herren 40']], 'doppelte Person einmal');
  assert.deepEqual(ansprechpartner('SPORT', null, { ...k, jugend: true, mannschaft: [] }).map((p) => [p.name, p.rolle]), [['Jan Jugend', 'Jugend (Vertretung)']]);
  assert.deepEqual(ansprechpartner('SPORT', null, { ...k, ressortSportId: 2, mannschaft: [] }).map((p) => p.name), ['Jan Jugend'], 'eingestelltes Ressort');
  assert.deepEqual(ansprechpartner('VERANSTALTUNG', null, k).map((p) => p.rolle), ['organisiert „Sommerfest“ am 12.07.']);
  assert.deepEqual(ansprechpartner('RESSORT', 3, k).map((p) => p.name), ['Vera Vorlage'], 'Amt unbesetzt: Person der Checkliste');
  assert.deepEqual(ansprechpartner('RESSORT', 3, { ...k, checkliste: null }), []);
  assert.deepEqual(erinnerungTage('42, 14 14'), [14, 42]);
  assert.throws(() => erinnerungTage('0'));
  assert.equal(erinnerungFaellig('2026-01-01', '2026-01-14', [14, 42], []), null);
  assert.equal(erinnerungFaellig('2026-01-01', '2026-01-15', [14, 42], []), 1);
  assert.equal(erinnerungFaellig('2026-01-01', '2026-01-15', [14, 42], [1]), null);
  assert.equal(erinnerungFaellig('2026-01-01', '2026-03-01', [14, 42], []), 2, 'verpasste Stufe wird nicht nachgeholt');
  assert.deepEqual(hinweise({ start: '2026-01-01', stichtag: '2026-02-01', erledigt: 0, gesamt: 7, gebucht: false }), ['noch nichts erledigt', 'noch nie gebucht']);
  assert.deepEqual(hinweise({ start: '2026-01-01', stichtag: '2026-01-20', erledigt: 0, gesamt: 7, gebucht: false }), [], 'erst nach vier Wochen');
});

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { heute } = await import('../src/datum.js');
const { addTage } = await import('../../modules/tco/server/format.js');
const { erinnerungLauf } = await import('../../modules/tco/server/einarbeitung/versand.js');
const { planAnlegen } = await import('../../modules/tco/server/einarbeitung/logik.js');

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
const M = '/api/m/tco';
const ok = (r: { status: number; body: unknown }) => { assert.ok(r.status < 300, JSON.stringify(r.body)); return r.body as any; };
const H = heute();
const KIND_GEB = `${Number(H.slice(0, 4)) - 10}-05-01`;
let neu: ReturnType<typeof client>;
let eltern: ReturnType<typeof client>;

async function benutzer(name: string, adrnr: string) {
  ok(await admin('POST', '/api/admin/users', { username: name, displayName: name, password: 'start-passwort', roles: ['MITGLIED'] }));
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${adrnr} from core.users where username = ${name}`;
  const c = client();
  ok(await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' }));
  return c;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  // Nina neu (erwachsen), Kai neu (10, zahlt über Elke), Sven Sportwart, Jana Jugendwartin, Jörg Vertretung, Mia Mannschaftsführerin, Olaf organisiert
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, email, eintritt, geburtsdatum, adrnrkih, telefon6) values
    ('EA-NEU', 'Nina', 'Neu', 'nina@example.org', ${H}, '1990-01-01', null, null),
    ('EA-ELT', 'Elke', 'Eltern', 'elke@example.org', '2015-01-01', '1985-01-01', null, null),
    ('EA-KID', 'Kai', 'Eltern', null, ${H}, ${KIND_GEB}, 'EA-ELT', null),
    ('EA-SPO', 'Sven', 'Sport', 'sven@example.org', '2000-01-01', '1970-01-01', null, '0171 1234567'),
    ('EA-JUG', 'Jana', 'Jugend', 'jana@example.org', '2000-01-01', '1975-01-01', null, null),
    ('EA-VER', 'Jörg', 'Vertretung', null, '2000-01-01', '1975-01-01', null, null),
    ('EA-MF', 'Mia', 'Führer', 'mia@example.org', '2000-01-01', '1980-01-01', null, null),
    ('EA-ORG', 'Olaf', 'Organisator', 'olaf@example.org', '2000-01-01', '1965-01-01', null, null)`;
  await sql`insert into tco.mitgliedera (adrnr) select adrnr from tco.mitglieder where adrnr like 'EA-%' on conflict do nothing`;
  await sql`update tco.vs_ressorts set adrnr = 'EA-SPO' where name = 'Sport'`;
  await sql`update tco.vs_ressorts set adrnr = 'EA-JUG', vertretung_adrnr = 'EA-VER' where name = 'Jugend'`;
  const [g] = await sql`insert into tco.kal_gruppen (name) values ('Damen 30') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${g.id}, 'EA-NEU', null), (${g.id}, 'EA-MF', 'Mannschaftsführerin')`;
  neu = await benutzer('ea-nina', 'EA-NEU');
  eltern = await benutzer('ea-elke', 'EA-ELT');
  await benutzer('ea-olaf', 'EA-ORG');
});
after(async () => { await app?.close(); await sql.end(); });

let planNeu = 0;
let planKid = 0;
const schritt = async (titel: string) => Number((await sql`select s.id from tco.cl_schritte s join tco.ea_cfg c on c.checkliste_id = s.checkliste_id where s.titel = ${titel}`)[0].id);

test('Plan anlegen: Vorlage aus der Migration, je Mitglied einer, Kandidaten', async () => {
  const d = ok(await admin('GET', `${M}/einarbeitung/vorlage`));
  assert.equal(d.cfg.checkliste, 'Einarbeitungsplan Neumitglieder');
  assert.equal(d.schritte.length, 7);
  assert.deepEqual(d.cfg.erinnerung_tage, [14, 42]);
  const k = ok(await admin('GET', `${M}/einarbeitung/kandidaten`));
  assert.ok(k.some((x: any) => x.adrnr === 'EA-NEU') && !k.some((x: any) => x.adrnr === 'EA-SPO'));
  planNeu = ok(await admin('POST', `${M}/einarbeitung/plaene`, { adrnr: 'EA-NEU' })).id;
  assert.ok(planNeu);
  assert.equal(ok(await admin('POST', `${M}/einarbeitung/plaene`, { adrnr: 'EA-NEU' })).id, null, 'zweiter Plan wird nicht angelegt');
  planKid = (await sql.begin((tx) => planAnlegen(tx as never, 'EA-KID', { automatisch: true })))!;
  assert.ok(planKid);
  // „bei Übernahme anlegen“ ausgeschaltet: automatisch entsteht kein Plan
  await sql`update tco.ea_cfg set anlegen = false`;
  assert.equal(await sql.begin((tx) => planAnlegen(tx as never, 'EA-JUG', { automatisch: true })), null);
  await sql`update tco.ea_cfg set anlegen = true`;
});

test('Ansprechpartner: Altersklasse, Mannschaftsführerin, Amtswechsel und Vertretung', async () => {
  const sport = (p: any) => p.schritte.find((s: any) => s.titel === 'Training bzw. Mannschaft kennenlernen').ansprechpartner.map((a: any) => `${a.name}|${a.rolle}`);
  let p = ok(await admin('GET', `${M}/einarbeitung/plaene/${planNeu}`));
  assert.equal(p.jugend, false);
  assert.deepEqual(sport(p), ['Sven Sport|Sport', 'Mia Führer|Mannschaftsführerin Damen 30']);
  const sven = p.schritte.find((s: any) => s.titel === 'Ersten Platz buchen').ansprechpartner[0];
  assert.equal(sven.email, 'sven@example.org');
  assert.match(sven.whatsapp, /^https:\/\/wa\.me\/491711234567\?text=Hallo%20Sven/);
  // Jugendliche: Jugendwartin
  const k = ok(await admin('GET', `${M}/einarbeitung/plaene/${planKid}`));
  assert.equal(k.jugend, true);
  assert.deepEqual(sport(k), ['Jana Jugend|Jugend']);
  // Amtswechsel: neue Person sofort im Plan; Abwesenheit: Vertretung
  await sql`update tco.vs_ressorts set adrnr = 'EA-ORG' where name = 'Sport'`;
  p = ok(await admin('GET', `${M}/einarbeitung/plaene/${planNeu}`));
  assert.equal(sport(p)[0], 'Olaf Organisator|Sport');
  await sql`update tco.vs_ressorts set adrnr = 'EA-SPO' where name = 'Sport'`;
  await sql`update tco.vs_ressorts set abwesend_von = ${addTage(H, -1)}, abwesend_bis = ${addTage(H, 3)} where name = 'Jugend'`;
  assert.deepEqual(sport(ok(await admin('GET', `${M}/einarbeitung/plaene/${planKid}`))), ['Jörg Vertretung|Jugend (Vertretung)']);
  await sql`update tco.vs_ressorts set abwesend_von = null, abwesend_bis = null where name = 'Jugend'`;
  // eingestelltes Ressort für Erwachsene
  const [anlage] = await sql`select id from tco.vs_ressorts where name = 'Anlage'`;
  await sql`update tco.vs_ressorts set adrnr = 'EA-JUG' where id = ${anlage.id}`;
  await sql`update tco.ea_cfg set ressort_sport_id = ${anlage.id}`;
  assert.equal(sport(ok(await admin('GET', `${M}/einarbeitung/plaene/${planNeu}`)))[0], 'Jana Jugend|Anlage');
  await sql`update tco.ea_cfg set ressort_sport_id = null`;
});

test('Veranstaltung: Organisator ist die verantwortliche Person der Checkliste zur Veranstaltung', async () => {
  const beginn = new Date(Date.now() + 10 * 86_400_000);
  const [e] = await sql`insert into tco.kal_events (titel, kategorie, beginn, erstellt_von) values ('Sommerfest', 'VERANSTALTUNG', ${beginn}, 'Admin') returning id`;
  const [u] = await sql`select id from core.users where username = 'ea-olaf'`;
  const [c] = await sql`insert into tco.cl_checklisten (titel, verantwortlich_id) values ('Sommerfest vorbereiten', ${u.id}) returning id`;
  await sql`insert into tco.cl_bezuege (checkliste_id, event_id) values (${c.id}, ${e.id})`;
  const p = ok(await admin('GET', `${M}/einarbeitung/plaene/${planNeu}`));
  const ap = p.schritte.find((s: any) => s.titel === 'Erste Veranstaltung besuchen').ansprechpartner;
  assert.equal(ap.length, 1);
  assert.equal(ap[0].name, 'Olaf Organisator');
  assert.match(ap[0].rolle, /^organisiert „Sommerfest“ am /);
  assert.equal(ap[0].email, 'olaf@example.org');
});

test('Mitglied: eigener Plan, Eltern sehen den Plan des Kindes, fremde Pläne gesperrt, automatisch abhaken', async () => {
  // Nina hat das Startkennwort noch nicht geändert: Portalzugang noch offen
  ok(await neu('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' }));
  ok(await eltern('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' }));
  let d = ok(await neu('GET', `${M}/einarbeitung/mein`));
  assert.deepEqual(d.plaene.map((p: any) => p.name), ['Nina Neu']);
  const portal = d.plaene[0].schritte.find((s: any) => s.auto === 'PORTALZUGANG');
  assert.equal(portal.stand, 'ERLEDIGT');
  assert.equal(portal.erledigt.von, 'automatisch');
  // selbst abhaken und zurücknehmen
  const kontakt = await schritt('Kontaktdaten prüfen');
  ok(await neu('POST', `${M}/einarbeitung/mein/${planNeu}/schritte/${kontakt}`, { erledigt: true }));
  d = ok(await neu('GET', `${M}/einarbeitung/mein`));
  assert.equal(d.plaene[0].schritte.find((s: any) => s.schritt_id === kontakt).erledigt.von, 'ea-nina');
  assert.equal(d.plaene[0].fortschritt.erledigt, 2);
  // fremder Plan
  assert.equal((await neu('POST', `${M}/einarbeitung/mein/${planKid}/schritte/${kontakt}`, { erledigt: true })).status, 403);
  // Eltern: eigener (keiner) und der des Kindes
  d = ok(await eltern('GET', `${M}/einarbeitung/mein`));
  assert.deepEqual(d.plaene.map((p: any) => p.name), ['Kai Eltern']);
  ok(await eltern('POST', `${M}/einarbeitung/mein/${planKid}/schritte/${kontakt}`, { erledigt: true }));
  // Startseite: Eintrag unter „Meine Aufgaben“
  const start = ok(await eltern('GET', '/api/arbeitsvorrat'));
  const alle = (start.gruppen ?? start).flatMap((g: any) => g.aufgaben ?? []);
  assert.ok(alle.some((a: any) => a.key === `EA_PLAN:${planKid}` && a.titel === 'Einarbeitungsplan Kai Eltern'), JSON.stringify(alle.map((a: any) => a.key)));
  // Platzbuchung und Spielerprofil haken sich ab
  const [u] = await sql`select id from core.users where username = 'ea-nina'`;
  await sql`insert into tco.bookings (bid, datum, status, benutzer_id) values ('EA1', ${H}, '1', ${u.id})`;
  await sql`insert into tco.sp_profile (benutzer_id, adrnr, name, mitglied) values (${u.id}, 'EA-NEU', 'Nina Neu', true)`;
  d = ok(await neu('GET', `${M}/einarbeitung/mein`));
  assert.deepEqual(d.plaene[0].schritte.filter((s: any) => s.stand === 'ERLEDIGT').map((s: any) => s.titel).sort(),
    ['Ersten Platz buchen', 'Kontaktdaten prüfen', 'Portalzugang einrichten', 'Spielerprofil bei den Spielpartnern anlegen']);
});

test('Vorstand: Übersicht mit Fortschritt und Hinweisen, Regel ändern, Plan löschen', async () => {
  // Kai: vor fünf Wochen gestartet, nichts gebucht
  await sql`update tco.cl_bezuege set termin = ${addTage(H, -35)} where id = ${planKid}`;
  const d = ok(await admin('GET', `${M}/einarbeitung`));
  const kai = d.plaene.find((p: any) => p.id === planKid);
  assert.deepEqual(kai.hinweise, ['noch nie gebucht']);
  assert.equal(d.plaene.find((p: any) => p.id === planNeu).fortschritt.erledigt, 4);
  // Regel: Amt ohne Ressort wird abgelehnt
  const kontakt = await schritt('Kontaktdaten prüfen');
  assert.equal((await admin('PUT', `${M}/einarbeitung/vorlage/schritte/${kontakt}`, { regel: 'RESSORT' })).status, 400);
  const [sport] = await sql`select id from tco.vs_ressorts where name = 'Sport'`;
  ok(await admin('PUT', `${M}/einarbeitung/vorlage/schritte/${kontakt}`, { regel: 'RESSORT', ressort_id: sport.id, auto: null }));
  const p = ok(await admin('GET', `${M}/einarbeitung/plaene/${planNeu}`));
  assert.equal(p.schritte.find((s: any) => s.schritt_id === kontakt).ansprechpartner[0].name, 'Sven Sport');
  // Einstellungen: Erinnerung und Altersgrenze
  ok(await admin('PUT', `${M}/einarbeitung/einstellungen`, { checkliste_id: d.cfg.checkliste_id, anlegen: true, erinnerung: '10, 30', jugend_bis: 17, ressort_jugend_id: null, ressort_sport_id: null }));
  assert.deepEqual((await sql`select erinnerung_tage from tco.ea_cfg`)[0].erinnerung_tage, [10, 30]);
  assert.equal((await admin('PUT', `${M}/einarbeitung/einstellungen`, { checkliste_id: d.cfg.checkliste_id, anlegen: true, erinnerung: '400', jugend_bis: 17, ressort_jugend_id: null, ressort_sport_id: null })).status, 400);
  // Vorlage wechseln geht nicht, solange Pläne laufen
  const [x] = await sql`select id from tco.cl_checklisten where titel = 'Sommerfest vorbereiten'`;
  assert.equal((await admin('PUT', `${M}/einarbeitung/einstellungen`, { checkliste_id: x.id, anlegen: true, erinnerung: '14', jugend_bis: 17, ressort_jugend_id: null, ressort_sport_id: null })).status, 400);
  // Mitglied darf die Übersicht nicht sehen
  assert.equal((await neu('GET', `${M}/einarbeitung`)).status, 403);
});

test('Checklisten: Vorlage ohne die Pläne der Neumitglieder, Löschen der Vorlage gesperrt', async () => {
  const [c] = await sql`select checkliste_id from tco.ea_cfg`;
  const d = ok(await admin('GET', `${M}/checklisten`));
  const v = d.checklisten.find((x: any) => x.id === c.checkliste_id);
  assert.ok(v);
  assert.equal(v.bezuege.length, 0);
  assert.equal((await admin('DELETE', `${M}/checklisten/${c.checkliste_id}`)).status, 400);
});

test('Erinnerung: je Stufe einmal, an Mitglied bzw. Eltern', async () => {
  // Kai: gestartet vor 35 Tagen, Stufen 10 und 30 → Stufe 2; Nina: heute gestartet → nichts
  let r = await erinnerungLauf('Test', { info: () => {}, warn: () => {} });
  const e = await sql`select bezug_id, stufe from tco.ea_erinnerung order by bezug_id`;
  assert.deepEqual(e.map((x) => [Number(x.bezug_id), Number(x.stufe)]), [[planKid, 2]]);
  assert.equal(r.gesendet, 1, 'Push an den Elternzugang');
  r = await erinnerungLauf('Test', { info: () => {}, warn: () => {} });
  assert.equal(r.gesendet, 0, 'nicht doppelt');
  const { empfaenger } = await import('../../modules/tco/server/einarbeitung/versand.js');
  assert.deepEqual((await empfaenger(sql as never, 'EA-KID', true, 17)).sort(), ['EA-ELT', 'EA-KID']);
  // Plan löschen
  ok(await admin('DELETE', `${M}/einarbeitung/plaene/${planKid}`));
  assert.equal((await sql`select count(*)::int as n from tco.ea_erinnerung`)[0].n, 0);
});
