/**
 * Integrationstest „Datenauskunft“ (Art. 15 DSGVO) und Löschfristen: Vollständigkeit des Registers gegen das Schema,
 * Auskunft eines Testmitglieds aus mehreren Quellen ohne Daten anderer Personen, Maskierung der Bankdaten nach
 * Feldberechtigung, JSON/PDF, Selbstauskunft (nur die eigene Person), Protokoll, Löschfristen mit Hinderungsgründen
 * und CSV, Einstellungen, Rechte aus der Migration.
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
const { AUSNAHMEN, QUELLEN, registrierteBezuege } = await import('../../modules/tco/server/datenauskunft/register.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, typ: ct, kopf: res.headers };
  };
}
type Client = ReturnType<typeof client>;
const admin = client();
let anna: Client, ben: Client, ohneBank: Client, ohneMitglied: Client;
const D = '/api/m/tco/datenauskunft';
const ANNA = '0000000931', BEN = '0000000932', CARO = '0000000933', ALT = '0000000934', OFFEN = '0000000935', NEU = '0000000936', KUEND = '0000000937';
const IBAN_ANNA = 'DE89370400440532013000', IBAN_BEN = 'DE02120300000000202051';
const JAHR = new Date().getFullYear();

interface Abschnitt { id: string; titel: string; anzahl: number; gekuerzt: boolean; felder: { spalte: string }[]; zeilen: Record<string, string | number | boolean | null>[] }
interface Auskunft {
  art: string; bankdaten_klar: boolean; person: { adrnr: string; name: string }; verantwortlicher: { name: string; anschrift: string }; texte: { zwecke: string; hinweis: string };
  summe: { quellen: number; mit_daten: number; zeilen: number }; abschnitte: Abschnitt[]; nicht_enthalten: string[]; auf_anfrage: string[];
}
const abschnitt = (a: Auskunft, id: string) => {
  const s = a.abschnitte.find((x) => x.id === id);
  assert.ok(s, `Abschnitt ${id} fehlt`);
  return s;
};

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
  // Verantwortlicher der Auskunft = Vereinsstammdaten (tco.verein), nicht der Organisationsname der Einrichtung
  await sql`update tco.verein set name = 'TC Auskunft e. V.', strasse = 'Am Platz 1', plz_ort = '66649 Oberthal' where id = 1`;

  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, austritt, geburtsdatum, geschlecht, email, telefon, strasse, plz, ort, iban1, bic1, abwkontoinh, adrnrkih) values
    (${ANNA}, 'Anna', 'Auskunft', '2010-01-01', null, '1980-05-01', 'W', 'Anna@DA.example', '06851 931', 'Am Platz 1', '66649', 'Oberthal', ${IBAN_ANNA}, 'COBADEFFXXX', 'Maria Auskunft', ''),
    (${BEN}, 'Ben', 'Fremdmann', '2011-01-01', null, '1975-02-02', 'M', 'ben@da.example', '06851 932', 'Fremdweg 9', '66649', 'Oberthal', ${IBAN_BEN}, 'BYLADEM1001', '', ''),
    (${CARO}, 'Caro', 'Auskunft', '2020-01-01', null, '2012-03-03', 'W', 'caro@da.example', '', 'Am Platz 1', '66649', 'Oberthal', '', '', '', ${ANNA}),
    (${ALT}, 'Albert', 'Altfall', '2000-01-01', '2014-06-30', '1950-01-01', 'M', '', '', '', '', '', '', '', '', ''),
    (${OFFEN}, 'Olga', 'Offen', '2000-01-01', '2013-03-31', '1955-01-01', 'W', '', '', '', '', '', '', '', '', ''),
    (${NEU}, 'Nora', 'Neulich', '2015-01-01', ${`${JAHR - 1}-06-30`}, '1990-01-01', 'W', '', '', '', '', '', '', '', '', ''),
    (${KUEND}, 'Kai', 'Kuendigt', '2015-01-01', ${`${JAHR + 1}-12-31`}, '1991-01-01', 'M', '', '', '', '', '', '', '', '', '')`;
  await sql`insert into tco.mitgliedera (adrnr, lk, id_nr) values (${ANNA}, 14.2, '18012345'), (${BEN}, 9.9, '17599999')`;
  await sql`insert into tco.mitglieder_lk (adrnr, jahr, lk) values (${ANNA}, 2025, 14.8), (${ANNA}, 2026, 14.2), (${BEN}, 2026, 9.9)`;
  await sql`insert into tco.vertraege (adrnr, vertragnr, art, artname, vertragbegin, vertragende, betrag, zahler_adrnr) values
    (${ANNA}, '0001', '01', 'Erwachsene aktiv', '2010-01-01', null, 120, ${ANNA}),
    (${CARO}, '0001', '03', 'Jugendliche', '2020-01-01', null, 60, ${ANNA}),
    (${BEN}, '0001', '01', 'BEN-VERTRAG', '2011-01-01', null, 999, ${BEN}),
    (${OFFEN}, '0001', '01', 'Erwachsene aktiv', '2000-01-01', null, 120, ${OFFEN}),
    (${ALT}, '0001', '01', 'Erwachsene aktiv', '2000-01-01', '2014-06-30', 120, ${ALT})`;
  await sql`insert into tco.sepa (adrnr, mandatsnr, lastschriftart, typ, status, angelegtam) values (${ANNA}, 'M-ANNA-1', 'CORE', 'RCUR', 'A', '2010-01-05'), (${BEN}, 'BEN-MANDAT', 'CORE', 'RCUR', 'A', '2011-01-05')`;
  await sql`insert into tco.mgnotiz (adrnr, notiz_id, erstellt_von, notiz) values (${ANNA}, 'n1', 'Kassenwart', 'ANNA-NOTIZ: bittet um Rechnung per Post'), (${BEN}, 'n2', 'Kassenwart', 'BEN-NOTIZ')`;
  await sql`insert into tco.kommpref (adrnr, kanal) values (${ANNA}, 'E')`;
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status, angelegt_am, adrnr) values
    ('2026_931', 2026, 931, 'ANNA AUSKUNFT', 48.5, '4', '2026-02-01', ${ANNA}),
    ('2026_932', 2026, 932, 'BEN-RECHNUNG', 77.7, '3', '2026-02-01', ${BEN}),
    ('2012_935', 2012, 935, 'OLGA OFFEN', 40, '3', '2012-11-01', ${OFFEN})`;
  await sql`insert into tco.schluessel (adrnr, counter, ausgabe) values (${ANNA}, '1', '2024-10-01')`;
  await sql`insert into tco.tn_trainingszeit (adrnr, jahr, saison, wochentag, von, bis, bemerkung) values
    (${CARO}, 2026, 'SOMMER', 2, '16:00', '17:00', 'CARO-TRAINING'), (${ANNA}, 2026, 'WINTER', 3, '18:00', '19:00', 'ANNA-TRAINING')`;
  const [g] = await sql`insert into tco.kal_gruppen (name) values ('DA Damen 40') returning id`;
  await sql`insert into tco.kal_gruppe_mitglieder (gruppe_id, adrnr, rolle) values (${g.id}, ${ANNA}, 'Mannschaftsführerin'), (${g.id}, ${BEN}, 'BEN-ROLLE')`;
  await sql`insert into tco.familienverknuepfungen (adrnr_a, adrnr_b, erstellt_von) values (${ANNA}, ${CARO}, 'Test')`;
  await sql`insert into core.mail_protokoll (anwendung, objekt, an, betreff, status, benutzer) values
    ('Rundschreiben', 'x', 'anna@da.example', 'ANNA-MAIL Einladung', 'gesendet', 'admin'), ('Rundschreiben', 'x', 'ben@da.example', 'BEN-MAIL', 'gesendet', 'admin')`;

  for (const [u, a] of [['da-anna', ANNA], ['da-ben', BEN]]) {
    assert.equal((await admin('POST', '/api/admin/users', { username: u, displayName: u, password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
    await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${a} from core.users where username = ${u}`;
  }
  await sql`insert into tco.sp_gesuche (benutzer_id, adrnr, name, mitglied, spielform, gueltig_bis, ort, nachricht)
            select id, ${ANNA}, 'Anna A.', true, 'EINZEL', '2026-12-31', 'HALLE', 'ANNA-GESUCH' from core.users where username = 'da-anna'`;
  await sql`insert into tco.sp_gesuche (benutzer_id, adrnr, name, mitglied, spielform, gueltig_bis, ort, nachricht)
            select id, ${BEN}, 'Ben F.', true, 'EINZEL', '2026-12-31', 'HALLE', 'BEN-GESUCH' from core.users where username = 'da-ben'`;
  // Verwaltung ohne Bankdaten-Recht; Benutzer mit Selbstauskunft, aber ohne zugeordnetes Mitglied
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'DA_OHNE_BANK', name: 'Datenauskunft ohne Bankdaten', permissions: ['tco.datenauskunft:display'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'da-ohne-bank', displayName: 'Ohne Bank', password: 'start-passwort', roles: ['DA_OHNE_BANK'] })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'da-ohne-mitglied', displayName: 'Ohne Mitglied', password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
  anna = await anmelden('da-anna'); ben = await anmelden('da-ben'); ohneBank = await anmelden('da-ohne-bank'); ohneMitglied = await anmelden('da-ohne-mitglied');
});

after(async () => {
  await app?.close();
  await sql.end();
});

test('Register vollständig: jede tco-Spalte mit „adrnr“ ist Quelle oder ausdrücklich ausgenommen; jede Bezugsspalte gibt es', async () => {
  const spalten = await sql`
    select c.table_schema || '.' || c.table_name || '.' || c.column_name as spalte
      from information_schema.columns c join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
     where c.table_schema = 'tco' and t.table_type = 'BASE TABLE' and c.column_name like '%adrnr%' order by 1`;
  const bezuege = registrierteBezuege();
  const fehlt = spalten.map((s) => s.spalte as string).filter((s) => !bezuege.has(s) && !(s in AUSNAHMEN));
  assert.deepEqual(fehlt, [], 'Spalten mit Adressnummer ohne Quelle im Register (modules/tco/server/datenauskunft/register.ts) – ergänzen oder in AUSNAHMEN begründen');
  // die Mindestforderung ausdrücklich: jede Tabelle mit einer Spalte „adrnr“
  assert.ok(spalten.filter((s) => (s.spalte as string).endsWith('.adrnr')).length > 30, 'Schema nicht erkannt');
  // Ausnahmen und Bezüge zeigen auf vorhandene Spalten (keine Leichen nach Umbenennungen)
  const alle = new Set((await sql`select table_schema || '.' || table_name || '.' || column_name as spalte from information_schema.columns where table_schema in ('tco', 'core')`).map((s) => s.spalte as string));
  for (const k of Object.keys(AUSNAHMEN)) assert.ok(alle.has(k), `Ausnahme ${k}: Spalte gibt es nicht`);
  for (const q of QUELLEN) assert.ok(alle.has(`${q.tabelle}.${q.bezug}`), `Quelle ${q.id}: ${q.tabelle}.${q.bezug} gibt es nicht`);
});

test('Rechte aus der Migration: Mitglied darf die Selbstauskunft, nicht die Verwaltung', async () => {
  const rechte = (await sql`select permission from core.role_permissions where role_id = 'MITGLIED'`).map((r) => r.permission as string);
  assert.ok(rechte.includes('tco.selbstauskunft:display'));
  assert.ok(!rechte.includes('tco.datenauskunft:display') && !rechte.includes('tco.datenauskunft:admin') && !rechte.includes('tco.bankdaten:display'));
  for (const pfad of ['', `/auskunft/${BEN}`, `/auskunft/${ANNA}`, `/auskunft/${ANNA}/datei.json`, `/auskunft/${ANNA}/datei.pdf`, '/fristen', '/fristen.csv', '/protokoll', '/einstellungen/daten']) {
    assert.equal((await anna('GET', `${D}${pfad}`)).status, 403, `Mitglied: ${pfad}`);
  }
  assert.equal((await ohneBank('GET', `${D}/einstellungen/daten`)).status, 403);
  assert.equal((await ohneBank('GET', `${D}/meine`)).status, 403);
  assert.equal((await client()('GET', `${D}/meine`)).status, 401);
});

test('Auskunft der Verwaltung: Daten aus mehreren Quellen, keine Daten anderer Personen, Bankdaten im Klartext nur mit Recht', async () => {
  let r = await admin('GET', D);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.darf, { admin: true, bankdaten: true });
  assert.ok(r.body.mitglieder.some((m: { adrnr: string; name: string }) => m.adrnr === ANNA && m.name === 'Auskunft, Anna'));
  assert.ok(r.body.mitglieder.some((m: { adrnr: string; info: string }) => m.adrnr === ALT && /Austritt 30\.06\.2014/.test(m.info)), 'auch ausgetretene Mitglieder');

  r = await admin('GET', `${D}/auskunft/${ANNA}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a = r.body as Auskunft;
  assert.deepEqual([a.art, a.person.adrnr, a.person.name, a.bankdaten_klar, a.verantwortlicher.name], ['VERWALTUNG', ANNA, 'Anna Auskunft', true, 'TC Auskunft e. V.']);
  assert.equal(a.verantwortlicher.anschrift, 'Am Platz 1, 66649 Oberthal');
  assert.equal(a.abschnitte.length, QUELLEN.length, 'jede Quelle des Registers wurde gelesen');
  // mehrere Quellen
  assert.equal(abschnitt(a, 'mitglied').zeilen[0].nachname, 'Auskunft');
  assert.equal(abschnitt(a, 'mitglied').zeilen[0].geburtsdatum, '1980-05-01');
  assert.equal(abschnitt(a, 'mitglied_zusatz').zeilen[0].id_nr, '18012345');
  assert.deepEqual(abschnitt(a, 'lk').zeilen.map((z) => [z.jahr, z.lk]), [[2025, 14.8], [2026, 14.2]]);
  assert.deepEqual([abschnitt(a, 'bank').zeilen[0].iban1, abschnitt(a, 'bank').zeilen[0].bic1, abschnitt(a, 'bank').zeilen[0].abwkontoinh], [IBAN_ANNA, 'COBADEFFXXX', 'Maria Auskunft']);
  assert.equal(abschnitt(a, 'sepa').zeilen[0].mandatsnr, 'M-ANNA-1');
  assert.deepEqual(abschnitt(a, 'vertraege').zeilen.map((z) => [z.artname, z.betrag]), [['Erwachsene aktiv', 120]]);
  assert.deepEqual(abschnitt(a, 'vertraege_zahler').zeilen.map((z) => [z.adrnr, z.artname]), [[CARO, 'Jugendliche']], 'Verträge, die Anna für andere zahlt');
  assert.deepEqual(abschnitt(a, 'kontoinhaber_fuer').zeilen, [{ adrnr: CARO, vorname: 'Caro', nachname: 'Auskunft' }]);
  assert.deepEqual(abschnitt(a, 'familie').zeilen.map((z) => z.verknuepft_mit), [CARO]);
  assert.deepEqual(abschnitt(a, 'hallenrechnungen').zeilen.map((z) => [z.rgnr_txt, z.betrag, z.status]), [['2026_931', 48.5, '4']]);
  assert.equal(abschnitt(a, 'schluessel').zeilen[0].ausgabe, '2024-10-01');
  assert.deepEqual(abschnitt(a, 'trainingszeiten').zeilen.map((z) => z.bemerkung), ['ANNA-TRAINING']);
  assert.deepEqual(abschnitt(a, 'gruppen').zeilen.map((z) => [z.gruppe, z.rolle]), [['DA Damen 40', 'Mannschaftsführerin']]);
  assert.match(String(abschnitt(a, 'notizen').zeilen[0].notiz), /ANNA-NOTIZ/);
  assert.equal(abschnitt(a, 'kommpref').zeilen[0].kanal, 'E');
  assert.deepEqual(abschnitt(a, 'mailprotokoll').zeilen.map((z) => z.betreff), ['ANNA-MAIL Einladung'], 'Zuordnung über die E-Mail-Adresse ohne Groß-/Kleinschreibung');
  // Quellen über den Portal-Benutzer des Mitglieds
  assert.deepEqual(abschnitt(a, 'benutzer_zuordnung').zeilen.map((z) => z.benutzername), ['da-anna']);
  assert.deepEqual(abschnitt(a, 'benutzer').zeilen.map((z) => z.username), ['da-anna']);
  assert.deepEqual(abschnitt(a, 'rollen').zeilen.map((z) => z.role_id), ['MITGLIED']);
  assert.ok(abschnitt(a, 'sitzungen').anzahl >= 1);
  assert.deepEqual(abschnitt(a, 'spielpartner_gesuche').zeilen.map((z) => z.nachricht), ['ANNA-GESUCH']);
  assert.ok(a.summe.mit_daten >= 18 && a.summe.zeilen >= 20, JSON.stringify(a.summe));
  assert.equal(abschnitt(a, 'turniere').anzahl, 0);
  // keine Daten anderer Personen und keine Geheimnisse
  const text = JSON.stringify(a);
  for (const fremd of ['Fremdmann', 'BEN-', 'ben@da.example', IBAN_BEN, 'Fremdweg', '17599999', 'CARO-TRAINING', 'caro@da.example', '2012-03-03', 'da-ben', 'Olga', 'Altfall']) {
    assert.ok(!text.includes(fremd), `fremde Angabe „${fremd}“ in der Auskunft`);
  }
  assert.ok(!/argon2|\$2[aby]\$|password|token_hash/i.test(text), 'kein Kennwort-Prüfwert, kein Sitzungsschlüssel');
  assert.ok(a.nicht_enthalten.some((n) => /Paperless/.test(n)));
  assert.match(a.texte.hinweis, /rechtliche Vollständigkeit/);

  // ohne Bankdaten-Recht: maskiert – auch in JSON und im Dateinamen steht nichts im Klartext
  r = await ohneBank('GET', `${D}/auskunft/${ANNA}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const m = r.body as Auskunft;
  assert.equal(m.bankdaten_klar, false);
  assert.deepEqual([abschnitt(m, 'bank').zeilen[0].iban1, abschnitt(m, 'bank').zeilen[0].bic1, abschnitt(m, 'bank').zeilen[0].abwkontoinh], ['DE••••••••••••••••3000', 'COBA•••••••', 'M•••• A•••••••']);
  assert.ok(!JSON.stringify(m).includes('0532013'));
  assert.equal((await ohneBank('GET', D)).body.darf.bankdaten, false);
  r = await ohneBank('GET', `${D}/auskunft/${ANNA}/datei.json`);
  assert.equal(r.status, 200);
  assert.ok(!JSON.stringify(r.body).includes('0532013'));

  assert.equal((await admin('GET', `${D}/auskunft/0000009999`)).status, 404);
  assert.equal((await admin('GET', `${D}/auskunft/${encodeURIComponent(`${ANNA},${BEN}`)}`)).status, 400, 'keine Liste von Adressnummern');
});

test('Download als JSON und PDF', async () => {
  let r = await admin('GET', `${D}/auskunft/${ANNA}/datei.json`);
  assert.equal(r.status, 200);
  assert.match(r.typ, /application\/json/);
  assert.match(String(r.kopf['content-disposition']), /attachment; filename="Datenauskunft_Anna_Auskunft_0000000931_\d{4}-\d{2}-\d{2}\.json"/);
  assert.equal(r.body.person.adrnr, ANNA);
  assert.equal(r.body.abschnitte.find((s: Abschnitt) => s.id === 'bank').zeilen[0].iban1, IBAN_ANNA);
  r = await admin('GET', `${D}/auskunft/${ANNA}/datei.pdf`);
  assert.equal(r.status, 200, String(r.body).slice(0, 300));
  assert.match(r.typ, /application\/pdf/);
  assert.ok(String(r.body).startsWith('%PDF-'), 'PDF erzeugt');
  assert.ok(String(r.body).length > 3000);
  // auch ein Mitglied ganz ohne weitere Daten ergibt eine Auskunft
  r = await admin('GET', `${D}/auskunft/${ALT}/datei.pdf`);
  assert.equal(r.status, 200, String(r.body).slice(0, 300));
  assert.ok(String(r.body).startsWith('%PDF-'));
});

test('Selbstauskunft: nur die eigene Person, Bankdaten maskiert, interne Quellen nur über die Verwaltung', async () => {
  let r = await anna('GET', `${D}/meine`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a = r.body as Auskunft;
  assert.deepEqual([a.art, a.person.adrnr, a.bankdaten_klar], ['SELBST', ANNA, false]);
  assert.equal(abschnitt(a, 'bank').zeilen[0].iban1, 'DE••••••••••••••••3000');
  assert.equal(abschnitt(a, 'mitglied').zeilen[0].email, 'Anna@DA.example');
  for (const id of ['notizen', 'mailprotokoll', 'dokumenteneingang']) assert.ok(!a.abschnitte.some((s) => s.id === id), `${id} nicht in der Selbstauskunft`);
  assert.deepEqual(a.auf_anfrage, QUELLEN.filter((q) => q.nurVerwaltung).map((q) => q.titel));
  const text = JSON.stringify(a);
  for (const fremd of ['Fremdmann', 'BEN-', 'ben@da.example', IBAN_BEN, 'ANNA-NOTIZ', 'ANNA-MAIL', '0532013']) assert.ok(!text.includes(fremd), `„${fremd}“ in der Selbstauskunft`);
  // die Adressnummer lässt sich nicht vorgeben
  r = await anna('GET', `${D}/meine?adrnr=${BEN}`);
  assert.equal(r.body.person.adrnr, ANNA);
  r = await ben('GET', `${D}/meine/datei.json`);
  assert.equal(r.status, 200);
  assert.equal(r.body.person.adrnr, BEN);
  assert.ok(!JSON.stringify(r.body).includes('ANNA-') && !JSON.stringify(r.body).includes('Anna'));
  r = await anna('GET', `${D}/meine/datei.pdf`);
  assert.equal(r.status, 200, String(r.body).slice(0, 300));
  assert.ok(String(r.body).startsWith('%PDF-'));
  // Benutzer ohne zugeordnetes Mitglied
  r = await ohneMitglied('GET', `${D}/meine`);
  assert.equal(r.status, 403);
  assert.match(r.body.message, /keinem Mitglied zugeordnet/);
});

test('Protokoll: jede erzeugte Auskunft mit Benutzer, Person, Art und Format – mit Änderungsbeleg', async () => {
  const r = await admin('GET', `${D}/protokoll`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = r.body as { benutzer: string; adrnr: string; name: string; art: string; format: string; bankdaten_klar: boolean; zeilen: number; zeit: string }[];
  const hat = (benutzer: string, adrnr: string, art: string, format: string, klar: boolean) =>
    assert.ok(p.some((z) => z.benutzer === benutzer && z.adrnr === adrnr && z.art === art && z.format === format && z.bankdaten_klar === klar), `${benutzer} ${adrnr} ${art} ${format}`);
  hat('Admin', ANNA, 'VERWALTUNG', 'ANSICHT', true);
  hat('Admin', ANNA, 'VERWALTUNG', 'JSON', true);
  hat('Admin', ANNA, 'VERWALTUNG', 'PDF', true);
  hat('Admin', ALT, 'VERWALTUNG', 'PDF', true);
  hat('Ohne Bank', ANNA, 'VERWALTUNG', 'ANSICHT', false);
  hat('Ohne Bank', ANNA, 'VERWALTUNG', 'JSON', false);
  hat('da-anna', ANNA, 'SELBST', 'ANSICHT', false);
  hat('da-anna', ANNA, 'SELBST', 'PDF', false);
  hat('da-ben', BEN, 'SELBST', 'JSON', false);
  assert.ok(p.every((z) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(z.zeit) && z.name.length > 0));
  // abgelehnte Aufrufe (403/404) stehen nicht im Protokoll
  assert.ok(!p.some((z) => z.benutzer === 'Ohne Mitglied' || z.adrnr === '0000009999'));
  assert.equal(p.filter((z) => z.benutzer === 'da-anna' && z.art === 'VERWALTUNG').length, 0);
  const n = p.length;
  assert.deepEqual((await admin('GET', `${D}/protokoll?adrnr=${BEN}`)).body.map((z: { adrnr: string }) => z.adrnr), [BEN]);
  const [b] = await sql`select count(*)::int as n from core.change_header where object_type = 'DATENAUSKUNFT' and action in ('DATENAUSKUNFT', 'DATENAUSKUNFT_SELBST')`;
  assert.equal(b.n, n, 'ein Änderungsbeleg je Protokollzeile');
});

test('Löschfristen: Auswertung – Frist, Hinderungsgründe, CSV; gelöscht wird nichts', async () => {
  const vorher = (await sql`select count(*)::int as n from tco.mitglieder`)[0].n;
  let r = await admin('GET', `${D}/fristen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.frist_jahre, 10);
  const z = r.body.zeilen as { adrnr: string; name: string; austritt: string; aufbewahren_bis: string; abgelaufen_ab: string; abgelaufen: boolean; status: string; hindernisse: string[] }[];
  assert.deepEqual(z.map((x) => x.adrnr), [ALT, OFFEN, NEU], 'abgelaufen, mit Hinderungsgrund, laufend – ohne aktive Mitglieder und ohne Kündigung in der Zukunft');
  assert.deepEqual([z[0].name, z[0].austritt, z[0].aufbewahren_bis, z[0].abgelaufen_ab, z[0].abgelaufen, z[0].status, z[0].hindernisse.length],
    ['Altfall, Albert', '2014-06-30', '2024-12-31', '2025-01-01', true, 'ABGELAUFEN', 0]);
  assert.deepEqual([z[1].abgelaufen_ab, z[1].abgelaufen, z[1].status], ['2024-01-01', true, 'HINDERNIS']);
  assert.deepEqual(z[1].hindernisse, ['1 offener Posten (40,00 €)', '1 laufender Vertrag']);
  assert.deepEqual([z[2].aufbewahren_bis, z[2].abgelaufen, z[2].status], [`${JAHR + 9}-12-31`, false, 'LAEUFT']);
  assert.deepEqual(r.body.anzahl, { gesamt: 3, abgelaufen: 1, hindernis: 1, laeuft: 1 });

  r = await admin('GET', `${D}/fristen.csv`);
  assert.equal(r.status, 200);
  assert.match(r.typ, /text\/csv/);
  assert.match(String(r.kopf['content-disposition']), /attachment; filename="loeschfristen_\d{4}-\d{2}-\d{2}\.csv"/);
  const csv = String(r.body).split('\r\n');
  assert.match(csv[0], /Adressnummer;Mitgliedsnummer;Name;Austritt;Aufbewahren bis;Frist abgelaufen ab;Frist abgelaufen;Status;Hinderungsgründe$/);
  assert.equal(csv[1], `${ALT};;Altfall, Albert;30.06.2014;31.12.2024;01.01.2025;Ja;Frist abgelaufen;`);
  assert.equal(csv[2], `${OFFEN};;Offen, Olga;31.03.2013;31.12.2023;01.01.2024;Ja;Frist abgelaufen – Hinderungsgrund;1 offener Posten (40,00 €), 1 laufender Vertrag`);
  assert.equal(csv.length, 5);

  // gelöscht wird nur über /bereinigen, nie über die Auswertung
  for (const pfad of [`/auskunft/${ALT}`, '/fristen', `/fristen/${ALT}`]) {
    for (const methode of ['DELETE', 'POST']) assert.equal((await admin(methode, `${D}${pfad}`)).status, 404, `${methode} ${pfad}`);
  }
  assert.equal((await sql`select count(*)::int as n from tco.mitglieder`)[0].n, vorher);
  assert.equal((await sql`select nachname from tco.mitglieder where adrnr = ${ALT}`)[0].nachname, 'Altfall');
});

test('Einstellungen: Frist und Texte des Deckblatts', async () => {
  let r = await admin('GET', `${D}/einstellungen/daten`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.frist_jahre, r.body.zwecke], [10, '']);
  assert.match(r.body.standard.zwecke, /Mitgliederverwaltung/);
  assert.equal((await admin('PUT', `${D}/einstellungen/daten`, { frist_jahre: 31, zwecke: '' })).status, 400);
  assert.equal((await admin('PUT', `${D}/einstellungen/daten`, { frist_jahre: -1 })).status, 400);
  r = await admin('PUT', `${D}/einstellungen/daten`, { frist_jahre: 30, zwecke: ' Eigener Zwecktext des Vereins ', empfaenger: '', speicherdauer: '', hinweis: '' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', `${D}/fristen`);
  assert.equal(r.body.frist_jahre, 30);
  assert.deepEqual(r.body.zeilen.map((x: { status: string }) => x.status), ['LAEUFT', 'LAEUFT', 'LAEUFT'], 'mit 30 Jahren läuft jede Frist noch');
  assert.equal(r.body.zeilen.find((x: { adrnr: string }) => x.adrnr === ALT).abgelaufen_ab, '2045-01-01');
  r = await admin('GET', `${D}/auskunft/${ANNA}`);
  assert.equal(r.body.texte.zwecke, 'Eigener Zwecktext des Vereins');
  assert.match(r.body.texte.empfaenger, /Vorstands/, 'leer = Vorgabetext');
  assert.equal((await sql`select count(*)::int as n from core.change_header where object_type = 'DA_CFG'`)[0].n, 1, 'Änderungsbeleg der Einstellungen');
  assert.equal((await admin('PUT', `${D}/einstellungen/daten`, { frist_jahre: 10 })).status, 200);
});

test('Nach dem Austritt: Kontaktdaten entfernen, Datensatz sperren, später anonymisieren – auch in den Änderungsbelegen', async () => {
  const JANA = '0000000938', PAUL = '0000000939';
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, mitglnrn, eintritt, austritt, geburtsdatum, strasse, plz, ort, telefon, email, iban1, adrnrkih) values
    (${JANA}, 'Jana', 'Gegangenski', '4711', '2001-01-01', '2012-12-31', '1970-01-01', 'Geheimweg 7', '66649', 'Oberthal', '06854 1', 'jana@da.example', ${IBAN_ANNA}, null),
    (${PAUL}, 'Paul', 'Zahlt', '4712', '2001-01-01', '2012-12-31', null, 'Zahlweg 1', null, null, null, null, null, null)`;
  await sql`update tco.mitglieder set strasse = 'Geheimweg 8' where adrnr = ${JANA}`;
  await sql`insert into tco.mitgliedera (adrnr, lk) values (${JANA}, 12)`;
  await sql`insert into tco.sepa (adrnr, mandatsnr) values (${JANA}, 'M-JANA')`;
  await sql`insert into tco.mgnotiz (adrnr, notiz_id, erstellt_von, notiz) values (${JANA}, 'n9', 'Kassenwart', 'JANA-NOTIZ')`;
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status, angelegt_am, adrnr) values ('2012_938', 2012, 938, 'Jana Gegangenski', 10, '4', '2012-02-01', ${JANA})`;
  const [u] = await sql`insert into core.users (username, display_name, email, password_hash) values ('jana@da.example', 'Jana Gegangenski', 'jana@da.example', 'x') returning id`;
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) values (${u.id}, ${JANA})`;
  await sql`update tco.mitglieder set adrnrkih = ${PAUL} where adrnr = ${BEN}`;
  const zeile = async (a: string) => (await admin('GET', `${D}/fristen`)).body.zeilen.find((z: { adrnr: string }) => z.adrnr === a);
  const los = (c: Client, schritt: number, ...adrnrs: string[]) => c('POST', `${D}/bereinigen`, { schritt, adrnrs });

  assert.equal((await zeile(JANA)).schritt1, 'BEREIT');
  assert.deepEqual([(await zeile(JANA)).schritt2, (await zeile(JANA)).gruende2], ['HINDERNIS', ['Kontaktdaten noch nicht entfernt']]);
  assert.match((await zeile(PAUL)).gruende1.join(), /1 aktives Mitglied, für das die Person zahlt/);
  assert.equal((await los(ohneBank, 1, JANA)).status, 403, 'eigenes Recht nötig');
  // eines gesperrt = nichts geändert
  assert.equal((await los(admin, 1, JANA, PAUL)).status, 400);
  assert.equal((await los(admin, 1, ANNA)).status, 400, 'aktive Mitglieder nie');
  assert.equal((await sql`select strasse from tco.mitglieder where adrnr = ${JANA}`)[0].strasse, 'Geheimweg 8');

  let r = await los(admin, 1, JANA);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [m] = await sql`select * from tco.mitglieder where adrnr = ${JANA}`;
  assert.deepEqual([m.vorname, m.nachname, m.mitglnrn, m.strasse, m.ort, m.telefon, m.email, m.iban1, m.geburtsdatum], ['Jana', 'Gegangenski', '4711', null, null, null, null, null, null]);
  assert.equal((await sql`select 1 from tco.sepa where adrnr = ${JANA}`).length + (await sql`select 1 from tco.mgnotiz where adrnr = ${JANA}`).length, 0);
  const [x] = await sql`select active, email, username from core.users where id = ${u.id}`;
  assert.deepEqual([x.active, x.email, /^ehemalig-/.test(x.username)], [false, null, true]);
  const belege = async (muster: string) => (await sql`select h.table_name, i.field from core.change_item i join core.change_header h on h.id = i.header_id where i.old_value ilike ${muster} or i.new_value ilike ${muster}`).map((b) => `${b.table_name}.${b.field}`);
  assert.deepEqual([await belege('%Geheimweg%'), await belege('%jana@da%'), await belege('%M-JANA%'), await belege('%JANA-NOTIZ%')], [[], [], [], []]);
  assert.ok((await belege('%Gegangenski%')).length > 0, 'der Name bleibt bis zum Ablauf der Frist');
  await assert.rejects(sql`delete from core.change_item where id = (select max(id) from core.change_item)`, /Änderungsbelege/, 'der Schutz der Belege gilt danach wieder');

  // gesperrt: nur die Buchhaltung sieht den Datensatz noch
  await sql`insert into core.role_permissions (role_id, permission) values ('DA_OHNE_BANK', 'tco.mitglieder:display')`;
  const L = '/api/m/tco/mitglieder';
  assert.equal((await admin('GET', `${L}/m/${JANA}`)).status, 200);
  assert.equal((await admin('GET', `${L}/liste?status=AUSGETRETEN&suche=Gegangenski`)).body.zeilen.length, 1);
  assert.equal((await ohneBank('GET', `${L}/m/${JANA}`)).status, 403);
  assert.deepEqual((await ohneBank('GET', `${L}/liste?status=ALLE&suche=Gegangenski`)).body.zeilen, []);
  assert.equal((await los(admin, 1, JANA)).status, 400, 'kein zweites Mal');

  r = await los(admin, 2, JANA);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [n] = await sql`select vorname, nachname, mitglnrn from tco.mitglieder where adrnr = ${JANA}`;
  assert.deepEqual([n.vorname, n.nachname, n.mitglnrn], [null, 'Anonymisiert', null]);
  assert.equal((await sql`select kunde from tco.rgkopf where rgnr_txt = '2012_938'`)[0].kunde, 'Anonymisiert');
  assert.deepEqual(await belege('%Gegangenski%'), []);
  assert.equal((await zeile(JANA)).schritt2, 'ERLEDIGT');
});

test('Nach dem Austritt: Felder gibt es und dürfen leer sein, Wartezeit, Wiedereintritt hebt die Sperre auf', async () => {
  const { KONTAKT, LOESCHEN, NAMEN, plusMonate, STAMM_FELDER } = await import('../../modules/tco/server/datenauskunft/bereinigen.js');
  const spalten = new Map((await sql`select table_schema || '.' || table_name || '.' || column_name as s, is_nullable from information_schema.columns where table_schema = 'tco'`).map((s) => [s.s as string, s.is_nullable === 'YES']));
  for (const f of [...STAMM_FELDER.map((x) => `tco.mitglieder.${x}`), ...Object.entries(KONTAKT).flatMap(([t, l]) => l.map((x) => `${t}.${x}`))]) assert.equal(spalten.get(f), true, `${f} fehlt oder darf nicht leer sein`);
  for (const f of [...LOESCHEN.map((t) => `${t}.adrnr`), ...NAMEN.flatMap(([t, a, l]) => [a, ...l].map((x) => `${t}.${x}`))]) assert.ok(spalten.has(f), `${f} fehlt`);
  assert.equal(plusMonate('2025-12-31', 14), '2027-02-28');
  const NELE = '0000000940';
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, austritt) values (${NELE}, 'Nele', 'Neulich', '2015-01-01', current_date - 30)`;
  const z = (await admin('GET', `${D}/fristen`)).body.zeilen.find((x: { adrnr: string }) => x.adrnr === NELE);
  assert.equal(z.schritt1, 'WARTET');
  assert.equal((await admin('POST', `${D}/bereinigen`, { schritt: 1, adrnrs: [NELE] })).status, 400);
  await sql`insert into tco.da_bereinigt (adrnr, bereinigt_von) values (${NELE}, 'Test')`;
  await sql`update tco.mitglieder set austritt = null where adrnr = ${NELE}`;
  assert.equal((await sql`select 1 from tco.da_bereinigt where adrnr = ${NELE}`).length, 0);
});
