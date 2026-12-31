/**
 * Integrationstest „Gutschein bestellen und überweisen“: Bestellung legt Gutschein (BESTELLT) und Rechnung im Hintergrund an,
 * GiroCode mit der Rechnungsnummer im Verwendungszweck; erst die Zuordnung der Zahlung im FI-Beleg macht den Gutschein gültig
 * („für mich“ gleich eingelöst); Storno im FI nimmt das zurück; nachträgliche Zuordnung auf dem Erlöskonto; Bestellung stornieren
 * bucht die Rechnung aus; Einstellung schaltet den Weg ab. E-Mails an den Käufer: Zahlungsdaten nach der Bestellung, Gutschein nach der Zahlung.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
const { gueltigSenden } = await import('../../modules/tco/server/gutschein/mail.js');
const { rechnungsNummern } = await import('../../modules/tco/server/fi/abgleich.js');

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
let gustav: ReturnType<typeof client>;
const G = '/api/m/tco/gutscheine';
const GUSTAV = '0000000891';

const gs = async (id: number) => (await sql`select status, adrnr, bezahlt_am::text as bezahlt_am, rgnr_txt, zahlart from tco.gs_gutscheine where id = ${id}`)[0];
const rg = async (rgnr: string) => (await sql`select status, betrag::float8 as betrag, zahlart, adrnr from tco.rgkopf where rgnr_txt = ${rgnr}`)[0];
/** Zahlung buchen wie der Bankimport mit erkannter Rechnung: Position auf dem Erlöskonto mit Rechnungsbezug */
const zahlung = (rgnr: string | null, betrag: number, gkonto: string) => admin('POST', '/api/m/tco/fi/buchen', {
  konto: '1200', modus: 'manuell',
  umsaetze: [{ datum: new Date().toISOString().slice(0, 10), text: `Überweisung ${rgnr ?? ''}`, betrag, positionen: [{ gkonto, betrag, text: null, rgnr }] }],
});

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`update tco.verein set name = 'Tennisclub Oberthal e.V.', iban = 'DE70591900000401239006', bic = 'SABADE5S', fi_manuell_konten = '1200' where id = 1`;
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1200', 'Bank', 'BA'), ('8011', 'Gutscheine', null), ('8012', 'Zehnerkarten', null) on conflict do nothing`;
  await sql`update tco.gs_cfg set konto = '8011' where id = 1`;
  await sql`update tco.produkte set erloeskonto = '8012' where prod_key = (select zehnerkarte_prod_key from tco.gs_cfg where id = 1)`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${GUSTAV}, 'Gustav', 'Besteller', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${GUSTAV}) on conflict do nothing`;
  assert.equal((await admin('POST', '/api/admin/users', { username: 'gs-gustav', displayName: 'gs-gustav', password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${GUSTAV} from core.users where username = 'gs-gustav'`;
  gustav = client();
  assert.equal((await gustav('POST', '/api/auth/login', { username: 'gs-gustav', password: 'start-passwort' })).status, 200);
  assert.equal((await gustav('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
});
let server: http.Server | null = null;
after(async () => { server?.close(); await app?.close(); await sql.end(); });

test('Zum Start: Bestellung mit Überweisung an, online aus', async () => {
  const a = (await gustav('GET', '/api/m/tco/zahlung/angebot')).body;
  assert.deepEqual([a.gutschein_ueberweisung, a.GUTSCHEIN], [true, []]);
});

let karte = 0, rgKarte = '';
test('Zehnerkarte bestellen: Gutschein BESTELLT, Rechnung im Hintergrund, GiroCode mit Rechnungsnummer; noch nicht gültig', async () => {
  const r = await gustav('POST', `${G}/meine/bestellen`, { art: 'STUNDEN', fuer: 'Heidi', von: 'Gustav', widmung: 'Viel Spaß!' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const u = r.body.ueberweisung;
  rgKarte = u.rgnr;
  assert.deepEqual([u.betrag, u.empfaenger, u.iban, u.zweck], [120, 'Tennisclub Oberthal e.V.', 'DE70591900000401239006', `Rechnung ${rgKarte} Gutschein TC Oberthal`]);
  assert.match(u.qr, /^data:image\/png;base64,/);
  assert.deepEqual(rechnungsNummern(u.zweck), [rgKarte], 'der Bankimport erkennt die Rechnung im Verwendungszweck');
  assert.match(r.body.text, /bestellt – gültig wird er, sobald deine Überweisung eingegangen ist/);
  const g = r.body.gekauft[0];
  karte = g.id;
  assert.deepEqual([g.status, g.code, g.rgnr], ['BESTELLT', null, rgKarte]);
  // die Verwaltung sieht, wer gekauft hat
  assert.equal((await admin('GET', G)).body.gutscheine.find((x: { id: number }) => x.id === karte).kaeufer, 'gs-gustav');
  assert.equal((await admin('GET', `${G}/${karte}`)).body.code, null, 'auch die Verwaltung sieht den Code erst nach der Zahlung');
  assert.deepEqual(await rg(rgKarte), { status: '3', betrag: 120, zahlart: 'UEBERWEISUNG', adrnr: GUSTAV });
  const [p] = await sql`select erloeskonto, preis::float8 as preis, description from tco.rgpos where rgnr_txt = ${rgKarte}`;
  assert.deepEqual([p.erloeskonto, p.preis], ['8012', 120]);
  assert.match(p.description, /^Zehnerkarte Z-\d{4}-001$/);
  // nicht gültig: kein PDF, nicht einlösbar, keine Zuordnung durch die Verwaltung, kein Barvermerk, keine Mahnung
  assert.equal((await gustav('GET', `${G}/meine/${karte}/pdf`)).status, 400);
  const [{ code }] = await sql`select code from tco.gs_gutscheine where id = ${karte}`;
  assert.match((await gustav('POST', `${G}/meine/einloesen`, { code })).body.message, /noch nicht bezahlt/);
  assert.match((await admin('POST', `${G}/${karte}/zuordnen`, { adrnr: GUSTAV })).body.message, /noch nicht bezahlt/);
  assert.match((await admin('POST', `${G}/${karte}/zahlung`, { bezahlt_am: null, zahlart: 'BAR' })).body.message, /FI-Beleg/);
  const { offenePostenLesen, cfgLesen } = await import('../../modules/tco/server/mahnung/lauf.js');
  const op = await offenePostenLesen(sql as never, { zahlungsziel_tage: 14 }, { ...(await cfgLesen(sql as never)), halle_gedruckt: true });
  assert.ok(!op.some((x) => x.nr === rgKarte), 'Bestellung wird nicht gemahnt');
  // Überweisungsdaten jederzeit wieder abrufbar
  assert.equal((await gustav('GET', `${G}/meine/${karte}/ueberweisung`)).body.rgnr, rgKarte);
});

test('Zahlung im FI-Beleg zugeordnet: Gutschein gültig (Code, PDF); Storno der Buchung macht ihn wieder zur Bestellung', async () => {
  let r = await zahlung(rgKarte, 120, '8012');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const internenr = r.body.gebucht?.[0]?.internenr ?? (await sql`select internenr from tco.fibuchungen where rgnr_txt = ${rgKarte} limit 1`)[0].internenr;
  assert.equal((await rg(rgKarte)).status, '4');
  let g = await gs(karte);
  assert.equal(g.status, 'AUSGESTELLT');
  assert.ok(g.bezahlt_am);
  const m = (await gustav('GET', `${G}/meine`)).body;
  assert.ok(m.gekauft[0].code, 'Code für den Käufer sichtbar');
  assert.equal((await admin('GET', `${G}/${karte}`)).body.code, m.gekauft[0].code);
  assert.equal(String((await gustav('GET', `${G}/meine/${karte}/pdf`)).body).slice(0, 4), '%PDF');
  assert.equal((await gustav('GET', `${G}/meine/${karte}/ueberweisung`)).status, 404, 'nichts mehr zu überweisen');

  r = await admin('POST', '/api/m/tco/fi/storno', { internenr, grund: 'falsch zugeordnet' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  g = await gs(karte);
  assert.deepEqual([g.status, g.bezahlt_am, (await rg(rgKarte)).status], ['BESTELLT', null, '3']);

  // nachträglich zugeordnet: Buchung auf das Erlöskonto ohne Rechnungsbezug, dann Rechnung zur Buchung
  r = await zahlung(null, 120, '8012');
  const nr = (await sql`select internenr from tco.fibuchungen where konto = '1200' and storno_zu is null and rgnr_txt is null order by internenr desc limit 1`)[0].internenr;
  r = await admin('POST', '/api/m/tco/fi/rechnung', { internenr: nr, rgnr: rgKarte });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await gs(karte)).status, 'AUSGESTELLT');
});

test('Wertgutschein „für mich“: nach Zahlungseingang gleich eingelöst; Grenzen; Bestellung stornieren bucht die Rechnung aus; abschaltbar', async () => {
  assert.match((await gustav('POST', `${G}/meine/bestellen`, { art: 'WERT', wert: 5 })).body.message, /von 10 bis 300/);
  let r = await gustav('POST', `${G}/meine/bestellen`, { art: 'WERT', wert: 50, fuer_mich: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.gekauft[0].id, rgnr = r.body.ueberweisung.rgnr;
  assert.deepEqual([(await gs(id)).status, (await gs(id)).adrnr], ['BESTELLT', GUSTAV]);
  assert.deepEqual((await gustav('GET', `${G}/meine`)).body.gutscheine, [], 'kein Guthaben vor der Zahlung');
  r = await zahlung(rgnr, 50, '8011');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await gs(id)).status, 'EINGELOEST');
  assert.deepEqual((await gustav('GET', `${G}/meine`)).body.gutscheine.map((x: any) => [x.art, x.rest]), [['WERT', 50]]);

  // unbezahlte Bestellung stornieren: Rechnung ausgebucht
  r = await gustav('POST', `${G}/meine/bestellen`, { art: 'WERT', wert: 20 });
  const offen = r.body.gekauft[0].id, rgOffen = r.body.ueberweisung.rgnr;
  r = await admin('POST', `${G}/${offen}/storno`, { grund: 'nicht bezahlt' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, new RegExp(`Rechnung ${rgOffen} ist ausgebucht`));
  assert.equal((await rg(rgOffen)).status, '6');

  assert.equal((await sql`select count(*)::int as n from tco.gs_gutscheine where mail_ab is not null`)[0].n, 0, 'E-Mails sind zum Start aus');
});

test('E-Mails an den Käufer: Zahlungsdaten mit Rechnung, nach der Zahlung Code und PDF – einmal, nicht nach einem Storno, „für mich“ ohne Code', async () => {
  const mails: { an: string; betreff: string; text: string; anhaenge: { dateiname: string }[] }[] = [];
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      mails.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'gesendet', message_id: `m${mails.length}` }));
    });
  });
  await new Promise<void>((ok) => server!.listen(0, '127.0.0.1', () => ok()));
  await sql`insert into core.verbindungen (id, url, auth_art, header_name, geheimnis) values ('mail', ${`http://127.0.0.1:${(server.address() as { port: number }).port}/webhook/mail`}, 'header', 'X-TCO-Key', 'k')
            on conflict (id) do update set url = excluded.url, auth_art = excluded.auth_art, header_name = excluded.header_name, geheimnis = excluded.geheimnis`;
  verbindungenCacheLeeren();
  await sql`update core.users set email = 'gustav@example.org' where username = 'gs-gustav'`;
  assert.equal((await admin('PUT', '/api/settings', { 'portal.url': 'https://portal.example.org/' })).status, 200);
  const c = (await admin('GET', '/api/m/tco/zahlung/einstellungen')).body.cfg;
  assert.equal(c.gutschein_mail, false);
  assert.equal((await admin('PUT', '/api/m/tco/zahlung/einstellungen', { ...c, gutschein_mail: true })).status, 200);
  const warten = async (anzahl: number) => { for (let i = 0; i < 100 && mails.length < anzahl; i++) await new Promise((ok) => { setTimeout(ok, 50); }); assert.equal(mails.length, anzahl); };
  const faellig = async () => { await sql`update tco.gs_gutscheine set mail_ab = now() - interval '1 minute' where mail_ab is not null`; return gueltigSenden(sql as never); };
  const dateien = (i: number) => (mails[i].anhaenge ?? []).map((a) => a.dateiname);

  // die Rechnung zur Bestellung geht auch an eine als unzustellbar vermerkte Adresse
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, email, email_unzustellbar_seit, email_unzustellbar_grund, email_unzustellbar_adresse, email_unzustellbar_quelle)
            values ('0000099801', 'Uli', 'Unzustellbar', 'gustav@example.org', now(), 'Test', 'gustav@example.org', 'MANUELL')`;
  let r = await gustav('POST', `${G}/meine/bestellen`, { art: 'WERT', wert: 40, fuer: 'Heidi' });
  const id = r.body.gekauft[0].id, nummer = r.body.gekauft[0].nummer, rgnr = r.body.ueberweisung.rgnr;
  const [{ code }] = await sql`select code from tco.gs_gutscheine where id = ${id}`;
  await warten(1);
  await sql`delete from tco.mitglieder where adrnr = '0000099801'`;
  assert.deepEqual([mails[0].an, mails[0].betreff, dateien(0)], ['gustav@example.org', `Gutschein ${nummer} bestellt – bitte überweisen`, [`Rechnung-${rgnr}.pdf`]]);
  for (const t of ['IBAN: DE70591900000401239006', 'Betrag: 40,00', `Verwendungszweck: Rechnung ${rgnr} Gutschein TC Oberthal`]) assert.ok(mails[0].text.includes(t), t);
  assert.ok(!mails[0].text.includes(code), 'vor der Zahlung kein Code');

  // Zahlung zugeordnet und gleich wieder storniert: keine Mail; nach der zweiten Zahlung genau eine, frühestens nach der Wartezeit
  await zahlung(rgnr, 40, '8011');
  assert.equal(await gueltigSenden(sql as never), 0, 'Wartezeit');
  const [{ internenr }] = await sql`select internenr from tco.fibuchungen where rgnr_txt = ${rgnr} limit 1`;
  assert.equal((await admin('POST', '/api/m/tco/fi/storno', { internenr, grund: 'falsch' })).status, 200);
  assert.equal(await faellig(), 0);
  await zahlung(rgnr, 40, '8011');
  assert.equal(await faellig(), 1);
  assert.equal(await faellig(), 0);
  assert.equal(mails.length, 2);
  assert.deepEqual([mails[1].betreff, dateien(1)], [`Gutschein ${nummer} ist bezahlt und gültig`, [`Gutschein ${nummer}.pdf`]]);
  assert.ok(mails[1].text.includes(`Einlösecode: ${code}`));
  assert.ok((await sql`select versendet_am from tco.gs_gutscheine where id = ${id}`)[0].versendet_am, 'als versendet vermerkt');

  r = await gustav('POST', `${G}/meine/bestellen`, { art: 'STUNDEN', fuer_mich: true });
  await warten(3);
  await zahlung(r.body.ueberweisung.rgnr, 120, '8012');
  assert.equal(await faellig(), 1);
  assert.deepEqual([dateien(3), /Einlösecode/.test(mails[3].text), /gutgeschrieben/.test(mails[3].text)], [[], false, true]);

  // ausgeschaltet: Vorgemerktes fällt weg, neue Bestellungen ohne Mail
  r = await gustav('POST', `${G}/meine/bestellen`, { art: 'WERT', wert: 30 });
  await warten(5);
  await zahlung(r.body.ueberweisung.rgnr, 30, '8011');
  assert.equal((await admin('PUT', '/api/m/tco/zahlung/einstellungen', { ...c, gutschein_mail: false })).status, 200);
  assert.equal(await faellig(), 0);
  assert.equal(mails.length, 5);

  // von Hand je Gutschein: auch bei ausgeschalteten E-Mails, nur mit Recht, nur solange nicht bezahlt
  r = await gustav('POST', `${G}/meine/bestellen`, { art: 'WERT', wert: 25 });
  const hand = r.body.gekauft[0].id;
  assert.deepEqual((await admin('GET', `${G}/${hand}`)).body.bestellmail, { an: 'gustav@example.org', am: null });
  assert.equal((await gustav('POST', `${G}/${hand}/bestellmail`, {})).status, 403);
  assert.match((await admin('POST', `${G}/${hand}/bestellmail`, {})).body.text, /an gustav@example.org gesendet/);
  assert.equal(mails.length, 6);
  assert.match(mails[5].text, /Dann findest du ihn im Portal/, 'ohne automatische Mails keine zweite E-Mail versprechen');
  assert.ok((await admin('GET', `${G}/${hand}`)).body.bestellmail.am);
  assert.match((await admin('POST', `${G}/${id}/bestellmail`, {})).body.message, /keine Zahlung offen/);
  await sql`update core.users set email = null where username = 'gs-gustav'`;
  assert.match((await admin('POST', `${G}/${hand}/bestellmail`, {})).body.message, /keine E-Mail-Adresse/);
  if (process.env.MAIL_DUMP) (await import('node:fs')).writeFileSync(process.env.MAIL_DUMP, JSON.stringify(mails));
});

test('Weg abschalten: keine Bestellung per Überweisung mehr', async () => {
  const c = (await admin('GET', '/api/m/tco/zahlung/einstellungen')).body.cfg;
  assert.equal((await admin('PUT', '/api/m/tco/zahlung/einstellungen', { ...c, gutschein_ueberweisung: false })).status, 200);
  assert.equal((await gustav('GET', '/api/m/tco/zahlung/angebot')).body.gutschein_ueberweisung, false);
  assert.match((await gustav('POST', `${G}/meine/bestellen`, { art: 'WERT', wert: 20 })).body.message, /nicht per Überweisung/);
});
