/**
 * Club-Tour – Forderungsspiele außer der Reihe: fordern, annehmen, ablehnen (ohne Nachteil), zurückziehen, verfallen;
 * das Spiel rechnet der Lauf wie ein Turnierspiel; Kraft, Form und Trainingspunkte genau einmal, nie Ranglistenpunkte;
 * jede Grenze (je Woche, je Gegner, offene Forderungen, Kraft, Terminüberschneidung), Matchplan-Wechsel, Absage durch den Vorstand.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DuellErgebnis, DuellOpt } from '../../modules/tco/web/tennis/tour/duell.js';
import {
  FORDERUNG, forderungForm, forderungKraft, forderungPunkte, formNach, kraftKosten, neuerSpieler, type TourSpieler,
} from '../../modules/tco/web/tennis/tour/regeln.js';
import { berlinZeit } from '../../modules/tco/server/tour/regeln.js';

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
const { lauf, tourRuhe, tourStellen } = await import('../../modules/tco/server/tour/ablauf.js');
const { forderungTermin, forderungenWerten } = await import('../../modules/tco/server/tour/forderung.js');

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

// ---------- Uhr: Dienstag, 05.01.2027 (Woche ab Montag, 04.01.) ----------
const B = (tag: string, stunde: number, minute = 0, sekunde = 0) => new Date(berlinZeit(tag, stunde).getTime() + minute * 60000 + sekunde * 1000);
let zeit = B('2027-01-05', 10);
const LEUTE: [string, string, string, string, string][] = [
  ['anna', '0000000821', 'Anna', 'Aufschlag', 'Anna Aufsteigerin'], ['ben', '0000000822', 'Ben', 'Beispiel', 'Ben Break-Ball'], ['cleo', '0000000823', 'Cleo', 'Clemens', 'Cleo Cross'],
  ['dan', '0000000824', 'Dan', 'Dorn', 'Dan Doppelfehler'], ['eva', '0000000825', 'Eva', 'Ernst', 'Eva Einstand'],
];
const c: Record<string, Client> = {}, id: Record<string, string> = {};

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  tourStellen({ uhr: () => zeit, format: 'kurz', faul: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into core.roles (id, name, description) values ('TOUR', 'Club-Tour', 'darf mitspielen') on conflict do nothing`;
  await sql`insert into core.role_permissions (role_id, permission) values ('TOUR', 'tco.tour:edit') on conflict do nothing`;
  for (const u of [...LEUTE.map((l) => l[0]), 'gast']) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['TOUR'] })).status, 200);
    c[u] = await anmelden(u);
  }
  for (const [u, adrnr, vorname, nachname] of LEUTE) {
    await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${adrnr}, ${vorname}, ${nachname}, '2020-01-01')`;
    await sql`insert into tco.mitgliedera (adrnr) values (${adrnr}) on conflict do nothing`;
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${adrnr} from core.users where username = ${u}`;
  }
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

const neu = (name: string, mehr: Partial<TourSpieler> = {}): TourSpieler => ({ ...neuerSpieler(name), ...mehr });
interface Stand { kraft: number; form: number; punkte: number }
const stand = async (wer: string): Promise<Stand> => {
  const [s] = await sql`select kraft::float8 as kraft, form::float8 as form, punkte_frei as punkte from tco.tour_spieler where id = ${id[wer]}`;
  return s as unknown as Stand;
};
const fordern = (wer: string, gegner: string, plan = 'sicher') => c[wer]('POST', `${T}/forderung`, { gegner: id[gegner], plan });
const liste = async (wer: string) => (await c[wer]('GET', `${T}/forderungen`)).body;
const zehntel = (x: number) => Math.round(x * 10) / 10;
/** Nummer der zuletzt angelegten Forderung von → an */
const nr = async (von: string, an: string): Promise<string> =>
  ((await sql`select id::text as id from tco.tour_forderungen where von_spieler = ${id[von]} and an_spieler = ${id[an]} order by id desc limit 1`)[0].id as string);
const spielVon = async (f: string) => (await sql`select id::text as id, termin, status, sieger, ergebnis, duell, gebucht from tco.tour_spiele where forderung_id = ${f}`)[0];

test('Regeln: halbe Kraft, Form als Fleißpunkte, Trainingspunkte, Termin zur nächsten Viertelstunde', () => {
  const s = neu('Probe'), ruhig = neu('Ruhig', { zuege: ['ruhig'] });
  assert.equal(forderungKraft(2, 20, s), Math.round(kraftKosten(2, 20, s) * 0.5));
  assert.ok(forderungKraft(3, 30, s) < kraftKosten(3, 30, s));
  assert.deepEqual([forderungForm(0, true, s), forderungForm(0, false, s)], [1, 0.3], 'Sieg +1, Niederlage +0,3');
  assert.deepEqual([forderungForm(0, true, ruhig), forderungForm(0, false, ruhig)], [0.5, 0.2], '„Ruhig“ halbiert');
  assert.equal(forderungForm(0, true, s, 'kopf') >= 1, true);
  assert.equal(forderungForm(9.8, true, s), 10, 'gedeckelt');
  assert.ok(forderungForm(0, true, s) < formNach(0, true, s), 'weniger als ein Turniersieg');
  assert.ok(forderungForm(0, false, s) < forderungForm(0, true, s), 'der Sieg bringt mehr');
  assert.deepEqual([forderungPunkte(true), forderungPunkte(false), FORDERUNG.jeWoche, FORDERUNG.tageOffen], [2, 1, 2, 3]);
  assert.equal(forderungTermin(B('2027-01-05', 10)).getTime(), B('2027-01-05', 10, 15).getTime());
  assert.equal(forderungTermin(B('2027-01-05', 10, 5)).getTime(), B('2027-01-05', 10, 15).getTime());
  assert.equal(forderungTermin(B('2027-01-05', 10, 6)).getTime(), B('2027-01-05', 10, 30).getTime(), 'frühestens zehn Minuten später');
});

test('Voraussetzungen: nur mit eigenem Tour-Spieler, nicht sich selbst, nur Spieler von Mitgliedern', async () => {
  assert.equal((await c.gast('POST', `${T}/forderung`, { gegner: '1', plan: 'sicher' })).status, 400, 'ohne Mitglied');
  let r = await c.anna('POST', `${T}/forderung`, { gegner: '1', plan: 'sicher' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Lege zuerst/);
  assert.deepEqual((await liste('anna')).liste, [], 'ohne Spieler leer');
  for (const [u, adrnr, , , name] of LEUTE) {
    assert.equal((await c[u]('PUT', `${T}/spieler`, { spieler: neu(name) })).status, 200, name);
    [{ id: id[u] }] = await sql`select id::text as id from tco.tour_spieler where adrnr = ${adrnr}` as unknown as { id: string }[];
  }
  r = await fordern('anna', 'anna');
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Dich selbst/);
  r = await c.anna('POST', `${T}/forderung`, { gegner: '999999', plan: 'sicher' });
  assert.equal(r.status, 404, 'Computergegner und Unbekannte haben keine Nummer');
  assert.equal((await c.anna('POST', `${T}/forderung`, { gegner: id.ben, plan: 'gibtsnicht' })).status, 400);
  const l = await liste('anna');
  assert.deepEqual(l.woche, { gewertet: 0, hoechstens: 2 });
  assert.deepEqual(l.gegner.map((g: { name: string; sperre: string | null }) => [g.name, g.sperre]), [['Ben Break-Ball', null], ['Cleo Cross', null], ['Dan Doppelfehler', null], ['Eva Einstand', null]]);
  // Rangliste nennt die Nummer zum Fordern nur bei fremden Tour-Spielern
  assert.deepEqual((await c.anna('GET', `${T}/rangliste`)).body, []);
});

let f1 = '', f2 = '';
test('Fordern und annehmen: Spiel wird angesetzt, vom Lauf gerechnet; Kraft und Form sofort, Trainingspunkte mit dem sichtbaren Ergebnis – alles genau einmal', async () => {
  const vorher = { anna: await stand('anna'), ben: await stand('ben') };
  assert.equal((await fordern('anna', 'ben', 'netz')).status, 200);
  f1 = await nr('anna', 'ben');
  zeit = B('2027-01-05', 10, 1);
  assert.equal((await fordern('dan', 'anna')).status, 200);
  f2 = await nr('dan', 'anna');
  // zwischen zwei Spielern nur eine offene Forderung – egal in welcher Richtung
  for (const [a, b] of [['anna', 'ben'], ['ben', 'anna']]) {
    const r = await fordern(a, b);
    assert.equal(r.status, 400);
    assert.match(r.body.message, /schon eine Forderung offen/);
  }
  assert.deepEqual((await c.ben('GET', T)).body.forderungen, { offen: 1, gewertet: 0, hoechstens: 2 }, 'Zähler am Reiter');
  let lb = await liste('ben');
  assert.deepEqual([lb.liste.length, lb.liste[0].rolle, lb.liste[0].gegner, lb.liste[0].status, lb.liste[0].spiel], [1, 'an', 'Anna Aufsteigerin', 'offen', null]);
  assert.equal(lb.gegner.find((g: { name: string }) => g.name === 'Anna Aufsteigerin').sperre, 'Forderung ist schon offen');
  assert.doesNotMatch(JSON.stringify(lb), /Aufschlag|000000082/, 'nur Spielernamen, keine Mitgliedsdaten');
  // annehmen darf nur der Geforderte
  assert.equal((await c.anna('POST', `${T}/forderung/${f1}/annehmen`, { plan: 'tempo' })).status, 404);
  assert.equal((await c.cleo('POST', `${T}/forderung/${f1}/annehmen`, { plan: 'tempo' })).status, 404);
  assert.equal((await c.cleo('POST', `${T}/forderung/${f1}/ablehnen`)).status, 404);
  assert.equal((await c.ben('DELETE', `${T}/forderung/${f1}`)).status, 404, 'zurückziehen nur der Fordernde');

  zeit = B('2027-01-05', 10, 6);
  await handyAn(c.anna, 'anna'); await handyAn(c.ben, 'ben');
  const a = await c.ben('POST', `${T}/forderung/${f1}/annehmen`, { plan: 'tempo' });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.termin, B('2027-01-05', 10, 30).toISOString());
  assert.equal((await c.ben('POST', `${T}/forderung/${f1}/annehmen`, { plan: 'tempo' })).status, 400, 'nicht zweimal');
  await pushRuhe();
  assert.deepEqual(post, [{ an: 'anna', titel: 'Club-Tour: Forderung angenommen', text: 'Gegen Ben Break-Ball, Dienstag, 05.01., 10:30 Uhr. Passt dein Matchplan?', pfad: '/tco/tour', art: 'tco:TOUR_GEGNER' }], 'nur der Fordernde – wer annimmt, weiß es');
  post.length = 0;
  assert.deepEqual(vorher, { anna: await stand('anna'), ben: await stand('ben') }, 'vor dem Spiel ändert sich nichts');
  // „Dein nächstes Spiel“ zeigt das Forderungsspiel
  const mein = (await c.anna('GET', T)).body.meinSpiel;
  assert.deepEqual([mein.id, mein.forderung, mein.status, mein.a.ich, mein.b.name], [a.body.spiel, true, 'offen', true, 'Ben Break-Ball']);
  // Terminüberschneidung: Anna kann Dans Forderung jetzt nicht für dieselbe Zeit annehmen
  const k = await c.anna('POST', `${T}/forderung/${f2}/annehmen`, { plan: 'sicher' });
  assert.equal(k.status, 400);
  assert.match(k.body.message, /Du hast um diese Zeit schon ein Spiel/);

  // Matchplan vor dem Forderungsspiel ändern: jede Seite nur ihren eigenen
  const plaene = async () => { const [x] = await sql`select plan_von, plan_an from tco.tour_forderungen where id = ${f1}`; return [x.plan_von, x.plan_an]; };
  assert.equal((await c.anna('GET', T)).body.vorbereitung.plan, 'netz');
  assert.equal((await c.anna('POST', `${T}/spiel/${a.body.spiel}/plan`, { plan: 'konter' })).status, 200);
  assert.deepEqual(await plaene(), ['konter', 'tempo']);
  assert.equal((await c.ben('POST', `${T}/spiel/${a.body.spiel}/plan`, { plan: 'vorhand' })).status, 200);
  assert.deepEqual(await plaene(), ['konter', 'vorhand']);
  assert.equal((await c.cleo('POST', `${T}/spiel/${a.body.spiel}/plan`, { plan: 'netz' })).status, 400);

  zeit = B('2027-01-05', 10, 20);
  assert.equal((await lauf(zeit)).gerechnet, 0, 'noch nicht fällig');
  assert.equal((await c.anna('GET', `${T}/spiel/${a.body.spiel}`)).body.duell, null, 'vor dem Termin keine Eingaben');
  zeit = B('2027-01-05', 10, 31);
  assert.equal((await lauf(zeit)).gerechnet, 1);
  const g = await spielVon(f1), e = g.ergebnis as DuellErgebnis, d = g.duell as DuellOpt;
  assert.equal(g.status, 'fertig');
  assert.deepEqual([d.profile[0].plan, d.profile[1].plan, d.profile[0].name, d.profile[1].name], ['konter', 'vorhand', 'Anna Aufsteigerin', 'Ben Break-Ball'], 'jede Seite mit ihrem Matchplan');
  const kosten = forderungKraft(e.saetze.length, e.spiele, neu('x'));
  assert.ok(kosten >= 1 && kosten < kraftKosten(e.saetze.length, e.spiele, neu('x')), 'weniger Kraft als ein Turnierspiel');
  const soll = (wer: 'anna' | 'ben', seite: 0 | 1): Stand => ({ kraft: vorher[wer].kraft - kosten, form: e.sieger === seite ? 1 : 0.3, punkte: vorher[wer].punkte });
  const lese = async (wer: string) => { const s = await stand(wer); return { ...s, form: zehntel(s.form) }; };
  assert.deepEqual([await lese('anna'), await lese('ben')], [soll('anna', 0), soll('ben', 1)], 'Kraft und Form gebucht, Trainingspunkte noch nicht');
  assert.equal((await lauf(zeit)).gerechnet, 0);
  assert.deepEqual([await lese('anna'), await lese('ben')], [soll('anna', 0), soll('ben', 1)], 'zweiter Lauf bucht nichts doppelt');

  // solange das Spiel übertragen wird, verrät nichts das Ergebnis
  let la = (await liste('anna')).liste.find((x: { id: string }) => x.id === f1);
  assert.deepEqual([la.status, la.spiel.status, la.spiel.saetze, la.spiel.gewonnen, la.punkte, la.meinPlan], ['angenommen', 'laeuft', null, null, null, 'konter']);
  const v = (await c.cleo('GET', `${T}/spiel/${a.body.spiel}`)).body;
  assert.deepEqual([v.turnier.name, v.status, v.namen, !!v.duell, v.wechsel], ['Forderungsspiel', 'laeuft', ['Anna Aufsteigerin', 'Ben Break-Ball'], true, null], 'jeder kann zuschauen');
  assert.equal((await c.anna('GET', `${T}/spiel/${a.body.spiel}`)).body.wechsel.uebrig, 3, 'Matchplan-Wechsel wie im Turnier');

  // Ergebnis sichtbar: Trainingspunkte – Sieg 2, Niederlage 1 – genau einmal
  zeit = B('2027-01-05', 11, 1);
  la = (await liste('anna')).liste.find((x: { id: string }) => x.id === f1);
  lb = await liste('ben');
  const annaSieg = e.sieger === 0;
  // Gegnerprofil: Das Forderungsspiel steht nur im direkten Vergleich der beiden, nie bei Dritten
  const pa = (await c.anna('GET', `${T}/profil/s${id.ben}`)).body, pc = (await c.cleo('GET', `${T}/profil/s${id.ben}`)).body;
  assert.deepEqual([pa.spiele, pa.bilanz, pa.vergleich.bilanz, pa.vergleich.spiele[0].turnier], [[], [0, 0], annaSieg ? [1, 0] : [0, 1], 'Forderungsspiel']);
  assert.deepEqual([pc.spiele, pc.vergleich.spiele], [[], []]);
  assert.deepEqual([la.status, la.spiel.status, la.spiel.gewonnen, la.punkte, la.spiel.saetze], ['gespielt', 'fertig', annaSieg, annaSieg ? 2 : 1, e.saetze]);
  const zb = lb.liste.find((x: { id: string }) => x.id === f1);
  assert.deepEqual([zb.spiel.gewonnen, zb.punkte, zb.spiel.saetze, zb.meinPlan], [!annaSieg, annaSieg ? 1 : 2, e.saetze.map((s) => [s[1], s[0]]), 'vorhand'], 'Sätze aus eigener Sicht');
  const mitPunkten = (s: Stand, sieg: boolean): Stand => ({ ...s, punkte: s.punkte + (sieg ? 2 : 1) });
  assert.deepEqual([await lese('anna'), await lese('ben')], [mitPunkten(soll('anna', 0), annaSieg), mitPunkten(soll('ben', 1), !annaSieg)]);
  await lauf(zeit);
  assert.deepEqual(await forderungenWerten(zeit), { verfallen: 0, gewertet: 0 });
  await liste('anna');
  assert.deepEqual([await lese('anna'), await lese('ben')], [mitPunkten(soll('anna', 0), annaSieg), mitPunkten(soll('ben', 1), !annaSieg)], 'nichts doppelt');
  assert.equal((await c.anna('POST', `${T}/spiel/${a.body.spiel}/wechsel`, { plan: 'sicher' })).status, 400, 'nach dem Ende kein Wechsel');

  // Rangliste, Bilanz und Erfolge bleiben unberührt
  const [p] = await sql`select count(*)::int as n from tco.tour_punkte`;
  assert.equal(p.n, 0, 'keine Ranglistenpunkte');
  assert.deepEqual((await c.anna('GET', `${T}/rangliste`)).body, []);
  const t = (await c.anna('GET', T)).body;
  assert.deepEqual([t.bilanz, t.erfolge.siege, t.ranglistenPunkte, t.rang, t.forderungen], [[0, 0], 0, 0, null, { offen: 1, gewertet: 1, hoechstens: 2 }]);
});

test('Grenzen: je Gegner eines je Woche, je Spieler zwei je Woche; Ablehnen ohne Nachteil; Zurückziehen', async () => {
  for (const [a, b] of [['anna', 'ben'], ['ben', 'anna']]) {
    const r = await fordern(a, b);
    assert.equal(r.status, 400);
    assert.match(r.body.message, /diese Woche schon ein Forderungsspiel/);
  }
  assert.equal((await liste('anna')).gegner.find((g: { name: string }) => g.name === 'Ben Break-Ball').sperre, 'diese Woche schon gespielt');
  // zweites gewertetes Spiel von Anna
  assert.equal((await fordern('anna', 'cleo')).status, 200);
  const f3 = await nr('anna', 'cleo');
  const a = await c.cleo('POST', `${T}/forderung/${f3}/annehmen`, { plan: 'sicher' });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.termin, B('2027-01-05', 11, 15).toISOString());
  assert.deepEqual((await liste('anna')).woche, { gewertet: 2, hoechstens: 2 });
  // Dans Forderung von vorhin: Anna ist für diese Woche voll
  let r = await c.anna('POST', `${T}/forderung/${f2}/annehmen`, { plan: 'sicher' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Du hast diese Woche schon 2 gewertete Forderungsspiele/);
  // Ablehnen kostet niemanden etwas
  const vorher = [await stand('anna'), await stand('dan')];
  assert.equal((await c.anna('POST', `${T}/forderung/${f2}/ablehnen`)).status, 200);
  assert.deepEqual([await stand('anna'), await stand('dan')], vorher, 'kein Nachteil');
  assert.equal((await liste('dan')).liste[0].status, 'abgelehnt');
  r = await c.anna('POST', `${T}/forderung/${f2}/annehmen`, { plan: 'sicher' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nicht mehr offen/);
  // wer voll ist, fordert nicht und wird nicht gefordert
  r = await fordern('anna', 'dan');
  assert.match(r.body.message, /Du hast diese Woche schon 2 gewertete Forderungsspiele/);
  r = await fordern('dan', 'anna');
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Anna Aufsteigerin hat diese Woche schon 2 gewertete Forderungsspiele/);
  assert.match((await liste('dan')).gegner.find((g: { name: string }) => g.name === 'Anna Aufsteigerin').sperre, /schon 2 Forderungsspiele/);

  // Zurückziehen
  assert.equal((await fordern('dan', 'ben')).status, 200);
  const f4 = await nr('dan', 'ben');
  assert.equal((await c.dan('DELETE', `${T}/forderung/${f4}`)).status, 200);
  assert.equal((await c.ben('POST', `${T}/forderung/${f4}/annehmen`, { plan: 'sicher' })).status, 400);
  assert.equal((await liste('dan')).liste.find((x: { id: string }) => x.id === f4).status, 'zurueckgezogen');
  assert.equal((await c.ben('GET', T)).body.forderungen.offen, 0);

  // das zweite Spiel zu Ende bringen
  zeit = B('2027-01-05', 11, 50);
  assert.equal((await lauf(zeit)).gerechnet, 1);
  assert.equal((await liste('cleo')).liste[0].status, 'gespielt');
});

test('Verfallen nach drei Tagen ohne Antwort – ohne jede Wirkung', async () => {
  assert.equal((await fordern('dan', 'ben')).status, 200);
  const f = await nr('dan', 'ben'), vorher = [await stand('dan'), await stand('ben')];
  assert.equal((await liste('ben')).liste.find((x: { id: string }) => x.id === f).verfaellt, B('2027-01-08', 11, 50).toISOString());
  zeit = B('2027-01-08', 11, 49);
  assert.equal((await c.ben('GET', T)).body.forderungen.offen, 1);
  zeit = B('2027-01-08', 12);
  assert.equal((await c.ben('GET', T)).body.forderungen.offen, 0);
  const r = await c.ben('POST', `${T}/forderung/${f}/annehmen`, { plan: 'sicher' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /verfallen/);
  await lauf(zeit);
  assert.equal((await sql`select status from tco.tour_forderungen where id = ${f}`)[0].status, 'verfallen');
  assert.equal((await liste('dan')).liste.find((x: { id: string }) => x.id === f).status, 'verfallen');
  const kraft = (s: Stand) => ({ form: s.form, punkte: s.punkte });
  assert.deepEqual([await stand('dan'), await stand('ben')].map(kraft), vorher.map(kraft));
  assert.equal((await sql`select count(*)::int as n from tco.tour_spiele where forderung_id = ${f}`)[0].n, 0);
  // nach dem Verfall darf wieder gefordert werden
  assert.equal((await fordern('ben', 'dan')).status, 200);
  assert.equal((await c.ben('DELETE', `${T}/forderung/${await nr('ben', 'dan')}`)).status, 200);
});

test('Neue Woche: Grenzen gelten je Woche; höchstens drei offene Forderungen; Mindestkraft', async () => {
  zeit = B('2027-01-10', 18);
  for (const g of ['ben', 'cleo', 'eva']) assert.equal((await fordern('dan', g)).status, 200, g);
  zeit = B('2027-01-11', 9);
  await lauf(zeit);
  let r = await fordern('dan', 'anna');
  assert.equal(r.status, 400);
  assert.match(r.body.message, /schon 3 offene Forderungen/);
  assert.deepEqual((await liste('anna')).woche, { gewertet: 0, hoechstens: 2 }, 'neue Woche, neuer Zähler');
  assert.equal((await fordern('anna', 'ben', 'tempo')).status, 200, 'gegen denselben Gegner in der neuen Woche wieder');
  // Mindestkraft zum Fordern und zum Annehmen
  await sql`update tco.tour_spieler set kraft = 10, kraft_stand = '2027-01-11' where id = ${id.eva}`;
  r = await fordern('eva', 'cleo');
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Zum Fordern brauchst du mindestens 30 % Kraft – du hast 10 %/);
  r = await c.eva('POST', `${T}/forderung/${await nr('dan', 'eva')}/annehmen`, { plan: 'sicher' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Zum Annehmen brauchst du mindestens 30 % Kraft/);
  assert.equal((await sql`select status from tco.tour_forderungen where id = ${await nr('dan', 'eva')}`)[0].status, 'offen', 'bleibt offen');
});

test('Pflege: Vorstand sieht alle Forderungen und sagt eine ab, solange das Spiel nicht begonnen hat', async () => {
  assert.equal((await c.anna('GET', `${T}/pflege/forderungen`)).status, 403);
  const f = await nr('dan', 'ben');
  const a = await c.ben('POST', `${T}/forderung/${f}/annehmen`, { plan: 'sicher' });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal((await liste('ben')).woche.gewertet, 1);
  const p = (await admin('GET', `${T}/pflege/forderungen`)).body as { id: string; von: string; an: string; status: string; absagbar: boolean }[];
  const z = p.find((x) => x.id === f)!;
  assert.deepEqual([z.von, z.an, z.status, z.absagbar], ['Dan Doppelfehler', 'Ben Break-Ball', 'angenommen', true]);
  assert.equal(p.find((x) => x.id === f1)!.absagbar, false, 'gespielt');
  assert.equal((await c.anna('POST', `${T}/pflege/forderung/${f}/absagen`)).status, 403);
  assert.equal((await admin('POST', `${T}/pflege/forderung/${f}/absagen`)).status, 200);
  assert.equal((await sql`select count(*)::int as n from tco.tour_spiele where forderung_id = ${f}`)[0].n, 0, 'Spiel entfällt');
  assert.deepEqual([(await liste('ben')).woche.gewertet, (await liste('ben')).liste.find((x: { id: string }) => x.id === f).status], [0, 'abgesagt'], 'die Woche ist wieder frei');
  assert.equal((await admin('POST', `${T}/pflege/forderung/${f}/absagen`)).status, 400);
  assert.equal((await admin('POST', `${T}/pflege/forderung/${f1}/absagen`)).status, 400, 'Gespieltes bleibt');
  assert.equal((await admin('POST', `${T}/pflege/forderung/999999/absagen`)).status, 404);
});

test('Matchplan-Wechsel im laufenden Forderungsspiel: neu gerechnet, Kraft und Form ersetzt statt doppelt gebucht', async () => {
  const f = await nr('anna', 'ben');
  zeit = B('2027-01-11', 9, 1);
  const a = await c.ben('POST', `${T}/forderung/${f}/annehmen`, { plan: 'sicher' });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.termin, B('2027-01-11', 9, 15).toISOString());
  await lauf(zeit);
  const vorher = { anna: await stand('anna'), ben: await stand('ben') };
  zeit = B('2027-01-11', 9, 15, 5);
  const w = await c.anna('POST', `${T}/spiel/${a.body.spiel}/wechsel`, { plan: 'sicher' });
  assert.equal(w.status, 200, JSON.stringify(w.body));
  assert.equal(w.body.wechsel.uebrig, 2);
  const g = await spielVon(f), e = g.ergebnis as DuellErgebnis, kosten = forderungKraft(e.saetze.length, e.spiele, neu('x'));
  assert.equal((g.duell as DuellOpt).wechsel?.length, 1);
  for (const [wer, seite] of [['anna', 0], ['ben', 1]] as const) {
    const s = await stand(wer);
    assert.equal(s.kraft, vorher[wer].kraft - kosten, `${wer}: Kraft einmal`);
    assert.equal(zehntel(s.form), forderungForm(zehntel(vorher[wer].form), e.sieger === seite, neu('x')), `${wer}: Form einmal`);
    assert.equal(s.punkte, vorher[wer].punkte, 'Trainingspunkte erst mit dem sichtbaren Ergebnis');
  }
  zeit = B('2027-01-11', 9, 46);
  assert.deepEqual(await forderungenWerten(zeit), { verfallen: 0, gewertet: 1 });
  assert.deepEqual(await forderungenWerten(zeit), { verfallen: 0, gewertet: 0 });
  assert.equal((await stand('anna')).punkte, vorher.anna.punkte + (e.sieger === 0 ? 2 : 1));
  assert.equal((await stand('ben')).punkte, vorher.ben.punkte + (e.sieger === 1 ? 2 : 1));
  assert.equal((await sql`select count(*)::int as n from tco.tour_punkte where spieler_id is not null`)[0].n, 0, 'weiter keine Ranglistenpunkte für Tour-Spieler');
});

test('Löschen eines Tour-Spielers nimmt seine Forderungen und deren Spiele mit', async () => {
  const [vor] = await sql`select count(*)::int as n from tco.tour_spiele where forderung_id is not null`;
  assert.ok(vor.n >= 3);
  await sql`delete from tco.tour_spieler where id = ${id.ben}`;
  const [f] = await sql`select count(*)::int as n from tco.tour_forderungen where von_spieler = ${id.ben} or an_spieler = ${id.ben}`;
  const [g] = await sql`select count(*)::int as n from tco.tour_spiele g where g.forderung_id is not null and not exists (select 1 from tco.tour_forderungen f where f.id = g.forderung_id)`;
  assert.deepEqual([f.n, g.n], [0, 0]);
  assert.equal((await liste('anna')).liste.every((x: { gegner: string }) => x.gegner !== 'Ben Break-Ball'), true);
});
