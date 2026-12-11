/**
 * Beziehungsgrafik der Tabellenansicht (#641, Teil 2): Beziehungen aus Fremdschlüsseln und fachlichen Schlüsseln,
 * Datensatz-Fluss ab einem Wert, Erweitern, Schutz (keine geschützten Startspalten, keine Tokens/Bankdaten im Klartext).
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
const leser = client();
const ohne = client();
const T = '/api/admin/tabellen';

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await admin('POST', '/api/admin/roles', { id: 'TAB_LESER', name: 'Tabellen lesen', permissions: ['core.tabellen:display'] });
  for (const [u, rollen] of [['leser', ['TAB_LESER']], ['ohne', []]] as const) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: rollen })).status, 200);
    await sql`update core.users set must_change_password = false where username = ${u}`;
  }
  assert.equal((await leser('POST', '/api/auth/login', { username: 'leser', password: 'start-passwort' })).status, 200);
  assert.equal((await ohne('POST', '/api/auth/login', { username: 'ohne', password: 'start-passwort' })).status, 200);
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, iban1, status) values ('0000000801', 'Fiona', 'Fluss', '2020-01-01', 'DE02120300000000202051', 'aktiv')`;
  await sql`insert into tco.sepa (adrnr, mandatsnr, status, manuell_aktiv) values ('0000000801', 'M-801', 'aktiv', false)`;
  await sql`insert into tco.rgkopf (rgnr_txt, betrag, status, adrnr) values ('RG-801', 10, 'offen', '0000000801')`;
  await sql`insert into tco.mgnotiz (adrnr, notiz_id, erstellt_am, notiz) values
    ${sql([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => ['0000000801', String(i), new Date(), `Notiz ${i}`]))}`;
});
after(async () => { await app?.close(); await sql.end(); });

const F = '/api/admin/tabellen/fluss';
type K = { id: string; tabelle: string; schluessel: Record<string, string>; schluesselText: string; titel: string | null; statusArt: string; weitere?: number };

test('Beziehungen einer Tabelle: Fremdschlüssel und fachliche Schlüssel', async () => {
  assert.equal((await ohne('GET', `${T}/tco/mitglieder/beziehungen`)).status, 403);
  const r = await leser('GET', `${T}/tco/mitglieder/beziehungen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const kinder = r.body.kinder.map((b: { kind: { tabelle: string }; art: string }) => `${b.kind.tabelle}:${b.art}`);
  assert.ok(kinder.includes('sepa:SCHLUESSEL'), 'sepa über adrnr');
  assert.ok(kinder.includes('rgkopf:SCHLUESSEL'), 'Rechnung über adrnr');
  // Benutzer: benutzer_id/user_id in allen Schemas zeigen auf core.users
  const u = await leser('GET', `${T}/core/users/beziehungen`);
  assert.ok(u.body.kinder.some((b: { kind: { schema: string } }) => b.kind.schema === 'tco'));
  assert.equal((await leser('GET', `${T}/pg_catalog/pg_class/beziehungen`)).status, 404);
});

test('Datensatz-Fluss: Start über Wert, Erweitern, „weitere“, Schutz', async () => {
  assert.equal((await ohne('POST', F, { start: { schema: 'tco', tabelle: 'mitglieder', spalte: 'adrnr', wert: '0000000801' } })).status, 403);
  // geschützte Spalte nicht als Startwert
  let r = await leser('POST', F, { start: { schema: 'tco', tabelle: 'mitglieder', spalte: 'iban1', wert: 'DE02120300000000202051' } });
  assert.equal(r.status, 400);
  r = await leser('POST', F, { start: { schema: 'tco', tabelle: 'mitglieder', spalte: 'adrnr', wert: 'gibtsnicht' } });
  assert.equal(r.status, 400);
  assert.match(r.body.error ?? r.body.message, /Kein Eintrag/);

  r = await leser('POST', F, { start: { schema: 'tco', tabelle: 'mitglieder', spalte: 'adrnr', wert: '0000000801' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.start.length, 1);
  const m = r.body.knoten[0] as K;
  assert.equal(m.titel, 'Fluss, Fiona');
  assert.equal(m.statusArt, 'Positive');

  r = await leser('POST', F, { erweitern: [{ schema: 'tco', tabelle: 'mitglieder', schluessel: m.schluessel }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const k = r.body.knoten as K[];
  const rg = k.find((x) => x.tabelle === 'rgkopf')!;
  assert.equal(rg.schluesselText, 'RG-801');
  assert.equal(rg.statusArt, 'Critical');
  assert.ok(r.body.kanten.some((x: { von: string; nach: string; text: string }) => x.von === m.id && x.nach === rg.id && x.text === 'adrnr'));
  // 10 Notizen: 8 gezeigt, Rest als „+ 2 weitere“
  assert.equal(k.filter((x) => x.tabelle === 'mgnotiz' && !x.weitere).length, 8);
  assert.equal(k.find((x) => x.tabelle === 'mgnotiz' && x.weitere)?.weitere, 2);
  // keine Bankdaten im Klartext in der Antwort
  assert.ok(!JSON.stringify(r.body).includes('DE02120300000000202051'));

  // Sitzungen: Schlüssel (Token) ist geheim – Knoten nur mit Zeilenadresse, Token nie in der Antwort
  const [s] = await sql`select * from core.sessions limit 1`;
  r = await leser('POST', F, { start: { schema: 'core', tabelle: 'users', spalte: 'username', wert: 'leser' } });
  const leserKnoten = (r.body.knoten as K[])[0];
  r = await leser('POST', F, { erweitern: [{ schema: 'core', tabelle: 'users', schluessel: leserKnoten.schluessel }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const text = JSON.stringify(r.body);
  for (const v of Object.values(s)) if (typeof v === 'string' && v.length > 20) assert.ok(!text.includes(v), 'kein Sitzungsgeheimnis in der Antwort');
});
