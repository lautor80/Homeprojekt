/**
 * Vermietung → Zähler: Ablesungen wie TC Oberthal → Zählerstände (20.12.2026) – gemeinsame Prüfregeln
 * (server/src/zaehlerstand.ts), Foto vom Zählwerk, Ändern, Löschen mit Begründung, Art Ablesung/Schätzung, Haus-Grenzen.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pruefen } from '../src/zaehlerstand.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'miete';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;

function client() {
  let cookie = '';
  return async (method: string, url: string, payload?: unknown, haus?: number) => {
    const headers: Record<string, string> = { cookie, 'x-portal-request': '1' };
    if (haus) headers['x-miete-haus'] = String(haus);
    const res = await app.inject({ method: method as 'GET', url, payload: payload as object, headers });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    let body: any = null;
    try { body = res.body ? JSON.parse(res.body) : null; } catch { body = res.body; }
    return { status: res.statusCode, body, headers: res.headers };
  };
}

const ALLE = ['tco', 'transport', 'beispiel', 'miete', 'core'];
before(async () => {
  await sql.unsafe(`${ALLE.map((s) => `drop schema if exists ${s} cascade;`).join(' ')} drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
});
after(async () => {
  await app.close();
  await sql.unsafe('drop schema if exists miete cascade');
  await sql.end();
});

test('Prüfregeln: ein Stand je Tag und eigener Hinweis zum Zählerwechsel (Vermietung)', () => {
  const z = { faktor: 1, stellen: null };
  const st = [{ datum: '2025-01-01', stand: 100, art: 'ABLESUNG' as const }];
  const opt = { eineJeTag: true, wechselText: 'Neuen Zähler anlegen.' };
  assert.match(pruefen(z, st, { datum: '2025-01-01', stand: 120, art: 'SCHAETZUNG' }, '2026-01-01', opt).fehler!, /bereits ein Stand erfasst/);
  // TCO: Schätzung neben Ablesung am selben Tag erlaubt
  assert.equal(pruefen(z, st, { datum: '2025-01-01', stand: 120, art: 'SCHAETZUNG' }, '2026-01-01').fehler, null);
  assert.match(pruefen(z, st, { datum: '2025-02-01', stand: 90, art: 'ABLESUNG' }, '2026-01-01', opt).fehler!, /Neuen Zähler anlegen\./);
  assert.match(pruefen(z, st, { datum: '2025-02-01', stand: 90, art: 'ABLESUNG' }, '2026-01-01').fehler!, /„Ausbau“ und „Einbau“/);
});

test('Ablesungen der Vermietung: Prüfung, Warnung, Foto, Ändern, Löschen mit Grund, Haus-Grenze', async () => {
  const admin = client();
  assert.equal((await admin('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' })).status, 200);
  const M = '/api/m/miete';
  const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  const fehler = (r: { status: number; body: any }, status: number, muster: RegExp) => { assert.equal(r.status, status, JSON.stringify(r.body)); assert.match(r.body.message, muster); };

  const z = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Heizstrom', art: 'strom' })).id;
  // gleichmäßiger Verbrauch: 100 je Monat
  for (const [d, s] of [['2025-01-01', 1000], ['2025-02-01', 1100], ['2025-03-01', 1200], ['2025-04-01', 1300]] as const) {
    const r = ok(await admin('POST', `${M}/zaehler/${z}/ablesungen`, { datum: d, stand: s }));
    assert.ok(r.id > 0);
  }
  // Live-Prüfung: Verbrauch seit der vorigen Ablesung
  const p = ok(await admin('POST', `${M}/zaehler/${z}/ablesungen/pruefen`, { datum: '2025-05-01', stand: 1400 }));
  assert.equal(p.fehler, null); assert.equal(p.warnung, null); assert.equal(p.verbrauch, 100); assert.deepEqual(p.vorher, { datum: '2025-04-01', stand: 1300 });
  // Fehler: kleiner als der vorige, Datum in der Zukunft, schon ein Stand am Tag
  fehler(await admin('POST', `${M}/zaehler/${z}/ablesungen`, { datum: '2025-05-01', stand: 1250 }), 400, /kleiner als der vorige.*neuen Zähler anlegen/);
  fehler(await admin('POST', `${M}/zaehler/${z}/ablesungen`, { datum: '2099-01-01', stand: 5000 }), 400, /Zukunft/);
  fehler(await admin('POST', `${M}/zaehler/${z}/ablesungen`, { datum: '2025-04-01', stand: 1300 }), 400, /bereits ein Stand erfasst/);
  // Warnung bei ungewöhnlich hohem Verbrauch: ohne Bestätigung 409, mit Bestätigung gespeichert
  fehler(await admin('POST', `${M}/zaehler/${z}/ablesungen`, { datum: '2025-05-01', stand: 2300 }), 409, /dreimal so hoch/);
  const FOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const neu = ok(await admin('POST', `${M}/zaehler/${z}/ablesungen`, { datum: '2025-05-01', stand: 2300, art: 'SCHAETZUNG', notiz: 'Jahresablesung', foto: FOTO, bestaetigt: true }));
  assert.equal(neu.pruefung.verbrauch, 1000);
  // Liste: Art, Foto, Erfasst von
  const [zz] = ok(await admin('GET', `${M}/zaehler`));
  const a = zz.ablesungen.find((x: any) => x.id === neu.id);
  assert.equal(a.art, 'SCHAETZUNG'); assert.equal(a.hatFoto, true); assert.equal(a.erfasstVon, 'Admin');
  const foto = await admin('GET', `${M}/ablesungen/${neu.id}/foto`);
  assert.equal(foto.status, 200); assert.equal(foto.headers['content-type'], 'image/png');
  // Aus-/Einbau gibt es in der Vermietung nicht (Zählerwechsel = neuer Zähler)
  assert.equal((await admin('POST', `${M}/zaehler/${z}/ablesungen`, { datum: '2025-06-01', stand: 2400, art: 'EINBAU' })).status, 400);
  // Ändern: Stand korrigieren, Foto entfernen; Prüfung gegen die übrigen Stände
  ok(await admin('PUT', `${M}/ablesungen/${neu.id}`, { datum: '2025-05-01', stand: 1400, art: 'ABLESUNG', notiz: null, foto: null }));
  const [z2] = ok(await admin('GET', `${M}/zaehler`));
  const b = z2.ablesungen.find((x: any) => x.id === neu.id);
  assert.equal(b.stand, 1400); assert.equal(b.art, 'ABLESUNG'); assert.equal(b.hatFoto, false);
  fehler(await admin('PUT', `${M}/ablesungen/${neu.id}`, { datum: '2025-05-01', stand: 1200 }), 400, /kleiner als der vorige/);
  // Löschen nur mit Begründung
  assert.equal((await admin('DELETE', `${M}/ablesungen/${neu.id}`, {})).status, 400);
  ok(await admin('DELETE', `${M}/ablesungen/${neu.id}`, { reason: 'Falsch abgelesen' }));
  // QR-Code braucht die Portal-Adresse
  fehler(await admin('GET', `${M}/zaehler/${z}/qr`), 400, /Portal-Adresse/);
  // Haus-Grenze: Ablesung des ersten Hauses nicht über das zweite ändern
  const h2 = ok(await admin('POST', `${M}/haeuser`, { bezeichnung: 'Wohnhaus', nutzung: 'eigen' })).id;
  const [erste] = z2.ablesungen;
  fehler(await admin('PUT', `${M}/ablesungen/${erste.id}`, { datum: erste.datum, stand: erste.stand }, h2), 400, /anderen Haus/);
  fehler(await admin('POST', `${M}/zaehler/${z}/ablesungen/pruefen`, { datum: '2025-06-01', stand: 1500 }, h2), 400, /anderen Haus/);
});

test('Recht „Nur Zählerstände erfassen“ (Hausmeister): erfassen ja, ändern/löschen/Zähler pflegen nein, nur letzter Stand', async () => {
  const admin = client();
  assert.equal((await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' })).status, 200);
  const M = '/api/m/miete';
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'HAUSMEISTER', name: 'Hausmeister', permissions: ['miete.ablesung:edit'] })).status, 200);
  const nutzer = await admin('POST', '/api/admin/users', { username: 'hausmeister', displayName: 'Hans Hausmeister', password: 'start-passwort', roles: ['HAUSMEISTER'] });
  assert.equal(nutzer.status, 200, JSON.stringify(nutzer.body));
  const hm = client();
  assert.equal((await hm('POST', '/api/auth/login', { username: 'hausmeister', password: 'start-passwort' })).status, 200);
  assert.equal((await hm('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);

  // Häuser (für den QR-Link) und Zähler mit nur dem letzten Stand
  assert.equal((await hm('GET', `${M}/haeuser`)).status, 200);
  const zs = (await hm('GET', `${M}/zaehler`)).body;
  const z = zs.find((x: any) => x.bezeichnung === 'Heizstrom');
  assert.equal(z.ablesungen.length, 1, 'nur der letzte Stand');
  const voll = (await admin('GET', `${M}/zaehler`)).body.find((x: any) => x.bezeichnung === 'Heizstrom');
  assert.ok(voll.ablesungen.length > 1);
  // erfassen (mit Live-Prüfung) geht – gegen alle Stände geprüft, nicht nur gegen den sichtbaren
  assert.equal((await hm('POST', `${M}/zaehler/${z.id}/ablesungen/pruefen`, { datum: '2025-07-01', stand: 1600 })).body.fehler, null);
  const r = await hm('POST', `${M}/zaehler/${z.id}/ablesungen`, { datum: '2025-07-01', stand: 1600 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // ändern, löschen, Zähler pflegen, Wohnungen und Verträge: nicht erlaubt
  assert.equal((await hm('PUT', `${M}/ablesungen/${r.body.id}`, { datum: '2025-07-01', stand: 1700 })).status, 403);
  assert.equal((await hm('DELETE', `${M}/ablesungen/${r.body.id}`, { reason: 'x' })).status, 403);
  assert.equal((await hm('POST', `${M}/zaehler`, { bezeichnung: 'X', art: 'strom' })).status, 403);
  assert.equal((await hm('GET', `${M}/einheiten`)).status, 403);
  assert.equal((await hm('GET', `${M}/versorgung`)).status, 403);
  // wer Zähler pflegen darf, bekam das Erfassen-Recht mit (Voraussetzung im Rechtekatalog)
  const katalog = JSON.stringify((await admin('GET', '/api/admin/permissions')).body);
  assert.match(katalog, /miete\.ablesung:edit/);
});
