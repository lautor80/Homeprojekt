/**
 * App „Doppel-Check“ (25.12.2026) mit Datenbank: Laden aus nachgebauten nuLiga-Seiten (nur die gefragte Konkurrenz, Halt an der Sperre
 * früherer Spielzeiten, zweiter Lauf lädt nichts doppelt), Sichten (Mannschaftsführer/Sportwart), Jugend ausgeblendet, Lesen, Löschen.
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
const { DB } = await import('../../modules/tco/server/verein.js');
const { dcAbrufen, dcLesen, dcSpieltage, dcLadenStarten, dcLadeStand } = await import('../../modules/tco/server/doppel/daten.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: String(res.headers['content-type'] ?? '').includes('json') ? JSON.parse(res.body) : res.body };
  };
}
const admin = client();
const DC = '/api/m/tco/doppel-check', HEUTE = '2026-12-10', ANNA = '0000000701';
async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}

// ---------------------------------------------------------------- nachgebaute nuLiga-Seiten
const zeile = (nr: number, h: string, g: string, m: string) =>
  `<tr><td>${nr}</td><td>${h}</td><td>${nr}</td><td>${g}</td><td>6:4</td><td>6:3</td><td></td><td>${m}</td><td>${m === '1:0' ? '2:0' : '0:2'}</td><td>12:7</td></tr>`;
const bericht = (heim: string, gast: string, datum: string, h: string[], g: string[], einzel: string[], doppel: [number, number, string][]) =>
  `<h1>Herren 40 VL 2<br/>${heim} : ${gast} - 7:7, Termin: Sa. ${datum} 14:00</h1><table class="result-set">
  <tr><th colspan="2">${heim}</th><th colspan="2">${gast}</th><th>1.Satz</th><th>2.Satz</th><th>3.Satz</th><th>Matches</th><th>S</th><th>G</th></tr>
  <tr><th colspan="10">Einzel</th></tr>${einzel.map((m, i) => zeile(i + 1, `${h[i]} (${i + 1}, LK9,0)`, `${g[i]} (${i + 1}, LK9,0)`, m)).join('')}
  <tr><th colspan="10">Doppel</th></tr>${doppel.map(([a, b, m], i) => zeile(i + 5, `${h[a]} (1)<br/>${h[b]} (2)`, `${g[a]} (1)<br/>${g[b]} (2)`, m)).join('')}</table>`;
const GEGNER = ['Abt, Anton', 'Bach, Bodo', 'Cem, Cord', 'Dorn, Dik'], ANDERE = ['Jung, Jan', 'Kurz, Kai', 'Lenz, Leo', 'Metz, Max'];
const plan = (runde: string, zeilen: [string, string, string, string][]) => `<h1>${runde} Herren 40 Verbandsliga VL 2</h1>
  <table class="result-set"><tr><th>Rang</th><th>Mannschaft</th></tr><tr><td>1</td><td>TC Gegner 1</td></tr></table>
  <table class="result-set"><tr><th colspan="3">Datum</th><th>Nr.</th><th>Spielort</th><th>Heimmannschaft</th><th>Gastmannschaft</th><th>Matches</th><th>Bem.</th><th>Spielbericht</th></tr>
  ${zeilen.map(([d, h, g, m], i) => `<tr><td>Sa</td><td>${d} 14:00</td><td></td><td>${i + 1}</td><td></td><td>${h}</td><td>${g}</td><td>7:7</td><td></td><td>${m ? `<a href="/wa/meetingReport?meeting=${m}&amp;federation=STB">anzeigen</a>` : ''}</td></tr>`).join('')}</table>`;
const uebersicht = (runde: string) => `<table><tr><td>Herren 40</td><td><a href="/wa/groupPage?championship=${encodeURIComponent(runde)}&amp;group=19">VL 2</a></td></tr>
  <tr><td>Damen</td><td><a href="/wa/groupPage?championship=${encodeURIComponent(runde)}&amp;group=16">SL 1</a></td></tr></table>`;
const SPERRE = '<p>Der Zugriff auf personenbezogene Inhalte fr&uuml;herer Spielzeiten ist nuLiga-Nutzern vorbehalten</p>';
let abrufe: string[] = [];
const lade = async (_i: unknown, u?: string) => {
  const x = new URL(u!), runde = x.searchParams.get('championship') ?? '', gruppe = x.searchParams.get('group');
  abrufe.push(`${x.pathname.split('/').pop()} ${runde} ${gruppe ?? x.searchParams.get('meeting') ?? ''}`.trim());
  if (x.pathname.endsWith('leaguePage')) return x.searchParams.get('tab') === '3' ? uebersicht(runde) : '<p></p>';
  if (x.pathname.endsWith('groupPage')) {
    if (runde === 'Verband 2026') return plan(runde, [['09.05.2026', 'TC Gegner 1', 'TC Dritte 1', '901'], ['16.05.2026', 'TC Dritte 1', 'TC Gegner 1', '902'], ['23.05.2026', 'TC Dritte 1', 'TC Vierte 1', '903']]);
    if (runde === 'STB Winter 2026/2027') return plan(runde, [['12.12.2026', 'TC Oberthal 1', 'TC Gegner 1', '']]);
    return plan(runde, [['01.05.2025', 'TC Gegner 1', 'TC Dritte 1', '']]) + SPERRE;   // ältere Spielzeiten gesperrt
  }
  if (x.searchParams.get('meeting') === '901') return bericht('TC Gegner 1', 'TC Dritte 1', '09.05.2026', GEGNER, ANDERE, ['1:0', '1:0', '0:1', '0:1'], [[0, 1, '1:0'], [2, 3, '0:1']]);
  return bericht('TC Dritte 1', 'TC Gegner 1', '16.05.2026', ANDERE, GEGNER, ['1:0', '1:0', '1:0', '0:1'], [[0, 1, '1:0'], [2, 3, '0:1']]);
};

let st = 0, jugend = 0, damen = 0;
before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.verein (id, name) values (1, 'TC Oberthal e.V.') on conflict (id) do update set name = excluded.name`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${ANNA}, 'Anna', 'Aufschlag', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr, id_nr) values (${ANNA}, '7001') on conflict (adrnr) do update set id_nr = excluded.id_nr`;
  await sql`insert into core.roles (id, name) values ('T_MF', 'Test MF'), ('T_SPORT', 'Test Sport') on conflict do nothing`;
  await sql`insert into core.role_permissions (role_id, permission) values ('T_MF', 'tco.doppelcheck:display'), ('T_SPORT', 'tco.doppelcheck:display'), ('T_SPORT', 'tco.doppelcheck:alle') on conflict do nothing`;
  for (const [u, roles] of [['anna', ['T_MF']], ['sport', ['T_SPORT']], ['ohne', ['MITGLIED']]] as const) {
    const r = await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${ANNA} from core.users where username = 'anna'`;
  const [g] = await sql`insert into tco.kal_gruppen (name) values ('Herren 40') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${g.id}, ${ANNA}, 'MannschaftsführerIn')`;
  await sql`insert into tco.sb_mannschaften (konkurrenz, nr, gruppe_id, auto) values ('Herren 40', 1, ${g.id}, true)`;
  const [l] = await sql`insert into tco.sb_meldelisten (saison, verein, konkurrenz) values ('Winter 2026/27', 'TC Gegner', 'Herren 40') returning id`;
  await sql`insert into tco.sb_meldelisten (saison, verein, konkurrenz) values ('Winter 2026/27', 'TC Oberthal', 'Herren 40')`;
  for (const [i, n] of [...GEGNER, 'Neu, Nils'].entries()) await sql`insert into tco.sb_meldespieler (liste_id, rang, mannschaft, nachname, vorname, lk) values (${l.id}, ${i + 1}, 1, ${n.split(', ')[0]}, ${n.split(', ')[1]}, 9.5)`;
  const tag = async (datum: string, liga: string, heim: string, gast: string) => Number((await sql`insert into tco.sb_spieltage (saison, datum, uhrzeit, liga, heim, gast, format)
    values ('Winter 2026/27', ${datum}, '14:00', ${liga}, ${heim}, ${gast}, '4er') returning id`)[0].id);
  st = await tag('2099-12-12', 'Herren 40 VL 2', 'TC Oberthal 1', 'TC Gegner 1');
  jugend = await tag('2099-12-13', 'Junioren U15 BK 1', 'TC Oberthal 1', 'TC Gegner 1');
  damen = await tag('2099-12-14', 'Damen LL 1', 'TC Andere 1', 'TC Oberthal 1');
});
after(async () => { await app?.close(); await sql.end(); });

const sicht = { alle: true, mfGruppen: [] };
const spieltag = async () => (await dcSpieltage(DB, sicht, HEUTE)).find((s) => s.id === st)!;

test('Laden: nur die gefragte Konkurrenz, Halt an der Sperre, nichts doppelt', async () => {
  const s = await spieltag();
  assert.deepEqual([s.mannschaft, s.konkurrenz, s.gegner, s.heim, s.doppelZahl], ['Herren 40 1', 'herren 40', 'TC Gegner 1', true, 2]);
  const e = await dcAbrufen(DB, HEUTE, { nur: s, lade: lade as never, wartenMs: 0 });
  assert.deepEqual([e.berichte, e.doppel, e.fehler, e.offen], [2, 4, 0, 0], abrufe.join('\n'));
  assert.ok(!abrufe.some((a) => a.endsWith(' 16')), 'Damen-Gruppe nicht gelesen');
  assert.ok(!abrufe.some((a) => a.endsWith(' 903')), 'Spiel ohne den Gegner nicht geladen');
  assert.ok(abrufe.some((a) => a.includes('Verband 2025')) && !abrufe.some((a) => a.includes('Verband 2024')), 'nach der gesperrten Spielzeit ist Schluss');
  abrufe = [];
  const e2 = await dcAbrufen(DB, HEUTE, { nur: s, lade: lade as never, wartenMs: 0 });
  assert.deepEqual([e2.berichte, abrufe], [0, []], 'zweiter Lauf direkt danach braucht keine Seite');
});

test('Lesen: Sicht des Gegners, Sätze gedreht, Stand nach den Einzeln', async () => {
  const d = await dcLesen(DB, await spieltag());
  assert.equal(d.meldeliste, true);
  assert.equal(d.spieler.length, 5);
  assert.deepEqual(d.spiele.map((x) => [x.datum, x.gegen, x.einzel, x.doppelZahl]), [['2026-05-16', 'TC Dritte 1', [2, 6], 2], ['2026-05-09', 'TC Dritte 1', [4, 4], 2]]);
  assert.deepEqual(d.spiele[0].doppel.map((x) => [x.namen.join('/'), x.gewonnen, x.saetze]), [['Abt, Anton/Bach, Bodo', false, '4:6 3:6'], ['Cem, Cord/Dorn, Dik', true, '4:6 3:6']]);
  assert.ok(d.spiele.every((x) => x.doppel.every((y) => y.keys.every((k) => d.spieler.some((p) => p.key === k)))), 'Namen passen zur Meldeliste');
});

test('Rechte: Mannschaftsführer nur eigene Mannschaft, Sportwart alle, Jugend nie; Löschen nur Sportwart', async () => {
  const [anna, sport, ohne] = [await anmelden('anna'), await anmelden('sport'), await anmelden('ohne')];
  const ids = async (c: typeof anna) => ((await c('GET', DC)).body.spieltage as { id: number }[]).map((s) => s.id);
  assert.deepEqual(await ids(anna), [st]);
  assert.deepEqual(await ids(sport), [st, damen]);
  assert.equal((await ohne('GET', DC)).status, 403);
  assert.equal((await anna('GET', `${DC}/${damen}`)).status, 404);
  assert.equal((await sport('GET', `${DC}/${jugend}`)).status, 404);
  assert.equal((await anna('GET', `${DC}/${st}`)).body.spiele.length, 2);
  assert.deepEqual((await anna('GET', `${DC}/${st}/laden`)).body, { laeuft: false, seiten: 0, text: null, fehler: null });
  assert.equal((await anna('DELETE', `${DC}/${st}/doppel`, {})).status, 403);
  assert.equal((await anna('DELETE', `${DC}/doppel`, {})).status, 403);

  const r = await sport('DELETE', `${DC}/${st}/doppel`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /^4 Doppel von TC Gegner/);
  const leer = (await anna('GET', `${DC}/${st}`)).body;
  assert.deepEqual([leer.spiele.length, leer.offen, leer.stand], [0, 2, null]);
  // wieder ladbar
  assert.equal((await dcAbrufen(DB, HEUTE, { nur: await spieltag(), lade: lade as never, wartenMs: 0 })).berichte, 2);
  assert.match((await sport('DELETE', `${DC}/doppel`, {})).body.text, /Alle geladenen Doppel gelöscht \(4\)/);
  assert.equal((await sql`select count(*)::int as n from tco.dc_begegnungen`)[0].n, 0);
});

test('eigener Spielbericht zählt mit, der des Spieltags belegt nur vor', async () => {
  const { leererBericht } = await import('../../modules/tco/server/sport/spielbericht-logik.js');
  const p = (name: string, rang: number) => ({ rang, name, id_nr: null });
  const d = leererBericht('4er');
  d.einzel.forEach((m, i) => { m.a = [p(`Uns ${i}`, i + 1)]; m.b = [p(GEGNER[i].split(', ').reverse().join(' '), i + 1)]; m.saetze = [[6, 1], [6, 1], [null, null]]; });
  d.doppel[0] = { ...d.doppel[0], a: [p('Uns 0', 1), p('Uns 1', 2)], b: [p('Anton Abt', 1), p('Cord Cem', 3)], saetze: [[3, 6], [4, 6], [null, null]] };
  const [alt] = await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast, format) values ('Sommer 2026', '2026-06-06', 'Herren 40 VL 2', 'TC Oberthal 1', 'TC Gegner 1', '4er') returning id`;
  for (const i of [Number(alt.id), st]) await sql`insert into tco.sb_berichte (spieltag_id, daten) values (${i}, ${sql.json(d as never)})`;
  const x = await dcLesen(DB, await spieltag());
  assert.equal(x.spiele.length, 1);
  assert.deepEqual([x.spiele[0].einzel, x.spiele[0].doppel.length, x.spiele[0].doppel[0].gewonnen, x.spiele[0].doppel[0].saetze], [[0, 8], 1, true, '6:3 6:4']);
  assert.equal(x.bericht?.punkte, 8);
  assert.equal(x.bericht?.anwesend.length, 4);
});

test('Laden im Hintergrund: ist nuLiga nicht erreichbar, steht das im Stand statt „0 Berichte“', async () => {
  const s = await spieltag();
  await sql`delete from tco.dc_runden`;
  dcLadenStarten(DB, HEUTE, s, () => {}, { lade: (async () => { throw new Error('fetch failed'); }) as never, wartenMs: 0 });
  for (let i = 0; i < 100 && dcLadeStand(st).laeuft; i++) await new Promise((r) => setTimeout(r, 20));
  const l = dcLadeStand(st);
  assert.deepEqual([l.laeuft, l.text], [false, null]);
  assert.match(l.fehler!, /nicht erreichbar/);
});
