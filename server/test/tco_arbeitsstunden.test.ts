/**
 * Integrationstest „Arbeitsstunden“ (Mitglieder) und „Meine Arbeitsstunden“ (Mein Bereich): Vorgabe ohne Pflicht, Einstellungen
 * je Jahr, Altersgrenzen, anteiliges Soll, Meldung des Mitglieds (gemeldet → bestätigt/abgelehnt mit Begründung, zurückziehen),
 * Erfassung durch die Verwaltung mit Bezug zum Arbeitseinsatz, Anrechnung bestätigter Projektstunden (abschaltbar), Befreiung,
 * CSV, Rechte – und: es entsteht keine Sollstellung und keine FI-Buchung.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { aufgaben } = await import('../../modules/tco/server/arbeitsstunden/logik.js');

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
type Client = ReturnType<typeof client>;
const admin = client();
let anna: Client, caro: Client;
const A = '/api/m/tco/arbeitsstunden';
const ANNA = '0000000851', BEN = '0000000852', CARO = '0000000853', DORA = '0000000854', EMIL = '0000000855';
/** laufendes Jahr wie am Server (format.ts, heute()); der 1.1. liegt nie in der Zukunft */
const J = new Date().getFullYear();
const TAG = `${J}-01-01`;
type Zeile = { adrnr: string; name: string; pflicht: string; alter: number | null; monate: number; soll: number; eigen: number; projekt: number; ist: number; gemeldet: number; fehl: number; betrag: number; grund: string | null };
type Stunde = { id: number; adrnr: string; stunden: number; status: string; grund: string | null; event: string | null; quelle: string };

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
async function zeile(adrnr: string): Promise<Zeile | undefined> {
  const r = await admin('GET', `${A}?jahr=${J}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return (r.body.zeilen as Zeile[]).find((z) => z.adrnr === adrnr);
}
const buchungen = async () => {
  const [r] = await sql`select (select count(*) from tco.fibuchungen)::int as fi, (select count(*) from tco.soll_kopf)::int as kopf, (select count(*) from tco.soll_pos)::int as pos`;
  return [r.fi, r.kopf, r.pos];
};

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, austritt, geburtsdatum, mitglnrn) values
    (${ANNA}, 'Anna', 'Arbeit', '2020-01-01', null, '1984-03-01', '851'),
    (${BEN}, 'Ben', 'Jung', '2020-01-01', null, ${`${J - 10}-05-01`}, '852'),
    (${CARO}, 'Caro', 'Neu', ${`${J}-07-01`}, null, '1990-02-01', '853'),
    (${DORA}, 'Dora', 'Weg', '2015-01-01', ${`${J - 1}-12-31`}, '1985-02-01', '854'),
    (${EMIL}, 'Emil', 'Alt', '2000-01-01', null, ${`${J - 70}-02-01`}, '855')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}), (${BEN}), (${CARO}), (${DORA}), (${EMIL}) on conflict do nothing`;
  for (const [u, a] of [['as-anna', ANNA], ['as-caro', CARO]]) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${a} from core.users where username = ${u}`;
  }
  anna = await anmelden('as-anna'); caro = await anmelden('as-caro');
});
after(async () => { await app?.close(); await sql.end(); });

test('Rechte: Mitglieder melden; ansehen und pflegen bekommt per Migration, wer Mitglieder ansieht bzw. pflegt', async () => {
  const rollen = async (p: string) => (await sql`select role_id from core.role_permissions where permission = ${p} order by 1`).map((x) => x.role_id as string);
  assert.ok((await rollen('tco.arbeitsstunden:melden')).includes('MITGLIED'));
  assert.ok(!(await rollen('tco.arbeitsstunden:display')).includes('MITGLIED'));
  // Die Rechtevergabe der Migration an Rollen, wie sie im Verein bestehen (in der leeren Testdatenbank gab es sie beim Migrieren noch nicht):
  // derselbe, wiederholbare Abschnitt der Migration noch einmal
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'AS_VERWALTUNG', name: 'AS Verwaltung', permissions: ['tco.mitglieder:display', 'tco.mitglieder:edit'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'AS_LESER', name: 'AS Leser', permissions: ['tco.mitglieder:display'] })).status, 200);
  const migration = readFileSync(new URL('../../modules/tco/server/migrations/125_arbeitsstunden.sql', import.meta.url), 'utf8');
  const rechte = migration.slice(migration.indexOf('-- Rechte:'));
  assert.equal((rechte.match(/insert into core\.role_permissions/g) ?? []).length, 3);
  assert.ok(!/create table|drop |delete |update /i.test(rechte), 'der Abschnitt vergibt nur Rechte');
  await sql.unsafe(rechte);
  assert.deepEqual((await rollen('tco.arbeitsstunden:edit')).filter((r) => r.startsWith('AS_')), ['AS_VERWALTUNG']);
  assert.deepEqual((await rollen('tco.arbeitsstunden:display')).filter((r) => r.startsWith('AS_')), ['AS_LESER', 'AS_VERWALTUNG']);
  assert.deepEqual(await rollen('tco.arbeitsstunden:edit'), await rollen('tco.mitglieder:edit'));
  // ein Mitglied sieht die Verwaltung nicht und kann sich keine Stunden selbst bestätigen
  assert.equal((await anna('GET', A)).status, 403);
  assert.equal((await anna('GET', `${A}/csv`)).status, 403);
  assert.equal((await anna('GET', `${A}/mitglied/${CARO}`)).status, 403);
  assert.equal((await anna('PUT', `${A}/einstellungen/${J}`, { soll: 1, betrag: 0, alter_von: 18, alter_bis: 65 })).status, 403);
  assert.equal((await anna('POST', `${A}/stunden`, { adrnr: ANNA, datum: TAG, stunden: 5, taetigkeit: 'selbst bestätigt' })).status, 403);
  // nur ansehen: Übersicht ja, Pflege nein
  assert.equal((await admin('POST', '/api/admin/users', { username: 'as-leser', displayName: 'Lea Leser', password: 'start-passwort', roles: ['AS_LESER'] })).status, 200);
  const leser = await anmelden('as-leser');
  const r = await leser('GET', A);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.pflege, false);
  assert.equal((await leser('PUT', `${A}/einstellungen/${J}`, { soll: 1, betrag: 0, alter_von: 18, alter_bis: 65 })).status, 403);
  assert.equal((await leser('PUT', `${A}/befreiung`, { jahr: J, adrnr: ANNA, grund: 'Vorstand' })).status, 403);
  assert.equal((await leser('GET', `${A}/meine`)).status, 403);
});

test('Vorgabe: ohne Einstellungen keine Pflicht (Soll 0, 18–65, Projektstunden angerechnet); im Vorjahr Ausgetretene fehlen', async () => {
  const r = await admin('GET', `${A}?jahr=${J}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.einstellung, { soll: 0, betrag: 0, alter_von: 18, alter_bis: 65, projektzeiten: true, jahr: J, gepflegt: false, konto: null });
  assert.equal(r.body.pflege, true);
  assert.ok(r.body.jahre.includes(J) && r.body.jahre.includes(J - 1));
  const z = r.body.zeilen as Zeile[];
  assert.deepEqual(z.map((x) => x.adrnr), [EMIL, ANNA, BEN, CARO], 'nach Nachname; Dora ist im Vorjahr ausgetreten');
  assert.ok(z.every((x) => x.pflicht === 'KEINE' && x.soll === 0 && x.betrag === 0));
  assert.equal((await admin('GET', `${A}?jahr=${J - 1}`)).body.zeilen.some((x: Zeile) => x.adrnr === DORA), true, 'im Vorjahr noch Mitglied');
});

test('Einstellungen je Jahr: Soll, Betrag, Altersgrenzen; anteiliges Soll bei Eintritt im Jahr', async () => {
  let r = await admin('PUT', `${A}/einstellungen/${J}`, { soll: '10', betrag: '15,50', alter_von: 70, alter_bis: 65, projektzeiten: true });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /untere Altersgrenze/);
  assert.equal((await admin('PUT', `${A}/einstellungen/${J}`, { soll: '-1', betrag: 0, alter_von: 18, alter_bis: 65 })).status, 400);
  r = await admin('PUT', `${A}/einstellungen/${J}`, { soll: '10', betrag: '15,50', alter_von: 18, alter_bis: 65, projektzeiten: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /10,00 Stunden/);
  r = await admin('GET', `${A}?jahr=${J}`);
  assert.deepEqual(r.body.einstellung, { soll: 10, betrag: 15.5, alter_von: 18, alter_bis: 65, projektzeiten: true, jahr: J, gepflegt: true, konto: null });
  const z = Object.fromEntries((r.body.zeilen as Zeile[]).map((x) => [x.adrnr, x]));
  assert.deepEqual([z[ANNA].pflicht, z[ANNA].soll, z[ANNA].monate, z[ANNA].fehl, z[ANNA].betrag], ['PFLICHT', 10, 12, 10, 155]);
  assert.deepEqual([z[BEN].pflicht, z[BEN].alter, z[BEN].soll], ['ALTER', 10, 0]);
  assert.deepEqual([z[EMIL].pflicht, z[EMIL].alter, z[EMIL].betrag], ['ALTER', 70, 0]);
  assert.deepEqual([z[CARO].pflicht, z[CARO].monate, z[CARO].soll, z[CARO].betrag], ['PFLICHT', 6, 5, 77.5]);
  assert.deepEqual(r.body.summen, { personen: 4, pflichtig: 2, befreit: 0, erfuellt: 0, soll: 15, eigen: 0, projekt: 0, ist: 0, gemeldet: 0, fehl: 15, betrag: 232.5 });
  // das Folgejahr übernimmt die Werte als Vorschlag, bis es selbst gepflegt ist; das Vorjahr bleibt bei der Vorgabe
  r = await admin('GET', `${A}?jahr=${J + 1}`);
  assert.deepEqual([r.body.einstellung.soll, r.body.einstellung.gepflegt], [10, false]);
  assert.equal((await admin('GET', `${A}?jahr=${J - 1}`)).body.einstellung.soll, 0);
});

let meldung = 0;

test('Mein Bereich: Mitglied meldet eigene Stunden – sie zählen erst nach der Bestätigung', async () => {
  let r = await anna('GET', `${A}/meine`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.mitglied.adrnr, r.body.jahr, r.body.zeile.soll, r.body.stunden.length], [ANNA, J, 10, 0]);
  r = await anna('POST', `${A}/meine`, { datum: TAG, stunden: '2,5', taetigkeit: '  Hecke   schneiden ' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /bestätigt hat/);
  assert.deepEqual([r.body.zeile.gemeldet, r.body.zeile.ist, r.body.zeile.fehl, r.body.zeile.betrag], [2.5, 0, 10, 155]);
  assert.deepEqual([r.body.stunden[0].status, r.body.stunden[0].taetigkeit, r.body.stunden[0].quelle], ['GEMELDET', 'Hecke schneiden', 'MITGLIED']);
  meldung = r.body.stunden[0].id;
  // eine fremde Adressnummer in der Anfrage wird nicht beachtet – die Person kommt aus der Anmeldung
  r = await anna('POST', `${A}/meine`, { adrnr: CARO, datum: TAG, stunden: 1, taetigkeit: 'für Caro?' });
  assert.equal(r.status, 200);
  assert.equal((await sql`select count(*)::int as n from tco.as_stunden where adrnr = ${CARO}`)[0].n, 0);
  const zweite = (r.body.stunden as Stunde[]).find((s) => s.id !== meldung)!.id;
  // Prüfungen
  const morgen = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  assert.match((await anna('POST', `${A}/meine`, { datum: morgen, stunden: 2, taetigkeit: 'Zukunft' })).body.message, /Zukunft/);
  assert.match((await anna('POST', `${A}/meine`, { datum: TAG, stunden: 30, taetigkeit: 'zu viel' })).body.message, /zwischen 0 und 24/);
  assert.match((await anna('POST', `${A}/meine`, { datum: TAG, stunden: 2, taetigkeit: ' ' })).body.message, /Tätigkeit/);
  // Arbeitsvorrat der Verwaltung
  const av = await aufgaben(sql as never);
  assert.equal(av.length, 1);
  assert.deepEqual([av[0].key, av[0].pfad], ['ARBEITSSTUNDEN', '/tco/arbeitsstunden']);
  assert.match(av[0].text, /2 Meldungen von 1 Mitglied · 3,50 Stunden/);
  r = await admin('GET', `${A}?jahr=${J}`);
  assert.equal(r.body.meldungen.length, 2);
  // fremde Meldung zurückziehen geht nicht, die eigene schon
  assert.equal((await caro('POST', `${A}/meine/${zweite}/loeschen`)).status, 404);
  r = await anna('POST', `${A}/meine/${zweite}/loeschen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.stunden.length, 1);
  // ohne zugeordnetes Mitglied: Hinweis statt Fehler, melden nicht möglich
  r = await admin('GET', `${A}/meine`);
  assert.equal(r.status, 200);
  assert.match(r.body.hinweis, /keinem Mitglied zugeordnet/);
  assert.equal((await admin('POST', `${A}/meine`, { datum: TAG, stunden: 1, taetigkeit: 'x' })).status, 403);
});

test('Verwaltung bestätigt oder lehnt mit Begründung ab; bestätigte Stunden kann das Mitglied nicht mehr zurückziehen', async () => {
  let r = await admin('POST', `${A}/stunden/${meldung}/entscheiden`, { status: 'ABGELEHNT' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /begründen/);
  r = await admin('POST', `${A}/stunden/${meldung}/entscheiden`, { status: 'ABGELEHNT', grund: 'war kein Vereinseinsatz' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await anna('GET', `${A}/meine`);
  assert.deepEqual([r.body.stunden[0].status, r.body.stunden[0].grund, r.body.zeile.gemeldet, r.body.zeile.ist], ['ABGELEHNT', 'war kein Vereinseinsatz', 0, 0]);
  r = await admin('POST', `${A}/stunden/${meldung}/entscheiden`, { status: 'BESTAETIGT' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const z = (await zeile(ANNA))!;
  assert.deepEqual([z.eigen, z.ist, z.gemeldet, z.fehl, z.betrag], [2.5, 2.5, 0, 7.5, 116.25]);
  r = await anna('POST', `${A}/meine/${meldung}/loeschen`);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /bereits bestätigt/);
  assert.equal((await aufgaben(sql as never)).length, 0);
  assert.equal((await admin('POST', `${A}/stunden/999999/entscheiden`, { status: 'BESTAETIGT' })).status, 404);
});

test('Verwaltung erfasst Stunden für ein Mitglied – gleich bestätigt, mit Bezug zum Arbeitseinsatz im Kalender', async () => {
  const [einsatz] = await sql`insert into tco.kal_events (titel, kategorie, beginn) values ('Frühjahrsputz', 'ARBEITSEINSATZ', ${`${J}-01-01T00:00:00+01:00`}) returning id`;
  const [fest] = await sql`insert into tco.kal_events (titel, kategorie, beginn) values ('Sommerfest', 'VERANSTALTUNG', ${`${J}-01-01T00:30:00+01:00`}) returning id`;
  let r = await admin('GET', `${A}?jahr=${J}`);
  assert.deepEqual(r.body.einsaetze, [{ id: einsatz.id, titel: 'Frühjahrsputz', datum: TAG }]);
  r = await admin('POST', `${A}/stunden`, { adrnr: CARO, datum: TAG, stunden: 3, taetigkeit: '', event_id: einsatz.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', `${A}/stunden`, { adrnr: CARO, datum: TAG, stunden: 3, taetigkeit: 'Theke', event_id: fest.id });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /kein Arbeitseinsatz/);
  assert.equal((await admin('POST', `${A}/stunden`, { adrnr: '0000009999', datum: TAG, stunden: 3, taetigkeit: 'Netze' })).status, 404);
  r = await admin('GET', `${A}/mitglied/${CARO}?jahr=${J}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.stunden.length, r.body.stunden[0].status, r.body.stunden[0].event, r.body.stunden[0].quelle], [1, 'BESTAETIGT', 'Frühjahrsputz', 'VERWALTUNG']);
  assert.deepEqual([r.body.zeile.soll, r.body.zeile.ist, r.body.zeile.fehl, r.body.zeile.betrag], [5, 3, 2, 31]);
  assert.equal((await admin('GET', `${A}/mitglied/${DORA}?jahr=${J}`)).status, 404, 'in dem Jahr kein Mitglied');
  // Caro sieht den Arbeitseinsatz zur Auswahl und den eigenen Stand
  r = await caro('GET', `${A}/meine`);
  assert.deepEqual([r.body.einsaetze.length, r.body.zeile.ist, r.body.zeile.monate], [1, 3, 6]);
  // löschen durch die Verwaltung
  const id = (await admin('POST', `${A}/stunden`, { adrnr: CARO, datum: TAG, stunden: 1, taetigkeit: 'versehentlich' })).body.id;
  assert.equal((await admin('DELETE', `${A}/stunden/${id}`)).status, 200);
  assert.equal((await zeile(CARO))!.ist, 3);
});

test('Projektstunden: bestätigte werden angerechnet und getrennt ausgewiesen – abschaltbar', async () => {
  const [p] = await sql`insert into tco.hh_projekt (bezeichnung, beginn, ende, status) values ('AS-Projekt Zaun', ${TAG}, ${`${J}-12-31`}, 'UMSETZUNG') returning id`;
  await sql`insert into tco.hh_projekt_zeit (projekt_id, adrnr, name, datum, stunden, taetigkeit, status) values
    (${p.id}, ${ANNA}, 'Arbeit, Anna', ${TAG}, 4, 'Pfosten setzen', 'BESTAETIGT'),
    (${p.id}, ${ANNA}, 'Arbeit, Anna', ${TAG}, 9, 'noch nicht bestätigt', 'GEMELDET'),
    (${p.id}, ${ANNA}, 'Arbeit, Anna', ${`${J - 1}-06-01`}, 7, 'Vorjahr', 'BESTAETIGT')`;
  let z = (await zeile(ANNA))!;
  assert.deepEqual([z.eigen, z.projekt, z.ist, z.fehl, z.betrag], [2.5, 4, 6.5, 3.5, 54.25]);
  let r = await anna('GET', `${A}/meine`);
  assert.deepEqual(r.body.projektzeiten, [{ datum: TAG, stunden: 4, projekt: 'AS-Projekt Zaun', taetigkeit: 'Pfosten setzen' }]);
  r = await admin('PUT', `${A}/einstellungen/${J}`, { soll: 10, betrag: 15.5, alter_von: 18, alter_bis: 65, projektzeiten: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  z = (await zeile(ANNA))!;
  assert.deepEqual([z.eigen, z.projekt, z.ist, z.fehl], [2.5, 0, 2.5, 7.5]);
  assert.deepEqual((await anna('GET', `${A}/meine`)).body.projektzeiten, []);
  assert.equal((await admin('PUT', `${A}/einstellungen/${J}`, { soll: 10, betrag: 15.5, alter_von: 18, alter_bis: 65, projektzeiten: true })).status, 200);
  // die Projektstunden selbst bleiben unberührt
  assert.equal((await sql`select count(*)::int as n from tco.hh_projekt_zeit where projekt_id = ${p.id}`)[0].n, 3);
});

test('Befreiung je Mitglied und Jahr mit Grund: Soll 0; aufheben stellt die Pflicht wieder her', async () => {
  let r = await admin('PUT', `${A}/befreiung`, { jahr: J, adrnr: ANNA, grund: '  ' });
  assert.equal(r.status, 400);
  assert.equal((await admin('PUT', `${A}/befreiung`, { jahr: J, adrnr: '0000009999', grund: 'Vorstand' })).status, 404);
  r = await admin('PUT', `${A}/befreiung`, { jahr: J, adrnr: ANNA, grund: 'Vorstand' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Arbeit, Anna ist für \d{4} befreit/);
  let z = (await zeile(ANNA))!;
  assert.deepEqual([z.pflicht, z.grund, z.soll, z.ist, z.fehl, z.betrag], ['BEFREIT', 'Vorstand', 0, 6.5, 0, 0]);
  r = await admin('GET', `${A}?jahr=${J}`);
  assert.deepEqual([r.body.summen.pflichtig, r.body.summen.befreit, r.body.summen.soll], [1, 1, 5]);
  // gilt nur für dieses Jahr; Grund ändern überschreibt
  assert.equal((await admin('GET', `${A}?jahr=${J + 1}`)).body.zeilen.find((x: Zeile) => x.adrnr === ANNA).pflicht, 'PFLICHT');
  assert.equal((await admin('PUT', `${A}/befreiung`, { jahr: J, adrnr: ANNA, grund: 'Ehrenmitglied' })).status, 200);
  assert.equal((await zeile(ANNA))!.grund, 'Ehrenmitglied');
  assert.match((await anna('GET', `${A}/meine`)).body.zeile.pflicht_text, /befreit/);
  r = await admin('DELETE', `${A}/befreiung/${J}/${ANNA}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  z = (await zeile(ANNA))!;
  assert.deepEqual([z.pflicht, z.grund, z.soll, z.fehl], ['PFLICHT', null, 10, 3.5]);
  assert.equal((await admin('DELETE', `${A}/befreiung/${J}/${ANNA}`)).status, 404);
});

test('CSV der Jahresübersicht und Änderungsbelege; es entsteht keine Sollstellung und keine FI-Buchung', async () => {
  const r = await admin('GET', `${A}/csv?jahr=${J}`);
  assert.equal(r.status, 200);
  const zeilen = String(r.body).replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(zeilen[0], `Name;Mitgl.-Nr.;Adr.-Nr.;Alter ${J};Monate;Status;Soll;Eigene Stunden;Projektstunden;Ist;Fehlstunden;Betrag`);
  assert.ok(zeilen.includes(`Arbeit, Anna;851;${ANNA};${J - 1984};12;pflichtig;10,00;2,50;4,00;6,50;3,50;54,25`), zeilen.join('\n'));
  assert.ok(zeilen.includes(`Neu, Caro;853;${CARO};${J - 1990};6;pflichtig;5,00;3,00;0,00;3,00;2,00;31,00`), zeilen.join('\n'));
  assert.ok(zeilen.includes('Summe;;;;;2 pflichtig;15,00;5,50;4,00;9,50;5,50;85,25'), zeilen.join('\n'));
  assert.match(zeilen.at(-1)!, /Reine Auswertung – es wurde nichts gebucht/);
  assert.deepEqual(await buchungen(), [0, 0, 0], 'keine FI-Buchung, keine Sollstellung');
  const belege = await admin('GET', `/api/audit/object/ARBEITSSTUNDEN/${ANNA}`);
  assert.equal(belege.status, 200, JSON.stringify(belege.body));
  assert.ok(belege.body.length >= 4, 'Meldung, Entscheidungen, Befreiung');
  assert.ok((await admin('GET', `/api/audit/object/AS_CFG/${J}`)).body.length >= 1);
});

test('Fehlbeträge einziehen: Forderungen stellen, zurücknehmen, Einzug über die Sollstellung, Storno gibt frei, Zahlung von Hand', async () => {
  const E = `${A}/einzug`;
  type EZ = { adrnr: string; status: string; betrag: number; gestellt: number | null; abweichend: boolean; forderung_id: number | null; laufid: string | null };
  const stand = async (a: string) => {
    const r = await admin('GET', `${E}?jahr=${J}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return (r.body.zeilen as EZ[]).find((z) => z.adrnr === a)!;
  };
  // Ausgangslage: Anna 3,5 und Caro 2 Fehlstunden; kein Erlöskonto → nichts stellbar
  let r = await admin('GET', `${E}?jahr=${J}`);
  assert.deepEqual([r.body.laeuft, r.body.konto, r.body.abrechnen, r.body.summen.neu, r.body.summen.neu_betrag], [true, null, true, 2, 85.25]);
  r = await admin('POST', E, { jahr: J, laufend: true });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Erlöskonto/);
  r = await admin('PUT', `${A}/einstellungen/${J}`, { soll: 10, betrag: 15.5, alter_von: 18, alter_bis: 65, projektzeiten: true, konto: '8999' });
  assert.match(r.body.message, /Kontenstamm/);
  await sql`insert into tco.fikonten (konto, name) values ('8007', 'Arbeitsstunden'), ('1200', 'Bank') on conflict do nothing`;
  assert.equal((await admin('PUT', `${A}/einstellungen/${J}`, { soll: 10, betrag: 15.5, alter_von: 18, alter_bis: 65, projektzeiten: true, konto: '8007' })).status, 200);

  // laufendes Jahr nur mit Bestätigung, künftiges nie; Mitglieder dürfen nicht stellen
  assert.match((await admin('POST', E, { jahr: J })).body.message, /läuft noch/);
  assert.match((await admin('POST', E, { jahr: J + 1, laufend: true })).body.message, /noch nicht begonnen/);
  assert.equal((await anna('POST', E, { jahr: J, laufend: true })).status, 403);

  // stellen – erst ohne Caro, dann der Rest; ein zweites Mal entsteht nichts doppelt
  r = await admin('POST', E, { jahr: J, laufend: true, ohne: [CARO] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.anzahl, r.body.summe], [1, 54.25]);
  assert.match((await admin('POST', E, { jahr: J, laufend: true, ohne: [CARO] })).body.message, /keine Fehlbeträge/);
  r = await admin('POST', E, { jahr: J, laufend: true });
  assert.deepEqual([r.body.anzahl, r.body.summe], [1, 31]);
  let a = await stand(ANNA);
  assert.deepEqual([a.status, a.gestellt, a.abweichend], ['GESTELLT', 54.25, false]);
  assert.deepEqual(await buchungen(), [0, 0, 0], 'Stellen bucht nichts und erzeugt keinen Lauf');

  // Stunden nachträglich erfasst: gestellter Betrag weicht ab → zurücknehmen und neu stellen
  assert.equal((await admin('POST', `${A}/stunden`, { adrnr: ANNA, datum: TAG, stunden: 1, taetigkeit: 'Nachtrag' })).status, 200);
  a = await stand(ANNA);
  assert.deepEqual([a.status, a.betrag, a.gestellt, a.abweichend], ['GESTELLT', 38.75, 54.25, true]);
  assert.equal((await admin('POST', `${E}/${a.forderung_id}/zuruecknehmen`, {})).status, 200);
  assert.equal((await stand(ANNA)).status, 'NEU');
  r = await admin('POST', E, { jahr: J, laufend: true });
  assert.deepEqual([r.body.anzahl, r.body.summe], [1, 38.75]);

  // Sollstellung: Anna zahlt per Lastschrift, Caro nicht
  await sql`update tco.mitglieder set zahlungsart = 'L', iban1 = 'DE89370400440532013000', bic1 = 'COBADEFFXXX', einzuglastmandliegtvor = 'J' where adrnr = ${ANNA}`;
  await sql`insert into tco.sepa (adrnr, mandatsnr, status, angelegtam) values (${ANNA}, 'TCO-851', 'X', '2020-01-01')`;
  const sp = new Date().toISOString().slice(0, 7).replace('-', '');
  r = await admin('POST', '/api/m/tco/soll/vorschlag', { sollper: sp, mitMb: false, mitJt: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.pos.length + r.body.excl.length, 0, 'ohne den Haken „Sonstige Forderungen“ kommen sie nicht vor');
  r = await admin('POST', '/api/m/tco/soll/vorschlag', { sollper: sp, mitMb: false, mitJt: false, mitFo: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const fo = r.body.pos.find((p: any) => p.adrnr === ANNA);
  assert.ok(fo, JSON.stringify(r.body.excl));
  assert.deepEqual([fo.beitragsart, fo.betrag, fo.artname, fo.konto], ['FO', 38.75, `Arbeitsstunden ${J}`, '8007']);
  assert.match(r.body.excl.find((p: any) => p.adrnr === CARO).meldung, /Keine Lastschrift/);

  await sql`update tco.verein set iban = 'DE02 1203 0000 0000 2020 51', bic = 'BYLADEM1001' where id = 1`;
  r = await admin('PUT', '/api/m/tco/soll/cfg', { gl_name: 'TC Test', gl_id: 'DE98ZZZ09999999999', bankkonto: '1200', vorlauf: 2 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const faellig = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  r = await admin('POST', '/api/m/tco/soll/laeufe', { sollper: sp, mitMb: false, mitJt: false, mitFo: true, faellig, ohne: [] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ok, true, JSON.stringify(r.body.meldungen));
  const laufid = r.body.laufid as string;
  a = await stand(ANNA);
  assert.deepEqual([a.status, a.laufid], ['IM_LAUF', laufid]);
  assert.match((await admin('POST', `${E}/${a.forderung_id}/zuruecknehmen`, {})).body.message, /Lastschriftlauf/);
  assert.equal((await stand(CARO)).status, 'GESTELLT', 'Caro steht in keinem Lauf');

  // Lauf stornieren gibt die Forderung wieder frei
  assert.equal((await admin('POST', `/api/m/tco/soll/laeufe/${laufid}/storno`, { grund: 'Test' })).status, 200);
  a = await stand(ANNA);
  assert.deepEqual([a.status, a.laufid], ['GESTELLT', null]);

  // Zahlung außerhalb der Lastschrift vermerken und zurücknehmen
  const c = await stand(CARO);
  assert.match((await admin('POST', `${E}/${c.forderung_id}/bezahlt`, { datum: '2999-01-01' })).body.message, /Zukunft/);
  assert.equal((await admin('POST', `${E}/${c.forderung_id}/bezahlt`, { datum: TAG })).status, 200);
  assert.equal((await stand(CARO)).status, 'BEZAHLT');
  r = await admin('POST', '/api/m/tco/soll/vorschlag', { sollper: sp, mitMb: false, mitJt: false, mitFo: true });
  assert.equal(r.body.excl.some((p: any) => p.adrnr === CARO), false, 'bezahlte Forderungen stehen nicht mehr im Vorschlag');
  assert.equal((await admin('POST', `${E}/${c.forderung_id}/bezahlt`, { datum: null })).status, 200);
  assert.equal((await stand(CARO)).status, 'GESTELLT');
  const [n] = await sql`select count(*)::int as n from tco.soll_forderungen where status <> 'STORNIERT'`;
  assert.equal(n.n, 2, 'je Person und Jahr genau eine Forderung');
});
