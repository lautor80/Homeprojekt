/**
 * Zwei-Faktor-Anmeldung (freiwillig, Entscheidung 08.12.2026): TOTP nach RFC 6238 und der ganze Ablauf über die API –
 * einrichten, bestätigen, Anmeldung mit Code bzw. Notfallcode, Wiederholschutz, abschalten, Zurücksetzen durch den Admin.
 * Braucht TEST_DATABASE_URL wie api.test.ts.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  base32, base32Lesen, code, codePruefen, istNotfallcode, notfallcodes, schrittZu,
} from '../src/zweifaktor.js';

test('TOTP: Prüfwerte aus RFC 6238 (SHA-1, 6 Stellen)', () => {
  const g = base32(Buffer.from('12345678901234567890'));
  assert.equal(g, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(base32Lesen(g).toString(), '12345678901234567890');
  assert.equal(code(g, schrittZu(59_000)), '287082');
  assert.equal(code(g, schrittZu(1_111_111_109_000)), '081804');
  assert.equal(code(g, schrittZu(1_234_567_890_000)), '005924');
  assert.equal(code(g, schrittZu(2_000_000_000_000)), '279037');
});

test('TOTP: ±1 Zeitschritt, Leerzeichen erlaubt, kein zweites Mal', () => {
  const g = base32(Buffer.from('12345678901234567890'));
  const jetzt = 1_234_567_890_000;
  const s = schrittZu(jetzt);
  assert.equal(codePruefen(g, code(g, s - 1), jetzt), s - 1);
  assert.equal(codePruefen(g, code(g, s + 1), jetzt), s + 1);
  assert.equal(codePruefen(g, code(g, s - 2), jetzt), null, 'zu alt');
  assert.equal(codePruefen(g, '005 924', jetzt), s);
  assert.equal(codePruefen(g, '005924', jetzt, s), null, 'derselbe Schritt gilt nur einmal');
  assert.equal(codePruefen(g, 'abcdef', jetzt), null);
});

test('Notfallcodes: 10 verschiedene, erkennbar, nicht mit App-Codes verwechselbar', () => {
  const c = notfallcodes();
  assert.equal(c.length, 10);
  assert.equal(new Set(c).size, 10);
  for (const x of c) assert.ok(istNotfallcode(x) && istNotfallcode(x.toUpperCase().replace('-', ' ')), x);
  assert.equal(istNotfallcode('123456'), false);
  assert.equal(istNotfallcode('12345678'), false);
});

const url = process.env.TEST_DATABASE_URL;
const mitDb = !!url && /test/i.test(url.split('/').pop() ?? '');

let app: Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>;
let sql: typeof import('../src/db.js')['sql'];

function client() {
  let cookie = '';
  return async (method: string, pfad: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: pfad, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
}

before(async () => {
  if (!mitDb) return;
  process.env.DATABASE_URL = url;
  process.env.PORTAL_MODULES = 'beispiel';
  ({ sql } = await import('../src/db.js'));
  const { migrate } = await import('../src/migrate.js');
  const { activeModules } = await import('../src/modules.js');
  const { buildApp } = await import('../src/app.js');
  await sql.unsafe(`drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
});

after(async () => {
  if (!mitDb) return;
  await app.close();
  await sql.end();
});

test('Ablauf über die API', { skip: !mitDb && 'TEST_DATABASE_URL fehlt' }, async () => {
  const admin = client();
  assert.equal((await admin('POST', '/api/setup', { orgName: 'Testverein', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' })).status, 200);
  const angelegt = await admin('POST', '/api/admin/users', { username: 'anna', displayName: 'Anna', email: '', roles: [], active: true, password: 'anna-geheim-1' });
  assert.equal(angelegt.status, 200, JSON.stringify(angelegt.body));
  const anna = client();
  assert.equal((await anna('POST', '/api/auth/login', { username: 'anna', password: 'anna-geheim-1' })).body.ok, true);

  // einrichten: erst nach Bestätigung aktiv
  assert.deepEqual((await anna('GET', '/api/auth/zwei-faktor')).body, { aktiv: false, seit: null, notfallcodes: 0 });
  const e = (await anna('POST', '/api/auth/zwei-faktor/einrichten')).body;
  assert.match(e.link, /^otpauth:\/\/totp\/Testverein:anna\?secret=/);
  assert.match(e.qr, /^data:image\/png;base64,/);
  assert.equal((await anna('POST', '/api/auth/zwei-faktor/aktivieren', { code: '000000' })).status, 400);
  const s = schrittZu(Date.now());
  const ein = await anna('POST', '/api/auth/zwei-faktor/aktivieren', { code: code(e.geheimnis, s) });
  assert.equal(ein.status, 200, JSON.stringify(ein.body));
  const codes: string[] = ein.body.notfallcodes;
  assert.equal(codes.length, 10);
  assert.equal((await anna('GET', '/api/auth/zwei-faktor')).body.notfallcodes, 10);
  const [gespeichert] = await sql`select count(*)::int as n from core.zwei_faktor_codes where code_hash = any(${codes})`;
  assert.equal(gespeichert.n, 0, 'Notfallcodes nur als Hash gespeichert');

  // Anmeldung: Kennwort allein reicht nicht mehr
  const neu = client();
  const l1 = await neu('POST', '/api/auth/login', { username: 'anna', password: 'anna-geheim-1' });
  assert.equal(l1.body.zweiterFaktor, true);
  assert.equal((await neu('GET', '/api/auth/me')).status, 401, 'noch keine Sitzung');
  assert.equal((await neu('POST', '/api/auth/login/code', { vorgang: l1.body.vorgang, code: '123456' })).status, 401);
  assert.equal((await neu('POST', '/api/auth/login/code', { vorgang: l1.body.vorgang, code: code(e.geheimnis, s) })).status, 401,
    'der Code der Bestätigung gilt kein zweites Mal');
  const ok = await neu('POST', '/api/auth/login/code', { vorgang: l1.body.vorgang, code: code(e.geheimnis, s + 1) });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.notfallcode, false);
  assert.equal((await neu('GET', '/api/auth/me')).body.user.username, 'anna');
  assert.equal((await neu('POST', '/api/auth/login/code', { vorgang: l1.body.vorgang, code: code(e.geheimnis, s + 1) })).body.code,
    'NEU_ANMELDEN', 'Vorgang ist verbraucht');

  // Notfallcode: einmal gültig
  const n = client();
  const l2 = await n('POST', '/api/auth/login', { username: 'anna', password: 'anna-geheim-1' });
  assert.equal((await n('POST', '/api/auth/login/code', { vorgang: l2.body.vorgang, code: codes[0].toUpperCase() })).body.notfallcode, true);
  const l3 = await n('POST', '/api/auth/login', { username: 'anna', password: 'anna-geheim-1' });
  assert.equal((await n('POST', '/api/auth/login/code', { vorgang: l3.body.vorgang, code: codes[0] })).status, 401);
  assert.equal((await anna('GET', '/api/auth/zwei-faktor')).body.notfallcodes, 9);

  // nach 5 Fehlversuchen verfällt der Vorgang
  for (let i = 0; i < 5; i++) await n('POST', '/api/auth/login/code', { vorgang: l3.body.vorgang, code: '000000' });
  assert.equal((await n('POST', '/api/auth/login/code', { vorgang: l3.body.vorgang, code: codes[1] })).body.code, 'NEU_ANMELDEN');

  // neue Notfallcodes und Abschalten nur mit Kennwort
  assert.equal((await anna('POST', '/api/auth/zwei-faktor/notfallcodes', { passwort: 'falsch' })).status, 400);
  const nc = await anna('POST', '/api/auth/zwei-faktor/notfallcodes', { passwort: 'anna-geheim-1' });
  assert.equal(nc.body.notfallcodes.length, 10);
  assert.equal((await anna('POST', '/api/auth/zwei-faktor/abschalten', { passwort: 'falsch' })).status, 400);
  assert.equal((await anna('POST', '/api/auth/zwei-faktor/abschalten', { passwort: 'anna-geheim-1' })).status, 200);
  assert.equal((await client()('POST', '/api/auth/login', { username: 'anna', password: 'anna-geheim-1' })).body.ok, true);

  // Administrator setzt zurück; Benutzerliste zeigt den Stand
  const e2 = (await anna('POST', '/api/auth/zwei-faktor/einrichten')).body;
  assert.equal((await anna('POST', '/api/auth/zwei-faktor/aktivieren', { code: code(e2.geheimnis, schrittZu(Date.now())) })).status, 200);
  const liste = (await admin('GET', '/api/admin/users')).body as { id: string; username: string; zweiFaktor: boolean }[];
  const a = liste.find((u) => u.username === 'anna')!;
  assert.equal(a.zweiFaktor, true);
  assert.equal(liste.find((u) => u.username === 'admin')!.zweiFaktor, false);
  assert.equal((await anna('POST', `/api/admin/users/${a.id}/zwei-faktor/zuruecksetzen`)).status, 403, 'nur mit Benutzerpflege');
  assert.equal((await admin('POST', `/api/admin/users/${a.id}/zwei-faktor/zuruecksetzen`)).status, 200);
  assert.equal((await client()('POST', '/api/auth/login', { username: 'anna', password: 'anna-geheim-1' })).body.ok, true);

  // Änderungsbelege: das Geheimnis steht nicht darin
  const belege = await sql`select count(*)::int as n from core.change_header where object_type = 'USER_2FA'`;
  assert.ok(belege[0].n > 0);
  const [geheim] = await sql`select count(*)::int as n from core.change_item i join core.change_header h on h.id = i.header_id
                              where h.object_type = 'USER_2FA' and (i.old_value = ${e2.geheimnis} or i.new_value = ${e2.geheimnis})`;
  assert.equal(geheim.n, 0);

  // Zwei-Faktor-Pflicht je Rolle (22.12.2026, Standard aus): Benutzer mit der Rolle müssen erst einrichten
  const rollen = (await admin('GET', '/api/admin/roles')).body as { id: string; zweiFaktorPflicht: boolean }[];
  assert.ok(rollen.every((r) => r.zweiFaktorPflicht === false), 'Standard: keine Pflicht');
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'VORSTAND_2FA', name: 'Vorstand', permissions: ['core.audit:display'], zweiFaktorPflicht: true })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'bert', displayName: 'Bert', password: 'bert-geheim-1', roles: ['VORSTAND_2FA'] })).status, 200);
  await sql`update core.users set must_change_password = false where username = 'bert'`;
  const bert = client();
  assert.equal((await bert('POST', '/api/auth/login', { username: 'bert', password: 'bert-geheim-1' })).status, 200);
  assert.equal((await bert('GET', '/api/auth/me')).body.user.zweiFaktorPflicht, true);
  const gesperrt = await bert('GET', '/api/audit?limit=1');
  assert.equal(gesperrt.status, 403);
  assert.equal(gesperrt.body.code, 'ZWEI_FAKTOR_PFLICHT');
  const eb = (await bert('POST', '/api/auth/zwei-faktor/einrichten')).body;
  assert.equal((await bert('POST', '/api/auth/zwei-faktor/aktivieren', { code: code(eb.geheimnis, schrittZu(Date.now())) })).status, 200);
  assert.equal((await bert('GET', '/api/auth/me')).body.user.zweiFaktorPflicht, false);
  assert.equal((await bert('GET', '/api/audit?limit=1')).status, 200);
  // Abschalten geht mit Pflicht nicht
  const aus = await bert('POST', '/api/auth/zwei-faktor/abschalten', { passwort: 'bert-geheim-1' });
  assert.equal(aus.status, 400);
  assert.match(aus.body.message, /Pflicht/);
  // Pflicht wieder aus: Rolle ändern
  assert.equal((await admin('PUT', '/api/admin/roles/VORSTAND_2FA', { name: 'Vorstand', permissions: ['core.audit:display'], zweiFaktorPflicht: false })).status, 200);
  assert.equal((await bert('POST', '/api/auth/zwei-faktor/abschalten', { passwort: 'bert-geheim-1' })).status, 200);
});
