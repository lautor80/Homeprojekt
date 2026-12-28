/**
 * Rechnung als Beleg ihrer FI-Buchung (Torsten, 28.12.2026; Paperless-Attrappe): Vorkasse ist bezahlt und gebucht, bevor es ein
 * Paperless-Dokument gibt. Die Rechnung wird danach abgelegt und an die Buchung gehängt – automatisch nach der Zahlung (Job holt nach)
 * oder per Klick unter „Fehlende Belege“ für ältere Buchungen.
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
const { heute } = await import('../src/datum.js');
const { zahlungsBelegeAblegen } = await import('../../modules/tco/server/fi/rechnungsbeleg.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: String(res.headers['content-type'] ?? '').includes('json') ? JSON.parse(res.body) : res.body };
}
const F = '/api/m/tco/fi';
const H = heute();

// ---- Paperless-Attrappe: Dokumente mit Versionen, Notizen und Custom Fields
const FELDER = [{ id: 1, name: 'Belegnummer', data_type: 'string' }, { id: 3, name: 'Betrag', data_type: 'monetary' }, { id: 4, name: 'SAP', data_type: 'boolean' }, { id: 5, name: 'DOKID', data_type: 'string' }];
const pl = { docs: new Map<number, { titel: string; versionen: number; notizen: string[]; felder: Map<number, unknown>; typ: unknown }>(), next: 500, uploads: 0, gestoert: false };
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8');
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const u = req.url ?? '';
    if (req.headers.authorization !== 'Token geheim') return send(401, {});
    let m: RegExpExecArray | null;
    if (pl.gestoert) return send(500, {});
    if (u.startsWith('/api/documents/?')) {
      const q = new URL(u, 'http://x').searchParams;
      const t = q.get('title__icontains');
      return send(200, { next: null, results: t ? [...pl.docs].filter(([, d]) => d.titel.includes(t)).map(([id, d]) => ({ id, title: d.titel })) : [] });
    }
    if (u === '/api/documents/post_document/') {
      const id = pl.next++;
      pl.uploads++;
      const feld = (n: string) => new RegExp(`name="${n}"\r\n\r\n([^\r]*)\r\n`, 'g');
      const felder = new Map<number, unknown>();
      for (const x of body.matchAll(feld('custom_fields'))) { try { const j = JSON.parse(x[1]); for (const [k, v] of Object.entries(j)) felder.set(Number(k), v); } catch { felder.set(Number(x[1]), null); } }
      pl.docs.set(id, { titel: feld('title').exec(body)?.[1] ?? '', versionen: 0, notizen: [], felder, typ: feld('document_type').exec(body)?.[1] });
      return send(200, `task-${id}`);
    }
    if ((m = /^\/api\/documents\/(\d+)\/update_version\/$/.exec(u))) { pl.docs.get(Number(m[1]))!.versionen++; return send(200, `task-${m[1]}`); }
    if ((m = /^\/api\/tasks\/\?task_id=task-(\d+)/.exec(u))) return send(200, [{ status: 'SUCCESS', related_document: m[1] }]);
    if (/^\/api\/(correspondents|document_types|storage_paths|custom_fields|tags)\//.test(u) && req.method === 'GET') {
      const art = u.split('/')[2];
      const lists: Record<string, unknown[]> = {
        correspondents: [], document_types: [{ id: 11, name: 'Hallenrechnung' }], storage_paths: [{ id: 12, name: 'Buchhaltung' }], custom_fields: FELDER, tags: [],
      };
      return send(200, { results: lists[art], next: null });
    }
    if (u === '/api/correspondents/' && req.method === 'POST') return send(201, { id: 7, name: JSON.parse(body).name });
    if ((m = /^\/api\/documents\/(\d+)\/notes\/$/.exec(u))) {
      const d = pl.docs.get(Number(m[1]))!;
      if (req.method === 'POST') { d.notizen.push(JSON.parse(body).note); return send(200, []); }
      return send(200, d.notizen.map((n, i) => ({ id: i, note: n, created: '2026-12-08T10:00:00Z' })));
    }
    if ((m = /^\/api\/documents\/(\d+)\/share_links\/$/.exec(u))) return send(200, []);
    if (u === '/api/share_links/') return send(201, { slug: `slug${JSON.parse(body).document}` });
    if ((m = /^\/api\/documents\/(\d+)\/$/.exec(u))) {
      const id = Number(m[1]);
      const d = pl.docs.get(id);
      if (!d) return send(404, {});
      if (req.method === 'PATCH') {
        const p = JSON.parse(body);
        if (p.custom_fields) d.felder = new Map(p.custom_fields.map((f: { field: number; value: unknown }) => [f.field, f.value]));
        if (p.document_type) d.typ = p.document_type;
        if (p.title) d.titel = p.title;
        return send(200, {});
      }
      return send(200, { id, title: d.titel, content: '', custom_fields: [...d.felder].map(([field, value]) => ({ field, value })), versions: [{ id }] });
    }
    return send(404, { u });
  });
});
const port = await new Promise<number>((ok) => server.listen(0, '127.0.0.1', () => ok((server.address() as { port: number }).port)));
const feld = (id: number, n: number) => pl.docs.get(id)!.felder.get(n);


const belege = async (nr: string) => (await sql`select doknr from tco.fipapermap where internenr = ${nr}`).map((r) => Number(r.doknr));
const doknr = async (rgnr: string) => Number((await sql`select doknr from tco.rgkopf where rgnr_txt = ${rgnr}`)[0].doknr) || null;
const daten = async (id: number) => (await sql`select daten from tco.oz_zahlungen where id = ${id}`)[0].daten;

/** bezahlte Vorkasse wie nach der Online-Zahlung: Rechnung bezahlt, gebucht, kein Dokument */
async function vorkasse(id: number, vorgemerkt: boolean) {
  const rgnr = `2026_${id}`, nr = String(id).padStart(10, '0'), bid = `90000${id}`;
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, adrnr, betrag, status, angelegt_am, versendet, bezahlt) values (${rgnr}, 2026, ${id}, 'PHILIPP MUSTER', '0000000901', 18, '4', ${H}, ${H}, ${H})`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, dauer, preis, description) values (${rgnr}, 1, ${bid}, ${H}, '1', 18, 'Einzelbuchung')`;
  for (const [k, g, soll, haben] of [['1360', '8003', 18, 0], ['8003', '1360', 0, 18]] as const) {
    await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, soll, haben, belnr, gkonto, rgnr_txt)
              values (${nr}, ${k}, 0, ${Number(H.slice(0, 4))}, ${Number(H.slice(5, 7))}, ${H}, 'Online SumUp: Vorkasse Halle Philipp Muster', 18, ${soll}, ${haben}, ${String(id)}, ${g}, ${rgnr})`;
  }
  await sql`insert into tco.oz_zahlungen (id, token, referenz, anbieter, ziel, bezug, betrag, text, daten, status, bezahlt_am, internenr)
            values (${id}, ${`t${id}`}, ${`TCO-OZ-000${id}`}, 'SUMUP', 'BUCHUNG', ${bid}, 18, 'Vorkasse', ${sql.json(vorgemerkt ? { beleg_offen: true } : {})}, 'BEZAHLT', now(), ${nr})`;
  await sql`insert into tco.platz_vorkasse (bid, datum, adrnr, kunde, betrag, status, frist, oz_id, rgnr_txt) values (${bid}, ${H}, '0000000901', 'PHILIPP MUSTER', 18, 'BEZAHLT', now(), ${id}, ${rgnr})`;
  return { rgnr, nr };
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1360', 'Geldtransit', null), ('8003', 'Hallenmiete', null) on conflict do nothing`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values ('0000000901', 'Philipp', 'Muster', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values ('0000000901') on conflict do nothing`;
  assert.equal((await call('PUT', '/api/verbindungen/paperless', { url: `http://127.0.0.1:${port}`, geheimnis: 'geheim' })).status, 200);
  await sql`update tco.verein set fi_feld_beleg = 'Belegnummer', fi_feld_sap = 'SAP', fi_feld_betrag = 'Betrag' where id = 1`;
});
after(async () => { await app?.close(); await sql.end(); server.close(); });

test('Nach der Zahlung: Rechnung abgelegt, an der Buchung, Belegnummer und SAP gemeldet; gleichzeitige Läufe laden nur einmal hoch', async () => {
  const { rgnr, nr } = await vorkasse(301, true);
  await Promise.all([zahlungsBelegeAblegen({ id: 301 }), zahlungsBelegeAblegen({ id: 301 })]);
  const dok = await doknr(rgnr);
  assert.ok(dok);
  assert.equal(pl.uploads, 1);
  assert.deepEqual(await belege(nr), [dok]);
  assert.deepEqual([feld(dok!, 1), feld(dok!, 4)], [nr, true]);
  assert.equal((await daten(301)).beleg_offen, undefined, 'erledigt');
  assert.equal((await sql`select status from tco.rgkopf where rgnr_txt = ${rgnr}`)[0].status, '4', 'bleibt bezahlt');
});

test('Paperless gestört: bleibt vorgemerkt, der Job versucht es nach einer Stunde wieder; schon hochgeladenes Dokument wird übernommen', async () => {
  const { rgnr, nr } = await vorkasse(302, true);
  pl.gestoert = true;
  const log: string[] = [];
  assert.equal(await zahlungsBelegeAblegen({ id: 302, log: (t) => log.push(t) }), 0);
  assert.match(log.join(), /2026_302 nicht als Beleg abgelegt/);
  assert.equal((await daten(302)).beleg_offen, true);
  pl.gestoert = false;
  assert.equal(await zahlungsBelegeAblegen(), 0, 'nicht vor Ablauf der Stunde');
  await sql`update tco.oz_zahlungen set daten = daten || '{"beleg_versuch": "2026-01-01T00:00:00Z"}' where id = 302`;
  // die Nummer kam beim ersten Hochladen zu spät: Das Dokument liegt schon in Paperless (daneben eines mit ähnlicher Nummer)
  pl.docs.set(400, { titel: 'Hallenrechnung 2026_3021', versionen: 0, notizen: [], felder: new Map(), typ: '11' });
  pl.docs.set(401, { titel: `Hallenrechnung ${rgnr}`, versionen: 0, notizen: [], felder: new Map(), typ: '11' });
  assert.equal(await zahlungsBelegeAblegen(), 1);
  assert.equal(pl.uploads, 1, 'nicht noch einmal hochgeladen');
  assert.deepEqual([await doknr(rgnr), await belege(nr)], [401, [401]]);
});

test('Ältere Buchung: „Fehlende Belege“ bietet ihre Rechnung an, ein Klick legt sie ab und ordnet sie zu; von selbst geschieht nichts', async () => {
  const { rgnr, nr } = await vorkasse(303, false);
  assert.equal(await zahlungsBelegeAblegen(), 0, 'nicht vorgemerkt – bleibt, wie es ist');
  let r = await call('GET', `${F}/belege/fehlend`);
  const b = r.body.buchungen.find((x: any) => x.internenr === nr);
  assert.deepEqual(b.rechnungen, [rgnr]);
  assert.equal(b.vorschlaege.length, 1);
  assert.deepEqual([b.vorschlaege[0].rgnr, b.vorschlaege[0].genau, b.vorschlaege[0].id < 0, b.vorschlaege[0].korrespondent], [rgnr, true, true, 'Philipp Muster']);
  r = await call('GET', `${F}/belege/rechnung/${rgnr}/pdf`);
  assert.equal(r.status, 200);
  assert.match(r.body, /^%PDF/);
  assert.equal(pl.uploads, 1, 'die Vorschau legt nichts ab');
  assert.equal((await call('GET', `${F}/belege/rechnung/2026_999/pdf`)).status, 404);
  r = await call('POST', `${F}/belege/rechnung`, { internenr: nr });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await belege(nr), [await doknr(rgnr)]);
  assert.equal((await call('GET', `${F}/belege/fehlend`)).body.buchungen.some((x: any) => x.internenr === nr), false);
});

test('Rechnung erst nach der Zahlung gedruckt: Das Dokument hängt sofort an der Buchung, nicht an einer stornierten', async () => {
  const { rgnr, nr } = await vorkasse(304, false);
  await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, soll, haben, belnr, gkonto, rgnr_txt)
            select '0000000390', konto, posnr, jahr, monat, datum, text, betrag, soll, haben, '390', gkonto, rgnr_txt from tco.fibuchungen where internenr = ${nr}`;
  await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, soll, haben, belnr, gkonto, storno_zu)
            select '0000000391', konto, posnr, jahr, monat, datum, text, betrag, haben, soll, '391', gkonto, '0000000390' from tco.fibuchungen where internenr = ${nr}`;
  const r = await call('POST', `/api/m/tco/halle/rechnungen/${rgnr}/drucken`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([await belege(nr), await belege('0000000390')], [[await doknr(rgnr)], []]);
});
