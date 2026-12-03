/**
 * Inventar des Vereins (Bereich Instandhaltung) gegen die Datenbank: Gegenstände anlegen und ändern (Inventarnummer fortlaufend,
 * Standort = Ort der Instandhaltung), Teilausleihe mit verfügbarer Menge, Rückgabe mit Zustand, überfällige Rückgaben und fällige
 * Prüfungen (Übersicht und Arbeitsvorrat), aussondern statt löschen, CSV-Export, Rechte, Änderungsbelege, Rechte aus der Migration.
 *
 * Eigene Testdaten: Mitglieder 0000012801–0000012803, Orte „INV-T…“, Rollen „INV_TEST_…“.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addTage, heute } from '../../modules/tco/server/format.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, p: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: p, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, typ: ct };
  };
}
const call = client();
const I = '/api/m/tco/inventar';
const HEUTE = heute();
let ortId = 0, ortAlt = 0;
/** Besen (4 Stück) und Ballmaschine (1 Stück) */
let besen = 0, maschine = 0;

const stamm = (x: Record<string, unknown> = {}) => ({
  bezeichnung: 'INV-Test Linienbesen', kategorie: 'Platzpflege', anlage_id: ortId, anzahl: 4, anschaffung_am: '2024-03-15', anschaffungswert: 99.9,
  zustand: 'GUT', seriennummer: '', notiz: '', pruefung_am: '', ...x,
});
const zeile = async (id: number) => (await call('GET', I)).body.zeilen.find((z: any) => z.id === id);

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await call('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, austritt) values
              ('0000012801', 'Ina', 'Inventar', '2020-01-01', null), ('0000012802', 'Leo', 'Leiher', '2021-01-01', null),
              ('0000012803', 'Alma', 'Ausgetreten', '2015-01-01', '2020-12-31')`;
  const orte = await sql`insert into tco.ih_anlage (kuerzel, bezeichnung, typ, gruppe, sort, aktiv) values
              ('INV-T1', 'Geräteraum INV', 'GEBAEUDE', 'Testgruppe', 1, true), ('INV-T2', 'Alter Schuppen INV', 'SONSTIGES', '', 2, false)
              returning id`;
  [ortId, ortAlt] = orte.map((o) => o.id as number);
});
after(async () => {
  await app?.close();
  await sql.end();
});

test('Gegenstand anlegen: Inventarnummer fortlaufend, Standort aus den Orten der Instandhaltung, Eingaben geprüft', async () => {
  let r = await call('POST', I, stamm());
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.nummer, 'INV0001');
  besen = r.body.id;
  r = await call('POST', I, stamm({ bezeichnung: 'INV-Test Ballmaschine', kategorie: 'Training', anzahl: 1, anschaffungswert: '1250', seriennummer: 'SN-77', pruefung_am: addTage(HEUTE, 10) }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.nummer, 'INV0002');
  maschine = r.body.id;

  assert.equal((await call('POST', I, stamm({ bezeichnung: ' ' }))).status, 400);
  assert.equal((await call('POST', I, stamm({ anzahl: 0 }))).status, 400);
  assert.equal((await call('POST', I, stamm({ anschaffungswert: -1 }))).status, 400);
  assert.equal((await call('POST', I, stamm({ zustand: 'KAPUTT' }))).status, 400);
  r = await call('POST', I, stamm({ anlage_id: 999_999 }));
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Standort/);

  r = await call('GET', I);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.zeilen.map((z: any) => z.nummer), ['INV0001', 'INV0002'], 'abgelehnte Eingaben haben nichts angelegt');
  const b = r.body.zeilen[0];
  assert.deepEqual([b.standort, b.anzahl, b.offen, b.verfuegbar, b.status, b.anschaffungswert, b.anschaffung_am, b.seriennummer, b.pruefung],
    ['Testgruppe · Geräteraum INV', 4, 0, 4, 'VORHANDEN', 99.9, '2024-03-15', null, null]);
  assert.deepEqual([r.body.zeilen[1].pruefung, r.body.zeilen[1].anschaffungswert], ['FAELLIG', 1250]);
  // Standorte: aktive Orte der Instandhaltung, der inaktive nur, solange er verwendet wird
  assert.ok(r.body.orte.some((o: any) => o.id === ortId && o.text === 'Testgruppe · Geräteraum INV'));
  assert.ok(!r.body.orte.some((o: any) => o.id === ortAlt));
  assert.deepEqual(r.body.kategorien, ['Platzpflege', 'Training']);
  assert.deepEqual([r.body.darf.edit, r.body.heute, r.body.pruefungTage], [true, HEUTE, 30]);
});

test('Gegenstand ändern: Felder, leerer Standort, unbekannter Gegenstand', async () => {
  let r = await call('PUT', `${I}/${besen}`, stamm({ notiz: 'im Regal links', anlage_id: '', anschaffungswert: '' }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let z = await zeile(besen);
  assert.deepEqual([z.notiz, z.anlage_id, z.standort, z.anschaffungswert], ['im Regal links', null, '', null]);
  r = await call('PUT', `${I}/${besen}`, stamm());
  assert.equal(r.status, 200, JSON.stringify(r.body));
  z = await zeile(besen);
  assert.deepEqual([z.notiz, z.anlage_id, z.anschaffungswert], [null, ortId, 99.9]);
  assert.equal((await call('PUT', `${I}/999999`, stamm())).status, 404);
  assert.equal((await call('GET', `${I}/999999`)).status, 404);
});

test('Teilausleihe: an Mitglied und freien Namen, höchstens die verfügbare Menge', async () => {
  const p = await call('GET', `${I}/personen`);
  assert.equal(p.status, 200);
  const namen = p.body.filter((x: any) => x.adrnr.startsWith('00000128')).map((x: any) => x.name);
  assert.deepEqual(namen, ['Ina Inventar', 'Leo Leiher'], 'Ausgetretene stehen nicht zur Auswahl');

  let r = await call('POST', `${I}/${besen}/ausleihe`, { menge: 3, adrnr: '0000012801', ausgegeben_am: addTage(HEUTE, -5), rueckgabe_geplant: addTage(HEUTE, 3), notiz: 'Arbeitseinsatz' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /INV0001 INV-Test Linienbesen \(3 Stück\) an Ina Inventar ausgegeben/);
  r = await call('POST', `${I}/${besen}/ausleihe`, { menge: 2, name: 'TC Nachbarort', ausgegeben_am: HEUTE });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nur noch 1 von 4 Stück verfügbar/);
  // weder Mitglied noch Name, unbekanntes Mitglied, Ausgabe in der Zukunft, Rückgabe vor Ausgabe
  assert.match((await call('POST', `${I}/${besen}/ausleihe`, { menge: 1, ausgegeben_am: HEUTE })).body.message, /an wen/);
  assert.match((await call('POST', `${I}/${besen}/ausleihe`, { menge: 1, adrnr: '0000012899', ausgegeben_am: HEUTE })).body.message, /Mitglied wurde nicht gefunden/);
  assert.equal((await call('POST', `${I}/${besen}/ausleihe`, { menge: 1, name: 'X', ausgegeben_am: addTage(HEUTE, 1) })).status, 400);
  assert.equal((await call('POST', `${I}/${besen}/ausleihe`, { menge: 1, name: 'X', ausgegeben_am: HEUTE, rueckgabe_geplant: addTage(HEUTE, -1) })).status, 400);
  r = await call('POST', `${I}/${besen}/ausleihe`, { menge: 1, name: 'TC Nachbarort', ausgegeben_am: HEUTE });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('POST', `${I}/${besen}/ausleihe`, { menge: 1, name: 'Noch einer', ausgegeben_am: HEUTE });
  assert.match(r.body.message, /Alle 4 Stück sind bereits ausgeliehen/);

  const z = await zeile(besen);
  assert.deepEqual([z.status, z.offen, z.verfuegbar, z.ueberfaellig, z.naechste_rueckgabe], ['AUSGELIEHEN', 4, 0, 0, addTage(HEUTE, 3)]);
  assert.match(z.entleiher, /^Ina Inventar \(3\) bis \d\d\.\d\d\.\d{4}, TC Nachbarort \(1\)$/);
  // solange ausgeliehen: Anzahl nicht unter die ausgeliehene Menge, nicht aussondern
  r = await call('PUT', `${I}/${besen}`, stamm({ anzahl: 3 }));
  assert.match(r.body.message, /nicht unter die ausgeliehene Menge \(4\)/);
  r = await call('POST', `${I}/${besen}/aussondern`, { datum: HEUTE, grund: 'abgenutzt' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /noch ausgeliehen/);
  assert.equal((await call('PUT', `${I}/${besen}`, stamm({ anzahl: 6 }))).status, 200, 'mehr Stücke gehen immer');
  assert.equal((await zeile(besen)).verfuegbar, 2);
});

test('Rückgabe: Datum und Zustand, Verlauf je Gegenstand, Zustand des Postens nur bei vollständiger Rückgabe', async () => {
  let d = (await call('GET', `${I}/${besen}`)).body;
  assert.deepEqual(d.ausleihen.map((a: any) => [a.name, a.menge, a.adrnr, a.zurueck_am, a.ausgegeben_von]),
    [['TC Nachbarort', 1, null, null, 'Admin'], ['Ina Inventar', 3, '0000012801', null, 'Admin']]);
  const [frei, mitglied] = d.ausleihen;
  assert.equal((await call('POST', `${I}/ausleihe/${mitglied.id}/rueckgabe`, { datum: addTage(HEUTE, -6), zustand: 'GUT' })).status, 400, 'vor der Ausgabe');
  assert.equal((await call('POST', `${I}/ausleihe/${mitglied.id}/rueckgabe`, { datum: addTage(HEUTE, 1), zustand: 'GUT' })).status, 400, 'in der Zukunft');
  assert.equal((await call('POST', `${I}/ausleihe/${mitglied.id}/rueckgabe`, { datum: HEUTE, zustand: 'WEG' })).status, 400);
  let r = await call('POST', `${I}/ausleihe/${mitglied.id}/rueckgabe`, { datum: HEUTE, zustand: 'DEFEKT', notiz: 'ein Stiel gebrochen' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Rückgabe von Ina Inventar erfasst/);
  r = await call('POST', `${I}/ausleihe/${mitglied.id}/rueckgabe`, { datum: HEUTE, zustand: 'GUT' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /bereits am/);
  assert.equal((await call('POST', `${I}/ausleihe/999999/rueckgabe`, { datum: HEUTE, zustand: 'GUT' })).status, 404);

  let z = await zeile(besen);
  assert.deepEqual([z.status, z.offen, z.verfuegbar, z.zustand], ['AUSGELIEHEN', 1, 5, 'GUT'], 'Teilmenge: Zustand des Postens bleibt');
  assert.equal((await call('POST', `${I}/ausleihe/${frei.id}/rueckgabe`, { datum: HEUTE, zustand: 'GEBRAUCHT' })).status, 200);
  z = await zeile(besen);
  assert.deepEqual([z.status, z.offen, z.entleiher, z.zustand], ['VORHANDEN', 0, '', 'GUT']);
  d = (await call('GET', `${I}/${besen}`)).body;
  const verlauf = d.ausleihen.find((a: any) => a.id === mitglied.id);
  assert.deepEqual([verlauf.zurueck_am, verlauf.zurueck_zustand, verlauf.zurueck_notiz, verlauf.zurueck_von, verlauf.ueberfaellig], [HEUTE, 'DEFEKT', 'ein Stiel gebrochen', 'Admin', false]);
  assert.equal(d.ausleihen.length, 2, 'der Verlauf bleibt erhalten');
});

async function benutzer(name: string, rechte: string[]) {
  const rolle = `INV_TEST_${name.toUpperCase()}`;
  await sql`insert into core.roles (id, name, description) values (${rolle}, ${`INV-Test ${name}`}, '')`;
  for (const p of rechte) await sql`insert into core.role_permissions (role_id, permission) values (${rolle}, ${p})`;
  const r = await call('POST', '/api/admin/users', { username: `inv-${name}`, displayName: `INV ${name}`, password: 'geheim-geheim-1', roles: [rolle] });
  assert.ok(r.status < 300, JSON.stringify(r.body));
  await sql`update core.users set must_change_password = false where username = ${`inv-${name}`}`;
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: `inv-${name}`, password: 'geheim-geheim-1' })).status, 200);
  return c;
}

test('Überfällige Rückgabe und fällige Prüfung: Übersicht und Arbeitsvorrat; Rückgabe des ganzen Postens setzt den Zustand', async () => {
  const leser = await benutzer('av', ['tco.inventar:display']);
  const fremd = await benutzer('av-ohne', ['tco.checklisten:display']);
  const eintraege = async (c: ReturnType<typeof client>) => {
    const r = await c('GET', '/api/arbeitsvorrat');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return (r.body.gruppen.find((g: any) => g.modul === 'tco')?.aufgaben ?? []).filter((a: any) => a.key.startsWith('INVENTAR_'));
  };
  // Prüfung der Ballmaschine in 10 Tagen: fällig (Information), noch keine Ausleihe
  let e = await eintraege(leser);
  assert.deepEqual(e.map((a: any) => [a.key, a.state, a.bereich, a.pfad, a.datum]),
    [[`INVENTAR_PRUEFUNG:${maschine}`, 'Information', 'Instandhaltung', `/tco/inventar?id=${maschine}`, addTage(HEUTE, 10)]]);
  assert.match(e[0].titel, /^Prüfung\/Wartung fällig: INV-Test Ballmaschine – am \d\d\.\d\d\.\d{4}$/);
  assert.deepEqual(await eintraege(fremd), [], 'ohne Recht auf das Inventar kein Eintrag');

  // Ausleihe mit Rückgabe gestern → überfällig; Prüftermin vorbei → überfällig
  let r = await call('POST', `${I}/${maschine}/ausleihe`, { adrnr: '0000012802', ausgegeben_am: addTage(HEUTE, -8), rueckgabe_geplant: addTage(HEUTE, -1) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ausleihe = r.body.id;
  assert.match(r.body.text, /INV0002 INV-Test Ballmaschine an Leo Leiher ausgegeben/);
  assert.equal((await call('PUT', `${I}/${maschine}`, stamm({ bezeichnung: 'INV-Test Ballmaschine', kategorie: 'Training', anzahl: 1, anschaffungswert: 1250, pruefung_am: addTage(HEUTE, -2) }))).status, 200);
  const z = await zeile(maschine);
  assert.deepEqual([z.status, z.ueberfaellig, z.pruefung, z.verfuegbar], ['AUSGELIEHEN', 1, 'UEBERFAELLIG', 0]);
  assert.equal((await call('GET', `${I}/${maschine}`)).body.ausleihen[0].ueberfaellig, true);
  e = await eintraege(leser);
  assert.deepEqual(e.map((a: any) => [a.key, a.state]).sort(), [[`INVENTAR_PRUEFUNG:${maschine}`, 'Critical'], [`INVENTAR_RUECKGABE:${ausleihe}`, 'Critical']]);
  const rueck = e.find((a: any) => a.key.startsWith('INVENTAR_RUECKGABE'));
  assert.match(rueck.titel, /^Rückgabe überfällig: INV-Test Ballmaschine – seit /);
  assert.match(rueck.text, /INV0002 · ausgeliehen an Leo Leiher seit /);
  assert.deepEqual([rueck.pfad, rueck.datum], [`/tco/inventar?id=${maschine}`, addTage(HEUTE, -1)]);

  // Rückgabe (ganzer Posten, defekt) und neuer Prüftermin in einem Jahr: beide Einträge verschwinden
  r = await call('POST', `${I}/ausleihe/${ausleihe}/rueckgabe`, { datum: HEUTE, zustand: 'DEFEKT', notiz: 'wirft nicht mehr' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([(await zeile(maschine)).zustand, (await zeile(maschine)).status], ['DEFEKT', 'VORHANDEN']);
  assert.equal((await call('PUT', `${I}/${maschine}`, stamm({ bezeichnung: 'INV-Test Ballmaschine', kategorie: 'Training', anzahl: 1, anschaffungswert: 1250, zustand: 'DEFEKT', pruefung_am: addTage(HEUTE, 365) }))).status, 200);
  assert.deepEqual(await eintraege(leser), []);
});

test('Aussondern statt löschen: Datum und Grund, danach gesperrt; wieder aufnehmen', async () => {
  assert.equal((await call('POST', `${I}/${maschine}/aussondern`, { datum: HEUTE, grund: 'x' })).status, 400, 'Grund fehlt');
  assert.equal((await call('POST', `${I}/${maschine}/aussondern`, { datum: addTage(HEUTE, 1), grund: 'Motor defekt' })).status, 400, 'Zukunft');
  let r = await call('POST', `${I}/${maschine}/aussondern`, { datum: HEUTE, grund: 'Motor defekt, Reparatur lohnt nicht' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const z = await zeile(maschine);
  assert.deepEqual([z.status, z.ausgesondert_am, z.aussonderung_grund], ['AUSGESONDERT', HEUTE, 'Motor defekt, Reparatur lohnt nicht']);
  assert.equal((await call('GET', `${I}/${maschine}`)).body.ausleihen.length, 1, 'der Verlauf bleibt');
  assert.match((await call('POST', `${I}/${maschine}/aussondern`, { datum: HEUTE, grund: 'nochmal' })).body.message, /bereits ausgesondert/);
  assert.match((await call('POST', `${I}/${maschine}/ausleihe`, { name: 'X', ausgegeben_am: HEUTE })).body.message, /ausgesondert/);
  assert.match((await call('PUT', `${I}/${maschine}`, stamm())).body.message, /ausgesondert/);
  // eine Route zum Löschen gibt es nicht
  assert.equal((await call('DELETE', `${I}/${maschine}`)).status, 404);

  r = await call('POST', `${I}/${maschine}/wiederaufnehmen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([(await zeile(maschine)).status, (await zeile(maschine)).ausgesondert_am], ['VORHANDEN', null]);
  assert.equal((await call('POST', `${I}/${maschine}/wiederaufnehmen`)).status, 400);
  assert.equal((await call('POST', `${I}/${maschine}/aussondern`, { datum: HEUTE, grund: 'verschrottet' })).status, 200);
});

test('CSV-Export: alle Gegenstände oder die gewählten', async () => {
  let r = await call('GET', `${I}/export.csv`);
  assert.equal(r.status, 200);
  assert.match(r.typ, /text\/csv/);
  let z = String(r.body).replace(/^﻿/, '').trimEnd().split('\r\n');
  assert.equal(z.length, 3);
  assert.ok(z[0].startsWith('Inventarnummer;Bezeichnung;Kategorie;Standort;Anzahl;'));
  assert.ok(z[1].startsWith('INV0001;INV-Test Linienbesen;Platzpflege;Testgruppe · Geräteraum INV;6;0;Vorhanden;Gut;15.03.2024;99,90;'), z[1]);
  assert.ok(z[2].includes(';Ausgesondert;Defekt;') && z[2].includes(';verschrottet;'), z[2]);
  r = await call('GET', `${I}/export.csv?ids=${besen}`);
  z = String(r.body).trimEnd().split('\r\n');
  assert.equal(z.length, 2);
  assert.equal((await call('GET', `${I}/export.csv?ids=1,x`)).status, 400);
});

test('Rechte: ansehen und pflegen getrennt', async () => {
  assert.equal((await client()('GET', I)).status, 401);
  const ohne = await benutzer('ohne', ['tco.checklisten:display']);
  assert.equal((await ohne('GET', I)).status, 403);
  assert.equal((await ohne('GET', `${I}/${besen}`)).status, 403);
  assert.equal((await ohne('GET', `${I}/export.csv`)).status, 403);
  const leser = await benutzer('leser', ['tco.inventar:display']);
  const l = await leser('GET', I);
  assert.equal(l.status, 200);
  assert.equal(l.body.darf.edit, false);
  assert.equal((await leser('GET', `${I}/${besen}`)).status, 200);
  assert.equal((await leser('GET', `${I}/export.csv`)).status, 200);
  assert.equal((await leser('GET', `${I}/personen`)).status, 403, 'die Mitgliederliste sieht nur, wer ausgeben darf');
  assert.equal((await leser('POST', I, stamm())).status, 403);
  assert.equal((await leser('PUT', `${I}/${besen}`, stamm())).status, 403);
  assert.equal((await leser('POST', `${I}/${besen}/ausleihe`, { name: 'X', ausgegeben_am: HEUTE })).status, 403);
  assert.equal((await leser('POST', `${I}/${besen}/aussondern`, { datum: HEUTE, grund: 'nein' })).status, 403);
  assert.equal((await leser('POST', `${I}/${maschine}/wiederaufnehmen`)).status, 403);
  assert.equal((await leser('POST', `${I}/ausleihe/1/rueckgabe`, { datum: HEUTE, zustand: 'GUT' })).status, 403);
  const pfleger = await benutzer('pfleger', ['tco.inventar:display', 'tco.inventar:edit']);
  const r = await pfleger('POST', `${I}/${besen}/ausleihe`, { menge: 1, name: 'Platzwart', ausgegeben_am: HEUTE });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const d = (await pfleger('GET', `${I}/${besen}`)).body;
  assert.equal(d.ausleihen[0].ausgegeben_von, 'INV pfleger');
});

test('Änderungsbelege: Gegenstand und Ausleihe mit fachlicher Aktion', async () => {
  const g = await sql`select change_ind, action from core.change_header where object_type = 'INVENTAR' and object_key = 'INV0002' order by id`;
  assert.equal(g[0].change_ind, 'I');
  assert.equal(g[0].action, 'INVENTAR_ANLEGEN');
  const aktionen = new Set(g.map((x) => x.action));
  for (const a of ['INVENTAR_AENDERN', 'INVENTAR_RUECKGABE', 'INVENTAR_AUSSONDERN', 'INVENTAR_WIEDERAUFNEHMEN']) assert.ok(aktionen.has(a), `${a} fehlt: ${[...aktionen].join(', ')}`);
  const a = await sql`select distinct action from core.change_header where object_type = 'INVENTAR_AUSLEIHE' order by 1`;
  assert.deepEqual(a.map((x) => x.action), ['INVENTAR_AUSGABE', 'INVENTAR_RUECKGABE']);
});

test('Migration: Rechte für Rollen der Instandhaltung und des Vorstands, Nummernkreis', async () => {
  await sql`insert into core.roles (id, name, description) values ('INV_TEST_IH', 'INV-Test Instandhaltung', ''), ('INV_TEST_VS', 'INV-Test Vorstand', ''),
              ('INV_TEST_BEARB', 'INV-Test Bearbeiter', ''), ('INV_TEST_NIX', 'INV-Test ohne', '')`;
  await sql`insert into core.role_permissions (role_id, permission) values ('INV_TEST_IH', 'tco.instandhaltung:admin'), ('INV_TEST_VS', 'tco.vorstand:edit'),
              ('INV_TEST_BEARB', 'tco.instandhaltung:edit'), ('INV_TEST_NIX', 'tco.zaehler:display')`;
  const datei = readFileSync(path.join(ROOT, 'modules/tco/server/migrations/128_inventar.sql'), 'utf8');
  const stmt = datei.slice(datei.indexOf('insert into core.role_permissions'));
  await sql.unsafe(stmt);
  await sql.unsafe(stmt); // wiederholbar
  const rechte = async (rolle: string) => (await sql`select permission from core.role_permissions where role_id = ${rolle} and permission like 'tco.inventar:%' order by 1`).map((x) => x.permission);
  assert.deepEqual(await rechte('INV_TEST_IH'), ['tco.inventar:display', 'tco.inventar:edit']);
  assert.deepEqual(await rechte('INV_TEST_VS'), ['tco.inventar:display', 'tco.inventar:edit']);
  assert.deepEqual(await rechte('INV_TEST_BEARB'), ['tco.inventar:display']);
  assert.deepEqual(await rechte('INV_TEST_NIX'), []);
  const [n] = await sql`select last_value::int as n, prefix from core.number_ranges where id = 'INVENTAR'`;
  assert.deepEqual([n.n, n.prefix], [2, 'INV']);
});
