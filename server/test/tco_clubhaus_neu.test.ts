/**
 * Clubhaus, neue Ansicht (24.12.2026): Kartenzahlungen zählen erst mit der Auszahlung von SumUp, im Monat der gebuchten
 * Sammelgutschrift, Bargeld direkt mit der Buchung; Abfragen Monat, Geldeingang und Einkauf.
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
const { einzahlungenJahr } = await import('../../modules/tco/server/clubhaus/geldeingang.js');
const { ohnePositionen } = await import('../../modules/tco/server/clubhaus/logik.js');
const { vereinLesen } = await import('../../modules/tco/server/verein.js');
const { sumupNachverknuepfen } = await import('../../modules/tco/server/fi/sumup-auszahlung.js');
const { umsaetzeBuchen, stornieren } = await import('../../modules/tco/server/fi/buchen.js');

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
  // Bestand vor der Umstellung auf das Verrechnungskonto (31.12.2026): zählt weiter mit der Auszahlung; danach: tco_kartenleser.test.ts
  await sql`update tco.oz_cfg set kartenleser_ab = '2029-01-01' where id = 1`;
  // zwei Kartenzahlungen am Leser (30.01. und 02.02.2027), eine Auszahlung am 03.02., Gutschrift auf der Bank am 04.02.
  await sql`insert into tco.su_transaktionen (id, code, zeitpunkt, betrag, status, art, weg) values
            ('t1', 'A1', '2027-01-30T18:00:00Z', 50, 'SUCCESSFUL', 'PAYMENT', 'POS'), ('t2', 'B2', '2027-02-02T18:00:00Z', 30, 'SUCCESSFUL', 'PAYMENT', 'POS')`;
  await sql`insert into tco.su_auszahlungen (id, typ, code, datum, betrag, gebuehr, status) values
            ('p1', 'PAYOUT', 'A1', '2027-02-03', 50, 0.5, 'SUCCESSFUL'), ('p2', 'PAYOUT', 'B2', '2027-02-03', 30, 0.3, 'SUCCESSFUL')`;
});
after(async () => { await app?.close(); await sql.end(); });

const gutschrift = (datum: string, theke: number, gebuehr: number) => sql.begin((tx) => umsaetzeBuchen(tx as any, [{
  konto: '1200', datum, text: 'SUMUP PAYOUT', betrag: Math.round((theke - gebuehr) * 100) / 100,
  positionen: [{ gkonto: '8005', betrag: theke, text: 'SumUp Kartenzahlungen Theke', rgnr: null }, { gkonto: '4970', betrag: -gebuehr, text: 'SumUp Gebühren', rgnr: null }],
}], 'Admin'));
const monat = async (jahr: number, m: number) => (await call('GET', `${CH}/monat?jahr=${jahr}&monat=${m}`)).body;

test('Einstellungen: kein Stichtag nach Zahlungstag mehr', async () => {
  const cfg = (await call('GET', `${CH}/init?jahr=2027`)).body.cfg;
  assert.ok(!('zahlungstag_ab' in cfg));
  assert.equal((await call('PUT', `${CH}/cfg`, cfg)).status, 200);
});

test('vor der Umstellung: Kartenzahlung ist erst mit der Auszahlung Umsatz und zählt im Monat der gebuchten Gutschrift', async () => {
  // Januar: 50 € am Leser bezahlt, aber erst im Februar ausgezahlt – im Januar ist nichts zu sehen
  const jan0 = await monat(2027, 1);
  assert.deepEqual([jan0.eingang.gesamt, jan0.sumup.anzahl, jan0.sumup.ausgezahlt], [0, 0, 0]);
  assert.deepEqual((await call('GET', `${CH}/geldeingang?jahr=2027&monat=1`)).body.karten, []);
  // Februar: beide Zahlungen ausgezahlt, noch nicht gebucht
  const feb0 = await monat(2027, 2);
  assert.deepEqual([feb0.eingang.gesamt, feb0.sumup.anzahl, feb0.sumup.ausgezahlt, feb0.sumup.gebucht], [0, 2, 80, 0]);

  const [g] = await gutschrift('2027-02-04', 80, 0.8);
  beleg = g.internenr;
  assert.deepEqual((await sql`select distinct internenr from tco.su_auszahlungen`).map((x) => x.internenr), [beleg]);
  const ej = await einzahlungenJahr(sql as any, '8005', 2027);
  assert.deepEqual([ej.gesamt.get(1) ?? 0, Math.abs(ej.gesamt.get(2) ?? 0), Math.abs(ej.karte.get(2) ?? 0)], [0, 80, 80]);
  const jan = await monat(2027, 1), feb = await monat(2027, 2);
  assert.equal(jan.eingang.gesamt, 0, 'Januar bleibt, wie er war');
  assert.equal(jan.offen, jan0.offen);
  assert.deepEqual([feb.eingang.gesamt, feb.eingang.karte, feb.eingang.bar, feb.eingang.sonst], [80, 80, 0, 0]);
  assert.deepEqual([feb.sumup.gebucht, feb.sumup.gebuehren], [80, 0.8]);
  assert.equal(feb.vortrag, jan.offen);
  // gespeicherte Forderungsliste rechnet gleich
  assert.equal((await call('POST', `${CH}/berechnen`, { jahr: 2027, monat: 1 })).status, 200);
  const liste = (await call('GET', `${CH}/init?jahr=2027`)).body.forderungen;
  assert.equal(liste.find((x: any) => x.monat === 1).einzahlungen, 0);
  assert.deepEqual([liste.find((x: any) => x.monat === 2).einzahlungen, liste.find((x: any) => x.monat === 2).offene_posten], [-80, feb.offen]);
});

test('Geldeingang: ausgezahlte Kartenzahlungen – auch aus dem Vormonat – mit FI-Beleg; Klärfälle nach Zahlungstag', async () => {
  const r = (await call('GET', `${CH}/geldeingang?jahr=2027&monat=2`)).body;
  assert.deepEqual(r.karten.map((k: any) => [k.code, k.betrag, k.ausgezahlt, k.internenr]).sort(), [['A1', 50, '2027-02-03', beleg], ['B2', 30, '2027-02-03', beleg]]);
  assert.deepEqual(r.auszahlungen, [{ tag: '2027-02-03', anzahl: 2, brutto: 80, gebuehr: 0.8, internenr: beleg }]);
  assert.ok(r.klaeren.every((k: any) => k.tag >= '2027-02-01'));
  assert.equal(r.buchungen.length, 1);
  assert.equal(r.buchungen[0].sumup, true);
  assert.equal(r.bar.length, 0);
});

test('Bargeld zählt direkt mit der Buchung über die Kasse', async () => {
  const vorher = (await monat(2027, 3)).offen;
  await sql.begin((tx) => umsaetzeBuchen(tx as any, [{ konto: '1000', datum: '2027-03-10', text: 'Einzahlung Wirtin', betrag: 120, positionen: [{ gkonto: '8005', betrag: 120, text: 'Einzahlung Wirtin', rgnr: null }] }], 'Admin'));
  const m = await monat(2027, 3);
  assert.deepEqual([m.eingang.gesamt, m.eingang.bar, m.eingang.karte], [120, 120, 0]);
  assert.equal(m.offen, Math.round((vorher - 120) * 100) / 100);
  // zugeordnete Paperless-Dokumente der Buchung kommen mit, damit die Seite sie direkt öffnen kann
  const [b] = (await call('GET', `${CH}/geldeingang?jahr=2027&monat=3`)).body.buchungen;
  assert.deepEqual(b.belege, []);
  await sql`insert into tco.fipapermap (internenr, konto, doknr) values (${b.internenr}, '', '0000003402')`;
  assert.deepEqual((await call('GET', `${CH}/geldeingang?jahr=2027&monat=3`)).body.buchungen[0].belege, ['3402']);
});

test('Storno des FI-Belegs löst die Verknüpfung, die Gutschrift zählt nicht mehr; erneut buchen verknüpft wieder', async () => {
  await sql.begin((tx) => stornieren(tx as any, beleg, 'Test', 'Admin'));
  assert.equal((await sql`select 1 from tco.su_auszahlungen where internenr is not null`).length, 0);
  const f = await monat(2027, 2);
  assert.deepEqual([f.eingang.gesamt, f.eingang.karte, f.eingang.sonst, f.sumup.ausgezahlt, f.sumup.gebucht], [0, 0, 0, 80, 0]);
  assert.equal((await call('GET', `${CH}/geldeingang?jahr=2027&monat=2`)).body.buchungen.length, 0);
  const [g] = await gutschrift('2027-02-05', 80, 0.8);
  assert.equal((await monat(2027, 2)).eingang.karte, 80);
  assert.equal((await sql`select count(*)::int as n from tco.su_auszahlungen where internenr = ${g.internenr}`)[0].n, 2);
});

test('Jahreswechsel: Zahlung im Dezember, Auszahlung im Januar zählt im Januar; fehlgeschlagene Auszahlung zählt nie', async () => {
  await sql`insert into tco.su_transaktionen (id, code, zeitpunkt, betrag, status, art, weg) values ('t3', 'C3', '2027-12-30T18:00:00Z', 40, 'SUCCESSFUL', 'PAYMENT', 'POS'),
            ('t4', 'D4', '2027-12-29T18:00:00Z', 15, 'SUCCESSFUL', 'PAYMENT', 'POS')`;
  await sql`insert into tco.su_auszahlungen (id, typ, code, datum, betrag, gebuehr, status) values ('p3', 'PAYOUT', 'C3', '2028-01-04', 40, 0.4, 'SUCCESSFUL'),
            ('p4', 'PAYOUT', 'D4', '2028-01-04', 15, 0.1, 'FAILED')`;
  const vorher = (await monat(2027, 12)).offen;
  await gutschrift('2028-01-05', 40, 0.4);
  const dez = await monat(2027, 12), jan = await monat(2028, 1);
  assert.deepEqual([dez.eingang.gesamt, dez.sumup.ausgezahlt, dez.offen], [0, 0, vorher], 'Dezember bleibt unverändert');
  assert.deepEqual([jan.eingang.karte, jan.sumup.ausgezahlt, jan.sumup.gebucht], [40, 40, 40]);
});

test('Gutschrift vor den Auszahlungsdaten gebucht: Nachverknüpfen findet den Beleg über den Bankbetrag, auch bei falsch aufgeteilten Gebühren', async () => {
  const buchen = (datum: string, bank: number, theke: number) => sql.begin((tx) => umsaetzeBuchen(tx as any, [{
    konto: '1200', datum, text: 'SUMUP LIMITED PAYOUT', betrag: bank,
    positionen: [{ gkonto: '8005', betrag: theke, text: 'SUMUP LIMITED PAYOUT', rgnr: null }, { gkonto: '4970', betrag: -Math.round((theke - bank) * 100) / 100, text: 'SumUp Gebühren', rgnr: null }],
  }], 'Admin'));
  const [a] = await buchen('2028-03-01', 5.92, 6);
  const [b] = await buchen('2028-03-08', 10.85, 21.85); // Gebühr von Hand falsch: 11,00 statt 0,15
  const [c] = await buchen('2028-03-15', 5.92, 6); // gleicher Betrag wie a
  const [d] = await buchen('2028-03-22', 12.82, 13);
  await sql.begin((tx) => stornieren(tx as any, d.internenr, 'Test', 'Admin'));
  await sql`insert into tco.su_auszahlungen (id, typ, code, datum, betrag, gebuehr, status) values
            ('n1', 'PAYOUT', 'N1', '2028-03-01', 6, 0.08, 'SUCCESSFUL'), ('n2', 'PAYOUT', 'N2', '2028-03-08', 11, 0.15, 'SUCCESSFUL'),
            ('n3', 'PAYOUT', 'N3', '2028-03-15', 6, 0.08, 'SUCCESSFUL'), ('n4', 'PAYOUT', 'N4', '2028-03-22', 13, 0.18, 'SUCCESSFUL')`;
  assert.equal(await sumupNachverknuepfen(sql as any), 3);
  assert.deepEqual((await sql`select internenr from tco.su_auszahlungen where id like 'n%' order by id`).map((x) => x.internenr), [a.internenr, b.internenr, c.internenr, null]);
  assert.equal(await sumupNachverknuepfen(sql as any), 0, 'zweiter Lauf ändert nichts');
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

test('Gebuchte Belege ohne ausgelesene Positionen fallen auf, solange die Getränkerechnung fehlt', async () => {
  const v = await vereinLesen();
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('3200', 'Wareneingang', ''), ('4990', 'Aufwand Spielbetrieb', '') on conflict do nothing`;
  await sql.begin((tx) => umsaetzeBuchen(tx as any, [
    { konto: '1200', datum: '2027-08-25', text: 'Auslagen', betrag: -100, positionen: [{ gkonto: '3200', betrag: -40, text: 'Getränke', rgnr: null }, { gkonto: '4990', betrag: -60, text: 'Bälle', rgnr: null }] },
    { konto: '1200', datum: '2027-08-28', text: 'Einkauf', betrag: -25, positionen: [{ gkonto: '3200', betrag: -25, text: 'Getränke', rgnr: null }] }], 'Admin'));
  const nr = async (b: number) => (await sql`select internenr from tco.fibuchungen where konto = '3200' and abs(betrag) = ${b}`)[0].internenr as string;
  const [geteilt, einzeln] = [await nr(40), await nr(25)];
  await sql`insert into tco.fipapermap (internenr, konto, doknr) values (${geteilt}, '', '901'), (${geteilt}, '', '902'), (${geteilt}, '', '903'), (${einzeln}, '', '0000000904')`;
  const doc = (doknr: string, internenr: string, betrag: number, json: string | null = null) => ({ doknr, internenr, titel: '', created: '2027-08-21', betrag, auftragsnr: '', json });
  const docs = [doc('901', geteilt, 40), doc('902', geteilt, 60), doc('903', geteilt, 0), doc('904', einzeln, 24.5), doc('905', einzeln, 25, '{}')];
  const offen = async () => (await ohnePositionen(sql as any, { ...v, ch_konto_ware: '3200' }, docs)).map((d) => d.doknr);
  assert.deepEqual(await offen(), ['901', '903', '904'], 'der Beleg der anderen Zeile (902) und Belege mit Positionen (905) fehlen');
  await sql`insert into tco.werg_beleg (rgnr, doknr, zuord_art) values ('55213', '901', 'M')`;
  assert.deepEqual(await offen(), ['904']);
});

test('Persönliche Einstellung „clubhaus.ansicht“: Vorgabe bisher, umschaltbar', async () => {
  assert.equal((await call('GET', '/api/auth/me')).body.einstellungen['clubhaus.ansicht'], 'bisher');
  assert.equal((await call('PUT', '/api/auth/einstellungen/clubhaus.ansicht', { wert: 'neu' })).status, 200);
  assert.equal((await call('GET', '/api/auth/me')).body.einstellungen['clubhaus.ansicht'], 'neu');
});
