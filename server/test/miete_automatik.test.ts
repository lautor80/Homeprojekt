/**
 * Mieten automatisch buchen und Übersicht über alle Häuser (25.12.2026): Annahme ab dem 3. des Monats, Ersetzen durch den
 * tatsächlichen Eingang, „Zahlung fehlt“ (auch Teilzahlung), Annahmen folgen der Miethöhe, Sperre beim Festschreiben, Zugriff.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'miete';

const { sql, withChange } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { heute } = await import('../src/datum.js');
const { faelligeMonate, mietenAnnehmen, MIETE_AUTO_JOBS } = await import('../../modules/miete/server/mieten-automatik.js');
const { buendeln } = await import('../../modules/miete/server/cockpit.js');

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
const M = '/api/m/miete';

function client() {
  let cookie = '';
  return async (method: string, pfad: string, payload?: unknown, haus?: number) => {
    const res = await app.inject({ method: method as 'GET', url: pfad, payload: payload as object, headers: { cookie, 'x-portal-request': '1', ...(haus ? { 'x-miete-haus': String(haus) } : {}) } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    let body: any = null;
    try { body = res.body ? JSON.parse(res.body) : null; } catch { body = res.body; }
    return { status: res.statusCode, body };
  };
}
const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const lauf = (tag: string) => withChange({ userId: null, username: 'system (Jobplanung)' }, (tx) => mietenAnnehmen(tx, 1, tag));

const ALLE = ['tco', 'transport', 'beispiel', 'miete', 'core'];
before(async () => {
  await sql.unsafe(`${ALLE.map((s) => `drop schema if exists ${s} cascade;`).join(' ')} drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
});
after(async () => {
  await app.close();
  await sql.unsafe('drop schema if exists miete cascade');
  await sql.end();
});

test('Fällige Monate: ab dem 3., erst ab Automatik-Beginn, nicht doppelt, nicht nach Mietende', () => {
  const v = { beginn: '2025-01-15', ende: '2025-04-30', auto_ab: '2025-02-01', konditionen: [{ id: 1, gueltig_ab: '2025-01-15', kaltmiete: 500, nk_abschlag: 100 }] };
  assert.deepEqual(faelligeMonate(v as never, new Set(), '2025-03-02'), ['2025-02-01']);
  assert.deepEqual(faelligeMonate(v as never, new Set(), '2025-03-03'), ['2025-02-01', '2025-03-01']);
  assert.deepEqual(faelligeMonate(v as never, new Set(['2025-02-01']), '2025-07-10'), ['2025-03-01', '2025-04-01']);
  assert.deepEqual(faelligeMonate({ ...v, auto_ab: '2025-01-01' } as never, new Set(), '2025-01-14'), [], 'nicht vor dem Mietbeginn');
  assert.deepEqual(faelligeMonate({ ...v, auto_ab: null } as never, new Set(), '2025-07-10'), []);
});

test('Zählerstände werden je Haus zu einem Punkt gebündelt', () => {
  const a = (key: string, pfad: string, titel: string) => ({ key, pfad, titel, text: '', bereich: 'V', icon: 'x', state: 'Information' as const, datum: null });
  const f = buendeln([a('MIETE_FAELLIG:1', '/z', 'Zähler ablesen: Strom – Haus A'), a('MIETE_ABLESUNG:3', '/z', 'x – Haus A'), a('MIETE_FAELLIG:2', '/z', 'Zähler ablesen: Gas – Haus A')]);
  assert.deepEqual(f.map((x) => x.titel), ['2 Zähler ablesen – Haus A', 'x – Haus A']);
  const r = buendeln([a('MIETE_ABLESUNG:1', '/z?haus=1', 'Zählerstand zum Jahreswechsel: Strom – Haus A'), a('MIETE_OFFEN:1', '/e', 'Miete offen'),
    a('MIETE_ABLESUNG:2', '/z?haus=1', 'Zählerstand zum Jahreswechsel: Gas – Haus A'), a('MIETE_ABLESUNG:3', '/z?haus=2', 'Zählerstand zum Jahreswechsel: Strom – Haus B')]);
  assert.deepEqual(r.map((x) => x.titel), ['Zählerstände zum Jahreswechsel: 2 Zähler – Haus A', 'Miete offen', 'Zählerstand zum Jahreswechsel: Strom – Haus B']);
});

test('Automatische Mieten von der Annahme bis zur Abrechnung', async () => {
  const c = client();
  ok(await c('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' }));
  const eg = ok(await c('POST', `${M}/einheiten`, { kuerzel: 'EG', bezeichnung: 'Erdgeschoss', flaeche: 80, personen: 2 })).id;
  const v = ok(await c('POST', `${M}/vertraege`, { einheit_id: eg, name: 'Nils', beginn: '2025-01-01', personen: 2, kondition: { kaltmiete: 700, nk_abschlag: 150 } })).id;
  // Vorgabe beim Anlegen: ab dem laufenden Monat, nie rückwirkend
  assert.equal(ok(await c('GET', `${M}/vertraege`))[0].auto_ab, `${heute().slice(0, 7)}-01`);
  ok(await c('PUT', `${M}/vertraege/${v}`, { einheit_id: eg, name: 'Nils', beginn: '2025-01-01', personen: 2, auto_ab: '2025-01-15' }));
  assert.equal(ok(await c('GET', `${M}/vertraege`))[0].auto_ab, '2025-01-01');
  // ohne Angabe bleibt der Beginn der Automatik beim Ändern stehen
  ok(await c('PUT', `${M}/vertraege/${v}`, { einheit_id: eg, name: 'Nils N.', beginn: '2025-01-01', personen: 2 }));
  assert.equal(ok(await c('GET', `${M}/vertraege`))[0].auto_ab, '2025-01-01');

  // tatsächlicher Eingang im Februar – der Lauf füllt nur Januar und März
  ok(await c('POST', `${M}/zahlungen`, { vertrag_id: v, datum: '2025-02-02', monat: '2025-02-01', betrag: 850 }));
  assert.equal((await lauf('2025-03-03')).gebucht.length, 2);
  assert.deepEqual(await lauf('2025-03-20'), { gebucht: [], angepasst: 0 });
  const liste = async () => ok(await c('GET', `${M}/zahlungen?jahr=2025`)) as { id: number; monat: string; betrag: number; angenommen: boolean; anteil_nk: number }[];
  const im = async (m: string) => (await liste()).filter((x) => x.monat === m);
  assert.equal((await im('2025-01-01'))[0].angenommen, true);

  // Der tatsächliche Eingang ersetzt die Annahme (kein doppelter Monat)
  ok(await c('POST', `${M}/zahlungen`, { vertrag_id: v, datum: '2025-01-04', monat: '2025-01-01', betrag: 850 }));
  assert.deepEqual((await im('2025-01-01')).map((x) => [x.betrag, x.angenommen]), [[850, false]]);

  // neue Miethöhe rückwirkend ab März: die Annahme folgt, der bestätigte Februar nicht
  ok(await c('POST', `${M}/vertraege/${v}/konditionen`, { gueltig_ab: '2025-02-01', kaltmiete: 700, nk_abschlag: 200 }));
  assert.equal((await im('2025-03-01'))[0].betrag, 900);
  assert.equal((await im('2025-02-01'))[0].betrag, 850);

  // Zahlung fehlt: Teilbetrag bleibt als echter Eingang, der Lauf bucht den Monat nicht wieder
  const maerz = (await im('2025-03-01'))[0].id;
  assert.equal((await c('POST', `${M}/zahlungen/${maerz}/fehlt`, { eingegangen: 900 })).status, 400);
  ok(await c('POST', `${M}/zahlungen/${maerz}/fehlt`, { eingegangen: 450, datum: '2025-03-05' }));
  assert.deepEqual((await im('2025-03-01')).map((x) => [x.betrag, x.anteil_nk, x.angenommen]), [[450, 100, false]]);
  assert.equal((await c('POST', `${M}/zahlungen/${maerz}/fehlt`, {})).status, 404);
  await lauf('2025-04-10');
  const april = (await im('2025-04-01'))[0].id;
  ok(await c('POST', `${M}/zahlungen/${april}/fehlt`, {}));
  await lauf('2025-04-11');
  const soll = ok(await c('GET', `${M}/soll?monat=2025-04-01`))[0];
  assert.deepEqual([soll.bezahlt, soll.angenommen, soll.fehlt], [0, false, true], '„Monat buchen“ wählt den Monat nicht vor');
  assert.equal((await im('2025-04-01')).length, 0);
  // gelöschte Annahme kommt ebenfalls nicht wieder
  await lauf('2025-05-03');
  ok(await c('DELETE', `${M}/zahlungen/${(await im('2025-05-01'))[0].id}`, { reason: 'Test' }));
  await lauf('2025-05-04');
  assert.equal((await im('2025-05-01')).length, 0);

  // Monatslauf bestätigt die Annahme statt sie zu verdoppeln
  await lauf('2025-12-31');
  assert.equal(ok(await c('POST', `${M}/zahlungen/monat`, { monat: '2025-06-01', datum: '2025-06-02', vertrag_ids: [v] })).erfasst, 1);
  assert.deepEqual((await im('2025-06-01')).map((x) => [x.betrag, x.angenommen]), [[900, false]]);

  // Übersicht: offene Punkte, Mietkonto weist die Annahmen getrennt aus
  const ck = ok(await c('GET', `${M}/cockpit`));
  assert.equal(ck.haeuser.length, 1);
  assert.equal(ck.automatisch.length, 0, 'ältere Annahmen stehen nur in den Mieteinnahmen');
  assert.ok(ck.aufgaben.some((a: { key: string }) => a.key === 'MIETE_ANGENOMMEN:1'));
  assert.equal(ok(await c('GET', `${M}/uebersicht?jahr=2025`)).offen[0].angenommen, 5400);

  // Festschreiben erst nach dem Bestätigen
  assert.equal(ok(await c('GET', `${M}/abrechnung?jahr=2025`)).abrechnungen[0].angenommenNk, 1200);
  const zu = () => c('POST', `${M}/abrechnung/festschreiben`, { jahr: 2025, vertrag_id: v });
  const gesperrt = await zu();
  assert.equal(gesperrt.status, 400);
  assert.match(JSON.stringify(gesperrt.body), /6 automatisch gebuchte/);
  const ids = (await liste()).filter((x) => x.angenommen).map((x) => x.id);
  assert.equal(ok(await c('POST', `${M}/zahlungen/bestaetigen`, { ids })).bestaetigt, 6);
  ok(await zu());
  // abgerechnete Monate füllt der Lauf nicht mehr
  await sql`delete from miete.zahlungen where monat = '2025-08-01'`;
  await sql`delete from miete.zahlung_fehlt`;
  assert.ok((await lauf('2025-12-31')).gebucht.length === 0);
});

test('Job und Zugriff: der Lauf bucht den laufenden Monat; auf eine Wohnung Beschränkte sehen keine Hauszahlen', async () => {
  const zeilen: string[] = [];
  const text = await MIETE_AUTO_JOBS[0].ausfuehren({ von: { id: null, name: 'system (Jobplanung)' }, log: (t: string) => { zeilen.push(t); }, leer: () => {} } as never);
  assert.match(String(text), /angenommen|Nichts zu buchen/);
  const [{ n }] = await sql`select count(*)::int as n from core.change_header where username = 'system (Jobplanung)' and object_type = 'MIETZAHLUNG'`;
  assert.ok(n > 0, 'Buchungen der Automatik stehen im Änderungsbeleg');

  const admin = client();
  ok(await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' }));
  const h2 = ok(await admin('POST', `${M}/haeuser`, { bezeichnung: 'Zweithaus', nutzung: 'vermietet' })).id;
  const [eg] = await sql`select id from miete.einheiten where kuerzel = 'EG'`;
  await sql`insert into core.roles (id, name) values ('MIETER', 'Mieter')`;
  for (const p of ['miete.uebersicht:display', 'miete.zahlungen:display', 'miete.zahlungen:edit']) await sql`insert into core.role_permissions (role_id, permission) values ('MIETER', ${p})`;
  ok(await admin('POST', '/api/admin/users', { username: 'nils', displayName: 'Nils', password: 'geheim-geheim', roles: ['MIETER'] }));
  const [u] = await sql`select id from core.users where username = 'nils'`;
  await sql`insert into miete.zugriff (user_id, objekt_id, einheit_id) values (${u.id}, 1, ${eg.id})`;
  const nils = client();
  ok(await nils('POST', '/api/auth/login', { username: 'nils', password: 'geheim-geheim' }));
  ok(await nils('POST', '/api/auth/password', { current: 'geheim-geheim', next: 'neues-passwort' }));
  const ck = ok(await nils('GET', `${M}/cockpit`));
  assert.deepEqual([ck.haeuser, ck.automatisch], [[], []]);
  // fremde oder eigene Annahme: ohne ganzes Haus weder bestätigen noch als fehlend melden
  const [z] = await sql`insert into miete.zahlungen (vertrag_id, datum, monat, betrag, anteil_miete, anteil_nk, angenommen)
                        select id, '2024-01-03', '2024-01-01', 850, 700, 150, true from miete.vertraege limit 1 returning id`;
  assert.equal(ok(await nils('POST', `${M}/zahlungen/bestaetigen`, { ids: [z.id] })).bestaetigt, 0);
  assert.equal((await nils('POST', `${M}/zahlungen/${z.id}/fehlt`, {})).status, 403);
  // Bestätigen wirkt auch, wenn gerade ein anderes Haus gewählt ist
  assert.equal(ok(await admin('POST', `${M}/zahlungen/bestaetigen`, { ids: [z.id] }, h2)).bestaetigt, 1);
});
