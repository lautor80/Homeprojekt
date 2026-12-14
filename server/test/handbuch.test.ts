/**
 * Anwenderhandbuch (13.12.2026): Inhaltsverzeichnis, Kapitel und PDF über die API – für jeden Angemeldeten, ohne Anmeldung nicht.
 * Kapitel und Format prüft handbuch_regeln.test.ts ohne Datenbank.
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
    return { status: res.statusCode, ct, raw: res.rawPayload, body: ct.includes('json') ? JSON.parse(res.body) : {} };
  };
}
const admin = client();
const gast = client();

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade;
                    drop schema if exists miete cascade; drop schema if exists wca cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  assert.equal((await admin('POST', '/api/setup', { orgName: 'Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' })).status, 200);
});
after(async () => { await app?.close(); await sql.end(); });

test('Handbuch: Inhaltsverzeichnis und Kapitel für Angemeldete, ohne Anmeldung nicht', async () => {
  assert.equal((await gast('GET', '/api/hilfe/handbuch')).status, 401);
  const r = await admin('GET', '/api/hilfe/handbuch');
  assert.equal(r.status, 200);
  assert.equal(r.body.titel, 'Anwenderhandbuch');
  assert.ok(r.body.teile.some((t: { nr: number; titel: string }) => t.nr === 1 && t.titel === 'Erste Schritte'));
  const as = r.body.kapitel.find((k: { id: string }) => k.id === 'tco-meine-arbeitsstunden');
  assert.deepEqual(as.apps, ['/tco/meine-arbeitsstunden']);
  assert.equal(as.bloecke, undefined, 'Inhaltsverzeichnis ohne Text');
  const k = await admin('GET', '/api/hilfe/handbuch/kapitel/tco-meine-arbeitsstunden');
  assert.equal(k.status, 200);
  assert.ok(k.body.bloecke.some((b: { art: string }) => b.art === 'ablauf'));
  assert.equal((await admin('GET', '/api/hilfe/handbuch/kapitel/gibt-es-nicht')).status, 404);
});

test('Handbuch als PDF: gewählte Kapitel, unbekannte Auswahl wird abgelehnt', async () => {
  const p = await admin('GET', '/api/hilfe/handbuch/pdf?kapitel=tco-anmelden,tco-meine-arbeitsstunden');
  assert.equal(p.status, 200);
  assert.match(p.ct, /application\/pdf/);
  assert.equal(p.raw.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.equal((await admin('GET', '/api/hilfe/handbuch/pdf?kapitel=gibt-es-nicht')).status, 400);
  assert.equal((await gast('GET', '/api/hilfe/handbuch/pdf')).status, 401);
});

test('Handbuch: Bildschirmfotos nur für Angemeldete, nur PNG aus dem Ordner bilder/; Kapitel liefern Größe und Modul', async () => {
  const toc = await admin('GET', '/api/hilfe/handbuch');
  let bild: { modul: string; datei: string; breite: number; hoehe: number } | undefined;
  for (const k of toc.body.kapitel as { id: string }[]) {
    const kap = await admin('GET', `/api/hilfe/handbuch/kapitel/${k.id}`);
    bild = (kap.body.bloecke as { art: string }[]).find((b) => b.art === 'bild') as typeof bild;
    if (bild) break;
  }
  assert.ok(bild, 'mindestens ein Kapitel hat ein Bild');
  assert.ok(bild!.breite > 0 && bild!.hoehe > 0 && bild!.modul === 'tco');
  const r = await admin('GET', `/api/hilfe/handbuch/bild/${bild!.modul}/${bild!.datei}`);
  assert.equal(r.status, 200);
  assert.match(r.ct, /image\/png/);
  assert.equal(r.raw.subarray(1, 4).toString(), 'PNG');
  assert.equal((await gast('GET', `/api/hilfe/handbuch/bild/${bild!.modul}/${bild!.datei}`)).status, 401);
  assert.equal((await admin('GET', '/api/hilfe/handbuch/bild/tco/..%2F..%2Fpackage.json')).status, 404);
  assert.equal((await admin('GET', '/api/hilfe/handbuch/bild/tco/gibt-es-nicht.png')).status, 404);
  assert.equal((await admin('GET', '/api/hilfe/handbuch/bild/fremd/startseite.png')).status, 404);
});
