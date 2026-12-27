/**
 * Trainingsplaner (Platzverwaltung → Training & Sperrzeiten → Wochenplan): Ferienfreigabe im Buchungskalender, Zeiträume und Trainer,
 * Entwürfe, Weiterrollen ins Folgejahr, alte Abos „Jugendtraining“, Serie ohne Ferien und die Vorgabe der Stundenprüfung.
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
const P = '/api/m/tco/platz';
const A = `${P}/admin`;
const ANNA = '0000000401';

/** heute in Oberthal + n Tage */
function tag(n: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const d = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + n, 12));
  return d.toISOString().slice(0, 10);
}

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
const userId = async (name: string) => (await sql`select id::text as id from core.users where username = ${name}`)[0].id as string;
const TRAINER = '0000000402';
const wt = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay() || 7;
const plus = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** nächster Mittwoch ab übermorgen (im Buchungsfenster) = Ferientag; die Woche danach wieder Training */
const FERIEN = (() => { let d = tag(2); while (wt(d) !== 3) d = plus(d, 1); return d; })();
const NORMAL = plus(FERIEN, 7);
const HALLE = {
  name: 'Halle', art: 'HALLE', aliase: 'Tennishalle', sort: 1, gueltig_von: '2026-01-01', gueltig_bis: '9999-12-31', wochentage: '1234567',
  zeit_von: '08:00', zeit_bis: '22:00', raster: 60, dauer_min: 60, dauer_max: 120, vorlauf_min: 1, vorlauf_max: 30, storno_frist: 24,
  max_offen: 0, abrechnen: false, aktiv: true, hinweis: null,
};
let halle = 0;
let anna: ReturnType<typeof client>;
const leer = { datum_von: null, datum_bis: null, zeit_von: null, zeit_bis: null };
const eingabe = (x: Record<string, unknown> = {}, z: Record<string, unknown> = {}) => ({
  ids: [], bezeichnung: 'Jugendtraining', art: 'TRAINING', gruppe: 'U12', hinweis: null, ferien_frei: true, status: 'AKTIV',
  zeitraeume: [{ id: null, datum_von: tag(0), datum_bis: plus(NORMAL, 7), wochentage: '3', zeit_von: '15:00', zeit_bis: '18:00', plaetze: [halle], trainer: [{ adrnr: TRAINER, ...leer }], ...z }], ...x,
});
const buchen = (c: ReturnType<typeof client>, datum: string, von = '16:00', bis = '17:00') => c('POST', `${P}/buchungen`, { platz_id: halle, datum, von, bis });

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${ANNA}, 'Anna', 'Spielerin', '2020-01-01'), (${TRAINER}, 'Tom', 'Trainer', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr, trainer) values (${TRAINER}, true) on conflict (adrnr) do update set trainer = true`;
  await sql`insert into tco.ferien (datum, jahr, ferien) values (${FERIEN}, ${Number(FERIEN.slice(0, 4))}, 'Testferien')`;
  await admin('POST', '/api/admin/roles', { id: 'SPIELER', name: 'Spieler', permissions: ['tco.platzbuchung:edit'] });
  await admin('POST', '/api/admin/users', { username: 'anna', displayName: 'anna', password: 'start-passwort', roles: ['SPIELER'] });
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}) on conflict (adrnr) do nothing`;
  await sql`insert into tco.mitglied_benutzer (adrnr, benutzer_id) values (${ANNA}, ${await userId('anna')})`;
  anna = await anmelden('anna');
  assert.equal((await admin('POST', `${A}/plaetze`, HALLE)).status, 200);
  halle = (await sql`select id from tco.plaetze where name = 'Halle'`)[0].id;
});
after(async () => { await app.close(); await sql.end(); });

let id = 0;
/** Plan der Saison, in der der Tag liegt */
async function plan(datum = NORMAL) {
  const erst = (await admin('GET', `${A}/planer`)).body;
  const s = erst.saisonen.find((x: { von: string; bis: string }) => x.von <= datum && datum <= x.bis);
  return (await admin('GET', `${A}/planer?saison=${s.key}`)).body;
}

test('Rechte: nur die Platzverwaltung plant', async () => {
  assert.equal((await anna('GET', `${A}/planer`)).status, 403);
  assert.equal((await anna('POST', `${A}/planer/training`, eingabe())).status, 403);
});

test('Training mit Ferienfreigabe: in den Ferien buchbar, sonst belegt', async () => {
  const p = await admin('POST', `${A}/planer/pruefen`, eingabe());
  assert.equal(p.status, 200, JSON.stringify(p.body));
  assert.deepEqual(p.body.zeitraeume[0].frei, [{ datum: FERIEN, grund: 'Testferien', stunden: 3 }]);
  assert.equal((await sql`select 1 from tco.platzbelegungen`).length, 0, 'Prüfen sichert nichts');
  const r = await admin('POST', `${A}/planer/training`, eingabe());
  assert.equal(r.status, 200, JSON.stringify(r.body));
  id = r.body.id;
  assert.equal((await buchen(anna, NORMAL)).status, 400);
  const b = await buchen(anna, FERIEN);
  assert.equal(b.status, 200, JSON.stringify(b.body));
  const block = (await plan()).bloecke.find((x: { id: number }) => x.id === id);
  assert.equal(block.konflikte.length, 0, 'die Buchung in den Ferien ist kein Konflikt');
  assert.deepEqual([block.gruppe, block.trainer[0].adrnr], ['U12', TRAINER]);
  // ohne Freigabe wäre sie einer
  const ohne = await admin('POST', `${A}/planer/pruefen`, eingabe({ ids: [id], ferien_frei: false }, { id }));
  assert.deepEqual(ohne.body.zeitraeume[0].konflikte.map((k: { datum: string }) => k.datum), [FERIEN]);
});

test('Mitglieder sehen weder Gruppe noch Trainer', async () => {
  const r = await anna('GET', `${P}/tag?datum=${NORMAL}`);
  assert.equal(r.status, 200);
  assert.match(JSON.stringify(r.body), /Jugendtraining/);
  assert.doesNotMatch(JSON.stringify(r.body), /U12|Trainer, Tom|Tom Trainer/);
});

test('Weitere Zeiträume und Trainer: gemeinsam gesichert, entfernte Zeiträume fallen weg', async () => {
  const z = eingabe().zeitraeume[0];
  const spaeter = { ...z, datum_von: plus(NORMAL, 8), datum_bis: plus(NORMAL, 60), zeit_von: '17:00', zeit_bis: '19:00', trainer: [{ adrnr: TRAINER, ...leer, zeit_von: '17:00', zeit_bis: '18:00' }] };
  const e = eingabe({ ids: [id], zeitraeume: [{ ...z, id }, spaeter] });
  assert.equal((await admin('POST', `${A}/planer/training`, e)).status, 200);
  let rows = await sql`select id, training_id from tco.platzbelegungen order by datum_von`;
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.training_id === id));
  // Überschneidung mit sich selbst wird gemeldet (Enddatum vergessen)
  const doppelt = await admin('POST', `${A}/planer/pruefen`, eingabe({ ids: [id, rows[1].id], zeitraeume: [{ ...z, id }, { ...z, id: rows[1].id }] }));
  assert.match(doppelt.body.zeitraeume[1].konflikte[0].mit, /Zeitraum 1 desselben Trainings/);
  // Fehler im Trainer: nichts wird gesichert
  for (const [t, wort] of [[{ adrnr: ANNA, ...leer }, /Trainer/], [{ adrnr: TRAINER, ...leer, zeit_von: '10:00', zeit_bis: '16:00' }, /Uhrzeit/], [{ adrnr: TRAINER, ...leer, datum_bis: plus(NORMAL, 300) }, /Datum/]] as const) {
    const f = await admin('POST', `${A}/planer/training`, eingabe({ ids: [id, rows[1].id], zeitraeume: [{ ...z, id, trainer: [t] }] }));
    assert.equal(f.status, 400); assert.match(f.body.error ?? f.body.message, wort);
  }
  assert.equal((await sql`select 1 from tco.platzbelegungen`).length, 2);
  // veralteter Stand
  assert.equal((await admin('POST', `${A}/planer/training`, eingabe({ ids: [id, 99999] }, { id }))).status, 400);
  assert.equal((await admin('POST', `${A}/planer/training`, eingabe({ ids: [id, rows[1].id] }, { id }))).status, 200);
  rows = await sql`select id, training_id from tco.platzbelegungen`;
  assert.deepEqual(rows.map((r) => [r.id, r.training_id]), [[id, null]]);
});

test('Entwurf belegt nichts, bis er veröffentlicht ist', async () => {
  const r = await admin('POST', `${A}/planer/training`, eingabe({ status: 'ENTWURF' }, { zeit_von: '19:00', zeit_bis: '20:00' }));
  const p = await plan();
  assert.equal(p.bloecke.find((x: { id: number }) => x.id === r.body.id).entwurf, true);
  const [vor] = await sql`select aktiv from tco.platzbelegungen where id = ${r.body.id}`;
  assert.equal(vor.aktiv, false);
  assert.equal((await admin('POST', `${A}/planer/veroeffentlichen`, { saison: p.saison.key, art: 'HALLE' })).status, 200);
  assert.equal((await buchen(anna, NORMAL, '19:00', '20:00')).status, 400);
  assert.equal((await admin('POST', `${A}/planer/veroeffentlichen`, { saison: p.saison.key, art: 'HALLE' })).status, 400);
  assert.equal((await admin('POST', `${A}/planer/training/loeschen`, { ids: [r.body.id] })).status, 200);
  assert.equal((await sql`select 1 from tco.platzbelegung_trainer where belegung_id = ${r.body.id}`).length, 0);
});

test('Ins Folgejahr weiterrollen: Trainings als Entwürfe, Serien gebucht, nichts doppelt', async () => {
  const p = await plan(tag(0));
  const ziel = p.saisonen[2], alt = p.saisonen[0];
  const W = `${A}/planer/weiterrollen`;
  const q = await admin('POST', `${A}/planer/training`, eingabe({ gruppe: 'U15' }, { datum_von: alt.von, datum_bis: alt.bis, wochentage: '5' }));
  assert.equal(q.status, 200);
  // Serie des Vereins ohne Rechnung und ein Mitglieder-Abo (benutzer_id gesetzt), je drei Wochen am Dienstag
  let di = alt.von; while (wt(di) !== 2) di = plus(di, 1);
  for (const d of [di, plus(di, 7), plus(di, 14)]) {
    await sql`insert into tco.bookings (bid, datum, kunde, platz, time_start, time_ende, status, assigned, preis, benutzer_id)
              values ('8001', ${d}, 'BOULEGRUPPE', 'Halle', '20:00', '21:00', '3', 'X', 0, null), ('8002', ${d}, 'SPIELERIN, ANNA', 'Halle', '21:00', '22:00', '3', 'X', 0, ${await userId('anna')})`;
  }
  // im Ziel ist der zweite Termin schon anders belegt
  await sql`insert into tco.bookings (bid, datum, kunde, platz, time_start, time_ende, status, assigned, preis) values ('8003', ${plus(di, 371)}, 'FEST', 'Halle', '20:00', '21:00', '1', 'X', 0)`;
  assert.equal((await anna('GET', `${W}?saison=${ziel.key}&art=HALLE`)).status, 403);
  const v = (await admin('GET', `${W}?saison=${ziel.key}&art=HALLE`)).body;
  const t = v.trainings.find((x: { name: string }) => x.name === 'U15');
  assert.ok(t, JSON.stringify(v));
  assert.deepEqual(v.serien.map((x: Record<string, unknown>) => [x.bid, x.ab, x.letzter, x.termine, (x.belegt as unknown[]).length]), [['8001', plus(di, 364), plus(di, 378), 2, 1]]);
  const r = await admin('POST', W, { saison: ziel.key, art: 'HALLE', trainings: [t.schluessel], serien: ['8001'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /1 Training\(s\) als Entwurf angelegt, 1 Serie\(n\) mit 2 Terminen gebucht/);
  const neu = (await admin('GET', `${A}/planer?saison=${ziel.key}`)).body.bloecke.filter((x: { gruppe: string }) => x.gruppe === 'U15');
  assert.deepEqual(neu.map((x: Record<string, unknown>) => [x.entwurf, x.datum_von, x.datum_bis, (x.trainer as unknown[]).length]), [[true, ziel.von, ziel.bis, 1]]);
  const gebucht = await sql`select datum::text as datum, assigned, preis::int as preis from tco.bookings where kunde = 'BOULEGRUPPE' and datum >= ${ziel.von} order by datum`;
  assert.deepEqual(gebucht.map((x) => [x.datum, x.assigned, x.preis]), [[plus(di, 364), 'X', 0], [plus(di, 378), 'X', 0]]);
  // zweiter Aufruf legt nichts doppelt an
  const v2 = (await admin('GET', `${W}?saison=${ziel.key}&art=HALLE`)).body;
  assert.ok(!v2.trainings.some((x: { name: string }) => x.name === 'U15'));
  assert.equal(v2.serien[0].grund, 'steht schon in der neuen Saison');
  assert.equal((await admin('POST', W, { saison: ziel.key, art: 'HALLE', trainings: [t.schluessel] })).status, 400);
  assert.equal((await admin('POST', W, { saison: ziel.key, art: 'HALLE', serien: ['8001'] })).status, 400);
  await admin('POST', `${A}/planer/training/loeschen`, { ids: [neu[0].id] });
  await admin('POST', `${A}/planer/training/loeschen`, { ids: [q.body.id] });
});

test('Einzelbuchungen zeigen: Woche mit einzelnen Terminen, Training ruht in den Ferien', async () => {
  const montag = (d: string) => plus(d, 1 - wt(d));
  const p = await plan(FERIEN);
  await sql`delete from tco.bookings`;
  const neu = (bid: string, datum: string, kunde: string, von: string, bis: string, status: string) =>
    sql`insert into tco.bookings (bid, datum, kunde, platz, time_start, time_ende, status, preis) values (${bid}, ${datum}, ${kunde}, 'Halle', ${von}, ${bis}, ${status}, 10)`;
  await neu('9001', FERIEN, 'EINZEL, EVA', '16:00', '17:00', '1');
  await neu('9002', FERIEN, 'WEG, WILLI', '19:00', '20:00', '2');
  for (const d of [FERIEN, NORMAL]) { await neu('9003', d, 'ABO, ANNE', '20:00', '21:00', '3'); await neu('9004', d, 'JUGENDTRAINING', '15:00', '18:00', '3'); }
  const tagX = await admin('POST', `${A}/planer/training`, eingabe({ bezeichnung: 'Turnier', art: 'VERANSTALTUNG', gruppe: null, ferien_frei: false }, { datum_von: FERIEN, datum_bis: FERIEN, zeit_von: '10:00', zeit_bis: '12:00', trainer: [] }));
  assert.equal(tagX.status, 200, JSON.stringify(tagX.body));
  const woche = async (d: string, s = p.saison.key) => admin('GET', `${A}/planer/woche?art=HALLE&saison=${s}&montag=${montag(d)}`);
  const kurz = (l: { titel: string; art: string; von: string }[]) => l.map((t) => `${t.von} ${t.titel} ${t.art}`).sort();
  const f = await woche(FERIEN);
  assert.equal(f.status, 200, JSON.stringify(f.body));
  // Ferien: das Training ruht – dann zeigt sich auch das alte Abo, das die Halle weiter belegt
  assert.deepEqual(kurz(f.body.termine), ['10:00 Turnier TAG', '15:00 JUGENDTRAINING ABO', '16:00 EINZEL, EVA BUCHUNG']);
  assert.ok(!f.body.laeuft.feste.includes(`${id}|${FERIEN}`));
  assert.deepEqual(f.body.laeuft.serien, [`9003|${FERIEN}|20:00`]);
  assert.ok(f.body.frei[FERIEN]);
  const n = await woche(NORMAL, (await plan(NORMAL)).saison.key);
  assert.deepEqual(n.body.termine, [], 'Training, Serie und altes Abo stehen schon im Plan');
  assert.ok(n.body.laeuft.feste.includes(`${id}|${NORMAL}`));
  assert.equal((await admin('GET', `${A}/planer/woche?art=HALLE&saison=${p.saison.key}&montag=${plus(montag(FERIEN), 1)}`)).status, 400);
  assert.equal((await woche(plus(p.saison.bis, 14))).status, 400);
  assert.equal((await anna('GET', `${A}/planer/woche?art=HALLE&saison=${p.saison.key}&montag=${montag(FERIEN)}`)).status, 403);
  await admin('POST', `${A}/planer/training/loeschen`, { ids: [tagX.body.id] });
});

test('Alte Abos „Jugendtraining“: Vorschau, beenden, danach sind die Ferien frei', async () => {
  await sql`update tco.platzbelegungen set ferien_frei = false`;
  await sql`delete from tco.bookings`;
  for (const d of [FERIEN, NORMAL]) {
    await sql`insert into tco.bookings (bid, datum, kunde, platz, time_start, time_ende, status, assigned, preis)
              values ('7001', ${d}, 'JUGENDTRAINING', 'Halle', '15:00', '18:00', '3', '', 0), ('7002', ${d}, 'JUGENDTRAINING', 'Halle', '20:00', '21:00', '3', '', 0)`;
  }
  const p = await plan();
  assert.deepEqual(p.altabos.map((a: Record<string, unknown>) => [a.bid, a.termine, a.ohneTraining]), [['7001', 2, 0], ['7002', 2, 2]]);
  assert.equal(p.bloecke.find((x: { id: number }) => x.id === id).konflikte.length, 0, 'die eigenen Stunden sind kein Konflikt');
  assert.equal((await buchen(anna, FERIEN)).status, 400);
  assert.equal((await admin('POST', `${A}/planer/ferienfreigabe`, { belegungen: [id], abos: ['7001'] })).status, 200);
  assert.equal((await buchen(anna, FERIEN)).status, 200);
  assert.equal((await buchen(anna, NORMAL)).status, 400);
  // fremdes Abo lässt sich hier nicht beenden
  await sql`update tco.bookings set kunde = 'MUSTER, MAX' where bid = '7002'`;
  assert.equal((await admin('POST', `${A}/planer/ferienfreigabe`, { belegungen: [], abos: ['7002'] })).status, 400);
});

test('Serie ohne Ferien: Termine an trainingsfreien Tagen fallen weg', async () => {
  const e = { art: 'HALLE', plaetze: [halle], rhythmus: 'WOECHENTLICH', anzahl: 1, ab: FERIEN, bis_datum: NORMAL, von: '09:00', bis: '10:00' };
  const mit = await admin('POST', `${P}/serie/pruefen`, e);
  assert.equal(mit.status, 200, JSON.stringify(mit.body));
  assert.equal(mit.body.termine.length, 2);
  const ohne = await admin('POST', `${P}/serie/pruefen`, { ...e, ferien_auslassen: true });
  assert.deepEqual([ohne.body.termine.map((t: { datum: string }) => t.datum), ohne.body.ausgelassen], [[NORMAL], [FERIEN]]);
});

test('Stundenprüfung der Abrechnung: Vorgabe kommt aus dem Plan', async () => {
  const { pruefungLesen } = await import('../../modules/tco/server/jt/pruefung-daten.js');
  await sql`update tco.platzbelegung_trainer set zeit_von = '15:00', zeit_bis = '17:00' where belegung_id = ${id}`;
  const p = await pruefungLesen(sql as never, NORMAL.slice(0, 7).replace('-', ''), TRAINER);
  const t = p.tage.find((x) => x.datum === NORMAL)!;
  assert.deepEqual([t.geplant, t.gebucht, t.zeiten], [2, 3, '15:00–17:00']);
  assert.ok(!p.tage.some((x) => x.datum === FERIEN && x.geplant));
});

test('beendete Vorabreservierungen erscheinen nicht mehr: weder in der Abo-Liste noch im Wochenplan der laufenden Saison', async () => {
  await sql`delete from tco.bookings`;
  const neu = (bid: string, datum: string, kunde: string, von: string) =>
    sql`insert into tco.bookings (bid, datum, kunde, platz, time_start, time_ende, status, preis) values (${bid}, ${datum}, ${kunde}, 'Halle', ${von}, ${`${Number(von.slice(0, 2)) + 1}:00`}, '3', 10)`;
  for (const d of [tag(-14), tag(-7)]) { await neu('9101', d, 'VORABRESERVIERUNG HALLE', '09:00'); await neu('9102', d, 'VORBEI, VERA', '11:00'); }
  for (const d of [tag(-7), tag(7)]) await neu('9103', d, 'VORABRESERVIERUNG HALLE', '13:00');
  for (const d of [tag(14), tag(21)]) await neu('9104', d, 'Vorabreservierung Halle', '15:00');
  // Abo-Liste: beendete Vorabreservierung fehlt, ein anderes beendetes Abo bleibt (180 Tage), laufende und künftige Vorabreservierungen bleiben
  const abos = await admin('GET', `${A}/abos`);
  assert.equal(abos.status, 200, JSON.stringify(abos.body));
  assert.deepEqual(abos.body.map((a: { bid: string }) => a.bid).sort(), ['9102', '9103', '9104']);
  // Wochenplan der laufenden Saison (nur prüfen, wenn alle Termine in derselben Saison liegen – nicht rund um den Saisonwechsel)
  const p = await plan(tag(0));
  if (p.saison.von <= tag(-14) && p.saison.bis >= tag(21)) {
    assert.deepEqual(p.serien.map((x: { bid: string }) => x.bid).sort(), ['9102', '9103', '9104'], 'beendete Vorabreservierung 9101 fehlt');
  }
  await sql`delete from tco.bookings`;
});
