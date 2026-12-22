/**
 * Bankimport: sichere Treffer automatisch buchen (modules/tco/server/fi/sicher.ts, automatik.ts, 22.12.2026).
 * Rechenteil ohne Datenbank; mit Datenbank: Probelauf, eingeschaltet beim Einlesen der Datei, kein erneutes Buchen nach
 * Storno, Job über die abgerufenen Umsätze, Kontrollliste und Arbeitsvorrat.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sicherPruefen, type SicherEingabe, type SicherKontext } from '../../modules/tco/server/fi/sicher.js';

const x = (o: Partial<SicherEingabe> = {}): SicherEingabe => ({
  status: 'neu', betrag: 30, quelle: 'RECHNUNG_TEXT', positionen: [{ gkonto: '8003', betrag: 30, rgnr: '2026_001' }], laufid: null, rueck: null, ...o,
});
const k = (o: Partial<SicherKontext> = {}): SicherKontext => ({
  offen: new Map([['2026_001', 30], ['2026_002', 20], ['2026_003', 30]]), nummern: ['2026_001'], posten: [], mehrfach: new Set(), auffaellig: false, ...o,
});
const halle = (nr: string, offen: number) => ({ art: 'halle' as const, nr, offen });

test('sicher: Rechnungsnummer im Text und Betrag genau', () => {
  assert.equal(sicherPruefen(x(), k()).sicher, true);
  // Rechnung auf zwei Erlöskonten aufgeteilt
  assert.equal(sicherPruefen(x({ positionen: [{ gkonto: '8003', betrag: 10, rgnr: '2026_001' }, { gkonto: '8009', betrag: 20, rgnr: '2026_001' }] }), k()).sicher, true);
});

test('nicht sicher: Teil- und Überzahlung, fremde Quellen, mehrere Nummern, doppelt, auffällig, Ausgang', () => {
  const nein = (e: Partial<SicherEingabe>, c: Partial<SicherKontext> = {}) => assert.equal(sicherPruefen(x(e), k(c)).sicher, false, JSON.stringify(e));
  nein({ betrag: 25, positionen: [{ gkonto: '8003', betrag: 25, rgnr: '2026_001' }] });
  nein({ betrag: 35, positionen: [{ gkonto: '8003', betrag: 35, rgnr: '2026_001' }] });
  nein({ quelle: 'RECHNUNG_BETRAG' });
  nein({ quelle: 'HISTORIE_IBAN', positionen: [{ gkonto: '8100', betrag: 30 }] });
  nein({}, { nummern: ['2026_001', '2026_002'] });
  nein({}, { mehrfach: new Set(['2026_001']) });
  nein({}, { auffaellig: true });
  nein({}, { offen: new Map() });
  nein({ positionen: [{ gkonto: '8003', betrag: 30, rgnr: null }] });
  nein({ status: 'gebucht' });
  nein({ betrag: -30 });
  nein({ laufid: '7' });
});

test('IBAN: nur eindeutig', () => {
  const iban = { quelle: 'RECHNUNG_IBAN' as const };
  assert.equal(sicherPruefen(x(iban), k({ nummern: [], posten: [halle('2026_001', 30), halle('2026_002', 20)] })).sicher, true);
  // zwei Rechnungen bzw. eine Verzehrrechnung mit gleichem Betrag
  assert.equal(sicherPruefen(x(iban), k({ posten: [halle('2026_001', 30), halle('2026_003', 30)] })).sicher, false);
  assert.equal(sicherPruefen(x(iban), k({ posten: [halle('2026_001', 30), { art: 'verzehr', nr: 'V1', offen: 30 }] })).sicher, false);
  // mehrere Rechnungen: nur, wenn damit alles Offene bezahlt ist
  const zwei = { ...iban, betrag: 50, positionen: [{ gkonto: '8003', betrag: 30, rgnr: '2026_001' }, { gkonto: '8003', betrag: 20, rgnr: '2026_002' }] };
  assert.equal(sicherPruefen(x(zwei), k({ posten: [halle('2026_001', 30), halle('2026_002', 20)] })).sicher, true);
  assert.equal(sicherPruefen(x(zwei), k({ posten: [halle('2026_001', 30), halle('2026_002', 20), halle('2026_003', 30)] })).sicher, false);
});

// ---------------------------------------------------------------- mit Datenbank
const url = process.env.TEST_DATABASE_URL;
const mitDb = !!url && /test/i.test(url.split('/').pop() ?? '');
if (mitDb) {
  process.env.DATABASE_URL = url;
  process.env.PORTAL_MODULES = 'tco';
}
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
const IBAN = 'DE02120300000000202051';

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
after(async () => {
  await app?.close();
  await db?.sql.end();
});

const kopf = 'Bezeichnung Auftragskonto;IBAN Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Saldo nach Buchung\n';
const z = (tag: string, name: string, iban: string, zweck: string, betrag: string) =>
  `Girokonto;${IBAN};Testbank;${tag};${tag};${name};${iban};Gutschrift;${zweck};${betrag};\n`;
const datei = kopf
  + z('03.11.2026', 'Erika Muster', '', 'Rechnung 2026_031', '30,00')                         // Nummer + Betrag → sicher
  + z('04.11.2026', 'H. Anders', 'DE75512108001245126199', 'Hallenmiete', '40,00')             // IBAN, einzige mit 40 € → sicher
  + z('05.11.2026', 'Paul Klein', '', 'RG 2026_033', '20,00')                                  // Teilzahlung
  + z('06.11.2026', 'Unbekannt', '', 'Tennis', '55,00');                                       // nur Betrag
const lesen = (data = datei) => call('POST', `${F}/bank/lesen`, { konto: '1200', data: b64(data), automatik: true });
const buchungen = async () => (await db!.sql`select internenr, datum::text, soll::float8 as soll, erfasst_von from tco.fibuchungen where konto = '1200' and posnr = 0 and storno_zu is null order by internenr`);
const status = async () => Object.fromEntries((await db!.sql`select rgnr_txt, status from tco.rgkopf order by 1`).map((r) => [r.rgnr_txt, r.status]));

test('Einlesen: ohne IBAN-Zuordnung nichts, Probelauf hält nur fest, eingeschaltet bucht nur Sicheres', { skip: !mitDb }, async () => {
  const sql = db!.sql;
  const konten = 'KONTO;NAME;KENNZAHL\n1200;Girokonto Testbank;BA\n8003;Hallenmiete;\n8100;Spenden;\n';
  const rg = 'RGNR_TXT;JAHR;RGNR;KUNDE;BETRAG;STATUS;ANGELEGT_AM;VERSENDET;ADRNR;DOKNR\n'
    + '2026_031;2026;31;ERIKA MUSTER;30,00;3;20261001;20261002;0000000601;4711\n'
    + '2026_032;2026;32;HANS ANDERS;40,00;3;20261001;20261002;0000000602;\n'
    + '2026_033;2026;33;PAUL KLEIN;50,00;3;20261001;20261002;0000000603;\n'
    + '2026_034;2026;34;OTTO GROSS;55,00;3;20261001;20261002;0000000604;\n';
  let r = await call('POST', '/api/m/tco/import/ausfuehren', { modus: 'neu', dateien: [
    { name: 'ZTCO_FIKONTEN.CSV', data: b64(konten) }, { name: 'ZTCO_RGKOPF.CSV', data: b64(rg) },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, iban1) values ('0000000602', 'Hans', 'Anders', 'DE75512108001245126199')`;

  // Vorgabe Probelauf; Konto noch keiner IBAN zugeordnet → Hinweis, kein Eintrag
  r = await lesen();
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.automatik.modus, 'PROBE');
  assert.match(r.body.automatik.warnungen[0], /noch keiner IBAN zugeordnet/);
  assert.deepEqual(r.body.umsaetze.map((u: any) => u.sicher), [true, true, false, false]);
  assert.match(r.body.umsaetze[2].sicherGrund, /weicht vom offenen Betrag ab/);

  await sql`insert into tco.fibankiban (konto, iban) values ('1200', ${IBAN})`;
  r = await lesen();
  assert.equal(r.body.automatik.probe, 2);
  assert.match(r.body.automatik.text, /Probelauf: 2 sichere Treffer wären/);
  assert.equal((await buchungen()).length, 0);
  r = await lesen();                                    // zweimal eingelesen: weiter zwei Einträge
  r = await call('GET', `${F}/automatik`);
  assert.deepEqual(r.body.eintraege.map((e: any) => [e.status, e.betrag, e.so_gebucht]), [['PROBE', 40, false], ['PROBE', 30, false]]);
  r = await call('GET', '/api/arbeitsvorrat');
  assert.match(JSON.stringify(r.body), /2 automatische Zuordnungen prüfen/);

  // einschalten: die beiden sicheren werden gebucht, der Rest bleibt neu
  r = await call('PUT', `${F}/automatik/cfg`, { modus: 'AN' });
  assert.equal(r.status, 200);
  r = await lesen();
  assert.equal(r.body.automatik.gebucht, 2, JSON.stringify(r.body.automatik));
  assert.deepEqual(r.body.umsaetze.map((u: any) => u.status), ['gebucht', 'gebucht', 'neu', 'neu']);
  assert.deepEqual((await buchungen()).map((b) => [b.soll, b.erfasst_von]), [[30, 'Automatik'], [40, 'Automatik']]);
  assert.deepEqual(await status(), { '2026_031': '4', '2026_032': '4', '2026_033': '3', '2026_034': '3' });
  // Rechnungs-PDF hängt als Beleg an der Buchung
  const [beleg] = await sql`select ltrim(doknr, '0') as dok from tco.fipapermap`;
  assert.equal(beleg.dok, '4711');
  r = await lesen();
  assert.equal(r.body.automatik.gebucht, 0);
  assert.equal((await buchungen()).length, 2);
});

test('Nach einem Storno bucht die Automatik denselben Umsatz nicht noch einmal', { skip: !mitDb }, async () => {
  const [b] = await buchungen();
  let r = await call('POST', `${F}/storno`, { internenr: b.internenr, grund: 'falsch' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await status())['2026_031'], '3');
  r = await lesen();
  assert.equal(r.body.umsaetze[0].status, 'neu');
  assert.equal(r.body.umsaetze[0].sicher, true);
  assert.equal(r.body.automatik.gebucht, 0);
  // auch ohne Eintrag in der Liste (von Hand gebucht und storniert)
  await db!.sql`delete from tco.fi_auto`;
  r = await lesen();
  assert.equal(r.body.automatik.gebucht, 0);
  assert.equal((await status())['2026_031'], '3');
});

test('Job bucht aus den abgerufenen Umsätzen; Kontrollliste abhaken; Aus = nichts', { skip: !mitDb }, async () => {
  const sql = db!.sql;
  const { autobuchenJob } = await import('../../modules/tco/server/fi/automatik.js');
  const { withChange } = db!;
  const { heute } = await import('../src/datum.js');
  const lauf = () => autobuchenJob((fn) => withChange({ userId: null, username: 'JOB', action: 'FI_AUTOMATIK' }, (tx) => fn(tx)), () => undefined);
  assert.equal(await lauf(), null, 'keine abgerufenen Umsätze');
  await sql`insert into tco.bank_umsatz (iban, datum, betrag, name, zweck, schluessel, format) values
            (${IBAN}, ${heute()}, 50, 'Paul Klein', 'Rechnung 2026_033', 'a', 'CAMT'), (${IBAN}, ${heute()}, 55, 'Otto', 'Tennis', 'b', 'CAMT')`;
  await call('PUT', `${F}/automatik/cfg`, { modus: 'AUS' });
  assert.equal(await lauf(), null);
  await call('PUT', `${F}/automatik/cfg`, { modus: 'AN' });
  // zwei Läufe gleichzeitig buchen nicht doppelt
  const t = await Promise.all([lauf(), lauf()]);
  assert.equal(t.filter((y) => y && /1 sicherer Treffer automatisch gebucht \(50,00/.test(y)).length, 1, JSON.stringify(t));
  assert.equal((await status())['2026_033'], '4');
  assert.equal((await status())['2026_034'], '3');
  assert.equal((await buchungen()).filter((b) => b.soll === 50).length, 1);

  let r = await call('GET', `${F}/automatik`);
  const ids = r.body.eintraege.map((e: any) => e.id);
  assert.equal(ids.length, 1);
  r = await call('POST', `${F}/automatik/geprueft`, { ids });
  assert.match(r.body.text, /1 Eintrag/);
  assert.equal((await call('GET', `${F}/automatik`)).body.eintraege.length, 0);
  assert.equal((await call('GET', `${F}/automatik?alle=1`)).body.eintraege.length, 1);
  assert.doesNotMatch(JSON.stringify((await call('GET', '/api/arbeitsvorrat')).body), /automatische Zuordnung/);
});

test('Abgeschlossene Periode: nichts gebucht, Fehler steht in der Kontrollliste', { skip: !mitDb }, async () => {
  const sql = db!.sql;
  await sql`update tco.rgkopf set status = '3' where rgnr_txt = '2026_034'`;
  let r = await call('POST', `${F}/perioden/abschliessen`, { jahr: 2026, monat: 10 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await lesen(kopf + z('20.10.2026', 'Otto Gross', '', 'Rechnung 2026_034', '55,00'));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.automatik.fehler, 1);
  assert.equal((await status())['2026_034'], '3');
  r = await call('GET', `${F}/automatik`);
  assert.equal(r.body.eintraege[0].status, 'FEHLER');
});
