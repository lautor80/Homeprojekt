/**
 * Verleih an Mitglieder (Issue #810): Verfügbarkeit, Teilausleihe, nur Mitglieder, Abholen/Rückgabe per Scan mit Inventar,
 * Gebühr nur bei Preis > 0 und erst nach der Rückgabe, defekt → Schadensmeldung und Sperre, Lauf (verfallen, überfällig).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { abholbar, belegt, frei, gebuehr, reservierFehler } from '../../modules/tco/server/verleih/regeln.js';

const T = (h: number) => new Date(Date.UTC(2027, 0, 10, h));
test('Regeln: Verfügbarkeit, Teilausleihe, Abholfenster, Gebühr', () => {
  const l = [{ menge: 2, von: T(10), bis: T(12), status: 'RESERVIERT' as const }, { menge: 1, von: T(8), bis: T(9), status: 'AUSGELIEHEN' as const }];
  assert.equal(belegt(l, T(12), T(13)), 1, 'Reservierung endet, die überfällige Ausleihe belegt weiter');
  assert.equal(belegt(l, T(11), T(13)), 3);
  assert.equal(belegt(l, T(6), T(8)), 0, 'Ausleihe vor ihrem Beginn nicht');
  assert.equal(frei(4, l, T(11), T(12), 1), 0);
  assert.equal(frei(5, l, T(11), T(12)), 2);
  const g = { anzahl: 3, gesperrt: false, ausleihbar: true };
  assert.match(reservierFehler({ menge: 2, von: T(11), bis: T(12) }, g, 1, T(5)) ?? '', /nur noch 1 Stück/);
  assert.equal(reservierFehler({ menge: 1, von: T(11), bis: T(12) }, g, 1, T(5)), null);
  assert.match(reservierFehler({ menge: 1, von: T(11), bis: T(12) }, { ...g, gesperrt: true }, 3, T(5)) ?? '', /gesperrt/);
  assert.match(reservierFehler({ menge: 1, von: T(1), bis: T(2) }, g, 3, T(5)) ?? '', /Vergangenheit/);
  assert.equal(abholbar({ status: 'RESERVIERT', von: T(10), bis: T(11) }, new Date(T(10).getTime() - 20 * 60_000)), true);
  assert.equal(abholbar({ status: 'RESERVIERT', von: T(10), bis: T(11) }, new Date(T(10).getTime() - 40 * 60_000)), false);
  assert.equal(gebuehr(0, 3), 0);
  assert.equal(gebuehr(null, 1), 0);
  assert.equal(gebuehr(2.5, 3), 7.5);
});

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body };
  };
}
const admin = client();
const V = '/api/m/tco/verleih';
const ANNA = '0000000801', BEN = '0000000802';
const FOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const tag = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${ANNA}, 'Anna', 'Aufschlag', '2020-01-01'), (${BEN}, 'Ben', 'Netz', '2020-01-01')`;
  await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ) values ('410', '2020-01-01', '9999-12-31', 'Ballmaschine', 5, '2'), ('411', '2020-01-01', '9999-12-31', 'Leihschläger', 0, '2')`;
  for (const [u, rollen] of [['anna', ['MITGLIED']], ['ben', ['MITGLIED']], ['gast', ['MITGLIED']]] as const) {
    const r = await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: rollen });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}), (${BEN}) on conflict (adrnr) do nothing`;
  for (const [u, a] of [['anna', ANNA], ['ben', BEN]]) {
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${a} from core.users where username = ${u} on conflict (benutzer_id) do update set adrnr = excluded.adrnr`;
  }
});
after(async () => { await app?.close(); await sql.end(); });

test('reservieren, abholen, zurückgeben, Gebühr, Defekt, Lauf', async () => {
  const [anna, ben, gast] = [await anmelden('anna'), await anmelden('ben'), await anmelden('gast')];
  // Ort und Kategorie für die Schadensmeldung bei „defekt“
  const [ort] = await sql`insert into tco.ih_anlage (kuerzel, bezeichnung, typ) values ('halle', 'Halle', 'HALLE') returning id`;
  const [kat] = await sql`insert into tco.ih_kategorie (bezeichnung) values ('Geräte') returning id`;
  await sql`insert into tco.ih_anlage_kategorie (anlage_id, kategorie_id) values (${ort.id}, ${kat.id})`;
  let r = await admin('POST', '/api/m/tco/inventar', { bezeichnung: 'Ballmaschine', anzahl: 1, anlage_id: ort.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bm = r.body.id, bmNr = r.body.nummer;
  r = await admin('POST', '/api/m/tco/inventar', { bezeichnung: 'Leihschläger', anzahl: 3 });
  const ls = r.body.id, lsNr = r.body.nummer;
  assert.equal((await admin('PUT', `${V}/gegenstand/${bm}`, { ausleihbar: true, minuten: 60 })).status, 400, 'Produkt Pflicht');
  assert.equal((await admin('PUT', `${V}/gegenstand/${bm}`, { ausleihbar: true, prod_key: '410', minuten: 60, ablageort: 'Geräteraum' })).status, 200);
  assert.equal((await admin('PUT', `${V}/gegenstand/${ls}`, { ausleihbar: true, prod_key: '411', minuten: 120 })).status, 200);

  // nur Mitglieder
  assert.equal((await gast('GET', V)).status, 403);
  r = await anna('GET', V);
  assert.deepEqual(r.body.gegenstaende.map((g: any) => [g.bezeichnung, g.preis, g.frei_jetzt]), [['Ballmaschine', 5, 1], ['Leihschläger', 0, 3]]);

  // Doppelreservierung und Teilausleihe
  const morgen = new Date(Date.now() + 86_400_000); morgen.setUTCMinutes(0, 0, 0);
  const plus = (d: Date, min: number) => new Date(d.getTime() + min * 60_000).toISOString();
  assert.equal((await anna('POST', `${V}/reservieren`, { gegenstand_id: bm, von: morgen.toISOString(), bis: plus(morgen, 60) })).status, 200);
  assert.equal((await ben('POST', `${V}/reservieren`, { gegenstand_id: bm, von: plus(morgen, 30), bis: plus(morgen, 90) })).status, 400);
  assert.equal((await ben('POST', `${V}/reservieren`, { gegenstand_id: bm, von: plus(morgen, 60), bis: plus(morgen, 120) })).status, 200, 'direkt danach');
  assert.equal((await anna('POST', `${V}/reservieren`, { gegenstand_id: ls, menge: 2, von: morgen.toISOString(), bis: plus(morgen, 60) })).status, 200);
  r = await ben('POST', `${V}/reservieren`, { gegenstand_id: ls, menge: 2, von: morgen.toISOString(), bis: plus(morgen, 60) });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nur noch 1 Stück/);
  assert.equal((await ben('POST', `${V}/reservieren`, { gegenstand_id: ls, menge: 1, von: morgen.toISOString(), bis: plus(morgen, 60) })).status, 200);

  // Abholen erst ab 30 Minuten vorher
  const res = (await anna('GET', `${V}/scan/${bmNr}`)).body.meine[0];
  assert.equal(res.abholbar, false);
  assert.equal((await anna('POST', `${V}/scan/${bmNr}/abholen`, { rid: res.id })).status, 400);

  // Leihschläger spontan (Preis 0): Ausleihe im Inventar, Rückgabe ohne Rechnung
  r = await ben('POST', `${V}/scan/${lsNr}/abholen`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const lsRid = r.body.id;
  const [inv] = await sql`select a.id, a.zurueck_am from tco.inv_ausleihe a join tco.verleih_reservierung r on r.ausleihe_id = a.id where r.id = ${lsRid}`;
  assert.ok(inv && !inv.zurueck_am);
  assert.equal((await admin('POST', `/api/m/tco/inventar/ausleihe/${inv.id}/rueckgabe`, { datum: new Date().toISOString().slice(0, 10), zustand: 'GUT' })).status, 400, 'nur über den Verleih');
  assert.equal((await anna('POST', `${V}/meine/${lsRid}/zurueck`, { zustand: 'OK' })).status, 404, 'nur die eigene');
  r = await ben('POST', `${V}/meine/${lsRid}/zurueck`, { zustand: 'OK' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.rgnr, null, 'Preis 0: keine Rechnung');
  assert.ok((await sql`select zurueck_am from tco.inv_ausleihe where id = ${inv.id}`)[0].zurueck_am);

  // Ballmaschine jetzt (Preis 5): keine Rechnung vor der Rückgabe, defekt → Meldung, Sperre, Rechnung
  r = await anna('POST', `${V}/reservieren`, { gegenstand_id: bm, von: new Date().toISOString(), bis: plus(new Date(), 45) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bmRid = r.body.id;
  assert.equal((await anna('POST', `${V}/scan/${bmNr}/abholen`, { rid: bmRid })).status, 200);
  assert.equal((await sql`select count(*)::int as n from tco.rgpos`)[0].n, 0, 'erst nach der Rückgabe');
  assert.equal((await anna('POST', `${V}/meine/${bmRid}/zurueck`, { zustand: 'DEFEKT' })).status, 400, 'Beschreibung Pflicht');
  r = await anna('POST', `${V}/meine/${bmRid}/zurueck`, { zustand: 'DEFEKT', beschreibung: 'Wurfarm klemmt' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.meldung && r.body.rgnr);
  const [pos] = await sql`select p.preis::float8 as preis, p.dauer, k.adrnr from tco.rgpos p join tco.rgkopf k on k.rgnr_txt = p.rgnr_txt`;
  assert.deepEqual([pos.preis, pos.dauer, pos.adrnr], [5, '1', ANNA]);
  r = await ben('GET', V);
  assert.deepEqual(r.body.gegenstaende.filter((g: any) => g.id === bm).map((g: any) => [g.gesperrt, g.frei_jetzt]), [[true, 0]]);
  assert.equal((await ben('POST', `${V}/reservieren`, { gegenstand_id: bm, von: plus(morgen, 300), bis: plus(morgen, 360) })).status, 400, 'gesperrt');
  await sql`update tco.ih_meldung set status = 'ERLEDIGT'`;
  assert.equal((await ben('POST', `${V}/reservieren`, { gegenstand_id: bm, von: plus(morgen, 300), bis: plus(morgen, 360) })).status, 200, 'nach Erledigung frei');

  // Lauf: überfällige Ausleihe erinnert einmal; nicht abgeholte Reservierung verfällt
  r = await ben('POST', `${V}/scan/${lsNr}/abholen`, { menge: 1 });
  const spaet = r.body.id;
  await sql`update tco.verleih_reservierung set von = now() - interval '3 hours', bis = now() - interval '1 hour' where id = ${spaet}`;
  await sql`update tco.verleih_reservierung set von = now() - interval '3 hours', bis = now() - interval '2 hours' where id = ${res.id}`;
  const { lauf } = await import('../../modules/tco/server/verleih/logik.js');
  let l = await lauf(sql as never);
  assert.deepEqual([l.verfallen, l.erinnern.map((e) => e.adrnr)], [1, [BEN]]);
  l = await lauf(sql as never);
  assert.deepEqual([l.verfallen, l.erinnern.length], [0, 0], 'höchstens einmal am Tag');
  assert.equal((await admin('GET', `${V}/verwaltung`)).body.reservierungen.find((x: any) => x.id === spaet).ueberfaellig, true);
});
