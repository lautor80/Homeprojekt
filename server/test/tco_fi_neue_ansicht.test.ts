/**
 * FI-Belege, neue Ansicht (23.12.2026): Regel der Belegvorschläge, „Kein Beleg nötig“, Liste der fehlenden Belege,
 * Aufgabenleiste und angefangene Kontierungen im Bankimport.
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
const { heute } = await import('../src/datum.js');
const { addTage } = await import('../../modules/tco/server/format.js');
const { belegNummern, vorschlaegeBilden } = await import('../../modules/tco/server/fi/belegfehlt.js');
const { umsatzSchluessel } = await import('../../modules/tco/server/fi/entwurf.js');
const { ohneBeleg } = await import('../../modules/tco/server/dashboard/kpi.js');

const beleg = (id: number, korrespondent: string, titel: string, betrag: number | null, datum: string | null) => ({ id, titel, korrespondent, betrag, datum });
const z = { datum: '2026-12-21', betrag: -243.18, text: 'Getränke Huber RE 55213' };

test('Belegnummern im Titel: Jahreszahl und Datum zählen nicht', () => {
  assert.deepEqual(belegNummern('Rechnung RE-55213 vom 2026-12-18'), ['55213']);
  assert.deepEqual(belegNummern('Rechnung 2026 vom 18.12.2026'), []);
  assert.deepEqual(belegNummern('Rechnung 2026-4711'), ['20264711']);
});

test('Vorschläge: Betrag, Absender und Nummer; genau nur, wenn eindeutig', () => {
  const v = vorschlaegeBilden(z, [
    beleg(1, 'Huber', 'Lieferschein 8841', null, '2026-12-17'), beleg(2, 'Huber', 'Rechnung 55213', 243.18, '2026-12-18'),
    beleg(3, 'Anders', 'Rechnung 9', 243.18, '2026-12-10'), beleg(4, 'Huber', 'Rechnung 70000', 99, '2026-12-18'),
  ]);
  assert.deepEqual(v.map((x) => [x.id, x.genau]), [[2, true], [3, false], [1, false]], 'Lieferschein ohne Betrag nur am Absender, ganz hinten');
  assert.match(v[0].grund, /Betrag.*Rechnungsnummer/);
  assert.equal(v[1].grund, 'nur der Betrag stimmt');
  // zwei gleich gute: keiner ist genau
  const zwei = vorschlaegeBilden(z, [beleg(5, 'Huber', 'Rechnung A', 243.18, '2026-12-18'), beleg(6, 'Huber', 'Rechnung B', 243.18, '2026-12-18')]);
  assert.ok(zwei.every((x) => !x.genau));
  // außerhalb des Zeitraums zählt der Betrag allein nicht, die Nummer schon – mit Hinweis auf den Betrag
  assert.deepEqual(vorschlaegeBilden(z, [beleg(7, 'X', 'Alt', 243.18, '2025-01-01')]), []);
  assert.match(vorschlaegeBilden(z, [beleg(8, 'X', 'Rechnung 55213', 250, '2026-12-18')])[0].grund, /Betrag weicht ab/);
});

test('Vorschläge: Buchung mit Rechnungsbezug nimmt nur den Beleg dieser Rechnung, nicht den gleichen Betrag eines anderen', () => {
  const v = { datum: '2026-12-27', betrag: 18, text: 'Online SumUp: Vorkasse Halle Philipp Muster', rechnungen: ['2026_167'] };
  const fremd = beleg(1, 'Beispiel Tim', '2026_166_Beispiel Tim', 18, '2026-12-26');
  assert.deepEqual(vorschlaegeBilden(v, [fremd]), []);
  assert.deepEqual(vorschlaegeBilden(v, [fremd, beleg(2, 'Muster Philipp', '2026_167_Muster Philipp', 18, '2026-12-27')]).map((x) => [x.id, x.genau]), [[2, true]]);
  assert.equal(vorschlaegeBilden({ ...v, rechnungen: [] }, [fremd])[0].grund, 'nur der Betrag stimmt', 'ohne Rechnungsbezug wie bisher');
});

test('Schlüssel je Umsatz: stabil, gleiche Umsätze werden unterschieden', () => {
  const u = { datum: '2026-12-01', betrag: 5, name: 'A', zweck: 'x  y' };
  const [a, b] = umsatzSchluessel([u, { ...u, zweck: 'x y' }]);
  assert.notEqual(a, b);
  assert.equal(umsatzSchluessel([u])[0], a);
  assert.match(a, /^[0-9a-f]{32}$/);
});

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const F = '/api/m/tco/fi';
const H = heute();
const tag = (n: number) => addTage(H, -n);
const fehlend = async () => (await call('GET', `${F}/belege/fehlend`)).body;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1200', 'Giro', 'BA'), ('654', 'Darlehen', 'BK'), ('4900', 'Aufwand', ''), ('8003', 'Hallenmiete', '')`;
  await sql`update tco.verein set fi_bankkonten = '1200'`;
  const buchen = async (nr: string, text: string, betrag: number, tage: number, gkonto = '4900') => {
    const d = tag(tage), b = Math.abs(betrag);
    for (const [k, g, soll, haben] of [['1200', gkonto, betrag > 0 ? b : 0, betrag < 0 ? b : 0], [gkonto, '1200', betrag < 0 ? b : 0, betrag > 0 ? b : 0]] as const) {
      await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, soll, haben, belnr, gkonto)
                values (${nr}, ${k}, 0, ${Number(d.slice(0, 4))}, ${Number(d.slice(5, 7))}, ${d}, ${text}, ${b}, ${soll}, ${haben}, ${nr}, ${g})`;
    }
  };
  await buchen('1', 'Getränke Huber RE 55213', -243.18, 3);
  await buchen('2', 'Umbuchung Darlehen', 500, 5, '654');
  await buchen('3', 'Versicherung Süd Gebäude', -89, 70);
  await buchen('4', 'Versicherung Süd Gebäude', -89, 38);
  await buchen('5', 'Versicherung Süd Gebäude', -89, 6);
  await sql`insert into tco.fipapermap (internenr, konto, doknr) values ('3', '', '900'), ('4', '', '900')`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Fehlende Belege: Umbuchung zwischen Geldkonten ist dabei, Betrag aus Sicht eines Kontos, Dauerbeleg als Vorschlag', async () => {
  const r = await fehlend();
  assert.deepEqual(r.buchungen.map((b: any) => b.internenr), ['1', '2', '5']);
  assert.equal(r.anzahl, 3);
  assert.equal(r.buchungen[0].betrag, -243.18);
  assert.equal(Math.abs(r.buchungen[1].betrag), 500);
  assert.deepEqual(r.buchungen[2].vorschlaege.map((v: any) => [v.id, v.dauer]), [[900, true]]);
  assert.match(r.hinweis, /Paperless ist nicht eingerichtet/);
  // Zeitraum und Konto
  assert.equal((await call('GET', `${F}/belege/fehlend?konto=654`)).body.buchungen.length, 1);
  assert.equal((await call('GET', `${F}/belege/fehlend?internenr=4`)).body.buchungen.length, 0);
});

test('Kein Beleg nötig: Grund ist Pflicht, zählt nicht mehr mit, bleibt sichtbar und entfällt mit einem Beleg', async () => {
  assert.equal((await call('POST', `${F}/kein-beleg`, { internenr: ['2'], grund: '  ' })).status, 400);
  assert.equal((await call('POST', `${F}/kein-beleg`, { internenr: ['99'], grund: 'x' })).status, 404);
  assert.equal((await call('POST', `${F}/kein-beleg`, { internenr: ['3'], grund: 'x' })).status, 400, 'hat schon einen Beleg');
  const vorher = await ohneBeleg(sql as any, tag(60), H);
  assert.equal((await call('POST', `${F}/kein-beleg`, { internenr: ['2'], grund: 'Umbuchung vom Darlehen' })).status, 200);
  assert.equal(await ohneBeleg(sql as any, tag(60), H), vorher - 1);
  assert.deepEqual((await fehlend()).buchungen.map((b: any) => b.internenr), ['1', '5']);
  const liste = (await call('GET', `${F}/buchungen?von=${tag(60)}&bis=${H}&konto=1200`)).body.zeilen;
  const zeile = liste.find((x: any) => x.internenr === '2');
  assert.deepEqual([zeile.keinBeleg.grund, zeile.keinBeleg.von], ['Umbuchung vom Darlehen', 'Admin']);
  assert.equal(liste.find((x: any) => x.internenr === '1').keinBeleg, null);
  assert.equal((await call('GET', `${F}/buchung/2`)).body.keinBeleg.grund, 'Umbuchung vom Darlehen');
  // aufheben und wieder setzen, dann doch ein Beleg
  assert.equal((await call('POST', `${F}/kein-beleg/aufheben`, { internenr: '2' })).status, 200);
  assert.equal((await fehlend()).anzahl, 3);
  await call('POST', `${F}/kein-beleg`, { internenr: ['2'], grund: 'Umbuchung' });
  assert.equal((await call('POST', `${F}/belege/zuordnen`, { internenr: ['2'], doks: [77] })).status, 200);
  assert.equal((await sql`select 1 from tco.fi_kein_beleg`).length, 0);
  // gesammelt: ein Grund für mehrere Buchungen; ist eine davon schon belegt, bleibt alles, wie es war
  assert.equal((await call('POST', `${F}/kein-beleg`, { internenr: ['1', '5', '3'], grund: 'Sammelgrund' })).status, 400);
  assert.equal((await sql`select 1 from tco.fi_kein_beleg`).length, 0);
  assert.equal((await call('POST', `${F}/kein-beleg`, { internenr: ['1', '5'], grund: 'Sammelgrund' })).status, 200);
  assert.deepEqual((await sql`select internenr, grund from tco.fi_kein_beleg order by internenr`).map((x) => [x.internenr, x.grund]), [['1', 'Sammelgrund'], ['5', 'Sammelgrund']]);
  for (const internenr of ['1', '5']) await call('POST', `${F}/kein-beleg/aufheben`, { internenr });
  // Änderungsbeleg an der Buchung
  const [h] = await sql`select count(*)::int as n from core.change_header where object_type = 'FIBELEG' and table_name = 'tco.fi_kein_beleg' and object_key = '2'`;
  assert.ok(h.n >= 3);
});

test('Aufgabenleiste und persönliche Ansicht', async () => {
  const a = (await call('GET', `${F}/aufgaben`)).body;
  assert.deepEqual(a, { bank: [], ohneBeleg: 2, automatik: { zahlungen: 0, belege: 0 } });
  assert.equal((await call('GET', `${F}/aufgaben/ueberweisungen`)).body.anzahl, null);
  assert.equal((await call('GET', '/api/auth/me')).body.einstellungen['fi.ansicht'], 'bisher');
  assert.equal((await call('PUT', '/api/auth/einstellungen/fi.ansicht', { wert: 'neu' })).status, 200);
  assert.equal((await call('GET', '/api/auth/me')).body.einstellungen['fi.ansicht'], 'neu');
});

test('Bankimport: angefangene Kontierung bleibt beim nächsten Einlesen erhalten und ist mit dem Buchen erledigt', async () => {
  const d = (iso: string) => iso.split('-').reverse().join('.');
  const csv = ['Bezeichnung Auftragskonto;IBAN Auftragskonto;BIC Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;BIC (SWIFT-Code) Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Waehrung;Saldo nach Buchung;Bemerkung;Gekennzeichneter Umsatz;Glaeubiger ID;Mandatsreferenz',
    `Giro;DE02120300000000202051;X;Bank;${d(H)};${d(H)};Gartencenter Lauer;;;Kartenzahlung;Tannengruen;-64,90;EUR;100,00;;;;`].join('\r\n');
  const lesen = async () => (await call('POST', `${F}/bank/lesen`, { konto: '1200', data: Buffer.from(csv, 'latin1').toString('base64') })).body;
  const [u] = (await lesen()).umsaetze;
  assert.equal(u.entwurf, null);
  const daten = { text: 'Weihnachtsdeko', notiz: '', positionen: [{ gkonto: '4900', eingabe: '' }], belege: [], hand: true, stand: 'bereit' };
  assert.equal((await call('PUT', `${F}/bank/entwurf`, { konto: '1200', schluessel: u.schluessel, daten })).status, 200);
  const [w] = (await lesen()).umsaetze;
  assert.deepEqual([w.schluessel, w.entwurf.text, w.entwurf.positionen[0].gkonto, w.entwurf.stand], [u.schluessel, 'Weihnachtsdeko', '4900', 'bereit']);
  const b = await call('POST', `${F}/buchen`, { konto: '1200', modus: 'bank', umsaetze: [{ datum: H, text: 'Weihnachtsdeko', betrag: -64.9, positionen: [{ gkonto: '4900', betrag: -64.9 }], schluessel: u.schluessel }] });
  assert.equal(b.status, 200, JSON.stringify(b.body));
  assert.equal((await sql`select 1 from tco.fi_import_entwurf`).length, 0);
});

test('Bankimport: derselbe Umsatz wird nur einmal gebucht – nacheinander, gleichzeitig und zusammen mit anderen; nach dem Storno wieder', async () => {
  const d = (iso: string) => iso.split('-').reverse().join('.');
  const zeile = (name: string, betrag: string) => `Giro;DE02120300000000202051;X;Bank;${d(H)};${d(H)};${name};;;Ueberweisung;Honorar;${betrag};EUR;100,00;;;;`;
  const csv = ['Bezeichnung Auftragskonto;IBAN Auftragskonto;BIC Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;BIC (SWIFT-Code) Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Waehrung;Saldo nach Buchung;Bemerkung;Gekennzeichneter Umsatz;Glaeubiger ID;Mandatsreferenz',
    zeile('Trainer Eins', '-325,00'), zeile('Trainer Eins', '-325,00'), zeile('Trainer Zwei', '-41,00')].join('\r\n');
  const lesen = async () => (await call('POST', `${F}/bank/lesen`, { konto: '1200', data: Buffer.from(csv, 'latin1').toString('base64') })).body.umsaetze;
  const [a, b, c] = await lesen();
  assert.deepEqual([a.status, b.status, c.status], ['neu', 'neu', 'neu']);
  const satz = (u: any, text = u.buchungsText) => ({ datum: u.datum, text, betrag: u.betrag, positionen: [{ gkonto: '4900', betrag: u.betrag }], schluessel: u.schluessel });
  const buchen = (...umsaetze: unknown[]) => call('POST', `${F}/buchen`, { konto: '1200', modus: 'bank', umsaetze });
  const anzahl = async (betrag: number) => (await sql`select 1 from tco.fibuchungen where konto = '1200' and haben = ${betrag} and datum = ${H} and storno_zu is null`).length;

  // zwei Klicks gleichzeitig: genau einer bucht
  const zwei = await Promise.all([buchen(satz(a, 'Honorar Dezember')), buchen(satz(a, 'Honorar Dezember'))]);
  assert.deepEqual(zwei.map((r) => r.status).sort(), [200, 409]);
  assert.equal(await anzahl(325), 1);
  const nr = zwei.find((r) => r.status === 200)!.body.gebucht[0].internenr;
  // später noch einmal, zusammen mit einem neuen Umsatz: nichts wird gebucht
  const spaeter = await buchen(satz(c), satz(a));
  assert.equal(spaeter.status, 409);
  assert.match(spaeter.body.message, new RegExp(`Schon gebucht[^]*intern ${nr}`));
  assert.deepEqual([await anzahl(325), await anzahl(41)], [1, 0]);
  assert.equal((await buchen(satz(c), satz(c))).status, 400, 'doppelt in derselben Auswahl');
  // erneut eingelesen: am Schlüssel erkannt, obwohl der Buchungstext den Zahler nicht mehr nennt; der gleich hohe zweite bleibt buchbar
  assert.deepEqual((await lesen()).map((u: any) => u.status), ['gebucht', 'neu', 'neu']);
  assert.equal((await buchen(satz(b))).status, 200);
  assert.equal(await anzahl(325), 2);
  // nach dem Storno darf derselbe Umsatz wieder gebucht werden
  assert.equal((await call('POST', `${F}/storno`, { internenr: nr, grund: 'Test' })).status, 200);
  assert.equal((await buchen(satz(a))).status, 200);
});

test('Buchungsliste: Aufteilung je Gegenkonto mit Betrag im Vorzeichen der Zeile', async () => {
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('8009', 'Sonst. Erlöse', ''), ('4970', 'Gebühren', '') on conflict do nothing`;
  const d = '2091-03-04';
  const satz = async (nr: string, z: [string, number, number, string | null][]) => {
    for (const [i, [konto, soll, haben, gkonto]] of z.entries()) {
      await sql`insert into tco.fibuchungen (internenr, konto, posnr, datum, text, soll, haben, gkonto) values (${nr}, ${konto}, ${i + 1}, ${d}, ${nr}, ${soll}, ${haben}, ${gkonto})`;
    }
  };
  await satz('T-AUF', [['1200', 55.92, 0, null], ['8003', 0, 24, '1200'], ['8009', 0, 7.92, '1200'], ['8003', 0, 24, '1200']]);
  await satz('T-GEB', [['1200', 95, 0, null], ['8003', 0, 100, '1200'], ['4970', 5, 0, '1200']]);
  await satz('T-EIN', [['1200', 48, 0, null], ['8003', 0, 24, '1200'], ['8003', 0, 24, '1200']]);
  await satz('T-NORMAL', [['1200', 0, 10, '4900'], ['4900', 10, 0, '1200']]);
  await satz('T-AUS', [['1200', 0, 30, null], ['4900', 20, 0, '1200'], ['4970', 10, 0, '1200']]);
  const liste = async (konto: string) => (await call('GET', `${F}/buchungen?von=${d}&bis=${d}&konto=${konto}`)).body.zeilen;
  const teile = async (konto: string, nr: string) => (await liste(konto)).filter((x: any) => x.internenr === nr).map((x: any) => x.aufteilung.map((a: any) => [a.konto, a.name, a.betrag]));
  assert.deepEqual(await teile('1200', 'T-AUF'), [[['8003', 'Hallenmiete', 48], ['8009', 'Sonst. Erlöse', 7.92]]]);
  assert.deepEqual(await teile('1200', 'T-GEB'), [[['8003', 'Hallenmiete', 100], ['4970', 'Gebühren', -5]]]);
  assert.deepEqual(await teile('1200', 'T-EIN'), [[['8003', 'Hallenmiete', 48]]], 'dasselbe Konto zählt einmal');
  assert.deepEqual(await teile('1200', 'T-NORMAL'), [[]]);
  assert.deepEqual(await teile('1200', 'T-AUS'), [[['4900', 'Aufwand', -20], ['4970', 'Gebühren', -10]]]);
  // die Zeile ist selbst geteilt: Beträge gelten für die ganze Buchung, also keine
  assert.deepEqual(await teile('8003', 'T-AUF'), [[['1200', 'Giro', null], ['8009', 'Sonst. Erlöse', null]], [['1200', 'Giro', null], ['8009', 'Sonst. Erlöse', null]]]);
  // sonst ergeben die Teile immer den Betrag der Zeile
  for (const z of await liste('1200')) if (z.aufteilung.length) assert.equal(Math.round(z.aufteilung.reduce((s: number, a: any) => s + a.betrag, 0) * 100), Math.round(z.betrag * 100), z.internenr);
});
