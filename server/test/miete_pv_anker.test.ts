/**
 * Balkonkraftwerk – Abruf aus der Anker-Cloud (20.12.2026): Anmeldung (verschlüsseltes Passwort, Token-Köpfe), Tageswerte aus den
 * Antworten, Abschnitte; mit Datenbank: Speichern mit quelle 'anker', CSV-Tage bleiben, CSV-Import ersetzt abgerufene Tage,
 * Token wird wiederverwendet und bei Ablehnung erneuert, Fehler wird vermerkt. Die Anker-Cloud ist nachgestellt.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { abschnitte, ankerLogin, ankerTage, type Holen } from '../../modules/miete/server/anker.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'miete';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { ankerAbrufen } = await import('../../modules/miete/server/pv-anker.js');

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
function client() {
  let cookie = '';
  return async (method: string, url: string, payload?: unknown, haus?: number) => {
    const headers: Record<string, string> = { cookie, 'x-portal-request': '1' };
    if (haus) headers['x-miete-haus'] = String(haus);
    const res = await app.inject({ method: method as 'GET', url, payload: payload as object, headers });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    let body: any = null;
    try { body = res.body ? JSON.parse(res.body) : null; } catch { body = res.body; }
    return { status: res.statusCode, body };
  };
}

/** nachgestellte Anker-Cloud: zählt Anfragen, lehnt auf Wunsch das Token einmal ab */
function cloud(o: { tokenAblehnen?: number; passwort?: string } = {}) {
  const anfragen: { pfad: string; body: any; headers: Record<string, string> }[] = [];
  let logins = 0, ablehnen = o.tokenAblehnen ?? 0;
  const tage = (von: string, bis: string, f: (d: string) => number) => {
    const out = [];
    for (let t = Date.parse(von); t <= Date.parse(bis); t += 86_400_000) { const d = new Date(t).toISOString().slice(0, 10); out.push({ time: d, value: String(f(d)) }); }
    return out;
  };
  const holen: Holen = async (u, init) => {
    const pfad = new URL(u).pathname, body = JSON.parse(init.body);
    anfragen.push({ pfad, body, headers: init.headers });
    const antwort = (j: unknown) => ({ status: 200, json: async () => j });
    if (pfad === '/passport/login') {
      logins++;
      return antwort(body.email === 'zweit@example.org' ? { code: 0, data: { auth_token: `tok${logins}`, user_id: 'u1', token_expires_at: Math.floor(Date.now() / 1000) + 86_400 * 30 } } : { code: 26006, msg: 'wrong password' });
    }
    if (init.headers['X-Auth-Token'] !== `tok${logins}` || init.headers.gtoken !== createHash('md5').update('u1').digest('hex')) return antwort({ code: 401, msg: 'token' });
    if (ablehnen > 0) { ablehnen--; return antwort({ code: 401, msg: 'expired' }); }
    if (pfad.endsWith('/get_site_list')) return antwort({ code: 0, data: { site_list: [{ site_id: 's1', site_name: 'Home' }] } });
    if (pfad.endsWith('/energy_analysis')) {
      const tag = (d: string) => +d.slice(8, 10);
      const { start_time: v, end_time: b, device_type: art } = body;
      if (art === 'solar_production') return antwort({ code: 0, data: { power: tage(v, b, (d) => tag(d)), solar_total: '1' } });
      if (art === 'home_usage') return antwort({ code: 0, data: { power: tage(v, b, (d) => tag(d) + 2) } });
      if (art === 'grid') return antwort({ code: 0, data: { power: tage(v, b, () => 0.5), charge_trend: tage(v, b, () => 3) } });
      return antwort({ code: 10000, msg: 'not supported' }); // solarbank: fehlt bei dieser Anlage
    }
    return antwort({ code: 404 });
  };
  return { holen, anfragen, logins: () => logins };
}

test('Tageswerte aus den Antworten, Abschnitte, Anmeldung', async () => {
  const t = ankerTage({
    solar_production: { power: [{ time: '2026-04-01', value: '5.04' }, { time: '2026-04-02 00:00:00', value: 6 }, { time: 'x', value: '1' }] },
    home_usage: { power: [{ time: '2026-04-01', value: '7' }] },
    grid: { power: [{ time: '2026-04-01', value: '0.2' }, { time: '2026-04-02', value: '1' }], charge_trend: [{ time: '2026-04-01', value: '3' }] },
    solarbank: null,
  });
  assert.deepEqual(t, [
    { datum: '2026-04-01', erzeugung: 5.04, co2: 1.83, einspeisung: 0.2, netzimport: 3, eigenverbrauch: 7, genutzt: 4 },
    { datum: '2026-04-02', erzeugung: 6, co2: 2.178, einspeisung: 1, genutzt: 5 },
  ]);
  assert.deepEqual(abschnitte('2026-04-01', '2026-04-16'), [{ von: '2026-04-01', bis: '2026-04-07' }, { von: '2026-04-08', bis: '2026-04-14' }, { von: '2026-04-15', bis: '2026-04-16' }]);
  const c = cloud();
  const tok = await ankerLogin({ email: 'zweit@example.org', passwort: 'geheim', server: 'eu', land: 'de' }, c.holen);
  assert.equal(tok.token, 'tok1');
  const a = c.anfragen[0];
  assert.equal(a.pfad, '/passport/login');
  assert.equal(a.headers.Country, 'DE');
  assert.notEqual(a.body.password, 'geheim'); // verschlüsselt, nie im Klartext
  assert.match(a.body.client_secret_info.public_key, /^04[0-9a-f]{128}$/);
  await assert.rejects(ankerLogin({ email: 'falsch@example.org', passwort: 'x', server: 'eu', land: 'DE' }, c.holen), /Anmeldung bei Anker fehlgeschlagen/);
});

const ALLE = ['tco', 'transport', 'beispiel', 'miete', 'core'];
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

test('Abruf speichert Tage bis gestern, CSV bleibt maßgeblich, Token wird wiederverwendet', async () => {
  const admin = client();
  assert.equal((await admin('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' })).status, 200);
  const M = '/api/m/miete';
  const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  const [h] = ok(await admin('GET', `${M}/haeuser`));
  const o = h.id as number;
  // ohne Schalter „Balkonkraftwerk vorhanden“ kein Zugang
  const aus = await admin('PUT', `${M}/pv/anker`, { email: 'zweit@example.org', passwort: 'geheim' });
  assert.equal(aus.status, 400);
  assert.match(JSON.stringify(aus.body), /kein Balkonkraftwerk eingeschaltet/);
  ok(await admin('PUT', `${M}/objekt`, { bezeichnung: h.bezeichnung, pv: true }));

  // ohne Zugang: Fehler; Zugang sichern – Passwort kommt nie zurück
  await assert.rejects(ankerAbrufen(o, { holen: cloud().holen }), /kein Anker-Zugang/);
  assert.equal((await admin('PUT', `${M}/pv/anker`, { email: 'zweit@example.org' })).status >= 400, true);
  ok(await admin('PUT', `${M}/pv/anker`, { email: 'zweit@example.org', passwort: 'geheim', server: 'eu', land: 'de' }));
  // ohne Zuordnung kein Abruf – auch nicht bei nur einer Anlage im Konto
  const c0 = cloud();
  await assert.rejects(ankerAbrufen(o, { holen: c0.holen, von: '2026-04-01', heute: '2026-04-10' }), /keine Anlage zugeordnet/);
  assert.equal(ok(await admin('GET', `${M}/pv`)).tage.length, 0);
  ok(await admin('PUT', `${M}/pv/anker`, { email: 'zweit@example.org', site_id: 's1' }));
  const z = ok(await admin('GET', `${M}/pv/anker`)).zugang;
  assert.deepEqual([z.email, z.land, z.aktiv, 'passwort' in z, 'token' in z], ['zweit@example.org', 'DE', true, false, false]);

  // ein importierter CSV-Tag (03.04.) liegt schon da
  const csv = (zeilen: string) => ({ name: 'a.csv', data: `data:text/csv;base64,${Buffer.from(`Datum,Gesamte Solarstromerzeugung (kWh),Genutzte Solarenergie (kWh)\n${zeilen}`).toString('base64')}` });
  ok(await admin('POST', `${M}/pv/import`, { dateien: [csv('03/04/2026,99,88')] }));

  // Abruf 01.04.–09.04. (heute = 10.04.): zwei Abschnitte, je vier Anfragen, eine Anmeldung
  const c = cloud();
  const r = await ankerAbrufen(o, { holen: c.holen, von: '2026-04-01', heute: '2026-04-10' });
  assert.deepEqual(r, { von: '2026-04-01', bis: '2026-04-09', tage: 9, gespeichert: 8 });
  assert.equal(c.logins(), 1);
  assert.equal(c.anfragen.filter((a) => a.pfad.endsWith('/energy_analysis')).length, 8);
  let d = ok(await admin('GET', `${M}/pv`)).tage;
  assert.equal(d.length, 9);
  const am = (t: string) => d.find((x: any) => x.datum === t);
  assert.deepEqual([am('2026-04-03').erzeugung, am('2026-04-03').quelle], [99, 'csv']); // CSV bleibt
  // 05.04.: Erzeugung 5, Hausverbrauch 7, Netzbezug 3 → selbst genutzt 4, Einspeisung 0,5
  assert.deepEqual([am('2026-04-05').erzeugung, am('2026-04-05').eigenverbrauch, am('2026-04-05').netzimport, am('2026-04-05').genutzt, am('2026-04-05').einspeisung, am('2026-04-05').quelle], [5, 7, 3, 4, 0.5, 'anker']);
  const zz = ok(await admin('GET', `${M}/pv/anker`)).zugang;
  assert.deepEqual([zz.site_id, zz.site_name, zz.letzter_fehler], ['s1', 'Home', null]);
  assert.ok(zz.letzter_abruf);

  // nächster Lauf ohne „von“: ab dem Tag nach dem letzten gespeicherten; gespeichertes Token wird wiederverwendet … hier lehnt
  // die Cloud es ab (neue Cloud kennt tok1 nicht) → neu anmelden und weiter
  const c2 = cloud();
  const r2 = await ankerAbrufen(o, { holen: c2.holen, heute: '2026-04-12' });
  assert.deepEqual(r2, { von: '2026-04-10', bis: '2026-04-11', tage: 2, gespeichert: 2 });
  assert.equal(c2.logins(), 1);
  // schon aktuell: keine Anfrage
  const c3 = cloud();
  assert.equal(await ankerAbrufen(o, { holen: c3.holen, heute: '2026-04-12' }), null);
  assert.equal(c3.anfragen.length, 0);

  // CSV-Import ersetzt abgerufene Tage (Export ist maßgeblich), Vorschau zählt sie als neu
  const v = ok(await admin('POST', `${M}/pv/import/vorschau`, { dateien: [csv('05/04/2026,5.5,4.5\n03/04/2026,1,1')] }));
  assert.deepEqual([v.neu, v.vorhanden], [1, 1]);
  ok(await admin('POST', `${M}/pv/import`, { dateien: [csv('05/04/2026,5.5,4.5\n03/04/2026,1,1')] }));
  d = ok(await admin('GET', `${M}/pv`)).tage;
  assert.deepEqual([am('2026-04-05').erzeugung, am('2026-04-05').quelle, am('2026-04-03').erzeugung], [5.5, 'csv', 99]);
  // ein erneuter Abruf überschreibt den importierten 05.04. nicht
  await ankerAbrufen(o, { holen: cloud().holen, von: '2026-04-05', heute: '2026-04-07' });
  d = ok(await admin('GET', `${M}/pv`)).tage;
  assert.equal(am('2026-04-05').erzeugung, 5.5);

  // falsches Konto: Fehler wird vermerkt und erscheint in der App
  ok(await admin('PUT', `${M}/pv/anker`, { email: 'falsch@example.org', passwort: 'x', site_id: 's1' }));
  await assert.rejects(ankerAbrufen(o, { holen: cloud().holen, heute: '2026-04-20' }), /Anmeldung bei Anker fehlgeschlagen/);
  assert.match(ok(await admin('GET', `${M}/pv/anker`)).zugang.letzter_fehler, /Anmeldung/);
  ok(await admin('DELETE', `${M}/pv/anker`, { reason: 'Test' }));
  assert.equal(ok(await admin('GET', `${M}/pv/anker`)).zugang, null);
});

test('Anlage gehört zu genau einem Haus; Umzug nimmt Zugang und abgerufene Tage mit, CSV-Tage bleiben', async () => {
  const admin = client();
  assert.equal((await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' })).status, 200);
  const M = '/api/m/miete';
  const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  const [{ id: a }] = await sql`insert into miete.objekt (bezeichnung, pv) values ('Oberthal', true) returning id`;
  const [{ id: b }] = await sql`insert into miete.objekt (bezeichnung, pv) values ('Saarlouis', true) returning id`;
  const [{ id: c }] = await sql`insert into miete.objekt (bezeichnung, pv) values ('Drittes', true) returning id`;
  const zugang = { email: 'zweit@example.org', passwort: 'geheim', site_id: 's1', site_name: 'Home' };
  ok(await admin('PUT', `${M}/pv/anker`, zugang, a));
  const doppelt = await admin('PUT', `${M}/pv/anker`, zugang, b);
  assert.equal(doppelt.status >= 400, true);
  assert.match(JSON.stringify(doppelt.body), /schon dem Haus „Oberthal“ zugeordnet/);

  await ankerAbrufen(a, { holen: cloud().holen, von: '2026-04-01', heute: '2026-04-06' }); // 01.–05.04.
  await sql`insert into miete.pv_tage (objekt_id, datum, erzeugung, quelle) values (${a}, '2026-03-01', 7, 'csv'), (${b}, '2026-04-02', 99, 'csv')`;
  assert.deepEqual(ok(await admin('GET', `${M}/pv/anker`, undefined, a)).abgerufen, { tage: 5, von: '2026-04-01', bis: '2026-04-05' });

  assert.equal((await admin('POST', `${M}/pv/anker/umziehen`, { ziel: a }, a)).status >= 400, true);
  assert.deepEqual(ok(await admin('POST', `${M}/pv/anker/umziehen`, { ziel: b }, a)), { haus: 'Saarlouis', umgezogen: 4, vorhanden: 1 });
  assert.deepEqual(ok(await admin('GET', `${M}/pv`, undefined, a)).tage.map((t: any) => t.datum), ['2026-03-01']);
  const dort = ok(await admin('GET', `${M}/pv`, undefined, b)).tage;
  assert.deepEqual(dort.map((t: any) => [t.datum, t.erzeugung, t.quelle]), [['2026-04-01', 1, 'anker'], ['2026-04-02', 99, 'csv'], ['2026-04-03', 3, 'anker'], ['2026-04-04', 4, 'anker'], ['2026-04-05', 5, 'anker']]);
  assert.equal(ok(await admin('GET', `${M}/pv/anker`, undefined, a)).zugang, null);
  assert.equal(ok(await admin('GET', `${M}/pv/anker`, undefined, b)).zugang.site_id, 's1');
  // der Schalter zieht mit; im alten Haus bleibt er an, weil dort noch ein CSV-Tag liegt
  assert.deepEqual((await sql`select id, pv, pv_seit::text as seit from miete.objekt where id in (${a}, ${b}) order by id`).map((h) => [h.id, h.pv, h.seit]), [[a, true, null], [b, true, '2026-04-01']]);

  // Altbestand: dieselbe Anlage an zwei Häusern – kein Abruf; der Umzug löst es auf, der Zugang des Zielhauses bleibt
  await sql`insert into miete.pv_anker (objekt_id, email, passwort, site_id) values (${a}, 'alt@example.org', 'x', 's1')`;
  await assert.rejects(ankerAbrufen(a, { holen: cloud().holen, heute: '2026-04-10' }), /schon dem Haus „Saarlouis“/);
  ok(await admin('POST', `${M}/pv/anker/umziehen`, { ziel: b }, a));
  assert.equal(ok(await admin('GET', `${M}/pv/anker`, undefined, b)).zugang.email, 'zweit@example.org');
  // Zielhaus mit anderer Anlage: abgelehnt
  await sql`insert into miete.pv_anker (objekt_id, email, passwort, site_id) values (${c}, 'c@example.org', 'x', 's2')`;
  assert.match(JSON.stringify((await admin('POST', `${M}/pv/anker/umziehen`, { ziel: b }, c)).body), /andere Anlage/);
});
