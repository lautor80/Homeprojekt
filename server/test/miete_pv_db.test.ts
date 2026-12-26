/**
 * Balkonkraftwerk (20.12.2026): Import der Anker-Tageswerte je Haus über die API – Vorschau, Übernahme ohne Überschreiben,
 * ZIP, Ersparnis mit dem Arbeitspreis des Stromvertrags (Einspeisezähler zählt nicht), Kachel-Kennzahl, Häuser getrennt.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'miete';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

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

/** ZIP mit einer Datei (deflate) */
function zip(name: string, text: string): Buffer {
  const n = Buffer.from(name), roh = Buffer.from(text), pack = deflateRawSync(roh);
  const l = Buffer.alloc(30);
  l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(8, 8); l.writeUInt32LE(pack.length, 18); l.writeUInt32LE(roh.length, 22); l.writeUInt16LE(n.length, 26);
  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(pack.length, 20); c.writeUInt32LE(roh.length, 24); c.writeUInt16LE(n.length, 28);
  const z = Buffer.concat([c, n]);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 8); e.writeUInt16LE(1, 10); e.writeUInt32LE(z.length, 12); e.writeUInt32LE(30 + n.length + pack.length, 16);
  return Buffer.concat([l, n, pack, z, e]);
}

const KOPF = 'Datum,Eigenverbrauch (kWh),Netzimport (kWh),Genutzte Solarenergie (kWh),Gesamte Solarstromerzeugung (kWh),Solarstrom\u2011Einspeisung (kWh),'
  + 'Solarbank 2 E1600 Pro – Gesamterzeugung (kWh),Solarbank 2 E1600 Pro – PV1\u2011Erzeugung (kWh),CO₂\u2011Reduktion (kgCO₂/kWh)\n';
const csv = (zeilen: [string, number, number][]) => KOPF + zeilen.map(([d, erz, gen]) => `${d},${gen + 1},1,${gen},${erz},0,${erz},${erz},${(erz * 0.363).toFixed(2)}`).join('\n');
const datei = (name: string, inhalt: string | Buffer) => ({ name, data: `data:text/csv;base64,${Buffer.from(inhalt).toString('base64')}` });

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

test('Balkonkraftwerk: Import je Haus, nichts überschreiben, Ersparnis aus dem Stromvertrag, Kachel', async () => {
  const admin = client();
  assert.equal((await admin('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' })).status, 200);
  const M = '/api/m/miete';
  const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };

  ok(await admin('GET', `${M}/haeuser`));
  const sls = ok(await admin('POST', `${M}/haeuser`, { bezeichnung: 'Saarlouis', nutzung: 'eigen', pv: true })).id;
  // Kachel ohne Daten
  assert.equal(ok(await admin('GET', `${M}/pv/kpi`)).wert, null);

  const a = csv([['30/12/2024', 1, 1], ['31/12/2024', 2, 1.5], ['01/01/2025', 3, 2], ['02/01/2025', 4, 3]]);
  const b = csv([['02/01/2025', 4, 3], ['05/01/2025', 5, 4]]);
  const v = ok(await admin('POST', `${M}/pv/import/vorschau`, { dateien: [datei('LUX.csv', a), datei('Home.zip', zip('Home_Energiedetails.csv', b))] }, sls));
  assert.equal(v.geraet, 'Solarbank 2 E1600 Pro');
  assert.deepEqual([v.tage, v.neu, v.vorhanden, v.doppelt, v.von, v.bis, v.erzeugung], [5, 5, 0, 1, '2024-12-30', '2025-01-05', 15]);
  assert.deepEqual(v.luecken, [{ von: '2025-01-03', bis: '2025-01-04' }]);

  const r = ok(await admin('POST', `${M}/pv/import`, { dateien: [datei('LUX.csv', a), datei('Home.zip', zip('Home_Energiedetails.csv', b))] }, sls));
  assert.deepEqual([r.neu, r.vorhanden], [5, 0]);
  // „In Betrieb seit“ kommt vom ersten Tageswert
  const haus = async () => ok(await admin('GET', `${M}/objekt`, undefined, sls));
  assert.equal((await haus()).pv_seit, '2024-12-30');
  // erneut mit geändertem Wert: vorhandener Tag bleibt
  const c = csv([['05/01/2025', 9, 9], ['06/01/2025', 6, 5]]);
  const v2 = ok(await admin('POST', `${M}/pv/import/vorschau`, { dateien: [datei('neu.csv', c)] }, sls));
  assert.deepEqual([v2.neu, v2.vorhanden, v2.abweichendBestand], [1, 1, ['2025-01-05']]);
  assert.deepEqual(ok(await admin('POST', `${M}/pv/import`, { dateien: [datei('neu.csv', c)] }, sls)), { neu: 1, vorhanden: 1, von: '2025-01-05', bis: '2025-01-06' });

  let d = ok(await admin('GET', `${M}/pv`, undefined, sls));
  assert.equal(d.tage.length, 6);
  assert.equal(d.tage.find((t: any) => t.datum === '2025-01-05').erzeugung, 5);
  assert.equal(d.tage[0].pv1, 1);
  assert.equal(d.strompreis, false);
  assert.equal(d.tage[0].ersparnis, null);
  // anderes Haus sieht nichts
  assert.equal(ok(await admin('GET', `${M}/pv`)).tage.length, 0);

  // Stromvertrag ab 01.01.2025 mit 30 ct; Einspeisezähler mit eigenem Vertrag zählt nicht
  const strom = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Strom SLS', art: 'strom' }, sls)).id;
  const einsp = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Strom – Einspeisung SLS', art: 'strom' }, sls)).id;
  ok(await admin('POST', `${M}/versorgung`, { zaehler_id: strom, anbieter: 'Stadtwerke', beginn: '2025-01-01', preis: { arbeitspreis: 30, grundpreis: 10, abschlag: 50 } }, sls));
  ok(await admin('POST', `${M}/versorgung`, { zaehler_id: einsp, anbieter: 'Netz', beginn: '2024-01-01', preis: { arbeitspreis: 8, grundpreis: 0 } }, sls));
  d = ok(await admin('GET', `${M}/pv`, undefined, sls));
  assert.equal(d.strompreis, true);
  assert.equal(d.tage.find((t: any) => t.datum === '2025-01-02').ersparnis, 0.9); // 3 kWh × 30 ct
  assert.equal(d.tage[0].ct, 30); // vor Vertragsbeginn: erster bekannter Preis, geschätzt
  assert.equal(d.preisGeschaetzt, 2);

  // Kachel: Haus mit Daten, auch ohne gewähltes Haus; 2025 bis 06.01. gegen 2024 (keine gemeinsamen Tage → kein Vergleich)
  const k = ok(await admin('GET', `${M}/pv/kpi`));
  assert.deepEqual([k.wert, k.vorjahr, k.vergleich, k.letzter], [3 + 4 + 5 + 6, null, 0, '2025-01-06']);

  // Schalter aus: nichts mehr zu sehen, kein Import – die Tageswerte bleiben gespeichert
  const stamm = { bezeichnung: 'Saarlouis', nutzung: 'eigen' };
  // Verbrauchsdiagramm des Stromzählers zeigt den Solaranteil nur mit eingeschaltetem Balkonkraftwerk
  await sql`insert into miete.ablesungen (zaehler_id, datum, stand) values (${strom}, '2024-12-31', 1000), (${strom}, '2025-12-31', 3000)`;
  const mitPv = async () => { const t = ok(await admin('GET', `${M}/zaehler/trends?jahr=2025`, undefined, sls)).zaehler.find((x: any) => x.id === strom).trend; assert.ok(t); return !!t.pv; };
  assert.equal(await mitPv(), true);
  ok(await admin('PUT', `${M}/objekt`, { ...stamm, pv: false }, sls));
  assert.equal(await mitPv(), false);
  assert.equal(ok(await admin('GET', `${M}/haeuser`)).find((h: any) => h.id === sls).pv, false);
  assert.equal(ok(await admin('GET', `${M}/pv`, undefined, sls)).tage.length, 0);
  assert.equal(ok(await admin('GET', `${M}/pv/kpi`)).wert, null);
  const aus = await admin('POST', `${M}/pv/import`, { dateien: [datei('neu.csv', c)] }, sls);
  assert.equal(aus.status, 400);
  assert.match(JSON.stringify(aus.body), /kein Balkonkraftwerk eingeschaltet/);
  // wieder an: alles da; Sichern ohne die Felder ändert sie nicht
  ok(await admin('PUT', `${M}/objekt`, { ...stamm, pv: true }, sls));
  ok(await admin('PUT', `${M}/objekt`, stamm, sls));
  assert.deepEqual([(await haus()).pv, (await haus()).pv_seit], [true, '2024-12-30']);
  assert.equal(ok(await admin('GET', `${M}/pv`, undefined, sls)).tage.length, 6);
  // abgebaut vor Inbetriebnahme: abgelehnt
  assert.equal((await admin('PUT', `${M}/objekt`, { ...stamm, pv_bis: '2024-12-01' }, sls)).status, 400);
  // abgebaut am 05.01.2025: spätere Tage zählen nicht, werden nicht übernommen, und die Prognose endet mit dem Ertrag bis dahin
  ok(await admin('PUT', `${M}/objekt`, { ...stamm, pv_bis: '2025-01-05' }, sls));
  const ab = ok(await admin('GET', `${M}/pv`, undefined, sls));
  assert.equal(ab.tage.at(-1).datum, '2025-01-05');
  assert.equal(ab.trends.find((t: any) => t.jahr === 2025).prognose, 3 + 4 + 5);
  assert.deepEqual([ok(await admin('GET', `${M}/pv/kpi`)).wert, ok(await admin('GET', `${M}/pv/kpi`)).letzter], [12, '2025-01-05']);
  const spaet = csv([['04/01/2025', 1, 1], ['06/01/2025', 6, 5], ['07/01/2025', 6, 5]]);
  const v3 = ok(await admin('POST', `${M}/pv/import/vorschau`, { dateien: [datei('neu.csv', spaet)] }, sls));
  assert.deepEqual([v3.tage, v3.bis], [1, '2025-01-04']);
  assert.match(v3.fehler.join(), /2 Tage nach dem Abbau/);
  ok(await admin('PUT', `${M}/objekt`, { ...stamm, pv_bis: '' }, sls));
  assert.equal((await haus()).pv_bis, null);
});
