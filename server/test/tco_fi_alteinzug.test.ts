/**
 * Alte Lastschrifteinzüge belegen (28.12.2026, docs/tco/alteinzuege.md): Einzüge aus der Zeit vor der Sollstellung erkennen
 * (gleicher Tag, gleiches Geldkonto, gleiche externe Belegnummer), je Einzug ein Protokoll nach Paperless, an alle Buchungen hängen.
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
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
const { altEinzuege, einzugPdf, einzugTitel } = await import('../../modules/tco/server/fi/alteinzug.js');

// Paperless als Attrappe: Uploads, Titel und Feldänderungen merken
const mock = { uploads: [] as string[], next: 700, titel: new Map<number, string>(), patches: [] as { id: number; custom_fields?: { field: number; value: unknown }[]; title?: string }[] };
const server = http.createServer((req, res) => {
  const teile: Buffer[] = [];
  req.on('data', (c) => teile.push(c));
  req.on('end', () => {
    const u = decodeURIComponent(req.url ?? '');
    const send = (code: number, d: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (u === '/api/documents/post_document/') { mock.uploads.push(Buffer.concat(teile).toString('latin1')); return send(200, `task-${++mock.next}`); }
    let m = /task_id=task-(\d+)/.exec(u);
    if (m) return send(200, [{ status: 'SUCCESS', related_document: m[1] }]);
    if (u.startsWith('/api/document_types/')) return send(200, { results: [{ id: 7, name: 'Lastschriften' }], next: null });
    if (u.startsWith('/api/custom_fields/')) return send(200, { results: [{ id: 1, name: 'SAP Belegnummer', data_type: 'string' }, { id: 4, name: 'SAP', data_type: 'boolean' }], next: null });
    if ((m = /^\/api\/documents\/(\d+)\/$/.exec(u))) {
      if (req.method === 'PATCH') { const p = JSON.parse(Buffer.concat(teile).toString('utf8')); mock.patches.push({ id: Number(m[1]), ...p }); if (p.title) mock.titel.set(Number(m[1]), p.title); return send(200, {}); }
      return send(200, { id: Number(m[1]), title: mock.titel.get(Number(m[1])) ?? '', custom_fields: [], versions: [] });
    }
    if ((m = /^\/api\/documents\/\?.*title__iexact=([^&]+)/.exec(u))) {
      const treffer = [...mock.titel].filter(([, t]) => t.toLowerCase() === m![1].toLowerCase()).map(([id, title]) => ({ id, title }));
      return send(200, { results: treffer, next: null });
    }
    if (/^\/api\/documents\/\d+\/notes\//.test(u)) return send(200, []);
    if (req.method === 'POST') return send(201, { id: 50, name: 'neu' });
    return send(200, { results: [], next: null });
  });
});

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const F = '/api/m/tco/fi';
/** Buchung wie aus der alten Vereinsverwaltung: Geldkonto im Soll, Erlöskonto im Haben */
async function buchung(nr: string, datum: string, betrag: number, text: string, belnr: string, erloes = '8006', storno: string | null = null) {
  for (const [konto, b, g] of [['1200', betrag, erloes], [erloes, -betrag, '1200']] as const) {
    await sql`insert into tco.fibuchungen (internenr, konto, posnr, datum, text, soll, haben, gkonto, belnr, storno_zu) values (${nr}, ${konto}, 0, ${datum}, ${text}, ${b > 0 ? b : 0}, ${b < 0 ? -b : 0}, ${g}, ${belnr}, ${storno})`;
  }
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1200', 'Giro', 'BA'), ('8002', 'Mitgliedsbeiträge', ''), ('8006', 'Jugendtraining', '') on conflict do nothing`;
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', ${`http://127.0.0.1:${(server.address() as { port: number }).port}`}, 'token', 'geheim')`;
  verbindungenCacheLeeren();
  await sql`truncate tco.fipapermap, tco.fibuchungen`;
  // Einzug A: 6 × Jugendtraining am 06.10.2026, ext. Nr. 626
  for (let i = 1; i <= 6; i++) await buchung(String(100 + i), '2026-10-06', 28.5, `Jugendtraining TCO/KIND ${i}`, '626');
  // Einzug B: 5 × Beitrag + 1 × Jugendtraining am 06.07.2026, ext. Nr. 618
  for (let i = 1; i <= 5; i++) await buchung(String(200 + i), '2026-07-06', 65, `Mitgliedsbeitrag Aktiv/MITGLIED ${i}`, '618', '8002');
  await buchung('206', '2026-07-06', 24.5, 'Jugendtraining TCO/KIND 1', '618');
  // kein Einzug: zu wenige Buchungen, Rücklastschrift (Ausgang), anderes Jahr, schon belegt, „Kein Beleg nötig“, storniert
  for (let i = 1; i <= 4; i++) await buchung(String(300 + i), '2026-03-02', 12, `Einzelzahlung ${i}`, '555');
  await buchung('310', '2026-07-06', -65, 'Rücklastschrift MITGLIED 2', '446', '8002');
  for (let i = 1; i <= 6; i++) await buchung(String(400 + i), '2025-10-06', 28.5, `Jugendtraining TCO/KIND ${i}`, '626');
  await buchung('207', '2026-07-06', 65, 'Mitgliedsbeitrag Aktiv/SCHON BELEGT', '618', '8002');
  await sql`insert into tco.fipapermap (internenr, konto, doknr) values ('207', '', '99')`;
  await buchung('208', '2026-07-06', 65, 'Mitgliedsbeitrag Aktiv/STORNIERT', '618', '8002');
  await buchung('209', '2026-07-06', -65, 'Storno 208', '618', '8002', '208');
});
after(async () => { server.close(); await app?.close(); await sql.end(); });

test('Erkennen: gleicher Tag, gleiches Geldkonto, gleiche externe Nummer – ab fünf Eingängen ohne Beleg', async () => {
  const e = await altEinzuege(sql as never, 2026);
  assert.deepEqual(e.map((x) => [x.schluessel, x.anzahl, x.summe]), [['2026-07-06|1200|618', 6, 349.5], ['2026-10-06|1200|626', 6, 171]]);
  assert.deepEqual(e[0].konten.map((k) => [k.konto, k.anzahl, k.summe]).sort(), [['8002', 5, 325], ['8006', 1, 24.5]]);
  assert.ok(!e[0].zeilen.some((z) => ['207', '208', '209', '310'].includes(z.internenr)), 'belegte, stornierte und ausgehende Buchungen fehlen');
  assert.equal(einzugTitel(e[1]), '2026_10_TCO_EINZUG_06_1200_626');
  const pdf = await einzugPdf({ name: 'TC Test' } as never, e[1], 'Test');
  assert.ok(pdf.subarray(0, 5).toString() === '%PDF-' && pdf.length > 1500);
  assert.deepEqual((await altEinzuege(sql as never, 2024)), []);
});

test('Belegen: Vorschau, Protokoll nach Paperless, an alle Buchungen, SAP = true; zweiter Aufruf findet nichts mehr', async () => {
  let r = await call('GET', `${F}/alteinzuege?jahr=2026`);
  assert.deepEqual([r.status, r.body.einzuege.length, r.body.einzuege[1].beispiel.length, 'zeilen' in r.body.einzuege[0]], [200, 2, 3, false], JSON.stringify(r.body));
  r = await call('POST', `${F}/alteinzuege/belegen`, { jahr: 2026, schluessel: ['2026-10-06|1200|626', '2026-01-01|1200|1'] });
  assert.deepEqual([r.status, r.body.erledigt.length, r.body.erledigt[0].buchungen, mock.uploads.length], [200, 1, 6, 1], JSON.stringify(r.body));
  assert.match(r.body.warnungen.join(' '), /nicht \(mehr\) ohne Beleg/);
  const dok = r.body.erledigt[0].dok as number;
  assert.match(mock.uploads[0], /2026_10_TCO_EINZUG_06_1200_626/);
  // Dokumenttyp „Lastschriften“ wird gefunden und beim Upload mitgegeben – keine Warnung „Dokumenttyp … fehlt in Paperless“
  assert.doesNotMatch(r.body.warnungen.join(' '), /Dokumenttyp/);
  assert.match(mock.uploads[0], /name="document_type"\s+7\s/);
  assert.deepEqual((await sql`select internenr from tco.fipapermap where doknr = ${String(dok)} order by 1`).map((x) => x.internenr), ['101', '102', '103', '104', '105', '106']);
  assert.ok(mock.patches.some((p) => p.id === dok && p.custom_fields?.some((f) => f.field === 4 && f.value === true)), 'SAP = true am Protokoll');
  assert.ok(mock.patches.some((p) => p.id === dok && p.custom_fields?.some((f) => f.field === 1 && f.value === '101')), 'Belegnummer der ersten Buchung');
  r = await call('GET', `${F}/alteinzuege?jahr=2026`);
  assert.deepEqual(r.body.einzuege.map((x: { schluessel: string }) => x.schluessel), ['2026-07-06|1200|618']);
  assert.equal((await call('POST', `${F}/alteinzuege/belegen`, { jahr: 2026, schluessel: ['2026-10-06|1200|626'] })).body.erledigt.length, 0);
  assert.equal(mock.uploads.length, 1);
});

test('Liegt das Protokoll schon in Paperless, wird es benutzt statt ein zweites abzulegen', async () => {
  mock.titel.set(650, '2026_07_TCO_EINZUG_06_1200_618');
  const r = await call('POST', `${F}/alteinzuege/belegen`, { jahr: 2026, schluessel: ['2026-07-06|1200|618'] });
  assert.deepEqual([r.status, r.body.erledigt[0]?.dok, mock.uploads.length], [200, 650, 1], JSON.stringify(r.body));
  assert.equal((await sql`select count(*)::int as n from tco.fipapermap where doknr = '650'`)[0].n, 6);
});
