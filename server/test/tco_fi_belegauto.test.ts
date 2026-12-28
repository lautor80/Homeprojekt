/**
 * Neue Belege der schon gebuchten Zahlung zuordnen (modules/tco/server/fi/belegauto.ts, 23.12.2026): Regel ohne Datenbank;
 * mit Datenbank Probelauf, Übernehmen mit einem Klick, eingeschaltet, gelöst bleibt gelöst, Kontrollliste und Arbeitsvorrat.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql, withChange } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { heute } = await import('../src/datum.js');
const { addTage } = await import('../../modules/tco/server/format.js');
const { belegeAbgleichen, belegLauf, nenntAbsender, nenntRechnung } = await import('../../modules/tco/server/fi/belegauto.js');

const beleg = (id: number, korrespondent: string, betrag: number | null, datum: string | null) => ({ id, titel: `Rechnung ${id}`, korrespondent, betrag, datum });
const zahlung = (internenr: string, text: string, betrag: number, datum: string) => ({ internenr, text, betrag, datum });
const kurz = (l: ReturnType<typeof belegeAbgleichen>) => l.map((t) => [t.beleg.id, t.buchung.internenr, t.sicher]);

test('Absender im Buchungstext: erstes kennzeichnendes Wort, ganze Wörter', () => {
  assert.equal(nenntAbsender('Müller Sportbedarf GmbH', 'MUELLER SPORTBEDARF RG 4711'), true);
  assert.equal(nenntAbsender('Deutsche Telekom', 'Telekom Deutschland GmbH Festnetz'), true);
  assert.equal(nenntAbsender('Tennis Weber GmbH', 'Tennis Schmidt GmbH'), false, 'allgemeine Wörter zählen nicht');
  assert.equal(nenntAbsender('Weber', 'Weberknecht AG'), false);
  assert.equal(nenntAbsender('', 'Weber'), false);
});

test('Buchung mit Rechnungsbezug passt nur zum Beleg dieser Rechnung (Online-Zahlung einer Hallenrechnung)', () => {
  assert.equal(nenntRechnung('2026_167_Muster Philipp', ['2026_167']), true);
  assert.equal(nenntRechnung('Rechnung 2026_167', ['2026_167']), true);
  assert.equal(nenntRechnung('2026_156_Beispiel Nina', ['2026_167']), false);
  assert.equal(nenntRechnung('2026_156_Beispiel Nina', ['2026_15']), false, 'Nummer muss für sich stehen');
  assert.equal(nenntRechnung('X2026_156', ['2026_156']), false);
  assert.equal(nenntRechnung('2026_156', []), false);
  assert.equal(nenntRechnung('2026_156', undefined), false);
  const fremd = { id: 3427, titel: '2026_156_Beispiel Nina', korrespondent: 'Beispiel Nina', betrag: 18, datum: '2026-12-20' };
  const eigene = { id: 3450, titel: '2026_167_Muster Philipp', korrespondent: 'Muster Philipp', betrag: 18, datum: '2026-12-27' };
  const vorkasse = { ...zahlung('36737', 'Online SumUp: Vorkasse Halle Philipp Muster', 18, '2026-12-27'), rechnungen: ['2026_167'] };
  assert.deepEqual(belegeAbgleichen([fremd], [vorkasse]), [], 'fremde Rechnung mit gleichem Betrag: kein Vorschlag');
  const t = belegeAbgleichen([fremd, eigene], [vorkasse]);
  assert.deepEqual(kurz(t), [[3450, '36737', true]]);
  assert.match(t[0].grund, /nennt die Rechnung der Buchung/);
  // ohne Rechnungsbezug bleibt es wie bisher beim Vorschlag über den Betrag
  assert.deepEqual(kurz(belegeAbgleichen([fremd], [zahlung('36800', 'Überweisung', 18, '2026-12-28')])), [[3427, '36800', false]]);
  // die freie Buchung bekommt den Vorschlag, die mit fremdem Rechnungsbezug stört nicht
  assert.deepEqual(kurz(belegeAbgleichen([fremd], [vorkasse, zahlung('36800', 'Überweisung', 18, '2026-12-28')])), [[3427, '36800', false]]);
});

test('Regel: sicher, Vorschlag, mehrdeutig, Zeitraum', () => {
  const w = beleg(1, 'Weber GmbH', 120, '2026-11-10');
  assert.deepEqual(kurz(belegeAbgleichen([w], [zahlung('A', 'Weber Rechnung', -120, '2026-11-20'), zahlung('B', 'Anders', -120, '2026-11-21')])), [[1, 'A', true]], 'der Name entscheidet');
  assert.deepEqual(kurz(belegeAbgleichen([w], [zahlung('B', 'Anders', -120, '2026-11-21')])), [[1, 'B', false]], 'nur Betrag: Vorschlag');
  assert.deepEqual(belegeAbgleichen([w], [zahlung('B', 'Anders', -120, '2026-11-21'), zahlung('C', 'Dritte', -120, '2026-11-22')]), []);
  assert.deepEqual(belegeAbgleichen([w], [zahlung('A', 'Weber', -120, '2026-11-12'), zahlung('D', 'Weber', -120, '2026-12-12')]), [], 'zwei Zahlungen an Weber');
  assert.deepEqual(belegeAbgleichen([w, beleg(2, 'Weber GmbH', 120, '2026-11-15')], [zahlung('A', 'Weber', -120, '2026-11-20')]), [], 'zwei offene Belege');
  assert.deepEqual(belegeAbgleichen([w], [zahlung('A', 'Weber', -120.01, '2026-11-20')]), []);
  assert.deepEqual(belegeAbgleichen([w], [zahlung('A', 'Weber', -120, '2026-10-30')]), [], '11 Tage vor dem Beleg');
  assert.deepEqual(kurz(belegeAbgleichen([w], [zahlung('A', 'Weber', -120, '2027-01-09')])), [[1, 'A', true]], '60 Tage danach');
  assert.deepEqual(belegeAbgleichen([beleg(3, 'Weber', null, '2026-11-10'), beleg(4, 'Weber', 120, null)], [zahlung('A', 'Weber', -120, '2026-11-20')]), []);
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
let gemeldet: [number[], string][] = [];
let offen: ReturnType<typeof beleg>[] = [];
const lauf = () => belegLauf((fn) => withChange({ userId: null, username: 'JOB', action: 'BELEG_ZUORDNEN' }, (tx) => fn(tx)),
  async () => offen, async (_v, doks, nr) => { gemeldet.push([doks, nr]); return []; });
const zuordnungen = async () => (await sql`select internenr, ltrim(doknr, '0') as d from tco.fipapermap order by 1`).map((r) => `${r.internenr}:${r.d}`);
const H = heute();

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1200', 'Giro', 'BA'), ('4900', 'Aufwand', '')`;
  const buchen = async (nr: string, text: string, betrag: number, tage: number) => {
    const d = addTage(H, -tage);
    await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, gkonto, soll, haben) values
              (${nr}, '1200', 0, ${Number(d.slice(0, 4))}, ${Number(d.slice(5, 7))}, ${d}, ${text}, ${betrag}, '4900', 0, ${betrag}),
              (${nr}, '4900', 0, ${Number(d.slice(0, 4))}, ${Number(d.slice(5, 7))}, ${d}, ${text}, ${betrag}, '1200', ${betrag}, 0)`;
  };
  await buchen('0000000001', 'Weber Rechnung 77', 120, 5);
  await buchen('0000000002', 'Lastschrift 4711', 80, 5);
  await buchen('0000000003', 'Schmidt Netze', 45, 5);
  await buchen('0000000004', 'Kaiser Bälle', 60, 5);
  await sql`insert into tco.fipapermap (internenr, konto, doknr) values ('0000000004', '', '900')`;
  // Adresse muss nur gesetzt sein – gelesen wird im Test nicht aus Paperless
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', 'http://127.0.0.1:9', 'token', 'geheim')`;
  (await import('../src/lib/verbindungen.js')).verbindungenCacheLeeren();
  offen = [beleg(501, 'Weber GmbH', 120, addTage(H, -8)), beleg(502, 'Unklar AG', 80, addTage(H, -8)), beleg(503, 'Schmidt', 45, addTage(H, -8)), beleg(504, 'Kaiser', 60, addTage(H, -8))];
});
after(async () => { await app?.close(); await sql.end(); });

test('Probelauf: nur festhalten; Zahlung mit Beleg bleibt unberührt; Arbeitsvorrat', async () => {
  const r = await lauf();
  assert.deepEqual([r!.modus, r!.zugeordnet, r!.probe, r!.vorschlaege], ['PROBE', 0, 2, 1]);
  assert.deepEqual(await zuordnungen(), ['0000000004:900']);
  await lauf();
  const l = (await call('GET', `${F}/automatik/belege`)).body;
  assert.deepEqual(l.eintraege.map((e: any) => [e.dok, e.status]).sort(), [[501, 'PROBE'], [502, 'VORSCHLAG'], [503, 'PROBE']]);
  assert.match(JSON.stringify((await call('GET', '/api/arbeitsvorrat')).body), /3 Belege zu gebuchten Zahlungen prüfen/);
});

test('Ein Klick übernimmt den Vorschlag, „Passt nicht“ gilt auch nach dem Einschalten', async () => {
  let r = await call('POST', `${F}/automatik/belege/502/zuordnen`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /^Beleg 502 der Buchung 2 zugeordnet/);
  assert.equal((await call('POST', `${F}/automatik/belege/502/zuordnen`, {})).status, 400, 'zweimal geht nicht');
  await call('POST', `${F}/automatik/belege/geprueft`, { doks: [503] });
  r = await call('PUT', `${F}/automatik/belege/cfg`, { modus: 'AN' });
  assert.equal(r.status, 200);
  gemeldet = [];
  const e = await lauf();
  assert.equal(e!.zugeordnet, 1);
  assert.deepEqual(gemeldet, [[[501], '0000000001']]);
  assert.deepEqual(await zuordnungen(), ['0000000001:501', '0000000002:502', '0000000004:900']);
});

test('Gelöste Zuordnung wird nicht wiederholt; Aus = nichts; Zahlungseingänge haben einen eigenen Modus', async () => {
  await sql`delete from tco.fipapermap where internenr = '0000000001'`;
  assert.equal((await lauf())!.zugeordnet, 0);
  assert.deepEqual(await zuordnungen(), ['0000000002:502', '0000000004:900']);
  await call('PUT', `${F}/automatik/belege/cfg`, { modus: 'AUS' });
  assert.equal(await lauf(), null);
  assert.equal((await call('GET', `${F}/automatik`)).body.modus, 'PROBE');
});

test('„Passt nicht“ zurücknehmen; überholte Vorschläge verschwinden, wenn die Buchung zu einer anderen Rechnung gehört', async () => {
  await call('PUT', `${F}/automatik/belege/cfg`, { modus: 'PROBE' });
  // 503 ist abgelehnt (Test 2): zurücknehmen → wieder offen; zweimal geht nicht; Zugeordnetes lässt sich so nicht öffnen
  let l = (await call('GET', `${F}/automatik/belege?alle=1`)).body.eintraege.find((e: any) => e.dok === 503);
  assert.ok(l.geprueft_am && !l.zugeordnet);
  let r = await call('POST', `${F}/automatik/belege/503/offen`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await call('POST', `${F}/automatik/belege/503/offen`, {})).status, 404);
  assert.equal((await call('POST', `${F}/automatik/belege/502/offen`, {})).status, 404, 'zugeordnet: an der Buchung lösen');
  assert.ok((await call('GET', `${F}/automatik/belege`)).body.eintraege.some((e: any) => e.dok === 503), 'wieder in der offenen Liste');
  // die Buchung 3 bekommt einen Rechnungsbezug (wie eine Online-Zahlung): Beleg 503 „Rechnung 503“ nennt sie nicht → Vorschlag entfällt
  await sql`update tco.fibuchungen set rgnr_txt = '2026_167' where internenr = '0000000003'`;
  await lauf();
  assert.ok(!(await call('GET', `${F}/automatik/belege?alle=1`)).body.eintraege.some((e: any) => e.dok === 503), 'überholter Vorschlag entfernt');
  // der Beleg der Rechnung selbst wird sicher erkannt
  offen = [...offen, { id: 505, titel: '2026_167_Schmidt', korrespondent: 'Anders', betrag: 45, datum: addTage(H, -8) }];
  r = (await lauf()) as any;
  l = (await call('GET', `${F}/automatik/belege`)).body.eintraege.find((e: any) => e.dok === 505);
  assert.deepEqual([l.status, l.internenr], ['PROBE', '0000000003']);
  assert.match(l.grund, /nennt die Rechnung der Buchung/);
});
