/**
 * Claude-Zugriff über OAuth 2.1 (server/src/oauth.ts): Metadaten, dynamische Registrierung, Anmeldung mit PKCE, Freigabe je
 * Funktion (Anzeigen/Anlegen/Ändern/Löschen), Token und Erneuerung, Rechte nie mehr als der Benutzer, schreibende MCP-Werkzeuge,
 * Entziehen.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const O = await import('../src/oauth.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown, kopf: Record<string, string> = {}) => {
    const headers: Record<string, string> = { cookie, 'x-portal-request': '1', ...kopf };
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, headers: res.headers };
  };
}
async function roh(method: string, path: string, o: { payload?: unknown; headers?: Record<string, string> } = {}) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: o.payload as string, headers: o.headers ?? {} });
  const ct = String(res.headers['content-type'] ?? '');
  return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, headers: res.headers };
}
const admin = client();
const kim = client();
const RUECK = 'https://claude.ai/api/mcp/auth_callback';
const verifier = crypto.randomBytes(32).toString('base64url');
const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
const form = (o: Record<string, string>) => ({ payload: new URLSearchParams(o).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
const mcp = (token: string, method: string, params: Record<string, unknown> = {}) =>
  roh('POST', '/api/mcp', { payload: { jsonrpc: '2.0', id: 1, method, params }, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  // Kassenwart Kim: Dokumenteneingang pflegen und FI-Belege ansehen – aber keine Benutzerverwaltung
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'R_KIM', name: 'Kim', permissions: ['tco.eingang:display', 'tco.eingang:edit', 'tco.fi:display', 'core.claude:verbinden'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'kim', displayName: 'Kim Kasse', email: 'kim@example.org', password: 'start-passwort', roles: ['R_KIM'] })).status, 200);
  await kim('POST', '/api/auth/login', { username: 'kim', password: 'start-passwort' });
  await kim('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' });
});
after(async () => { await app?.close(); await sql.end(); });

test('reine Funktionen: Methode → Art, wirksame Rechte, Prüfung', () => {
  assert.equal(O.artDerMethode('GET'), 'anzeigen');
  assert.equal(O.artDerMethode('POST'), 'anlegen');
  assert.equal(O.artDerMethode('PATCH'), 'aendern');
  assert.equal(O.artDerMethode('DELETE'), 'loeschen');
  const w = O.wirksameRechte(new Set(['tco.eingang:display', 'tco.eingang:edit', 'tco.fi:display']), { 'tco.eingang': ['anzeigen'], 'core.users': ['anzeigen'] });
  assert.deepEqual([...w].sort(), ['tco.eingang:display', 'tco.eingang:edit']);
  assert.deepEqual([...O.wirksameRechte(new Set(['*']), { 'tco.fi': ['anzeigen'] })], ['tco.fi:*'], 'Administrator: nur die freigegebenen Objekte');
  assert.equal(O.oauthErlaubt({ 'tco.eingang': ['anzeigen'] }, 'GET', 'tco.eingang:display'), null);
  assert.match(O.oauthErlaubt({ 'tco.eingang': ['anzeigen'] }, 'POST', 'tco.eingang:edit')!, /Anlegen/);
  assert.match(O.oauthErlaubt({}, 'POST', undefined)!, /nur lesende/);
  assert.equal(O.rueckspungErlaubt('https://claude.ai/cb'), true);
  assert.equal(O.rueckspungErlaubt('http://localhost:6274/cb'), true);
  assert.equal(O.rueckspungErlaubt('http://boese.example/cb'), false);
});

test('Anmeldung über OAuth bis zum MCP-Server mit Schreiben, Erneuerung, Entziehen', async () => {
  // ohne Anmeldung: 401 mit Verweis auf die Metadaten
  let r = await roh('POST', '/api/mcp', { payload: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, headers: { 'content-type': 'application/json' } });
  assert.equal(r.status, 401);
  assert.match(String(r.headers['www-authenticate']), /resource_metadata="http:\/\/[^"]+\/\.well-known\/oauth-protected-resource"/);
  r = await roh('GET', '/.well-known/oauth-protected-resource');
  assert.equal(r.status, 200);
  assert.match(r.body.resource, /\/api\/mcp$/);
  r = await roh('GET', '/.well-known/oauth-authorization-server');
  assert.deepEqual(r.body.code_challenge_methods_supported, ['S256']);
  assert.match(r.body.token_endpoint, /\/api\/oauth\/token$/);

  // Registrierung
  r = await roh('POST', '/api/oauth/register', { payload: { client_name: 'Claude', redirect_uris: ['http://boese.example/cb'] }, headers: { 'content-type': 'application/json' } });
  assert.equal(r.status, 400);
  r = await roh('POST', '/api/oauth/register', { payload: { client_name: 'Claude', redirect_uris: [RUECK] }, headers: { 'content-type': 'application/json' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const clientId = r.body.client_id as string;

  // authorize: fremde Rücksprungadresse → keine Weiterleitung; ohne PKCE → Fehler an Claude; sonst zur Freigabeseite
  r = await roh('GET', `/api/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent('https://boese.example/cb')}&response_type=code`);
  assert.equal(r.status, 400);
  r = await roh('GET', `/api/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(RUECK)}&response_type=code&state=s1`);
  assert.equal(r.status, 302);
  assert.match(String(r.headers.location), /^https:\/\/claude\.ai\/.*error=invalid_request.*state=s1/);
  const anfrage = async () => {
    const x = await roh('GET', `/api/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(RUECK)}&response_type=code&state=s2&code_challenge=${challenge}&code_challenge_method=S256`);
    assert.equal(x.status, 302);
    const m = /^\/oauth\/freigabe\?anfrage=(.+)$/.exec(String(x.headers.location));
    assert.ok(m, String(x.headers.location));
    return decodeURIComponent(m[1]);
  };
  const id = await anfrage();
  assert.equal((await roh('GET', `/api/oauth/anfrage/${id}`)).status, 401, 'nur angemeldet');
  r = await kim('GET', `/api/oauth/anfrage/${id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.client, 'Claude');
  const objekte = (r.body.funktionen as { objekte: string[] }[]).flatMap((f) => f.objekte);
  assert.ok(objekte.includes('tco.eingang') && objekte.includes('tco.fi'));
  assert.ok(!objekte.some((o) => o.startsWith('core.')), 'keine Basis-Funktionen');

  // Kim gibt den Dokumenteneingang mit Anzeigen + Anlegen frei; Benutzerverwaltung (hat sie nicht) wird ignoriert
  r = await kim('POST', `/api/oauth/anfrage/${id}`, { erlauben: true, rechte: { 'tco.eingang': ['anlegen'], 'core.users': ['anzeigen', 'loeschen'] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ruecksprung = new URL(r.body.ruecksprung);
  assert.equal(ruecksprung.searchParams.get('state'), 's2');
  const code = ruecksprung.searchParams.get('code')!;
  const [zg] = await sql`select rechte from core.oauth_zugriffe order by id desc limit 1`;
  assert.deepEqual(zg.rechte, { 'tco.eingang': ['anzeigen', 'anlegen'] });

  // Token: falscher Verifier scheitert, Code ist dann verbraucht
  r = await roh('POST', '/api/oauth/token', form({ grant_type: 'authorization_code', code, code_verifier: 'falsch', redirect_uri: RUECK }));
  assert.equal(r.status, 400);
  r = await roh('POST', '/api/oauth/token', form({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: RUECK }));
  assert.equal(r.status, 400, 'Code nur einmal');

  // zweiter Versuch sauber
  const id2 = await anfrage();
  r = await kim('POST', `/api/oauth/anfrage/${id2}`, { erlauben: true, rechte: { 'tco.eingang': ['anzeigen', 'anlegen'] } });
  const code2 = new URL(r.body.ruecksprung).searchParams.get('code')!;
  r = await roh('POST', '/api/oauth/token', form({ grant_type: 'authorization_code', code: code2, code_verifier: verifier, redirect_uri: RUECK, client_id: clientId }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.access_token, /^po_/);
  assert.equal(r.body.token_type, 'Bearer');
  const access = r.body.access_token as string;
  const refresh = r.body.refresh_token as string;
  const auth = { authorization: `Bearer ${access}` };

  // Rechte: freigegeben → ja; nicht freigegeben (FI) → nein, obwohl Kim sie hat; Basis → nein; Ändern nicht freigegeben → nein
  assert.equal((await roh('GET', '/api/m/tco/eingang/korrespondenten', { headers: auth })).status, 200);
  assert.equal((await roh('GET', '/api/m/tco/fi/init', { headers: auth })).status, 403);
  assert.equal((await roh('GET', '/api/admin/users', { headers: auth })).status, 403);
  r = await roh('POST', '/api/m/tco/eingang/korrespondenten', { headers: { ...auth, 'content-type': 'application/json' }, payload: { name: 'Sportfachhandel Beispiel', kurz: 'SPORT', adressen: 'sport-beispiel.example' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const korrId = r.body.id as number;
  r = await roh('PUT', `/api/m/tco/eingang/korrespondenten/${korrId}`, { headers: { ...auth, 'content-type': 'application/json' }, payload: { name: 'X', kurz: '', adressen: '' } });
  assert.equal(r.status, 403);
  assert.match(r.body.message, /Ändern/);
  // Änderungsbeleg im Namen von Kim, als Claude-Zugriff erkennbar
  const [beleg] = await sql`select username, echter_benutzer from core.change_header order by id desc limit 1`;
  assert.equal(beleg.username, 'kim');
  assert.equal(beleg.echter_benutzer, 'über Claude');

  // MCP: Werkzeuge mit Schreiben, nur freigegebene ändernde Aufrufe
  r = await mcp(access, 'initialize');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.doesNotMatch(r.body.result.serverInfo.title, /nur lesend/);
  r = await mcp(access, 'tools/list');
  const namen = (r.body.result.tools as { name: string }[]).map((t) => t.name);
  assert.ok(namen.includes('schreiben') && namen.includes('aenderungen_suchen'), namen.join(','));
  r = await mcp(access, 'tools/call', { name: 'aenderungen_suchen', arguments: { stichwort: 'korrespondent' } });
  const liste = r.body.result.content[0].text as string;
  assert.match(liste, /POST \/eingang\/korrespondenten/);
  assert.doesNotMatch(liste, /PUT|DELETE/);
  r = await mcp(access, 'tools/call', { name: 'schreiben', arguments: { methode: 'POST', pfad: '/eingang/korrespondenten', daten: { name: 'Platzbau Probe', kurz: '', adressen: 'platzbau-probe.example' } } });
  assert.equal(r.body.result.isError, undefined, JSON.stringify(r.body));
  r = await mcp(access, 'tools/call', { name: 'schreiben', arguments: { methode: 'DELETE', pfad: `/eingang/korrespondenten/${korrId}` } });
  assert.equal(r.body.result.isError, true);
  r = await mcp(access, 'tools/call', { name: 'lesen', arguments: { pfad: '/eingang/korrespondenten' } });
  assert.match(r.body.result.content[0].text, /Platzbau Probe/);
  const [prot] = await sql`select zugriff, werkzeug from core.mcp_protokoll where werkzeug = 'schreiben' order by id limit 1`;
  assert.equal(prot.zugriff, 'Claude für kim');

  // Erneuerung: neues Paar, altes Erneuerungstoken danach ungültig
  r = await roh('POST', '/api/oauth/token', form({ grant_type: 'refresh_token', refresh_token: refresh }));
  assert.equal(r.status, 200);
  const access2 = r.body.access_token as string;
  assert.equal((await roh('POST', '/api/oauth/token', form({ grant_type: 'refresh_token', refresh_token: refresh }))).status, 400);

  // Verwaltung: Admin sieht alle, Kim entzieht ihren Zugriff → Token sofort ungültig
  r = await admin('GET', '/api/oauth/zugriffe');
  assert.equal(r.body.alle, true);
  const aktiv = (r.body.zeilen as { id: number; widerrufen_am: string | null; username: string }[]).find((z) => !z.widerrufen_am && z.username === 'kim')!;
  assert.ok(aktiv);
  r = await kim('POST', `/api/oauth/zugriffe/${aktiv.id}/entziehen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await roh('GET', '/api/m/tco/eingang/korrespondenten', { headers: { authorization: `Bearer ${access2}` } })).status, 401);
  assert.equal((await mcp(access2, 'tools/list')).status, 401);
});

test('Rechte eines erteilten Zugriffs nachträglich ändern: sofort wirksam, nie mehr als der Benutzer, Admin erweitert und schränkt ein', async () => {
  let r = await roh('POST', '/api/oauth/register', { payload: { client_name: 'Claude', redirect_uris: [RUECK] }, headers: { 'content-type': 'application/json' } });
  const clientId = r.body.client_id as string;
  r = await roh('GET', `/api/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(RUECK)}&response_type=code&code_challenge=${challenge}&code_challenge_method=S256`);
  const id = decodeURIComponent(/anfrage=(.+)$/.exec(String(r.headers.location))![1]);
  r = await kim('POST', `/api/oauth/anfrage/${id}`, { erlauben: true, rechte: { 'tco.eingang': ['anzeigen'] } });
  const code = new URL(r.body.ruecksprung).searchParams.get('code')!;
  r = await roh('POST', '/api/oauth/token', form({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: RUECK }));
  const auth = { authorization: `Bearer ${r.body.access_token as string}` };
  const [zg] = await sql`select id from core.oauth_zugriffe order by id desc limit 1`;
  const pfad = `/api/oauth/zugriffe/${zg.id}/rechte`;

  // vorher: nur Anzeigen im Eingang, FI gesperrt, Anlegen gesperrt
  assert.equal((await roh('GET', '/api/m/tco/fi/init', { headers: auth })).status, 403);
  const neu = { headers: { ...auth, 'content-type': 'application/json' }, payload: { name: 'Nachträglich GmbH', kurz: '', adressen: 'nachtraeglich.example' } };
  assert.equal((await roh('POST', '/api/m/tco/eingang/korrespondenten', neu)).status, 403);

  // Kim sieht ihre Auswahl wie auf der Freigabeseite
  r = await kim('GET', pfad);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.eigen, true);
  assert.deepEqual(r.body.rechte, { 'tco.eingang': ['anzeigen'] });
  assert.ok((r.body.funktionen as { objekte: string[] }[]).some((f) => f.objekte.includes('tco.fi')));

  // erweitern: Eingang anlegen + FI anzeigen; Benutzerverwaltung (hat Kim nicht) fällt weg
  r = await kim('PUT', pfad, { rechte: { 'tco.eingang': ['anlegen'], 'tco.fi': ['anzeigen'], 'core.users': ['anzeigen'] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.rechte, { 'tco.eingang': ['anzeigen', 'anlegen'], 'tco.fi': ['anzeigen'] });
  // sofort wirksam mit dem schon ausgestellten Token
  assert.equal((await roh('GET', '/api/m/tco/fi/init', { headers: auth })).status, 200);
  assert.equal((await roh('POST', '/api/m/tco/eingang/korrespondenten', neu)).status, 200);
  // Änderungsbeleg
  const [beleg] = await sql`select username, action from core.change_header where object_type = 'OAUTH_ZUGRIFF' order by id desc limit 1`;
  assert.equal(beleg.username, 'kim');
  assert.equal(beleg.action, 'OAUTH_RECHTE');

  // gleiche Auswahl → keine Änderung; nichts → Fehler
  assert.equal((await kim('PUT', pfad, { rechte: { 'tco.fi': ['anzeigen'], 'tco.eingang': ['anlegen', 'anzeigen'] } })).body.text, 'Keine Änderung.');
  assert.equal((await kim('PUT', pfad, { rechte: {} })).status, 400);

  // Claude selbst darf seine Rechte nicht ändern
  assert.equal((await roh('PUT', pfad, { headers: { ...auth, 'content-type': 'application/json' }, payload: { rechte: { 'tco.fi': ['anzeigen', 'loeschen'] } } })).status, 403);

  // Administrator: fremden Zugriff erweitern und einschränken – nie über Kims Rechte hinaus (Mitglieder hat Kim nicht)
  r = await admin('GET', pfad);
  assert.equal(r.body.eigen, false);
  assert.ok((r.body.funktionen as { objekte: string[] }[]).some((f) => f.objekte.includes('tco.fi')), 'komplette Auswahl des Besitzers');
  assert.ok(!(r.body.funktionen as { objekte: string[] }[]).some((f) => f.objekte.includes('tco.mitglieder')), 'nichts, was Kim nicht hat');
  r = await admin('PUT', pfad, { rechte: { 'tco.eingang': ['anzeigen', 'aendern'], 'tco.fi': ['anzeigen'], 'tco.mitglieder': ['anzeigen'] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.rechte, { 'tco.eingang': ['anzeigen', 'aendern'], 'tco.fi': ['anzeigen'] });
  assert.equal((await roh('POST', '/api/m/tco/eingang/korrespondenten', neu)).status, 403, 'Anlegen entzogen – sofort wirksam');

  // entzogen → nicht mehr änderbar
  await kim('POST', `/api/oauth/zugriffe/${zg.id}/entziehen`);
  assert.equal((await kim('GET', pfad)).status, 404);
  assert.equal((await kim('PUT', pfad, { rechte: { 'tco.fi': ['anzeigen'] } })).status, 404);
});

test('Recht „Claude verbinden“: ohne das Recht keine Freigabe, bestehende Verbindung sofort wirkungslos, keine Erneuerung', async () => {
  const rolle = (permissions: string[]) => admin('PUT', '/api/admin/roles/R_KIM', { name: 'Kim', permissions });
  const mit = ['tco.eingang:display', 'tco.eingang:edit', 'tco.fi:display', 'core.claude:verbinden'];
  const ohne = mit.filter((p) => p !== 'core.claude:verbinden');
  let r = await roh('POST', '/api/oauth/register', { payload: { client_name: 'Claude', redirect_uris: [RUECK] }, headers: { 'content-type': 'application/json' } });
  const clientId = r.body.client_id as string;
  const anfrage = async () => {
    const x = await roh('GET', `/api/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(RUECK)}&response_type=code&code_challenge=${challenge}&code_challenge_method=S256`);
    return decodeURIComponent(/anfrage=(.+)$/.exec(String(x.headers.location))![1]);
  };
  const freigeben = async (id: string) => kim('POST', `/api/oauth/anfrage/${id}`, { erlauben: true, rechte: { 'tco.eingang': ['anzeigen'] } });
  const einloesen = (code: string) => roh('POST', '/api/oauth/token', form({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: RUECK }));

  r = await freigeben(await anfrage());
  r = await einloesen(new URL(r.body.ruecksprung).searchParams.get('code')!);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const access = r.body.access_token as string;
  const refresh = r.body.refresh_token as string;
  const lesen = () => roh('GET', '/api/m/tco/eingang/korrespondenten', { headers: { authorization: `Bearer ${access}` } });
  assert.equal((await lesen()).status, 200);
  const offen = new URL((await freigeben(await anfrage())).body.ruecksprung).searchParams.get('code')!;

  // Recht entziehen → laufendes Token, MCP, Erneuerung und offener Code wirkungslos
  r = await rolle(ohne);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await lesen()).status, 401);
  assert.equal((await mcp(access, 'tools/list')).status, 401);
  assert.equal((await einloesen(offen)).status, 400);
  r = await admin('GET', '/api/oauth/zugriffe');
  const zeilen = r.body.zeilen as { username: string; widerrufen_am: string | null; ohne_recht: boolean; user_id?: string }[];
  assert.ok(zeilen.some((z) => z.username === 'kim' && !z.widerrufen_am && z.ohne_recht));

  // neue Freigabe: abgewiesen mit verständlicher Meldung, Ablehnen geht
  const id = await anfrage();
  r = await kim('GET', `/api/oauth/anfrage/${id}`);
  assert.equal(r.status, 403);
  assert.match(r.body.message, /Claude verbinden/);
  assert.equal((await freigeben(id)).status, 403);
  assert.equal((await kim('POST', `/api/oauth/anfrage/${id}`, { erlauben: false })).status, 200);

  // Recht zurück → das noch gültige Token wirkt wieder; ohne Recht scheitert die Erneuerung
  assert.equal((await rolle(mit)).status, 200);
  assert.equal((await lesen()).status, 200);
  await rolle(ohne);
  assert.equal((await roh('POST', '/api/oauth/token', form({ grant_type: 'refresh_token', refresh_token: refresh }))).status, 400);
  // Administrator („*“) hat das Recht ohne weiteres Zutun
  assert.equal((await admin('GET', `/api/oauth/anfrage/${await anfrage()}`)).status, 200);
});

test('Rolle MITGLIED bekommt „Claude verbinden“ nicht', async () => {
  const { ROLLE_RECHTE, ROLLE_MITGLIED_RECHTE } = await import('../../modules/tco/server/platz/registrierung.js');
  assert.ok(![...ROLLE_RECHTE, ...ROLLE_MITGLIED_RECHTE].includes(O.RECHT_VERBINDEN));
});
