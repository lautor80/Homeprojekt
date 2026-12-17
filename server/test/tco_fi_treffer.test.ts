/**
 * Trefferqualität der Kontierungsvorschläge im Bankimport (Issue #815): Einstufung übernommen/geändert, Statistik,
 * Speichern beim Buchen und Kennzeichnung „wird oft geändert“ im nächsten Import.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ergebnis, statistik } from '../../modules/tco/server/fi/treffer.js';

test('Übernommen = gleiche Gegenkonten und Rechnungen, Beträge zählen nicht', () => {
  const v = { konten: ['8005', '4970'], rechnungen: [] };
  assert.equal(ergebnis('SUMUP', v, { konten: ['4970', '8005'], rechnungen: [] }), 'UEBERNOMMEN');
  assert.equal(ergebnis('SUMUP', v, { konten: ['8005'], rechnungen: [] }), 'GEAENDERT');
  assert.equal(ergebnis('RECHNUNG_BETRAG', { konten: ['8003'], rechnungen: ['2026_001'] }, { konten: ['8003'], rechnungen: ['2026_002'] }), 'GEAENDERT');
  assert.equal(ergebnis(null, null, { konten: ['8100'], rechnungen: [] }), 'OHNE');
  assert.equal(ergebnis('HISTORIE_NAME', { konten: [], rechnungen: [] }, { konten: ['8100'], rechnungen: [] }), 'OHNE');
  assert.equal(ergebnis('UNBEKANNT', { konten: ['1'], rechnungen: [] }, { konten: ['1'], rechnungen: [] }), 'OHNE');
});

test('Statistik: Quote und auffällig ab Schwelle und Mindestanzahl', () => {
  const s = statistik([
    { quelle: 'HISTORIE_NAME', ergebnis: 'UEBERNOMMEN', anzahl: 3 }, { quelle: 'HISTORIE_NAME', ergebnis: 'GEAENDERT', anzahl: 3 },
    { quelle: 'SUMUP', ergebnis: 'UEBERNOMMEN', anzahl: 10 },
    { quelle: 'RECHNUNG_BETRAG', ergebnis: 'GEAENDERT', anzahl: 2 },
    { quelle: '', ergebnis: 'OHNE', anzahl: 7 },
  ], { schwelle: 30, mindest: 5 });
  assert.deepEqual(s.map((x) => [x.quelle, x.n, x.quote, x.auffaellig]), [
    ['HISTORIE_NAME', 6, 50, true], ['RECHNUNG_BETRAG', 2, 100, false], ['SUMUP', 10, 0, false],
  ]);
});

const url = process.env.TEST_DATABASE_URL;
const mitDb = !!url && /test/i.test(url.split('/').pop() ?? '');
if (mitDb) { process.env.DATABASE_URL = url; process.env.PORTAL_MODULES = 'tco'; }
const db = mitDb ? await import('../src/db.js') : null;
let app: Awaited<ReturnType<(typeof import('../src/app.js'))['buildApp']>> | undefined;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app!.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const F = '/api/m/tco/fi';

before(async () => {
  if (!db) return;
  const { migrate } = await import('../src/migrate.js');
  const { activeModules } = await import('../src/modules.js');
  const { buildApp } = await import('../src/app.js');
  await db.sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                       drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
});
after(async () => { await app?.close(); await db?.sql.end(); });

test('Buchen speichert die Trefferqualität, auffällige Quelle wird im Import gekennzeichnet', { skip: !mitDb }, async () => {
  const konten = 'KONTO;NAME;KENNZAHL\n1200;Girokonto;BA\n4970;Kosten Geldverkehr;\n8005;Clubheimerträge;\n8100;Spenden;\n';
  let r = await call('POST', '/api/m/tco/import/ausfuehren', { modus: 'neu', dateien: [{ name: 'ZTCO_FIKONTEN.CSV', data: b64(konten) }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await call('PUT', `${F}/treffer/cfg`, { schwelle: 50, mindest: 2 });

  const kopf = 'Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Saldo nach Buchung\n';
  const csv = kopf + '03.11.2026;03.11.2026;SumUp Payments;;Gutschrift;Auszahlung A;95,50;\n'
    + '04.11.2026;04.11.2026;SumUp Payments;;Gutschrift;Auszahlung B;80,00;\n' + '05.11.2026;05.11.2026;Fremd;;Gutschrift;Spende;10,00;\n';
  r = await call('POST', `${F}/bank/lesen`, { konto: '1200', data: b64(csv) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const umsatz = (x: any, konten: string[]) => ({
    datum: x.datum, text: x.buchungsText, betrag: x.betrag, positionen: konten.map((k, i) => ({ gkonto: k, betrag: i === 0 ? x.betrag : 0 })),
    vorschlag: { quelle: x.quelle, konten: x.positionen.map((p: any) => p.gkonto), rechnungen: [] },
  });
  const [a, bb, c] = r.body.umsaetze;
  assert.equal(a.quelle, 'SUMUP');
  // A übernommen (8005 + Gebühr 4970), B geändert (nur 8100), C ohne Vorschlag
  r = await call('POST', `${F}/buchen`, { konto: '1200', umsaetze: [
    { ...umsatz(a, ['8005', '4970']), positionen: [{ gkonto: '8005', betrag: 100 }, { gkonto: '4970', betrag: -4.5 }] },
    umsatz(bb, ['8100']), umsatz(c, ['8100']),
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', `${F}/treffer?von=2026-01-01&bis=2026-12-31`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ohne, 1);
  assert.deepEqual(r.body.quellen.map((q: any) => [q.quelle, q.n, q.uebernommen, q.geaendert, q.quote, q.auffaellig]), [['SUMUP', 2, 1, 1, 50, true]]);
  r = await call('GET', `${F}/treffer/details?von=2026-01-01&bis=2026-12-31&quelle=SUMUP`);
  assert.deepEqual(r.body.zeilen.map((z: any) => z.ergebnis), ['GEAENDERT', 'UEBERNOMMEN']);

  // nächster Import: SumUp-Vorschlag trägt den Hinweis (Daten der letzten 12 Monate – Datum relativ zu heute)
  const tag = new Date().toISOString().slice(0, 10).split('-').reverse().join('.');
  await db!.sql`update tco.fi_treffer set datum = current_date`;
  r = await call('POST', `${F}/bank/lesen`, { konto: '1200', data: b64(kopf + `${tag};${tag};SumUp Payments;;Gutschrift;Auszahlung C;50,00;\n`) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.umsaetze[0].herkunft, /wird oft geändert \(50 % von 2\)/);
});
