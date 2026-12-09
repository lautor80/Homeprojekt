/**
 * Integrationstest Mannschaftsmeldung / Anmeldematrix: Abfrage mit Mannschaften aus den Mitgliedergruppen anlegen, Mitglied
 * meldet sich und sein Kind (Familie) mit 1/2/3 – nur für Mannschaften, deren Gruppe die Person zugeordnet ist –, fremde Personen und abgelaufene Frist werden abgewiesen, Matrix mit Summen,
 * Sportwart trägt nach, abgewählte Mannschaft verliert ihre Angaben, CSV, Entwurf für Mitglieder unsichtbar.
 * Altersklassen: Für Gruppen mit Regelwerk zählt das Alter im Jahr der Abfrage (Folgejahr), nicht die heutige Zuordnung.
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
const { zaehlen, antwortMoeglich } = await import('../../modules/tco/server/mannschaftsmeldung/logik.js');
const { altersklassenJahr, moeglichImJahr } = await import('../../modules/tco/server/mannschaftsmeldung/altersklasse.js');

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
const M = '/api/m/tco/mannschaftsmeldung';
const ANNA = '0000000701', KIND = '0000000702', BEN = '0000000703', KIND2 = '0000000704';
let herren = 0, damen = 0, jugend = 0;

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
  // Die App gibt es nur im Meldezeitraum (Standard 01.11.–12.12.) – der Test läuft an jedem Tag des Jahres: ganzjährig
  await sql`insert into core.funktionen (id, zeitraum_gesetzt) values ('a:tco:Mannschaftsmeldung', true)`;
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, geburtsdatum, geschlecht, adrnrkih) values
    (${ANNA}, 'Anna', 'Aufschlag', '2020-01-01', '1984-03-01', 'W', null),
    (${KIND}, 'Kai', 'Aufschlag', '2020-01-01', '2012-06-01', 'M', ${ANNA}),
    (${BEN}, 'Ben', 'Netz', '2020-01-01', '1982-02-01', 'M', null),
    (${KIND2}, 'Kim', 'Aufschlag', '2020-01-01', '2015-01-01', 'W', ${ANNA})`;
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}), (${KIND}), (${BEN}), (${KIND2})`;
  for (const [u, a] of [['anna', ANNA], ['ben', BEN]]) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${a} from core.users where username = ${u}`;
  }
  const [p] = await sql`insert into tco.kal_gruppen (name) values ('MM Mannschaften') returning id`;
  [{ id: herren }] = await sql`insert into tco.kal_gruppen (name, parent_id) values ('MM Herren 40', ${p.id}) returning id`;
  [{ id: damen }] = await sql`insert into tco.kal_gruppen (name, parent_id) values ('MM Damen 30', ${p.id}) returning id`;
  [{ id: jugend }] = await sql`insert into tco.kal_gruppen (name, parent_id) values ('MM U12', ${p.id}) returning id`;
  // Zuordnung: Ben Herren 40, Anna Damen 30, Kai U12 (Untergruppe zählt mit), Kim keiner Mannschaft
  const [u12a] = await sql`insert into tco.kal_gruppen (name, parent_id) values ('MM U12 Training', ${jugend}) returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr) values (${herren}, ${BEN}), (${damen}, ${ANNA}), (${u12a.id}, ${KIND})`;
});
after(async () => { await app?.close(); await sql.end(); });

test('reine Logik: Zählung und Frist', () => {
  const z = zaehlen([{ gruppe_id: 1 }, { gruppe_id: 2 }], [{ wahl: { 1: 1, 2: 3 } }, { wahl: { 1: 2 } }, { wahl: {} }]);
  assert.deepEqual(z, [{ gruppe_id: 1, fest: 1, ersatz: 1, nicht: 0, offen: 1 }, { gruppe_id: 2, fest: 0, ersatz: 0, nicht: 1, offen: 2 }]);
  const z2 = zaehlen([{ gruppe_id: 1 }, { gruppe_id: 2 }], [{ wahl: {}, moeglich: [1] }, { wahl: {}, moeglich: [] }]);
  assert.deepEqual(z2.map((x) => x.offen), [1, 0], '„ohne Angabe“ nur, wo die Person infrage kommt');
  assert.equal(antwortMoeglich({ status: 'offen', frist: '2026-05-01' }, '2026-05-01'), true, 'Frist einschließlich');
  assert.equal(antwortMoeglich({ status: 'offen', frist: '2026-05-01' }, '2026-05-02'), false);
  assert.equal(antwortMoeglich({ status: 'geschlossen', frist: null }, '2026-05-02'), false);
});

let abfrage = 0;

test('Abfrage anlegen: Mannschaften aus den Gruppen, Entwurf für Mitglieder unsichtbar', async () => {
  const g = await admin('GET', `${M}/gruppen`);
  assert.equal(g.status, 200);
  const vorschlag = g.body.filter((x: { vorschlag: boolean }) => x.vorschlag).map((x: { id: number }) => x.id);
  for (const id of [herren, damen]) assert.ok(vorschlag.includes(id), 'Blätter unter „Mannschaften“ vorgeschlagen');
  assert.ok(!vorschlag.includes(jugend), 'U12 hat eine Untergruppe – kein Blatt');
  const r = await admin('POST', `${M}/abfragen`, { titel: 'Mannschaftsmeldung Sommer 2027', saison: 'Sommer 2027', frist: null, hinweis: 'Bitte bis Januar', status: 'entwurf', gruppen: [herren, damen, jugend] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  abfrage = r.body.id;
  const anna = await anmelden('anna');
  assert.equal((await anna('GET', `${M}/meine`)).body.abfragen.length, 0, 'Entwurf unsichtbar');
  assert.equal((await anna('GET', `${M}/abfragen`)).status, 403, 'Matrix nur für den Sportwart');
  await admin('PUT', `${M}/abfragen/${abfrage}`, { titel: 'Mannschaftsmeldung Sommer 2027', saison: 'Sommer 2027', frist: null, hinweis: 'Bitte bis Januar', status: 'offen', gruppen: [herren, damen, jugend] });
});

test('Mitglied meldet sich und die Familie – nur für zugeordnete Mannschaften, nicht für fremde Personen', async () => {
  const anna = client();
  assert.equal((await anna('POST', '/api/auth/login', { username: 'anna', password: 'neues-passwort' })).status, 200);
  const d = await anna('GET', `${M}/meine`);
  assert.equal(d.status, 200, JSON.stringify(d.body));
  const a = d.body.abfragen[0];
  assert.equal(a.bearbeitbar, true);
  assert.deepEqual(a.personen.map((p: { adrnr: string }) => p.adrnr), [ANNA, KIND], 'Kim ohne Mannschaft ausgeblendet');
  assert.deepEqual(a.personen.map((p: { mannschaften: { gruppe_id: number }[] }) => p.mannschaften.map((m) => m.gruppe_id)), [[damen], [jugend]]);

  let r = await anna('POST', `${M}/meine/${abfrage}`, { adrnr: ANNA, bemerkung: 'im Juni Urlaub', wahl: [{ gruppe_id: herren, wahl: 1 }] });
  assert.equal(r.status, 400, 'Herren 40 ist für Anna nicht vorgesehen');
  assert.match(r.body.message, /nicht vorgesehen/);
  r = await anna('POST', `${M}/meine/${abfrage}`, { adrnr: ANNA, bemerkung: 'im Juni Urlaub', wahl: [{ gruppe_id: damen, wahl: 1 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /für Anna gesichert \(1 von 1 möglichen/);
  r = await anna('POST', `${M}/meine/${abfrage}`, { adrnr: KIND, wahl: [{ gruppe_id: jugend, wahl: 2 }] });
  assert.equal(r.status, 200, 'Kind über die Familie, Untergruppe zählt');
  assert.equal((await anna('POST', `${M}/meine/${abfrage}`, { adrnr: BEN, wahl: [{ gruppe_id: herren, wahl: 1 }] })).status, 403, 'fremde Person');
  assert.equal((await anna('POST', `${M}/meine/${abfrage}`, { adrnr: ANNA, wahl: [{ gruppe_id: damen, wahl: 4 }] })).status, 400, 'nur 1, 2, 3');
  // Ändern
  r = await anna('POST', `${M}/meine/${abfrage}`, { adrnr: ANNA, bemerkung: 'im Juni Urlaub', wahl: [{ gruppe_id: damen, wahl: 2 }] });
  assert.equal(r.status, 200);
  const neu = (await anna('GET', `${M}/meine`)).body.abfragen[0].personen[0];
  assert.deepEqual([neu.wahl, neu.bemerkung], [{ [damen]: 2 }, 'im Juni Urlaub']);
});

test('Matrix: Personen der Gruppen, mögliche Mannschaften je Person, Summen, Nachtragen, Frist, CSV, Mannschaft abwählen', async () => {
  let m = await admin('GET', `${M}/abfragen/${abfrage}`);
  assert.equal(m.status, 200, JSON.stringify(m.body));
  assert.deepEqual(m.body.zeilen.map((z: { adrnr: string }) => z.adrnr), [ANNA, KIND, BEN], 'Kim gehört zu keiner Gruppe und hat nicht geantwortet');
  assert.deepEqual(m.body.zeilen.map((z: { moeglich: number[] }) => z.moeglich), [[damen], [jugend], [herren]]);
  const ben = m.body.zeilen.find((z: { adrnr: string }) => z.adrnr === BEN);
  assert.deepEqual([ben.inGruppe, ben.wahl], [true, {}]);
  const summe = (g: number) => m.body.summen.find((s: { gruppe_id: number }) => s.gruppe_id === g);
  assert.deepEqual(summe(herren), { gruppe_id: herren, fest: 0, ersatz: 0, nicht: 0, offen: 1 }, 'nur Ben ist offen');
  assert.deepEqual(summe(damen), { gruppe_id: damen, fest: 0, ersatz: 1, nicht: 0, offen: 0 });
  assert.deepEqual(m.body.anzahl, { personen: 3, mitRueckmeldung: 2 });
  assert.equal(m.body.abfrage.jahr, 2027, 'Altersklassen-Jahr aus der Saison „Sommer 2027“');
  assert.equal(m.body.zeilen.find((z: { adrnr: string }) => z.adrnr === KIND).alter, 15, 'Alter im Jahr der Abfrage');

  // Frist abgelaufen: Mitglied nicht mehr, Sportwart schon
  await sql`update tco.mm_abfragen set frist = current_date - 1 where id = ${abfrage}`;
  const benC = await anmelden('ben');
  const r = await benC('POST', `${M}/meine/${abfrage}`, { adrnr: BEN, wahl: [{ gruppe_id: herren, wahl: 1 }] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Frist/);
  assert.equal((await benC('GET', `${M}/meine`)).body.abfragen[0].bearbeitbar, false);
  assert.equal((await admin('POST', `${M}/abfragen/${abfrage}/angabe`, { adrnr: BEN, wahl: [{ gruppe_id: herren, wahl: 1 }] })).status, 200);
  m = await admin('GET', `${M}/abfragen/${abfrage}`);
  assert.equal(summe(herren).fest, 1);

  const csv = await admin('GET', `${M}/abfragen/${abfrage}/csv`);
  assert.equal(csv.status, 200);
  assert.match(String(csv.body), /Name;Jahrgang;Alter 2027;Mitgl\.-Nr\. \(Adr\.\);MM Herren 40;MM Damen 30;MM U12;Bemerkung/);
  assert.match(String(csv.body), /Aufschlag, Anna;1984;43;0000000701;;2;;im Juni Urlaub/);

  // Mannschaft abwählen: Angaben dazu entfallen
  const s = await admin('PUT', `${M}/abfragen/${abfrage}`, { titel: 'Mannschaftsmeldung Sommer 2027', saison: 'Sommer 2027', frist: null, hinweis: '', status: 'geschlossen', gruppen: [damen, herren] });
  assert.match(s.body.text, /1 Angabe zu entfernten Mannschaften gelöscht/);
  m = await admin('GET', `${M}/abfragen/${abfrage}`);
  assert.deepEqual(m.body.mannschaften.map((x: { gruppe_id: number }) => x.gruppe_id), [damen, herren], 'Reihenfolge wie übergeben');
  const [n] = await sql`select count(*)::int as n from core.change_header where object_type = 'MANNSCHAFTSMELDUNG'`;
  assert.ok(n.n > 0, 'Änderungsbelege');
});

test('Rechte: Rolle Mitglied darf melden', async () => {
  const [r] = await sql`select 1 as x from core.role_permissions where role_id = 'MITGLIED' and permission = 'tco.mannschaftsmeldung:melden'`;
  assert.ok(r);
});

test('reine Logik: Altersklassen-Jahr und mögliche Mannschaften im Jahr', () => {
  const heute = new Date('2026-11-30T12:00:00');
  assert.equal(altersklassenJahr('Sommer 2027', '', heute), 2027);
  assert.equal(altersklassenJahr('Winter 2026/27', '', heute), 2027, 'Winterrunde: das zweite Jahr');
  assert.equal(altersklassenJahr('Winter 2026/2027', '', heute), 2027);
  assert.equal(altersklassenJahr('', 'Mannschaftsmeldung Sommer 2028', heute), 2028, 'ersatzweise aus dem Titel');
  assert.equal(altersklassenJahr('Sommer', 'Meldung', heute), 2027, 'ohne Jahreszahl das Folgejahr');

  // Baum: 1 Jugend (ohne Regel) › 2 U15 männlich (13–14, Kalenderjahr) · 3 Herren 40 (ab 40 männlich) · 4 Mixed (ohne Regel, Zuordnung)
  const basis = {
    gruppen: [{ id: 1, parent_id: null }, { id: 2, parent_id: 1 }, { id: 3, parent_id: null }, { id: 4, parent_id: null }],
    regeln: [
      { gruppe_id: 2, alter_von: 13, alter_bis: 14, jahrgang: true, geschlecht: 'M' as const },
      { gruppe_id: 3, alter_von: 40, alter_bis: null, jahrgang: true, geschlecht: 'M' as const },
    ],
    personen: [
      { adrnr: 'A', geburtsdatum: '2014-08-01', geschlecht: 'M' as const },  // wird 2026 12, 2027 13
      { adrnr: 'B', geburtsdatum: '2011-03-01', geschlecht: 'M' as const },  // 2026 noch 14 (wird 15), 2027 schon 15 (wird 16)
      { adrnr: 'C', geburtsdatum: '2014-02-01', geschlecht: 'W' as const },  // Mädchen
      { adrnr: 'D', geburtsdatum: '1987-12-31', geschlecht: 'M' as const },  // wird 2027 40
      { adrnr: 'E', geburtsdatum: null, geschlecht: 'M' as const },
    ],
    // heutige Zuordnung (Regelwerk mit dem Alter von heute): B in U15, D noch nicht in Herren 40; Mixed von Hand
    zuordnungen: [{ gruppe_id: 2, adrnr: 'B' }, { gruppe_id: 4, adrnr: 'C' }, { gruppe_id: 4, adrnr: 'D' }, { gruppe_id: 1, adrnr: 'E' }],
    mannschaften: [2, 3, 4, 1],
  };
  const m27 = moeglichImJahr({ ...basis, jahr: 2027 });
  assert.deepEqual(m27.get('A'), [2, 1], 'A wird 2027 13: U15 – und damit auch der Zweig Jugend');
  assert.equal(m27.get('B'), undefined, '2027 ist B das ganze Jahr über 14: nicht mehr U15, trotz heutiger Zuordnung');
  assert.deepEqual(m27.get('C'), [4], 'Regel verlangt männlich; Mixed über die Zuordnung');
  assert.deepEqual(m27.get('D'), [3, 4], 'wird 2027 40: Herren 40 schon für die Meldung, Mixed über die Zuordnung');
  assert.deepEqual(m27.get('E'), [1], 'Gruppe ohne Regel: Zuordnung zählt, auch ohne Geburtsdatum');
  const m26 = moeglichImJahr({ ...basis, jahr: 2026 });
  assert.deepEqual([m26.get('A'), m26.get('B'), m26.get('D')], [undefined, [2, 1], [4]], 'für 2026 gerechnet gilt das Alter 2026');
});

test('Altersklassen: Gruppe mit Regelwerk zählt mit dem Alter im Jahr der Abfrage, nicht mit der heutigen Zuordnung', async () => {
  const [p] = await sql`select id from tco.kal_gruppen where name = 'MM Mannschaften'`;
  const [{ id: u15 }] = await sql`insert into tco.kal_gruppen (name, parent_id) values ('MM U15', ${p.id}) returning id`;
  await sql`insert into tco.kal_gruppen_regeln (gruppe_id, alter_von, alter_bis, jahrgang, geschlecht, andere_entfernen, aktiv) values (${u15}, 13, 14, true, '', false, true)`;
  // heutige Zuordnung aus dem Regelwerk: Kai (2012) steht in U15 – 2028 ist er schon 15 und wird 16, Kim (1.1.2015) ist erst 2028 13
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, regel) values (${u15}, ${KIND}, true)`;
  const r = await admin('POST', `${M}/abfragen`, { titel: 'Mannschaftsmeldung Sommer 2028', saison: 'Sommer 2028', frist: null, hinweis: '', status: 'offen', gruppen: [u15, damen] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let m = await admin('GET', `${M}/abfragen/${r.body.id}`);
  assert.equal(m.body.abfrage.jahr, 2028);
  const moeglich = (a: string) => m.body.zeilen.find((z: { adrnr: string }) => z.adrnr === a)?.moeglich;
  assert.deepEqual(moeglich(KIND2), [u15], 'Kim ist 2028 13 Jahre: U15, obwohl heute nicht zugeordnet');
  assert.equal(moeglich(KIND), undefined, 'Kai wird 2028 16: nicht mehr U15, trotz heutiger Zuordnung');
  assert.deepEqual(moeglich(ANNA), [damen], 'Gruppe ohne Regelwerk: Zuordnung zählt weiter');

  const anna = client();
  assert.equal((await anna('POST', '/api/auth/login', { username: 'anna', password: 'neues-passwort' })).status, 200);
  const a = (await anna('GET', `${M}/meine`)).body.abfragen.find((x: { id: number }) => x.id === r.body.id);
  assert.equal(a.jahr, 2028);
  assert.deepEqual(a.personen.map((x: { adrnr: string; mannschaften: { gruppe_id: number }[] }) => [x.adrnr, x.mannschaften.map((y) => y.gruppe_id)]), [[ANNA, [damen]], [KIND2, [u15]]]);
  assert.equal((await anna('POST', `${M}/meine/${r.body.id}`, { adrnr: KIND2, wahl: [{ gruppe_id: u15, wahl: 1 }] })).status, 200);
  const nein = await anna('POST', `${M}/meine/${r.body.id}`, { adrnr: KIND, wahl: [{ gruppe_id: u15, wahl: 1 }] });
  assert.equal(nein.status, 400);
  assert.match(nein.body.message, /Altersklasse 2028/);

  // Altersklassen-Jahr von Hand: mit 2026 gilt das Alter 2026 (Kai 14, Kim 11); Kims Angabe bleibt, ist aber nicht mehr vorgesehen
  const s = await admin('PUT', `${M}/abfragen/${r.body.id}`, { titel: 'Mannschaftsmeldung Sommer 2028', saison: 'Sommer 2028', jahr: 2026, frist: null, hinweis: '', status: 'offen', gruppen: [u15, damen] });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  m = await admin('GET', `${M}/abfragen/${r.body.id}`);
  assert.deepEqual([m.body.abfrage.jahr, moeglich(KIND), moeglich(KIND2)], [2026, [u15], []]);
  assert.deepEqual(m.body.zeilen.find((z: { adrnr: string }) => z.adrnr === KIND2).wahl, { [u15]: 1 });
});
