/**
 * Integrationstest „Aktivität eines Benutzers“ (Administration → Benutzer): Buchungen nach derselben Zuordnung wie „Platz buchen“
 * (buchender Benutzer, EP3-Buchungen über den Kundennamen), Halle und Freiplatz getrennt, Abo als Serie, Stornos; gekaufte Gutscheine,
 * Guthaben, Rechnungen; jeder Teil nur mit dem Recht seiner App.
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
    return { status: res.statusCode, body: String(res.headers['content-type'] ?? '').includes('json') ? JSON.parse(res.body) : res.body };
  };
}
const admin = client();
const B = '/api/m/tco/benutzer';
const MARTA = '0000000771';
const ids: Record<string, string> = {};
const tag = (n: number) => { const d = new Date(Date.now() + n * 86_400_000); return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(d); };

async function anmelden(username: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}

before(async () => {
  await sql.unsafe('drop schema if exists core cascade; drop schema if exists tco cascade; drop schema if exists transport cascade; drop table if exists public.schema_migrations;');
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  assert.equal((await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'sicheres-passwort' })).status, 200);
  for (const [id, permissions] of [['BA_NUR', ['core.users:display']], ['BA_HALLE', ['core.users:display', 'tco.halle:display']], ['BA_GS', ['core.users:display', 'tco.gutschein:display']]] as const) {
    assert.equal((await admin('POST', '/api/admin/roles', { id, name: id, permissions })).status, 200);
  }
  for (const [username, roles] of [['marta', ['MITGLIED']], ['kuno', ['HALLENNUTZER']], ['nie', ['HALLENNUTZER']], ['storno', ['HALLENNUTZER']], ['nur', ['BA_NUR']], ['halle', ['BA_HALLE']], ['gutsch', ['BA_GS']]] as const) {
    const r = await admin('POST', '/api/admin/users', { username, displayName: username, password: 'start-passwort', roles });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    ids[username] = r.body.id;
  }
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${MARTA}, 'Marta', 'Muster ', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${MARTA}) on conflict do nothing`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) values (${ids.marta}, ${MARTA})`;
  await sql`insert into tco.kunden (zuid, zalias, vorname, nachname, benutzer_id) values ('771', 'kuno', 'Kuno', 'Kunde', ${ids.kuno})`;
  await sql`delete from tco.plaetze`;
  await sql`insert into tco.plaetze (name, art, aliase) values ('Testhalle', 'HALLE', ''), ('Platz 1', 'FREI', 'P1, Court 1')`;
  const buchung = (bid: string, datum: string, status: string, platz: string | null, kunde: string, benutzer: string | null, quelle: string | null, von = '10:00') =>
    sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, platz, benutzer_id, quelle) values (${bid}, ${datum}, ${von}, '23:00', ${kunde}, ${status}, ${platz}, ${benutzer}, ${quelle})`;
  // Marta: EP3-Buchung ohne Platz über den Namen, Portalbuchung in der Halle (kommend), Abo mit einem abgesagten Termin, Freiplatz über Alias
  await buchung('7001', tag(-30), '1', null, 'MARTA  MUSTER', null, null);
  await buchung('7002', tag(5), '1', 'Testhalle', 'MARTA MUSTER', ids.marta, 'PORTAL');
  for (const [n, s] of [[-14, '3'], [-7, '2'], [9, '3']] as const) await buchung('7003', tag(n), s, 'Testhalle', 'MARTA MUSTER', ids.marta, 'PORTAL');
  await buchung('7004', tag(-3), '1', 'court 1', 'MARTA MUSTER', ids.marta, 'PORTAL');
  await buchung('7005', tag(-2), '4', 'Testhalle', 'MARTA MUSTER', ids.marta, 'PORTAL');
  // Portalbuchung eines anderen Benutzers mit demselben Namen gehört nicht Marta
  await buchung('7006', tag(-1), '1', 'Testhalle', 'MARTA MUSTER', ids.halle, 'PORTAL');
  await buchung('7007', tag(-4), '1', 'Testhalle', 'Kuno Kunde', null, 'EP3');
  await buchung('7008', tag(-4), '2', 'Testhalle', 'X', ids.storno, 'PORTAL');
  const gutschein = (nummer: string, status: string, kaeufer: string | null, adrnr: string | null, preis: number, bis: string) => sql`
    insert into tco.gs_gutscheine (nummer, art, wert, preis, code, gueltig_bis, konto, status, kaeufer_id, adrnr)
    values (${nummer}, 'WERT', ${preis}, ${preis}, ${`C-${nummer}`}, ${bis}, '8011', ${status}, ${kaeufer}, ${adrnr})`;
  await sql`insert into tco.fikonten (konto, name) values ('8011', 'Gutscheine') on conflict do nothing`;
  await gutschein('T-1', 'AUSGESTELLT', ids.nie, null, 50, '2099-12-31');
  await gutschein('T-2', 'BESTELLT', ids.nie, null, 20, '2099-12-31');
  await gutschein('T-3', 'STORNIERT', ids.nie, null, 99, '2099-12-31');
  await gutschein('T-4', 'EINGELOEST', null, MARTA, 30, '2099-12-31');
  await gutschein('T-5', 'EINGELOEST', null, MARTA, 30, '2020-12-31');
  for (const [nr, adrnr, status, betrag] of [['2026_901', MARTA, '4', 10], ['2026_902', MARTA, '3', 45], ['2026_903', MARTA, '1', 77], ['2026_904', null, '3', 5]] as const) {
    await sql`insert into tco.rgkopf (rgnr_txt, jahr, kunde, adrnr, betrag, status) values (${nr}, 2026, ${adrnr ? 'MARTA MUSTER' : 'ANDERE'}, ${adrnr}, ${betrag}, ${status})`;
  }
});
after(async () => { await app?.close(); await sql.end(); });

test('Liste: Buchungen und gekaufte Gutscheine je Benutzer, wer fehlt, hat nie gebucht', async () => {
  const r = await admin('GET', `${B}/aktivitaet`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const b = r.body.benutzer;
  assert.deepEqual(r.body.rechte, { buchungen: true, gutscheine: true });
  assert.deepEqual(b[ids.marta], { buchungen: { einzel: 3, abos: 1, storniert: 0, letzte: tag(-3), naechste: tag(5) }, gutscheine: 0 });
  assert.deepEqual(b[ids.kuno].buchungen, { einzel: 1, abos: 0, storniert: 0, letzte: tag(-4), naechste: null });
  assert.deepEqual(b[ids.storno].buchungen, { einzel: 0, abos: 0, storniert: 1, letzte: null, naechste: null });
  assert.deepEqual([b[ids.nie].buchungen.einzel, b[ids.nie].gutscheine], [0, 2]);
  assert.equal(b[ids.gutsch], undefined);
});

test('Dialog: Halle und Freiplatz getrennt, Guthaben ohne abgelaufenes, offene Rechnungen ohne Entwurf', async () => {
  const m = (await admin('GET', `${B}/${ids.marta}/aktivitaet`)).body;
  assert.equal(m.kunde, 'MARTA MUSTER');
  assert.deepEqual(m.halle, { einzel: 2, abos: 1, storniert: 0, letzte: tag(-14), naechste: tag(5) });
  assert.deepEqual(m.frei, { einzel: 1, abos: 0, storniert: 0, letzte: tag(-3), naechste: null });
  assert.equal(m.gekauft, null);
  assert.deepEqual(m.guthaben.map((g: { nummer: string; rest: number }) => [g.nummer, g.rest]), [['T-4', 30]]);
  assert.deepEqual(m.rechnungen, { anzahl: 2, offen: 1, betrag: 45 });
  const n = (await admin('GET', `${B}/${ids.nie}/aktivitaet`)).body;
  assert.deepEqual([n.kunde, n.halle.einzel, n.gekauft.anzahl, n.gekauft.betrag, n.gekauft.unbezahlt], [null, 0, 2, 70, 1]);
  assert.equal((await admin('GET', `${B}/00000000-0000-4000-8000-000000000000/aktivitaet`)).status, 404);
});

test('Rechte: jeder Teil nur mit dem Recht seiner App, ohne „Benutzer anzeigen“ gar nichts', async () => {
  const nur = await anmelden('nur'), halle = await anmelden('halle'), gs = await anmelden('gutsch'), marta = await anmelden('marta');
  assert.equal((await marta('GET', `${B}/aktivitaet`)).status, 403);
  assert.equal((await marta('GET', `${B}/${ids.marta}/aktivitaet`)).status, 403);
  assert.deepEqual((await nur('GET', `${B}/aktivitaet`)).body, { rechte: { buchungen: false, gutscheine: false }, benutzer: {} });
  assert.deepEqual((await nur('GET', `${B}/${ids.marta}/aktivitaet`)).body, { benutzer: 'marta', kunde: 'MARTA MUSTER', halle: null, frei: null });
  const h = (await halle('GET', `${B}/aktivitaet`)).body.benutzer[ids.marta];
  assert.deepEqual([h.buchungen.einzel, h.gutscheine], [2, null], 'ohne Platzverwaltung zählen Freiplätze nicht mit');
  const hd = (await halle('GET', `${B}/${ids.marta}/aktivitaet`)).body;
  assert.deepEqual([hd.halle.einzel, hd.frei, 'gekauft' in hd, 'guthaben' in hd, hd.rechnungen.offen], [2, null, false, false, 1]);
  const g = (await gs('GET', `${B}/${ids.nie}/aktivitaet`)).body;
  assert.deepEqual([g.halle, g.frei, g.gekauft.anzahl, 'rechnungen' in g], [null, null, 2, false]);
});
