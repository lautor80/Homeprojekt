/**
 * Shelly-Stromzähler je Zähler (25.12.2026): Status alter und neuer Geräte, Adressen, Heimnetz und Cloud, Tageswerte (Lücke,
 * Zurücksetzen, Gerätetausch), Abgleich; mit Datenbank: Einrichtung ohne Schlüssel in der Antwort, Abruf, Rechte, keine Vermischung
 * mit den Ablesungen. Gerät und Cloud sind nachgestellt.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { adresseLokal, cloudServer, geraeteId, kanaele, messung, shellyAbgleich, shellyFortschreiben, shellyLesen, shellyStunden, shellyTage, type Holen, type ShellyZugang } from '../../modules/miete/server/shelly.js';
import { balken, jeTag, kalenderwoche, zeitraum } from '../../modules/miete/web/shellyAuswertung.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'miete';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { shellyAbrufen, SHELLY_JOBS } = await import('../../modules/miete/server/shelly-routes.js');

const EM3 = { total_power: 300, emeters: [{ power: 100, is_valid: true, total: 1000.4, total_returned: 10 }, { power: 250, is_valid: true, total: 2000, total_returned: 0 }, { power: -50, is_valid: true, total: 3000, total_returned: 500 }] };
const PRO3 = (bezug: number, ret = 0) => ({ 'em:0': { id: 0, a_act_power: 100, b_act_power: 50.5, c_act_power: -20, total_act_power: 130.5 },
  'emdata:0': { id: 0, a_total_act_energy: bezug, a_total_act_ret_energy: ret, b_total_act_energy: 1000, b_total_act_ret_energy: 0, c_total_act_energy: 0, c_total_act_ret_energy: 0, total_act: bezug + 1000, total_act_ret: ret }, sys: { mac: 'AABBCCDDEEFF' } });
const lokal: ShellyZugang = { weg: 'lokal', adresse: '192.168.178.50', cloud_server: null, cloud_token: null, geraete_id: null, kanal: null };
const antwort = (j: unknown, status = 200) => ({ status, json: async () => j });
/** neues Gerät im Heimnetz */
const geraet = (bezug: number, ret = 0, mac = 'AABBCCDDEEFF'): Holen => async (u) => (u.endsWith('/shelly') ? antwort({ mac, gen: 2, model: 'SPEM-003CEBEU' }) : antwort(PRO3(bezug, ret)));

test('Status: 3EM, Pro 3EM, Pro EM, Steckdosen, ein Kanal, kein Zähler', () => {
  assert.deepEqual(messung(EM3, null, 'x', null), { bezug: 6, einspeisung: 0.51, leistung: 300, kanaele: 3, geraet: 'x', modell: null });
  assert.equal(messung(EM3, 2, 'x', null).leistung, -50);
  assert.throws(() => messung(EM3, 3, 'x', null), /Kanal 4 gibt es/);
  assert.deepEqual(messung(PRO3(5000, 200), null, 'x', null), { bezug: 6, einspeisung: 0.2, leistung: 130.5, kanaele: 3, geraet: 'x', modell: null });
  assert.equal(messung({ 'emdata:0': { total_act: 1500, total_act_ret: 5 }, 'em:0': { total_act_power: 7 } }, null, 'x', null).bezug, 1.5);
  const proEm = { 'em1data:0': { total_act_energy: 1000, total_act_ret_energy: 0 }, 'em1data:1': { total_act_energy: 0, total_act_ret_energy: 4000 }, 'em1:0': { act_power: 5 }, 'em1:1': { act_power: -90 } };
  assert.deepEqual([messung(proEm, 1, 'x', null).einspeisung, messung(proEm, null, 'x', null).leistung], [4, -85]);
  assert.equal(kanaele({ meters: [{ power: 1, total: 60000 }] })[0].bezug, 1000); // Wattminuten
  assert.equal(messung({ 'switch:0': { apower: 3, aenergy: { total: 2500 } } }, null, 'x', null).bezug, 2.5);
  assert.throws(() => messung({ 'switch:0': { output: true } }, null, 'x', null), /keine Energiewerte/);
});

test('Adressen: nur Heimnetz bzw. *.shelly.cloud', () => {
  assert.equal(adresseLokal(' http://192.168.178.50/ '), '192.168.178.50');
  assert.equal(adresseLokal('10.0.0.5:8080'), '10.0.0.5:8080');
  assert.equal(adresseLokal('Shelly-Zaehler.fritz.box'), 'shelly-zaehler.fritz.box');
  for (const x of ['8.8.8.8', '127.0.0.1', '169.254.169.254', '172.32.0.1', '192.168.1', '192.168.01.5', 'localhost', 'gotenberg', 'example.org', 'evil.box', '192.168.1.5/admin', 'a@192.168.1.5', '']) assert.equal(adresseLokal(x), null, x);
  assert.equal(cloudServer('https://shelly-103-eu.shelly.cloud:6022/jrpc'), 'shelly-103-eu.shelly.cloud');
  for (const x of ['shelly.cloud.evil.org', 'evil.org/x.shelly.cloud', 'a.b.shelly.cloud', '']) assert.equal(cloudServer(x), null, x);
  assert.equal(geraeteId('AA:BB:CC:DD:EE:FF'), 'aabbccddeeff');
  assert.equal(geraeteId('xyz'), null);
});

test('Lesen: Heimnetz alt und neu, Cloud, Fehler ohne Schlüssel im Text', async () => {
  const pfade: string[] = [];
  const alt: Holen = async (u) => { pfade.push(new URL(u).pathname); return u.endsWith('/shelly') ? antwort({ type: 'SHEM-3', mac: 'C45BBE000001', auth: false }) : antwort(EM3); };
  assert.deepEqual(await shellyLesen(lokal, alt), { bezug: 6, einspeisung: 0.51, leistung: 300, kanaele: 3, geraet: 'c45bbe000001', modell: 'SHEM-3' });
  assert.deepEqual(pfade, ['/shelly', '/status']);
  assert.equal((await shellyLesen(lokal, geraet(5000))).modell, 'SPEM-003CEBEU');
  await assert.rejects(shellyLesen(lokal, async () => antwort({}, 401)), /Kennwort geschützt/);
  await assert.rejects(shellyLesen(lokal, async () => antwort({ name: 'Drucker' })), /antwortet kein Shelly/);

  const cloud: ShellyZugang = { weg: 'cloud', adresse: null, cloud_server: 'shelly-103-eu.shelly.cloud', cloud_token: 'GEHEIM+1', geraete_id: 'aabbccddeeff', kanal: null };
  let gesehen: { u: string; body?: string } | null = null;
  const m = await shellyLesen(cloud, async (u, i) => { gesehen = { u, body: i?.body }; return antwort([{ id: 'aabbccddeeff', code: 'SPEM-003CEBEU', gen: 'G2', online: 1, status: PRO3(5000) }]); });
  assert.equal(m.bezug, 6);
  assert.deepEqual(gesehen, { u: 'https://shelly-103-eu.shelly.cloud/v2/devices/api/get?auth_key=GEHEIM%2B1', body: '{"ids":["aabbccddeeff"],"select":["status"]}' });
  await assert.rejects(shellyLesen(cloud, async () => antwort([{ id: 'x', online: 0, status: PRO3(1) }])), /offline/);
  await assert.rejects(shellyLesen(cloud, async () => antwort([])), /kennt dieses Gerät nicht/);
  await assert.rejects(shellyLesen(cloud, async (u) => { throw new Error(`kaputt ${u}`); }), (e: Error) => /nicht erreichbar/.test(e.message) && !e.message.includes('GEHEIM'));
});

test('Tageswerte: Lücke, Zurücksetzen, Gerätetausch; Abgleich mit dem Zähler', () => {
  const s = (datum: string, bezug: number, neustart = false) => ({ datum, bezug, einspeisung: 0, neustart });
  const t = shellyTage([s('2026-12-01', 100), s('2026-12-02', 110), s('2026-12-05', 140), s('2026-12-06', 4), s('2026-12-07', 900, true), s('2026-12-08', 905)]);
  assert.deepEqual(t.map((x) => [x.bezug, x.tage]), [[null, 1], [10, 1], [30, 3], [4, 1], [null, 1], [5, 1]]);

  const l = shellyTage(Array.from({ length: 11 }, (_, i) => s(`2026-12-${String(i + 1).padStart(2, '0')}`, 100 + i * 10)));
  assert.deepEqual(shellyAbgleich(l, [{ datum: '2026-11-01', stand: 1 }, { datum: '2026-12-01', stand: 5000 }, { datum: '2026-12-05', stand: 9999, art: 'SCHAETZUNG' }, { datum: '2026-12-11', stand: 5096 }]),
    { von: '2026-12-01', bis: '2026-12-11', zaehler: 96, shelly: 100 });
  assert.equal(shellyAbgleich(l, [{ datum: '2026-12-01', stand: 1 }, { datum: '2026-12-04', stand: 30 }]), null); // zu kurz
});

test('Fortschreiben: Tagesbasis mit Verrechnung, Startwert, Lücken, laufender Tag', () => {
  const st = (datum: string, bezug: number, einspeisung = 0, neustart = false) => ({ datum, bezug, einspeisung, neustart });
  const tage = shellyTage([st('2027-01-01', 100), st('2027-01-02', 110, 2), st('2027-01-03', 111, 5), st('2027-01-05', 121, 5), st('2027-01-06', 125, 5)]);
  const nie = () => { throw new Error('keine Schätzung erwartet'); };
  // Ablesung am ersten Shelly-Tag: 10 − 2 = 8; 1 − 3 → 0; zwei Tage 10; der laufende Tag (06.01.) fehlt
  assert.deepEqual(shellyFortschreiben({ datum: '2027-01-01', stand: 5000 }, tage, '2027-01-06', nie),
    [{ datum: '2027-01-02', stand: 5008 }, { datum: '2027-01-03', stand: 5008 }, { datum: '2027-01-05', stand: 5018 }]);
  // Ablesung mitten in einer Lücke: nur der Anteil danach; neue Ablesung = neuer Startwert
  assert.deepEqual(shellyFortschreiben({ datum: '2027-01-04', stand: 6000 }, tage, '2027-01-06', nie), [{ datum: '2027-01-05', stand: 6005 }]);
  // Ablesung vor dem ersten Shelly-Tag: Zeit bis einschließlich Anfangsstand geschätzt
  const fragen: string[][] = [];
  const r = shellyFortschreiben({ datum: '2026-12-22', stand: 4900 }, tage, '2027-01-03', (a, b) => { fragen.push([a, b]); return 40; });
  assert.deepEqual([fragen, r], [[['2026-12-23', '2027-01-01']], [{ datum: '2027-01-01', stand: 4940 }, { datum: '2027-01-02', stand: 4948 }]]);
  assert.deepEqual(shellyFortschreiben({ datum: '2026-12-22', stand: 4900 }, tage, '2027-01-03', () => null), []);
  assert.deepEqual(shellyFortschreiben(null, tage, '2027-01-06', nie), []);
});

const ALLE = ['tco', 'transport', 'beispiel', 'miete', 'core'];
type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
function client() {
  let cookie = '';
  return async (method: string, u: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: u, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    let body: any = null;
    try { body = res.body ? JSON.parse(res.body) : null; } catch { body = res.body; }
    return { status: res.statusCode, body };
  };
}
before(async () => {
  await sql.unsafe(`${ALLE.map((s) => `drop schema if exists ${s} cascade;`).join(' ')} drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
});
after(async () => {
  await app.close();
  await sql.unsafe('drop schema if exists miete cascade');
  await sql.end();
});

test('Stunden: Stände zwischen den vollen Stunden, Lücke gemittelt, neues Gerät, Zeitumstellung', () => {
  const w = (zeit: string, bezug: number, neustart = false) => ({ zeit: new Date(`2026-12-20T${zeit}:00Z`), bezug, einspeisung: 0, neustart });
  const t0 = new Date('2026-12-20T00:00:00Z'), t24 = new Date('2026-12-21T00:00:00Z');
  const s = shellyStunden([w('00:30', 100), w('01:30', 102), w('05:30', 110), w('06:00', 5, true), w('06:30', 6)], t0, t24);
  assert.equal(s.length, 24);
  assert.deepEqual(s.slice(0, 8).map((x) => x.bezug), [1, 2, 2, 2, 2, 1, 1, null]);
  assert.deepEqual(s.slice(0, 8).map((x) => x.gemittelt), [false, true, true, true, true, true, false, false]);
  // Stand vom Vortag und vom Folgetag: nur der Anteil im Tag
  const rand = shellyStunden([{ ...w('00:00', 10), zeit: new Date('2026-12-19T23:30:00Z') }, w('00:30', 12), w('23:30', 35), { ...w('00:00', 37), zeit: new Date('2026-12-21T00:30:00Z') }], t0, t24);
  assert.equal(Math.round(rand.reduce((a, x) => a + x.bezug!, 0) * 1000) / 1000, 25);
});

test('Zeiträume: Woche, Monat, Jahr, Jahre; Lücke über den Monatswechsel verteilt', () => {
  assert.deepEqual(zeitraum('woche', '2026-12-27'), { von: '2026-12-21', bis: '2026-12-27' });
  assert.deepEqual(zeitraum('monat', '2028-02-10'), { von: '2028-02-01', bis: '2028-02-29' });
  assert.deepEqual(['2026-12-31', '2027-01-01', '2027-01-04', '2026-01-01'].map(kalenderwoche), [53, 53, 1, 1]);
  const t = (datum: string, bezug: number | null, tage = 1) => ({ datum, bezug, tage, einspeisung: 0, standBezug: 0 });
  const m = jeTag([t('2026-12-29', null), t('2026-12-30', 8), t('2027-01-03', 40, 4), t('2027-01-04', 9)]);
  assert.deepEqual(balken('woche', '2026-12-29', m).map((b) => b.bezug), [null, null, 8, 10, 10, 10, 10]);
  assert.deepEqual(balken('jahr', '2026-06-01', m).map((b) => b.bezug).slice(10), [null, 18]);
  assert.deepEqual(balken('jahre', '2026-06-01', m).map((b) => [b.key, b.bezug, b.tage, b.gemittelt]), [['2026', 18, 2, true], ['2027', 39, 4, true]]);
  assert.equal(balken('monat', '2027-01-15', m).length, 31);
  assert.deepEqual(balken('jahre', '2026-06-01', jeTag([])), []);
});

test('Einrichten, abrufen, Verlauf – Ablesungen bleiben unberührt', async () => {
  const admin = client(), M = '/api/m/miete';
  const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  ok(await admin('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' }));
  const z = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Strom', art: 'strom' })).id as number;
  const gas = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Gas', art: 'gas', masseinheit: 'm³' })).id as number;
  const S = `${M}/zaehler/${z}/shelly`;
  assert.deepEqual(ok(await admin('GET', S)), { zugang: null, tage: [], stundenAb: null, abgleich: null });
  assert.equal((await admin('PUT', S, { weg: 'lokal', adresse: '8.8.8.8' })).status >= 400, true);
  assert.equal((await admin('PUT', `${M}/zaehler/${gas}/shelly`, { weg: 'lokal', adresse: '192.168.178.50' })).status >= 400, true);

  // Cloud: Schlüssel Pflicht, kommt nie zurück und steht maskiert im Beleg
  const cloud = { weg: 'cloud', cloud_server: 'shelly-103-eu.shelly.cloud', geraete_id: 'AA:BB:CC:DD:EE:FF' };
  assert.equal((await admin('PUT', S, cloud)).status >= 400, true);
  ok(await admin('PUT', S, { ...cloud, cloud_token: 'GEHEIM' }));
  ok(await admin('PUT', S, cloud)); // leer = unverändert
  const g = await admin('GET', S);
  assert.equal(g.body.zugang.schluessel, true);
  assert.equal(JSON.stringify(g.body).includes('GEHEIM'), false);
  const belege = await sql`select new_value from core.change_item where field = 'cloud_token'`;
  assert.deepEqual(belege.map((b) => b.new_value), ['***']);

  // Heimnetz: Schlüssel wird verworfen
  ok(await admin('PUT', S, { weg: 'lokal', adresse: '192.168.178.50' }));
  assert.equal((await sql`select cloud_token from miete.shelly`)[0].cloud_token, null);
  const vorher = (await sql`select count(*)::int as n from core.change_header`)[0].n;
  await shellyAbrufen(z, { holen: geraet(5000), heute: '2026-12-01', zeit: new Date('2026-12-01T10:00:00+01:00') });
  await shellyAbrufen(z, { holen: geraet(7000), heute: '2026-12-01', zeit: new Date('2026-12-01T11:00:00+01:00') }); // späterer Stand des Tages gilt
  await shellyAbrufen(z, { holen: geraet(15000, 300), heute: '2026-12-02', zeit: new Date('2026-12-02T01:00:00+01:00') });
  assert.equal((await sql`select count(*)::int as n from core.change_header`)[0].n, vorher); // Messwerte erzeugen keine Belege
  let d = ok(await admin('GET', S));
  assert.deepEqual(d.tage.map((t: any) => [t.datum, t.bezug, t.einspeisung, t.standBezug]), [['2026-12-01', null, null, 8], ['2026-12-02', 8, 0.3, 16]]);
  // anderes Gerät: neuer Anfangsstand, auch nach einem zweiten Abruf am selben Tag
  await shellyAbrufen(z, { holen: geraet(90000, 0, '112233445566'), heute: '2026-12-03', zeit: new Date('2026-12-03T10:00:00+01:00') });
  await shellyAbrufen(z, { holen: geraet(91000, 0, '112233445566'), heute: '2026-12-03', zeit: new Date('2026-12-03T10:15:00+01:00') });
  d = ok(await admin('GET', S));
  assert.equal(d.tage[2].bezug, null);

  // Stunden in Vereinszeit: 14 h Lücke über Mitternacht gemittelt, nach dem Gerätetausch kein Verbrauch zum alten Zählwerk
  assert.equal(d.stundenAb, '2026-12-01');
  const std = async (t: string) => ok(await admin('GET', `${S}/stunden?datum=${t}`));
  const h1 = await std('2026-12-01');
  assert.equal(h1.length, 24);
  assert.deepEqual([h1[9].bezug, h1[10].bezug, h1[10].gemittelt, h1[23].bezug, h1[23].gemittelt], [null, 2, false, 0.571, true]);
  assert.equal((await std('2026-12-02'))[0].bezug, 0.571);
  assert.deepEqual((await std('2026-12-03')).filter((x: any) => x.bezug !== null).map((x: any) => x.bezug), [1]);
  assert.deepEqual([(await std('2026-03-29')).length, (await std('2026-10-25')).length], [23, 25]);
  assert.equal((await admin('GET', `${S}/stunden?datum=x`)).status, 400);

  // Fehler wird vermerkt und erscheint auf der Karte; der Zähler selbst bleibt ohne Ablesungen
  await assert.rejects(shellyAbrufen(z, { holen: async () => { throw new Error('x'); } }), /nicht erreichbar/);
  assert.match(ok(await admin('GET', `${M}/zaehler/shelly`))[0].letzter_fehler, /nicht erreichbar/);
  assert.deepEqual(ok(await admin('GET', `${M}/zaehler`)).map((x: any) => x.ablesungen.length), [0, 0]);
  assert.equal(SHELLY_JOBS[0].standardPlan.art, 'intervall');

  ok(await admin('DELETE', S, { reason: 'Test' }));
  assert.equal((await sql`select count(*)::int as n from miete.shelly_tage`)[0].n, 0);
  assert.equal((await client()('GET', S)).status, 401);
});

test('Hochrechnung nutzt den Shelly nur beim Zähler mit Shelly; Kosten und Ablesungen bleiben', async () => {
  const admin = client(), M = '/api/m/miete';
  const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  ok(await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' }));
  const heute = (await import('../src/datum.js')).heute(), jahr = +heute.slice(0, 4);
  const vor = (n: number) => new Date(Date.parse(heute) - n * 86_400_000).toISOString().slice(0, 10);
  const ids: number[] = [];
  for (const name of ['Strom mit Shelly', 'Strom ohne Shelly']) {
    const id = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: name, art: 'strom' })).id as number;
    ids.push(id);
    await sql`insert into miete.ablesungen (zaehler_id, datum, stand) values (${id}, ${vor(410)}, 0), (${id}, ${vor(10)}, 4000)`; // 10 kWh je Tag
    const [v] = await sql`insert into miete.versorgung (zaehler_id, anbieter, beginn, status) values (${id}, 'Test', ${vor(410)}, 'aktiv') returning id`;
    await sql`insert into miete.versorgung_preise (versorgung_id, gueltig_ab, arbeitspreis, grundpreis) values (${v.id}, ${vor(410)}, 30, 0)`;
  }
  const lesen = async () => { const a = ok(await admin('GET', `${M}/versorgung?jahr=${jahr}`)); return ids.map((id) => a.vertraege.find((v: any) => v.zaehler_id === id)); };
  const [a0, b0] = await lesen();
  assert.equal(a0.hochrechnung.shellyBis, null);
  assert.equal(a0.hochrechnung.kosten, b0.hochrechnung.kosten);
  // seit der Ablesung 50 kWh je Tag statt 10
  const [s] = await sql`insert into miete.shelly (zaehler_id, weg, adresse) values (${ids[0]}, 'lokal', '192.168.178.50') returning id`;
  for (let n = 10; n >= 0; n--) await sql`insert into miete.shelly_tage (shelly_id, datum, bezug) values (${s.id}, ${vor(n)}, ${(10 - n) * 50})`;
  const [a1, b1] = await lesen();
  assert.deepEqual(b1, b0);
  assert.deepEqual(a1.kosten, a0.kosten);
  assert.equal(a1.hochrechnung.abgelesenBis, a0.hochrechnung.abgelesenBis);
  if (vor(1).slice(0, 4) === String(jahr)) {
    assert.equal(a1.hochrechnung.shellyBis, vor(1));
    assert.ok(a1.hochrechnung.verbrauch > a0.hochrechnung.verbrauch, `${a1.hochrechnung.verbrauch} > ${a0.hochrechnung.verbrauch}`);
  }
  assert.equal((await sql`select count(*)::int as n from miete.ablesungen where zaehler_id = ${ids[0]}`)[0].n, 2);

  // Karte: Stand jetzt = letzte Ablesung + Shelly, einschließlich des laufenden Tages; eine neue Ablesung ist der neue Startwert
  const karte = async () => ok(await admin('GET', `${M}/zaehler/shelly`)).find((x: any) => x.zaehler_id === ids[0]);
  assert.deepEqual((await karte()).stand, { stand: 4500, datum: heute, ablesung: vor(10), luecke: 0 });
  await sql`insert into miete.ablesungen (zaehler_id, datum, stand) values (${ids[0]}, ${vor(2)}, 4390)`;
  assert.deepEqual((await karte()).stand, { stand: 4490, datum: heute, ablesung: vor(2), luecke: 0 });
  // Shelly erst später eingebaut: die Tage davor sind geschätzt und gezählt
  await sql`delete from miete.ablesungen where zaehler_id = ${ids[0]} and datum = ${vor(2)}`;
  await sql`delete from miete.shelly_tage where shelly_id = ${s.id} and datum < ${vor(3)}`;
  const spaet = (await karte()).stand;
  assert.equal(spaet.luecke, 7);
  assert.ok(spaet.stand > 4150 && spaet.stand < 4300, String(spaet.stand));
  // ohne Ablesung kein Stand, sondern der Hinweis
  await sql`delete from miete.ablesungen where zaehler_id = ${ids[0]}`;
  const ohne = await karte();
  assert.deepEqual([ohne.stand, ohne.ablesungFehlt], [null, true]);
});
