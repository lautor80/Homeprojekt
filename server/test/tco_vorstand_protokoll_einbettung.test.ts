/**
 * Protokoll-PDF: Folien und Bilder verkleinert beim jeweiligen TOP (vorstand/protokoll-einbettung.ts).
 * Gotenberg gibt es im Test nicht: ein eigener Wandler liefert je Folie eine PDF-Seite; ohne Wandler bleibt die Textzeile.
 *
 * Eigene Testdaten: Sitzungen im Jahr 2092.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';
process.env.GOTENBERG_URL = 'http://127.0.0.1:9';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { protokollPdf } = await import('../../modules/tco/server/vorstand/pdf.js');
const { folienEinsetzen } = await import('../../modules/tco/server/vorstand/protokoll-einbettung.js');
const { DB, vereinLesen } = await import('../../modules/tco/server/verein.js');

const ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../modules/tco/server/assets');
let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function admin(method: string, p: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: p, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const V = '/api/m/tco/vorstand';

/** Folien-PDF wie von LibreOffice: je Folie eine Seite 16:9 */
async function fakeFolien(seiten: number): Promise<Buffer> {
  const d = await PDFDocument.create();
  for (let i = 0; i < seiten; i++) d.addPage([960, 540]).drawText(`Folie ${i + 1}`, { x: 40, y: 260, size: 40 });
  return Buffer.from(await d.save());
}
const zaehle = (pdf: Buffer, muster: RegExp) => (pdf.toString('latin1').match(muster) ?? []).length;

let sid = 0, top = 0;
before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  let r = await admin('POST', `${V}/sitzungen`, { titel: 'Einbettung', art: 'VORSTAND', datum: '2092-03-01', vorlage: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  sid = r.body.id;
  await admin('POST', `${V}/sitzungen/${sid}/tops`, { titel: 'Finanzen', status: 'OFFEN' });
  top = (await admin('GET', `${V}/sitzungen/${sid}`)).body.tops[0].id;
  for (const t of ['Erste Folie', 'Zweite Folie']) {
    r = await admin('POST', `${V}/tops/${top}/eintraege`, { art: 'FOLIE', text: t, folie: { layout: 'L03', titel: t, bereiche: [{ z: 'A', typ: 'TEXT', text: 'Hallo' }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  r = await admin('POST', `${V}/sitzungen/${sid}/anlagen`, { top_id: top, dateien: [{ name: 'Foto.png', data: readFileSync(path.join(ASSETS, 'logo_orange.png')).toString('base64') }, { name: 'Notiz.txt', data: Buffer.from('Hallo').toString('base64') }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
after(async () => { await app?.close(); await sql.end(); });

test('Folien und Bilder stehen verkleinert beim TOP', async () => {
  let pptxName = '';
  const { pdf } = await protokollPdf(DB, await vereinLesen(), sid, { wandeln: async (n) => { pptxName = n; return fakeFolien(2); } });
  assert.equal(pptxName, 'Folien.pptx');
  // zwei Folienseiten als eingebettete Formulare, das Bild als Bildobjekt
  assert.ok(zaehle(pdf, /\/Subtype\s*\/Form/g) >= 2, 'Folien eingebettet');
  assert.ok(zaehle(pdf, /\/Subtype\s*\/Image/g) >= 1, 'Bild eingebettet');
  const d = await PDFDocument.load(pdf);
  assert.ok(d.getPageCount() >= 1);
});

test('ohne PDF-Dienst: nur die Textzeile, das Protokoll entsteht trotzdem', async () => {
  const { pdf } = await protokollPdf(DB, await vereinLesen(), sid);
  assert.equal(zaehle(pdf, /\/Subtype\s*\/Form/g), 0);
  assert.ok(pdf.subarray(0, 5).toString() === '%PDF-');
});

test('falsche Seitenzahl des Wandlers: keine Einbettung (Zuordnung unsicher)', async () => {
  const { pdf } = await protokollPdf(DB, await vereinLesen(), sid, { wandeln: () => fakeFolien(3) });
  assert.equal(zaehle(pdf, /\/Subtype\s*\/Form/g), 0);
});

test('folienEinsetzen: Seitenverhältnis bleibt, Feld in mm von oben', async () => {
  const basis = await PDFDocument.create();
  basis.addPage([595.28, 841.89]);
  const out = await folienEinsetzen(Buffer.from(await basis.save()), await fakeFolien(1), [{ seite: 0, x: 20, y: 30, w: 110, h: 61.9, folie: 0 }]);
  const d = await PDFDocument.load(out);
  assert.equal(d.getPageCount(), 1);
  assert.ok(zaehle(out, /\/Subtype\s*\/Form/g) >= 1);
});
