/**
 * Sponsoren → Rechnungen erstellen (Issue 645): Abrechnungsplan (jährlich fest, Betrag je Jahr, einmalig), Abwicklung
 * Rechnung oder Spende, je Sponsor eine Hallenrechnung im normalen Nummernkreis mit dem Produkt „Sponsoring“, Kunde aus
 * den Daten des Sponsors, Stand „abgerechnet/bezahlt“ aus der Rechnung, Schutz gegen doppelte Rechnungen, Rechte.
 *
 * Eigene Testdaten: Sponsoren „SPR-Test …“, Rollen SPR_TEST_…, Benutzer spr-….
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { heute } from '../../modules/tco/server/format.js';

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
  return async (method: string, pfad: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: pfad, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body };
  };
}
const call = client();
const S = '/api/m/tco/sponsoren';
const HEUTE = heute();
const JAHR = Number(HEUTE.slice(0, 4));
const MONAT = Number(HEUTE.slice(5, 7));

const sponsor = (x: Record<string, unknown> = {}) => ({
  name: 'SPR-Test Getränke Volley GmbH', ansprechpartner: 'Lea Lob', strasse: 'Netzweg 1', plz: '66649', ort: 'Oberthal', telefon: '',
  email: 'lea@volley.example', notiz: '', aktiv: true, adrnr: null, ...x,
});
const vertrag = (x: Record<string, unknown> = {}) => ({
  art: 'BANDE', bezeichnung: 'Bande Platz 1', betrag: 400, beginn: `${JAHR - 1}-01-01`, ende: null, verlaengerung_monate: 0, kuendigungsfrist_monate: 0,
  abrechnungsmonat: MONAT, status: 'AKTIV', notiz: '', ...x,
});
async function anlegen(sid: number, x: Record<string, unknown>) {
  const r = await call('POST', `${S}/${sid}/vertraege`, vertrag(x));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id as number;
}
const lesen = async (jahr = JAHR) => (await call('GET', `${S}?jahr=${jahr}`)).body;
const vt = (d: any, id: number) => d.sponsoren.flatMap((s: any) => s.vertraege).find((x: any) => x.id === id);

let sid = 0, sid2 = 0, bande = 0, trikot = 0, einmal = 0, spende = 0, variabel = 0, fremd = 0;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await call('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
});
after(async () => {
  await app?.close();
  await sql.end();
});

test('Migration: Produkt „Sponsoring“ ab Schlüssel 400, ohne passendes Konto im Kontenstamm ohne Erlöskonto', async () => {
  const [c] = await sql`select prod_key from tco.spo_cfg where id = 1`;
  assert.match(c.prod_key, /^4\d\d$/);
  const [p] = await sql`select text, preis, erloeskonto from tco.produkte where prod_key = ${c.prod_key}`;
  assert.deepEqual([p.text, p.preis, p.erloeskonto], ['Sponsoring', null, null]);
});

test('Verträge mit Abrechnungsplan und Abwicklung', async () => {
  sid = (await call('POST', S, sponsor())).body.id;
  sid2 = (await call('POST', S, sponsor({ name: 'SPR-Test Fremdfirma', strasse: '', email: '' }))).body.id;
  bande = await anlegen(sid, {});
  trikot = await anlegen(sid, { art: 'TRIKOT', bezeichnung: 'Trikot Damen', betrag: 250 });
  einmal = await anlegen(sid, { art: 'ANZEIGE', bezeichnung: 'Anzeige Festschrift', betrag: 900, abrechnungsart: 'EINMALIG', beginn: `${JAHR}-01-01`, ende: `${JAHR + 2}-12-31` });
  spende = await anlegen(sid, { art: 'SONSTIGES', bezeichnung: 'Jugendförderung', betrag: 100, abwicklung: 'SPENDE' });
  variabel = await anlegen(sid, { bezeichnung: 'Bande Platz 3', betrag: 100, abrechnungsart: 'VARIABEL', jahresbetraege: [{ jahr: JAHR, betrag: 175.5 }, { jahr: JAHR + 1, betrag: 0 }] });
  fremd = await anlegen(sid2, { bezeichnung: 'Bande Clubhaus', betrag: 50 });

  let r = await call('POST', `${S}/${sid}/vertraege`, vertrag({ abrechnungsart: 'EINMALIG' }));
  assert.deepEqual([r.status, r.body.message], [400, 'Einmalige Abrechnung (Gesamtbetrag) gibt es nur bei einem befristeten Vertrag – bitte ein Ende angeben.']);
  r = await call('POST', `${S}/${sid}/vertraege`, vertrag({ abrechnungsart: 'VARIABEL', jahresbetraege: [{ jahr: JAHR, betrag: 1 }, { jahr: JAHR, betrag: 2 }] }));
  assert.equal(r.status, 400);

  const d = await lesen();
  assert.deepEqual([vt(d, variabel).jahresbetrag, vt(d, variabel).jahresbetraege], [175.5, { [JAHR]: 175.5, [JAHR + 1]: 0 }]);
  assert.equal(vt(d, einmal).jahresbetrag, 900);
  assert.equal(vt(await lesen(JAHR + 1), einmal).jahresbetrag, 0, 'einmalig: nur im ersten Jahr');
  assert.equal(vt(await lesen(JAHR + 1), variabel).jahresbetrag, 0);
  assert.equal(vt(d, spende).abwicklung, 'SPENDE');
  const s = d.summen.find((x: any) => x.jahr === JAHR);
  assert.equal(s.soll, 400 + 250 + 900 + 100 + 175.5 + 50);

  // Arbeitsvorrat: Rechnungen und erwartete Spenden getrennt
  const av = (await call('GET', '/api/arbeitsvorrat')).body.gruppen.find((g: any) => g.modul === 'tco').aufgaben.filter((a: any) => a.key.startsWith('SPONSOR_'));
  assert.equal(av.find((a: any) => a.key === 'SPONSOR_ABRECHNUNG').betrag, 400 + 250 + 900 + 175.5 + 50);
  assert.equal(av.find((a: any) => a.key === 'SPONSOR_SPENDE').betrag, 100);
});

test('Erlöskonto: Rechnung erst mit eigenem Sponsoring-Konto, nie auf ein Spendenkonto', async () => {
  const [c] = await sql`select prod_key from tco.spo_cfg where id = 1`;
  let r = await call('GET', `${S}/rechnungen?jahr=${JAHR}`);
  assert.match(r.body.kontoFehler, /kein Erlöskonto eingetragen/);
  r = await call('POST', `${S}/rechnungen`, { jahr: JAHR, vertraege: [bande] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /kein Erlöskonto eingetragen/);

  await sql`insert into tco.fikonten (konto, name) values ('8010', 'Spenden'), ('8030', 'Sponsoring / Werbung') on conflict do nothing`;
  await sql`update tco.zuw_cfg set spendenkonten = '8010' where id = 1`;
  await sql`update tco.produkte set erloeskonto = '8010' where prod_key = ${c.prod_key}`;
  r = await call('POST', `${S}/rechnungen`, { jahr: JAHR, vertraege: [bande] });
  assert.match(r.body.message, /ist ein Spendenkonto – Sponsoring mit Gegenleistung ist keine Spende/);
  await sql`update tco.produkte set erloeskonto = '8030' where prod_key = ${c.prod_key}`;
  r = await call('GET', `${S}/rechnungen?jahr=${JAHR}`);
  assert.deepEqual([r.body.konto, r.body.kontoFehler], ['8030', null]);
});

test('Vorschlag: nur Rechnungs-Verträge mit Betrag, je Sponsor, Hinweis bei fehlender Anschrift', async () => {
  const r = await call('GET', `${S}/rechnungen?jahr=${JAHR}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [a, b] = r.body.sponsoren;
  assert.deepEqual([a.name, b.name], ['SPR-Test Fremdfirma', 'SPR-Test Getränke Volley GmbH']);
  assert.match(a.hinweis, /Anschrift unvollständig/);
  assert.equal(b.hinweis, null);
  assert.deepEqual(b.vertraege.map((x: any) => [x.id, x.text, x.betrag]).sort((x: any, y: any) => x[0] - y[0]), [
    [bande, `Bande Platz 1 ${JAHR}`, 400], [trikot, `Trikot Damen ${JAHR}`, 250], [einmal, 'Anzeige Festschrift', 900], [variabel, `Bande Platz 3 ${JAHR}`, 175.5],
  ]);
  assert.equal(b.summe, 1725.5);
});

test('Rechnungen erstellen: je Sponsor eine Rechnung im normalen Nummernkreis, Kunde aus dem Sponsor, Stand aus der Rechnung', async () => {
  let r = await call('POST', `${S}/rechnungen`, { jahr: JAHR, vertraege: [spende] });
  assert.deepEqual([r.status, r.body.message], [400, '„Jugendförderung“ wird als Spende abgewickelt – dafür gibt es keine Rechnung.']);
  assert.equal((await call('POST', `${S}/rechnungen`, { jahr: JAHR, vertraege: [] })).status, 400);

  r = await call('POST', `${S}/rechnungen`, { jahr: JAHR, vertraege: [bande, trikot, einmal, variabel, fremd] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rg = r.body.rechnungen;
  assert.equal(rg.length, 2);
  for (const x of rg) assert.match(x.rgnr, new RegExp(`^${JAHR}_\\d{3}$`));
  const volley = rg.find((x: any) => x.sponsor === 'SPR-Test Getränke Volley GmbH');
  assert.deepEqual([volley.betrag, volley.positionen], [1725.5, 4]);

  const [kopf] = await sql`select kunde, adrnr, status, betrag::float8 as betrag from tco.rgkopf where rgnr_txt = ${volley.rgnr}`;
  assert.deepEqual([kopf.kunde, kopf.status, kopf.betrag], ['SPR-TEST GETRÄNKE VOLLEY GMBH', '1', 1725.5]);
  assert.match(kopf.adrnr, /^99\d{8}$/);
  const [kd] = await sql`select k.nachname, k.strasse, k.plz, k.wohnort, k.email from tco.kunden k join tco.spo_sponsoren s on s.kunde_zuid = k.zuid where s.id = ${sid}`;
  assert.deepEqual({ ...kd }, { nachname: 'SPR-Test Getränke Volley GmbH', strasse: 'Netzweg 1', plz: '66649', wohnort: 'Oberthal', email: 'lea@volley.example' });
  const [cfg] = await sql`select prod_key from tco.spo_cfg`;
  const pos = await sql`select prod_key, description, preis::float8 as preis, spo_vertrag_id::int as v from tco.rgpos where rgnr_txt = ${volley.rgnr} order by rgpos`;
  assert.ok(pos.every((p) => p.prod_key === cfg.prod_key));
  assert.deepEqual(pos.map((p) => [p.v, p.description, p.preis]).sort((x, y) => x[0] - y[0]), [
    [bande, `Bande Platz 1 ${JAHR}`, 400], [trikot, `Trikot Damen ${JAHR}`, 250], [einmal, 'Anzeige Festschrift', 900], [variabel, `Bande Platz 3 ${JAHR}`, 175.5],
  ]);

  let d = await lesen();
  assert.deepEqual([vt(d, bande).abrechnung.stand, vt(d, bande).abrechnung.abgerechnet_am, vt(d, bande).abrechnung.rechnung],
    ['ABGERECHNET', HEUTE, { rgnr: volley.rgnr, status: '1', angelegt_am: HEUTE, bezahlt: null }]);
  assert.equal(vt(d, spende).abrechnung.stand, 'FAELLIG');
  assert.equal(d.summen.find((x: any) => x.jahr === JAHR).abgerechnet, 1725.5 + 50);
  assert.deepEqual((await call('GET', `${S}/rechnungen?jahr=${JAHR}`)).body.sponsoren, [], 'nichts mehr abzurechnen');

  // keine doppelte Rechnung
  r = await call('POST', `${S}/rechnungen`, { jahr: JAHR, vertraege: [bande] });
  assert.deepEqual([r.status, r.body.message], [400, `„Bande Platz 1“ ist für ${JAHR} schon abgerechnet (Rechnung ${volley.rgnr}).`]);
  // Vertrag mit Rechnung lässt sich nicht löschen
  r = await call('DELETE', `${S}/vertraege/${bande}`, { reason: 'x' });
  assert.match(r.body.message, /gibt es die Rechnung/);

  // bezahlt → Stand aus der Rechnung
  await sql`update tco.rgkopf set status = '4', bezahlt = ${HEUTE} where rgnr_txt = ${volley.rgnr}`;
  d = await lesen();
  assert.deepEqual([vt(d, trikot).abrechnung.stand, vt(d, trikot).abrechnung.bezahlt_am], ['BEZAHLT', HEUTE]);
  assert.equal(d.summen.find((x: any) => x.jahr === JAHR).bezahlt, 1725.5);
  await sql`update tco.rgkopf set status = '1', bezahlt = null where rgnr_txt = ${volley.rgnr}`;

  // Position entfernt → der Vertrag ist wieder abzurechnen, die anderen Positionen behalten ihre Verbindung
  const [p1] = await sql`select rgpos from tco.rgpos where rgnr_txt = ${volley.rgnr} and spo_vertrag_id = ${trikot}`;
  assert.equal((await call('DELETE', `/api/m/tco/halle/rechnungen/${volley.rgnr}/positionen/${p1.rgpos}`, {})).status, 200);
  d = await lesen();
  assert.deepEqual([vt(d, trikot).abrechnung.stand, vt(d, trikot).abrechnung.rechnung], ['FAELLIG', null]);
  assert.equal(vt(d, variabel).abrechnung.rechnung.rgnr, volley.rgnr, 'Neunummerierung der Positionen trennt nichts');

  // zweite Rechnung für den Rest: Kunde wird wiederverwendet und mit den Sponsordaten nachgezogen
  assert.equal((await call('PUT', `${S}/${sid}`, sponsor({ strasse: 'Aufschlagstraße 9' }))).status, 200);
  r = await call('POST', `${S}/rechnungen`, { jahr: JAHR, vertraege: [trikot] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [k2] = await sql`select adrnr from tco.rgkopf where rgnr_txt = ${r.body.rechnungen[0].rgnr}`;
  assert.equal(k2.adrnr, kopf.adrnr);
  const [n] = await sql`select count(*)::int as n, max(strasse) as strasse from tco.kunden where nachname = 'SPR-Test Getränke Volley GmbH'`;
  assert.deepEqual([n.n, n.strasse], [1, 'Aufschlagstraße 9']);
});

test('Rechte: Rechnungen nur mit tco.sponsoren:abrechnen', async () => {
  await sql`insert into core.roles (id, name, description) values ('SPR_TEST_PF', 'SPR-Test Pfleger', '')`;
  await sql`insert into core.role_permissions (role_id, permission) values ('SPR_TEST_PF', 'tco.sponsoren:display'), ('SPR_TEST_PF', 'tco.sponsoren:edit')`;
  assert.ok((await call('POST', '/api/admin/users', { username: 'spr-pf', displayName: 'SPR pf', password: 'geheim-geheim-1', roles: ['SPR_TEST_PF'] })).status < 300);
  await sql`update core.users set must_change_password = false where username = 'spr-pf'`;
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: 'spr-pf', password: 'geheim-geheim-1' })).status, 200);
  const d = (await c('GET', S)).body;
  assert.deepEqual([d.pflege, d.abrechnen, d.halle], [true, false, false]);
  assert.equal((await c('GET', `${S}/rechnungen?jahr=${JAHR}`)).status, 403);
  assert.equal((await c('POST', `${S}/rechnungen`, { jahr: JAHR, vertraege: [spende] })).status, 403);

  // Migration: Kassenwart (fi:buchen) und Hallenwart (halle:edit) dürfen abrechnen
  const rollen = await sql`select distinct role_id from core.role_permissions where permission = 'tco.sponsoren:abrechnen'`;
  const mit = await sql`select distinct role_id from core.role_permissions where permission in ('tco.fi:buchen', 'tco.halle:edit')`;
  assert.deepEqual(rollen.map((x) => x.role_id).sort(), mit.map((x) => x.role_id).sort());
});
