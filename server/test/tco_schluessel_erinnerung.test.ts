/** Hallenschlüssel: an die Rückgabe erinnern – Vorauswahl, Pfand nur bei Zahlung, Versand mit angepasstem Text, Protokoll */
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
const { erinnerungVorschlag, pfandSatz } = await import('../../modules/tco/server/schluessel/regeln.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: JSON.parse(res.body || '{}') };
}
const S = '/api/m/tco/schluessel';
const mails: { an: string; betreff: string; text: string }[] = [];
let antwort: object = { status: 'gesendet', message_id: 'x1' };
const server = http.createServer((req, res) => {
  const teile: Buffer[] = [];
  req.on('data', (c) => teile.push(c));
  req.on('end', () => { mails.push(JSON.parse(Buffer.concat(teile).toString('utf8'))); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(antwort)); });
});
const id: Record<string, number> = {};
const text = async (k: string, art?: string) => {
  const r = await call('GET', `${S}/${id[k]}/erinnerung`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { ...r.body, mail: r.body.vorlagen.find((v: { art: string }) => v.art === (art ?? r.body.vorschlag)).text as string };
};

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'Test', username: 'admin', displayName: 'Muster, Toni', password: 'geheim-geheim' });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  await sql`insert into core.verbindungen (id, url, auth_art, header_name, geheimnis) values ('mail', ${`http://127.0.0.1:${(server.address() as { port: number }).port}/webhook/mail`}, 'header', 'X-TCO-Key', 'k')
            on conflict (id) do update set url = excluded.url, auth_art = excluded.auth_art, header_name = excluded.header_name, geheimnis = excluded.geheimnis`;
  verbindungenCacheLeeren();
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, email, eintritt, austritt) values
    ('0000000901', 'Mia', 'Weg', 'mia@example.org', '2015-01-01', '2024-12-31'), ('0000000902', 'Ida', 'Still', 'ida@example.org', '2015-01-01', null),
    ('0000000903', 'Ole', 'Ohne', null, '2015-01-01', null), ('0000000904', 'Rita', 'Rechnung', 'rita@example.org', '2015-01-01', null)`;
  await sql`insert into tco.kunden (zuid, zalias, vorname, nachname, email, status) values ('77', 'hallo77', 'Karl', 'Kunde', 'karl@example.org', 'enabled')`;
  await sql`insert into tco.fibuchungen (internenr, konto, posnr, datum, betrag) values ('0000000001', '1200', 1, '2021-01-01', 20), ('0000000002', '1200', 1, '2021-01-01', 20)`;
  await sql`insert into tco.rgkopf (rgnr_txt, kunde, betrag, status) values ('2026_001', 'RITA RECHNUNG', 12.5, '3')`;
  const neu = async (k: string, adrnr: string, pfand: number | null, internenr: string | null, rgnr: string | null) => {
    const [v] = await sql`insert into tco.schluessel_vorgang (nummer, art, adrnr, person, datum, pfand, status, internenr, rgnr)
                          values (${`SV-${k}`}, 'AUSGABE', ${adrnr}, ${k}, '2021-01-01', ${pfand}, 'QUITTIERT', ${internenr}, ${rgnr}) returning id`;
    id[k] = v.id;
  };
  await neu('mia', '0000000901', 20, '0000000001', null);
  await neu('ida', '0000000902', null, null, null);
  await neu('ole', '0000000903', 20, null, null);
  await neu('rita', '0000000904', 12.5, null, '2026_001');
  await neu('karl', '9900000077', 20, '0000000002', null);
  await sql`insert into tco.bookings (bid, datum, kunde, status, platz) values ('1', '2025-02-03', 'KARL KUNDE', '1', 'Halle'), ('2', '2025-06-03', 'KARL KUNDE', '1', 'Platz 3'), ('3', '2025-04-03', 'KARL KUNDE', '2', 'Halle')`;
});
after(async () => { server.close(); await app?.close(); await sql.end(); });

test('Regeln: Vorauswahl der Vorlage und Pfandsatz', () => {
  const v = (adrnr: string, austritt: string | null) => erinnerungVorschlag({ adrnr, austritt, datum: '2024-01-10' });
  assert.equal(v('9900000077', null), 'HALLENNUTZER');
  assert.equal(v('0000000001', null), 'INAKTIV');
  assert.equal(v('0000000001', '2024-12-31'), 'AUSGETRETEN');
  assert.equal(v('0000000001', '2099-12-31'), 'AUSGETRETEN', 'gekündigt, Austritt in der Zukunft');
  assert.equal(v('0000000001', '2023-12-31'), 'HALLENNUTZER', 'Schlüssel erst nach dem Austritt bekommen');
  assert.match(pfandSatz(20), /^Deine 20 € Pfand/);
  assert.match(pfandSatz(12.5), /^Deine 12,50 € Pfand/);
});

test('Vorbelegung: Pfand nur, wenn es nachweislich hinterlegt ist', async () => {
  const mia = await text('mia');
  assert.equal(mia.vorschlag, 'AUSGETRETEN');
  assert.equal(mia.mail, 'Hallo Mia,\n\nbei der Bearbeitung deiner Kündigung ist uns aufgefallen, dass du noch einen Schlüssel von unserer Tennishalle hast. Brauchst du ihn noch oder möchtest du ihn zurückgeben?\n\n'
    + 'Schreib mir einfach kurz. Deine 20 € Pfand bekommst du bei der Rückgabe natürlich wieder.\n\nSportliche Grüße\nToni\nTC Oberthal');
  const ida = await text('ida');
  assert.equal(ida.vorschlag, 'INAKTIV');
  assert.match(ida.mail, /lange nicht mehr/);
  assert.match(ida.mail, /Schreib mir einfach kurz\.\n\nSportliche/, 'ohne Pfandsatz keine Lücke');
  for (const v of ida.vorlagen) assert.doesNotMatch(v.text, /Pfand|\{/);
  const karl = await text('karl');
  assert.deepEqual([karl.vorschlag, karl.letzte_buchung], ['HALLENNUTZER', '2025-02-03'], 'nur Halle, ohne Storno');
  assert.match(karl.mail, /20 € Pfand/);
  // storniert → nicht mehr hinterlegt
  await sql`insert into tco.fibuchungen (internenr, konto, posnr, datum, betrag, storno_zu) values ('0000000003', '1200', 1, '2021-02-01', -20, '0000000002')`;
  assert.doesNotMatch((await text('karl')).mail, /Pfand/);
  // Rechnung: offen und teilbezahlt ohne, bezahlt mit Pfand
  assert.doesNotMatch((await text('rita')).mail, /Pfand/);
  await sql`update tco.rgkopf set status = '5' where rgnr_txt = '2026_001'`;
  assert.doesNotMatch((await text('rita')).mail, /Pfand/);
  await sql`update tco.rgkopf set status = '4' where rgnr_txt = '2026_001'`;
  assert.match((await text('rita')).mail, /12,50 € Pfand/);
});

test('Senden: angepasster Text geht hinaus und steht im Protokoll; Fehler und fehlende Adresse werden gemeldet', async () => {
  const b = { vorlage: 'INAKTIV', betreff: 'Schlüssel?', text: 'Hallo Ida, mein eigener Text.' };
  let r = await call('POST', `${S}/${id.ida}/erinnerung`, b);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(mails.map((m) => [m.an, m.betreff, m.text]), [['ida@example.org', 'Schlüssel?', 'Hallo Ida, mein eigener Text.']]);
  const d = (await call('GET', `${S}/${id.ida}`)).body;
  assert.deepEqual([d.protokoll.at(-1).aktion_txt, d.protokoll.at(-1).von], ['Erinnerung', 'Muster, Toni']);
  assert.equal((await text('ida')).letzte_erinnerung.von, 'Muster, Toni');

  assert.match((await text('ole')).grund, /keine E-Mail-Adresse/);
  assert.equal((await call('POST', `${S}/${id.ole}/erinnerung`, b)).status, 400);
  assert.equal((await call('POST', `${S}/${id.mia}/erinnerung`, { ...b, text: ' ' })).status, 400);

  antwort = { status: 'fehler', fehler: 'Postfach voll' };
  r = await call('POST', `${S}/${id.mia}/erinnerung`, b);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /nicht gesendet: Postfach voll/);
  assert.equal((await text('mia')).letzte_erinnerung, null, 'nicht gesendet = nicht erinnert');

  // Schlüssel zurück: keine Erinnerung mehr
  antwort = { status: 'gesendet' };
  await sql`insert into tco.schluessel_vorgang (nummer, art, adrnr, person, datum, status) values ('SV-zurück', 'RUECKGABE', '0000000902', 'ida', '2026-01-01', 'QUITTIERT')`;
  const n = mails.length;
  assert.equal((await call('POST', `${S}/${id.ida}/erinnerung`, b)).status, 400);
  assert.equal(mails.length, n);
});
