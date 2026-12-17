/**
 * Generalversammlung: Blockwahl des Vorstands (Issue #806) – Plan der Übernahme, Wahlvorschlag aus der Vorstandsgruppe,
 * Blockwahl mit einer Einzelwahl, Annahme, Übernahme in die Vorstandsgruppe und Jahr der letzten Wahl.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const mitDb = !!url && /test/i.test(url.split('/').pop() ?? '');
if (mitDb) { process.env.DATABASE_URL = url; process.env.PORTAL_MODULES = 'tco'; }
const { beschlussText, gewaehlt, uebernahmePlan } = await import('../../modules/tco/server/vorstand/wahl-regeln.js');

test('Beschlusstext und „gewählt“', () => {
  const a = [{ amt: 'Präsident', name: 'Anna A', einzel: false }, { amt: 'Kassenwart', name: 'Bernd B', einzel: true }, { amt: 'Sportwart', name: null, einzel: false }];
  assert.equal(beschlussText(a), 'Blockwahl des Vorstands – Präsident: Anna A; Sportwart: unbesetzt');
  assert.equal(beschlussText([], { amt: 'Kassenwart', name: 'Bernd B' }), 'Einzelwahl Kassenwart: Bernd B');
  const ok = { ja: 30, nein: 2, enthaltung: 1, ergebnis: 'ANGENOMMEN' as const, nr: null };
  assert.equal(gewaehlt({ adrnr: '1', angenommen: true }, ok), true);
  assert.equal(gewaehlt({ adrnr: '1', angenommen: false }, ok), false, 'Annahme fehlt');
  assert.equal(gewaehlt({ adrnr: null, angenommen: true }, ok), false);
  assert.equal(gewaehlt({ adrnr: '1', angenommen: true }, { ...ok, ergebnis: 'ABGELEHNT' }), false);
});

test('Übernahmeplan: neu, neues Amt, ausgeschieden', () => {
  const plan = uebernahmePlan([
    { amt: 'Präsident', adrnr: '1', name: 'Anna', gewaehlt: true, bisher_adrnr: '1', bisher_name: 'Anna' },
    { amt: 'Kassenwart', adrnr: '4', name: 'Dora', gewaehlt: true, bisher_adrnr: '2', bisher_name: 'Bernd' },
    { amt: 'Sportwart', adrnr: '1', name: 'Anna', gewaehlt: true, bisher_adrnr: '3', bisher_name: 'Carl' },
  ], [
    { adrnr: '1', name: 'Anna', rolle: 'Präsident' }, { adrnr: '2', name: 'Bernd', rolle: 'Kassenwart' },
    { adrnr: '3', name: 'Carl', rolle: 'Sportwart' }, { adrnr: '5', name: 'Eva', rolle: 'Beisitzer' },
  ]);
  assert.deepEqual(plan.map((p) => [p.art, p.name, p.amt]), [
    ['ROLLE', 'Anna', 'Präsident, Sportwart'], ['NEU', 'Dora', 'Kassenwart'], ['RAUS', 'Bernd', null], ['RAUS', 'Carl', null],
  ]);
});

const db = mitDb ? await import('../src/db.js') : null;
let app: Awaited<ReturnType<(typeof import('../src/app.js'))['buildApp']>> | undefined;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app!.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const V = '/api/m/tco/vorstand';

before(async () => {
  if (!db) return;
  const { migrate } = await import('../src/migrate.js');
  const { activeModules } = await import('../src/modules.js');
  const { buildApp } = await import('../src/app.js');
  await db.sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                       drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
});
after(async () => { await app?.close(); await db?.sql.end(); });

test('Blockwahl in der Generalversammlung: Vorschlag, Wahlgänge, Annahme, Übernahme', { skip: !mitDb }, async () => {
  const sql = db!.sql;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname) values ('1', 'Anna', 'Alt'), ('2', 'Bernd', 'Bisher'), ('3', 'Carl', 'Sport'), ('4', 'Dora', 'Neu')`;
  const [g] = await sql`select id from tco.kal_gruppen where lower(name) = 'vorstand'`.then((r) => (r.length ? r : sql`insert into tco.kal_gruppen (name) values ('Vorstand') returning id`));
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${g.id}, '1', 'Präsident'), (${g.id}, '2', 'Kassenwart'), (${g.id}, '3', 'Sportwart')`;
  await sql`insert into tco.vs_cfg (id, gruppe_id) values (1, ${g.id}) on conflict (id) do update set gruppe_id = excluded.gruppe_id`;

  let r = await call('POST', `${V}/sitzungen`, { titel: 'Generalversammlung 2029', art: 'GV', datum: '2029-03-15' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const sid = r.body.id;
  const [top] = await sql`select id from tco.vs_tops where sitzung_id = ${sid} and titel = 'Neuwahlen'`;
  if (!top) await sql`insert into tco.vs_tops (sitzung_id, pos, titel) values (${sid}, 50, 'Neuwahlen')`;

  r = await call('GET', `${V}/sitzungen/${sid}/wahl`);
  assert.deepEqual([r.body.moeglich, r.body.wahl], [true, null]);
  r = await call('POST', `${V}/sitzungen/${sid}/wahl`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', `${V}/sitzungen/${sid}/wahl`);
  const w = r.body.wahl;
  assert.deepEqual(w.aemter.map((a: any) => [a.amt, a.name]), [['Präsident', 'Anna Alt'], ['Kassenwart', 'Bernd Bisher'], ['Sportwart', 'Carl Sport']]);

  // in der Versammlung: Dora für Kassenwart, Kassenwart einzeln gewählt
  const aemter = w.aemter.map((a: any) => ({ id: a.id, amt: a.amt, adrnr: a.amt === 'Kassenwart' ? '4' : a.adrnr, einzel: a.amt === 'Kassenwart' }));
  r = await call('PUT', `${V}/sitzungen/${sid}/wahl`, { wahlleiter: 'Erich Ehrenrat', aemter });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('POST', `${V}/sitzungen/${sid}/wahl/abstimmung`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /2 Wahlgänge/);
  assert.equal((await call('PUT', `${V}/sitzungen/${sid}/wahl`, { wahlleiter: null, aemter })).status, 400, 'nach Vorbereitung gesperrt');

  r = await call('GET', `${V}/sitzungen/${sid}/wahl`);
  const blockId = r.body.wahl.eintrag_id;
  const kassen = r.body.wahl.aemter.find((a: any) => a.amt === 'Kassenwart');
  const [b] = await sql`select text, nr_lfd from tco.vs_eintraege where id = ${blockId}`;
  assert.equal(b.text, 'Blockwahl des Vorstands – Präsident: Anna Alt; Sportwart: Carl Sport');
  assert.ok(b.nr_lfd, 'Beschlussnummer');

  r = await call('POST', `${V}/sitzungen/${sid}/wahl/ergebnis`, { eintrag_id: blockId, ja: 40, nein: 1, enthaltung: 2 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('POST', `${V}/sitzungen/${sid}/wahl/ergebnis`, { eintrag_id: kassen.eintrag_id, ja: 30, nein: 10, enthaltung: 3 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Übernahme erst nach Annahme
  assert.equal((await call('POST', `${V}/sitzungen/${sid}/wahl/uebernehmen`)).status, 400);
  for (const a of (await call('GET', `${V}/sitzungen/${sid}/wahl`)).body.wahl.aemter) {
    r = await call('POST', `${V}/sitzungen/${sid}/wahl/annahme/${a.id}`, { angenommen: true, text: a.amt === 'Sportwart' ? 'schriftlich erklärt' : null });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  r = await call('GET', `${V}/sitzungen/${sid}/wahl`);
  assert.ok(r.body.wahl.aemter.every((a: any) => a.gewaehlt));
  assert.deepEqual(r.body.plan.map((p: any) => [p.art, p.name]), [['NEU', 'Dora Neu'], ['RAUS', 'Bernd Bisher']]);

  r = await call('POST', `${V}/sitzungen/${sid}/wahl/uebernehmen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /1 neu im Vorstand, 0 mit neuem Amt, 1 ausgeschieden; letzte Wahl 2029/);
  const gm = await sql`select adrnr, rolle from tco.kal_gruppe_mitglieder where gruppe_id = ${g.id} order by adrnr`;
  assert.deepEqual(gm.map((x) => [x.adrnr, x.rolle]), [['1', 'Präsident'], ['3', 'Sportwart'], ['4', 'Kassenwart']]);
  assert.equal((await sql`select wahl_letzte from tco.vs_cfg where id = 1`)[0].wahl_letzte, 2029);
  assert.equal((await call('POST', `${V}/sitzungen/${sid}/wahl/uebernehmen`)).status, 400, 'nur einmal');
});
