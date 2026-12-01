/**
 * Prozesslandschaft (Menü Vorstand): Endpunkte mit Datenbank – Standardplan ohne gespeicherte Fassung, Plan speichern
 * (Knoten, Linie, Verbindung, Erklärung und Checkliste ergänzt), Aufbaufehler ablehnen, Hinweis auf Kreuzungen, zurück zum Standardplan, Berechtigungen.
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
const { bahnhofAnbinden, knotenEinfuegen, knotenVerschieben, linieAnlegen, schrittSetzen, verbindungAnlegen } = await import('../../modules/tco/server/prozessplan/plan.js');
const { STANDARDPLAN } = await import('../../modules/tco/server/prozessplan/standard.js');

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
const PP = '/api/m/tco/prozessplan';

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
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'PPLESER', name: 'Plan-Leser', permissions: ['tco.prozessplan:display'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'ppleser', displayName: 'ppleser', password: 'start-passwort', roles: ['PPLESER'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'ppohne', displayName: 'ppohne', password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
});
after(async () => { await app.close(); await sql.end(); });

test('Prozessplan: ohne gespeicherte Fassung der Standardplan mit den Umsteigeknoten, ohne Konflikte', async () => {
  const r = await admin('GET', PP);
  assert.equal(r.status, 200);
  assert.equal(r.body.standard, true);
  assert.equal(r.body.pflege, true);
  assert.deepEqual(r.body.konflikte, []);
  assert.equal(r.body.plan.linien.length, 11);
  assert.deepEqual(r.body.plan.knoten.filter((k: { bahnhof: boolean }) => k.bahnhof).map((k: { name: string }) => k.name), ['Mitglieder', 'Hallenbucher', 'FI-Belege']);
  assert.ok(r.body.akteure.KW && r.body.systeme.paperless && r.body.farben.length >= 10);
});

test('Prozessplan: Knoten, Linie und Verbindung ergänzen, speichern, wieder lesen', async () => {
  const a = knotenEinfuegen(STANDARDPLAN, 'P9', 'd1', 'Foto prüfen');
  const b = linieAnlegen(a.plan, 'Sommerfest');
  let plan = verbindungAnlegen(b.plan, 'j1', 'hb', 'Training belegt die Halle');
  // Erklärung und Checkliste an einem Knoten, eine weitere Linie am Bahnhof Mitglieder
  plan = schrittSetzen(schrittSetzen(plan, 'm3', { neu: 'Dubletten prüfen' }), 'm3', { neu: 'Antrag übernehmen' });
  plan = { ...plan, knoten: plan.knoten.map((k) => (k.id === 'm3' ? { ...k, erklaerung: 'Der Kassenwart prüft den Antrag.\nErst danach entsteht das Mitglied.' } : k)) };
  plan = bahnhofAnbinden(plan, 'mg', 'D1');
  const s = await admin('PUT', PP, plan);
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.equal(s.body.text, 'Plan gespeichert.');
  const r = await admin('GET', PP);
  assert.equal(r.body.standard, false);
  assert.equal(r.body.geaendert_von, 'Admin');
  assert.deepEqual(r.body.plan, plan);
  assert.equal(r.body.plan.linien.at(-1).name, 'Sommerfest');
  assert.equal(r.body.plan.verbindungen.length, 2);
  const m3 = r.body.plan.knoten.find((k: { id: string }) => k.id === 'm3');
  assert.deepEqual(m3.schritte, ['Dubletten prüfen', 'Antrag übernehmen']);
  assert.match(m3.erklaerung, /Kassenwart prüft/);
  // leere Schritte in der Checkliste werden abgelehnt
  const leer = await admin('PUT', PP, schrittSetzen(plan, 'm3', { neu: '  ' }));
  assert.equal(leer.status, 400);
  // Plan aus der ersten Fassung (ohne Bahnhof, Erklärung, Schritte) wird beim Lesen ergänzt
  await sql`update tco.prozessplan set plan = ${sql.json({ knoten: [{ id: 'a', name: 'A', x: 0, y: 0, akteur: 'VS', system: 'portal', app: '', route: '', label: 'u' }], linien: [{ id: 'P1', name: 'L', farbe: '#ffffff', ausloeser: '', ergebnis: '', halte: ['a'], senkrecht: [] }], verbindungen: [] })} where id = 1`;
  const alt = (await admin('GET', PP)).body.plan.knoten[0];
  assert.deepEqual([alt.bahnhof, alt.erklaerung, alt.schritte], [false, '', []]);
  const [beleg] = await sql`select count(*)::int as n from tco.prozessplan`;
  assert.equal(beleg.n, 1);
});

test('Prozessplan: Kreuzung ohne gemeinsamen Knoten wird gespeichert, aber genannt; Aufbaufehler werden abgelehnt', async () => {
  const gekreuzt = knotenVerschieben(STANDARDPLAN, 'p1', 3, 3);
  const s = await admin('PUT', PP, gekreuzt);
  assert.equal(s.status, 200);
  assert.match(s.body.text, /ohne gemeinsamen Knoten/);
  assert.ok((await admin('GET', PP)).body.konflikte.length > 0);
  // Linie verweist auf einen Knoten, den es nicht gibt
  const kaputt = { ...STANDARDPLAN, linien: STANDARDPLAN.linien.map((l, i) => (i === 0 ? { ...l, halte: [...l.halte, 'gibtsnicht'] } : l)) };
  const f = await admin('PUT', PP, kaputt);
  assert.equal(f.status, 400);
  assert.match(f.body.message, /unbekannten Knoten/);
  assert.equal((await admin('PUT', PP, { knoten: [], linien: 'x' })).status, 400);
});

test('Prozessplan: zurück zum Standardplan; lesen und pflegen nur mit Recht', async () => {
  assert.equal((await admin('DELETE', PP)).status, 200);
  const r = await admin('GET', PP);
  assert.equal(r.body.standard, true);
  assert.deepEqual(r.body.plan, JSON.parse(JSON.stringify(STANDARDPLAN)));
  const leser = await anmelden('ppleser');
  const l = await leser('GET', PP);
  assert.equal(l.status, 200);
  assert.equal(l.body.pflege, false);
  assert.equal((await leser('PUT', PP, STANDARDPLAN)).status, 403);
  assert.equal((await leser('DELETE', PP)).status, 403);
  const ohne = await anmelden('ppohne');
  assert.equal((await ohne('GET', PP)).status, 403);
});
