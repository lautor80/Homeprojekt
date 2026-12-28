/**
 * „Bitte zum Jahresabschluss“ (Mahnwesen): Empfänger, Text mit Links, Vorschau, Versand je Person, keine Wirkung auf Mahnstufen,
 * erneute Prüfung des Zahlungsstands, Rechte. Mailversand (n8n) und Paperless sind Attrappen – es geht nie eine echte E-Mail hinaus.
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
const { heute, addTage, dat } = await import('../../modules/tco/server/format.js');
const { abschlussFrist, abschlussWerte } = await import('../../modules/tco/server/mahnung/logik.js');
const { abschlussStarten } = await import('../../modules/tco/server/mahnung/abschluss.js');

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
const M = '/api/m/tco/mahnung';
const A = `${M}/abschluss`;

interface Mail { an: string; betreff: string; text: string; anhaenge: { dateiname: string }[] }
const mails: Mail[] = [];
let beimSenden: (() => Promise<unknown>) | null = null;
const freigaben: number[] = [];
let vorhanden: { slug: string; created: string; expiration: string | null }[] = [];
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const pfad = req.url ?? '';
    if (pfad.startsWith('/webhook/mail')) {
      const m = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Mail;
      mails.push(m);
      await beimSenden?.();
      return send(200, m.an.includes('unzustellbar') ? { status: 'fehler', fehler: 'abgelehnt' } : { status: 'gesendet', message_id: `m${mails.length}` });
    }
    if (pfad.startsWith('/api/share_links/') && req.method === 'POST') {
      freigaben.push(JSON.parse(Buffer.concat(chunks).toString('utf8')).document);
      return send(201, { slug: `slug${freigaben.length}` });
    }
    if (/^\/api\/documents\/\d+\/share_links\//.test(pfad)) return send(200, vorhanden);
    if (/^\/api\/documents\/\d+\/notes\//.test(pfad)) return send(200, []);
    if (/^\/api\/documents\/\d+\/download/.test(pfad)) { res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end('%PDF-1.4'); }
    if (/^\/api\/documents\/\d+\//.test(pfad)) return send(200, { id: Number(pfad.split('/')[3]), title: 'Rechnung', versions: [] });
    return send(404, {});
  });
});

const ANNA = '0000000861', BERND = '0000000862', CLARA = '0000000863', DORA = '0000000864';
let H = '';
let text: { frist: string; betreff: string; text: string };
const lesen = async () => (await admin('GET', A)).body;
const status = async (id: number) => (await sql`select nr, status, stufe from tco.mahn_posten where lauf_id = ${id} order by nr`).map((r) => `${r.nr}:${r.status}:${r.stufe}`);
const senden = async (schuldner: string[]) => {
  const r = await abschlussStarten({ ...text, schuldner, wer: { id: null, name: 'Kai Kasse' } });
  await r.fertig;
  return r;
};

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const port = (server.address() as { port: number }).port;
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Test', username: 'admin', displayName: 'Kai Kasse', password: 'geheim-geheim' });
  await sql`insert into core.verbindungen (id, url, auth_art, header_name, geheimnis) values ('mail', ${`http://127.0.0.1:${port}/webhook/mail`}, 'header', 'X-TCO-Key', 'k')
            on conflict (id) do update set url = excluded.url, auth_art = 'header', header_name = 'X-TCO-Key', geheimnis = excluded.geheimnis`;
  await sql`update tco.verein set iban = 'DE02120300000000202051', bic = 'BYLADEM1001', bank = 'Testbank', zahlungsziel_tage = 14, ansprechpartner = 'Kai Kasse' where id = 1`;
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis, einstellungen) values ('paperless', ${`http://127.0.0.1:${port}`}, 'token', 'geheim', ${sql.json({ freigabe_url: 'https://dokumente.example' })})`;
  H = heute();
  const tag = (n: number) => addTage(H, n);
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, strasse, plz, ort, email, telefon) values
    (${ANNA}, 'Anna', 'Aufschlag', '2020-01-01', 'Am Netz 1', '66649', 'Oberthal', 'anna@mahn-test.example', null),
    (${BERND}, 'Bernd', 'Becker', '2020-01-01', 'Grundlinie 2', '66649', 'Oberthal', null, '06854 12345'),
    (${CLARA}, 'Clara', 'Cross', '2020-01-01', 'T-Feld 3', '66649', 'Oberthal', 'clara-unzustellbar@mahn-test.example', null),
    (${DORA}, 'Dora', 'Doppel', '2020-01-01', 'Platz 4', '66649', 'Oberthal', 'dora@mahn-test.example', null)`;
  await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ) values ('861', '2015-01-01', '9999-12-31', 'Hallenstunde', 25, '1')`;
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, adrnr, betrag, status, angelegt_am, gedruckt, versendet, zahlart, doknr) values
    ('2026_8601', 2026, 8601, 'ANNA AUFSCHLAG', ${ANNA}, 100, '5', ${tag(-45)}, ${tag(-40)}, ${tag(-40)}, null, '71'),
    ('2026_8602', 2026, 8602, 'ANNA AUFSCHLAG', ${ANNA}, 50, '3', ${tag(-3)}, ${tag(-2)}, ${tag(-2)}, null, null),
    ('2026_8603', 2026, 8603, 'BERND BECKER', ${BERND}, 60, '3', ${tag(-45)}, ${tag(-40)}, ${tag(-40)}, null, null),
    ('2026_8604', 2026, 8604, 'CLARA CROSS', ${CLARA}, 80, '3', ${tag(-45)}, ${tag(-40)}, ${tag(-40)}, null, null),
    ('2026_8605', 2026, 8605, 'DORA DOPPEL', ${DORA}, 3, '3', ${tag(-45)}, ${tag(-40)}, ${tag(-40)}, null, null),
    ('2026_8606', 2026, 8606, 'DORA DOPPEL', ${DORA}, 40, '3', ${tag(-45)}, ${tag(-40)}, ${tag(-40)}, 'LASTSCHRIFT', null),
    ('2026_8607', 2026, 8607, 'DORA DOPPEL', ${DORA}, 30, '1', ${tag(-5)}, null, null, null, null)`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, time_start, time_ende, dauer, prod_key, preis) values
    ('2026_8601', 1, null, ${tag(-50)}, '18:00', '19:00', '60', '861', 100), ('2026_8602', 1, null, ${tag(-5)}, '18:00', '19:00', '60', '861', 50), ('2026_8605', 1, null, ${tag(-50)}, '18:00', '19:00', '60', '861', 3)`;
  await sql`insert into tco.rgtz (rgnr_txt, fibeleg, betrag) values ('2026_8601', 'F8601', 30)`;
});
after(async () => { await app?.close(); await sql.end(); server.close(); });

test('Regeln: Frist 31.12. des laufenden Jahres, Link unter jeder Rechnung', () => {
  assert.equal(abschlussFrist('2026-12-28'), '2026-12-31');
  assert.equal(abschlussFrist('2027-01-02'), '2027-12-31');
  const p = (nr: string, betrag: number, gesamt = betrag) => ({ art: 'HALLE' as const, nr, schuldner: 'x', name: 'X', betrag, gesamt, datum: '2026-11-01', faellig: '2026-11-15' });
  const w = abschlussWerte({ name: 'TC', iban: 'DE02120300000000202051', bic: null, bank: null } as never, 'Mia', [p('A', 10), p('B', 5, 20)], '2026-12-31',
    { links: new Map([['A', 'https://dok.example/share/a']]), ohneLink: () => '(liegt als PDF bei)', online: null });
  assert.match(w.Posten, /^• Hallenrechnung A vom 01\.11\.2026: 10,00\s€\n {2}https:\/\/dok\.example\/share\/a\n• Hallenrechnung B .*\(Rest von 20,00\s€\)\n {2}\(liegt als PDF bei\)$/);
  assert.deepEqual([w.Jahr, w.Frist, w.Online, w.Anrede], ['2026', '31.12.2026', '', 'Hallo Mia']);
});

test('Empfänger: alle offenen Rechnungen, auch nicht fällige und kleine – ohne Lastschrift und nicht versendete', async () => {
  const d = await lesen();
  text = { frist: d.frist, betreff: d.betreff, text: d.text };
  assert.deepEqual(d.empfaenger.map((e: { name: string; summe: number; hinweis: string | null; posten: unknown[] }) => [e.name, e.posten.length, e.summe, e.hinweis]), [
    ['Anna Aufschlag', 2, 120, null], ['Bernd Becker', 1, 60, 'keine E-Mail-Adresse hinterlegt'], ['Clara Cross', 1, 80, null], ['Dora Doppel', 1, 3, null],
  ]);
  assert.equal(d.frist, `${H.slice(0, 4)}-12-31`);
  assert.deepEqual(d.nicht_versendet, { anzahl: 1, betrag: 30 });
});

test('Vorschau: Text je Person, sendet nichts; Pflicht-Platzhalter und Datum werden geprüft', async () => {
  const r = await admin('POST', `${A}/vorschau`, { ...text, schuldner: ANNA });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /^Hallo Anna,/);
  assert.match(r.body.text, /mitten im Jahresabschluss/);
  assert.match(r.body.text, /8601[^\n]*\n {2}\[Link zur Rechnung/);
  assert.ok(r.body.text.includes(`bis zum ${dat(text.frist)}`));
  assert.ok(!/\{[A-Za-z]+\}/.test(`${r.body.betreff}${r.body.text}`), 'kein Platzhalter bleibt stehen');
  assert.equal((await admin('POST', `${A}/vorschau`, { ...text, text: 'Hallo', schuldner: ANNA })).status, 400);
  assert.equal((await admin('POST', `${A}/vorschau`, { ...text, frist: addTage(H, -1), schuldner: ANNA })).status, 400);
  assert.deepEqual([mails.length, freigaben.length], [0, 0]);
});

test('Versand: je Person eine E-Mail mit allen Rechnungen; Mahnstufen und Mahnlauf bleiben unverändert', async () => {
  const vorher = (await admin('GET', M)).body;
  const r = await senden([ANNA, BERND, CLARA]);
  assert.equal(mails.length, 2, 'Bernd ohne Adresse bekommt keine');
  const anna = mails.find((m) => m.an.startsWith('anna'))!;
  assert.match(anna.text, /Hallenrechnung 2026_8601 [^\n]*70,00[^\n]*\(Rest von 100,00[^\n]*\n {2}https:\/\/dokumente\.example\/share\/slug1\n/);
  assert.match(anna.text, /Hallenrechnung 2026_8602 [^\n]*50,00[^\n]*\n {2}\(liegt als PDF bei\)/);
  assert.deepEqual(freigaben, [71], 'ohne vorhandenen Link ein neuer für das Dokument der Rechnung');
  assert.ok(anna.anhaenge.some((a) => a.dateiname === 'Rechnung_2026_8602.pdf'), 'ohne Dokument liegt die Rechnung bei');
  assert.deepEqual(await status(r.id), ['2026_8601:GESENDET:0', '2026_8602:GESENDET:0', '2026_8603:NICHT_ERREICHBAR:0', '2026_8604:NICHT_ERREICHBAR:0']);
  const nachher = (await admin('GET', M)).body;
  assert.deepEqual(nachher.posten, vorher.posten, 'kein Posten ändert Stufe oder nächsten Schritt');
  assert.deepEqual(nachher.plan, vorher.plan);
  const l = (await admin('GET', `${M}/laeufe/${r.id}`)).body;
  assert.deepEqual([l.art, l.status, l.gesendet, l.nicht_erreichbar], ['ABSCHLUSS', 'FERTIG', 1, 2]);
  assert.equal((await lesen()).empfaenger.find((e: { schuldner: string }) => e.schuldner === ANNA).zuletzt, H);
});

test('Erneut senden geht; inzwischen Bezahltes und Gesperrtes entfällt', async () => {
  mails.length = 0;
  // während die E-Mail an Anna läuft, zahlt Dora
  beimSenden = () => sql`update tco.rgkopf set status = '4' where rgnr_txt = '2026_8605'`;
  const r = await senden([ANNA, DORA]);
  beimSenden = null;
  assert.deepEqual(mails.map((m) => m.an), ['anna@mahn-test.example']);
  assert.deepEqual(await status(r.id), ['2026_8601:GESENDET:0', '2026_8602:GESENDET:0', '2026_8605:ENTFALLEN:0']);
  await admin('POST', `${M}/sperren`, { ebene: 'RECHNUNG', art: 'HALLE', schluessel: '2026_8601', grund: 'Ratenzahlung' });
  mails.length = 0;
  await senden([ANNA]);
  assert.ok(!mails[0].text.includes('2026_8601') && mails[0].text.includes('2026_8602'));
});

test('Link: der vorhandene wird verwendet, ein neuer nur, wenn er vor der Frist abläuft', async () => {
  await sql`delete from tco.mahn_sperre`;
  const link = (slug: string, tag: string) => ({ slug, created: `${H}T08:00:00Z`, expiration: `${tag}T23:59:59+01:00` });
  freigaben.length = 0; mails.length = 0;
  vorhanden = [link('schonda', text.frist)];
  const vorschau = async () => (await admin('POST', `${A}/vorschau`, { ...text, schuldner: ANNA })).body.text as string;
  assert.match(await vorschau(), /8601[^\n]*\n {2}https:\/\/dokumente\.example\/share\/schonda\n/);
  await senden([ANNA]);
  assert.match(mails[0].text, /8601[^\n]*\n {2}https:\/\/dokumente\.example\/share\/schonda\n/);
  assert.deepEqual(freigaben, [], 'kein neuer Link');

  vorhanden = [link('zukurz', addTage(text.frist, -1))];
  assert.match(await vorschau(), /8601[^\n]*\n {2}\[Link zur Rechnung/);
  await senden([ANNA]);
  assert.match(mails[1].text, /8601[^\n]*\n {2}https:\/\/dokumente\.example\/share\/slug1\n/);
  assert.deepEqual(freigaben, [71]);
  vorhanden = [];
});

test('Schutz: kein zweiter Versand gleichzeitig, nur mit dem Recht „Mahnlauf ausführen“', async () => {
  await sql`insert into tco.mahn_lauf (art, modus, status, stichtag, gestartet_von) values ('MANUELL', 'SENDEN', 'LAEUFT', ${H}, 'test')`;
  assert.equal((await admin('POST', A, { ...text, schuldner: [ANNA] })).status, 409);
  await sql`delete from tco.mahn_lauf where status = 'LAEUFT'`;
  await admin('POST', '/api/admin/users', { username: 'gast86', displayName: 'Gast', password: 'start-passwort', roles: ['MITGLIED'] });
  const gast = client();
  await gast('POST', '/api/auth/login', { username: 'gast86', password: 'start-passwort' });
  assert.equal((await gast('GET', A)).status, 403);
  assert.equal((await gast('POST', A, { ...text, schuldner: [ANNA] })).status, 403);
});
