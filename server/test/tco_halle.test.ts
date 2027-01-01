/**
 * Integrationstest TCO Rechnungen verwalten gegen eine LEERE Test-Datenbank.
 * Paperless-ngx und n8n werden durch einen lokalen HTTP-Server nachgebildet.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { preisBerechnen } = await import('../../modules/tco/server/halle/preis.js');
const { mobilnummer } = await import('../../modules/tco/server/kommunikation.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  const ct = String(res.headers['content-type'] ?? '');
  return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.rawPayload, ct };
}
const H = '/api/m/tco/halle';
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

// ---------------------------------------------------------------- Paperless/n8n-Attrappe
const mock = { docs: new Map<number, { versions: number[]; notes: string[]; meta: Record<string, unknown>; title?: string; content?: string }>(), next: 100, mails: [] as any[], uploads: 0, versionUploads: 0, ocr: '', ep3Ab: false, ep3Csv: '' };
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('latin1');
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const u = req.url ?? '';
    if (req.headers.authorization !== 'Token geheim' && !u.startsWith('/webhook')) return send(401, {});
    let m: RegExpExecArray | null;
    if (u === '/api/documents/post_document/') {
      const id = mock.next++;
      const titel = /name="title"\r\n\r\n([^\r]*)\r\n/.exec(Buffer.from(body, 'latin1').toString('utf8'))?.[1];
      const bild = /Content-Type: image\//i.test(body);
      mock.docs.set(id, { versions: [], notes: [], meta: {}, title: titel, content: bild ? mock.ocr : '' });
      mock.uploads++;
      return send(200, `task-${id}`);
    }
    if ((m = /^\/api\/documents\/(\d+)\/update_version\/$/.exec(u))) {
      const d = mock.docs.get(Number(m[1]));
      if (!d) return send(404, {});
      const vid = mock.next++;
      d.versions.push(vid);
      mock.versionUploads++;
      return send(200, `task-${vid}`);
    }
    if ((m = /^\/api\/tasks\/\?task_id=task-(\d+)/.exec(u))) {
      const id = Number(m[1]);
      const root = [...mock.docs].find(([k, d]) => k === id || d.versions.includes(id))?.[0];
      return send(200, [{ status: 'SUCCESS', related_document: String(root === id ? id : id) }]);
    }
    if (/^\/api\/(correspondents|document_types|storage_paths|custom_fields|tags)\//.test(u) && req.method === 'GET') {
      const art = u.split('/')[2];
      const lists: Record<string, unknown[]> = {
        correspondents: [], document_types: [{ id: 1, name: 'Hallenrechnung' }], storage_paths: [{ id: 2, name: 'Buchhaltung' }],
        custom_fields: [{ id: 3, name: 'Betrag', data_type: 'monetary' }, { id: 4, name: 'DOKID', data_type: 'string' }], tags: [],
      };
      return send(200, { results: lists[art], next: null });
    }
    if (u === '/api/correspondents/' && req.method === 'POST') return send(201, { id: 7, name: JSON.parse(body).name });
    if (u === '/api/tags/' && req.method === 'POST') return send(201, { id: 9, name: JSON.parse(body).name });
    if ((m = /^\/api\/documents\/(\d+)\/notes\/$/.exec(u))) {
      const d = mock.docs.get(Number(m[1]))!;
      if (req.method === 'POST') { d.notes.push(JSON.parse(Buffer.from(body, 'latin1').toString('utf8')).note); return send(200, []); }
      return send(200, d.notes.map((n, i) => ({ id: i, note: n, created: '2026-11-07T10:00:00Z' })));
    }
    if ((m = /^\/api\/documents\/(\d+)\/share_links\/$/.exec(u))) return send(200, []);
    if (u === '/api/share_links/') return send(201, { slug: `slug${JSON.parse(body).document}` });
    if ((m = /^\/api\/documents\/(\d+)\/download\//.exec(u))) { res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end('%PDF-1.4 test'); }
    if ((m = /^\/api\/documents\/(\d+)\/$/.exec(u))) {
      const id = Number(m[1]);
      const d = mock.docs.get(id);
      if (!d) return send(404, {});
      if (req.method === 'PATCH') { d.meta = JSON.parse(body); return send(200, {}); }
      if (req.method === 'DELETE') { mock.docs.delete(id); res.writeHead(204); return res.end(); }
      return send(200, { id, tags: (d.meta as { tags?: number[] } | undefined)?.tags ?? [], title: d.title ?? '', content: d.content ?? '', custom_fields: [], versions: [{ id }, ...d.versions.map((v) => ({ id: v, version_label: 'Neudruck' }))] });
    }
    if (u === '/webhook/tco-mailversand') {
      const j = JSON.parse(Buffer.from(body, 'latin1').toString('utf8'));
      mock.mails.push(j);
      return send(200, { status: j.modus === 'entwurf' ? 'entwurf' : 'gesendet', message_id: 'm1' });
    }
    if (u === '/api/trash/') return send(200, {});
    if (u === '/webhook/ep3') {
      // wie der Workflow: ein angefordertes „ab“ nur zurückmelden, wenn es angewendet wird (Attrappe: „mock.ep3Ab“ an/aus)
      const ab = (JSON.parse(body || '{}').ab as string | undefined) ?? null;
      return send(200, { bookings_csv: mock.ep3Csv || 'BID;DATUM;TIME_START;TIME_ENDE;KUNDE;STATUS\n900;03.11.2026;10:00;11:00;Erika Muster;single\n', ab: mock.ep3Ab ? ab : null });
    }
    send(404, { u });
  });
});
let port = 0;

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  port = (server.address() as { port: number }).port;
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: process.env.TEST_LOG ? { level: 'error' } : false } as never);
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
});
after(async () => {
  await app?.close();
  await sql.end();
  server.close();
});

test('Preisfindung und Mobilnummern', () => {
  const p = {
    produkte: [
      { prod_key: '005', valid_from: '2026-01-01', valid_to: '9999-12-31', text: 'Winter Tag', preis: 15, typ: '2', menge: null },
      { prod_key: '006', valid_from: '2026-01-01', valid_to: '9999-12-31', text: 'Winter Abend', preis: 20, typ: '2', menge: null },
    ],
    matrix: [
      { prod_key: '005', valid_from: '2026-01-01', valid_to: '9999-12-31', tag: 'MONTAG', zeit_von: '07:00:00', zeit_bis: '17:00:00' },
      { prod_key: '006', valid_from: '2026-01-01', valid_to: '9999-12-31', tag: 'MONTAG', zeit_von: '17:00:00', zeit_bis: '22:00:00' },
    ],
  };
  // Montag 02.11.2026 16:00–18:00 → 15 + 20
  let r = preisBerechnen({ datum: '2026-11-02', time_start: '16:00:00', time_ende: '18:00:00', status: '1' }, p);
  assert.deepEqual([r.betrag, r.dauer, r.fehler], [35, 120, null]);
  // 16:30–17:15 → 15/2 + 20/4 = 12,50; Leitprodukt 005 (30 Min.)
  r = preisBerechnen({ datum: '2026-11-02', time_start: '16:30:00', time_ende: '17:15:00', status: '1' }, p);
  assert.deepEqual([r.betrag, r.prodKey], [12.5, '005']);
  // Lücke nach 22 Uhr
  r = preisBerechnen({ datum: '2026-11-02', time_start: '21:30:00', time_ende: '22:30:00', status: '1' }, p);
  assert.match(r.fehler!, /Kein Hallenpreis für Montag 22:00 bis 22:30/);
  assert.equal(r.betrag, 0);
  // storniert: kein Preis, kein Fehler
  r = preisBerechnen({ datum: '2026-11-02', time_start: '10:00:00', time_ende: '11:00:00', status: '2' }, p);
  assert.deepEqual([r.betrag, r.fehler], [0, null]);
  // Dienstag ohne Fenster
  r = preisBerechnen({ datum: '2026-11-03', time_start: '10:00:00', time_ende: '11:00:00', status: '1' }, p);
  assert.match(r.fehler!, /Dienstag/);

  assert.equal(mobilnummer('0171-1234567'), '491711234567');
  assert.equal(mobilnummer('+49 (0)171 1234567'), '491711234567');
  assert.equal(mobilnummer('06854 1234'), '');
  assert.equal(mobilnummer('+33 6 12 34 56 78'), '33612345678');
});

test('Rechnungen verwalten: Import, Zuordnung, Rechnung, Druck, Versand', async () => {
  // ---- Vereinsdaten mit Paperless- und n8n-Attrappe
  let r = await call('GET', '/api/m/tco/verein');
  const v = r.body;
  r = await call('PUT', '/api/m/tco/verein', v);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('PUT', '/api/verbindungen/tco.ep3', { url: `http://127.0.0.1:${port}/webhook/ep3`, auth_art: 'keine' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('PUT', '/api/verbindungen/mail', { url: `http://127.0.0.1:${port}/webhook/tco-mailversand`, auth_art: 'header', header_name: 'X-TCO-Key', geheimnis: 'k' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Paperless zentral (Administration → Schnittstellen): sichern, maskiert zurück, prüfen
  r = await call('PUT', '/api/verbindungen/paperless', { url: `http://127.0.0.1:${port}`, geheimnis: 'geheim', einstellungen: { freigabe_url: `http://127.0.0.1:${port}` } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.geheimnis, '********');
  r = await call('GET', '/api/m/tco/verein');
  assert.equal(r.body.paperless_token, '********');
  r = await call('POST', '/api/verbindungen/paperless/pruefen', {});
  assert.equal(r.body.ok, true, r.body.text);

  // ---- SAP-Übernahme: Mitglieder (generischer Import)
  const mg = 'MANDT;ADRNR;ANREDE;VORNAME;NACHNAME;STRASSE;PLZ;ORT;EMAIL;GESCHLECHT;TELEFON6;EINTRITT;AUSTRITT\n' +
    '100;0000000012;Herr;Max;Meier-Lüdenscheid;Hauptstr. 1;66649;Oberthal;max@example.org;M;0171 1234567;20100101;00000000\n';
  r = await call('POST', '/api/m/tco/import/pruefen', { dateien: [{ name: 'ZTCO_MITGLIEDER.CSV', data: b64(mg) }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body[0].tabelle, r.body[0].saetze, r.body[0].neu], ['mitglieder', 1, 1]);
  r = await call('POST', '/api/m/tco/import/ausfuehren', { dateien: [{ name: 'ZTCO_MITGLIEDER.CSV', data: b64(mg) }], modus: 'neu' });
  assert.equal(r.body[0].geschrieben, 1);
  const [m] = await sql`select eintritt::text, austritt from tco.mitglieder where adrnr = '0000000012'`;
  assert.deepEqual([m.eintritt, m.austritt], ['2010-01-01', null]);

  // ---- Hallenpreise pflegen
  const produkte = [
    { prod_key: '001', valid_from: '2026-01-01', text: 'Abo', preis: 300, typ: '1' },
    { prod_key: '005', valid_from: '2026-01-01', text: 'Einzel Winter Tag', preis: 15, typ: '2' },
    { prod_key: '006', valid_from: '2026-01-01', text: 'Einzel Winter Abend', preis: 20, typ: '2' },
    { prod_key: '008', valid_from: '2026-01-01', text: 'Hallenschlüssel Pfand', preis: 50, typ: '3' },
    { prod_key: '093', valid_from: '2026-01-01', text: 'Sonstiges', preis: 0, typ: '4' },
  ];
  const tage = ['MONTAG', 'DIENSTAG', 'MITTWOCH', 'DONNERSTAG', 'FREITAG', 'SAMSTAG', 'SONNTAG'];
  const fenster = tage.flatMap((tag) => [
    { prod_key: '005', valid_from: '2026-01-01', tag, zeit_von: '07:00', zeit_bis: '12:00' },
    { prod_key: '005', valid_from: '2026-01-01', tag, zeit_von: '12:00', zeit_bis: '17:00' },
    { prod_key: '006', valid_from: '2026-01-01', tag, zeit_von: '17:00', zeit_bis: '23:00' },
    { prod_key: '001', valid_from: '2026-01-01', tag, zeit_von: '07:00', zeit_bis: '23:00' },
  ]);
  r = await call('POST', `${H}/preise/pruefen`, { produkte, fenster: [...fenster, { prod_key: '006', valid_from: '2026-01-01', tag: 'MONTAG', zeit_von: '16:00', zeit_bis: '18:00' }] });
  assert.ok(r.body.some((b: any) => b.art === 'Fehler' && /unterschiedlichem Preis/.test(b.text)), JSON.stringify(r.body));
  r = await call('PUT', `${H}/preise`, { produkte, fenster });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /21 Zeitblöcke, 5 Produktpreise/);
  const [{ n: blocks }] = await sql`select count(*)::int as n from tco.prmatrix where prod_key = '005'`;
  assert.equal(blocks, 7); // 07–12 und 12–17 zusammengefasst

  // ---- EP3-Import: Kunden, Texte, Buchungen
  const kunden = 'ZUID;ZALIAS;STATUS;EMAIL;KEY;VALUE\n' +
    '17;erika;enabled;erika@example.org;firstname;Erika\n17;erika;enabled;erika@example.org;lastname;Muster\n' +
    '17;erika;enabled;erika@example.org;street;Weg 2\n17;erika;enabled;erika@example.org;zip;66111\n17;erika;enabled;erika@example.org;city;Saarbrücken\n' +
    '17;erika;enabled;erika@example.org;phone;0151 2223334\n17;erika;enabled;erika@example.org;gender;female\n';
  r = await call('POST', `${H}/import/datei`, { name: 'EP3_USER.CSV', data: b64(kunden) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Kunden: 7 gelesen, 1 übertragen/);
  r = await call('POST', `${H}/import/datei`, { name: 'EP3_TEXTE.CSV', data: b64('BID;TEXT\n501;"Training\nmit Ballmaschine"\n') });
  assert.match(r.body.text, /1 übertragen/);
  const bookings = 'BID;DATUM;TIME_START;TIME_ENDE;KUNDE;TEXT;STATUS;PREIS\n' +
    '501;02.11.2026;16:00;18:00;Erika Muster;;single;0\n' +            // Montag, 35 €
    '502;2026-11-03;10:00;11:00;erika muster;;single;0\n' +           // Dienstag, 15 €
    '503;04.11.2026;19:00;20:00;Max Meier-Lüdenscheid;;single;0\n' +  // Mitglied, 20 €
    '600;05.11.2026;18:00;19:00;Max Meier-Lüdenscheid;;subscription;0\n' +
    '600;12.11.2026;18:00;19:00;Max Meier-Lüdenscheid;;subscription;0\n' +
    '504;06.11.2026;10:00;11:00;Erika Muster;;cancelled;0\n' +
    '505;01.12.2099;10:00;11:00;Erika Muster;;single;0\n' +          // Zukunft
    '506;09.11.2026;10:00;11:00;Unbekannt Gast;;single;0\n';          // kein Mitglied, kein EP3-Kunde
  r = await call('POST', `${H}/import/datei`, { name: 'EP3_BOOKINGS.CSV', data: b64(bookings) });
  assert.match(r.body.text, /Buchungen: 8 gelesen, 8 neu/);

  // ---- Übersicht
  r = await call('GET', `${H}/personen?status=1,2,3,5`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const erika = r.body.personen.find((p: any) => p.kunde === 'ERIKA MUSTER');
  assert.deepEqual([erika.offeneBuchungen, erika.betrag, erika.gruppe], [3, 65, '0 – Ohne Rechnung']);
  // Kachel der Startseite: die Buchung aus 2099 zählt nicht mit
  assert.deepEqual([erika.gespielteBuchungen, erika.betragGespielt], [2, 50]);
  assert.equal(r.body.gesamtOffen - r.body.gesamtOffenHeute, 15);
  const max = r.body.personen.find((p: any) => p.kunde === 'MAX MEIER-LÜDENSCHEID');
  assert.equal(max.offeneBuchungen, 2); // Einzel + Abo (eine Serie)
  // Probleme direkt in der Personenliste (#20/#18)
  assert.deepEqual(max.probleme, []);
  assert.deepEqual(erika.probleme, []);
  const gast = r.body.personen.find((p: any) => p.kunde === 'UNBEKANNT GAST');
  assert.deepEqual(gast.probleme.map((x: any) => [x.art, x.schwere]), [['KONTAKT', 'Negative']]);
  assert.match(gast.probleme[0].text, /kein Mitglied und keinen EP3-Kunden/);
  r = await call('GET', `${H}/person?kunde=${encodeURIComponent('UNBEKANNT GAST')}`);
  assert.equal(r.body.probleme[0].art, 'KONTAKT');
  await sql`delete from tco.bookings where bid = '0000000506'`;

  r = await call('GET', `${H}/person?kunde=${encodeURIComponent('MAX MEIER-LÜDENSCHEID')}`);
  assert.equal(r.body.adrnr, '0000000012');
  assert.equal(r.body.kontakt.mobil, '491711234567');
  assert.equal(r.body.kanal, 'E');
  const abo = r.body.buchungen.find((b: any) => b.bid === '0000000600');
  assert.deepEqual([abo.art, abo.termine, abo.betrag], ['Abo', 2, 300]);

  r = await call('GET', `${H}/person?kunde=${encodeURIComponent('ERIKA MUSTER')}`);
  assert.equal(r.body.adrnr, '9900000017');
  const ebs = r.body.buchungen;
  assert.equal(ebs.find((b: any) => b.bid === '0000000501').text, 'Training mit Ballmaschine');

  // ---- Zuordnen (neue Rechnung), Zukunft wird abgewiesen
  r = await call('POST', `${H}/zuordnen`, { rgnr: 'NEU', kunde: 'ERIKA MUSTER', buchungen: ebs.map((b: any) => ({ bid: b.bid, datum: b.datum })) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rg = r.body.rgnr_txt;
  assert.equal(rg, `${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 4)}_001`);
  assert.equal(r.body.anzahl, 2);
  assert.equal(r.body.zukunft, 1);
  let [k] = await sql`select betrag::float8 as betrag, status, adrnr from tco.rgkopf where rgnr_txt = ${rg}`;
  assert.deepEqual([k.betrag, k.status, k.adrnr], [50, '1', '9900000017']);

  // ---- manuelle Positionen: Schlüssel (Schlüsselliste), Sonstiges mit freiem Preis
  r = await call('POST', `${H}/rechnungen/${rg}/positionen`, { prod_key: '008', menge: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Schlüsselausgabe/);
  r = await call('POST', `${H}/rechnungen/${rg}/positionen`, { prod_key: '093', menge: '1,5', preis: -10, beschreibung: 'Gutschrift' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  [k] = await sql`select betrag::float8 as betrag from tco.rgkopf where rgnr_txt = ${rg}`;
  assert.equal(k.betrag, 85); // 50 + 50 − 15
  r = await call('POST', `${H}/rechnungen/${rg}/positionen`, { prod_key: '093', menge: 1 });
  assert.equal(r.status, 400); // Beschreibung/Preis fehlt

  r = await call('GET', `${H}/rechnungen/${rg}`);
  const pos = r.body.positionen;
  assert.equal(pos.length, 4);
  const p1 = pos.find((p: any) => p.bid === '0000000501');
  assert.deepEqual([p1.anzahl, p1.ep, p1.betrag], [2, 17.5, 35]);
  assert.ok(p1.beschreibung.startsWith('Einzelbuchung\tMontag\t02.11.2026\t16:00 - 18:00 Uhr'));
  const pg = pos.find((p: any) => p.prod_key === '093');
  assert.deepEqual([pg.anzahl, pg.ep, pg.betrag, pg.beschreibung], [1.5, -10, -15, 'Gutschrift']);

  // ---- Position entfernen gibt die Buchung frei
  r = await call('DELETE', `${H}/rechnungen/${rg}/positionen/${p1.rgpos}`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  [k] = await sql`select betrag::float8 as betrag from tco.rgkopf where rgnr_txt = ${rg}`;
  assert.equal(k.betrag, 50);
  const [b501] = await sql`select assigned from tco.bookings where bid = '0000000501'`;
  assert.equal(b501.assigned, '');
  r = await call('POST', `${H}/zuordnen`, { rgnr: rg, kunde: 'ERIKA MUSTER', buchungen: [{ bid: '0000000501', datum: '2026-11-02' }] });
  assert.equal(r.body.anzahl, 1);
  r = await call('POST', `${H}/rechnungen/${rg}/nummerieren`);
  assert.match(r.body.text, /4 Positionen/);

  // ---- PDF-Vorschau
  r = await call('GET', `${H}/rechnungen/${rg}/pdf`);
  assert.equal(r.status, 200);
  assert.ok((r.body as Buffer).subarray(0, 4).toString() === '%PDF');
  if (process.env.PDF_OUT) fs.writeFileSync(`${process.env.PDF_OUT}/Hallenrechnung_${rg}.pdf`, r.body as Buffer);

  // ---- Drucken → Paperless (neu), Metadaten, Freigabelink
  r = await call('POST', `${H}/rechnungen/${rg}/drucken`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /nach Paperless gedruckt \(Dokument 100\)/);
  assert.equal(r.body.link, `http://127.0.0.1:${port}/share/slug100`);
  assert.deepEqual(mock.docs.get(100)!.meta, {
    title: `Hallenrechnung ${rg}`, correspondent: 7, document_type: 1, storage_path: 2, created: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }),
    custom_fields: [{ field: 3, value: 'EUR85.00' }, { field: 4, value: rg }],
  });
  [k] = await sql`select status, doknr, gedruckt from tco.rgkopf where rgnr_txt = ${rg}`;
  assert.deepEqual([k.status, k.doknr], ['2', '100']);

  // ---- E-Mail mit Neudruck → neue Version, Status versendet, Notiz
  r = await call('GET', `${H}/rechnungen/${rg}/mailtext`);
  assert.equal(r.body.an, 'erika@example.org');
  assert.match(r.body.text, /Hallo Erika/);
  r = await call('POST', `${H}/mail`, { rgnrs: [rg], an: r.body.an, betreff: r.body.betreff, text: r.body.text, neudruck: true, entwurf: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'gesendet');
  assert.equal(mock.versionUploads, 1);
  assert.equal(mock.mails[0].anwendung, 'HALLENRECHNUNG');
  assert.equal(mock.mails[0].anhaenge[0].dateiname, `Rechnung_${rg}.pdf`);
  assert.match(mock.docs.get(100)!.notes[0], /E-Mail gesendet/);
  // Fassung des Neudrucks: eigene Paperless-ID, nur über das Stammdokument der Rechnung zu öffnen (#29)
  const fassung = mock.docs.get(100)!.versions[0];
  r = await call('GET', `${H}/rechnungen/${rg}/paperless`);
  assert.deepEqual(r.body.versionen.map((x: any) => x.id), [100, fassung]);
  // Ausgehend immer mit der externen Adresse: die Adresse für Freigabelinks ersetzt die LAN-Adresse des Servers,
  // auch in Links, die früher mit der LAN-Adresse erzeugt oder in den Mailtext kopiert wurden
  const lan = `http://127.0.0.1:${port}`;
  assert.match(r.body.link, new RegExp(`^${lan.replace(/\./g, '\\.')}/share/slug\\d+$`));
  assert.equal((await call('PUT', '/api/verbindungen/paperless', { einstellungen: { freigabe_url: 'dokumente.example.org' } })).status, 400);
  r = await call('PUT', '/api/verbindungen/paperless', { einstellungen: { freigabe_url: 'https://dokumente.example.org/' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.einstellungen.freigabe_url, 'https://dokumente.example.org');
  r = await call('GET', `${H}/rechnungen/${rg}/paperless`);
  assert.match(r.body.link, /^https:\/\/dokumente\.example\.org\/share\/slug\d+$/);
  r = await call('POST', '/api/verbindungen/paperless/pruefen', {});
  assert.match(r.body.text, /Freigabelinks: https:\/\/dokumente\.example\.org\./);
  const mailsVorher = mock.mails.length;
  r = await call('POST', `${H}/mail`, { rgnrs: [rg], an: 'erika@example.org', betreff: 'Link', text: `Hallo,\n${lan}/share/slug100\nGruß`, neudruck: false, entwurf: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(mock.mails.at(-1).text, /\nhttps:\/\/dokumente\.example\.org\/share\/slug100\n/);
  assert.ok(!mock.mails.at(-1).text.includes('127.0.0.1'), 'keine interne Adresse im Mailtext');
  // ohne externe Adresse: nichts geht mit internem Link hinaus
  r = await call('PUT', '/api/verbindungen/paperless', { einstellungen: { freigabe_url: '' } });
  assert.deepEqual(r.body.einstellungen, {});
  r = await call('POST', '/api/verbindungen/paperless/pruefen', {});
  assert.match(r.body.text, /keine aus dem Internet erreichbare Adresse/);
  r = await call('POST', `${H}/mail`, { rgnrs: [rg], an: 'erika@example.org', betreff: 'Link', text: `Hallo,\n${lan}/share/slug100\nGruß`, neudruck: false, entwurf: false });
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.match(r.body.message, /Adresse für Freigabelinks/);
  assert.equal(mock.mails.length, mailsVorher + 1, 'Mail mit internem Link wird nicht gesendet');
  // Ablage und Anzeige bleiben davon unberührt
  r = await call('GET', `${H}/rechnungen/${rg}/paperless`);
  assert.match(r.body.link, new RegExp(`^${lan.replace(/\./g, '\\.')}/share/slug\\d+$`));
  r = await call('PUT', '/api/verbindungen/paperless', { einstellungen: { freigabe_url: lan } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await call('GET', `${H}/paperless/${fassung}/pdf?root=100`)).status, 200, 'Fassung des Neudrucks darf geöffnet werden');
  assert.equal((await call('GET', `${H}/paperless/${fassung}/pdf`)).status, 404, 'Fassung ohne Stammdokument bleibt gesperrt');
  assert.equal((await call('GET', `${H}/paperless/${fassung}/pdf?root=99999`)).status, 404, 'fremdes Stammdokument');
  assert.equal((await call('GET', `${H}/paperless/99998/pdf?root=100`)).status, 404, 'Dokument ist keine Fassung der Rechnung');
  [k] = await sql`select status from tco.rgkopf where rgnr_txt = ${rg}`;
  assert.equal(k.status, '3');

  // ---- versendet: keine Positionen mehr; Wiedereröffnen nur mit Begründung
  r = await call('POST', `${H}/rechnungen/${rg}/positionen`, { prod_key: '008', menge: 1 });
  assert.equal(r.status, 400);
  r = await call('POST', `${H}/rechnungen/${rg}/status`, { aktion: 'entsperren' });
  assert.equal(r.status, 400);
  r = await call('POST', `${H}/rechnungen/${rg}/status`, { aktion: 'entsperren', begruendung: 'Korrektur Termin' });
  assert.equal(r.status, 200);
  assert.match(mock.docs.get(100)!.notes.at(-1)!, /wieder eröffnet.*Korrektur Termin/);
  r = await call('DELETE', `${H}/rechnungen/${rg}/positionen/1`, {});
  assert.equal(r.status, 400); // Begründung Pflicht nach Versand
  r = await call('DELETE', `${H}/rechnungen/${rg}/positionen/1`, { begruendung: 'falsch gebucht' });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // ---- WhatsApp
  r = await call('POST', `${H}/whatsapp`, { rgnrs: [rg], nummer: '+49 151 2223334', text: 'Hallo\n[LINKS]', neudruck: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.url, /^https:\/\/wa\.me\/491512223334\?text=Hallo/);
  r = await call('POST', `${H}/whatsapp/bestaetigen`, { nummer: '491512223334', links: r.body.links });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // ---- Abo: Zuordnung sperrt die Serie, neue Termine erben die Sperre
  r = await call('POST', `${H}/zuordnen`, { rgnr: 'NEU', kunde: 'MAX MEIER-LÜDENSCHEID', buchungen: [{ bid: '0000000600', datum: '2026-11-05' }] });
  assert.equal(r.body.anzahl, 1);
  const rg2 = r.body.rgnr_txt;
  const offen600 = await sql`select count(*)::int as n from tco.bookings where bid = '0000000600' and coalesce(assigned, '') = ''`;
  assert.equal(offen600[0].n, 0);
  r = await call('POST', `${H}/import/datei`, { name: 'b.csv', data: b64('BID;DATUM;TIME_START;TIME_ENDE;KUNDE;STATUS\n600;19.11.2026;18:00;19:00;Max Meier-Lüdenscheid;subscription\n') });
  assert.match(r.body.text, /automatisch mitgesperrt/);
  // Reparatur: ein früherer Import hat einen Termin der bezahlten Serie offen angelegt (Serie verschoben)
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, assigned)
            values ('0000000600', '2026-11-26', '18:00', '19:00', 'MAX MEIER-LÜDENSCHEID', '3', '')`;
  r = await call('POST', `${H}/import/datei`, { name: 'b.csv', data: b64('BID;DATUM;TIME_START;TIME_ENDE;KUNDE;STATUS\n600;26.11.2026;18:00;19:00;Max Meier-Lüdenscheid;subscription\n') });
  assert.match(r.body.text, /nachträglich gesperrt/);
  const offen600b = await sql`select count(*)::int as n from tco.bookings where bid = '0000000600' and coalesce(assigned, '') = ''`;
  assert.equal(offen600b[0].n, 0);
  [k] = await sql`select betrag::float8 as betrag, adrnr from tco.rgkopf where rgnr_txt = ${rg2}`;
  assert.deepEqual([k.betrag, k.adrnr], [300, '0000000012']);

  // ---- Buchung irrelevant / wieder offen
  r = await call('POST', `${H}/buchungen/aktion`, { bid: '0000000503', datum: '2026-11-04', aktion: 'irrelevant' });
  assert.equal(r.status, 200);
  r = await call('GET', `${H}/irrelevant?kunde=${encodeURIComponent('MAX MEIER-LÜDENSCHEID')}`);
  assert.equal(r.body.length, 1);
  r = await call('POST', `${H}/buchungen/aktion`, { bid: '0000000503', datum: '2026-11-04', aktion: 'relevant' });
  assert.equal(r.status, 200);

  // ---- automatische Zuordnung
  r = await call('GET', `${H}/auto`);
  const maxAuto = r.body.find((x: any) => x.kunde === 'MAX MEIER-LÜDENSCHEID');
  assert.equal(maxAuto.ziel, rg2); // jüngste Rechnung „In Bearbeitung“
  assert.equal(maxAuto.zielInfo.find((z: any) => z.rgnr === rg2).status, '1');
  r = await call('POST', `${H}/auto`, { kunden: r.body.map((x: any) => ({ kunde: x.kunde, ziel: x.ziel, buchungen: x.buchungen.filter((b: any) => b.auswahl).map((b: any) => ({ bid: b.bid, datum: b.datum })) })) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /2 Buchung\(en\) zugeordnet: 1 neue Rechnung\(en\), 1 bestehende ergänzt/);

  // ---- abgerechnet wird erst nach dem Spieltermin: eine Buchung von heute, die noch nicht gespielt ist, wird weder
  //      vorgeschlagen noch zugeordnet – auch nicht über die automatische Zuordnung (früher: „bis heute“)
  // Uhrzeit des Vereins (Europe/Berlin) wie im Server – sonst schlägt der Test fehl, wenn er unter UTC kurz vor Mitternacht läuft
  const berlin = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' });
  if (Number(berlin.slice(11, 13)) < 23) {
    const heuteIso = berlin.slice(0, 10);
    await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, assigned) values ('0000007300', ${heuteIso}, '23:00', '23:59', 'HEUTE SPIELER', '1', '')`;
    r = await call('GET', `${H}/auto`);
    const hb = r.body.find((x: any) => x.kunde === 'HEUTE SPIELER').buchungen.find((b: any) => b.bid === '0000007300');
    assert.deepEqual([hb.vergangen, hb.zukunft, hb.auswahl], [false, false, false], JSON.stringify(hb));
    r = await call('POST', `${H}/auto`, { kunden: [{ kunde: 'HEUTE SPIELER', ziel: 'NEU', buchungen: [{ bid: '0000007300', datum: heuteIso }] }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.text, /^0 Buchung\(en\) zugeordnet.*1 Buchung\(en\) übersprungen/);
    assert.equal((await sql`select coalesce(assigned, '') as a from tco.bookings where bid = '0000007300'`)[0].a, '', 'bleibt offen');
    await sql`delete from tco.rgkopf where kunde = 'HEUTE SPIELER'`;
    await sql`delete from tco.bookings where bid = '0000007300'`;
  }

  // ---- gezahlt, Zahlungen, Änderungsbelege
  r = await call('POST', `${H}/rechnungen/${rg2}/status`, { aktion: 'bezahlt' });
  assert.equal(r.status, 200);
  r = await call('GET', `/api/audit/object/RECHNUNG/${rg2}`);
  assert.equal(r.status, 200);
  assert.ok(r.body.some((d: any) => d.username === 'admin'));

  // ---- EP3 über n8n
  r = await call('POST', `${H}/import/n8n`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body[0].text, /1 neu/);
  // #103: gelieferter Zeitraum im Protokoll; „ab“ anfordern – ein älterer Workflow übernimmt es nicht → Hinweis
  assert.deepEqual([r.body.at(-1).datei, r.body.at(-1).ok], ['Zeitraum', true]);
  assert.match(r.body.at(-1).text, /Standardzeitraum.*vom 03\.11\.2026 bis 03\.11\.2026/);
  assert.equal((await call('POST', `${H}/import/n8n`, { ab: '01.01.2025' })).status, 400);
  r = await call('POST', `${H}/import/n8n`, { ab: '2025-01-01' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.at(-1).ok, /übernimmt den Zeitraum aber nicht/.test(r.body.at(-1).text)], [false, true]);
  mock.ep3Ab = true;
  r = await call('POST', `${H}/import/n8n`, { ab: '2025-01-01' });
  assert.deepEqual([r.body.at(-1).ok, /Angefordert ab 01\.01\.2025/.test(r.body.at(-1).text)], [true, true]);
  mock.ep3Ab = false;

  // ---- EP3-Abgleich (#20): simuliert, schreibt nichts; nur in den letzten 5 Tagen angelegte, im Portal fehlende Buchungen
  const tagIso = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const vorher = Number((await sql`select count(*)::int as n from tco.bookings`)[0].n);
  mock.ep3Csv = 'BID;DATUM;TIME_START;TIME_ENDE;KUNDE;STATUS;PLATZ;ERSTELLT\n'
    + `900;2026-11-03;10:00;11:00;Erika Muster;single;Halle;${tagIso(-2)}\n`        // schon im Portal
    + `901;${tagIso(3)};18:00;19:00;Neu Kunde;single;Halle;${tagIso(-1)}\n`         // fehlt → Abweichung
    + `902;${tagIso(4)};18:00;19:00;Alt Kunde;single;Halle;${tagIso(-20)}\n`         // vor mehr als 5 Tagen angelegt
    + `903;${tagIso(5)};18:00;19:00;Storno Kunde;cancelled;Halle;${tagIso(0)}\n`;   // storniert
  r = await call('GET', `${H}/import/abgleich`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.pruefbar, true);
  assert.deepEqual(r.body.fehlend.map((f: any) => [f.bid, f.kunde, f.platz]), [['0000000901', 'NEU KUNDE', 'Halle']]);
  assert.equal(r.body.geprueft, 2);
  assert.match(r.body.text, /1 Buchung\(en\) seit .* nicht im Portal/);
  assert.equal(Number((await sql`select count(*)::int as n from tco.bookings`)[0].n), vorher, 'nichts geschrieben');
  mock.ep3Csv = 'BID;DATUM;TIME_START;TIME_ENDE;KUNDE;STATUS;ERSTELLT\n' + `900;2026-11-03;10:00;11:00;Erika Muster;single;${tagIso(-2)}\n`;
  r = await call('GET', `${H}/import/abgleich`);
  assert.deepEqual([r.body.pruefbar, r.body.fehlend.length], [true, 0]);
  assert.match(r.body.text, /keine neuen Buchungen/);
  mock.ep3Csv = '';
  r = await call('GET', `${H}/import/info`);
  assert.match(r.body.stichtag, /^\d{4}-\d{2}-\d{2}$/);
});

test('Rechnungen verwalten: BID-Format SAP/EP3, Abo als Einzel, Sommer-Abos', async () => {
  // Bestand aus SAP (10-stellige BID): abgerechnet, irrelevant, Abo als Einzel
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, assigned) values
    ('0000007001', '2026-10-10', '10:00', '11:00', 'ANDREAS THEWES', '1', 'X'),
    ('0000007002', '2026-10-11', '10:00', '11:00', 'EVA SCHEID', '1', 'Y'),
    ('0000007100', '2026-10-09', '18:00', '19:00', 'TINA NOACK', '3', '')`;
  await sql`insert into tco.bookings_ch (bid, status_abw) values ('0000007100', '1')`;
  // früherer Portal-Import ohne führende Nullen → Duplikate; Migration 009 räumt auf
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, assigned) values
    ('7001', '2026-10-10', '10:00', '11:00', 'ANDREAS THEWES', '1', ''),
    ('7002', '2026-10-11', '10:00', '11:00', 'EVA SCHEID', '1', ''),
    ('7100', '2026-10-16', '18:00', '19:00', 'TINA NOACK', '3', '')`;
  const mig = fs.readFileSync(new URL('../../modules/tco/server/migrations/009_bid_format.sql', import.meta.url), 'utf8');
  await sql.unsafe(mig);
  const rest = await sql`select bid, datum::text, assigned from tco.bookings where bid like '%70%' or bid like '%71%' order by bid, datum`;
  assert.deepEqual(rest.map((x) => [x.bid, x.datum, x.assigned]), [
    ['0000007001', '2026-10-10', 'X'], ['0000007002', '2026-10-11', 'Y'], ['0000007100', '2026-10-09', ''], ['0000007100', '2026-10-16', ''],
  ]);

  // EP3-Import ohne führende Nullen trifft den SAP-Satz
  let r = await call('POST', `${H}/import/datei`, { name: 'b.csv', data: b64('BID;DATUM;TIME_START;TIME_ENDE;KUNDE;STATUS;SQUARE\n7002;11.10.2026;10:00;11:00;Eva Scheid;single;Halle\n7100;23.10.2026;18:00;19:00;Tina Noack;subscription;Halle\n') });
  assert.match(r.body.text, /1 neu, 0 aktualisiert, 1 bereits abgerechnet/);
  r = await call('GET', `${H}/person?kunde=${encodeURIComponent('EVA SCHEID')}`);
  assert.equal(r.body.buchungen.length, 0);
  r = await call('GET', `${H}/person?kunde=${encodeURIComponent('ANDREAS THEWES')}`);
  assert.equal(r.body.buchungen.length, 0);
  // Abo als Einzel: jeder Termin einzeln (16.10. fehlt im EP3-Export dieses Zeitraums → entfallen)
  r = await call('GET', `${H}/person?kunde=${encodeURIComponent('TINA NOACK')}`);
  assert.deepEqual(r.body.buchungen.map((b: any) => [b.bid, b.datum, b.art]), [
    ['0000007100', '2026-10-09', 'Einzel'], ['0000007100', '2026-10-23', 'Einzel']]);

  // Sommer-Abos: Außenplatz entfällt, Halle wird abgerechnet
  r = await call('POST', `${H}/import/datei`, { name: 'b.csv', data: b64('BID;DATUM;TIME_START;TIME_ENDE;KUNDE;STATUS;SQUARE\n' +
    '8001;14.09.2026;18:00;19:00;Yury Klimov;subscription;Platz 1\n8001;21.09.2026;18:00;19:00;Yury Klimov;subscription;Platz 1\n' +
    '8002;15.09.2026;18:00;19:00;Yury Klimov;subscription;Halle\n' +
    '8003;28.09.2026;18:00;19:00;Yury Klimov;subscription;\n8003;05.10.2026;18:00;19:00;Yury Klimov;subscription;\n') });
  r = await call('GET', `${H}/person?kunde=${encodeURIComponent('YURY KLIMOV')}`);
  assert.deepEqual(r.body.buchungen.map((b: any) => [b.bid, b.datum, b.termine]), [['0000008002', '2026-09-15', 1], ['0000008003', '2026-10-05', 1]]);
});

test('Rechnungen ohne Hallenbuchung: Namensabgleich, neuer Kunde, je Person eine Rechnung (#18)', async () => {
  let r = await call('GET', `${H}/sammel/kandidaten`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.some((k: any) => k.key === 'M:0000000012' && k.name === 'Max Meier-Lüdenscheid'));
  assert.ok(r.body.some((k: any) => k.key === 'K:17' && k.info.startsWith('EP3-Kunde')));

  r = await call('POST', `${H}/sammel/namen`, { text: '1. Meier-Lüdenscheid, Max\nErika Muster\nErka Mustr\nHans Neu\n\nErika Muster' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.map((t: any) => [t.zeile, t.vorschlaege[0]?.key ?? null, t.vorschlaege[0]?.punkte ?? null]), [
    ['Meier-Lüdenscheid, Max', 'M:0000000012', 100],
    ['Erika Muster', 'K:17', 100],
    ['Erka Mustr', 'K:17', 70],            // Tippfehler aus der Texterkennung → Vorschlag zur Prüfung
    ['Hans Neu', null, null],
  ]);
  assert.deepEqual([r.body[3].vorname, r.body[3].nachname], ['Hans', 'Neu']);

  assert.equal((await call('POST', `${H}/sammel/bild`, { bild: 'data:text/plain;base64,eA==' })).status, 400);

  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Teilnahme Winterhallenrunde', menge: '1', preis: '25' }, anhaengen: false,
    empfaenger: [{ key: 'M:0000000012' }, { key: 'K:17' }, { neu: { vorname: 'Hans', nachname: 'Neu', email: 'hans@example.org' } }, { key: 'M:0000000012' }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.rechnungen.length, 3, 'doppelte Person nur einmal');
  assert.match(r.body.text, /3 neue Rechnung\(en\), 1 Kunde\(n\) neu angelegt/);
  const [kunde] = await sql`select zuid, nachname, email, status from tco.kunden where nachname = 'Neu'`;
  assert.ok(Number(kunde.zuid) >= 90_000_000);
  assert.deepEqual([kunde.email, kunde.status], ['hans@example.org', 'portal']);
  const hans = r.body.rechnungen.find((x: any) => x.name === 'Hans Neu');
  const [k] = await sql`select kunde, adrnr, betrag::float8 as betrag, status from tco.rgkopf where rgnr_txt = ${hans.rgnr}`;
  assert.deepEqual({ ...k }, { kunde: 'HANS NEU', adrnr: `99${kunde.zuid}`, betrag: 25, status: '1' });

  // erneut mit „anhängen“: dieselbe Person bekommt die Position auf ihre offene Rechnung
  r = await call('POST', `${H}/sammel`, { position: { prod_key: '093', beschreibung: 'Ballkauf', menge: '2', preis: '3,50' }, anhaengen: true, empfaenger: [{ key: `K:${kunde.zuid}` }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.rechnungen[0].rgnr, hans.rgnr);
  assert.equal(r.body.rechnungen[0].neu, false);
  assert.equal((await sql`select betrag::float8 as b from tco.rgkopf where rgnr_txt = ${hans.rgnr}`)[0].b, 32);

  // Person erscheint in der Liste – mit Anschrift-Hinweis (Kunde ohne Straße)
  r = await call('GET', `${H}/personen?status=1`);
  const p = r.body.personen.find((x: any) => x.kunde === 'HANS NEU');
  assert.ok(p, JSON.stringify(r.body.personen.map((x: any) => x.kunde)));
  assert.deepEqual(p.probleme.map((x: any) => x.art), ['ANSCHRIFT']);
});

test('Einmalkunde mit Verein/Firma: Anlage mit Anschrift, Anzeige, Anschrift bearbeiten, Rechnungsdruck', async () => {
  // Nachname oder Firma ist Pflicht
  let r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Einsandgerät', menge: '1', preis: '520' }, anhaengen: false, empfaenger: [{ neu: { vorname: 'Nur', nachname: '' } }],
  });
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.match(r.body.message ?? r.body.error ?? JSON.stringify(r.body), /Nachnamen oder den Verein/);

  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Einsandgerät Sandy', menge: '1', preis: '520' }, anhaengen: false,
    empfaenger: [{ neu: { firma: ' VTC 1892 Reichenbach e.V. ', vorname: 'Sascha', nachname: 'Ruppert', strasse: 'Wiesenweg 16a', plz: '08468', ort: 'Heinsdorfergrund', telefon: '0171 1234567' } }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rg = r.body.rechnungen[0].rgnr;
  const [kd] = await sql`select zuid, firma, vorname, nachname, strasse, plz, wohnort, telefonnummer from tco.kunden where nachname = 'Ruppert'`;
  assert.deepEqual([kd.firma, kd.strasse, kd.plz, kd.wohnort, kd.telefonnummer], ['VTC 1892 Reichenbach e.V.', 'Wiesenweg 16a', '08468', 'Heinsdorfergrund', '0171 1234567']);
  const adrnr = `99${kd.zuid}`;

  // Kandidaten zeigen den Verein, Person mit vollständiger Anschrift ohne Anschrift-Hinweis
  r = await call('GET', `${H}/sammel/kandidaten`);
  assert.ok(r.body.some((k: any) => k.key === `K:${kd.zuid}` && k.name === 'Sascha Ruppert' && /VTC 1892 Reichenbach e\.V\./.test(k.info)));
  r = await call('GET', `${H}/person?kunde=${encodeURIComponent('SASCHA RUPPERT')}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.kontakt.firma, 'VTC 1892 Reichenbach e.V.');
  assert.ok(!r.body.probleme.some((x: any) => x.art === 'ANSCHRIFT'), JSON.stringify(r.body.probleme));

  // Anschrift bearbeiten: nur Hallenkunden (auch aus EP3), Nachname oder Firma Pflicht
  r = await call('PUT', `${H}/kunde/${adrnr}`, { firma: 'VTC 1892 Reichenbach e.V.', vorname: 'Sascha', nachname: 'Ruppert', strasse: 'Wiesenweg 16b', plz: '08468', ort: 'Heinsdorfergrund', email: 'sascha@example.org' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [neu] = await sql`select strasse, email from tco.kunden where zuid = ${kd.zuid}`;
  assert.deepEqual([neu.strasse, neu.email], ['Wiesenweg 16b', 'sascha@example.org']);
  assert.equal((await call('PUT', `${H}/kunde/${adrnr}`, { firma: '', nachname: '' })).status, 400);
  assert.equal((await call('PUT', `${H}/kunde/0000000012`, { nachname: 'X' })).status, 400, 'Mitglieder nicht hier');
  await sql`insert into tco.kunden (zuid, zalias, nachname) values ('7717', 'ep3-7717', 'Altkunde')`;
  assert.equal((await call('PUT', `${H}/kunde/9900007717`, { nachname: 'Altkunde', telefon: '0171 5550000' })).status, 200, 'aus EP3 übernommene Kunden auch');
  assert.equal((await sql`select telefonnummer from tco.kunden where zuid = '7717'`)[0].telefonnummer, '0171 5550000');
  await sql`delete from tco.kunden where zuid = '7717'`;

  // nur Firma (ohne Ansprechpartner) genügt ebenfalls
  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Hallenmiete', menge: '1', preis: '40' }, anhaengen: false,
    empfaenger: [{ neu: { firma: 'Sportfreunde Musterstadt', strasse: 'Am Platz 1', plz: '66649', ort: 'Oberthal' } }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.rechnungen[0].name, 'Sportfreunde Musterstadt');

  // Rechnungs-PDF
  r = await call('GET', `${H}/rechnungen/${rg}/pdf`);
  assert.equal(r.status, 200);
  assert.ok((r.body as Buffer).subarray(0, 4).toString() === '%PDF');
  if (process.env.PDF_OUT) fs.writeFileSync(`${process.env.PDF_OUT}/Hallenrechnung_Einmalkunde_${rg}.pdf`, r.body as Buffer);
});

test('Sammelrechnung: Mannschaftsaufstellung (nuLiga) mit Rang, Position und LK', async () => {
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values
    ('0000000701', 'Alexander', 'Groß', '2015-01-01'), ('0000000702', 'Timo', 'Hinsberger', '2015-01-01'),
    ('0000000703', 'Benjamin', 'Hartyniuk', '2015-01-01'), ('0000000704', 'Torsten', 'Schläfke', '2015-01-01')`;
  // so kommt die Aufstellung aus der Zwischenablage bzw. der Texterkennung
  const text = 'TC Oberthal 1\n1\tGross, Alexander (1, LK5,3)\n2\tHinsberger, Timo (3, LK7,2)\n3 Hartyniuk, Benjamin (9, LK12,7)\n4  Schläfke, Torsten (19, LK20,7)\n';
  let r = await call('POST', `${H}/sammel/namen`, { text });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.map((t: any) => [t.zeile, t.vorschlaege[0]?.key, t.vorschlaege[0]?.punkte]), [
    ['Gross, Alexander', 'M:0000000701', 100],      // „Gross“ = „Groß“
    ['Hinsberger, Timo', 'M:0000000702', 100],
    ['Hartyniuk, Benjamin', 'M:0000000703', 100],
    ['Schläfke, Torsten', 'M:0000000704', 100],
  ], 'Überschrift „TC Oberthal 1“ übergangen, Rang/Position/LK entfernt');
  // jeder bekommt eine Position (eigene Rechnung)
  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Teilnahme Winterhallenrunde', menge: '1', preis: '40' }, anhaengen: false,
    empfaenger: r.body.map((t: any) => ({ key: t.vorschlaege[0].key })),
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.rechnungen.map((x: any) => x.name), ['Alexander Groß', 'Timo Hinsberger', 'Benjamin Hartyniuk', 'Torsten Schläfke']);
  const k = await sql`select adrnr, betrag::float8 as betrag from tco.rgkopf where rgnr_txt = any(${r.body.rechnungen.map((x: any) => x.rgnr)}) order by adrnr`;
  assert.deepEqual(k.map((x) => [x.adrnr, x.betrag]), [['0000000701', 40], ['0000000702', 40], ['0000000703', 40], ['0000000704', 40]]);
});

test('Sammelrechnung: Screenshot in Paperless, erneut lesen per DOKID, Verknüpfung mit den Positionen', async () => {
  mock.ocr = 'TC Oberthal 1\n1 Gross, Alexander (1, LK5,3)\n2 Hinsberger, Timo (3, LK7,2)\n';
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  let r = await call('POST', `${H}/sammel/bild`, { bild: png });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const docId = r.body.docId;
  assert.match(String(mock.docs.get(docId)!.title), /^Sammelrechnung Namensliste/);
  assert.deepEqual(r.body.treffer.map((t: any) => t.vorschlaege[0].key), ['M:0000000701', 'M:0000000702']);

  // erneut lesen per DOKID
  r = await call('POST', `${H}/sammel/dokid`, { dokid: docId });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.treffer.map((t: any) => t.zeile), ['Gross, Alexander', 'Hinsberger, Timo']);
  assert.equal((await call('POST', `${H}/sammel/dokid`, { dokid: 99999 })).status, 404);
  // Dokument ohne erkannten Text
  mock.docs.set(98765, { versions: [], notes: [], meta: {}, title: 'Leer', content: '' });
  r = await call('POST', `${H}/sammel/dokid`, { dokid: 98765 });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /keinen erkannten Text/);

  // Sichern: Beleg an jeder Position, Notiz im Beleg
  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Winterhallenrunde', menge: '1', preis: '40' }, anhaengen: false, belegDocId: docId,
    empfaenger: [{ key: 'M:0000000701' }, { key: 'M:0000000702' }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rg = r.body.rechnungen[0].rgnr;
  const [p] = await sql`select beleg_doc_id from tco.rgpos where rgnr_txt = ${rg}`;
  assert.equal(p.beleg_doc_id, docId);
  assert.match(mock.docs.get(docId)!.notes.at(-1)!, new RegExp(`Grundlage für 2 Rechnung\\(en\\) „Winterhallenrunde“: ${rg} \\(Alexander Groß\\)`));
  r = await call('GET', `${H}/rechnungen/${rg}`);
  assert.equal(r.body.positionen[0].beleg_doc_id, docId);
  assert.equal((await call('GET', `${H}/paperless/${docId}/pdf`)).status, 200, 'verknüpfter Beleg darf geöffnet werden');

  // Verwerfen: verknüpfter Beleg bleibt unverändert, unbenutzter neuer Beleg bekommt Tag „verworfen“ und Notiz – gelöscht wird nie
  const notizenVorher = mock.docs.get(docId)!.notes.length;
  await call('POST', `${H}/sammel/verwerfen`, { dokid: docId });
  assert.ok(mock.docs.has(docId));
  assert.equal(mock.docs.get(docId)!.notes.length, notizenVorher, 'verknüpfter Beleg wird nicht gekennzeichnet');
  r = await call('POST', `${H}/sammel/bild`, { bild: png });
  const neu = r.body.docId;
  await call('POST', `${H}/sammel/verwerfen`, { dokid: neu });
  assert.ok(mock.docs.has(neu), 'unbenutzter Screenshot bleibt in Paperless – das Portal löscht nicht');
  assert.deepEqual((mock.docs.get(neu)!.meta as { tags?: number[] }).tags, [9], 'Tag „verworfen“');
  assert.match(mock.docs.get(neu)!.notes.at(-1)!, /Sammelrechnung verworfen am .* durch Admin – Beleg wird nicht verwendet/);
  await call('POST', `${H}/sammel/verwerfen`, { dokid: 98765 });
  assert.ok(mock.docs.has(98765), 'fremdes Dokument bleibt');
  assert.ok(!(mock.docs.get(98765)!.meta as { tags?: number[] } | undefined)?.tags, 'fremdes Dokument bleibt ohne Tag');
});

test('Rechnung ohne Hallenbuchung aus Spielbericht: Winterhallenrunde, eigene Mannschaft bzw. SG, Gewicht = Einsätze', async () => {
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt) values
    ('0000000721', 'Anton', 'Eins', '2015-01-01'), ('0000000722', 'Bernd', 'Zwei', '2015-01-01'),
    ('0000000724', 'Dieter', 'Vier', '2015-01-01'), ('0000000725', 'Paul', 'Fünf', '2015-01-01')`;
  await sql`insert into tco.mitgliedera (adrnr, id_nr) values ('0000000721', '28877001'), ('0000000722', '28877002'), ('0000000724', '28877004')`;
  const sp = (rang: number, name: string, id_nr: string | null) => ({ rang, name, id_nr });
  const P1 = sp(1, 'Anton Eins', '28877001'), P2 = sp(2, 'Bernd Zwei', '28877002'), P3 = sp(3, 'Gast Spieler', null), P4 = sp(4, 'Dieter Vier', '28877004'), P5 = sp(5, 'Paul Fünf', null);
  const g = sp(1, 'Gegner X', '28877099');
  const m = (a: unknown[], b: unknown[]) => ({ a, b, saetze: [[6, 2], [6, 3], [null, null]], wertung: 'gespielt', sieger: null });
  const daten = {
    format: '4er', osr: '', zuschauer: null, beginn: '', ende: '', bemerkungen: '',
    einzel: [m([P1], [g]), m([P2], [g]), m([P3], [g]), m([P4], [g])],
    doppel: [m([P1, P2], [g, g]), m([P3, P5], [g, g])],
  };
  const [w] = await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values
    ('Winter 2026/27', '2026-11-14', 'Herren 40 Winter Bezirksliga', 'SG Altenkessel/Oberthal 1', 'TV Musterdorf 1') returning id`;
  const [s] = await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values
    ('Sommer 2026', '2026-06-06', 'Herren 40 Bezirksliga', 'TC Oberthal 1', 'TV Xdorf 1') returning id`;
  await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values ('Winter 2026/27', '2026-12-05', 'Herren Winter', 'TC Oberthal 2', 'TV Ydorf 1')`;
  await sql`insert into tco.sb_berichte (spieltag_id, daten) values (${w.id}, ${sql.json(daten as never)}), (${s.id}, ${sql.json(daten as never)})`;

  let r = await call('GET', `${H}/sammel/spieltage`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const t = r.body.find((x: any) => x.id === w.id);
  assert.ok(t, 'Spieltag der Winterhallenrunde mit SG fehlt');
  assert.deepEqual([t.mannschaft, t.eigene, t.spieler, t.einzel, t.doppel], ['Herren 40', ['SG Altenkessel/Oberthal 1'], 5, 4, 4]);
  assert.ok(!r.body.some((x: any) => x.id === s.id), 'Sommer-Spieltag gehört nicht zur Winterhallenrunde');

  r = await call('POST', `${H}/sammel/spieltag`, { id: w.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.titel, 'Herren 40: SG Altenkessel/Oberthal 1 – TV Musterdorf 1');
  assert.equal(r.body.positionstext, 'Spielbericht 14.11.2026 SG Altenkessel/Oberthal 1 - TV Musterdorf 1');
  assert.deepEqual(r.body.treffer.map((x: any) => [x.vorschlaege[0]?.key ?? null, x.gewicht, x.einzel, x.doppel]), [
    ['M:0000000721', 2, 1, 1],     // über die ID-Nr.
    ['M:0000000722', 2, 1, 1],
    [null, 2, 1, 1],               // nicht im Verein: neuer Kunde
    ['M:0000000724', 1, 1, 0],
    ['M:0000000725', 1, 0, 1],     // ohne ID-Nr. über den Namen
  ]);
  assert.match(r.body.treffer[0].zeile, /Anton Eins \(1× Einzel, 1× Doppel\)/);
  assert.equal(r.body.produkt, '400', 'Produkt der Winterhallenrunde aus den Einstellungen (Vorgabe 400)');
  r = await call('POST', `${H}/sammel/spieltag`, { id: s.id });
  assert.equal(r.status, 400);
  assert.match(r.body.message ?? JSON.stringify(r.body), /Winterhallenrunde/);

  // Rechnungen erzeugen → Spieltag gilt als verrechnet und wird nicht erneut angeboten
  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Spielbericht 14.11.2026 SG Altenkessel/Oberthal 1 - TV Musterdorf 1', menge: '1', preis: null }, anhaengen: false, spieltagId: w.id,
    empfaenger: [{ key: 'M:0000000721', rgnr: 'NEU', preis: 6 }, { key: 'M:0000000722', rgnr: 'NEU', preis: 6 }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [v] = await sql`select verrechnet_am, verrechnet_von from tco.sb_spieltage where id = ${w.id}`;
  assert.ok(v.verrechnet_am, 'Spieltag als verrechnet gekennzeichnet');
  const [pt] = await sql`select description from tco.rgpos where rgnr_txt = ${r.body.rechnungen[0].rgnr} order by rgpos desc limit 1`;
  assert.equal(pt.description, 'Spielbericht 14.11.2026 SG Altenkessel/Oberthal 1 - TV Musterdorf 1', 'Positionstext = Text des Spielberichts (über 40 Zeichen)');
  r = await call('GET', `${H}/sammel/spieltage`);
  assert.ok(!r.body.some((x: any) => x.id === w.id), 'verrechneter Spieltag wird nicht mehr angeboten');
  r = await call('POST', `${H}/sammel/spieltag`, { id: w.id });
  assert.equal(r.status, 400);
  assert.match(r.body.message ?? JSON.stringify(r.body), /bereits verrechnet/);
  // ein zweites Mal verrechnen schlägt fehl und bucht nichts
  const vorher = (await sql`select count(*)::int as n from tco.rgpos`)[0].n;
  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Spieltag 14.11.2026', menge: '1', preis: null }, anhaengen: false, spieltagId: w.id,
    empfaenger: [{ key: 'M:0000000724', rgnr: 'NEU', preis: 6 }],
  });
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.equal((await sql`select count(*)::int as n from tco.rgpos`)[0].n, vorher);
});

test('Kontrolle Winterhallenrunde: alle eingesetzten Spieler je Spieltag mit Rechnung, Hauptzahler, ausgelassen und offen', async () => {
  // baut auf dem Spieltag 14.11.2026 des vorigen Tests auf (abgerechnet ohne Verknüpfung: Anton Eins und Bernd Zwei)
  const sp = (rang: number, name: string, id_nr: string | null) => ({ rang, name, id_nr });
  const P1 = sp(1, 'Anton Eins', '28877001'), P3 = sp(3, 'Gast Spieler', null), P4 = sp(4, 'Dieter Vier', '28877004');
  const g = sp(1, 'Gegner X', '28877099');
  const m = (a: unknown[], b: unknown[]) => ({ a, b, saetze: [[6, 2], [6, 3], [null, null]], wertung: 'gespielt', sieger: null });
  const daten = { format: '4er', osr: '', zuschauer: null, beginn: '', ende: '', bemerkungen: '', einzel: [m([P1], [g]), m([P3], [g]), m([P4], [g])], doppel: [m([P1, P4], [g, g])] };
  const [x] = await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values
    ('Winter 2026/27', '2026-11-21', 'Herren 40 Winter Bezirksliga', 'TC Oberthal 1', 'TV Zdorf 1') returning id`;
  const [y] = await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values
    ('Winter 2026/27', '2026-11-28', 'Herren 40 Winter Bezirksliga', 'TV Wdorf 1', 'TC Oberthal 1') returning id`;
  const [j] = await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values
    ('Winter 2026/27', '2026-11-29', 'Junioren U18 Winter', 'TC Oberthal 1', 'TV Jdorf 1') returning id`;
  const daten2 = { ...daten, einzel: daten.einzel.map((e: any) => ({ ...e, a: e.b, b: e.a })), doppel: daten.doppel.map((e: any) => ({ ...e, a: e.b, b: e.a })) };
  await sql`insert into tco.sb_berichte (spieltag_id, daten) values (${x.id}, ${sql.json(daten as never)}), (${y.id}, ${sql.json(daten2 as never)}), (${j.id}, ${sql.json(daten as never)})`;

  // Spieltag 21.11.: Anton selbst, Dieter über den Hauptzahler Anton, der Gast bewusst ausgelassen
  let r = await call('POST', `${H}/sammel/spieltag`, { id: x.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const tr = Object.fromEntries(r.body.treffer.map((t: any) => [t.spielerName, t]));
  assert.equal(tr['Gast Spieler'].spieler, 'n:gast spieler');
  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Spielbericht 21.11.2026 TC Oberthal 1 - TV Zdorf 1', menge: '1', preis: null }, anhaengen: false, spieltagId: x.id,
    empfaenger: [
      { key: 'M:0000000721', rgnr: 'NEU', preis: 10, spieler: tr['Anton Eins'].spieler, spielerName: 'Anton Eins' },
      { key: 'M:0000000724', rgnr: 'NEU', preis: 5, zahler: 'M:0000000721', spieler: tr['Dieter Vier'].spieler, spielerName: 'Dieter Vier' },
    ],
    ausgelassen: [{ spieler: tr['Gast Spieler'].spieler, spielerName: 'Gast Spieler', grund: 'zahlt Heimatverein' }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rg = r.body.rechnungen[0].rgnr;
  assert.equal(r.body.rechnungen[1].rgnr, rg, 'Dieter auf Antons Rechnung');

  r = await call('GET', `${H}/winterkontrolle`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.saison, 'Winter 2026/27');
  const tage = r.body.spieltage.map((t: any) => t.datum);
  assert.deepEqual(tage, ['2026-11-14', '2026-11-21', '2026-11-28'], 'Jugend und Spieltage ohne Bericht fehlen, Reihenfolge nach Datum');
  // gespielter Spieltag ohne Spielbericht (05.12., TC Oberthal 2) fehlt nicht stillschweigend
  assert.deepEqual(r.body.ohneBericht.map((o: any) => [o.datum, o.mannschaft, o.heim, o.auswaerts]), [['2026-12-05', 'Herren II', 'TC Oberthal 2', false]], 'Mannschaft mit Nummer der eigenen Mannschaft');
  const st = (datum: string, name: string) => r.body.spieltage.find((t: any) => t.datum === datum).einsaetze.find((e: any) => e.name === name);
  // 21.11. mit Verknüpfung
  assert.deepEqual(['stand', 'rgnr', 'betrag', 'hauptzahler', 'quelle'].map((k) => st('2026-11-21', 'Anton Eins')[k]), ['ABGERECHNET', rg, 10, false, 'LINK']);
  assert.deepEqual(['stand', 'rgnr', 'betrag', 'hauptzahler', 'an'].map((k) => st('2026-11-21', 'Dieter Vier')[k]), ['ABGERECHNET', rg, 5, true, 'Anton Eins']);
  assert.deepEqual(['stand', 'grund'].map((k) => st('2026-11-21', 'Gast Spieler')[k]), ['AUSGELASSEN', 'zahlt Heimatverein']);
  // 14.11. ohne Verknüpfung: über den Positionstext; nicht übernommene Spieler gelten als ausgelassen
  assert.deepEqual(['stand', 'betrag', 'quelle'].map((k) => st('2026-11-14', 'Anton Eins')[k]), ['ABGERECHNET', 6, 'TEXT']);
  assert.equal(st('2026-11-14', 'Paul Fünf').stand, 'UNKLAR', 'alte Abrechnung ohne Verknüpfung: keine Rechnung gefunden statt ausgelassen');
  assert.equal(r.body.summe.unklar, 3);
  // Rechnung mit anderem Text auf Konto 8009: über Konto und Namen zugeordnet (Paul am 14.11., Dieter als „für …“ beim Hauptzahler Paul);
  // eine Position auf einem anderen Konto und eine vor der Runde zählen nicht
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, adrnr, status, angelegt_am, betrag, bezahlt) values ('2026_901', 2026, 901, 'PAUL FÜNF', '0000000725', '4', '2026-11-20', 21, '2026-11-25')`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, datum, dauer, prod_key, preis, description, erloeskonto) values
    ('2026_901', 1, '2026-11-20', '1', '093', 7, 'Teilnahme Winterhallenrunde', '8009'),
    ('2026_901', 2, '2026-11-20', '1', '093', 8, 'für Dieter Vier – Winterhallenrunde 28.11.', '8009'),
    ('2026_901', 3, '2026-11-20', '1', '093', 6, 'Bälle', '8003'),
    ('2026_901', 4, '2026-09-01', '1', '093', 5, 'Sommer', '8009')`;
  r = await call('GET', `${H}/winterkontrolle`);
  assert.deepEqual(['stand', 'rgnr', 'betrag', 'quelle', 'rgStatus', 'bezahlt'].map((k) => st('2026-11-14', 'Paul Fünf')[k]), ['ABGERECHNET', '2026_901', 7, 'KONTO', '4', '2026-11-25']);
  assert.deepEqual(['stand', 'rgnr', 'betrag', 'hauptzahler', 'an'].map((k) => st('2026-11-28', 'Dieter Vier')[k]), ['ABGERECHNET', '2026_901', 8, true, 'Paul Fünf'], 'Datum im Text bestimmt den Spieltag');
  assert.equal(st('2026-11-14', 'Dieter Vier').stand, 'UNKLAR', 'jede Position zählt nur einmal');
  assert.equal(r.body.summe.unklar, 2);
  await sql`delete from tco.rgpos where rgnr_txt = '2026_901'`;
  await sql`delete from tco.rgkopf where rgnr_txt = '2026_901'`;
  r = await call('GET', `${H}/winterkontrolle`);
  assert.equal(r.body.summe.ausgelassen, 1, 'ausgelassen nur, wenn bewusst gewählt');
  // 28.11. (Auswärtsspiel, noch nicht abgerechnet): offen
  assert.equal(st('2026-11-28', 'Dieter Vier').stand, 'OFFEN');
  // Preis ohne Rechnung: Hallenpreis des Spieltags (Produkt 400 aus den Einstellungen) nach Einsätzen verteilt – nur für nicht abgerechnete Einsätze
  await sql`delete from tco.produkte where prod_key = '400'`;
  assert.equal((await call('GET', `${H}/winterkontrolle`)).body.summe.richt, 0, 'ohne Produkt kein Preis ohne Rechnung');
  await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis) values ('400', '2026-01-01', '2026-11-25', 'Spieltag Winterhallenrunde', 50), ('400', '2026-11-26', '9999-12-31', 'Spieltag Winterhallenrunde', 80)`;
  r = await call('GET', `${H}/winterkontrolle`);
  assert.equal(r.body.richtProdukt, '400 Spieltag Winterhallenrunde');
  // 28.11. (80 €): Anton 2 Einsätze, Gast 1, Dieter 2 – alle offen
  assert.deepEqual(['Anton Eins', 'Gast Spieler', 'Dieter Vier'].map((n) => st('2026-11-28', n).richtpreis), [32, 16, 32]);
  // 21.11. (50 €, Preis am Spieltag): nur der ausgelassene Gast, die Abgerechneten behalten ihren Rechnungsbetrag
  assert.equal(st('2026-11-21', 'Gast Spieler').richtpreis, 10);
  assert.equal(st('2026-11-21', 'Anton Eins').richtpreis ?? null, null);
  // Produkt erst nach dem Spieltag gültig: dessen erster Preis gilt
  await sql`update tco.produkte set valid_from = '2026-11-22' where prod_key = '400' and valid_to = '2026-11-25'`;
  assert.equal((await call('GET', `${H}/winterkontrolle`)).body.spieltage.find((t: any) => t.datum === '2026-11-21').einsaetze.find((e: any) => e.name === 'Gast Spieler').richtpreis, 10);
  assert.equal(st('2026-11-21', 'Anton Eins').betrag, 10);
  {
    const { winterSicht: ws0 } = await import('../../modules/tco/server/halle/winterkontrolle-sicht.js');
    const a0 = ws0(r.body).spieler.find((s) => s.name === 'Anton Eins')!;
    assert.equal(a0.richt, 32, 'Summe je Spieler nur aus Einsätzen ohne Rechnung');
    assert.equal(a0.betrag, 16, 'Preis ohne Rechnung zählt nicht zum Betrag');
    assert.equal(a0.allesBezahlt, false, 'offene Rechnungen: kein Haken');
    assert.equal(a0.offenBetrag, 48, 'noch offen: unbezahlte Rechnungen (16) plus Preis des nicht abgerechneten Einsatzes (32)');
    // alle Rechnungen bezahlt → Haken
    await sql`update tco.rgkopf set status = '4' where rgnr_txt in (select distinct rgnr from (select unnest(${a0.rg}::text[]) as rgnr) x)`;
    const r2 = await call('GET', `${H}/winterkontrolle`);
    assert.equal(ws0(r2.body).spieler.find((s) => s.name === 'Anton Eins')!.allesBezahlt, true);
    assert.equal(ws0(r2.body).spieler.find((s) => s.name === 'Anton Eins')!.offenBetrag, 32, 'bezahlte Rechnungen zählen nicht mehr zu noch offen');
    assert.equal(ws0(r2.body).spieler.find((s) => s.name === 'Gast Spieler')!.offenBetrag, 16, 'ausgelassener Einsatz zählt nicht zu noch offen');
    assert.equal(ws0(r2.body).spieler.find((s) => s.name === 'Gast Spieler')!.allesBezahlt, false, 'ohne Rechnung kein Haken');
    await sql`update tco.rgkopf set status = '1' where rgnr_txt = any(${a0.rg})`;
  }
  // je Spieler: Summen über alle Spieltage, Nichtmitglied gekennzeichnet
  const anton = r.body.spieler.find((s: any) => s.name === 'Anton Eins');
  assert.deepEqual(['mitglied', 'spieltage', 'abgerechnet', 'offen', 'betrag'].map((k) => anton[k]), [true, 3, 2, 1, 16]);
  assert.equal(r.body.spieler.find((s: any) => s.name === 'Gast Spieler').mitglied, false);
  assert.ok(!r.body.spieler.some((s: any) => s.name === 'Gegner X'), 'Gegner erscheinen nie');
  // Filter der Anzeige (gemeinsam mit dem Ausdruck): nur offene, nur Nichtmitglieder
  const { winterSicht } = await import('../../modules/tco/server/halle/winterkontrolle-sicht.js');
  assert.deepEqual(winterSicht(r.body, { nurOffen: true }).spieltage.map((t) => t.datum), ['2026-11-28']);
  assert.deepEqual(winterSicht(r.body, { nurGaeste: true }).spieler.map((s) => s.name), ['Gast Spieler']);
  // Ausdruck im TCO-Layout: PDF in DIN A4 mit den Filtern der Anzeige
  const pdf = await call('GET', `${H}/winterkontrolle/pdf?nurOffen=1`);
  assert.equal(pdf.status, 200);
  assert.match(pdf.ct, /application\/pdf/);
  assert.equal((pdf.body as Buffer).subarray(0, 5).toString(), '%PDF-');
  assert.match((pdf.body as Buffer).toString('latin1'), /MediaBox \[0 0 595\.2\d* 841\.8\d*\]/, 'DIN A4 hoch');

  // Spieltage ohne Spielbericht (vor dem nuLiga-Import abgerechnet, Torsten 14.12.2026): Positionen „Winterhallenrunde <Datum>“ auf
  // Konto 8003 (Produkt 093) bilden eigene Spieltage; Jugend, Daten mit Spielbericht und Positionen außerhalb der Runde nicht
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, adrnr, status, angelegt_am, betrag, bezahlt) values
    ('2026_902', 2026, 902, 'ANTON EINS', '0000000721', '4', '2026-11-10', 47.5, '2026-11-17'),
    ('2026_903', 2026, 903, 'EVA DAME', null, '3', '2026-11-15', 23.75, null),
    ('2026_904', 2026, 904, 'GAST SPIELER', null, '1', '2026-11-24', 23.75, null)`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, datum, dauer, prod_key, preis, description, erloeskonto) values
    ('2026_902', 1, '2026-11-10', '1', '093', 23.75, 'Winterhallenrunde HE40 7.11.2026', '8003'),
    ('2026_902', 2, '2026-11-10', '1', '093', 23.75, 'für Dieter Vier – Winterhallenrunde HE40 7.11.2026', '8003'),
    ('2026_902', 3, '2026-11-10', '1', '093', 10, 'Winterhallenrunde U15 8.11.2026', '8003'),
    ('2026_903', 1, '2026-11-15', '1', '093', 23.75, 'Winterhallenrunde 14.11.2026', '8003'),
    ('2026_904', 1, '2026-11-24', '1', '093', 23.75, 'Winterhallenrunde Sa. 17.10.2026', '8003'),
    ('2026_902', 4, '2026-11-30', '1', '093', 11.5, 'Winterhallenrunde HE40 28.11.2026', '8003')`;
  r = await call('GET', `${H}/winterkontrolle`);
  const tage2 = r.body.spieltage.map((t: any) => [t.datum, t.mannschaft, !!t.ausRechnung, t.einsaetze.length]);
  assert.deepEqual(tage2.filter((t: any) => t[2]), [['2026-10-17', 'Herren 40 I', true, 1], ['2026-11-07', 'Herren 40 I', true, 2]],
    'Spieltage nur aus Rechnungen: 17.10. (Mannschaft aus den Einsätzen des Spielers) und 7.11. (HE40 aus dem Text, Nummer aus den Spielern); 14.11. hat einen Spielbericht, Jugend (U15) zählt nicht');
  const am = (datum: string, name: string) => r.body.spieltage.find((t: any) => t.datum === datum).einsaetze.find((e: any) => e.name === name);
  assert.deepEqual(['stand', 'rgnr', 'betrag', 'quelle', 'einzel', 'doppel'].map((k) => am('2026-11-07', 'Anton Eins')[k]), ['ABGERECHNET', '2026_902', 23.75, 'RECHNUNG', 0, 0]);
  assert.deepEqual(['hauptzahler', 'an'].map((k) => am('2026-11-07', 'Dieter Vier')[k]), [true, 'Anton Eins']);
  assert.equal(am('2026-11-07', 'Anton Eins').key, r.body.spieltage.find((t: any) => t.datum === '2026-11-21').einsaetze.find((e: any) => e.name === 'Anton Eins').key,
    'dieselbe Person, derselbe Schlüssel – in Teil 1 eine Zeile');
  assert.equal(r.body.spieler.filter((s: any) => s.name === 'Anton Eins').length, 1);
  assert.ok(r.body.spieltage.every((t: any) => t.datum !== '2026-11-08'), 'Jugend nie');
  // Spieltag mit Bericht (28.11.), Position auf 8003 nennt genau dieses Datum: abgerechnet über den Text, kein zweiter Spieltag
  assert.deepEqual(['stand', 'rgnr', 'betrag', 'quelle'].map((k) => am('2026-11-28', 'Anton Eins')[k]), ['ABGERECHNET', '2026_902', 11.5, 'TEXT']);
  assert.equal(r.body.spieltage.filter((t: any) => t.datum === '2026-11-28').length, 1);
  // Filter Mannschaften: Mehrfachauswahl, je Mannschaft mit Nummer (Torsten 14.12.2026)
  const sichtMod = await import('../../modules/tco/server/halle/winterkontrolle-sicht.js');
  const ws = sichtMod.winterSicht;
  assert.ok(r.body.spieltage.every((t: any) => t.mannschaft === 'Herren 40 I'), JSON.stringify(r.body.spieltage.map((t: any) => t.mannschaft)));
  assert.equal(ws(r.body, { mannschaften: ['Herren 40 I'] }).spieltage.length, r.body.spieltage.length);
  assert.equal(ws(r.body, { mannschaften: ['Herren 40 II'] }).spieltage.length, 0, 'II ist eine andere Mannschaft');
  const beide = ws(r.body, { mannschaften: ['Herren 40 I', 'Herren II'] });
  assert.deepEqual([beide.spieltage.length, beide.ohneBericht.map((o: any) => o.mannschaft)], [r.body.spieltage.length, ['Herren II']]);
  assert.equal(sichtMod.filterText({ mannschaften: ['Herren 40 I', 'Herren II'] }), 'Herren 40 I, Herren II');
  const pdf2 = await call('GET', `${H}/winterkontrolle/pdf?mannschaften=${encodeURIComponent('Herren 40 I|Herren II')}`);
  assert.equal(pdf2.status, 200);
  await sql`delete from tco.rgpos where rgnr_txt in ('2026_902', '2026_903', '2026_904')`;
  await sql`delete from tco.rgkopf where rgnr_txt in ('2026_902', '2026_903', '2026_904')`;
  r = await call('GET', `${H}/winterkontrolle`);
  assert.ok(!r.body.spieltage.some((t: any) => t.ausRechnung));

  // gelöschte Position: Einsatz wieder offen, mit Hinweis
  await sql`delete from tco.rgpos where rgnr_txt = ${rg} and description like 'für Dieter Vier%'`;
  r = await call('GET', `${H}/winterkontrolle`);
  const d = r.body.spieltage.find((t: any) => t.datum === '2026-11-21').einsaetze.find((e: any) => e.name === 'Dieter Vier');
  assert.equal(d.stand, 'OFFEN');
  assert.match(d.grund, /gelöscht/);
});

test('Rechnungen verwalten aus Spielbericht: nur eigene Spieler (Gegner aus seiner Meldeliste nie), keine Jugend', async () => {
  // Auswärtsspiel der SG (wie 12.12.2026): Gegner versehentlich auch auf unserer Seite eingetragen
  const sp = (rang: number, name: string, id_nr: string | null) => ({ rang, name, id_nr });
  const U1 = sp(1, 'Benjamin Hartl', '28877001'), U2 = sp(2, 'Lennox Lerch', null), G1 = sp(1, 'Jan Kolsch', '55001'), G2 = sp(2, 'Tim Zenz', '55002');
  const m = (a: unknown[], b: unknown[]) => ({ a, b, saetze: [[6, 2], [6, 3], [null, null]], wertung: 'gespielt', sieger: null });
  const daten = { format: '4er', osr: '', zuschauer: null, beginn: '', ende: '', bemerkungen: '',
    einzel: [m([G1], [U1]), m([G2], [U2]), m([G1], [G1]), m([G2], [G2])], doppel: [m([G1, G2], [U1, U2]), m([G1, G2], [G1, G2])] };
  const [a] = await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values
    ('Winter 2026/27', '2026-12-12', 'Herren Verbandsliga VL', 'TZ DJK Sulzbachtal 1', 'SG Altenk./Oberthal 2') returning id`;
  const [j] = await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values
    ('Winter 2026/27', '2026-11-22', 'Junioren U15 Bezirksliga', 'TC Oberthal 1', 'TV Jugenddorf 1') returning id`;
  await sql`insert into tco.sb_berichte (spieltag_id, daten) values (${a.id}, ${sql.json(daten as never)}), (${j.id}, ${sql.json(daten as never)})`;
  const [lg] = await sql`insert into tco.sb_meldelisten (saison, verein, konkurrenz) values ('Winter 2026/27', 'TZ DJK Sulzbachtal', 'Herren') returning id`;
  await sql`insert into tco.sb_meldespieler (liste_id, rang, nachname, vorname, id_nr) values (${lg.id}, 1, 'Kolsch', 'Jan', '55001'), (${lg.id}, 2, 'Zenz', 'Tim', null)`;

  let r = await call('GET', `${H}/sammel/spieltage`);
  assert.ok(!r.body.some((x: any) => x.id === j.id), 'Jugend wird nicht angeboten');
  const t = r.body.find((x: any) => x.id === a.id);
  assert.deepEqual([t.eigene, t.spieler], [['SG Altenk./Oberthal 2'], 2]);
  r = await call('POST', `${H}/sammel/spieltag`, { id: a.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.treffer.map((x: any) => x.zeile.replace(/ \(.*/, '')), ['Benjamin Hartl', 'Lennox Lerch']);
  assert.deepEqual(r.body.ausgelassen, ['Jan Kolsch', 'Tim Zenz']);
  r = await call('POST', `${H}/sammel/spieltag`, { id: j.id });
  assert.equal(r.status, 400);
  assert.match(r.body.message ?? JSON.stringify(r.body), /Jugendmannschaften/);
});

test('Sammelrechnung: bestehende Rechnungen je Person, gezielt anhängen, Splitbuchung', async () => {
  // Groß hat aus dem vorigen Test eine offene Rechnung (In Bearbeitung)
  let r = await call('POST', `${H}/sammel/rechnungen`, { keys: ['M:0000000701', 'M:0000000703', 'M:9999999999'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const gross = r.body['M:0000000701'];
  assert.ok(gross.length >= 1 && gross[0].aenderbar, JSON.stringify(gross));
  assert.deepEqual(r.body['M:9999999999'], []);
  const ziel = gross[0].rgnr;
  const vorher = (await sql`select betrag::float8 as b from tco.rgkopf where rgnr_txt = ${ziel}`)[0].b;

  // fremde Rechnung als Ziel → abgelehnt
  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Test', menge: '1', preis: '1' }, anhaengen: false,
    empfaenger: [{ key: 'M:0000000702', rgnr: ziel }],
  });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /gehört nicht zu Timo Hinsberger/);

  // Splitbuchung 100 € auf drei Personen: Groß an seine Rechnung, die anderen neu; Cent-Rest auf die erste
  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Hallenmiete Medenspiel', menge: '1', preis: null }, anhaengen: false,
    empfaenger: [
      { key: 'M:0000000701', rgnr: ziel, preis: 33.34 },
      { key: 'M:0000000702', rgnr: 'NEU', preis: 33.33 },
      { key: 'M:0000000703', rgnr: 'NEU', preis: '33,33' },
    ],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.rechnungen.map((x: any) => [x.name, x.neu, x.betrag]), [['Alexander Groß', false, 33.34], ['Timo Hinsberger', true, 33.33], ['Benjamin Hartyniuk', true, 33.33]]);
  assert.equal(r.body.rechnungen[0].rgnr, ziel);
  assert.match(r.body.text, /2 neue Rechnung\(en\), 1× an bestehende Rechnung angehängt – zusammen 100,00 €/);
  assert.equal((await sql`select betrag::float8 as b from tco.rgkopf where rgnr_txt = ${ziel}`)[0].b, Math.round((vorher + 33.34) * 100) / 100);

  // Preisvorgabe auch bei festem Produkt (Splitbuchung mit Produktpreis 0)
  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '005', menge: '1' }, anhaengen: false, empfaenger: [{ key: 'M:0000000704', rgnr: 'NEU', preis: 7.5 }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.rechnungen[0].betrag, 7.5);
});

test('Rechnungen verwalten: Hinweise je Laden neu – ß im Namen und Adressnummer der Rechnung', async () => {
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, strasse, plz, ort, email)
            values ('0000000811', 'Alexander', 'Groß', '2020-01-01', 'Hauptstr. 1', '66649', 'Oberthal', 'ag@example.org')
            on conflict do nothing`;
  // Sammelrechnung: EP3-Name in JS-Großschreibung „GROSS“ → Mitglied „Groß“
  let r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Winterhallenrunde', menge: '1', preis: '20' }, anhaengen: false,
    empfaenger: [{ key: 'M:0000000811' }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rgnr = r.body.rechnungen[0].rgnr;
  const [k] = await sql`select kunde from tco.rgkopf where rgnr_txt = ${rgnr}`;
  assert.equal(k.kunde, 'ALEXANDER GROSS');
  r = await call('GET', `${H}/person?kunde=${encodeURIComponent('ALEXANDER GROSS')}`);
  assert.equal(r.body.adrnr, '0000000811');
  assert.deepEqual(r.body.probleme, []);

  // Name passt zu niemandem, aber die Rechnung trägt die Adressnummer → kein Kontakt-Fehler
  await sql`update tco.rgkopf set kunde = 'A. GROSS (LIGA)' where rgnr_txt = ${rgnr}`;
  r = await call('GET', `${H}/person?kunde=${encodeURIComponent('A. GROSS (LIGA)')}`);
  assert.equal(r.body.adrnr, '0000000811');
  assert.ok(!r.body.probleme.some((x: any) => x.art === 'KONTAKT'), JSON.stringify(r.body.probleme));
  r = await call('GET', `${H}/personen?status=1`);
  assert.deepEqual(r.body.personen.find((x: any) => x.kunde === 'A. GROSS (LIGA)').probleme, []);
});

test('Gutschrift: Einzelpreis und Konto frei, Betrag mindert die Rechnung, Konto in der Aufteilung', async () => {
  const { rechnungAufteilung } = await import('../../modules/tco/server/halle/daten.js');
  await sql`insert into tco.fikonten (konto, name) values ('8099', 'Erlösminderungen') on conflict do nothing`;
  await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis) values ('094', '2020-01-01', '9999-12-31', 'Gutschrift', 0)
            on conflict do nothing`;
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status) values ('2026_901', 2026, 901, 'GUTSCHRIFT TEST', 0, '1')`;
  let r = await call('POST', `${H}/rechnungen/2026_901/positionen`, { prod_key: '001', menge: 2 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const miete = r.body.betrag;
  // Preis ohne Minus erfasst → wird negativ; Konto frei wählbar
  r = await call('POST', `${H}/rechnungen/2026_901/positionen`, { prod_key: '094', menge: 1, preis: '12,50', erloeskonto: '8099', beschreibung: 'Gutschrift Ausfall' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.betrag, -12.5);
  r = await call('GET', `${H}/rechnungen/2026_901`);
  const g = r.body.positionen.find((p: any) => p.prod_key === '094');
  assert.deepEqual([g.ep, g.betrag, g.erloeskonto], [-12.5, -12.5, '8099']);
  const teile = await rechnungAufteilung(sql as never, '2026_901');
  assert.deepEqual(teile.find((t: any) => t.konto === '8099')?.betrag, -12.5, JSON.stringify(teile));
  assert.equal(teile.reduce((s: number, t: any) => s + t.betrag, 0), miete - 12.5);
  // ohne Preis bzw. mit unbekanntem Konto abgewiesen; bei normalen Produkten wird kein Konto gespeichert
  assert.equal((await call('POST', `${H}/rechnungen/2026_901/positionen`, { prod_key: '094', menge: 1 })).status, 400);
  assert.equal((await call('POST', `${H}/rechnungen/2026_901/positionen`, { prod_key: '094', menge: 1, preis: 5, erloeskonto: '0000' })).status, 400);
  r = await call('POST', `${H}/rechnungen/2026_901/positionen`, { prod_key: '001', menge: 1, erloeskonto: '8099' });
  assert.equal(r.status, 200);
  const [x] = await sql`select erloeskonto from tco.rgpos where rgnr_txt = '2026_901' and rgpos = ${r.body.rgpos}`;
  assert.equal(x.erloeskonto, null);
});

test('Manuelle Position: Text änderbar, Buchungsposition und versendete Rechnung nicht', async () => {
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status) values ('2026_902', 2026, 902, 'TEXT TEST', 0, '1')`;
  let r = await call('POST', `${H}/rechnungen/2026_902/positionen`, { prod_key: '001', menge: 1, beschreibung: 'Alter Text' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const pos = r.body.rgpos;
  const betrag = r.body.betrag;
  r = await call('PUT', `${H}/rechnungen/2026_902/positionen/${pos}`, { beschreibung: '  Neuer Text  ' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Text geändert/);
  r = await call('GET', `${H}/rechnungen/2026_902`);
  let p = r.body.positionen.find((x: any) => x.rgpos === pos);
  assert.deepEqual([p.beschreibung, p.betrag, p.manuell], ['Neuer Text', betrag, true]);
  // leer → Produkttext; über 80 Zeichen und unbekannte Position abgewiesen
  const [pr] = await sql`select text from tco.produkte where prod_key = '001' order by valid_to desc limit 1`;
  r = await call('PUT', `${H}/rechnungen/2026_902/positionen/${pos}`, { beschreibung: '' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', `${H}/rechnungen/2026_902`);
  p = r.body.positionen.find((x: any) => x.rgpos === pos);
  assert.equal(p.beschreibung, pr.text);
  assert.equal((await call('PUT', `${H}/rechnungen/2026_902/positionen/${pos}`, { beschreibung: 'x'.repeat(81) })).status, 400);
  assert.equal((await call('PUT', `${H}/rechnungen/2026_902/positionen/999`, { beschreibung: 'x' })).status, 400);
  // Sonstiges (093) braucht einen eigenen Text
  r = await call('POST', `${H}/rechnungen/2026_902/positionen`, { prod_key: '093', menge: 1, preis: 5, beschreibung: 'Sonstiges A' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await call('PUT', `${H}/rechnungen/2026_902/positionen/${r.body.rgpos}`, { beschreibung: ' ' })).status, 400);
  // Buchungsposition: Text nicht änderbar
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, time_start, time_ende, dauer, prod_key, preis)
            values ('2026_902', 50, '0000009902', '2026-11-02', '16:00', '17:00', '60', '001', 10)`;
  assert.equal((await call('PUT', `${H}/rechnungen/2026_902/positionen/50`, { beschreibung: 'x' })).status, 400);
  // versendete Rechnung: keine Änderung
  await sql`update tco.rgkopf set status = '3' where rgnr_txt = '2026_902'`;
  assert.equal((await call('PUT', `${H}/rechnungen/2026_902/positionen/${pos}`, { beschreibung: 'Spät' })).status, 400);
});

test('Manuelle Position und Gutschrift: Text, Menge, Einzelpreis und Konto änderbar; Kontierung je Position (#29)', async () => {
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status) values ('2026_903', 2026, 903, 'KONTO TEST', 0, '1')`;
  await sql`insert into tco.fikonten (konto, name) values ('8098', 'Sonstige Erlöse Test') on conflict do nothing`;
  const { rechnungAufteilung } = await import('../../modules/tco/server/halle/daten.js');
  let r = await call('POST', `${H}/rechnungen/2026_903/positionen`, { prod_key: '001', menge: 1, beschreibung: 'Manuell A' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const pos = r.body.rgpos;
  const lesen = async (n: number) => (await call('GET', `${H}/rechnungen/2026_903`)).body.positionen.find((x: any) => x.rgpos === n);
  // Kontierung: ohne abweichendes Konto das Erlöskonto des Produkts bzw. die Hallenmiete
  let p = await lesen(pos);
  const [pr] = await sql`select erloeskonto from tco.produkte where prod_key = '001'
                          order by (current_date between valid_from and valid_to) desc, valid_to desc limit 1`;
  assert.deepEqual([p.konto, p.erloeskonto], [pr.erloeskonto?.trim() || '8003', null]);

  // Menge, Einzelpreis und Konto ändern – der Text bleibt, der Rechnungsbetrag folgt
  r = await call('PUT', `${H}/rechnungen/2026_903/positionen/${pos}`, { menge: '2,5', preis: '8', erloeskonto: '8098' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Menge, Einzelpreis, Konto geändert/);
  p = await lesen(pos);
  assert.deepEqual([p.beschreibung, p.anzahl, p.ep, p.betrag, p.erloeskonto, p.konto, p.konto_name], ['Manuell A', 2.5, 8, 20, '8098', '8098', 'Sonstige Erlöse Test']);
  let [k] = await sql`select betrag::float8 as betrag from tco.rgkopf where rgnr_txt = '2026_903'`;
  assert.equal(k.betrag, 20);
  assert.deepEqual(await rechnungAufteilung(sql as never, '2026_903'), [{ konto: '8098', betrag: 20 }]);

  // ohne Änderung: unverändert; Konto leer → zurück auf das Konto des Produkts
  r = await call('PUT', `${H}/rechnungen/2026_903/positionen/${pos}`, { menge: 2.5, preis: 8 });
  assert.match(r.body.text, /unverändert/);
  r = await call('PUT', `${H}/rechnungen/2026_903/positionen/${pos}`, { erloeskonto: null });
  assert.match(r.body.text, /Konto geändert/);
  p = await lesen(pos);
  assert.deepEqual([p.erloeskonto, p.betrag], [null, 20]);

  // abgewiesen: Menge 0, Preis kein Zahlwert, unbekanntes Konto
  assert.equal((await call('PUT', `${H}/rechnungen/2026_903/positionen/${pos}`, { menge: 0 })).status, 400);
  assert.equal((await call('PUT', `${H}/rechnungen/2026_903/positionen/${pos}`, { preis: 'abc' })).status, 400);
  assert.equal((await call('PUT', `${H}/rechnungen/2026_903/positionen/${pos}`, { erloeskonto: '0000' })).status, 400);

  // Gutschrift: Preis ohne Minus erfasst bleibt negativ; Text und Konto änderbar
  r = await call('POST', `${H}/rechnungen/2026_903/positionen`, { prod_key: '094', menge: 1, preis: 5, beschreibung: 'Gutschrift A' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const gs = r.body.rgpos;
  r = await call('PUT', `${H}/rechnungen/2026_903/positionen/${gs}`, { beschreibung: 'Gutschrift B', menge: 2, preis: 7.5, erloeskonto: '8098' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Text, Menge, Einzelpreis, Konto geändert/);
  p = await lesen(gs);
  assert.deepEqual([p.beschreibung, p.anzahl, p.ep, p.betrag, p.konto], ['Gutschrift B', 2, -7.5, -15, '8098']);
  [k] = await sql`select betrag::float8 as betrag from tco.rgkopf where rgnr_txt = '2026_903'`;
  assert.equal(k.betrag, 5);

  // Buchungsposition: nicht änderbar
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, time_start, time_ende, dauer, prod_key, preis)
            values ('2026_903', 50, '0000009903', '2026-11-02', '16:00', '17:00', '60', '001', 10)`;
  assert.equal((await call('PUT', `${H}/rechnungen/2026_903/positionen/50`, { preis: 5 })).status, 400);
});

test('Sammelversand: Vorschlag „In Bearbeitung“, E-Mail-Adresse je Empfänger, Druck und Versand je Empfänger (#29)', async () => {
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, strasse, plz, ort, email) values
            ('0000000951', 'Sven', 'Sammel', '2020-01-01', 'Hauptstr. 5', '66649', 'Oberthal', 'sven@example.org'),
            ('0000000952', 'Otto', 'Ohnemail', '2020-01-01', 'Hauptstr. 6', '66649', 'Oberthal', null)`;
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, adrnr, betrag, status) values
            ('2026_951', 2026, 951, 'SVEN SAMMEL', '0000000951', 0, '1'), ('2026_952', 2026, 952, 'SVEN SAMMEL', '0000000951', 0, '1'),
            ('2026_953', 2026, 953, 'OTTO OHNEMAIL', '0000000952', 0, '1'), ('2026_954', 2026, 954, 'SVEN SAMMEL', '0000000951', 0, '1'),
            ('2026_955', 2026, 955, 'SVEN SAMMEL', '0000000951', 0, '1')`;
  for (const [rg, preis] of [['2026_951', 30], ['2026_952', 12], ['2026_953', 20], ['2026_954', 8]] as const) {
    const p = await call('POST', `${H}/rechnungen/${rg}/positionen`, { prod_key: '093', menge: 1, preis, beschreibung: 'Sammelversand Test' });
    assert.equal(p.status, 200, JSON.stringify(p.body));
  }
  await sql`update tco.rgkopf set status = '3' where rgnr_txt = '2026_954'`;

  // Vorschlag: nur „In Bearbeitung“; E-Mail-Adresse bzw. Hinweis je Rechnung
  let r = await call('GET', `${H}/sammelversand`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const v = (rg: string) => r.body.find((x: any) => x.rgnr === rg);
  assert.deepEqual([v('2026_951').name, v('2026_951').email, v('2026_951').betrag, v('2026_951').hinweis], ['Sven Sammel', 'sven@example.org', 30, null]);
  assert.equal(v('2026_952').betrag, 12);
  assert.deepEqual([v('2026_953').email, v('2026_953').hinweis], ['', 'Keine E-Mail-Adresse gepflegt']);
  assert.equal(v('2026_954'), undefined);
  assert.match(v('2026_955').hinweis, /keine Positionen/);

  // Versand: je Empfänger eine E-Mail mit allen Rechnungen; ohne E-Mail bzw. anderer Status → Fehlerzeile
  const mails = mock.mails.length;
  // als unzustellbar vermerkt: Rechnungen gehen trotzdem hinaus
  const vm = await sql`update tco.mitglieder set email_unzustellbar_seit = now(), email_unzustellbar_grund = 'Test', email_unzustellbar_adresse = 'sven@example.org', email_unzustellbar_quelle = 'MANUELL' where adrnr = '0000000951'`;
  assert.equal(vm.count, 1);
  assert.equal((await call('POST', `${H}/sammelversand`, { rgnrs: [] })).status, 400);
  r = await call('POST', `${H}/sammelversand`, { rgnrs: ['2026_951', '2026_952', '2026_953', '2026_954', '2026_955'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const z = (rg: string) => r.body.zeilen.find((x: any) => x.rgnrs.includes(rg));
  assert.equal(r.body.zeilen.length, 4, JSON.stringify(r.body));
  assert.deepEqual([z('2026_951').ok, z('2026_951').rgnrs], [true, ['2026_951', '2026_952']], JSON.stringify(r.body));
  assert.match(z('2026_951').text, /E-Mail an sven@example\.org versendet/);
  assert.deepEqual([z('2026_953').ok, z('2026_954').ok, z('2026_955').ok], [false, false, false]);
  assert.match(z('2026_953').text, /Keine E-Mail-Adresse/);
  assert.match(z('2026_954').text, /nicht \(mehr\) im Status/);
  assert.match(r.body.text, /2 Rechnung\(en\) an 1 Empfänger versendet, 3 Fehler/);
  assert.equal(mock.mails.length, mails + 1);
  const m = mock.mails[mock.mails.length - 1];
  assert.deepEqual([m.an, m.modus, m.anwendung, m.anhaenge.length], ['sven@example.org', 'senden', 'HALLENRECHNUNG', 2]);
  assert.match(m.text, /Hallo Sven/);
  const st = await sql`select rgnr_txt, status, doknr, gedruckt from tco.rgkopf where rgnr_txt in ('2026_951', '2026_952', '2026_953') order by rgnr_txt`;
  assert.deepEqual(st.map((x) => x.status), ['3', '3', '1']);
  assert.ok(st[0].doknr && st[0].gedruckt && st[1].doknr);

  // Text der Sammel-E-Mail: Vorlage mit Platzhaltern, geändert je Empfänger gefüllt (#29)
  r = await call('GET', `${H}/sammelversand/mailtext`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.betreff, /\{Rechnungsnummer\}/);
  assert.match(r.body.text, /^Hallo \{Vorname\},/);
  assert.deepEqual(r.body.platzhalter, ['{Vorname}', '{Rechnungsnummer}']);
  const vorlage = r.body;
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, adrnr, betrag, status) values
            ('2026_956', 2026, 956, 'SVEN SAMMEL', '0000000951', 0, '1'), ('2026_957', 2026, 957, 'SVEN SAMMEL', '0000000951', 0, '1')`;
  for (const rg of ['2026_956', '2026_957']) {
    assert.equal((await call('POST', `${H}/rechnungen/${rg}/positionen`, { prod_key: '093', menge: 1, preis: 9, beschreibung: 'Mailtext Test' })).status, 200);
  }
  assert.equal((await call('POST', `${H}/sammelversand`, { rgnrs: ['2026_956'], betreff: ' ', text: 'x' })).status, 400);
  assert.equal((await call('POST', `${H}/sammelversand`, { rgnrs: ['2026_956'], betreff: 'x', text: '  ' })).status, 400);
  r = await call('POST', `${H}/sammelversand`, { rgnrs: ['2026_956'], betreff: 'Hallenrechnung {Rechnungsnummer}', text: 'Guten Tag {Vorname},\nanbei {Rechnungsnummer}.\nBitte bis Monatsende zahlen.' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.zeilen[0].ok, true, JSON.stringify(r.body));
  let sm = mock.mails[mock.mails.length - 1];
  assert.deepEqual([sm.betreff, sm.text], ['Hallenrechnung 2026_956', 'Guten Tag Sven,\nanbei 2026_956.\nBitte bis Monatsende zahlen.']);
  // unveränderte Vorlage: Standardtext ohne Platzhalter
  r = await call('POST', `${H}/sammelversand`, { rgnrs: ['2026_957'], betreff: vorlage.betreff, text: vorlage.text });
  assert.equal(r.body.zeilen[0].ok, true, JSON.stringify(r.body));
  sm = mock.mails[mock.mails.length - 1];
  assert.equal(sm.betreff, 'Rechnung des TC Oberthal 2026_957');
  assert.match(sm.text, /^Hallo Sven,/);
  assert.doesNotMatch(sm.text, /\{/);

  // versendete Rechnungen werden nicht erneut vorgeschlagen
  r = await call('GET', `${H}/sammelversand`);
  assert.ok(!r.body.some((x: any) => ['2026_951', '2026_952'].includes(x.rgnr)));
});

test('Sonstige Produkte (ab 400) in manueller Position und Belegerfassung: Preis vorbelegt, änderbar, Gesamtbetrag aufteilen', async () => {
  const { istSonstigesProdukt } = await import('../../modules/tco/server/halle/preis.js');
  assert.deepEqual(['093', '399', '400', '487', '999', '1000', 'X40'].map(istSonstigesProdukt), [false, false, true, true, true, false, false]);
  await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis) values
    ('487', '2020-01-01', '9999-12-31', 'Ballmaschine Miete', 12), ('488', '2020-01-01', '9999-12-31', 'Sonderumlage', null)`;
  // Auswahl: eigene Liste „sonstige“, die Hallenpreispflege (produkte) bleibt unberührt
  let r = await call('GET', `${H}/preise`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.sonstige.some((p: any) => p.prod_key === '487' && p.preis === 12 && p.text === 'Ballmaschine Miete'));
  assert.ok(!r.body.produkte.some((p: any) => p.prod_key >= '400'));

  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, status) values ('2026_987', 2026, 987, 'SONSTIGE TEST', 0, '1')`;
  // ohne Preis: Produktpreis und -text
  r = await call('POST', `${H}/rechnungen/2026_987/positionen`, { prod_key: '487', menge: 2 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.betrag, 24);
  // abweichender Preis wird übernommen
  r = await call('POST', `${H}/rechnungen/2026_987/positionen`, { prod_key: '487', menge: 1, preis: '9,50', beschreibung: 'Ballmaschine halbe Stunde' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.betrag, 9.5);
  r = await call('GET', `${H}/rechnungen/2026_987`);
  assert.deepEqual(r.body.positionen.map((p: any) => [p.beschreibung, p.betrag]), [['Ballmaschine Miete', 24], ['Ballmaschine halbe Stunde', 9.5]]);
  // Produkt ohne Preis braucht einen Einzelpreis
  r = await call('POST', `${H}/rechnungen/2026_987/positionen`, { prod_key: '488', menge: 1 });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Einzelpreis/);

  // Belegerfassung (Rechnungen ohne Hallenbuchung): Preis je Person angepasst …
  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '487', beschreibung: null, menge: '1', preis: '15' }, anhaengen: false,
    empfaenger: [{ key: 'M:0000000704', rgnr: 'NEU' }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.rechnungen[0].betrag, 15);
  // … und vorbelegter Gesamtbetrag aufgeteilt (Splitbuchung)
  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '488', beschreibung: null, menge: '1', preis: null }, anhaengen: false,
    empfaenger: [{ key: 'M:0000000703', rgnr: 'NEU', preis: 50.01 }, { key: 'M:0000000704', rgnr: 'NEU', preis: 50 }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.rechnungen.map((x: any) => x.betrag), [50.01, 50]);
});

test('Job „Hallenbuchungen automatisch zuordnen“: ordnet alle erlaubten offenen Buchungen zu, nicht gespielte bleiben offen', async () => {
  const { TCO_JOBS } = await import('../../modules/tco/server/jobs.js');
  // Kopie einer gespielten, abrechenbaren Buchung als offene Buchung eines neuen Kunden
  await sql.begin(async (tx) => {
    await tx`create temp table job_b on commit drop as select * from tco.bookings where bid = '0000000503' limit 1`;
    await tx`update job_b set bid = '0000007401', kunde = 'JOB SPIELER', assigned = ''`;
    await tx`insert into tco.bookings select * from job_b`;
  });
  const vorschau = (await call('GET', `${H}/auto`)).body.find((x: any) => x.kunde === 'JOB SPIELER');
  assert.ok(vorschau?.buchungen.some((b: any) => b.bid === '0000007401' && b.auswahl), JSON.stringify(vorschau));
  const zeilen: string[] = [];
  const ctx = { laufId: 1, manuell: true, von: { id: null, name: 'Admin' }, signal: new AbortController().signal,
    log: (t: string) => { zeilen.push(t); }, leer: () => undefined };
  const text = await TCO_JOBS.find((j) => j.id === 'tco.halle.autozuordnung')!.ausfuehren(ctx as never);
  assert.match(String(text), /\d+ Buchung\(en\) zugeordnet/, zeilen.join('\n'));
  assert.ok(zeilen.some((z) => z.startsWith('JOB SPIELER: 1 Buchung → neue Rechnung')), zeilen.join('\n'));
  const [b] = await sql`select coalesce(assigned, '') as a from tco.bookings where bid = '0000007401'`;
  assert.equal(b.a, 'Y', 'Buchung zugeordnet');
  const rg = await sql`select betrag::float8 as betrag from tco.rgkopf where kunde = 'JOB SPIELER'`;
  assert.equal(rg.length, 1, 'eine neue Rechnung');
  assert.ok(rg[0].betrag > 0);
  // zweiter Lauf: nichts mehr zu tun
  zeilen.length = 0;
  const r2 = await TCO_JOBS.find((j) => j.id === 'tco.halle.autozuordnung')!.ausfuehren(ctx as never);
  assert.doesNotMatch(String(r2), /JOB SPIELER/);
  assert.ok(!zeilen.some((z) => z.startsWith('JOB SPIELER')), 'kein zweites Mal zugeordnet');
});

test('Job „Sammelversand per E-Mail“ (Issue 680): Mindestbetrag je Empfänger, Probelauf, Absender aus den Einstellungen', async () => {
  const { TCO_JOBS } = await import('../../modules/tco/server/jobs.js');
  const job = TCO_JOBS.find((j) => j.id === 'tco.halle.sammelversand')!;
  // alles, was aus den Tests davor noch „In Bearbeitung“ ist, aus dem Weg
  await sql`update tco.rgkopf set status = '3' where status = '1'`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, strasse, plz, ort, email) values
            ('0000000961', 'Jana', 'Jobtest', '2020-01-01', 'Hauptstr. 7', '66649', 'Oberthal', 'jana@example.org'),
            ('0000000962', 'Kurt', 'Kleinbetrag', '2020-01-01', 'Hauptstr. 8', '66649', 'Oberthal', 'kurt@example.org'),
            ('0000000963', 'Nora', 'Niemail', '2020-01-01', 'Hauptstr. 9', '66649', 'Oberthal', null)`;
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, adrnr, betrag, status) values
            ('2026_961', 2026, 961, 'JANA JOBTEST', '0000000961', 0, '1'), ('2026_962', 2026, 962, 'JANA JOBTEST', '0000000961', 0, '1'),
            ('2026_963', 2026, 963, 'KURT KLEINBETRAG', '0000000962', 0, '1'), ('2026_964', 2026, 964, 'NORA NIEMAIL', '0000000963', 0, '1')`;
  // Jana: 12 + 9 = 21 € (erst zusammen über der Grenze), Kurt: 15 € (darunter), Nora: 25 € ohne E-Mail-Adresse
  for (const [rg, preis] of [['2026_961', 12], ['2026_962', 9], ['2026_963', 15], ['2026_964', 25]] as const) {
    const p = await call('POST', `${H}/rechnungen/${rg}/positionen`, { prod_key: '093', menge: 1, preis, beschreibung: 'Job Sammelversand' });
    assert.equal(p.status, 200, JSON.stringify(p.body));
  }
  const zeilen: { t: string; s: string }[] = [];
  let leer = 0;
  const lauf = async (manuell = true) => {
    zeilen.length = 0;
    const ctx = { laufId: 1, manuell, von: { id: null, name: 'system (Jobplanung)' }, signal: new AbortController().signal,
      log: (t: string, s = 'info') => { zeilen.push({ t, s }); }, leer: () => { leer++; } };
    return String(await job.ausfuehren(ctx as never));
  };
  const protokoll = () => zeilen.map((z) => `${z.s}: ${z.t}`).join('\n');
  const status = async (rg: string) => (await sql`select status from tco.rgkopf where rgnr_txt = ${rg}`)[0].status;
  const einstellen = async (e: Record<string, unknown>) => {
    const v = (await call('GET', '/api/m/tco/verein')).body;
    const r = await call('PUT', '/api/m/tco/verein', { ...v, ...e });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  };

  // Vorgabe nach der Installation: 20 €, Probelauf an, kein Absender
  let v = (await call('GET', '/api/m/tco/verein')).body;
  assert.deepEqual([v.halle_versand_mindestbetrag, v.halle_versand_pruefen, v.halle_versand_absender], [20, true, '']);
  assert.equal((await call('PUT', '/api/m/tco/verein', { ...v, halle_versand_mindestbetrag: -1 })).status, 400);

  // Probelauf: nichts gedruckt, nichts versendet – das Protokoll zeigt, wer eine E-Mail bekäme
  let mails = mock.mails.length;
  let text = await lauf();
  assert.match(text, /^Probelauf: 2 Rechnungen an 1 Empfänger wären zu versenden · 1 Empfänger wartet unter dem Mindestbetrag von 20,00 €/, protokoll());
  assert.ok(zeilen.some((z) => z.s === 'info' && /Probelauf: Jana Jobtest <jana@example.org> bekäme 2 Rechnungen \(2026_961, 2026_962\), Summe 21,00 €/.test(z.t)), protokoll());
  assert.ok(zeilen.some((z) => z.s === 'warnung' && /kein Absender gewählt/.test(z.t)), protokoll());
  assert.ok(zeilen.some((z) => z.s === 'warnung' && /Nora Niemail \(2026_964, 25,00 €\): Keine E-Mail-Adresse gepflegt/.test(z.t)), protokoll());
  assert.ok(!zeilen.some((z) => /Kurt/.test(z.t)), 'unter der Grenze: keine Zeile je Empfänger');
  assert.equal(mock.mails.length, mails);
  assert.equal(await status('2026_961'), '1');

  // scharf, aber ohne Absender: nichts versendet, Warnung
  await einstellen({ halle_versand_pruefen: false });
  text = await lauf();
  assert.match(text, /^Nichts versendet: kein Absender/);
  assert.equal(mock.mails.length, mails);

  // Absender aus der Anbindung „E-Mail-Versand“ gewählt: eine E-Mail an Jana mit beiden Rechnungen, Absender wie eingestellt
  assert.equal((await call('PUT', '/api/verbindungen/mail', { einstellungen: { absender: [{ anwendung: 'KASSE', email: 'kasse@tc-oberthal.example', name: 'Kassenwart' }] } })).status, 200);
  await einstellen({ halle_versand_absender: 'kasse@tc-oberthal.example' });
  text = await lauf();
  assert.match(text, /^2 Rechnungen an 1 Empfänger versendet · 1 Empfänger wartet/, protokoll());
  assert.equal(mock.mails.length, mails + 1);
  const m = mock.mails.at(-1);
  assert.deepEqual([m.an, m.absender, m.absender_name, m.anwendung], ['jana@example.org', 'kasse@tc-oberthal.example', 'Kassenwart', 'HALLENRECHNUNG']);
  assert.match(m.text, /^Hallo Jana,/);
  assert.equal(m.anhaenge.length, 2);
  assert.deepEqual([await status('2026_961'), await status('2026_962'), await status('2026_963'), await status('2026_964')], ['3', '3', '1', '1']);
  assert.ok(zeilen.some((z) => z.s === 'warnung' && /Nora Niemail/.test(z.t)), 'ab der Grenze bleibt die fehlende Adresse eine Warnung');

  // Kurt wächst über die Grenze: 15 + 6 = 21 € → im nächsten Lauf dabei
  mails = mock.mails.length;
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, adrnr, betrag, status) values ('2026_965', 2026, 965, 'KURT KLEINBETRAG', '0000000962', 0, '1')`;
  assert.equal((await call('POST', `${H}/rechnungen/2026_965/positionen`, { prod_key: '093', menge: 1, preis: 6, beschreibung: 'Job Sammelversand' })).status, 200);
  text = await lauf();
  assert.match(text, /^2 Rechnungen an 1 Empfänger versendet$/, protokoll());
  assert.equal(mock.mails.at(-1).an, 'kurt@example.org');

  // nichts mehr fällig (Nora unter einer höheren Grenze): Planlauf wird nicht aufbewahrt, keine Warnung
  await einstellen({ halle_versand_mindestbetrag: '30' });
  leer = 0;
  text = await lauf(false);
  assert.match(text, /^Nichts zu versenden: 1 Empfänger wartet unter dem Mindestbetrag von 30,00 €/);
  assert.equal(leer, 1);
  assert.ok(!zeilen.some((z) => z.s === 'warnung'), protokoll());
  v = (await call('GET', '/api/m/tco/verein')).body;
  assert.equal(v.halle_versand_mindestbetrag, 30);

  // Altersgrenze: Rechnung von Nora (25 €, unter 30 €) ist 9 Wochen alt → bei 8 Wochen fällig; ohne E-Mail-Adresse jetzt Warnung
  assert.equal(v.halle_versand_wochen, 0);
  assert.equal((await call('PUT', '/api/m/tco/verein', { ...v, halle_versand_wochen: 200 })).status, 400);
  await sql`update tco.rgkopf set angelegt_am = current_date - 63 where rgnr_txt = '2026_964'`;
  await sql`update tco.mitglieder set email = 'nora@example.org' where adrnr = '0000000963'`;
  await einstellen({ halle_versand_wochen: 8, halle_versand_pruefen: true });
  text = await lauf();
  assert.match(text, /^Probelauf: 1 Rechnung an 1 Empfänger wären zu versenden$/, protokoll());
  assert.ok(zeilen.some((z) => /Nora Niemail <nora@example.org> bekäme 1 Rechnung \(2026_964\), Summe 25,00 € – unter dem Mindestbetrag, älteste Rechnung vom \d\d\.\d\d\.\d{4} \(Altersgrenze 8 Wochen\)/.test(z.t)), protokoll());

  // Sperre je Kunde: der Job lässt Nora aus (Info, keine Warnung); im Dialog bleibt sie versendbar und ist gekennzeichnet
  assert.equal((await call('PUT', `${H}/sammelversand/sperren/0000009999`, { gesperrt: true })).status, 400);
  let sp = await call('PUT', `${H}/sammelversand/sperren/0000000963`, { gesperrt: true, grund: 'zahlt bar' });
  assert.equal(sp.status, 200, JSON.stringify(sp.body));
  sp = await call('GET', `${H}/sammelversand/sperren`);
  assert.deepEqual(sp.body.map((x: any) => [x.adrnr, x.name, x.grund, x.gesperrt_von]), [['0000000963', 'Nora Niemail', 'zahlt bar', 'Admin']]);
  const vs = (await call('GET', `${H}/sammelversand`)).body.find((x: any) => x.rgnr === '2026_964');
  assert.deepEqual([vs.sperre, vs.hinweis], [true, null]);
  await einstellen({ halle_versand_pruefen: false });
  mails = mock.mails.length;
  text = await lauf();
  assert.match(text, /^Nichts zu versenden: 1 Empfänger ist vom automatischen Versand ausgenommen \(zusammen 25,00 €\)/, protokoll());
  assert.ok(zeilen.some((z) => z.s === 'info' && /Nora Niemail: gesperrt für den automatischen Versand/.test(z.t)), protokoll());
  assert.equal(mock.mails.length, mails);
  // Sperre aufheben: jetzt geht die Rechnung über die Altersgrenze hinaus
  assert.equal((await call('PUT', `${H}/sammelversand/sperren/0000000963`, { gesperrt: false })).status, 200);
  text = await lauf();
  assert.match(text, /^1 Rechnung an 1 Empfänger versendet$/, protokoll());
  assert.equal(mock.mails.at(-1).an, 'nora@example.org');
  assert.equal(await status('2026_964'), '3');
});

test('Rechnungen ohne Hallenbuchung: Hauptzahler – Positionen der Kinder auf der Rechnung des Zahlers, Vorgabe aus dem Mitgliederstamm', async () => {
  // Vater mit zwei Söhnen: Lennart hat den Vater als abweichenden Zahler im Stamm, Jonas nicht (Hauptzahler nur für diese Abrechnung)
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, strasse, plz, ort, email, adrnrkih) values
            ('0000000971', 'Bernd', 'Zahlmann', '2020-01-01', 'Hauptstr. 1', '66649', 'Oberthal', 'bernd@example.org', null),
            ('0000000972', 'Lennart', 'Zahlmann', '2020-01-01', 'Hauptstr. 1', '66649', 'Oberthal', null, '0000000971'),
            ('0000000973', 'Jonas', 'Zahlmann', '2020-01-01', 'Hauptstr. 1', '66649', 'Oberthal', null, null)`;
  // Kandidaten: der abweichende Zahler steht als Vorgabe dabei
  let r = await call('GET', `${H}/sammel/kandidaten`);
  const kd = (adrnr: string) => r.body.find((x: any) => x.key === `M:${adrnr}`);
  assert.deepEqual([kd('0000000972').zahler, kd('0000000972').zahlerName], ['M:0000000971', 'Bernd Zahlmann']);
  assert.deepEqual([kd('0000000973').zahler, kd('0000000971').zahler], [null, null]);

  // beide Söhne über den Vater, der Vater selbst mit eigener Position: EINE neue Rechnung auf den Vater mit drei Positionen
  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Spielbericht 05.12.2026 TC Oberthal 1 - TV Scheidt 1', menge: '1', preis: '10' }, anhaengen: false,
    empfaenger: [
      { key: 'M:0000000972', rgnr: 'NEU', zahler: 'M:0000000971', preis: 12 },
      { key: 'M:0000000971', rgnr: 'NEU', preis: 20 },
      { key: 'M:0000000973', rgnr: 'NEU', zahler: 'M:0000000971', preis: 8 },
    ],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rgnr = r.body.rechnungen[0].rgnr;
  assert.deepEqual(r.body.rechnungen.map((x: any) => [x.name, x.rgnr, x.zahler ?? null]),
    [['Lennart Zahlmann', rgnr, 'Bernd Zahlmann'], ['Bernd Zahlmann', rgnr, null], ['Jonas Zahlmann', rgnr, 'Bernd Zahlmann']]);
  assert.match(r.body.text, /^3 Person\(en\): 1 neue Rechnung\(en\), 2× an bestehende Rechnung angehängt, 2× über den Hauptzahler – zusammen 40,00 €/);
  const [kopf] = await sql`select kunde, adrnr, betrag::float8 as betrag from tco.rgkopf where rgnr_txt = ${rgnr}`;
  assert.deepEqual([kopf.kunde, kopf.adrnr, kopf.betrag], ['BERND ZAHLMANN', '0000000971', 40]);
  const pos = await sql`select description, preis::float8 as preis from tco.rgpos where rgnr_txt = ${rgnr} order by rgpos`;
  assert.deepEqual(pos.map((p) => [p.description, p.preis]), [
    ['für Lennart Zahlmann – Spielbericht 05.12.2026 TC Oberthal 1 - TV Scheidt 1', 12],
    ['Spielbericht 05.12.2026 TC Oberthal 1 - TV Scheidt 1', 20],
    ['für Jonas Zahlmann – Spielbericht 05.12.2026 TC Oberthal 1 - TV Scheidt 1', 8],
  ]);
  assert.ok(pos.every((p) => p.description.length <= 80));
  // die Söhne haben keine eigene Rechnung bekommen
  assert.equal((await sql`select 1 from tco.rgkopf where adrnr in ('0000000972', '0000000973')`).length, 0);

  // gewählte Rechnung muss dem Hauptzahler gehören; an seine offene Rechnung lässt sich anhängen
  const fremd = (await sql`select rgnr_txt from tco.rgkopf where adrnr is distinct from '0000000971' and status = '1' limit 1`)[0]?.rgnr_txt
    ?? (await call('POST', `${H}/sammel`, { position: { prod_key: '093', beschreibung: 'Fremd', menge: '1', preis: '1' }, anhaengen: false, empfaenger: [{ key: 'M:0000000973', rgnr: 'NEU' }] })).body.rechnungen[0].rgnr;
  r = await call('POST', `${H}/sammel`, { position: { prod_key: '093', beschreibung: 'Nachtrag', menge: '1', preis: '5' }, anhaengen: false, empfaenger: [{ key: 'M:0000000972', rgnr: fremd, zahler: 'M:0000000971' }] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /gehört nicht zu Bernd Zahlmann/);
  r = await call('POST', `${H}/sammel`, { position: { prod_key: '093', beschreibung: 'Nachtrag', menge: '1', preis: '5' }, anhaengen: false, empfaenger: [{ key: 'M:0000000972', rgnr, zahler: 'M:0000000971' }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.rechnungen[0].rgnr, r.body.rechnungen[0].neu], [rgnr, false]);
  assert.equal((await sql`select betrag::float8 as betrag from tco.rgkopf where rgnr_txt = ${rgnr}`)[0].betrag, 45);
  // Zahler = die Person selbst zählt nicht als Hauptzahler; ohne Angabe bleibt alles wie bisher (eigene Rechnung)
  r = await call('POST', `${H}/sammel`, { position: { prod_key: '093', beschreibung: 'Selbst', menge: '1', preis: '3' }, anhaengen: false, empfaenger: [{ key: 'M:0000000972', rgnr: 'NEU', zahler: 'M:0000000972' }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.rechnungen[0].zahler, undefined);
  assert.equal((await sql`select adrnr from tco.rgkopf where rgnr_txt = ${r.body.rechnungen[0].rgnr}`)[0].adrnr, '0000000972');
});

test('Aus Spielbericht: nur offene Spieltage – jede Übernahme in Rechnungen gilt als abgerechnet, Vermerk im Spielbericht', async () => {
  const sp = (rang: number, name: string, id_nr: string | null) => ({ rang, name, id_nr });
  const P1 = sp(1, 'Anton Eins', '28877001'), P2 = sp(2, 'Bernd Zwei', '28877002'), g = sp(1, 'Gegner X', '28877099');
  const m = (a: unknown[], b: unknown[]) => ({ a, b, saetze: [[6, 2], [6, 3], [null, null]], wertung: 'gespielt', sieger: null });
  const daten = { format: '4er', osr: '', zuschauer: null, beginn: '', ende: '', bemerkungen: '', einzel: [m([P1], [g]), m([P2], [g])], doppel: [m([P1, P2], [g, g])] };
  const [a] = await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values
    ('Winter 2026/27', '2026-12-12', 'Herren 40 Winter Bezirksliga', 'TC Oberthal 1', 'TV Adorf 1') returning id`;
  const [o] = await sql`insert into tco.sb_spieltage (saison, datum, liga, heim, gast) values
    ('Winter 2026/27', '2026-12-13', 'Herren 40 Winter Bezirksliga', 'TC Oberthal 1', 'TV Odorf 1') returning id`;
  await sql`insert into tco.sb_berichte (spieltag_id, daten) values (${a.id}, ${sql.json(daten as never)}), (${o.id}, ${sql.json(daten as never)})`;
  let r = await call('GET', `${H}/sammel/spieltage`);
  assert.ok(r.body.some((x: any) => x.id === a.id) && r.body.some((x: any) => x.id === o.id), 'beide noch offen');

  // Rechnung für Anton zum 12.12. auf anderem Weg (ohne „Aus Spielbericht“): Positionstext des Spielberichts
  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Spielbericht 12.12.2026 TC Oberthal 1 - TV Adorf 1', menge: '1', preis: '7' }, anhaengen: false,
    empfaenger: [{ key: 'M:0000000721', rgnr: 'NEU' }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rg = r.body.rechnungen[0].rgnr;

  r = await call('GET', `${H}/sammel/spieltage`);
  assert.ok(!r.body.some((x: any) => x.id === a.id), 'abgerechneter Spieltag wird nicht mehr angeboten');
  assert.ok(r.body.some((x: any) => x.id === o.id), 'offener Spieltag bleibt');
  const [v] = await sql`select verrechnet_am, verrechnet_von, verrechnet_rgnr from tco.sb_spieltage where id = ${a.id}`;
  assert.ok(v.verrechnet_am);
  assert.deepEqual([v.verrechnet_von, v.verrechnet_rgnr], ['über Rechnung erkannt', [rg]]);

  // Vermerk im Spielbericht und in der Liste
  r = await call('GET', `/api/m/tco/sport/spielberichte/${a.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.abgerechnet?.von, r.body.abgerechnet?.rechnungen], ['über Rechnung erkannt', [rg]]);
  r = await call('GET', `/api/m/tco/sport/spielberichte/${o.id}`);
  assert.equal(r.body.abgerechnet, null);
  r = await call('GET', '/api/m/tco/sport/spielberichte/spieltage');
  assert.ok(r.body.zeilen.find((z: any) => z.id === a.id).abgerechnet);
  assert.equal(r.body.zeilen.find((z: any) => z.id === o.id).abgerechnet, null);

  // Übernahme über den Dialog: Rechnungsnummern stehen ebenfalls am Spieltag
  r = await call('POST', `${H}/sammel`, {
    position: { prod_key: '093', beschreibung: 'Spielbericht 13.12.2026 TC Oberthal 1 - TV Odorf 1', menge: '1', preis: '4' }, anhaengen: false, spieltagId: o.id,
    empfaenger: [{ key: 'M:0000000722', rgnr: 'NEU' }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [w] = await sql`select verrechnet_rgnr from tco.sb_spieltage where id = ${o.id}`;
  assert.deepEqual(w.verrechnet_rgnr, [r.body.rechnungen[0].rgnr]);
});

test('Rechnungen zusammenfassen: Hauptzahler in der Zuordnung, Zusammenfassen mit Status 7, gesperrt nach Versand, zurücknehmen', async () => {
  // Vater zahlt für Adriano (Stamm), Mia hat eine eigene Rechnung
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, eintritt, strasse, plz, ort, email, adrnrkih) values
            ('0000000981', 'Jan', 'Zfvater', '2020-01-01', 'Hauptstr. 9', '66649', 'Oberthal', 'jan@example.org', null),
            ('0000000982', 'Adriano', 'Zfkind', '2020-01-01', 'Hauptstr. 9', '66649', 'Oberthal', null, '0000000981'),
            ('0000000983', 'Mia', 'Zfkind', '2020-01-01', 'Hauptstr. 9', '66649', 'Oberthal', 'mia@example.org', null)`;
  const kopie = async (bid: string, kunde: string) => sql.begin(async (tx) => {
    await tx`create temp table zf_b on commit drop as select * from tco.bookings where bid = '0000000503' limit 1`;
    await tx`update zf_b set bid = ${bid}, kunde = ${kunde}, assigned = ''`;
    await tx`insert into tco.bookings select * from zf_b`;
    return (await tx`select datum::text from zf_b`)[0].datum as string;
  });
  const dA = await kopie('0000007501', 'ADRIANO ZFKIND');
  const dM = await kopie('0000007502', 'MIA ZFKIND');

  // Person: Hauptzahler aus dem Stamm
  let r = await call('GET', `${H}/person?kunde=${encodeURIComponent('ADRIANO ZFKIND')}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.hauptzahler?.name, 'Jan Zfvater');
  // Zuordnung „Neue Rechnung an <Hauptzahler>“: Rechnung auf den Vater, Position „für Adriano …“
  r = await call('POST', `${H}/zuordnen`, { rgnr: 'ZAHLER', kunde: 'ADRIANO ZFKIND', buchungen: [{ bid: '0000007501', datum: dA }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rgV = r.body.rgnr_txt as string;
  const [kv] = await sql`select kunde, adrnr, betrag::float8 as betrag from tco.rgkopf where rgnr_txt = ${rgV}`;
  assert.deepEqual([kv.kunde, kv.adrnr], ['JAN ZFVATER', '0000000981']);
  r = await call('GET', `${H}/rechnungen/${rgV}`);
  assert.match(r.body.positionen[0].beschreibung, /^für Adriano Zfkind – /);
  assert.ok(!r.body.positionen[0].beschreibung.includes('\t'), 'eine Zeile im Ausdruck');
  r = await call('GET', `${H}/person?kunde=${encodeURIComponent('ADRIANO ZFKIND')}`);
  assert.deepEqual(r.body.hauptzahler.rechnungen.map((x: any) => x.rgnr), [rgV]);

  // Mia: eigene Rechnung, gedruckt (Paperless)
  r = await call('POST', `${H}/zuordnen`, { rgnr: 'NEU', kunde: 'MIA ZFKIND', buchungen: [{ bid: '0000007502', datum: dM }] });
  const rgM = r.body.rgnr_txt as string;
  r = await call('POST', `${H}/rechnungen/${rgM}/drucken`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [km] = await sql`select betrag::float8 as betrag, doknr, status from tco.rgkopf where rgnr_txt = ${rgM}`;
  assert.equal(km.status, '2');

  // Kandidaten zu Mias Rechnung: ohne Hauptzahler ist die eigene Rechnung der Vorschlag; Vaters Rechnung kann aufnehmen
  r = await call('GET', `${H}/rechnungen/${rgM}/zusammenfassen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.vorschlag, rgM);
  const kand = (nr: string) => r.body.rechnungen.find((x: any) => x.rgnr === nr);
  assert.equal(kand(rgV).aufnahme, null);
  assert.equal(kand(rgM).abgabe, null);
  assert.equal(kand(rgV).hauptzahler, false, 'Mia hat keinen Hauptzahler');

  // Zusammenfassen: Mia in die Rechnung des Vaters
  r = await call('POST', `${H}/rechnungen/${rgV}/zusammenfassen`, { quellen: [rgM] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.kunde, 'JAN ZFVATER');
  assert.match(r.body.text, new RegExp(`${rgM} \\(Mia Zfkind\\) in Rechnung ${rgV} zusammengefasst`));
  assert.ok(r.body.warnungen.some((x: string) => x.includes(`${rgM}`) || x.includes('neu drucken')) || km.doknr, JSON.stringify(r.body));
  const [q] = await sql`select status, betrag::float8 as betrag, zusammengefasst_in from tco.rgkopf where rgnr_txt = ${rgM}`;
  assert.deepEqual([q.status, q.betrag, q.zusammengefasst_in], ['7', 0, rgV]);
  const [z1] = await sql`select betrag::float8 as betrag from tco.rgkopf where rgnr_txt = ${rgV}`;
  assert.equal(z1.betrag, Math.round((kv.betrag + km.betrag) * 100) / 100);
  const pz = await sql`select fuer, herkunft_rgnr from tco.rgpos where rgnr_txt = ${rgV} order by rgpos`;
  assert.deepEqual(pz.map((p) => [p.fuer, p.herkunft_rgnr]), [['Adriano Zfkind', null], ['Mia Zfkind', rgM]]);
  if (km.doknr) assert.ok(mock.docs.get(Number(km.doknr))!.notes.some((n) => n.startsWith(`Ungültig: Rechnung ${rgM}`)), 'Notiz am alten Ausdruck');
  // die zusammengefasste Rechnung ist nicht mehr druck-, versand- oder bezahlbar und erscheint nicht als offen
  r = await call('POST', `${H}/rechnungen/${rgM}/drucken`);
  assert.equal(r.status, 400);
  r = await call('POST', `${H}/rechnungen/${rgM}/status`, { aktion: 'versendet' });
  assert.equal(r.status, 400);
  r = await call('GET', `${H}/rechnungen/${rgV}/zusammenfassen`);
  assert.ok(!r.body.rechnungen.some((x: any) => x.rgnr === rgM));
  r = await call('GET', `${H}/person?kunde=${encodeURIComponent('JAN ZFVATER')}&status=1,2,3,5`);
  assert.deepEqual(r.body.rechnungen.find((x: any) => x.rgnr_txt === rgV).aufgenommen, [{ rgnr: rgM, name: 'Mia Zfkind' }]);
  // doppelt geht nicht
  r = await call('POST', `${H}/rechnungen/${rgV}/zusammenfassen`, { quellen: [rgM] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /bereits zusammengefasst/);

  // zurücknehmen: Positionen gehen zurück, Status wieder „Gedruckt“
  r = await call('POST', `${H}/rechnungen/${rgM}/zuruecknehmen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [q2] = await sql`select status, betrag::float8 as betrag, zusammengefasst_in from tco.rgkopf where rgnr_txt = ${rgM}`;
  assert.deepEqual([q2.status, q2.betrag, q2.zusammengefasst_in], ['2', km.betrag, null]);
  const [z2] = await sql`select betrag::float8 as betrag from tco.rgkopf where rgnr_txt = ${rgV}`;
  assert.equal(z2.betrag, kv.betrag);
  const pm = await sql`select fuer, herkunft_rgnr from tco.rgpos where rgnr_txt = ${rgM}`;
  assert.deepEqual(pm.map((p) => [p.fuer, p.herkunft_rgnr]), [[null, null]]);

  // versendete Rechnung gibt nichts ab
  r = await call('POST', `${H}/rechnungen/${rgM}/status`, { aktion: 'versendet' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('POST', `${H}/rechnungen/${rgV}/zusammenfassen`, { quellen: [rgM] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /bereits versendet/);

  // Automatisch zuordnen: weitere Buchung von Adriano geht auf die offene Rechnung des Vaters
  const dA2 = await kopie('0000007503', 'ADRIANO ZFKIND');
  r = await call('GET', `${H}/auto`);
  const a = r.body.find((x: any) => x.kunde === 'ADRIANO ZFKIND');
  assert.deepEqual([a?.zahler, a?.ziel], ['Jan Zfvater', rgV], JSON.stringify(a));
  r = await call('POST', `${H}/auto`, { kunden: [{ kunde: 'ADRIANO ZFKIND', ziel: 'ZAHLER', buchungen: [{ bid: '0000007503', datum: dA2 }] }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const neu = await sql`select rgnr_txt, adrnr from tco.rgkopf where adrnr = '0000000981' order by rgnr_txt`;
  assert.equal(neu.length, 2, 'ZAHLER legt eine neue Rechnung an den Vater an');
});
