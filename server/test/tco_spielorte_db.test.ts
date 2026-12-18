/**
 * Vereinskalender → Spielorte mit Datenbank: Pflege (Doppelte, eigene Anlage), nuLiga-Abgleich setzt Spielort und Prüfstatus,
 * Klärungsliste, Zuordnen eines ungeklärten Textes (wird Alias, künftig erkannt), Abweichung bestätigen, Spielort am Termin.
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
const { medenspieleAbgleichen } = await import('../../modules/tco/server/kalender/nuliga-abgleich.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function admin(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: String(res.headers['content-type'] ?? '').includes('json') ? JSON.parse(res.body) : res.body };
}
const K = '/api/m/tco/kalender';

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  // Migration 229 legt die Anlagen aller STB-Vereine an (u. a. „Anlage TC Gersheim“, Spalte verein = nuLiga-Schreibweise);
  // die Tests unten bauen ihre Spielorte selbst auf und starten deshalb nur mit der eigenen Anlage
  const [vereine] = await sql`select count(*)::int as n from tco.spielorte
                               where art = 'ANLAGE' and not eigen and verein is not null and name = 'Anlage ' || verein`;
  assert.ok(vereine.n >= 140, `Migration legt die Vereinsanlagen an (${vereine.n})`);
  await sql`delete from tco.spielorte where not eigen`;
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
});
after(async () => { await app?.close(); await sql.end(); });

const jahr = new Date().getUTCFullYear() + 1;
const M = { id: '1', saison: `Winter ${jahr - 1}/${jahr}`, name: 'Herren 40 1', altersklasse: 'Herren 40', groesse: 4 as const };
const spiel = (nr: string, datum: string, ort: string, heim: string, gast: string) => ({
  m: M, b: { datum, uhrzeit: '17:00', nr, ort, platz: '1+2', liga: 'H40 VL', heim, gast, bemerkung: '', entfaellt: false },
});

let halle = 0;
test('Pflege: eigene Anlage vorhanden, Halle anlegen, Doppelte abgelehnt', async () => {
  let r = await admin('GET', `${K}/spielorte`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.spielorte.some((o: { eigen: boolean }) => o.eigen), 'Migration legt die eigene Anlage an');
  r = await admin('POST', `${K}/spielorte`, { name: 'Halle Ommersheim', art: 'HALLE', lat: 49.2101, lng: 7.1702, aliase: ['Tennishalle Ommersheim'], geprueft: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  halle = r.body.id;
  assert.equal((await admin('POST', `${K}/spielorte`, { name: 'Andere Halle', art: 'HALLE', aliase: ['tennishalle  ommersheim'] })).status, 400);
  assert.equal((await admin('POST', `${K}/spielorte`, { name: 'Zweite Anlage', art: 'ANLAGE', eigen: true })).status, 400);
  assert.equal((await admin('POST', `${K}/spielorte`, { name: 'Nur Breite', art: 'HALLE', lat: 49.1 })).status, 400);
  const [o] = await sql`select geprueft_von, lat::float8 as lat from tco.spielorte where id = ${halle}`;
  assert.equal(o.geprueft_von, 'Admin');
  assert.equal(o.lat, 49.2101);
});

test('nuLiga-Abgleich: Spielort, Klärungsliste, Zuordnen und Bestätigen', async () => {
  const stand = {
    mannschaften: [M], vollstaendig: false, fehler: [],
    spiele: [
      spiel('1', `${jahr}-01-16`, 'Tennishalle Ommersheim', 'TC Oberthal 1', 'SG Bübingen 1'),
      spiel('2', `${jahr}-02-13`, 'Halle Homburg', 'TV Bexbach 1', 'TC Oberthal 1'),
      spiel('3', `${jahr}-02-20`, 'Halle Homburg', 'TC Oberthal 1', 'TC Bliesmengen 2'),
      spiel('4', `${jahr}-06-12`, 'TC Gersheim', 'TC Oberthal 1', 'TC Gersheim 1'),
    ],
  };
  const heute = `${jahr - 1}-12-01`;
  const r = await sql.begin((tx) => medenspieleAbgleichen(tx as never, stand, heute, 'test'));
  assert.equal(r.neu, 4);
  assert.ok(r.warnungen.some((w) => /Spielort ungeklärt: „Halle Homburg“ \(2 Termine/.test(w)), r.warnungen.join('\n'));
  assert.ok(r.warnungen.some((w) => /Spielort ungeklärt: „TC Gersheim“ \(1 Termin;/.test(w)), r.warnungen.join('\n'));
  const ev = async (nr: string) => (await sql`select id, ort, beschreibung, spielort_id, spielort_status from tco.kal_events where nuliga_id = ${`H40 VL#${nr}`}`)[0];
  const e1 = await ev('1');
  assert.deepEqual([e1.spielort_id, e1.spielort_status, e1.ort], [halle, 'OK', 'Halle Ommersheim | Plätze 1+2']);
  assert.match(e1.beschreibung, /Anfahrt: https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=49\.210100%2C7\.170200/);
  assert.equal((await ev('2')).spielort_status, 'UNGEKLAERT');

  // Klärungsliste: „Halle Homburg“ einmal mit zwei Terminen, die Abweichung einzeln
  let o = await admin('GET', `${K}/spielorte`);
  const offen = o.body.offen as { text: string; status: string; termine: { id: number }[] }[];
  assert.deepEqual(offen.map((x) => [x.status, x.text, x.termine.length]), [['UNGEKLAERT', 'Halle Homburg', 2], ['UNGEKLAERT', 'TC Gersheim', 1]]);

  // Zuordnen: neue Halle anlegen, Text zuordnen → Alias, Termine geklärt, Ort nachgezogen
  const neu = await admin('POST', `${K}/spielorte`, { name: 'Tennishalle Homburg', art: 'HALLE', lat: 49.32, lng: 7.33 });
  const z = await admin('POST', `${K}/spielorte/${neu.body.id}/zuordnen`, { text: 'Halle Homburg' });
  assert.equal(z.status, 200, JSON.stringify(z.body));
  assert.equal(z.body.termine, 2);
  const e2 = await ev('2');
  assert.deepEqual([e2.spielort_id, e2.spielort_status, e2.ort], [neu.body.id, 'OK', 'Tennishalle Homburg | Plätze 1+2']);
  assert.equal((await admin('POST', `${K}/spielorte/${halle}/zuordnen`, { text: 'Halle Homburg' })).status, 400, 'Text gehört schon zur anderen Halle');

  // Abweichung bestätigen: bleibt beim nächsten Lauf bestätigt; Gersheim-Anlage gibt es noch nicht → erst anlegen
  const gersheim = await admin('POST', `${K}/spielorte`, { name: 'Anlage TC Gersheim', art: 'ANLAGE', verein: 'TC Gersheim' });
  const r1 = await sql.begin((tx) => medenspieleAbgleichen(tx as never, stand, heute, 'test'));
  assert.ok(r1.warnungen.some((w) => /Heimspiel laut Spielplan nicht beim TCO/.test(w)), r1.warnungen.join('\n'));
  const e4 = await ev('4');
  assert.deepEqual([e4.spielort_id, e4.spielort_status], [gersheim.body.id, 'ABWEICHUNG']);
  assert.equal((await admin('POST', `${K}/${e4.id}/spielort-bestaetigen`)).status, 200);
  const r2 = await sql.begin((tx) => medenspieleAbgleichen(tx as never, stand, heute, 'test'));
  assert.equal((await ev('4')).spielort_status, 'OK');
  assert.ok(!r2.warnungen.some((w) => /Spielort/.test(w)), r2.warnungen.join('\n'));
  o = await admin('GET', `${K}/spielorte`);
  assert.equal(o.body.offen.length, 0);

  // Termin liefert den Spielort mit Koordinaten (Anzeige und Route im Kalender)
  const d = await admin('GET', `${K}/${e1.id}`);
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.deepEqual([d.body.event.spielort.name, d.body.event.spielort.lat, d.body.event.spielort_status], ['Halle Ommersheim', 49.2101, 'OK']);

  // zugeordneter Spielort kann nicht gelöscht werden
  assert.equal((await admin('DELETE', `${K}/spielorte/${halle}`)).status, 400);
});

test('Veranstaltung von Hand mit Spielort', async () => {
  const beginn = new Date(Date.now() + 5 * 86_400_000).toISOString();
  const r = await admin('POST', K, { titel: 'Ausflug', beginn, ort: 'Halle Ommersheim', spielort_id: halle });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [e] = await sql`select spielort_id, spielort_status from tco.kal_events where titel = 'Ausflug'`;
  assert.deepEqual([e.spielort_id, e.spielort_status], [halle, 'OK']);
  assert.equal((await admin('POST', K, { titel: 'Falsch', beginn, spielort_id: 999999 })).status, 400);
});
