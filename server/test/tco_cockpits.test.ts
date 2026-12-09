/**
 * Cockpits (BI B1, Datenbank): Migration und Rechte, Anlegen/Ändern/Teilen/Löschen, Katalog nach Bereichsrechten,
 * Inhalte je Baustein mit Hinweis statt Werten ohne Recht.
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
  return async (method: string, p: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: p, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
}
const admin = client();
const C = '/api/m/tco/cockpits';

async function benutzer(name: string, rechte: string[]) {
  assert.equal((await admin('POST', '/api/admin/roles', { id: name.toUpperCase(), name, permissions: rechte })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: name, displayName: name, password: 'start-passwort', roles: [name.toUpperCase()] })).status, 200);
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
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, geschlecht, eintritt) values
    ('CK-01', 'Carla', 'Cockpit', 'W', '2093-01-10'), ('CK-02', 'Carl', 'Cockpit', 'M', '2094-02-01')`;
});
after(async () => { await app?.close(); await sql.end(); });

const bausteine = [
  { id: 'k1', typ: 'KPI', schluessel: 'MTG_GESAMT', breite: 1 },
  { id: 'd1', typ: 'DIAGRAMM', schluessel: 'MTG_KOMBI', breite: 2 },
  { id: 'f1', typ: 'DIAGRAMM', schluessel: 'FIN_KOMBI', breite: 2 },
];

test('Migration: Rechte wie Vereinsübersicht (ansehen) und Eigene Werte (pflegen)', async () => {
  for (const [neu, alt] of [['tco.cockpit:display', 'tco.dashboard:display'], ['tco.cockpit:edit', 'tco.werte:edit']]) {
    const [a] = await sql`select count(distinct role_id)::int as n from core.role_permissions where permission = ${alt}`;
    const [b] = await sql`select count(distinct role_id)::int as n from core.role_permissions where permission = ${neu}`;
    assert.equal(b.n, a.n, neu);
  }
});

let id = 0;
test('Anlegen, Liste, Inhalte je Baustein; Katalog und Inhalte nach Bereichsrechten', async () => {
  let r = await admin('POST', C, { name: 'Vorstand', beschreibung: 'Alles', freigabe: 'ALLE', bausteine });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  id = r.body.id;
  assert.equal((await admin('POST', C, { name: '', bausteine: [] })).status, 400);
  r = await admin('GET', C);
  assert.deepEqual(r.body.cockpits.map((c: { name: string; eigen: boolean; darf_aendern: boolean }) => [c.name, c.eigen, c.darf_aendern]), [['Verein', false, false], ['Vorstand', true, true]]);
  // Standard-Cockpit „Verein“ (B4): alle Bereiche, nicht änderbar
  const std = r.body.cockpits[0];
  assert.equal(std.id, 0);
  assert.ok(std.standard);
  assert.ok(std.bausteine.some((b: { schluessel: string }) => b.schluessel === 'FIN_KOMBI'));
  assert.equal((await admin('GET', `${C}/0`)).body.name, 'Verein');
  assert.equal((await admin('PUT', `${C}/0`, { name: 'x', bausteine: [] })).status, 400);

  r = await admin('POST', `${C}/inhalt`, { jahr: 2094, bausteine });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [k, d, f] = r.body.bausteine;
  assert.equal(k.kpi.key, 'MTG_GESAMT');
  assert.equal(d.diagramm.kategorien.length, 12);
  assert.ok(f.diagramm, JSON.stringify(f));
  r = await admin('POST', `${C}/inhalt`, { jahr: 2094, bausteine: [{ id: 'x', typ: 'TABELLE', schluessel: 'GIBTS_NICHT' }] });
  assert.match(r.body.bausteine[0].hinweis, /gibt es nicht/);

  // Jugendwart: nur Bereich Mitglieder – Katalog ohne Finanzen, Finanz-Baustein mit Hinweis, geteiltes Cockpit sichtbar, nicht änderbar
  const jw = await benutzer('ckjugend', ['tco.cockpit:display', 'tco.dashboard:mitglieder']);
  r = await jw('GET', `${C}/katalog?jahr=2094`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.diagramme.some((x: { key: string }) => x.key === 'MTG_KOMBI'));
  assert.ok(!r.body.diagramme.some((x: { bereich: string }) => x.bereich === 'Finanzen'));
  assert.ok(!r.body.kpis.some((x: { bereich: string }) => x.bereich === 'Clubhaus'));
  r = await jw('POST', `${C}/inhalt`, { jahr: 2094, bausteine });
  assert.ok(r.body.bausteine[0].kpi);
  assert.ok(r.body.bausteine[1].diagramm);
  assert.match(r.body.bausteine[2].hinweis, /Finanzen.*tco\.dashboard:finanzen/);
  r = await jw('GET', C);
  assert.deepEqual(r.body.cockpits.map((c: { name: string; darf_aendern: boolean }) => [c.name, c.darf_aendern]), [['Verein', false], ['Vorstand', false]]);
  // im Standard-Cockpit nur der Bereich Mitglieder
  assert.ok(r.body.cockpits[0].bausteine.every((b: { schluessel: string }) => b.schluessel.startsWith('MTG_')), JSON.stringify(r.body.cockpits[0].bausteine));
  // ohne jedes Bereichsrecht kein Standard-Cockpit
  const leer = await benutzer('ckleer', ['tco.cockpit:display']);
  assert.deepEqual((await leer('GET', C)).body.cockpits.map((c: { name: string }) => c.name), ['Vorstand']);
  assert.equal((await leer('GET', `${C}/0`)).status, 403);
  assert.equal((await jw('PUT', `${C}/${id}`, { name: 'x', bausteine: [] })).status, 403);
  assert.equal((await jw('POST', C, { name: 'x', bausteine: [] })).status, 403);
});

test('Privat, Teilen, Ändern durch andere, Löschen', async () => {
  const pf = await benutzer('ckpflege', ['tco.cockpit:display', 'tco.cockpit:edit', 'tco.dashboard:mitglieder']);
  let r = await pf('POST', C, { name: 'Meins', bausteine: bausteine.slice(0, 1) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const meins = r.body.id;
  // privat: admin sieht es nicht
  assert.ok(!(await admin('GET', C)).body.cockpits.some((c: { id: number }) => c.id === meins));
  assert.equal((await admin('GET', `${C}/${meins}`)).status, 403);
  assert.equal((await admin('PUT', `${C}/${meins}`, { name: 'x', bausteine: [] })).status, 403);
  // geteiltes Cockpit des Admins darf er ändern, aber nicht privat machen
  r = await pf('PUT', `${C}/${id}`, { name: 'Vorstand (neu)', freigabe: 'PRIVAT', bausteine: bausteine.slice(0, 2) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', `${C}/${id}`);
  assert.equal(r.body.name, 'Vorstand (neu)');
  assert.equal(r.body.freigabe, 'ALLE');
  assert.equal(r.body.bausteine.length, 2);
  const [beleg] = await sql`select count(*)::int as n from core.change_header where object_type = 'COCKPIT'`;
  assert.ok(beleg.n >= 3);
  assert.equal((await pf('DELETE', `${C}/${meins}`)).status, 200);
  assert.equal((await pf('GET', `${C}/${meins}`)).status, 404);
});

test('Drilldown (B2): Zeitraum eines Eigenen Werts nach Merkmal, Mindestgruppe, Rechte', async () => {
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, geschlecht, eintritt) values
    ('CK-03', 'Clara', 'Cockpit', 'W', '2094-03-02'), ('CK-04', 'Conny', 'Cockpit', 'W', '2094-03-05'), ('CK-05', 'Cleo', 'Cockpit', 'W', '2094-03-09'),
    ('CK-06', 'Chris', 'Cockpit', 'M', '2094-03-20')`;
  const ew = {
    quelle: 'mitglieder', kennzahlen: [{ id: 'k1', name: 'Eintritte', funktion: 'ANZAHL', feld: null, filter: [], einheit: 'Personen', stellen: 0 }],
    filter: [], zeitraum: { art: 'JAHR', stichtag: 'JAHRESENDE' }, gruppierung: { art: 'ZEIT', einheit: 'MONAT' }, berechnet: [],
    ausgabe: { art: 'DIAGRAMM', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [] },
  };
  let r = await admin('POST', '/api/m/tco/werte/definitionen', { name: 'Eintritte je Monat', definition: ew });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const key = `EW_${r.body.id}`;
  r = await admin('POST', `${C}/aufschluesseln`, { schluessel: key, jahr: 2094, kategorie: 'Mär', feld: 'geschlecht' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.titel, 'Eintritte je Monat · Mär 2094');
  assert.equal(r.body.feld, 'geschlecht');
  assert.ok(r.body.felder.some((f: { ref: string }) => f.ref === 'geschlecht'));
  assert.equal(r.body.tabelle.kopf[0], 'Geschlecht');
  const zeilen = Object.fromEntries(r.body.tabelle.zeilen.map((z: string[]) => [z[0], z[1]]));
  assert.equal(zeilen.W, '3', JSON.stringify(r.body.tabelle));
  assert.ok(!('M' in zeilen), 'nur 1 Mann im März – unter der Mindestgruppe nicht einzeln');
  assert.equal(r.body.personenbezogen, true);
  r = await admin('POST', `${C}/aufschluesseln`, { schluessel: key, jahr: 2094, kategorie: 'Xyz' });
  assert.equal(r.status, 400);
  assert.equal((await admin('POST', `${C}/aufschluesseln`, { schluessel: 'MTG_KOMBI', jahr: 2094, kategorie: 'Mär' })).status, 400);
  // ohne Leserecht der Quelle (Mitglieder): 403
  const ohne = await benutzer('ckdrill', ['tco.cockpit:display']);
  assert.equal((await ohne('POST', `${C}/aufschluesseln`, { schluessel: key, jahr: 2094, kategorie: 'Mär' })).status, 403);
});
