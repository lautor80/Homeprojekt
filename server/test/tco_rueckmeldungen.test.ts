/**
 * App „Rückmeldungen“ (20.12.2026): wer sieht welche Termine (Mannschaftsführer, Sportwart, Vorstand), Zahlen je Termin,
 * Antwort „Als Ersatz“, Ziel Teilnehmer, Ersatz anfragen (Angefragte sehen den Termin und dürfen antworten), Erinnern
 * (Knopf und automatisch, je Termin einmal).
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
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body };
  };
}
const admin = client();
const K = '/api/m/tco/kalender', RM = '/api/m/tco/rueckmeldungen';
const ANNA = '0000000601', BEN = '0000000602', CARL = '0000000603', DORA = '0000000604', EVA = '0000000605';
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
  const leute = [[ANNA, 'Anna', 'Aufschlag', 'ID1'], [BEN, 'Ben', 'Netz', 'ID2'], [CARL, 'Carl', 'Linie', 'ID3'], [DORA, 'Dora', 'Volley', 'ID4'], [EVA, 'Eva', 'Ball', 'ID5']];
  for (const [a, v, n, id] of leute) {
    await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${a}, ${v}, ${n}, '2020-01-01')`;
    await sql`insert into tco.mitgliedera (adrnr, id_nr) values (${a}, ${id}) on conflict (adrnr) do update set id_nr = excluded.id_nr`;
  }
  // Rollen wie Sportwart und Vorstand – hier eigene, damit der Test nicht von den Rollen der Installation abhängt
  await sql`insert into core.roles (id, name) values ('T_SPORT', 'Test Sportwart'), ('T_VORSTAND', 'Test Vorstand') on conflict do nothing`;
  await sql`insert into core.role_permissions (role_id, permission) values
              ('T_SPORT', 'tco.rueckmeldungen:display'), ('T_SPORT', 'tco.rueckmeldungen:mannschaften'),
              ('T_VORSTAND', 'tco.rueckmeldungen:display'), ('T_VORSTAND', 'tco.rueckmeldungen:alle') on conflict do nothing`;
  const benutzer: [string, string[], string | null][] = [
    ['anna', ['MITGLIED', 'MANNSCHAFTSFUEHRER'], ANNA], ['ben', ['MITGLIED'], BEN], ['carl', ['MITGLIED'], CARL], ['dora', ['MITGLIED'], DORA],
    ['sport', ['T_SPORT'], null], ['vorstand', ['T_VORSTAND'], null],
  ];
  for (const [u, roles, a] of benutzer) {
    const r = await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    if (a) await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${a} from core.users where username = ${u}`;
  }
});
after(async () => { await app?.close(); await sql.end(); });

test('Sichten, Zahlen, Als Ersatz, Ersatz anfragen, Erinnern', async () => {
  // Gruppen: Herren 40 (Anna Mannschaftsführerin, Ben, Carl), Herren 50 (Dora), Jugend › U12 (Eva)
  const gruppe = async (name: string, parent_id?: number) => { const r = await admin('POST', `${K}/pflege/gruppen`, { name, ...(parent_id ? { parent_id } : {}) }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.id as number; };
  const h40 = await gruppe('Herren 40'), h50 = await gruppe('Herren 50'), jugend = await gruppe('Jugend'), u12 = await gruppe('U12', jugend);
  for (const [g, a, rolle] of [[h40, ANNA, 'Mannschaftsführerin'], [h40, BEN, null], [h40, CARL, null], [h50, DORA, null], [u12, EVA, null]] as const) {
    const x = await admin('POST', `${K}/pflege/gruppen/${g}/mitglieder`, rolle ? { adrnr: a, rolle } : { adrnr: a });
    assert.equal(x.status, 200, JSON.stringify(x.body));
  }
  // Termine: Medenspiel Herren 40 (in 2 Tagen), Jugendtraining U12 (in 3 Tagen), Arbeitseinsatz für alle mit Ziel 10 (in 5 Tagen)
  let r = await admin('POST', K, { titel: 'Herren 40: TC Oberthal – TC X', kategorie: 'MANNSCHAFT', beginn: tage(2), gruppen: [h40] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const spiel = r.body.id as number;
  r = await admin('POST', K, { titel: 'Training U12', kategorie: 'TRAINING', beginn: tage(3), gruppen: [u12] });
  const training = r.body.id as number;
  r = await admin('POST', K, { titel: 'Arbeitseinsatz Plätze', kategorie: 'ARBEITSEINSATZ', beginn: tage(5), ziel_teilnehmer: 10 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const einsatz = r.body.id as number;
  assert.equal((await sql`select ziel_teilnehmer from tco.kal_events where id = ${einsatz}`)[0].ziel_teilnehmer, 10, 'Ziel Teilnehmer gespeichert');
  // Medenspiel aus nuLiga: namentliche Meldung Herren 40 mit Anna, Ben, Carl und Dora (Dora spielt sonst Herren 50)
  await sql`update tco.kal_events set nuliga_id = 'T#1', nuliga_konkurrenz = 'Herren 40', nuliga_nr = 1, nuliga_verein = 'TC Oberthal' where id = ${spiel}`;
  const [l] = await sql`insert into tco.sb_meldelisten (saison, verein, konkurrenz) values ('Sommer 2027', 'TC Oberthal', 'Herren 40') returning id`;
  for (const [rang, id, n, lk] of [[1, 'ID1', 'Aufschlag', 12.1], [2, 'ID2', 'Netz', 13.4], [3, 'ID3', 'Linie', 15.0], [4, 'ID4', 'Volley', 17.2]] as const) {
    await sql`insert into tco.sb_meldespieler (liste_id, rang, mannschaft, nachname, vorname, id_nr, lk) values (${l.id}, ${rang}, ${rang < 4 ? 1 : 2}, ${n}, '', ${id}, ${lk})`;
  }

  const [anna, ben, carl, dora, sport, vorstand] = [await anmelden('anna'), await anmelden('ben'), await anmelden('carl'), await anmelden('dora'), await anmelden('sport'), await anmelden('vorstand')];
  // „Als Ersatz“ nur bei Mannschaftsterminen
  assert.equal((await ben('POST', `${K}/${spiel}/rueckmeldung`, { status: 'ZUSAGE' })).status, 200);
  r = await carl('POST', `${K}/${spiel}/rueckmeldung`, { status: 'ERSATZ', kommentar: 'nur wenn nötig' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await ben('POST', `${K}/${einsatz}/rueckmeldung`, { status: 'ERSATZ' })).status, 400);
  assert.equal((await ben('POST', `${K}/${einsatz}/rueckmeldung`, { status: 'ZUSAGE', begleitung: 1 })).status, 200);
  const kal = (await carl('GET', `${K}?von=${tag(0)}&bis=${tag(10)}`)).body.events as { id: number; ersatz_moeglich: boolean; ersatz: number }[];
  assert.equal(kal.find((e) => e.id === spiel)?.ersatz_moeglich, true);
  assert.equal(kal.find((e) => e.id === einsatz)?.ersatz_moeglich, false);
  assert.equal(kal.find((e) => e.id === spiel)?.ersatz, 1);

  // Sichten: Mannschaftsführerin nur ihr Spiel, Sportwart Mannschaften, Vorstand alles, Mitglied gar nicht
  const ids = (b: { termine: { id: number }[] }) => b.termine.map((t) => t.id).sort((a, b2) => a - b2);
  const saisonVon = async (c: typeof anna) => {
    // die Termine liegen in den nächsten Tagen – kurz vor Saisonende (30.09./31.03.) teils schon in der nächsten Saison: beide zusammen
    const x = (await c('GET', RM)).body;
    const n = (await c('GET', `${RM}?saison=${x.saisons[0].key}`)).body;
    return { ...x, termine: [...x.termine, ...n.termine] };
  };
  let a = await saisonVon(anna);
  assert.deepEqual(ids(a), [spiel]);
  assert.deepEqual(a.bereiche, ['MANNSCHAFT']);
  assert.equal(a.einstellen, false);
  assert.deepEqual(ids(await saisonVon(sport)), [spiel]);
  assert.deepEqual(ids(await saisonVon(vorstand)), [spiel, training, einsatz].sort((x, y) => x - y));
  assert.equal((await ben('GET', RM)).status, 403);

  const t = a.termine[0];
  assert.equal(t.bereich, 'MANNSCHAFT');
  assert.equal(t.medenspiel, true);
  assert.equal(t.eingeladen, 3, 'Gruppe Herren 40, alle gemeldet');
  assert.deepEqual([t.zusagen, t.ersatz, t.offen, t.bedarf, t.zuWenig, t.quote], [1, 1, 1, 6, true, 67]);
  assert.deepEqual(t.personen.map((p: { name: string }) => p.name), ['Anna Aufschlag', 'Ben Netz', 'Carl Linie'], 'nach LK');
  assert.equal(t.personen.find((p: { adrnr: string }) => p.adrnr === CARL).kommentar, 'nur wenn nötig');
  const v = (await saisonVon(vorstand)).termine.find((x: { id: number }) => x.id === einsatz);
  assert.deepEqual([v.bereich, v.alleMitglieder, v.bedarf, v.zusagen, v.begleitung, v.zuWenig], ['VEREIN', true, 10, 1, 1, true]);
  assert.equal((await saisonVon(vorstand)).termine.find((x: { id: number }) => x.id === training).bereich, 'JUGEND');

  // Ersatz: Vorschlag aus der ganzen Meldeliste – Carl (Als Ersatz) zuerst, dann Anna und Dora ohne Antwort nach LK
  assert.equal((await anna('GET', `${RM}/${training}/ersatz`)).status, 404, 'fremder Termin');
  r = await anna('GET', `${RM}/${spiel}/ersatz`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.kandidaten.map((k: { adrnr: string }) => k.adrnr), [CARL, ANNA, DORA]);
  assert.equal(r.body.kandidaten[2].mannschaft, 2);
  // Dora ist nicht in der Gruppe: vor der Anfrage sieht sie das Spiel nicht und darf nicht antworten
  assert.ok(!(await dora('GET', `${K}?von=${tag(0)}&bis=${tag(10)}`)).body.events.some((e: { id: number }) => e.id === spiel));
  assert.equal((await dora('POST', `${K}/${spiel}/rueckmeldung`, { status: 'ZUSAGE' })).status, 403);
  assert.equal((await anna('POST', `${RM}/${spiel}/ersatz`, { adrnrs: [EVA] })).status, 400, 'nur aus dem Vorschlag');
  r = await anna('POST', `${RM}/${spiel}/ersatz`, { adrnrs: [DORA] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok((await dora('GET', `${K}?von=${tag(0)}&bis=${tag(10)}`)).body.events.some((e: { id: number }) => e.id === spiel));
  assert.equal((await dora('GET', `${K}/${spiel}`)).status, 200);
  r = await dora('POST', `${K}/${spiel}/rueckmeldung`, { status: 'ZUSAGE' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  a = await saisonVon(anna);
  assert.deepEqual([a.termine[0].eingeladen, a.termine[0].zusagen], [4, 2]);
  assert.equal(a.termine[0].personen.find((p: { adrnr: string }) => p.adrnr === DORA).angefragt, true);

  // Erinnern: nur wer den Termin sieht; Anna hat noch nicht geantwortet
  assert.equal((await anna('POST', `${RM}/${einsatz}/erinnern`)).status, 404);
  r = await anna('POST', `${RM}/${spiel}/erinnern`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /1 Person ohne Rückmeldung erinnert/);
  a = await saisonVon(anna);
  assert.equal(a.termine[0].erinnert.automatisch, false);

  // automatische Erinnerung: einstellen nur Sportwart/Vorstand; Job erinnert Gruppentermine im Fenster einmal
  assert.equal((await anna('PUT', `${RM}/einstellungen`, { auto: true, tage: 4, nur_gruppen: true })).status, 403);
  r = await sport('PUT', `${RM}/einstellungen`, { auto: true, tage: 4, nur_gruppen: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const { rmErinnerungLauf } = await import('../../modules/tco/server/rueckmeldungen/daten.js');
  const { vereinLesen } = await import('../../modules/tco/server/verein.js');
  let lauf = await rmErinnerungLauf(sql as never, await vereinLesen());
  assert.deepEqual(lauf.map((x) => x.event_id).sort((x, y) => x - y), [spiel, training], 'Arbeitseinsatz: in 5 Tagen und ohne Gruppe');
  assert.deepEqual(lauf.find((x) => x.event_id === training)!.adrnrs, [EVA]);
  lauf = await rmErinnerungLauf(sql as never, await vereinLesen());
  assert.equal(lauf.length, 0, 'jeder Termin nur einmal');
});
