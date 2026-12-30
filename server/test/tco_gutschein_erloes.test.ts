/**
 * Gutscheine und Zehnerkarten sind mit dem Verkauf Erlös auf 8003 (27.12.2026): Migration setzt das Konto, die Restzahlung bucht nur
 * den Rest, eine Rechnung über 0 € bucht nichts, eine SumUp-Erstattung geht auf das Konto, auf dem der Gutschein verkauft wurde.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { rechnungAufteilung, statusSetzen } = await import('../../modules/tco/server/halle/daten.js');
const { umsaetzeBuchen } = await import('../../modules/tco/server/fi/buchen.js');
const { sumupVorbelegung } = await import('../../modules/tco/server/fi/sumup-auszahlung.js');
const { heute } = await import('../../modules/tco/server/format.js');
type Umsaetze = Parameters<typeof umsaetzeBuchen>[1];

const buchen = async (u: Umsaetze[number]) => (await sql.begin((tx) => umsaetzeBuchen(tx as never, [u], 'Test')))[0].internenr;
const satz = async (nr: string) => (await sql`select konto, soll::float8 as soll, haben::float8 as haben from tco.fibuchungen where internenr = ${nr} order by haben, konto, posnr`)
  .map((z) => [z.konto, Number(z.soll), Number(z.haben)]);

let n = 0;
/** Rechnung über `stunden` à 18 € mit einer Einlösung */
async function rechnung(rgnr: string, stunden: number, konto: string, betrag: number) {
  n++;
  const [x] = await sql`insert into tco.gs_gutscheine (nummer, art, wert, preis, code, gueltig_bis, konto, status)
    values (${`G-${n}`}, 'WERT', 50, 50, ${`C${n}`}, '2030-12-31', ${konto}, 'EINGELOEST') returning id`;
  await sql`insert into tco.rgkopf (rgnr_txt, kunde, status, betrag, gedruckt) values (${rgnr}, 'TEST PERSON', '2', ${stunden * 18 - betrag}, current_date)`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, dauer, preis, description, erloeskonto) values (${rgnr}, 1, ${String(stunden)}, 18, 'Halle', '8003')`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, dauer, preis, description, erloeskonto, gutschein_id) values (${rgnr}, 2, '1', ${-betrag}, 'eingelöst', ${konto}, ${x.id})`;
  await sql`insert into tco.gs_bewegungen (gutschein_id, rgnr_txt, menge, betrag) values (${x.id}, ${rgnr}, ${betrag}, ${betrag})`;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1200', 'Bank', 'BA'), ('1360', 'Geldtransit', 'BA'), ('4970', 'Gebühren', 'A2'),
    ('8003', 'Hallenmiete', 'C1'), ('8005', 'Clubheim', 'D1'), ('8009', 'Sonst. Erlöse', 'A1') on conflict do nothing`;
});
after(async () => { await sql.end(); });

test('Migration: Konto für Gutscheine und Zehnerkarte auf 8003, ausgestellte Gutscheine behalten ihr Konto', async () => {
  await sql`update tco.gs_cfg set konto = '8009' where id = 1`;
  await sql`insert into tco.gs_gutscheine (nummer, art, wert, preis, code, gueltig_bis, konto, status) values ('ALT', 'WERT', 20, 20, 'ALT', '2030-12-31', '8009', 'EINGELOEST')`;
  await sql.unsafe(await readFile(new URL('../../modules/tco/server/migrations/276_gutschein_konto_8003.sql', import.meta.url), 'utf8'));
  const [c] = await sql`select trim(c.konto) as konto, (select array_agg(distinct trim(p.erloeskonto)) from tco.produkte p where p.prod_key = c.zehnerkarte_prod_key) as karte from tco.gs_cfg c where id = 1`;
  assert.deepEqual([c.konto, c.karte], ['8003', ['8003']]);
  assert.equal((await sql`select trim(konto) as k from tco.gs_gutscheine where nummer = 'ALT'`)[0].k, '8009');
});

test('Einlösung auf 8003: nur die Restzahlung wird gebucht, 0 € ohne Buchung; Gutschein auf 8009 bucht um', async () => {
  const zahlen = (rgnr: string) => buchen({ konto: '1200', datum: heute(), text: `Rechnung ${rgnr}`, betrag: 22, positionen: [{ gkonto: '8003', betrag: 22, rgnr }] });
  await rechnung('2026_801', 4, '8003', 50);
  await sql.begin((tx) => statusSetzen(tx as never, '2026_801', 'versendet'));
  assert.deepEqual(await rechnungAufteilung(sql as never, '2026_801'), [{ konto: '8003', betrag: 22 }]);
  assert.deepEqual(await satz(await zahlen('2026_801')), [['1200', 22, 0], ['8003', 0, 22]]);

  await rechnung('2026_802', 1, '8003', 18);
  const vorher = Number((await sql`select count(*) as n from tco.fibuchungen`)[0].n);
  await sql.begin((tx) => statusSetzen(tx as never, '2026_802', 'versendet'));
  assert.equal((await sql`select status from tco.rgkopf where rgnr_txt = '2026_802'`)[0].status, '4');
  assert.equal(Number((await sql`select count(*) as n from tco.fibuchungen`)[0].n), vorher);

  await rechnung('2026_803', 4, '8009', 50);
  assert.deepEqual(await rechnungAufteilung(sql as never, '2026_803'), [{ konto: '8003', betrag: 72 }, { konto: '8009', betrag: -50 }]);
});

test('SumUp-Erstattung eines Gutscheins steht auf dem Verrechnungskonto, der Erlös geht vom Verkaufskonto ab – nicht von der Theke', async () => {
  for (const [code, konto, betrag] of [['G1', '8003', 50], ['G2', '8009', 40]] as const) {
    const nr = await buchen({ konto: '1360', datum: '2026-11-02', text: 'Online SumUp: Gutschein-Kauf', betrag, positionen: [{ gkonto: konto, betrag }] });
    await sql`insert into tco.oz_zahlungen (token, referenz, anbieter, ziel, betrag, text, status, transaktion, internenr, bezahlt_am)
              values (${code}, ${`TCO-OZ-${code}`}, 'SUMUP', 'GUTSCHEIN', ${betrag}, 'x', 'BEZAHLT', ${code}, ${nr}, '2026-11-02T10:00:00Z')`;
    await sql`update tco.fibuchungen set oz_id = (select id from tco.oz_zahlungen where transaktion = ${code}), oz_art = 'ZAHLUNG' where internenr = ${nr} and konto = '1360'`;
  }
  await sql`insert into tco.su_auszahlungen (id, typ, code, datum, betrag, gebuehr) values ('a1', 'PAYOUT', 'K1', '2026-11-04', 200, 2),
    ('a2', 'REFUND_DEDUCTION', 'G1', '2026-11-04', -50, 0), ('a3', 'REFUND_DEDUCTION', 'G2', '2026-11-04', -40, 0)`;
  const v = await sumupVorbelegung(sql as never, '2026-11-05', 108);
  assert.deepEqual(v!.positionen.map((p) => [p.gkonto, p.betrag, !!p.abzug]), [['8005', 200, false], ['1360', 50, true], ['1360', 40, true], ['4970', 2, true]]);
  await buchen({ konto: '1200', datum: '2026-11-05', text: 'SumUp Auszahlung', betrag: 108, positionen: v!.positionen.map((p) => ({ ...p, betrag: p.abzug ? -p.betrag : p.betrag })) });
  const saldo = async (k: string) => Number((await sql`select coalesce(sum(b.haben - b.soll), 0)::float8 as s from tco.fibuchungen b join tco.fibuchungen o on o.internenr = b.internenr and o.oz_id is not null and o.oz_art <> 'AUSZAHLUNG' where b.konto = ${k}`)[0].s);
  assert.deepEqual([await saldo('8003'), await saldo('8009')], [0, 0], 'Erlös auf dem Verkaufskonto zurückgenommen');
});
