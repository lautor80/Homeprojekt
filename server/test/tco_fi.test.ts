/**
 * Integrationstest FI Belege (Bankimport, Buchen, Rechnung, Belege, Storno, Unveränderlichkeit).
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

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const b64 = (s: string, enc: BufferEncoding = 'utf8') => Buffer.from(s, enc).toString('base64');
const F = '/api/m/tco/fi';

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
});
after(async () => {
  await app?.close();
  await sql.end();
});

test('FI Belege: Bankimport, Buchen, Rechnung, Storno', async () => {
  // ---- Stammdaten aus SAP
  const konten = 'KONTO;NAME;KENNZAHL\n1200;Girokonto Testbank;BA\n1000;Kasse;BK\n654;Darlehen;BA\n4970;Kosten Geldverkehr;\n8003;Hallenmiete;\n8005;Clubheimerträge;\n2300;Versicherungen;\n8100;Spenden;\n';
  const bankab = 'JAHR;KONTO;ANFANGSBESTAND;ENDBESTAND\n2026;1200;1.000,00;\n';
  const rg = 'RGNR_TXT;JAHR;RGNR;KUNDE;BETRAG;STATUS;ANGELEGT_AM;VERSENDET;ADRNR;DOKNR\n' +
    '2026_014;2026;14;ERIKA MUSTER;80,00;3;20261001;20261002;9900000017;000321\n' +
    '2026_015;2026;15;MAX MEIER;100,00;3;20261001;20261002;0000000012;\n';
  const alt = 'INTERNENR;KONTO;POSNR;JAHR;MONAT;DATUM;TEXT;BETRAG;BELNR;GKONTO;SOLL;HABEN\n' +
    '0000000100;1200;000;2026;10;20261005;Allianz Versicherung Beitrag;120,00;55;2300;0;120,00\n' +
    '0000000100;2300;000;2026;10;20261005;Allianz Versicherung Beitrag;120,00;55;1200;120,00;0\n' +
    '0000000101;1200;000;2026;11;20261102;Allianz Versicherung Beitrag;120,00;56;2300;0;120,00\n' +
    '0000000101;2300;000;2026;11;20261102;Allianz Versicherung Beitrag;120,00;56;1200;120,00;0\n';
  const map = 'INTERNENR;KONTO;DOKNR\n0000000100;;000777\n0000000101;;000777\n';
  let r = await call('POST', '/api/m/tco/import/ausfuehren', { modus: 'neu', dateien: [
    { name: 'ZTCO_FIKONTEN.CSV', data: b64(konten) }, { name: 'ZTCO_FIBANKAB.CSV', data: b64(bankab) },
    { name: 'ZTCO_RGKOPF.CSV', data: b64(rg) }, { name: 'ZTCO_FIBUCHUNGEN.CSV', data: b64(alt) }, { name: 'ZTCO_FIPAPERMAP.CSV', data: b64(map) },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // ---- Liste und Salden
  r = await call('GET', `${F}/buchungen?von=2026-10-01&bis=2026-11-30&konto=1200`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.zeilen.length, 2);
  assert.deepEqual([r.body.salden.jahresanfang, r.body.salden.aktuell], [1000, 760]);
  assert.equal(r.body.salden.art, 'bestand');
  // Aufwands-/Erlöskonten: kein Vortrag, nur die Buchungen des gewählten Zeitraums (Geldkonten behalten den Bestand)
  r = await call('GET', `${F}/buchungen?von=2026-11-01&bis=2026-11-30&konto=2300`);
  assert.deepEqual([r.body.salden.art, r.body.salden.jahresanfang, r.body.salden.aktuell, r.body.salden.aktuellDatum], ['zeitraum', 0, 120, '2026-11-02']);
  assert.deepEqual(r.body.salden.tag, { '2026-11-02': 120 });
  r = await call('GET', `${F}/buchungen?von=2026-10-01&bis=2026-11-30&konto=2300`);
  assert.deepEqual([r.body.salden.aktuell, r.body.salden.tag], [240, { '2026-10-05': 120, '2026-11-02': 240 }]);
  r = await call('GET', `${F}/buchungen?von=2026-10-01&bis=2026-11-30&konto=1200`);
  assert.equal(r.body.zeilen[0].anhaenge, 1);

  // ---- Bankimport: Hallenrechnung, SumUp, bereits gebucht, Historie mit Dauerbeleg, unbekannt
  const csv = 'sep=;\nBezeichnung Auftragskonto;IBAN Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Saldo nach Buchung\n' +
    'Girokonto;DE02120300000000202051;Testbank;03.11.2026;03.11.2026;Erika Muster;DE11;Gutschrift;"Rechnung 2026 014\nHalle";80,00;920,00\n' +
    'Girokonto;DE02120300000000202051;Testbank;02.11.2026;02.11.2026;Allianz Versicherung;DE22;Lastschrift;Beitrag;-120,00;760,00\n' +
    'Girokonto;DE02120300000000202051;Testbank;04.11.2026;04.11.2026;SumUp Payments;DE33;Gutschrift;Auszahlung;95,50;1.015,50\n' +
    'Girokonto;DE02120300000000202051;Testbank;04.11.2026;04.11.2026;Max Meier;DE44;Gutschrift;Hallenmiete 2026_015 Teil;40,00;1.055,50\n' +
    'Girokonto;DE02120300000000202051;Testbank;05.11.2026;05.11.2026;Allianz Versicherung;DE22;Lastschrift;Beitrag Dezember;-120,00;935,50\n' +
    'Girokonto;DE02120300000000202051;Testbank;05.11.2026;05.11.2026;Unbekannt GmbH;DE55;Gutschrift;Spende;50,00;985,50\n';
  r = await call('POST', `${F}/bank/lesen`, { konto: '1200', data: b64(csv, 'latin1') });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const d = r.body;
  assert.equal(d.iban, 'DE02120300000000202051');
  assert.equal(d.endsaldo, 985.5);
  const u = (name: string, zweck?: string) => d.umsaetze.find((x: any) => x.name === name && (!zweck || x.zweck.startsWith(zweck)));
  assert.equal(u('Erika Muster').zweck, 'Rechnung 2026 014 Halle'); // Zeilenumbruch → Leerzeichen
  assert.deepEqual([u('Erika Muster').positionen[0].gkonto, u('Erika Muster').positionen[0].rgnr], ['8003', '2026_014']);
  assert.match(u('Allianz Versicherung', 'Beitrag').statusText, /bereits gebucht \(intern 0000000101\)/);
  assert.deepEqual(u('SumUp Payments').positionen.map((p: any) => p.gkonto), ['8005', '4970']);
  assert.equal(u('SumUp Payments').positionen[1].abzug, true, 'SumUp-Gebühr wird abgezogen');
  const allianz = u('Allianz Versicherung', 'Beitrag Dezember');
  assert.equal(allianz.status, 'neu');
  assert.equal(allianz.positionen[0].gkonto, '2300');
  assert.equal(allianz.art, 'historie');
  assert.deepEqual(allianz.belegVorschlag.doks, [777]);
  assert.equal(u('Unbekannt GmbH').positionen.length, 0);

  // ---- falsches Konto: IBAN gehört zu 1200
  await sql`insert into tco.fibankiban (konto, iban) values ('1200', 'DE02120300000000202051')`;
  r = await call('POST', `${F}/bank/lesen`, { konto: '654', data: b64(csv) });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /gehört zu Konto 1200/);

  // ---- Prüfung: Gegenkonto fehlt → nichts gebucht
  const neu = d.umsaetze.filter((x: any) => x.status === 'neu');
  const zuBuchen = (x: any) => ({ datum: x.datum, text: x.buchungsText, betrag: x.betrag, positionen: x.positionen, belege: x.belegVorschlag?.doks ?? [] });
  r = await call('POST', `${F}/buchen`, { konto: '1200', umsaetze: neu.map(zuBuchen) });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Gegenkonto fehlt/);

  // SumUp: Gebühr 4,50 → 8005 100,00 / 4970 −4,50; Unbekannt → 8100; Teilzahlung Meier auf 8003
  u('SumUp Payments').positionen = [{ gkonto: '8005', betrag: 100 }, { gkonto: '4970', betrag: -4.5, text: 'SumUp Gebühren' }];
  u('Unbekannt GmbH').positionen = [{ gkonto: '8100', betrag: 50 }];
  u('Max Meier').positionen = [{ gkonto: '8003', betrag: 40, rgnr: '2026_015' }];
  r = await call('POST', `${F}/buchen`, { konto: '1200', iban: d.iban, umsaetze: neu.map(zuBuchen).concat([]).map((x: any) => {
    const o = neu.find((y: any) => y.buchungsText === x.text && y.betrag === x.betrag);
    return { ...x, positionen: o.positionen, notiz: o.name === 'Unbekannt GmbH' ? 'Spende Sommerfest' : null };
  }) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.gebucht.length, 5);
  assert.match(r.body.text, /5 Buchung\(en\) erstellt/);

  // Nummern fortlaufend, Belegnummer je Konto/Jahr ab 57
  const g = r.body.gebucht;
  assert.deepEqual(g.map((x: any) => x.internenr), ['0000000102', '0000000103', '0000000104', '0000000105', '0000000106']);
  assert.equal(g[0].belnr, '57');

  // Hallenrechnung: Vollzahlung → Status 4, Rechnungs-PDF als Beleg
  let [k] = await sql`select status, bezahlt::text from tco.rgkopf where rgnr_txt = '2026_014'`;
  assert.deepEqual([k.status, k.bezahlt], ['4', '2026-11-03']);
  const [m1] = await sql`select count(*)::int as n from tco.fipapermap where internenr = '0000000102' and ltrim(doknr,'0') = '321'`;
  assert.equal(m1.n, 1);
  // … und wird an Paperless gemeldet (Belegnummer, SAP = X) – #31
  assert.deepEqual(g[0].belege, [321]);
  // Teilzahlung → Status 5, rgtz
  [k] = await sql`select status from tco.rgkopf where rgnr_txt = '2026_015'`;
  assert.equal(k.status, '5');
  r = await call('GET', `${F}/zahlungen?rgnr=2026_015`);
  assert.deepEqual([r.body[0].gezahlt, r.body[0].offen], [40, 60]);
  // Teilzahlung steht in der Buchungsliste an der Zeile mit der Rechnung (rgStand), nicht mehr nur im Dialog
  r = await call('GET', `${F}/buchungen?von=2026-11-01&bis=2026-11-30&konto=1200`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.zeilen.some((x: any) => x.rechnungen.includes('2026_015')));
  assert.deepEqual([r.body.rgStand['2026_015'].gezahlt, r.body.rgStand['2026_015'].offen, r.body.rgStand['2026_015'].zahlungen], [40, 60, 1]);
  assert.deepEqual([r.body.rgStand['2026_014'].offen, r.body.rgStand['2026_014'].zahlungen], [0, 0]); // Vollzahlung: kein Zusatz

  // SumUp-Split: Bankseite 95,50 Soll, Gegenseite 8005 Haben 100, 4970 Soll 4,50
  const sumup = await sql`select konto, posnr, soll::float8, haben::float8, gkonto from tco.fibuchungen where internenr = '0000000103' order by konto`;
  assert.deepEqual(sumup.map((x) => [x.konto, x.soll, x.haben, x.gkonto]), [['1200', 95.5, 0, '8005'], ['4970', 4.5, 0, '1200'], ['8005', 0, 100, '1200']]);

  // Notiz auch ohne Beleg gespeichert (E10)
  const [n1] = await sql`select notiz from tco.finotiz where internenr = '0000000106'`;
  assert.equal(n1.notiz, 'Spende Sommerfest');

  // Saldo nach Buchung = Bank
  r = await call('GET', `${F}/buchungen?von=2026-11-01&bis=2026-11-30&konto=1200`);
  assert.equal(r.body.salden.aktuell, 905.5);

  // ---- Unveränderlichkeit
  await assert.rejects(sql`update tco.fibuchungen set betrag = 1 where internenr = '0000000102'`, /nicht geändert/);
  await assert.rejects(sql`delete from tco.fibuchungen where internenr = '0000000102'`, /nicht gelöscht/);

  // ---- Storno der Teilzahlung: Rechnung wieder offen (E12)
  r = await call('POST', `${F}/storno`, { internenr: '0000000104', grund: '' });
  assert.equal(r.status, 400);
  r = await call('POST', `${F}/storno`, { internenr: '0000000104', grund: 'Falsche Rechnung' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.internenr, '0000000107');
  assert.match(r.body.text, /Rechnung 2026_015 wieder offen/);
  [k] = await sql`select status, bezahlt from tco.rgkopf where rgnr_txt = '2026_015'`;
  assert.deepEqual([k.status, k.bezahlt], ['3', null]);
  const st = await sql`select konto, soll::float8, haben::float8, storno_zu from tco.fibuchungen where internenr = '0000000107' order by konto`;
  assert.deepEqual(st.map((x) => [x.konto, x.soll, x.haben, x.storno_zu]), [['1200', 0, 40, '0000000104'], ['8003', 40, 0, '0000000104']]);
  r = await call('POST', `${F}/storno`, { internenr: '0000000104', grund: 'nochmal' });
  assert.match(r.body.message, /bereits storniert/);
  r = await call('POST', `${F}/storno`, { internenr: '0000000107', grund: 'Storno vom Storno' });
  assert.match(r.body.message, /selbst ein Storno/);
  r = await call('GET', `${F}/buchung/0000000104`);
  assert.equal(r.body.storniertDurch, '0000000107');
  assert.match(r.body.notizen[0].notiz, /Storniert durch 0000000107: Falsche Rechnung/);

  // ---- nur in den Stammdaten hinterlegte Geldkonten, nur im Geschäftsjahr verwendete Konten
  const kassenUmsatz = { datum: '2026-11-05', text: 'Einzahlung', betrag: 20, positionen: [{ gkonto: '8005', betrag: 20 }] };
  r = await call('POST', `${F}/buchen`, { konto: '1000', modus: 'bank', umsaetze: [kassenUmsatz] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nicht als Konto mit Bankdatei hinterlegt/);
  r = await call('POST', `${F}/buchen`, { konto: '1200', modus: 'manuell', umsaetze: [kassenUmsatz] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nicht für manuelle Buchungen hinterlegt/);
  r = await call('POST', `${F}/buchen`, { konto: '8005', umsaetze: [{ ...kassenUmsatz, positionen: [{ gkonto: '1000', betrag: 20 }] }] });
  assert.equal(r.status, 400, 'Erlöskonto ist kein Geldkonto');
  await sql`insert into tco.fikontojahr (konto, jahr, aktiv) values ('8005', 2026, false)`;
  r = await call('POST', `${F}/buchen`, { konto: '1000', modus: 'manuell', umsaetze: [kassenUmsatz] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nicht in Verwendung: 8005 \(2026\)/);
  await sql`delete from tco.fikontojahr where konto = '8005' and jahr = 2026`;

  // ---- Rechnung nachträglich an Buchung zuordnen (Liste)
  r = await call('POST', `${F}/buchen`, { konto: '1000', umsaetze: [{ datum: '2026-11-06', text: 'Barzahlung Meier Halle', betrag: 100, positionen: [{ gkonto: '8003', betrag: 100 }] }] });
  const kasse = r.body.gebucht[0].internenr;
  r = await call('POST', `${F}/rechnung`, { internenr: kasse, konto: '8003', posnr: 0, rgnr: '2026_015' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, '4');
  r = await call('POST', `${F}/rechnung`, { internenr: kasse, konto: '8003', posnr: 0, rgnr: '2026_015' });
  assert.equal(r.status, 400);

  // ---- Belege: zuordnen, entfernen mit Begründung
  r = await call('POST', `${F}/belege/zuordnen`, { internenr: ['0000000106'], doks: [888, 889] });
  assert.match(r.body.text, /2 Zuordnung/);
  r = await call('POST', `${F}/belege/entfernen`, { internenr: '0000000106', dok: 889, grund: '' });
  assert.equal(r.status, 400);
  r = await call('POST', `${F}/belege/entfernen`, { internenr: '0000000106', dok: 889, grund: 'falscher Beleg' });
  assert.equal(r.status, 200);
  r = await call('POST', `${F}/belege/uebernehmen`, { internenr: '0000000106', von: '0000000100' });
  assert.match(r.body.text, /1 Beleg/);

  // ---- Notizen: nur eigene löschen
  r = await call('GET', `${F}/buchung/0000000106`);
  assert.deepEqual(r.body.belege.sort(), [777, 888]);
  const nid = r.body.notizen.find((x: any) => x.notiz === 'Spende Sommerfest').id;
  r = await call('DELETE', `${F}/notiz`, { internenr: '0000000106', id: nid });
  assert.equal(r.status, 200);

  // ---- Änderungsbeleg
  const [h] = await sql`select count(*)::int as n from core.change_header where object_type = 'FIBELEG' and action = 'STORNO'`;
  assert.ok(h.n >= 1);
});

test('FI Splitbuchung: Hallenrechnung nach Erlöskonten der Produkte aufteilen', async () => {
  // Produkte: 001 Hallenmiete (ohne Konto → 8003), 093 Sonstiges mit Erlöskonto 8005
  await sql`delete from tco.produkte where prod_key in ('001', '093')`;
  await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ, erloeskonto) values
            ('001', '2026-01-01', '9999-12-31', 'Halle', 20, '2', null),
            ('093', '2026-01-01', '9999-12-31', 'Sonstiges', 0, '4', '8005')`;
  const rg = async (nr: string, betrag: number) => {
    await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status) values (${nr}, 2026, ${Number(nr.slice(5))}, 'SPLIT TEST', ${betrag}, '3')`;
    await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, dauer, prod_key, preis) values
              (${nr}, 1, 'B1', '2026-11-02', '60', '001', 60), (${nr}, 2, null, '2026-11-02', '2', '093', 15)`;
  };
  await rg('2026_101', 90);
  await rg('2026_102', 90);

  // Hallenpreise liefern das Erlöskonto, Pflege prüft es gegen den Kontenstamm
  let r = await call('GET', '/api/m/tco/halle/preise');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.produkte.find((p: any) => p.prod_key === '093').erloeskonto, '8005');
  assert.ok(r.body.konten.some((k: any) => k.konto === '8005'));
  assert.ok(!r.body.konten.some((k: any) => k.konto === '1200'));

  // Vollzahlung: 60 → 8003, 30 → 8005; Rechnung bezahlt, alle Zeilen tragen die Rechnung
  r = await call('POST', `${F}/buchen`, { konto: '1200', umsaetze: [{ datum: '2026-11-10', text: 'Rechnung 2026_101', betrag: 90, positionen: [{ gkonto: '8003', betrag: 90, rgnr: '2026_101' }] }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let nr = r.body.gebucht[0].internenr;
  let z = await sql`select konto, haben::float8 as haben, soll::float8 as soll, rgnr_txt from tco.fibuchungen where internenr = ${nr} order by konto`;
  assert.deepEqual(z.map((x) => [x.konto, x.soll, x.haben, x.rgnr_txt]), [['1200', 90, 0, '2026_101'], ['8003', 0, 60, '2026_101'], ['8005', 0, 30, '2026_101']]);
  let [k] = await sql`select status from tco.rgkopf where rgnr_txt = '2026_101'`;
  assert.equal(k.status, '4');

  // Teilzahlung 50 zusammen mit einer Spende: anteilig 33,33 / 16,67; Teilzahlung 50 in rgtz, nur Rechnungszeilen verknüpft
  r = await call('POST', `${F}/buchen`, { konto: '1200', umsaetze: [{ datum: '2026-11-11', text: 'Rechnung 2026_102 Teil + Spende', betrag: 60,
    positionen: [{ gkonto: '8003', betrag: 50, rgnr: '2026_102' }, { gkonto: '8100', betrag: 10 }] }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  nr = r.body.gebucht[0].internenr;
  z = await sql`select konto, haben::float8 as haben, rgnr_txt from tco.fibuchungen where internenr = ${nr} and konto <> '1200' order by konto`;
  assert.deepEqual(z.map((x) => [x.konto, x.haben, x.rgnr_txt]), [['8003', 33.33, '2026_102'], ['8005', 16.67, '2026_102'], ['8100', 10, null]]);
  [k] = await sql`select status from tco.rgkopf where rgnr_txt = '2026_102'`;
  assert.equal(k.status, '5');
  const [tz] = await sql`select betrag::float8 as b from tco.rgtz where rgnr_txt = '2026_102' and fibeleg = ${nr}`;
  assert.equal(tz.b, 50);

  // T-Konten: die Aufteilung zeigt alle Gegenkonten der Buchung; in der Liste trägt die Bankzeile die Anzahl Gegenkontierungen
  let tk = await call('GET', `${F}/tkonten?internenr=${nr}`);
  assert.equal(tk.status, 200, JSON.stringify(tk.body));
  assert.deepEqual(tk.body.konten.map((x: { konto: string; summeSoll: number; summeHaben: number }) => [x.konto, x.summeSoll, x.summeHaben]),
    [['1200', 60, 0], ['8003', 0, 33.33], ['8005', 0, 16.67], ['8100', 0, 10]]);
  // … und als Buchungssatz: ein T für den ganzen Beleg, Soll = Haben
  assert.deepEqual(tk.body.satz.soll.map((x: { konto: string; betrag: number }) => [x.konto, x.betrag]), [['1200', 60]]);
  assert.deepEqual(tk.body.satz.haben.map((x: { konto: string; betrag: number }) => [x.konto, x.betrag]), [['8003', 33.33], ['8005', 16.67], ['8100', 10]]);
  assert.deepEqual([tk.body.satz.internenr, tk.body.satz.summeSoll, tk.body.satz.summeHaben, tk.body.satz.ausgeglichen], [nr, 60, 60, true]);
  const li = await call('GET', `${F}/buchungen?von=2026-11-11&bis=2026-11-11&konto=1200`);
  assert.equal(li.body.zeilen.find((x: { internenr: string }) => x.internenr === nr).gegen, 3);
  // die Geldkonto-Zeile trägt selbst keine Rechnung – die Liste nennt die Rechnungen der Buchung, eine weitere ist nicht zuordenbar
  const bankZeile = li.body.zeilen.find((x: { internenr: string }) => x.internenr === nr);
  assert.deepEqual([bankZeile.rgnr_txt, bankZeile.rechnungen, bankZeile.rechnungFrei], [null, ['2026_102'], false]);
  tk = await call('GET', `${F}/tkonten?von=2026-11-11&bis=2026-11-11&konto=1200`);
  assert.equal(tk.body.konten[0].konto, '1200');
  assert.equal(typeof tk.body.konten[0].vortrag, 'number', 'Geldkonto der Auswahl trägt den Vortrag');
  assert.equal(tk.body.konten[0].saldo, Math.round((tk.body.konten[0].vortrag + tk.body.konten[0].summeSoll - tk.body.konten[0].summeHaben) * 100) / 100);
  assert.ok(tk.body.konten.slice(1).every((x: { vortrag: number | null }) => x.vortrag === null));
  assert.equal((await call('GET', `${F}/tkonten?internenr=9999999`)).status, 400);
  assert.equal((await call('GET', `${F}/tkonten?konto=1200`)).status, 400);

  // Storno löst die Teilzahlung wieder
  r = await call('POST', `${F}/storno`, { internenr: nr, grund: 'Test' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  [k] = await sql`select status from tco.rgkopf where rgnr_txt = '2026_102'`;
  assert.equal(k.status, '1');

  // Nachträgliche Zuordnung: Hinweis auf mehrere Erlöskonten
  r = await call('POST', `${F}/buchen`, { konto: '1000', umsaetze: [{ datum: '2026-11-12', text: 'Bar Halle', betrag: 90, positionen: [{ gkonto: '8003', betrag: 90 }] }] });
  r = await call('POST', `${F}/rechnung`, { internenr: r.body.gebucht[0].internenr, konto: '8003', posnr: 0, rgnr: '2026_102' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.warnungen.some((w: string) => /mehreren Erlöskonten/.test(w)));
});

test('FI Bankimport: Hallenrechnung am Betrag erkennen, Rechnungs-PDF wird Beleg', async () => {
  // eigene Rechnungen 2026_3xx; alle früheren Testrechnungen sind bereits bezahlt
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status, doknr) values
            ('2026_301', 2026, 301, 'PETRA SONNE', 47.5, '3', '000654'),
            ('2026_302', 2026, 302, 'KLAUS WIND', 62, '3', null),
            ('2026_303', 2026, 303, 'LISA REGEN', 62, '3', null)`;
  const csv = 'Bezeichnung Auftragskonto;IBAN Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Saldo nach Buchung\n' +
    'Girokonto;DE02120300000000202051;Testbank;09.11.2026;09.11.2026;Petra Sonne;DE66;Gutschrift;Halle Oktober;47,50;\n' +
    'Girokonto;DE02120300000000202051;Testbank;09.11.2026;09.11.2026;Fremd Person;DE77;Gutschrift;Halle;62,00;\n' +
    'Girokonto;DE02120300000000202051;Testbank;10.11.2026;10.11.2026;Wind, Klaus;DE88;Gutschrift;Hallenmiete;62,00;\n';
  let r = await call('POST', `${F}/bank/lesen`, { konto: '1200', data: b64(csv) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const u = (name: string) => r.body.umsaetze.find((x: any) => x.name === name);
  // eindeutiger Betrag → Vorschlag mit Rechnung
  assert.deepEqual([u('Petra Sonne').positionen[0].gkonto, u('Petra Sonne').positionen[0].rgnr], ['8003', '2026_301']);
  assert.match(u('Petra Sonne').herkunft, /offene Hallenrechnung 2026_301 \(PETRA SONNE\) mit gleichem Betrag und Namen/);
  // zwei Rechnungen über 62,00: ohne passenden Namen kein Vorschlag, mit Namen die richtige
  assert.equal(u('Fremd Person').positionen.length, 0);
  assert.equal(u('Wind, Klaus').positionen[0].rgnr, '2026_302');
  // Rechnungs-PDF wird als Beleg vorgeschlagen (Button „Vorschlag …“), auch ohne Buchungshistorie des Zahlers
  assert.deepEqual(u('Petra Sonne').belegVorschlag, { doks: [654], text: 'Beleg-Vorschlag: Rechnung 2026_301 (Paperless 654)' });
  assert.equal(u('Wind, Klaus').belegVorschlag, null, 'Rechnung ohne PDF: kein Belegvorschlag');

  // Buchen: Rechnung bezahlt, Rechnungs-PDF 654 ist Beleg der Buchung
  const p = u('Petra Sonne');
  r = await call('POST', `${F}/buchen`, { konto: '1200', umsaetze: [{ datum: p.datum, text: p.buchungsText, betrag: p.betrag, positionen: p.positionen, belege: [] }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.gebucht[0].belege, [654]);
  const [k] = await sql`select status from tco.rgkopf where rgnr_txt = '2026_301'`;
  assert.equal(k.status, '4');
  const [m] = await sql`select count(*)::int as n from tco.fipapermap where internenr = ${r.body.gebucht[0].internenr} and ltrim(doknr, '0') = '654'`;
  assert.equal(m.n, 1);

  // bezahlte Rechnung wird nicht mehr vorgeschlagen
  r = await call('POST', `${F}/bank/lesen`, { konto: '1200', data: b64(csv) });
  assert.equal(r.body.umsaetze.find((x: any) => x.name === 'Petra Sonne').status, 'gebucht');
});

test('FI Bankimport: Aufteilung aus den Rechnungspositionen vorbelegen', async () => {
  // Produkte 001 (Hallenmiete → 8003) und 093 (Erlöskonto 8005) stammen aus dem Splitbuchungstest; eigene Rechnungen 2026_4xx
  const rg = async (nr: string, kunde: string, sonst: number) => {
    await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status) values (${nr}, 2026, ${Number(nr.slice(5))}, ${kunde}, ${60 + 2 * sonst}, '3')`;
    await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, time_start, time_ende, dauer, prod_key, preis, description) values
              (${nr}, 1, ${`B${nr.slice(5)}`}, '2026-11-14', '10:00', '11:00', '60', '001', 60, null),
              (${nr}, 2, null, '2026-11-14', null, null, '2', '093', ${sonst}, 'Winterhallenrunde HE40 7.11.2026')`;
  };
  await rg('2026_401', 'VORBELEG EINS', 17.5);
  await rg('2026_402', 'VORBELEG ZWEI', 8.5);
  const csv = 'Bezeichnung Auftragskonto;IBAN Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Saldo nach Buchung\n' +
    'Girokonto;DE02120300000000202051;Testbank;16.11.2026;16.11.2026;Vorbeleg Eins;DE66;Gutschrift;Rechnung 2026.401;95,00;\n' +
    'Girokonto;DE02120300000000202051;Testbank;16.11.2026;16.11.2026;Vorbeleg Zwei;DE77;Gutschrift;Halle;77,00;\n';
  let r = await call('POST', `${F}/bank/lesen`, { konto: '1200', data: b64(csv) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const u = (name: string) => r.body.umsaetze.find((x: any) => x.name === name);
  // Rechnungsnummer im Text: Hallenmiete nur mit Rechnungsnummer, anderes Erlöskonto mit Beschreibung und Rechnungsnummer
  const eins = u('Vorbeleg Eins');
  assert.deepEqual(eins.positionen, [
    { gkonto: '8003', betrag: 60, text: 'Hallenrechnung 2026_401', rgnr: '2026_401' },
    { gkonto: '8005', betrag: 35, text: 'Winterhallenrunde HE40 7.11.2026 2026_401', rgnr: '2026_401' },
  ]);
  assert.match(eins.herkunft, /Hallenrechnung 2026_401 im Text · Aufteilung aus den Rechnungspositionen/);
  // am Betrag erkannte Rechnung wird ebenso aufgeteilt
  const zwei = u('Vorbeleg Zwei');
  assert.deepEqual(zwei.positionen.map((p: any) => [p.gkonto, p.betrag, p.rgnr]), [['8003', 60, '2026_402'], ['8005', 17, '2026_402']]);

  // Buchen übernimmt die vorbelegte Aufteilung samt Texten; Rechnung voll bezahlt, keine Teilzahlung
  r = await call('POST', `${F}/buchen`, { konto: '1200', umsaetze: [{ datum: eins.datum, text: eins.buchungsText, betrag: eins.betrag, positionen: eins.positionen, belege: [] }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const nr = r.body.gebucht[0].internenr;
  const z = await sql`select konto, soll::float8 as soll, haben::float8 as haben, text, rgnr_txt from tco.fibuchungen where internenr = ${nr} order by konto`;
  assert.deepEqual(z.map((x) => [x.konto, x.soll, x.haben, x.rgnr_txt]), [['1200', 95, 0, '2026_401'], ['8003', 0, 60, '2026_401'], ['8005', 0, 35, '2026_401']]);
  assert.deepEqual(z.slice(1).map((x) => x.text), ['Hallenrechnung 2026_401', 'Winterhallenrunde HE40 7.11.2026 2026_401']);
  const [k] = await sql`select status from tco.rgkopf where rgnr_txt = '2026_401'`;
  assert.equal(k.status, '4');
  const [tz] = await sql`select count(*)::int as n from tco.rgtz where rgnr_txt = '2026_401'`;
  assert.equal(tz.n, 0);

  // von Hand verschobene Beträge: Für den Rechnungsbezug ist unerheblich, welche Erlöskonten angesprochen werden –
  // gebucht wird wie erfasst, die Rechnung ist mit der Summe ihrer Positionen bezahlt
  r = await call('POST', `${F}/buchen`, { konto: '1200', umsaetze: [{ datum: zwei.datum, text: zwei.buchungsText, betrag: 77,
    positionen: [{ gkonto: '8003', betrag: 50, rgnr: '2026_402' }, { gkonto: '8005', betrag: 27, rgnr: '2026_402' }] }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const z2 = await sql`select konto, soll::float8 as soll, haben::float8 as haben, rgnr_txt from tco.fibuchungen where internenr = ${r.body.gebucht[0].internenr} order by konto`;
  assert.deepEqual(z2.map((x) => [x.konto, x.soll, x.haben, x.rgnr_txt]), [['1200', 77, 0, '2026_402'], ['8003', 0, 50, '2026_402'], ['8005', 0, 27, '2026_402']]);
  const [k2] = await sql`select status from tco.rgkopf where rgnr_txt = '2026_402'`;
  assert.equal(k2.status, '4');
  const [tz2] = await sql`select count(*)::int as n from tco.rgtz where rgnr_txt = '2026_402'`;
  assert.equal(tz2.n, 0);
});

test('FI Hallenrechnung ohne Hallenmiete: Vorschlag je Erlöskonto, Rechnung bleibt beim Kontowechsel, nachträgliche Zuordnung', async () => {
  // Rechnungen 2026_5xx nur mit Positionen auf Sonstige Erlöse (8009; Produkt 093 aus dem Splitbuchungstest, Erlöskonto je Position)
  // – wie Gross 2026_091 (nur Winterhallenrunde auf 8009)
  await sql`insert into tco.fikonten (konto, name) values ('8009', 'Sonst. Erlöse') on conflict do nothing`;
  const rg = async (nr: string, kunde: string, status: string, preise: number[]) => {
    await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status) values
              (${nr}, 2026, ${Number(nr.slice(5))}, ${kunde}, ${Math.round(preise.reduce((s, x) => s + x, 0) * 100) / 100}, ${status})`;
    for (const [i, preis] of preise.entries()) {
      await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, time_start, time_ende, dauer, prod_key, preis, description, erloeskonto) values
                (${nr}, ${i + 1}, null, '2026-11-21', null, null, '1', '093', ${preis}, ${`Winterhallenrunde Spieltag ${i + 1}`}, '8009')`;
    }
  };
  await rg('2026_501', 'NUR SONST EINS', '3', [16.65, 16.65]);
  await rg('2026_502', 'NUR SONST ZWEI', '3', [44.4]);
  await rg('2026_503', 'NUR SONST DREI', '3', [21.1]);
  await rg('2026_504', 'NUR SONST VIER', '4', [12.34]);
  const csv = 'Bezeichnung Auftragskonto;IBAN Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Saldo nach Buchung\n' +
    'Girokonto;DE02120300000000202051;Testbank;25.11.2026;25.11.2026;Nur Sonst Eins;DE66;Gutschrift;Rechnung 2026-501;33,30;\n' +
    'Girokonto;DE02120300000000202051;Testbank;25.11.2026;25.11.2026;Nur Sonst Zwei;DE77;Gutschrift;Winterrunde;44,40;\n' +
    'Girokonto;DE02120300000000202051;Testbank;25.11.2026;25.11.2026;Nur Sonst Drei;DE88;Gutschrift;2026 503 Teil;10,00;\n' +
    'Girokonto;DE02120300000000202051;Testbank;25.11.2026;25.11.2026;Nur Sonst Vier;DE99;Gutschrift;RG 2026_504;12,34;\n';
  let r = await call('POST', `${F}/bank/lesen`, { konto: '1200', data: b64(csv) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const u = (name: string) => r.body.umsaetze.find((x: any) => x.name === name);
  const eins = u('Nur Sonst Eins');
  const zwei = u('Nur Sonst Zwei');
  const drei = u('Nur Sonst Drei');
  // alle Rechnungszeilen je Erlöskonto verdichtet: eine Position auf 8009 (nicht 8003), Rechnung dran, Text = Buchungstext
  assert.deepEqual(eins.positionen, [{ gkonto: '8009', betrag: 33.3, text: null, rgnr: '2026_501' }]);
  assert.match(eins.herkunft, /Hallenrechnung 2026_501 im Text · Erlöskonto 8009 aus den Rechnungspositionen/);
  // am Betrag erkannt: ebenso
  assert.deepEqual(zwei.positionen, [{ gkonto: '8009', betrag: 44.4, text: null, rgnr: '2026_502' }]);
  // Teilzahlung: Erlöskonto der Rechnung mit dem gezahlten Betrag
  assert.deepEqual(drei.positionen, [{ gkonto: '8009', betrag: 10, text: null, rgnr: '2026_503' }]);
  // bereits abgeschlossene Rechnung: Konto aus der Rechnung, aber kein Rechnungsbezug
  assert.deepEqual(u('Nur Sonst Vier').positionen, [{ gkonto: '8009', betrag: 12.34, text: null, rgnr: null }]);
  assert.match(u('Nur Sonst Vier').herkunft, /2026_504 im Text \(bereits abgeschlossen\)/);

  // Anwender ändert das Gegenkonto (8009 → 8100): die Rechnung bleibt zugeordnet und wird ausgeglichen
  r = await call('POST', `${F}/buchen`, { konto: '1200', umsaetze: [
    { datum: eins.datum, text: eins.buchungsText, betrag: eins.betrag, positionen: [{ ...eins.positionen[0], gkonto: '8100' }], belege: [] },
    { datum: zwei.datum, text: zwei.buchungsText, betrag: zwei.betrag, positionen: zwei.positionen, belege: [] },
    { datum: drei.datum, text: drei.buchungsText, betrag: drei.betrag, positionen: drei.positionen, belege: [] },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /3 Rechnung\(en\) verknüpft/);
  assert.deepEqual(r.body.gebucht.map((g: any) => g.rechnungen), [['2026_501'], ['2026_502'], ['2026_503']]);
  const zeilen = async (nr: string) => (await sql`select konto, soll::float8 as soll, haben::float8 as haben, rgnr_txt from tco.fibuchungen where internenr = ${nr} order by konto`)
    .map((x) => [x.konto, x.soll, x.haben, x.rgnr_txt]);
  assert.deepEqual(await zeilen(r.body.gebucht[0].internenr), [['1200', 33.3, 0, '2026_501'], ['8100', 0, 33.3, '2026_501']]);
  assert.deepEqual(await zeilen(r.body.gebucht[1].internenr), [['1200', 44.4, 0, '2026_502'], ['8009', 0, 44.4, '2026_502']]);
  const status = async (nr: string) => (await sql`select status from tco.rgkopf where rgnr_txt = ${nr}`)[0].status;
  assert.deepEqual([await status('2026_501'), await status('2026_502'), await status('2026_503')], ['4', '4', '5']);

  // Nachträgliche Zuordnung (Liste): Buchung ohne Rechnung auf 8009 – in der Liste des Geldkontos zuordenbar, ohne Konto 8003
  r = await call('POST', `${F}/buchen`, { konto: '1000', umsaetze: [
    { datum: '2026-11-26', text: 'Bar Winterrunde Drei Rest', betrag: 11.1, positionen: [{ gkonto: '8009', betrag: 11.1 }] },
    { datum: '2026-11-26', text: 'Bar Clubheim', betrag: 7.7, positionen: [{ gkonto: '8005', betrag: 7.7 }] },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [bar, clubheim] = r.body.gebucht.map((g: any) => g.internenr);
  r = await call('GET', `${F}/buchungen?von=2026-11-26&bis=2026-11-26&konto=1000`);
  assert.equal(r.body.zeilen.find((x: any) => x.internenr === bar).rechnungMoeglich, true);
  r = await call('POST', `${F}/rechnung`, { internenr: bar, rgnr: '2026_503' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, '4', 'Teilzahlung 10,00 + Rest 11,10 = Rechnungsbetrag');
  assert.deepEqual(await zeilen(bar), [['1000', 11.1, 0, '2026_503'], ['8009', 0, 11.1, '2026_503']]);
  // zweimal geht nicht
  r = await call('POST', `${F}/rechnung`, { internenr: bar, rgnr: '2026_503' });
  assert.equal(r.status, 400);
  // Rechnungen gibt es nur an Hallenmiete (8003) und Sonstige Erlöse (8009): andere Erlöskonten (8005) und Ausgaben nicht
  r = await call('GET', `${F}/buchungen?von=2026-11-26&bis=2026-11-26&konto=1000`);
  assert.equal(r.body.zeilen.find((x: any) => x.internenr === clubheim).rechnungMoeglich, false);
  r = await call('POST', `${F}/rechnung`, { internenr: clubheim, rgnr: '2026_302' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /keine Zeile auf Konto 8003 oder 8009/);
  r = await call('POST', `${F}/rechnung`, { internenr: '0000000100', rgnr: '2026_302' });
  assert.equal(r.status, 400);
  r = await call('GET', `${F}/buchungen?von=2026-10-05&bis=2026-10-05&konto=1200`);
  assert.equal(r.body.zeilen.find((x: any) => x.internenr === '0000000100').rechnungMoeglich, false);
});

test('#644: Belegverknüpfung lösen nur mit Recht – eigene Ablage in den ersten 15 Minuten rückgängig', async () => {
  let gcookie = '';
  const gast = async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie: gcookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) gcookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
  const [rolle] = await sql`insert into core.roles (id, name, description) values ('FI_TEST_BUCHER', 'FI-Test Bucher', '') returning id`;
  await sql`insert into core.role_permissions (role_id, permission) values (${rolle.id}, 'tco.fi:display'), (${rolle.id}, 'tco.fi:buchen')`;
  let r = await call('POST', '/api/admin/users', { username: 'fi-bucher', displayName: 'FI Bucher', password: 'geheim-geheim-1', roles: [rolle.id] });
  assert.ok(r.status < 300, JSON.stringify(r.body));
  await sql`update core.users set must_change_password = false where username = 'fi-bucher'`;
  assert.equal((await gast('POST', '/api/auth/login', { username: 'fi-bucher', password: 'geheim-geheim-1' })).status, 200);

  // fremde Zuordnung (Admin) darf der Bucher nicht lösen
  await call('POST', `${F}/belege/zuordnen`, { internenr: ['0000000106'], doks: [990] });
  r = await gast('POST', `${F}/belege/entfernen`, { internenr: '0000000106', dok: 990, grund: 'Versuch' });
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.match(r.body.message, /Belegverknüpfung lösen/);

  // eigene, frische Zuordnung: Rückgängig erlaubt
  r = await gast('POST', `${F}/belege/zuordnen`, { internenr: ['0000000106'], doks: [991] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await gast('POST', `${F}/belege/entfernen`, { internenr: '0000000106', dok: 991, grund: 'Ablage rückgängig gemacht' });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // Frist abgelaufen (Änderungsbelege sind unveränderlich, daher mit Frist 0 geprüft)
  const { eigeneFrischeZuordnung } = await import('../../modules/tco/server/fi/buchen.js');
  const [u] = await sql`select id from core.users where username = 'fi-bucher'`;
  assert.equal(await eigeneFrischeZuordnung(sql as never, '0000000106', 991, u.id, 15), true);
  assert.equal(await eigeneFrischeZuordnung(sql as never, '0000000106', 991, u.id, 0), false);
  assert.equal(await eigeneFrischeZuordnung(sql as never, '0000000106', 990, u.id, 15), false, 'fremde Zuordnung');

  // mit dem Recht (Kassenwart) geht es immer
  await sql`insert into core.role_permissions (role_id, permission) values (${rolle.id}, 'tco.fi:beleg_loesen')`;
  r = await gast('POST', `${F}/belege/entfernen`, { internenr: '0000000106', dok: 990, grund: 'Kassenwart' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('Bankimport: offener Beleg mit gleichem Betrag geht vor Dauerbeleg – stornierte, einmonatige und alte Nachweise sind keine Dauerbelege', async () => {
  const { bankAbgleich } = await import('../../modules/tco/server/fi/bank.js');
  // Trainerabrechnungen: Monatsnachweise je Monat (storniert + neu gebucht, Nachzahlung im selben Monat), ein alter Beleg, ein echter Dauerbeleg
  const b = (nr: string, datum: string, betrag: number, storno: string | null = null) => sql`
    insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, gkonto, soll, haben, storno_zu)
    values (${nr}, '1200', 0, ${Number(datum.slice(0, 4))}, ${Number(datum.slice(5, 7))}, ${datum}, 'Yury Klimov Jugendtraining', ${Math.abs(betrag)},
            '8100', ${storno ? Math.abs(betrag) : 0}, ${storno ? 0 : Math.abs(betrag)}, ${storno})`;
  await b('0000000501', '2026-10-20', 1710);
  await b('0000000502', '2026-10-21', 1710, '0000000501'); // Storno der 501
  await b('0000000503', '2026-10-21', 1710);
  await b('0000000504', '2026-11-19', 1500);
  await b('0000000505', '2026-11-25', 230); // Nachzahlung zum Novembernachweis
  await b('0000000506', '2025-03-20', 1600);
  await b('0000000507', '2025-04-20', 1600);
  const map = [['0000000501', '901'], ['0000000503', '901'], ['0000000504', '902'], ['0000000505', '902'],
    ['0000000506', '903'], ['0000000507', '903'], ['0000000503', '904'], ['0000000504', '904']];
  for (const [nr, dok] of map) await sql`insert into tco.fipapermap (internenr, konto, doknr) values (${nr}, '', ${dok})`;

  const csv = 'sep=;\nBezeichnung Auftragskonto;IBAN Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Saldo nach Buchung\n' +
    'Girokonto;DE02120300000000202051;Testbank;19.12.2026;19.12.2026;Yury Klimov;DE77;Überweisung;Jugendtraining Dezember 2026;-1.980,00;1.000,00\n';
  const umsatz = async (offen: { id: number; datum: string | null; betrag: number | null }[]) =>
    (await bankAbgleich(sql as never, '1200', Buffer.from(csv, 'latin1'), offen)).umsaetze.find((x) => x.name === 'Yury Klimov')!;

  const mitOffenem = await umsatz([{ id: 3392, datum: '2026-12-19', betrag: 1980 }, { id: 3393, datum: '2026-12-01', betrag: 50 }]);
  assert.equal(mitOffenem.positionen[0]?.gkonto, '8100');
  assert.deepEqual(mitOffenem.belegVorschlag, { doks: [3392], text: 'Beleg-Vorschlag: offener Beleg 3392 mit gleichem Betrag' });

  // ohne offenen Beleg: nur der echte Dauerbeleg (zwei Monate, jung), nicht 901 (storniert), 902 (ein Monat) oder 903 (zu alt)
  const ohne = await umsatz([]);
  assert.deepEqual(ohne.belegVorschlag?.doks, [904]);
});
