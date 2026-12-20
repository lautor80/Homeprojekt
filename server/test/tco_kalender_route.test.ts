/**
 * Vereinskalender, Anfahrt: Route vom Clubhaus zum Spielort (OSRM der FOSSGIS, gespeichert, Schätzung als Rückfall),
 * Zeiten „Da sein“/„Losfahren“, Kartenkacheln über das Portal und Push mit Fahrzeit vor der Abfahrt.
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
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function admin(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  const ct = String(res.headers['content-type'] ?? '');
  return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, raw: res.rawPayload, ct };
}
const K = '/api/m/tco/kalender';

// fetch: Routenserver (OSRM), Nominatim und OpenStreetMap werden nachgestellt
const echt = globalThis.fetch;
const aufrufe: string[] = [];
let osrmFehler = false;
before(async () => {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input instanceof Request ? input.url : input);
    if (u.includes('routing.openstreetmap.de') || u.includes('osrm.example')) {
      aufrufe.push(u);
      if (osrmFehler) return new Response('kaputt', { status: 500 });
      assert.match((init?.headers as Record<string, string>)['User-Agent'], /TC-Oberthal/);
      return Response.json({ code: 'Ok', routes: [{ distance: 18_400, duration: 1_310,
        geometry: { type: 'LineString', coordinates: [[7.08, 49.51], [7.06, 49.50], [7.04, 49.48]] } }] });
    }
    if (u.includes('nominatim.openstreetmap.org')) { aufrufe.push(u); return Response.json([{ lat: '49.4651', lon: '7.0123' }]); }
    if (u.includes('tile.openstreetmap.org')) { aufrufe.push(u); return new Response(Buffer.from('PNGDATA'), { status: 200 }); }
    return echt(input as never, init);
  }) as typeof fetch;
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`update tco.spielorte set lat = 49.5103, lng = 7.0896 where eigen`;
});
after(async () => { globalThis.fetch = echt; await app?.close(); await sql.end(); });

test('Anfahrt: Route, Zeiten, Schätzung, Kacheln, Push', async () => {
  const [o] = await sql`insert into tco.spielorte (name, art, strasse, plz, ort, lat, lng, hinweis) values ('Tennishalle Tholey', 'HALLE', 'Im Sportzentrum 3', '66636', 'Tholey', 49.48, 7.04, 'Parkplatz hinter der Halle') returning id`;
  const beginn = new Date(Date.now() + 2 * 86_400_000); beginn.setUTCHours(12, 0, 0, 0);   // 13:00 Uhr (Winter)
  let r = await admin('POST', K, { titel: 'Herren 40 (auswärts): TC X – TC Oberthal', kategorie: 'MANNSCHAFT', beginn: beginn.toISOString(), spielort_id: o.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ev = r.body.id;

  // ohne Einrichtung: freier OSRM-Server, danach aus dem Speicher
  r = await admin('GET', `${K}/${ev}/route`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const s = r.body.route;
  assert.equal(s.start.name, 'Clubhaus');
  assert.equal(s.ziel.hinweis, 'Parkplatz hinter der Halle');
  assert.deepEqual([s.quelle, s.km, s.minuten, s.linie.length], ['OSRM', 18.4, 22, 3]);
  assert.deepEqual([s.beginn, s.da_sein, s.losfahren], ['13:00', '12:30', '12:08']);
  assert.deepEqual(s.linie[0], [49.51, 7.08]);
  assert.match(s.links.ab_clubhaus, /origin=49\.510300,7\.089600&destination=49\.480000,7\.040000/);
  assert.match(aufrufe[0], /^https:\/\/routing\.openstreetmap\.de\/routed-car\/route\/v1\/driving\/7\.0896,49\.5103;7\.04,49\.48\?/);
  await admin('GET', `${K}/${ev}/route`);
  assert.equal(aufrufe.filter((u) => u.includes('/route/v1/')).length, 1, 'einmal berechnet, dann gespeichert');

  // Vorlauf änderbar
  assert.equal((await admin('PUT', `${K}/fahrgemeinschaft/cfg`, { hinweis_stunden: 48, erinnerung_minuten: 60, vorlauf_minuten: 45 })).status, 200);
  r = await admin('GET', `${K}/${ev}/route`);
  assert.deepEqual([r.body.route.da_sein, r.body.route.losfahren], ['12:15', '11:53']);

  // Routenserver gestört und nichts gespeichert: Schätzung statt Fehler; die Schätzung gilt nur einen Tag
  osrmFehler = true;
  await sql`delete from tco.spielort_route`;
  r = await admin('GET', `${K}/${ev}/route`);
  assert.equal(r.body.route.quelle, 'SCHAETZUNG');
  assert.ok(r.body.route.minuten >= 5 && r.body.route.km > 4);
  osrmFehler = false;
  await sql`update tco.spielort_route set berechnet_am = now() - interval '2 days'`;
  r = await admin('GET', `${K}/${ev}/route`);
  assert.equal(r.body.route.quelle, 'OSRM', 'alte Schätzung wird ersetzt');

  // eigener OSRM-Server in der Anbindung
  await sql`insert into core.verbindungen (id, url, auth_art) values ('tco.routen', 'https://osrm.example/', 'keine')`;
  verbindungenCacheLeeren();
  await sql`delete from tco.spielort_route`;
  await admin('GET', `${K}/${ev}/route`);
  assert.match(aufrufe.at(-1)!, /^https:\/\/osrm\.example\/route\/v1\/driving\//);

  // Spielort ohne Koordinaten: Adresse über Nominatim, gespeichert
  const [o2] = await sql`insert into tco.spielorte (name, art, strasse, plz, ort) values ('TC Y', 'ANLAGE', 'Waldweg 1', '66640', 'Namborn') returning id`;
  r = await admin('POST', K, { titel: 'Damen (auswärts): TC Y – TC Oberthal', kategorie: 'MANNSCHAFT', beginn: beginn.toISOString(), spielort_id: o2.id });
  assert.deepEqual([(await admin('GET', `${K}/${r.body.id}/route`)).body.route.ziel.lat], [49.4651]);
  await admin('GET', `${K}/${r.body.id}/route`);
  assert.equal(aufrufe.filter((u) => u.includes('nominatim')).length, 1);

  // Heimspiel (eigener Spielort) hat keine Route
  const [eigen] = await sql`select id from tco.spielorte where eigen`;
  r = await admin('POST', K, { titel: 'Heimspiel', kategorie: 'MANNSCHAFT', beginn: beginn.toISOString(), spielort_id: eigen.id });
  assert.equal((await admin('GET', `${K}/${r.body.id}/route`)).body.route, null);

  // Kacheln: über das Portal, gespeichert, nur gültige
  r = await admin('GET', `${K}/karte/12/2128/1405`);
  assert.equal(r.status, 200);
  assert.match(r.ct, /image\/png/);
  await admin('GET', `${K}/karte/12/2128/1405`);
  assert.equal(aufrufe.filter((u) => u.includes('tile.openstreetmap')).length, 1);
  assert.equal((await admin('GET', `${K}/karte/20/1/1`)).status, 400);
  assert.equal((await admin('GET', `${K}/karte/12/99999/1`)).status, 400);

  // Push vor der Abfahrt: 60 Minuten vorher, mit Ziel und Fahrzeit
  const [cfg] = await sql`select erinnerung_minuten from tco.kal_fahrt_cfg`;
  assert.equal(cfg.erinnerung_minuten, 60);
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values ('0000000701', 'Max', 'Becker', '2020-01-01')`;
  await sql`insert into tco.kal_fahrt (event_id, fahrer_adrnr, plaetze, abfahrt, treffpunkt) values (${ev}, '0000000701', 3, '11:45', 'Clubhaus')`;
  const { fahrtHinweiseLauf } = await import('../../modules/tco/server/kalender/fahrt.js');
  const tag = beginn.toISOString().slice(0, 10);
  const abfahrt = new Date(`${tag}T10:45:00Z`);   // 11:45 Uhr
  assert.deepEqual((await fahrtHinweiseLauf(sql as never, new Date(abfahrt.getTime() - 90 * 60_000))).filter((h) => /Abfahrt/.test(h.titel)), [], '90 Min. vorher noch nicht');
  const h = (await fahrtHinweiseLauf(sql as never, new Date(abfahrt.getTime() - 50 * 60_000))).filter((x) => /Abfahrt/.test(x.titel));
  assert.equal(h.length, 1);
  assert.match(h[0].text, /Ziel: Tennishalle Tholey, 22 Min\. Fahrt\./);
});
