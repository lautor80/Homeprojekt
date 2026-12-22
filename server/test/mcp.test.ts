/**
 * Integrationstest MCP-Server (nur lesend, server/src/mcp.ts) gegen eine LEERE Test-Datenbank – am Modul transport (Euroflex).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'transport,tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { schluesselVerbergen } = await import('../src/mcp.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
let rpcId = 0;
async function rpc(key: string | null, method: string, params?: unknown, pfad = '/api/m/transport/mcp') {
  const res = await app.inject({
    method: 'POST', url: pfad,
    headers: key ? { authorization: `Bearer ${key}` } : {},
    payload: { jsonrpc: '2.0', id: ++rpcId, method, params },
  });
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const textVon = (r: { body: { result: { content: { text: string }[] } } }) => r.body.result.content[0].text;

before(async () => {
  await sql.unsafe(`drop schema if exists transport cascade; drop schema if exists tco cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
});
after(async () => {
  await app.close();
  await sql.end();
});

test('MCP: Anmeldung, Werkzeuge, lesen nur mit Rechten, kein Schreiben', async () => {
  let r = await call('POST', '/api/admin/api-keys', {
    module: 'transport', name: 'claude', permissions: ['transport.auftraege:display', 'transport.kontakte:display'],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const key: string = r.body.key;

  // ohne Schlüssel kein Zugang
  r = await rpc(null, 'initialize', {});
  assert.ok([401, 403].includes(r.status));

  r = await rpc(key, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.result.serverInfo.name, 'portal-transport');
  assert.ok(r.body.result.capabilities.tools);

  // Benachrichtigung: keine Antwort
  const n = await app.inject({ method: 'POST', url: '/api/m/transport/mcp', headers: { authorization: `Bearer ${key}` },
    payload: { jsonrpc: '2.0', method: 'notifications/initialized' } });
  assert.equal(n.statusCode, 202);

  r = await rpc(key, 'tools/list');
  const namen = r.body.result.tools.map((t: { name: string }) => t.name);
  // „handbuch“ nur, weil Euroflex ein Anwenderhandbuch hat
  assert.deepEqual(namen, ['uebersicht', 'abfragen_suchen', 'lesen', 'handbuch']);
  for (const t of r.body.result.tools) assert.equal(t.annotations.readOnlyHint, true);

  r = await rpc(key, 'tools/call', { name: 'uebersicht', arguments: {} });
  assert.match(textVon(r), /auftraege/);

  r = await rpc(key, 'tools/call', { name: 'abfragen_suchen', arguments: { stichwort: 'auftraege' } });
  assert.match(textVon(r), /^\/auftraege/m);
  assert.doesNotMatch(textVon(r), /mcp/);

  // lesen: Auftragsliste (leer) kommt als JSON
  r = await rpc(key, 'tools/call', { name: 'lesen', arguments: { pfad: '/auftraege' } });
  assert.notEqual(r.body.result.isError, true, textVon(r));

  // Pfad ohne GET-Schnittstelle (nur POST) wird abgelehnt
  r = await rpc(key, 'tools/call', { name: 'lesen', arguments: { pfad: '/gibt-es-nicht' } });
  assert.equal(r.body.result.isError, true);

  // Schlüssel im Pfad funktioniert ebenso
  r = await rpc(null, 'tools/list', undefined, `/api/m/transport/mcp/${key}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.result.tools.length, 4);

  // Schlüssel eines anderen Moduls passt nicht
  r = await rpc(key, 'tools/list', undefined, '/api/m/tco/mcp');
  assert.equal(r.status, 403);

  // TC Oberthal: eigener Schlüssel, mit Handbuch
  r = await call('POST', '/api/admin/api-keys', { module: 'tco', name: 'claude', permissions: [] });
  const tco: string = r.body.key;
  r = await rpc(tco, 'tools/list', undefined, '/api/m/tco/mcp');
  assert.ok(r.body.result.tools.some((t: { name: string }) => t.name === 'handbuch'));
  r = await rpc(tco, 'tools/call', { name: 'handbuch', arguments: {} }, '/api/m/tco/mcp');
  assert.ok(textVon(r).split('\n').length > 5);

  // ganzes Portal: EIN Endpunkt mit beiden Schlüsseln (ein Konnektor in Claude)
  r = await rpc(`${key},${tco}`, 'tools/list', undefined, '/api/mcp');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const lesenTool = r.body.result.tools.find((t: { name: string }) => t.name === 'lesen');
  assert.deepEqual(lesenTool.inputSchema.properties.modul.enum, ['transport', 'tco']);
  assert.ok(r.body.result.tools.some((t: { name: string }) => t.name === 'handbuch'));
  r = await rpc(`${key},${tco}`, 'tools/call', { name: 'uebersicht', arguments: {} }, '/api/mcp');
  assert.match(textVon(r), /Modul transport/);
  assert.match(textVon(r), /Modul tco/);
  r = await rpc(`${key},${tco}`, 'tools/call', { name: 'lesen', arguments: { modul: 'transport', pfad: '/auftraege' } }, '/api/mcp');
  assert.notEqual(r.body.result.isError, true, textVon(r));
  r = await rpc(`${key},${tco}`, 'tools/call', { name: 'lesen', arguments: { pfad: '/auftraege' } }, '/api/mcp');
  assert.equal(r.body.result.isError, true);
  // Schlüssel im Pfad, durch Komma getrennt
  r = await rpc(null, 'initialize', {}, `/api/mcp/${key},${tco}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.result.serverInfo.name, 'portal');
  // falscher Schlüssel
  r = await rpc('pk_transport_' + 'x'.repeat(40), 'tools/list', undefined, '/api/mcp');
  assert.equal(r.status, 401);
  r = await rpc(null, 'tools/list', undefined, '/api/mcp');
  assert.equal(r.status, 401);

  // unbekannte Methode
  r = await rpc(key, 'resources/write');
  assert.equal(r.body.error.code, -32601);

  // GET auf den Endpunkt: 405
  const g = await app.inject({ method: 'GET', url: '/api/m/transport/mcp', headers: { authorization: `Bearer ${key}` } });
  assert.equal(g.statusCode, 405);

  assert.equal(schluesselVerbergen(`/api/m/transport/mcp/${key}`), '/api/m/transport/mcp/pk_***');

  // Zugriffsprotokoll in der Datenbank: je Werkzeugaufruf ein Eintrag beim richtigen Schlüssel
  const liste = await call('GET', '/api/admin/api-keys');
  const k = liste.body.find((x: { name: string; module: string }) => x.module === 'transport' && x.name === 'claude');
  assert.ok(k.ki_zugriffe > 0);
  const zg = await call('GET', `/api/admin/api-keys/${k.id}/zugriffe`);
  assert.equal(zg.status, 200);
  assert.equal(zg.body.gesamt, k.ki_zugriffe);
  assert.ok(zg.body.fehler >= 1);
  const gelesen = zg.body.eintraege.filter((e: { werkzeug: string; pfad: string; fehler: boolean }) => e.werkzeug === 'lesen' && e.pfad === '/auftraege' && !e.fehler);
  assert.ok(gelesen.length >= 2, JSON.stringify(zg.body.eintraege));
  assert.ok(zg.body.eintraege.some((e: { pfad: string; fehler: boolean }) => e.pfad === '/gibt-es-nicht' && e.fehler));
});
