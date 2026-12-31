/**
 * Integrationstest „Online-Zahlung“ (SumUp, PayPal) mit aufgezeichneten Antworten der Anbieter (kein Netz):
 * Hallenrechnung bezahlen (Webhook als Anstoß, Betragsprüfung, FI-Buchung, Rechnung „bezahlt“), Teilnahmegebühr über PayPal
 * (Rücksprung, Einziehen, Forderung „bezahlt“ ohne vorheriges Stellen), Zehnerkarte kaufen und verschenken (Code und PDF für
 * den Käufer, Buchung auf das Erlöskonto des Produkts), Abbruch, Klärungsfall bei doppelter Zahlung, Einstellungen und Rechte,
 * App „Zahlungen“ (SumUp-Historie seitenweise abholen und speichern, Abgleich mit Portal-Zahlungen und Thekenbelegen, Schlüssel nie an fremde Adressen).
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
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
const { abrufUmleiten } = await import('../../modules/tco/server/zahlung/anbieter.js');
const { offeneNachpruefen } = await import('../../modules/tco/server/zahlung/logik.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown, o: { ohneKopf?: boolean } = {}) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: o.ohneKopf ? {} : { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, headers: res.headers, roh: res.rawPayload };
  };
}
type Client = ReturnType<typeof client>;
const admin = client();
const fremd = client();
let gustav: Client;
const Z = '/api/m/tco/zahlung';
const GUSTAV = '0000000881';
const J = new Date().getFullYear();
const RG = `${J}_951`, RG2 = `${J}_952`;

// ---- Anbieter-Attrappe: SumUp-Checkouts und PayPal-Bestellungen im Speicher
const sumup = new Map<string, { status: string; amount: number }>();
const paypal = new Map<string, { status: string; value: string; capture?: string }>();
let nr = 0;
/** Transaktionshistorie des SumUp-Kontos (zwei Seiten); `fremdeSeite` = nächste Seite zeigt auf einen fremden Rechner */
let historie: { seite1: unknown[]; seite2: unknown[]; fremdeSeite?: boolean; aufrufe: string[] } = { seite1: [], seite2: [], aufrufe: [] };
const antwort = (json: unknown, status = 200) => ({ status, text: async () => JSON.stringify(json) });
abrufUmleiten(async (u, init) => {
  const body = init.body?.startsWith('{') ? JSON.parse(init.body) : null;
  if (u === 'https://api.sumup.com/v0.1/checkouts' && init.method === 'POST') {
    const id = `chk-${++nr}`;
    sumup.set(id, { status: 'PENDING', amount: body.amount });
    return antwort({ id, status: 'PENDING', hosted_checkout_url: `https://checkout.sumup.com/pay/${id}` });
  }
  if (u.startsWith('https://api.sumup.com/v2.1/merchants/MC1/transactions/history')) {
    historie.aufrufe.push(u);
    if (!u.includes('oldest_ref=')) {
      const next = historie.fremdeSeite ? 'https://boese.example/v2.1/x?oldest_ref=2' : '?limit=100&order=descending&oldest_ref=2';
      return antwort({ items: historie.seite1, links: [{ rel: 'next', href: next }] });
    }
    return antwort({ items: historie.seite2, links: [] });
  }
  let m = /\/v0\.1\/checkouts\/([^/]+)$/.exec(u);
  if (m) {
    const c = sumup.get(m[1]);
    return c ? antwort({ id: m[1], status: c.status, amount: c.amount, currency: 'EUR', transactions: c.status === 'PAID' ? [{ status: 'SUCCESSFUL', transaction_code: `TX-${m[1]}` }] : [] }) : antwort({ message: 'not found' }, 404);
  }
  if (u.endsWith('/v1/oauth2/token')) return antwort({ access_token: 'AT', expires_in: 3600 });
  if (u.endsWith('/v2/checkout/orders') && init.method === 'POST') {
    const id = `ORD-${++nr}`;
    paypal.set(id, { status: 'PAYER_ACTION_REQUIRED', value: body.purchase_units[0].amount.value });
    return antwort({ id, status: 'PAYER_ACTION_REQUIRED', links: [{ rel: 'payer-action', href: `https://www.sandbox.paypal.com/checkoutnow?token=${id}` }] });
  }
  m = /\/v2\/checkout\/orders\/([^/]+)(\/capture)?$/.exec(u);
  if (m) {
    const o = paypal.get(m[1])!;
    if (m[2]) { if (o.status === 'APPROVED') { o.status = 'COMPLETED'; o.capture = `CAP-${m[1]}`; } }
    const units = o.capture ? [{ payments: { captures: [{ id: o.capture, status: 'COMPLETED', amount: { currency_code: 'EUR', value: o.value } }] } }] : [{ amount: { currency_code: 'EUR', value: o.value } }];
    return antwort({ id: m[1], status: o.status, purchase_units: units });
  }
  throw new Error(`unerwarteter Aufruf ${init.method} ${u}`);
});

async function anmelden(name: string) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}
const zahlung = async (id: string) => (await sql`select * from tco.oz_zahlungen where extern_id = ${id}`)[0];
const tokenAus = (z: Record<string, any>) => z.token as string;

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into core.settings (key, value) values ('portal.url', ${sql.json('https://portal.test')}) on conflict (key) do update set value = excluded.value`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values (${GUSTAV}, 'Gustav', 'Online', '2020-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr) values (${GUSTAV}) on conflict do nothing`;
  assert.equal((await admin('POST', '/api/admin/users', { username: 'oz-gustav', displayName: 'oz-gustav', password: 'start-passwort', roles: ['MITGLIED'] })).status, 200);
  await sql`insert into tco.mitglied_benutzer (benutzer_id, adrnr) select id, ${GUSTAV} from core.users where username = 'oz-gustav'`;
  gustav = await anmelden('oz-gustav');
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1361', 'SumUp online', 'BK'), ('1362', 'PayPal', 'BK'), ('8003', 'Hallenmiete', null),
              ('8011', 'Gutscheine', null), ('8012', 'Zehnerkarten', null), ('8200', 'Veranstaltungen', null) on conflict do nothing`;
  await sql`update tco.gs_cfg set konto = '8011' where id = 1`;
  await sql`update tco.produkte set erloeskonto = '8012' where prod_key = (select zehnerkarte_prod_key from tco.gs_cfg where id = 1)`;
  // zwei gestellte Hallenrechnungen von Gustav
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, waers, status, angelegt_am, versendet, adrnr) values
              (${RG}, ${J}, 951, 'GUSTAV ONLINE', 50, 'EUR', '3', current_date, current_date, ${GUSTAV}),
              (${RG2}, ${J}, 952, 'GUSTAV ONLINE', 20, 'EUR', '3', current_date, current_date, ${GUSTAV})`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, time_start, time_ende, dauer, prod_key, preis) values
              (${RG}, 1, 'OZ1', ${`${J - 1}-11-10`}, '18:00', '19:00', '60', '005', 50), (${RG2}, 1, 'OZ2', ${`${J - 1}-11-11`}, '18:00', '19:00', '60', '005', 20)`;
});
after(async () => { abrufUmleiten(null); await app?.close(); await sql.end(); });

test('Einstellungen: nur mit Recht, Verrechnungskonto Pflicht, ohne Zugangsdaten kein Angebot', async () => {
  assert.equal((await gustav('GET', `${Z}/einstellungen`)).status, 403);
  assert.deepEqual((await gustav('GET', `${Z}/angebot`)).body.RECHNUNG, [], 'aus: kein „Jetzt bezahlen“');
  const cfg = { sumup_aktiv: true, paypal_aktiv: true, konto_sumup: null, konto_paypal: '1362', rechnung: true, gutschein: true, veranstaltung: true, gutschein_min: 10, gutschein_max: 300 };
  let r = await admin('PUT', `${Z}/einstellungen`, cfg);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /SumUp das Verrechnungskonto/);
  assert.match((await admin('PUT', `${Z}/einstellungen`, { ...cfg, konto_sumup: '8003' })).body.message, /darf nicht das Erlöskonto Hallenmiete/);
  assert.equal((await admin('PUT', `${Z}/einstellungen`, { ...cfg, konto_sumup: '1362' })).status, 200, 'SumUp und PayPal dürfen sich das Verrechnungskonto teilen');
  assert.match((await admin('PUT', `${Z}/einstellungen`, { ...cfg, konto_sumup: '9999' })).body.message, /Kontenstamm/);
  r = await admin('PUT', `${Z}/einstellungen`, { ...cfg, konto_sumup: '1361' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.anbieter.map((a: any) => [a.anbieter, a.zugang, a.webhook]),
    [['SUMUP', false, 'https://portal.test/api/m/tco/zahlung/webhook/sumup'], ['PAYPAL', false, 'https://portal.test/api/m/tco/zahlung/webhook/paypal']]);
  assert.deepEqual((await gustav('GET', `${Z}/angebot`)).body.RECHNUNG, [], 'ohne Zugangsdaten noch nicht');
  await sql`insert into core.verbindungen (id, url, auth_art, auth_user, header_name, geheimnis, einstellungen) values
              ('tco.sumup', '', 'header', null, 'Authorization', 'sup_sk_test', ${sql.json({ merchant_code: 'MC1' })}),
              ('tco.paypal', 'https://api-m.sandbox.paypal.com', 'basic', 'cid', null, 'sec', '{}')`;
  verbindungenCacheLeeren();
  const a = (await gustav('GET', `${Z}/angebot`)).body;
  assert.deepEqual([a.RECHNUNG, a.VERANSTALTUNG, a.GUTSCHEIN], [['SUMUP', 'PAYPAL'], ['SUMUP', 'PAYPAL'], ['SUMUP', 'PAYPAL']]);
  assert.equal((await admin('POST', `${Z}/einstellungen/test/PAYPAL`, {})).body.text, 'PayPal: Verbunden (Sandbox – Testmodus).');
});

test('Hallenrechnung über SumUp: eine Bezahlseite je Rechnung, Webhook nur als Anstoß, bezahlt erst mit dem richtigen Betrag', async () => {
  let r = await gustav('GET', '/api/m/tco/platz/rechnungen');
  assert.deepEqual(r.body.rechnungen.filter((x: any) => x.rgnr === RG).map((x: any) => x.online_offen), [50]);
  r = await gustav('POST', `${Z}/start`, { ziel: 'RECHNUNG', bezug: RG, anbieter: 'SUMUP' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.url, /^https:\/\/checkout\.sumup\.com\/pay\/chk-/);
  const id = r.body.url.split('/').pop();
  assert.equal((await gustav('POST', `${Z}/start`, { ziel: 'RECHNUNG', bezug: RG, anbieter: 'SUMUP' })).body.url, r.body.url, 'dieselbe Bezahlseite');
  assert.match((await gustav('POST', `${Z}/start`, { ziel: 'RECHNUNG', bezug: RG, anbieter: 'PAYPAL' })).body.message, /läuft bereits eine Zahlung über SumUp/);
  assert.equal((await fremd('POST', `${Z}/start`, { ziel: 'RECHNUNG', bezug: RG, anbieter: 'SUMUP' })).status, 401);
  let z = await zahlung(id);
  assert.deepEqual([z.status, Number(z.betrag), z.referenz, z.adrnr], ['OFFEN', 50, `TCO-OZ-${String(z.id).padStart(6, '0')}`, GUSTAV]);

  // Webhook ohne Sitzung und ohne CSRF-Kopf: noch nicht bezahlt → bleibt offen; ein erfundener Inhalt ändert nichts
  r = await fremd('POST', `${Z}/webhook/sumup`, { event_type: 'CHECKOUT_STATUS_CHANGED', id, status: 'PAID' }, { ohneKopf: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await zahlung(id)).status, 'OFFEN');
  // falscher Betrag beim Anbieter: nicht bezahlt, Fehler vermerkt
  sumup.set(id, { status: 'PAID', amount: 40 });
  await fremd('POST', `${Z}/webhook/sumup`, { id }, { ohneKopf: true });
  z = await zahlung(id);
  assert.deepEqual([z.status, z.fehler], ['OFFEN', 'Anbieter meldet 40.00 € statt 50.00 €']);
  sumup.set(id, { status: 'PAID', amount: 50 });
  await fremd('POST', `${Z}/webhook/sumup`, { id }, { ohneKopf: true });
  z = await zahlung(id);
  assert.deepEqual([z.status, z.fehler, z.transaktion, z.ergebnis, z.klaerung], ['BEZAHLT', null, `TX-${id}`, `Rechnung ${RG} bezahlt`, null]);
  const [k] = await sql`select status, bezahlt::text as bezahlt from tco.rgkopf where rgnr_txt = ${RG}`;
  assert.equal(k.status, '4');
  const fi = await sql`select konto, gkonto, soll::float8 as soll, haben::float8 as haben, rgnr_txt from tco.fibuchungen where internenr = ${z.internenr} order by konto`;
  assert.deepEqual(fi.map((x) => [x.konto, x.soll, x.haben, x.rgnr_txt]), [['1361', 50, 0, RG], ['8003', 0, 50, RG]]);
  // Rücksprung danach: Ergebnisseite ohne Namen und Codes
  r = await fremd('GET', `${Z}/zurueck/${tokenAus(z)}`);
  assert.equal(r.status, 302);
  assert.equal(r.headers.location, `https://portal.test/zahlung-ergebnis?t=${tokenAus(z)}`);
  r = await fremd('GET', `${Z}/ergebnis/${tokenAus(z)}`);
  assert.deepEqual([r.body.status, r.body.ergebnis, r.body.zurueck, JSON.stringify(r.body).includes('Gustav')], ['BEZAHLT', `Rechnung ${RG} bezahlt`, '/tco/platz-buchen?ansicht=meine&art=rechnung', false]);
  assert.match((await gustav('POST', `${Z}/start`, { ziel: 'RECHNUNG', bezug: RG, anbieter: 'SUMUP' })).body.message, /bereits bezahlt/);
  assert.equal((await gustav('GET', `${Z}/meine`)).body.zahlungen[0].status, 'BEZAHLT');
});

test('Doppelt bezahlt: Klärungsfall statt Buchung, steht im Arbeitsvorrat, lässt sich als geklärt vermerken', async () => {
  const r = await gustav('POST', `${Z}/start`, { ziel: 'RECHNUNG', bezug: RG2, anbieter: 'SUMUP' });
  const id = r.body.url.split('/').pop();
  // inzwischen per Überweisung bezahlt
  await sql`update tco.rgkopf set status = '4', bezahlt = current_date where rgnr_txt = ${RG2}`;
  sumup.set(id, { status: 'PAID', amount: 20 });
  const n = await offeneNachpruefen();
  assert.equal(n.geprueft, 0, 'der Job wartet zwei Minuten, bevor er nachprüft');
  await sql`update tco.oz_zahlungen set angelegt_am = now() - interval '5 minutes' where extern_id = ${id}`;
  assert.deepEqual(await offeneNachpruefen(), { geprueft: 1, bezahlt: 1, beendet: 0 });
  const z = await zahlung(id);
  assert.equal(z.status, 'BEZAHLT');
  assert.equal(z.internenr, null);
  assert.match(z.klaerung, /schon bezahlt – doppelt bezahlt/);
  const av = JSON.stringify((await admin('GET', '/api/arbeitsvorrat')).body);
  assert.ok(av.includes('"OZ_KLAEREN"') && av.includes('1 Online-Zahlung klären'), av.slice(0, 500));
  assert.deepEqual((await admin('GET', `${Z}/liste?status=KLAEREN`)).body.zahlungen.map((x: any) => x.referenz), [z.referenz]);
  assert.equal((await gustav('POST', `${Z}/${z.id}/geklaert`, {})).status, 403);
  assert.equal((await admin('POST', `${Z}/${z.id}/geklaert`, {})).status, 200);
  assert.deepEqual((await admin('GET', `${Z}/liste?status=KLAEREN`)).body.zahlungen, []);
});

test('Teilnahmegebühr über PayPal: Rücksprung zieht ein, Forderung „bezahlt“ ohne vorheriges Stellen; Abbruch', async () => {
  const [{ id: ev }] = await sql`insert into tco.kal_events (titel, kategorie, beginn, anmeldung, begleitung, gebuehr, gebuehr_konto)
                                  values ('Saisonabschluss', 'VERANSTALTUNG', ${`${J + 1}-06-01T18:00:00+02:00`}, true, true, 12, '8200') returning id`;
  assert.match((await gustav('POST', `${Z}/start`, { ziel: 'VERANSTALTUNG', bezug: String(ev), anbieter: 'PAYPAL' })).body.message, /zuerst zusagen/);
  await sql`insert into tco.kal_anmeldungen (event_id, adrnr, status, begleitung) values (${ev}, ${GUSTAV}, 'ZUSAGE', 1)`;
  // Abbruch auf der PayPal-Seite
  let r = await gustav('POST', `${Z}/start`, { ziel: 'VERANSTALTUNG', bezug: String(ev), anbieter: 'PAYPAL' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let order = new URL(r.body.url).searchParams.get('token')!;
  assert.equal(paypal.get(order)!.value, '24.00', '12 € je Person, eine Begleitperson');
  let z = await zahlung(order);
  await fremd('GET', `${Z}/zurueck/${tokenAus(z)}?abbruch=1`);
  assert.equal((await zahlung(order)).status, 'ABGEBROCHEN');
  // neuer Versuch, freigegeben → beim Rücksprung eingezogen
  r = await gustav('POST', `${Z}/start`, { ziel: 'VERANSTALTUNG', bezug: String(ev), anbieter: 'PAYPAL' });
  order = new URL(r.body.url).searchParams.get('token')!;
  paypal.get(order)!.status = 'APPROVED';
  z = await zahlung(order);
  await fremd('GET', `${Z}/zurueck/${tokenAus(z)}`);
  z = await zahlung(order);
  assert.deepEqual([z.status, z.transaktion, z.ergebnis], ['BEZAHLT', `CAP-${order}`, 'Teilnahmegebühr „Saisonabschluss“ bezahlt']);
  const [f] = await sql`select status, zahlweg, betrag::float8 as betrag, konto from tco.soll_forderungen where quelle = 'VERANSTALTUNG' and bezug = ${String(ev)} and adrnr = ${GUSTAV}`;
  assert.deepEqual([f.status, f.zahlweg, f.betrag, f.konto], ['BEZAHLT', 'ONLINE', 24, '8200']);
  const fi = await sql`select konto, soll::float8 as soll, haben::float8 as haben from tco.fibuchungen where internenr = ${z.internenr} order by konto`;
  assert.deepEqual(fi.map((x) => [x.konto, x.soll, x.haben]), [['1362', 24, 0], ['8200', 0, 24]]);
  assert.match((await gustav('POST', `${Z}/start`, { ziel: 'VERANSTALTUNG', bezug: String(ev), anbieter: 'SUMUP' })).body.message, /bereits bezahlt/);
  const d = (await gustav('GET', `/api/m/tco/kalender/${ev}`)).body;
  assert.equal(d.event.meine_gebuehr, 'BEZAHLT');
});

test('Zehnerkarte kaufen und verschenken: Preis aus dem Produkt, ausgestellt nach der Zahlung, Code und PDF für den Käufer', async () => {
  assert.match((await gustav('POST', `${Z}/start`, { ziel: 'GUTSCHEIN', anbieter: 'SUMUP', gutschein: { art: 'WERT', wert: 5 } })).body.message, /von 10 bis 300/);
  let r = await gustav('POST', `${Z}/start`, { ziel: 'GUTSCHEIN', anbieter: 'SUMUP', gutschein: { art: 'STUNDEN', fuer: 'Heidi', von: 'Gustav', widmung: 'Alles Gute!' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.url.split('/').pop();
  assert.equal(sumup.get(id)!.amount, 120);
  sumup.set(id, { status: 'PAID', amount: 120 });
  await fremd('POST', `${Z}/webhook/sumup`, { id }, { ohneKopf: true });
  const z = await zahlung(id);
  assert.equal(z.status, 'BEZAHLT', z.klaerung ?? z.fehler ?? '');
  assert.match(z.ergebnis, new RegExp(`^Zehnerkarte Z-${J}-\\d{3} ausgestellt$`));
  const [g] = await sql`select id, nummer, art, wert::float8 as wert, preis::float8 as preis, konto, zahlart, status, fuer, adrnr from tco.gs_gutscheine where id = ${z.daten.gutschein_id}`;
  assert.deepEqual([g.art, g.wert, g.preis, g.konto, g.zahlart, g.status, g.fuer, g.adrnr], ['STUNDEN', 10, 120, '8012', 'ONLINE', 'AUSGESTELLT', 'Heidi', null]);
  const fi = await sql`select konto, soll::float8 as soll, haben::float8 as haben from tco.fibuchungen where internenr = ${z.internenr} order by konto`;
  assert.deepEqual(fi.map((x) => [x.konto, x.soll, x.haben]), [['1361', 120, 0], ['8012', 0, 120]]);
  // der Käufer sieht Code und PDF; die Zahlung lässt sich in der Verwaltung nicht „bar“ umschreiben
  const m = (await gustav('GET', '/api/m/tco/gutscheine/meine')).body;
  assert.deepEqual(m.gekauft.map((x: any) => [x.nummer, !!x.code, x.zahlart]), [[g.nummer, true, 'ONLINE']]);
  assert.equal(m.zehnerkarte_preis, 120);
  const pdf = await gustav('GET', `/api/m/tco/gutscheine/meine/${g.id}/pdf`);
  assert.equal(pdf.roh.subarray(0, 4).toString(), '%PDF');
  assert.match((await admin('POST', `/api/m/tco/gutscheine/${g.id}/zahlung`, { bezahlt_am: null, zahlart: null })).body.message, /online bezahlt/);

  // Wertgutschein für sich selbst: gleich eingelöst
  r = await gustav('POST', `${Z}/start`, { ziel: 'GUTSCHEIN', anbieter: 'PAYPAL', gutschein: { art: 'WERT', wert: 25, fuer_mich: true } });
  const order = new URL(r.body.url).searchParams.get('token')!;
  paypal.get(order)!.status = 'APPROVED';
  await fremd('POST', `${Z}/webhook/paypal`, { event_type: 'CHECKOUT.ORDER.APPROVED', resource: { id: order } }, { ohneKopf: true });
  const z2 = await zahlung(order);
  assert.equal(z2.status, 'BEZAHLT');
  const [g2] = await sql`select art, wert::float8 as wert, konto, status, adrnr from tco.gs_gutscheine where id = ${z2.daten.gutschein_id}`;
  assert.deepEqual([g2.art, g2.wert, g2.konto, g2.status, g2.adrnr], ['WERT', 25, '8011', 'EINGELOEST', GUSTAV]);
  assert.ok((await gustav('GET', '/api/m/tco/gutscheine/meine')).body.gutscheine.some((x: any) => x.art === 'WERT' && x.rest === 25));
});

test('App Zahlungen: SumUp seitenweise abholen und speichern, Zeitraum in deutscher Zeit, Abgleich mit Portal-Zahlung und Thekenbeleg, CSV', async () => {
  const [bezahlt] = await sql`select referenz, transaktion from tco.oz_zahlungen where anbieter = 'SUMUP' and status = 'BEZAHLT' and transaktion is not null order by id limit 1`;
  assert.ok(bezahlt, 'aus den Tests davor gibt es eine bezahlte SumUp-Zahlung');
  historie = {
    seite1: [
      { id: 'a', transaction_code: bezahlt.transaktion, amount: 50, currency: 'EUR', timestamp: '2026-03-10T09:00:00Z', status: 'SUCCESSFUL', type: 'PAYMENT', payment_type: 'ECOM', card_type: 'VISA' },
      { id: 'b', transaction_code: 'TERM-1', amount: 12.5, currency: 'EUR', timestamp: '2026-03-09T23:30:00Z', status: 'SUCCESSFUL', type: 'PAYMENT', payment_type: 'POS', user: 'kasse@tc' },
    ],
    seite2: [
      { id: 'c', transaction_code: 'TERM-2', amount: 5, currency: 'EUR', timestamp: '2026-03-08T10:00:00Z', status: 'SUCCESSFUL', type: 'REFUND', payment_type: 'POS' },
      { id: 'd', transaction_code: 'TERM-3', amount: 7, currency: 'EUR', timestamp: '2026-03-08T11:00:00Z', status: 'FAILED', type: 'PAYMENT', payment_type: 'POS' },
      { id: 'e', transaction_code: 'ALT', amount: 99, currency: 'EUR', timestamp: '2026-03-01T22:30:00Z', status: 'SUCCESSFUL', type: 'PAYMENT', payment_type: 'POS' },
    ],
    aufrufe: [],
  };
  assert.equal((await gustav('GET', `${Z}/alle`)).status, 403, 'nur mit Recht „Online-Zahlungen ansehen“');
  assert.equal((await gustav('POST', `${Z}/alle/abholen`, { von: '2026-03-02', bis: '2026-03-10' })).status, 403);
  assert.match((await admin('GET', `${Z}/alle?von=2026-03-10&bis=2026-03-01`)).body.message, /nach „Bis“/);
  assert.match((await admin('POST', `${Z}/alle/abholen`, { von: '2024-01-01', bis: '2026-03-01' })).body.message, /ein Jahr/);

  // Thekenbeleg „Karte“ über 12,50 € am 10.03. (passt zur Terminalzahlung TERM-1) und einer ohne Gegenstück
  await sql`insert into tco.vz_belege (rgnr, art, gast_name, datum, status, betrag, zahlart, bezahlt_am) values
              ('VZG-T-1', 'GAST', 'Gast Karte', '2026-03-10', 'BEZAHLT', 12.5, 'KARTE', '2026-03-10'),
              ('VZG-T-2', 'GAST', 'Gast Fehlt', '2026-03-09', 'BEZAHLT', 8, 'KARTE', '2026-03-09')`;

  const r = await admin('POST', `${Z}/alle/abholen`, { von: '2026-03-02', bis: '2026-03-10' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(historie.aufrufe.length, 2, 'zweite Seite über links[rel=next]');
  assert.match(historie.aufrufe[0], /oldest_time=2026-03-01T00%3A00%3A00Z/);
  assert.match(r.body.text, /5 Transaktionen abgeholt, 5 neu/);
  assert.equal((await sql`select count(*)::int as n from tco.su_transaktionen`)[0].n, 5, 'gespeichert');

  // gespeichert: ohne neuen Abruf bei SumUp lesbar; 22:30 UTC am 01.03. ist in Deutschland noch der 01.03. → außerhalb
  historie.aufrufe = [];
  const l = await admin('GET', `${Z}/alle?von=2026-03-02&bis=2026-03-10`);
  assert.equal(historie.aufrufe.length, 0, 'Anzeige fragt SumUp nicht');
  const su = l.body.zeilen.filter((t: any) => t.quelle === 'SUMUP');
  assert.deepEqual(su.map((t: any) => t.code), [bezahlt.transaktion, 'TERM-1', 'TERM-3', 'TERM-2']);
  const nach = (c: string) => su.find((t: any) => t.code === c);
  assert.deepEqual([nach(bezahlt.transaktion).beleg, nach(bezahlt.transaktion).abgleich], [bezahlt.referenz, 'ZUGEORDNET']);
  assert.deepEqual([nach('TERM-1').beleg, nach('TERM-1').abgleich, nach('TERM-1').weg_text], ['VZG-T-1', 'ZUGEORDNET', 'Kartenterminal']);
  assert.deepEqual([nach('TERM-2').betrag, nach('TERM-2').art_text, nach('TERM-2').abgleich], [-5, 'Erstattung', 'NUR_SUMUP']);
  assert.deepEqual([nach('TERM-3').status_text, nach('TERM-3').abgleich], ['fehlgeschlagen', 'OHNE']);
  const fehlt = l.body.zeilen.find((t: any) => t.beleg === 'VZG-T-2');
  assert.deepEqual([fehlt.quelle, fehlt.abgleich], ['THEKE', 'NUR_PORTAL']);
  assert.equal(l.body.summen.erstattet, 5);
  assert.ok(l.body.abholung?.am, 'Zeitpunkt der letzten Abholung');

  // erneut abholen: Erstattung jetzt fehlgeschlagen → nur der Stand ändert sich, nichts doppelt
  (historie.seite2[0] as any).status = 'FAILED';
  const r2 = await admin('POST', `${Z}/alle/abholen`, { von: '2026-03-02', bis: '2026-03-10' });
  assert.match(r2.body.text, /0 neu, 1 mit neuem Stand/);
  assert.equal((await sql`select status from tco.su_transaktionen where code = 'TERM-2'`)[0].status, 'FAILED');

  const csv = await admin('GET', `${Z}/alle.csv?von=2026-03-02&bis=2026-03-10`);
  assert.match(String(csv.headers['content-type']), /text\/csv/);
  assert.match(csv.body, /VZG-T-1/);
  assert.match(csv.body, /12,50/);

  // nächste Seite auf fremdem Rechner: nicht abrufen (der Schlüssel bleibt bei SumUp)
  historie = { ...historie, fremdeSeite: true, aufrufe: [] };
  await admin('POST', `${Z}/alle/abholen`, { von: '2026-03-02', bis: '2026-03-10' });
  assert.equal(historie.aufrufe.length, 1);
  assert.ok(historie.aufrufe.every((u) => u.startsWith('https://api.sumup.com/')));
});

test('Onlinezahlungen: eine Liste, Klärfälle zuordnen, abhaken und zurücknehmen; Rechte', async () => {
  assert.equal((await gustav('GET', `${Z}/vorgaenge?von=2026-03-02&bis=2026-03-10`)).status, 403);
  assert.equal((await gustav('POST', `${Z}/klaerung/erledigen`, { zeile: 'vz-VZG-T-2', grund: 'x' })).status, 403);
  await sql`insert into tco.su_transaktionen (id, code, zeitpunkt, betrag, waehrung, status, art, weg)
            values ('hand1', 'HAND-1', '2026-03-11T17:00:00Z', 8, 'EUR', 'SUCCESSFUL', 'PAYMENT', 'POS')`;
  const lies = async () => (await admin('GET', `${Z}/vorgaenge?von=2026-04-01&bis=2026-04-02`)).body;
  let l = await lies();
  assert.equal(l.admin, true);
  const karte = () => l.vorgaenge.find((v: any) => v.code === 'HAND-1');
  const beleg = () => l.vorgaenge.find((v: any) => v.beleg === 'VZG-T-2' && v.code !== 'HAND-1');
  assert.deepEqual([karte().stand, karte().kandidaten[0].beleg], ['KLAEREN', 'VZG-T-2'], 'zu klären steht auch außerhalb des Zeitraums da');
  const zeile = karte().id;

  assert.match((await admin('POST', `${Z}/klaerung/zuordnen`, { zeile, beleg: 'VZG-T-1' })).body.message, /nicht \(mehr\) zu klären/);
  let r = await admin('POST', `${Z}/klaerung/zuordnen`, { zeile, beleg: 'VZG-T-2' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  l = await lies();
  assert.equal(karte(), undefined, 'erledigt und außerhalb des Zeitraums');
  assert.equal(beleg(), undefined, 'der Thekenbeleg gehört jetzt zur Kartenzahlung');
  assert.ok((await admin('POST', `${Z}/klaerung/zuordnen`, { zeile, beleg: 'VZG-T-2' })).status >= 400, 'nicht zweimal');
  assert.equal((await admin('POST', `${Z}/klaerung/zuruecknehmen`, { zeile })).status, 200);

  l = await lies();
  assert.equal((await admin('POST', `${Z}/klaerung/erledigen`, { zeile: beleg().id, grund: ' ' })).status, 400, 'Grund ist Pflicht');
  r = await admin('POST', `${Z}/klaerung/erledigen`, { zeile: beleg().id, grund: 'war bar' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = beleg().id;
  l = await lies();
  assert.equal(beleg(), undefined);
  assert.equal((await admin('POST', `${Z}/klaerung/zuruecknehmen`, { zeile: id })).status, 200);
  await sql`delete from tco.su_transaktionen where id = 'hand1'`;

  const a = (await admin('GET', `${Z}/auswertung?von=2026&bis=2026&gruppe=theke`)).body.jahre[0];
  assert.equal(a.gruppen.halle, 0);
  assert.ok(a.gruppen.theke > 0);
});

test('Kontakt zur Zahlung: Mitglied und Hallenkunde, nur mit dem Recht der pflegenden App', async () => {
  await sql`update tco.mitglieder set telefon6 = '0171 2345678', email = 'gustav@example.org' where adrnr = ${GUSTAV}`;
  await sql`insert into tco.kunden (zuid, zalias, vorname, nachname, telefonnummer) values ('7718', 'ep3-7718', 'Michael', 'Muster', '0160 1234567')`;
  await sql`insert into tco.platz_vorkasse (bid, datum, adrnr, kunde, betrag, frist) values ('K-1', '2027-01-01', '9900007718', 'MICHAEL MUSTER', 24, now() + interval '1 hour')`;
  const v = (await admin('GET', `${Z}/vorgaenge?von=2026-01-01&bis=2026-12-31`)).body.vorgaenge;
  assert.equal(v.find((x: any) => x.id === 'vk-K-1').adrnr, '9900007718');
  assert.ok(v.some((x: any) => x.beleg?.startsWith('TCO-OZ-') && x.adrnr === GUSTAV), 'Online-Zahlung kennt die Person');

  let r = await admin('GET', `${Z}/kontakt/9900007718`);
  assert.deepEqual([r.status, r.body.art, r.body.name, r.body.kontakt.mobil], [200, 'KUNDE', 'Michael Muster', '491601234567']);
  r = await admin('GET', `${Z}/kontakt/${GUSTAV}`);
  assert.deepEqual([r.body.art, r.body.kontakt.email, r.body.kontakt.mobil, r.body.unzustellbar], ['MITGLIED', 'gustav@example.org', '491712345678', false]);
  assert.equal((await admin('GET', `${Z}/kontakt/9900009999`)).status, 404);
  assert.equal((await gustav('GET', `${Z}/kontakt/9900007718`)).status, 403);

  // Onlinezahlungen allein genügt nicht: die Kontaktdaten gehören zu Mitglieder bzw. Rechnungen verwalten
  const [rolle] = await sql`insert into core.roles (id, name) values ('test-nur-oz', 'Nur Onlinezahlungen') returning id`;
  await sql`insert into core.role_permissions (role_id, permission) values (${rolle.id}, 'tco.onlinezahlung:display')`;
  await sql`insert into core.user_roles (user_id, role_id) select id, ${rolle.id} from core.users where username = 'oz-gustav'`;
  assert.equal((await gustav('GET', `${Z}/vorgaenge?von=2026-01-01&bis=2026-01-02`)).status, 200);
  assert.equal((await gustav('GET', `${Z}/kontakt/9900007718`)).status, 403);
  assert.equal((await gustav('GET', `${Z}/kontakt/${GUSTAV}`)).status, 403);
  await sql`delete from core.roles where id = ${rolle.id}`;
  await sql`delete from tco.platz_vorkasse where bid = 'K-1'`;
  await sql`delete from tco.kunden where zuid = '7718'`;
});

test('App Zahlungsauswertung: mehrere Jahre aus den gespeicherten Daten, ohne SumUp-Abruf, Rechte und Grenzen', async () => {
  historie = { ...historie, fremdeSeite: false, aufrufe: [] };
  assert.equal((await gustav('GET', `${Z}/auswertung`)).status, 403, 'nur mit Recht „Online-Zahlungen ansehen“');
  assert.match((await admin('GET', `${Z}/auswertung?von=2026&bis=2025`)).body.message, /nach „Bis“/);
  assert.match((await admin('GET', `${Z}/auswertung?von=2005&bis=2026`)).body.message, /höchstens 15 Jahre/);

  const a = await admin('GET', `${Z}/auswertung?von=2025&bis=2026`);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(historie.aufrufe.length, 0, 'die Auswertung fragt SumUp nicht');
  assert.deepEqual(a.body.jahre.map((j: any) => j.jahr), [2025, 2026]);
  assert.ok(a.body.verfuegbar.includes(2026));
  assert.equal(a.body.sumupAb, '2026-03-01', 'erste gespeicherte Transaktion (22:30 UTC = 23:30 in Deutschland)');
  assert.deepEqual(a.body.jahre.map((j: any) => j.sumup), ['KEINE', 'TEIL']);
  const theke = a.body.zwecke.find((z: any) => z.key === 'THEKE');
  assert.ok(theke.jahre['2026'].netto >= 20.5, 'Thekenbeleg zugeordnet (12,50 über SumUp) und einer nur im Portal (8,00)');
  assert.ok(a.body.jahre[1].offen >= 1, 'VZG-T-2 ist ein Klärfall');
  assert.equal(a.body.monate.length, 24);

  const t = await admin('GET', `${Z}/auswertung?von=2026&bis=2026&quelle=THEKE`);
  assert.ok(t.body.jahre[0].quellen.SUMUP === 0 && t.body.jahre[0].quellen.PAYPAL === 0, 'nur die Quelle Theke');
});

test('SumUp-Zahlung: sofort auf dem Verrechnungskonto, die Auszahlung gleicht den Posten aus, ihr Storno lässt die Rechnung bezahlt', async () => {
  const RG3 = `${J}_953`;
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, waers, status, angelegt_am, versendet, adrnr)
            values (${RG3}, ${J}, 953, 'GUSTAV ONLINE', 30, 'EUR', '3', current_date, current_date, ${GUSTAV})`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, time_start, time_ende, dauer, prod_key, preis) values (${RG3}, 1, 'OZ3', ${`${J - 1}-11-12`}, '18:00', '19:00', '60', '005', 30)`;
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1200', 'Giro', 'BA'), ('4970', 'Geldverkehr', null), ('8005', 'Theke', null) on conflict do nothing`;
  await sql`update tco.verein set fi_bankkonten = '1200' where id = 1`;

  let r = await gustav('POST', `${Z}/start`, { ziel: 'RECHNUNG', bezug: RG3, anbieter: 'SUMUP' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.url.split('/').pop();
  sumup.set(id, { status: 'PAID', amount: 30 });
  await fremd('POST', `${Z}/webhook/sumup`, { id }, { ohneKopf: true });
  let z = await zahlung(id);
  assert.deepEqual([z.status, z.klaerung, z.ergebnis], ['BEZAHLT', null, `Rechnung ${RG3} bezahlt`]);
  const einbuchung = z.internenr as string;
  assert.deepEqual((await sql`select konto, (soll - haben)::float8 as b, rgnr_txt, oz_art, text from tco.fibuchungen where internenr = ${einbuchung} order by konto`).map((x) => [x.konto, x.b, x.rgnr_txt, x.oz_art, String(x.text).slice(0, 13)]),
    [['1361', 30, RG3, 'ZAHLUNG', z.referenz], ['8003', -30, RG3, null, z.referenz]]);
  assert.equal((await sql`select status from tco.rgkopf where rgnr_txt = ${RG3}`)[0].status, '4', 'Posten sofort ausgeglichen');
  assert.match((await gustav('POST', `${Z}/start`, { ziel: 'RECHNUNG', bezug: RG3, anbieter: 'SUMUP' })).body.message, /bereits bezahlt/);

  // Auszahlung: Online 30 + Theke 20, Gebühren 0,75 → Bank 49,25
  const heute = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  await sql`insert into tco.su_auszahlungen (id, typ, code, datum, betrag, gebuehr) values
            ('p1', 'PAYOUT', ${`TX-${id}`}, ${heute}, 30, 0.45), ('p2', 'PAYOUT', 'THEKE1', ${heute}, 20, 0.3)`;
  const tag = heute.split('-').reverse().join('.');
  const csv = 'Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Saldo nach Buchung\n'
    + `${tag};${tag};SumUp Payments;;Gutschrift;Auszahlung;49,25;\n`;
  r = await admin('POST', '/api/m/tco/fi/bank/lesen', { konto: '1200', data: Buffer.from(csv).toString('base64') });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const u = r.body.umsaetze[0];
  assert.deepEqual(u.positionen.map((p: any) => [p.gkonto, p.betrag, p.rgnr ?? null, !!p.abzug]), [['8005', 20, null, false], ['1361', 30, RG3, false], ['4970', 0.75, null, true]]);
  assert.match(u.positionen[1].text, /^TCO-OZ-\d{6} /);
  assert.equal(u.positionen[1].oz, Number(z.id));
  r = await admin('POST', '/api/m/tco/fi/buchen', { konto: '1200', umsaetze: [{ datum: u.datum, text: u.buchungsText, betrag: 49.25, positionen: [
    { gkonto: '8005', betrag: 20, text: u.positionen[0].text }, { gkonto: '1361', betrag: 30, text: u.positionen[1].text, rgnr: RG3, oz: u.positionen[1].oz }, { gkonto: '4970', betrag: -0.75, text: 'SumUp Gebühren' },
  ] }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const auszahlung = r.body.gebucht[0].internenr;
  assert.equal((await zahlung(id)).internenr, einbuchung, 'die Zahlung bleibt bei ihrer Einbuchung');
  const fi = await sql`select konto, soll::float8 as soll, haben::float8 as haben, rgnr_txt from tco.fibuchungen where internenr = ${auszahlung} order by konto`;
  assert.deepEqual(fi.map((x) => [x.konto, x.soll, x.haben, x.rgnr_txt]), [['1200', 49.25, 0, null], ['1361', 0, 30, RG3], ['4970', 0.75, 0, null], ['8005', 0, 20, null]]);
  assert.equal((await sql`select status from tco.rgkopf where rgnr_txt = ${RG3}`)[0].status, '4');

  // Storno der Auszahlung: der Posten ist wieder offen, die Rechnung bleibt bezahlt
  r = await admin('POST', '/api/m/tco/fi/storno', { internenr: auszahlung, grund: 'Test' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await sql`select status from tco.rgkopf where rgnr_txt = ${RG3}`)[0].status, '4');
});
