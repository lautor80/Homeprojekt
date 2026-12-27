/**
 * Kontoblätter (FI-Belege und Kassenprüfung): Einzelposten je Konto mit Saldo und Gegenkonten, Vorzeichen je Kontoart,
 * Zeitraum Geschäftsjahr/Monat, einzelne/alle Konten, beide PDF-Fassungen und die Leserechte beider Apps.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { PDFDocument } = await import('pdf-lib');
const { blaetterBilden, blaetterLesen, blattArt, blattZeitraum } = await import('../../modules/tco/server/fi/kontoblatt.js');
const { kontoblattPdf, blattDatei } = await import('../../modules/tco/server/fi/kontoblatt-pdf.js');
const { DB, vereinLesen } = await import('../../modules/tco/server/verein.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((x) => x.split(';')[0]).join('; ');
    const typ = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, typ, datei: decodeURIComponent(String(res.headers['content-disposition'] ?? '')), body: typ.includes('json') ? JSON.parse(res.body) : null, roh: res.rawPayload };
  };
}
const admin = client();
const TCO = '/api/m/tco';

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1000', 'Kasse', 'BA'), ('1200', 'Bank', 'BA'), ('4970', 'Gebühren', 'A2'), ('8003', 'Hallenmiete', 'C1'), ('8005', 'Theke', 'D1')
            on conflict (konto) do update set name = excluded.name, kennzahl = excluded.kennzahl`;
  await sql`insert into tco.fibankab (jahr, konto, anfangsbestand) values (2025, '1200', 1000), (2025, '1000', 50)`;
  const b = (nr: string, konto: string, pos: number, tag: string, soll: number, haben: number, storno: string | null = null) =>
    sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, soll, haben, storno_zu)
        values (${nr}, ${konto}, ${pos}, 2025, ${Number(tag.slice(0, 2))}, ${`2025-${tag}`}, ${`Buchung ${nr}`}, ${soll || haben}, ${soll || null}, ${haben || null}, ${storno})`;
  await b('0000000001', '1200', 0, '01-10', 40, 0); await b('0000000001', '8003', 0, '01-10', 0, 40);
  // Auszahlung auf mehrere Konten, Gebühr abgezogen
  await b('0000000002', '1200', 0, '02-05', 95, 0); await b('0000000002', '4970', 0, '02-05', 5, 0);
  await b('0000000002', '8003', 0, '02-05', 0, 60); await b('0000000002', '8005', 0, '02-05', 0, 40);
  // Erstattung: Soll auf dem Einnahmekonto mindert die Einnahmen
  await b('0000000003', '1200', 0, '02-28', 0, 10); await b('0000000003', '8003', 0, '02-28', 10, 0);
  await b('0000000004', '1200', 0, '03-01', 20, 0); await b('0000000004', '8005', 0, '03-01', 0, 20);
  await b('0000000005', '1200', 0, '03-02', 0, 20, '0000000004'); await b('0000000005', '8005', 0, '03-02', 20, 0, '0000000004');
});
after(async () => { await app?.close(); await sql.end(); });

test('Zeitraum und Kontoart', () => {
  assert.deepEqual(blattZeitraum(2028, 2), { von: '2028-02-01', bis: '2028-02-29' });
  assert.deepEqual(blattZeitraum(2026, 12), { von: '2026-12-01', bis: '2026-12-31' });
  assert.deepEqual(blattZeitraum(2026, null), { von: '2026-01-01', bis: '2026-12-31' });
  assert.deepEqual([blattArt('1200', 'BA'), blattArt('8003', null), blattArt('8012', 'A1'), blattArt('4970', null), blattArt('1360', null)], ['geld', 'einnahme', 'einnahme', 'ausgabe', 'sonst']);
  assert.deepEqual(blaetterBilden(['8003'], [], new Map(), new Map())[0], { konto: '8003', name: '', art: 'einnahme', start: 0, posten: [], soll: 0, haben: 0, ende: 0 });
});

test('Geschäftsjahr, alle Konten: Bestand, Saldo, Vorzeichen, Gegenkonten, Soll = Haben', async () => {
  const b = await blaetterLesen(DB, { jahr: 2025, monat: null, konten: [] });
  assert.deepEqual(b.konten.map((k) => [k.konto, k.start, k.ende]), [['1000', 50, 50], ['1200', 1000, 1125], ['4970', 0, 5], ['8003', 0, 90], ['8005', 0, 40]], 'Kasse ohne Buchung, aber mit Bestand');
  assert.equal(b.buchungen, 5);
  const s = (f: 'soll' | 'haben') => b.konten.reduce((x, k) => x + k[f], 0);
  assert.equal(s('soll'), s('haben'));
  const halle = b.konten.find((k) => k.konto === '8003')!;
  assert.deepEqual(halle.posten.map((p) => [p.datum, p.wert, p.saldo]), [['2025-01-10', 40, 40], ['2025-02-05', 60, 100], ['2025-02-28', -10, 90]]);
  const bank = b.konten.find((k) => k.konto === '1200')!;
  assert.deepEqual(bank.posten[1].gegen.map((g) => [g.konto, g.soll, g.haben]), [['4970', 5, 0], ['8003', 0, 60], ['8005', 0, 40]]);
  assert.deepEqual(bank.posten.slice(3).map((p) => [p.storniert, p.storno]), [[true, false], [false, true]]);
});

test('Monat und einzelne Konten: Stand davor wird vorgetragen, das Folgejahr übernimmt nur Geldkonten', async () => {
  const b = await blaetterLesen(DB, { jahr: 2025, monat: 2, konten: ['8003', '1200'] });
  assert.deepEqual(b.konten.map((k) => [k.konto, k.start, k.posten.length, k.ende]), [['1200', 1040, 2, 1125], ['8003', 40, 2, 90]]);
  assert.equal(b.konten[0].posten[0].gegen.length, 3, 'Gegenkonten auch von nicht gewählten Konten');
  const n = await blaetterLesen(DB, { jahr: 2026, monat: null, konten: ['1200', '8003'] });
  assert.deepEqual(n.konten.map((k) => [k.konto, k.start, k.ende]), [['1200', 1125, 1125], ['8003', 0, 0]]);
});

test('PDF: Hochformat kompakt, Querformat ausführlich, lange Konten laufen auf Folgeseiten', async () => {
  const v = await vereinLesen();
  const b = await blaetterLesen(DB, { jahr: 2025, monat: null, konten: [] });
  const kompakt = await PDFDocument.load(await kontoblattPdf(v, b, 'kompakt'));
  assert.ok(kompakt.getPage(0).getHeight() > kompakt.getPage(0).getWidth());
  const lang = await PDFDocument.load(await kontoblattPdf(v, b, 'ausfuehrlich'));
  assert.ok(lang.getPage(0).getWidth() > lang.getPage(0).getHeight());
  assert.equal(lang.getPageCount(), 1 + b.konten.length, 'Übersicht und je Konto eine Seite');
  const bank = b.konten[1];
  const viele = { ...b, konten: [{ ...bank, posten: Array.from({ length: 200 }, () => bank.posten[1]) }] };
  assert.ok((await PDFDocument.load(await kontoblattPdf(v, viele, 'ausfuehrlich'))).getPageCount() > 5);
  assert.equal(blattDatei(b, 'kompakt'), 'Kontoblaetter_2025_alle_kompakt.pdf');
});

test('Schnittstellen in FI-Belegen und Kassenprüfung mit Rechten', async () => {
  for (const basis of [`${TCO}/fi`, `${TCO}/kassenpruefung`]) {
    const a = await admin('GET', `${basis}/kontoblaetter?jahr=2025&monat=`);
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.deepEqual(a.body.jahre, [2025]);
    assert.deepEqual(a.body.konten.map((k: { konto: string; posten: number }) => [k.konto, k.posten]), [['1200', 5], ['4970', 1], ['8003', 3], ['8005', 3]]);
    const p = await admin('GET', `${basis}/kontoblaetter/pdf?jahr=2025&monat=2&konten=8003,1200&fassung=ausfuehrlich`);
    assert.equal(p.status, 200);
    assert.equal(p.typ, 'application/pdf');
    assert.match(p.datei, /Kontoblaetter_2025-02_1200-8003_ausfuehrlich\.pdf/);
    assert.equal(p.roh.subarray(0, 5).toString(), '%PDF-');
    assert.equal((await admin('GET', `${basis}/kontoblaetter/pdf?jahr=2025&monat=13`)).status, 400);
    assert.equal((await client()('GET', `${basis}/kontoblaetter/pdf?jahr=2025`)).status, 401);
  }
});
