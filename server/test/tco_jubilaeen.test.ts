/**
 * Integrationstest „Geburtstage und Jubiläen“ (Mitglieder): Rechte aus der Migration, runde Geburtstage und Vereinsjubiläen
 * im Jahr (nur aktive Mitglieder), „Demnächst“, Geburtsdaten nur mit „Mitglieder anzeigen“, Ehrungen festhalten, ändern und
 * zurücknehmen mit Änderungsbeleg, sonstige Ehrungen, Filter „noch nicht geehrt“ in CSV und Druckliste, Stufen einstellen.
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
const { heute } = await import('../../modules/tco/server/format.js');
const { addTage } = await import('../../modules/tco/server/jubilaeen/regeln.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, roh: res.rawPayload };
  };
}
type Client = ReturnType<typeof client>;
const admin = client();
let leser: Client, pflege: Client, vorstand: Client;
const J = '/api/m/tco/jubilaeen';
const H = heute();
const JAHR = Number(H.slice(0, 4));
// eigene Adressnummern 0000009261 ff.
const SIEBZIG = '0000009261', SILBER = '0000009262', WEG = '0000009263', KUNDE = '0000009264', BALD = '0000009265', UNRUND = '0000009266', GEHT = '0000009267';
const BALD_TAG = addTage(H, 5);
// Schaltjahr rund 30 Jahre zurück: dort gibt es jeden Kalendertag (auch den 29.02.), das Alter ist nie eine Stufe
const BALD_JAHR = JAHR - 30 - ((JAHR - 30) % 4);
let belegeMitglieder = 0;
type Z = { adrnr: string; name: string; zahl: number; datum: string; basis: string; tage: number; rund: boolean; ehrung: { id: number; geehrt_am: string; geehrt_von: string; notiz: string } | null };
const namen = (l: Z[]) => l.map((z) => z.name);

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
  for (const [id, permissions] of [
    ['JUB_MGLESER', ['tco.mitglieder:display']], ['JUB_MGPFLEGE', ['tco.mitglieder:display', 'tco.mitglieder:edit']], ['JUB_FREMD', ['tco.kalender:anmelden']],
  ] as const) {
    assert.equal((await admin('POST', '/api/admin/roles', { id, name: id, permissions })).status, 200, id);
  }
  // Migration 126 noch einmal gegen einen Bestand mit Rollen: sie gibt die Rechte den Rollen der Mitgliederverwaltung
  await sql.unsafe(`drop table tco.ehrungen; drop table tco.jubilaeen_cfg; delete from public.schema_migrations where id in ('tco/126_jubilaeen.sql', 'tco/151_geburtstag_job.sql');`);
  await migrate(activeModules(), () => {});

  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, mitglnrn, eintritt, austritt, geburtsdatum) values
    (${SIEBZIG}, 'Sieglinde', 'Siebzig', '9261', ${`${JAHR - 36}-05-01`}, null, ${`${JAHR - 70}-01-10`}),
    (${SILBER}, 'Silvio', 'Silber', '9262', ${`${JAHR - 25}-03-15`}, null, ${`${JAHR - 41}-08-08`}),
    (${WEG}, 'Walter', 'Weg', '9263', ${`${JAHR - 25}-04-01`}, ${`${JAHR - 1}-12-31`}, ${`${JAHR - 70}-02-02`}),
    (${KUNDE}, 'Konrad', 'Kunde', null, null, null, ${`${JAHR - 70}-03-03`}),
    (${BALD}, 'Berta', 'Bald', '9265', ${`${JAHR - 11}-06-01`}, null, ${`${BALD_JAHR}-${BALD_TAG.slice(5)}`}),
    (${UNRUND}, 'Uwe', 'Unrund', '9266', ${`${JAHR - 12}-06-01`}, null, ${`${JAHR - 71}-01-11`}),
    (${GEHT}, 'Gerda', 'Geht', '9267', ${`${JAHR - 10}-02-01`}, ${`${JAHR}-01-31`}, ${`${JAHR - 46}-07-07`})`;
  belegeMitglieder = (await sql`select count(*)::int as n from core.change_header where object_type = 'MITGLIED'`)[0].n;
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'JUB_LESER', name: 'Jubiläen lesen', permissions: ['tco.jubilaeen:display'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'JUB_PFLEGE', name: 'Jubiläen pflegen', permissions: ['tco.jubilaeen:display', 'tco.jubilaeen:edit'] })).status, 200);
  for (const [u, rolle] of [['jub-leser', 'JUB_LESER'], ['jub-pflege', 'JUB_PFLEGE'], ['jub-vorstand', 'JUB_MGPFLEGE']]) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u === 'jub-vorstand' ? 'Vera Vorstand' : u, password: 'start-passwort', roles: [rolle] })).status, 200);
  }
  leser = await anmelden('jub-leser'); pflege = await anmelden('jub-pflege'); vorstand = await anmelden('jub-vorstand');
});
after(async () => { await app?.close(); await sql.end(); });

test('Rechte: die Migration gibt Anzeigen den Rollen mit „Mitglieder anzeigen“, Pflegen denen mit „Mitglieder pflegen“ – sonst niemandem', async () => {
  const rechte = async (rolle: string) => (await sql`select permission from core.role_permissions where role_id = ${rolle} and permission like 'tco.jubilaeen:%' order by 1`).map((x) => x.permission);
  assert.deepEqual(await rechte('JUB_MGLESER'), ['tco.jubilaeen:display']);
  assert.deepEqual(await rechte('JUB_MGPFLEGE'), ['tco.jubilaeen:display', 'tco.jubilaeen:edit']);
  for (const rolle of ['JUB_FREMD', 'MITGLIED', 'HALLENNUTZER']) assert.deepEqual(await rechte(rolle), [], rolle);
  const ohne = client();
  assert.equal((await ohne('GET', J)).status, 401);
});

test('Jahr: runde Geburtstage und Vereinsjubiläen der aktiven Mitglieder, nach Datum; Vorgabe ist das laufende Jahr', async () => {
  const r = await admin('GET', J);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.jahr, r.body.heute, r.body.geburtsdatum, r.body.pflege, r.body.tage], [JAHR, H, true, true, 30]);
  assert.deepEqual(r.body.stufen, { geburtstage: [18, 50, 60, 65, 70, 75, 80, 85, 90], ab_jaehrlich: 90, jubilaeen: [10, 15, 20, 25, 30, 40, 50, 60, 70] });
  // Walter (ausgetreten), Konrad (Kunde ohne Eintritt) und Uwe (71) fehlen
  assert.deepEqual(r.body.geburtstage.map((z: Z) => [z.name, z.zahl, z.datum, z.basis, z.ehrung]), [['Sieglinde Siebzig', 70, `${JAHR}-01-10`, `${JAHR - 70}-01-10`, null]]);
  // Gerda: 10 Jahre am 01.02., aber zum 31.01. ausgetreten – am Jubiläum kein Mitglied mehr
  assert.deepEqual(r.body.jubilaeen.map((z: Z) => [z.name, z.zahl, z.datum, z.basis]), [['Silvio Silber', 25, `${JAHR}-03-15`, `${JAHR - 25}-03-15`]]);
  assert.deepEqual(r.body.ehrungen, []);

  // Folgejahr: Uwe wird 72 (nicht rund), Sieglinde 71; Jubiläen: keine Stufe 26
  const n = await admin('GET', `${J}?jahr=${JAHR + 1}`);
  assert.deepEqual([n.body.jahr, namen(n.body.geburtstage), namen(n.body.jubilaeen)], [JAHR + 1, [], []]);
  // in drei Jahren: Uwe 15 Jahre Mitglied
  assert.deepEqual(namen((await admin('GET', `${J}?jahr=${JAHR + 3}`)).body.jubilaeen), ['Uwe Unrund']);
  assert.equal((await admin('GET', `${J}?jahr=1800`)).status, 400);
});

test('Demnächst: alle Geburtstage der nächsten 30 Tage, auch die nicht runden – unabhängig vom gewählten Jahr', async () => {
  const r = await admin('GET', `${J}?jahr=${JAHR - 2}`);
  const berta = r.body.demnaechst.find((z: Z) => z.adrnr === BALD) as Z;
  assert.ok(berta, JSON.stringify(r.body.demnaechst));
  assert.deepEqual([berta.name, berta.datum, berta.tage, berta.zahl], ['Berta Bald', BALD_TAG, 5, Number(BALD_TAG.slice(0, 4)) - BALD_JAHR]);
  for (const z of r.body.demnaechst as Z[]) assert.ok(z.tage >= 0 && z.tage <= 30 && ![WEG, KUNDE].includes(z.adrnr), JSON.stringify(z));
  assert.deepEqual([...r.body.demnaechst].sort((a: Z, b: Z) => a.datum.localeCompare(b.datum)), r.body.demnaechst, 'nach Datum');
});

test('Geburtsdaten nur mit „Mitglieder anzeigen“: ohne das Recht bleiben die Vereinsjubiläen – auch in CSV und Druckliste', async () => {
  const r = await leser('GET', J);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.geburtsdatum, r.body.pflege, r.body.geburtstage, r.body.demnaechst], [false, false, [], []]);
  assert.deepEqual(namen(r.body.jubilaeen), ['Silvio Silber']);
  assert.ok(!JSON.stringify(r.body).includes(`${JAHR - 70}-01-10`), 'kein Geburtsdatum in der Antwort');
  for (const liste of ['geburtstage', 'demnaechst']) {
    for (const art of ['csv', 'pdf']) {
      const x = await leser('GET', `${J}/${art}?liste=${liste}`);
      assert.equal(x.status, 403, `${art} ${liste}`);
      assert.match(x.body.message, /Mitglieder anzeigen/);
    }
  }
  assert.equal((await leser('GET', `${J}/csv?liste=jubilaeen`)).status, 200);
  // Lesen heißt nicht pflegen
  assert.equal((await leser('POST', `${J}/ehrungen`, { adrnr: SILBER, art: 'JUBILAEUM', zahl: 25, geehrt_am: H })).status, 403);
  assert.equal((await leser('GET', `${J}/einstellungen`)).status, 403);
  assert.equal((await leser('GET', `${J}/mitglieder`)).status, 403);
  // mit „Mitglieder anzeigen“ aus der Migration: alles zu sehen
  const v = await vorstand('GET', J);
  assert.deepEqual([v.body.geburtsdatum, v.body.pflege, namen(v.body.geburtstage)], [true, true, ['Sieglinde Siebzig']]);
});

let ehrungGeb = 0, ehrungJub = 0;

test('Ehrung festhalten: je Mitglied und Anlass einmal, mit Datum, „durch wen“ und Notiz – in der Liste als erledigt', async () => {
  let r = await vorstand('POST', `${J}/ehrungen`, { adrnr: SIEBZIG, art: 'GEBURTSTAG', zahl: 70, geehrt_am: H, notiz: ' Präsentkorb ' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Ehrung festgehalten: Sieglinde Siebzig, 70\. Geburtstag/);
  ehrungGeb = r.body.id;
  const [e] = await sql`select adrnr, art, zahl, jahr, geehrt_am, geehrt_von, notiz, erfasst_von from tco.ehrungen where id = ${ehrungGeb}`;
  assert.deepEqual({ ...e }, { adrnr: SIEBZIG, art: 'GEBURTSTAG', zahl: 70, jahr: JAHR, geehrt_am: H, geehrt_von: 'Vera Vorstand', notiz: 'Präsentkorb', erfasst_von: 'Vera Vorstand' });

  // zweimal derselbe Anlass geht nicht
  r = await vorstand('POST', `${J}/ehrungen`, { adrnr: SIEBZIG, art: 'GEBURTSTAG', zahl: 70, geehrt_am: H });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /schon festgehalten/);
  // Zukunft, unbekanntes Mitglied, fehlende Zahl, fehlendes Geburtsdatum
  assert.match((await vorstand('POST', `${J}/ehrungen`, { adrnr: SILBER, art: 'JUBILAEUM', zahl: 25, geehrt_am: addTage(H, 2) })).body.message, /in der Zukunft/);
  assert.match((await vorstand('POST', `${J}/ehrungen`, { adrnr: '0000009299', art: 'JUBILAEUM', zahl: 25, geehrt_am: H })).body.message, /gibt es nicht/);
  assert.match((await vorstand('POST', `${J}/ehrungen`, { adrnr: SILBER, art: 'JUBILAEUM', geehrt_am: H })).body.message, /Mitgliedsjahre angeben/);
  assert.match((await vorstand('POST', `${J}/ehrungen`, { adrnr: KUNDE, art: 'JUBILAEUM', zahl: 10, geehrt_am: H })).body.message, /kein Eintrittsdatum/);
  assert.equal((await vorstand('POST', `${J}/ehrungen`, { adrnr: SILBER, art: 'ORDEN', zahl: 25, geehrt_am: H })).status, 400);

  // Jubiläum: „durch wen“ frei, Jahr des Anlasses aus dem Eintritt
  r = await pflege('POST', `${J}/ehrungen`, { adrnr: SILBER, art: 'JUBILAEUM', zahl: 25, geehrt_am: `${JAHR}-01-01`, geehrt_von: '1. Vorsitzender', notiz: 'Ehrennadel in Silber, Urkunde' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  ehrungJub = r.body.id;

  const l = await vorstand('GET', J);
  assert.deepEqual(l.body.geburtstage[0].ehrung, { id: ehrungGeb, geehrt_am: H, geehrt_von: 'Vera Vorstand', notiz: 'Präsentkorb' });
  assert.deepEqual([l.body.jubilaeen[0].ehrung.geehrt_von, l.body.jubilaeen[0].ehrung.notiz], ['1. Vorsitzender', 'Ehrennadel in Silber, Urkunde']);
  assert.deepEqual(l.body.ehrungen.map((x: { name: string; text: string }) => [x.name, x.text]).sort(), [['Sieglinde Siebzig', '70. Geburtstag'], ['Silvio Silber', '25 Jahre Mitglied']]);
});

test('Ehrungen zu Geburtstagen (das Alter verrät das Geburtsjahr) sieht und pflegt nur, wer Mitglieder anzeigen darf', async () => {
  const l = await pflege('GET', J);
  assert.deepEqual(l.body.ehrungen.map((x: { text: string }) => x.text), ['25 Jahre Mitglied']);
  assert.ok(!JSON.stringify(l.body).includes('Geburtstag'));
  let r = await pflege('POST', `${J}/ehrungen`, { adrnr: UNRUND, art: 'GEBURTSTAG', zahl: 71, geehrt_am: H });
  assert.equal(r.status, 403, JSON.stringify(r.body));
  r = await pflege('PUT', `${J}/ehrungen/${ehrungGeb}`, { geehrt_am: H, geehrt_von: 'x', notiz: 'x' });
  assert.equal(r.status, 403);
  assert.equal((await pflege('DELETE', `${J}/ehrungen/${ehrungGeb}`)).status, 403);
  assert.equal((await sql`select notiz from tco.ehrungen where id = ${ehrungGeb}`)[0].notiz, 'Präsentkorb');
  // Änderungshistorie der Ehrung: Recht „Mitglieder anzeigen“
  assert.equal((await pflege('GET', `/api/audit/object/EHRUNG/${ehrungGeb}`)).status, 403);
});

test('CSV und Druckliste: Suche und Filter „noch nicht geehrt“ wirken wie in der Liste', async () => {
  let r = await vorstand('GET', `${J}/csv?liste=jubilaeen&jahr=${JAHR}`);
  assert.equal(r.status, 200);
  const zeilen = String(r.body).replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(zeilen[0], 'Datum;Name;Mitgl.-Nr.;Adr.-Nr.;Mitgliedsjahre;Anlass;Eintritt;Stand;Geehrt am;Geehrt durch;Notiz;Glückwunsch gesendet am;Glückwunsch von');
  assert.equal(zeilen.length, 2);
  assert.match(zeilen[1], new RegExp(`^15\\.03\\.${JAHR};Silvio Silber;9262;${SILBER};25;25 Jahre Mitglied;15\\.03\\.${JAHR - 25};geehrt;.*;1\\. Vorsitzender;Ehrennadel in Silber, Urkunde;;$`));
  // noch nicht geehrt: Silvio fällt heraus
  r = await vorstand('GET', `${J}/csv?liste=jubilaeen&offen=1`);
  assert.equal(String(r.body).trim().split('\r\n').length, 1);
  // in drei Jahren ist Uwes Jubiläum offen; Suche nach Mitgliedsnummer
  r = await vorstand('GET', `${J}/csv?liste=jubilaeen&jahr=${JAHR + 3}&offen=1&suche=9266`);
  assert.match(String(r.body), /Uwe Unrund;9266;.*;15;15 Jahre Mitglied;.*;offen;;;/);
  assert.equal(String((await vorstand('GET', `${J}/csv?liste=jubilaeen&jahr=${JAHR + 3}&suche=niemand`)).body).trim().split('\r\n').length, 1);
  r = await vorstand('GET', `${J}/csv?liste=geburtstage`);
  assert.match(String(r.body), /Datum;Name;Mitgl\.-Nr\.;Adr\.-Nr\.;Alter;Anlass;Geburtsdatum;Stand/);
  assert.match(String(r.body), /Sieglinde Siebzig;9261;.*;70;70\. Geburtstag;.*;geehrt;/);
  assert.equal((await vorstand('GET', `${J}/csv?liste=alles`)).status, 400);

  for (const liste of ['geburtstage', 'jubilaeen', 'demnaechst']) {
    const p = await vorstand('GET', `${J}/pdf?liste=${liste}`);
    assert.equal(p.status, 200, liste);
    assert.equal(p.roh.subarray(0, 5).toString('latin1'), '%PDF-', liste);
  }
});

test('Ehrung ändern und zurücknehmen – mit Änderungsbeleg; danach ist der Anlass wieder offen', async () => {
  let r = await pflege('PUT', `${J}/ehrungen/${ehrungJub}`, { geehrt_am: H, geehrt_von: '2. Vorsitzende', notiz: 'Ehrennadel in Silber' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [e] = await sql`select geehrt_am, geehrt_von, notiz, jahr, zahl from tco.ehrungen where id = ${ehrungJub}`;
  assert.deepEqual({ ...e }, { geehrt_am: H, geehrt_von: '2. Vorsitzende', notiz: 'Ehrennadel in Silber', jahr: JAHR, zahl: 25 });
  assert.match((await pflege('PUT', `${J}/ehrungen/${ehrungJub}`, { geehrt_am: addTage(H, 1), geehrt_von: '', notiz: '' })).body.message, /in der Zukunft/);
  assert.equal((await pflege('PUT', `${J}/ehrungen/999999`, { geehrt_am: H })).status, 404);

  const belege = await vorstand('GET', `/api/audit/object/EHRUNG/${ehrungJub}`);
  assert.equal(belege.status, 200, JSON.stringify(belege.body));
  assert.ok(belege.body.length >= 2, 'Anlage und Änderung');
  assert.match(JSON.stringify(belege.body), /2\. Vorsitzende/);

  r = await pflege('DELETE', `${J}/ehrungen/${ehrungJub}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /wieder offen/);
  assert.equal((await pflege('DELETE', `${J}/ehrungen/${ehrungJub}`)).status, 404);
  assert.equal((await pflege('GET', J)).body.jubilaeen[0].ehrung, null);
  const [{ n }] = await sql`select count(*)::int as n from tco.ehrungen where id = ${ehrungJub}`;
  assert.equal(n, 0);
});

test('Sonstige Ehrung: frei mit Anlass, zählt zum Jahr der Ehrung; Auswahl nur aktive Mitglieder', async () => {
  const m = await pflege('GET', `${J}/mitglieder`);
  assert.equal(m.status, 200);
  const adr = m.body.map((x: { adrnr: string }) => x.adrnr);
  for (const a of [SIEBZIG, SILBER, BALD, UNRUND]) assert.ok(adr.includes(a), a);
  for (const a of [WEG, KUNDE, GEHT]) assert.ok(!adr.includes(a), a);
  assert.deepEqual(Object.keys(m.body[0]).sort(), ['adrnr', 'mitglnrn', 'name'], 'nur Name und Nummer – kein Geburtsdatum');

  assert.match((await pflege('POST', `${J}/ehrungen`, { adrnr: UNRUND, art: 'SONSTIGES', geehrt_am: H })).body.message, /Anlass der Ehrung angeben/);
  let r = await pflege('POST', `${J}/ehrungen`, { adrnr: UNRUND, art: 'SONSTIGES', zahl: 5, anlass: ' Ehrenmitgliedschaft ', geehrt_am: H, notiz: 'Beschluss der Mitgliederversammlung' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const sonst = r.body.id;
  // eine zweite sonstige Ehrung desselben Mitglieds ist möglich
  assert.equal((await pflege('POST', `${J}/ehrungen`, { adrnr: UNRUND, art: 'SONSTIGES', anlass: 'Verdienstnadel', geehrt_am: H })).status, 200);
  const [e] = await sql`select zahl, jahr, anlass from tco.ehrungen where id = ${sonst}`;
  assert.deepEqual({ ...e }, { zahl: null, jahr: JAHR, anlass: 'Ehrenmitgliedschaft' });
  const l = await pflege('GET', J);
  assert.deepEqual(l.body.ehrungen.map((x: { name: string; text: string }) => `${x.name}: ${x.text}`).sort(), ['Uwe Unrund: Ehrenmitgliedschaft', 'Uwe Unrund: Verdienstnadel']);
  assert.deepEqual((await pflege('GET', `${J}?jahr=${JAHR + 1}`)).body.ehrungen, []);
  r = await pflege('PUT', `${J}/ehrungen/${sonst}`, { anlass: '', geehrt_am: H });
  assert.match(r.body.message, /Anlass der Ehrung angeben/);
  assert.equal((await pflege('PUT', `${J}/ehrungen/${sonst}`, { anlass: 'Ehrenmitglied', geehrt_am: H })).status, 200);
  assert.equal((await sql`select anlass from tco.ehrungen where id = ${sonst}`)[0].anlass, 'Ehrenmitglied');
});

test('Einstellungen: Stufen der Geburtstage und Jubiläen ändern – die Listen folgen, festgehaltene Ehrungen bleiben', async () => {
  let r = await pflege('GET', `${J}/einstellungen`);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.geburtstage, r.body.ab_jaehrlich, r.body.jubilaeen, r.body.max], [[18, 50, 60, 65, 70, 75, 80, 85, 90], 90, [10, 15, 20, 25, 30, 40, 50, 60, 70], 130]);
  assert.deepEqual(r.body.vorgabe.jubilaeen, [10, 15, 20, 25, 30, 40, 50, 60, 70]);

  assert.equal((await pflege('PUT', `${J}/einstellungen`, { geburtstage: [71, 0], ab_jaehrlich: null, jubilaeen: [12] })).status, 400);
  assert.match((await pflege('PUT', `${J}/einstellungen`, { geburtstage: [71], ab_jaehrlich: null, jubilaeen: [] })).body.message, /mindestens eine Stufe für die Vereinsjubiläen/);
  assert.match((await pflege('PUT', `${J}/einstellungen`, { geburtstage: [], ab_jaehrlich: null, jubilaeen: [12] })).body.message, /mindestens eine Stufe für die Geburtstage/);
  r = await pflege('PUT', `${J}/einstellungen`, { geburtstage: [71, 18, 71], ab_jaehrlich: null, jubilaeen: [12] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Geburtstage 18, 71 · Jubiläen 12 Jahre/);

  const l = await vorstand('GET', J);
  assert.deepEqual(l.body.stufen, { geburtstage: [18, 71], ab_jaehrlich: null, jubilaeen: [12] });
  assert.deepEqual(namen(l.body.geburtstage), ['Uwe Unrund'], '71 ist jetzt eine Stufe, 70 nicht mehr');
  assert.deepEqual(namen(l.body.jubilaeen), ['Uwe Unrund'], '12 Jahre Mitglied');
  // Sieglindes Ehrung zum 70. bleibt festgehalten
  assert.ok(l.body.ehrungen.some((x: { id: number }) => x.id === ehrungGeb));
  // nur „danach jedes Jahr“ ohne einzelne Stufen
  assert.equal((await pflege('PUT', `${J}/einstellungen`, { geburtstage: [], ab_jaehrlich: 70, jubilaeen: [25] })).status, 200);
  assert.deepEqual(namen((await vorstand('GET', J)).body.geburtstage), ['Sieglinde Siebzig', 'Uwe Unrund']);
  const belege = await pflege('GET', '/api/audit/object/JUBILAEEN_CFG/1');
  assert.equal(belege.status, 200, JSON.stringify(belege.body));
  assert.ok(belege.body.length >= 2);
});

test('Gratulieren: Recht aus der Migration, alle Geburtstage, Bilder öffentlich, Vorbelegung, Testmail, Versand als HTML, Ehrung, „Allen heute gratulieren“', async () => {
  // Migration 130 noch einmal gegen den Bestand mit Rollen: „Gratulieren“ bekommt, wer Ehrungen pflegt
  await sql.unsafe(`drop table tco.glueckwuensche; delete from public.schema_migrations where id = 'tco/130_glueckwuensche.sql';`);
  await migrate(activeModules(), () => {});
  const recht = async (rolle: string) => (await sql`select 1 from core.role_permissions where role_id = ${rolle} and permission = 'tco.jubilaeen:gratulieren'`).length;
  assert.deepEqual([await recht('JUB_MGPFLEGE'), await recht('JUB_PFLEGE'), await recht('JUB_LESER'), await recht('JUB_MGLESER')], [1, 1, 0, 0]);

  // Logo und Motive ohne Anmeldung (für den Mailclient), sonst nichts
  const ohne = client();
  const logo = await ohne('GET', `${J}/bild/logo.png`);
  assert.equal(logo.status, 200);
  assert.deepEqual([...logo.roh.subarray(1, 4)], [0x50, 0x4e, 0x47], 'PNG');
  for (const m of ['sandplatz', 'konfetti', 'netz']) assert.equal((await ohne('GET', `${J}/bild/${m}.png`)).status, 200, m);
  assert.equal((await ohne('GET', `${J}/bild/geheim.png`)).status, 404);
  assert.equal((await ohne('GET', `${J}/bild/logo.jpg`)).status, 400);
  assert.equal((await ohne('GET', `${J}/gruss?adrnr=${UNRUND}&art=GEBURTSTAG&zahl=71`)).status, 401);

  // heute Geburtstag: Hanna (mit E-Mail), Theo (mit E-Mail), Olaf (ohne) – Alter nie eine Stufe (Schaltjahr, damit es den Tag gibt)
  const HANNA = '0000009268', THEO = '0000009269', OLAF = '0000009270';
  const GJ = JAHR - 41 - ((JAHR - 41) % 4);
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, mitglnrn, eintritt, austritt, geburtsdatum, email, geschlecht) values
    (${HANNA}, 'Hanna', 'Heute', '9268', ${`${JAHR - 10}-03-01`}, null, ${`${GJ}-${H.slice(5)}`}, 'hanna@example.org', '2'),
    (${THEO}, 'Theo', 'Heute', '9269', ${`${JAHR - 3}-03-01`}, null, ${`${GJ + 4}-${H.slice(5)}`}, 'theo@example.org', '1'),
    (${OLAF}, 'Olaf', 'Ohnemail', '9270', ${`${JAHR - 3}-03-01`}, null, ${`${GJ - 4}-${H.slice(5)}`}, null, '1')`;
  const http = await import('node:http');
  const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
  const mails: { an: string; betreff: string; text: string; text_format: string; anwendung: string; benutzer: string }[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      mails.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'gesendet', message_id: `gruss${mails.length}` }));
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const port = (server.address() as { port: number }).port;
  try {
    await sql`insert into core.verbindungen (id, url, auth_art, header_name, geheimnis) values ('mail', ${`http://127.0.0.1:${port}/webhook/mail`}, 'header', 'X-TCO-Key', 'k')
              on conflict (id) do update set url = excluded.url, auth_art = excluded.auth_art, header_name = excluded.header_name, geheimnis = excluded.geheimnis`;
    verbindungenCacheLeeren();
    assert.equal((await admin('PUT', '/api/settings', { 'portal.url': 'https://portal.example.org/' })).status, 200);

    // Liste „Alle Geburtstage“: jedes Alter, mit E-Mail und Stand; Leser ohne Mitglieder-Recht sehen sie nicht
    const l = await vorstand('GET', J);
    assert.equal(l.body.gratulieren, true);
    const hanna = (l.body.alle as (Z & { email: string; gruss: unknown })[]).find((z) => z.adrnr === HANNA)!;
    assert.deepEqual([hanna.zahl, hanna.tage, hanna.rund, hanna.email, hanna.gruss], [JAHR - GJ, 0, false, 'hanna@example.org', null]);
    assert.ok(l.body.alle.some((z: Z) => z.adrnr === UNRUND) && !l.body.alle.some((z: Z) => [WEG, KUNDE].includes(z.adrnr)));
    const le = await leser('GET', J);
    assert.deepEqual([le.body.alle, le.body.glueckwuensche, le.body.gratulieren], [[], [], false]);
    // CSV „Alle Geburtstage“ mit Monat
    const csv = await vorstand('GET', `${J}/csv?liste=alle&monat=${Number(H.slice(5, 7))}`);
    assert.equal(csv.status, 200);
    assert.match(csv.body, /Hanna Heute/);
    assert.match(csv.body, /Glückwunsch gesendet am/);
    assert.equal((await vorstand('GET', `${J}/pdf?liste=alle`)).status, 200);

    // ohne „Mitglieder anzeigen“ kein Gratulieren – auch mit dem Recht
    const ohneMg = await pflege('GET', `${J}/gruss?adrnr=${HANNA}&art=GEBURTSTAG&zahl=${JAHR - GJ}`);
    assert.equal(ohneMg.status, 403);
    assert.match(ohneMg.body.message, /Mitglieder anzeigen/);
    assert.equal((await leser('GET', `${J}/gruss?adrnr=${HANNA}&art=GEBURTSTAG&zahl=${JAHR - GJ}`)).status, 403);

    // Vorbelegung: Vorlage „Geburtstag“, Anrede nach Geschlecht, Mitgliedschaft, Absender
    const v = await vorstand('GET', `${J}/gruss?adrnr=${HANNA}&art=GEBURTSTAG&zahl=${JAHR - GJ}`);
    assert.equal(v.status, 200, JSON.stringify(v.body));
    assert.deepEqual([v.body.an, v.body.vorlage, v.body.portal, v.body.ehrungMoeglich, v.body.gruss], ['hanna@example.org', 'geburtstag', 'https://portal.example.org', false, null]);
    assert.equal(v.body.betreff, 'Alles Gute zum Geburtstag, Hanna!');
    assert.ok(v.body.text.startsWith('Liebe Hanna,\n\n'), v.body.text);
    assert.match(v.body.text, new RegExp(`Seit ${JAHR - 10} gehörst du zur TCO-Familie – das sind schon 10 Jahre`));
    assert.match(v.body.text, /gemeinsame Stunden/);
    assert.match(v.body.text, /Vera Vorstand/);
    assert.ok(!/\{[A-Za-z]+\}/.test(v.body.text));
    assert.equal((await vorstand('GET', `${J}/gruss?adrnr=0000000000&art=GEBURTSTAG&zahl=40`)).status, 404);

    const eingabe = { adrnr: HANNA, art: 'GEBURTSTAG', zahl: JAHR - GJ, an: v.body.an, betreff: v.body.betreff, text: `${v.body.text}\n\n<script>x</script>`, motiv: 'konfetti' };
    // Testmail: an die Adresse des Benutzers, nichts festgehalten
    assert.match((await vorstand('POST', `${J}/gruss`, { ...eingabe, test: true })).body.message, /keine E-Mail-Adresse hinterlegt/);
    await sql`update core.users set email = 'vera@example.org' where username = 'jub-vorstand'`;
    let r = await vorstand('POST', `${J}/gruss`, { ...eingabe, test: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.text, /Testmail an vera@example.org/);
    assert.deepEqual([mails.length, mails[0].an, mails[0].betreff, mails[0].text_format, mails[0].anwendung], [1, 'vera@example.org', '[Test] Alles Gute zum Geburtstag, Hanna!', 'html', 'Glückwunsch']);
    assert.equal((await sql`select count(*)::int as n from tco.glueckwuensche`)[0].n, 0);

    // ungültige Adresse, unbekanntes Bild
    assert.match((await vorstand('POST', `${J}/gruss`, { ...eingabe, an: 'kein-at' })).body.message, /Keine gültige E-Mail-Adresse/);
    assert.equal((await vorstand('POST', `${J}/gruss`, { ...eingabe, motiv: 'fremd' })).status, 400);

    // Versand: HTML mit Vereinslogo und Motiv über die Portal-Adresse, Text geschützt; festgehalten
    r = await vorstand('POST', `${J}/gruss`, eingabe);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.text, /Glückwunsch an Hanna Heute gesendet \(hanna@example.org\)/);
    const m = mails[1];
    assert.deepEqual([m.an, m.text_format, m.benutzer], ['hanna@example.org', 'html', 'Vera Vorstand']);
    assert.ok(m.text.includes('src="https://portal.example.org/api/m/tco/jubilaeen/bild/logo.png"'));
    assert.ok(m.text.includes('/bild/konfetti.png'));
    assert.match(m.text, />Liebe Hanna,</);
    assert.ok(m.text.includes('&lt;script&gt;') && !m.text.includes('<script>'));
    const [g] = await sql`select * from tco.glueckwuensche`;
    assert.deepEqual([g.adrnr, g.art, g.zahl, g.jahr, g.an, g.motiv, g.gesendet_von], [HANNA, 'GEBURTSTAG', JAHR - GJ, JAHR, 'hanna@example.org', 'konfetti', 'Vera Vorstand']);
    assert.ok(Number(g.protokoll) > 0, 'Eintrag im E-Mail-Protokoll');
    const n = await vorstand('GET', J);
    assert.equal(n.body.alle.find((z: Z) => z.adrnr === HANNA).gruss.gesendet_von, 'Vera Vorstand');
    assert.deepEqual(n.body.glueckwuensche.map((x: { name: string; zahl: number }) => [x.name, x.zahl]), [['Hanna Heute', JAHR - GJ]]);
    assert.equal((await vorstand('GET', `${J}/gruss?adrnr=${HANNA}&art=GEBURTSTAG&zahl=${JAHR - GJ}`)).body.gruss.an, 'hanna@example.org');

    // runder Geburtstag (Stufen jetzt: ab 70 jedes Jahr): Uwe 71 – zugleich als Ehrung festhalten
    const u = await vorstand('GET', `${J}/gruss?adrnr=${UNRUND}&art=GEBURTSTAG&zahl=71`);
    assert.deepEqual([u.body.rund, u.body.vorlage, u.body.ehrungMoeglich, u.body.an], [true, 'rund70', true, '']);
    assert.ok(u.body.text.startsWith('Hallo Uwe,\n\nzu deinem 71. Geburtstag gratulieren wir dir'), u.body.text);
    r = await vorstand('POST', `${J}/gruss`, { adrnr: UNRUND, art: 'GEBURTSTAG', zahl: 71, an: 'uwe@example.org', betreff: u.body.betreff, text: u.body.text, motiv: '', ehrung: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.text, /Ehrung festgehalten: Uwe Unrund, 71\. Geburtstag/);
    const [e] = await sql`select notiz, geehrt_von from tco.ehrungen where adrnr = ${UNRUND} and art = 'GEBURTSTAG' and zahl = 71`;
    assert.deepEqual([e.notiz, e.geehrt_von], ['Glückwunsch per E-Mail', 'Vera Vorstand']);
    assert.ok(!mails[2].text.includes('/bild/sandplatz') && mails[2].text.includes('/bild/logo.png'), 'ohne Motiv nur das Logo');
    assert.equal((await vorstand('GET', `${J}/gruss?adrnr=${UNRUND}&art=GEBURTSTAG&zahl=71`)).body.ehrungMoeglich, false, 'Ehrung steht schon');

    // Vereinsjubiläum: eigene Vorlage
    const s = await vorstand('GET', `${J}/gruss?adrnr=${SILBER}&art=JUBILAEUM&zahl=25`);
    assert.deepEqual([s.body.vorlage, s.body.betreff], ['jubilaeum', '25 Jahre TCO – danke, Silvio!']);
    assert.match(s.body.text, new RegExp(`Seit ${JAHR - 25} gehörst du zur TCO-Familie`));

    // kein Geburtstagsglückwunsch: in der Liste umschalten (Recht „Gratulieren“ mit „Mitglieder anzeigen“), mit Änderungsbeleg
    const THEO_ALTER = JAHR - GJ - 4;
    assert.equal((await pflege('PUT', `${J}/wunsch`, { adrnr: THEO, gratulieren: false })).status, 403);
    assert.equal((await vorstand('PUT', `${J}/wunsch`, { adrnr: '0000000000', gratulieren: false })).status, 404);
    r = await vorstand('PUT', `${J}/wunsch`, { adrnr: THEO, gratulieren: false });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.text, 'Theo Heute möchte keinen Geburtstagsglückwunsch – vermerkt.');
    assert.equal((await vorstand('PUT', `${J}/wunsch`, { adrnr: THEO, gratulieren: false })).status, 200, 'zweimal schadet nicht');
    const [kg] = await sql`select geaendert_von from tco.kein_glueckwunsch where adrnr = ${THEO}`;
    assert.equal(kg.geaendert_von, 'Vera Vorstand');
    assert.ok((await sql`select 1 from core.change_header where object_type = 'KEIN_GLUECKWUNSCH' and object_key = ${THEO}`).length >= 1, 'Änderungsbeleg');
    const ue = await vorstand('GET', J);
    const zeile = (a: string) => (ue.body.alle as { adrnr: string; keinGruss: boolean }[]).find((x) => x.adrnr === a)!;
    assert.deepEqual([zeile(THEO).keinGruss, zeile(HANNA).keinGruss], [true, false]);
    assert.ok((ue.body.jubilaeen as { keinGruss: boolean }[]).every((x) => !x.keinGruss), 'nur Geburtstage');
    const csvK = await vorstand('GET', `${J}/csv?liste=alle`);
    assert.match(csvK.body, /Glückwunsch erwünscht/);
    assert.match(csvK.body, /Theo Heute;[^\r\n]*;nein\r\n/);
    const vt = await vorstand('GET', `${J}/gruss?adrnr=${THEO}&art=GEBURTSTAG&zahl=${THEO_ALTER}`);
    assert.equal(vt.body.keinGruss, true);
    const nein = await vorstand('POST', `${J}/gruss`, { adrnr: THEO, art: 'GEBURTSTAG', zahl: THEO_ALTER, an: 'theo@example.org', betreff: 'x', text: 'y', motiv: '' });
    assert.equal(nein.status, 400);
    assert.match(nein.body.message, /Theo Heute möchte keinen Geburtstagsglückwunsch/);
    const vorher = mails.length;
    r = await vorstand('POST', `${J}/gruss/heute`, { motiv: 'netz' });
    assert.deepEqual([r.body.gesendet, r.body.keinGruss], [[], ['Theo Heute']]);
    assert.match(r.body.text, /Möchte keinen Glückwunsch: Theo Heute/);
    assert.equal(mails.length, vorher, 'keine Mail an Theo');
    r = await vorstand('PUT', `${J}/wunsch`, { adrnr: THEO, gratulieren: true });
    assert.equal(r.body.text, 'Theo Heute bekommt wieder Geburtstagsglückwünsche.');
    assert.equal((await sql`select 1 from tco.kein_glueckwunsch where adrnr = ${THEO}`).length, 0);

    // Allen heute gratulieren: Theo bekommt die Vorlage, Hanna hat schon, Olaf ohne Adresse
    r = await vorstand('POST', `${J}/gruss/heute`, { motiv: 'netz' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.gesendet, r.body.schon, r.body.ohneMail, r.body.fehler], [['Theo Heute'], ['Hanna Heute'], ['Olaf Ohnemail'], []]);
    const theo = mails.find((x) => x.an === 'theo@example.org')!;
    assert.match(theo.text, />Lieber Theo,</);
    assert.match(theo.text, /bild\/netz\.png/);
    r = await vorstand('POST', `${J}/gruss/heute`, { motiv: 'netz' });
    assert.deepEqual([r.body.gesendet, r.body.schon.sort()], [[], ['Hanna Heute', 'Theo Heute']]);
    assert.equal((await pflege('POST', `${J}/gruss/heute`, { motiv: 'netz' })).status, 403);

    // Job „Geburtstagsglückwünsche per E-Mail und Push“ (Administration → System → Jobs, Mitglieder → Geburtstage)
    const { TCO_JOBS } = await import('../../modules/tco/server/jobs.js');
    const job = TCO_JOBS.find((x) => x.id === 'tco.jubilaeen.geburtstag')!;
    const lauf = async () => {
      const zeilen: { text: string; stufe: string }[] = [];
      let leer = false;
      const text = await job.ausfuehren({
        laufId: 1, manuell: false, von: { id: null, name: 'system (Jobplanung)' }, signal: new AbortController().signal,
        log: (t, stufe = 'info') => { zeilen.push({ text: t, stufe }); }, leer: () => { leer = true; },
      });
      return { text, zeilen, leer };
    };
    await sql`delete from tco.glueckwuensche where adrnr = ${THEO}`;
    const vorJob = mails.length;
    // ohne Unterschrift: nichts senden (Vorgabe nach dem Einspielen)
    let j = await lauf();
    assert.match(String(j.text), /Keine Unterschrift/);
    assert.equal(j.zeilen[0].stufe, 'warnung');
    assert.equal(mails.length, vorJob);
    // Unterschrift und Bild in den Einstellungen – die Stufen bleiben
    const cfg = (await pflege('GET', `${J}/einstellungen`)).body;
    assert.deepEqual([cfg.job_absender, cfg.job_motiv], ['', 'konfetti']);
    assert.equal((await pflege('PUT', `${J}/einstellungen`, { geburtstage: cfg.geburtstage, ab_jaehrlich: cfg.ab_jaehrlich, jubilaeen: cfg.jubilaeen, job_motiv: 'gibtsnicht' })).status, 400);
    r = await pflege('PUT', `${J}/einstellungen`, { geburtstage: cfg.geburtstage, ab_jaehrlich: cfg.ab_jaehrlich, jubilaeen: cfg.jubilaeen, job_absender: '  Tina Test ', job_motiv: 'sandplatz' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const cfg2 = (await pflege('GET', `${J}/einstellungen`)).body;
    assert.deepEqual([cfg2.job_absender, cfg2.job_motiv, cfg2.geburtstage], ['Tina Test', 'sandplatz', cfg.geburtstage]);
    // ohne die Job-Felder bleiben sie unverändert
    assert.equal((await pflege('PUT', `${J}/einstellungen`, { geburtstage: cfg.geburtstage, ab_jaehrlich: cfg.ab_jaehrlich, jubilaeen: cfg.jubilaeen })).status, 200);
    assert.equal((await pflege('GET', `${J}/einstellungen`)).body.job_absender, 'Tina Test');

    j = await lauf();
    assert.match(String(j.text), /Glückwunsch gesendet an Theo Heute/);
    assert.ok(j.zeilen.some((z) => z.text === 'Olaf Ohnemail: keine E-Mail-Adresse – bitte persönlich gratulieren' && z.stufe === 'warnung'));
    assert.ok(j.zeilen.some((z) => z.text === 'Hanna Heute: schon gratuliert'));
    const jobMail = mails.slice(vorJob).find((x) => x.an === 'theo@example.org')!;
    assert.ok(jobMail, 'Mail an Theo');
    assert.match(jobMail.text, /Tina Test/, 'Unterschrift statt Benutzername');
    assert.doesNotMatch(jobMail.text, /Jobplanung/);
    assert.match(jobMail.text, /bild\/sandplatz\.png/);
    const [jg] = await sql`select gesendet_von from tco.glueckwuensche where adrnr = ${THEO}`;
    assert.equal(jg.gesendet_von, 'system (Jobplanung)');
    // zweiter Lauf am selben Tag: niemand doppelt
    const nachJob = mails.length;
    j = await lauf();
    assert.equal(mails.length, nachJob);
    assert.ok(j.zeilen.some((z) => z.text === 'Theo Heute: schon gratuliert'));

    // Nachholen: Gerd hatte gestern Geburtstag, der Versand scheiterte an einer Netzstörung – der Job holt ihn nach.
    // Vera (vorgestern) hatte keinen gescheiterten Versuch: kein Glückwunsch im Nachhinein. Ein Adressfehler wird nie nachgeholt.
    const GERD = '0000009271', VERA = '0000009272', ADRF = '0000009273';
    const gestern = addTage(H, -1), vorgestern = addTage(H, -2);
    const GJ2 = Number(gestern.slice(0, 4)) - 41 - ((Number(gestern.slice(0, 4)) - 41) % 4);
    const GJ3 = Number(vorgestern.slice(0, 4)) - 45 - ((Number(vorgestern.slice(0, 4)) - 45) % 4);
    try {
      await sql`insert into tco.mitglieder (adrnr, vorname, nachname, mitglnrn, eintritt, austritt, geburtsdatum, email, geschlecht) values
        (${GERD}, 'Gerd', 'Gestern', '9271', ${`${JAHR - 10}-03-01`}, null, ${`${GJ2}-${gestern.slice(5)}`}, 'gerd@example.org', '1'),
        (${VERA}, 'Vera', 'Vorgestern', '9272', ${`${JAHR - 10}-03-01`}, null, ${`${GJ3}-${vorgestern.slice(5)}`}, 'vera@example.org', '2'),
        (${ADRF}, 'Anna', 'Adressfehler', '9273', ${`${JAHR - 10}-03-01`}, null, ${`${GJ2 - 4}-${gestern.slice(5)}`}, 'anna@example.org', '2')`;
      const gerdObjekt = `${GERD} ${Number(gestern.slice(0, 4)) - GJ2}. Geburtstag`;
      await sql`insert into core.mail_protokoll (zeit, anwendung, objekt, an, betreff, status, fehler) values
        (now() - interval '1 day', 'Glückwunsch', ${gerdObjekt}, 'gerd@example.org', 'Alles Gute', 'fehler', 'connect ENETUNREACH 78.46.5.205:587'),
        (now() - interval '1 day', 'Glückwunsch', ${`${ADRF} ${Number(gestern.slice(0, 4)) - GJ2 + 4}. Geburtstag`}, 'anna@example.org', 'Alles Gute', 'fehler',
         '550 5.1.1 <anna@example.org>: Recipient address rejected: User unknown')`;
      const vorNach = mails.length;
      j = await lauf();
      assert.match(String(j.text), /Nachgeholt nach Störung des Versands: Gerd Gestern \(Geburtstag am /, String(j.text));
      assert.ok(j.zeilen.some((z) => /^Gerd Gestern \(Geburtstag am \d\d\.\d\d\.\): Glückwunsch nachgeholt/.test(z.text)));
      assert.deepEqual(mails.slice(vorNach).map((x) => x.an), ['gerd@example.org']);
      assert.equal((await sql`select 1 from tco.glueckwuensche where adrnr = ${GERD}`).length, 1);
      // noch ein Lauf: Gerd hat jetzt seinen Glückwunsch, nichts doppelt
      const nachNach = mails.length;
      j = await lauf();
      assert.equal(mails.length, nachNach);

      // Erneut senden aus dem E-Mail-Protokoll: der Glückwunsch gilt danach als gesendet (Folge „GLUECKWUNSCH“)
      const { mailFolge } = await import('../../modules/tco/server/mailwiederholen.js');
      const f = { art: 'GLUECKWUNSCH', adrnr: VERA, anlass: 'GEBURTSTAG', zahl: Number(vorgestern.slice(0, 4)) - GJ3, jahr: Number(vorgestern.slice(0, 4)),
        an: 'vera@example.org', betreff: 'Alles Gute', motiv: 'netz', gesendet_von: 'Vera Vorstand' };
      assert.deepEqual(await mailFolge(sql as never, f), []);
      assert.deepEqual(await mailFolge(sql as never, f), [], 'zweimal: kein zweiter Eintrag');
      assert.equal((await sql`select 1 from tco.glueckwuensche where adrnr = ${VERA}`).length, 1);
    } finally {
      await sql`delete from tco.mitglieder where adrnr in (${GERD}, ${VERA}, ${ADRF})`;
      await sql`delete from tco.glueckwuensche where adrnr in (${GERD}, ${VERA}, ${ADRF})`;
      await sql`delete from core.mail_protokoll where objekt like ${'00000092%'}`;
      belegeMitglieder += (await sql`select count(*)::int as n from core.change_header where object_type = 'MITGLIED' and object_key in (${GERD}, ${VERA}, ${ADRF})`)[0].n;
    }

    // Standardtexte stehen unter Einstellungen → E-Mail-Texte; ein eigener Text gilt für die Vorbelegung
    const t = await admin('GET', '/api/m/tco/mailtexte');
    assert.equal(t.status, 200);
    assert.equal(t.body.filter((x: { bereich: string }) => x.bereich === 'Glückwünsche').length, 8);
    assert.equal((await admin('PUT', '/api/m/tco/mailtexte/gruss.geburtstag', { betreff: 'Alles Gute, {Vorname}', text: '{Anrede},\n\nkurz und herzlich.\n\n{Absender}' })).status, 200);
    const eigen = await vorstand('GET', `${J}/gruss?adrnr=${HANNA}&art=GEBURTSTAG&zahl=${JAHR - GJ}`);
    assert.deepEqual([eigen.body.betreff, eigen.body.text], ['Alles Gute, Hanna', 'Liebe Hanna,\n\nkurz und herzlich.\n\nVera Vorstand']);
  } finally {
    server.close();
    await sql`delete from tco.mitglieder where adrnr in (${HANNA}, ${THEO}, ${OLAF})`;
    await sql`delete from tco.kein_glueckwunsch where adrnr in (${HANNA}, ${THEO}, ${OLAF})`;
    // Anlegen und Löschen der Testmitglieder (Testdaten, nicht die App) erzeugen Änderungsbelege – nur diese zählen hier nicht
    belegeMitglieder += (await sql`select count(*)::int as n from core.change_header where object_type = 'MITGLIED' and object_key in (${HANNA}, ${THEO}, ${OLAF})`)[0].n;
  }
});

test('Die App ändert keine Mitgliederdaten', async () => {
  const [m] = await sql`select count(*)::int as n, count(geburtsdatum)::int as geb, count(austritt)::int as aus from tco.mitglieder`;
  assert.deepEqual({ ...m }, { n: 7, geb: 7, aus: 2 });
  const [b] = await sql`select count(*)::int as n from core.change_header where object_type = 'MITGLIED'`;
  assert.equal(b.n, belegeMitglieder, 'kein weiterer Änderungsbeleg an Mitgliedern');
});
