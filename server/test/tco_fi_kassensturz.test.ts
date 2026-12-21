/**
 * Kassensturz der Vereinskasse in den FI-Belegen: Zählliste (Stückelung) gegen den Buchbestand zum Stichtag,
 * Protokoll mit Differenz, Grund, gezählt von und Zeuge; nur Geldkonten; Prüfungen der Eingaben.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { kasseStueckelungSumme } from '../../modules/tco/server/fi/kassensturz.js';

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
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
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

test('Stückelung: Summe mit Cent-Münzen, unbekannte Stücke und ungültige Anzahlen werden abgelehnt', () => {
  assert.equal(kasseStueckelungSumme({ 50: 1, 20: 2, '0.5': 3, '0.1': 3, '0.01': 7 }), 91.87);
  assert.equal(kasseStueckelungSumme({}), 0);
  assert.throws(() => kasseStueckelungSumme({ 3: 1 }), /Unbekannt/);
  assert.throws(() => kasseStueckelungSumme({ 10: 1.5 }), /ganze Anzahlen/);
});

test('Kassensturz Konto 1000: Soll zum Stichtag, Protokoll, Differenz braucht Grund', async () => {
  const konten = 'KONTO;NAME;KENNZAHL\n1000;Kasse;BK\n8005;Clubheimerträge;\n';
  const bankab = 'JAHR;KONTO;ANFANGSBESTAND;ENDBESTAND\n2026;1000;200,00;\n';
  const alt = 'INTERNENR;KONTO;POSNR;JAHR;MONAT;DATUM;TEXT;BETRAG;BELNR;GKONTO;SOLL;HABEN\n' +
    '0000000100;1000;000;2026;10;20261005;Clubheim Einnahmen;50,00;1;8005;50,00;0\n' +
    '0000000100;8005;000;2026;10;20261005;Clubheim Einnahmen;50,00;1;1000;0;50,00\n' +
    '0000000101;1000;000;2026;11;20261110;Clubheim Einnahmen;30,00;2;8005;30,00;0\n' +
    '0000000101;8005;000;2026;11;20261110;Clubheim Einnahmen;30,00;2;1000;0;30,00\n';
  let r = await call('POST', '/api/m/tco/import/ausfuehren', { modus: 'neu', dateien: [
    { name: 'ZTCO_FIKONTEN.CSV', data: b64(konten) }, { name: 'ZTCO_FIBANKAB.CSV', data: b64(bankab) }, { name: 'ZTCO_FIBUCHUNGEN.CSV', data: b64(alt) },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // Soll = Jahresanfang + Buchungen bis einschließlich Stichtag
  r = await call('GET', `${F}/kassensturz?konto=1000&stichtag=2026-10-31`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.soll, r.body.letzteBuchung, r.body.protokolle.length, r.body.ich], [250, '2026-10-05', 0, 'Admin']);
  r = await call('GET', `${F}/kassensturz?konto=1000&stichtag=2026-11-30`);
  assert.equal(r.body.soll, 280);

  // kein Geldkonto
  r = await call('GET', `${F}/kassensturz?konto=8005&stichtag=2026-11-30`);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /kein Geldkonto/);

  // stimmt: 2 × 100 + 1 × 50 + 1 × 20 + 5 × 2 = 280
  r = await call('POST', `${F}/kassensturz`, { konto: '1000', stichtag: '2026-11-30', gezaehlt: 280, stueckelung: { 100: 2, 50: 1, 20: 1, 2: 5 }, gezaehlt_von: 'Kassenwart', zeuge: 'Kassenprüfer' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.soll, r.body.gezaehlt, r.body.differenz, r.body.zeuge, r.body.erfasst_von], [280, 280, 0, 'Kassenprüfer', 'Admin']);
  assert.deepEqual(r.body.stueckelung, { 100: 2, 50: 1, 20: 1, 2: 5 });

  // Zählliste passt nicht zur Summe
  r = await call('POST', `${F}/kassensturz`, { konto: '1000', stichtag: '2026-11-30', gezaehlt: 281, stueckelung: { 100: 2, 50: 1, 20: 1, 2: 5 }, gezaehlt_von: 'Kassenwart' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /andere Summe/);

  // Differenz ohne Grund → Fehler, mit Grund → Protokoll mit Differenz
  r = await call('POST', `${F}/kassensturz`, { konto: '1000', stichtag: '2026-11-30', gezaehlt: 279.5, stueckelung: { 100: 2, 50: 1, 20: 1, 2: 4, 1: 1, '0.5': 1 }, gezaehlt_von: 'Kassenwart' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Grund/);
  r = await call('POST', `${F}/kassensturz`, { konto: '1000', stichtag: '2026-11-30', gezaehlt: 279.5, stueckelung: { 100: 2, 50: 1, 20: 1, 2: 4, 1: 1, '0.5': 1 }, gezaehlt_von: 'Kassenwart', bemerkung: 'Wechselgeld falsch herausgegeben' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.differenz, -0.5);

  // nur Summe, ohne Zählliste
  r = await call('POST', `${F}/kassensturz`, { konto: '1000', stichtag: '2026-10-31', gezaehlt: 250, gezaehlt_von: 'Kassenwart' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.stueckelung, null);

  // Stichtag in der Zukunft
  r = await call('POST', `${F}/kassensturz`, { konto: '1000', stichtag: '2099-01-01', gezaehlt: 0, gezaehlt_von: 'Kassenwart' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Zukunft/);

  // Liste: neueste Stichtage zuerst; gebucht wurde nichts
  r = await call('GET', `${F}/kassensturz?konto=1000&stichtag=2026-11-30`);
  assert.deepEqual(r.body.protokolle.map((p: { stichtag: string; differenz: number }) => [p.stichtag, p.differenz]), [['2026-11-30', -0.5], ['2026-11-30', 0], ['2026-10-31', 0]]);
  assert.equal(r.body.soll, 280);

  // Übersicht: Kassenstürze im Zeitraum für den Hinweis „Gezählt“ in der Tageszeile (je Stichtag aufsteigend)
  r = await call('GET', `${F}/kassensturz/zeitraum?konto=1000&von=2026-11-01&bis=2026-11-30`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.map((p: { stichtag: string; differenz: number }) => [p.stichtag, p.differenz]), [['2026-11-30', 0], ['2026-11-30', -0.5]]);
  r = await call('GET', `${F}/kassensturz/zeitraum?konto=1000&von=2026-01-01&bis=2026-10-30`);
  assert.deepEqual(r.body, []);

  // ohne Paperless: gespeichert, Hinweis statt Ablage; PDF jederzeit abrufbar
  r = await call('POST', `${F}/kassensturz`, { konto: '1000', stichtag: '2026-11-30', gezaehlt: 280, gezaehlt_von: 'Kassenwart' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.doc_id, null);
  assert.match(r.body.warnungen.join(' '), /Paperless ist nicht eingerichtet/);
  const res = await app.inject({ method: 'GET', url: `${F}/kassensturz/${r.body.id}/pdf`, headers: { cookie, 'x-portal-request': '1' } });
  assert.equal(res.statusCode, 200);
  assert.match(String(res.headers['content-type']), /application\/pdf/);
  assert.equal(res.rawPayload.subarray(0, 4).toString(), '%PDF');
});

test('Kassenprüfung: Kassenstürze des Jahres mit Protokoll-PDF', async () => {
  let r = await call('POST', '/api/m/tco/kassenpruefung', { jahr: 2026, pruefer_adrnr: [] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', `/api/m/tco/kassenpruefung/${r.body.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.kassenstuerze.map((k: { stichtag: string; konto_name: string }) => [k.stichtag, k.konto_name]).slice(0, 2), [['2026-10-31', 'Kasse'], ['2026-11-30', 'Kasse']]);
  assert.equal(r.body.kassenstuerze.length, 4);
  const res = await app.inject({ method: 'GET', url: `/api/m/tco/kassenpruefung/kassensturz/${r.body.kassenstuerze[0].id}/pdf`, headers: { cookie, 'x-portal-request': '1' } });
  assert.equal(res.statusCode, 200);
  const pdf = await app.inject({ method: 'GET', url: `/api/m/tco/kassenpruefung/${r.body.id}/pdf`, headers: { cookie, 'x-portal-request': '1' } });
  assert.equal(pdf.statusCode, 200);
});

test('Kassensturz korrigieren: nur mit Grund, neue Fassung, alte Fassung bleibt, abgeschlossene Periode gesperrt', async () => {
  let r = await call('GET', `${F}/kassensturz?konto=1000&stichtag=2026-11-30`);
  const p = r.body.protokolle.find((x: { differenz: number }) => x.differenz === -0.5);
  assert.ok(p);
  assert.equal(p.fassung, 1);

  // ohne Grund → Fehler
  r = await call('POST', `${F}/kassensturz/${p.id}/korrigieren`, { grund: ' ', gezaehlt: 280, gezaehlt_von: 'Kassenwart' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /begründen/);

  // mit Grund: 50-Cent-Stück lag noch in der Kasse → Fassung 2 ohne Differenz, Fassung 1 bleibt erhalten
  r = await call('POST', `${F}/kassensturz/${p.id}/korrigieren`, { grund: '50 Cent im Münzfach übersehen', gezaehlt: 280, stueckelung: { 100: 2, 50: 1, 20: 1, 2: 5 }, gezaehlt_von: 'Kassenwart', zeuge: 'Kassenprüfer' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.fassung, r.body.differenz, r.body.gezaehlt, r.body.korrektur_grund, r.body.korrigiert_von], [2, 0, 280, '50 Cent im Münzfach übersehen', 'Admin']);
  assert.match(r.body.warnungen.join(' '), /Paperless ist nicht eingerichtet/);
  assert.deepEqual(r.body.fassungen.map((f: { fassung: number; differenz: number; bemerkung: string }) => [f.fassung, f.differenz, f.bemerkung]), [[1, -0.5, 'Wechselgeld falsch herausgegeben']]);

  // zweite Korrektur → Fassung 3, beide früheren Fassungen bleiben
  r = await call('POST', `${F}/kassensturz/${p.id}/korrigieren`, { grund: 'Zeuge nachgetragen', gezaehlt: 280, gezaehlt_von: 'Kassenwart', zeuge: 'Beisitzer' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.fassung, 3);
  assert.deepEqual(r.body.fassungen.map((f: { fassung: number }) => f.fassung), [2, 1]);

  // PDF zeigt die aktuelle Fassung
  const res = await app.inject({ method: 'GET', url: `${F}/kassensturz/${p.id}/pdf`, headers: { cookie, 'x-portal-request': '1' } });
  assert.equal(res.statusCode, 200);

  // Periode November geschlossen → keine Korrektur mehr
  await sql`insert into tco.fiperioden (jahr, monat) values (2026, 11)`;
  r = await call('POST', `${F}/kassensturz/${p.id}/korrigieren`, { grund: 'nochmal', gezaehlt: 280, gezaehlt_von: 'Kassenwart' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /abgeschlossenen Periode/);
  await sql`delete from tco.fiperioden where jahr = 2026 and monat = 11`;
});
