/**
 * Trainervergütung: optionale Gutschrift (§ 14 Abs. 2 Satz 2 UStG) und Jahreserklärung zur Übungsleiter-/Ehrenamtspauschale.
 * Prüft Gutschrift-Daten in der Trainerpflege, Gutschrift nur mit Vereinbarung, Erklärung durch den Trainer selbst bzw.
 * vom Kassenwart (Papier) und die Hinweise im Zahlungslauf. Namen sind erfunden.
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
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, ct };
  };
}
const admin = client();
const J = '/api/m/tco/jt';
const MZ = `${J}/meine`;
const A = '0000000901';  // Trainer A: Übungsleiterpauschale
const B = '0000000902';  // Trainer B: freiberuflich, Gutschrift
const JAHR = new Date().getFullYear();

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, strasse, plz, ort, iban1) values
            (${A}, 'Trainer', 'A', 'Hauptstraße 1', '66649', 'Musterdorf', 'DE89370400440532013000'),
            (${B}, 'Trainer', 'B', 'Nebenweg 2', '66111', 'Beispielstadt', 'DE75512108001245126199')`;
  await sql`insert into tco.mitgliedera (adrnr, trainer, verguetungsart, steuernummer) values (${A}, true, 'UL', null), (${B}, true, 'GUTSCHRIFT', '040/123/45678')`;
  await sql`insert into tco.trentgelt (adrnr, valid_to, betrag) values (${A}, '9999-12-31', 20), (${B}, '9999-12-31', 35.7)`;
  await sql`insert into tco.jrueckm (zalias, adrnr, datum, trainingsart, anzahl) values
    ('Trainer A', ${A}, ${`${JAHR}-01-12`}, 'Jugendtraining', 2), ('Trainer B', ${B}, ${`${JAHR}-01-12`}, 'Jugendtraining', 10)`;
  await sql`insert into tco.jt_doku (adrnr, monat, belegnr, doc_id, betrag, bezahlt_betrag, freigegeben_am) values
            (${A}, ${`${JAHR}01`}, 'JT-A', 21, 40, 0, now()), (${B}, ${`${JAHR}01`}, 'JT-B', 22, 357, 0, now())`;
  assert.equal((await admin('POST', '/api/admin/roles', { id: 'TRAINER', name: 'Trainer', permissions: ['tco.jtmeine:edit'] })).status, 200);
  const nu = await admin('POST', '/api/admin/users', { username: 'trainera', displayName: 'Trainer A', email: 'ta@example.org', password: 'start-passwort', roles: ['TRAINER'] });
  assert.equal(nu.status, 200, JSON.stringify(nu.body));
  const [u] = await sql`select id from core.users where username = 'trainera'`;
  const z = await admin('PUT', `${J}/trainer/benutzer`, { adrnr: A, benutzer_id: String(u.id) });
  assert.equal(z.status, 200, JSON.stringify(z.body));
});
after(async () => { await app?.close(); await sql.end(); });

test('Gutschrift nur mit Vereinbarung, Umsatzsteuer oder Kleinunternehmer', async () => {
  const { nachweisDaten, nachweisPdf } = await import('../../modules/tco/server/jt/nachweis.js');
  const { vereinLesen } = await import('../../modules/tco/server/verein.js');
  // ohne Vereinbarung: weiter Zeitnachweis, Hinweis im Zahlungslauf
  let n = await nachweisDaten(sql as never, B, `${JAHR}01`);
  assert.equal(n.kopf.gutschrift, null);
  let r = await admin('GET', '/api/m/tco/zahlungslauf/init');
  const offenB = () => (r.body.offen ?? r.body).find((o: { adrnr: string }) => o.adrnr === B);
  assert.match(offenB().hinweis, /keine Vereinbarung/);

  r = await admin('PUT', `${J}/trainer/gutschrift`, { adrnr: B, ust_id: 'DE123456789', ust_satz: 19, vereinbart_am: `${JAHR}-01-02` });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  n = await nachweisDaten(sql as never, B, `${JAHR}01`);
  assert.deepEqual(n.kopf.gutschrift, { ust_id: 'DE123456789', ust_satz: 19, vereinbart_am: `${JAHR}-01-02`, anschrift: ['Nebenweg 2', '66111 Beispielstadt'] });
  const pdf = await nachweisPdf(await vereinLesen(sql as never), n.kopf, n.zeilen);
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  r = await admin('GET', '/api/m/tco/zahlungslauf/init');
  assert.equal(offenB().hinweis, null);

  // Kleinunternehmer: Satz leer
  await admin('PUT', `${J}/trainer/gutschrift`, { adrnr: B, ust_id: null, ust_satz: null, vereinbart_am: `${JAHR}-01-02` });
  n = await nachweisDaten(sql as never, B, `${JAHR}01`);
  assert.equal(n.kopf.gutschrift?.ust_satz, 0);
  assert.ok((await nachweisPdf(await vereinLesen(sql as never), n.kopf, n.zeilen)).length > 1000);

  // Trainer A (Pauschale) bekommt nie eine Gutschrift
  assert.equal((await nachweisDaten(sql as never, A, `${JAHR}01`)).kopf.gutschrift, null);
  const e = await admin('GET', `${J}/entgelte`);
  const b = e.body.trainer.find((t: { adrnr: string }) => t.adrnr === B);
  assert.equal(b.gutschrift_vereinbart_am, `${JAHR}-01-02`);
});

test('Jahreserklärung: Trainer bestätigt selbst, Kassenwart erfasst Papier, Hinweis im Zahlungslauf', async () => {
  let r = await admin('GET', '/api/m/tco/zahlungslauf/init');
  const offenA = () => (r.body.offen ?? r.body).find((o: { adrnr: string }) => o.adrnr === A);
  assert.match(offenA().hinweis, new RegExp(`Jahreserklärung ${JAHR}`));

  const ta = client();
  assert.equal((await ta('POST', '/api/auth/login', { username: 'trainera', password: 'start-passwort' })).status, 200);
  assert.equal((await ta('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  r = await ta('GET', `${MZ}/monat?monat=${JAHR}01`);
  assert.equal(r.body.erklaerung.am, null);
  assert.match(r.body.erklaerung.text, /Übungsleiterpauschale \(§ 3 Nr. 26 EStG\) von 3\.300 €/);
  r = await ta('POST', `${MZ}/erklaerung`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [e] = await sql`select art, weg, erfasst_von, text from tco.pauschale_erklaerung where adrnr = ${A} and jahr = ${JAHR}`;
  assert.equal(e.art, 'UL'); assert.equal(e.weg, 'SELBST'); assert.equal(e.erfasst_von, 'Trainer A');
  r = await ta('GET', `${MZ}/monat?monat=${JAHR}01`);
  assert.equal(r.body.erklaerung.weg, 'SELBST');
  r = await admin('GET', '/api/m/tco/zahlungslauf/init');
  assert.equal(offenA().hinweis, null);

  // Kassenwart: entfernen und als Papier erfassen; Gutschrift-Trainer hat keine Erklärung
  assert.equal((await admin('POST', `${J}/trainer/erklaerung`, { adrnr: A, jahr: JAHR, vorliegend: false })).status, 200);
  r = await admin('POST', `${J}/trainer/erklaerung`, { adrnr: A, jahr: JAHR, vorliegend: true });
  assert.equal(r.status, 200);
  assert.equal((await sql`select weg from tco.pauschale_erklaerung where adrnr = ${A}`)[0].weg, 'PAPIER');
  r = await admin('POST', `${J}/trainer/erklaerung`, { adrnr: B, jahr: JAHR, vorliegend: true });
  assert.equal(r.status, 400);
  // fremde Trainer: der Trainer kann nur für sich bestätigen (keine Adressnummer in der Route)
  assert.equal((await ta('POST', `${J}/trainer/erklaerung`, { adrnr: B, jahr: JAHR, vorliegend: true })).status, 403);
});
