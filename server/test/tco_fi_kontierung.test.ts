/**
 * Integrationstest „Kontierung ändern“ (Torsten, 27.12.2026): Gegenzeilen einer gebuchten Buchung ergänzen und ändern, nur bei
 * Soll = Haben, mit Grund und Änderungsbeleg; die Bankzeile bleibt. Anlass: Beleg 0000035228 aus der SAP-Übernahme.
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
const { restVon, zuSenden } = await import('../../modules/tco/web/fi/kontierung.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const F = '/api/m/tco/fi';
const NR = '0000035228';
const zeilen = async (nr: string) => (await sql`select konto, posnr, soll::float8 as soll, haben::float8 as haben, gkonto, text from tco.fibuchungen where internenr = ${nr} order by konto, posnr`)
  .map((z) => [z.konto, z.posnr, z.soll, z.haben, z.gkonto, z.text]);
const lesen = async (nr: string) => (await call('GET', `${F}/kontierung/${nr}`)).body;
const buchen = async (betrag: number, positionen: object[], datum = '2026-05-20', konto = '1000') => {
  const r = await call('POST', `${F}/buchen`, { konto, modus: 'manuell', umsaetze: [{ datum, text: 'Kasse', betrag, positionen }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.gebucht[0].internenr as string;
};
const alt = (konto: string, betrag: number, text: string, posnr = 0, gkonto = konto) => ({ zeile: { konto, posnr }, gkonto, betrag, text });
const neu = (gkonto: string, betrag: number, text = '') => ({ zeile: null, gkonto, betrag, text });

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1000', 'Kasse', 'BK'), ('1200', 'Volksbank', 'BA'), ('4270', 'Instandhaltung Freiplätze', null), ('4650', 'Bewirtungskosten', null), ('4900', 'Aufwendungen', null), ('4910', 'Porto', null), ('8003', 'Hallenmiete', null)`;
  await sql`insert into tco.fikontojahr (konto, jahr, aktiv) values ('4910', 2026, false)`;
  // wie aus SAP übernommen: 301,52 € von der Bank, nur 214,00 € kontiert, „erfasst von“ leer
  const z = (konto: string, soll: number, haben: number, gkonto: string, text: string) => ({ internenr: NR, konto, posnr: 0, jahr: 2026, monat: 5, datum: '2026-05-18', text, betrag: soll + haben, soll, haben, belnr: '399,000000', gkonto, projekt: 'P007' });
  await sql`insert into tco.fibuchungen ${sql([z('1200', 0, 301.52, '4650', 'Erstattung Auslagen'), z('4270', 203.4, 0, '1200', 'Holzstiele'), z('4650', 10.6, 0, '1200', 'Anteil 1. Preis')] as never)}`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Unvollständige Buchung: Rest in Liste und Dialog, Speichern nur bei Soll = Haben, Bankzeile und Anhänge bleiben', async () => {
  let r = await call('GET', `${F}/buchungen?von=2026-05-01&bis=2026-05-31&konto=1200`);
  assert.equal(r.body.zeilen[0].rest, -87.52);
  const d = await lesen(NR);
  assert.deepEqual([d.betrag, d.eingang, d.rest, d.gesperrt], [301.52, false, 87.52, null]);
  assert.deepEqual(d.positionen.map((p: any) => [p.konto, p.betrag, p.fest]), [['4270', 203.4, null], ['4650', 10.6, null]]);
  assert.ok(!d.konten.some((k: any) => k.konto === '1000'), 'Geldkonten nicht als Gegenkonto');

  const bestand = [alt('4270', 203.4, 'Holzstiele'), alt('4650', 10.6, 'Anteil 1. Preis')];
  const vorher = await zeilen(NR);
  const senden = (positionen: object[], mehr = {}) => call('POST', `${F}/kontierung`, { internenr: NR, stand: d.stand, grund: 'Belege fehlten', positionen, ...mehr });
  for (const [positionen, text, mehr] of [
    [bestand, /87,52 € sind noch offen/], [[...bestand, neu('4650', 87.53)], /0,01 € sind zu viel verteilt/], [[...bestand, neu('4650', 87.52)], /Grund/, { grund: ' ' }],
    [[...bestand, neu('', 87.52)], /Gegenkonto fehlt/], [[...bestand, neu('7777', 87.52)], /nicht im Kontenstamm/], [[...bestand, neu('4910', 87.52)], /nicht in Verwendung/],
    [[...bestand, neu('1000', 87.52)], /Geldkonto/], [[bestand[0], bestand[0]], /doppelt/], [[...bestand, neu('4650', 87.52)], /inzwischen geändert/, { stand: 'alt' }],
  ] as [object[], RegExp, object?][]) {
    r = await senden(positionen, mehr);
    assert.ok(r.status === 400 || r.status === 409, `${text}: ${JSON.stringify(r.body)}`);
    assert.match(JSON.stringify(r.body), text);
  }
  assert.deepEqual(await zeilen(NR), vorher, 'abgelehnt heißt: nichts geändert');

  r = await senden([...bestand, neu('4650', 73.87, 'EDEKA Schleifchen Open'), neu('4650', 13.65, 'EDEKA Schleifchen Open 2')]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await zeilen(NR), [
    ['1200', 0, 0, 301.52, '4650', 'Erstattung Auslagen'], ['4270', 0, 203.4, 0, '1200', 'Holzstiele'], ['4650', 0, 10.6, 0, '1200', 'Anteil 1. Preis'],
    ['4650', 1, 73.87, 0, '1200', 'EDEKA Schleifchen Open'], ['4650', 2, 13.65, 0, '1200', 'EDEKA Schleifchen Open 2'],
  ]);
  const [x] = await sql`select count(*) filter (where projekt = 'P007')::int as p, count(distinct belnr)::int as b, min(monat) as m from tco.fibuchungen where internenr = ${NR}`;
  assert.deepEqual([x.p, x.b, x.m], [5, 1, 5], 'Projekt, Belegnummer und Periode übernommen');
  r = await call('GET', `${F}/buchungen?von=2026-05-01&bis=2026-05-31&konto=1200`);
  assert.equal(r.body.zeilen[0].rest, 0);
  assert.equal(r.body.zeilen[0].letzteNotiz, 'Kontierung geändert: Belege fehlten');
});

test('Ändern, Konto wechseln und Entfernen stehen mit alt und neu im Änderungsbeleg; danach gilt der Schutz wieder', async () => {
  const nr = await buchen(-50, [{ gkonto: '4270', betrag: -30 }, { gkonto: '4650', betrag: -20 }]);
  const d = await lesen(nr);
  let r = await call('POST', `${F}/kontierung`, { internenr: nr, stand: d.stand, grund: 'Konto falsch', positionen: [alt('4270', 45, 'Kasse', 0, '4900'), alt('4650', 5, 'Bewirtung')] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await zeilen(nr), [['1000', 0, 0, 50, '4900', 'Kasse'], ['4650', 0, 5, 0, '1000', 'Bewirtung'], ['4900', 0, 45, 0, '1000', 'Kasse']], 'Verweis des Geldkontos folgt, weil 4270 entfallen ist');
  const beleg = await sql`select h.change_ind, i.field, i.old_value, i.new_value, h.reason from core.change_header h join core.change_item i on i.header_id = h.id
                           where h.object_type = 'FIBELEG' and h.object_key = ${nr} and h.table_name = 'tco.fibuchungen' and h.action = 'FI_KONTIERUNG'`;
  const da = (ind: string, feld: string, von: string | null, nach: string | null) => assert.ok(beleg.some((b) => b.change_ind === ind && b.field === feld && b.old_value === von && b.new_value === nach && b.reason === 'Konto falsch'), `${ind} ${feld} ${von} → ${nach}`);
  da('D', 'konto', '4270', null); da('I', 'konto', null, '4900'); da('U', 'soll', '20.00', '5.00');

  await assert.rejects(sql`update tco.fibuchungen set betrag = 1 where internenr = ${nr} and konto = '4900'`, /können nicht geändert werden/);
  await assert.rejects(sql`delete from tco.fibuchungen where internenr = ${nr} and konto = '4900'`, /können nicht gelöscht werden/);
  // auch mit der Ausnahme: nur diese Buchung, nie der Betrag des Geldkontos
  const mit = (fuer: string, f: (tx: typeof sql) => Promise<unknown>) => sql.begin(async (tx) => { await tx`select set_config('app.fi_kontierung', ${fuer}, true)`; await f(tx as unknown as typeof sql); });
  await assert.rejects(mit(nr, (tx) => tx`update tco.fibuchungen set haben = 1 where internenr = ${nr} and konto = '1000'`), /können nicht geändert werden/);
  await assert.rejects(mit(nr, (tx) => tx`delete from tco.fibuchungen where internenr = ${nr} and konto = '1000'`), /können nicht gelöscht werden/);
  await assert.rejects(mit(NR, (tx) => tx`update tco.fibuchungen set soll = 1 where internenr = ${nr} and konto = '4900'`), /können nicht geändert werden/);
  r = await call('POST', `${F}/kontierung`, { internenr: nr, stand: (await lesen(nr)).stand, grund: 'x', positionen: [alt('4650', 5, 'Bewirtung'), alt('4900', 45, 'Kasse')] });
  assert.match(r.body.message, /nichts geändert/);
});

test('Eingang mit Gebühr: Minus läuft gegen die Buchung', async () => {
  const nr = await buchen(100, [{ gkonto: '8003', betrag: 100 }]);
  const r = await call('POST', `${F}/kontierung`, { internenr: nr, stand: (await lesen(nr)).stand, grund: 'Gebühr', positionen: [alt('8003', 102, 'Kasse'), neu('4900', -2, 'Gebühr')] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await zeilen(nr)).map((z) => z.slice(0, 4)), [['1000', 0, 100, 0], ['4900', 0, 2, 0], ['8003', 0, 0, 102]]);
});

test('SumUp-Auszahlung der Theke: vertauschte Gebühr lässt sich korrigieren, Verknüpfung bleibt; beim Buchen fragt das Portal nach', async () => {
  const text = 'SUMUP LIMITED SUMUP PID1455131 PAYOUT 081226';
  const senden = (gebuehrGeprueft?: boolean) => call('POST', `${F}/buchen`, { konto: '1000', modus: 'manuell', umsaetze: [{ datum: '2026-05-21', text, betrag: 10.85, gebuehrGeprueft,
    positionen: [{ gkonto: '8003', betrag: 21.85 }, { gkonto: '4900', betrag: -11, text: 'SumUp Gebühren' }] }] });
  let r = await senden();
  assert.equal(r.status, 400); assert.match(r.body.message, /Gebühr von 11,00 € ist ungewöhnlich hoch für 21,85 €/);
  r = await senden(true);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const nr = r.body.gebucht[0].internenr as string;
  await sql`insert into tco.su_auszahlungen (id, typ, datum, betrag, gebuehr, internenr) values ('su-theke', 'PAYOUT', '2026-05-21', 11, 0.15, ${nr})`;
  const d = await lesen(nr);
  assert.equal(d.gesperrt, null);
  r = await call('POST', `${F}/kontierung`, { internenr: nr, stand: d.stand, grund: 'Gebühr und Umsatz vertauscht', positionen: [alt('8003', 11, text), alt('4900', -0.15, 'SumUp Gebühren')] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await zeilen(nr)).map((z) => z.slice(0, 4)), [['1000', 0, 10.85, 0], ['4900', 0, 0.15, 0], ['8003', 0, 0, 11]]);
  assert.equal((await sql`select internenr from tco.su_auszahlungen where id = 'su-theke'`)[0].internenr, nr);
});

test('Fest und gesperrt: Hallenrechnung, Umbuchung, Storno, Online-Zahlung, abgeschlossene Periode, fehlendes Recht', async () => {
  const rg = await buchen(60, [{ gkonto: '8003', betrag: 40 }, { gkonto: '4900', betrag: 20 }]);
  await sql`update tco.fibuchungen set rgnr_txt = '2026_001' where internenr = ${rg} and konto = '8003'`;
  let d = await lesen(rg);
  assert.equal(d.positionen.find((p: any) => p.konto === '8003').fest, 'Hallenrechnung 2026_001');
  let r = await call('POST', `${F}/kontierung`, { internenr: rg, stand: d.stand, grund: 'x', positionen: [alt('8003', 40, 'x'), alt('4900', 20, 'x')] });
  assert.match(r.body.message, /Zeile ist fest/);
  r = await call('POST', `${F}/kontierung`, { internenr: rg, stand: d.stand, grund: 'x', positionen: [alt('4900', 20, '', 0, '4650')] });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  const um = await buchen(-10, [{ gkonto: '1200', betrag: -10 }]);
  const st = await buchen(-10, [{ gkonto: '4900', betrag: -10 }]);
  const storno = (await call('POST', `${F}/storno`, { internenr: st, grund: 'Test' })).body.internenr;
  const su = await buchen(10, [{ gkonto: '8003', betrag: 10 }]);
  await sql`insert into tco.oz_zahlungen (token, referenz, anbieter, ziel, betrag, text, status, internenr) values ('tk', 'TCO-OZ-9', 'SUMUP', 'BUCHUNG', 10, 'Vorkasse', 'BEZAHLT', ${su})`;
  const zu = await buchen(-10, [{ gkonto: '4900', betrag: -10 }], '2026-04-10');
  await sql`insert into tco.fiperioden (jahr, monat) values (2026, 4)`;
  for (const [nr, text] of [[um, /Umbuchung/], [st, /storniert/], [storno, /selbst ein Storno/], [su, /Online-Zahlungen/], [zu, /abgeschlossen/]] as [string, RegExp][]) {
    d = await lesen(nr);
    assert.match(d.gesperrt ?? '', text);
    r = await call('POST', `${F}/kontierung`, { internenr: nr, stand: d.stand, grund: 'x', positionen: [neu('4650', 10)] });
    assert.equal(r.status, 400); assert.match(r.body.message, text);
  }

  const { hasPermission } = await import('../src/permissions.js');
  assert.equal(hasPermission(new Set(['tco.fi:buchen', 'tco.fi:storno', 'tco.fi:display']), 'tco.fi:kontieren'), false, 'das Buchungsrecht genügt nicht');
});

test('Rest im Dialog: Komma, feste Zeilen, zu viel verteilt', () => {
  const e = (eingabe: string) => ({ eingabe });
  assert.equal(restVon(301.52, [], [e('203,40'), e('10,60')]), 87.52);
  assert.equal(restVon(301.52, [{ betrag: 203.4 }], [e('10,60'), e('73,87'), e('13,65')]), 0);
  assert.equal(restVon(10, [], [e('12'), e('-1')]), -1);
  assert.deepEqual(zuSenden([{ zeile: null, gkonto: '4650', eingabe: '1.073,87', text: ' ' }]), [{ zeile: null, gkonto: '4650', betrag: 1073.87, text: null }]);
});
