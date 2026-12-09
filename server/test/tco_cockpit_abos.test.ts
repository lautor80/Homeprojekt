/**
 * Abos und Alarme zu Cockpits (BI B3, Datenbank): anlegen nur für sichtbare Cockpits, täglicher Lauf mit den Rechten des
 * Benutzers, Meldung nur unter der Glocke (GET /api/hilfe → persoenlich), Alarm nur beim Überschreiten, Aufräumen.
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
const { abosAusfuehren } = await import('../../modules/tco/server/cockpit/abolauf.js');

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

const lauf = (tag: string) => abosAusfuehren(tag, () => {});
const persoenlich = async (c: ReturnType<typeof client>) => (await c('GET', '/api/hilfe')).body.persoenlich as { titel: string; text: string; pfad: string; schluessel: string }[];

test('Abo und Alarm auf das Standard-Cockpit: Lauf meldet unter der Glocke, nur einmal', async () => {
  const u = await benutzer('abo1', ['tco.cockpit:display', 'tco.dashboard:mitglieder']);
  assert.equal((await u('POST', `${C}/abos`, { art: 'ABO', cockpit_id: 0, rhythmus: 'WOCHE' })).status, 200);
  // zweites Abo auf dasselbe Cockpit ändert nur den Rhythmus
  assert.equal((await u('POST', `${C}/abos`, { art: 'ABO', cockpit_id: 0, rhythmus: 'MONAT' })).status, 200);
  assert.equal((await u('POST', `${C}/abos`, { art: 'ALARM', cockpit_id: 0, schluessel: 'MTG_GESAMT', titel: 'Mitglieder', bedingung: 'UEBER', schwelle: 0 })).status, 200);
  const l = (await u('GET', `${C}/abos`)).body.abos;
  assert.equal(l.length, 2);
  assert.equal(l.find((a: { art: string }) => a.art === 'ABO').rhythmus, 'MONAT');
  assert.equal(l[0].cockpit, 'Verein');

  const r = await lauf('2026-12-09');
  assert.equal(r.abos, 1);
  assert.equal(r.alarme, 1);
  const p = await persoenlich(u);
  assert.equal(p.length, 2);
  assert.ok(p.every((x) => x.pfad === '/tco/cockpits?cockpit=0'));
  assert.ok(p.some((x) => /Monatsstand/.test(x.titel) && /:/.test(x.text)));
  assert.ok(p.some((x) => x.titel === 'Alarm: Mitglieder' || /^Alarm:/.test(x.titel)));
  // Admin sieht die Meldungen anderer nicht
  assert.equal((await persoenlich(admin)).length, 0);

  // gleicher Monat, Alarm weiter erfüllt: nichts Neues
  const r2 = await lauf('2026-12-10');
  assert.equal(r2.abos + r2.alarme, 0);
  // neuer Monat: Abo wieder fällig, Meldung erneuert (neuer Lese-Schlüssel → wieder ungelesen)
  const vorher = (await persoenlich(u)).find((x) => /Monatsstand/.test(x.titel))!.schluessel;
  await new Promise((ok) => setTimeout(ok, 5));
  assert.equal((await lauf('2027-01-01')).abos, 1);
  const nachher = (await persoenlich(u)).find((x) => /Monatsstand/.test(x.titel))!.schluessel;
  assert.notEqual(vorher, nachher);
});

test('Alarm ohne Bereichsrecht meldet nichts; privates Cockpit eines anderen nicht abonnierbar', async () => {
  const u = await benutzer('abo2', ['tco.cockpit:display', 'tco.dashboard:mitglieder']);
  assert.equal((await u('POST', `${C}/abos`, { art: 'ALARM', cockpit_id: 0, schluessel: 'FIN_SALDO', titel: 'Saldo', bedingung: 'UNTER', schwelle: 1e12 })).status, 200);
  await lauf('2026-12-09');
  assert.equal((await persoenlich(u)).length, 0);

  const c = await admin('POST', C, { name: 'Privat', beschreibung: '', freigabe: 'PRIVAT', bausteine: [{ id: 'k1', typ: 'KPI', schluessel: 'MTG_GESAMT', breite: 1 }] });
  assert.equal(c.status, 200);
  assert.equal((await u('POST', `${C}/abos`, { art: 'ABO', cockpit_id: c.body.id, rhythmus: 'WOCHE' })).status, 403);
});

test('Pausieren, Löschen nur eigene, gelöschtes Cockpit nimmt Abos mit', async () => {
  const c = await admin('POST', C, { name: 'Weg', beschreibung: '', freigabe: 'ALLE', bausteine: [{ id: 'k1', typ: 'KPI', schluessel: 'MTG_GESAMT', breite: 1 }] });
  assert.equal((await admin('POST', `${C}/abos`, { art: 'ABO', cockpit_id: c.body.id, rhythmus: 'WOCHE' })).status, 200);
  const [a] = (await admin('GET', `${C}/abos`)).body.abos;
  assert.equal((await admin('PUT', `${C}/abos/${a.id}`, { aktiv: false })).status, 200);
  assert.equal((await admin('GET', `${C}/abos`)).body.abos[0].aktiv, false);
  const fremd = await benutzer('abo3', ['tco.cockpit:display']);
  assert.equal((await fremd('DELETE', `${C}/abos/${a.id}`)).status, 404);
  assert.equal((await admin('DELETE', `${C}/${c.body.id}`)).status, 200);
  assert.equal((await admin('GET', `${C}/abos`)).body.abos.length, 0);
});
