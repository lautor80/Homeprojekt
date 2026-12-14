/**
 * Eine Art Aufgabe (14.12.2026): „+ Aufgabe“ am Tagesordnungspunkt legt die Protokollzeile und die vollwertige Aufgabe am
 * Thema an; ändern, abhaken (beide Richtungen) und löschen laufen mit; „Präsentation“ bleibt reine Protokollzeile.
 *
 * Eigene Testdaten: Mitglieder „VPA-…“, Sitzung im Jahr 2092.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { aufgabeTitel, ersterName } from '../../modules/tco/server/vorstand/schritte-regeln.js';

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
const call = client();
const V = '/api/m/tco/vorstand';
let sid = 0;
let top = 0;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await call('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname) values ('VPA-1', 'Christian', 'Kasper'), ('VPA-2', 'Jan', 'Weißing')`;
  await sql`insert into tco.mitgliedera (adrnr) values ('VPA-1'), ('VPA-2')`;
  const [{ id: g }] = await sql`insert into tco.kal_gruppen (name) values ('Vorstand') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${g}, 'VPA-1'), (${g}, 'VPA-2')`;
  sid = (await call('POST', `${V}/sitzungen`, { titel: 'Sitzung', datum: '2092-02-10' })).body.id;
  top = (await call('POST', `${V}/sitzungen/${sid}/tops`, { titel: 'Flutlicht' })).body.id;
});
after(async () => {
  await app?.close();
  await sql.end();
});

test('Regeln: Titel aus der ersten Zeile, erste Person', () => {
  assert.deepEqual(aufgabeTitel('**Auftrag** an Lichtwerk erteilen'), { titel: 'Auftrag an Lichtwerk erteilen', beschreibung: null });
  assert.deepEqual(aufgabeTitel('- Angebot prüfen\n- Auftrag erteilen'), { titel: 'Angebot prüfen', beschreibung: '- Angebot prüfen\n- Auftrag erteilen' });
  assert.equal(aufgabeTitel('x'.repeat(250)).titel.length, 200);
  assert.equal(ersterName('Jan Weißing, Christian Kasper'), 'Jan Weißing');
  assert.equal(ersterName('Jan Weißing und Christian Kasper'), 'Jan Weißing');
  assert.equal(ersterName('  '), null);
});

const eintraege = async () => (await call('GET', `${V}/sitzungen/${sid}`)).body.tops.find((t: any) => t.id === top).eintraege;
const schritt = async (id: number) => (await sql`select * from tco.vs_schritte where id = ${id}`)[0];

test('„+ Aufgabe“ legt Protokollzeile und Aufgabe am Thema an, Person als Mitglied', async () => {
  const r = await call('POST', `${V}/tops/${top}/eintraege`, { art: 'AUFGABE', text: 'Auftrag an Lichtwerk erteilen', verantwortlich: 'kasper', faellig: '2092-03-01' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.schritt_id, 'Aufgabe angelegt');
  const s = await schritt(r.body.schritt_id);
  assert.equal(s.titel, 'Auftrag an Lichtwerk erteilen');
  assert.equal(s.adrnr, 'VPA-1');
  assert.equal(s.eintrag_id, r.body.id);
  assert.equal(s.sitzung_id, sid);
  assert.equal(String(s.faellig).slice(0, 10) === '2092-03-01' || new Date(s.faellig).getFullYear() === 2092, true);
  const [th] = await sql`select top_id from tco.vs_themen where id = ${s.thema_id}`;
  assert.equal(th.top_id, top, 'Thema des Punkts');
  const e = (await eintraege()).find((x: any) => x.id === r.body.id);
  assert.equal(e.schritt_id, r.body.schritt_id);
  assert.equal(e.verantwortlich, 'Christian Kasper');

  // Liste: die Aufgabe steht bei den Aufgaben, nicht mehr zusätzlich „Aus Protokollen“; Kennzahl zählt sie einmal
  const l = (await call('GET', `${V}/aufgaben`)).body;
  assert.ok(l.schritte.some((x: any) => x.id === r.body.schritt_id));
  assert.ok(!l.aufgaben.some((x: any) => x.id === r.body.id));
  const u = (await call('GET', `${V}`)).body;
  assert.equal(u.kennzahlen.aufgaben_offen + u.schritte.offen, 1);
});

test('Ändern zieht mit, Abhaken gilt in beide Richtungen', async () => {
  const e = (await eintraege()).find((x: any) => x.art === 'AUFGABE');
  assert.equal((await call('PUT', `${V}/eintraege/${e.id}`, { art: 'AUFGABE', text: 'Auftrag an Lichtwerk schriftlich erteilen', verantwortlich: 'Jan Weißing', faellig: '2092-03-15' })).status, 200);
  let s = await schritt(e.schritt_id);
  assert.equal(s.titel, 'Auftrag an Lichtwerk schriftlich erteilen');
  assert.equal(s.adrnr, 'VPA-2');

  // Haken im Protokoll → Aufgabe erledigt
  assert.equal((await call('POST', `${V}/aufgaben/${e.id}/erledigt`, { erledigt: true })).status, 200);
  s = await schritt(e.schritt_id);
  assert.equal(s.status, 'ERLEDIGT');
  assert.ok((await eintraege()).find((x: any) => x.id === e.id).erledigt_am);
  // Aufgabe wieder offen → Haken im Protokoll weg
  const w = await call('POST', `${V}/schritte/${e.schritt_id}/status`, { status: 'OFFEN' });
  assert.equal(w.status, 200, JSON.stringify(w.body));
  assert.equal((await eintraege()).find((x: any) => x.id === e.id).erledigt_am, null);
  // Aufgabe erledigt → Haken im Protokoll
  assert.equal((await call('POST', `${V}/schritte/${e.schritt_id}/status`, { status: 'ERLEDIGT' })).status, 200);
  assert.ok((await eintraege()).find((x: any) => x.id === e.id).erledigt_am);
  assert.equal((await call('POST', `${V}/aufgaben/${e.id}/erledigt`, { erledigt: false })).status, 200);
  assert.equal((await schritt(e.schritt_id)).status, 'OFFEN');
});

test('Löschen: unberührte Aufgabe geht mit, „Präsentation“ und externe Namen', async () => {
  const p = await call('POST', `${V}/tops/${top}/eintraege`, { art: 'AUFGABE', text: 'Folie: Flutlicht', verantwortlich: 'Präsentation' });
  assert.equal(p.body.schritt_id, null, 'Präsentation bleibt Protokollzeile');
  const x = await call('POST', `${V}/tops/${top}/eintraege`, { art: 'AUFGABE', text: 'Zuschuss klären', verantwortlich: 'Gemeinde Oberthal' });
  const s = await schritt(x.body.schritt_id);
  assert.equal(s.adrnr, null);
  assert.equal(s.verantwortlich, 'Gemeinde Oberthal');
  assert.equal((await call('DELETE', `${V}/eintraege/${x.body.id}`)).status, 200);
  assert.equal(await schritt(x.body.schritt_id), undefined, 'Aufgabe mit gelöscht');

  // erledigte Aufgabe bleibt beim Löschen der Zeile am Thema erhalten
  const y = await call('POST', `${V}/tops/${top}/eintraege`, { art: 'AUFGABE', text: 'Elektriker anrufen', verantwortlich: 'Jan Weißing' });
  await call('POST', `${V}/aufgaben/${y.body.id}/erledigt`, { erledigt: true });
  assert.equal((await call('DELETE', `${V}/eintraege/${y.body.id}`)).status, 200);
  const rest = await schritt(y.body.schritt_id);
  assert.equal(rest.status, 'ERLEDIGT');
  assert.equal(rest.eintrag_id, null);
});

test('Alte Protokollzeile ohne Aufgabe: steht „nur im Protokoll“ und lässt sich übernehmen', async () => {
  // wie aus einem importierten Protokoll: Zeile ohne Aufgabe am Thema
  const [{ id: alt }] = await sql`insert into tco.vs_eintraege (top_id, pos, art, text, verantwortlich) values (${top}, 99, 'AUFGABE', 'Netze bestellen', 'Christian Kasper') returning id`;
  let l = (await call('GET', `${V}/aufgaben?offen=1`)).body;
  assert.ok(l.aufgaben.some((x: any) => x.id === alt), 'nur im Protokoll');
  const r = await call('POST', `${V}/aufgaben/uebernehmen`, { id: alt });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.angelegt, 1);
  l = (await call('GET', `${V}/aufgaben?offen=1`)).body;
  assert.ok(!l.aufgaben.some((x: any) => x.id === alt));
  const s = l.schritte.find((x: any) => x.titel === 'Netze bestellen');
  assert.equal(s.adrnr, 'VPA-1');
  assert.equal(s.herkunft.art, 'SITZUNG');
  assert.match(s.herkunft.text, /2092/);
  assert.equal(s.gruppe, 'Flutlicht');
  // frei angelegte Aufgabe: Herkunft und Gruppe „Ohne Thema“
  const f = await call('POST', `${V}/aufgaben`, { titel: 'Schlüssel nachbestellen', extern: 'Hausmeister', benachrichtigen: false });
  assert.equal(f.status, 200, JSON.stringify(f.body));
  const frei = (await call('GET', `${V}/aufgaben?offen=1`)).body.schritte.find((x: any) => x.titel === 'Schlüssel nachbestellen');
  assert.deepEqual([frei.herkunft.art, frei.gruppe], ['FREI', 'Ohne Thema']);
});
