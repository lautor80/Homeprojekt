/**
 * Auslieferung der Oberfläche und gepackte API-Antworten gegen den laufenden Server (leere Test-Datenbank wie
 * sicherheit_api.test.ts): Zwischenspeicher-Kopfzeilen, vorab gepackte Dateien, Packen der JSON-Antworten, Notfälle.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) {
  throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
}
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'beispiel';
delete process.env.KOMPRESSION;

// gebaute Oberfläche als Attrappe: index.html, eine große und eine kleine Datei mit Prüfsumme im Namen
const DIST = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-web-'));
const JS = `console.log(${JSON.stringify('Vereinsportal '.repeat(600))});`;
fs.mkdirSync(path.join(DIST, 'assets'));
fs.writeFileSync(path.join(DIST, 'index.html'), '<!doctype html><title>Portal</title><script type="module" src="/assets/index-abc123.js"></script>');
fs.writeFileSync(path.join(DIST, 'assets', 'index-abc123.js'), JS);
fs.writeFileSync(path.join(DIST, 'assets', 'klein-1.css'), 'a{b:c}');
const { ordnerPacken } = await import('../../scripts/komprimieren.mjs');
ordnerPacken(path.join(DIST, 'assets'));
process.env.WEB_DIST = DIST;

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
const GROSS = { zeilen: Array.from({ length: 300 }, (_, i) => ({ nr: i, text: `Hallenbuchung ${i} – Platz 1, Einzelbuchung` })) };

const hol = (pfad: string, kopf: Record<string, string> = {}, method: 'GET' | 'HEAD' = 'GET') =>
  app.inject({ method, url: pfad, headers: { 'x-portal-request': '1', ...kopf } });

before(async () => {
  await sql.unsafe(`drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  app.get('/api/__gross', async () => GROSS);
  app.get('/api/__klein', async () => ({ ok: true }));
  app.get('/api/__pdf', async (_req, reply) => reply.type('application/pdf').send(Buffer.alloc(5000, 65)));
  app.get('/api/__fertig', async (_req, reply) => reply.type('application/json').header('content-encoding', 'identity').send(JSON.stringify(GROSS)));
});

after(async () => {
  await app?.close();
  await sql.end();
  fs.rmSync(DIST, { recursive: true, force: true });
});

test('Dateien mit Prüfsumme dürfen ein Jahr gespeichert werden, index.html nie', async () => {
  const js = await hol('/assets/index-abc123.js');
  assert.equal(js.statusCode, 200);
  assert.equal(js.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(js.headers['content-encoding'], undefined, 'ohne Accept-Encoding ungepackt');
  assert.equal(js.body, JS);
  assert.equal((await hol('/assets/klein-1.css')).headers['cache-control'], 'public, max-age=31536000, immutable');
  for (const pfad of ['/', '/index.html', '/tco/uebersicht']) {
    const r = await hol(pfad);
    assert.equal(r.statusCode, 200, pfad);
    assert.equal(r.headers['cache-control'], 'no-cache, must-revalidate', pfad);
    assert.match(r.body, /<title>Portal<\/title>/, pfad);
  }
});

test('die Oberfläche kommt vorab gepackt: Brotli, sonst gzip, sonst im Original', async () => {
  const br = await hol('/assets/index-abc123.js', { 'accept-encoding': 'gzip, deflate, br, zstd' });
  assert.equal(br.statusCode, 200);
  assert.equal(br.headers['content-encoding'], 'br');
  assert.equal(br.headers['vary'], 'Accept-Encoding');
  assert.equal(br.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.match(String(br.headers['content-type']), /^application\/javascript/);
  assert.equal(br.headers['x-content-type-options'], 'nosniff', 'Sicherheits-Kopfzeilen auch hier');
  assert.equal(Number(br.headers['content-length']), br.rawPayload.length);
  assert.ok(br.rawPayload.length < JS.length / 5, `${JS.length} → ${br.rawPayload.length}`);
  assert.equal(zlib.brotliDecompressSync(br.rawPayload).toString(), JS);

  const gz = await hol('/assets/index-abc123.js', { 'accept-encoding': 'gzip' });
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.equal(zlib.gunzipSync(gz.rawPayload).toString(), JS);

  const kopf = await hol('/assets/index-abc123.js', { 'accept-encoding': 'br' }, 'HEAD');
  assert.equal(kopf.statusCode, 200);
  assert.equal(kopf.headers['content-encoding'], 'br');
  assert.equal(kopf.rawPayload.length, 0);

  // kleine Datei: keine gepackte Fassung vorhanden → Original
  const klein = await hol('/assets/klein-1.css', { 'accept-encoding': 'br, gzip' });
  assert.equal(klein.headers['content-encoding'], undefined);
  assert.equal(klein.body, 'a{b:c}');
  // die gepackte Fassung lässt sich nicht über einen zusammengesetzten Pfad aus dem Ordner herauslesen
  assert.notEqual((await hol('/assets/../index.html', { 'accept-encoding': 'br' })).headers['content-encoding'], 'br');
  assert.equal((await hol('/assets/gibt-es-nicht.js', { 'accept-encoding': 'br' })).headers['content-encoding'], undefined);
  // Datei einer alten Fassung (nach einem Update): 404 statt index.html – der Browser bekäme sonst HTML als Skript
  const alt = await hol('/assets/index-altefassung.js');
  assert.equal(alt.statusCode, 404);
  assert.ok(!/<title>/.test(alt.body) && !String(alt.headers['content-type']).includes('html'), 'kein HTML für ein fehlendes Skript');
  assert.equal(alt.headers['cache-control'], 'no-store');
});

test('API-Antworten ab 1 KB werden gepackt, kleine und schon gepackte Formate nicht', async () => {
  const roh = await hol('/api/__gross');
  assert.equal(roh.headers['content-encoding'], undefined);
  assert.deepEqual(JSON.parse(roh.body), GROSS);
  assert.equal(roh.headers['vary'], 'Accept-Encoding', 'Zwischenspeicher müssen die Fassungen unterscheiden');

  const br = await hol('/api/__gross', { 'accept-encoding': 'gzip, br' });
  assert.equal(br.statusCode, 200);
  assert.equal(br.headers['content-encoding'], 'br');
  assert.equal(Number(br.headers['content-length']), br.rawPayload.length);
  assert.ok(br.rawPayload.length < roh.rawPayload.length / 4, `${roh.rawPayload.length} → ${br.rawPayload.length}`);
  assert.deepEqual(JSON.parse(zlib.brotliDecompressSync(br.rawPayload).toString()), GROSS);

  const gz = await hol('/api/__gross', { 'accept-encoding': 'gzip' });
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.deepEqual(JSON.parse(zlib.gunzipSync(gz.rawPayload).toString()), GROSS);

  const klein = await hol('/api/__klein', { 'accept-encoding': 'br' });
  assert.equal(klein.headers['content-encoding'], undefined);
  assert.deepEqual(JSON.parse(klein.body), { ok: true });
  const pdf = await hol('/api/__pdf', { 'accept-encoding': 'br' });
  assert.equal(pdf.headers['content-encoding'], undefined);
  assert.equal(pdf.rawPayload.length, 5000);
  assert.equal((await hol('/api/__fertig', { 'accept-encoding': 'br' })).headers['content-encoding'], 'identity', 'eigene Kodierung bleibt');
  // Fehlerantworten und die bestehende API bleiben lesbar
  const fehlt = await hol('/api/gibt-es-nicht', { 'accept-encoding': 'br' });
  assert.equal(fehlt.statusCode, 404);
  assert.equal(JSON.parse(fehlt.body).message, 'Nicht gefunden.');
  assert.equal((await hol('/api/health', { 'accept-encoding': 'br' })).statusCode, 200);
});
