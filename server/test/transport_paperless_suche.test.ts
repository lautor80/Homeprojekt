/**
 * Paperless im Kontext bei Transport (20.12.2026, Torsten): Im Auftrag sucht „Paperless-Dokument verknüpfen“ nur im Paperless
 * von Euroflex, nie im Paperless des Vereins. Der gewählte Treffer wird dem Auftrag zugeordnet (Portal + Feld „Auftrag“).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'transport';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

let app: Awaited<ReturnType<typeof buildApp>>;
const T = '/api/m/transport';
const NR = '2026_9401';

function attrappe(docs: Record<number, string>) {
  const anfragen: string[] = [];
  const felder: { id: number; name: string; data_type: string }[] = [];
  const werte = new Map<number, { field: number; value: unknown }[]>();
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
      const u = req.url ?? '';
      anfragen.push(`${req.method} ${u}`);
      let m: RegExpExecArray | null;
      if (u.startsWith('/api/documents/?')) {
        const q = (new URLSearchParams(u.split('?')[1]).get('query') ?? '').toLowerCase();
        const results = Object.entries(docs).filter(([, t]) => t.toLowerCase().includes(q))
          .map(([id, t]) => ({ id: Number(id), title: t, correspondent: null, created_date: '2026-12-0' + id, __search_hit__: { score: 1, highlights: '' } }));
        return send(200, { count: results.length, results, next: null });
      }
      if (u.startsWith('/api/custom_fields/')) {
        if (req.method === 'POST') { const f = { id: 40 + felder.length, ...(JSON.parse(body) as { name: string; data_type: string }) }; felder.push(f); return send(201, f); }
        return send(200, { results: felder, next: null });
      }
      if (/^\/api\/(correspondents|document_types|storage_paths|tags)\//.test(u)) return send(200, { results: [], next: null });
      if ((m = /^\/api\/documents\/(\d+)\/$/.exec(u))) {
        const id = Number(m[1]);
        if (!docs[id]) return send(404, {});
        if (req.method === 'PATCH') { const p = JSON.parse(body) as { custom_fields?: { field: number; value: unknown }[] }; if (p.custom_fields) werte.set(id, p.custom_fields); }
        return send(200, { id, title: docs[id], custom_fields: werte.get(id) ?? [], tags: [] });
      }
      if ((m = /^\/api\/documents\/(\d+)\/preview\//.exec(u))) { res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="v.pdf"' }); return res.end('%PDF-1.4'); }
      send(404, {});
    });
  });
  return { server, anfragen, werte, felder };
}
const verein = attrappe({ 1: 'Vereinsrechnung Lieferschein' });
const euroflex = attrappe({ 5: 'CMR Lieferschein Amsel', 6: 'Rechnung Spedition Kranich' });
const port = (s: http.Server) => (s.address() as AddressInfo).port;

function client() {
  let cookie = '';
  return async (method: string, u: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: u, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    let body: any = null;
    try { body = res.body ? JSON.parse(res.body) : null; } catch { body = res.body; }
    return { status: res.statusCode, body };
  };
}
const admin = client();
const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };

before(async () => {
  for (const s of [verein.server, euroflex.server]) await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
  await sql.unsafe(`${['tco', 'transport', 'beispiel', 'miete', 'wca', 'core'].map((s) => `drop schema if exists ${s} cascade;`).join(' ')} drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  ok(await admin('POST', '/api/setup', { orgName: 'Euroflex', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' }));
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', ${`http://127.0.0.1:${port(verein.server)}`}, 'token', 'geheim')`;
  ok(await admin('PUT', '/api/verbindungen/transport.paperless', { url: `http://127.0.0.1:${port(euroflex.server)}`, geheimnis: 'geheim' }));
  await sql`insert into transport.adressen (adrnr, kundenname, ort, land) values (94011, 'Holzhandel Amsel', 'Oberthal', 'DE')`;
  await sql`insert into transport.auftraege (auftragsnr, kunde, leistungsdatum) values (${NR}, 94011, '2026-12-18')`;
});
after(async () => {
  await app.close();
  verein.server.close(); euroflex.server.close();
  await sql.end();
});

test('Suche im Auftrag fragt nur das Paperless von Euroflex', async () => {
  const r = ok(await admin('GET', `${T}/paperless/suche?q=lieferschein`));
  assert.deepEqual(r.treffer.map((t: any) => [t.id, t.titel]), [[5, 'CMR Lieferschein Amsel']]);
  assert.deepEqual(ok(await admin('GET', `${T}/paperless/suche`)).treffer.map((t: any) => t.id).sort(), [5, 6], 'ohne Begriff die neuesten');
  assert.equal((await admin('GET', `${T}/paperless/5/vorschau`)).status, 200);
  assert.equal(verein.anfragen.length, 0, 'das Paperless des Vereins wird nie gefragt');
});

test('gewählter Treffer wird dem Auftrag zugeordnet, Feld „Auftrag“ in Paperless ergänzt', async () => {
  const r = ok(await admin('POST', `${T}/auftraege/${NR}/dokumente/verknuepfen`, { id: 5 }));
  assert.match(r.text, /CMR Lieferschein Amsel.*Auftrag 2026_9401/);
  const [d] = await sql`select doc_id, titel from transport.auftrag_dokumente where auftragsnr = ${NR}`;
  assert.deepEqual({ ...d }, { doc_id: 5, titel: 'CMR Lieferschein Amsel' });
  const feld = euroflex.felder.find((f) => f.name === 'Auftrag');
  assert.ok(feld, 'Feld „Auftrag“ angelegt');
  assert.deepEqual(euroflex.werte.get(5), [{ field: feld.id, value: NR }]);
  ok(await admin('POST', `${T}/auftraege/${NR}/dokumente/verknuepfen`, { id: 5 }));
  assert.equal((await sql`select count(*)::int as n from transport.auftrag_dokumente where auftragsnr = ${NR}`)[0].n, 1, 'zweimal = einmal');
  assert.equal((await admin('POST', `${T}/auftraege/${NR}/dokumente/verknuepfen`, { id: 99 })).status, 404);
  assert.equal(verein.anfragen.length, 0);
});
