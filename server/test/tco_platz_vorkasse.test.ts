/**
 * Vorkasse für Erstkunden in „Platz buchen“ (Issue #558): Hallennutzer ohne Mitgliedschaft reservieren eine Hallenstunde vorläufig
 * und bezahlen sie online (SumUp-Attrappe, kein Netz). Bezahlt → Rechnung mit genau dieser Buchung, FI-Buchung, Buchung abgerechnet;
 * nicht bezahlt → Stunde nach der Frist wieder frei (sofort ohne Zahlung, mit laufender Zahlung erst nach der Bezahlseite);
 * späte Zahlung → Klärungsfall; Storno einer bezahlten Buchung → Klärungsfall; Zahlungseingang von Hand bestätigen; Mitglieder ausgenommen.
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
const { abrufUmleiten } = await import('../../modules/tco/server/zahlung/anbieter.js');
const { vorkasseNachpruefen } = await import('../../modules/tco/server/zahlung/logik.js');
const { fristBis, vorkasseAlleAktiv, vorkasseNoetig, vorkasseVerfallen, vorkasseWahlMoeglich } = await import('../../modules/tco/server/zahlung/regeln.js');
const { onlineBezahlt } = await import('../../modules/tco/server/halle/versand.js');

// E-Mails an einen Test-Webhook (Vorkasse-Nachrichten)
let mails: { an: string; betreff: string; text: string; anhaenge: { dateiname: string; inhalt_base64: string }[] }[] = [];
let server: http.Server;
const warten = async (bis: () => boolean, ms = 4000) => { const ende = Date.now() + ms; while (!bis() && Date.now() < ende) await new Promise((x) => setTimeout(x, 20)); };
const mailAn = async (an: string, betreff: RegExp) => { await warten(() => mails.some((m) => m.an === an && betreff.test(m.betreff))); return mails.find((m) => m.an === an && betreff.test(m.betreff)); };

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown, o: { ohneKopf?: boolean } = {}) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: o.ohneKopf ? {} : { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body };
  };
}
type Client = ReturnType<typeof client>;
const admin = client();
const fremd = client();
let anna: Client, erik: Client, paula: Client;
const P = '/api/m/tco/platz';
const Z = '/api/m/tco/zahlung';
const ANNA = '0000000711';
let halleId = 0;

/** heute in Oberthal + n Tage */
function tag(n: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + n, 12)).toISOString().slice(0, 10);
}

// ---- SumUp-Attrappe
const sumup = new Map<string, { status: string; amount: number }>();
let nr = 0;
const antwort = (json: unknown, status = 200) => ({ status, text: async () => JSON.stringify(json) });
abrufUmleiten(async (u, init) => {
  const body = init.body?.startsWith('{') ? JSON.parse(init.body) : null;
  if (u === 'https://api.sumup.com/v0.1/checkouts' && init.method === 'POST') {
    const id = `vk-${++nr}`;
    sumup.set(id, { status: 'PENDING', amount: body.amount });
    return antwort({ id, status: 'PENDING', hosted_checkout_url: `https://checkout.sumup.com/pay/${id}` });
  }
  const m = /\/v0\.1\/checkouts\/([^/]+)$/.exec(u);
  if (m && init.method === 'DELETE') {
    const c = sumup.get(m[1]);
    if (c) c.status = 'DELETED';
    return antwort({ id: m[1], status: 'INACTIVE' });
  }
  if (m) {
    const c = sumup.get(m[1]);
    return c ? antwort({ id: m[1], status: c.status, amount: c.amount, currency: 'EUR', transactions: c.status === 'PAID' ? [{ status: 'SUCCESSFUL', transaction_code: `TX-${m[1]}` }] : [] }) : antwort({ message: 'not found' }, 404);
  }
  throw new Error(`unerwarteter Aufruf ${init.method} ${u}`);
});

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
/** externer Hallennutzer (Kunde 99…, Rolle Hallennutzer) */
async function hallennutzer(name: string, zuid: string, vorname: string, nachname: string) {
  assert.equal((await admin('POST', '/api/admin/users', { username: name, displayName: name, password: 'start-passwort', roles: ['HALLENNUTZER'] })).status, 200);
  await sql`insert into tco.kunden (zuid, zalias, status, vorname, nachname, benutzer_id)
            select ${zuid}, ${name}, 'enabled', ${vorname}, ${nachname}, id from core.users where username = ${name}`;
  return anmelden(name);
}
const buchung = (datum: string, von: string, bis: string) => ({ platz_id: halleId, datum, von, bis, text: null });
const vorkasse = async (bid: string) => (await sql`select * from tco.platz_vorkasse where bid = ${bid}`)[0];
const bookings = async (bid: string) => (await sql`select status, coalesce(assigned, '') as assigned, storno_grund from tco.bookings where bid = ${bid}`)[0];

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into core.settings (key, value) values ('portal.url', ${sql.json('https://portal.test')}) on conflict (key) do update set value = excluded.value`;
  // Hallenpreise: Einzel 20 €/Std., täglich 07–23 Uhr
  await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ) values ('005', '2020-01-01', '9999-12-31', 'Einzel', 20, '2') on conflict do nothing`;
  await sql`update tco.produkte set preis = 20 where prod_key = '005'`;
  for (const t of ['MONTAG', 'DIENSTAG', 'MITTWOCH', 'DONNERSTAG', 'FREITAG', 'SAMSTAG', 'SONNTAG']) {
    await sql`insert into tco.prmatrix (prod_key, valid_from, valid_to, tag, zeit_von, zeit_bis) values ('005', '2020-01-01', '9999-12-31', ${t}, '07:00', '23:00')`;
  }
  const r = await admin('POST', `${P}/admin/plaetze`, {
    name: 'Halle', art: 'HALLE', aliase: '', sort: 1, gueltig_von: '2026-01-01', gueltig_bis: '9999-12-31', wochentage: '1234567',
    zeit_von: '08:00', zeit_bis: '22:00', raster: 60, dauer_min: 60, dauer_max: 120, vorlauf_min: 1, vorlauf_max: 14, storno_frist: 24,
    max_offen: 0, abrechnen: true, aktiv: true, hinweis: null,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  halleId = (await sql`select id from tco.plaetze where name = 'Halle'`)[0].id;
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1361', 'SumUp online', 'BK'), ('8003', 'Hallenmiete', null) on conflict do nothing`;
  await sql`insert into core.verbindungen (id, url, auth_art, auth_user, header_name, geheimnis, einstellungen) values
              ('tco.sumup', '', 'header', null, 'Authorization', 'sup_sk_test', ${sql.json({ merchant_code: 'MC1' })})`;
  verbindungenCacheLeeren();
  // Mitglied Anna, externe Hallennutzer Erik und Paula
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${ANNA}, 'Anna', 'Mitglied', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${ANNA}) on conflict do nothing`;
  assert.equal((await admin('POST', '/api/admin/users', { username: 'vk-anna', displayName: 'vk-anna', password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${ANNA} from core.users where username = 'vk-anna'`;
  anna = await anmelden('vk-anna');
  erik = await hallennutzer('vk-erik', '501', 'Erik', 'Erst');
  paula = await hallennutzer('vk-paula', '502', 'Paula', 'Neu');
  await sql`update core.users set email = username || '@example.org' where username like 'vk-%'`;
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      mails.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'gesendet', message_id: `m${mails.length}` }));
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const port = (server.address() as { port: number }).port;
  await sql`insert into core.verbindungen (id, url, auth_art, header_name, geheimnis) values ('mail', ${`http://127.0.0.1:${port}/webhook/mail`}, 'header', 'X-TCO-Key', 'k')
            on conflict (id) do update set url = excluded.url, auth_art = excluded.auth_art, header_name = excluded.header_name, geheimnis = excluded.geheimnis`;
  verbindungenCacheLeeren();
});
after(async () => { abrufUmleiten(null); server?.close(); await app?.close(); await sql.end(); });

test('Regeln: wer Vorkasse braucht und wann eine Reservierung verfällt', () => {
  const basis = { art: 'ERSTKUNDEN' as const, anbieterBereit: true, halle: true, abrechnen: true, betrag: 20, mitglied: false, bezahlteRechnung: false };
  assert.equal(vorkasseNoetig(basis), true);
  assert.equal(vorkasseNoetig({ ...basis, art: 'AUS' }), false);
  assert.equal(vorkasseNoetig({ ...basis, anbieterBereit: false }), false, 'ohne Anbieter keine Vorkasse – sonst bucht niemand');
  assert.equal(vorkasseNoetig({ ...basis, mitglied: true }), false);
  assert.equal(vorkasseNoetig({ ...basis, halle: false }), false);
  assert.equal(vorkasseNoetig({ ...basis, betrag: null }), false, 'Preis unbekannt');
  assert.equal(vorkasseNoetig({ ...basis, bezahlteRechnung: true }), false, 'kein Erstkunde mehr');
  assert.equal(vorkasseNoetig({ ...basis, art: 'EXTERN', bezahlteRechnung: true }), true);
  // Kennzeichen der Person geht vor
  assert.equal(vorkasseNoetig({ ...basis, person: 'IMMER', mitglied: true }), true, 'immer: auch Mitglieder');
  assert.equal(vorkasseNoetig({ ...basis, person: 'IMMER', art: 'AUS' }), true, 'immer: auch bei Einstellung aus');
  assert.equal(vorkasseNoetig({ ...basis, person: 'IMMER', anbieterBereit: false }), false, 'immer: nicht ohne Anbieter');
  assert.equal(vorkasseNoetig({ ...basis, person: 'IMMER', halle: false }), false);
  assert.equal(vorkasseNoetig({ ...basis, person: 'NIE' }), false, 'nie: auch Erstkunden nicht');
  assert.equal(vorkasseNoetig({ ...basis, person: 'STANDARD' }), true);
  const frist = new Date('2026-12-17T12:00:00Z');
  assert.equal(vorkasseVerfallen(frist, null, new Date('2026-12-17T11:59:00Z')), false);
  assert.equal(vorkasseVerfallen(frist, null, new Date('2026-12-17T12:00:00Z')), true);
  assert.equal(vorkasseVerfallen(frist, new Date('2026-12-17T11:50:00Z'), new Date('2026-12-17T12:05:00Z')), false, 'Bezahlseite noch gültig');
  assert.equal(vorkasseVerfallen(frist, new Date('2026-12-17T11:20:00Z'), new Date('2026-12-17T12:05:00Z')), true);
  // Frist: eingestellte Minuten, spätestens Spielbeginn, mindestens 10 Minuten zum Bezahlen
  const j = new Date('2026-12-17T17:30:00Z');
  const min = (d: Date) => (d.getTime() - j.getTime()) / 60_000;
  assert.equal(min(fristBis(j, 60, new Date('2026-12-20T18:00:00Z'))), 60, 'Termin in drei Tagen');
  assert.equal(min(fristBis(j, 60, new Date('2026-12-17T18:00:00Z'))), 30, 'Termin in 30 Minuten: bis Spielbeginn');
  assert.equal(min(fristBis(j, 60, new Date('2026-12-17T17:35:00Z'))), 10, 'Termin gleich: mindestens 10 Minuten');
  assert.equal(min(fristBis(j, 60, null)), 60);
});

test('Einstellung: Vorkasse braucht einen Anbieter; Vorgabe aus', async () => {
  const cfg = { sumup_aktiv: false, paypal_aktiv: false, konto_sumup: '1361', konto_paypal: null, rechnung: true, gutschein: false, veranstaltung: true,
    gutschein_min: 10, gutschein_max: 300, vorkasse: 'ERSTKUNDEN', vorkasse_minuten: 30 };
  assert.equal((await erik('POST', `${P}/pruefen`, buchung(tag(3), '10:00', '11:00'))).body.vorkasse, null, 'Vorgabe: aus');
  assert.match((await admin('PUT', `${Z}/einstellungen`, cfg)).body.message, /braucht einen eingeschalteten Anbieter/);
  assert.equal((await admin('PUT', `${Z}/einstellungen`, { ...cfg, sumup_aktiv: true, vorkasse_minuten: 5 })).status, 400, 'Frist mindestens 10 Minuten');
  const r = await admin('PUT', `${Z}/einstellungen`, { ...cfg, sumup_aktiv: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.cfg.vorkasse, r.body.cfg.vorkasse_minuten], ['ERSTKUNDEN', 30]);
  assert.deepEqual((await erik('GET', `${Z}/angebot`)).body.BUCHUNG, ['SUMUP']);
});

test('Mitglied bucht wie bisher ohne Vorkasse', async () => {
  const r = await anna('POST', `${P}/pruefen`, buchung(tag(3), '08:00', '09:00'));
  assert.deepEqual([r.body.fehler, r.body.vorkasse], [null, null]);
  const b = await anna('POST', `${P}/buchungen`, buchung(tag(3), '08:00', '09:00'));
  assert.equal(b.status, 200, JSON.stringify(b.body));
  assert.equal(b.body.vorkasse, null);
  assert.equal(await vorkasse(b.body.bid), undefined);
});

let erikBid = '';
test('Erstkunde: vorläufig reserviert, belegt für andere, Ändern erst nach Zahlung; Zahlung → Rechnung bezahlt, FI-Buchung, abgerechnet', async () => {
  let r = await erik('POST', `${P}/pruefen`, buchung(tag(3), '10:00', '11:00'));
  assert.deepEqual([r.body.fehler, r.body.preis.betrag, r.body.vorkasse], [null, 20, { minuten: 30, mahnung: null }]);
  r = await erik('POST', `${P}/buchungen`, buchung(tag(3), '10:00', '11:00'));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  erikBid = r.body.bid;
  // Frist über Mitternacht (Lauf kurz vor 24 Uhr): dann mit Datum, z. B. „bis 18.12.2026 00:10 Uhr“
  assert.match(r.body.text, /vorläufig reserviert\. Bitte bis (\d\d\.\d\d\.\d{4} )?\d\d:\d\d Uhr bezahlen/);
  assert.deepEqual([r.body.vorkasse.status, r.body.vorkasse.betrag], ['OFFEN', 20]);
  const res = await mailAn('vk-erik@example.org', /^Platz reserviert – bitte bis /);
  assert.ok(res, 'Mail „reserviert“');
  assert.match(res!.text, /vorläufig reserviert: Halle, .*10:00–11:00 Uhr/);
  assert.match(res!.text, /Betrag: 20,00\s€/);
  assert.match(res!.text, /„Jetzt bezahlen“/);
  assert.equal(res!.anhaenge.length, 0);
  assert.ok(!mails.some((m) => m.an === 'vk-erik@example.org' && /^Platz gebucht/.test(m.betreff)), 'keine normale Bestätigung vor der Zahlung');
  // für andere belegt
  assert.match((await anna('POST', `${P}/pruefen`, buchung(tag(3), '10:00', '11:00'))).body.fehler, /bereits belegt/);
  // Ändern geht erst nach der Zahlung
  assert.match((await erik('PUT', `${P}/buchungen/${erikBid}`, buchung(tag(3), '11:00', '12:00'))).body.message, /erst nach der Zahlung verbindlich/);
  // Meine Buchungen zeigt die offene Zahlung
  const m = (await erik('GET', `${P}/meine`)).body.einzel.find((x: any) => x.bid === erikBid);
  assert.deepEqual([m.vorkasse.status, m.aenderbar], ['OFFEN', true]);
  // fremde Buchung nicht bezahlbar
  assert.equal((await paula('POST', `${Z}/start`, { ziel: 'BUCHUNG', bezug: erikBid, anbieter: 'SUMUP' })).status, 404);

  r = await erik('POST', `${Z}/start`, { ziel: 'BUCHUNG', bezug: erikBid, anbieter: 'SUMUP' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.url.split('/').pop();
  assert.equal(sumup.get(id)!.amount, 20);
  sumup.set(id, { status: 'PAID', amount: 20 });
  await fremd('POST', `${Z}/webhook/sumup`, { id }, { ohneKopf: true });
  const [z] = await sql`select * from tco.oz_zahlungen where extern_id = ${id}`;
  assert.deepEqual([z.status, z.ziel, z.klaerung], ['BEZAHLT', 'BUCHUNG', null]);
  assert.equal(z.daten.beleg_offen, true, 'Rechnung ist als Beleg vorgemerkt (Ablage: tco_fi_rechnungsbeleg.test.ts)');
  const v = await vorkasse(erikBid);
  assert.equal(v.status, 'BEZAHLT');
  assert.match(z.ergebnis, new RegExp(`Hallenbuchung .* bezahlt \\(Rechnung ${v.rgnr_txt}\\)`));
  const [k] = await sql`select status, adrnr, kunde, betrag::float8 as betrag from tco.rgkopf where rgnr_txt = ${v.rgnr_txt}`;
  assert.deepEqual([k.status, k.adrnr, k.kunde, k.betrag], ['4', '9900000501', 'ERIK ERST', 20]);
  assert.deepEqual((await sql`select bid from tco.rgpos where rgnr_txt = ${v.rgnr_txt}`).map((x) => x.bid), [erikBid]);
  assert.equal((await bookings(erikBid)).assigned, 'Y', 'die App „Rechnungen verwalten“ rechnet sie nicht noch einmal ab');
  const fi = await sql`select konto, soll::float8 as soll, haben::float8 as haben from tco.fibuchungen where internenr = ${z.internenr} order by konto`;
  assert.deepEqual(fi.map((x) => [x.konto, x.soll, x.haben]), [['1361', 20, 0], ['8003', 0, 20]]);
  // eine Mail „Zahlung erhalten – Platz gebucht“ mit Kalendereintrag und Rechnung (bezahlt) statt der normalen Bestätigung
  const bez = await mailAn('vk-erik@example.org', /^Zahlung erhalten – Platz gebucht: Halle/);
  assert.ok(bez, 'Mail „bezahlt“');
  assert.match(bez!.text, new RegExp(`Bezahlt: 20,00\\s€ über SumUp \\(Referenz ${z.referenz}\\)`));
  assert.match(bez!.text, new RegExp(`Rechnung: ${v.rgnr_txt}`));
  assert.deepEqual(bez!.anhaenge.map((a) => a.dateiname), ['Termin.ics', `Rechnung-${v.rgnr_txt}.pdf`]);
  assert.equal(Buffer.from(bez!.anhaenge[1].inhalt_base64, 'base64').subarray(0, 4).toString(), '%PDF');
  assert.ok(!mails.some((m) => m.an === 'vk-erik@example.org' && /^Platz gebucht/.test(m.betreff)), 'keine zweite Bestätigung');
  assert.deepEqual(await onlineBezahlt(sql as never, v.rgnr_txt), { datum: tag(0), weg: 'SumUp', referenz: z.referenz });
  // nach der ersten bezahlten Rechnung kein Erstkunde mehr
  assert.equal((await erik('POST', `${P}/pruefen`, buchung(tag(4), '10:00', '11:00'))).body.vorkasse, null);
  // bezahlt: Ändern nein, Stornieren ja (in „Meine Buchungen“ weiter auswählbar)
  const m2 = (await erik('GET', `${P}/meine`)).body.einzel.find((x: any) => x.bid === erikBid);
  assert.deepEqual([m2.vorkasse.status, m2.aenderbar], ['BEZAHLT', true]);
  assert.match((await erik('PUT', `${P}/buchungen/${erikBid}`, buchung(tag(3), '11:00', '12:00'))).body.message, /bereits bezahlt/);
});

test('Storno einer bezahlten Buchung: Stunde frei, Zahlung wird Klärungsfall (erstatten)', async () => {
  const r = await erik('DELETE', `${P}/buchungen/${erikBid}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /storniert\. Der bezahlte Betrag wird vom Verein erstattet\./);
  assert.equal((await bookings(erikBid)).status, '2');
  assert.equal((await vorkasse(erikBid)).status, 'STORNIERT');
  const [z] = await sql`select klaerung, geklaert_am from tco.oz_zahlungen where ziel = 'BUCHUNG' and bezug = ${erikBid}`;
  assert.match(z.klaerung, /storniert .* erstatten oder als Guthaben/);
  assert.deepEqual((await admin('GET', `${Z}/liste?status=KLAEREN`)).body.zahlungen.length, 1);
});

test('Nicht bezahlt: ohne Zahlung sofort frei nach der Frist; mit laufender Zahlung erst, wenn die Bezahlseite abgelaufen ist; späte Zahlung → Klärungsfall', async () => {
  // ohne begonnene Zahlung: Öffnen des Kalenders gibt die Stunde nach der Frist frei
  let r = await paula('POST', `${P}/buchungen`, buchung(tag(5), '12:00', '13:00'));
  const bid1 = r.body.bid;
  await sql`update tco.platz_vorkasse set frist = now() - interval '1 minute' where bid = ${bid1}`;
  await anna('GET', `${P}/tag?datum=${tag(5)}`);
  assert.deepEqual(await bookings(bid1), { status: '2', assigned: '', storno_grund: 'Vorkasse nicht bezahlt' });
  assert.equal((await vorkasse(bid1)).status, 'VERFALLEN');
  const verf = await mailAn('vk-paula@example.org', /^Reservierung verfallen: Halle, .*12:00–13:00 Uhr$/);
  assert.ok(verf, 'Mail „verfallen“ (Kalender)');
  assert.match(Buffer.from(verf!.anhaenge[0].inhalt_base64, 'base64').toString('utf8'), /METHOD:CANCEL/);
  assert.match((await paula('POST', `${Z}/start`, { ziel: 'BUCHUNG', bezug: bid1, anbieter: 'SUMUP' })).body.message, /abgelaufen oder storniert/);

  // mit laufender Zahlung: der Kalender lässt sie stehen, der Job fragt erst beim Anbieter nach
  r = await paula('POST', `${P}/buchungen`, buchung(tag(5), '14:00', '15:00'));
  const bid2 = r.body.bid;
  const id = (await paula('POST', `${Z}/start`, { ziel: 'BUCHUNG', bezug: bid2, anbieter: 'SUMUP' })).body.url.split('/').pop();
  await sql`update tco.platz_vorkasse set frist = now() - interval '1 minute' where bid = ${bid2}`;
  await anna('GET', `${P}/tag?datum=${tag(5)}`);
  assert.equal((await vorkasse(bid2)).status, 'OFFEN', 'Zahlung läuft – nicht ohne Nachfrage freigeben');
  assert.deepEqual(await vorkasseNachpruefen(), { freigegeben: 0 }, 'Bezahlseite noch gültig');
  await sql`update tco.oz_zahlungen set angelegt_am = now() - interval '40 minutes' where extern_id = ${id}`;
  assert.deepEqual(await vorkasseNachpruefen(), { freigegeben: 1 });
  assert.equal((await bookings(bid2)).status, '2');
  assert.ok(await mailAn('vk-paula@example.org', /^Reservierung verfallen: Halle, .*14:00–15:00 Uhr$/), 'Mail „verfallen“ (Job)');
  // … und zahlt danach doch noch: Klärungsfall, keine Rechnung
  sumup.set(id, { status: 'PAID', amount: 20 });
  await fremd('POST', `${Z}/webhook/sumup`, { id }, { ohneKopf: true });
  const [z] = await sql`select status, internenr, klaerung from tco.oz_zahlungen where extern_id = ${id}`;
  assert.equal(z.status, 'BEZAHLT');
  assert.equal(z.internenr, null);
  assert.match(z.klaerung, /schon „nicht bezahlt – freigegeben“ – bitte erstatten/);
  assert.equal((await vorkasse(bid2)).rgnr_txt, null);
  const spaet = await mailAn('vk-paula@example.org', /^Zahlung erhalten – deine Reservierung war schon verfallen$/);
  assert.ok(spaet, 'Mail „zu spät“');
  assert.match(spaet!.text, /20,00\s€ \(SumUp, Referenz .*\) ist eingegangen – leider erst, nachdem die Reservierung verfallen war/);
  assert.match(spaet!.text, /erstattet/);

  // Zahlung kurz vor Fristende: der Job fragt nach, die Zahlung zählt
  r = await paula('POST', `${P}/buchungen`, buchung(tag(6), '14:00', '15:00'));
  const bid3 = r.body.bid;
  const id3 = (await paula('POST', `${Z}/start`, { ziel: 'BUCHUNG', bezug: bid3, anbieter: 'SUMUP' })).body.url.split('/').pop();
  sumup.set(id3, { status: 'PAID', amount: 20 });
  await sql`update tco.platz_vorkasse set frist = now() - interval '1 minute' where bid = ${bid3}`;
  await sql`update tco.oz_zahlungen set angelegt_am = now() - interval '40 minutes' where extern_id = ${id3}`;
  assert.deepEqual(await vorkasseNachpruefen(), { freigegeben: 0 });
  assert.deepEqual([(await vorkasse(bid3)).status, (await bookings(bid3)).status], ['BEZAHLT', '1']);
});

test('Zahlungseingang von Hand bestätigen: Buchung gilt, wird normal abgerechnet; nur mit Recht', async () => {
  await admin('PUT', `${Z}/einstellungen`, { sumup_aktiv: true, paypal_aktiv: false, konto_sumup: '1361', konto_paypal: null, rechnung: true, gutschein: false, veranstaltung: true,
    gutschein_min: 10, gutschein_max: 300, vorkasse: 'EXTERN', vorkasse_minuten: 30 });
  // „alle Hallennutzer ohne Mitgliedschaft“: auch Paula mit bezahlter Rechnung
  const r = await paula('POST', `${P}/buchungen`, buchung(tag(7), '16:00', '17:00'));
  assert.equal(r.body.vorkasse.status, 'OFFEN');
  const bid = r.body.bid;
  const l = (await admin('GET', `${Z}/vorkasse`)).body;
  assert.equal(l.liste[0].bid, bid, 'offene zuerst');
  assert.equal((await anna('POST', `${Z}/vorkasse/${bid}/bestaetigen`, { bemerkung: 'bar' })).status, 403);
  const b = await admin('POST', `${Z}/vorkasse/${bid}/bestaetigen`, { bemerkung: 'bar beim Hallenwart' });
  assert.equal(b.status, 200, JSON.stringify(b.body));
  assert.match(b.body.text, /bestätigt – die Buchung gilt/);
  const v = await vorkasse(bid);
  assert.deepEqual([v.status, v.bemerkung], ['BESTAETIGT', 'bar beim Hallenwart']);
  await sql`update tco.platz_vorkasse set frist = now() - interval '1 hour' where bid = ${bid}`;
  assert.deepEqual(await vorkasseNachpruefen(), { freigegeben: 0 });
  assert.deepEqual(await bookings(bid), { status: '1', assigned: '', storno_grund: null });
  assert.match((await paula('POST', `${Z}/start`, { ziel: 'BUCHUNG', bezug: bid, anbieter: 'SUMUP' })).body.message, /bereits bezahlt/);
});

test('Kennzeichen je Person: immer (auch Mitglied), nie (auch Erstkunde), Standard; nur mit Recht, mit Änderungsbeleg', async () => {
  const ERIK = `99${'501'.padStart(8, '0')}`;
  assert.equal((await anna('POST', `/api/m/tco/halle/vorkasse`, { adrnr: ANNA, art: 'IMMER' })).status, 403);
  let r = await admin('POST', `/api/m/tco/mitglieder/m/${ANNA}/vorkasse`, { art: 'IMMER' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /immer Vorkasse/);
  assert.deepEqual((await anna('POST', `${P}/pruefen`, buchung(tag(8), '08:00', '09:00'))).body.vorkasse, { minuten: 30, mahnung: null }, 'Mitglied mit „immer“');
  r = await admin('POST', `/api/m/tco/halle/vorkasse`, { adrnr: ERIK, art: 'NIE' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await sql`update tco.rgkopf set status = '1' where adrnr = ${ERIK}`; // wieder Erstkunde
  assert.equal((await erik('POST', `${P}/pruefen`, buchung(tag(8), '10:00', '11:00'))).body.vorkasse, null, 'Hallenkunde mit „nie“');
  assert.equal((await admin('POST', `/api/m/tco/mitglieder/m/${ANNA}/vorkasse`, { art: 'STANDARD' })).status, 200);
  assert.equal((await anna('POST', `${P}/pruefen`, buchung(tag(8), '08:00', '09:00'))).body.vorkasse, null, 'Standard: Mitglied ohne Vorkasse');
  assert.deepEqual([...await sql`select adrnr, art from tco.vorkasse_person`], [{ adrnr: ERIK, art: 'NIE' }]);
  assert.equal((await admin('POST', `/api/m/tco/halle/vorkasse`, { adrnr: '9900009999', art: 'IMMER' })).status, 400, 'unbekannte Person');
  const [a] = await sql`select count(*)::int as n from core.change_header where object_type = 'VORKASSE_PERSON'`;
  assert.ok(a.n >= 3, 'Änderungsbelege');
});

test('Säumige Zahler (Mahnstufe mit Folge „Vorkasse“): Hinweis mit Rechnung, eine Zahlung für Stunde + Rechnung, danach wieder auf Rechnung; Kennzeichen schlägt alles', async () => {
  const RG = '2026_7101';
  const vor = (n: number) => tag(-n);
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, adrnr, betrag, status, angelegt_am, gedruckt, versendet) values
    (${RG}, 2026, 7101, 'ANNA MITGLIED', ${ANNA}, 45, '3', ${vor(45)}, ${vor(40)}, ${vor(40)})`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, prod_key, preis, dauer, description) values (${RG}, 1, '005', 45, '135', 'Hallenmiete Oktober')`;
  const [l] = await sql`insert into tco.mahn_lauf (art, modus, status, stichtag, gestartet_von) values ('MANUELL', 'SENDEN', 'FERTIG', ${tag(0)}, 'test') returning id`;
  await sql`insert into tco.mahn_posten (lauf_id, art, nr, schuldner, name, betrag, faellig, stufe, stufe_name, status, weg, erledigt_am, frist)
            values (${l.id}, 'HALLE', ${RG}, ${ANNA}, 'Anna Mitglied', 45, ${vor(26)}, 1, 'Zahlungserinnerung', 'GESENDET', 'MAIL', now() - interval '10 days', ${vor(1)})`;
  // ohne Folge an der Stufe: Mitglied bucht auf Rechnung
  assert.equal((await anna('POST', `${P}/pruefen`, buchung(tag(9), '08:00', '09:00'))).body.vorkasse, null);
  // Folge „Vorkasse“ ab der 1. Stufe
  const c = (await admin('GET', '/api/m/tco/mahnung/einstellungen')).body;
  const e = await admin('PUT', '/api/m/tco/mahnung/einstellungen', {
    ...c, zahlungsziel_tage: c.zahlungsziel_tage ?? '', stufen: c.stufen.map((s: Record<string, unknown>, i: number) => ({ ...s, vorkasse: i === 0, buchungssperre: false })),
  });
  assert.equal(e.status, 200, JSON.stringify(e.body));
  let r = await anna('POST', `${P}/pruefen`, buchung(tag(9), '08:00', '09:00'));
  assert.deepEqual(r.body.vorkasse, { minuten: 30, mahnung: { rechnungen: [{ nr: RG, betrag: 45 }], summe: 45, zahler: null } });
  // Kennzeichen „nie“ an der Person schlägt die Mahnung (Torsten 18.12.2026)
  assert.equal((await admin('POST', `/api/m/tco/mitglieder/m/${ANNA}/vorkasse`, { art: 'NIE' })).status, 200);
  assert.equal((await anna('POST', `${P}/pruefen`, buchung(tag(9), '08:00', '09:00'))).body.vorkasse, null);
  assert.match((await admin('GET', `/api/m/tco/mitglieder/m/${ANNA}`)).body.vorkasse_mahnung ?? '', /Vorkasse wegen Mahnung \(2026_7101\) – hier nicht wirksam/);
  assert.equal((await admin('POST', `/api/m/tco/mitglieder/m/${ANNA}/vorkasse`, { art: 'STANDARD' })).status, 200);
  // „Meine Rechnungen“: angemahnt → Hinweis und online bezahlbar, obwohl Hallenrechnungen online aus sind
  await admin('PUT', `${Z}/einstellungen`, { sumup_aktiv: true, paypal_aktiv: false, konto_sumup: '1361', konto_paypal: null, rechnung: false, gutschein: false, veranstaltung: true,
    gutschein_min: 10, gutschein_max: 300, vorkasse: 'AUS', vorkasse_minuten: 30 });
  const rg = (await anna('GET', `${P}/rechnungen`)).body.rechnungen.find((x: any) => x.rgnr === RG);
  assert.deepEqual([rg.gemahnt, rg.online_offen], [true, 45]);
  assert.equal((await anna('GET', `${P}/rechnungen/${RG}/pdf`)).status, 200, 'Rechnung ohne Paperless frisch erzeugt');
  assert.deepEqual((await anna('GET', `${Z}/angebot`)).body.bereit, ['SUMUP']);

  // Buchen (Einstellung „aus“, Mitglied): Vorkasse wegen Mahnung, Mail nennt die Rechnung und den Gesamtbetrag
  r = await anna('POST', `${P}/buchungen`, buchung(tag(9), '08:00', '09:00'));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bid = r.body.bid;
  assert.deepEqual([r.body.vorkasse.betrag, r.body.vorkasse.gesamt, r.body.vorkasse.mahn], [20, 65, [{ nr: RG, betrag: 45 }]]);
  const res = await mailAn('vk-anna@example.org', /^Platz reserviert/);
  assert.match(res!.text, /überfällige Rechnung offen: 2026_7101 \(45,00\s€\)/);
  assert.match(res!.text, /Betrag: 65,00\s€ \(Stunde 20,00\s€ \+ überfällige Rechnungen 45,00\s€\)/);
  // eine Zahlung über 65 €
  r = await anna('POST', `${Z}/start`, { ziel: 'BUCHUNG', bezug: bid, anbieter: 'SUMUP' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.url.split('/').pop();
  assert.equal(sumup.get(id)!.amount, 65);
  sumup.set(id, { status: 'PAID', amount: 65 });
  await fremd('POST', `${Z}/webhook/sumup`, { id }, { ohneKopf: true });
  const [z] = await sql`select status, klaerung, ergebnis, internenr from tco.oz_zahlungen where extern_id = ${id}`;
  assert.deepEqual([z.status, z.klaerung], ['BEZAHLT', null]);
  assert.match(z.ergebnis, /angemahnte Rechnung 2026_7101 bezahlt/);
  assert.equal((await sql`select status from tco.rgkopf where rgnr_txt = ${RG}`)[0].status, '4');
  const v = await vorkasse(bid);
  assert.equal(v.status, 'BEZAHLT');
  const fi = await sql`select konto, soll::float8 as soll, haben::float8 as haben from tco.fibuchungen where internenr in (select internenr from tco.fibuchungen where oz_id = (select id from tco.oz_zahlungen where extern_id = ${id})) order by konto, haben, soll`;
  assert.deepEqual(fi.map((x) => [x.konto, x.soll, x.haben]), [['1361', 20, 0], ['1361', 45, 0], ['8003', 0, 20], ['8003', 0, 45]], 'je Rechnung eine eigene Buchung');
  assert.ok(z.internenr);
  const bez = await mailAn('vk-anna@example.org', /^Zahlung erhalten – Platz gebucht/);
  assert.match(bez!.text, /Mitbezahlt und damit erledigt: 2026_7101 \(45,00\s€\)/);
  assert.deepEqual(bez!.anhaenge.map((a) => a.dateiname), ['Termin.ics', `Rechnung-${v.rgnr_txt}.pdf`, `Rechnung-${RG}.pdf`]);
  assert.equal((await onlineBezahlt(sql as never, RG))?.weg, 'SumUp');
  // danach wieder auf Rechnung
  assert.equal((await anna('POST', `${P}/pruefen`, buchung(tag(10), '08:00', '09:00'))).body.vorkasse, null);
  assert.equal((await admin('GET', `/api/m/tco/mitglieder/m/${ANNA}`)).body.vorkasse_mahnung, null);
});

test('Storno einer offenen Vorkasse beendet die Bezahlseite sofort (SumUp-Checkout deaktiviert)', async () => {
  await admin('POST', `/api/m/tco/mitglieder/m/${ANNA}/vorkasse`, { art: 'IMMER' });
  const r = await anna('POST', `${P}/buchungen`, buchung(tag(11), '08:00', '09:00'));
  assert.equal(r.body.vorkasse.status, 'OFFEN');
  const bid = r.body.bid;
  const id = (await anna('POST', `${Z}/start`, { ziel: 'BUCHUNG', bezug: bid, anbieter: 'SUMUP' })).body.url.split('/').pop();
  const del = await anna('DELETE', `${P}/buchungen/${bid}`);
  assert.equal(del.status, 200, JSON.stringify(del.body));
  assert.equal(sumup.get(id)!.status, 'DELETED', 'Checkout bei SumUp deaktiviert');
  const [z] = await sql`select status from tco.oz_zahlungen where extern_id = ${id}`;
  assert.equal(z.status, 'ABGEBROCHEN');
  assert.equal((await vorkasse(bid)).status, 'STORNIERT');
  assert.match((await anna('POST', `${Z}/start`, { ziel: 'BUCHUNG', bezug: bid, anbieter: 'SUMUP' })).body.message, /abgelaufen oder storniert/);
  await admin('POST', `/api/m/tco/mitglieder/m/${ANNA}/vorkasse`, { art: 'STANDARD' });
});

test('Rechnungen verwalten zeigt die Vorkasse: offene Buchung „kommt per Vorkasse“ (nicht zuordenbar), Rechnung „Vorkasse · SumUp“, Filter Zahlweg', async () => {
  const H = '/api/m/tco/halle';
  await admin('PUT', `${Z}/einstellungen`, { sumup_aktiv: true, paypal_aktiv: false, konto_sumup: '1361', konto_paypal: null, rechnung: true, gutschein: false, veranstaltung: true,
    gutschein_min: 10, gutschein_max: 300, vorkasse: 'EXTERN', vorkasse_minuten: 30 });
  const hanna = await hallennutzer('vk-hanna', '503', 'Hanna', 'Halle');
  const r = await hanna('POST', `${P}/buchungen`, buchung(tag(5), '18:00', '19:00'));
  assert.equal(r.body.vorkasse?.status, 'OFFEN', JSON.stringify(r.body));
  const bid = r.body.bid;
  const [{ kunde }] = await sql`select kunde from tco.bookings where bid = ${bid}`;
  const person = async (q = '') => (await admin('GET', `${H}/person?kunde=${encodeURIComponent(kunde)}&status=1,2,3,4,5,6${q}`)).body;
  let b = (await person()).buchungen.find((x: any) => x.bid === bid);
  assert.deepEqual([b.vorkasse.status, b.vorkasse.anbieter, b.vorkasse.text], ['OFFEN', null, 'Zahlung offen']);
  assert.match(b.vorkasse.bis, /^\d\d\.\d\d\. \d\d:\d\d$/);
  const id = (await hanna('POST', `${Z}/start`, { ziel: 'BUCHUNG', bezug: bid, anbieter: 'SUMUP' })).body.url.split('/').pop();
  b = (await person()).buchungen.find((x: any) => x.bid === bid);
  assert.equal(b.vorkasse.anbieter, 'SumUp', 'Anbieter der begonnenen Zahlung');

  // Personenliste: Zeile „Vorkasse offen“, Filter Zahlweg
  let l = (await admin('GET', `${H}/personen?status=1,2,3,4,5,6&zahlweg=VORKASSE`)).body;
  assert.equal(l.personen.find((p: any) => p.kunde === kunde)?.vorkasseOffen, 1);
  assert.ok(l.personen.every((p: any) => p.rechnungen.every((x: any) => ['VORKASSE', 'MAHNUNG'].includes(x.online?.art))), 'nur Vorkasse-Rechnungen im Filter');

  // nach dem Termin, aber Zahlung noch offen: von Hand nicht zuordenbar (die Rechnung entsteht mit der Zahlung)
  await sql`update tco.bookings set datum = ${tag(-1)} where bid = ${bid}`;
  await sql`update tco.platz_vorkasse set datum = ${tag(-1)} where bid = ${bid}`;
  const zu = await admin('POST', `${H}/zuordnen`, { rgnr: 'NEU', kunde, buchungen: [{ bid, datum: tag(-1) }] });
  assert.equal(zu.status, 200, JSON.stringify(zu.body));
  assert.deepEqual([zu.body.anzahl, zu.body.vorkasseOffen], [0, 1]);
  assert.match(zu.body.text, /offener Vorkasse nicht zugeordnet/);
  assert.equal((await bookings(bid)).assigned, '');
  const ab = (await admin('GET', `${H}/auto`)).body.find((k: any) => k.kunde === kunde).buchungen.find((x: any) => x.bid === bid);
  assert.deepEqual([ab.auswahl, /Vorkasse offen/.test(ab.hinweis)], [false, true]);

  // bezahlt: Rechnung trägt „Vorkasse · SumUp“ und ist über den Filter auffindbar
  sumup.set(id, { status: 'PAID', amount: 20 });
  await fremd('POST', `${Z}/webhook/sumup`, { id }, { ohneKopf: true });
  const v = await vorkasse(bid);
  assert.equal(v.status, 'BEZAHLT');
  const d = await person('&zahlweg=VORKASSE');
  assert.deepEqual(d.rechnungen.map((x: any) => x.rgnr_txt), [v.rgnr_txt], 'nur die Vorkasse-Rechnung, nicht die leere');
  assert.deepEqual([d.rechnungen[0].online.art, d.rechnungen[0].online.anbieter, d.rechnungen[0].online.am, d.rechnungen[0].online.klaerung], ['VORKASSE', 'SumUp', tag(0), null]);
  assert.ok(!d.buchungen.some((x: any) => x.bid === bid), 'abgerechnet – keine offene Buchung mehr');
  l = (await admin('GET', `${H}/personen?status=4&zahlweg=ONLINE`)).body;
  const p = l.personen.find((x: any) => x.kunde === kunde);
  assert.deepEqual(p.rechnungen.map((x: any) => [x.rgnr_txt, x.online?.art]), [[v.rgnr_txt, 'VORKASSE']]);
  assert.equal(p.vorkasseOffen, 0);
  // ohne Filter: alle Rechnungen, die leere ohne Kennzeichen
  const alle = await person();
  assert.equal(alle.rechnungen.length, 2);
  assert.equal(alle.rechnungen.find((x: any) => x.rgnr_txt !== v.rgnr_txt).online, null);
  assert.equal((await admin('GET', `${H}/personen?zahlweg=FALSCH`)).status, 400);
});

test('Bezahlt, aber die Buchung in FI geht nicht (Verrechnungskonto = Erlöskonto): Stunde bleibt, keine Absage, das Portal bucht selbst nach', async () => {
  const cfg = { sumup_aktiv: true, paypal_aktiv: false, konto_sumup: '1361', konto_paypal: null, rechnung: true, gutschein: false, veranstaltung: true,
    gutschein_min: 10, gutschein_max: 300, vorkasse: 'EXTERN', vorkasse_minuten: 30 };
  assert.equal((await admin('PUT', `${Z}/einstellungen`, cfg)).status, 200);
  // das Erlöskonto der Halle lässt sich nicht mehr als Verrechnungskonto sichern
  let r = await admin('PUT', `${Z}/einstellungen`, { ...cfg, konto_sumup: '8003' });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /darf nicht das Erlöskonto Hallenmiete \(8003\) sein/);
  // Altbestand: so stand es in den Einstellungen
  await sql`update tco.oz_cfg set konto_sumup = '8003' where id = 1`;
  const nora = await hallennutzer('vk-nora', '503', 'Nora', 'Nach');
  await sql`update core.users set email = 'vk-nora@example.org' where username = 'vk-nora'`;
  const zahlen = async (bid: string) => {
    const s = await nora('POST', `${Z}/start`, { ziel: 'BUCHUNG', bezug: bid, anbieter: 'SUMUP' });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    const id = s.body.url.split('/').pop();
    sumup.set(id, { status: 'PAID', amount: 20 });
    await fremd('POST', `${Z}/webhook/sumup`, { id }, { ohneKopf: true });
    return (await sql`select * from tco.oz_zahlungen where extern_id = ${id}`)[0];
  };

  r = await nora('POST', `${P}/buchungen`, buchung(tag(9), '12:00', '13:00'));
  assert.equal(r.body.vorkasse.status, 'OFFEN', JSON.stringify(r.body));
  const bid = r.body.bid;
  let z = await zahlen(bid);
  assert.deepEqual([z.status, z.klaerung_art, z.internenr], ['BEZAHLT', 'BUCHUNG', null]);
  assert.match(z.klaerung, /Gegenkonto = Buchungskonto/);
  assert.equal((await vorkasse(bid)).status, 'OFFEN', 'die Rechnung aus dem Sicherungspunkt ist zurückgerollt');
  const zeile = (await admin('GET', `${Z}/liste`)).body.zahlungen.find((x: any) => x.id === Number(z.id));
  assert.equal(zeile.nachbuchung, true);
  // Frist vorbei: das Geld ist da – die Stunde bleibt reserviert, der Kunde bekommt keine Absage
  await sql`update tco.platz_vorkasse set frist = now() - interval '1 hour' where bid = ${bid}`;
  assert.deepEqual(await vorkasseNachpruefen(), { freigegeben: 0 });
  assert.equal((await bookings(bid)).status, '1');
  await new Promise((x) => setTimeout(x, 300));
  assert.ok(!mails.some((m) => m.an === 'vk-nora@example.org' && !/^Platz reserviert/.test(m.betreff)), `nur „reserviert“: ${mails.filter((m) => m.an === 'vk-nora@example.org').map((m) => m.betreff)}`);

  // Einstellung berichtigt: beim Sichern bucht das Portal nach – Rechnung bezahlt, FI-Buchung, „Zahlung erhalten“
  r = await admin('PUT', `${Z}/einstellungen`, cfg);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /1 von 1 wartenden Zahlung nachträglich verbucht/);
  [z] = await sql`select * from tco.oz_zahlungen where id = ${z.id}`;
  assert.deepEqual([z.klaerung, z.klaerung_art], [null, null]);
  assert.match(z.ergebnis, /Hallenbuchung .* bezahlt \(Rechnung .*\) \(nachträglich verbucht\)/);
  const v = await vorkasse(bid);
  assert.equal(v.status, 'BEZAHLT');
  assert.equal((await sql`select status from tco.rgkopf where rgnr_txt = ${v.rgnr_txt}`)[0].status, '4');
  const fi = await sql`select konto, soll::float8 as soll, haben::float8 as haben from tco.fibuchungen where internenr = ${z.internenr} order by konto`;
  assert.deepEqual(fi.map((x) => [x.konto, x.soll, x.haben]), [['1361', 20, 0], ['8003', 0, 20]]);
  assert.ok(await mailAn('vk-nora@example.org', /^Zahlung erhalten – Platz gebucht: Halle/), 'Mail „bezahlt“ nach der Nachbuchung');
  assert.equal((await admin('POST', `${Z}/${z.id}/verbuchen`, {})).status, 400, 'erledigt – nichts mehr zu verbuchen');

  // Kassenwart hat den Eingang inzwischen von Hand bestätigt: „Erneut verbuchen“ legt die Rechnung an und bezahlt sie mit der Zahlung
  await sql`update tco.oz_cfg set konto_sumup = '8003' where id = 1`;
  r = await nora('POST', `${P}/buchungen`, buchung(tag(10), '12:00', '13:00'));
  const bid2 = r.body.bid;
  assert.equal(r.body.vorkasse.status, 'OFFEN', JSON.stringify(r.body));
  let z2 = await zahlen(bid2);
  assert.equal(z2.klaerung_art, 'BUCHUNG');
  assert.equal((await admin('POST', `${Z}/vorkasse/${bid2}/bestaetigen`, { bemerkung: `SumUp ${z2.referenz}` })).status, 200);
  assert.equal((await anna('POST', `${Z}/${z2.id}/verbuchen`, {})).status, 403);
  r = await admin('POST', `${Z}/${z2.id}/verbuchen`, {});
  assert.equal(r.status, 200);
  assert.equal(r.body.verbucht, false, 'Einstellung stimmt noch nicht');
  await sql`update tco.oz_cfg set konto_sumup = '1361' where id = 1`;
  r = await admin('POST', `${Z}/${z2.id}/verbuchen`, {});
  assert.equal(r.body.verbucht, true, JSON.stringify(r.body));
  [z2] = await sql`select * from tco.oz_zahlungen where id = ${z2.id}`;
  assert.ok(z2.internenr);
  const v2 = await vorkasse(bid2);
  assert.deepEqual([v2.status, Number(v2.oz_id)], ['BEZAHLT', Number(z2.id)]);
  assert.equal((await bookings(bid2)).assigned, 'Y');
});

// ---------------------------------------------------------------- Vorkasse für alle im Zeitraum, freiwillige Sofortzahlung (27.12.2026)

/** Einstellungen der Online-Zahlung ändern (übrige Werte bleiben) */
async function einstellen(neu: Record<string, unknown>) {
  const { cfg } = (await admin('GET', `${Z}/einstellungen`)).body;
  return admin('PUT', `${Z}/einstellungen`, { ...cfg, ...neu });
}

test('Regeln: Vorkasse für alle im Zeitraum und freiwillige Sofortzahlung', () => {
  assert.equal(vorkasseAlleAktiv(null, null, '2027-01-10'), false, 'ohne Zeitraum aus');
  assert.equal(vorkasseAlleAktiv('2027-01-01', '2027-01-31', '2027-01-01'), true, 'erster Tag zählt');
  assert.equal(vorkasseAlleAktiv('2027-01-01', '2027-01-31', '2027-01-31'), true, 'letzter Tag zählt');
  assert.equal(vorkasseAlleAktiv('2027-01-01', '2027-01-31', '2026-12-31'), false);
  assert.equal(vorkasseAlleAktiv('2027-01-01', '2027-01-31', '2027-02-01'), false);
  assert.equal(vorkasseAlleAktiv('2027-01-01', null, '2028-05-05'), true, 'nur von: ohne Ende');
  assert.equal(vorkasseAlleAktiv(null, '2027-01-31', '2027-01-15'), true, 'nur bis: bis einschließlich');
  const basis = { art: 'AUS' as const, anbieterBereit: true, halle: true, abrechnen: true, betrag: 20, mitglied: true, bezahlteRechnung: true };
  assert.equal(vorkasseNoetig(basis), false);
  assert.equal(vorkasseNoetig({ ...basis, alle: true }), true, 'für alle: auch Mitglieder, auch bei Einstellung aus');
  assert.equal(vorkasseNoetig({ ...basis, alle: true, person: 'NIE' }), false, 'Kennzeichen „nie“ bleibt ausgenommen');
  assert.equal(vorkasseNoetig({ ...basis, alle: true, anbieterBereit: false }), false, 'nicht ohne Anbieter');
  assert.equal(vorkasseNoetig({ ...basis, alle: true, halle: false }), false, 'nur Halle');
  assert.equal(vorkasseNoetig({ ...basis, alle: true, betrag: 0 }), false, 'nur mit Preis');
  const w = { wahl: true, anbieterBereit: true, halle: true, abrechnen: true, betrag: 20 };
  assert.equal(vorkasseWahlMoeglich(w), true);
  assert.equal(vorkasseWahlMoeglich({ ...w, wahl: false }), false);
  assert.equal(vorkasseWahlMoeglich({ ...w, anbieterBereit: false }), false);
  assert.equal(vorkasseWahlMoeglich({ ...w, halle: false }), false);
  assert.equal(vorkasseWahlMoeglich({ ...w, betrag: null }), false);
});

test('Vorkasse für alle im Zeitraum: auch Mitglieder zahlen gleich online; außerhalb des Zeitraums und mit „nie“ nicht', async () => {
  // Erik hat „nie“ (Test „Kennzeichen je Person“), Anna ist Mitglied ohne Kennzeichen
  let r = await einstellen({ vorkasse: 'AUS', vorkasse_alle_von: tag(1), vorkasse_alle_bis: tag(-1) });
  assert.match(r.body.message, /„bis“ liegt vor „von“/);
  assert.equal((await einstellen({ vorkasse_alle_von: '1.1.2027' })).status, 400, 'Datum als JJJJ-MM-TT');
  assert.match((await einstellen({ vorkasse: 'AUS', sumup_aktiv: false, vorkasse_alle_von: tag(-1) })).body.message, /braucht einen eingeschalteten Anbieter/);
  // Zeitraum liegt in der Zukunft: heute gebucht → keine Vorkasse, auch wenn der Spieltermin im Zeitraum liegt
  r = await einstellen({ vorkasse: 'AUS', vorkasse_alle_von: tag(2), vorkasse_alle_bis: tag(20) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.cfg.vorkasse_alle_von, r.body.cfg.vorkasse_alle_bis], [tag(2), tag(20)]);
  assert.equal((await anna('POST', `${P}/pruefen`, buchung(tag(12), '18:00', '19:00'))).body.vorkasse, null, 'maßgeblich ist der Tag der Buchung');
  // Zeitraum gilt heute
  assert.equal((await einstellen({ vorkasse_alle_von: tag(-1), vorkasse_alle_bis: tag(1) })).status, 200);
  r = await anna('POST', `${P}/pruefen`, buchung(tag(12), '18:00', '19:00'));
  assert.deepEqual([r.body.fehler, r.body.vorkasse, r.body.vorkasse_wahl], [null, { minuten: 30, mahnung: null }, null], 'Mitglied im Zeitraum');
  assert.equal((await erik('POST', `${P}/pruefen`, buchung(tag(12), '19:00', '20:00'))).body.vorkasse, null, '„nie Vorkasse“ bleibt ausgenommen');
  r = await anna('POST', `${P}/buchungen`, buchung(tag(12), '18:00', '19:00'));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /vorläufig reserviert/);
  const v = await vorkasse(r.body.bid);
  assert.deepEqual([v.status, v.freiwillig, v.adrnr], ['OFFEN', false, ANNA]);
  // nur „von“: ohne Ende; beide leer: aus
  assert.equal((await einstellen({ vorkasse_alle_von: tag(-3), vorkasse_alle_bis: null })).status, 200);
  assert.ok((await anna('POST', `${P}/pruefen`, buchung(tag(12), '20:00', '21:00'))).body.vorkasse, 'nur „von“ gilt ohne Ende');
  r = await einstellen({ vorkasse_alle_von: '', vorkasse_alle_bis: '' });
  assert.deepEqual([r.status, r.body.cfg.vorkasse_alle_von, r.body.cfg.vorkasse_alle_bis], [200, null, null]);
  assert.equal((await anna('POST', `${P}/pruefen`, buchung(tag(12), '20:00', '21:00'))).body.vorkasse, null, 'Zeitraum geleert: wieder auf Rechnung');
});

test('Gleich online bezahlen als Option: Wahl im Buchungsdialog, ohne Wahl auf Rechnung, mit Wahl Vorkasse bis zur Zahlung', async () => {
  assert.equal((await anna('POST', `${P}/pruefen`, buchung(tag(13), '16:00', '17:00'))).body.vorkasse_wahl, null, 'Vorgabe: nicht angeboten');
  // nicht angeboten: der Wunsch wird ignoriert, die Buchung gilt sofort
  let r = await anna('POST', `${P}/buchungen`, { ...buchung(tag(13), '16:00', '17:00'), online_zahlen: true });
  assert.deepEqual([r.status, r.body.vorkasse], [200, null]);
  r = await einstellen({ vorkasse: 'AUS', vorkasse_wahl: true });
  assert.deepEqual([r.status, r.body.cfg.vorkasse_wahl], [200, true]);
  r = await anna('POST', `${P}/pruefen`, buchung(tag(13), '17:00', '18:00'));
  assert.deepEqual([r.body.vorkasse, r.body.vorkasse_wahl], [null, { minuten: 30 }]);
  assert.deepEqual((await erik('POST', `${P}/pruefen`, buchung(tag(13), '17:00', '18:00'))).body.vorkasse_wahl, { minuten: 30 }, 'auch mit „nie Vorkasse“ wählbar');
  // ohne Wahl: wie bisher auf Rechnung
  r = await anna('POST', `${P}/buchungen`, buchung(tag(13), '17:00', '18:00'));
  assert.deepEqual([r.status, r.body.vorkasse], [200, null]);
  // mit Wahl: vorläufig reserviert, freiwillig, mit der Zahlung bezahlt und abgerechnet
  r = await anna('POST', `${P}/buchungen`, { ...buchung(tag(13), '18:00', '19:00'), online_zahlen: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bid = r.body.bid;
  assert.deepEqual([r.body.vorkasse.status, r.body.vorkasse.freiwillig, r.body.vorkasse.betrag], ['OFFEN', true, 20]);
  assert.equal((await vorkasse(bid)).freiwillig, true);
  assert.ok((await admin('GET', `${Z}/vorkasse`)).body.liste.find((x: any) => x.bid === bid).freiwillig, 'Übersicht kennzeichnet „freiwillig“');
  r = await anna('POST', `${Z}/start`, { ziel: 'BUCHUNG', bezug: bid, anbieter: 'SUMUP' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.url.split('/').pop();
  sumup.set(id, { status: 'PAID', amount: 20 });
  await fremd('POST', `${Z}/webhook/sumup`, { id }, { ohneKopf: true });
  const v = await vorkasse(bid);
  assert.equal(v.status, 'BEZAHLT');
  const [k] = await sql`select status, adrnr from tco.rgkopf where rgnr_txt = ${v.rgnr_txt}`;
  assert.deepEqual([k.status, k.adrnr], ['4', ANNA]);
  assert.equal((await bookings(bid)).assigned, 'Y');
  // Pflicht geht vor: im Zeitraum „für alle“ gibt es nichts zu wählen
  assert.equal((await einstellen({ vorkasse_alle_von: tag(0), vorkasse_alle_bis: tag(0) })).status, 200);
  r = await anna('POST', `${P}/pruefen`, buchung(tag(13), '19:00', '20:00'));
  assert.deepEqual([r.body.vorkasse, r.body.vorkasse_wahl], [{ minuten: 30, mahnung: null }, null]);
  assert.equal((await einstellen({ vorkasse_alle_von: null, vorkasse_alle_bis: null, vorkasse_wahl: false })).status, 200);
});

// ---- SumUp meldet „fehlgeschlagen“ schon nach einem abgelehnten Versuch; auf derselben Bezahlseite geht es danach weiter (27.12.2026)
const sumupSetzen = async (id: string, status: string) => {
  sumup.set(id, { status, amount: sumup.get(id)!.amount });
  await fremd('POST', `${Z}/webhook/sumup`, { id }, { ohneKopf: true });
};
const zahlungVon = async (id: string) => (await sql`select id, status, bezug, klaerung, fehler, internenr from tco.oz_zahlungen where extern_id = ${id}`)[0];
const bezahlseite = async (bid: string) => (await paula('POST', `${Z}/start`, { ziel: 'BUCHUNG', bezug: bid, anbieter: 'SUMUP' })).body.url.split('/').pop() as string;
/** Buchung mit fehlgeschlagener Zahlung, deren Bezahlseite und Frist abgelaufen sind → freigegeben */
async function verfallenNachFehlversuch(n: number, von: string, bis: string) {
  const bid = (await paula('POST', `${P}/buchungen`, buchung(tag(n), von, bis))).body.bid as string;
  const id = await bezahlseite(bid);
  await sql`update tco.oz_zahlungen set angelegt_am = now() - interval '40 minutes' where extern_id = ${id}`;
  await sumupSetzen(id, 'FAILED');
  assert.equal((await zahlungVon(id)).status, 'FEHLGESCHLAGEN', 'Bezahlseite abgelaufen: endgültig');
  await sql`update tco.platz_vorkasse set frist = now() - interval '1 minute' where bid = ${bid}`;
  assert.deepEqual(await vorkasseNachpruefen(), { freigegeben: 1 });
  return { bid, id };
}

test('Abgelehnter Zahlversuch ist nicht endgültig: Bezahlseite bleibt offen, der zweite Versuch zählt', async () => {
  const r = await admin('PUT', `${Z}/einstellungen`, { sumup_aktiv: true, paypal_aktiv: false, konto_sumup: '1361', konto_paypal: null, rechnung: true, gutschein: false, veranstaltung: true,
    gutschein_min: 10, gutschein_max: 300, vorkasse: 'EXTERN', vorkasse_minuten: 30 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bid = (await paula('POST', `${P}/buchungen`, buchung(tag(8), '08:00', '09:00'))).body.bid;
  const id = await bezahlseite(bid);
  await sumupSetzen(id, 'FAILED');
  let z = await zahlungVon(id);
  assert.equal(z.status, 'OFFEN');
  assert.match(z.fehler, /Zahlversuch wurde abgelehnt/);
  assert.equal(await bezahlseite(bid), id, '„Jetzt bezahlen“ führt auf dieselbe Bezahlseite');
  // Frist um, Bezahlseite noch gültig: weder der Kalender noch der Job geben die Stunde frei
  await sql`update tco.platz_vorkasse set frist = now() - interval '1 minute' where bid = ${bid}`;
  await anna('GET', `${P}/tag?datum=${tag(8)}`);
  assert.deepEqual(await vorkasseNachpruefen(), { freigegeben: 0 });
  await sumupSetzen(id, 'PAID');
  z = await zahlungVon(id);
  assert.deepEqual([z.status, z.klaerung, z.fehler], ['BEZAHLT', null, null]);
  assert.deepEqual([(await vorkasse(bid)).status, (await bookings(bid)).assigned], ['BEZAHLT', 'Y']);
});

test('Schon abgeschriebene Zahlung kommt doch an: Der Job fasst nach; neu gebuchte und bestätigte Stunde wird damit bezahlt', async () => {
  const { bid: alt, id } = await verfallenNachFehlversuch(8, '10:00', '11:00');
  const neu = (await paula('POST', `${P}/buchungen`, buchung(tag(8), '10:00', '11:00'))).body.bid;
  assert.equal((await admin('POST', `${Z}/vorkasse/${neu}/bestaetigen`, { bemerkung: 'SumUp, siehe Zahlungen' })).status, 200);
  sumup.set(id, { status: 'PAID', amount: 20 });
  // höchstens stündlich
  const { offeneNachpruefen } = await import('../../modules/tco/server/zahlung/logik.js');
  await offeneNachpruefen();
  assert.equal((await zahlungVon(id)).status, 'FEHLGESCHLAGEN');
  await sql`update tco.oz_zahlungen set geprueft_am = now() - interval '2 hours' where extern_id = ${id}`;
  mails = [];
  await offeneNachpruefen();
  const z = await zahlungVon(id);
  assert.deepEqual([z.status, z.klaerung, z.bezug], ['BEZAHLT', null, neu]);
  assert.ok(z.internenr, 'in FI gebucht');
  const v = await vorkasse(neu);
  assert.deepEqual([v.status, (await bookings(neu)).assigned], ['BEZAHLT', 'Y'], 'nicht noch einmal abrechenbar');
  assert.equal((await sql`select status from tco.rgkopf where rgnr_txt = ${v.rgnr_txt}`)[0].status, '4');
  assert.equal((await vorkasse(alt)).status, 'VERFALLEN');
  assert.ok(await mailAn('vk-paula@example.org', /^Zahlung erhalten – Platz gebucht/));
  assert.ok(!mails.some((m) => /verfallen/.test(m.betreff)), 'keine Absage');
  // Detail der Buchung in der Platzverwaltung
  const d = (await admin('GET', `${P}/admin/buchung/${neu}?datum=${tag(8)}`)).body;
  assert.deepEqual([d.vorkasse.status, d.vorkasse.zahlung.status, d.vorkasse.zahlung.transaktion], ['BEZAHLT', 'BEZAHLT', `TX-${id}`]);
});

test('Neu gebuchte Stunde mit eigener Bezahlseite: die alte Zahlung gilt, die zweite Bezahlseite wird beendet („Prüfen“ von Hand)', async () => {
  const { id } = await verfallenNachFehlversuch(8, '12:00', '13:00');
  const neu = (await paula('POST', `${P}/buchungen`, buchung(tag(8), '12:00', '13:00'))).body.bid;
  const id2 = await bezahlseite(neu);
  sumup.set(id, { status: 'PAID', amount: 20 });
  const r = await admin('POST', `${Z}/${(await zahlungVon(id)).id}/pruefen`, {});
  assert.match(r.body.text, /bezahlt \(Rechnung/);
  assert.equal((await vorkasse(neu)).status, 'BEZAHLT');
  assert.deepEqual([(await zahlungVon(id2)).status, sumup.get(id2)!.status], ['ABGEBROCHEN', 'DELETED']);
});

test('Ohne neue Buchung: Klärungsfall; trägt die Platzverwaltung die Stunde nach, verbucht „Erneut verbuchen“ sie', async () => {
  const { bid: alt, id } = await verfallenNachFehlversuch(8, '14:00', '15:00');
  await sumupSetzen(id, 'PAID');
  const z = await zahlungVon(id);
  assert.match(z.klaerung, /schon „nicht bezahlt – freigegeben“/);
  // von der Platzverwaltung für dieselbe Person eingetragen (ohne Vorkasse)
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, platz, kunde, benutzer_id, status, preis, quelle, erstellt)
            select 'NACHTRAG1', datum, time_start, time_ende, platz, kunde, benutzer_id, '1', preis, quelle, erstellt from tco.bookings where bid = ${alt}`;
  const r = await admin('POST', `${Z}/${z.id}/verbuchen`, {});
  assert.equal(r.body.verbucht, true, JSON.stringify(r.body));
  assert.deepEqual([(await vorkasse('NACHTRAG1')).status, (await bookings('NACHTRAG1')).assigned], ['BEZAHLT', 'Y']);
});
