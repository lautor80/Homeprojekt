/**
 * Integrationstest Zuständigkeiten im Vorstand (Issue 687): Startwerte, Ressort pflegen (nur Vorstandsmitglieder, Vertretung,
 * Grenze höchstens Umlaufgrenze), Rechte, allgemeine Ressortgrenze in den Einstellungen, Thema mit Ressort und Betrag samt
 * Hinweis „wer entscheidet“, Ressort löschen.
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
const { meineRessorts } = await import('../../modules/tco/server/vorstand/ressort-sicht.js');
const { heute } = await import('../src/datum.js');
const { addTage } = await import('../../modules/tco/server/format.js');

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
let anna: ReturnType<typeof client>;
const V = '/api/m/tco/vorstand';
const ANNA = '0000000871', BEN = '0000000872', CORA = '0000000873', DORA = '0000000874';
const H = heute();
const ok = (r: { status: number; body: unknown }, code = 200) => assert.equal(r.status, code, JSON.stringify(r.body));
type R = { id: number; name: string; zustaendig: string | null; vertretung: string | null; betrag_max: number | null; grenze: number | null; hinweis: string | null; themen_offen: number; rolle: string | null };
const ressorts = async (c = admin) => (await c('GET', `${V}/ressorts?alle=1`)).body as { ressorts: R[]; grenzen: { ressort: number | null; umlauf: number | null }; pflege: boolean; vorstand: unknown[] };
let sport = 0, thema = 0;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values
    (${ANNA}, 'Anna', 'Aufschlag', '2020-01-01'), (${BEN}, 'Ben', 'Breakball', '2020-01-01'), (${CORA}, 'Cora', 'Cross', '2020-01-01'), (${DORA}, 'Dora', 'Drop', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}), (${BEN}), (${CORA}), (${DORA}) on conflict do nothing`;
  const [{ id: gruppe }] = await sql`insert into tco.kal_gruppen (name) values ('Vorstand') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${gruppe}, ${ANNA}, 'PräsidentIn'), (${gruppe}, ${BEN}, 'KassenwartIn'), (${gruppe}, ${CORA}, 'SportwartIn')`;
  ok(await admin('POST', '/api/admin/users', { username: 'rs-anna', displayName: 'Anna Aufschlag', password: 'start-passwort', roles: ['MITGLIED'] }));
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${ANNA} from core.users where username = 'rs-anna'`;
  anna = client();
  ok(await anna('POST', '/api/auth/login', { username: 'rs-anna', password: 'start-passwort' }));
  ok(await anna('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' }));
});
after(async () => { await app?.close(); await sql.end(); });

test('Startwerte: vier Ressorts ohne Person, Grenze = Umlaufgrenze 500 €', async () => {
  const d = await ressorts();
  assert.deepEqual(d.ressorts.map((r) => r.name), ['Finanzen', 'Sport', 'Jugend', 'Anlage']);
  assert.deepEqual(d.grenzen, { ressort: null, umlauf: 500 });
  assert.ok(d.ressorts.every((r) => r.grenze === 500 && r.zustaendig === null && r.hinweis === 'noch niemand zuständig'));
  assert.equal(d.vorstand.length, 3);
  sport = d.ressorts.find((r) => r.name === 'Sport')!.id;
});

test('Ressort pflegen: nur Vorstandsmitglieder, Vertretung ≠ zuständig, Grenze höchstens Umlaufgrenze, Name eindeutig', async () => {
  let r = await admin('PUT', `${V}/ressorts/${sport}`, { name: 'Sport', adrnr: DORA });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Vorstandsgruppe/);
  r = await admin('PUT', `${V}/ressorts/${sport}`, { name: 'Sport', adrnr: CORA, vertretung_adrnr: CORA });
  assert.match(r.body.message, /verschiedene Personen/);
  r = await admin('PUT', `${V}/ressorts/${sport}`, { name: 'Sport', adrnr: CORA, betrag_max: 600 });
  assert.match(r.body.message, /nicht über der Grenze für Umlaufbeschlüsse/);
  r = await admin('PUT', `${V}/ressorts/${sport}`, { name: 'finanzen', adrnr: CORA });
  assert.match(r.body.message, /gibt es schon/);
  ok(await admin('PUT', `${V}/ressorts/${sport}`, { name: 'Sport', beschreibung: 'Mannschaften, Bälle', adrnr: CORA, vertretung_adrnr: ANNA, betrag_max: 150 }));
  ok(await admin('POST', `${V}/ressorts`, { name: 'Öffentlichkeitsarbeit', adrnr: ANNA }));
  const d = await ressorts();
  const s = d.ressorts.find((x) => x.id === sport)!;
  assert.deepEqual([s.zustaendig, s.rolle, s.vertretung, s.betrag_max, s.grenze, s.hinweis], ['Cora Cross', 'SportwartIn', 'Anna Aufschlag', 150, 150, null]);
  assert.equal(d.ressorts.at(-1)!.name, 'Öffentlichkeitsarbeit');
});

test('Rechte: Mitglied ohne Vorstandsrecht sieht nichts; ansehen ohne Pflege geht, ändern nicht', async () => {
  assert.equal((await anna('GET', `${V}/ressorts`)).status, 403);
  ok(await admin('POST', '/api/admin/roles', { id: 'VS_LESER', name: 'Vorstand lesen', permissions: ['tco.vorstand:display'] }));
  await sql`insert into core.user_roles (user_id, role_id) select id, 'VS_LESER' from core.users where username = 'rs-anna'`;
  const d = await ressorts(anna);
  assert.equal(d.pflege, false);
  assert.equal(d.vorstand.length, 0);
  assert.equal((await anna('PUT', `${V}/ressorts/${sport}`, { name: 'Sport' })).status, 403);
});

test('Einstellungen: allgemeine Ressortgrenze höchstens Umlaufgrenze; wirkt auf Ressorts ohne eigenen Betrag', async () => {
  const basis = { gruppe_id: null, umlauf: { regel: 'EINSTIMMIG', grundlage: null, betrag_max: 500, frist_tage: 7, gruppe_id: null } };
  let r = await admin('PUT', `${V}/einstellungen`, { ...basis, umlauf: { ...basis.umlauf, ressort_betrag_max: 800 } });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /darf nicht über der Betragsgrenze für Umlaufbeschlüsse/);
  ok(await admin('PUT', `${V}/einstellungen`, { ...basis, umlauf: { ...basis.umlauf, ressort_betrag_max: 200 } }));
  // ohne das Feld bleibt die Grenze (ältere Oberfläche)
  ok(await admin('PUT', `${V}/einstellungen`, basis));
  assert.equal((await admin('GET', `${V}/einstellungen`)).body.umlauf.ressort_betrag_max, 200);
  const d = await ressorts();
  assert.deepEqual(d.grenzen, { ressort: 200, umlauf: 500 });
  assert.equal(d.ressorts.find((x) => x.name === 'Finanzen')!.grenze, 200);
  assert.equal(d.ressorts.find((x) => x.id === sport)!.grenze, 150);
});

test('Thema mit Ressort und Betrag: zuständige Person, Vertretung und Hinweis, wer entscheidet', async () => {
  const neu = { titel: 'Neue Bälle', prioritaet: 2, von: H, bis: addTage(H, 30), ressort_id: sport, betrag: 120 };
  let r = await admin('POST', `${V}/themen`, neu);
  ok(r);
  thema = r.body.id;
  let t = (await admin('GET', `${V}/themen/${thema}`)).body;
  assert.deepEqual([t.ressort.name, t.ressort.zustaendig, t.ressort.adrnr, t.ressort.vertretung, t.betrag, t.entscheidung.stufe], ['Sport', 'Cora Cross', CORA, 'Anna Aufschlag', 120, 'RESSORT']);
  ok(await admin('PUT', `${V}/themen/${thema}`, { ...neu, betrag: 400 }));
  t = (await admin('GET', `${V}/themen/${thema}`)).body;
  assert.equal(t.entscheidung.stufe, 'UMLAUF');
  assert.match(t.entscheidung.text, /über der Grenze des Ressorts Sport/);
  ok(await admin('PUT', `${V}/themen/${thema}`, { ...neu, betrag: 2500 }));
  assert.equal((await admin('GET', `${V}/themen/${thema}`)).body.entscheidung.stufe, 'SITZUNG');
  // ohne die Felder bleiben Ressort und Betrag; leer löst sie
  ok(await admin('PUT', `${V}/themen/${thema}`, { titel: 'Neue Bälle', prioritaet: 2, von: H, bis: addTage(H, 30) }));
  t = (await admin('GET', `${V}/themen/${thema}`)).body;
  assert.deepEqual([t.ressort.id, t.betrag], [sport, 2500]);
  assert.equal((await ressorts()).ressorts.find((x) => x.id === sport)!.themen_offen, 1);
  assert.equal((await admin('POST', `${V}/themen`, { ...neu, ressort_id: 999999 })).status, 400);
  // Liste: Thema ohne Ressort und Betrag hat keinen Hinweis
  ok(await admin('POST', `${V}/themen`, { titel: 'Sommerfest', prioritaet: 3, von: H, bis: addTage(H, 30) }));
  const l = (await admin('GET', `${V}/themen`)).body.themen as { titel: string; ressort: unknown; entscheidung: unknown }[];
  assert.deepEqual(l.find((x) => x.titel === 'Sommerfest') && [l.find((x) => x.titel === 'Sommerfest')!.ressort, l.find((x) => x.titel === 'Sommerfest')!.entscheidung], [null, null]);
});

test('Sicht „Mein Ressort“: Themen, Aufgaben, Projekte und Checklisten des Ressorts; zuständig und Vertretung sehen es als ihres', async () => {
  const [{ id: pj }] = await sql`insert into tco.hh_projekt (bezeichnung, beginn, ende, status) values ('Ballmaschine', ${H}, ${addTage(H, 90)}, 'IDEE') returning id`;
  ok(await admin('PUT', `${V}/themen/${thema}`, { titel: 'Neue Bälle', prioritaet: 2, von: H, bis: addTage(H, 30), projekt_id: pj }));
  ok(await admin('POST', `${V}/themen/${thema}/schritte`, { titel: 'Angebote einholen', adrnr: CORA, faellig: addTage(H, -2), benachrichtigen: false }));
  ok(await admin('POST', `${V}/themen/${thema}/schritte`, { titel: 'Bälle bestellen', adrnr: CORA, faellig: addTage(H, 20), benachrichtigen: false }));
  const [{ id: cl }] = await sql`insert into tco.cl_checklisten (titel, ressort_id) values ('Saisoneröffnung', ${sport}) returning id`;
  await sql`insert into tco.cl_bezuege (checkliste_id, termin) values (${cl}, ${addTage(H, -10)}), (${cl}, ${addTage(H, 40)})`;
  const r = await admin('GET', `${V}/ressorts/${sport}/sicht`);
  ok(r);
  const d = r.body;
  assert.equal(d.ressort.name, 'Sport');
  assert.deepEqual(d.themen.map((t: any) => t.titel), ['Neue Bälle']);
  assert.deepEqual(d.aufgaben.map((a: any) => a.titel), ['Angebote einholen', 'Bälle bestellen'], 'nach Fälligkeit');
  assert.deepEqual(d.projekte.map((p: any) => [p.bezeichnung, p.status_text]), [['Ballmaschine', 'Idee / Entwurf']]);
  assert.deepEqual(d.checklisten, [{ id: cl, titel: 'Saisoneröffnung', naechster: addTage(H, 40), jaehrlich: null }]);
  assert.deepEqual(d.zahlen, { themen: 1, aufgaben: 2, ueberfaellig: 1, projekte: 1, checklisten: 1 });
  assert.equal((await admin('GET', `${V}/ressorts/999999/sicht`)).status, 404);
  // „Mein Ressort“: Cora ist zuständig, Anna vertritt, Ben hat keins; der Admin hat kein Mitglied
  const l = (await ressorts()) as unknown as { ressorts: Parameters<typeof meineRessorts>[0]; mein: number[] };
  assert.deepEqual([meineRessorts(l.ressorts, CORA), meineRessorts(l.ressorts, ANNA).includes(sport), meineRessorts(l.ressorts, DORA), l.mein], [[sport], true, [], []]);
  ok(await admin('PUT', `${V}/themen/${thema}`, { titel: 'Neue Bälle', prioritaet: 2, von: H, bis: addTage(H, 30), projekt_id: null }));
  await sql`delete from tco.vs_schritte where thema_id = ${thema}`;
});

test('Abwesenheit: die Vertretung handelt – im Thema, im Hinweis und am Tagesordnungspunkt; danach wieder die zuständige Person', async () => {
  const basis = { name: 'Sport', adrnr: CORA, vertretung_adrnr: ANNA, betrag_max: 150 };
  let r = await admin('PUT', `${V}/ressorts/${sport}`, { ...basis, abwesend_von: addTage(H, 3), abwesend_bis: addTage(H, 1) });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /vor dem Beginn/);
  r = await admin('PUT', `${V}/ressorts/${sport}`, { name: 'Sport', adrnr: CORA, vertretung_adrnr: null, abwesend_von: H, abwesend_bis: addTage(H, 5) });
  assert.match(r.body.message, /braucht eine Vertretung/);
  ok(await admin('PUT', `${V}/ressorts/${sport}`, { ...basis, abwesend_von: addTage(H, -2), abwesend_bis: addTage(H, 5) }));
  let x = (await ressorts()).ressorts.find((y) => y.id === sport)! as R & { vertretung_aktiv: boolean; handelt: string };
  assert.deepEqual([x.vertretung_aktiv, x.handelt, x.zustaendig], [true, 'Anna Aufschlag', 'Cora Cross']);
  ok(await admin('PUT', `${V}/themen/${thema}`, { titel: 'Neue Bälle', prioritaet: 2, von: H, bis: addTage(H, 30), betrag: 100 }));
  let t = (await admin('GET', `${V}/themen/${thema}`)).body;
  assert.deepEqual([t.ressort.handelt_adrnr, t.ressort.vertretung_aktiv], [ANNA, true]);
  assert.match(t.entscheidung.text, /Anna Aufschlag \(Vertretung\) kann allein entscheiden/);
  // Tagesordnungspunkt zeigt das Ressort des Themas
  const s = await admin('POST', `${V}/sitzungen`, { titel: 'Ressort-Sitzung', datum: addTage(H, 10), vorlage: false });
  ok(s);
  ok(await admin('POST', `${V}/sitzungen/${s.body.id}/themen`, { ids: [thema] }));
  const d = (await admin('GET', `${V}/sitzungen/${s.body.id}`)).body;
  assert.deepEqual([d.tops[0].ressort.name, d.tops[0].ressort.handelt_adrnr, d.tops[0].ressort.vertretung_aktiv], ['Sport', ANNA, true]);
  ok(await admin('POST', `${V}/themen/${thema}/parken`));
  // ohne die Felder bleibt die Abwesenheit, leer beendet sie
  ok(await admin('PUT', `${V}/ressorts/${sport}`, basis));
  assert.equal(((await ressorts()).ressorts.find((y) => y.id === sport)! as R & { vertretung_aktiv: boolean }).vertretung_aktiv, true);
  ok(await admin('PUT', `${V}/ressorts/${sport}`, { ...basis, abwesend_von: null, abwesend_bis: null }));
  x = (await ressorts()).ressorts.find((y) => y.id === sport)! as R & { vertretung_aktiv: boolean; handelt: string };
  assert.deepEqual([x.vertretung_aktiv, x.handelt], [false, 'Cora Cross']);
  ok(await admin('PUT', `${V}/themen/${thema}`, { titel: 'Neue Bälle', prioritaet: 2, von: H, bis: addTage(H, 30), betrag: 2500 }));
});

test('Umlaufgrenze senken gleicht eigene Ressortgrenzen an; ausgeschiedene Person wird gemeldet; löschen löst das Thema', async () => {
  ok(await admin('PUT', `${V}/einstellungen`, { gruppe_id: null, umlauf: { regel: 'EINSTIMMIG', grundlage: null, betrag_max: 100, frist_tage: 7, gruppe_id: null, ressort_betrag_max: null } }));
  let d = await ressorts();
  assert.deepEqual([d.ressorts.find((x) => x.id === sport)!.betrag_max, d.ressorts.find((x) => x.name === 'Finanzen')!.grenze], [100, 100]);
  await sql`delete from tco.kal_gruppe_mitglieder where adrnr = ${CORA}`;
  d = await ressorts();
  assert.match(d.ressorts.find((x) => x.id === sport)!.hinweis!, /Cora Cross ist nicht \(mehr\) in der Vorstandsgruppe/);
  ok(await admin('DELETE', `${V}/ressorts/${sport}`));
  const t = (await admin('GET', `${V}/themen/${thema}`)).body;
  assert.equal(t.ressort, null);
  assert.equal(t.entscheidung.stufe, 'SITZUNG');
});
