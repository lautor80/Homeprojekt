/**
 * Überweisungen mit Vier-Augen-Freigabe: SEPA-Datei pain.001, nie selbst freigeben, Ablehnen/Stornieren, Vorschlag aus dem
 * Zeitnachweis Jugendtraining, Bestätigung (Pauschale zählt mit), Arbeitsvorrat, Rechte.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pain001 } from '../src/lib/sepa.js';
import { freigabeFehler } from '../../modules/tco/server/ueberweisung/regeln.js';

const VEREIN_IBAN = 'DE89370400440532013000';
const IBAN_A = 'DE02120300000000202051';
const IBAN_B = 'DE02500105170137075030';

test('pain.001.001.09: Aufbau, Summen, Prüfungen', () => {
  const r = pain001({
    auftraggeber: { name: 'Tennisclub Oberthal e.V.', iban: VEREIN_IBAN, bic: 'COBADEFFXXX' }, ausfuehrung: '2026-12-23', heute: '2026-12-22', zeit: '10:00:00',
    posten: [
      { nr: '1', name: 'Lena Müller', iban: IBAN_A, betrag: 120.5, zweck: 'Erstattung Bälle', endToEndId: 'TCO-UEB-1' },
      { nr: '2', name: 'Paul & Söhne', iban: IBAN_B, betrag: 79.5, zweck: 'Platzwart' },
    ],
  });
  assert.equal(r.fehler, false, JSON.stringify(r.meldungen));
  const x = r.xml!;
  assert.match(x, /urn:iso:std:iso:20022:tech:xsd:pain.001.001.09/);
  assert.match(x, /<NbOfTxs>2<\/NbOfTxs>/);
  assert.match(x, /<CtrlSum>200.00<\/CtrlSum>/);
  assert.match(x, /<ReqdExctnDt>\s*<Dt>2026-12-23<\/Dt>/);
  assert.match(x, /<Nm>Lena Mueller<\/Nm>/, 'Umlaute ausgeschrieben');
  assert.match(x, /<Nm>Paul \+ Soehne<\/Nm>/);
  assert.match(x, /<EndToEndId>TCO-UEB-1<\/EndToEndId>/);
  assert.match(x, /<BICFI>COBADEFFXXX<\/BICFI>/);

  const f = pain001({ auftraggeber: { name: 'TC', iban: 'DE00123' }, ausfuehrung: '2026-12-01', heute: '2026-12-22', zeit: '10:00:00',
    posten: [{ nr: '1', name: '', iban: 'DE02120300000000202052', betrag: 0, zweck: '' }] });
  assert.equal(f.fehler, true);
  const texte = f.meldungen.map((m) => m.feld).join(',');
  for (const feld of ['Vereins-IBAN', 'Ausführung', 'Empfänger', 'IBAN', 'Betrag']) assert.ok(texte.includes(feld), feld);
});

test('Vier-Augen-Prinzip', () => {
  assert.match(freigabeFehler({ id: 'a', darfFreigeben: true }, { status: 'OFFEN', erfasst_von: 'a' })!, /Vier-Augen/);
  assert.equal(freigabeFehler({ id: 'b', darfFreigeben: true }, { status: 'OFFEN', erfasst_von: 'a' }), null);
  assert.match(freigabeFehler({ id: 'b', darfFreigeben: false }, { status: 'OFFEN', erfasst_von: 'a' })!, /Recht/);
  assert.match(freigabeFehler({ id: 'b', darfFreigeben: true }, { status: 'FREIGEGEBEN', erfasst_von: 'a' })!, /freigegeben/);
});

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
const U = '/api/m/tco/ueberweisungen';
const morgen = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const J = new Date().getFullYear();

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
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`update tco.verein set name = 'Tennisclub Oberthal e.V.', iban = ${VEREIN_IBAN}, bic = 'COBADEFFXXX'`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, iban1) values ('100', 'Lena', 'Trainerin', ${IBAN_A}), ('200', 'Paul', 'Platzwart', ${IBAN_B})`;
  await sql`insert into tco.jt_doku (adrnr, monat, betrag, stunden, freigegeben_am) values ('100', ${`${J}11`}, 240, 12, now())`;
  await sql`insert into core.roles (id, name, description) values ('KW', 'Kassenwart', ''), ('VS', 'Vorsitz', '') on conflict do nothing`;
  await sql`insert into core.role_permissions (role_id, permission) values
              ('KW', 'tco.ueberweisung:display'), ('KW', 'tco.bankdaten:display'), ('KW', 'tco.ueberweisung:edit'), ('KW', 'tco.ueberweisung:freigeben'),
              ('VS', 'tco.ueberweisung:display'), ('VS', 'tco.ueberweisung:freigeben') on conflict do nothing`;
  for (const [u, r] of [['kasse', 'KW'], ['vorsitz', 'VS'], ['mitglied', 'MITGLIED']]) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: [r] })).status, 200);
  }
});
after(async () => { await app?.close(); await sql.end(); });

test('erfassen → zweite Person gibt frei → Bankdatei → Ausführung bestätigen', async () => {
  const [kasse, vorsitz, mitglied] = [await anmelden('kasse'), await anmelden('vorsitz'), await anmelden('mitglied')];
  assert.equal((await mitglied('GET', U)).status, 403);

  // von Hand: Ehrenamtspauschale an den Platzwart
  let r = await kasse('POST', U, { art: 'EA', adrnr: '200', empfaenger: 'Paul Platzwart', iban: IBAN_B, betrag: 300, zweck: 'Platzwart Herbst' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ea = r.body.id;
  assert.equal((await kasse('POST', U, { art: 'EA', empfaenger: 'Ohne Person', iban: IBAN_B, betrag: 10 })).status, 400, 'Pauschale braucht die Person');
  assert.equal((await kasse('POST', U, { art: 'SONSTIGES', empfaenger: 'X', iban: 'DE02120300000000202052', betrag: 10 })).status, 400, 'IBAN-Prüfziffer');

  // Vorschlag aus dem Zeitnachweis
  r = await kasse('GET', `${U}/vorschlaege`);
  assert.equal(r.body.length, 1);
  assert.equal(r.body[0].betrag, 240);
  r = await kasse('POST', `${U}/vorschlag`, { quelle: r.body[0].quelle });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const jt = r.body.id;
  assert.equal((await kasse('GET', `${U}/vorschlaege`)).body.length, 0, 'nur einmal in Arbeit');

  // Vier-Augen: selbst freigeben geht nicht
  r = await kasse('POST', `${U}/freigeben`, { ids: [ea, jt] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Vier-Augen/);
  // Arbeitsvorrat der zweiten Person
  r = await vorsitz('GET', '/api/arbeitsvorrat');
  assert.match(JSON.stringify(r.body), /2 Überweisungen warten auf deine Freigabe/);
  r = await kasse('GET', '/api/arbeitsvorrat');
  assert.doesNotMatch(JSON.stringify(r.body), /warten auf deine Freigabe/, 'eigene nicht');

  r = await vorsitz('GET', U);
  assert.ok(r.body.ueberweisungen.every((u: any) => u.iban.includes('•')), 'ohne Bankdatenrecht maskiert');
  r = await vorsitz('POST', `${U}/freigeben`, { ids: [ea, jt] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.freigegeben, 2);
  assert.equal((await kasse('PUT', `${U}/${ea}`, { art: 'EA', adrnr: '200', empfaenger: 'Paul', iban: IBAN_B, betrag: 999 })).status, 400, 'nach Freigabe nicht mehr ändern');
  assert.equal((await vorsitz('POST', `${U}/dateien`, { ausfuehrung: morgen })).status, 403, 'Freigeber erstellt keine Datei');

  // Bankdatei
  r = await kasse('POST', `${U}/dateien`, { ausfuehrung: morgen });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.anzahl, 2);
  assert.equal(r.body.summe, 540);
  const lauf = r.body.lauf_id;
  const x = await app.inject({ method: 'GET', url: `${U}/dateien/${lauf}/xml`, headers: { cookie: '' } });
  assert.equal(x.statusCode, 401);
  r = await kasse('GET', `${U}/dateien/${lauf}/xml`);
  assert.match(String(r.body), /<CtrlSum>540.00<\/CtrlSum>/);
  assert.equal((await kasse('POST', `${U}/${ea}/stornieren`, { grund: 'Irrtum' })).status, 400, 'in Datei nicht stornieren');

  // verwerfen und neu erstellen
  assert.equal((await kasse('DELETE', `${U}/dateien/${lauf}`)).status, 200);
  r = await kasse('POST', `${U}/dateien`, { ausfuehrung: morgen });
  const lauf2 = r.body.lauf_id;
  r = await kasse('POST', `${U}/dateien/${lauf2}/bestaetigen`, { datum: `${J}-12-20` });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.anzahl, 2);

  r = await kasse('GET', U);
  for (const u of r.body.ueberweisungen) assert.equal(u.status, 'AUSGEFUEHRT');
  // Pauschale zählt mit, Trainerentgelt nicht doppelt
  const pz = await sql`select adrnr, art, betrag::float8 as betrag from tco.pauschale_zahlung`;
  assert.deepEqual(pz.map((p) => ({ ...p })), [{ adrnr: '200', art: 'EA', betrag: 300 }]);
  assert.equal((await kasse('POST', `${U}/dateien/${lauf2}/bestaetigen`, {})).status, 400, 'nur einmal');
});

test('ablehnen und stornieren mit Grund', async () => {
  const [kasse, vorsitz] = [await anmelden2('kasse'), await anmelden2('vorsitz')];
  let r = await kasse('POST', U, { art: 'ERSTATTUNG', empfaenger: 'Lena Trainerin', iban: IBAN_A, betrag: 45.9, zweck: 'Bälle' });
  const a = r.body.id;
  assert.equal((await vorsitz('POST', `${U}/${a}/ablehnen`, { grund: '' })).status, 400);
  assert.equal((await vorsitz('POST', `${U}/${a}/ablehnen`, { grund: 'Beleg fehlt' })).status, 200);
  r = await kasse('POST', U, { art: 'ERSTATTUNG', empfaenger: 'Lena Trainerin', iban: IBAN_A, betrag: 45.9, zweck: 'Bälle mit Beleg', beleg_id: 17 });
  assert.equal((await kasse('POST', `${U}/${r.body.id}/stornieren`, { grund: 'doppelt erfasst' })).status, 200);
  r = await kasse('GET', U);
  const s = Object.fromEntries(r.body.ueberweisungen.map((u: any) => [u.id, u.status]));
  assert.equal(s[a], 'ABGELEHNT');
});

async function anmelden2(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'neues-passwort' })).status, 200);
  return c;
}
