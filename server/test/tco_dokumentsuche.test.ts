/**
 * Integrationstest Dokumentensuche: Volltextsuche über Paperless (query) nur in den Suchbereichen mit Portalrecht,
 * Fundstelle ohne HTML, Mindestlänge, Dokument-ID, Öffnen mit Rechteprüfung, Zeitlimit ohne Störung, Bereiche pflegen.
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
const ds = await import('../../modules/tco/server/dokumentsuche/logik.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, ct };
  };
}
const admin = client();
const T = '/api/m/tco';

// Paperless als Attrappe: Typen 1 Vertrag, 2 Rechnung; Pfade 10 Mitglieder, 11 Vorstandsprotokolle, 12 Buchhaltung
const docs = new Map<number, { title: string; typ: number; pfad: number; text: string }>([
  [1, { title: 'Beitrittserklärung Max Muster', typ: 1, pfad: 10, text: 'Max Muster tritt dem Verein bei, Flutlicht egal' }],
  [2, { title: 'Protokoll Vorstandssitzung Juni', typ: 1, pfad: 11, text: 'Beschluss: Flutlicht <b>LED</b> & Netz erneuern' }],
  [3, { title: 'Rechnung Netzbau', typ: 2, pfad: 12, text: 'Rechnung über Flutlicht-Masten' }],
]);
const anfragen: string[] = [];
let langsam = false;
const server = http.createServer((req, res) => {
  const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
  const u = req.url ?? '';
  if (req.headers.authorization !== 'Token geheim') return send(401, {});
  let m: RegExpExecArray | null;
  if (u.startsWith('/api/documents/?')) {
    anfragen.push(u);
    const q = new URLSearchParams(u.split('?')[1]);
    const query = (q.get('query') ?? '').toLowerCase();
    const typen = (q.get('document_type__id__in') ?? q.get('document_type__id') ?? '').split(',').filter(Boolean).map(Number);
    const pfade = (q.get('storage_path__id__in') ?? q.get('storage_path__id') ?? '').split(',').filter(Boolean).map(Number);
    const results = [...docs.entries()]
      .filter(([, d]) => (!typen.length || typen.includes(d.typ)) && (!pfade.length || pfade.includes(d.pfad)))
      .filter(([, d]) => (d.title + ' ' + d.text).toLowerCase().includes(query))
      .map(([id, d]) => ({
        id, title: d.title, document_type: d.typ, storage_path: d.pfad, correspondent: null, created_date: '2026-06-10',
        __search_hit__: { score: id, rank: 0, highlights: d.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(new RegExp(query, 'i'), (x) => `<span class="match">${x}</span>`) },
      }));
    const antwort = () => send(200, { count: results.length, results, next: null });
    return langsam ? setTimeout(antwort, 6000) : antwort();
  }
  if (/^\/api\/(correspondents|document_types|storage_paths|custom_fields|tags)\//.test(u)) {
    const lists: Record<string, unknown[]> = {
      correspondents: [], custom_fields: [], tags: [],
      document_types: [{ id: 1, name: 'Vertrag' }, { id: 2, name: 'Rechnung' }],
      storage_paths: [{ id: 10, name: 'Mitglieder' }, { id: 11, name: 'Vorstandsprotokolle' }, { id: 12, name: 'Buchhaltung' }],
    };
    return send(200, { results: lists[u.split('/')[2]], next: null });
  }
  if ((m = /^\/api\/documents\/(\d+)\/preview\/$/.exec(u))) { res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="d.pdf"' }); return res.end('%PDF-1.4 test'); }
  if ((m = /^\/api\/documents\/(\d+)\/$/.exec(u))) {
    const d = docs.get(Number(m[1]));
    return d ? send(200, { id: Number(m[1]), title: d.title, document_type: d.typ, storage_path: d.pfad, created_date: '2026-06-10' }) : send(404, {});
  }
  send(404, { u });
});

const sitzungen = new Map<string, ReturnType<typeof client>>();
async function anmelden(name: string) {
  const offen = sitzungen.get(name);
  if (offen) return offen;
  const c = client();
  sitzungen.set(name, c);
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const port = (server.address() as { port: number }).port;
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', ${`http://127.0.0.1:${port}`}, 'token', 'geheim')`;
  // Vorstand: Suche + Vorstandssitzungen; Kassierer: Suche + FI (Bereich Buchhaltung); Suche ohne Bereich; Mitglied: nichts davon
  for (const [id, perms] of [['T_VORSTAND', ['tco.dokumentsuche:display', 'tco.vorstand:display']], ['T_KASSE', ['tco.dokumentsuche:display', 'tco.fi:display']], ['T_SUCHE', ['tco.dokumentsuche:display']]] as const) {
    assert.equal((await admin('POST', '/api/admin/roles', { id, name: id, permissions: perms })).status, 200);
  }
  for (const [u, rollen] of [['vera', ['T_VORSTAND']], ['kai', ['T_KASSE']], ['sven', ['T_SUCHE']], ['mia', ['MITGLIED']]] as const) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: rollen })).status, 200);
  }
});
after(async () => { await app?.close(); await sql.end(); server.close(); });

test('Fundstelle: HTML von Paperless wird zu Textstücken, Suchwort markiert', () => {
  assert.deepEqual(ds.auszugAus('a <span class="match">Netz</span> &amp; <b>x</b>'), [
    { text: 'a ', treffer: false }, { text: 'Netz', treffer: true }, { text: ' & x', treffer: false },
  ]);
  assert.deepEqual(ds.auszugAus(null), []);
});

test('Vorbelegung: Bereiche Mitgliederakte, Vorstand und Buchhaltung, Suchrecht für Vorstandsrollen', async () => {
  const b = await sql`select bezeichnung, speicherpfad, recht from tco.ds_bereich order by sort`;
  assert.deepEqual(b.map((x) => x.speicherpfad), ['Mitglieder', 'Vorstandsprotokolle', 'Buchhaltung']);
  assert.equal(b[2].recht, 'tco.fi:display');
});

test('Rechnungen: Bereich Buchhaltung mit FI-Recht', async () => {
  const kai = await anmelden('kai');
  const r = await kai('GET', `${T}/dokumentsuche?q=flutlicht`);
  assert.deepEqual(r.body.treffer.map((x: { id: number }) => x.id), [3]);
  assert.equal(r.body.treffer[0].bereich, 'Buchhaltung: Rechnungen und Belege');
});

test('Suche nur in den eigenen Bereichen, Mindestlänge, Fundstelle', async () => {
  const vera = await anmelden('vera');
  let r = await vera('GET', `${T}/dokumentsuche?q=fl`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.treffer, [], 'unter drei Zeichen keine Anfrage');
  anfragen.length = 0;
  r = await vera('GET', `${T}/dokumentsuche?q=flutlicht`);
  assert.deepEqual(r.body.treffer.map((t: { id: number }) => t.id), [2], 'nur Vorstandsprotokolle, keine Mitgliederakte, keine Rechnung');
  const t = r.body.treffer[0];
  assert.equal(t.pfad, 'Vorstandsprotokolle');
  assert.equal(t.bereich, 'Vorstand: Anlagen und Protokolle');
  assert.ok(t.auszug.some((a: { text: string; treffer: boolean }) => a.treffer && /flutlicht/i.test(a.text)));
  assert.ok(t.auszug.every((a: { text: string }) => !a.text.includes('<span')), 'kein Markup von Paperless in der Fundstelle');
  assert.ok(t.auszug.some((a: { text: string }) => a.text.includes('<b>LED</b> &')), 'Text des Dokuments entschlüsselt, als Text');
  assert.equal(anfragen.length, 1, 'ein Bereich nur mit Speicherpfad = eine Anfrage');
  assert.ok(anfragen[0].includes('query=flutlicht') && anfragen[0].includes('storage_path__id__in=11'));
  // gleicher Begriff gleich noch einmal: Zwischenspeicher, keine neue Anfrage
  await vera('GET', `${T}/dokumentsuche?q=Flutlicht`);
  assert.equal(anfragen.length, 1);
  // Admin („*“) sieht alles
  r = await admin('GET', `${T}/dokumentsuche?q=flutlicht`);
  assert.deepEqual(r.body.treffer.map((x: { id: number }) => x.id).sort(), [1, 2, 3]);
});

test('ohne Bereich: Hinweis statt Treffer; ohne Suchrecht: 403', async () => {
  const sven = await anmelden('sven');
  const r = await sven('GET', `${T}/dokumentsuche?q=rechnung`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.treffer, []);
  assert.match(r.body.hinweis, /kein Suchbereich/);
  const mia = await anmelden('mia');
  assert.equal((await mia('GET', `${T}/dokumentsuche?q=rechnung`)).status, 403);
});

test('Bereiche pflegen: nur mit Recht, Typ + Pfad müssen beide passen', async () => {
  const kai = await anmelden('kai');
  assert.equal((await kai('POST', `${T}/dokumentsuche/bereiche`, { bezeichnung: 'x', speicherpfad: 'Buchhaltung', recht: 'tco.fi:display' })).status, 403);
  let r = await admin('POST', `${T}/dokumentsuche/bereiche`, { bezeichnung: 'x', recht: 'tco.fi:display' });
  assert.equal(r.status, 400, 'ohne Typ und Pfad');
  r = await admin('POST', `${T}/dokumentsuche/bereiche`, { bezeichnung: 'FI-Belege', dokumenttyp: 'Rechnung', speicherpfad: 'Buchhaltung', recht: 'tco.fi:display' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  anfragen.length = 0;
  r = await kai('GET', `${T}/dokumentsuche?q=flutlicht`);
  assert.deepEqual(r.body.treffer.map((x: { id: number }) => x.id), [3]);
  assert.ok(anfragen.some((a) => a.includes('document_type__id=2') && a.includes('storage_path__id=12')));
  const liste = await admin('GET', `${T}/dokumentsuche/bereiche`);
  assert.ok(liste.body.pflege && liste.body.typen.includes('Rechnung') && liste.body.rechte.some((x: { id: string }) => x.id === 'tco.fi:display'));
  assert.equal((await kai('GET', `${T}/dokumentsuche/bereiche`)).body.pflege, false);
});

test('Dokument öffnen: nur im eigenen Bereich, auch ohne Such-App (Link aus Anlagen)', async () => {
  const vera = await anmelden('vera');
  let r = await vera('GET', `${T}/dokumentsuche/dokument/2`);
  assert.equal(r.status, 200);
  assert.match(r.ct, /pdf/);
  assert.equal((await vera('GET', `${T}/dokumentsuche/dokument/1`)).status, 404, 'Mitgliederakte nicht für den Vorstand ohne Mitgliederrecht');
  assert.equal((await vera('GET', `${T}/dokumentsuche/dokument/999`)).status, 404);
  // Suche mit Dokumentnummer
  r = await vera('GET', `${T}/dokumentsuche?q=2`);
  assert.deepEqual(r.body.treffer.map((x: { id: number }) => x.id), [2]);
  r = await vera('GET', `${T}/dokumentsuche?q=1`);
  assert.deepEqual(r.body.treffer, [], 'Nummer außerhalb der Bereiche bleibt verborgen');
});

test('Zeitlimit: langsames Paperless liefert einen Hinweis, keine Störung', async () => {
  ds.suchZwischenspeicherLeeren();
  langsam = true;
  try {
    const r = await admin('GET', `${T}/dokumentsuche?q=netzbau`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.treffer, []);
    assert.match(r.body.hinweis, /nicht innerhalb von 4 Sekunden/);
  } finally { langsam = false; }
});
