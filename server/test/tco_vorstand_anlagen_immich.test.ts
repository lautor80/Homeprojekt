/**
 * Integrationstest: Bild direkt in der Folie hochladen (Anlage mit art = 'BILD') und Ablage in Immich.
 * Ohne Immich bleibt das Bild im Portal (nicht in Paperless); mit Immich legt der Ablagelauf es im Album ab, das Portal
 * behält nur die Kennung; Öffnen, Voransicht und PowerPoint holen das Original aus Immich; Störung mit Wiederholung;
 * Verbindungstest; nur Bilddateien.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { anlagenAblegen } = await import('../../modules/tco/server/vorstand/anlagen-ablage.js');
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');

// ---------------------------------------------------------------- Immich-Attrappe
const mock = { bilder: new Map<string, { datei: Buffer; name: string; sha1: string }>(), alben: new Map<string, { name: string; ids: string[] }>(), uploads: 0, stoerung: false };
/** vorhandene Fotos in Immich (nicht vom Portal hochgeladen): Handyfoto (HEIC), Video, Foto mit WebP-Vorschau */
const F_HEIC = '11111111-1111-4111-8111-111111111111', F_VIDEO = '22222222-2222-4222-8222-222222222222', F_WEBP = '33333333-3333-4333-8333-333333333333';
const ALBUM = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
/** kleinstes JPEG mit Maßen (SOF0, 4 × 3) – genügt für die Größenermittlung der Folie */
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x03, 0x00, 0x04, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBP')]);
const fotos = new Map<string, { name: string; type: string; vorschau: Buffer; mime: string }>([
  [F_HEIC, { name: 'IMG_0815.HEIC', type: 'IMAGE', vorschau: JPEG, mime: 'image/jpeg' }],
  [F_VIDEO, { name: 'Ballwechsel.mov', type: 'VIDEO', vorschau: JPEG, mime: 'image/jpeg' }],
  [F_WEBP, { name: 'Sommerfest.jpg', type: 'IMAGE', vorschau: WEBP, mime: 'image/webp' }],
]);
const suchen: unknown[] = [];
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks);
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const u = req.url ?? '';
    if (req.headers['x-api-key'] !== 'schluessel') return send(401, { message: 'Invalid API key' });
    if (mock.stoerung) return send(503, { message: 'Wartung' });
    let m: RegExpExecArray | null;
    if (u === '/api/users/me') return send(200, { name: 'Portal', email: 'portal@example.org' });
    if (u === '/api/albums' && req.method === 'GET') return send(200, [...mock.alben.entries()].map(([id, a]) => ({ id, albumName: a.name, assetCount: a.ids.length })));
    if (u === '/api/albums' && req.method === 'POST') {
      const id = `album-${mock.alben.size + 1}`;
      mock.alben.set(id, { name: JSON.parse(raw.toString('utf8')).albumName, ids: [] });
      return send(201, { id });
    }
    if ((m = /^\/api\/albums\/([^/]+)\/assets$/.exec(u)) && req.method === 'PUT') {
      const a = mock.alben.get(m[1]);
      if (!a) return send(404, {});
      const ids = JSON.parse(raw.toString('utf8')).ids as string[];
      a.ids.push(...ids.filter((x) => !a.ids.includes(x)));
      return send(200, ids.map((id) => ({ id, success: true })));
    }
    if (u === '/api/assets' && req.method === 'POST') {
      const grenze = Buffer.from(`--${/boundary=(.+)$/.exec(String(req.headers['content-type']))![1]}`);
      let datei = Buffer.alloc(0), name = '';
      const felder: Record<string, string> = {};
      let pos = raw.indexOf(grenze);
      while (pos >= 0) {
        const naechste = raw.indexOf(grenze, pos + grenze.length);
        if (naechste < 0) break;
        const teil = raw.subarray(pos + grenze.length + 2, naechste - 2);
        const kopfEnde = teil.indexOf('\r\n\r\n');
        const kopf = teil.subarray(0, kopfEnde).toString('utf8');
        const feld = /name="([^"]+)"/.exec(kopf)![1];
        if (feld === 'assetData') { datei = Buffer.from(teil.subarray(kopfEnde + 4)); name = /filename="([^"]*)"/.exec(kopf)?.[1] ?? ''; }
        else felder[feld] = teil.subarray(kopfEnde + 4).toString('utf8');
        pos = naechste;
      }
      for (const f of ['deviceAssetId', 'deviceId', 'fileCreatedAt', 'fileModifiedAt']) if (!felder[f]) return send(400, { message: `${f} fehlt` });
      const sha1 = String(req.headers['x-immich-checksum'] ?? '');
      const schon = [...mock.bilder.entries()].find(([, b]) => b.sha1 === sha1);
      if (schon) return send(200, { id: schon[0], status: 'duplicate' });
      const id = `bild-${mock.bilder.size + 1}`; mock.uploads++;
      mock.bilder.set(id, { datei, name, sha1 });
      return send(201, { id, status: 'created' });
    }
    if (u === '/api/search/metadata' && req.method === 'POST') {
      const q = JSON.parse(raw.toString('utf8')) as { albumIds?: string[]; type?: string };
      suchen.push(q);
      const items = [...fotos.entries()].filter(([, f]) => f.type === q.type).map(([id, f]) => ({ id, originalFileName: f.name, type: f.type, localDateTime: '2026-07-04T15:00:00.000Z' }));
      return send(200, { assets: { items: q.albumIds && q.albumIds[0] !== ALBUM ? [] : items, count: items.length, nextPage: null } });
    }
    if ((m = /^\/api\/assets\/([^/]+)\/thumbnail\?size=(thumbnail|preview)$/.exec(u))) {
      const f = fotos.get(m[1]);
      if (!f) return send(404, {});
      res.writeHead(200, { 'content-type': f.mime });
      return res.end(f.vorschau);
    }
    if ((m = /^\/api\/assets\/([^/]+)$/.exec(u)) && req.method === 'GET') {
      const f = fotos.get(m[1]);
      if (!f) return send(400, { message: 'Not found or no asset.read access' });
      return send(200, { id: m[1], originalFileName: f.name, type: f.type });
    }
    if ((m = /^\/api\/assets\/([^/]+)\/original$/.exec(u))) {
      const b = mock.bilder.get(m[1]);
      if (!b) return send(404, {});
      res.writeHead(200, { 'content-type': 'image/png' });
      return res.end(b.datei);
    }
    send(404, { u });
  });
});

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function admin(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  const ct = String(res.headers['content-type'] ?? '');
  return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, raw: res.rawPayload, headers: res.headers };
}
const V = '/api/m/tco/vorstand';
/** kleinstes gültiges PNG (1 × 1), mit Anhang, damit zwei Bilder verschiedene Prüfsummen haben */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const bild = (name: string, zusatz = '') => ({ name, data: Buffer.concat([PNG, Buffer.from(zusatz)]).toString('base64') });
let sitzung = 0, top = 0, port = 0;
const zeile = async (id: number) => (await sql`select inhalt is not null as im_portal, immich_id, paperless_id, art, ablage_fehler, ablage_versuch from tco.vs_anlagen where id = ${id}`)[0];

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  port = (server.address() as { port: number }).port;
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  let r = await admin('POST', `${V}/sitzungen`, { titel: 'Vorstandssitzung Juni', art: 'VORSTAND', datum: '2026-06-12', ort: 'Clubhaus', vorlage: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  sitzung = r.body.id;
  r = await admin('POST', `${V}/sitzungen/${sitzung}/tops`, { titel: 'Neue Bank am Platz 2' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  top = r.body.id;
});
after(async () => { await app?.close(); await sql.end(); server.close(); });

let erstes = 0;
test('Bild in der Folie hochladen: Kennung zurück, nur Bilddateien; ohne Immich bleibt es im Portal', async () => {
  let r = await admin('POST', `${V}/sitzungen/${sitzung}/anlagen`, { top_id: top, bild: true, dateien: [{ name: 'Angebot.pdf', data: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64') }] });
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.match(r.body.message, /kein Bild/);
  r = await admin('POST', `${V}/sitzungen/${sitzung}/anlagen`, { top_id: top, bild: true, dateien: [bild('Bank.png')] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ids.length, 1);
  erstes = r.body.ids[0];
  const lauf = await anlagenAblegen({ alle: true });
  assert.equal(lauf.immich, 0);
  const z = await zeile(erstes);
  assert.deepEqual([z.art, z.im_portal, z.immich_id, z.paperless_id], ['BILD', true, null, null]);
  const d = await admin('GET', `${V}/sitzungen/${sitzung}/anlagen/${erstes}`);
  assert.equal(d.status, 200);
  assert.ok(d.raw.equals(PNG));
});

test('Verbindungstest: falscher Schlüssel wird genannt, richtiger legt das Album an', async () => {
  let r = await admin('POST', '/api/verbindungen/tco.immich/pruefen', { url: `http://127.0.0.1:${port}`, auth_art: 'header', header_name: 'x-api-key', geheimnis: 'falsch' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ok, false);
  assert.match(r.body.text, /API-Schlüssel/);
  r = await admin('PUT', '/api/verbindungen/tco.immich', { url: `http://127.0.0.1:${port}/`, auth_art: 'header', header_name: 'x-api-key', geheimnis: 'schluessel', einstellungen: { album: 'Vorstand' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', '/api/verbindungen/tco.immich/pruefen', {});
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.match(r.body.text, /Verbunden als Portal; Album „Vorstand“/);
  assert.deepEqual([...mock.alben.values()].map((a) => a.name), ['Vorstand']);
});

test('mit Immich: vorhandenes Bild zieht um, Inhalt geleert, im Album; Öffnen, Voransicht und PowerPoint aus Immich', async () => {
  verbindungenCacheLeeren();
  const lauf = await anlagenAblegen({ alle: true });
  assert.equal(lauf.immich, 1);
  assert.match(lauf.text, /1 Bild in Immich abgelegt/);
  const z = await zeile(erstes);
  assert.deepEqual([z.im_portal, z.immich_id, z.paperless_id, z.ablage_fehler], [false, 'bild-1', null, null]);
  assert.deepEqual([...mock.alben.values()][0].ids, ['bild-1']);
  assert.equal(mock.bilder.get('bild-1')!.name, 'Bank.png');
  const liste = (await admin('GET', `${V}/sitzungen/${sitzung}`)).body.anlagen as { id: number; immich_id: string | null; art: string | null }[];
  assert.deepEqual(liste.map((a) => [a.id, a.immich_id, a.art]), [[erstes, 'bild-1', 'BILD']]);
  const d = await admin('GET', `${V}/sitzungen/${sitzung}/anlagen/${erstes}`);
  assert.equal(d.status, 200);
  assert.ok(d.raw.equals(PNG));
  // Folie mit dem Bild: Voransicht ohne Hinweis, PowerPoint enthält das Bild
  const folie = { layout: 'L10', titel: 'Neue Bank', bereiche: [{ z: 'A', typ: 'BILD', anlage_id: erstes }, { z: 'B', typ: 'TEXT', text: 'Angebot 480 €' }] };
  const v = await admin('POST', `${V}/folien/voransicht`, { top_id: top, folie });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.deepEqual(v.body.hinweise, []);
  const p = await admin('POST', `${V}/folien/pptx`, { top_id: top, folie });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  assert.deepEqual(p.body.hinweise, []);
});

test('Immich gestört: Fehler an der Anlage und im Arbeitsvorrat, Bild bleibt im Portal; späterer Lauf holt es nach; gleiches Bild nur einmal', async () => {
  mock.stoerung = true;
  let r = await admin('POST', `${V}/sitzungen/${sitzung}/anlagen`, { top_id: top, bild: true, dateien: [bild('Platz.png', 'zwei')] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.ids[0] as number;
  let lauf = await anlagenAblegen({ alle: true });
  assert.equal(lauf.immich, 0);
  let z = await zeile(id);
  assert.equal(z.im_portal, true);
  assert.match(z.ablage_fehler as string, /HTTP 503/);
  const [h] = await sql`select titel from core.hinweise where quelle = 'SCHNITTSTELLE' and objekt = 'tco.immich' and erledigt_am is null`;
  assert.ok(h, 'Störung fehlt im Arbeitsvorrat');
  mock.stoerung = false;
  lauf = await anlagenAblegen({ alle: true });
  assert.equal(lauf.immich, 1);
  z = await zeile(id);
  assert.deepEqual([z.im_portal, z.immich_id, z.ablage_fehler], [false, 'bild-2', null]);
  assert.equal((await sql`select 1 from core.hinweise where quelle = 'SCHNITTSTELLE' and objekt = 'tco.immich' and erledigt_am is null`).length, 0);
  // dasselbe Bild noch einmal: Immich meldet das Duplikat, es entsteht kein zweites Bild
  r = await admin('POST', `${V}/sitzungen/${sitzung}/anlagen`, { top_id: top, bild: true, dateien: [bild('Platz Kopie.png', 'zwei')] });
  await anlagenAblegen({ alle: true });
  assert.equal((await zeile(r.body.ids[0])).immich_id, 'bild-2');
  assert.equal(mock.uploads, 2);
});

test('gewöhnliche Anlage (ohne „bild“) geht nicht nach Immich', async () => {
  const r = await admin('POST', `${V}/sitzungen/${sitzung}/anlagen`, { top_id: top, dateien: [bild('Scan.png', 'drei')] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await anlagenAblegen({ alle: true });
  const z = await zeile(r.body.ids[0]);
  assert.deepEqual([z.art, z.immich_id, z.im_portal], [null, null, true]);
  assert.equal(mock.uploads, 2);
});

test('Foto aus Immich wählen: Alben, Fotos ohne Videos, Miniatur – nur mit Recht', async () => {
  mock.alben.set(ALBUM, { name: 'Sommerfest 2026', ids: [F_HEIC, F_VIDEO, F_WEBP] });
  let r = await admin('GET', '/api/m/tco/immich/alben');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.eingerichtet, true);
  assert.equal(r.body.album, 'Vorstand');
  assert.deepEqual(r.body.alben.map((a: { name: string; anzahl: number }) => [a.name, a.anzahl]), [['Sommerfest 2026', 3], ['Vorstand', 2]]);
  r = await admin('GET', `/api/m/tco/immich/bilder?album=${ALBUM}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.bilder.map((b: { id: string; dateiname: string }) => b.dateiname), ['IMG_0815.HEIC', 'Sommerfest.jpg']);
  assert.deepEqual(suchen.at(-1), { type: 'IMAGE', size: 200, albumIds: [ALBUM] });
  r = await admin('GET', '/api/m/tco/immich/bilder');
  assert.equal(r.body.bilder.length, 2);
  assert.equal((suchen.at(-1) as { albumIds?: string[] }).albumIds, undefined);
  assert.equal((await admin('GET', '/api/m/tco/immich/bilder?album=kein-album')).status, 400);
  const m = await admin('GET', `/api/m/tco/immich/bilder/${F_HEIC}/miniatur`);
  assert.equal(m.status, 200);
  assert.equal(m.headers['content-type'], 'image/jpeg');
  assert.ok(m.raw.equals(JPEG));
  // ohne Anmeldung nichts
  const ohne = await app.inject({ method: 'GET', url: '/api/m/tco/immich/alben' });
  assert.equal(ohne.statusCode, 401);
});

test('Foto aus Immich in die Folie: nur Verknüpfung, verkleinerte Fassung für Öffnen und PowerPoint, kein erneutes Hochladen', async () => {
  const uploads = mock.uploads;
  let r = await admin('POST', `${V}/sitzungen/${sitzung}/anlagen/immich`, { top_id: top, foto: F_HEIC });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /IMG_0815\.jpg/);
  const id = r.body.ids[0] as number;
  const [z] = await sql`select dateiname, mime, art, immich_id, inhalt is not null as im_portal, groesse from tco.vs_anlagen where id = ${id}`;
  assert.deepEqual([z.dateiname, z.mime, z.art, z.immich_id, z.im_portal, Number(z.groesse)], ['IMG_0815.jpg', 'image/jpeg', 'BILD', `vorschau:${F_HEIC}`, false, JPEG.length]);
  // der Ablagelauf fasst die Verknüpfung nicht an
  const lauf = await anlagenAblegen({ alle: true });
  assert.equal(lauf.immich, 0);
  assert.equal(mock.uploads, uploads);
  const d = await admin('GET', `${V}/sitzungen/${sitzung}/anlagen/${id}`);
  assert.equal(d.status, 200);
  assert.ok(d.raw.equals(JPEG), 'Öffnen liefert die verkleinerte Fassung, nicht das Original');
  const folie = { layout: 'L10', titel: 'Sommerfest', bereiche: [{ z: 'A', typ: 'BILD', anlage_id: id }, { z: 'B', typ: 'TEXT', text: 'Danke an alle Helfer' }] };
  const p = await admin('POST', `${V}/folien/pptx`, { top_id: top, folie });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  assert.deepEqual(p.body.hinweise, []);
  // Katalog der Pflegemaske meldet: Immich ist eingerichtet
  assert.equal((await admin('GET', `${V}/folien/katalog`)).body.immich, true);
  // Video, WebP-Vorschau, unbekanntes Foto, keine Kennung
  r = await admin('POST', `${V}/sitzungen/${sitzung}/anlagen/immich`, { top_id: top, foto: F_VIDEO });
  assert.equal(r.status, 400); assert.match(r.body.message, /kein Foto/);
  r = await admin('POST', `${V}/sitzungen/${sitzung}/anlagen/immich`, { top_id: top, foto: F_WEBP });
  assert.equal(r.status, 400); assert.match(r.body.message, /Vorschauformat auf JPEG/);
  r = await admin('POST', `${V}/sitzungen/${sitzung}/anlagen/immich`, { top_id: top, foto: '44444444-4444-4444-8444-444444444444' });
  assert.equal(r.status, 502); assert.match(r.body.message, /findet der Immich-Zugang/);
  r = await admin('POST', `${V}/sitzungen/${sitzung}/anlagen/immich`, { top_id: top, foto: 'bild-1' });
  assert.equal(r.status, 400);
});
