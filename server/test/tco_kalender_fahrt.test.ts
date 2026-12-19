/**
 * Vereinskalender: Fahrgemeinschaften zu Auswärtsspielen (Issue #807) – automatisch bei „(auswärts)“, Schalter, Fahrer anbieten,
 * Mitfahren mit Platzgrenze, Mannschaftsführer sieht Zugesagte ohne Mitfahrt und setzt um, Fahrt zurückziehen, Hinweise im Job.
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

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, text: res.body, ct };
  };
}
const admin = client();
const K = '/api/m/tco/kalender';
const ANNA = '0000000501', BEN = '0000000502', CARL = '0000000503';
const tage = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const tag = (n: number) => tage(n).slice(0, 10);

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
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${ANNA}, 'Anna', 'Aufschlag', '2020-01-01'), (${BEN}, 'Ben', 'Netz', '2020-01-01'), (${CARL}, 'Carl', 'Linie', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}), (${BEN}), (${CARL})`;
  for (const u of ['anna', 'ben', 'carl']) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
  }
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}) on conflict (adrnr) do nothing`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${ANNA} from core.users where username = 'anna' on conflict (benutzer_id) do update set adrnr = excluded.adrnr`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${CARL} from core.users where username = 'carl' on conflict (benutzer_id) do update set adrnr = excluded.adrnr`;
  await sql`insert into tco.mitgliedera (adrnr) values (${BEN}) on conflict (adrnr) do nothing`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${BEN} from core.users where username = 'ben' on conflict (benutzer_id) do update set adrnr = excluded.adrnr`;
});
after(async () => { await app?.close(); await sql.end(); });


test('Fahrgemeinschaft: anbieten, mitfahren, Mannschaftsführer, Hinweise', async () => {
  let r = await admin('POST', `${K}/pflege/gruppen`, { name: 'Herren 40' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const h40 = r.body.id;
  for (const [a, rolle] of [[ANNA, null], [BEN, 'MannschaftsführerIn'], [CARL, null]] as const) {
    const x = await admin('POST', `${K}/pflege/gruppen/${h40}/mitglieder`, rolle ? { adrnr: a, rolle } : { adrnr: a });
    assert.equal(x.status, 200, JSON.stringify(x.body));
  }
  r = await admin('POST', K, { titel: 'Medenspiel Herren 40 (auswärts): TC X – TC Oberthal', kategorie: 'MANNSCHAFT', beginn: tage(1), gruppen: [h40] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const aus = r.body.id;
  r = await admin('POST', K, { titel: 'Heimspiel', kategorie: 'MANNSCHAFT', beginn: tage(3), gruppen: [h40] });
  const heim = r.body.id;
  const [anna, ben, carl] = [await anmelden('anna'), await anmelden('ben'), await anmelden('carl')];

  // automatisch nur beim Auswärtsspiel; Schalter schaltet ein
  assert.equal((await anna('GET', `${K}/${heim}/fahrten`)).body.aktiv, false);
  assert.equal((await anna('PUT', `${K}/${heim}/fahrten/ich`, { plaetze: 2 })).status, 400);
  assert.equal((await anna('PUT', `${K}/${heim}/fahrgemeinschaft`, { an: true })).status, 403, 'Schalter nur Pflege');
  assert.equal((await admin('PUT', `${K}/${heim}/fahrgemeinschaft`, { an: true })).status, 200);
  assert.equal((await anna('GET', `${K}/${heim}/fahrten`)).body.aktiv, true);

  // alle sagen zu; Anna fährt mit einem Platz
  for (const c of [anna, ben, carl]) assert.equal((await c('POST', `${K}/${aus}/rueckmeldung`, { status: 'ZUSAGE' })).status, 200);
  r = await anna('PUT', `${K}/${aus}/fahrten/ich`, { plaetze: 1, abfahrt: '25:00' });
  assert.equal(r.status, 400, 'Uhrzeit prüfen');
  r = await anna('PUT', `${K}/${aus}/fahrten/ich`, { plaetze: 1, treffpunkt: 'Clubhaus' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await anna('GET', `${K}/${aus}/fahrten`);
  const fahrt = r.body.fahrten[0].id;
  assert.deepEqual([r.body.aktiv, r.body.automatisch, r.body.ich.fahrer, r.body.verwalten], [true, true, true, false]);
  // wer noch ohne Fahrt ist, sehen alle, die die Teilnehmerliste sehen (nach Nachname)
  assert.deepEqual(r.body.ohne.map((x: any) => x.adrnr), [CARL, BEN]);

  // Carl fährt mit, Ben findet keinen Platz mehr
  assert.equal((await carl('POST', `${K}/${aus}/fahrten/${fahrt}`, { dabei: true })).status, 200);
  r = await ben('POST', `${K}/${aus}/fahrten/${fahrt}`, { dabei: true });
  assert.equal(r.status, 400);
  assert.match(r.body.error ?? r.body.message ?? '', /kein Platz/);
  assert.equal((await anna('POST', `${K}/${aus}/fahrten/${fahrt}`, { dabei: true, adrnr: BEN })).status, 403, 'nur Mannschaftsführer ordnet zu');

  // Mannschaftsführer Ben sieht, wer ohne Mitfahrt ist (er selbst)
  r = await ben('GET', `${K}/${aus}/fahrten`);
  assert.equal(r.body.verwalten, true);
  assert.deepEqual(r.body.ohne.map((x: any) => x.adrnr), [BEN]);
  assert.equal(r.body.fahrten[0].frei, 0);

  // Job: Hinweise – Ben bekommt keinen „ohne Mitfahrt“, weil kein Platz frei ist; die Abfahrt (= Beginn, morgen) ist noch weit weg
  const { fahrtHinweiseLauf } = await import('../../modules/tco/server/kalender/fahrt.js');
  let h = await fahrtHinweiseLauf(sql as never);
  assert.deepEqual(h, []);
  // Anna bietet zwei Plätze → Ben bekommt einmal den Hinweis
  assert.equal((await anna('PUT', `${K}/${aus}/fahrten/ich`, { plaetze: 2, treffpunkt: 'Clubhaus' })).status, 200);
  h = await fahrtHinweiseLauf(sql as never);
  assert.deepEqual(h.map((x) => x.adrnr), [BEN]);
  assert.deepEqual(await fahrtHinweiseLauf(sql as never), [], 'nur einmal');
  // Treffpunkt kurz vor der Abfahrt: Fahrer und Mitfahrer
  const [ev] = await sql`select beginn from tco.kal_events where id = ${aus}`;
  const kurzVor = new Date(new Date(ev.beginn).getTime() - 60 * 60_000);   // ohne Abfahrtszeit gilt der Beginn
  h = await fahrtHinweiseLauf(sql as never, kurzVor);
  assert.deepEqual(h.filter((x) => /Abfahrt/.test(x.titel)).map((x) => x.adrnr).sort(), [ANNA, CARL]);

  // weniger Plätze als Mitfahrer geht nicht; Fahrer kann nicht woanders mitfahren
  assert.equal((await anna('PUT', `${K}/${aus}/fahrten/ich`, { plaetze: 1 })).status, 200);
  assert.equal((await ben('PUT', `${K}/${aus}/fahrten/ich`, { plaetze: 3 })).status, 200);
  r = await ben('GET', `${K}/${aus}/fahrten`);
  const benFahrt = r.body.fahrten.find((x: any) => x.eigen).id;
  assert.equal((await anna('POST', `${K}/${aus}/fahrten/${benFahrt}`, { dabei: true })).status, 400, 'Fahrer fährt nicht mit');
  // Mannschaftsführer setzt Carl zu sich um
  assert.equal((await ben('POST', `${K}/${aus}/fahrten/${benFahrt}`, { dabei: true, adrnr: CARL })).status, 200);
  assert.deepEqual((await sql`select fahrt_id from tco.kal_mitfahrt where event_id = ${aus}`).map((x) => x.fahrt_id), [benFahrt]);
  // Fahrt zurückziehen: nur Fahrer bzw. Mannschaftsführer; Mitfahrer verlieren den Platz
  assert.equal((await carl('DELETE', `${K}/${aus}/fahrten/${benFahrt}`)).status, 403);
  assert.equal((await ben('DELETE', `${K}/${aus}/fahrten/${benFahrt}`)).status, 200);
  assert.equal((await sql`select count(*)::int as n from tco.kal_mitfahrt where event_id = ${aus}`)[0].n, 0);
  void tag;
});

test('Fahrgemeinschaft: „Komme selbst“ – kein Hinweis, Mannschaftsführer setzt, Fahren hebt es auf', async () => {
  const [g] = await sql`select id from tco.kal_gruppen where name = 'Herren 40'`;
  const r0 = await admin('POST', K, { titel: 'Medenspiel Herren 40 (auswärts): TC Y – TC Oberthal', kategorie: 'MANNSCHAFT', beginn: tage(1), gruppen: [g.id] });
  assert.equal(r0.status, 200, JSON.stringify(r0.body));
  const ev = r0.body.id;
  const [anna, ben, carl] = [client(), client(), client()];
  for (const [c, u] of [[anna, 'anna'], [ben, 'ben'], [carl, 'carl']] as const) assert.equal((await c('POST', '/api/auth/login', { username: u, password: 'neues-passwort' })).status, 200);
  for (const c of [anna, ben, carl]) assert.equal((await c('POST', `${K}/${ev}/rueckmeldung`, { status: 'ZUSAGE' })).status, 200);
  assert.equal((await anna('PUT', `${K}/${ev}/fahrten/ich`, { plaetze: 3 })).status, 200);

  // Carl kommt selbst: nicht mehr „ohne“, sondern „selbst“
  let r = await carl('POST', `${K}/${ev}/fahrten/selbst`, { an: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await carl('GET', `${K}/${ev}/fahrten`);
  assert.equal(r.body.ich.selbst, true);
  assert.deepEqual(r.body.selbst.map((x: any) => x.adrnr), [CARL]);
  assert.deepEqual(r.body.ohne.map((x: any) => x.adrnr), [BEN]);
  // Hinweis „noch keine Mitfahrt“ nur an Ben
  const { fahrtHinweiseLauf } = await import('../../modules/tco/server/kalender/fahrt.js');
  assert.deepEqual((await fahrtHinweiseLauf(sql as never)).filter((x) => x.event_id === ev).map((x) => x.adrnr), [BEN]);

  // Fahrer kann nicht „selbst“; andere setzen nur Mannschaftsführer/Pflege
  assert.equal((await anna('POST', `${K}/${ev}/fahrten/selbst`, { an: true })).status, 400);
  assert.equal((await anna('POST', `${K}/${ev}/fahrten/selbst`, { an: true, adrnr: BEN })).status, 403);
  assert.equal((await ben('POST', `${K}/${ev}/fahrten/selbst`, { an: true, adrnr: BEN })).status, 200);
  // Mitfahren hebt „selbst“ auf
  const fahrt = (await ben('GET', `${K}/${ev}/fahrten`)).body.fahrten[0].id;
  assert.equal((await carl('POST', `${K}/${ev}/fahrten/${fahrt}`, { dabei: true })).status, 200);
  r = await carl('GET', `${K}/${ev}/fahrten`);
  assert.deepEqual([r.body.ich.selbst, r.body.ich.mitfahrt], [false, fahrt]);
  // „selbst“ hebt die Mitfahrt auf; zurücknehmen macht wieder offen
  assert.equal((await carl('POST', `${K}/${ev}/fahrten/selbst`, { an: true })).status, 200);
  assert.equal((await sql`select count(*)::int as n from tco.kal_mitfahrt where event_id = ${ev}`)[0].n, 0);
  assert.equal((await carl('POST', `${K}/${ev}/fahrten/selbst`, { an: false })).status, 200);
  r = await carl('GET', `${K}/${ev}/fahrten`);
  assert.deepEqual(r.body.ohne.map((x: any) => x.adrnr), [CARL]);
});
