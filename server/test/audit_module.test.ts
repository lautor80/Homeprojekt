/**
 * Änderungshistorie je Anwendung: Die Änderungsbelege zeigen nur die Module, für die ein Benutzer berechtigt ist –
 * in der freien Suche, in der Auswahl der Objekttypen und in der Historie eines einzelnen Objekts.
 * Drei Anwendungen in einer Installation (Verein, Vermietung, Beispiel) plus die Basis; der Typ ZAEHLER kommt in
 * Verein und Vermietung vor, hier absichtlich mit demselben Schlüssel.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'beispiel,tco,miete';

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

async function benutzer(name: string, rechte: string[]) {
  assert.equal((await admin('POST', '/api/admin/roles', { id: name.toUpperCase(), name, permissions: rechte })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: name, displayName: name, password: 'start-passwort', roles: [name.toUpperCase()] })).status, 200);
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}

interface Beleg { objectType: string; objectKey: string; tableName: string }
interface Typ { type: string; modul: string; modulName: string }
/** Schemata (= Anwendungen), aus denen Belege geliefert wurden */
const schemata = (belege: Beleg[]) => [...new Set(belege.map((b) => b.tableName.split('.')[0]))].sort();
const module = (typen: Typ[]) => [...new Set(typen.map((t) => t.modul))].sort();

before(async () => {
  await sql.unsafe(`${['tco', 'transport', 'beispiel', 'miete', 'wca', 'core'].map((s) => `drop schema if exists ${s} cascade;`).join(' ')} drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  assert.equal((await admin('POST', '/api/setup', { orgName: 'Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' })).status, 200);
  // je Anwendung ein Beleg; die beiden Zähler mit demselben Schlüssel „1“
  await sql`insert into tco.zaehler (nummer, bezeichnung, medium) values ('1', 'Clubhaus Strom', 'STROM')`;
  await sql`insert into miete.zaehler (id, objekt_id, bezeichnung) values (1, 1, 'Mietshaus Strom')`;
  assert.equal((await admin('POST', '/api/m/beispiel/kontakte', { name: 'Max Muster', email: 'max@example.org' })).status, 200);
});
after(async () => {
  await app?.close();
  // Vermietung ist sonst nicht aktiv: nicht in der Test-Datenbank stehen lassen (wie miete.test.ts),
  // sonst findet z. B. backup.test.ts Tabellen außerhalb der aktiven Bereiche
  await sql.unsafe('drop schema if exists miete cascade');
  await sql.end();
});

test('Administrator sieht die Belege aller Anwendungen', async () => {
  const r = await admin('GET', '/api/audit?limit=2000');
  assert.equal(r.status, 200);
  assert.deepEqual(schemata(r.body), ['beispiel', 'core', 'miete', 'tco']);
  assert.deepEqual(module((await admin('GET', '/api/audit/object-types')).body), ['beispiel', 'core', 'miete', 'tco']);
  // derselbe Typ und Schlüssel in zwei Anwendungen
  assert.deepEqual(schemata((await admin('GET', '/api/audit/object/ZAEHLER/1')).body), ['miete', 'tco']);
  // Eingrenzung auf eine Anwendung
  assert.deepEqual(schemata((await admin('GET', '/api/audit?modul=miete')).body), ['miete']);
});

test('Belegrecht + Vereinsrecht: nur der Verein – keine Vermietung, kein Beispiel, keine Basis', async () => {
  const pruefer = await benutzer('pruefer', ['core.audit:display', 'tco.zaehler:display']);
  const r = await pruefer('GET', '/api/audit?limit=2000');
  assert.equal(r.status, 200);
  assert.deepEqual(schemata(r.body), ['tco']);
  // gezielte Suche nach fremden Objekten bleibt leer
  assert.deepEqual((await pruefer('GET', '/api/audit?objectType=KONTAKT')).body, []);
  assert.deepEqual((await pruefer('GET', '/api/audit?objectType=USER')).body, []);
  assert.deepEqual((await pruefer('GET', '/api/audit?modul=miete')).body, []);
  assert.deepEqual((await pruefer('GET', '/api/audit?modul=core')).body, []);
  // Zähler: nur der des Vereins, obwohl die Vermietung denselben Typ und Schlüssel hat
  const z = await pruefer('GET', '/api/audit?objectType=ZAEHLER&objectKey=1');
  assert.deepEqual(z.body.map((b: Beleg) => b.tableName), ['tco.zaehler']);
  // Historie einzelner Objekte
  assert.deepEqual((await pruefer('GET', '/api/audit/object/ZAEHLER/1')).body.map((b: Beleg) => b.tableName), ['tco.zaehler']);
  assert.deepEqual((await pruefer('GET', '/api/audit/object/KONTAKT/K000001')).body, []);
  assert.deepEqual((await pruefer('GET', '/api/audit/object/USER/pruefer')).body, []);
  // Auswahl der Objekttypen: nur Vereinsobjekte
  const typen = (await pruefer('GET', '/api/audit/object-types')).body as Typ[];
  assert.deepEqual(module(typen), ['tco']);
  assert.ok(typen.some((t) => t.type === 'MITGLIED' && t.modulName === 'TC Oberthal'), JSON.stringify(typen.slice(0, 3)));
});

test('Das Belegrecht allein zeigt nichts', async () => {
  const nurBeleg = await benutzer('nurbeleg', ['core.audit:display']);
  assert.deepEqual((await nurBeleg('GET', '/api/audit?limit=2000')).body, []);
  assert.deepEqual((await nurBeleg('GET', '/api/audit/object-types')).body, []);
  assert.equal((await nurBeleg('GET', '/api/audit/object/ZAEHLER/1')).status, 403);
  assert.equal((await nurBeleg('GET', '/api/audit/object/USER/admin')).status, 403);
});

test('Belegrecht + Basis- und Beispielrecht: Basis und Beispiel, aber weder Verein noch Vermietung', async () => {
  const verwalter = await benutzer('verwalter', ['core.audit:display', 'core.users:display', 'beispiel.kontakte:display']);
  assert.deepEqual(schemata((await verwalter('GET', '/api/audit?limit=2000')).body), ['beispiel', 'core']);
  assert.deepEqual(module((await verwalter('GET', '/api/audit/object-types')).body), ['beispiel', 'core']);
  assert.deepEqual((await verwalter('GET', '/api/audit/object/ZAEHLER/1')).body, []);
  assert.ok((await verwalter('GET', '/api/audit/object/USER/pruefer')).body.length >= 1);
});

test('Ohne Belegrecht: Historie nur mit dem Anzeigerecht des Typs – und nur im eigenen Modul', async () => {
  const vermieter = await benutzer('vermieter', ['miete.zaehler:display']);
  assert.equal((await vermieter('GET', '/api/audit')).status, 403);
  // Zählerrecht der Vermietung zeigt nicht den Vereinszähler mit demselben Schlüssel
  assert.deepEqual((await vermieter('GET', '/api/audit/object/ZAEHLER/1')).body.map((b: Beleg) => b.tableName), ['miete.zaehler']);
  assert.equal((await vermieter('GET', '/api/audit/object/KONTAKT/K000001')).status, 403);
  assert.equal((await vermieter('GET', '/api/audit/object/MITGLIED/0000000001')).status, 403);
  // Auswahl: nur der eigene Typ
  const typen = (await vermieter('GET', '/api/audit/object-types')).body as Typ[];
  assert.deepEqual(typen.map((t) => `${t.modul}.${t.type}`), ['miete.ZAEHLER']);

  const kontakte = await benutzer('kontakte', ['beispiel.kontakte:display']);
  const hist = await kontakte('GET', '/api/audit/object/KONTAKT/K000001');
  assert.equal(hist.status, 200);
  assert.deepEqual(schemata(hist.body), ['beispiel']);
  assert.equal((await kontakte('GET', '/api/audit/object/ZAEHLER/1')).status, 403);
});
