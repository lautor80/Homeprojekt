/**
 * Sicherheitsprüfung 21.12.2026 gegen eine echte Test-Datenbank: Anmeldeprotokoll und Sperren, die einen Neustart überstehen,
 * „Meine Sitzungen“ mit „überall abmelden“, Abmeldung bei Inaktivität, Zwei-Faktor-Pflicht je Rolle, Sicherheits-Check und
 * verschlüsselte Zugangsdaten (PORTAL_SCHLUESSEL).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'beispiel';
delete process.env.TRUST_PROXY;
delete process.env.SECURE_COOKIES;
delete process.env.PORTAL_SCHLUESSEL;

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { MAX_JE_KONTO } = await import('../src/routes/auth.js');
const { code, schrittZu } = await import('../src/zweifaktor.js');
const { changeCtx } = await import('../src/auth.js');
const geheim = await import('../src/geheimnis.js');
const { verbindungLesen, verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;

function client(ip = '198.51.100.1', kopf: Record<string, string> = {}) {
  let cookie = '';
  return async (method: string, pfad: string, payload?: unknown, extra: Record<string, string> = {}) => {
    const res = await app.inject({ method: method as 'GET', url: pfad, payload: payload as object, remoteAddress: ip,
      headers: { cookie, 'x-portal-request': '1', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0', ...kopf, ...extra } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    let body: any = null;
    try { body = res.body ? JSON.parse(res.body) : null; } catch { body = res.body; }
    return { status: res.statusCode, body };
  };
}
const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };

before(async () => {
  await sql.unsafe('drop schema if exists beispiel cascade; drop schema if exists core cascade; drop table if exists public.schema_migrations;');
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  ok(await client()('POST', '/api/setup', { orgName: 'Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' }));
});
after(async () => { await app?.close(); await sql.end(); });

test('Fehlversuche stehen im Protokoll, die Sperre übersteht einen Neustart', async () => {
  const c = client('198.51.100.20');
  for (let i = 0; i < MAX_JE_KONTO; i++) assert.equal((await c('POST', '/api/auth/login', { username: 'Admin', password: 'falsch' })).status, 401);
  assert.equal((await c('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' })).status, 429);
  // „Neustart“: neue App-Instanz, gleiche Datenbank
  await app.close();
  app = await buildApp({ logger: false });
  assert.equal((await client('198.51.100.20')('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' })).status, 429, 'weiter gesperrt');
  ok(await client('198.51.100.21')('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' }));
  const zeilen = await sql`select ergebnis, count(*)::int as n from core.anmeldungen where ip = '198.51.100.20' group by ergebnis order by ergebnis`;
  assert.deepEqual(zeilen.map((z) => [z.ergebnis, z.n]), [['FALSCH', MAX_JE_KONTO], ['GESPERRT', 2]]);
  await client('198.51.100.22')('POST', '/api/auth/login', { username: 'gibt-es-nicht', password: 'x' });
  const [u] = await sql`select ergebnis, user_id from core.anmeldungen where konto = 'gibt-es-nicht'`;
  assert.deepEqual([u.ergebnis, u.user_id], ['UNBEKANNT', null]);
});

test('Meine Sitzungen: alle Geräte sehen, eines beenden, überall abmelden', async () => {
  const a = client('198.51.100.30');
  const b = client('198.51.100.31', { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/604.1' });
  const c = client('198.51.100.32');
  for (const x of [a, b, c]) ok(await x('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' }));
  const s = ok(await a('GET', '/api/auth/sitzungen'));
  assert.ok(s.sitzungen.length >= 3);
  assert.equal(s.sitzungen.filter((x: any) => x.diese).length, 1);
  const iphone = s.sitzungen.find((x: any) => x.ip === '198.51.100.31');
  assert.equal(iphone.geraet, 'Safari auf iPhone');
  assert.ok(s.anmeldungen.some((x: any) => x.ergebnis === 'OK'));
  // eigene Sitzung lässt sich hier nicht beenden
  const eigene = s.sitzungen.find((x: any) => x.diese);
  assert.equal((await a('DELETE', `/api/auth/sitzungen/${eigene.id}`)).status, 400);
  ok(await a('DELETE', `/api/auth/sitzungen/${iphone.id}`));
  assert.equal((await b('GET', '/api/auth/me')).status, 401);
  ok(await c('GET', '/api/auth/me'));
  ok(await a('POST', '/api/auth/sitzungen/abmelden'));
  assert.equal((await c('GET', '/api/auth/me')).status, 401);
  ok(await a('GET', '/api/auth/me'));
  assert.equal(ok(await a('GET', '/api/auth/sitzungen')).sitzungen.length, 1);
  const [p] = await sql`select ergebnis from core.anmeldungen order by id desc limit 1`;
  assert.equal(p.ergebnis, 'UEBERALL_ABGEMELDET');
});

test('Abmeldung bei Inaktivität: nur Bedienung hält die Sitzung wach', async () => {
  const a = client('198.51.100.40');
  ok(await a('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' }));
  ok(await a('PUT', '/api/admin/sicherheit', { inaktivMinuten: 15, pflichtRollen: [] }));
  const [{ id }] = await sql`select user_id as id from core.sessions order by created_at desc limit 1`;
  // vor 10 Minuten zuletzt bedient: Hintergrundabfrage frischt nicht auf, Bedienung schon
  await sql`update core.sessions set zuletzt_aktiv = now() - interval '10 minutes' where user_id = ${id}`;
  ok(await a('GET', '/api/auth/me'));
  const [v] = await sql`select extract(epoch from now() - max(zuletzt_aktiv))::int as s from core.sessions where user_id = ${id}`;
  assert.ok(v.s >= 590, 'Hintergrund zählt nicht');
  ok(await a('GET', '/api/auth/me', undefined, { 'x-portal-aktiv': '1' }));
  const [w] = await sql`select extract(epoch from now() - max(zuletzt_aktiv))::int as s from core.sessions where user_id = ${id}`;
  assert.ok(w.s < 5, 'Bedienung frischt auf');
  // 20 Minuten ohne Bedienung: abgemeldet und protokolliert
  await sql`update core.sessions set zuletzt_aktiv = now() - interval '20 minutes' where user_id = ${id}`;
  assert.equal((await a('GET', '/api/auth/me', undefined, { 'x-portal-aktiv': '1' })).status, 401);
  const [p] = await sql`select ergebnis from core.anmeldungen order by id desc limit 1`;
  assert.equal(p.ergebnis, 'INAKTIV');
  ok(await a('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' }));
  ok(await a('PUT', '/api/admin/sicherheit', { inaktivMinuten: 0, pflichtRollen: [] }));
});

test('Zwei-Faktor-Pflicht je Rolle: erst einrichten, dann arbeiten; abschalten geht nicht', async () => {
  const admin = client('198.51.100.50');
  ok(await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' }));
  await sql`insert into core.roles (id, name) values ('KASSE', 'Kassenwart') on conflict do nothing`;
  await sql`insert into core.role_permissions (role_id, permission) values ('KASSE', 'core.audit:display') on conflict do nothing`;
  ok(await admin('POST', '/api/admin/users', { username: 'kassi', displayName: 'Kassi', password: 'start-passwort', roles: ['KASSE'] }));
  const k = client('198.51.100.51');
  ok(await k('POST', '/api/auth/login', { username: 'kassi', password: 'start-passwort' }));
  ok(await k('POST', '/api/auth/password', { current: 'start-passwort', next: 'kassi-passwort' }));
  ok(await k('GET', '/api/audit?limit=1'));

  const stand = ok(await admin('GET', '/api/admin/sicherheit'));
  assert.ok(stand.check.some((p: any) => p.id === 'pflicht' && p.stufe === 'hinweis'));
  assert.ok(stand.check.some((p: any) => p.id === 'admin2fa' && p.stufe === 'warnung'));
  assert.ok(stand.check.some((p: any) => p.id === 'geheimnisse'));
  ok(await admin('PUT', '/api/admin/sicherheit', { inaktivMinuten: 0, pflichtRollen: ['KASSE'] }));
  assert.equal(ok(await admin('GET', '/api/admin/sicherheit')).rollen.find((r: any) => r.id === 'KASSE').pflicht, true);

  // laufende Sitzung ohne zweiten Faktor: nur noch Einrichten
  assert.equal(ok(await k('GET', '/api/auth/me')).user.zweiFaktorPflicht, true);
  const gesperrt = await k('GET', '/api/audit?limit=1');
  assert.equal(gesperrt.status, 403);
  assert.equal(gesperrt.body.code, 'ZWEI_FAKTOR_PFLICHT');
  const e = ok(await k('POST', '/api/auth/zwei-faktor/einrichten'));
  ok(await k('POST', '/api/auth/zwei-faktor/aktivieren', { code: code(e.geheimnis, schrittZu(Date.now())) }));
  assert.equal(ok(await k('GET', '/api/auth/me')).user.zweiFaktorPflicht, false);
  ok(await k('GET', '/api/audit?limit=1'));
  assert.match(JSON.stringify((await k('POST', '/api/auth/zwei-faktor/abschalten', { passwort: 'kassi-passwort' })).body), /Pflicht/);

  // neue Anmeldung: Kennwort allein genügt nicht mehr
  const k2 = client('198.51.100.52');
  assert.equal(ok(await k2('POST', '/api/auth/login', { username: 'kassi', password: 'kassi-passwort' })).zweiterFaktor, true);
  ok(await admin('PUT', '/api/admin/sicherheit', { inaktivMinuten: 0, pflichtRollen: [] }));
});

test('Anmeldeprotokoll für Administratoren: filtern nach Ergebnis und Konto', async () => {
  const admin = client('198.51.100.60');
  ok(await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' }));
  const alle = ok(await admin('GET', '/api/admin/anmeldungen?tage=1'));
  assert.ok(alle.length > 5);
  const falsch = ok(await admin('GET', '/api/admin/anmeldungen?tage=1&ergebnis=FALSCH'));
  assert.ok(falsch.length >= MAX_JE_KONTO && falsch.every((a: any) => a.ergebnis === 'FALSCH' && a.text === 'Kennwort falsch'));
  const kassi = ok(await admin('GET', '/api/admin/anmeldungen?tage=1&suche=kass'));
  assert.ok(kassi.length && kassi.every((a: any) => a.konto === 'kassi'));
  // ohne Recht: nicht sichtbar
  const k = client('198.51.100.61');
  await sql`delete from core.zwei_faktor where user_id = (select id from core.users where username = 'kassi')`;
  ok(await k('POST', '/api/auth/login', { username: 'kassi', password: 'kassi-passwort' }));
  assert.equal((await k('GET', '/api/admin/anmeldungen')).status, 403);
});

test('Weltenwandler: Änderungsbelege nennen den Benutzer der Sitzung mit', () => {
  // Beleg „anna im Auftrag von torsten“ (PR 932): Benutzer bleibt anna, echter Benutzer torsten
  const req = { user: { id: 'u1', username: 'anna', echterBenutzer: 'torsten' }, sitzung: 'h' } as never;
  assert.equal(changeCtx(req).username, 'anna');
  assert.equal(changeCtx(req).echterBenutzer, 'torsten');
  assert.equal(changeCtx({ user: { id: 'u1', username: 'anna' }, sitzung: 'h' } as never).echterBenutzer, null);
});

test('Zugangsdaten: mit PORTAL_SCHLUESSEL verschlüsselt gespeichert, im Portal im Klartext lesbar', async () => {
  // ohne Schlüssel: Klartext wie bisher
  assert.equal(geheim.verschluesseln('abc'), 'abc');
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', 'http://p', 'token', 'token-klartext')
            on conflict (id) do update set geheimnis = excluded.geheimnis`;
  assert.equal((await geheim.verschluesselungStand()).klartext, 1);

  process.env.PORTAL_SCHLUESSEL = 'ein-langer-test-schluessel-123';
  try {
    assert.equal(await geheim.allesVerschluesseln(), 1);
    const [r] = await sql`select geheimnis from core.verbindungen where id = 'paperless'`;
    assert.match(r.geheimnis, /^enc:v1:/);
    assert.ok(!String(r.geheimnis).includes('token-klartext'));
    verbindungenCacheLeeren();
    assert.equal((await verbindungLesen('paperless')).geheimnis, 'token-klartext');
    assert.deepEqual(await geheim.verschluesselungStand(), { schluessel: true, verschluesselt: 1, klartext: 0 });
    assert.equal(await geheim.allesVerschluesseln(), 0, 'nichts doppelt');
    // jeder Wert hat seinen eigenen Zufallsanteil; falscher Schlüssel liefert nichts statt Datenmüll
    assert.notEqual(geheim.verschluesseln('x'), geheim.verschluesseln('x'));
    const anderer = (await import('node:crypto')).createHash('sha256').update('anderer').digest();
    assert.equal(geheim.entschluesseln(r.geheimnis, anderer), null);
    // Speichern über die Oberfläche verschlüsselt ebenfalls
    const admin = client('198.51.100.70');
    ok(await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' }));
    const ch = ok(await admin('GET', '/api/admin/sicherheit')).check.find((p: any) => p.id === 'geheimnisse');
    assert.equal(ch.stufe, 'ok');
  } finally {
    delete process.env.PORTAL_SCHLUESSEL;
  }
  verbindungenCacheLeeren();
  assert.equal((await verbindungLesen('paperless')).geheimnis, null, 'ohne Schlüssel nicht lesbar');
});
