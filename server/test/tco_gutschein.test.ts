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

test('Ausstellen: Zehnerkarte aus dem Produkt (10 Std., 120 €, Erlöskonto am Produkt), Nummer und Code, gültig bis Ende des dritten Jahres, PDF; Rechte', async () => {
  const [p] = await sql`select g.zehnerkarte_prod_key as k, pr.preis::float8 as preis, pr.erloeskonto from tco.gs_cfg g join tco.produkte pr on pr.prod_key = g.zehnerkarte_prod_key`;
  assert.deepEqual([p.k, p.preis, p.erloeskonto], ['400', 120, null], 'Produkt „Zehnerkarte“ angelegt (Sonstige Produkte ab 400)');
  let r = await admin('POST', G, { art: 'STUNDEN' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Erlöskonto/);
  assert.match((await admin('PUT', `${G}/einstellung`, { konto: '8999' })).body.message, /Kontenstamm/);
  assert.equal((await admin('PUT', `${G}/einstellung`, { konto: '8011' })).status, 200);
  assert.equal((await sql`select erloeskonto from tco.produkte where prod_key = '400'`)[0].erloeskonto, '8011', 'Produkt ohne Konto übernimmt das Erlöskonto der Gutscheine');

  // Stunden und Preis aus der Anfrage zählen bei der Zehnerkarte nicht: immer 10 Std. zum Produktpreis
  r = await admin('POST', G, { art: 'STUNDEN', wert: 2, preis: '30,00', fuer: 'Gustav', von: 'Heidi', widmung: 'Viel Spaß in der Halle!' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.nummer, `Z-${J}-001`);
  karte = r.body.id;
  const d = await detail(karte);
  assert.deepEqual([d.art_text, d.wert, d.preis, d.rest, d.status, d.gueltig_bis, d.konto, d.inhaber], ['Zehnerkarte', 10, 120, 10, 'AUSGESTELLT', `${J + 3}-12-31`, '8011', null]);
  assert.match(d.code, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  r = await admin('GET', G);
  assert.deepEqual([r.body.gutscheine.length, r.body.einstellung.konto, r.body.einstellung.zehnerkarte.preis, r.body.einstellung.theke, r.body.pflege, r.body.gueltig_bis],
    [1, '8011', 120, false, true, `${J + 3}-12-31`]);
  assert.ok(r.body.personen.some((p: { adrnr: string }) => p.adrnr === GUSTAV));
  assert.equal(JSON.stringify(r.body.gutscheine).includes(d.code), false, 'die Liste nennt den Code nicht');

  // anderes Erlöskonto am Produkt: gilt für die nächste Zehnerkarte; verschenkt kostet sie nichts
  await sql`insert into tco.fikonten (konto, name) values ('8012', 'Zehnerkarten') on conflict do nothing`;
  await sql`update tco.produkte set erloeskonto = '8012' where prod_key = '400'`;
  r = await admin('POST', G, { art: 'STUNDEN', zahlart: 'GESCHENK', bezahlt_am: `${J}-01-02` });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const geschenk = await detail(r.body.id);
  assert.deepEqual([geschenk.wert, geschenk.preis, geschenk.konto], [10, 0, '8012']);
  assert.equal((await admin('POST', `${G}/${r.body.id}/storno`, { grund: 'nur Test' })).status, 200);
  await sql`update tco.produkte set erloeskonto = '8011' where prod_key = '400'`;

  const pdf = await admin('GET', `${G}/${karte}/pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.roh.subarray(0, 4).toString(), '%PDF');
  // Mitglieder sehen weder die Verwaltung noch fremde Gutscheine oder das PDF mit dem Code
  assert.equal((await gustav('GET', G)).status, 403);
  assert.equal((await gustav('GET', `${G}/${karte}`)).status, 403);
  assert.equal((await gustav('GET', `${G}/${karte}/pdf`)).status, 403);
  assert.deepEqual((await gustav('GET', `${G}/meine`)).body.gutscheine, []);
});

test('Zuordnen: die Zehnerkarte wird sofort als eigene Position der offenen Rechnung verrechnet – nur Hallenstunden, Abo zählt nicht', async () => {
  const r = await admin('POST', `${G}/${karte}/zuordnen`, { adrnr: GUSTAV });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /zugeordnet.*1 offener Rechnung/);
  const rg = await rechnung();
  // 1 Std. zu 20 € und 1,5 Std. zu 36 €; das Abo bleibt
  assert.deepEqual(rg.gutscheine.map((g) => [g.id, g.betrag, g.text, g.konto]), [[karte, -56, `Zehnerkarte Z-${J}-001: 2,5 Std. eingelöst`, '8011']]);
  assert.equal(rg.betrag, 300, 'Rechnungsbetrag = Summe aller Positionen');
  const d = await detail(karte);
  assert.deepEqual([d.status, d.inhaber, d.verbraucht, d.rest], ['EINGELOEST', 'Gustav Gutschein', 2.5, 7.5]);
  assert.deepEqual(d.bewegungen.map((b: any) => [b.rgnr, b.menge, b.betrag, b.rg_status]), [[RG, 2.5, 56, '1']]);
  assert.equal((await admin('POST', `${G}/${karte}/zuordnen`, { adrnr: '0000009999' })).status, 404);
});

test('Einlösen mit dem Code in „Mein Bereich“: nur einmal, für die Person der Anmeldung; der Wert gilt für alle Positionen – auch manuelle', async () => {
  let r = await admin('POST', G, { art: 'WERT', wert: 400, preis: 400, bezahlt_am: `${J}-01-02`, zahlart: 'BAR' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.nummer, `G-${J}-001`);
  wert = r.body.id;
  const code = (await detail(wert)).code as string;

  r = await gustav('GET', `${G}/meine`);
  assert.deepEqual([r.body.person, r.body.gutscheine.map((g: any) => [g.nummer, g.rest])], ['Gustav Gutschein', [[`Z-${J}-001`, 7.5]]]);
  assert.equal((await gustav('POST', `${G}/meine/einloesen`, { code: 'AAAA-BBBB-CCCC' })).status, 404);
  // Eingabe klein und mit Leerzeichen statt Strichen
  r = await gustav('POST', `${G}/meine/einloesen`, { code: ` ${code.toLowerCase().replace(/-/g, ' ')} `, adrnr: HEIDI });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, new RegExp(`G-${J}-001 eingelöst`));
  assert.deepEqual(r.body.gutscheine.map((g: any) => [g.nummer, g.verbraucht, g.rest]).sort(), [[`G-${J}-001`, 300, 100], [`Z-${J}-001`, 2.5, 7.5]]);
  assert.equal((await detail(wert)).adrnr, GUSTAV, 'eine mitgeschickte fremde Adressnummer gibt es nicht');
  assert.match((await gustav('POST', `${G}/meine/einloesen`, { code })).body.message, /schon eingelöst/);
  r = await heidi('POST', `${G}/meine/einloesen`, { code });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /bereits eingelöst/);

  let rg = await rechnung();
  assert.deepEqual(rg.gutscheine.map((g) => [g.id, g.betrag, g.text]), [[karte, -56, `Zehnerkarte Z-${J}-001: 2,5 Std. eingelöst`], [wert, -300, `Gutschein G-${J}-001 eingelöst`]]);
  assert.equal(rg.betrag, 0);

  // manuelle Position (z. B. Bälle): der Wertgutschein deckt sie mit, die Zehnerkarte nicht
  await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis) values ('093', '2000-01-01', '9999-12-31', 'Sonstiges', null) on conflict do nothing`;
  r = await admin('POST', `/api/m/tco/halle/rechnungen/${RG}/positionen`, { prod_key: '093', beschreibung: 'Bälle', menge: 3, preis: 5 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  rg = await rechnung();
  assert.deepEqual(rg.gutscheine.map((g) => [g.id, g.betrag]), [[karte, -56], [wert, -315]]);
  assert.equal(rg.betrag, 0);
  assert.deepEqual([(await detail(karte)).rest, (await detail(wert)).rest], [7.5, 85]);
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
  // die Karte deckt jetzt nur noch die 1,5 Std. zu 36 €, der Wertgutschein Abo und Bälle
  assert.deepEqual(rg.gutscheine.map((g) => [g.id, g.betrag, g.text]), [[karte, -36, `Zehnerkarte Z-${J}-001: 1,5 Std. eingelöst`], [wert, -315, `Gutschein G-${J}-001 eingelöst`]]);
  assert.equal(rg.betrag, 0);
  assert.deepEqual([(await detail(karte)).rest, (await detail(wert)).rest], [8.5, 85]);
  assert.equal((await sql`select count(*)::int as n from tco.gs_bewegungen`)[0].n, 2, 'je Gutschein und Rechnung eine Bewegung');
});

test('Storno nimmt die Einlösung von der offenen Rechnung; versendete Rechnungen bleiben, wie sie sind', async () => {
  assert.equal((await admin('POST', `${G}/${karte}/storno`, { grund: '' })).status, 400);
  let r = await admin('POST', `${G}/${karte}/storno`, { grund: 'doppelt ausgestellt' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let rg = await rechnung();
  // ohne Zehnerkarte deckt der Wert auch die Stunde
  assert.deepEqual(rg.gutscheine.map((g) => [g.id, g.betrag]), [[wert, -351]]);
  assert.equal(rg.betrag, 0);
  assert.equal((await admin('GET', `${G}/${karte}/pdf`)).status, 400, 'stornierte Gutscheine werden nicht mehr gedruckt');
  assert.deepEqual((await gustav('GET', `${G}/meine`)).body.gutscheine.map((g: any) => g.nummer), [`G-${J}-001`]);

  // Rechnung versendet: der Verbrauch ist fest – auch ein Storno des Gutscheins ändert sie nicht mehr
  await sql`update tco.rgkopf set status = '3', versendet = current_date where rgnr_txt = ${RG}`;
  r = await admin('POST', `${G}/${wert}/storno`, { grund: 'Test' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  rg = await rechnung();
  assert.deepEqual([rg.betrag, rg.gutscheine.map((g) => [g.id, g.betrag])], [0, [[wert, -351]]]);
  const d = await detail(wert);
  assert.deepEqual([d.status, d.verbraucht, d.bewegungen.map((b: any) => [b.rgnr, b.rg_status])], ['STORNIERT', 351, [[RG, '3']]]);
  assert.ok((await admin('GET', `/api/audit/object/GUTSCHEIN/${wert}`)).body.length >= 2, 'Änderungsbelege');
});

test('Rechnung durch Guthaben auf 0 € ausgeglichen: mit dem Versand bezahlt, ohne Zahlung wieder zu eröffnen; mit Betrag bleibt sie offen', async () => {
  const H = '/api/m/tco/halle/rechnungen';
  // die Rechnung von oben ist durch den Gutschein auf 0 € ausgeglichen – zurück auf „gedruckt“ und versenden
  await sql`update tco.rgkopf set status = '2', versendet = null, gedruckt = current_date where rgnr_txt = ${RG}`;
  let r = await admin('POST', `${H}/${RG}/status`, { aktion: 'versendet' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /0 €, nichts zu zahlen und damit abgeschlossen/);
  let [k] = await sql`select status, versendet::text as versendet, bezahlt::text as bezahlt from tco.rgkopf where rgnr_txt = ${RG}`;
  assert.deepEqual([k.status, !!k.versendet, !!k.bezahlt], ['4', true, true], 'bezahlt mit dem Versand – es fließt kein Geld');

  // wieder eröffnen geht (keine Zahlung), danach wieder änderbar und ohne Zahldatum
  r = await admin('POST', `${H}/${RG}/status`, { aktion: 'entsperren', begruendung: 'Position fehlt' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  [k] = await sql`select status, bezahlt from tco.rgkopf where rgnr_txt = ${RG}`;
  assert.deepEqual([k.status, k.bezahlt], ['2', null]);

  // mit Restbetrag: der Versand lässt sie offen
  await sql`update tco.rgkopf set betrag = 15 where rgnr_txt = ${RG}`;
  r = await admin('POST', `${H}/${RG}/status`, { aktion: 'versendet' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.doesNotMatch(r.body.text, /nichts zu zahlen/);
  [k] = await sql`select status, bezahlt from tco.rgkopf where rgnr_txt = ${RG}`;
  assert.deepEqual([k.status, k.bezahlt], ['3', null]);
  await sql`update tco.rgkopf set betrag = 0 where rgnr_txt = ${RG}`;

  // eine bezahlte Rechnung mit echter Zahlung lässt sich nicht wieder eröffnen
  await sql`update tco.rgkopf set status = '4', bezahlt = current_date where rgnr_txt = ${RG}`;
  await sql`insert into tco.rgtz (rgnr_txt, fibeleg, betrag) values (${RG}, '0000099999', 0.01)`;
  assert.equal((await admin('POST', `${H}/${RG}/status`, { aktion: 'entsperren', begruendung: 'Test' })).status, 400);
  await sql`delete from tco.rgtz where rgnr_txt = ${RG}`;
});

test('Versandvermerk: setzen und zurücknehmen, nicht in der Zukunft, nicht nach Storno, nur mit Pflegerecht; Fortschritt in der Liste', async () => {
  let r = await admin('POST', G, { art: 'WERT', wert: '20', preis: '20', fuer: 'Versand' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.id as number;
  const stand = async () => { const g = (await admin('GET', G)).body.gutscheine.find((x: { id: number }) => x.id === id); return [g.fortschritt.status, g.versendet_am]; };
  assert.deepEqual(await stand(), ['NEU', null]);
  assert.equal((await gustav('POST', `${G}/${id}/versand`, { versendet_am: `${J}-01-02` })).status, 403);
  assert.match((await admin('POST', `${G}/${id}/versand`, { versendet_am: `${J + 1}-12-31` })).body.message, /Zukunft/);
  assert.equal((await admin('POST', `${G}/${id}/versand`, { versendet_am: `${J}-01-01` })).status, 200);
  assert.deepEqual(await stand(), ['VERSENDET', `${J}-01-01`]);
  assert.equal((await admin('POST', `${G}/${id}/versand`, { versendet_am: null })).status, 200);
  assert.deepEqual(await stand(), ['NEU', null]);
  assert.equal((await admin('POST', `${G}/${id}/storno`, { grund: 'nur Test' })).status, 200);
  r = await admin('POST', `${G}/${id}/versand`, { versendet_am: `${J}-01-01` });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /storniert/);
  assert.deepEqual(await stand(), ['STORNIERT', null]);
});

test('Bestand (Backlog) in der Vereinsübersicht: offenes Gutschein-Guthaben', async () => {
  const { gutscheinKpi } = await import('../../modules/tco/server/dashboard/kpi.js');
  const k = await gutscheinKpi(sql as never);
  assert.equal(k.key, 'HAL_GUTSCHEIN');
  // beide Gutscheine sind storniert – nichts offen
  assert.equal(k.value, '0,00');
  assert.match(k.details, /0 Gutscheine/);
});

