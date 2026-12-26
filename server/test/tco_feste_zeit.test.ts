/**
 * „Feste Zeit anlegen“ (Platzverwaltung, 26.12.2026): Serie an mehreren Wochentagen (je Platz und Wochentag eine Abo-Serie),
 * „Freie Plätze suchen“ für Veranstaltungen und Sperrzeiten, Stammdaten des Dialogs.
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
  return new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + n, 12)).toISOString().slice(0, 10);
}
const wt = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay() || 7;
const plus = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** erster Montag ab überübermorgen; die Serie läuft drei Wochen */
const MO = (() => { let d = tag(3); while (wt(d) !== 1) d = plus(d, 1); return d; })();
const ENDE = plus(MO, 20);
const platz = (name: string, sort: number) => ({
  name, art: 'FREI', aliase: '', sort, gueltig_von: '2026-01-01', gueltig_bis: '9999-12-31', wochentage: '1234567',
  zeit_von: '08:00', zeit_bis: '22:00', raster: 60, dauer_min: 60, dauer_max: 120, vorlauf_min: 0, vorlauf_max: 30, storno_frist: 24,
  max_offen: 0, abrechnen: false, aktiv: true, hinweis: null,
});
let p1 = 0, p2 = 0;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${ANNA}, 'Anna', 'Spielerin', '2020-01-01')`;
  for (const [n, s] of [['Platz 1', 1], ['Platz 2', 2]] as const) assert.equal((await admin('POST', `${A}/plaetze`, platz(n, s))).status, 200);
  p1 = (await sql`select id from tco.plaetze where name = 'Platz 1'`)[0].id;
  p2 = (await sql`select id from tco.plaetze where name = 'Platz 2'`)[0].id;
});
after(async () => { await app.close(); await sql.end(); });

test('Stammdaten des Dialogs: Plätze mit Art, Trainer, laufende Saison', async () => {
  const r = await admin('GET', `${A}/planer/stamm`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.plaetze.map((p: { name: string; art: string }) => [p.name, p.art]), [['Platz 1', 'FREI'], ['Platz 2', 'FREI']]);
  assert.ok(r.body.saison.bis >= r.body.heute && Array.isArray(r.body.trainer));
});

test('Serie an mehreren Wochentagen: Termine beider Tage, je Platz und Wochentag eine eigene Abo-Serie', async () => {
  const e = { art: 'FREI', plaetze: [p1], rhythmus: 'WOECHENTLICH', anzahl: 1, ab: MO, bis_datum: ENDE, von: '18:00', bis: '19:00', wochentage: '13' };
  const v = await admin('POST', `${P}/serie/pruefen`, e);
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.deepEqual(v.body.termine.map((t: { datum: string }) => t.datum), [0, 2, 7, 9, 14, 16].map((n) => plus(MO, n)));
  assert.match(v.body.rhythmus, /jeden Montag, Mittwoch/);
  const r = await admin('POST', `${P}/serie`, { ...e, adrnr: ANNA, ueberspringen: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.bids.length, 2);
  const rows = await sql`select bid, array_agg(distinct extract(isodow from datum)::int) as tage, count(*)::int as n from tco.bookings where bid = any(${r.body.bids}) group by bid order by min(datum)`;
  assert.deepEqual(rows.map((x) => [x.tage, x.n]), [[[1], 3], [[3], 3]]);
});

test('Ein Wochentag, der nicht der des Startdatums ist: Serie beginnt am ersten passenden Tag', async () => {
  const v = await admin('POST', `${P}/serie/pruefen`, { art: 'FREI', plaetze: [p2], rhythmus: 'ZWEIWOECHENTLICH', anzahl: 1, ab: MO, bis_datum: ENDE, von: '10:00', bis: '11:00', wochentage: '5' });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.deepEqual(v.body.termine.map((t: { datum: string }) => t.datum), [plus(MO, 4), plus(MO, 18)]);
  // monatlich und einmalig kennen keine Wochentage – der erste Termin legt den Tag fest
  const m = await admin('POST', `${P}/serie/pruefen`, { art: 'FREI', plaetze: [p2], rhythmus: 'EINMALIG', anzahl: 1, ab: MO, von: '10:00', bis: '11:00', wochentage: '5' });
  assert.deepEqual(m.body.termine.map((t: { datum: string }) => t.datum), [MO]);
});

test('Freie Plätze suchen: belegte Plätze fallen zurück, das eigene Training zählt nicht', async () => {
  // Platz 1 ist montags 18–19 Uhr durch die Serie belegt
  const suche = { zeitraum: { datum_von: MO, datum_bis: ENDE, wochentage: '1', zeit_von: '18:00', zeit_bis: '20:00' }, art: 'FREI', anzahl: 1 };
  const r = await admin('POST', `${A}/planer/freie-plaetze`, suche);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.termine, 3);
  assert.deepEqual([r.body.kombinationen[0].namen, r.body.kombinationen[0].vollstaendig], [['Platz 2'], true]);
  assert.deepEqual(r.body.plaetze.map((p: { name: string; frei: number }) => [p.name, p.frei]), [['Platz 1', 0], ['Platz 2', 3]]);
  // zwei Plätze gebraucht: nur die Teilbelegung bleibt, sie ist als solche gekennzeichnet
  const zwei = await admin('POST', `${A}/planer/freie-plaetze`, { ...suche, anzahl: 2 });
  assert.equal(zwei.body.kombinationen[0].vollstaendig, false);
  assert.equal((await admin('POST', `${A}/planer/freie-plaetze`, { ...suche, anzahl: 3 })).status, 400);

  // Veranstaltung auf dem vorgeschlagenen Platz sichern – sie belegt ihn; beim Bearbeiten zählt sie selbst nicht als belegt
  const t = await admin('POST', `${A}/planer/training`, {
    ids: [], bezeichnung: 'Medenspiel Herren 40', art: 'VERANSTALTUNG', gruppe: null, hinweis: null, ferien_frei: false, status: 'AKTIV',
    zeitraeume: [{ id: null, ...suche.zeitraum, plaetze: r.body.kombinationen[0].plaetze, trainer: [] }],
  });
  assert.equal(t.status, 200, JSON.stringify(t.body));
  const id = (await sql`select id from tco.platzbelegungen where bezeichnung = 'Medenspiel Herren 40'`)[0].id;
  const danach = await admin('POST', `${A}/planer/freie-plaetze`, suche);
  assert.deepEqual(danach.body.plaetze.map((p: { frei: number }) => p.frei), [0, 0]);
  const eigen = await admin('POST', `${A}/planer/freie-plaetze`, { ...suche, ids: [id] });
  assert.deepEqual(eigen.body.plaetze.map((p: { frei: number }) => p.frei), [0, 3]);
  // alle zwei Wochen: nur die genannten Tage zählen
  const zwoe = await admin('POST', `${A}/planer/freie-plaetze`, { ...suche, ids: [id], nur: [MO, plus(MO, 14)] });
  assert.deepEqual([zwoe.body.termine, zwoe.body.plaetze.map((p: { frei: number }) => p.frei)], [2, [0, 2]]);
});
