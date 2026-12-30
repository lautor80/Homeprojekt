/**
 * SumUp-Auszahlungen (20.12.2026): Sammelgutschrift im Bankimport in Theke, online und Gebühren aufteilen, Gebühren in der
 * App Zahlungen, Kontenfindung als eine Pflegestelle.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Abruf } from '../../modules/tco/server/zahlung/anbieter.js';

// Umgebung vor dem Laden der Module setzen (die Datenbankverbindung entsteht beim Import)
const url = process.env.TEST_DATABASE_URL;
const mitDb = !!url && /test/i.test(url.split('/').pop() ?? '');
if (mitDb) { process.env.DATABASE_URL = url; process.env.PORTAL_MODULES = 'tco'; }
const { aufteilen } = await import('../../modules/tco/server/fi/sumup-auszahlung.js');
const { sumupAuszahlungen } = await import('../../modules/tco/server/zahlung/anbieter.js');

const e = (code: string | null, betrag: number, gebuehr: number, typ = 'PAYOUT') => ({ typ, code, datum: '2026-12-15', betrag, gebuehr });

test('Aufteilung: amount brutto – Bank = Summe minus Gebühren, online-Anteil über bekannte Codes', () => {
  const a = aufteilen([e('T1', 20, 0.3), e('T2', 30, 0.45), e('ON1', 50, 0.75)], 98.5, new Set(['ON1']));
  assert.ok(a);
  assert.deepEqual([a!.brutto, a!.gebuehr, a!.online, a!.theke, a!.anzahl], [100, 1.5, 50, 50, 3]);
  assert.deepEqual(a!.onlineJe, [{ code: 'ON1', brutto: 50 }]);
});

test('Aufteilung: amount schon netto – Bank = Summe der Beträge, brutto = Betrag + Gebühr', () => {
  const a = aufteilen([e('T1', 19.7, 0.3), e('T2', 29.55, 0.45)], 49.25, new Set());
  assert.deepEqual([a!.brutto, a!.gebuehr, a!.online, a!.theke], [50, 0.75, 0, 50]);
});

test('Aufteilung: Abzug einer Erstattung mindert den Theke-Anteil; falscher Betrag → keine Aufteilung', () => {
  const a = aufteilen([e('T1', 40, 0.6), e('T9', -10, 0, 'REFUND_DEDUCTION')], 29.4, new Set());
  assert.deepEqual([a!.brutto, a!.abzuege, a!.theke], [40, 10, 30]);
  assert.equal(aufteilen([e('T1', 40, 0.6)], 41, new Set()), null);
  assert.equal(aufteilen([], 0, new Set()), null);
});

test('Aufteilung: Erstattung einer bekannten Online-Zahlung lässt den Theke-Anteil stehen', () => {
  const a = aufteilen([e('T1', 100, 1.5), e('ON1', 18, 0.5), e('ON1', -18, 0, 'REFUND_DEDUCTION'), e('T9', -10, 0, 'REFUND_DEDUCTION')], 88, new Set(['ON1']));
  assert.deepEqual([a!.brutto, a!.online, a!.abzuege, a!.theke], [118, 18, 28, 90]);
  assert.deepEqual(a!.onlineAbzugJe, [{ code: 'ON1', betrag: 18 }]);
});

test('Hinweis unter Abzugspositionen', async () => {
  const { abzugText } = await import('../../modules/tco/web/fi/positionen.js');
  const p = (betrag: number) => ({ gkonto: '8005', betrag, text: null, rgnr: null });
  const t = (v: number) => v.toFixed(2);
  assert.equal(abzugText(98, [p(100), p(-2)], 1, t), 'Wird abgezogen: Einzahlung 98.00 = 100.00 − 2.00');
  assert.equal(abzugText(98, [p(100), p(18), p(-18), p(-2)], 2, t), 'Wird von den Erlösen abgezogen: 18.00');
});

test('Zahlungen: Summen getrennt nach Halle, Theke und Sonstige', async () => {
  const { summen } = await import('../../modules/tco/server/zahlung/uebersicht.js');
  const z = (zweck: string, betrag: number, status = 'SUCCESSFUL') => ({ zweck, betrag, status, abgleich: 'ZUGEORDNET', gebuehr: null }) as never;
  const s = summen([z('BUCHUNG', 15), z('RECHNUNG', 30), z('THEKE', 12), z('OHNE', 8), z('OHNE', -2), z('GUTSCHEIN', 50), z('BUCHUNG', 99, 'FAILED')]);
  assert.deepEqual([s.halle, s.theke, s.sonstige, s.eingang, s.erstattet], [45, 18, 50, 115, 2]);
});

test('Payouts-API: Pfad, Zeitraum und Felder', async () => {
  const urls: string[] = [];
  const abruf: Abruf = async (u) => {
    urls.push(u);
    return { status: 200, text: async () => JSON.stringify([
      { id: 11, type: 'PAYOUT', amount: 20, fee: 0.3, date: '2026-12-15', currency: 'EUR', status: 'SUCCESSFUL', reference: 'R1', transaction_code: 'T1' },
      { id: 12, type: 'REFUND_DEDUCTION', amount: -5, fee: 0, date: '2026-12-15', status: 'SUCCESSFUL', transaction_code: 'T2' },
    ]) };
  };
  const l = await sumupAuszahlungen({ geheimnis: 'sup_sk_x', einstellungen: { merchant_code: 'M1' } } as never, { von: '2026-12-01', bis: '2026-12-20' }, abruf);
  assert.match(urls[0], /\/v1\.0\/merchants\/M1\/payouts\?start_date=2026-12-01&end_date=2026-12-20&format=json/);
  assert.deepEqual(l.map((x) => [x.id, x.typ, x.code, x.datum, x.betrag, x.gebuehr]), [['11', 'PAYOUT', 'T1', '2026-12-15', 20, 0.3], ['12', 'REFUND_DEDUCTION', 'T2', '2026-12-15', -5, 0]]);
});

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
const T = '/api/m/tco';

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

test('Kontenfindung pflegt Konten an ihrer Stelle, Bankimport teilt die SumUp-Gutschrift auf', { skip: !mitDb }, async () => {
  const konten = 'KONTO;NAME;KENNZAHL\n1200;Girokonto;BA\n1361;SumUp Verrechnung;\n4970;Kosten Geldverkehr;\n8003;Hallenmiete;\n8005;Clubheimerträge;\n8200;Getränke Theke;\n8300;Veranstaltungen;\n';
  let r = await call('POST', `${T}/import/ausfuehren`, { modus: 'neu', dateien: [{ name: 'ZTCO_FIKONTEN.CSV', data: b64(konten) }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // Kontenfindung: Vorgaben, Konto prüfen, in die Einstellung schreiben
  r = await call('GET', `${T}/fi/kontenfindung`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const z = (id: string) => r.body.zeilen.find((x: any) => x.id === id);
  assert.deepEqual([z('THEKE_KARTE').konto, z('SUMUP_GEBUEHR').konto, z('TEILNAHME').konto, z('PLATZ_ERLOES').konto], ['8005', '4970', '', '8003']);
  assert.equal(z('PLATZ_ERLOES').aenderbar, false, 'Platz bleibt fest 8003 bzw. am Produkt');
  assert.ok(r.body.konten.some((k: any) => k.konto === '8200'));
  r = await call('PUT', `${T}/fi/kontenfindung/THEKE_KARTE`, { konto: '9999' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /9999 gibt es im Kontenstamm nicht/);
  r = await call('PUT', `${T}/fi/kontenfindung/THEKE_KARTE`, { konto: '8200' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('PUT', `${T}/fi/kontenfindung/OZ_SUMUP`, { konto: '1361' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', `${T}/zahlung/einstellungen`);
  assert.equal(r.body.cfg.konto_sumup, '1361', 'Verrechnungskonto steht in der Online-Zahlung, keine Kopie');
  r = await call('PUT', `${T}/fi/kontenfindung/TEILNAHME`, { konto: '8300' });
  assert.equal(r.status, 200);
  r = await call('PUT', `${T}/fi/kontenfindung/PLATZ_ERLOES`, { konto: '8005' });
  assert.equal(r.status, 400, 'nur Anzeige');
  const { teilnahmeKonto } = await import('../../modules/tco/server/fi/kontenfindung-werte.js');
  assert.equal(await teilnahmeKonto(db!.sql as never, null), '8300');
  assert.equal(await teilnahmeKonto(db!.sql as never, '8005'), '8005', 'eigenes Konto der Veranstaltung geht vor');

  // Auszahlung vom 15.12.: Theke 20 + 30, online 50 (bekannte Online-Zahlung), Gebühren 1,50 → Bank 98,50 am 17.12.
  await db!.sql`insert into tco.su_auszahlungen (id, typ, code, datum, betrag, gebuehr) values
    ('1', 'PAYOUT', 'T1', '2026-12-15', 20, 0.3), ('2', 'PAYOUT', 'T2', '2026-12-15', 30, 0.45), ('3', 'PAYOUT', 'ON1', '2026-12-15', 50, 0.75)`;
  await db!.sql`insert into tco.oz_zahlungen (token, referenz, anbieter, ziel, betrag, text, status, transaktion)
                values ('tok', 'TCO-OZ-1', 'SUMUP', 'GUTSCHEIN', 50, 'Gutschein', 'BEZAHLT', 'ON1')`;
  const kopf = 'Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Saldo nach Buchung\n';
  // vorgemerkte Vorkasse (Halle, 8003) vom 16.12. – noch in keiner gespeicherten Auszahlung
  const [oz2] = await db!.sql`insert into tco.oz_zahlungen (token, referenz, anbieter, ziel, betrag, text, status, transaktion, bezahlt_am)
                values ('tok2', 'TCO-OZ-2', 'SUMUP', 'BUCHUNG', 15, 'Vorkasse', 'BEZAHLT', 'ON2', '2026-12-16T10:00:00Z') returning id`;
  await db!.sql`insert into tco.oz_vormerkung (oz_id, gkonto, betrag, text) values (${oz2.id}, '8003', 15, 'TCO-OZ-2 Hallenbuchung')`;
  const csv = kopf + '17.12.2026;17.12.2026;SumUp Payments;;Gutschrift;Auszahlung;98,50;\n' + '18.12.2026;18.12.2026;SumUp Payments;;Gutschrift;Auszahlung;12,00;\n'
    + '19.12.2026;19.12.2026;SumUp Payments;;Gutschrift;Auszahlung;40,00;\n';
  r = await call('POST', `${T}/fi/bank/lesen`, { konto: '1200', data: b64(csv) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [a, b, c] = r.body.umsaetze;
  assert.deepEqual(a.positionen.map((p: any) => [p.gkonto, p.betrag, !!p.abzug]), [['8200', 50, false], ['1361', 50, false], ['4970', 1.5, true]]);
  assert.match(a.herkunft, /SumUp-Auszahlung vom 15\.12\.2026 \(3 Zahlungen\)/);
  assert.equal(a.quelle, 'SUMUP');
  // ohne passende Auszahlung: alles auf den Theke-Erlös der Kontenfindung, Gebühr von Hand
  assert.deepEqual(b.positionen.map((p: any) => [p.gkonto, !!p.abzug]), [['8200', false], ['4970', true]]);
  assert.match(b.herkunft, /Auszahlung nicht gefunden/);
  // ohne Auszahlungsdaten, aber mit bekanntem Online-Anteil: Halle herausrechnen, Rest Theke, „bitte prüfen“
  assert.deepEqual(c.positionen.map((p: any) => [p.gkonto, p.betrag, !!p.abzug]), [['8200', 25, false], ['8003', 15, false], ['4970', 0, true]]);
  assert.match(c.herkunft, /nicht gefunden – Online-Zahlungen bis 18\.12\.2026 \(15,00 €\) herausgerechnet/);

  // App Zahlungen: Gebühr und Auszahlungstag je Zahlung
  await db!.sql`insert into tco.su_transaktionen (id, code, zeitpunkt, betrag, status, art, weg) values ('x1', 'T1', '2026-12-14T18:00:00Z', 20, 'SUCCESSFUL', 'PAYMENT', 'POS')`;
  r = await call('GET', `${T}/zahlung/alle?von=2026-12-14&bis=2026-12-14`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const t1 = r.body.zeilen.find((x: any) => x.code === 'T1');
  assert.deepEqual([t1.gebuehr, t1.ausgezahlt], [0.3, '2026-12-15']);
  assert.equal(r.body.summen.gebuehren, 0.3);
});

test('SumUp-Erstattung einer Vorkasse: Hallenmiete statt Theke, Teilbetrag, stornierte und vorgemerkte Zahlung, reine Online-Auszahlung', { skip: !mitDb }, async () => {
  const { sumupVorbelegung } = await import('../../modules/tco/server/fi/sumup-auszahlung.js');
  const { umsaetzeBuchen, stornieren } = await import('../../modules/tco/server/fi/buchen.js');
  const s = db!.sql;
  const buchen = (positionen: { gkonto: string; betrag: number }[], betrag: number) => s.begin(async (tx) =>
    (await umsaetzeBuchen(tx as never, [{ konto: '1361', datum: '2026-11-02', text: 'Online SumUp: Vorkasse Halle', betrag, positionen }], 'Test'))[0].internenr);
  let nr = 100;
  const zahlung = async (code: string, betrag: number, internenr: string | null) => {
    nr++;
    const [z] = await s`insert into tco.oz_zahlungen (token, referenz, anbieter, ziel, betrag, text, status, transaktion, internenr)
      values (${`t${nr}`}, ${`TCO-OZ-${nr}`}, 'SUMUP', 'BUCHUNG', ${betrag}, 'Vorkasse', 'BEZAHLT', ${code}, ${internenr}) returning id`;
    return z.id as number;
  };
  const auszahlung = async (tag: string, zeilen: [string, string, number, number][]) => {
    for (const [typ, code, betrag, gebuehr] of zeilen) {
      await s`insert into tco.su_auszahlungen (id, typ, code, datum, betrag, gebuehr) values (${`e${++nr}`}, ${typ}, ${code}, ${tag}, ${betrag}, ${gebuehr})`;
    }
  };
  const vorschlag = async (tag: string, betrag: number) => {
    const v = await sumupVorbelegung(s as never, tag, betrag, '1361');
    assert.ok(v);
    assert.equal(Math.round(v.positionen.reduce((x, p) => x + (p.abzug ? -p.betrag : p.betrag), 0) * 100), Math.round(betrag * 100), 'Summe = Gutschrift');
    return { pos: v.positionen.map((p) => [p.gkonto, p.betrag, !!p.abzug]), herkunft: v.herkunft };
  };

  // Zahlung sofort gebucht (1361 an 8003), Theke-Konto ist hier 8200
  await zahlung('V1', 18, await buchen([{ gkonto: '8003', betrag: 18 }], 18));
  await auszahlung('2026-11-03', [['PAYOUT', 'K1', 100, 1.5], ['PAYOUT', 'V1', 18, 0.5], ['REFUND_DEDUCTION', 'V1', -18, 0]]);
  const a = await vorschlag('2026-11-04', 98);
  assert.deepEqual(a.pos, [['8200', 100, false], ['1361', 18, false], ['8003', 18, true], ['4970', 2, true]]);
  assert.match(a.herkunft, /Erstattung online 18,00/);
  assert.doesNotMatch(a.herkunft, /bitte prüfen/);

  // Erstattung in einer späteren Auszahlung, Teilbetrag anteilig auf zwei Erlöskonten
  await zahlung('V2', 40, await buchen([{ gkonto: '8003', betrag: 30 }, { gkonto: '8005', betrag: 10 }], 40));
  await auszahlung('2026-11-12', [['PAYOUT', 'K2', 50, 1], ['REFUND_DEDUCTION', 'V2', -20, 0]]);
  assert.deepEqual((await vorschlag('2026-11-13', 29)).pos, [['8200', 50, false], ['8003', 15, true], ['8005', 5, true], ['4970', 1, true]]);

  // FI-Buchung schon storniert: der Erlös ist zurückgenommen, das Verrechnungskonto gleicht sich aus
  const st = await buchen([{ gkonto: '8003', betrag: 18 }], 18);
  await zahlung('V3', 18, st);
  await s.begin((tx) => stornieren(tx as never, st, 'erstattet', 'Test'));
  await auszahlung('2026-11-21', [['PAYOUT', 'K3', 60, 1], ['PAYOUT', 'V3', 18, 0.5], ['REFUND_DEDUCTION', 'V3', -18, 0]]);
  assert.deepEqual((await vorschlag('2026-11-22', 58.5)).pos, [['8200', 60, false], ['1361', 18, false], ['1361', 18, true], ['4970', 1.5, true]]);

  // vorgemerkt (Buchung erst mit der Auszahlung)
  const oz = await zahlung('V4', 18, null);
  await s`insert into tco.oz_vormerkung (oz_id, gkonto, betrag, text) values (${oz}, '8003', 18, 'TCO-OZ-4 Vorkasse')`;
  await auszahlung('2026-10-03', [['PAYOUT', 'K4', 60, 1], ['PAYOUT', 'V4', 18, 0.5], ['REFUND_DEDUCTION', 'V4', -18, 0]]);
  assert.deepEqual((await vorschlag('2026-10-04', 58.5)).pos, [['8200', 60, false], ['8003', 18, false], ['8003', 18, true], ['4970', 1.5, true]]);

  // nur Online-Zahlungen ausgezahlt: keine Theke-Position mit 0 €
  await zahlung('V5', 18, await buchen([{ gkonto: '8003', betrag: 18 }], 18));
  await auszahlung('2026-10-13', [['PAYOUT', 'V5', 18, 0.5]]);
  assert.deepEqual((await vorschlag('2026-10-14', 17.5)).pos, [['1361', 18, false], ['4970', 0.5, true]]);

  // Verrechnungskonto nach der Buchung umgestellt (hier auf die Hallenmiete): ausgeglichen wird das gebuchte Konto
  await zahlung('V6', 18, await buchen([{ gkonto: '8003', betrag: 18 }], 18));
  await auszahlung('2026-09-13', [['PAYOUT', 'V6', 18, 0.5]]);
  const u = await sumupVorbelegung(s as never, '2026-09-14', 17.5, '8003');
  assert.deepEqual(u?.positionen.map((p) => [p.gkonto, p.betrag, !!p.abzug]), [['1361', 18, false], ['4970', 0.5, true]]);

  // Verrechnungskonto steht (Altbestand) auf dem Erlöskonto: ausgeglichen wird trotzdem das Konto der ursprünglichen Buchung
  const alt = await sumupVorbelegung(s as never, '2026-10-14', 17.5, '8003');
  assert.deepEqual(alt!.positionen.map((p) => [p.gkonto, p.betrag]), [['1361', 18], ['4970', 0.5]]);
});
