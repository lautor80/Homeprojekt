/**
 * Paperless im Kontext (20.12.2026, Torsten: „Bei der Miete lege ich alles im privaten Paperless ab“): Die Suche der Vermietung
 * fragt nur das Paperless der Vermietung (Anbindung miete.paperless), nie das des Vereins. Ein Treffer, der im Anlagen-Rahmen
 * der Versorgungsverträge gewählt wird, hängt als Paperless-Dokument am Vertrag (nicht als fremder Link) und öffnet sich.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'miete';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

let app: Awaited<ReturnType<typeof buildApp>>;
const M = '/api/m/miete';

/** Paperless-Attrappe; `anfragen` zählt, welches System gefragt wurde */
function attrappe(docs: Record<number, string>) {
  const anfragen: string[] = [];
  const server = http.createServer((req, res) => {
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const u = req.url ?? '';
    anfragen.push(u);
    let m: RegExpExecArray | null;
    if (u.startsWith('/api/documents/?')) {
      const q = (new URLSearchParams(u.split('?')[1]).get('query') ?? '').toLowerCase();
      const results = Object.entries(docs).filter(([, t]) => t.toLowerCase().includes(q))
        .map(([id, t]) => ({ id: Number(id), title: t, correspondent: 5, created_date: '2026-11-0' + id, __search_hit__: { score: 1, highlights: q ? `<span class="match">${q}</span>` : '' } }));
      return send(200, { count: results.length, results, next: null });
    }
    if (u.startsWith('/api/correspondents/')) return send(200, { results: [{ id: 5, name: 'EnBW' }], next: null });
    if (/^\/api\/(document_types|storage_paths|tags|custom_fields)\//.test(u)) return send(200, { results: [], next: null });
    if ((m = /^\/api\/documents\/(\d+)\/download\//.exec(u))) { res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="v.pdf"' }); return res.end('%PDF-1.4'); }
    if ((m = /^\/api\/documents\/(\d+)\/$/.exec(u))) return docs[Number(m[1])] ? send(200, { id: Number(m[1]), title: docs[Number(m[1])] }) : send(404, {});
    send(404, {});
  });
  return { server, anfragen };
}
const verein = attrappe({ 1: 'Vereinsvertrag Strom Clubhaus' });
const privat = attrappe({ 7: 'Versorgungsvertrag Strom Wärmepumpe', 8: 'Gasvertrag Saarlouis' });
const port = (s: http.Server) => (s.address() as { port: number }).port;

function client() {
  let cookie = '';
  return async (method: string, u: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: u, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    let body: any = null;
    try { body = res.body ? JSON.parse(res.body) : null; } catch { body = res.body; }
    return { status: res.statusCode, body, ct: String(res.headers['content-type'] ?? '') };
  };
}
const admin = client();
const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };

before(async () => {
  for (const s of [verein.server, privat.server]) await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
  await sql.unsafe(`${['tco', 'transport', 'beispiel', 'miete', 'wca', 'core'].map((s) => `drop schema if exists ${s} cascade;`).join(' ')} drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  ok(await admin('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' }));
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', ${`http://127.0.0.1:${port(verein.server)}`}, 'token', 'geheim'),
                                                                               ('miete.paperless', ${`http://127.0.0.1:${port(privat.server)}`}, 'token', 'geheim')`;
});
after(async () => {
  await app.close();
  verein.server.close(); privat.server.close();
  await sql.unsafe('drop schema if exists miete cascade');
  await sql.end();
});

test('Suche der Vermietung fragt nur das private Paperless', async () => {
  const r = ok(await admin('GET', `${M}/paperless/suche?q=strom`));
  assert.deepEqual(r.treffer.map((t: any) => [t.id, t.titel, t.korrespondent]), [[7, 'Versorgungsvertrag Strom Wärmepumpe', 'EnBW']]);
  assert.equal(r.hinweis, null);
  const leer = ok(await admin('GET', `${M}/paperless/suche`));
  assert.deepEqual(leer.treffer.map((t: any) => t.id).sort(), [7, 8], 'ohne Begriff die neuesten Dokumente');
  assert.deepEqual(ok(await admin('GET', `${M}/paperless/suche?q=st`)).treffer, [], 'zu kurz');
  assert.equal(verein.anfragen.length, 0, 'das Paperless des Vereins wird nie gefragt');
  assert.ok(privat.anfragen.some((u) => u.includes('query=strom')));
});

test('gewählter Treffer hängt als Paperless-Dokument am Versorgungsvertrag', async () => {
  const z = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Wärmepumpe', nummer: '1EMH1', art: 'strom' })).id;
  const v = ok(await admin('POST', `${M}/versorgung`, { zaehler_id: z, anbieter: 'EnBW', tarif: 'WP M', beginn: '2026-01-01', preis: { arbeitspreis: 0.3, grundpreis: 10 } }));
  const vid = v.id ?? v;
  ok(await admin('POST', `${M}/versorgung/${vid}/links`, { url: `https://portal.example${M}/paperless/7/datei`, bezeichnung: 'Versorgungsvertrag Strom Wärmepumpe' }));
  const [a] = await sql`select dateiname, url, paperless_id from miete.versorgung_anlagen where versorgung_id = ${vid}`;
  assert.deepEqual({ ...a }, { dateiname: 'Versorgungsvertrag Strom Wärmepumpe', url: null, paperless_id: 7 });
  const unbekannt = await admin('POST', `${M}/versorgung/${vid}/links`, { url: `https://portal.example${M}/paperless/99/datei`, bezeichnung: 'x' });
  assert.equal(unbekannt.status, 404, 'Dokument gibt es im privaten Paperless nicht');
  // ein normaler Link bleibt ein Link
  ok(await admin('POST', `${M}/versorgung/${vid}/links`, { url: 'https://www.enbw.com/', bezeichnung: 'Kundenportal' }));
  assert.equal((await sql`select count(*)::int as n from miete.versorgung_anlagen where url is not null`)[0].n, 1);
  const datei = await admin('GET', `${M}/paperless/7/datei`);
  assert.equal(datei.status, 200);
  assert.match(datei.ct, /pdf/);
  assert.equal(verein.anfragen.length, 0);
});

test('wer auf Häuser oder Wohnungen beschränkt ist, sucht nicht frei im privaten Paperless', async () => {
  const [{ id: adminId }] = await sql`select id::text as id from core.users where username = 'admin'`;
  const [{ id: haus }] = await sql`select id from miete.objekt order by id limit 1`;
  await sql`insert into miete.zugriff (user_id, objekt_id) values (${adminId}, ${haus})`;
  try {
    const r = await admin('GET', `${M}/paperless/suche?q=strom`);
    assert.equal(r.status, 403);
    assert.match(r.body.message, /nur mit Zugriff auf alle Häuser/);
    assert.equal((await admin('GET', `${M}/paperless/8/datei`)).status, 403, 'nicht verknüpftes Dokument nicht per Nummer öffnen');
    assert.equal((await admin('GET', `${M}/paperless/7/datei`)).status, 200, 'verknüpftes Dokument weiter');
  } finally {
    await sql`delete from miete.zugriff where user_id = ${adminId}`;
  }
});
