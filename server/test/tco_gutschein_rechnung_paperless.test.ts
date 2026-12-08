/**
 * Integrationstest „Rechnung zur Gutschein-Bestellung in Paperless“ (Paperless-Attrappe): Die Rechnung im Hintergrund wird bei
 * der Bestellung wie eine Hallenrechnung abgelegt (Kontext Hallenrechnung, Felder Betrag und DOKID, Dokumentnummer an der
 * Rechnung); beim Zahlungseingang keine neue Version, aber Belegnummer und SAP; Storno schreibt die Begründung als Notiz und
 * setzt SAP = true.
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
const { rechnungsNummern } = await import('../../modules/tco/server/fi/abgleich.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body };
  };
}
const admin = client();
let gustav: ReturnType<typeof client>;
const G = '/api/m/tco/gutscheine';
const GUSTAV = '0000000892';


// ---- Paperless-Attrappe: Dokumente mit Versionen, Notizen und Custom Fields
const FELDER = [{ id: 1, name: 'Belegnummer', data_type: 'string' }, { id: 3, name: 'Betrag', data_type: 'monetary' }, { id: 4, name: 'SAP', data_type: 'boolean' }, { id: 5, name: 'DOKID', data_type: 'string' }];
const pl = { docs: new Map<number, { titel: string; versionen: number; notizen: string[]; felder: Map<number, unknown>; typ: unknown }>(), next: 500, uploads: 0 };
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8');
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const u = req.url ?? '';
    if (req.headers.authorization !== 'Token geheim') return send(401, {});
    let m: RegExpExecArray | null;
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

const gs = async (id: number) => (await sql`select status, adrnr, bezahlt_am::text as bezahlt_am, rgnr_txt, zahlart from tco.gs_gutscheine where id = ${id}`)[0];
const rg = async (rgnr: string) => (await sql`select status, betrag::float8 as betrag, zahlart, adrnr from tco.rgkopf where rgnr_txt = ${rgnr}`)[0];
/** Zahlung buchen wie der Bankimport mit erkannter Rechnung: Position auf dem Erlöskonto mit Rechnungsbezug */
const zahlung = (rgnr: string | null, betrag: number, gkonto: string) => admin('POST', '/api/m/tco/fi/buchen', {
  konto: '1200', modus: 'manuell',
  umsaetze: [{ datum: new Date().toISOString().slice(0, 10), text: `Überweisung ${rgnr ?? ''}`, betrag, positionen: [{ gkonto, betrag, text: null, rgnr }] }],
});

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`update tco.verein set name = 'Tennisclub Oberthal e.V.', iban = 'DE70591900000401239006', bic = 'SABADE5S', fi_manuell_konten = '1200' where id = 1`;
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1200', 'Bank', 'BA'), ('8011', 'Gutscheine', null), ('8012', 'Zehnerkarten', null) on conflict do nothing`;
  await sql`update tco.gs_cfg set konto = '8011' where id = 1`;
  await sql`update tco.produkte set erloeskonto = '8012' where prod_key = (select zehnerkarte_prod_key from tco.gs_cfg where id = 1)`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${GUSTAV}, 'Gustav', 'Besteller', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${GUSTAV}) on conflict do nothing`;
  assert.equal((await admin('POST', '/api/admin/users', { username: 'pl-gustav', displayName: 'pl-gustav', password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${GUSTAV} from core.users where username = 'pl-gustav'`;
  assert.equal((await admin('PUT', '/api/verbindungen/paperless', { url: `http://127.0.0.1:${port}`, geheimnis: 'geheim' })).status, 200);
  await sql`update tco.verein set fi_feld_beleg = 'Belegnummer', fi_feld_sap = 'SAP' where id = 1`;
  gustav = client();
  assert.equal((await gustav('POST', '/api/auth/login', { username: 'pl-gustav', password: 'start-passwort' })).status, 200);
  assert.equal((await gustav('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
});
after(async () => { await app?.close(); await sql.end(); server.close(); });


test('Bestellung: Rechnung sofort wie eine Hallenrechnung in Paperless (Typ, Betrag, DOKID); Zahlung ohne neue Version, mit Belegnummer und SAP', async () => {
  let r = await gustav('POST', `${G}/meine/bestellen`, { art: 'STUNDEN', fuer: 'Heidi', von: 'Gustav' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rgnr = r.body.ueberweisung.rgnr as string;
  const [k] = await sql`select doknr, gedruckt::text as gedruckt, status from tco.rgkopf where rgnr_txt = ${rgnr}`;
  assert.ok(k.doknr, 'Dokumentnummer an der Rechnung');
  assert.deepEqual([k.status, k.gedruckt], ['3', new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' })], 'bleibt versendet, Druckdatum gesetzt');
  const doc = Number(k.doknr);
  const d = pl.docs.get(doc)!;
  assert.equal(pl.uploads, 1);
  assert.equal(String(d.typ), '11', 'Dokumenttyp Hallenrechnung');
  assert.equal(d.titel, `Hallenrechnung ${rgnr}`);
  assert.deepEqual([feld(doc, 3), feld(doc, 5)], ['EUR120.00', rgnr], 'Betrag und DOKID gefüllt');
  assert.equal(feld(doc, 4) ?? null, null, 'SAP noch leer – offener Beleg');

  r = await zahlung(rgnr, 120, '8012');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(d.versionen, 0, 'keine neue Version bei der Zahlung');
  assert.equal(pl.uploads, 1);
  assert.equal(feld(doc, 4), true, 'SAP gesetzt');
  assert.ok(feld(doc, 1), 'Belegnummer gemeldet');
});

test('Storno: Begründung als Notiz am Paperless-Dokument, SAP = true; ohne Paperless-Dokument bleibt es still', async () => {
  let r = await gustav('POST', `${G}/meine/bestellen`, { art: 'WERT', wert: 30 });
  const id = r.body.gekauft[0].id, rgnr = r.body.ueberweisung.rgnr as string;
  const doc = Number((await sql`select doknr from tco.rgkopf where rgnr_txt = ${rgnr}`)[0].doknr);
  assert.deepEqual([feld(doc, 3), feld(doc, 4) ?? null], ['EUR30.00', null]);
  r = await admin('POST', `${G}/${id}/storno`, { grund: 'Kunde hat es sich anders überlegt' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.warnungen, []);
  const n = pl.docs.get(doc)!.notizen;
  assert.equal(n.length, 1);
  assert.match(n[0], /^Gutschein G-\d{4}-\d{3} storniert am \d{2}\.\d{2}\.\d{4} durch .+\. Begründung: Kunde hat es sich anders überlegt$/);
  assert.equal(feld(doc, 4), true, 'SAP = true, kein Vorschlag mehr');
  assert.equal(feld(doc, 3), 'EUR30.00', 'übrige Felder bleiben');

  // von Hand ausgestellter Gutschein ohne Rechnung: Storno ohne Paperless
  const a = await admin('POST', G, { art: 'WERT', wert: 10, preis: 10 });
  r = await admin('POST', `${G}/${a.body.id}/storno`, { grund: 'Test' });
  assert.deepEqual([r.status, r.body.warnungen], [200, []]);
});
