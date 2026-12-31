/**
 * Club-Tour: Tour-Spieler (einer je Mitglied, Startguthaben, Name eindeutig), Steigern und Skills, Trainingspunkte mit
 * Deckel, Anmeldung, Auslosung mit Computergegnern, eine ganze Turnierwoche mit vorgestellter Uhr (Spiele verkürzt auf
 * Tiebreak), Punkte und Rangliste, Kraft und Form, Pflege, Rechte, Anstoß aus der Oberfläche und Job.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ausspielen, type DuellOpt } from '../../modules/tco/web/tennis/tour/duell.js';
import { planPassung, planTipp } from '../../modules/tco/web/tennis/tour/plan.js';
import { PLAN_IDS, type PlanId, type Profil } from '../../modules/tco/web/tennis/logik/spieler.js';
import { PUNKTE, RUNDEN_NAME, achsenVon, cpuAussehen, neuerSpieler, punkteFuer, setzOrdnung, staerkenSchwaechen, type TourSpieler } from '../../modules/tco/web/tennis/tour/regeln.js';
import { CPU_NAMEN, aussehenSchema, berlinTag, berlinZeit, kostenBis, namePruefen, neuPruefen, wocheVon } from '../../modules/tco/server/tour/regeln.js';
import { TCO_JOBS } from '../../modules/tco/server/jobs.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { pushTransport } = await import('../src/lib/push.js');
const { entschluesseln } = await import('../src/lib/webpush.js');
const { lauf, tableau, tourRuhe, tourStellen } = await import('../../modules/tco/server/tour/ablauf.js');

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
type Client = ReturnType<typeof client>;
const admin = client();
const T = '/api/m/tco/tour';
async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}

// ---------- Uhr: Die Tour beginnt am Samstag, 02.01.2027; gespielt wird das Turnier der Woche ab Montag, 04.01.2027 ----------
const B = (tag: string, stunde: number, minute = 0) => new Date(berlinZeit(tag, stunde).getTime() + minute * 60000);
let zeit = B('2027-01-02', 10);
const WOCHE = '2027-01-04';

const MITGLIEDER: [string, string, string, string][] = [['anna', '0000000801', 'Anna', 'Aufschlag'], ['ben', '0000000802', 'Ben', 'Beispiel'], ['cora', '0000000803', 'Cora', 'Cross']];
let anna: Client, ben: Client, cora: Client, dora: Client, carl: Client, vera: Client;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  tourStellen({ uhr: () => zeit, format: 'tiebreak', faul: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into core.roles (id, name, description) values ('TOUR', 'Club-Tour', 'darf mitspielen'), ('TOURPFLEGE', 'Club-Tour Pflege', 'darf Namen ändern') on conflict do nothing`;
  await sql`insert into core.role_permissions (role_id, permission) values ('TOUR', 'tco.tour:edit'), ('TOURPFLEGE', 'tco.tour:edit'), ('TOURPFLEGE', 'tco.tour:pflege') on conflict do nothing`;
  for (const [u, rollen] of [['anna', ['TOUR']], ['ben', ['TOUR']], ['cora', ['TOUR']], ['dora', ['TOUR']], ['carl', ['MITGLIED']], ['vera', ['TOURPFLEGE']]] as const) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: rollen })).status, 200);
  }
  for (const [u, adrnr, vorname, nachname] of MITGLIEDER) {
    await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${adrnr}, ${vorname}, ${nachname}, '2020-01-01')`;
    await sql`insert into tco.mitgliedera (adrnr) values (${adrnr}) on conflict do nothing`;
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${adrnr} from core.users where username = ${u}`;
  }
  [anna, ben, cora, dora, carl, vera] = [await anmelden('anna'), await anmelden('ben'), await anmelden('cora'), await anmelden('dora'), await anmelden('carl'), await anmelden('vera')];
});
after(async () => { await tourRuhe(); await app?.close(); await sql.end(); });

// ---------- Push: abgefangen und entschlüsselt ----------
/** ein Handy, wie es der Browser anmeldet – mit dem privaten Schlüssel zum Mitlesen */
function handy(name: string) {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const keys = { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') };
  return { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys, privat: ecdh.getPrivateKey().toString('base64url'), name };
}
const HANDYS = [handy('anna'), handy('ben')];
const post: { an: string; titel: string; text: string; pfad: string; art: string }[] = [];
pushTransport(async (a) => {
  const g = HANDYS.find((x) => x.endpoint === a.endpoint)!;
  post.push({ an: g.name, ...JSON.parse(String(entschluesseln(a.rumpf, { p256dh: g.keys.p256dh, auth: g.keys.auth, privat: g.privat }))) });
  return 201;
});
const pushRuhe = () => new Promise((r) => { setTimeout(r, 300); });
const handyAn = async (wer: Client, name: string) => { const { privat: _p, ...g } = HANDYS.find((x) => x.name === name)!; assert.equal((await wer('POST', '/api/push/geraet', g)).status, 200); };

const spieler = (name: string, werte: Partial<TourSpieler['werte']> = {}, mehr: Partial<TourSpieler> = {}): TourSpieler => {
  const s = neuerSpieler(name);
  return { ...s, ...mehr, werte: { ...s.werte, ...werte } };
};
const ANNA = spieler('Anna Ass', { aufschlag: 12, vorhand: 14, tempo: 10 }, { zuege: ['ehrgeizig'], hand: 'links' });

test('Regeln ohne Datenbank: Berliner Uhr, Startguthaben, Namen, Setzung', () => {
  assert.equal(berlinZeit('2027-01-04').toISOString(), '2027-01-04T19:00:00.000Z', 'Winterzeit');
  assert.equal(berlinZeit('2027-07-05').toISOString(), '2027-07-05T18:00:00.000Z', 'Sommerzeit');
  assert.equal(wocheVon(new Date('2027-01-03T23:30:00Z')), '2027-01-04', 'Montag 00:30 in Berlin zählt schon zur neuen Woche');
  assert.equal(berlinTag(new Date('2027-01-03T22:59:00Z')), '2027-01-03');
  assert.deepEqual([kostenBis(8), kostenBis(12), kostenBis(14), kostenBis(17)], [0, 4, 8, 15]);
  assert.deepEqual(neuPruefen(ANNA), { rest: 26 });
  assert.ok('fehler' in neuPruefen(spieler('Zu Viel', { aufschlag: 20, vorhand: 20, tempo: 20 })));
  assert.deepEqual(namePruefen('  Mia   Muster '), { name: 'Mia Muster' });
  for (const n of ['ab', 'x'.repeat(25), 'Theo Topspin', 'theo topspin', 'CPU', 'Mia <b>', 'A.r.s.c.h Geige']) assert.ok('fehler' in namePruefen(n), n);
  assert.equal(CPU_NAMEN.length, 32);
  // 8er-Feld: zwei Gesetzte (nur wer Punkte hat), Nr. 1 oben, Nr. 2 in der anderen Hälfte; alle acht stehen im Tableau
  const feld = Array.from({ length: 8 }, (_, i) => ({ spieler: `${i}`, cpu: null, name: `S${i}`, punkte: [0, 500, 0, 90, 250, 0, 0, 10][i], gesetzt: null }));
  const t = tableau(feld, 8, () => 0.42);
  assert.deepEqual(t.map((x) => x.name).sort(), feld.map((x) => x.name).sort());
  assert.deepEqual(t.filter((x) => x.gesetzt).map((x) => [x.name, x.gesetzt]).sort(), [['S1', 1], ['S4', 2]]);
  assert.equal(t[0].name, 'S1');
  assert.ok(t.findIndex((x) => x.name === 'S4') >= 4);
  assert.deepEqual(setzOrdnung(8), [0, 7, 3, 4, 1, 6, 2, 5]);
  assert.equal(tableau(feld.map((x) => ({ ...x, punkte: 0 })), 8, () => 0.1).filter((x) => x.gesetzt).length, 0, 'ohne Punkte wird niemand gesetzt');
});

test('Rechte: nur mit tco.tour:edit, Pflege nur mit tco.tour:pflege', async () => {
  assert.equal((await client()('GET', T)).status, 401);
  for (const pfad of ['', '/turniere', '/rangliste', '/turnier/1', '/spiel/1']) assert.equal((await carl('GET', T + pfad)).status, 403, `Mitglied ohne Recht: ${pfad}`);
  assert.equal((await carl('PUT', `${T}/spieler`, { spieler: ANNA })).status, 403);
  assert.equal((await anna('PUT', `${T}/pflege/name`, { mitglied_id: '0000000802', name: 'Fremd' })).status, 403);
  assert.equal((await anna('GET', `${T}/pflege/spieler`)).status, 403);
  assert.deepEqual((await sql`select permission from core.role_permissions where role_id = 'MITGLIED' and permission like 'tco.tour:%'`).length, 0, 'nicht in der Rolle MITGLIED');
});

test('Tour-Spieler anlegen: Startguthaben, ein Spieler je Mitglied, ohne Mitglied abgelehnt, Name eindeutig', async () => {
  let r = await anna('GET', T);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.mitglied, r.body.spieler, r.body.rang, r.body.meinSpiel, r.body.turnier], [true, null, null, null, null]);
  assert.deepEqual([r.body.naechstes.id, r.body.naechstes.status, r.body.naechstes.woche, r.body.naechstes.kategorie], [null, 'geplant', WOCHE, 1000]);
  // ohne zugeordnetes Mitglied
  r = await dora('GET', T);
  assert.deepEqual([r.status, r.body.mitglied, r.body.spieler], [200, false, null]);
  r = await dora('PUT', `${T}/spieler`, { spieler: spieler('Dora Draussen') });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /kein Mitglied zugeordnet/);
  // ungültig: über dem Startguthaben, unter dem Startwert, Skills, vier Züge, gesperrter Name
  const viel = Object.fromEntries(Object.keys(ANNA.werte).map((w) => [w, 12]));
  for (const [s, grund] of [
    [spieler('Anna Ass', viel), 'Startguthaben'], [spieler('Anna Ass', { volley: 7 }), 'unter Startwert'], [{ ...ANNA, skills: ['aufschlag.start'] }, 'Skills'],
    [{ ...ANNA, zuege: ['ehrgeizig', 'ruhig', 'erholt', 'kaempfer'] }, 'vier Züge'], [{ ...ANNA, name: 'Vera Volley' }, 'CPU-Name'], [{ ...ANNA, name: 'Al' }, 'zu kurz'],
    [{ ...ANNA, aussehen: { ...ANNA.aussehen, frisur: 'irokese' } }, 'Frisur'],
  ] as const) assert.equal((await anna('PUT', `${T}/spieler`, { spieler: s })).status, 400, grund);
  r = await anna('PUT', `${T}/spieler`, { spieler: ANNA });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await anna('GET', T);
  assert.deepEqual([r.body.spieler.name, r.body.spieler.hand, r.body.spieler.werte.vorhand, r.body.punkteFrei, r.body.kraft, r.body.form], ['Anna Ass', 'links', 14, 26, 100, 0]);
  // Name eindeutig ohne Groß/Klein
  r = await ben('PUT', `${T}/spieler`, { spieler: spieler('anna ASS') });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /gibt es schon/);
  // Ben gibt genau das Startguthaben aus
  const zehn = Object.fromEntries(Object.keys(ANNA.werte).slice(0, 10).map((w) => [w, 12]));
  assert.equal((await ben('PUT', `${T}/spieler`, { spieler: spieler('Ben Break-Ball', zehn) })).status, 200);
  assert.equal((await ben('GET', T)).body.punkteFrei, 0);
  assert.equal((await cora('PUT', `${T}/spieler`, { spieler: spieler('Cora Cross') })).status, 200);
  // später: nur Name und Aussehen – Werte, Hand, Züge und Skills bleiben
  r = await anna('PUT', `${T}/spieler`, { spieler: { ...spieler('Anna Aufsteigerin', { aufschlag: 20, volley: 20 }), hand: 'rechts', skills: ['netz.start'], aussehen: { ...ANNA.aussehen, frisur: 'zopf', outfit: 'rot' } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const s = (await anna('GET', T)).body;
  assert.deepEqual([s.spieler.name, s.spieler.aussehen.frisur, s.spieler.aussehen.outfit, s.spieler.hand, s.spieler.werte.aufschlag, s.spieler.werte.volley, s.spieler.skills, s.spieler.zuege, s.punkteFrei],
    ['Anna Aufsteigerin', 'zopf', 'rot', 'links', 12, 8, [], ['ehrgeizig'], 26]);
  assert.equal((await ben('PUT', `${T}/spieler`, { spieler: spieler('ANNA AUFSTEIGERIN') })).status, 400, 'auch beim Umbenennen eindeutig');
  assert.deepEqual((await sql`select adrnr, name from tco.tour_spieler order by adrnr`).map((x) => [x.adrnr, x.name]),
    [['0000000801', 'Anna Aufsteigerin'], ['0000000802', 'Ben Break-Ball'], ['0000000803', 'Cora Cross']], 'ein Spieler je Mitglied');
  // Änderungsbeleg nur für Anlage und Name
  const belege = await sql`select change_ind, count(*)::int as n from core.change_header where object_type = 'TOUR_SPIELER' group by 1 order by 1`;
  assert.deepEqual(belege.map((b) => [b.change_ind, b.n]), [['I', 3], ['U', 1]]);
});

test('Steigern und Skills: kosten Trainingspunkte, Skill nur nach dem Vorgänger', async () => {
  let r = await anna('POST', `${T}/steigern`, { wert: 'aufschlag' });
  assert.deepEqual([r.status, r.body.spieler.werte.aufschlag, r.body.punkteFrei], [200, 13, 24], 'Stufe 12 → 13 kostet 2');
  assert.equal((await anna('POST', `${T}/steigern`, { wert: 'zauberei' })).status, 400);
  r = await ben('POST', `${T}/steigern`, { wert: 'nerven' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /brauchst du 1 Trainingspunkt – du hast 0/);
  assert.equal((await anna('POST', `${T}/skill`, { id: 'aufschlag.l2' })).status, 400, 'Vorgänger fehlt');
  assert.equal((await anna('POST', `${T}/skill`, { id: 'gibt.es.nicht' })).status, 400);
  r = await anna('POST', `${T}/skill`, { id: 'aufschlag.start' });
  assert.deepEqual([r.status, r.body.spieler.skills, r.body.punkteFrei], [200, ['aufschlag.start'], 23]);
  assert.equal((await anna('POST', `${T}/skill`, { id: 'aufschlag.start' })).status, 400, 'schon freigeschaltet');
  assert.equal((await ben('POST', `${T}/skill`, { id: 'netz.start' })).status, 400, 'ohne Punkte');
  assert.equal((await dora('POST', `${T}/steigern`, { wert: 'volley' })).status, 400, 'ohne Mitglied');
});

test('Trainingspunkte: ab zwei Sternen, je Übung einer pro Tag, höchstens sechs je Woche', async () => {
  const melde = async (c: Client, uebung: string, sterne: number) => (await c('POST', `${T}/training`, { uebung, sterne })).body;
  assert.deepEqual(await melde(anna, 'cross', 2), { punkt: true, gesammelt: 1 });
  assert.deepEqual(await melde(anna, 'cross', 3), { punkt: false, gesammelt: 1 }, 'dieselbe Übung am selben Tag');
  assert.deepEqual(await melde(anna, 'kurz', 1), { punkt: false, gesammelt: 1 }, 'ein Stern reicht nicht');
  assert.equal((await anna('POST', `${T}/training`, { uebung: 'erfunden', sterne: 3 })).status, 400);
  assert.equal((await anna('POST', `${T}/training`, { uebung: 'kurz', sterne: 9 })).status, 400);
  for (const [i, u] of ['kurz', 'not', 'passier', 'volley', 'stopp'].entries()) assert.deepEqual(await melde(anna, u, 3), { punkt: true, gesammelt: i + 2 });
  assert.deepEqual(await melde(anna, 'aufschlag', 3), { punkt: false, gesammelt: 6 }, 'Deckel');
  let r = (await anna('GET', T)).body;
  assert.deepEqual([r.woche, r.punkteFrei], [{ gesammelt: 6, hoechstens: 6 }, 23 + 6 + 1], 'sechs Punkte, „Ehrgeizig“ bringt mit dem sechsten einen dazu');
  assert.deepEqual(await melde(dora, 'cross', 3), { punkt: false, gesammelt: 0 }, 'ohne Mitglied kein Punkt, kein Fehler');
  // neue Woche (Montag, vor dem Meldeschluss)
  zeit = B(WOCHE, 9);
  assert.deepEqual(await melde(anna, 'cross', 2), { punkt: true, gesammelt: 1 });
  r = (await anna('GET', T)).body;
  assert.deepEqual([r.woche.gesammelt, r.punkteFrei], [1, 31]);
  zeit = B('2027-01-02', 11);
});

let turnier = '';
test('Anmeldung: Turnier der Woche, Plan ändern, abmelden, Meldeschluss', async () => {
  assert.deepEqual(await lauf(zeit), { angelegt: 1, ausgelost: 0, gerechnet: 0, fertig: 0, echt: 0 }, 'laufende Woche ist schon vorbei: nur das Turnier der nächsten Woche');
  assert.deepEqual(await lauf(zeit), { angelegt: 0, ausgelost: 0, gerechnet: 0, fertig: 0, echt: 0 }, 'idempotent');
  let r = await anna('GET', T);
  const n = r.body.naechstes;
  turnier = n.id;
  assert.deepEqual([n.woche, n.name, n.kategorie, n.status, n.feld, n.gemeldet, n.ichGemeldet, n.meinPlan, n.meldeschluss], [WOCHE, 'Monte Schaumberg Masters', 1000, 'anmeldung', 8, 0, false, null, '2027-01-04T19:00:00.000Z']);
  r = await anna('GET', `${T}/turniere`);
  assert.deepEqual(r.body.map((t: { woche: string; status: string; id: string | null }) => [t.woche, t.status, t.id !== null]).slice(0, 3),
    [[WOCHE, 'anmeldung', true], ['2027-01-11', 'geplant', false], ['2027-01-18', 'geplant', false]]);
  assert.equal(r.body.length, 8, 'die laufende Woche hat kein Turnier mehr: nächste Woche und sieben geplante');
  const M = `${T}/turnier/${turnier}/meldung`;
  assert.equal((await anna('POST', M, { plan: 'zaubern' })).status, 400);
  assert.equal((await dora('POST', M, { plan: 'netz' })).status, 400, 'ohne Mitglied');
  r = await anna('POST', M, { plan: 'netz' });
  assert.deepEqual([r.status, r.body.turnier.gemeldet, r.body.turnier.ichGemeldet, r.body.turnier.meinPlan], [200, 1, true, 'netz']);
  assert.equal((await ben('POST', M, { plan: 'sicher' })).status, 200);
  assert.equal((await ben('POST', M, { plan: 'tempo' })).status, 200, 'Plan ändern');
  assert.equal((await cora('POST', M, { plan: 'variation' })).status, 200);
  assert.equal((await cora('DELETE', M)).status, 200);
  r = await ben('GET', `${T}/turnier/${turnier}`);
  assert.deepEqual([r.body.gemeldet, r.body.meinPlan, r.body.status, r.body.runden, r.body.spiele], [2, 'tempo', 'anmeldung', 3, []]);
  // schon vor der Auslosung: wer gemeldet ist – mit Stärke, aber ohne den Matchplan
  assert.deepEqual(r.body.teilnehmer.map((x: { name: string }) => x.name).sort(), ['Anna Aufsteigerin', 'Ben Break-Ball']);
  assert.deepEqual(Object.keys(r.body.teilnehmer[0]).sort(), ['cpu', 'gesetzt', 'ich', 'kurve', 'name', 'sterne', 'wer']);
  assert.equal((await anna('POST', `${T}/turnier/999999/meldung`, { plan: 'netz' })).status, 404);
  // Meldeschluss: Montag 20:00
  zeit = B(WOCHE, 20, 1);
  r = await cora('POST', M, { plan: 'netz' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /geschlossen/);
  assert.equal((await ben('DELETE', M)).status, 400);
});

interface Spiel { id: string; runde: number; pos: number; termin: string; status: string; a: { name: string; cpu: boolean; ich: boolean } | null; b: { name: string; cpu: boolean; ich: boolean } | null; saetze: [number, number][] | null; sieger: 0 | 1 | null }
test('Auslosung: 8er-Feld, sechs Computergegner, Termine am Abend, idempotent', async () => {
  // Push zum nächsten Gegner: ohne Abwahl an, einzeln abschaltbar – Ben schaltet ihn aus
  await handyAn(anna, 'anna'); await handyAn(ben, 'ben');
  assert.equal((await anna('GET', '/api/push')).body.arten.find((a: { id: string }) => a.id === 'tco:TOUR_GEGNER').an, true);
  assert.ok(!(await carl('GET', '/api/push')).body.arten.some((a: { id: string }) => a.id === 'tco:TOUR_GEGNER'), 'nur mit dem Recht Club-Tour');
  assert.equal((await ben('PUT', '/api/push/arten', { aus: ['tco:TOUR_GEGNER'] })).status, 200);
  assert.deepEqual(await lauf(zeit), { angelegt: 1, ausgelost: 1, gerechnet: 0, fertig: 0, echt: 0 }, 'auslosen und das Turnier der Folgewoche anlegen');
  assert.deepEqual(await lauf(zeit), { angelegt: 0, ausgelost: 0, gerechnet: 0, fertig: 0, echt: 0 });
  const r = await anna('GET', `${T}/turnier/${turnier}`);
  assert.deepEqual([r.body.status, r.body.feld, r.body.runden, r.body.spiele.length, r.body.sieger], ['laeuft', 8, 3, 7, null]);
  const spiele = r.body.spiele as Spiel[], erste = spiele.filter((s) => s.runde === 0), seiten = erste.flatMap((s) => [s.a!, s.b!]);
  assert.equal(seiten.length, 8);
  assert.equal(new Set(seiten.map((s) => s.name)).size, 8, 'jeder steht einmal im Tableau');
  assert.deepEqual(seiten.filter((s) => !s.cpu).map((s) => s.name).sort(), ['Anna Aufsteigerin', 'Ben Break-Ball']);
  assert.ok(seiten.filter((s) => s.cpu).every((s) => CPU_NAMEN.includes(s.name)));
  assert.equal(seiten.filter((s) => s.ich).length, 1);
  assert.deepEqual([...new Set(erste.map((s) => s.termin))], ['2027-01-07T19:00:00.000Z'], 'Viertelfinale Donnerstag 20:00');
  assert.deepEqual(spiele.filter((s) => s.runde > 0).map((s) => [s.runde, s.pos, s.termin, s.a, s.b, s.status]),
    [[1, 0, '2027-01-09T19:00:00.000Z', null, null, 'offen'], [1, 1, '2027-01-09T19:00:00.000Z', null, null, 'offen'], [2, 0, '2027-01-10T19:00:00.000Z', null, null, 'offen']]);
  const mein = (await anna('GET', T)).body;
  assert.deepEqual([mein.turnier.id, mein.turnier.status, mein.naechstes.status, mein.naechstes.woche, mein.meinSpiel.runde, mein.meinSpiel.status], [turnier, 'laeuft', 'anmeldung', '2027-01-11', 0, 'offen']);
  // genau eine Nachricht an Anna (der Lauf ging zweimal), keine an Ben (abgeschaltet)
  await pushRuhe();
  assert.deepEqual(post.map((p) => [p.an, p.art, p.titel, p.pfad]), [['anna', 'tco:TOUR_GEGNER', 'Club-Tour: Dein nächster Gegner steht fest', '/tco/tour']]);
  const geg = mein.meinSpiel.a.ich ? mein.meinSpiel.b : mein.meinSpiel.a;
  assert.equal(post[0].text, `${geg.name}${geg.cpu ? ' (Computer)' : ''}, Viertelfinale am Donnerstag, 07.01., 20:00 Uhr, ${mein.turnier.name}. Passt dein Matchplan?`);
  assert.equal((await ben('PUT', '/api/push/arten', { aus: [] })).status, 200);
  post.length = 0;
  // vor dem eigenen Spiel: Plan aus der Meldung, Tipp gegen genau diesen Gegner; Ändern geht auch noch beim Turnier
  assert.equal(mein.vorbereitung.plan, 'netz');
  assert.deepEqual(Object.keys(mein.vorbereitung.tipp).sort(), ['grund', 'klar', 'plan']);
  assert.equal((await anna('POST', `${T}/turnier/${turnier}/meldung`, { plan: 'tempo' })).status, 200);
  const P = `${T}/spiel/${mein.meinSpiel.id}/plan`;
  assert.equal((await anna('POST', P, { plan: 'zaubern' })).status, 400);
  assert.equal((await anna('POST', `${T}/spiel/999999/plan`, { plan: 'netz' })).status, 404);
  assert.equal((await cora('POST', P, { plan: 'netz' })).status, 400, 'fremdes Spiel');
  assert.equal((await dora('POST', P, { plan: 'netz' })).status, 400, 'ohne Mitglied');
  assert.equal((await anna('POST', `${T}/spiel/${spiele.find((s) => s.runde === 2)!.id}/plan`, { plan: 'netz' })).status, 400, 'das Finale ist noch nicht ihr Spiel');
  // alle Pläne sind speicherbar (Prüfregel der Datenbank)
  for (const plan of [...PLAN_IDS, 'aufschlagNetz']) {
    const x = await anna('POST', P, { plan });
    assert.deepEqual([x.status, x.body.vorbereitung?.plan], [200, plan]);
  }
  assert.equal((await anna('GET', T)).body.turnier.meinPlan, 'aufschlagNetz', 'Meldung und Spiel zeigen denselben Plan');
  // das Spiel verrät vor dem Beginn keine Eingaben
  const g = (await anna('GET', `${T}/spiel/${mein.meinSpiel.id}`)).body;
  assert.deepEqual([g.status, g.duell, g.ergebnis, g.runde, g.turnier.id], ['offen', null, null, 0, turnier]);
  assert.ok(g.namen.includes('Anna Aufsteigerin'));
  // beide Seiten haben ein Aussehen: der Tour-Spieler sein eigenes, ein Computergegner das aus seinem Namen
  assert.equal(g.aussehen.filter(Boolean).length, 2);
  const gegner = g.namen.findIndex((n: string) => n !== 'Anna Aufsteigerin');
  if (CPU_NAMEN.includes(g.namen[gegner])) assert.deepEqual(g.aussehen[gegner], cpuAussehen(g.namen[gegner]));
});

test('Turnierwoche: Spiele einfrieren und rechnen, Nachspielen ergibt dasselbe, Sieger weiter, Punkte, Kraft und Form', async () => {
  const meinId = (await anna('GET', T)).body.meinSpiel.id as string;
  // Donnerstag 20:05 – Spielbeginn: Eingaben eingefroren (mit dem zuletzt gewählten Plan), Ergebnis noch nicht da
  zeit = B('2027-01-07', 20, 5);
  let g = (await anna('GET', `${T}/spiel/${meinId}`)).body;
  assert.deepEqual([g.status, g.ergebnis], ['laeuft', null]);
  const duell = g.duell as DuellOpt, ich = g.namen.indexOf('Anna Aufsteigerin');
  assert.deepEqual([duell.belag, duell.format, duell.profile[ich].name, duell.profile[ich].plan, duell.profile[ich].hand], ['hart', 'tiebreak', 'Anna Aufsteigerin', 'aufschlagNetz', 'links']);
  assert.equal((await anna('POST', `${T}/spiel/${meinId}/plan`, { plan: 'netz' })).status, 400, 'nach dem Beginn nur noch live');
  assert.equal((await anna('GET', T)).body.vorbereitung, null);
  assert.deepEqual(await lauf(zeit), { angelegt: 0, ausgelost: 0, gerechnet: 4, fertig: 0, echt: 0 });
  assert.deepEqual(await lauf(zeit), { angelegt: 0, ausgelost: 0, gerechnet: 0, fertig: 0, echt: 0 }, 'idempotent');
  g = (await anna('GET', `${T}/spiel/${meinId}`)).body;
  assert.deepEqual(g.duell, duell, 'Eingaben bleiben eingefroren');
  assert.deepEqual(await ausspielen(duell), g.ergebnis, 'das Nachspielen im Browser ergibt dasselbe Ergebnis');
  // im Tableau läuft das Spiel noch: kein Ergebnis, nächste Runde noch leer, Rangliste verrät nichts
  let t = (await anna('GET', `${T}/turnier/${turnier}`)).body;
  assert.ok((t.spiele as Spiel[]).filter((s) => s.runde === 0).every((s) => s.status === 'laeuft' && s.saetze === null && s.sieger === null));
  assert.ok((t.spiele as Spiel[]).filter((s) => s.runde === 1).every((s) => s.a === null && s.b === null));
  assert.deepEqual((await anna('GET', `${T}/rangliste`)).body, []);
  // wer schon weiter ist, erfährt es auch über den Matchplan der nächsten Runde nicht
  for (const s of (t.spiele as Spiel[]).filter((x) => x.runde === 1)) assert.equal((await anna('POST', `${T}/spiel/${s.id}/plan`, { plan: 'netz' })).status, 400);
  // auch Profil und Formkurve schweigen, solange das Spiel läuft (gerechnet ist es schon)
  for (const x of t.teilnehmer as { wer: string; kurve: boolean[] }[]) {
    const p = (await anna('GET', `${T}/profil/${encodeURIComponent(x.wer)}`)).body;
    assert.deepEqual([x.kurve, p.bilanz, p.spiele, p.vergleich?.spiele ?? []], [[], [0, 0], [], []], x.wer);
  }
  assert.equal((await anna('GET', T)).body.meinSpiel.id, meinId);
  await pushRuhe();
  assert.equal(post.length, 0, 'keine Nachricht, solange das Ergebnis geheim ist');
  // 30 Minuten nach dem Termin steht es im Tableau
  zeit = B('2027-01-07', 20, 31);
  assert.deepEqual(await lauf(zeit), { angelegt: 0, ausgelost: 0, gerechnet: 0, fertig: 0, echt: 0 });
  t = (await anna('GET', `${T}/turnier/${turnier}`)).body;
  const erste = (t.spiele as Spiel[]).filter((s) => s.runde === 0), zweite = (t.spiele as Spiel[]).filter((s) => s.runde === 1);
  assert.ok(erste.every((s) => s.status === 'fertig' && s.saetze!.length === 1 && s.sieger !== null));
  assert.deepEqual(zweite.flatMap((s) => [s.a!.name, s.b!.name]), erste.map((s) => (s.sieger === 0 ? s.a!.name : s.b!.name)), 'Sieger stehen in der nächsten Runde');
  // Kraft und Form der beiden Tour-Spieler; Verlierer der ersten Runde: 0 Punkte, aber ein gewertetes Turnier
  const stand = await sql`select s.name, s.kraft, s.form, (select p.punkte from tco.tour_punkte p where p.spieler_id = s.id) as punkte,
                                 exists (select 1 from tco.tour_spiele g where g.runde = 1 and (g.a_spieler = s.id or g.b_spieler = s.id)) as weiter
                            from tco.tour_spieler s where s.name <> 'Cora Cross' order by s.name`;
  for (const s of stand) {
    assert.ok(s.kraft < 100 && s.kraft >= 70, `${s.name}: Kraft ${s.kraft}`);
    assert.equal(s.form, s.weiter ? 2 : -1.5, `${s.name}: Form`);
    assert.equal(s.punkte, s.weiter ? null : 0, `${s.name}: Punkte`);
  }
  // wer weiter ist, erfährt seinen Gegner im Halbfinale – genau einmal; wer ausgeschieden ist, bekommt nichts
  await lauf(zeit);
  await pushRuhe();
  assert.deepEqual(post.map((p) => p.an).sort(), stand.filter((s) => s.weiter).map((s) => (s.name === 'Anna Aufsteigerin' ? 'anna' : 'ben')).sort());
  assert.ok(post.every((p) => p.text.includes('Halbfinale am Samstag, 09.01., 20:00 Uhr')));
  post.length = 0;
  const annaWeiter = stand[0].weiter as boolean, annaKraft = stand[0].kraft as number;
  let mein = (await anna('GET', T)).body;
  assert.deepEqual([mein.bilanz, mein.kraft, mein.form], [annaWeiter ? [1, 0] : [0, 1], Math.round(annaKraft), annaWeiter ? 2 : -1.5]);
  assert.deepEqual([mein.meinSpiel?.runde ?? null, mein.turnier.meinErgebnis], annaWeiter ? [1, null] : [null, { runde: 'Viertelfinale', punkte: 0 }]);
  assert.equal((await anna('POST', `${T}/turnier/${turnier}/meldung`, { plan: 'sicher' })).status, annaWeiter ? 200 : 400, 'Plan nur, solange man im Turnier ist');
  if (annaWeiter) {
    assert.equal((await anna('POST', `${T}/spiel/${mein.meinSpiel.id}/plan`, { plan: 'locken' })).status, 200, 'vor jeder Runde neu wählbar');
    assert.equal((await anna('GET', T)).body.vorbereitung.plan, 'locken');
  }
  // Erholung: am nächsten Tag ist Kraft zurück
  zeit = B('2027-01-08', 12);
  assert.ok((await anna('GET', T)).body.kraft > Math.round(annaKraft));
  // Samstag fällt der Lauf aus – am Sonntagabend holt er Halbfinale und Finale nach
  zeit = B('2027-01-10', 20, 30);
  assert.deepEqual(await lauf(zeit), { angelegt: 0, ausgelost: 0, gerechnet: 3, fertig: 1, echt: 0 });
  t = (await anna('GET', `${T}/turnier/${turnier}`)).body;
  const finale = (t.spiele as Spiel[]).find((s) => s.runde === 2)!, sieger = finale.sieger === 0 ? finale.a!.name : finale.b!.name;
  assert.deepEqual([t.status, t.sieger, (t.spiele as Spiel[]).every((s) => s.status === 'fertig')], ['fertig', sieger, true]);
  await pushRuhe();
  assert.equal(post.length, 0, 'nachgeholte Spiele haben schon begonnen: keine Nachricht mehr');
  // Punkte nach ATP-Muster: 1000er mit drei Runden
  const punkte = await sql`select coalesce(s.name, p.cpu_name) as name, p.punkte, p.runden_gewonnen, p.sieg from tco.tour_punkte p left join tco.tour_spieler s on s.id = p.spieler_id order by p.punkte desc, 1`;
  assert.deepEqual(punkte.map((p) => p.punkte), [1000, 650, 400, 400, 0, 0, 0, 0]);
  assert.deepEqual([punkte[0].name, punkte[0].sieg, punkte[0].runden_gewonnen], [sieger, true, 3]);
  for (const p of punkte) assert.equal(p.punkte, punkteFuer(1000, 3, p.runden_gewonnen as number));
  assert.deepEqual([PUNKTE[1000][0], RUNDEN_NAME(3, 2), RUNDEN_NAME(3, 0)], [1000, 'Finale', 'Viertelfinale']);
  mein = (await anna('GET', T)).body;
  const meine = punkte.find((p) => p.name === 'Anna Aufsteigerin')!;
  assert.deepEqual([mein.turnier.meinErgebnis.punkte, mein.ranglistenPunkte, mein.titel, mein.bilanz, mein.meinSpiel],
    [meine.punkte, meine.punkte, meine.sieg ? 1 : 0, [meine.runden_gewonnen, meine.sieg ? 0 : 1], null]);
  assert.equal(mein.turnier.meinErgebnis.runde, meine.sieg ? 'Sieg' : RUNDEN_NAME(3, meine.runden_gewonnen as number));
  assert.equal((await anna('POST', `${T}/turnier/${turnier}/meldung`, { plan: 'sicher' })).status, 400, 'Turnier beendet');
});

test('Gegnerprofil: Stärken, Bilanz und Ergebnisse, direkter Vergleich; Matchplan, Kraft und Form bleiben geheim', async () => {
  const t = (await anna('GET', `${T}/turnier/${turnier}`)).body, spiele = t.spiele as Spiel[];
  assert.equal(t.teilnehmer.length, 8);
  const profil = async (c: Client, wer: string) => (await c('GET', `${T}/profil/${encodeURIComponent(wer)}`)).body;
  for (const x of t.teilnehmer as { wer: string; name: string; cpu: boolean; sterne: number; kurve: boolean[] }[]) {
    const p = await profil(anna, x.wer), seine = spiele.filter((g) => [g.a!.name, g.b!.name].includes(x.name));
    const siege = seine.filter((g) => (g.sieger === 0 ? g.a! : g.b!).name === x.name).length;
    assert.deepEqual([p.name, p.cpu, p.sterne, p.bilanz, p.spiele.length], [x.name, x.cpu, x.sterne, [siege, seine.length - siege], seine.length]);
    assert.deepEqual(x.kurve, seine.map((g) => (g.sieger === 0 ? g.a! : g.b!).name === x.name), 'älteste zuerst');
    assert.deepEqual([...p.spiele].reverse().map((g: { gewonnen: boolean }) => g.gewonnen), x.kurve);
    for (const g of p.spiele) assert.equal(g.gewonnen, g.saetze[0][0] > g.saetze[0][1], 'Sätze aus Sicht des Gezeigten');
    assert.equal(p.achsen.length, x.cpu ? 5 : 8);
    for (const geheim of ['plan', 'kraft', 'form', 'trainer', 'punkteFrei', 'adrnr', 'echt', 'werte']) assert.ok(!(geheim in p), geheim);
  }
  // direkter Vergleich: aus eigener Sicht, gleiche Achsen; beim eigenen Profil und ohne eigenen Spieler keiner
  const erstes = spiele.find((g) => g.runde === 0 && (g.a!.ich || g.b!.ich))!, gegner = (erstes.a!.ich ? erstes.b! : erstes.a!) as unknown as { wer: string; name: string };
  const v = (await profil(anna, gegner.wer)), sieg = (erstes.sieger === 0 ? erstes.a! : erstes.b!).ich;
  assert.deepEqual([v.vergleich.name, v.vergleich.bilanz, v.vergleich.spiele.length, v.vergleich.spiele[0].gegner], ['Anna Aufsteigerin', sieg ? [1, 0] : [0, 1], 1, gegner.name]);
  assert.deepEqual(v.vergleich.achsen.map((a: { name: string }) => a.name), v.achsen.map((a: { name: string }) => a.name));
  assert.deepEqual([Object.keys(v.vergleich.tipp).sort(), v.vergleich.tipp.coach], [['coach', 'grund', 'klar', 'plan'], null]);
  const ich = (t.teilnehmer as { wer: string; ich: boolean }[]).find((x) => x.ich)!.wer, selbst = await profil(anna, ich);
  assert.deepEqual([selbst.ich, selbst.vergleich, selbst.mitglied], [true, null, 'Anna Aufschlag']);
  assert.equal((await profil(dora, ich)).vergleich, null);
  assert.equal((await carl('GET', `${T}/profil/${ich}`)).status, 403);
  for (const [wer, status] of [['s999999', 404], ['cNiemand', 404], ['x1', 400]] as const) assert.equal((await anna('GET', `${T}/profil/${wer}`)).status, status, wer);
});

test('Stärken und Schwächen ohne Datenbank', () => {
  const flach = achsenVon(neuerSpieler('Flach'));
  assert.deepEqual(staerkenSchwaechen(flach.map((x) => ({ ...x, v: 10 }))), { staerken: [], schwaechen: [] }, 'ausgeglichen');
  const mit = (o: Record<string, number>) => flach.map((x) => ({ name: x.name, v: o[x.name] ?? 10 }));
  assert.deepEqual(staerkenSchwaechen(mit({ Vorhand: 15, Aufschlag: 13, Netz: 6 })), { staerken: ['Vorhand', 'Aufschlag'], schwaechen: ['Netz'] });
});

test('Matchplan-Passung und Tipp ohne Datenbank: Der Tipp ist immer der Plan mit der höchsten Passung', () => {
  const p = (o: Partial<Profil> = {}): Profil => ({ name: 'x', lk: 14, hand: 'rechts', stil: 'allround', vorhand: 0, rueckhand: 0, laufen: 0, netz: 0, aufschlag: 0, ...o });
  const faelle: [string, PlanId, Profil, Profil][] = [
    ['Draufgänger', 'sicher', p(), p({ stil: 'angriff' })], ['schwache Rückhand', 'druckRH', p(), p({ vorhand: 1, rueckhand: -1.5 })],
    ['Netzstärke gegen Konterspieler', 'netz', p({ netz: 1.5 }), p({ stil: 'konter' })], ['schwache Laufarbeit', 'tempo', p(), p({ laufen: -1.5 })],
    ['Topspin-Spieler', 'variation', p(), p({ stil: 'grundlinie' })],
    ['Netzstürmer', 'konter', p(), p({ stil: 'netz' })], ['eigene Laufarbeit', 'konter', p({ laufen: 1.5 }), p()],
    ['schwache Vorhand', 'druckVH', p(), p({ vorhand: -1.5, rueckhand: 1 })], ['eigene Vorhand', 'vorhand', p({ vorhand: 1.5 }), p()],
    ['schwacher Aufschlag', 'returnDruck', p(), p({ aufschlag: -1.5 })], ['eigener Aufschlag', 'aufschlagNetz', p({ aufschlag: 1.5 }), p()],
    ['schwaches Netzspiel', 'locken', p(), p({ netz: -1.5 })],
  ];
  for (const [fall, plan, ich, gegner] of faelle) {
    const t = planTipp(ich, gegner);
    assert.deepEqual([t.plan, t.klar], [plan, true], fall);
    for (const x of PLAN_IDS) if (x !== plan) assert.ok(planPassung(x, ich, gegner) < planPassung(plan, ich, gegner), `${fall}: ${x}`);
  }
  assert.deepEqual([...PLAN_IDS].filter((x) => !faelle.some((f) => f[1] === x)), [], 'jeder Plan hat eine Begegnung, in der er der beste ist');
  const gleich = planTipp(p(), p());
  assert.deepEqual([gleich.plan, gleich.klar], ['sicher', false], 'ohne Anlass kein klarer Rat');
  assert.ok(planPassung('druckRH', p(), p({ vorhand: -2, rueckhand: 2 })) === -1, 'falscher Plan schadet');
  // Es zählt das Verhältnis: Wer überall gleich stark ist, bietet keinen Anlass
  assert.equal(planTipp(p(), p({ vorhand: 2, rueckhand: 2, laufen: 2, netz: 2, aufschlag: 2 })).klar, false);
});

test('Rangliste: Punkte der letzten 52 Wochen, Computergegner stehen mit drin, Platz der Vorwoche', async () => {
  let r = (await anna('GET', `${T}/rangliste`)).body as { platz: number; vorher: number | null; name: string; mitglied: string; punkte: number; turniere: number; ich: boolean }[];
  assert.equal(r.length, 8);
  assert.deepEqual(r.map((z) => z.platz), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(r.map((z) => z.punkte), [1000, 650, 400, 400, 0, 0, 0, 0]);
  assert.ok(r.every((z) => z.vorher === null && z.turniere === 1));
  const a = r.find((z) => z.name === 'Anna Aufsteigerin')!, b = r.find((z) => z.name === 'Ben Break-Ball')!;
  assert.deepEqual([a.mitglied, a.ich, b.mitglied, b.ich], ['Anna Aufschlag', true, 'Ben Beispiel', false]);
  assert.equal(r.filter((z) => z.mitglied === 'CPU').length, 6);
  assert.equal((await anna('GET', T)).body.rang, a.platz);
  assert.equal((await cora('GET', T)).body.rang, null, 'ohne Turnier kein Platz');
  // eine Woche später: der Platz der Vorwoche steht dabei
  zeit = B('2027-01-12', 12);
  r = (await ben('GET', `${T}/rangliste`)).body;
  assert.deepEqual(r.map((z) => [z.platz, z.vorher]), [1, 2, 3, 4, 5, 6, 7, 8].map((p) => [p, p]));
  assert.equal(r.find((z) => z.ich)!.name, 'Ben Break-Ball');
  // nur die besten 18 Ergebnisse, nur 52 Wochen
  const [s] = await sql`select id from tco.tour_spieler where name = 'Cora Cross'`;
  for (let i = 0; i < 20; i++) {
    const [t] = await sql`insert into tco.tour_turniere (woche, kategorie, name, status, feld, runden) values (${'2026-06-01'}::date + ${7 * i}::int, 250, 'Alt', 'fertig', 8, 3) returning id, woche::text as woche`;
    await sql`insert into tco.tour_punkte (turnier_id, woche, spieler_id, punkte, runden_gewonnen, sichtbar_ab) values (${t.id}, ${t.woche}::date, ${s.id}, ${i < 2 ? 5 : 100}, 1, ${t.woche}::date)`;
  }
  const [alt] = await sql`insert into tco.tour_turniere (woche, kategorie, name, status, feld, runden) values ('2026-01-12', 2000, 'Zu alt', 'fertig', 8, 3) returning id, woche::text as woche`;
  await sql`insert into tco.tour_punkte (turnier_id, woche, spieler_id, punkte, runden_gewonnen, sieg, sichtbar_ab) values (${alt.id}, ${alt.woche}::date, ${s.id}, 2000, 3, true, ${alt.woche}::date)`;
  const c = (await cora('GET', `${T}/rangliste`)).body.find((z: { ich: boolean }) => z.ich);
  assert.deepEqual([c.name, c.punkte, c.turniere, c.platz, c.vorher], ['Cora Cross', 1800, 20, 1, 1]);
});

test('Pflege: Vorstand ändert den Namen, er steht danach in Tableau und Rangliste', async () => {
  let r = await vera('GET', `${T}/pflege/spieler`);
  assert.deepEqual(r.body.map((s: { mitglied_id: string; mitglied: string; name: string }) => [s.mitglied_id, s.mitglied, s.name]),
    [['0000000801', 'Anna Aufschlag', 'Anna Aufsteigerin'], ['0000000802', 'Ben Beispiel', 'Ben Break-Ball'], ['0000000803', 'Cora Cross', 'Cora Cross']]);
  assert.equal((await vera('PUT', `${T}/pflege/name`, { mitglied_id: '0000000802', name: 'Cora cross' })).status, 400, 'vergeben');
  assert.equal((await vera('PUT', `${T}/pflege/name`, { mitglied_id: '0000000999', name: 'Niemand Da' })).status, 404);
  r = await vera('PUT', `${T}/pflege/name`, { mitglied_id: '0000000802', name: ' Ben  Beispielhaft ' });
  assert.deepEqual([r.status, r.body.name], [200, 'Ben Beispielhaft']);
  assert.equal((await ben('GET', T)).body.spieler.name, 'Ben Beispielhaft');
  const namen = ((await ben('GET', `${T}/turnier/${turnier}`)).body.spiele as Spiel[]).flatMap((s) => [s.a!.name, s.b!.name]);
  assert.ok(namen.includes('Ben Beispielhaft') && !namen.includes('Ben Break-Ball'));
  assert.ok((await ben('GET', `${T}/rangliste`)).body.some((z: { name: string; ich: boolean }) => z.name === 'Ben Beispielhaft' && z.ich));
  const [b] = await sql`select username, action from core.change_header where object_type = 'TOUR_SPIELER' order by id desc limit 1`;
  assert.deepEqual([b.username, b.action], ['vera', 'TOUR_NAME']);
});

test('Ohne eingeplanten Job: GET /tour stößt die fälligen Schritte an; Job ist angemeldet', async () => {
  // Montag der Folgewoche nach dem Meldeschluss: Cora ist gemeldet, niemand hat den Lauf gestartet
  zeit = B('2027-01-11', 12);
  const n = (await cora('GET', T)).body.turnier;
  assert.deepEqual([n.woche, n.status], ['2027-01-11', 'anmeldung']);
  assert.equal((await cora('POST', `${T}/turnier/${n.id}/meldung`, { plan: 'variation' })).status, 200);
  zeit = B('2027-01-11', 20, 2);
  tourStellen({ faul: true, abstandMs: 0 });
  assert.equal((await cora('GET', T)).status, 200);
  await tourRuhe();
  tourStellen({ faul: false });
  const t = (await cora('GET', `${T}/turnier/${n.id}`)).body;
  assert.deepEqual([t.status, t.spiele.length, t.name, t.kategorie], ['laeuft', 7, 'Schaumberg Alpencup', 250]);
  // Cora führt die Rangliste an und ist deshalb an Nummer 1 gesetzt (oben im Tableau)
  const oben = (t.spiele as (Spiel & { a: { gesetzt: number | null } })[])[0].a;
  assert.deepEqual([oben.name, oben.gesetzt, oben.ich], ['Cora Cross', 1, true]);
  assert.equal((await sql`select count(*)::int as n from tco.tour_turniere where woche = '2027-01-18'`)[0].n, 1, 'das nächste Turnier ist angelegt');
  const job = TCO_JOBS.find((j) => j.id === 'tco.tour.lauf');
  assert.deepEqual([job?.recht, job?.standardPlan, job?.bereich], ['tco.tour:pflege', { art: 'intervall', minuten: 5 }, 'Mein Bereich → Club-Tour']);
});

test('Spielerin: Geschlecht und Rock oder Hose sind wählbar, alte Spieler ohne die Angabe bleiben gültig', async () => {
  // Ben wurde ohne Geschlecht angelegt (wie alle Spieler vor der Auswahl): Er bleibt gültig und lässt sich speichern
  const b = (await ben('GET', T)).body.spieler as TourSpieler;
  assert.deepEqual([b.aussehen.geschlecht, b.aussehen.unterteil], [undefined, undefined]);
  assert.equal((await ben('PUT', `${T}/spieler`, { spieler: b })).status, 200);
  assert.ok(aussehenSchema.safeParse(neuerSpieler('Alt').aussehen).success, 'Aussehen ohne Geschlecht');
  // Cora wird zur Spielerin mit Pferdeschwanz und Rock, danach mit Hose
  const c = (await cora('GET', T)).body.spieler as TourSpieler;
  const frau = { ...c, aussehen: { ...c.aussehen, geschlecht: 'frau', unterteil: 'rock', frisur: 'pferdeschwanz' } };
  assert.equal((await cora('PUT', `${T}/spieler`, { spieler: frau })).status, 200);
  let a = (await cora('GET', T)).body.spieler.aussehen;
  assert.deepEqual([a.geschlecht, a.unterteil, a.frisur], ['frau', 'rock', 'pferdeschwanz']);
  assert.equal((await cora('PUT', `${T}/spieler`, { spieler: { ...frau, aussehen: { ...frau.aussehen, unterteil: 'hose', frisur: 'dutt' } } })).status, 200);
  a = (await cora('GET', T)).body.spieler.aussehen;
  assert.deepEqual([a.geschlecht, a.unterteil, a.frisur], ['frau', 'hose', 'dutt']);
  for (const f of ['lang', 'bob']) assert.ok(aussehenSchema.safeParse({ ...frau.aussehen, frisur: f }).success, f);
  for (const falsch of [{ geschlecht: 'x' }, { unterteil: 'kleid' }, { frisur: 'irokese' }]) {
    assert.equal((await cora('PUT', `${T}/spieler`, { spieler: { ...frau, aussehen: { ...frau.aussehen, ...falsch } } })).status, 400, JSON.stringify(falsch));
  }
  // Computergegner: Aussehen fest aus dem Namen – Vera Volley ist eine Spielerin, Theo Topspin ein Spieler; alles gültige Werte
  assert.deepEqual([cpuAussehen('Vera Volley').geschlecht, cpuAussehen('Theo Topspin').geschlecht], ['frau', 'mann']);
  assert.deepEqual(cpuAussehen('Lina Links'), cpuAussehen('Lina Links'));
  for (const n of CPU_NAMEN) assert.ok(aussehenSchema.safeParse(cpuAussehen(n)).success, n);
  assert.equal(CPU_NAMEN.filter((n) => cpuAussehen(n).geschlecht === 'frau').length, 15);
});

test('Eine App: Der Simulator gehört zur Club-Tour – ein Recht, Migration 268 räumt das alte Recht ab', async () => {
  // Simulator-Stand mit dem Recht der Club-Tour, auch ohne zugeordnetes Mitglied (Dora); ohne das Recht nicht
  assert.deepEqual((await dora('GET', '/api/m/tco/tennis')).body, { daten: null });
  assert.equal((await carl('GET', '/api/m/tco/tennis')).status, 403);
  // Stand vor der Migration nachstellen: Rollen mit dem alten Recht, API-Schlüssel, Favorit, Funktionsschalter
  await sql`insert into core.roles (id, name, description) values ('SIM', 'nur Simulator', ''), ('BEIDE', 'Simulator und Tour', '') on conflict do nothing`;
  await sql`insert into core.role_permissions (role_id, permission) values ('SIM', 'tco.tennis:edit'), ('BEIDE', 'tco.tennis:edit'), ('BEIDE', 'tco.tour:edit') on conflict do nothing`;
  await sql`insert into core.api_keys (module, name, prefix, key_hash, permissions, created_by) values ('tco', 'alt', 'pk_tco_alt', 'hash-alt', ${['tco.tennis:edit', 'tco.platz:display']}, 'test')`;
  const fav = (pfade: string[]) => sql`insert into core.benutzer_einstellungen (user_id, schluessel, wert) select id, 'favoriten', ${sql.json(pfade)} from core.users where username = ${pfade[0] === '/tco/tennis' ? 'anna' : 'ben'}
                                       on conflict (user_id, schluessel) do update set wert = excluded.wert`;
  await fav(['/tco/tennis', '/tco/platz']);
  await fav(['/tco/tour', '/tco/tennis', '/tco/platz']);
  await sql`insert into core.funktionen (id, aktiv, geaendert_von) values ('a:tco:Tennissimulator', false, 'test') on conflict do nothing`;
  const migration = readFileSync(new URL('../../modules/tco/server/migrations/268_tour_eine_app.sql', import.meta.url), 'utf8');
  // zweimal: Die Migration darf beliebig oft laufen
  for (let i = 0; i < 2; i++) await sql.unsafe(migration);
  const rechte = async (rolle: string) => (await sql`select permission from core.role_permissions where role_id = ${rolle} order by permission`).map((r) => r.permission);
  assert.deepEqual([await rechte('SIM'), await rechte('BEIDE')], [['tco.tour:edit'], ['tco.tour:edit']]);
  assert.equal((await sql`select count(*)::int as n from core.role_permissions where permission = 'tco.tennis:edit'`)[0].n, 0);
  assert.deepEqual((await sql`select permissions from core.api_keys where name = 'alt'`)[0].permissions, ['tco.platz:display'], 'ein Schlüssel bekommt kein neues Recht');
  const favoriten = async (u: string) => (await sql`select e.wert from core.benutzer_einstellungen e join core.users b on b.id = e.user_id where b.username = ${u} and e.schluessel = 'favoriten'`)[0].wert;
  assert.deepEqual([await favoriten('anna'), await favoriten('ben')], [['/tco/tour', '/tco/platz'], ['/tco/tour', '/tco/platz']]);
  assert.equal((await sql`select count(*)::int as n from core.funktionen where id = 'a:tco:Tennissimulator'`)[0].n, 0);
});
