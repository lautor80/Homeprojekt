/**
 * E-Mail-Protokoll – Einzelheiten und automatische Wiederholung:
 *  - Einstufung vorübergehender Fehler (Netz, Zeitüberschreitung, SMTP 4xx) und Klartext dazu
 *  - Protokoll speichert Antwort des Mailservers, angenommene/abgelehnte Empfänger, Fehlercode und Dauer
 *  - vorübergehender Fehler: keine Störung im Arbeitsvorrat, der Job „core.mail.wiederholen“ sendet nach Plan erneut;
 *    die Wiederholung verweist auf den ursprünglichen Eintrag (Zeitverlauf); gibt der Job auf, steht die Störung im Arbeitsvorrat
 *  - Übersicht liefert Wiederholungen, nächsten automatischen Versuch und Erklärung; Inhalt nur mit core.mail:edit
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
const { mailSenden, mailInhalt, codeAus } = await import('../src/lib/mail.js');
const { voruebergehenderFehler, fehlerErklaerung, dauerhafterEmpfaengerfehler } = await import('../src/lib/mailzustellung.js');
const { faelligeWiederholungen, autoWiederholen } = await import('../src/lib/mailauto.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
}
const admin = client();

/** n8n-Attrappe: „netz@“ scheitert wie heute früh (ENETUNREACH), solange netzWeg gesetzt ist; sonst gesendet mit Antwort des Mailservers */
let netzWeg = true;
let n = 0;
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const m = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    n++;
    res.writeHead(200, { 'content-type': 'application/json' });
    if (String(m.an).includes('netz@') && netzWeg) { res.end(JSON.stringify({ status: 'fehler', fehler: 'connect ENETUNREACH 78.46.5.205:587' })); return; }
    if (String(m.an).includes('auth@')) { res.end(JSON.stringify({ status: 'fehler', fehler: 'Invalid login: 535 5.7.8 Authentication failed', fehler_code: 'EAUTH' })); return; }
    res.end(JSON.stringify({ status: 'gesendet', message_id: `<d${n}@n8n.test>`, empfaenger: m.an, abgelehnt: '', smtp_antwort: `250 2.0.0 Ok: queued as 4QX${n}` }));
  });
});

const senden = (an: string, text = 'Hallo') => mailSenden({
  modus: 'senden', anwendung: 'TEST_DET', objekt: 'DET', an, betreff: `Test an ${an}`, text, benutzer: 'test', persoenlich: false, anhaenge: [
    { dateiname: 'a.pdf', inhalt: Buffer.from('12345'), mime: 'application/pdf' },
  ],
});
const zeile = async (id: number) => (await sql`select * from core.mail_protokoll where id = ${id}`)[0];
const hinweise = async () => Number((await sql`select count(*)::int as n from core.hinweise where quelle = 'MAIL_FEHLER' and erledigt_am is null`)[0].n);
/** Zeit zurückdrehen, damit der nächste automatische Versuch fällig ist */
const zurueck = (id: number, min: number) => sql`update core.mail_protokoll set zeit = zeit - make_interval(mins => ${min}),
  auto_letzter = auto_letzter - make_interval(mins => ${min}) where id = ${id}`;

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const port = (server.address() as { port: number }).port;
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await admin('POST', '/api/auth/login', { username: 'admin', password: 'geheim-geheim' });
  await sql`insert into core.verbindungen (id, url, auth_art, header_name, geheimnis) values ('mail', ${`http://127.0.0.1:${port}/webhook/mail`}, 'header', 'X-TCO-Key', 'k')
            on conflict (id) do update set url = excluded.url, auth_art = 'header', header_name = 'X-TCO-Key', geheimnis = excluded.geheimnis`;
});
after(async () => { await app?.close(); await sql.end(); server.close(); });

test('Einstufung: Netz- und 4xx-Fehler sind vorübergehend, Einrichtung und Empfängeradresse nie', () => {
  for (const f of ['connect ENETUNREACH 78.46.5.205:587', 'connect ETIMEDOUT 1.2.3.4:587', 'n8n nicht erreichbar: fetch failed (ECONNREFUSED)',
    'Greeting never received', '421 4.3.2 Service not available, closing transmission channel', '451 4.7.1 Greylisted, try again later',
    '450 4.1.1 <x@y.de>: Recipient address rejected: unverified address, try again later']) assert.ok(voruebergehenderFehler(f), f);
  for (const f of ['550 5.1.1 <x@y.de>: User unknown', 'Invalid login: 535 5.7.8 Authentication failed', 'n8n hat den Webhook-Schlüssel abgelehnt …',
    'Ungültige Adresse in an: x', 'Anhänge zu groß (12.0 MB, höchstens 10 MB)', '', null]) assert.ok(!voruebergehenderFehler(f), String(f));
  assert.ok(!dauerhafterEmpfaengerfehler('connect ENETUNREACH 78.46.5.205:587'));
  assert.match(fehlerErklaerung('connect ENETUNREACH 78.46.5.205:587') ?? '', /keinen Weg zu 78\.46\.5\.205 \(Port 587\).*Kein Fehler der Empfängeradresse/);
  assert.equal(fehlerErklaerung('550 5.1.1 User unknown'), null);
  assert.equal(codeAus('connect ENETUNREACH 78.46.5.205:587'), 'ENETUNREACH');
  assert.equal(codeAus('550 5.1.1 User unknown'), '550');
  assert.equal(codeAus('irgendwas'), null);
});

test('Inhalt: gespeicherte E-Mail ohne Anhangsdaten, Zugangslinks nie', () => {
  assert.equal(mailInhalt(null).verfuegbar, false);
  assert.match((mailInhalt({ wiederholung: { art: 'NEU_AUSLOESEN', hinweis: 'x' } }) as { hinweis: string }).hinweis, /Zugangslink/);
  const i = mailInhalt({ folge: null, mail: { modus: 'senden', anwendung: 'A', objekt: 'O', an: 'a@b.de', cc: '', bcc: '', betreff: 'B', text: 'T', html: false,
    antwort_an: '', absender: null, absender_name: null, persoenlich: false, anhaenge: [{ dateiname: 'x.pdf', mime: 'application/pdf', inhalt: Buffer.from('12345').toString('base64') }] } });
  assert.ok(i.verfuegbar);
  if (i.verfuegbar) assert.deepEqual(i.anhaenge, [{ dateiname: 'x.pdf', mime: 'application/pdf', groesse: 5 }]);
});

test('Gesendet: Antwort des Mailservers, angenommene Empfänger, Message-ID und Dauer stehen im Protokoll', async () => {
  const r = await senden('gut@det.example');
  assert.equal(r.status, 'gesendet');
  const p = await zeile(r.protokoll!);
  assert.match(p.smtp_antwort, /^250 2\.0\.0 Ok: queued as 4QX\d+$/);
  assert.equal(p.angenommen, 'gut@det.example');
  assert.match(p.message_id, /^d\d+@n8n\.test$/);
  assert.ok(Number.isInteger(p.dauer_ms) && p.dauer_ms >= 0);
  assert.equal(p.ursprung_id, null);
});

test('Vorübergehender Fehler: keine Störung, automatische Wiederholung nach Plan mit Verweis auf den Eintrag', async () => {
  const vorher = await hinweise();
  const r = await senden('netz@det.example', 'Alles Gute!');
  assert.equal(r.status, 'fehler');
  const id = r.protokoll!;
  const p = await zeile(id);
  assert.deepEqual([p.status, p.fehler_code, p.auto_versuche], ['fehler', 'ENETUNREACH', 0]);
  assert.equal(await hinweise(), vorher, 'vorübergehend: noch keine Störung im Arbeitsvorrat');

  // Übersicht: Erklärung und nächster automatischer Versuch
  const u = await admin('GET', '/api/mail/uebersicht?anwendung=TEST_DET');
  const z = u.body.zeilen.find((x: { id: string }) => Number(x.id) === id);
  assert.match(z.erklaerung, /Netz nicht erreichbar/);
  assert.ok(z.auto_naechster, 'nächster Versuch geplant');
  assert.equal(z.inhalt_gespeichert, true);

  assert.deepEqual(await faelligeWiederholungen(), [], 'erst nach 5 Minuten fällig');
  await zurueck(id, 6);
  assert.deepEqual(await faelligeWiederholungen(), [id]);

  // erster automatischer Versuch scheitert wieder: weiterhin keine Störung, nächster nach 15 Minuten
  const a1 = await autoWiederholen(id, 'system (Jobplanung)');
  assert.equal(a1.ok, false);
  assert.match(a1.text, /nächster Versuch in 15 Minuten/);
  assert.equal(await hinweise(), vorher);
  assert.deepEqual(await faelligeWiederholungen(), []);

  // Netz wieder da: zweiter Versuch geht hinaus
  netzWeg = false;
  await zurueck(id, 16);
  const a2 = await autoWiederholen(id, 'system (Jobplanung)');
  assert.equal(a2.ok, true, a2.text);
  const o = await zeile(id);
  assert.deepEqual([o.erneut_status, o.auto_versuche], ['gesendet', 2]);
  const kinder = await sql`select status, benutzer from core.mail_protokoll where ursprung_id = ${id} order by id`;
  assert.deepEqual(kinder.map((k) => k.status), ['fehler', 'gesendet']);
  assert.deepEqual(await faelligeWiederholungen(), [], 'erledigt');
  assert.equal(await hinweise(), vorher, 'gelungen: keine Störung');

  const u2 = await admin('GET', '/api/mail/uebersicht?anwendung=TEST_DET');
  const z2 = u2.body.zeilen.find((x: { id: string }) => Number(x.id) === id);
  assert.deepEqual(z2.wiederholungen.map((w: { status: string }) => w.status), ['fehler', 'gesendet']);
  assert.equal(z2.auto_naechster, null);
  const kind = u2.body.zeilen.find((x: { ursprung_id: number | null; status: string }) => x.ursprung_id === id && x.status === 'gesendet');
  assert.ok(kind, 'die Wiederholung steht als eigene Zeile mit Verweis');
});

test('Automatische Wiederholung gibt nach drei Versuchen auf und meldet die Störung', async () => {
  netzWeg = true;
  const vorher = await hinweise();
  const id = (await senden('netz@det.example')).protokoll!;
  for (const [i, min] of [[1, 6], [2, 16], [3, 61]] as const) {
    await zurueck(id, min);
    assert.deepEqual(await faelligeWiederholungen(), [id], `Versuch ${i} fällig`);
    const a = await autoWiederholen(id, 'system (Jobplanung)');
    assert.equal(a.ok, false);
    if (i < 3) assert.equal(await hinweise(), vorher);
    else assert.match(a.text, /aufgegeben/);
  }
  const [h] = await sql`select text from core.hinweise where quelle = 'MAIL_FEHLER' and erledigt_am is null order by id desc limit 1`;
  assert.match(h?.text ?? '', /ENETUNREACH.*3 automatische\(r\) Versuch\(e\), aufgegeben/);
  await zurueck(id, 120);
  assert.deepEqual(await faelligeWiederholungen(), [], 'nach drei Versuchen nicht mehr');
});

test('Fehler der Einrichtung wird nie automatisch wiederholt und sofort gemeldet', async () => {
  const id = (await senden('auth@det.example')).protokoll!;
  assert.equal((await zeile(id)).fehler_code, 'EAUTH');
  await zurueck(id, 10);
  assert.deepEqual(await faelligeWiederholungen(), []);
  const [h] = await sql`select count(*)::int as n from core.hinweise where quelle = 'MAIL_FEHLER' and erledigt_am is null`;
  assert.ok(h.n >= 1);
});

test('Inhalt anzeigen: liefert Text und Anhangsnamen, nie die Anhangsdaten', async () => {
  const id = (await senden('inhalt@det.example', 'Zeile 1\nZeile 2')).protokoll!;
  const r = await admin('GET', `/api/mail/uebersicht/${id}/inhalt`);
  assert.equal(r.status, 200);
  assert.equal(r.body.verfuegbar, true);
  assert.equal(r.body.text, 'Zeile 1\nZeile 2');
  assert.deepEqual(r.body.anhaenge, [{ dateiname: 'a.pdf', mime: 'application/pdf', groesse: 5 }]);
  assert.ok(!JSON.stringify(r.body).includes(Buffer.from('12345').toString('base64')));
  assert.equal((await admin('GET', '/api/mail/uebersicht/999999/inhalt')).status, 404);
});
