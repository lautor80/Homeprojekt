/**
 * Versorgungsverträge an den Zählern des Vereins (02.01.2027): gleiche Funktionen wie in der Vermietung. Geprüft wird, was den Verein
 * unterscheidet – Zählerwechsel, Überlauf und Faktor in der fortlaufenden Reihe, Preise je m³, Kosten aus dem Vertrag statt aus den
 * Stammdaten – sowie Schnittstelle, Rechte, Passwort, Arbeitsvorrat und die Migration. Eigene Testdaten, erfundene Werte.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';
process.env.PORTAL_SCHLUESSEL = 'nur-fuer-den-test-1234';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { monatKosten, verbrauchStaende, zaehlerKennzahlen } = await import('../../modules/tco/server/zaehler/vertraege.js');
const { preisAnzeige, preisCent, preisText } = await import('../src/versorgung/preis.js');
const { verbrauch } = await import('../src/versorgung/zeitraum.js');
const { addTage, heute } = await import('../../modules/tco/server/format.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, p: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: p, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
}
const call = client();
const ok = (r: { status: number; body: any }) => { assert.ok(r.status < 300, JSON.stringify(r.body)); return r.body; };
const Z = '/api/m/tco/zaehler', V = '/api/m/tco/versorgung';

before(async () => {
  await sql.unsafe('drop schema if exists tco cascade; drop schema if exists core cascade; drop table if exists public.schema_migrations;');
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await call('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
});
after(async () => { await app?.close(); await sql.end(); });

// ---------------------------------------------------------------- reine Funktionen
const s = (datum: string, stand: number, art: 'ABLESUNG' | 'AUSBAU' | 'EINBAU' = 'ABLESUNG') => ({ datum, stand, art });

test('fortlaufende Reihe: Faktor, Zählerwechsel und Überlauf; Stand zu Tagesbeginn = Ende des Vortags', () => {
  const r = verbrauchStaende([s('2025-01-01', 900), s('2025-07-01', 950, 'AUSBAU'), s('2025-07-01', 0, 'EINBAU'), s('2026-01-01', 30)], { faktor: 10, stellen: null });
  assert.deepEqual(r, [{ datum: '2024-12-31', stand: 0 }, { datum: '2025-06-30', stand: 500 }, { datum: '2025-12-31', stand: 800 }]);
  assert.equal(verbrauch(r, '2025-01-01', '2025-06-30'), 500);
  assert.equal(verbrauch(r, '2025-07-01', '2025-12-31'), 300);
  const u = verbrauchStaende([s('2025-01-01', 9990), s('2025-02-01', 15)], { faktor: 1, stellen: 4 });
  assert.equal(u.at(-1)!.stand, 25);
  assert.deepEqual(verbrauchStaende([], { faktor: 1, stellen: null }), []);
});

test('Arbeitspreis: Strom und Gas in ct/kWh, Wasser in €/m³ – gespeichert immer in Cent', () => {
  assert.equal(preisText(26.08, 'kWh'), '26,08 ct/kWh');
  assert.equal(preisText(245.5, 'm³'), '2,455 €/m³');
  for (const e of ['kWh', 'm³']) assert.equal(preisCent(preisAnzeige(24.5678, e), e), e === 'kWh' ? 24.5678 : 24.57);
  assert.equal(preisCent(2.4567, 'm³'), 245.67);
});

const zaehler = { id: 1, nummer: 'Z1', bezeichnung: 'ZV', medium: 'STROM', einheit: 'kWh', standort: null, zaehlernummer: null, faktor: 1, verbrauchseinheit: null, stellen: null,
  intervall_tage: null, arbeitspreis: 0.5, grundpreis_monat: 5, jahresziel: null, aktiv: true, notiz: null } as const;
const vertrag = (o: object = {}) => ({ id: 1, zaehler_id: 1, kostenart_id: null, status: 'aktiv' as const, anbieter: 'X', tarif: null, beginn: '2026-01-01', ende: null, mindestlaufzeit_monate: 0, frist_wert: 1,
  frist_einheit: 'monate' as const, verlaengerung_monate: 0, preisgarantie_bis: null, bonus: 0, vorkasse: false, preise: [{ gueltig_ab: '2026-01-01', arbeitspreis: 30, grundpreis: 10, abschlag: 50 }], ...o });

test('Monatskosten: Vertrag geht vor, ohne Vertrag die Stammdaten, Wechsel im Monat tagesgenau, Angebote zählen nicht', () => {
  assert.equal(monatKosten(zaehler, [], '2026-06', 100), 55);
  assert.equal(monatKosten(zaehler, [vertrag()], '2026-06', 100), 40);
  assert.equal(monatKosten(zaehler, [vertrag({ status: 'angebot' })], '2026-06', 100), 55);
  // 16.06.: je 15 Tage – halb Stammdaten (27,50 €), halb Vertrag (20 €)
  assert.equal(monatKosten(zaehler, [vertrag({ beginn: '2026-06-16' })], '2026-06', 100), 47.5);
  // Lücke zwischen zwei Verträgen ohne Preis in den Stammdaten: nur die Tage mit Vertrag
  assert.equal(monatKosten({ ...zaehler, arbeitspreis: null, grundpreis_monat: null }, [vertrag({ ende: '2026-06-15' })], '2026-06', 100), 20);
  assert.equal(monatKosten(zaehler, [vertrag()], '2026-06', null), null);
});

test('Kennzahlen: Prognose, Trend und Vertrag zeigen dieselbe Zahl; ohne Vorjahr gibt es trotzdem Monatsbalken', () => {
  const st = [s('2025-01-01', 0), s('2026-01-01', 1200), s('2026-07-01', 1900)];
  const r = zaehlerKennzahlen(zaehler, st, [vertrag()], '2026-07-01');
  assert.ok(r.trend!.prognose! > 1200);
  assert.ok(Math.abs(r.kennzahlen.prognoseJahr! - r.trend!.prognose!) < 0.001);
  assert.ok(Math.abs(r.kennzahlen.kostenPrognoseJahr! - (r.trend!.prognose! * 0.3 + 120)) < 0.02, String(r.kennzahlen.kostenPrognoseJahr));
  // Summe aus Ist und Balken = Prognose
  assert.ok(Math.abs(r.trend!.monate.reduce((n, m) => n + (m.ist ?? 0) + (m.prognose ?? 0), 0) - r.trend!.prognose!) < 0.01);
  // erst im März eingebaut: keine Jahresprognose, aber Balken für die kommenden Monate
  const neu = zaehlerKennzahlen({ ...zaehler, medium: 'WASSER' }, [s('2026-03-01', 0), s('2026-07-01', 122)], [], '2026-07-01').trend!;
  assert.equal(neu.prognose, null);
  assert.ok(neu.monate[8].prognose! > 25 && neu.monate[8].prognose! < 36, String(neu.monate[8].prognose));
  assert.equal(neu.monate[0].prognose, null);
});

// ---------------------------------------------------------------- Schnittstelle
const stamm = (o: object) => ({ bezeichnung: 'ZV-Test', medium: 'STROM', einheit: 'kWh', standort: null, zaehlernummer: null, faktor: 1, verbrauchseinheit: null, stellen: null, intervall_tage: null,
  arbeitspreis: null, grundpreis_monat: null, jahresziel: null, aktiv: true, notiz: null, ...o });
const J = +heute().slice(0, 4);
let strom = 0, wasser = 0, vid = 0;

test('Vertrag anlegen, Preisänderung, Folgevertrag und Auswertung wie in der Vermietung', async () => {
  strom = ok(await call('POST', Z, stamm({ bezeichnung: 'ZV-Test Strom' }))).id;
  wasser = ok(await call('POST', Z, stamm({ bezeichnung: 'ZV-Test Wasser', medium: 'WASSER', einheit: 'm³' }))).id;
  for (const [datum, stand] of [[`${J - 2}-01-01`, 0], [`${J - 1}-01-01`, 3650], [`${J}-01-01`, 7300]] as const) ok(await call('POST', `${Z}/${strom}/staende`, { datum, stand, art: 'ABLESUNG', notiz: null, bestaetigt: true }));
  const b = { zaehler_id: strom, anbieter: 'Musterstrom', tarif: 'Verein', beginn: `${J - 1}-01-01`, mindestlaufzeit_monate: 24, zugang_url: 'portal.example', zugang_benutzer: 'kasse', zugang_passwort: 'streng-geheim',
    verbrauch_plan: 3600, preis: { arbeitspreis: 30, grundpreis: 10, abschlag: 100 } };
  assert.equal((await call('POST', V, { ...b, zaehler_id: 99999 })).status, 404);
  assert.equal((await call('POST', V, { ...b, ende: `${J - 2}-12-31` })).status, 400);
  vid = ok(await call('POST', V, b)).id;
  assert.equal((await call('POST', V, b)).status, 400, 'zweiter liefernder Vertrag im selben Zeitraum');

  const d = ok(await call('GET', `${V}?jahr=${J - 1}`));
  const v = d.vertraege.find((x: any) => x.id === vid);
  assert.equal(v.kosten.verbrauch, 3650);
  assert.equal(v.kosten.summe, 1215); // 3650 × 0,30 + 12 × 10
  assert.equal(v.zugang_url, 'https://portal.example');
  assert.ok(!JSON.stringify(d).includes('streng-geheim'), 'Passwort nie in der Liste');
  assert.equal(ok(await call('GET', `${V}/${vid}/zugang`)).passwort, 'streng-geheim');
  const [roh] = await sql`select zugang_passwort from tco.versorgung where id = ${vid}`;
  assert.notEqual(roh.zugang_passwort, 'streng-geheim');
  const belege = await sql`select * from core.change_item`;
  assert.ok(belege.length > 0);
  assert.ok(!JSON.stringify(belege).includes('streng-geheim'));

  // Wasser: Preis je m³, Angebot nur im Vergleich
  ok(await call('POST', V, { zaehler_id: wasser, status: 'angebot', anbieter: 'Wasserwerk', beginn: `${J}-01-01`, preis: { arbeitspreis: 245, grundpreis: 8 } }));
  const w = ok(await call('GET', `${V}?zaehler=${wasser}`));
  assert.deepEqual([w.zaehler.length, w.zaehler[0].preiseinheit, w.vertraege[0].kosten], [1, 'm³', null]);

  // Preiserhöhung in der Zukunft: Sonderkündigung, im Arbeitsvorrat
  ok(await call('POST', `${V}/${vid}/preise`, { gueltig_ab: addTage(heute(), 30), arbeitspreis: 33, grundpreis: 10, abschlag: 110 }));
  const av = ok(await call('GET', '/api/arbeitsvorrat')).gruppen.find((g: any) => g.modul === 'tco').aufgaben;
  const a = av.find((x: any) => x.key === `ZAEHLER_VERTRAG:${vid}`);
  assert.match(a.text, /Preiserhöhung .*30,00 → 33,00 ct\/kWh/);
  assert.equal(a.pfad, '/tco/zaehler?tab=vertraege');

  // Folgevertrag beendet den laufenden zum Vortag
  const ab = addTage(heute(), 60);
  const f = ok(await call('POST', V, { zaehler_id: strom, anbieter: 'Neustrom', beginn: ab, vorgaengerBeenden: true, preis: { arbeitspreis: 25, grundpreis: 9 } }));
  assert.match(f.vorgaenger, /^Musterstrom endet zum /);
  const alt = ok(await call('GET', V)).vertraege.find((x: any) => x.id === vid);
  assert.deepEqual([alt.ende, alt.status], [addTage(ab, -1), 'gekuendigt']);
});

test('Auswertung und Kosten-Prognose rechnen mit dem Vertrag; Stammdaten nur ohne Vertrag', async () => {
  const r = ok(await call('GET', `${Z}/auswertung?ids=${strom}&von=${J - 2}&bis=${J - 1}&raster=jahr`)).reihen[0];
  assert.equal(r.kosten[0], null, 'vor dem Vertrag kein Preis hinterlegt');
  assert.ok(Math.abs(r.kosten[1] - 1215) < 0.1, String(r.kosten[1]));
  const d = ok(await call('GET', `${Z}/${strom}`));
  assert.ok(d.kennzahlen.kostenPrognoseJahr > 900);
  assert.ok(Math.abs(d.kennzahlen.prognoseJahr - d.trend.prognose) < 0.001);
  // Zähler mit Vertrag oder Angebot lässt sich nicht löschen
  assert.match((await call('DELETE', `${Z}/${wasser}`, { reason: 'x' })).body.message, /Versorgungsverträge oder Angebote/);
});

test('Rechte: ansehen ohne Pflege und ohne Passwort; Migration gibt sie mit den Zählerrechten', async () => {
  await sql`insert into core.roles (id, name, description) values ('ZV_LESER', 'ZV Leser', ''), ('ZV_ADMIN', 'ZV Admin', '')`;
  await sql`insert into core.role_permissions (role_id, permission) values ('ZV_LESER', 'tco.zaehler:display'), ('ZV_ADMIN', 'tco.zaehler:admin')`;
  const datei = readFileSync(path.resolve(import.meta.dirname, '../../modules/tco/server/migrations/295_zaehler_vertraege.sql'), 'utf8');
  await sql.unsafe(datei.slice(datei.indexOf('insert into core.role_permissions')));
  const rechte = async (r: string) => (await sql`select permission from core.role_permissions where role_id = ${r} order by 1`).map((x) => x.permission);
  assert.deepEqual(await rechte('ZV_LESER'), ['tco.versorgung:display', 'tco.zaehler:display']);
  assert.deepEqual(await rechte('ZV_ADMIN'), ['tco.versorgung:edit', 'tco.zaehler:admin']);
  ok(await call('POST', '/api/admin/users', { username: 'zv-leser', displayName: 'ZV', password: 'geheim-geheim-1', roles: ['ZV_LESER'] }));
  await sql`update core.users set must_change_password = false where username = 'zv-leser'`;
  const c = client();
  ok(await c('POST', '/api/auth/login', { username: 'zv-leser', password: 'geheim-geheim-1' }));
  ok(await c('GET', V));
  for (const [m, p] of [['GET', `${V}/${vid}/zugang`], ['POST', V], ['DELETE', `${V}/${vid}`], ['POST', `${V}/${vid}/links`]]) assert.equal((await c(m, p, m === 'GET' ? undefined : {})).status, 403, `${m} ${p}`);
  await sql`delete from core.role_permissions where role_id = 'ZV_LESER' and permission = 'tco.versorgung:display'`;
});

test('Anlagen: Link verknüpfen und entfernen; Vertrag löschen nur mit Begründung', async () => {
  ok(await call('POST', `${V}/${vid}/links`, { url: 'https://example.org/vertrag.pdf', bezeichnung: 'Vertrag' }));
  const a = ok(await call('GET', V)).vertraege.find((x: any) => x.id === vid).anlagen[0];
  assert.deepEqual([a.dateiname, a.url], ['Vertrag', 'https://example.org/vertrag.pdf']);
  ok(await call('DELETE', `${V}/anlagen/${a.id}`));
  assert.equal((await call('DELETE', `${V}/${vid}`, {})).status, 400);
  ok(await call('DELETE', `${V}/${vid}`, { reason: 'Test' }));
  assert.equal((await call('DELETE', `${V}/${vid}`, { reason: 'Test' })).status, 404);
  const [h] = await sql`select reason from core.change_header where object_type = 'ZAEHLERVERTRAG' and object_key = ${String(vid)} and change_ind = 'D'`;
  assert.equal(h.reason, 'Test');
});
