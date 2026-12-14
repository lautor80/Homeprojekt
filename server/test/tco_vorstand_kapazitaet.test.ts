/**
 * Integrationstest Kapazitätsplanung im Vorstand (14.12.2026): Angebot je Person (üblich und Monat), Bedarf aus Aufgaben
 * (Schätzung, Pauschale) und Projekten (Ressourcenplan, Rest nach bestätigten Stunden, beantragt = vorgemerkt), Rechte,
 * Sicht im Projekt – und dass sich die Zahlen mit jeder Änderung mitbewegen.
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
const { heute } = await import('../src/datum.js');
const { addTage } = await import('../../modules/tco/server/format.js');
const { monatPlus } = await import('../../modules/tco/server/vorstand/kapazitaet-regeln.js');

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
const V = '/api/m/tco/vorstand', PJ = '/api/m/tco/projekte';
const ANNA = '0000000971', BEN = '0000000972', HANS = '0000000973';
const H = heute(), M = H.slice(0, 7);
const ok = (r: { status: number; body: unknown }, code = 200) => assert.equal(r.status, code, JSON.stringify(r.body));
type Z = { monat: string; angebot: number | null; eigen: boolean; bedarf: number; ist: number; gemeldet: number; last: number; vorgemerkt: number; prozent: number | null; ampel: string; frei: number | null; projekt?: number };
type Po = { titel: string; quelle: string; rest: number; plan: number; ist: number; vorgemerkt: boolean; ohne_termin: boolean; ueberfaellig: boolean; projekt: { id: number } | null };
type Pe = { adrnr: string; name: string; vorstand: boolean; standard: number | null; zellen: Z[]; offen: number; ueberfaellig: number; ohne_termin: number; pauschal: number; rest: number; posten: Po[] };
type K = { monate: string[]; pauschale: number; personen: Pe[]; summe: Z[]; pflege: boolean; mein: string | null; alles?: boolean; projekt?: { id: number; vorgemerkt: boolean; zaehlt: boolean } };
const lesen = async (c = admin, q = '') => { const r = await c('GET', `${V}/kapazitaet${q}`); ok(r); return r.body as K; };
const wer = (k: K, adrnr: string) => k.personen.find((p) => p.adrnr === adrnr)!;
const zelle = (k: K, adrnr: string, monat = M) => wer(k, adrnr).zellen.find((z) => z.monat === monat)!;
const summe = (p: Pe, f: (z: Z) => number) => Math.round(p.zellen.reduce((s, z) => s + f(z), 0) * 100) / 100;
let flutlicht = 0, halle = 0, vorgang = 0;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values
    (${ANNA}, 'Anna', 'Aufschlag', '2020-01-01'), (${BEN}, 'Ben', 'Breakball', '2020-01-01'), (${HANS}, 'Hans', 'Helfer', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}), (${BEN}), (${HANS}) on conflict do nothing`;
  const [{ id: gruppe }] = await sql`insert into tco.kal_gruppen (name) values ('Vorstand') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${gruppe}, ${ANNA}, 'PräsidentIn'), (${gruppe}, ${BEN}, 'KassenwartIn')`;
  ok(await admin('POST', '/api/admin/users', { username: 'kp-anna', displayName: 'Anna Aufschlag', password: 'start-passwort', roles: ['MITGLIED'] }));
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${ANNA} from core.users where username = 'kp-anna'`;
  anna = client();
  ok(await anna('POST', '/api/auth/login', { username: 'kp-anna', password: 'start-passwort' }));
  ok(await anna('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' }));
});
after(async () => { await app?.close(); await sql.end(); });

test('leer: der Vorstand steht da, ohne Angebot und ohne Bedarf; Zeitraum ab Vormonat, 12 Monate', async () => {
  const k = await lesen();
  assert.deepEqual(k.personen.map((p) => p.name), ['Aufschlag, Anna', 'Breakball, Ben']);
  assert.equal(k.monate.length, 12);
  assert.equal(k.monate[0], monatPlus(M, -1));
  assert.equal(k.pauschale, 2);
  assert.deepEqual([zelle(k, ANNA).angebot, zelle(k, ANNA).last, zelle(k, ANNA).ampel], [null, 0, 'FREI']);
  assert.equal((await lesen(admin, `?von=${M}&monate=3`)).monate.length, 3);
});

test('Angebot: üblicher Wert und abweichender Monat; zurück auf den üblichen Wert', async () => {
  const naechster = monatPlus(M, 1);
  ok(await admin('PUT', `${V}/kapazitaet/angebot`, { adrnr: ANNA, standard: '10', monate: [{ monat: naechster, stunden: 0 }] }));
  let k = await lesen();
  assert.equal(wer(k, ANNA).standard, 10);
  assert.deepEqual([zelle(k, ANNA).angebot, zelle(k, ANNA).eigen], [10, false]);
  assert.deepEqual([zelle(k, ANNA, naechster).angebot, zelle(k, ANNA, naechster).eigen], [0, true]);
  assert.equal(k.summe.find((z) => z.monat === M)!.angebot, 10, 'Summe nur über Personen mit Angebot');
  ok(await admin('PUT', `${V}/kapazitaet/angebot`, { adrnr: ANNA, monate: [{ monat: naechster, stunden: null }] }));
  k = await lesen();
  assert.deepEqual([zelle(k, ANNA, naechster).angebot, zelle(k, ANNA, naechster).eigen], [10, false]);
  assert.equal((await admin('PUT', `${V}/kapazitaet/angebot`, { adrnr: ANNA, standard: 900 })).status, 400);
  assert.equal((await admin('PUT', `${V}/kapazitaet/angebot`, { adrnr: 'gibtsnicht', standard: 5 })).status, 400);
});

test('Aufgaben: Schätzung an der Aufgabe, sonst Pauschale; ohne Termin im laufenden Monat; erledigt fällt heraus', async () => {
  let r = await admin('POST', `${V}/aufgaben`, { titel: 'Sommerfest planen', adrnr: ANNA, faellig: H, aufwand_std: '6,5', benachrichtigen: false });
  ok(r);
  const fest = r.body.id as number;
  ok(await admin('POST', `${V}/aufgaben`, { titel: 'Bälle bestellen', adrnr: ANNA, benachrichtigen: false }));
  let k = await lesen();
  const a = wer(k, ANNA);
  assert.deepEqual([zelle(k, ANNA).bedarf, zelle(k, ANNA).last, zelle(k, ANNA).prozent, zelle(k, ANNA).ampel, zelle(k, ANNA).frei], [8.5, 8.5, 85, 'GELB', 1.5]);
  assert.deepEqual([a.offen, a.ohne_termin, a.pauschal, a.rest], [2, 1, 1, 8.5]);
  assert.deepEqual(a.posten.map((p) => [p.titel, p.quelle, p.rest]), [['Sommerfest planen', 'SCHAETZUNG', 6.5], ['Bälle bestellen', 'PAUSCHALE', 2]]);
  // Pauschale ändern wirkt sofort
  ok(await admin('PUT', `${V}/kapazitaet/pauschale`, { stunden: '4' }));
  k = await lesen();
  assert.deepEqual([k.pauschale, zelle(k, ANNA).last, zelle(k, ANNA).ampel], [4, 10.5, 'ROT']);
  // Schätzung ändern und Aufgabe erledigen
  const [s] = await sql`select titel, adrnr, faellig::text as faellig from tco.vs_schritte where id = ${fest}`;
  ok(await admin('PUT', `${V}/schritte/${fest}`, { titel: s.titel, adrnr: s.adrnr, faellig: s.faellig, aufwand_std: 3, benachrichtigen: false }));
  assert.equal(zelle(await lesen(), ANNA).last, 7);
  ok(await admin('PUT', `${V}/schritte/${fest}`, { titel: s.titel, adrnr: s.adrnr, faellig: s.faellig, benachrichtigen: false }));
  assert.equal(zelle(await lesen(), ANNA).last, 7, 'ohne Angabe bleibt die Schätzung');
  ok(await admin('POST', `${V}/schritte/${fest}/status`, { status: 'ERLEDIGT' }));
  k = await lesen();
  assert.deepEqual([zelle(k, ANNA).last, wer(k, ANNA).offen], [4, 1]);
  ok(await admin('PUT', `${V}/kapazitaet/pauschale`, { stunden: 2 }));
});

test('Projekt: Ressourcenplan über die Laufzeit des Vorgangs, bestätigte Stunden mindern den Rest, beantragt ist vorgemerkt', async () => {
  const bis = addTage(H, 40);
  [{ id: flutlicht }] = await sql`insert into tco.hh_projekt (projektnr, bezeichnung, beginn, ende, status) values ('P-1', 'Flutlicht', ${H}, ${bis}, 'UMSETZUNG') returning id`;
  [{ id: halle }] = await sql`insert into tco.hh_projekt (bezeichnung, beginn, ende, status) values ('Hallenboden', ${H}, ${bis}, 'BEANTRAGT') returning id`;
  ok(await admin('PUT', `${PJ}/${flutlicht}/planung`, {
    stundensatz: 40,
    vorgaenge: [{ key: 'a', bezeichnung: 'Masten setzen', dauer: 30, fertig: 0, adrnr: BEN, vorgaenger: [] }, { key: 'b', bezeichnung: 'Abnahme', dauer: 1, fertig: 0, adrnr: BEN, vorgaenger: [{ key: 'a', abstand: 0 }] }],
    arbeit: [{ vorgang: 'a', adrnr: BEN, name: 'Breakball, Ben', personen: 1, stunden: 12 }, { vorgang: 'a', adrnr: HANS, name: 'Helfer, Hans', personen: 1, stunden: 8 }, { adrnr: ANNA, name: 'Aufschlag, Anna', personen: 1, stunden: 5 }],
    material: [],
  }));
  [{ id: vorgang }] = await sql`select id from tco.vs_schritte where projekt_id = ${flutlicht} and titel = 'Masten setzen'`;
  ok(await admin('PUT', `${PJ}/${halle}/planung`, { stundensatz: 40, vorgaenge: [], arbeit: [{ adrnr: BEN, name: 'Breakball, Ben', personen: 1, stunden: 20 }], material: [] }));
  let k = await lesen();
  let b = wer(k, BEN);
  // Ben: 12 h Ressourcenplan am Vorgang + Abnahme ohne Plan mit Pauschale 2 h; Hallenboden 20 h nur vorgemerkt
  assert.deepEqual(b.posten.map((p) => [p.titel, p.quelle, p.rest, p.vorgemerkt]).sort(), [['Abnahme', 'PAUSCHALE', 2, false], ['Arbeitseinsatz ohne Vorgang', 'RESSOURCENPLAN', 20, true], ['Masten setzen', 'RESSOURCENPLAN', 12, false]]);
  assert.deepEqual([summe(b, (z) => z.bedarf), summe(b, (z) => z.vorgemerkt), b.rest], [14, 20, 14]);
  assert.ok(!k.personen.some((p) => p.adrnr === HANS), 'Helfer stehen nicht in der Gesamtsicht');
  assert.equal(summe(wer(k, ANNA), (z) => z.bedarf), 7, 'Anna: 5 h Projekt ohne Vorgang + 2 h Aufgabe');
  // 5 Stunden bestätigt, 1,5 gemeldet: Rest 7, Ist 5 im laufenden Monat – die Belastung bleibt 14
  await sql`insert into tco.hh_projekt_zeit (projekt_id, vorgang_id, adrnr, name, datum, stunden, status) values
    (${flutlicht}, ${vorgang}, ${BEN}, 'Breakball, Ben', ${H}, 5, 'BESTAETIGT'), (${flutlicht}, ${vorgang}, ${BEN}, 'Breakball, Ben', ${H}, 1.5, 'GEMELDET')`;
  k = await lesen();
  b = wer(k, BEN);
  assert.deepEqual([b.posten.find((p) => p.titel === 'Masten setzen')!.rest, zelle(k, BEN).ist, zelle(k, BEN).gemeldet, summe(b, (z) => z.last)], [7, 5, 1.5, 14]);
  // Projekt genehmigt: aus vorgemerkt wird Bedarf
  await sql`update tco.hh_projekt set status = 'GENEHMIGT' where id = ${halle}`;
  b = wer(await lesen(), BEN);
  assert.deepEqual([summe(b, (z) => z.vorgemerkt), summe(b, (z) => z.last)], [0, 34]);
  await sql`update tco.hh_projekt set status = 'BEANTRAGT' where id = ${halle}`;
  // Vorgang erledigt: sein Rest entfällt, das Ist bleibt
  ok(await admin('POST', `${V}/schritte/${vorgang}/status`, { status: 'ERLEDIGT' }));
  b = wer(await lesen(), BEN);
  assert.deepEqual([summe(b, (z) => z.bedarf), summe(b, (z) => z.ist)], [2, 5]);
});

test('Sicht im Projekt: eingeplante Personen (auch Helfer) mit Anteil des Projekts; ohne Vorstandsrecht nur die Posten des Projekts', async () => {
  let r = await admin('GET', `${PJ}/${flutlicht}/kapazitaet`);
  ok(r);
  let k = r.body as K;
  assert.deepEqual(k.personen.map((p) => [p.name, p.vorstand]), [['Aufschlag, Anna', true], ['Breakball, Ben', true], ['Helfer, Hans', false]]);
  assert.deepEqual([k.projekt!.id, k.projekt!.zaehlt, k.alles], [flutlicht, true, true]);
  const a = wer(k, ANNA);
  assert.deepEqual([summe(a, (z) => z.projekt ?? 0), summe(a, (z) => z.last)], [5, 7]);
  assert.equal(a.posten.length, 2, 'mit Vorstandsrecht alle Posten');
  assert.equal(summe(wer(k, HANS), (z) => z.projekt ?? 0), 0, 'sein Vorgang ist erledigt – kein Bedarf mehr');
  // Benutzer nur mit Projekt-Recht
  ok(await admin('POST', '/api/admin/roles', { id: 'PJ_LESER', name: 'Projekte lesen', permissions: ['tco.projekte:display'] }));
  await sql`insert into core.user_roles (user_id, role_id) select id, 'PJ_LESER' from core.users where username = 'kp-anna'`;
  assert.equal((await anna('GET', `${V}/kapazitaet`)).status, 403);
  r = await anna('GET', `${PJ}/${flutlicht}/kapazitaet`);
  ok(r);
  k = r.body as K;
  assert.deepEqual([k.alles, k.pflege, k.mein], [false, false, null]);
  assert.deepEqual(wer(k, ANNA).posten.map((p) => p.projekt?.id), [flutlicht]);
  assert.equal(summe(wer(k, ANNA), (z) => z.last), 7, 'die Gesamtbelastung bleibt sichtbar – als Zahl');
  assert.equal((await admin('GET', `${PJ}/999999/kapazitaet`)).status, 404);
});

test('Rechte: das eigene Angebot pflegt jede Person selbst, fremdes und die Pauschale nur die Pflege', async () => {
  ok(await admin('POST', '/api/admin/roles', { id: 'VS_LESER', name: 'Vorstand lesen', permissions: ['tco.vorstand:display'] }));
  await sql`insert into core.user_roles (user_id, role_id) select id, 'VS_LESER' from core.users where username = 'kp-anna'`;
  const k = await lesen(anna);
  assert.deepEqual([k.pflege, k.mein], [false, ANNA]);
  ok(await anna('PUT', `${V}/kapazitaet/angebot`, { adrnr: ANNA, standard: 12 }));
  assert.equal(wer(await lesen(anna), ANNA).standard, 12);
  assert.equal((await anna('PUT', `${V}/kapazitaet/angebot`, { adrnr: BEN, standard: 12 })).status, 403);
  assert.equal((await anna('PUT', `${V}/kapazitaet/pauschale`, { stunden: 1 })).status, 403);
  ok(await anna('PUT', `${V}/kapazitaet/angebot`, { adrnr: ANNA, standard: null }));
  assert.equal(wer(await lesen(anna), ANNA).standard, null);
});
