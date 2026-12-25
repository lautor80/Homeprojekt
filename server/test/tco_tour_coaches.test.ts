/**
 * Club-Tour – Coaches und ein Profil: zehn Coaches (drei frei, sieben durch Erfolge), jede Nebenwirkung in den Regeln und
 * auf dem Server (Rabatt im Spezialgebiet, Wochengrenze, ein Stern, Spezial-Skill, Kraft, Form, vierter Matchplan-Wechsel,
 * Zusatz im Spielmotor), Sperrfrist von 28 Tagen, Freischaltung nur auf dem Server; dazu die Figur im Training: Sie ist
 * der Tour-Spieler (`profil()`), ein zweites Profil gibt es nicht.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Duell, MOTOR_VERSION, ausspielen, type DuellErgebnis, type DuellOpt } from '../../modules/tco/web/tennis/tour/duell.js';
import {
  BAUM, COACHES, COACH_IDS, GRUPPEN, TRAINER_SPERRE_TAGE, TRAINING_WOCHE, WECHSEL_MAX, coachEffekt, coachRabatt, coachTipp, coachesFrei, formNach, knoten,
  kraftKosten, kraftProTag, neuerSpieler, preis, profil, skillPreis, trainingSterne, trainingWoche, wechselMax,
  type Coach, type CoachEffekt, type CoachId, type CoachStand, type TourSpieler,
} from '../../modules/tco/web/tennis/tour/regeln.js';
import { EIGENES_PROFIL } from '../../modules/tco/web/tennis/logik/spieler.js';
import { CPU_NAMEN, berlinZeit, plusTage } from '../../modules/tco/server/tour/regeln.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { lauf, tourRuhe, tourStellen } = await import('../../modules/tco/server/tour/ablauf.js');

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
const B = (tag: string, stunde: number, minute = 0, sekunde = 0) => new Date(berlinZeit(tag, stunde).getTime() + minute * 60000 + sekunde * 1000);
// Beginn am Samstag, 02.01.2027
let zeit = B('2027-01-02', 10);
const ANNA_NR = '0000000821', BEN_NR = '0000000822';
let anna: Client, ben: Client;
let annaId = '', benId = '';
const KEINE: CoachStand = { siege: 0, turniere: 0, halbfinale: 0, titel: 0, rang: null };
const START = ['technik', 'koerper', 'kopf'] as const satisfies CoachId[];
const istStart = (id: CoachId): boolean => (START as readonly CoachId[]).includes(id);

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  tourStellen({ uhr: () => zeit, format: 'kurz', faul: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into core.roles (id, name, description) values ('TOUR', 'Club-Tour', 'darf mitspielen') on conflict do nothing`;
  await sql`insert into core.role_permissions (role_id, permission) values ('TOUR', 'tco.tour:edit') on conflict do nothing`;
  for (const [u, adrnr, vorname] of [['anna', ANNA_NR, 'Anna'], ['ben', BEN_NR, 'Ben']]) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['TOUR'] })).status, 200);
    await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${adrnr}, ${vorname}, 'Beispiel', '2020-01-01')`;
    await sql`insert into tco.mitgliedera (adrnr) values (${adrnr}) on conflict do nothing`;
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${adrnr} from core.users where username = ${u}`;
  }
  [anna, ben] = [await anmelden('anna'), await anmelden('ben')];
});
after(async () => { await tourRuhe(); await app?.close(); await sql.end(); });

// ---------- Regeln ohne Datenbank ----------
test('Coaches: zehn erfundene, drei von Anfang an frei, die alten Kennungen bleiben, jeder mit Spezialgebiet, Wirkung und Sprüchen', () => {
  assert.equal(COACH_IDS.length, 10);
  assert.deepEqual(COACH_IDS.slice(0, 3), START, 'die drei Trainer der ersten Fassung');
  assert.deepEqual(coachesFrei(KEINE), START);
  for (const g of START) assert.deepEqual([...COACHES[g].werte], [...GRUPPEN[g].werte], `${g}: ganze Gruppe wie bisher`);
  const namen = COACH_IDS.map((id) => COACHES[id].name), effekte = COACH_IDS.map((id) => COACHES[id].effekt);
  assert.equal(new Set(namen).size, 10);
  assert.equal(new Set(effekte).size, 10, 'jeder Coach hat eine eigene Wirkung');
  for (const id of COACH_IDS) {
    const c: Coach = COACHES[id];
    assert.match(id, /^[a-z]{1,20}$/, 'passt zur Prüfung in der Datenbank (Migration 270)');
    assert.ok(!CPU_NAMEN.includes(c.name), `${c.name} ist kein Computergegner`);
    assert.ok(c.tipps.length >= 2 && c.tipps.length <= 3 && c.werte.length >= 4 && c.art && c.rolle && c.wirkung && c.bedingung, id);
    assert.ok(c.tipps.every((t) => !/\bSie\b|\bIhr/.test(t)), `${id}: Du-Form`);
    assert.ok(c.tipps.includes(coachTipp(id, 0)) && coachTipp(id, 5) === coachTipp(id, 5 + c.tipps.length), 'Spruch des Tages');
  }
  // Freischaltung: erster Sieg, 3 Turniere, 5 Siege, 8 Turniere, Halbfinale, Titel, Rangliste
  const frei = (e: Partial<CoachStand>) => coachesFrei({ ...KEINE, ...e }).filter((id) => !istStart(id));
  assert.deepEqual(frei({ siege: 1 }), ['aufschlag']);
  assert.deepEqual(frei({ turniere: 3 }), ['taktik']);
  assert.deepEqual(frei({ siege: 5 }), ['aufschlag', 'athletik']);
  assert.deepEqual(frei({ turniere: 8 }), ['taktik', 'gefuehl']);
  assert.deepEqual(frei({ halbfinale: 1 }), ['kampf']);
  assert.deepEqual(frei({ titel: 1 }), ['titel']);
  assert.deepEqual([frei({ rang: 10 }), frei({ rang: 11 })], [['feinschliff'], []]);
});

test('Wirkungen der Coaches in den Regeln: jede ändert genau ihre Regel, ohne Coach bleibt alles wie zuvor', () => {
  const s = neuerSpieler('Probe Spieler'), mit = (e: CoachEffekt) => COACH_IDS.find((id) => COACHES[id].effekt === e)!;
  // Rabatt im Spezialgebiet: 1 Punkt weniger, nie unter 1
  assert.deepEqual([coachRabatt('aufschlag', 'aufschlag'), coachRabatt('aufschlag', 'nerven'), coachRabatt('aufschlag', 'vorhand'), coachRabatt(null, 'aufschlag')], [true, true, false, false]);
  assert.deepEqual([preis(13, coachRabatt('titel', 'vorhand')), preis(13, coachRabatt('titel', 'rueckhand')), preis(8, true)], [1, 2, 1]);
  // Training
  assert.deepEqual([trainingWoche(), trainingWoche(mit('trainingWoche')), trainingWoche('kopf')], [TRAINING_WOCHE, TRAINING_WOCHE + 1, TRAINING_WOCHE]);
  assert.deepEqual([trainingSterne(s), trainingSterne(s, mit('trainingStern')), trainingSterne({ ...s, zuege: ['trainingsfleissig'] }, mit('trainingStern'))], [2, 1, 1]);
  // Spezial-Skill 3 statt 4, gewöhnliche Knoten bleiben
  const kanone = knoten('aufschlag.kanone')!, start = knoten('aufschlag.start')!;
  assert.deepEqual([skillPreis(kanone), skillPreis(kanone, mit('spezialSkill')), skillPreis(start, mit('spezialSkill')), skillPreis(kanone, 'kopf')], [4, 3, 1, 4]);
  assert.ok(BAUM.every((k) => skillPreis(k, mit('spezialSkill')) >= 1));
  // Kraft: Erholung +15 %, Kosten −10 %
  const fit = { ...s, werte: { ...s.werte, erholung: 14, ausdauer: 8 } };
  assert.ok(kraftProTag(fit, mit('erholung')) > kraftProTag(fit) && kraftProTag(fit, 'kopf') === kraftProTag(fit));
  assert.equal(kraftProTag(fit, mit('erholung')), Math.round(kraftProTag(fit) * 1.15));
  assert.ok(kraftKosten(3, 26, s, mit('kraftKosten')) < kraftKosten(3, 26, s) && kraftKosten(3, 26, s, 'kopf') === kraftKosten(3, 26, s));
  // Form: Niederlage −1 statt −1,5; Sieg +2,5 statt +2; „Ruhig“ halbiert weiter
  assert.deepEqual([formNach(0, false, s), formNach(0, false, s, mit('formNiederlage')), formNach(0, true, s, mit('formNiederlage'))], [-1.5, -1, 2]);
  assert.deepEqual([formNach(0, true, s), formNach(0, true, s, mit('formSieg')), formNach(0, false, s, mit('formSieg'))], [2, 2.5, -1.5]);
  assert.equal(formNach(0, false, { ...s, zuege: ['ruhig'] }, mit('formNiederlage')), -0.5);
  assert.equal(formNach(9, true, s, mit('formSieg')), 10, 'Deckel bleibt');
  // Profil für den Spielmotor: Zusatz wie der Charakterzug, vierter Wechsel – sonst unverändert
  const ohne = profil(s, 100, 0, 'sicher');
  assert.deepEqual([ohne.nervenstark, ohne.kaempfer, ohne.wechselPlus, wechselMax(ohne)], [false, false, undefined, WECHSEL_MAX]);
  assert.deepEqual(profil(s, 100, 0, 'sicher', 'kopf'), ohne);
  assert.deepEqual(profil(s, 100, 0, 'sicher', mit('nervenstark')), { ...ohne, nervenstark: true });
  assert.deepEqual(profil(s, 100, 0, 'sicher', mit('kaempfer')), { ...ohne, kaempfer: true });
  assert.deepEqual(profil(s, 100, 0, 'sicher', mit('wechsel')), { ...ohne, wechselPlus: 1 });
  assert.equal(wechselMax(profil(s, 100, 0, 'sicher', mit('wechsel'))), WECHSEL_MAX + 1);
  assert.ok(COACH_IDS.every((id) => coachEffekt(id, COACHES[id].effekt)));
});

test('Spielmotor: Der Zusatz des Coachs wirkt nur im entscheidenden Satz bzw. bei Satzrückstand und hilft dort', () => {
  const s = neuerSpieler('Probe Spieler'), a = profil(s, 100, 0, 'sicher'), b = { ...a, name: 'Probe Gegner' };
  const nerven = profil(s, 100, 0, 'sicher', 'aufschlag'), kampf = profil(s, 100, 0, 'sicher', 'kampf');
  /** Duell an eine Stelle des Spiels setzen; `spielen`: von dort den Satz zu Ende spielen. Spielstärke (LK) im Motor und Punkte der Seite 0 */
  const ab = (ich: typeof a, saat: number, saetze: [number, number][], tiebreak: boolean, spielen = false) => {
    const d = new Duell({ saat, profile: [ich, b], belag: 'hart', format: 'match', version: MOTOR_VERSION });
    d.stand = { ...d.stand, saetze, tiebreak, tbBis: tiebreak ? 10 : 7 };
    d.neuerPunkt();
    const lk = d.u.profile[0].lk, satz = saetze.length;
    for (let i = 0; spielen && i < 100_000 && !d.fertig && d.stand.saetze.length === satz; i++) d.weiter(0.25);
    return { lk, punkte: [...d.zahlen.punkte], gegner: d.u.profile[1].lk };
  };
  const ENT: [number, number][] = [[6, 4], [4, 6]], HINTEN: [number, number][] = [[4, 6]], VORN: [number, number][] = [[6, 4]];
  // Aufschlag-Coach: im Match-Tiebreak stärker, davor nicht; der Gegner bleibt, wie er ist
  assert.equal(ab(a, 1, ENT, true).lk, a.lk);
  assert.ok(ab(nerven, 1, ENT, true).lk < a.lk, 'im Match-Tiebreak rechnet der Motor mit einer besseren Spielstärke');
  assert.deepEqual([ab(nerven, 1, HINTEN, false).lk, ab(nerven, 1, VORN, false).lk, ab(nerven, 1, ENT, true).gegner], [a.lk, a.lk, a.lk]);
  // Wettkampf-Coach: bei Satzrückstand stärker, bei Führung und im Match-Tiebreak (Sätze 1:1) nicht
  assert.ok(ab(kampf, 1, HINTEN, false).lk < a.lk);
  assert.deepEqual([ab(kampf, 1, VORN, false).lk, ab(kampf, 1, ENT, true).lk], [a.lk, a.lk]);
  assert.equal(ab(kampf, 1, HINTEN, false).lk, ab(nerven, 1, ENT, true).lk, 'derselbe kleine Zusatz wie beim Charakterzug');
  // gespielt: Ohne die Wirkung (anderer Coach) verläuft der Match-Tiebreak genau wie ohne Coach, mit ihr anders
  const verlauf = (ich: typeof a) => [1, 2, 3].map((saat) => ab(ich, saat, ENT, true, true).punkte);
  const ohne = verlauf(a);
  assert.deepEqual(verlauf(kampf), ohne);
  assert.notDeepEqual(verlauf(nerven), ohne, 'der Zusatz ändert den Spielverlauf');
});

test('Ein Profil: Die Figur im Training ist der Tour-Spieler – Hand, Rückhand, Stil und Stärken aus den Fähigkeiten', () => {
  const s: TourSpieler = { ...neuerSpieler('Bea Blitz'), hand: 'links', rueckhand: 'ein', stil: 'netz' };
  const p = profil(s);
  assert.deepEqual([p.name, p.hand, p.rueckhandArt, p.stil, p.plan], ['Bea Blitz', 'links', 'ein', 'netz', undefined]);
  assert.ok(p.lk >= 1 && p.lk <= 25 && p.lk > EIGENES_PROFIL.lk, 'ein neuer Spieler beginnt schwächer als die frühere Standardfigur (LK 15)');
  for (const k of ['vorhand', 'rueckhand', 'laufen', 'netz', 'aufschlag'] as const) assert.ok(p[k] >= -2 && p[k] <= 2, k);
  // Fähigkeiten steigern → die Figur wird im Training stärker; jede Stärke hängt an ihren Fähigkeiten
  const stark = profil({ ...s, werte: { ...s.werte, vorhand: 16, topspin: 14, volley: 15, aufschlag: 15, tempo: 14, beinarbeit: 14 } });
  assert.ok(stark.lk < p.lk && stark.vorhand > p.vorhand && stark.netz > p.netz && stark.aufschlag > p.aufschlag && stark.laufen > p.laufen);
  assert.equal(stark.rueckhand, p.rueckhand, 'die Rückhand hat sich nicht geändert');
  // Skills zählen mit; im Training steht die Figur ausgeruht und in normaler Form
  assert.ok(profil({ ...s, skills: ['aufschlag.start', 'aufschlag.l1'] }).aufschlag > p.aufschlag);
  assert.deepEqual(profil(s), profil(s, 100, 0));
});

// ---------- Server ----------
const melde = async (c: Client, uebung: string, sterne: number) => (await c('POST', `${T}/training`, { uebung, sterne })).body;
const zeile = async (id: string) => (await sql`select kraft, form, punkte_frei, trainer, trainer_seit::text as seit, kraft_stand::text as stand, daten from tco.tour_spieler where id = ${id}`)[0];

test('Coach wählen: nur freigeschaltete, Sperrfrist 28 Tage, Kraft wird vorher fortgeschrieben – alles prüft der Server', async () => {
  let r = (await anna('GET', T)).body;
  assert.deepEqual([r.spieler, r.trainer, r.coaches, r.woche.hoechstens], [null, null, START, 6], 'ohne Spieler: die drei Start-Coaches');
  const neu = neuerSpieler('Anna Aufsteigerin');
  assert.equal((await anna('PUT', `${T}/spieler`, { spieler: { ...neu, werte: { ...neu.werte, vorhand: 13, rueckhand: 13, erholung: 14 } } })).status, 200);
  assert.equal((await ben('PUT', `${T}/spieler`, { spieler: neuerSpieler('Ben Break-Ball') })).status, 200);
  [{ id: annaId }] = await sql`select id::text as id from tco.tour_spieler where adrnr = ${ANNA_NR}` as unknown as { id: string }[];
  [{ id: benId }] = await sql`select id::text as id from tco.tour_spieler where adrnr = ${BEN_NR}` as unknown as { id: string }[];
  await sql`update tco.tour_spieler set punkte_frei = 30 where id = ${annaId}`;

  // gesperrte und erfundene Coaches lehnt der Server ab
  assert.equal((await anna('POST', `${T}/trainer`, { trainer: 'yoga' })).status, 400);
  for (const id of COACH_IDS.filter((x) => !istStart(x))) {
    const a = await anna('POST', `${T}/trainer`, { trainer: id });
    assert.equal(a.status, 400, id);
    assert.ok(a.body.message.includes(`${COACHES[id].name} ist noch gesperrt: ${COACHES[id].bedingung}.`), a.body.message);
  }
  assert.equal((await zeile(annaId)).trainer, null);

  // Fitnesstrainer: Die Kraft kommt schneller zurück – auch in der Anzeige
  await sql`update tco.tour_spieler set kraft = 40, kraft_stand = '2026-12-31' where id = ${annaId}`;
  const d = (await zeile(annaId)).daten as TourSpieler;
  assert.equal((await anna('GET', T)).body.kraft, 40 + 2 * kraftProTag(d));
  r = await anna('POST', `${T}/trainer`, { trainer: 'koerper' });
  assert.deepEqual([r.status, r.body], [200, { ok: true, trainer: 'koerper', trainerWechselAb: plusTage('2027-01-02', TRAINER_SPERRE_TAGE) }]);
  let z = await zeile(annaId);
  assert.deepEqual([z.kraft, z.stand], [40 + 2 * kraftProTag(d), '2027-01-02'], 'die vergangenen Tage zählen noch ohne Coach');
  zeit = B('2027-01-04', 9);
  assert.ok(kraftProTag(d, 'koerper') > kraftProTag(d));
  assert.equal((await anna('GET', T)).body.kraft, 40 + 2 * kraftProTag(d) + 2 * kraftProTag(d, 'koerper'), 'ab der Wahl mit dem Fitnesstrainer');

  // Erfolge: ein gewonnenes Turnier (drei Siege, Halbfinale, Titel) – damit auch Platz 1 der Rangliste
  const [t] = await sql`insert into tco.tour_turniere (woche, kategorie, name, status, feld, runden, ende) values ('2026-12-21', 250, 'Probe-Cup', 'fertig', 8, 3, '2026-12-27 20:30+01') returning id::text as id`;
  for (const runde of [0, 1, 2]) {
    await sql`insert into tco.tour_spiele (turnier_id, runde, pos, a_spieler, a_name, b_cpu, b_name, termin, saat, sieger, status)
              values (${t.id}, ${runde}, 0, ${annaId}, 'Anna Aufsteigerin', '{"name":"Probe Gegner"}', 'Probe Gegner', ${B('2026-12-24', 20, runde)}, 1, 0, 'fertig')`;
  }
  await sql`insert into tco.tour_punkte (turnier_id, woche, spieler_id, punkte, runden_gewonnen, sieg, sichtbar_ab) values (${t.id}, '2026-12-21', ${annaId}, 250, 3, true, '2026-12-27 20:30+01')`;
  r = (await anna('GET', T)).body;
  assert.deepEqual([r.rang, r.coaches], [1, [...START, 'aufschlag', 'kampf', 'titel', 'feinschliff']]);
  assert.deepEqual(r.coaches, coachesFrei({ ...r.erfolge, rang: r.rang }));
  assert.deepEqual((await ben('GET', T)).body.coaches, START, 'Erfolge gelten nur für den eigenen Spieler');
  assert.equal((await ben('POST', `${T}/trainer`, { trainer: 'titel' })).status, 400);

  // Sperrfrist: auch ein freigeschalteter Coach geht erst nach 28 Tagen; derselbe Coach ändert nichts
  r = await anna('POST', `${T}/trainer`, { trainer: 'titel' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Deinen Coach \(Kuno Kondition\) kannst du erst ab dem 30\.01\.2027 wechseln/);
  assert.equal((await anna('POST', `${T}/trainer`, { trainer: 'koerper' })).body.trainerWechselAb, '2027-01-30');
  zeit = B('2027-01-29', 23);
  assert.equal((await anna('POST', `${T}/trainer`, { trainer: 'titel' })).status, 400, 'Tag 27');
  assert.equal((await anna('POST', `${T}/trainer`, { trainer: 'taktik' })).status, 400, 'gesperrt bleibt gesperrt');
  zeit = B('2027-01-30', 8);
  r = await anna('POST', `${T}/trainer`, { trainer: 'taktik' });
  assert.match(r.body.message, /Viktor Variante ist noch gesperrt: Spiele 3 Turniere\./);
  r = await anna('POST', `${T}/trainer`, { trainer: 'titel' });
  assert.deepEqual([r.status, r.body.trainer, r.body.trainerWechselAb], [200, 'titel', '2027-02-27']);
  z = await zeile(annaId);
  assert.deepEqual([z.kraft, z.stand], [100, '2027-01-30']);

  // Rabatt im Spezialgebiet von Hedi Henkelpott: Vorhand ja, Rückhand nein
  r = await anna('POST', `${T}/steigern`, { wert: 'vorhand' });
  assert.deepEqual([r.status, r.body.spieler.werte.vorhand, r.body.punkteFrei], [200, 14, 29], '13 → 14 kostet 1 statt 2');
  r = await anna('POST', `${T}/steigern`, { wert: 'rueckhand' });
  assert.deepEqual([r.body.spieler.werte.rueckhand, r.body.punkteFrei], [14, 27], 'voller Preis');
});

test('Training und Skills: 7 Punkte je Woche, ein Stern genügt, Spezial-Skill für 3 Punkte – je nach Coach', async () => {
  const setze = (id: CoachId | null) => sql`update tco.tour_spieler set trainer = ${id}, trainer_seit = ${id ? '2027-01-30' : null} where id = ${annaId}`;
  const uebungen = ['cross', 'kurz', 'not', 'passier', 'volley', 'stopp', 'aufschlag', 'return'];
  // Woche ab 01.02.: mit Tessa Treffpunkt sieben Punkte
  zeit = B('2027-02-01', 9);
  await setze('technik');
  assert.equal((await anna('GET', T)).body.woche.hoechstens, 7);
  for (const [i, u] of uebungen.slice(0, 7).entries()) assert.deepEqual(await melde(anna, u, 2), { punkt: true, gesammelt: i + 1 });
  assert.deepEqual(await melde(anna, 'return', 3), { punkt: false, gesammelt: 7 }, 'Deckel bei sieben');
  // Woche ab 08.02.: ohne diese Wirkung sechs; mit Bodo Ballgefühl zählt schon ein Stern
  zeit = B('2027-02-08', 9);
  await setze('kopf');
  assert.equal((await anna('GET', T)).body.woche.hoechstens, 6);
  assert.deepEqual(await melde(anna, 'cross', 1), { punkt: false, gesammelt: 0 }, 'ein Stern reicht nicht');
  await setze('gefuehl');
  assert.deepEqual(await melde(anna, 'cross', 1), { punkt: true, gesammelt: 1 });
  for (const [i, u] of uebungen.slice(1, 6).entries()) assert.deepEqual(await melde(anna, u, 1), { punkt: true, gesammelt: i + 2 });
  assert.deepEqual(await melde(anna, 'aufschlag', 3), { punkt: false, gesammelt: 6 }, 'Deckel bei sechs');

  // Spezial-Skill: mit Fred Feinschliff 3 statt 4 Punkte
  const weg = ['aufschlag.start', 'aufschlag.l1', 'aufschlag.l2', 'aufschlag.l3', 'aufschlag.r1', 'aufschlag.r2', 'aufschlag.r3'];
  const d = (await zeile(annaId)).daten as TourSpieler;
  await sql`update tco.tour_spieler set daten = ${sql.json({ ...d, skills: weg } as never)}, punkte_frei = 7 where id = ${annaId}`;
  await setze('kopf');
  let r = await anna('POST', `${T}/skill`, { id: 'aufschlag.kanone' });
  assert.deepEqual([r.status, r.body.punkteFrei], [200, 3], 'ohne Wirkung 4 Punkte');
  await setze('feinschliff');
  r = await anna('POST', `${T}/skill`, { id: 'aufschlag.kick' });
  assert.deepEqual([r.status, r.body.punkteFrei], [200, 0], 'mit Fred Feinschliff 3 Punkte');
  await setze('titel');
});

test('Turnier: Taktik-Coach friert den vierten Wechsel ein; Kraft und Form werden mit dem Coach gebucht', async () => {
  interface SpielAntwort { status: string; namen: [string, string]; duell: DuellOpt | null; ergebnis: DuellErgebnis | null; wechsel: { uebrig: number; moeglich: boolean } | null }
  await sql`update tco.tour_spieler set trainer = 'taktik', kraft = 100, form = 0, kraft_stand = '2027-02-13' where id = ${annaId}`;
  await sql`update tco.tour_spieler set trainer = 'athletik', trainer_seit = '2027-02-13', kraft = 100, form = 0, kraft_stand = '2027-02-13' where id = ${benId}`;
  // Samstag: Turnier der nächsten Woche anlegen, beide melden; Montag 20:01 auslosen
  zeit = B('2027-02-13', 10);
  await lauf(zeit);
  const turnier = (await anna('GET', T)).body.naechstes.id as string;
  assert.equal((await anna('POST', `${T}/turnier/${turnier}/meldung`, { plan: 'sicher' })).status, 200);
  assert.equal((await ben('POST', `${T}/turnier/${turnier}/meldung`, { plan: 'sicher' })).status, 200);
  zeit = B('2027-02-15', 20, 1);
  assert.equal((await lauf(zeit)).ausgelost, 1);
  const lesen = async (c: Client, id: string) => (await c('GET', `${T}/spiel/${id}`)).body as SpielAntwort;
  const mein = (await anna('GET', T)).body.meinSpiel as { id: string; termin: string };
  // Spielbeginn: eingefroren – mit dem Zusatz des Taktik-Coachs im eigenen Profil
  zeit = new Date(Date.parse(mein.termin) + 10_000);
  const g = await lesen(anna, mein.id), ich = g.namen.indexOf('Anna Aufsteigerin') as 0 | 1;
  assert.equal(g.status, 'laeuft');
  assert.deepEqual([g.duell!.profile[ich].wechselPlus, g.wechsel!.uebrig], [1, WECHSEL_MAX + 1]);
  // Ben (Athletik-Coach) hat den Zusatz nicht – spielt er im selben Spiel, sieht er drei Wechsel
  const benSpiel = (await ben('GET', T)).body.meinSpiel as { id: string };
  const h = await lesen(ben, benSpiel.id), er = h.namen.indexOf('Ben Break-Ball') as 0 | 1;
  assert.deepEqual([h.duell!.profile[er].wechselPlus, h.wechsel!.uebrig], [undefined, WECHSEL_MAX]);

  // Das Ergebnis steht mit dem Einfrieren fest: Verliert Anna, wird mit Mira Matchball gebucht, sonst mit Hedi Henkelpott
  const e = await ausspielen(g.duell!), sieg = e.sieger === ich, coach: CoachId = sieg ? 'titel' : 'kopf';
  await sql`update tco.tour_spieler set trainer = ${coach} where id = ${annaId}`;
  await lauf(zeit);
  const a = await zeile(annaId), b = await zeile(benId), da = a.daten as TourSpieler, db = b.daten as TourSpieler;
  assert.deepEqual((await lesen(anna, mein.id)).ergebnis, e);
  assert.equal(a.form, sieg ? 2.5 : -1, `Form mit ${COACHES[coach].name}`);
  assert.equal(a.form, formNach(0, sieg, da, coach));
  assert.equal(a.kraft, 100 - kraftKosten(e.saetze.length, e.spiele, da, coach));
  // Ben: Jule Laufweg spart Kraft
  const eb = (await lesen(ben, benSpiel.id)).ergebnis!;
  assert.equal(b.kraft, 100 - kraftKosten(eb.saetze.length, eb.spiele, db, 'athletik'));
  assert.ok(b.kraft > 100 - kraftKosten(eb.saetze.length, eb.spiele, db), 'weniger Kraft verbraucht als ohne Coach');
});

test('Migration 270: Die alten Trainer bleiben gültig, neue Kennungen passen, Unsinn lehnt die Datenbank ab', async () => {
  for (const id of COACH_IDS) await sql`update tco.tour_spieler set trainer = ${id} where id = ${benId}`;
  await assert.rejects(sql`update tco.tour_spieler set trainer = 'Kein Coach!' where id = ${benId}`);
  // eine Kennung, die das Programm nicht (mehr) kennt, wirkt wie kein Coach
  await sql`update tco.tour_spieler set trainer = 'frueher' where id = ${benId}`;
  const r = await ben('GET', T);
  assert.deepEqual([r.status, r.body.trainer, r.body.woche.hoechstens], [200, 'frueher', 6]);
  const vorher = (await zeile(benId)).punkte_frei as number;
  assert.equal((await ben('POST', `${T}/steigern`, { wert: 'nerven' })).body.punkteFrei, vorher - 1, 'kein Rabatt, kein Fehler');
  await sql`update tco.tour_spieler set trainer = null, trainer_seit = null where id = ${benId}`;
});
