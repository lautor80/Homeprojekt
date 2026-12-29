/**
 * Umzug von Euroflex in ein eigenes Portal: Export des bisherigen Portals (einzelne XML-Dateien) → WebDAV-Attrappe → neues Portal.
 * Übernommen werden Transport und die zugehörigen Einträge der Basis (Nummernkreise, Anbindungen mit Geheimnis, API-Schlüssel,
 * Funktionen, Varianten, Rollen, Benutzer, E-Mail-Protokoll, Änderungsbelege), nichts vom Verein. Zugang wird nicht gespeichert.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'transport';
process.env.PORTAL_SCHLUESSEL = 'schluessel-des-alten-portals';
process.env.BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'uebernahme-test-'));

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { sichern, dateiname } = await import('../src/backup.js');
const { dateienUebertragen } = await import('../src/backup-dateien.js');
const { WebDav } = await import('../src/lib/webdav.js');
const { verbindungLesen, verbindungSpeichern, verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');

const W = '/remote.php/dav/files/vorstand';
const dateien = new Map<string, Buffer>();
const ordner = new Set<string>([W]);
const geholt: string[] = [];
const server = http.createServer((req, res) => {
  const teile: Buffer[] = [];
  req.on('data', (c) => teile.push(c));
  req.on('end', () => {
    const p = decodeURIComponent(req.url ?? '').replace(/\/+$/, '');
    const ende = (s: number, b?: string | Buffer) => { res.writeHead(s); res.end(b); };
    if (req.headers.authorization !== `Basic ${Buffer.from('vorstand:app-pw').toString('base64')}`) return ende(401);
    if (req.method === 'MKCOL') { const da = ordner.has(p); ordner.add(p); return ende(da ? 405 : 201); }
    if (req.method === 'PUT') { dateien.set(p, Buffer.concat(teile)); return ende(201); }
    if (req.method === 'GET') { geholt.push(p); return dateien.has(p) ? ende(200, dateien.get(p)) : ende(404); }
    if (req.method === 'PROPFIND') {
      if (!ordner.has(p)) return ende(404);
      const e = (h: string, o: boolean, n = 0) => `<d:response><d:href>${encodeURI(h)}</d:href><d:prop><d:getcontentlength>${n}</d:getcontentlength><d:resourcetype>${o ? '<d:collection/>' : ''}</d:resourcetype></d:prop></d:response>`;
      const kind = (k: string) => path.posix.dirname(k) === p;
      return ende(207, `<d:multistatus xmlns:d="DAV:">${[...ordner].filter(kind).map((k) => e(k, true)).join('')}${[...dateien].filter(([k]) => kind(k)).map(([k, v]) => e(k, false, v.length)).join('')}</d:multistatus>`);
    }
    return ende(400);
  });
});

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
let zugang = { url: '', benutzer: 'vorstand', passwort: 'app-pw', ordner: '/Sicherungen/' };
let stand = '';
async function call(method: string, p: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: p, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
async function neuesPortal(name: string) {
  await app?.close();
  cookie = '';
  await sql.unsafe('drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade; drop table if exists public.schema_migrations;');
  await migrate(activeModules(), () => {});
  verbindungenCacheLeeren();
  app = await buildApp({ logger: false });
  assert.equal((await call('POST', '/api/setup', { orgName: name, username: 'torsten', displayName: name, password: 'geheim-geheim' })).status, 200);
}
const U = '/api/backup/uebernahme';
async function uebernehmen() {
  const r = await call('POST', `${U}/starten`, { zugang, stand, modul: 'transport', bestaetigung: 'wiederherstellen' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (let i = 0; i < 300; i++) {
    const j = (await call('GET', `/api/backup/job/${r.body.id}`)).body;
    if (j.fertig) return j;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  throw new Error('Auftrag wird nicht fertig');
}
const zahl = async (q: string) => Number((await sql.unsafe(`select count(*) as n from ${q}`))[0].n);

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  zugang = { ...zugang, url: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
  await neuesPortal('Altes Portal');
  // ---- Euroflex
  await sql`insert into transport.adressen (adrnr, kundenname) values (9001, 'Spedition Probe')`;
  await sql`insert into transport.auftraege (auftragsnr, kunde) values ('2026_0412', 9001)`;
  await sql`insert into core.number_ranges (id, year, last_value) values ('TRANSPORT_AUFTRAG', 2026, 412), ('TRANSPORT_RECHNUNG', 2026, 388), ('TCO_RECHNUNG', 2026, 77)`;
  const v = { auth_art: 'header' as const, auth_user: null, header_name: 'X-Key', einstellungen: { postfach: 'a' } };
  await verbindungSpeichern(sql as never, { ...v, id: 'transport.mail', url: 'http://n8n/webhook/euroflex', geheimnis: 'outlook-schluessel' }, 'x');
  await verbindungSpeichern(sql as never, { ...v, id: 'tco.n8n', url: 'http://n8n/webhook/verein', geheimnis: 'vereins-geheimnis' }, 'x');
  await sql`insert into core.api_keys (module, name, prefix, key_hash, created_by) values ('transport', 'n8n', 'pk', 'hash-1', 'x'), ('tco', 'homepage', 'pk', 'hash-2', 'x')`;
  await sql`insert into core.funktionen (id, aktiv) values ('transport.import', false), ('a:transport:Kontakte', true), ('tco.halle', false)`;
  await sql`insert into core.varianten (repid, uname, name) values ('transport.auftraege', 'kollege', 'Meine'), ('tco.mitglieder', 'vorstand', 'Meine')`;
  await sql`insert into core.paperless_mapping (modul, kontext, regel) values ('transport', 'auftrag.dokument', '{}'), ('tco', 'x', '{}')`;
  await sql`insert into core.roles (id, name) values ('EUROFLEX', 'Euroflex Sachbearbeitung'), ('VORSTAND', 'Vorstand')`;
  await sql`insert into core.role_permissions (role_id, permission) values ('EUROFLEX', 'transport.auftraege:display'), ('EUROFLEX', 'tco.mitglieder:display'), ('VORSTAND', 'tco.mitglieder:display')`;
  await sql`insert into core.users (username, display_name, password_hash) values ('kollege', 'Kollege Euroflex', 'h1'), ('Torsten2', 'Schon Da', 'h2'), ('vorstand', 'Nur Verein', 'h3')`;
  await sql`insert into core.user_roles select id, case username when 'vorstand' then 'VORSTAND' else 'EUROFLEX' end from core.users where username <> 'torsten'`;
  const [m] = await sql`insert into core.mail_protokoll (anwendung, betreff, status) values ('Euroflex', 'Rechnung', 'fehler') returning id`;
  await sql`insert into core.mail_protokoll (anwendung, betreff, status, ursprung_id) values ('Euroflex', 'Rechnung', 'gesendet', ${m.id}), ('TCO', 'Beitrag', 'gesendet', null)`;
  await sql`insert into core.mail_antworten (protokoll_id, art) values (${m.id}, 'antwort')`;
  // ---- Export wie der tägliche Lauf; dazu ein Bereich, den das neue Portal nicht kennt
  const inhalt = await sichern({ von: 'x', art: 'automatisch' });
  inhalt.manifest.schemas.push('tco');
  inhalt.manifest.migrationen.push('tco/001_x.sql');
  inhalt.manifest.tabellen.push({ name: 'tco.mitglieder', spalten: [{ name: 'nachname', typ: 'text' }], zeilen: 1 });
  inhalt.daten['tco.mitglieder'] = 'Geheim\n';
  const u = await dateienUebertragen(new WebDav(zugang.url, 'vorstand', 'app-pw'), '/Sicherungen', dateiname(inhalt.manifest, 'zip').replace('.zip', ''), inhalt, { hochladen: () => {}, pruefen: () => {} });
  stand = u.ordner;
  geholt.length = 0;
  await neuesPortal('Neues Portal');
  await sql`insert into core.users (username, display_name, password_hash) values ('torsten2', 'Schon Da', 'eigenes')`;
  await sql`insert into core.mail_protokoll (anwendung, betreff, status) values ('Portal', 'Probe', 'gesendet')`;
});
after(async () => { await app?.close(); await sql.end(); server.close(); });

test('Sicherungen finden, falscher Zugang verständlich gemeldet', async () => {
  assert.deepEqual((await call('GET', '/api/backup')).body.uebernehmbar, [{ id: 'transport', name: 'Euroflex' }]);
  const r = await call('POST', `${U}/staende`, { zugang });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.staende[0].name, stand);
  const f = await call('POST', `${U}/staende`, { zugang: { ...zugang, passwort: 'falsch' } });
  assert.equal(f.status, 400);
  assert.match(f.body.message, /App-Passwort/);
  assert.equal((await call('POST', `${U}/pruefen`, { zugang, stand: '../fremd', modul: 'transport' })).status, 400);
});

test('Vorschau: nur Euroflex, falscher PORTAL_SCHLUESSEL sperrt die Übernahme', async () => {
  let r = await call('POST', `${U}/pruefen`, { zugang, stand, modul: 'transport' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.fehler, []);
  assert.deepEqual(r.body.nummernkreise.map((n: { stand: number }) => n.stand), [412, 388]);
  assert.deepEqual(r.body.anbindungen.map((a: { id: string }) => a.id), ['transport.mail']);
  assert.deepEqual(r.body.benutzer, ['Kollege Euroflex', 'Schon Da']);
  assert.ok(!JSON.stringify(r.body).includes('outlook-schluessel'));
  process.env.PORTAL_SCHLUESSEL = 'ein-ganz-anderer-schluessel';
  r = await call('POST', `${U}/pruefen`, { zugang, stand, modul: 'transport' });
  assert.match(r.body.fehler[0], /PORTAL_SCHLUESSEL/);
  const j = await uebernehmen();
  assert.match(j.fehler, /PORTAL_SCHLUESSEL/);
  assert.equal(await zahl('transport.auftraege'), 0);
  process.env.PORTAL_SCHLUESSEL = 'schluessel-des-alten-portals';
});

test('Übernahme: alles von Euroflex da, nichts vom Verein, Zugang nicht gespeichert – auch beim zweiten Mal', async () => {
  for (const lauf of [1, 2]) {
    const j = await uebernehmen();
    assert.equal(j.fehler, null, `Lauf ${lauf}: ${j.fehler}`);
    assert.equal(await zahl("transport.auftraege where auftragsnr = '2026_0412'"), 1);
    assert.deepEqual((await sql`select id, last_value::int as n from core.number_ranges order by id`).map((r) => [r.id, r.n]), [['TRANSPORT_AUFTRAG', 412], ['TRANSPORT_RECHNUNG', 388]]);
    const mail = await verbindungLesen('transport.mail');
    assert.equal(mail.geheimnis, 'outlook-schluessel');
    assert.deepEqual(mail.einstellungen, { postfach: 'a' });
    assert.equal(await zahl("core.verbindungen where id not like 'transport.%' and geheimnis is not null"), 0);
    assert.deepEqual((await sql`select module, key_hash from core.api_keys`).map((r) => ({ ...r })), [{ module: 'transport', key_hash: 'hash-1' }]);
    assert.equal(await zahl("core.funktionen where id in ('transport.import', 'a:transport:Kontakte')"), 2);
    assert.equal(await zahl("core.funktionen where id = 'tco.halle'"), 0);
    assert.deepEqual((await sql`select repid from core.varianten`).map((r) => r.repid), ['transport.auftraege']);
    assert.deepEqual((await sql`select permission from core.role_permissions where role_id = 'EUROFLEX'`).map((r) => r.permission), ['transport.auftraege:display']);
    assert.equal(await zahl("core.roles where id = 'VORSTAND'"), 0);
    // Benutzer: neu mit Kennwort, vorhandener unverändert, beide mit Rolle; Hauptadministrator bleibt
    const us = await sql`select username, password_hash, hauptadmin, (select string_agg(role_id, ',') from core.user_roles r where r.user_id = u.id) as rollen from core.users u order by username`;
    assert.deepEqual(us.filter((x) => x.username !== 'torsten').map((x) => [x.username, x.password_hash, x.hauptadmin, x.rollen]),
      [['kollege', 'h1', false, 'EUROFLEX'], ['torsten2', 'eigenes', false, 'EUROFLEX']]);
    assert.equal(us.find((x) => x.username === 'torsten')!.hauptadmin, true);
    // E-Mail-Protokoll: Verweise stimmen trotz neuer Nummern, eigenes Protokoll bleibt
    assert.equal(await zahl("core.mail_protokoll where anwendung = 'TCO'"), 0);
    assert.equal(await zahl("core.mail_protokoll where anwendung = 'Portal'"), 1);
    assert.equal(await zahl("core.mail_protokoll a join core.mail_protokoll b on b.id = a.ursprung_id where b.status = 'fehler'"), 1);
    assert.equal(await zahl("core.mail_antworten a join core.mail_protokoll b on b.id = a.protokoll_id where b.status = 'fehler'"), 1);
    assert.ok(await zahl("core.change_header h join core.change_item i on i.header_id = h.id where h.table_name = 'transport.adressen'") > 0);
    await sql`insert into core.mail_protokoll (anwendung, status) values ('Euroflex', 'gesendet')`; // Zähler steht richtig
  }
  assert.ok(!geholt.some((p) => p.includes('/tco/')), 'Daten des Vereins nicht einmal geladen');
  const [{ n }] = await sql`select count(*)::int as n from core.settings where value::text like '%app-pw%'`;
  assert.equal(n + await zahl("core.verbindungen where id = 'nextcloud' and geheimnis is not null"), 0);
});

test('beschädigte Datei: nichts wird verändert', async () => {
  const p = `${W}/Sicherungen/${stand}/daten/transport/auftraege.xml`;
  dateien.set(p, dateien.get(p)!.subarray(0, 200));
  await sql`update transport.adressen set kundenname = 'Neu' where adrnr = 9001`;
  assert.match((await uebernehmen()).fehler, /Prüfsumme/);
  assert.equal(await zahl("transport.adressen where kundenname = 'Neu'"), 1);
});
