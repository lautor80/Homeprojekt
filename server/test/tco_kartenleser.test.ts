/**
 * Kartenzahlungen am Kartenleser über das Verrechnungskonto 1360 (31.12.2026): am Zahltag 1360 an 8005, mit der Auszahlung 1200 an 1360;
 * Clubhausabrechnung nach Zahltag, Bestand vor der Umstellung, Erstattung, Abbruch, Bankimport ohne Auszahlungsdaten.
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
const { umsaetzeBuchen } = await import('../../modules/tco/server/fi/buchen.js');
const { sumupErsatz, sumupVorbelegung } = await import('../../modules/tco/server/fi/sumup-auszahlung.js');
const { kartenleserBuchen } = await import('../../modules/tco/server/fi/kartenleser.js');
const { fehlendeBuchungen } = await import('../../modules/tco/server/fi/belegfehlt.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: `/api/m/tco${path}`, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const zahlung = (code: string, tag: string, betrag: number, weg = 'POS', status = 'SUCCESSFUL') =>
  sql`insert into tco.su_transaktionen (id, code, zeitpunkt, betrag, status, art, weg) values (${`t${code}`}, ${code}, ${`${tag}T18:00:00Z`}, ${betrag}, ${status}, 'PAYMENT', ${weg})`;
let a = 0;
const auszahlung = (code: string, tag: string, betrag: number, gebuehr = 0, nr: string | null = null) =>
  sql`insert into tco.su_auszahlungen (id, typ, code, datum, betrag, gebuehr, internenr) values (${`a${++a}`}, ${betrag < 0 ? 'REFUND_DEDUCTION' : 'PAYOUT'}, ${code}, ${tag}, ${betrag}, ${gebuehr}, ${nr})`;
const saldo = async (konto: string) => Number((await sql`select coalesce(sum(soll - haben), 0)::float8 as s from tco.fibuchungen where konto = ${konto}`)[0].s);
const belege = async (code: string) => (await sql`
  select b.konto, (b.soll - b.haben)::float8 as b, b.datum::text as tag, b.oz_art, z.referenz from tco.oz_zahlungen z join tco.fibuchungen b on b.internenr = z.internenr
   where z.transaktion = ${code} order by b.konto`).map((r) => [r.konto, Number(r.b), r.tag, r.oz_art]);
async function importieren(datum: string, betrag: number, v: Awaited<ReturnType<typeof sumupVorbelegung>>) {
  assert.ok(v, 'Vorschlag da');
  const [g] = await sql.begin((tx) => umsaetzeBuchen(tx as never, [{ konto: '1200', datum, text: 'SumUp Payments Auszahlung', betrag, positionen: v!.positionen.map((p) => ({ ...p, betrag: p.abzug ? -p.betrag : p.betrag })) }], 'Test'));
  return g;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  const res = await app.inject({ method: 'POST', url: '/api/setup', payload: { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' }, headers: { 'x-portal-request': '1' } });
  cookie = [res.headers['set-cookie']].flat().map((c) => String(c).split(';')[0]).join('; ');
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1200', 'Bank', 'BA'), ('1000', 'Kasse', 'KA'), ('1360', 'Geldtransit', 'BA'), ('4970', 'Gebühren', 'A2'),
    ('8003', 'Hallenmiete', 'C1'), ('8005', 'Clubheim', 'D1') on conflict do nothing`;
  await sql`update tco.verein set fi_bankkonten = '1200', fi_manuell_konten = '1000', ch_konto_einnahmen = '8005'`;
  await sql`update tco.oz_cfg set konto_sumup = '1360', kartenleser_ab = '2026-10-10' where id = 1`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Kartenzahlung am Zahltag 1360 an 8005; ausgezahlte, alte und online bezahlte bleiben unangetastet', async () => {
  await zahlung('NEU1', '2026-10-30', 50);
  await zahlung('NEU2', '2026-11-02', 30);
  await zahlung('ALT', '2026-09-01', 11); // vor dem Rückblick
  await zahlung('VOR', '2026-10-05', 12); await auszahlung('VOR', '2026-10-08', 12); // ausgezahlt vor der Umstellung, Beleg unbekannt
  await zahlung('GEB', '2026-10-09', 13); await auszahlung('GEB', '2026-10-12', 13, 0, '0000000001'); // Auszahlung schon gebucht
  await zahlung('ONL', '2026-11-01', 18);
  await zahlung('LINK', '2026-11-01', 9, 'ECOM'); // Zahlungslink: erst klären
  await zahlung('FAIL', '2026-11-01', 7, 'POS', 'FAILED');
  await sql`insert into tco.oz_zahlungen (token, referenz, anbieter, ziel, betrag, text, status, transaktion) values ('t', 'TCO-OZ-000900', 'SUMUP', 'GUTSCHEIN', 18, 'x', 'BEZAHLT', 'ONL')`;

  assert.deepEqual(await kartenleserBuchen(sql as never), { gebucht: 2, storniert: 0, fehler: [] });
  assert.deepEqual(await belege('NEU1'), [['1360', 50, '2026-10-30', 'ZAHLUNG'], ['8005', -50, '2026-10-30', null]]);
  assert.deepEqual([await saldo('1360'), await saldo('8005')], [80, -80]);
  assert.deepEqual(await kartenleserBuchen(sql as never), { gebucht: 0, storniert: 0, fehler: [] }, 'zweiter Lauf bucht nichts');

  const l = (await call('GET', '/fi/buchungen?konto=1360&von=2026-10-01&bis=2026-11-30')).body;
  assert.match(l.zeilen[0].text, /^TCO-KL-\d{6} Kartenzahlung Theke$/);
  assert.ok(l.zeilen.every((z: any) => z.online.offen));
  assert.deepEqual([l.onlineOffen.anzahl, l.onlineOffen.summe], [2, 80]);
  assert.equal((await fehlendeBuchungen(sql as never, { von: '2026-10-01', bis: '2026-11-30' })).anzahl, 0, 'kein fehlender Beleg');
});

test('Clubhaus und Onlinezahlungen: es zählt der Zahltag, auch vor der Auszahlung', async () => {
  const okt = (await call('GET', '/clubhaus/monat?jahr=2026&monat=10')).body, nov = (await call('GET', '/clubhaus/monat?jahr=2026&monat=11')).body;
  assert.deepEqual([okt.eingang.karte, okt.eingang.sonst, nov.eingang.karte], [50, 0, 30]);
  assert.deepEqual([nov.sumup.gebucht, nov.sumup.ausgezahlt], [30, 0]);
  const g = (await call('GET', '/clubhaus/geldeingang?jahr=2026&monat=10')).body;
  const k = g.karten.find((x: any) => x.code === 'NEU1');
  assert.deepEqual([k.tag, k.ausgezahlt, !!k.internenr], ['2026-10-30', null, true]);
  assert.ok(g.buchungen.every((b: any) => b.sumup));

  const alle = (await call('GET', '/zahlung/alle?von=2026-10-20&bis=2026-11-30')).body.zeilen;
  assert.equal(alle.filter((z: any) => z.code === 'NEU1').length, 1, 'steht nur einmal da');
  assert.equal(alle.find((z: any) => z.code === 'NEU1').fi, k.internenr);
  assert.equal(alle.find((z: any) => z.code === 'NEU1').zweck === 'KARTENLESER', false);
  assert.equal((await call('GET', '/zahlung/vorgaenge?von=2026-10-20&bis=2026-11-30')).status, 200);
});

test('Auszahlung gleicht jede Kartenzahlung auf 1360 aus, Erlös entsteht kein zweites Mal', async () => {
  await auszahlung('NEU1', '2026-11-04', 50, 0.7);
  await auszahlung('NEU2', '2026-11-04', 30, 0.3);
  const v = await sumupVorbelegung(sql as never, '2026-11-05', 79);
  assert.deepEqual(v!.positionen.map((p) => [p.gkonto, p.betrag, !!p.abzug]), [['1360', 50, false], ['1360', 30, false], ['4970', 1, true]]);
  assert.match(v!.herkunft, /Theke 80,00 €, Gebühren 1,00 €/);
  const g = await importieren('2026-11-05', 79, v);
  assert.deepEqual([await saldo('1360'), await saldo('8005'), await saldo('4970')], [0, -80, 1]);
  const l = (await call('GET', '/fi/buchungen?konto=1360&von=2026-10-01&bis=2026-11-30')).body;
  assert.deepEqual(l.zeilen.find((z: any) => z.datum === '2026-10-30').online.gegen, [g.internenr]);
  assert.equal((await call('GET', '/clubhaus/monat?jahr=2026&monat=10')).body.eingang.karte, 50, 'Abrechnung ändert sich durch die Auszahlung nicht');
  assert.equal((await call('GET', '/clubhaus/monat?jahr=2026&monat=11')).body.eingang.karte, 30);
  const a11 = (await call('GET', '/clubhaus/geldeingang?jahr=2026&monat=11')).body.auszahlungen;
  assert.deepEqual(a11, [{ tag: '2026-11-04', anzahl: 2, brutto: 80, gebuehr: 1, internenr: g.internenr }]);
});

test('PDF der Clubhausabrechnung: Seite 1 zum Unterschreiben, Einzahlungsübersicht ab Seite 2', async () => {
  await sql.begin((tx) => umsaetzeBuchen(tx as never, [{ konto: '1000', datum: '2026-10-15', text: 'Einzahlung Wirtin', betrag: 20, positionen: [{ gkonto: '8005', betrag: 20, text: 'Einzahlung Wirtin', rgnr: null }] }], 'Test'));
  assert.equal((await call('POST', '/clubhaus/berechnen', { jahr: 2026, monat: 11 })).status, 200);
  const res = await app.inject({ method: 'GET', url: '/api/m/tco/clubhaus/pdf?jahr=2026&monat=11', headers: { cookie } });
  assert.equal(res.statusCode, 200);
  if (process.env.PDF_ABLAGE) (await import('node:fs')).writeFileSync(process.env.PDF_ABLAGE, res.rawPayload);
  const { PDFDocument } = await import('pdf-lib');
  assert.equal((await PDFDocument.load(res.rawPayload)).getPageCount(), 2, 'auch bei wenigen Einzahlungen eine eigene Seite');
  await sql.begin(async (tx) => (await import('../../modules/tco/server/fi/buchen.js')).stornieren(tx as never, (await tx`select internenr from tco.fibuchungen where konto = '1000'`)[0].internenr as string, 'Test', 'Test'));
});

test('Erstattung mit einer späteren Auszahlung nimmt den Erlös auf 8005 zurück', async () => {
  await zahlung('R1', '2026-11-06', 40);
  await kartenleserBuchen(sql as never);
  await auszahlung('R1', '2026-11-10', 40, 0.5);
  await auszahlung('NEU2', '2026-11-10', -30);
  await importieren('2026-11-11', 9.5, await sumupVorbelegung(sql as never, '2026-11-11', 9.5));
  assert.deepEqual([await saldo('1360'), await saldo('8005')], [0, -90]);
  assert.equal((await call('GET', '/clubhaus/monat?jahr=2026&monat=11')).body.eingang.karte, 40, '30 + 40 − 30');
});

test('Abbruch bei SumUp vor der Auszahlung storniert die Buchung', async () => {
  await zahlung('AB', '2026-11-12', 25);
  assert.equal((await kartenleserBuchen(sql as never)).gebucht, 1);
  await sql`update tco.su_transaktionen set status = 'CANCELLED' where code = 'AB'`;
  assert.deepEqual(await kartenleserBuchen(sql as never), { gebucht: 0, storniert: 1, fehler: [] });
  assert.equal(await saldo('1360'), 0);
  assert.deepEqual(await kartenleserBuchen(sql as never), { gebucht: 0, storniert: 0, fehler: [] });
});

test('Bankimport ohne Auszahlungsdaten: Rest ist Gebühr; sind mehr offen, geht es auf 1360 statt auf den Erlös', async () => {
  await zahlung('E1', '2026-11-15', 60); await zahlung('E2', '2026-11-16', 40);
  await kartenleserBuchen(sql as never);
  const v = await sumupErsatz(sql as never, '2026-11-20', 98.5);
  assert.deepEqual(v!.positionen.map((p) => [p.gkonto, p.betrag, !!p.abzug]), [['1360', 60, false], ['1360', 40, false], ['4970', 1.5, true]]);
  const w = await sumupErsatz(sql as never, '2026-11-20', 59);
  assert.deepEqual(w!.positionen.map((p) => [p.gkonto, p.betrag]), [['1360', 59], ['4970', 0]]);
});

test('Verrechnungskonto fehlt: nichts gebucht, Grund im Ergebnis, nächster Lauf holt nach', async () => {
  await sql`update tco.oz_cfg set konto_sumup = '1399' where id = 1`;
  await zahlung('K1', '2026-11-25', 5);
  const r = await kartenleserBuchen(sql as never);
  assert.equal(r.gebucht, 0);
  assert.match(r.fehler[0], /Konto nicht im Kontenstamm: 1399/);
  assert.equal((await sql`select 1 from tco.oz_zahlungen where transaktion = 'K1'`).length, 0);
  await sql`update tco.oz_cfg set konto_sumup = '1360' where id = 1`;
  assert.equal((await kartenleserBuchen(sql as never)).gebucht, 1);
});
