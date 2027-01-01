/**
 * Club-Tour Teil 2: Outfits durch Erfolge, Trainer (Rabatt beim Steigern, 28-Tage-Sperre), Taktikwechsel im laufenden
 * Spiel (nur das eigene, höchstens drei, ab dem nächsten Spiel, nichts doppelt gebucht, Folgerunde mit dem neuen Sieger),
 * Motor-Version und echtes Tennis als Punktequelle (jede Quelle, Deckel je Woche, idempotent).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { MOTOR_VERSION, ausspielen, type DuellErgebnis, type DuellOpt } from '../../modules/tco/web/tennis/tour/duell.js';
import {
  ECHT_WOCHE, TRAINER_SPERRE_TAGE, WECHSEL_MAX, formNach, gruppeVon, kraftKosten, neuerSpieler, preis, type TourSpieler,
} from '../../modules/tco/web/tennis/tour/regeln.js';
import { OUTFIT_BEDINGUNG } from '../../modules/tco/web/tennis/tour/kollektion.js';
import type { PlanId } from '../../modules/tco/web/tennis/logik/spieler.js';
import { berlinZeit, plusTage } from '../../modules/tco/server/tour/regeln.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { lauf, liveStelle, naechstesSpiel, tourRuhe, tourStellen } = await import('../../modules/tco/server/tour/ablauf.js');
const { echtesTennis } = await import('../../modules/tco/server/tour/echt.js');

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

// ---------- Uhr: Beginn am Samstag, 02.01.2027; gespielt wird das Turnier der Woche ab Montag, 04.01.2027 ----------
const B = (tag: string, stunde: number, minute = 0, sekunde = 0) => new Date(berlinZeit(tag, stunde).getTime() + minute * 60000 + sekunde * 1000);
let zeit = B('2027-01-02', 10);
const ANNA_NR = '0000000811', BEN_NR = '0000000812';
const MITGLIEDER: [string, string, string, string][] = [['anna', ANNA_NR, 'Anna', 'Aufschlag'], ['ben', BEN_NR, 'Ben', 'Beispiel']];
let anna: Client, ben: Client, dora: Client;
let annaId = '', benutzerAnna = '', benutzerBen = '';

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  // Kurzsatz bis 4: mehrere Spiele (Games), aber schnell gerechnet
  tourStellen({ uhr: () => zeit, format: 'kurz', faul: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into core.roles (id, name, description) values ('TOUR', 'Club-Tour', 'darf mitspielen') on conflict do nothing`;
  await sql`insert into core.role_permissions (role_id, permission) values ('TOUR', 'tco.tour:edit') on conflict do nothing`;
  for (const u of ['anna', 'ben', 'dora']) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['TOUR'] })).status, 200);
  }
  for (const [u, adrnr, vorname, nachname] of MITGLIEDER) {
    await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${adrnr}, ${vorname}, ${nachname}, '2020-01-01')`;
    await sql`insert into tco.mitgliedera (adrnr) values (${adrnr}) on conflict do nothing`;
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${adrnr} from core.users where username = ${u}`;
  }
  [anna, ben, dora] = [await anmelden('anna'), await anmelden('ben'), await anmelden('dora')];
  const ids = await sql`select username, id::text as id from core.users where username in ('anna', 'ben')`;
  benutzerAnna = ids.find((x) => x.username === 'anna')!.id as string;
  benutzerBen = ids.find((x) => x.username === 'ben')!.id as string;
});
after(async () => { await tourRuhe(); await app?.close(); await sql.end(); });

const spieler = (name: string, werte: Partial<TourSpieler['werte']> = {}, mehr: Partial<TourSpieler> = {}): TourSpieler => {
  const s = neuerSpieler(name);
  return { ...s, ...mehr, werte: { ...s.werte, ...werte } };
};
const mitOutfit = (s: TourSpieler, outfit: string): TourSpieler => ({ ...s, aussehen: { ...s.aussehen, outfit } });
const ANNA = spieler('Anna Aufsteigerin', { vorhand: 12 });

test('Outfits: beim Anlegen nur die freien, nach Erfolgen mehr – gesperrte lehnt der Server ab', async () => {
  let r = (await anna('GET', T)).body;
  assert.deepEqual([r.spieler, r.trainer, r.trainerWechselAb, r.erfolge, r.outfits, r.echt],
    [null, null, null, { siege: 0, turniere: 0, halbfinale: 0, titel: 0, finale: 0, echt: 0, dezember: 0 }, ['vereinsshirt', 'training'], { woche: 0, hoechstens: ECHT_WOCHE, liste: [] }]);
  assert.deepEqual([r.kopf, r.tassen], [[], []], 'ohne Erfolge keine Kopfbedeckung und keine Tasse');
  let a = await anna('PUT', `${T}/spieler`, { spieler: mitOutfit(ANNA, 'polo') });
  assert.equal(a.status, 400);
  assert.match(a.body.message, /gesperrt/);
  assert.equal((await anna('PUT', `${T}/spieler`, { spieler: mitOutfit(ANNA, 'training') })).status, 200);
  assert.equal((await ben('PUT', `${T}/spieler`, { spieler: spieler('Ben Break-Ball') })).status, 200);
  [{ id: annaId }] = await sql`select id::text as id from tco.tour_spieler where adrnr = ${ANNA_NR}` as unknown as { id: string }[];
  // Kopfbedeckung und lange Hose sind ebenfalls gesperrt; eine unbekannte Kopfbedeckung gibt es nicht
  for (const mehr of [{ kopf: 'beanie-schwarz' }, { kopf: 'zylinder' }, { unterteil: 'lang' as const }]) {
    const x = await anna('PUT', `${T}/spieler`, { spieler: { ...ANNA, aussehen: { ...ANNA.aussehen, outfit: 'training', ...mehr } } });
    assert.equal(x.status, 400, JSON.stringify(mehr));
  }
  for (const o of ['polo', 'trainingsjacke', 'hoodie', 'meister', 'light', 'glory', 'christmas', 'softshell']) assert.equal((await anna('PUT', `${T}/spieler`, { spieler: mitOutfit(ANNA, o) })).status, 400, o);

  // ein früheres Turnier, das Anna gewonnen hat (drei Runden) – und ein Sieg, der im Tableau noch nicht zu sehen ist
  const [t] = await sql`insert into tco.tour_turniere (woche, kategorie, name, status, feld, runden, ende) values ('2026-12-21', 250, 'Probe-Cup', 'fertig', 8, 3, '2026-12-27 20:30+01') returning id::text as id`;
  for (const runde of [0, 1, 2]) {
    await sql`insert into tco.tour_spiele (turnier_id, runde, pos, a_spieler, a_name, b_cpu, b_name, termin, saat, sieger, status)
              values (${t.id}, ${runde}, 0, ${annaId}, 'Anna Aufsteigerin', '{"name":"Probe Gegner"}', 'Probe Gegner', ${B('2026-12-24', 20, runde)}, 1, 0, 'fertig')`;
  }
  await sql`insert into tco.tour_punkte (turnier_id, woche, spieler_id, punkte, runden_gewonnen, sieg, sichtbar_ab) values (${t.id}, '2026-12-21', ${annaId}, 250, 3, true, '2026-12-27 20:30+01')`;
  const [u] = await sql`insert into tco.tour_turniere (woche, kategorie, name, status, feld, runden) values ('2026-12-28', 250, 'Noch-nicht-Cup', 'laeuft', 8, 3) returning id::text as id`;
  await sql`insert into tco.tour_spiele (turnier_id, runde, pos, a_spieler, a_name, b_cpu, b_name, termin, saat, sieger, status)
            values (${u.id}, 0, 0, ${annaId}, 'Anna Aufsteigerin', '{"name":"Probe Gegner"}', 'Probe Gegner', ${new Date(zeit.getTime() - 10 * 60000)}, 1, 0, 'fertig')`;
  r = (await anna('GET', T)).body;
  assert.deepEqual(r.erfolge, { siege: 3, turniere: 1, halbfinale: 1, titel: 1, finale: 1, echt: 0, dezember: 1 }, 'nur was im Tableau schon sichtbar ist');
  // ein Turnier im Dezember gespielt und gewonnen, damit Platz 1 der Rangliste
  assert.deepEqual(r.outfits, ['vereinsshirt', 'training', 'light', 'polo', 'hype', 'meister', 'hoodie', 'glory', 'classichoodie', 'christmas', 'softshell', 'windbreaker']);
  assert.deepEqual(r.outfits, Object.keys(OUTFIT_BEDINGUNG).filter((k) => OUTFIT_BEDINGUNG[k].frei({ ...r.erfolge, rang: r.rang })));
  assert.deepEqual(r.kopf, [], 'für die erste Mütze fehlt noch ein Turnier');
  // Sammelstück: der Sieg in der Weihnachtswoche bringt die Weihnachtstasse – der noch nicht sichtbare Sieg nichts
  assert.deepEqual(r.tassen, [{ ausgabe: 'weihnacht', name: 'Weihnachtstasse 2026', motiv: 'stern', farbe: 0xc8102e, druck: 0xf4f4f0, henkel: 0xf4f4f0, turnier: 'Probe-Cup', kategorie: 250, woche: '2026-12-21', am: new Date('2026-12-27T20:30:00+01:00').toISOString() }]);
  const rang = (await anna('GET', `${T}/rangliste`)).body as { name: string; tassen: number }[];
  assert.deepEqual(rang.map((z) => [z.name, z.tassen]), [['Anna Aufsteigerin', 1]]);
  a = await anna('PUT', `${T}/spieler`, { spieler: mitOutfit(ANNA, 'trainingsjacke') });
  assert.equal(a.status, 400, 'fünf Turniere fehlen noch');
  a = await anna('PUT', `${T}/spieler`, { spieler: mitOutfit(ANNA, 'meister') });
  assert.deepEqual([a.status, a.body.spieler.aussehen.outfit], [200, 'meister']);
  assert.deepEqual((await ben('GET', T)).body.outfits, ['vereinsshirt', 'training'], 'Erfolge gelten nur für den eigenen Spieler');
  assert.deepEqual((await ben('GET', T)).body.tassen, [], 'Tassen ebenso');
  // zwei gespielte Turniere schalten die erste Mütze frei, vier die lange Hose
  const mehr: string[] = [];
  for (const [i, woche] of ['2026-11-30', '2026-12-07', '2026-12-14'].entries()) {
    const [x] = await sql`insert into tco.tour_turniere (woche, kategorie, name, status, feld, runden, ende) values (${woche}, 500, ${`Vor-Cup ${i}`}, 'fertig', 8, 3, ${`${woche} 20:30+01`}) returning id::text as id`;
    await sql`insert into tco.tour_punkte (turnier_id, woche, spieler_id, punkte, runden_gewonnen, sieg, sichtbar_ab) values (${x.id}, ${woche}, ${annaId}, 0, 0, false, ${`${woche} 20:30+01`})`;
    mehr.push(x.id as string);
    const k = await anna('PUT', `${T}/spieler`, { spieler: { ...ANNA, aussehen: { ...ANNA.aussehen, outfit: 'meister', kopf: 'beanie-schwarz' } } });
    assert.equal(k.status, i === 0 ? 200 : 200, 'ab dem zweiten Turnier frei, danach getragen');
    const l = await anna('PUT', `${T}/spieler`, { spieler: { ...ANNA, aussehen: { ...ANNA.aussehen, outfit: 'meister', kopf: 'beanie-schwarz', unterteil: 'lang' } } });
    assert.equal(l.status, i === 2 ? 200 : 400, `lange Hose nach ${i + 2} Turnieren`);
  }
  r = (await anna('GET', T)).body;
  assert.deepEqual([r.kopf, r.spieler.aussehen.kopf, r.spieler.aussehen.unterteil, r.erfolge.turniere], [['beanie-schwarz'], 'beanie-schwarz', 'lang', 4]);
  assert.equal(r.tassen.length, 1, 'gespielte Turniere ohne Sieg bringen keine Tasse');
  // Kopfbedeckung wieder ablegen: das Feld fehlt dann
  a = await anna('PUT', `${T}/spieler`, { spieler: mitOutfit(ANNA, 'meister') });
  assert.deepEqual([a.status, a.body.spieler.aussehen.kopf, a.body.spieler.aussehen.unterteil], [200, undefined, undefined]);
  await sql`delete from tco.tour_turniere where id in ${sql(mehr)}`;
  // die Probe-Turniere wieder weg: Die Turnierwoche unten beginnt ohne Vorgeschichte
  await sql`delete from tco.tour_turniere where id in (${t.id}, ${u.id})`;
  assert.equal((await anna('PUT', `${T}/spieler`, { spieler: mitOutfit({ ...ANNA, name: 'Anna Aufsteigerin' }, 'meister') })).status, 200, 'ein schon getragenes Outfit darf bleiben');
});

test('Trainer: Rabatt beim Steigern in seiner Gruppe, Wechsel frühestens nach 28 Tagen', async () => {
  const frei = async () => (await anna('GET', T)).body.punkteFrei as number;
  const start = await frei();
  assert.deepEqual([preis(12), preis(12, true), preis(8, true), gruppeVon('vorhand'), gruppeVon('tempo')], [2, 1, 1, 'technik', 'koerper']);
  // ohne Trainer: voller Preis
  assert.equal((await anna('POST', `${T}/steigern`, { wert: 'vorhand' })).body.punkteFrei, start - 2);
  assert.equal((await anna('POST', `${T}/trainer`, { trainer: 'yoga' })).status, 400);
  let r = await anna('POST', `${T}/trainer`, { trainer: 'technik' });
  assert.deepEqual([r.status, r.body], [200, { ok: true, trainer: 'technik', trainerWechselAb: plusTage('2027-01-02', TRAINER_SPERRE_TAGE) }]);
  // mit Techniktrainer: Vorhand (13 → 14) kostet 1 statt 2; Tempo gehört zum Körper und kostet wie immer; nie weniger als 1
  assert.equal((await anna('POST', `${T}/steigern`, { wert: 'vorhand' })).body.punkteFrei, start - 3);
  assert.equal((await anna('POST', `${T}/steigern`, { wert: 'tempo' })).body.punkteFrei, start - 4);
  assert.equal((await anna('POST', `${T}/steigern`, { wert: 'aufschlag' })).body.punkteFrei, start - 5, 'Preis 1 bleibt 1');
  r = (await anna('GET', T));
  assert.deepEqual([r.body.trainer, r.body.trainerWechselAb], ['technik', '2027-01-30']);
  // Sperre
  r = await anna('POST', `${T}/trainer`, { trainer: 'kopf' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /erst ab dem 30\.01\.2027/);
  r = await anna('POST', `${T}/trainer`, { trainer: 'technik' });
  assert.deepEqual([r.status, r.body.trainerWechselAb], [200, '2027-01-30'], 'derselbe Trainer: nichts ändert sich');
  const merk = zeit;
  zeit = B('2027-01-29', 23);
  assert.equal((await anna('POST', `${T}/trainer`, { trainer: 'kopf' })).status, 400, 'Tag 27');
  zeit = B('2027-01-30', 8);
  r = await anna('POST', `${T}/trainer`, { trainer: 'kopf' });
  assert.deepEqual([r.status, r.body.trainer, r.body.trainerWechselAb], [200, 'kopf', '2027-02-27']);
  zeit = merk;
  // zurück zum Techniktrainer für die weiteren Tests (direkt, die Sperre ist oben geprüft)
  await sql`update tco.tour_spieler set trainer = 'technik', trainer_seit = '2027-01-02' where id = ${annaId}`;
  assert.equal((await ben('GET', T)).body.trainer, null, 'ohne Wahl kein Trainer');
  assert.equal((await dora('POST', `${T}/trainer`, { trainer: 'kopf' })).status, 400, 'ohne Mitglied kein Tour-Spieler');
});

interface SpielAntwort {
  id: string; status: string; namen: [string, string]; duell: DuellOpt | null; ergebnis: DuellErgebnis | null; stand: number; nachspielbar: boolean;
  wechsel: { uebrig: number; moeglich: boolean; plan: PlanId } | null;
}
let turnier = '', meinId = '';

test('Taktikwechsel: nur im eigenen laufenden Spiel, ab dem nächsten Spiel, höchstens drei, nichts doppelt gebucht', async () => {
  // Samstag: Turnier der Woche anlegen, beide melden; Montag 20:01 auslosen
  await lauf(zeit);
  turnier = (await anna('GET', T)).body.turnier?.id ?? (await anna('GET', T)).body.naechstes.id;
  assert.ok(turnier);
  assert.equal((await anna('POST', `${T}/turnier/${turnier}/meldung`, { plan: 'sicher' })).status, 200);
  assert.equal((await ben('POST', `${T}/turnier/${turnier}/meldung`, { plan: 'sicher' })).status, 200);
  zeit = B('2027-01-04', 20, 1);
  assert.equal((await lauf(zeit)).ausgelost, 1);
  meinId = (await anna('GET', T)).body.meinSpiel.id as string;
  const termin = B('2027-01-07', 20);
  const lesen = async (c: Client = anna) => (await c('GET', `${T}/spiel/${meinId}`)).body as SpielAntwort;
  // vor dem Spiel: kein Wechsel
  let g = await lesen();
  assert.deepEqual([g.status, g.wechsel, g.stand, g.nachspielbar], ['offen', null, 0, true]);
  let r = await anna('POST', `${T}/spiel/${meinId}/wechsel`, { plan: 'tempo' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /läuft gerade nicht/);

  // Donnerstag 20:00:10 – Spielbeginn: eingefroren mit der Version des Motors
  zeit = new Date(termin.getTime() + 10_000);
  g = await lesen();
  const ich = g.namen.indexOf('Anna Aufsteigerin') as 0 | 1, gegner = (1 - ich) as 0 | 1;
  assert.deepEqual([g.status, g.ergebnis, g.duell!.version, g.nachspielbar, g.wechsel], ['laeuft', null, MOTOR_VERSION, true, { uebrig: WECHSEL_MAX, moeglich: true, plan: 'sicher' }]);
  assert.equal((await lesen(ben)).wechsel === null, g.namen[gegner] !== 'Ben Break-Ball', 'nur wer selbst spielt, sieht den Wechsel');
  // Für den Test: gleich starker Gegner und eine Saat, bei der der Wechsel (ab Spiel 1) den Sieger dreht
  const gleich: DuellOpt = { ...g.duell!, profile: [g.duell!.profile[0], g.duell!.profile[1]] };
  gleich.profile[gegner] = { ...g.duell!.profile[ich], name: g.duell!.profile[gegner].name, plan: g.duell!.profile[gegner].plan };
  let wahl: { saat: number; plan: PlanId; alt: DuellErgebnis; neu: DuellErgebnis } | null = null;
  for (let saat = 1; saat <= 80 && !wahl; saat++) {
    const alt = await ausspielen({ ...gleich, saat });
    for (const plan of ['tempo', 'netz'] as PlanId[]) {
      const neu = await ausspielen({ ...gleich, saat, wechsel: [{ seite: ich, abSpiel: 1, plan }] });
      if (neu.sieger !== alt.sieger) { wahl = { saat, plan, alt, neu }; break; }
    }
  }
  assert.ok(wahl, 'eine Saat, bei der der Wechsel den Sieger dreht');
  await sql`update tco.tour_spiele set saat = ${wahl.saat}, duell = ${sql.json({ ...gleich, saat: wahl.saat } as never)} where id = ${meinId}`;
  assert.equal((await lauf(zeit)).gerechnet, 4);
  g = await lesen();
  assert.deepEqual(g.ergebnis, wahl.alt);
  assert.deepEqual([g.stand, g.wechsel], [0, { uebrig: 3, moeglich: true, plan: 'sicher' }]);
  assert.deepEqual((await anna('GET', `${T}/spiel/${meinId}/stand`)).body, { stand: 0 });
  assert.equal(naechstesSpiel(wahl.alt, liveStelle(termin, zeit)), 1, '10 Sekunden nach Beginn läuft das erste Spiel');

  // Stand nach dem ersten Rechnen
  const zustand = async () => {
    const [sp] = await sql`select a_spieler::text as a, b_spieler::text as b, a_name, b_name, a_cpu, b_cpu, sieger, pos, gebucht from tco.tour_spiele where id = ${meinId}`;
    const [folge] = await sql`select a_name, b_name, a_spieler::text as a, b_spieler::text as b, status from tco.tour_spiele where turnier_id = ${turnier} and runde = 1 and pos = ${Math.floor((sp.pos as number) / 2)}`;
    const oben = (sp.pos as number) % 2 === 0;
    const punkte = await sql`select coalesce(s.name, p.cpu_name) as name, p.punkte from tco.tour_punkte p left join tco.tour_spieler s on s.id = p.spieler_id
                              where p.turnier_id = ${turnier} and (s.name = any(${[sp.a_name, sp.b_name]}::text[]) or p.cpu_name = any(${[sp.a_name, sp.b_name]}::text[]))`;
    const leute = await sql`select id::text as id, name, daten, kraft, form from tco.tour_spieler where id = any(${[sp.a, sp.b].filter(Boolean)}::bigint[])`;
    return { sp, weiter: (oben ? folge.a_name : folge.b_name) as string, folgeStatus: folge.status as string, punkte, leute };
  };
  /** alles so, als wäre das Spiel genau einmal mit diesem Ergebnis gerechnet worden */
  const pruefen = async (e: DuellErgebnis, text: string) => {
    const z = await zustand(), sieger = e.sieger === 0 ? z.sp.a_name : z.sp.b_name, verlierer = e.sieger === 0 ? z.sp.b_name : z.sp.a_name;
    assert.equal(z.sp.sieger, e.sieger, text);
    assert.equal(z.weiter, sieger, `${text}: in der nächsten Runde steht der Sieger`);
    assert.equal(z.folgeStatus, 'offen');
    assert.deepEqual(z.punkte.map((p) => [p.name, p.punkte]), [[verlierer, 0]], `${text}: Punkte nur für den Verlierer, einmal`);
    for (const p of z.leute) {
      const seite = p.id === z.sp.a ? 0 : 1, d = p.daten as TourSpieler;
      assert.equal(p.kraft, Math.max(0, 100 - kraftKosten(e.saetze.length, e.spiele, d)), `${text}: Kraft von ${p.name} einmal abgezogen`);
      assert.equal(p.form, formNach(0, seite === e.sieger, d), `${text}: Form von ${p.name} einmal gebucht`);
    }
  };
  await pruefen(wahl.alt, 'erstes Rechnen');

  // fremdes Spiel, falscher Plan, ohne Mitglied
  const [fremd] = await sql`select id::text as id from tco.tour_spiele where turnier_id = ${turnier} and runde = 0 and a_spieler is distinct from ${annaId} and b_spieler is distinct from ${annaId} limit 1`;
  r = await anna('POST', `${T}/spiel/${fremd.id}/wechsel`, { plan: 'tempo' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /eigenen Spiel/);
  assert.equal((await anna('POST', `${T}/spiel/${meinId}/wechsel`, { plan: 'irgendwas' })).status, 400);
  assert.equal((await dora('POST', `${T}/spiel/${meinId}/wechsel`, { plan: 'tempo' })).status, 400);
  r = await anna('POST', `${T}/spiel/${meinId}/wechsel`, { plan: 'sicher' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /spielst du schon/);
  await pruefen(wahl.alt, 'abgelehnte Wechsel ändern nichts');

  // 1. Wechsel: gilt ab Spiel 1, der Anfang bleibt, der Sieger dreht sich
  r = await anna('POST', `${T}/spiel/${meinId}/wechsel`, { plan: wahl.plan });
  assert.equal(r.status, 200);
  g = r.body as SpielAntwort;
  assert.deepEqual(g.duell!.wechsel, [{ seite: ich, abSpiel: 1, plan: wahl.plan }]);
  assert.deepEqual([g.stand, g.wechsel, g.nachspielbar], [1, { uebrig: 2, moeglich: true, plan: wahl.plan }, true]);
  assert.deepEqual(g.ergebnis, wahl.neu);
  assert.deepEqual(await ausspielen(g.duell!), g.ergebnis, 'der Browser spielt dasselbe Spiel nach');
  assert.equal(g.ergebnis!.spielEnde[0], wahl.alt.spielEnde[0], 'bis zur Wechselstelle identisch');
  assert.notEqual(g.ergebnis!.sieger, wahl.alt.sieger);
  assert.deepEqual((await ben('GET', `${T}/spiel/${meinId}/stand`)).body, { stand: 1 });
  await pruefen(wahl.neu, 'nach dem 1. Wechsel');

  // 2. Wechsel mitten im dritten Spiel: gilt ab Spiel 3, die ersten drei Spiele bleiben
  const e1 = g.ergebnis!;
  zeit = new Date(termin.getTime() + ((e1.spielEnde[1] + e1.spielEnde[2]) / 2 / 2) * 1000);
  r = await anna('POST', `${T}/spiel/${meinId}/wechsel`, { plan: 'variation' });
  assert.equal(r.status, 200);
  g = r.body as SpielAntwort;
  assert.deepEqual(g.duell!.wechsel!.at(-1), { seite: ich, abSpiel: 3, plan: 'variation' });
  assert.deepEqual(g.ergebnis!.spielEnde.slice(0, 3), e1.spielEnde.slice(0, 3), 'der gespielte Teil bleibt');
  assert.deepEqual([g.stand, g.wechsel!.uebrig, g.wechsel!.plan], [2, 1, 'variation']);
  await pruefen(g.ergebnis!, 'nach dem 2. Wechsel');

  // an der Live-Stelle schon zu Ende: kein Wechsel mehr
  const e2 = g.ergebnis!;
  zeit = new Date(termin.getTime() + (e2.dauer / 2 + 1) * 1000);
  assert.deepEqual((await lesen()).wechsel, { uebrig: 1, moeglich: false, plan: 'variation' });
  r = await anna('POST', `${T}/spiel/${meinId}/wechsel`, { plan: 'netz' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /schon entschieden/);
  // im letzten Spiel wirkt ein Wechsel auch nicht mehr
  zeit = new Date(termin.getTime() + ((e2.spielEnde.at(-2)! + e2.dauer) / 2 / 2) * 1000);
  assert.equal((await anna('POST', `${T}/spiel/${meinId}/wechsel`, { plan: 'netz' })).status, 400);

  // 3. Wechsel, dann ist Schluss
  zeit = new Date(termin.getTime() + 12_000);
  r = await anna('POST', `${T}/spiel/${meinId}/wechsel`, { plan: 'druckRH' });
  assert.equal(r.status, 200);
  g = r.body as SpielAntwort;
  assert.deepEqual([g.stand, g.wechsel, g.duell!.wechsel!.length], [3, { uebrig: 0, moeglich: false, plan: 'druckRH' }, 3]);
  r = await anna('POST', `${T}/spiel/${meinId}/wechsel`, { plan: 'tempo' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /3-mal/);
  await pruefen(g.ergebnis!, 'nach dem 3. Wechsel');
  assert.deepEqual(await ausspielen(g.duell!), g.ergebnis);
  const letztes = g.ergebnis!;

  // nach 30 Minuten: nicht mehr live; das Tableau zeigt den neuen Sieger in der nächsten Runde
  zeit = new Date(termin.getTime() + 31 * 60000);
  g = await lesen();
  assert.deepEqual([g.status, g.wechsel, g.stand], ['fertig', null, 3]);
  assert.equal((await anna('POST', `${T}/spiel/${meinId}/wechsel`, { plan: 'tempo' })).status, 400);
  const t = (await anna('GET', `${T}/turnier/${turnier}`)).body;
  const mein = t.spiele.find((s: { id: string }) => s.id === meinId), sieger = letztes.sieger === 0 ? mein.a.name : mein.b.name;
  const folge = t.spiele.find((s: { runde: number; pos: number }) => s.runde === 1 && s.pos === Math.floor(mein.pos / 2));
  assert.equal(mein.sieger, letztes.sieger);
  assert.equal((mein.pos % 2 === 0 ? folge.a : folge.b).name, sieger, 'Folgerunde zeigt den Sieger nach dem Wechsel');
  assert.equal((await lauf(zeit)).gerechnet, 0, 'kein weiteres Rechnen');
  await pruefen(letztes, 'nach dem Lauf');
});

test('Wechsel wird abgelehnt, wenn das Folgespiel schon begonnen hat; Motor-Version: altes Spiel ist nicht nachspielbar', async () => {
  // künstlich: Folgespiel eingefroren, Uhr zurück in das Live-Fenster, ein Wechsel wäre sonst noch frei
  const [sp] = await sql`select pos, duell, stand, sieger from tco.tour_spiele where id = ${meinId}`;
  const d = sp.duell as DuellOpt;
  await sql`update tco.tour_spiele set duell = ${sql.json({ ...d, wechsel: d.wechsel!.slice(0, 2) } as never)} where id = ${meinId}`;
  await sql`update tco.tour_spiele set status = 'laeuft' where turnier_id = ${turnier} and runde = 1 and pos = ${Math.floor((sp.pos as number) / 2)}`;
  const merk = zeit;
  zeit = B('2027-01-07', 20, 0, 12);
  const r = await anna('POST', `${T}/spiel/${meinId}/wechsel`, { plan: 'tempo' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nächste Runde hat schon begonnen/);
  const [nach] = await sql`select stand, sieger, duell from tco.tour_spiele where id = ${meinId}`;
  assert.deepEqual([nach.stand, nach.sieger, (nach.duell as DuellOpt).wechsel!.length], [sp.stand, sp.sieger, 2], 'nichts geändert');
  await sql`update tco.tour_spiele set status = 'offen' where turnier_id = ${turnier} and runde = 1 and pos = ${Math.floor((sp.pos as number) / 2)}`;

  // Spiel mit einer älteren Version des Motors: Ergebnis bleibt, aber kein Nachspielen und kein Wechsel
  await sql`update tco.tour_spiele set duell = ${sql.json({ ...d, wechsel: [], version: MOTOR_VERSION - 1 } as never)} where id = ${meinId}`;
  let g = (await anna('GET', `${T}/spiel/${meinId}`)).body as SpielAntwort;
  assert.deepEqual([g.nachspielbar, g.wechsel, !!g.ergebnis], [false, { uebrig: 3, moeglich: false, plan: d.profile[g.namen.indexOf('Anna Aufsteigerin')].plan ?? 'sicher' }, true]);
  const a = await anna('POST', `${T}/spiel/${meinId}/wechsel`, { plan: 'tempo' });
  assert.equal(a.status, 400);
  assert.match(a.body.message, /älteren Version/);
  // ganz ohne Version (Spiele aus Teil 1)
  const { version: _v, ...ohne } = d;
  await sql`update tco.tour_spiele set duell = ${sql.json(ohne as never)} where id = ${meinId}`;
  g = (await anna('GET', `${T}/spiel/${meinId}`)).body as SpielAntwort;
  assert.equal(g.nachspielbar, false);
  await sql`update tco.tour_spiele set duell = ${sql.json(d as never)} where id = ${meinId}`;
  zeit = merk;
  // Ansehen bis zwei Tage nach Spielbeginn, das Ergebnis bleibt danach
  const [{ termin }] = await sql`select termin from tco.tour_spiele where id = ${meinId}`;
  const nachStunden = async (h: number) => { zeit = new Date((termin as Date).getTime() + h * 3600000); return (await anna('GET', `${T}/spiel/${meinId}`)).body as SpielAntwort; };
  g = await nachStunden(47);
  assert.deepEqual([g.nachspielbar, !!g.duell, !!g.ergebnis], [true, true, true]);
  g = await nachStunden(48);
  assert.deepEqual([g.nachspielbar, g.duell, !!g.ergebnis], [false, null, true]);
  assert.ok((await sql`select duell from tco.tour_spiele where id = ${meinId}`)[0].duell, 'gelöscht wird nichts');
  zeit = merk;
});

test('Echtes Tennis: Buchung, Trainerstunde, Sieg im Spielbericht, bessere LK – Deckel je Woche, ab dem Anlagetag, idempotent', async () => {
  // Mittwoch, 13.01.2027, 12:00 – Fenster: 30.12. bis 13.01.; die Tour-Spieler gibt es seit dem 01.01.
  zeit = B('2027-01-13', 12);
  // Erst die Turnierwoche zu Ende spielen: Ist Anna noch im Turnier, buchte der Lauf weiter unten sonst ihre Form mit
  await lauf(zeit);
  await sql`update tco.tour_spieler set angelegt_am = '2027-01-01 12:00+01', echt_stand = null`;
  const vorher = async (id = annaId) => (await sql`select punkte_frei, form from tco.tour_spieler where id = ${id}`)[0] as { punkte_frei: number; form: number };
  const start = await vorher(), [{ id: benId }] = await sql`select id::text as id from tco.tour_spieler where adrnr = ${BEN_NR}`, startBen = await vorher(benId as string);
  await sql`update tco.tour_spieler set form = 0 where id = ${annaId}`;

  const buchung = (bid: string, tag: string, von: string, bis: string, status: string, benutzer: string | null, mehr: { spieler?: string; kunde?: string } = {}) =>
    sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz, benutzer_id, spieler)
        values (${bid}, ${tag}, ${von}, ${bis}, ${mehr.kunde ?? 'ANNA AUFSCHLAG'}, ${status}, 'Platz 1', ${benutzer}, ${mehr.spieler ?? null})`;
  await buchung('T1', '2027-01-04', '18:00', '19:00', '1', benutzerAnna);                              // Woche 1: zählt
  await buchung('T2', '2027-01-05', '10:00', '11:00', '3', benutzerAnna);                              // Abo-Termin: zählt nur über den QR-Code in der Halle
  await buchung('T3', '2027-01-06', '18:00', '19:00', '2', benutzerAnna);                              // storniert
  await buchung('T4', '2027-01-08', '18:00', '19:00', '1', benutzerAnna);                              // dritte der Woche: zählt
  await buchung('T4b', '2027-01-08', '20:00', '21:00', '1', benutzerAnna);                             // vierte der Woche: über dem Deckel
  await buchung('T5', '2026-12-31', '10:00', '11:00', '1', benutzerAnna);                              // vor dem Anlagetag
  await buchung('T6', '2027-01-11', '18:00', '19:00', '1', benutzerBen, { spieler: 'Anna  Aufschlag', kunde: 'BEN BEISPIEL' }); // Ben bucht für Anna
  await buchung('T7', '2027-01-12', '18:00', '19:00', '1', benutzerAnna);                              // Woche 2: zählt
  await buchung('T8', '2027-01-13', '18:00', '19:00', '1', benutzerAnna);                              // heute Abend: noch nicht gespielt
  await buchung('T9', '2027-01-11', '08:00', '09:00', '1', null);                                      // EP3 ohne Benutzer: nicht eindeutig
  await buchung('T10', '2027-01-11', '09:00', '10:00', '1', benutzerBen, { spieler: 'Niemand Unbekannt', kunde: 'BEN BEISPIEL' }); // Name gibt es nicht
  // Trainerstunde: dienstags 16–17 Uhr im Winter 2026/27; am 12.01. ist laut Trainingsplan kein Training
  await sql`insert into tco.tn_trainingszeit (adrnr, jahr, saison, wochentag, von, bis) values (${ANNA_NR}, 2026, 'WINTER', 2, '16:00', '17:00')`;
  await sql`insert into tco.trainingsplan (jahr) values (2027) on conflict do nothing`;
  await sql`insert into tco.trainingsplan_termine (jahr, datum, titel, kein_training) values (2027, '2027-01-12', 'Platzpflege', true)`;
  // Spielbericht vom 09.01.: Einzel gewonnen, Doppel verloren, zweites Doppel kampflos gewonnen; ein Entwurf zählt nicht
  await sql`update tco.mitgliedera set id_nr = '10000001' where adrnr = ${ANNA_NR}`;
  const person = (name: string, id_nr: string) => ({ rang: 1, name, id_nr });
  const offen: [null, null] = [null, null];
  const daten = {
    format: '4er', osr: '', zuschauer: null, beginn: '10:00', ende: '14:00', bemerkungen: '',
    einzel: [{ a: [person('Aufschlag, Anna', '10000001')], b: [person('Gegnerin, Gesa', '20000001')], saetze: [[6, 2], [6, 3], offen], wertung: 'gespielt', sieger: null }],
    doppel: [
      { a: [person('Aufschlag, Anna', '10000001'), person('Partnerin, Paula', '10000002')], b: [person('Gegnerin, Gesa', '20000001'), person('Gegnerin, Gitta', '20000002')], saetze: [[3, 6], [2, 6], offen], wertung: 'gespielt', sieger: null },
      { a: [person('Aufschlag, Anna', '10000001'), person('Partnerin, Paula', '10000002')], b: [null, null], saetze: [offen, offen, offen], wertung: 'wo', sieger: 'a' },
    ],
  };
  const tag1 = await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values ('Winter 2026/27', '2027-01-09', 'Damen Bezirksliga', 'TC Test 1', 'TV Beispielstadt 1') returning id`;
  const tag2 = await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values ('Winter 2026/27', '2027-01-10', 'Damen Bezirksliga', 'TC Test 1', 'SV Musterdorf 1') returning id`;
  await sql`insert into tco.sb_berichte (spieltag_id, daten, status) values (${tag1[0].id}, ${sql.json(daten as never)}, 'eingereicht'), (${tag2[0].id}, ${sql.json(daten as never)}, 'entwurf')`;
  // LK: beim ersten Blick wird nur der Stand gemerkt
  await sql`insert into tco.mitglieder_lk (adrnr, jahr, lk, stand) values (${ANNA_NR}, 2026, 12.5, '2026-06-01')`;

  let e = await echtesTennis(zeit);
  assert.deepEqual(e, { spieler: 2, gutschriften: 6, ausgelassen: 2 });
  const liste = await sql`select art, quelle, tag::text as tag, punkte, form from tco.tour_echt where spieler_id = ${annaId} order by tag, art, quelle`;
  assert.deepEqual(liste.map((x) => [x.art, x.tag, x.punkte, x.form]), [
    ['buchung', '2027-01-04', 1, 0], ['trainer', '2027-01-05', 1, 0], ['buchung', '2027-01-08', 1, 0], ['sieg', '2027-01-09', 0, 2],
    ['buchung', '2027-01-11', 1, 0], ['buchung', '2027-01-12', 1, 0],
  ]);
  assert.deepEqual(await vorher(), { punkte_frei: start.punkte_frei + 5, form: 2 }, 'fünf Trainingspunkte, Form +2');
  assert.equal((await sql`select count(*)::int as n from tco.tour_echt where spieler_id = ${benId}`)[0].n, 0, 'Ben hat für Anna gebucht, nicht selbst gespielt');
  assert.deepEqual(await vorher(benId as string), startBen);
  // idempotent: der Lauf sieht heute nicht noch einmal nach; auch erzwungen entsteht nichts doppelt
  assert.deepEqual(await echtesTennis(zeit), { spieler: 0, gutschriften: 0, ausgelassen: 0 });
  assert.deepEqual(await echtesTennis(zeit, { alle: true }), { spieler: 2, gutschriften: 0, ausgelassen: 2 });
  assert.equal((await lauf(zeit)).echt, 0);
  assert.deepEqual(await vorher(), { punkte_frei: start.punkte_frei + 5, form: 2 });

  // nur das eigene Mitglied sieht seine Gutschriften
  let r = (await anna('GET', T)).body;
  assert.deepEqual([r.echt.woche, r.echt.hoechstens, r.echt.liste.length, r.punkteFrei, r.form], [2, ECHT_WOCHE, 6, start.punkte_frei + 5, 2]);
  assert.deepEqual(r.echt.liste.map((x: { art: string }) => x.art).sort(), ['buchung', 'buchung', 'buchung', 'buchung', 'sieg', 'trainer']);
  assert.deepEqual(Object.keys(r.echt.liste[0]).sort(), ['art', 'form', 'punkte', 'tag', 'text']);
  assert.match(r.echt.liste.find((x: { art: string }) => x.art === 'sieg').text, /Sieg im Einzel/);
  assert.deepEqual((await ben('GET', T)).body.echt, { woche: 0, hoechstens: ECHT_WOCHE, liste: [] });

  // LK verbessert (kleiner als beim letzten Stand): +2 Trainingspunkte, einmal; eine schlechtere LK bringt nichts
  await sql`insert into tco.mitglieder_lk (adrnr, jahr, lk, stand) values (${ANNA_NR}, 2027, 11.8, '2027-01-12')`;
  e = await echtesTennis(zeit, { alle: true });
  assert.equal(e.gutschriften, 1);
  assert.deepEqual(await vorher(), { punkte_frei: start.punkte_frei + 7, form: 2 });
  assert.equal((await echtesTennis(zeit, { alle: true })).gutschriften, 0);
  await sql`update tco.mitglieder_lk set lk = 12.2, stand = '2027-01-13' where adrnr = ${ANNA_NR} and jahr = 2027`;
  assert.equal((await echtesTennis(zeit, { alle: true })).gutschriften, 0);
  r = (await anna('GET', T)).body;
  const lk = r.echt.liste.find((x: { art: string }) => x.art === 'lk');
  assert.deepEqual([lk.punkte, lk.tag, lk.text], [2, '2027-01-12', 'LK verbessert: von 12,5 auf 11,8']);
  assert.equal(r.echt.woche, 2, 'die LK zählt nicht zum Deckel');

  // am nächsten Tag holt der Lauf die Buchung vom Vorabend nach – die dritte der Woche; eine vierte gibt es nicht
  await buchung('T11', '2027-01-13', '20:00', '21:00', '1', benutzerAnna);
  zeit = B('2027-01-14', 9);
  assert.equal((await lauf(zeit)).echt, 1);
  assert.equal((await lauf(zeit)).echt, 0);
  r = (await anna('GET', T)).body;
  assert.deepEqual([r.echt.woche, r.punkteFrei], [3, start.punkte_frei + 8]);
  // der Sieg hebt die Form höchstens bis zum Höchstwert
  await sql`update tco.tour_spieler set form = 9.5 where id = ${annaId}`;
  await sql`update tco.sb_berichte set status = 'eingereicht' where spieltag_id = ${tag2[0].id}`;
  assert.equal((await echtesTennis(zeit, { alle: true })).gutschriften, 1);
  assert.equal((await vorher()).form, 10);
});
