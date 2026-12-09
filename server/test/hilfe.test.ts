/**
 * Hilfe und Neuigkeiten (08.12.2026): Erklärvideos hochladen und stückweise abspielen, Neuigkeiten pflegen, „gelesen“ je Benutzer.
 * Ansehen darf jeder Angemeldete, pflegen nur mit core.hilfe:edit.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'beispiel';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown, headers: Record<string, string> = {}) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1', ...headers } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, headers: res.headers, raw: res.rawPayload, body: res.headers['content-type']?.toString().includes('json') ? JSON.parse(res.body || '{}') : {} };
  };
}
const admin = client();
const mitglied = client();
const VIDEO = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade;
                    drop schema if exists miete cascade; drop schema if exists wca cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  assert.equal((await admin('POST', '/api/admin/users', { username: 'mia', displayName: 'Mia Matchball', password: 'start-passwort', roles: [] })).status, 200);
  assert.equal((await mitglied('POST', '/api/auth/login', { username: 'mia', password: 'start-passwort' })).status, 200);
  assert.equal((await mitglied('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
});
after(async () => { await app?.close(); await sql.end(); });

test('Video: anlegen, hochladen, stückweise abspielen – pflegen nur mit Recht', async () => {
  const neu = await admin('POST', '/api/hilfe/videos', { titel: 'Platz buchen', pfade: ['/tco/platz'] });
  assert.equal(neu.status, 200, JSON.stringify(neu.body));
  const id = neu.body.id as number;
  const hoch = await admin('PUT', `/api/hilfe/videos/${id}/datei`, VIDEO, { 'content-type': 'video/mp4', 'x-dateiname': encodeURIComponent('Platz buchen.mp4') });
  assert.equal(hoch.status, 200, JSON.stringify(hoch.body));
  assert.equal((await admin('PUT', `/api/hilfe/videos/${id}/datei`, Buffer.from('x'), { 'content-type': 'image/png' })).status, 415, 'nur Videos');

  // ein Mitglied sieht die Angaben (ohne Datei im JSON) und spielt ab
  const liste = await mitglied('GET', '/api/hilfe');
  assert.equal(liste.status, 200);
  const v = liste.body.videos.find((x: { id: number }) => x.id === id);
  assert.deepEqual([v.titel, v.pfade, v.groesse, v.datei, v.dateiname, 'inhalt' in v], ['Platz buchen', ['/tco/platz'], 1000, true, 'Platz buchen.mp4', false]);

  const ganz = await mitglied('GET', `/api/hilfe/videos/${id}/datei`);
  assert.equal(ganz.status, 200);
  assert.equal(ganz.headers['accept-ranges'], 'bytes');
  assert.ok(ganz.raw.equals(VIDEO));
  const teil = await mitglied('GET', `/api/hilfe/videos/${id}/datei`, undefined, { range: 'bytes=100-199' });
  assert.equal(teil.status, 206);
  assert.equal(teil.headers['content-range'], 'bytes 100-199/1000');
  assert.ok(teil.raw.equals(VIDEO.subarray(100, 200)));
  assert.equal((await mitglied('GET', `/api/hilfe/videos/${id}/datei`, undefined, { range: 'bytes=5000-' })).status, 416);

  // Mitglied ohne Recht darf nichts ändern
  assert.equal((await mitglied('POST', '/api/hilfe/videos', { titel: 'x' })).status, 403);
  assert.equal((await mitglied('PUT', `/api/hilfe/videos/${id}/datei`, VIDEO, { 'content-type': 'video/mp4' })).status, 403);
  assert.equal((await mitglied('DELETE', `/api/hilfe/videos/${id}`)).status, 403);

  // Beleg für die Angaben, nicht für die Datei
  const felder = await sql`select i.field from core.change_item i join core.change_header h on h.id = i.header_id where h.table_name = 'core.hilfe_videos'`;
  assert.ok(felder.some((f) => f.field === 'titel'));
  assert.ok(!felder.some((f) => f.field === 'inhalt'));

  assert.equal((await admin('DELETE', `/api/hilfe/videos/${id}`)).status, 200);
  assert.equal((await mitglied('GET', `/api/hilfe/videos/${id}/datei`)).status, 404);
});

test('Anleitung als PDF: zu einem Eintrag hochladen, öffnen, entfernen – auch ohne Video', async () => {
  const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(500, 32), Buffer.from('%%EOF')]);
  const neu = await admin('POST', '/api/hilfe/videos', { titel: 'Schulung Meine Zeiten', pfade: ['/tco/meine-zeiten'] });
  const id = neu.body.id as number;
  assert.equal((await admin('PUT', `/api/hilfe/videos/${id}/anleitung`, Buffer.from('kein pdf'), { 'content-type': 'application/pdf' })).status, 400, 'nur echte PDFs');
  assert.equal((await mitglied('PUT', `/api/hilfe/videos/${id}/anleitung`, PDF, { 'content-type': 'application/pdf' })).status, 403, 'pflegen nur mit Recht');
  const hoch = await admin('PUT', `/api/hilfe/videos/${id}/anleitung`, PDF, { 'content-type': 'application/pdf', 'x-dateiname': encodeURIComponent('Schulung Meine Zeiten.pdf') });
  assert.equal(hoch.status, 200, JSON.stringify(hoch.body));

  const v = (await mitglied('GET', '/api/hilfe')).body.videos.find((x: { id: number }) => x.id === id);
  assert.deepEqual([v.datei, v.pdf, v.anleitung_name, v.anleitung_groesse, 'anleitung' in v], [false, true, 'Schulung Meine Zeiten.pdf', PDF.length, false]);
  const pdf = await mitglied('GET', `/api/hilfe/videos/${id}/anleitung`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers['content-type'], 'application/pdf');
  assert.match(String(pdf.headers['content-disposition']), /^inline; filename="Schulung Meine Zeiten\.pdf"/);
  assert.ok(pdf.raw.equals(PDF));

  assert.equal((await admin('DELETE', `/api/hilfe/videos/${id}/anleitung`)).status, 200);
  assert.equal((await mitglied('GET', `/api/hilfe/videos/${id}/anleitung`)).status, 404);
  const danach = (await mitglied('GET', '/api/hilfe')).body.videos.find((x: { id: number }) => x.id === id);
  assert.deepEqual([danach.pdf, danach.anleitung_groesse], [false, 0]);
});

test('Vereinsdokument: eigener Bereich (art), anlegen, umstellen, Massenupload mit ?art=dokument', async () => {
  const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 32), Buffer.from('%%EOF')]);
  const neu = await admin('POST', '/api/hilfe/videos', { titel: 'Satzung', art: 'dokument' });
  assert.equal(neu.status, 200, JSON.stringify(neu.body));
  const id = neu.body.id as number;
  assert.equal((await admin('PUT', `/api/hilfe/videos/${id}/anleitung`, PDF, { 'content-type': 'application/pdf', 'x-dateiname': 'Satzung.pdf' })).status, 200);
  const liste = (await mitglied('GET', '/api/hilfe')).body.videos as { id: number; art: string; pdf: boolean }[];
  assert.deepEqual(liste.filter((x) => x.id === id).map((x) => [x.art, x.pdf]), [['dokument', true]]);
  assert.equal((await admin('POST', '/api/hilfe/videos', { titel: 'X', art: 'quatsch' })).status, 400, 'nur hilfe oder dokument');
  // ohne Angabe bleibt es Hilfe; Umstellen per PUT
  const h = await admin('POST', '/api/hilfe/videos', { titel: 'Ordnung' });
  assert.equal((await admin('GET', '/api/hilfe')).body.videos.find((x: { id: number }) => x.id === h.body.id).art, 'hilfe');
  assert.equal((await admin('PUT', `/api/hilfe/videos/${h.body.id}`, { titel: 'Platzordnung', art: 'dokument' })).status, 200);
  assert.equal((await admin('GET', '/api/hilfe')).body.videos.find((x: { id: number }) => x.id === h.body.id).art, 'dokument');
  // Massenupload als Vereinsdokument
  const m = await admin('POST', '/api/hilfe/dateien?art=dokument', PDF, { 'content-type': 'application/pdf', 'x-dateiname': 'Beitragsordnung_2027.pdf' });
  assert.equal(m.status, 200, JSON.stringify(m.body));
  assert.equal((await admin('GET', '/api/hilfe')).body.videos.find((x: { id: number }) => x.id === m.body.id).art, 'dokument');
});

test('Neuigkeit mit PDF: anhängen, öffnen, entfernen – pflegen nur mit Recht', async () => {
  const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(300, 32), Buffer.from('%%EOF')]);
  const neu = await admin('POST', '/api/hilfe/neuigkeiten', { titel: 'Infoblatt Wintertraining', datum: '2026-12-09' });
  const id = neu.body.id as number;
  assert.equal((await admin('PUT', `/api/hilfe/neuigkeiten/${id}/pdf`, Buffer.from('kein pdf'), { 'content-type': 'application/pdf' })).status, 400, 'nur echte PDFs');
  assert.equal((await mitglied('PUT', `/api/hilfe/neuigkeiten/${id}/pdf`, PDF, { 'content-type': 'application/pdf' })).status, 403, 'pflegen nur mit Recht');
  const hoch = await admin('PUT', `/api/hilfe/neuigkeiten/${id}/pdf`, PDF, { 'content-type': 'application/pdf', 'x-dateiname': encodeURIComponent('Wintertraining.pdf') });
  assert.equal(hoch.status, 200, JSON.stringify(hoch.body));

  const n = (await mitglied('GET', '/api/hilfe')).body.neuigkeiten.find((x: { id: number }) => x.id === id);
  assert.deepEqual([n.pdf, n.pdf_name, n.pdf_groesse], [true, 'Wintertraining.pdf', PDF.length]);
  const pdf = await mitglied('GET', `/api/hilfe/neuigkeiten/${id}/pdf`);
  assert.equal(pdf.status, 200);
  assert.match(String(pdf.headers['content-disposition']), /^inline; filename="Wintertraining\.pdf"/);
  assert.ok(pdf.raw.equals(PDF));

  assert.equal((await admin('DELETE', `/api/hilfe/neuigkeiten/${id}/pdf`)).status, 200);
  assert.equal((await mitglied('GET', `/api/hilfe/neuigkeiten/${id}/pdf`)).status, 404);
  assert.equal((await admin('DELETE', `/api/hilfe/neuigkeiten/${id}`)).status, 200);
});

test('Neuigkeiten: eigene anlegen, automatische beschreiben oder ausblenden, gelesen je Benutzer', async () => {
  const neu = await admin('POST', '/api/hilfe/neuigkeiten', { titel: 'Gutscheine per GiroCode', text: 'Jetzt im Mein Bereich.', pfad: '/tco/meine-gutscheine', datum: '2026-12-08' });
  assert.equal(neu.status, 200, JSON.stringify(neu.body));
  assert.equal((await admin('PUT', '/api/hilfe/neuigkeiten-app', { pfad: '/tco/kassenpruefung', ausgeblendet: true })).status, 200);
  assert.equal((await admin('PUT', '/api/hilfe/neuigkeiten-app', { pfad: '/tco/gutscheine', text: 'Gutscheine verkaufen.' })).status, 200);
  assert.equal((await mitglied('POST', '/api/hilfe/neuigkeiten', { titel: 'x', datum: '2026-12-08' })).status, 403);

  let r = await mitglied('GET', '/api/hilfe');
  const n = r.body.neuigkeiten as { schluessel: string | null; titel: string; text: string; ausgeblendet: boolean }[];
  assert.deepEqual(n.map((x) => [x.schluessel, x.ausgeblendet]).sort(), [[null, false], ['app:/tco/gutscheine', false], ['app:/tco/kassenpruefung', true]]);

  // leerer Text und sichtbar: wieder ganz automatisch (Eintrag entfällt)
  assert.equal((await admin('PUT', '/api/hilfe/neuigkeiten-app', { pfad: '/tco/gutscheine', text: '' })).status, 200);
  r = await mitglied('GET', '/api/hilfe');
  assert.ok(!r.body.neuigkeiten.some((x: { schluessel: string }) => x.schluessel === 'app:/tco/gutscheine'));

  // gelesen: nur für mich, doppelt schadet nicht
  assert.equal((await mitglied('POST', '/api/hilfe/neuigkeiten/gelesen', { schluessel: [`eigen:${neu.body.id}`, 'app:/tco/gutscheine'] })).status, 200);
  assert.equal((await mitglied('POST', '/api/hilfe/neuigkeiten/gelesen', { schluessel: ['app:/tco/gutscheine'] })).status, 200);
  assert.deepEqual((await mitglied('GET', '/api/hilfe')).body.gelesen.sort(), ['app:/tco/gutscheine', `eigen:${neu.body.id}`]);
  assert.deepEqual((await admin('GET', '/api/hilfe')).body.gelesen, []);

  assert.equal((await admin('DELETE', `/api/hilfe/neuigkeiten/${neu.body.id}`)).status, 200);
});

test('Massenupload: neu, Video und PDF gleichen Namens zusammen, gleicher Name = neue Version, alte Doppel weg', async () => {
  const hoch = (name: string, inhalt: Buffer, typ: string, h = admin, query = '') =>
    h('POST', `/api/hilfe/dateien${query}`, inhalt, { 'content-type': typ, 'x-dateiname': encodeURIComponent(name) });
  const PDF = Buffer.from('%PDF-1.4 Anleitung');
  // altes Doppel aus Einzel-Uploads: zwei Einträge mit derselben Datei
  const alt = (await admin('POST', '/api/hilfe/videos', { titel: 'alt' })).body.id as number;
  await admin('PUT', `/api/hilfe/videos/${alt}/datei`, VIDEO, { 'content-type': 'video/mp4', 'x-dateiname': 'TCO_Schulung_Massen.mp4' });

  let r = await hoch('TCO_Schulung_Massen.mp4', VIDEO, 'video/mp4', admin, '?pfade=/tco/platz');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.aktion, 'ersetzt');
  const id = r.body.id as number;
  assert.equal(id, alt);

  // neues Video → neuer Eintrag mit Titel aus dem Dateinamen und den Apps aus ?pfade
  r = await hoch('TCO_Erklaervideo_Platz_buchen.mp4', VIDEO, 'application/octet-stream', admin, '?pfade=/tco/platz');
  assert.equal(r.body.aktion, 'neu', JSON.stringify(r.body));
  const neu = r.body.id as number;
  // PDF gleichen Namens kommt zum Video
  r = await hoch('TCO_Erklaervideo_Platz_buchen.pdf', PDF, 'application/pdf');
  assert.deepEqual([r.body.aktion, r.body.id], ['ergaenzt', neu]);
  // gleiches PDF noch mal = neue Version
  r = await hoch('tco_erklaervideo_platz_buchen.PDF', Buffer.from('%PDF-1.7 neu'), 'application/pdf');
  assert.deepEqual([r.body.aktion, r.body.id], ['ersetzt', neu]);

  let liste = (await admin('GET', '/api/hilfe')).body.videos as { id: number; titel: string; pfade: string[]; datei: boolean; pdf: boolean; anleitung_groesse: number }[];
  const e = liste.find((v) => v.id === neu)!;
  assert.deepEqual([e.titel, e.pfade, e.datei, e.pdf, e.anleitung_groesse], ['Erklärvideo Platz buchen', ['/tco/platz'], true, true, 12]);

  // Doppel: zweiter Eintrag mit derselben Datei (wie früher per Einzel-Upload) – der Massenupload räumt auf
  const doppel = (await admin('POST', '/api/hilfe/videos', { titel: 'doppel' })).body.id as number;
  await admin('PUT', `/api/hilfe/videos/${doppel}/datei`, VIDEO, { 'content-type': 'video/mp4', 'x-dateiname': 'TCO_Schulung_Massen.mp4' });
  r = await hoch('TCO_Schulung_Massen.mp4', VIDEO, 'video/mp4');
  assert.deepEqual([r.body.aktion, r.body.id, r.body.doppelte], ['ersetzt', doppel, 1]);
  liste = (await admin('GET', '/api/hilfe')).body.videos;
  assert.ok(!liste.some((v) => v.id === alt), 'leerer Doppel-Eintrag gelöscht');

  // falscher Typ, kein PDF, keine Berechtigung
  assert.equal((await hoch('bild.png', Buffer.from('x'), 'image/png')).status, 415);
  assert.equal((await hoch('falsch.pdf', Buffer.from('kein pdf'), 'application/pdf')).status, 400);
  assert.equal((await hoch('x.mp4', VIDEO, 'video/mp4', mitglied)).status, 403);
  for (const v of liste) await admin('DELETE', `/api/hilfe/videos/${v.id}`);
});

test('API-Schlüssel der Basis: nur Hilfe-Upload, nur mit api-Recht', async () => {
  assert.equal((await admin('POST', '/api/admin/api-keys', { module: 'core', name: 'zuviel', permissions: ['core.users:edit'] })).status, 400);
  const k = await admin('POST', '/api/admin/api-keys', { module: 'core', name: 'Claude Rechner', permissions: ['core.hilfe:edit'] });
  assert.equal(k.status, 200, JSON.stringify(k.body));
  const key = k.body.key as string;
  assert.match(key, /^pk_core_/);
  const mitKey = (method: string, path: string, payload?: unknown, h: Record<string, string> = {}) =>
    app.inject({ method: method as 'GET', url: path, payload: payload as Buffer, headers: { authorization: `Bearer ${key}`, ...h } });
  const r = await mitKey('POST', '/api/hilfe/dateien', VIDEO, { 'content-type': 'video/mp4', 'x-dateiname': 'Per_Skript.mp4' });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(JSON.parse(r.body).aktion, 'neu');
  assert.equal((await mitKey('GET', '/api/admin/users')).statusCode, 403, 'nur /api/hilfe/');
  assert.equal((await mitKey('GET', '/api/key')).statusCode, 200);
  const [b] = await sql`select username from core.change_header where object_type = 'HILFE_VIDEO' and reason = 'Massenupload Per_Skript.mp4'`;
  assert.equal(b.username, 'api:Claude Rechner');
  await admin('DELETE', `/api/hilfe/videos/${JSON.parse(r.body).id}`);
});
