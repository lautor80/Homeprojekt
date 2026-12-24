/**
 * Clubhaus, neue Ansicht (24.12.2026): Kartenzahlungen zählen im Monat des Zahlungstags, sobald die SumUp-Sammelgutschrift
 * als FI-Beleg gebucht ist; Abfragen Monat, Geldeingang und Einkauf.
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
const { verschieben, einzahlungenJahr } = await import('../../modules/tco/server/clubhaus/geldeingang.js');
const { umsaetzeBuchen, stornieren } = await import('../../modules/tco/server/fi/buchen.js');

test('Verschieben: Anteil nach Zahlungstag, Stichtag, Buchungsmonat bleibt, unbekannter Tag bleibt', () => {
  const teil = { internenr: '7', buchJahr: 2027, buchMonat: 2, fiBetrag: 80, zahlungen: [{ tag: '2027-01-30', betrag: 50 }, { tag: '2027-02-02', betrag: 20 }, { tag: null, betrag: 10 }] };
  assert.deepEqual(verschieben([teil], '2027-01'), [{ internenr: '7', vonJahr: 2027, vonMonat: 2, nachJahr: 2027, nachMonat: 1, betrag: 50 }]);
  assert.deepEqual(verschieben([teil], '2027-02'), [], 'Zahlung vor dem Stichtag zählt im Buchungsmonat');
  assert.deepEqual(verschieben([teil], null), [], 'ohne Stichtag immer Buchungsmonat');
  // von Hand geänderter Theke-Anteil im FI-Beleg: verteilt wird der FI-Betrag im Verhältnis der Zahlungen
  assert.equal(verschieben([{ ...teil, fiBetrag: 40 }], '2027-01')[0].betrag, 25);
  // alles gehört in andere Monate: kein Rundungsrest im Buchungsmonat
  const rest = verschieben([{ internenr: '9', buchJahr: 2027, buchMonat: 3, fiBetrag: 10.01, zahlungen: [{ tag: '2027-01-30', betrag: 5 }, { tag: '2027-02-02', betrag: 5 }] }], '2027-01');
  assert.equal(Math.round(rest.reduce((s, x) => s + x.betrag, 0) * 100), 1001);
  // über den Jahreswechsel
  const jw = verschieben([{ internenr: '8', buchJahr: 2028, buchMonat: 1, fiBetrag: 30, zahlungen: [{ tag: '2027-12-30', betrag: 30 }] }], '2027-01');
  assert.deepEqual([jw[0].nachJahr, jw[0].nachMonat, jw[0].betrag], [2027, 12, 30]);
});

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const CH = '/api/m/tco/clubhaus';
let beleg = '';

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1200', 'Giro', 'BA'), ('1000', 'Kasse', 'KA'), ('8005', 'Clubheimerträge', ''), ('4970', 'Kosten des Geldverkehrs', '')
            on conflict do nothing`;
  await sql`update tco.verein set fi_bankkonten = '1200', fi_manuell_konten = '1000', ch_konto_einnahmen = '8005'`;
  // zwei Kartenzahlungen am Leser (30.01. und 02.02.2027), eine Auszahlung am 03.02., Gutschrift auf der Bank am 04.02.
  await sql`insert into tco.su_transaktionen (id, code, zeitpunkt, betrag, status, art, weg) values
            ('t1', 'A1', '2027-01-30T18:00:00Z', 50, 'SUCCESSFUL', 'PAYMENT', 'POS'), ('t2', 'B2', '2027-02-02T18:00:00Z', 30, 'SUCCESSFUL', 'PAYMENT', 'POS')`;
  await sql`insert into tco.su_auszahlungen (id, typ, code, datum, betrag, gebuehr, status) values
            ('p1', 'PAYOUT', 'A1', '2027-02-03', 50, 0.5, 'SUCCESSFUL'), ('p2', 'PAYOUT', 'B2', '2027-02-03', 30, 0.3, 'SUCCESSFUL')`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Stichtag der Kartenzahlungen: Vorgabe Januar 2027, in den Einstellungen änderbar', async () => {
  const cfg = (await call('GET', `${CH}/init?jahr=2027`)).body.cfg;
  assert.equal(cfg.zahlungstag_ab, '2027-01');
  assert.equal((await call('PUT', `${CH}/cfg`, { ...cfg, zahlungstag_ab: '2027-13' })).status, 400);
  // ohne die Angabe (bisheriger Dialog) bleibt der Stichtag
  const { zahlungstag_ab: _weg, ...ohne } = cfg;
  assert.equal((await call('PUT', `${CH}/cfg`, ohne)).status, 200);
  assert.equal((await call('GET', `${CH}/init?jahr=2027`)).body.cfg.zahlungstag_ab, '2027-01');
});

test('SumUp-Gutschrift buchen verknüpft die Auszahlung; Kartenzahlung zählt im Monat des Zahlungstags', async () => {
  // noch nicht gebucht: nichts zählt
  let m = (await call('GET', `${CH}/monat?jahr=2027&monat=1`)).body;
  assert.equal(m.eingang.gesamt, 0);
  assert.equal(m.sumup.kassiert, 50);
  assert.equal(m.sumup.gebucht, 0);
  const [g] = await sql.begin((tx) => umsaetzeBuchen(tx as any, [{
    konto: '1200', datum: '2027-02-04', text: 'SUMUP PAYOUT', betrag: 79.2,
    positionen: [{ gkonto: '8005', betrag: 80, text: 'SumUp Kartenzahlungen Theke', rgnr: null }, { gkonto: '4970', betrag: -0.8, text: 'SumUp Gebühren', rgnr: null }],
  }], 'Admin'));
  beleg = g.internenr;
  assert.deepEqual((await sql`select distinct internenr from tco.su_auszahlungen`).map((x) => x.internenr), [beleg]);
  // die gespeicherte Forderungsliste folgt der Buchung von selbst – auch der frühere Monat, ohne „Berechnen“
  const gespeichert = await sql`select monat::int as monat, einzahlungen::float8 as e from tco.forderungen where jahr = 2027 and monat in (1, 2) order by monat`;
  assert.deepEqual(gespeichert.map((x) => [x.monat, x.e]), [[1, -50], [2, -30]]);
  // ohne Stichtag: alles im Februar (Buchungsmonat) – wie bisher
  const alt = await einzahlungenJahr(sql as any, '8005', 2027, null);
  assert.deepEqual([Math.abs(alt.gesamt.get(1) ?? 0), Math.abs(alt.gesamt.get(2) ?? 0)], [0, 80]);
  const neu = await einzahlungenJahr(sql as any, '8005', 2027, '2027-01');
  assert.deepEqual([Math.abs(neu.gesamt.get(1) ?? 0), Math.abs(neu.gesamt.get(2) ?? 0)], [50, 30]);
  assert.deepEqual([Math.abs(neu.karte.get(1) ?? 0), Math.abs(neu.karte.get(2) ?? 0)], [50, 30]);
  m = (await call('GET', `${CH}/monat?jahr=2027&monat=1`)).body;
  assert.deepEqual([m.eingang.gesamt, m.eingang.karte, m.eingang.bar, m.eingang.sonst], [50, 50, 0, 0]);
  assert.equal(m.sumup.gebucht, 50);
  assert.equal(m.sumup.gebuehren, 0.5);
  assert.equal(m.offenMonat, m.forderung - 50);
  const f = (await call('GET', `${CH}/monat?jahr=2027&monat=2`)).body;
  assert.deepEqual([f.eingang.gesamt, f.eingang.karte], [30, 30]);
  assert.equal(f.vortrag, m.offen);
  // „Berechnen“ nur ab Februar ändert daran nichts: Januar steht schon richtig in der Liste, der Vortrag stimmt
  assert.equal((await call('POST', `${CH}/berechnen`, { jahr: 2027, monat: 2 })).status, 200);
  const liste = (await call('GET', `${CH}/init?jahr=2027`)).body.forderungen;
  assert.deepEqual([liste.find((x: any) => x.monat === 1).einzahlungen, liste.find((x: any) => x.monat === 2).einzahlungen], [-50, -30]);
  assert.equal(liste.find((x: any) => x.monat === 2).offene_posten, f.offen);
  assert.equal((await call('GET', `${CH}/saldo`)).status, 200);
});

test('Geldeingang: Kartenzahlungen mit Auszahlung und FI-Beleg, Buchungen des Kontos', async () => {
  const r = (await call('GET', `${CH}/geldeingang?jahr=2027&monat=2`)).body;
  assert.deepEqual(r.karten.map((k: any) => [k.code, k.betrag, k.ausgezahlt, k.internenr]), [['B2', 30, '2027-02-03', beleg]]);
  assert.deepEqual(r.auszahlungen, [{ tag: '2027-02-03', anzahl: 1, brutto: 30, gebuehr: 0.3, internenr: beleg }]);
  assert.equal(r.buchungen.length, 1);
  assert.equal(r.buchungen[0].sumup, true);
  assert.equal(r.bar.length, 0);
});

test('Storno des FI-Belegs löst die Verknüpfung, die Zahlung zählt nicht mehr', async () => {
  await sql.begin((tx) => stornieren(tx as any, beleg, 'Test', 'Admin'));
  assert.equal((await sql`select 1 from tco.su_auszahlungen where internenr is not null`).length, 0);
  const m = (await call('GET', `${CH}/monat?jahr=2027&monat=1`)).body;
  assert.deepEqual([m.eingang.gesamt, m.sumup.gebucht, m.sumup.kassiert], [0, 0, 50]);
  // auch im Buchungsmonat zählt nichts mehr: Buchung und Storno heben sich auf (vorher zählten beide, also doppelt)
  const f = (await call('GET', `${CH}/monat?jahr=2027&monat=2`)).body;
  assert.deepEqual([f.eingang.gesamt, f.eingang.karte, f.eingang.sonst], [0, 0, 0]);
  assert.equal((await call('GET', `${CH}/geldeingang?jahr=2027&monat=2`)).body.buchungen.length, 0);
  const gespeichert = await sql`select monat::int as monat, einzahlungen::float8 as e from tco.forderungen where jahr = 2027 and monat in (1, 2) order by monat`;
  assert.deepEqual(gespeichert.map((x) => [x.monat, x.e]), [[1, 0], [2, 0]], 'Liste folgt dem Storno');
  // erneut buchen verknüpft wieder
  const [g] = await sql.begin((tx) => umsaetzeBuchen(tx as any, [{
    konto: '1200', datum: '2027-02-05', text: 'SUMUP PAYOUT', betrag: 79.2,
    positionen: [{ gkonto: '8005', betrag: 80, text: 'SumUp Kartenzahlungen Theke', rgnr: null }, { gkonto: '4970', betrag: -0.8, text: 'SumUp Gebühren', rgnr: null }],
  }], 'Admin'));
  const neu = await einzahlungenJahr(sql as any, '8005', 2027, '2027-01');
  assert.deepEqual([Math.abs(neu.gesamt.get(1) ?? 0), Math.abs(neu.gesamt.get(2) ?? 0)], [50, 30]);
  assert.equal((await sql`select count(*)::int as n from tco.su_auszahlungen where internenr = ${g.internenr}`)[0].n, 2);
});

test('Jahreswechsel: Zahlung im Dezember, Gutschrift im Januar – Vorjahr, Endübertrag und Vortrag stimmen', async () => {
  await sql`insert into tco.su_transaktionen (id, code, zeitpunkt, betrag, status, art, weg) values ('t3', 'C3', '2027-12-30T18:00:00Z', 40, 'SUCCESSFUL', 'PAYMENT', 'POS'),
            ('t3r', 'C3', '2028-01-02T10:00:00Z', 5, 'SUCCESSFUL', 'REFUND', 'POS')`;
  await sql`insert into tco.su_auszahlungen (id, typ, code, datum, betrag, gebuehr, status) values ('p3', 'PAYOUT', 'C3', '2028-01-04', 40, 0.4, 'SUCCESSFUL')`;
  const vorher = (await call('GET', `${CH}/monat?jahr=2027&monat=12`)).body.offen;
  await sql.begin((tx) => umsaetzeBuchen(tx as any, [{
    konto: '1200', datum: '2028-01-05', text: 'SUMUP PAYOUT', betrag: 39.6,
    positionen: [{ gkonto: '8005', betrag: 40, text: 'SumUp Kartenzahlungen Theke', rgnr: null }, { gkonto: '4970', betrag: -0.4, text: 'SumUp Gebühren', rgnr: null }],
  }], 'Admin'));
  const dez = (await call('GET', `${CH}/monat?jahr=2027&monat=12`)).body;
  assert.deepEqual([dez.eingang.karte, dez.offen], [40, Math.round((vorher - 40) * 100) / 100]);
  const jan = (await call('GET', `${CH}/monat?jahr=2028&monat=1`)).body;
  assert.equal(jan.eingang.gesamt, 0, 'zählt im Dezember, nicht im Januar');
  assert.equal(jan.vortrag, dez.offen, 'Vortrag des neuen Jahres enthält die Dezember-Zahlung');
  const [ende] = await sql`select offene_posten::float8 as op from tco.forderungen where jahr = 2027 and monat = 13`;
  assert.equal(ende.op, dez.offen);
});

test('Einkauf: Rechnungen mit Verkaufswert und Zahlstand; ohne Paperless keine Belegliste', async () => {
  await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ, menge) values ('150', '2020-01-01', '9999-12-31', 'TESTBIER', 2, 'G', '20') on conflict do nothing`;
  await sql`insert into tco.werg (rgnr, rgpos, datum, produkt, anzahl, ekpreis) values ('55213', 1, '2027-01-18', 'TESTBIER', 3, 10)`;
  const r = (await call('GET', `${CH}/einkauf?jahr=2027`)).body;
  assert.deepEqual(r.rechnungen.map((x: any) => [x.rgnr, x.vk, x.bezahlt, x.pruefen]), [['55213', 120, null, false]]);
  assert.deepEqual((await call('GET', `${CH}/einkauf/paperless?jahr=2027`)).body, { lieferant: {}, nichtAngelegt: [] });
  const m = (await call('GET', `${CH}/monat?jahr=2027&monat=1`)).body;
  assert.deepEqual([m.vk, m.rechnungen, m.provision], [120, 1, -24]);
});

test('Persönliche Einstellung „clubhaus.ansicht“: Vorgabe bisher, umschaltbar', async () => {
  assert.equal((await call('GET', '/api/auth/me')).body.einstellungen['clubhaus.ansicht'], 'bisher');
  assert.equal((await call('PUT', '/api/auth/einstellungen/clubhaus.ansicht', { wert: 'neu' })).status, 200);
  assert.equal((await call('GET', '/api/auth/me')).body.einstellungen['clubhaus.ansicht'], 'neu');
});
