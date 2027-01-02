/**
 * Ferienstunde der Trainingskinder (02.01.2027): Fällt das Jugendtraining in den Ferien aus, kann jeder die Halle buchen. Alle zahlen den
 * normalen Preis, Kinder im Jugendtraining bekommen eine Rechnung über 0 € mit dem Hinweis auf den Trainingstermin.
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
const { vereinLesen } = await import('../../modules/tco/server/verein.js');
const { offeneBuchungen, positionenLesen, rechnungAnlegen, statusSetzen, zuordnen } = await import('../../modules/tco/server/halle/daten.js');
const { rechnungPdfErzeugen, ohneZahlbetrag } = await import('../../modules/tco/server/halle/versand.js');
const { rechnungMailText } = await import('../../modules/tco/server/halle/mailtext.js');
const { termineLesen } = await import('../../modules/tco/server/platz/benachrichtigung.js');
const { preisteileAufbauen } = await import('../../modules/tco/server/halle/preisteile.js');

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
const P = '/api/m/tco/platz';
/** Mutter (bucht für Kind), Kind im Training, Geschwister ohne Training, Kind mit eigenem Zugang */
const MAMA = '0000000501', KIND = '0000000502', BRUDER = '0000000503', LENA = '0000000504', EX = '0000000505';
const plus = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const heute = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
const wt = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay() || 7;
const FERIEN = (() => { let d = plus(heute, 3); while (wt(d) !== 3) d = plus(d, 1); return d; })();
let halle = 0;
let mama: ReturnType<typeof client>, lena: ReturnType<typeof client>;

async function anmelden(name: string, adrnr: string) {
  await admin('POST', '/api/admin/users', { username: name, displayName: name, password: 'start-passwort', roles: ['SPIELER'] });
  await sql`insert into tco.mitglied_benutzer (adrnr, benutzer_id) select ${adrnr}, id from core.users where username = ${name}`;
  const c = client();
  await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' });
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
const e = (von: string, bis: string, x: object = {}) => ({ platz_id: halle, datum: FERIEN, von, bis, ...x });
const buchung = async (bid: string) => (await sql`select preis::float8 as preis, coalesce(assigned, '') as assigned, jugend_adrnr, kunde from tco.bookings where bid = ${bid}`)[0];

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, adrnrkih) values
    (${MAMA}, 'Maria', 'Muster', '2020-01-01', null), (${KIND}, 'Kim', 'Muster', '2020-01-01', ${MAMA}), (${BRUDER}, 'Ben', 'Muster', '2020-01-01', ${MAMA}),
    (${LENA}, 'Lena', 'Lob', '2020-01-01', null), (${EX}, 'Emil', 'Muster', '2020-01-01', ${MAMA})`;
  await sql`insert into tco.mitgliedera (adrnr) select adrnr from tco.mitglieder on conflict (adrnr) do nothing`;
  await sql`insert into tco.vertraege (vertragnr, adrnr, art, artname, vertragbegin, vertragende) values
    ('V1', ${KIND}, '90', 'Jugendtraining', '2026-01-01', null), ('V2', ${LENA}, '090', 'Jugendtraining', '2026-01-01', null),
    ('V3', ${EX}, '90', 'Jugendtraining', '2025-01-01', ${plus(heute, -1)}), ('V4', ${BRUDER}, '10', 'Jugendbeitrag', '2020-01-01', null)`;
  await sql`insert into tco.ferien (datum, jahr, ferien) values (${FERIEN}, ${Number(FERIEN.slice(0, 4))}, 'Testferien')`;
  await sql`delete from tco.produkte where prod_key in ('005', '010')`;
  await sql`delete from tco.prmatrix where prod_key in ('005', '006', '007', '010', '012', '013')`;
  for (const k of ['005', '010']) {
    await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ) values (${k}, '2020-01-01', '9999-12-31', 'EINZEL TEST', 16, '2')`;
    for (const tag of ['MONTAG', 'DIENSTAG', 'MITTWOCH', 'DONNERSTAG', 'FREITAG', 'SAMSTAG', 'SONNTAG']) {
      await sql`insert into tco.prmatrix (prod_key, valid_from, valid_to, tag, zeit_von, zeit_bis) values (${k}, '2020-01-01', '9999-12-31', ${tag}, '07:00', '23:00')`;
    }
  }
  await admin('POST', '/api/admin/roles', { id: 'SPIELER', name: 'Spieler', permissions: ['tco.platzbuchung:edit'] });
  mama = await anmelden('mama', MAMA);
  lena = await anmelden('lena', LENA);
  assert.equal((await admin('POST', `${P}/admin/plaetze`, {
    name: 'Halle', art: 'HALLE', aliase: '', sort: 1, gueltig_von: '2026-01-01', gueltig_bis: '9999-12-31', wochentage: '1234567', zeit_von: '08:00', zeit_bis: '22:00',
    raster: 30, dauer_min: 60, dauer_max: 120, vorlauf_min: 1, vorlauf_max: 30, storno_frist: 1, max_offen: 0, abrechnen: true, aktiv: true, hinweis: null,
  })).status, 200);
  halle = (await sql`select id from tco.plaetze where name = 'Halle'`)[0].id;
  // zwei aneinandergrenzende Trainings 14–16 und 16–18 Uhr, in den Ferien frei
  for (const [von, bis] of [['14:00', '16:00'], ['16:00', '18:00']]) {
    const r = await admin('POST', `${P}/admin/planer/training`, {
      ids: [], bezeichnung: 'Jugendtraining', art: 'TRAINING', gruppe: null, hinweis: null, ferien_frei: true, status: 'AKTIV',
      zeitraeume: [{ id: null, datum_von: heute, datum_bis: plus(FERIEN, 21), wochentage: '3', zeit_von: von, zeit_bis: bis, plaetze: [halle], trainer: [] }],
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
});
after(async () => { await app.close(); await sql.end(); });

let kindBid = '', mamaBid = '';

test('Buchungsdialog: Trainingskind 0 €, alle anderen normaler Preis', async () => {
  const pruefen = async (c: typeof mama, von: string, bis: string, fuer?: string) => (await c('POST', `${P}/pruefen`, e(von, bis, { fuer }))).body;
  const kind = await pruefen(mama, '15:00', '17:00', KIND);
  assert.deepEqual([kind.fehler, kind.preis.betrag, kind.vorkasse], [null, 0, null]);
  assert.match(kind.preis.text, /Trainingstermin/);
  assert.equal((await pruefen(lena, '15:00', '16:00')).preis.betrag, 0);
  for (const fuer of [undefined, BRUDER, EX]) assert.equal((await pruefen(mama, '15:00', '16:00', fuer)).preis.betrag, 16, `fuer ${fuer}`);
  // nur zum Teil in der Trainingszeit: normaler Preis mit Hinweis
  const teil = await pruefen(mama, '17:30', '18:30', KIND);
  assert.equal(teil.preis.betrag, 16);
  assert.match(teil.hinweis, /14:00–18:00/);
  // außerhalb: normaler Preis ohne Hinweis
  const ausserhalb = await pruefen(mama, '19:00', '20:00', KIND);
  assert.deepEqual([ausserhalb.preis.betrag, ausserhalb.hinweis], [16, null]);
  // fremde Personen verraten nichts
  assert.equal((await pruefen(mama, '15:00', '16:00', LENA)).preis.betrag, 16);
});

test('Buchen, verlegen und zurück: der Preis folgt der Trainingszeit', async () => {
  const k = await mama('POST', `${P}/buchungen`, e('14:00', '15:00', { fuer: KIND }));
  assert.equal(k.status, 200, JSON.stringify(k.body));
  assert.match(k.body.text, /0 € Stundenbeitrag/);
  kindBid = k.body.bid;
  assert.deepEqual({ ...(await buchung(kindBid)) }, { preis: 0, assigned: '', jugend_adrnr: KIND, kunde: 'MARIA MUSTER' });
  mamaBid = (await mama('POST', `${P}/buchungen`, e('15:00', '16:00'))).body.bid;
  assert.deepEqual([(await buchung(mamaBid)).preis, (await buchung(mamaBid)).jugend_adrnr], [16, null]);
  const raus = await mama('PUT', `${P}/buchungen/${kindBid}`, e('19:00', '20:00'));
  assert.match(raus.body.text, /normalen Preis/);
  assert.deepEqual([(await buchung(kindBid)).preis, (await buchung(kindBid)).jugend_adrnr], [16, null]);
  assert.match((await mama('PUT', `${P}/buchungen/${kindBid}`, e('14:00', '15:00'))).body.text, /0 € Stundenbeitrag/);
  // Platzverwaltung verlegt: gleiche Regel
  assert.equal((await admin('PUT', `${P}/admin/buchung/${kindBid}`, { ...e('20:00', '21:00'), alt_datum: FERIEN })).status, 200);
  assert.equal((await buchung(kindBid)).preis, 16);
  await mama('PUT', `${P}/buchungen/${kindBid}`, e('14:00', '15:00'));
  const meine = (await mama('GET', `${P}/meine?zeitraum=kommend`)).body.einzel;
  assert.deepEqual(meine.map((b: { bid: string; preis: { betrag: number } }) => [b.bid, b.preis.betrag]), [[kindBid, 0], [mamaBid, 16]]);
  assert.equal((await termineLesen(sql as never, [{ bid: kindBid, datum: FERIEN }]))[0].jugendfrei, true);
});

test('Hallenwart bucht für ein Trainingskind: ebenfalls 0 €', async () => {
  const r = await admin('POST', `${P}/admin/buchung`, e('16:00', '17:00', { adrnr: LENA }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /0 € Stundenbeitrag/);
  const [b] = await sql`select preis::float8 as preis, jugend_adrnr from tco.bookings where kunde = 'LENA LOB'`;
  assert.deepEqual([b.preis, b.jugend_adrnr], [0, LENA]);
});

test('Rechnung: 0 € mit Hinweis auf den Trainingstermin, nichts zu zahlen', async () => {
  // Spieltermin vorbei (gestern)
  const gestern = plus(heute, -1);
  await sql`update tco.bookings set datum = ${gestern}`;
  await sql`update tco.verein set halle_stichtag = '2020-01-01'`;
  const v = await vereinLesen();
  const offen = await offeneBuchungen(sql as never, v);
  assert.deepEqual(offen.map((b) => `${b.kunde} ${b.betrag} ${!!b.jugendfrei} ${b.fehler}`).sort(), ['LENA LOB 0 true null', 'MARIA MUSTER 0 true null', 'MARIA MUSTER 16 false null']);
  const rgnr = await sql.begin(async (tx) => {
    const nr = await rechnungAnlegen(tx as never, 'LENA LOB');
    const r = await zuordnen(tx as never, v, nr, offen.filter((b) => b.kunde === 'LENA LOB'));
    assert.deepEqual([r.anzahl, r.preisfehler], [1, 0]);
    return nr;
  });
  const [pos] = await positionenLesen(sql as never, rgnr);
  assert.deepEqual([pos.betrag, pos.ep], [0, 0]);
  assert.match(pos.hinweis!, /Buchung eines Trainingstermins/);
  assert.equal(await ohneZahlbetrag(sql as never, [rgnr]), true);
  const mail = await rechnungMailText(sql as never, v, 'Lena', [rgnr]);
  assert.match(mail.text, /Zu zahlen ist nichts/);
  assert.doesNotMatch(mail.text, /Überweisung/);
  const { pdf } = await rechnungPdfErzeugen(sql as never, v, rgnr);
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  if (process.env.PDF_ABLAGE) (await import('node:fs')).writeFileSync(process.env.PDF_ABLAGE, pdf);
  // mit dem Versand abgeschlossen: kein offener Posten, keine Mahnung; wieder öffnen geht
  await sql.begin((tx) => statusSetzen(tx as never, rgnr, 'versendet'));
  assert.equal((await sql`select status from tco.rgkopf where rgnr_txt = ${rgnr}`)[0].status, '4');
  await sql.begin((tx) => statusSetzen(tx as never, rgnr, 'entsperren'));
});

test('Gemeinsame Rechnung der Familie: nur die Stunde der Mutter kostet', async () => {
  const v = await vereinLesen();
  const offen = await offeneBuchungen(sql as never, v, undefined, 'MARIA MUSTER');
  const rgnr = await sql.begin(async (tx) => {
    const nr = await rechnungAnlegen(tx as never, 'MARIA MUSTER');
    await zuordnen(tx as never, v, nr, offen);
    return nr;
  });
  const [k] = await sql`select betrag::float8 as betrag from tco.rgkopf where rgnr_txt = ${rgnr}`;
  assert.equal(k.betrag, 16);
  assert.equal((await positionenLesen(sql as never, rgnr)).filter((p) => p.hinweis).length, 1);
  await sql.begin((tx) => statusSetzen(tx as never, rgnr, 'versendet'));
  assert.equal((await sql`select status from tco.rgkopf where rgnr_txt = ${rgnr}`)[0].status, '3', 'es bleibt etwas zu zahlen');
  // Auswertung: Stunde zählt, Umsatz nicht
  await preisteileAufbauen(sql as never);
  const t = await sql`select bid, sum(betrag)::float8 as betrag, sum(stunden)::float8 as stunden from tco.halle_preisteile where bid = any(${[kindBid, mamaBid]}) group by bid order by bid`;
  assert.deepEqual(t.map((x) => [x.betrag, x.stunden]), [[0, 1], [16, 1]]);
});
