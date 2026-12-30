/**
 * Online-Zahlungen als einzelne Posten auf dem Verrechnungskonto 1360 (30.12.2026): Auszahlung mit mehreren Vorkassen, Nachbuchen im
 * Bankimport, abgeschlossene Periode, Erstattung, Storno, Anzeige der Posten und Umstellung der bisherigen Buchungen.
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
const { umsaetzeBuchen, stornieren } = await import('../../modules/tco/server/fi/buchen.js');
const { sumupVorbelegung } = await import('../../modules/tco/server/fi/sumup-auszahlung.js');
const { onlineUmstellen } = await import('../../modules/tco/server/fi/online-umstellung.js');
const { zahlungsUmsaetze } = await import('../../modules/tco/server/fi/onlineposten.js');
const { onlineOffen, onlineStand } = await import('../../modules/tco/server/fi/onlinestand.js');
type Umsatz = Parameters<typeof umsaetzeBuchen>[1][number];

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}

const buchen = async (...u: Umsatz[]) => await sql.begin((tx) => umsaetzeBuchen(tx as never, u, 'Test'));
const saldo = async (konto: string) => Number((await sql`select coalesce(sum(soll - haben), 0)::float8 as s from tco.fibuchungen where konto = ${konto}`)[0].s);
/** Summe der bezahlten Online-Zahlungen, die noch in keiner gebuchten Auszahlung stecken (unabhängig von FI gerechnet) */
const offenBezahlt = async () => Number((await sql`
  select coalesce(sum(z.betrag), 0)::float8 as s from tco.oz_zahlungen z where z.status = 'BEZAHLT'
     and not exists (select 1 from tco.su_auszahlungen a where a.code = z.transaktion and a.typ = 'PAYOUT' and a.internenr is not null)`)[0].s);
const zeilen = async (nr: string, konto?: string) => (await sql`
  select konto, (soll - haben)::float8 as b, nullif(trim(rgnr_txt), '') as rg, oz_art, text, datum::text as datum from tco.fibuchungen
   where internenr = ${nr} and (${konto ?? null}::text is null or konto = ${konto ?? null}) order by konto, rgnr_txt nulls last, posnr`).map((r) => ({ ...r, b: Number(r.b) })) as unknown as { konto: string; b: number; rg: string | null; oz_art: string | null; text: string; datum: string }[];
const notiz = async (nr: string) => (await sql`select notiz from tco.finotiz where internenr = ${nr}`).map((r) => r.notiz as string).join(' | ');
const rgStatus = async (rg: string) => (await sql`select status from tco.rgkopf where rgnr_txt = ${rg}`)[0].status as string;
const einbuchung = async (id: number) => (await sql`select distinct b.internenr from tco.fibuchungen b where b.oz_id = ${id} and b.oz_art = 'ZAHLUNG' and b.storno_zu is null`).map((r) => r.internenr as string);

let n = 0;
interface Zahlung { id: number; ref: string; code: string; rgnr: string; betrag: number }
/** bezahlte Vorkasse mit Rechnung; `art`: eingebucht wie bei jeder neuen Zahlung, nur vorgemerkt (frühere Einstellung) oder gar nicht */
async function zahlung(betrag: number, tag: string, art: 'GEBUCHT' | 'VORGEMERKT' | 'KLAERUNG'): Promise<Zahlung> {
  n++;
  const z = { ref: `TCO-OZ-${String(n).padStart(6, '0')}`, code: `TX${n}`, rgnr: `2026_${600 + n}`, betrag };
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, waers, status, versendet, doknr) values (${z.rgnr}, 2026, ${600 + n}, ${`GAST ${n}`}, ${betrag}, 'EUR', ${art === 'VORGEMERKT' ? '4' : '3'}, ${tag}, ${String(9000 + n)})`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, dauer, preis, description, erloeskonto) values (${z.rgnr}, 1, '1', ${betrag}, 'Halle', '8003')`;
  const [{ id }] = await sql`insert into tco.oz_zahlungen (id, token, referenz, anbieter, ziel, bezug, betrag, name, text, status, transaktion, bezahlt_am)
    values (${n}, ${`tok${n}`}, ${z.ref}, 'SUMUP', 'RECHNUNG', ${z.rgnr}, ${betrag}, ${`Gast ${n}`}, 'Halle', 'BEZAHLT', ${z.code}, ${`${tag}T10:00:00Z`}) returning id`;
  const out = { ...z, id: Number(id) };
  const pos = [{ gkonto: '8003', betrag, text: `Rechnung ${z.rgnr}`, rgnr: z.rgnr }];
  if (art === 'GEBUCHT') {
    const g = await buchen(...zahlungsUmsaetze({ id: out.id, referenz: z.ref }, '1360', tag, `Rechnung ${z.rgnr}`, pos, null));
    await sql`update tco.oz_zahlungen set internenr = ${g[0].internenr} where id = ${out.id}`;
  } else if (art === 'VORGEMERKT') await sql`insert into tco.oz_vormerkung (oz_id, gkonto, betrag, text, rgnr) values (${out.id}, '8003', ${betrag}, ${`${z.ref} Rechnung ${z.rgnr}`}, ${z.rgnr})`;
  else await sql`update tco.oz_zahlungen set klaerung = 'Konto fehlt', klaerung_art = 'BUCHUNG' where id = ${out.id}`;
  return out;
}
let a = 0;
async function auszahlung(tag: string, l: { code: string; betrag: number; gebuehr?: number }[]) {
  for (const x of l) await sql`insert into tco.su_auszahlungen (id, typ, code, datum, betrag, gebuehr) values (${`a${++a}`}, ${x.betrag < 0 ? 'REFUND_DEDUCTION' : 'PAYOUT'}, ${x.code}, ${tag}, ${x.betrag}, ${x.gebuehr ?? 0})`;
}
/** Vorschlag des Bankimports unverändert buchen */
async function importieren(datum: string, betrag: number) {
  const v = await sumupVorbelegung(sql as never, datum, betrag);
  assert.ok(v, 'Auszahlung gefunden');
  const [g] = await buchen({ konto: '1200', datum, text: 'SumUp Payments Auszahlung', betrag, positionen: v!.positionen.map((p) => ({ ...p, betrag: p.abzug ? -p.betrag : p.betrag })) });
  return { ...g, v: v! };
}
/** Auszahlung, wie sie vor der Umstellung gebucht wurde */
async function altBuchen(nr: string, tag: string, bank: number, gegen: { konto: string; b: number; text: string; rgnr?: string }[]) {
  const [j, m] = [Number(tag.slice(0, 4)), Number(tag.slice(5, 7))];
  const pos = new Map<string, number>();
  const ein = (konto: string, b: number, text: string, gkonto: string, rgnr: string | null) => {
    const p = pos.get(konto) ?? 0;
    pos.set(konto, p + 1);
    return sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, soll, haben, belnr, gkonto, erfasst_von, rgnr_txt)
      values (${nr}, ${konto}, ${p}, ${j}, ${m}, ${tag}, ${text}, ${Math.abs(b)}, ${Math.max(b, 0)}, ${Math.max(-b, 0)}, 'A1', ${gkonto}, 'Test', ${rgnr})`;
  };
  await sql.begin(async () => { await ein('1200', bank, 'SumUp Payments Auszahlung', gegen[0].konto, null); for (const g of gegen) await ein(g.konto, g.b, g.text, '1200', g.rgnr ?? null); });
  await sql`update tco.su_auszahlungen set internenr = ${nr} where datum = ${tag}`;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1200', 'Bank', 'BA'), ('1360', 'Geldtransit', 'BA'), ('4970', 'Gebühren', 'A2'),
    ('8003', 'Hallenmiete', 'C1'), ('8005', 'Clubheim', 'D1') on conflict do nothing`;
  await sql`alter table tco.oz_zahlungen alter column id drop identity if exists`;
  await sql`update tco.oz_cfg set konto_sumup = '1360', konto_paypal = '1360' where id = 1`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Auszahlung mit drei Vorkassen: drei Zeilen auf 1360 mit je einer Rechnung, im Dialog drei bezahlte Rechnungen', async () => {
  const l = [await zahlung(18, '2026-11-02', 'GEBUCHT'), await zahlung(12, '2026-11-02', 'GEBUCHT'), await zahlung(16, '2026-11-03', 'GEBUCHT')];
  const spaeter = await zahlung(20, '2026-11-04', 'GEBUCHT');
  assert.equal(await saldo('1360'), 66);
  assert.equal(await saldo('1360'), await offenBezahlt(), 'Saldo 1360 = bezahlt, noch nicht ausgezahlt');

  await auszahlung('2026-11-04', [...l.map((z) => ({ code: z.code, betrag: z.betrag, gebuehr: 0.5 })), { code: 'TH1', betrag: 10, gebuehr: 0.5 }]);
  const g = await importieren('2026-11-05', 54);
  assert.deepEqual((await zeilen(g.internenr, '1360')).map((z) => [z.b, z.rg, z.oz_art, z.text.slice(0, 13)]), l.map((z) => [-z.betrag, z.rgnr, 'AUSZAHLUNG', z.ref]));
  assert.deepEqual((await zeilen(g.internenr)).filter((z) => z.konto !== '1360').map((z) => [z.konto, z.b]), [['1200', 54], ['4970', 2], ['8005', -10]]);
  assert.equal(await saldo('1360'), 20);
  assert.equal(await saldo('1360'), await offenBezahlt());

  const d = (await call('GET', `/api/m/tco/fi/buchung/${g.internenr}`)).body;
  assert.deepEqual(d.rechnungen.map((r: any) => [r.rgnr, r.konto, r.betrag, r.status]), l.map((z) => [z.rgnr, '1360', z.betrag, '4']));
  assert.deepEqual((await sql`select doknr from tco.fipapermap where internenr = ${g.internenr} order by doknr`).map((r) => Number(r.doknr)), [9001, 9002, 9003], 'alle Rechnungs-PDFs hängen an der Auszahlung');

  // Konto 1360: jeder Posten zeigt, wodurch er ausgeglichen ist
  const liste = (await call('GET', '/api/m/tco/fi/buchungen?konto=1360&von=2026-11-01&bis=2026-11-30')).body;
  const ein = (id: number) => liste.zeilen.find((b: any) => b.online?.id === id && b.online.art === 'ZAHLUNG').online;
  assert.deepEqual([ein(l[0].id).offen, ein(l[0].id).gegen], [false, [g.internenr]]);
  assert.deepEqual([ein(spaeter.id).offen, ein(spaeter.id).gegen], [true, []]);
  assert.deepEqual([liste.onlineOffen.anzahl, liste.onlineOffen.summe], [1, 20]);

  // dieselbe Zahlung lässt sich nicht noch einmal ausgleichen
  await assert.rejects(buchen({ konto: '1200', datum: '2026-11-06', text: 'SumUp', betrag: 18, positionen: [{ gkonto: '1360', betrag: 18, oz: l[0].id }] }), new RegExp(`${l[0].ref} ist schon mit Beleg ${g.internenr} ausgeglichen`));
  await assert.rejects(buchen({ konto: '1200', datum: '2026-11-06', text: 'SumUp', betrag: 19, positionen: [{ gkonto: '1360', betrag: 19, oz: spaeter.id }] }), /Bezahlt wurden 20,00 €, ausgeglichen würden 19,00 €/);
  // von Hand erfasst: Die Referenz im Text genügt
  const [h] = await buchen({ konto: '1200', datum: '2026-11-06', text: 'Auszahlung', betrag: 20, positionen: [{ gkonto: '1360', betrag: 20, text: `${spaeter.ref} von Hand` }] });
  assert.deepEqual((await zeilen(h.internenr, '1360')).map((z) => [z.b, z.rg, z.oz_art]), [[-20, spaeter.rgnr, 'AUSZAHLUNG']]);
  await sql.begin((tx) => stornieren(tx as never, h.internenr, 'Test', 'Test'));
  assert.deepEqual([await saldo('1360'), (await onlineOffen(sql as never, '1360'))!.summe, await rgStatus(spaeter.rgnr)], [20, 20, '4'], 'Storno der Auszahlung: Posten wieder offen, Rechnung bleibt bezahlt');
  await auszahlung('2026-11-09', [{ code: spaeter.code, betrag: 20 }]);
  await importieren('2026-11-10', 20);
  assert.equal(await saldo('1360'), 0);
});

test('Fehlende Einbuchung: der Bankimport bucht zuerst nach, der Posten geht auf 0', async () => {
  const vor = await zahlung(15, '2026-11-11', 'VORGEMERKT'), klaer = await zahlung(25, '2026-11-12', 'KLAERUNG');
  await auszahlung('2026-11-13', [{ code: vor.code, betrag: 15, gebuehr: 0.3 }, { code: klaer.code, betrag: 25, gebuehr: 0.5 }]);
  const g = await importieren('2026-11-14', 39.2);
  assert.match(g.v.herkunft, /wird beim Buchen auf dem Verrechnungskonto nachgeholt/);
  assert.equal(g.hinweise!.length, 2);
  for (const [z, tag] of [[vor, '2026-11-11'], [klaer, '2026-11-12']] as const) {
    const [nr] = await einbuchung(z.id);
    assert.deepEqual((await zeilen(nr)).map((x) => [x.konto, x.b, x.rg, x.datum]), [['1360', z.betrag, z.rgnr, tag], ['8003', -z.betrag, z.rgnr, tag]]);
    assert.equal(await rgStatus(z.rgnr), '4');
  }
  assert.deepEqual((await zeilen(g.internenr)).filter((z) => z.konto === '8003'), [], 'nichts direkt auf 8003');
  assert.equal(await saldo('1360'), 0);
  assert.equal((await sql`select count(*)::int as n from tco.oz_vormerkung where internenr is null`)[0].n, 0);
});

test('Zahlungstag in abgeschlossener Periode: Nachbuchung mit dem Datum der Auszahlung und Notiz', async () => {
  const z = await zahlung(14, '2026-10-30', 'VORGEMERKT');
  await sql`insert into tco.fiperioden (jahr, monat) values (2026, 10)`;
  await auszahlung('2026-11-16', [{ code: z.code, betrag: 14 }]);
  await importieren('2026-11-17', 14);
  const [nr] = await einbuchung(z.id);
  assert.equal((await zeilen(nr))[0].datum, '2026-11-17');
  assert.match(await notiz(nr), /Bezahlt am 30\.10\.2026\. Diese Periode ist abgeschlossen, deshalb am 17\.11\.2026 nachgebucht/);
  assert.equal(await saldo('1360'), 0);
});

test('Erstattung: eigene Zeile auf 1360 mit Rechnung, Erlös zurückgenommen, Saldo 0', async () => {
  const z = await zahlung(22, '2026-11-18', 'GEBUCHT'), y = await zahlung(30, '2026-11-18', 'GEBUCHT');
  await auszahlung('2026-11-19', [{ code: z.code, betrag: 22 }, { code: y.code, betrag: 30 }]);
  await importieren('2026-11-20', 52);
  const vorher = await saldo('8003');
  await auszahlung('2026-11-21', [{ code: 'TH2', betrag: 100 }, { code: z.code, betrag: -22 }, { code: y.code, betrag: -30 }]);
  const g = await importieren('2026-11-22', 48);
  assert.deepEqual((await zeilen(g.internenr, '1360')).map((x) => [x.b, x.rg]), [[22, z.rgnr], [30, y.rgnr]]);
  assert.deepEqual([await saldo('1360'), await saldo('8003')], [0, vorher + 52]);
  assert.equal([...(await onlineStand(sql as never, [z.id])).values()].filter((s) => s.offen).length, 0);
});

test('Umstellung: Sammelzeile, direkt gebuchter Erlös und nur vorgemerkte Zahlungen kommen auf den neuen Stand, einmalig', async () => {
  const alt = await zahlung(18, '2026-12-01', 'GEBUCHT'), direkt = await zahlung(12, '2026-12-02', 'VORGEMERKT');
  const offen = [await zahlung(12, '2026-12-05', 'VORGEMERKT'), await zahlung(16, '2026-12-06', 'VORGEMERKT')];
  await auszahlung('2026-12-04', [{ code: alt.code, betrag: 18, gebuehr: 0.45 }, { code: direkt.code, betrag: 12, gebuehr: 0.3 }]);
  await altBuchen('A000000001', '2026-12-04', 29.25, [{ konto: '8003', b: -12, text: `${direkt.ref} Rechnung ${direkt.rgnr}`, rgnr: direkt.rgnr },
    { konto: '1360', b: -18, text: 'SumUp Online-Zahlungen (Ausgleich Verrechnungskonto)' }, { konto: '4970', b: 0.75, text: 'SumUp Gebühren' }]);
  await sql`update tco.oz_vormerkung set internenr = 'A000000001' where oz_id = ${direkt.id}`;
  await sql`update tco.oz_zahlungen set internenr = 'A000000001' where id = ${direkt.id}`;
  // Beleg, dessen Sammelzeile nicht passt: nur melden
  const fremd = await zahlung(40, '2026-12-07', 'GEBUCHT');
  await auszahlung('2026-12-08', [{ code: fremd.code, betrag: 40 }]);
  await altBuchen('A000000002', '2026-12-08', 41, [{ konto: '1360', b: -41, text: 'SumUp Online-Zahlungen (Ausgleich Verrechnungskonto)' }]);

  const erloes = await saldo('8003'), bank = await saldo('1200'), log: string[] = [];
  assert.deepEqual(await onlineUmstellen({ log: (t) => log.push(t) }), { zahlungen: 2, auszahlungen: 1 }, log.join('\n'));
  assert.deepEqual((await zeilen('A000000001')).map((z) => [z.konto, z.b, z.rg, z.oz_art]), [
    ['1200', 29.25, null, null], ['1360', -18, alt.rgnr, 'AUSZAHLUNG'], ['1360', -12, direkt.rgnr, 'AUSZAHLUNG'], ['4970', 0.75, null, null]]);
  assert.match(await notiz('A000000001'), /Online-Zahlungen einzeln ausgewiesen/);
  for (const [z, tag] of [[direkt, '2026-12-02'], [offen[0], '2026-12-05'], [offen[1], '2026-12-06']] as const) {
    const nrn = await einbuchung(z.id);
    assert.equal(nrn.length, 1);
    assert.deepEqual((await zeilen(nrn[0])).map((x) => [x.konto, x.b, x.rg, x.datum]), [['1360', z.betrag, z.rgnr, tag], ['8003', -z.betrag, z.rgnr, tag]]);
    assert.equal((await sql`select internenr from tco.oz_zahlungen where id = ${z.id}`)[0].internenr, nrn[0]);
    assert.equal(await rgStatus(z.rgnr), '4');
    assert.match(await notiz(nrn[0]), new RegExp(z.ref));
    assert.equal((await sql`select count(*)::int as n from tco.fipapermap where internenr = ${nrn[0]}`)[0].n, 1, 'Rechnung ist Beleg der Einbuchung');
  }
  assert.deepEqual([await saldo('8003'), await saldo('1200')], [erloes - 28, bank], 'Bank unverändert, Erlös nur um die bisher fehlenden Zahlungen höher');
  assert.equal(await saldo('1360'), 12 + 16 - 1, 'offen: die zwei noch nicht ausgezahlten; −1 aus dem unstimmigen Beleg');
  assert.ok(log.some((t) => /A000000002 nicht umgestellt: Die Ausgleichszeile auf dem Verrechnungskonto ergibt nicht/.test(t)), log.join('\n'));
  assert.deepEqual(await onlineUmstellen(), { zahlungen: 0, auszahlungen: 0 }, 'zweiter Lauf ändert nichts');
  await assert.rejects(sql`delete from tco.fibuchungen where internenr = 'A000000001'`, 'Buchungen bleiben sonst unveränderlich');

  await auszahlung('2026-12-10', offen.map((z) => ({ code: z.code, betrag: z.betrag })));
  await importieren('2026-12-11', 28);
  assert.equal(await saldo('1360'), -1);
});

test('Umstellung: von Hand neu gebuchte Auszahlung, an der eine Rechnung an allen Zeilen hängt', async () => {
  const alt = await zahlung(18, '2026-12-14', 'GEBUCHT'), direkt = await zahlung(12, '2026-12-15', 'VORGEMERKT');
  await auszahlung('2026-12-16', [{ code: alt.code, betrag: 18, gebuehr: 0.45 }, { code: direkt.code, betrag: 12, gebuehr: 0.3 }]);
  await altBuchen('A000000003', '2026-12-16', 29.25, [{ konto: '1360', b: -18, text: `Ausgleich Gast ${alt.rgnr}`, rgnr: direkt.rgnr },
    { konto: '4970', b: 0.75, text: 'SumUp Gebühren', rgnr: direkt.rgnr }, { konto: '8003', b: -12, text: `${direkt.ref} Online SumUp: Vorkasse`, rgnr: direkt.rgnr }]);
  await sql`update tco.fibuchungen set rgnr_txt = ${direkt.rgnr} where internenr = 'A000000003' and konto = '1200'`;
  await sql`update tco.oz_vormerkung set internenr = 'A000000003' where oz_id = ${direkt.id}`;
  await sql`update tco.oz_zahlungen set internenr = 'A000000003' where id = ${direkt.id}`;
  const vorher = [await saldo('8003'), await saldo('1200'), await saldo('1360')], log: string[] = [];
  assert.equal((await onlineUmstellen({ log: (t) => log.push(t) })).auszahlungen, 1, log.join('\n'));
  assert.deepEqual((await zeilen('A000000003')).map((z) => [z.konto, z.b, z.rg]), [['1200', 29.25, null], ['1360', -18, alt.rgnr], ['1360', -12, direkt.rgnr], ['4970', 0.75, null]]);
  assert.deepEqual([await saldo('8003'), await saldo('1200'), await saldo('1360')], vorher, 'kein Konto ändert seinen Saldo');
  assert.deepEqual([await rgStatus(alt.rgnr), await rgStatus(direkt.rgnr)], ['4', '4']);
  // Storno danach: beide Posten offen, beide Rechnungen bleiben bezahlt
  await sql.begin((tx) => stornieren(tx as never, 'A000000003', 'Test', 'Test'));
  assert.deepEqual([await rgStatus(alt.rgnr), await rgStatus(direkt.rgnr)], ['4', '4']);
  assert.equal(await saldo('1360'), vorher[2] + 30);
});
