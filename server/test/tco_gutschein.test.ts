/**
 * Integrationstest „Gutscheine und Zehnerkarten“: ausstellen (Nummer, Code, PDF, Rechte), einer Person zuordnen bzw. mit dem
 * Code einlösen, automatische Verrechnung als eigene Rechnungsposition (Stunden egal zu welchem Tarif, Abo nur gegen Wert),
 * neue Verrechnung nach dem Entfernen einer Buchung, Storno, feste Rechnungen bleiben unverändert.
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
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, roh: res.rawPayload };
  };
}
type Client = ReturnType<typeof client>;
const admin = client();
let gustav: Client, heidi: Client;
const G = '/api/m/tco/gutscheine';
const GUSTAV = '0000000871', HEIDI = '0000000872';
const J = new Date().getFullYear();
const RG = `${J}_901`;
let karte = 0, wert = 0;

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
/** Rechnung: Betrag im Kopf, Buchungen und Einlösungen (Betrag, Text, Konto) */
async function rechnung(rgnr = RG) {
  const [k] = await sql`select betrag::float8 as betrag from tco.rgkopf where rgnr_txt = ${rgnr}`;
  const pos = await sql`select rgpos, bid, preis::float8 as preis, description, erloeskonto, gutschein_id from tco.rgpos where rgnr_txt = ${rgnr} order by rgpos`;
  return {
    betrag: Number(k.betrag), buchungen: pos.filter((p) => p.bid).map((p) => [p.bid, Number(p.preis)]),
    gutscheine: pos.filter((p) => p.gutschein_id).map((p) => ({ rgpos: Number(p.rgpos), id: Number(p.gutschein_id), betrag: Number(p.preis), text: p.description as string, konto: p.erloeskonto as string })),
  };
}
const detail = async (id: number) => { const r = await admin('GET', `${G}/${id}`); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${GUSTAV}, 'Gustav', 'Gutschein', '2020-01-01'), (${HEIDI}, 'Heidi', 'Halle', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${GUSTAV}), (${HEIDI}) on conflict do nothing`;
  for (const [u, a] of [['gs-gustav', GUSTAV], ['gs-heidi', HEIDI]]) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${a} from core.users where username = ${u}`;
  }
  gustav = await anmelden('gs-gustav'); heidi = await anmelden('gs-heidi');
  await sql`insert into tco.fikonten (konto, name) values ('8003', 'Hallenmiete'), ('8011', 'Gutscheine') on conflict do nothing`;
  // Rechnung „in Bearbeitung“ mit zwei Einzelbuchungen (60 Min. zu 20 €, 90 Min. zu 36 €) und einem Abo (300 €)
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, waers, status, angelegt_am, adrnr) values (${RG}, ${J}, 901, 'GUSTAV GUTSCHEIN', 356, 'EUR', '1', current_date, ${GUSTAV})`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, time_start, time_ende, dauer, prod_key, preis) values
    (${RG}, 1, 'GS1', ${`${J - 1}-11-10`}, '18:00', '19:00', '60', '005', 20),
    (${RG}, 2, 'GS2', ${`${J - 1}-11-17`}, '18:00', '19:30', '90', '006', 36),
    (${RG}, 3, 'GS3', ${`${J - 1}-10-05`}, '17:00', '18:00', '60', '001', 300)`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Ausstellen: Erlöskonto nötig, Nummer und Code, gültig bis Ende des dritten Jahres, PDF; Rechte', async () => {
  let r = await admin('POST', G, { art: 'STUNDEN', wert: 2, preis: 30 });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Erlöskonto/);
  assert.match((await admin('PUT', `${G}/einstellung`, { konto: '8999' })).body.message, /Kontenstamm/);
  assert.equal((await admin('PUT', `${G}/einstellung`, { konto: '8011' })).status, 200);
  assert.match((await admin('POST', G, { art: 'STUNDEN', wert: 0, preis: 0 })).body.message, /Zahl der Stunden/);

  r = await admin('POST', G, { art: 'STUNDEN', wert: 2, preis: '30,00', fuer: 'Gustav', von: 'Heidi', widmung: 'Viel Spaß in der Halle!' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.nummer, `Z-${J}-001`);
  karte = r.body.id;
  const d = await detail(karte);
  assert.deepEqual([d.art_text, d.wert, d.preis, d.rest, d.status, d.gueltig_bis, d.konto, d.inhaber], ['Stundenkarte', 2, 30, 2, 'AUSGESTELLT', `${J + 3}-12-31`, '8011', null]);
  assert.match(d.code, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  r = await admin('GET', G);
  assert.deepEqual([r.body.gutscheine.length, r.body.einstellung.konto, r.body.pflege, r.body.gueltig_bis], [1, '8011', true, `${J + 3}-12-31`]);
  assert.ok(r.body.personen.some((p: { adrnr: string }) => p.adrnr === GUSTAV));
  assert.equal(JSON.stringify(r.body.gutscheine).includes(d.code), false, 'die Liste nennt den Code nicht');

  const pdf = await admin('GET', `${G}/${karte}/pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.roh.subarray(0, 4).toString(), '%PDF');
  // Mitglieder sehen weder die Verwaltung noch fremde Gutscheine oder das PDF mit dem Code
  assert.equal((await gustav('GET', G)).status, 403);
  assert.equal((await gustav('GET', `${G}/${karte}`)).status, 403);
  assert.equal((await gustav('GET', `${G}/${karte}/pdf`)).status, 403);
  assert.deepEqual((await gustav('GET', `${G}/meine`)).body.gutscheine, []);
});

test('Zuordnen: die Stundenkarte wird sofort als eigene Position der offenen Rechnung verrechnet – Abo zählt nicht', async () => {
  const r = await admin('POST', `${G}/${karte}/zuordnen`, { adrnr: GUSTAV });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /zugeordnet.*1 offener Rechnung/);
  const rg = await rechnung();
  // 1 Std. zu 20 € und 1 von 1,5 Std. zu 36 € (= 24 €); das Abo bleibt
  assert.deepEqual(rg.gutscheine.map((g) => [g.id, g.betrag, g.text, g.konto]), [[karte, -44, `Stundenkarte Z-${J}-001: 2 Std. eingelöst`, '8011']]);
  assert.equal(rg.betrag, 312, 'Rechnungsbetrag = Summe aller Positionen');
  const d = await detail(karte);
  assert.deepEqual([d.status, d.inhaber, d.verbraucht, d.rest], ['EINGELOEST', 'Gustav Gutschein', 2, 0]);
  assert.deepEqual(d.bewegungen.map((b: any) => [b.rgnr, b.menge, b.betrag, b.rg_status]), [[RG, 2, 44, '1']]);
  assert.equal((await admin('POST', `${G}/${karte}/zuordnen`, { adrnr: '0000009999' })).status, 404);
});

test('Einlösen mit dem Code in „Mein Bereich“: nur einmal, für die Person der Anmeldung; der Wert mindert den Rest der Rechnung', async () => {
  let r = await admin('POST', G, { art: 'WERT', wert: 50, preis: 50, bezahlt_am: `${J}-01-02`, zahlart: 'BAR' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.nummer, `G-${J}-001`);
  wert = r.body.id;
  const code = (await detail(wert)).code as string;

  r = await gustav('GET', `${G}/meine`);
  assert.deepEqual([r.body.person, r.body.gutscheine.map((g: any) => [g.nummer, g.rest])], ['Gustav Gutschein', [[`Z-${J}-001`, 0]]]);
  assert.equal((await gustav('POST', `${G}/meine/einloesen`, { code: 'AAAA-BBBB-CCCC' })).status, 404);
  // Eingabe klein und mit Leerzeichen statt Strichen
  r = await gustav('POST', `${G}/meine/einloesen`, { code: ` ${code.toLowerCase().replace(/-/g, ' ')} `, adrnr: HEIDI });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, new RegExp(`G-${J}-001 eingelöst`));
  assert.deepEqual(r.body.gutscheine.map((g: any) => [g.nummer, g.verbraucht, g.rest]).sort(), [[`G-${J}-001`, 50, 0], [`Z-${J}-001`, 2, 0]]);
  assert.equal((await detail(wert)).adrnr, GUSTAV, 'eine mitgeschickte fremde Adressnummer gibt es nicht');
  assert.match((await gustav('POST', `${G}/meine/einloesen`, { code })).body.message, /schon eingelöst/);
  r = await heidi('POST', `${G}/meine/einloesen`, { code });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /bereits eingelöst/);

  const rg = await rechnung();
  assert.deepEqual(rg.gutscheine.map((g) => [g.id, g.betrag, g.text]), [[karte, -44, `Stundenkarte Z-${J}-001: 2 Std. eingelöst`], [wert, -50, `Gutschein G-${J}-001 eingelöst`]]);
  assert.equal(rg.betrag, 262);
});

test('Buchung entfernt: die Verrechnung wird neu gebildet; die Einlösung selbst lässt sich nicht entfernen', async () => {
  let rg = await rechnung();
  let r = await admin('DELETE', `/api/m/tco/halle/rechnungen/${RG}/positionen/${rg.gutscheine[0].rgpos}`);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /entsteht automatisch/);
  r = await admin('DELETE', `/api/m/tco/halle/rechnungen/${RG}/positionen/1`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  rg = await rechnung();
  assert.deepEqual(rg.buchungen, [['GS2', 36], ['GS3', 300]]);
  // die Karte deckt jetzt die 1,5 Std. zu 36 €, eine halbe Stunde bleibt; der Wertgutschein geht auf das Abo
  assert.deepEqual(rg.gutscheine.map((g) => [g.id, g.betrag, g.text]), [[karte, -36, `Stundenkarte Z-${J}-001: 1,5 Std. eingelöst`], [wert, -50, `Gutschein G-${J}-001 eingelöst`]]);
  assert.equal(rg.betrag, 250);
  assert.deepEqual([(await detail(karte)).rest, (await detail(wert)).rest], [0.5, 0]);
  assert.equal((await sql`select count(*)::int as n from tco.gs_bewegungen`)[0].n, 2, 'je Gutschein und Rechnung eine Bewegung');
});

test('Storno nimmt die Einlösung von der offenen Rechnung; versendete Rechnungen bleiben, wie sie sind', async () => {
  assert.equal((await admin('POST', `${G}/${karte}/storno`, { grund: '' })).status, 400);
  let r = await admin('POST', `${G}/${karte}/storno`, { grund: 'doppelt ausgestellt' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let rg = await rechnung();
  assert.deepEqual(rg.gutscheine.map((g) => [g.id, g.betrag]), [[wert, -50]]);
  assert.equal(rg.betrag, 286);
  assert.equal((await admin('GET', `${G}/${karte}/pdf`)).status, 400, 'stornierte Gutscheine werden nicht mehr gedruckt');
  assert.deepEqual((await gustav('GET', `${G}/meine`)).body.gutscheine.map((g: any) => g.nummer), [`G-${J}-001`]);

  // Rechnung versendet: der Verbrauch ist fest – auch ein Storno des Gutscheins ändert sie nicht mehr
  await sql`update tco.rgkopf set status = '3', versendet = current_date where rgnr_txt = ${RG}`;
  r = await admin('POST', `${G}/${wert}/storno`, { grund: 'Test' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  rg = await rechnung();
  assert.deepEqual([rg.betrag, rg.gutscheine.map((g) => [g.id, g.betrag])], [286, [[wert, -50]]]);
  const d = await detail(wert);
  assert.deepEqual([d.status, d.verbraucht, d.bewegungen.map((b: any) => [b.rgnr, b.rg_status])], ['STORNIERT', 50, [[RG, '3']]]);
  assert.ok((await admin('GET', `/api/audit/object/GUTSCHEIN/${wert}`)).body.length >= 2, 'Änderungsbelege');
});
