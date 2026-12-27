/**
 * Gutscheine und Zehnerkarten auf dem Bestandskonto 1360 (27.12.2026): Verkauf liegt dort bis zur Nutzung, Restzahlung und
 * 0-€-Rechnung buchen auf die Hallenmiete um, Preisvorteile mindern die Hallenmiete, Erstattung geht aufs Konto des Gutscheins.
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
const { rechnungAufteilung, statusSetzen } = await import('../../modules/tco/server/halle/daten.js');
const { umsaetzeBuchen } = await import('../../modules/tco/server/fi/buchen.js');
const { sumupErsatz, sumupVorbelegung } = await import('../../modules/tco/server/fi/sumup-auszahlung.js');
const { einloesungenNachholen } = await import('../../modules/tco/server/gutschein/umbuchung.js');
const { heute } = await import('../../modules/tco/server/format.js');
type Umsaetze = Parameters<typeof umsaetzeBuchen>[1];

const buchen = async (u: Umsaetze[number]) => (await sql.begin((tx) => umsaetzeBuchen(tx as never, [u], 'Test')))[0].internenr;
const status = (rgnr: string, a: 'versendet' | 'entsperren') => sql.begin((tx) => statusSetzen(tx as never, rgnr, a));
const saldo = async (konto: string) => Number((await sql`select coalesce(sum(soll - haben), 0)::float8 as s from tco.fibuchungen where konto = ${konto}`)[0].s);
const satz = async (nr: string) => (await sql`select konto, soll::float8 as soll, haben::float8 as haben from tco.fibuchungen where internenr = ${nr} order by haben, konto, posnr`)
  .map((z) => [z.konto, Number(z.soll), Number(z.haben)]);
const umbuchung = async (rgnr: string) => (await sql`select gs_umbuchung as n from tco.rgkopf where rgnr_txt = ${rgnr}`)[0].n as string | null;

let n = 0;
/** Rechnung über `stunden` à 18 € mit einer Einlösung */
async function rechnung(rgnr: string, stunden: number, g: { art: 'WERT' | 'STUNDEN'; wert: number; preis: number; konto: string; menge: number; betrag: number }) {
  n++;
  const [x] = await sql`insert into tco.gs_gutscheine (nummer, art, wert, preis, code, gueltig_bis, konto, status)
    values (${`G-${n}`}, ${g.art}, ${g.wert}, ${g.preis}, ${`C${n}`}, '2030-12-31', ${g.konto}, 'EINGELOEST') returning id`;
  await sql`insert into tco.rgkopf (rgnr_txt, kunde, status, betrag, gedruckt) values (${rgnr}, 'TEST PERSON', '2', ${stunden * 18 - g.betrag}, current_date)`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, dauer, preis, description, erloeskonto) values (${rgnr}, 1, ${String(stunden)}, 18, 'Halle', '8003')`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, dauer, preis, description, erloeskonto, gutschein_id) values (${rgnr}, 2, '1', ${-g.betrag}, 'eingelöst', ${g.konto}, ${x.id})`;
  await sql`insert into tco.gs_bewegungen (gutschein_id, rgnr_txt, menge, betrag) values (${x.id}, ${rgnr}, ${g.menge}, ${g.betrag})`;
}
const wert = (w: number, betrag: number, konto = '1360', preis = w) => ({ art: 'WERT' as const, wert: w, preis, konto, menge: betrag, betrag });

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1200', 'Bank', 'BA'), ('1360', 'Geldtransit', 'BA'), ('4970', 'Gebühren', 'A2'),
    ('8003', 'Hallenmiete', 'C1'), ('8005', 'Clubheim', 'D1'), ('8009', 'Sonst. Erlöse', 'A1') on conflict do nothing`;
});
after(async () => { await sql.end(); });

test('Verkauf auf 1360, Restzahlung und 0-€-Rechnung buchen die Nutzung auf die Hallenmiete um', async () => {
  const d = heute();
  await buchen({ konto: '1200', datum: d, text: 'Gutschein 50', betrag: 50, positionen: [{ gkonto: '1360', betrag: 50 }] });
  await buchen({ konto: '1200', datum: d, text: 'Gutschein 30', betrag: 30, positionen: [{ gkonto: '1360', betrag: 30 }] });
  await rechnung('2026_801', 4, wert(50, 50));
  await status('2026_801', 'versendet');
  assert.equal(await umbuchung('2026_801'), null, 'mit Restbetrag bucht erst die Zahlung um');
  const rest = await buchen({ konto: '1200', datum: d, text: 'Rechnung 2026_801', betrag: 22, positionen: [{ gkonto: '8003', betrag: 22, rgnr: '2026_801' }] });
  assert.deepEqual(await satz(rest), [['1200', 22, 0], ['1360', 50, 0], ['8003', 0, 72]]);

  await rechnung('2026_802', 1, wert(30, 18));
  await status('2026_802', 'versendet');
  const nr = await umbuchung('2026_802');
  assert.deepEqual(await satz(nr!), [['1360', 18, 0], ['8003', 0, 18]]);
  assert.deepEqual([await saldo('1200'), await saldo('1360'), await saldo('8003')], [102, -12, -90], '1360 zeigt genau das offene Guthaben');

  // wieder eröffnen nimmt die Umbuchung zurück, erneuter Versand bucht neu
  await status('2026_802', 'entsperren');
  assert.deepEqual([await umbuchung('2026_802'), await saldo('1360')], [null, -30]);
  await status('2026_802', 'versendet');
  assert.equal(await saldo('1360'), -12);
});

test('Preisvorteil mindert die Hallenmiete: Zehnerkarte 12 € je Stunde, verschenkt ohne Umbuchung; Erlöskonto wie bisher', async () => {
  await rechnung('2026_803', 2, { art: 'STUNDEN', wert: 10, preis: 120, konto: '1360', menge: 2, betrag: 36 });
  assert.deepEqual(await rechnungAufteilung(sql as never, '2026_803'), [{ konto: '8003', betrag: 24 }, { konto: '1360', betrag: -24 }]);
  await rechnung('2026_804', 1, wert(18, 18, '1360', 0));
  await status('2026_804', 'versendet');
  assert.equal(await umbuchung('2026_804'), null);
  await rechnung('2026_805', 1, wert(18, 18, '8009'));
  assert.deepEqual(await rechnungAufteilung(sql as never, '2026_805'), [{ konto: '8003', betrag: 18 }, { konto: '8009', betrag: -18 }]);
  await status('2026_805', 'versendet');
  assert.equal(await umbuchung('2026_805'), null, 'Gutschein auf einem Erlöskonto: nichts umzubuchen');
});

test('Umbuchung abgelehnt: Versand läuft weiter, der Job holt sie nach', async () => {
  const jahr = Number(heute().slice(0, 4));
  await rechnung('2026_806', 1, wert(18, 18));
  await sql`insert into tco.fikontojahr (konto, jahr, aktiv) values ('1360', ${jahr}, false) on conflict (konto, jahr) do update set aktiv = false`;
  await status('2026_806', 'versendet');
  assert.equal(await umbuchung('2026_806'), 'OFFEN');
  assert.equal(await einloesungenNachholen(), 0);
  await sql`update tco.fikontojahr set aktiv = true where konto = '1360'`;
  assert.equal(await einloesungenNachholen(), 1);
  assert.deepEqual(await satz((await umbuchung('2026_806'))!), [['1360', 18, 0], ['8003', 0, 18]]);
});

test('SumUp und Gutscheine auf demselben Konto: Kauf online, Erstattung aufs Konto des Gutscheins, Ersatzaufteilung ohne Guthaben', async () => {
  await sql`update tco.gs_cfg set konto = '1360' where id = 1`;
  let nr = 0;
  const oz = async (ziel: string, betrag: number, code: string, internenr: string) => {
    nr++;
    await sql`insert into tco.oz_zahlungen (token, referenz, anbieter, ziel, betrag, text, status, transaktion, internenr, bezahlt_am)
              values (${`t${nr}`}, ${`TCO-OZ-${nr}`}, 'SUMUP', ${ziel}, ${betrag}, 'x', 'BEZAHLT', ${code}, ${internenr}, '2026-11-02T10:00:00Z')`;
  };
  const kauf = await buchen({ konto: '1360', datum: '2026-11-02', text: 'Online SumUp: Gutschein-Kauf', betrag: 50, positionen: [{ gkonto: '1360', betrag: 50 }], gleichesKonto: true });
  assert.deepEqual(await satz(kauf), [['1360', 50, 0], ['1360', 0, 50]]);
  await assert.rejects(() => buchen({ konto: '1360', datum: '2026-11-02', text: 'x', betrag: 5, positionen: [{ gkonto: '1360', betrag: 5 }] }), /Gegenkonto = Buchungskonto/);
  await oz('GUTSCHEIN', 50, 'G1', kauf);
  const alt = await buchen({ konto: '1360', datum: '2026-11-02', text: 'Online SumUp: Gutschein-Kauf', betrag: 40, positionen: [{ gkonto: '8009', betrag: 40 }] });
  await oz('GUTSCHEIN', 40, 'G2', alt);
  await sql`insert into tco.su_auszahlungen (id, typ, code, datum, betrag, gebuehr) values ('a1', 'PAYOUT', 'K1', '2026-11-04', 200, 2),
    ('a2', 'REFUND_DEDUCTION', 'G1', '2026-11-04', -50, 0), ('a3', 'REFUND_DEDUCTION', 'G2', '2026-11-04', -40, 0)`;
  const v = await sumupVorbelegung(sql as never, '2026-11-05', 108, '1360');
  assert.deepEqual(v!.positionen.map((p) => [p.gkonto, p.betrag, !!p.abzug]), [['8005', 200, false], ['1360', 50, true], ['8009', 40, true], ['4970', 2, true]]);

  // ohne Auszahlungsdaten zählt, was SumUp noch schuldet (50 + 40) – nicht der Kontostand mit den offenen Gutscheinen
  await buchen({ konto: '1200', datum: '2026-11-02', text: 'Gutschein', betrag: 70, positionen: [{ gkonto: '1360', betrag: 70 }] });
  const e = await sumupErsatz(sql as never, '2026-11-20', 120, '1360');
  assert.deepEqual(e!.positionen.slice(0, 2).map((p) => [p.gkonto, p.betrag]), [['8005', 30], ['1360', 90]]);
});
