/**
 * Altersklassen Folgejahr (Menü Jugend): Endpunkte mit Datenbank – Auswertung nach dem Regelwerk der Mitgliedergruppen für das
 * Folgejahr, Abfrage „Für Meldung irrelevant“, Kennzeichen setzen, Berechtigungen (Sportwart vorbelegt).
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
const G = '/api/m/tco/gruppen';
const F = `${G}/folgejahr`;
const KIND = '0000000751', TEEN = '0000000752', GEMELDET = '0000000753', WEG = '0000000754', OHNE = '0000000755';
const JAHR = new Date().getFullYear() + 1;
type Knoten = { id: number; parent_id: number | null; name: string; regel: string | null; gesamt: number; mitglieder: { adrnr: string; name: string; geburtsjahr: number; alter: number; irrelevant: boolean; gemeldet: boolean }[] };

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
let jugend = 0, klein = 0, gross = 0;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  // Alter im Folgejahr: Kind 9, Teen 12, Gemeldet 12; ausgetreten und ohne Geburtsdatum zählen nicht
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, mitglnrn, eintritt, austritt, geburtsdatum, geschlecht) values
              (${KIND}, 'Kira', 'Klein', '751', '2020-01-01', null, ${`${JAHR - 9}-06-15`}, '2'),
              (${TEEN}, 'Tom', 'Gross', '752', '2020-01-01', null, ${`${JAHR - 12}-06-15`}, '1'),
              (${GEMELDET}, 'Gina', 'Gross', '753', '2020-01-01', null, ${`${JAHR - 12}-02-01`}, '2'),
              (${WEG}, 'Willi', 'Weg', '754', '2020-01-01', '2021-12-31', ${`${JAHR - 9}-06-15`}, '1'),
              (${OHNE}, 'Otto', 'Ohne', '755', '2020-01-01', null, null, '1')`;
  await sql`insert into tco.mitgliedera (adrnr, id_nr, meldung_irrelevant) values (${GEMELDET}, '27512345', false)`;
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'AKLESER', name: 'AK-Leser', permissions: ['tco.altersklassen:display'] })).status, 200);
  for (const [u, roles] of [['akleser', ['AKLESER']], ['aksport', ['SPORTWART']], ['aknichts', ['MITGLIED']]] as const) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles })).status, 200);
  }
  const neu = async (name: string, parent_id: number | null) => { const r = await admin('POST', G, { name, parent_id }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.id as number; };
  jugend = await neu('AK Jugend', null);
  klein = await neu('AK bis 10', jugend);
  gross = await neu('AK 11 bis 13', jugend);
  await neu('AK ohne Regel', null);
  const regel = (gruppe_id: number, alter_von: number | null, alter_bis: number | null) => ({ gruppe_id, alter_von, alter_bis, jahrgang: false, geschlecht: '', andere_entfernen: false, aktiv: true });
  const r = await admin('PUT', `${G}/regeln`, { regeln: [regel(jugend, null, 13), regel(klein, null, 10), regel(gross, 11, 13)] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
after(async () => { await app?.close(); await sql.end(); });

test('Auswertung: Vorgabe Folgejahr, Baum nach Regelwerk mit Geburtsjahr und Alter – ohne gespeicherte Zuordnungen', async () => {
  const r = await admin('GET', F);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.jahr, JAHR);
  assert.equal(r.body.stichtag, `${JAHR}-12-31`);
  assert.equal(r.body.irrelevante, 'ALLE');
  assert.equal(r.body.pflege, true);
  assert.equal(r.body.ohneGeburtsdatum, 1);
  assert.equal(r.body.personen, 3);
  const k = r.body.knoten as Knoten[];
  assert.deepEqual(k.map((x) => x.name), ['AK Jugend', 'AK 11 bis 13', 'AK bis 10'], 'Gruppe ohne Regel fehlt, Untergruppen nach Name');
  assert.deepEqual(k[0].mitglieder, [], 'alle über Untergruppen enthalten');
  assert.equal(k[0].gesamt, 3);
  assert.deepEqual(k[2].mitglieder, [{ adrnr: KIND, name: 'Klein, Kira', geburtsjahr: JAHR - 9, alter: 9, irrelevant: false, gemeldet: false }]);
  assert.deepEqual(k[1].mitglieder.map((m) => [m.adrnr, m.name, m.alter, m.gemeldet]), [[GEMELDET, 'Gross, Gina', 12, true], [TEEN, 'Gross, Tom', 12, false]]);
  // nichts wurde zugeordnet
  assert.equal(Number((await sql`select count(*)::int as n from tco.kal_gruppe_mitglieder where gruppe_id = any(${[jugend, klein, gross]})`)[0].n), 0);
  // anderes Jahr: drei Jahre später ist Kira 12 und Tom 15
  const s = (await admin('GET', `${F}?jahr=${JAHR + 3}`)).body.knoten as Knoten[];
  assert.deepEqual(s.find((x) => x.id === gross)!.mitglieder.map((m) => [m.adrnr, m.alter]), [[KIND, 12]]);
  assert.equal(s.find((x) => x.id === jugend)!.gesamt, 1);
  assert.equal((await admin('GET', `${F}?jahr=12`)).status, 400);
});

test('Kennzeichen „Für Meldung irrelevant“ setzen und Abfrage beim Start', async () => {
  const setzen = await admin('POST', `${F}/irrelevant`, { adrnrs: [TEEN], irrelevant: true });
  assert.equal(setzen.status, 200, JSON.stringify(setzen.body));
  assert.equal(setzen.body.text, '1 Mitglied für die Planung ausgenommen.');
  assert.equal((await sql`select meldung_irrelevant from tco.mitgliedera where adrnr = ${TEEN}`)[0].meldung_irrelevant, true);
  const adrnrs = async (wahl: string) => ((await admin('GET', `${F}?irrelevante=${wahl}`)).body.knoten as Knoten[]).flatMap((x) => x.mitglieder.map((m) => m.adrnr)).sort();
  assert.deepEqual(await adrnrs('ALLE'), [KIND, TEEN, GEMELDET].sort());
  assert.deepEqual(await adrnrs('OHNE'), [KIND, GEMELDET].sort());
  assert.deepEqual(await adrnrs('NUR'), [TEEN]);
  const alle = (await admin('GET', F)).body.knoten as Knoten[];
  assert.equal(alle.find((x) => x.id === gross)!.mitglieder.find((m) => m.adrnr === TEEN)!.irrelevant, true);
  // gemeldet (mit ID-Nr.): eigenes Kennzeichen „von der Planung ausgenommen“ – „Für Meldung irrelevant“ bleibt Nein
  const gemeldet = await admin('POST', `${F}/irrelevant`, { adrnrs: [GEMELDET], irrelevant: true });
  assert.equal(gemeldet.status, 200, JSON.stringify(gemeldet.body));
  const [g] = await sql`select meldung_irrelevant, planung_ausgenommen, id_nr from tco.mitgliedera where adrnr = ${GEMELDET}`;
  assert.deepEqual([g.meldung_irrelevant, g.planung_ausgenommen, g.id_nr], [false, true, '27512345']);
  assert.deepEqual(await adrnrs('OHNE'), [KIND]);
  assert.deepEqual(await adrnrs('NUR'), [TEEN, GEMELDET].sort());
  const mit = ((await admin('GET', F)).body.knoten as Knoten[]).find((x) => x.id === gross)!.mitglieder.find((m) => m.adrnr === GEMELDET)!;
  assert.deepEqual([mit.irrelevant, mit.gemeldet], [true, true]);
  const wieder = await admin('POST', `${F}/irrelevant`, { adrnrs: [GEMELDET], irrelevant: false });
  assert.equal(wieder.body.text, '1 Mitglied wird wieder berücksichtigt.');
  assert.equal((await sql`select planung_ausgenommen from tco.mitgliedera where adrnr = ${GEMELDET}`)[0].planung_ausgenommen, false);
  assert.deepEqual(await adrnrs('NUR'), [TEEN]);
  // zurücknehmen
  assert.equal((await admin('POST', `${F}/irrelevant`, { adrnrs: [TEEN], irrelevant: false })).status, 200);
  assert.deepEqual(await adrnrs('NUR'), []);
  assert.equal((await admin('GET', `${F}?irrelevante=XY`)).status, 400);
});

test('Berechtigungen: Anzeigen ohne Pflege, Sportwart vorbelegt, Mitglied ohne Zugriff', async () => {
  const leser = await anmelden('akleser');
  const l = await leser('GET', F);
  assert.equal(l.status, 200);
  assert.equal(l.body.pflege, false);
  assert.equal((await leser('POST', `${F}/irrelevant`, { adrnrs: [KIND], irrelevant: true })).status, 403);
  const sport = await anmelden('aksport');
  assert.equal((await sport('GET', F)).body.pflege, true);
  assert.equal((await sport('POST', `${F}/irrelevant`, { adrnrs: [KIND], irrelevant: true })).status, 200);
  assert.equal((await sport('POST', `${F}/irrelevant`, { adrnrs: [KIND], irrelevant: false })).status, 200);
  const nichts = await anmelden('aknichts');
  assert.equal((await nichts('GET', F)).status, 403);
});
