/**
 * Bankimport: Zahler über die IBAN (Issue #813) – Rechenteil und Ablauf mit Datenbank.
 * IBAN des Zahlungsbeteiligten wird gelesen, der Zahler (Mitglied, auch als abweichender Zahler) erkannt, seine offenen
 * Hallenrechnungen vorgeschlagen (eine oder mehrere, deren Summe passt), die IBAN an der Buchung gespeichert und beim
 * nächsten Import für die Historie genutzt.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { postenZumBetrag, zahlerIban, zahlerText } from '../../modules/tco/server/fi/zahler.js';

test('IBAN aus der Bankdatei: normalisiert, ungültige verworfen', () => {
  assert.equal(zahlerIban('de89 3704 0044 0532 0130 00'), 'DE89370400440532013000');
  assert.equal(zahlerIban('DE11'), null);
  assert.equal(zahlerIban(''), null);
  assert.equal(zahlerIban('DE89370400440532013001'), null, 'Prüfziffer falsch');
});

test('Offene Posten zum Betrag: genau einer, sonst kleinste passende Kombination', () => {
  const p = [{ nr: '2026_003', offen: 30 }, { nr: '2026_001', offen: 50 }, { nr: '2026_002', offen: 20 }];
  assert.deepEqual(postenZumBetrag(p, 50).map((x) => x.nr), ['2026_001']);
  assert.deepEqual(postenZumBetrag(p, 80).map((x) => x.nr), ['2026_001', '2026_003']);
  assert.deepEqual(postenZumBetrag(p, 100).map((x) => x.nr), ['2026_001', '2026_002', '2026_003']);
  assert.deepEqual(postenZumBetrag(p, 45), []);
  assert.deepEqual(postenZumBetrag(p, 0), []);
  // gleicher Betrag zweimal: die ältere Rechnung
  assert.deepEqual(postenZumBetrag([{ nr: '2026_009', offen: 24 }, { nr: '2026_004', offen: 24 }], 24).map((x) => x.nr), ['2026_004']);
});

test('Hinweistext nennt Zahler und offene Posten', () => {
  const t = zahlerText({ adrnr: '1', name: 'Erika Muster', fuer: ['1'] }, [{ art: 'halle', nr: '2026_001', kunde: '', offen: 12.5 }]);
  assert.equal(t, 'Zahler über IBAN erkannt: Erika Muster – offen: Hallenrechnung 2026_001 (12,50 €)');
  assert.match(zahlerText({ adrnr: '1', name: 'X', fuer: [] }, []), /keine offenen Posten/);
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

test('Bankimport: Zahler über IBAN, mehrere Rechnungen, Kind des Zahlers, Historie per IBAN', { skip: !mitDb }, async () => {
  const sql = db!.sql;
  const konten = 'KONTO;NAME;KENNZAHL\n1200;Girokonto Testbank;BA\n8003;Hallenmiete;\n8100;Spenden;\n2300;Versicherungen;\n';
  const rg = 'RGNR_TXT;JAHR;RGNR;KUNDE;BETRAG;STATUS;ANGELEGT_AM;VERSENDET;ADRNR;DOKNR\n' +
    '2026_021;2026;21;ERIKA MUSTER;30,00;3;20261001;20261002;0000000501;\n' +
    '2026_022;2026;22;ERIKA MUSTER;50,00;3;20261001;20261002;0000000501;\n' +
    '2026_023;2026;23;PAUL MUSTER;25,00;3;20261001;20261002;0000000502;\n' +
    '2026_024;2026;24;HANS ANDERS;40,00;3;20261001;20261002;0000000503;\n';
  let r = await call('POST', '/api/m/tco/import/ausfuehren', { modus: 'neu', dateien: [
    { name: 'ZTCO_FIKONTEN.CSV', data: b64(konten) }, { name: 'ZTCO_RGKOPF.CSV', data: b64(rg) },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, iban1) values
            ('0000000501', 'Erika', 'Muster', 'DE89 3704 0044 0532 0130 00'),
            ('0000000503', 'Hans', 'Anders', 'DE75512108001245126199')`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, adrnrkih) values ('0000000502', 'Paul', 'Muster', '0000000501')`;

  const kopf = 'Bezeichnung Auftragskonto;IBAN Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Saldo nach Buchung\n';
  const z = (tag: string, name: string, iban: string, zweck: string, betrag: string) =>
    `Girokonto;DE02120300000000202051;Testbank;${tag};${tag};${name};${iban};Gutschrift;${zweck};${betrag};\n`;
  const csv = kopf
    + z('03.11.2026', 'E. Muster', 'DE89370400440532013000', 'Hallenstunden Oktober', '80,00')
    + z('04.11.2026', 'Muster Erika', 'DE89370400440532013000', 'Paul Halle', '25,00')
    + z('05.11.2026', 'Hans Anders', 'DE75512108001245126199', 'Halle', '15,00');
  r = await call('POST', `${F}/bank/lesen`, { konto: '1200', data: b64(csv) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const u = (betrag: number) => r.body.umsaetze.find((x: any) => x.betrag === betrag);

  // 80 € = 2026_021 (30) + 2026_022 (50), ohne Rechnungsnummer im Verwendungszweck
  assert.equal(u(80).zahlerIban, 'DE89370400440532013000');
  assert.equal(u(80).zahler.name, 'Erika Muster');
  assert.deepEqual(u(80).positionen.map((p: any) => [p.gkonto, p.betrag, p.rgnr]), [['8003', 30, '2026_021'], ['8003', 50, '2026_022']]);
  assert.match(u(80).herkunft, /IBAN von Erika Muster/);
  // 25 € = Rechnung des Kindes, dessen abweichender Zahler sie ist
  assert.deepEqual(u(25).positionen.map((p: any) => p.rgnr), ['2026_023']);
  // 15 € passt zu keiner offenen Rechnung: nur Hinweis
  assert.equal(u(15).positionen.length, 0);
  assert.match(u(15).zahlerText, /Hans Anders – offen: Hallenrechnung 2026_024 \(40,00 €\)/);

  // Buchen speichert die IBAN an der Kopfzeile; Spende von Hans Anders auf 8100
  const neu = r.body.umsaetze.map((x: any) => ({ datum: x.datum, text: x.buchungsText, betrag: x.betrag, zahlerIban: x.zahlerIban,
    positionen: x.positionen.length ? x.positionen : [{ gkonto: '8100', betrag: x.betrag }] }));
  r = await call('POST', `${F}/buchen`, { konto: '1200', umsaetze: neu });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ibans = await sql`select zahler_iban from tco.fibuchungen where konto = '1200' and posnr = 0 order by internenr`;
  assert.deepEqual(ibans.map((x) => x.zahler_iban), ['DE89370400440532013000', 'DE89370400440532013000', 'DE75512108001245126199']);
  const st = await sql`select rgnr_txt, status from tco.rgkopf where rgnr_txt in ('2026_021', '2026_022', '2026_023') order by 1`;
  assert.deepEqual(st.map((x) => x.status), ['4', '4', '4']);

  // nächster Import: anderer Name, gleiche IBAN → Historie über die IBAN (8100), nicht über den Namen
  const csv2 = kopf + z('01.12.2026', 'Familie Anders', 'DE75512108001245126199', 'Spende', '15,00');
  r = await call('POST', `${F}/bank/lesen`, { konto: '1200', data: b64(csv2) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const x = r.body.umsaetze[0];
  assert.equal(x.positionen[0].gkonto, '8100');
  assert.match(x.herkunft, /^Historie \(IBAN\): 1× auf 8100/);
});
