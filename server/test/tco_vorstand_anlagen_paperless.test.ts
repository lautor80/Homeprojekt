/**
 * Integrationstest Dateiablage Stufe 1 (Issue 639): Anlagen der Vorstands-App (Sitzung, TOP, Thema) liegen in Paperless,
 * das Portal speichert nur die Verknüpfung. Ohne Paperless bleibt alles im Portal; Ablage mit Kontext „vorstand.anlage“
 * (Dokumenttyp „Anhänge“, Speicherpfad „Vorstandsprotokolle“), Inhalt erst nach bestätigter Dokumentnummer leer; Öffnen
 * holt das Original aus Paperless; Dateitypen, die Paperless nicht annimmt, bleiben; Fehlschlag mit Wiederholung;
 * dieselbe Datei nur einmal (Prüfsumme); Einplanen und Parken übernehmen nur die Verknüpfung; Löschen löst nur die Verknüpfung.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { anlagenAblegen, paperlessNimmt, typAbgelehnt, wartezeitMinuten } = await import('../../modules/tco/server/vorstand/anlagen-ablage.js');
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');

// ---------------------------------------------------------------- Paperless-Attrappe
interface Dok { datei: Buffer; md5: string; upload: Record<string, string[]> }
const mock = { docs: new Map<number, Dok>(), next: 900, uploads: 0, deletes: 0, stoerung: false, typFalsch: false };
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks);
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const u = decodeURIComponent(req.url ?? '');
    if (req.headers.authorization !== 'Token geheim') return send(401, {});
    if (req.method === 'DELETE') { mock.deletes++; return send(204, {}); }
    let m: RegExpExecArray | null;
    if ((m = /^\/api\/documents\/\?.*checksum__iexact=([0-9a-f]+)/.exec(u))) {
      const treffer = [...mock.docs.entries()].filter(([, d]) => d.md5 === m![1]).map(([id]) => ({ id }));
      return send(200, { results: treffer, next: null });
    }
    if (u.startsWith('/api/documents/?')) return send(200, { results: [], next: null });
    if (u === '/api/documents/post_document/') {
      if (mock.stoerung) return send(503, { detail: 'Wartung' });
      if (mock.typFalsch) return send(400, { document: ['File type text/html not supported'] });
      // Multipart zerlegen: Formularfelder und die Datei
      const grenze = Buffer.from(`--${/boundary=(.+)$/.exec(String(req.headers['content-type']))![1]}`);
      const felder: Record<string, string[]> = {};
      let datei = Buffer.alloc(0);
      let pos = raw.indexOf(grenze);
      while (pos >= 0) {
        const naechste = raw.indexOf(grenze, pos + grenze.length);
        if (naechste < 0) break;
        const teil = raw.subarray(pos + grenze.length + 2, naechste - 2);
        const kopfEnde = teil.indexOf('\r\n\r\n');
        const kopf = teil.subarray(0, kopfEnde).toString('utf8');
        const inhalt = teil.subarray(kopfEnde + 4);
        const name = /name="([^"]+)"/.exec(kopf)![1];
        if (name === 'document') datei = Buffer.from(inhalt); else (felder[name] ??= []).push(inhalt.toString('utf8'));
        pos = naechste;
      }
      const id = mock.next++; mock.uploads++;
      mock.docs.set(id, { datei, md5: crypto.createHash('md5').update(datei).digest('hex'), upload: felder });
      return send(200, `task-${id}`);
    }
    if ((m = /^\/api\/tasks\/\?task_id=task-(\d+)/.exec(u))) return send(200, [{ status: 'SUCCESS', related_document: m[1] }]);
    if ((m = /^\/api\/documents\/(\d+)\/metadata\/$/.exec(u))) {
      const d = mock.docs.get(Number(m[1]));
      return d ? send(200, { original_checksum: d.md5 }) : send(404, {});
    }
    if ((m = /^\/api\/documents\/(\d+)\/download\/\?original=true$/.exec(u))) {
      const d = mock.docs.get(Number(m[1]));
      if (!d) return send(404, {});
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="x"' });
      return res.end(d.datei);
    }
    if (/^\/api\/(correspondents|document_types|storage_paths|custom_fields|tags)\//.test(u) && req.method === 'GET') {
      const art = u.split('/')[2];
      const lists: Record<string, unknown[]> = {
        correspondents: [{ id: 5, name: 'TC Test' }], document_types: [{ id: 7, name: 'Anhänge' }], storage_paths: [{ id: 9, name: 'Vorstandsprotokolle' }],
        custom_fields: [{ id: 4, name: 'DOKID', data_type: 'string' }], tags: [],
      };
      return send(200, { results: lists[art], next: null });
    }
    if (/^\/api\/(correspondents|document_types|storage_paths|tags)\/$/.test(u) && req.method === 'POST') return send(201, { id: 50 + mock.next++, name: JSON.parse(raw.toString('utf8')).name });
    if (/^\/api\/documents\/(\d+)\/notes\/$/.test(u)) return send(200, []);
    if ((m = /^\/api\/documents\/(\d+)\/$/.exec(u))) {
      const d = mock.docs.get(Number(m[1]));
      if (!d) return send(404, {});
      return send(200, { id: Number(m[1]), title: '', custom_fields: [], versions: [] });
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
const datei = (name: string, inhalt: string) => ({ name, data: Buffer.from(inhalt).toString('base64') });
const pdf = (text: string) => `%PDF-1.4\n% ${text}\n%%EOF\n`;
let sitzung = 0, top = 0, port = 0;

const anlagen = async () => (await admin('GET', `${V}/sitzungen/${sitzung}`)).body.anlagen as { id: number; dateiname: string; top_id: number | null; paperless_id: number | null; ablage_fehler: string | null }[];
const zeile = async (id: number) => (await sql`select inhalt is not null as im_portal, paperless_id, ablage_fehler, ablage_versuch from tco.vs_anlagen where id = ${id}`)[0];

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
  r = await admin('POST', `${V}/sitzungen/${sitzung}/tops`, { titel: 'Flutlicht Platz 3', text: 'Angebot liegt vor.' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  top = r.body.id;
});
after(async () => { await app?.close(); await sql.end(); server.close(); });

test('Regeln: Dateitypen und Wartezeit', () => {
  for (const m of ['application/pdf', 'image/jpeg', 'image/png', 'text/plain', 'text/csv', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword'])
    assert.ok(paperlessNimmt(m), m);
  for (const m of ['application/zip', 'application/octet-stream', 'video/mp4', 'audio/mpeg', 'text/markdown', 'text/html']) assert.ok(!paperlessNimmt(m), m);
  assert.ok(typAbgelehnt('Paperless-Fehler HTTP 400: {"document":["File type text/html not supported"]}'));
  assert.ok(!typAbgelehnt('Paperless-Fehler HTTP 502: Bad Gateway'));
  assert.deepEqual([1, 2, 3, 4, 9, 20].map(wartezeitMinuten), [5, 10, 20, 40, 1280, 1440]);
});

test('ohne Paperless bleibt die Anlage im Portal und lässt sich öffnen', async () => {
  const r = await admin('POST', `${V}/sitzungen/${sitzung}/anlagen`, { top_id: top, dateien: [datei('Angebot.pdf', pdf('Angebot'))] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const lauf = await anlagenAblegen({ alle: true });
  assert.match(lauf.text, /nicht eingerichtet/);
  const [a] = await anlagen();
  assert.equal(a.paperless_id, null);
  assert.equal((await zeile(a.id)).im_portal, true);
  const d = await admin('GET', `${V}/sitzungen/${sitzung}/anlagen/${a.id}`);
  assert.equal(d.status, 200);
  assert.equal(d.raw.toString(), pdf('Angebot'));
});

test('mit Paperless: Ablage laut Kontext, Inhalt geleert, Öffnen aus Paperless, ZIP bleibt im Portal', async () => {
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', ${`http://127.0.0.1:${port}`}, 'token', 'geheim')`;
  verbindungenCacheLeeren();
  const r = await admin('POST', `${V}/sitzungen/${sitzung}/anlagen`, { top_id: null, dateien: [datei('Fotos.zip', 'PK\x03\x04 kein echtes zip')] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // das Hochladen stößt die Ablage im Hintergrund an; anlagenAblegen läuft danach (eine Kette) – Ergebnis am Datenstand prüfen
  await anlagenAblegen({ alle: true });
  const [angebot, zip] = await anlagen();
  // Angebot (bestehende Anlage) ist umgezogen
  assert.ok(angebot.paperless_id, JSON.stringify(angebot));
  assert.equal((await zeile(angebot.id)).im_portal, false, 'Inhalt nach bestätigter Dokumentnummer geleert');
  const doc = mock.docs.get(angebot.paperless_id!)!;
  assert.deepEqual(doc.upload.title, ['Angebot']);
  assert.deepEqual(doc.upload.document_type, ['7'], 'Dokumenttyp „Anhänge“');
  assert.deepEqual(doc.upload.storage_path, ['9'], 'Speicherpfad „Vorstandsprotokolle“');
  assert.equal(doc.upload.correspondent?.length, 1, 'Korrespondent = Verein');
  // Öffnen: Original aus Paperless, ohne Paperless-Zugang des Benutzers
  const d = await admin('GET', `${V}/sitzungen/${sitzung}/anlagen/${angebot.id}`);
  assert.equal(d.status, 200);
  assert.equal(d.raw.toString(), pdf('Angebot'));
  assert.match(String(d.headers['content-type']), /application\/pdf/);
  // ZIP bleibt mit Hinweis im Portal und wird nicht erneut versucht
  assert.equal(zip.paperless_id, null);
  assert.match(zip.ablage_fehler ?? '', /bleibt im Portal/);
  assert.equal((await zeile(zip.id)).ablage_versuch, 99);
  const vorher = mock.uploads;
  await anlagenAblegen({ alle: true });
  assert.equal(mock.uploads, vorher);
});

test('Projekte: Dokumente zum Projekt gehen ebenso nach Paperless – im Portal bleibt nur die Verknüpfung', async () => {
  let r = await admin('POST', '/api/m/tco/projekte', { bezeichnung: 'Clubhaus sanieren', beginn: '2027-03-01', ende: '2027-05-31', positionen: [] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const pid = r.body.id;
  r = await admin('POST', `/api/m/tco/projekte/${pid}/dokumente`, { dateien: [datei('Angebot Dach.pdf', pdf('Angebot Dach'))] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await anlagenAblegen({ alle: true });
  const [a] = await sql`select a.id, a.paperless_id, a.inhalt is not null as im_portal from tco.vs_themen_anlagen a join tco.vs_themen t on t.id = a.thema_id
                         where t.projekt_id = ${pid} and t.nur_projekt`;
  assert.ok(a.paperless_id, 'in Paperless abgelegt');
  assert.equal(a.im_portal, false, 'Inhalt im Portal geleert');
  assert.deepEqual(mock.docs.get(Number(a.paperless_id))!.upload.title, ['Angebot Dach']);
  const d = await admin('GET', `/api/m/tco/projekte/${pid}/dokumente/${a.id}`);
  assert.equal(d.status, 200);
  assert.equal(d.raw.toString(), pdf('Angebot Dach'), 'Öffnen holt das Original aus Paperless');
});

test('Paperless gestört: Fehler an der Anlage, Datei bleibt im Portal, späterer Lauf holt es nach', async () => {
  mock.stoerung = true;
  await admin('POST', `${V}/sitzungen/${sitzung}/anlagen`, { top_id: top, dateien: [datei('Plan.pdf', pdf('Plan'))] });
  await anlagenAblegen({ alle: true });
  let plan = (await anlagen()).find((a) => a.dateiname === 'Plan.pdf')!;
  assert.ok(plan.ablage_fehler, 'Fehler steht an der Anlage');
  let z = await zeile(plan.id);
  assert.equal(z.im_portal, true);
  assert.ok(z.ablage_versuch >= 1);
  // nach Plan: Wartezeit läuft noch – kein neuer Versuch
  mock.stoerung = false;
  let lauf = await anlagenAblegen({});
  assert.equal(lauf.abgelegt, 0, lauf.text);
  // Wartezeit abgelaufen (5 Minuten nach dem ersten, 10 nach dem zweiten Fehlversuch)
  await sql`update tco.vs_anlagen set ablage_am = now() - interval '30 minutes' where id = ${plan.id}`;
  lauf = await anlagenAblegen({});
  assert.equal(lauf.abgelegt, 1, lauf.text);
  plan = (await anlagen()).find((a) => a.dateiname === 'Plan.pdf')!;
  assert.ok(plan.paperless_id);
  assert.equal(plan.ablage_fehler, null);
  z = await zeile(plan.id);
  assert.equal(z.im_portal, false);
});

test('Markdown bleibt im Portal; lehnt Paperless einen Dateityp ab, gibt es keinen täglichen Neuversuch', async () => {
  await admin('POST', `${V}/sitzungen/${sitzung}/anlagen`, { top_id: null, dateien: [datei('2025-03-12.md', '# Protokoll\n\nText<br>Zeile')] });
  mock.typFalsch = true;
  await admin('POST', `${V}/sitzungen/${sitzung}/anlagen`, { top_id: null, dateien: [datei('Notiz.txt', '<p>eigentlich HTML</p>')] });
  const lauf = await anlagenAblegen({ alle: true });
  mock.typFalsch = false;
  assert.equal(lauf.fehler.length, 0, lauf.text);
  const liste = await anlagen();
  for (const name of ['2025-03-12.md', 'Notiz.txt']) {
    const a = liste.find((x) => x.dateiname === name)!;
    assert.equal(a.paperless_id, null, name);
    assert.match(a.ablage_fehler ?? '', /bleibt im Portal/, name);
    const z = await zeile(a.id);
    assert.equal(z.im_portal, true, name);
    assert.equal(z.ablage_versuch, 99, name);
  }
  const vorher = mock.uploads;
  const zweiter = await anlagenAblegen({ alle: true });
  assert.equal(mock.uploads, vorher, 'kein neuer Versuch');
  assert.equal(zweiter.fehler.length, 0);
});

test('dieselbe Datei nur einmal in Paperless; Einplanen und Parken übernehmen nur die Verknüpfung; Löschen löst nur die Verknüpfung', async () => {
  // dieselbe Datei noch einmal (andere Stelle): kein zweites Dokument
  const vorher = mock.uploads;
  await admin('POST', `${V}/sitzungen/${sitzung}/anlagen`, { top_id: null, dateien: [datei('Angebot Kopie.pdf', pdf('Angebot'))] });
  await anlagenAblegen({ alle: true });
  assert.equal(mock.uploads, vorher, 'über die Prüfsumme gefunden');
  const alle = await anlagen();
  const kopie = alle.find((a) => a.dateiname === 'Angebot Kopie.pdf')!;
  assert.equal(kopie.paperless_id, alle.find((a) => a.dateiname === 'Angebot.pdf')!.paperless_id);

  // Thema mit Anlage → abgelegt → in eine Sitzung einplanen
  let r = await admin('POST', `${V}/themen`, { titel: 'Netze erneuern', beschreibung: null, prioritaet: 2, einreicher: null, von: '2026-06-01', bis: '2026-12-31', helfer_info: null, dauer_min: null,
    dateien: [datei('Netze.pdf', pdf('Netze'))] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const thema = r.body.id;
  await anlagenAblegen({ alle: true });
  const [ta] = await sql`select paperless_id, inhalt is not null as im_portal from tco.vs_themen_anlagen where thema_id = ${thema}`;
  assert.ok(ta.paperless_id);
  assert.equal(ta.im_portal, false);
  const n = mock.uploads;
  r = await admin('POST', `${V}/sitzungen/${sitzung}/themen`, { ids: [thema] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const netze = (await anlagen()).find((a) => a.dateiname === 'Netze.pdf')!;
  assert.equal(netze.paperless_id, Number(ta.paperless_id), 'nur die Verknüpfung übernommen');
  assert.equal((await zeile(netze.id)).im_portal, false);
  const d = await admin('GET', `${V}/sitzungen/${sitzung}/anlagen/${netze.id}`);
  assert.equal(d.raw.toString(), pdf('Netze'));

  // Punkt wieder parken: neues Thema bekommt die Verknüpfung
  r = await admin('POST', `${V}/tops/${netze.top_id}/parken`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const neu = await sql`select a.paperless_id, a.inhalt is not null as im_portal from tco.vs_themen_anlagen a join tco.vs_themen t on t.id = a.thema_id
                         where a.dateiname = 'Netze.pdf' order by a.id desc limit 1`;
  assert.equal(Number(neu[0].paperless_id), Number(ta.paperless_id));
  assert.equal(neu[0].im_portal, false);
  assert.equal(mock.uploads, n, 'kein erneutes Hochladen beim Einplanen und Parken');

  // Löschen im Portal: Dokument bleibt in Paperless
  r = await admin('DELETE', `${V}/sitzungen/${sitzung}/anlagen/${kopie.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(mock.deletes, 0);
  assert.ok(mock.docs.has(kopie.paperless_id!));
});

test('Dokument in Paperless gelöscht: verständliche Meldung beim Öffnen', async () => {
  const a = (await anlagen()).find((x) => x.dateiname === 'Plan.pdf')!;
  mock.docs.delete(a.paperless_id!);
  const d = await admin('GET', `${V}/sitzungen/${sitzung}/anlagen/${a.id}`);
  assert.equal(d.status, 404);
  assert.match(JSON.stringify(d.body), /gibt es in Paperless nicht mehr/);
});
