/**
 * Integrationstest Paket Mitglieder-Analyse: Analyse (Filter, Gruppierung, Kennzahlen, Diagramme, CSV, Varianten),
 * Teilnehmer Jugendtraining (Liste, Detail, mailto) und Dokumenten-Upload nach Paperless (Attrappe), Berechtigungen.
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

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body, raw: res.rawPayload, ct, headers: res.headers };
  };
}
const call = client();
const A = '/api/m/tco/analyse';
const T = '/api/m/tco/teilnehmer';
const U = '/api/m/tco/upload';
const heute = new Date().toISOString().slice(0, 10);
const jahr = Number(heute.slice(0, 4));

// ---------------------------------------------------------------- Paperless-Attrappe
const mock = { docs: new Map<number, { title: string; created: string; tags: string[]; type: string; corr: string; notes: string[]; custom_fields: { field: number; value: unknown }[] }>(), next: 900, tags: [{ id: 1, name: 'Beleg' }], korr: [{ id: 5, name: 'Getränke Becker' }], felder: [] as { id: number; name: string; data_type: string }[] };
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8');
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const u = decodeURIComponent(req.url ?? '');
    if (req.headers.authorization !== 'Token geheim') return send(401, {});
    let m: RegExpExecArray | null;
    const form = (n: string) => new RegExp(`name="${n}"\\r\\n\\r\\n([^\\r]*)`, 'g');
    if (u === '/api/documents/post_document/') {
      const id = mock.next++;
      const alle = (n: string) => [...body.matchAll(form(n))].map((x) => x[1]);
      if (/filename="dublette\.pdf"/.test(body)) return send(200, 'task-dup');
      mock.docs.set(id, { title: alle('title')[0] ?? '', created: alle('created')[0] ?? '', tags: alle('tags'), type: alle('document_type')[0] ?? '', corr: alle('correspondent')[0] ?? '', notes: [], custom_fields: [] });
      return send(200, `task-${id}`);
    }
    if ((m = /^\/api\/tasks\/\?task_id=task-(\w+)/.exec(u))) {
      if (m[1] === 'dup') return send(200, [{ status: 'FAILURE', related_document: null, result: 'Not consuming dublette.pdf: It is a duplicate of Beleg (#12)' }]);
      return send(200, [{ status: 'SUCCESS', related_document: m[1] }]);
    }
    if (/^\/api\/(correspondents|document_types|storage_paths|custom_fields|tags)\//.test(u) && req.method === 'GET') {
      const art = u.split('/')[2];
      const lists: Record<string, unknown[]> = {
        correspondents: mock.korr, document_types: [{ id: 9, name: 'Rechnung' }, { id: 10, name: 'Quittung' }], storage_paths: [{ id: 2, name: 'Buchhaltung' }], custom_fields: mock.felder, tags: mock.tags,
      };
      return send(200, { results: lists[art], next: null });
    }
    if (u === '/api/correspondents/' && req.method === 'POST') { const k = { id: 6, name: JSON.parse(body).name }; mock.korr.push(k); return send(201, k); }
    if (u === '/api/custom_fields/' && req.method === 'POST') { const b = JSON.parse(body); const f = { id: 40 + mock.felder.length, name: b.name, data_type: b.data_type }; mock.felder.push(f); return send(201, f); }
    if ((m = /^\/api\/documents\/(\d+)\/$/.exec(u))) {
      const d = mock.docs.get(Number(m[1]));
      if (!d) return send(404, {});
      if (req.method === 'PATCH') { const b = JSON.parse(body); if (b.custom_fields) d.custom_fields = b.custom_fields; return send(200, { id: Number(m[1]) }); }
      return send(200, { id: Number(m[1]), title: d.title, custom_fields: d.custom_fields });
    }
    if (u === '/api/tags/' && req.method === 'POST') { const k = { id: mock.tags.length + 1, name: JSON.parse(body).name }; mock.tags.push(k); return send(201, k); }
    if ((m = /^\/api\/documents\/(\d+)\/notes\/$/.exec(u))) { mock.docs.get(Number(m[1]))?.notes.push(JSON.parse(body || '{}').note); return send(200, []); }
    send(404, { u });
  });
});

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const port = (server.address() as { port: number }).port;
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', ${`http://127.0.0.1:${port}`}, 'token', 'geheim')`;

  // Testdaten: 4 Mitglieder (eins ausgetreten, eins ohne Eintritt), Verträge Erwachsene (10) und Jugendtraining (90), Beitragsstamm
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, plz, ort, email, geschlecht, geburtsdatum, eintritt, austritt, mitglnrn, zahlungsart, zahlungsweise) values
    ('0000000101', 'Hans', 'Müller', '66649', 'Oberthal', 'hans@example.org', '1', ${`${jahr - 45}-03-10`}, '2010-01-01', null, '000123', 'L', 'jährlich'),
    ('0000000102', 'Lena', 'Krämer', '66649', 'Oberthal', 'lena@example.org', '2', ${`${jahr - 12}-06-01`}, ${`${jahr - 2}-04-01`}, null, '000200', 'L', 'jährlich'),
    ('0000000103', 'Paul', 'Schmidt', '66606', 'St. Wendel', 'paul@example.org', '1', ${`${jahr - 30}-01-01`}, '2005-01-01', ${`${jahr - 1}-12-31`}, '000050', 'U', 'jährlich'),
    ('0000000104', 'Tim', 'Gast', '66649', 'Oberthal', '', '1', ${`${jahr - 10}-09-09`}, ${`${jahr}-01-15`}, null, '000300', 'B', 'jährlich'),
    ('0000000105', 'Eva', 'Zahler', '66649', 'Oberthal', 'eva@example.org', '2', null, null, null, '', 'L', '')`;
  await sql`insert into tco.vertraege (adrnr, vertragnr, art, artname, mitglnr, sollstellung, vertragbegin, vertragende, betrag, betrag_indiv) values
    ('0000000101', '1', '10', 'Erwachsene', '000123', 'jährlich', '2010-01-01', null, 100, false),
    ('0000000102', '1', '20', 'Jugendliche', '000200', 'jährlich', ${`${jahr - 2}-04-01`}, null, 50, false),
    ('0000000102', '2', '90', 'Jugendtraining', '000200', 'monatlich', ${`${jahr - 1}-01-01`}, null, 30, false),
    ('0000000102', '3', '90', 'Jugendtraining', '000200', 'monatlich', ${`${jahr - 1}-01-01`}, null, 30, true),
    ('0000000103', '1', '10', 'Erwachsene', '000050', 'jährlich', '2005-01-01', ${`${jahr - 1}-12-31`}, 100, false),
    ('0000000104', '1', '90', 'Jugendtraining', '000300', 'monatlich', ${`${jahr}-01-15`}, null, 30, false)`;
  await sql`insert into tco.beitrag (art, bezeichnung, turnus) values ('10', 'Erwachsene', 'jährlich'), ('90', 'Jugendtraining', 'monatlich')`;
  await sql`insert into tco.beitrag_pr (art, gueltig_ab, gueltig_bis, betrag) values ('10', '2000-01-01', '2019-12-31', 100), ('10', '2020-01-01', null, 120), ('90', '2000-01-01', null, 35)`;
});
after(async () => {
  await app?.close();
  await sql.end();
  server.close();
});

test('Analyse: Standardsicht, Gruppierung, Filter, Varianten, CSV', async () => {
  let r = await call('GET', `${A}/init`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.werte.orte, ['Oberthal', 'St. Wendel']);
  assert.deepEqual(r.body.werte.vertragsarten, ['Erwachsene', 'Jugendliche', 'Jugendtraining']);
  const sicht = r.body.sicht;
  assert.equal(sicht.filter.status, 'A');

  // Standard: nur aktive Mitglieder mit Eintritt (101, 102, 104), nur aktive Verträge
  r = await call('POST', `${A}/daten`, sicht);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.kpi.mitglieder, 3);
  assert.equal(r.body.kpi.aktiv, 3);
  assert.equal(r.body.kpi.vertraege, 5);
  // Beitragsstamm: Erwachsene 120 (statt 100 im Vertrag), Jugendliche 50 (kein Stamm), Jugendtraining 35 + 30 (individuell) + 35
  assert.equal(r.body.kpi.betrag, 270);
  const rows = r.body.rows;
  assert.equal(rows[rows.length - 1].rowtype, 'T');
  assert.equal(rows[rows.length - 1].vertraege_betrag, '270,00 EUR');
  const d = rows.filter((x: any) => x.rowtype === 'D');
  assert.deepEqual(d.map((x: any) => x.nachname), ['Gast', 'Krämer', 'Müller']);
  const kraemer = d.find((x: any) => x.nachname === 'Krämer');
  assert.equal(kraemer.altersgruppe, 'bis 18 Jahre');
  assert.equal(kraemer.vertraege_anzahl, '3');
  assert.equal(kraemer.zahlungsart, 'Lastschrift');
  assert.equal(rows.filter((x: any) => x.rowtype === 'V').length, 2);
  assert.equal(r.body.titel, 'Mitglieder-Analyse (3)');
  assert.equal(r.body.filterCount, 2);
  // Diagramme
  assert.equal(r.body.diagramme.alter.find((x: any) => x.label === 'bis 18 Jahre').wert, 2);
  assert.equal(r.body.diagramme.geschlecht.find((x: any) => x.label === 'männlich').wert, 2);
  assert.deepEqual(r.body.diagramme.vertragsarten[0], { label: 'Jugendtraining', anzahl: 3, betrag: 100 });
  assert.equal(r.body.diagramme.orte[0].label, 'Oberthal');

  // Alle Mitglieder, gruppiert nach Status ohne Details: nur Gruppenköpfe und Summe
  r = await call('POST', `${A}/daten`, { ...sicht, group_by: 'STATUS', details: false, filter: { ...sicht.filter, status: '', vertrag_scope: '' } });
  assert.equal(r.body.kpi.mitglieder, 4);
  assert.equal(r.body.kpi.aktiv, 3);
  assert.deepEqual(r.body.rows.map((x: any) => [x.rowtype, x.gruppe, x.anzahl]), [['G', 'aktiv', '3'], ['G', 'ausgetreten', '1'], ['T', 'Gesamt', '4']]);
  // Ausgetretener: Vertrag beendet → Beitrag laut Stamm zum Vertragsende (Jahr-1 → 120)
  assert.equal(r.body.rows[1].vertraege_betrag, '120,00 EUR');
  assert.equal(r.body.diagramme.jahre.find((x: any) => x.jahr === jahr - 1).austritte, 1);

  // Gruppierung nach Vertragsart mit Filter Vertragsart, Sortierung Alter absteigend, Suche
  r = await call('POST', `${A}/daten`, { ...sicht, group_by: 'VERTRAGSART', filter: { ...sicht.filter, vertragsart: 'Jugendtraining', sort_by: 'ALTER', sort_desc: true } });
  assert.equal(r.body.kpi.mitglieder, 2);
  assert.deepEqual(r.body.rows.filter((x: any) => x.rowtype === 'D').map((x: any) => x.nachname), ['Krämer', 'Gast']);
  // Sortierung nach Spalte (Klick auf den Spaltenkopf): Jahrgang auf- und absteigend, Folgeverträge bleiben beim Mitglied
  const init2 = await call('GET', `${A}/init`);
  assert.ok(init2.body.sortierungen.some((x: any) => x[0] === 'jahrgang' && x[1] === 'Jahrgang'));
  assert.ok(!init2.body.sortierungen.some((x: any) => x[0] === 'anzahl' || x[0] === 'gruppe'));
  assert.equal(sicht.filter.sort_by, 'nachname');
  r = await call('POST', `${A}/daten`, { ...sicht, filter: { ...sicht.filter, sort_by: 'jahrgang' } });
  let dz = r.body.rows.filter((x: any) => x.rowtype === 'D');
  assert.deepEqual(dz.map((x: any) => [x.nachname, x.jahrgang]), [['Müller', String(jahr - 45)], ['Krämer', String(jahr - 12)], ['Gast', String(jahr - 10)]]);
  assert.deepEqual(r.body.rows.map((x: any) => x.rowtype).join(''), 'DDVVDT');
  r = await call('POST', `${A}/daten`, { ...sicht, filter: { ...sicht.filter, sort_by: 'jahrgang', sort_desc: true } });
  dz = r.body.rows.filter((x: any) => x.rowtype === 'D');
  assert.deepEqual(dz.map((x: any) => x.nachname), ['Gast', 'Krämer', 'Müller']);
  r = await call('POST', `${A}/daten`, { ...sicht, filter: { ...sicht.filter, sort_by: 'vertrag_betrag', sort_desc: true } });
  assert.deepEqual(r.body.rows.filter((x: any) => x.rowtype === 'D').map((x: any) => x.nachname), ['Müller', 'Krämer', 'Gast']);
  r = await call('POST', `${A}/daten`, { ...sicht, search: 'wendel', filter: { ...sicht.filter, status: '' } });
  assert.equal(r.body.kpi.mitglieder, 1);
  r = await call('POST', `${A}/daten`, { ...sicht, filter: { ...sicht.filter, vertragsbest: 'O' } });
  assert.equal(r.body.kpi.mitglieder, 0);
  r = await call('POST', `${A}/daten`, { ...sicht, filter: { ...sicht.filter, alter_von: '40', eintritt_bis: '2015' } });
  assert.deepEqual(r.body.rows.filter((x: any) => x.rowtype === 'D').map((x: any) => x.nachname), ['Müller']);

  // CSV-Export mit BOM und Semikolon, nur sichtbare Spalten
  r = await call('GET', `${A}/export?s=${encodeURIComponent(JSON.stringify({ ...sicht, cols: ['nachname', 'vorname', 'vertraege_betrag'] }))}`);
  assert.equal(r.status, 200);
  assert.match(r.ct, /^text\/csv; charset=utf-8/);
  const csv = r.raw.toString('utf8');
  assert.ok(csv.startsWith('\uFEFFNachname;Vorname;Beitrag gesamt\r\n'));
  assert.match(csv, /\r\nMüller;Hans;120,00 EUR\r\n/);
  assert.match(csv, /\r\n;;270,00 EUR\r\n$/);

  // Varianten liegen im Kern (core.varianten, tco.analyse) – Init liefert nur die Standardsicht, die eigenen Endpunkte sind weg (B1)
  r = await call('GET', `${A}/init`);
  assert.equal(r.body.varianten, undefined);
  assert.equal(r.body.sicht.group_by, '');
  assert.equal((await call('POST', `${A}/varianten`, { name: 'X', sicht })).status, 404);
});

test('Teilnehmer Jugendtraining: Liste, Detail, mailto', async () => {
  let r = await call('GET', T);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // 102 (Mitglied, 2 Einheiten) und 104 (Nichtmitglied, 1 Einheit); 103 ausgetreten
  assert.deepEqual(r.body.teilnehmer.map((t: any) => [t.name, t.einheiten, t.trainingsbeitrag, t.mitglied_text]), [['Gast, Tim', 1, 30, 'Nein'], ['Krämer, Lena', 2, 60, 'Ja']]);
  assert.equal(r.body.einheiten, 3);
  assert.equal(r.body.mitglieder, 1);
  assert.equal(r.body.nichtmitglieder, 1);
  const lena = r.body.teilnehmer[1];
  assert.equal(lena.alter, heute.slice(5) >= '06-01' ? 12 : 11);
  assert.equal(lena.mitglied_state, 'Positive');

  r = await call('GET', `${T}/0000000102`);
  assert.equal(r.status, 200);
  assert.equal(r.body.vertraege.length, 3);
  assert.equal(r.body.einheiten, 2);
  assert.equal(r.body.mitglied, true);
  assert.equal(r.body.mitglnr, '200');
  r = await call('GET', `${T}/0000009999`);
  assert.equal(r.status, 400);

  r = await call('POST', `${T}/mailto`, { adrnrs: ['0000000102', '0000000104'] });
  assert.equal(r.body.url, `mailto:?bcc=${encodeURIComponent('lena@example.org')}&subject=${encodeURIComponent('Jugendtraining TC Oberthal')}`);
  assert.deepEqual(r.body.ohneEmail, ['Gast, Tim']);
  r = await call('POST', `${T}/mailto`, { adrnrs: ['0000000104'] });
  assert.equal(r.body.url, null);

  // PDF im Vereinslayout mit derselben Auswahl wie die App
  r = await call('GET', `${T}/pdf`);
  assert.equal(r.status, 200);
  assert.match(r.ct, /application\/pdf/);
  assert.equal(r.raw.subarray(0, 5).toString(), '%PDF-');
  r = await call('GET', `${T}/pdf?filter=MEMBER&suche=kr`);
  assert.equal(r.status, 200);
  r = await call('GET', `${T}/pdf?adrnrs=0000000104`);
  assert.equal(r.status, 200);
  r = await call('GET', `${T}/pdf?filter=UNSINN`);
  assert.equal(r.status, 400);
});

test('Teilnehmer: Auswahl für das PDF entspricht der Trefferliste', async () => {
  const { auswaehlen } = await import('../../modules/tco/server/teilnehmer/pdf.js');
  const { teilnehmerLesen } = await import('../../modules/tco/server/teilnehmer/logik.js');
  const { DB } = await import('../../modules/tco/server/verein.js');
  const alle = await teilnehmerLesen(DB);
  const namen = (f: Parameters<typeof auswaehlen>[1]) => auswaehlen(alle, f).map((t) => t.name);
  assert.deepEqual(namen({ filter: 'ALL', suche: '', adrnrs: [] }), ['Gast, Tim', 'Krämer, Lena']);
  assert.deepEqual(namen({ filter: 'NONMEMBER', suche: '', adrnrs: [] }), ['Gast, Tim']);
  assert.deepEqual(namen({ filter: 'ALL', suche: 'lena@', adrnrs: [] }), ['Krämer, Lena']);
  assert.deepEqual(namen({ filter: 'ALL', suche: '', adrnrs: ['0000000104'] }), ['Gast, Tim']);
});

test('Upload: Stammdaten, Übertragung mit Metadaten, Fehlerfälle', async () => {
  let r = await call('GET', `${U}/stamm`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.paperless, true);
  assert.deepEqual(r.body.dokumenttypen.map((x: any) => x.name), ['Quittung', 'Rechnung']);
  assert.ok(r.body.dateitypen.includes('pdf'));

  const pdf = `data:application/pdf;base64,${Buffer.from('%PDF-1.4 test').toString('base64')}`;
  const meta = { titel: 'Getränke Oktober', datum: '2026-10-07', doktyp: 9, korrespondent: null, korrespondentNeu: 'Brauerei Becker', tags: [1], tagsNeu: ['Clubhaus'], notiz: 'per Upload' };
  r = await call('POST', `${U}/datei`, { datei: 'C:\\Belege\\rechnung_okt.pdf', inhalt: pdf, meta });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.state, 'Positive');
  assert.equal(r.body.id, 900);
  assert.equal(r.body.bereich, 'FI Belege');
  assert.equal(r.body.groesse, '13 B');
  const doc = mock.docs.get(900)!;
  assert.equal(doc.title, 'Getränke Oktober');
  assert.equal(doc.created, '2026-10-07');
  assert.equal(doc.type, '9');
  assert.equal(doc.corr, '6', 'neuer Korrespondent angelegt');
  assert.deepEqual(doc.tags, [], 'Tags werden beim Upload nie gesetzt – auch wenn welche übergeben werden');
  assert.match(doc.notes[0], /^per Upload \(Admin, Vereinsportal\)$/);
  assert.deepEqual(doc.custom_fields, [], 'ohne Folgeaktion kein Feld');

  // Folgeaktion: Feld fehlt in Paperless → als Textfeld angelegt und gesetzt; vorhandener Korrespondent (andere Schreibweise) wird nicht doppelt angelegt
  r = await call('GET', `${U}/stamm`);
  assert.deepEqual([r.body.folgeaktion.vorhanden, r.body.folgeaktion.auswahl], [false, false]);
  assert.ok(r.body.folgeaktion.optionen.includes('Zahlung durch Verein'));
  const anzahlKorr = mock.korr.length;
  r = await call('POST', `${U}/datei`, { datei: 'rechnung_nov.pdf', inhalt: pdf, meta: { ...meta, korrespondentNeu: 'getränke becker', tagsNeu: [], folgeaktion: 'Prüfen und freigeben' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.state, 'Positive', JSON.stringify(r.body));
  const doc2 = mock.docs.get(r.body.id)!;
  assert.equal(doc2.corr, '5', 'vorhandener Korrespondent genutzt');
  assert.equal(mock.korr.length, anzahlKorr, 'kein neuer Korrespondent');
  assert.deepEqual(mock.felder.map((f) => [f.name, f.data_type]), [['Folgeaktion', 'string']]);
  assert.deepEqual(doc2.custom_fields, [{ field: 40, value: 'Prüfen und freigeben' }]);
  r = await call('GET', `${U}/stamm`);
  assert.equal(r.body.folgeaktion.vorhanden, true);

  // Titel aus dem Dateinamen, Bild als Dateityp, Hinweis auf Ziel-Bereich bei CSV
  r = await call('POST', `${U}/datei`, { datei: 'quittung.jpg', inhalt: `data:image/jpeg;base64,${Buffer.from('bild').toString('base64')}`, meta: { ...meta, titel: '', korrespondentNeu: '', tagsNeu: [], notiz: '' } });
  assert.equal(r.body.state, 'Positive');
  assert.equal(mock.docs.get(r.body.id)!.title, 'quittung');
  r = await call('POST', `${U}/datei`, { datei: 'jugend_oktober.csv', inhalt: `data:text/csv;base64,${Buffer.from('a;b').toString('base64')}`, meta });
  assert.equal(r.body.bereich, 'Jugendabrechnung');

  // Duplikat: Paperless meldet FAILURE → Statuszeile Negative, kein Abbruch
  r = await call('POST', `${U}/datei`, { datei: 'dublette.pdf', inhalt: pdf, meta });
  assert.equal(r.status, 200);
  assert.equal(r.body.state, 'Negative');
  assert.match(r.body.text, /duplicate/);
  // unerlaubter Dateityp, leere Datei, fehlendes Datum
  r = await call('POST', `${U}/datei`, { datei: 'virus.exe', inhalt: pdf, meta });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Dateityp/);
  r = await call('POST', `${U}/datei`, { datei: 'leer.pdf', inhalt: 'data:application/pdf;base64,', meta });
  assert.equal(r.status, 400);
  r = await call('POST', `${U}/datei`, { datei: 'x.pdf', inhalt: pdf, meta: { ...meta, datum: '7.10.2026' } });
  assert.equal(r.status, 400);

  // ---- FI-Beleg per Ablage: offen (ohne Buchung) und direkt zu einer Buchung, Screenshot als PNG
  await sql`update tco.verein set fi_beleg_typen = 'Rechnung', fi_beleg_pfad = 'Buchhaltung'`;
  const png = `data:image/png;base64,${Buffer.from('png').toString('base64')}`;
  r = await call('POST', '/api/m/tco/fi/belege/hochladen', { datei: 'Screenshot 2026-11-08 16-56.png', inhalt: png });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /offen, wird beim Bankimport vorgeschlagen/);
  const offen = mock.docs.get(r.body.id)!;
  assert.equal(offen.type, '9', 'Dokumenttyp aus den Stammdaten (FI-Belegtypen)');
  await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, soll, haben)
            values ('0000000999', '1200', 0, 2026, 11, '2026-11-08', 'Test', 10, 10, 0)`;
  r = await call('POST', '/api/m/tco/fi/belege/hochladen', { datei: 'quittung.pdf', inhalt: pdf, internenr: ['0000000999'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.zugeordnet, ['0000000999']);
  const [map] = await sql`select count(*)::int as n from tco.fipapermap where internenr = '0000000999' and ltrim(doknr, '0') = ${String(r.body.id)}`;
  assert.equal(map.n, 1);
  r = await call('POST', '/api/m/tco/fi/belege/hochladen', { datei: 'x.pdf', inhalt: pdf, internenr: ['0000004711'] });
  assert.equal(r.status, 400);

  // ---- zentrale Paperless-Zuordnung: Regel ändern wirkt auf die Ablage
  r = await call('GET', '/api/paperless/mapping');
  assert.equal(r.status, 200);
  const tcoK = r.body.module.find((m: any) => m.modul === 'tco');
  assert.ok(tcoK.kontexte.some((k: any) => k.id === 'fi.beleg' && !k.geaendert));
  r = await call('GET', '/api/paperless/mapping/tco/listen');
  assert.equal(r.body.paperless, true);
  assert.deepEqual(r.body.dokumenttypen, ['Quittung', 'Rechnung']);
  r = await call('POST', '/api/paperless/mapping/tco/fi.beleg/vorschau', { titel: 'Beleg {datei|ohneEndung} ({heute|datum})' });
  assert.equal(r.body.title, 'Beleg Lieferschein_4711 (08.11.2026)');
  r = await call('PUT', '/api/paperless/mapping/tco/fi.beleg', { titel: 'BELEG {datei|ohneEndung|upper}', dokumenttyp: 'Quittung', tags: 'Portal, FI {heute}' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('POST', '/api/m/tco/fi/belege/hochladen', { datei: 'kasse.pdf', inhalt: pdf });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const dokM = mock.docs.get(r.body.id)!;
  assert.equal(dokM.title, 'BELEG KASSE');
  assert.equal(dokM.type, '10', 'Dokumenttyp Quittung aus der Regel');
  assert.ok(dokM.tags.length === 2, 'zwei Tags, davon einer neu angelegt');
  // zurücksetzen → Standard (Titel = Dateiname, Typ aus Stammdaten)
  r = await call('DELETE', '/api/paperless/mapping/tco/fi.beleg');
  assert.equal(r.status, 200);
  r = await call('POST', '/api/m/tco/fi/belege/hochladen', { datei: 'kasse2.pdf', inhalt: pdf });
  assert.equal(mock.docs.get(r.body.id)!.title, 'kasse2');
  assert.equal(mock.docs.get(r.body.id)!.type, '9');
});

test('LSVS-Bestandsmeldung: Übersicht, Bestätigung, Lauf mit XML, Ausdruck, Paperless, Einstellungen', async () => {
  const L = '/api/m/tco/lsvs';
  const st = `${jahr}-01-01`;
  let r = await call('GET', `${L}/vorschau?stichtag=${st}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // 101 und 102 sind am 01.01. Mitglied; 103 ausgetreten zum 31.12., 104 eingetreten am 15.01., 105 ohne Eintritt
  assert.deepEqual(r.body.summe, { m: 1, w: 1, d: 0, gesamt: 2 });
  assert.deepEqual(r.body.zeilen.map((z: { jahrgang: number }) => z.jahrgang), [jahr - 45, jahr - 12]);
  assert.deepEqual(r.body.kopf, { schluessel: 'linear', nummer: '', bezeichnung: r.body.kopf.bezeichnung, ansprechpartner: 'Torsten Laub', fachverband: '83' });
  assert.deepEqual(r.body.fehlt, ['Vereinsnummer beim LSVS']);
  assert.equal(r.body.paperless, true);
  assert.match(r.body.bestaetigung, /Übersicht geprüft/);
  // Voransicht des Ausdrucks gibt es schon vor dem Lauf
  r = await call('GET', `${L}/vorschau/pdf?stichtag=${st}`);
  assert.equal(r.status, 200);
  assert.match(r.ct, /pdf/);
  assert.equal(r.raw.subarray(0, 5).toString(), '%PDF-');

  // ohne Vereinsnummer kein Lauf
  let v = (await call('GET', `${L}/vorschau?stichtag=${st}`)).body;
  r = await call('POST', `${L}/laeufe`, { stichtag: st, pruefsumme: v.pruefsumme, bestaetigt: true });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Vereinsnummer beim LSVS/);

  // Einstellungen: Vereinsnummer eintragen, Fachverbandscode nur Ziffern
  r = await call('GET', `${L}/einstellungen`);
  assert.equal(r.status, 200);
  assert.equal((await call('PUT', `${L}/einstellungen`, { ...r.body, lsvs_fachverband: 'X1' })).status, 400);
  assert.equal((await call('PUT', `${L}/einstellungen`, { ...r.body, lsvs_vereinsnr: '4711' })).status, 200);

  // ohne Häkchen bzw. mit veralteter Übersicht kein Lauf
  v = (await call('GET', `${L}/vorschau?stichtag=${st}`)).body;
  assert.deepEqual(v.fehlt, []);
  assert.equal((await call('POST', `${L}/laeufe`, { stichtag: st, pruefsumme: v.pruefsumme, bestaetigt: false })).status, 400);
  assert.equal((await call('POST', `${L}/laeufe`, { stichtag: st, pruefsumme: v.pruefsumme })).status, 400);
  r = await call('POST', `${L}/laeufe`, { stichtag: st, pruefsumme: 'veraltet', bestaetigt: true });
  assert.equal(r.status, 409);

  // Lauf erzeugen: Datei gespeichert, Ausdruck in Paperless abgelegt
  r = await call('POST', `${L}/laeufe`, { stichtag: st, pruefsumme: v.pruefsumme, bestaetigt: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.id as number;
  assert.equal(r.body.dateiname, `LSVS_Bestandsmeldung_${jahr}_Lauf${id}.xml`);
  assert.equal(r.body.paperless.abgelegt, true, JSON.stringify(r.body.paperless));
  const doc = [...mock.docs.values()].find((d) => d.title === `LSVS-Bestandsmeldung ${jahr} (Lauf ${id})`);
  assert.ok(doc, 'Ausdruck in Paperless');

  r = await call('GET', `${L}/laeufe`);
  assert.equal(r.status, 200);
  assert.equal(r.body.length, 1);
  assert.equal(r.body[0].id, id);
  assert.equal(r.body[0].summe.gesamt, 2);
  assert.equal(r.body[0].vereinsnr, '4711');
  assert.ok(r.body[0].paperless_id);
  assert.equal(r.body[0].xml, undefined);

  r = await call('GET', `${L}/laeufe/${id}/xml`);
  assert.equal(r.status, 200);
  assert.match(r.ct, /xml/);
  assert.match(String(r.headers['content-disposition']), new RegExp(`Lauf${id}\\.xml`));
  const x = String(r.body);
  assert.match(x, /<Nummer>4711<\/Nummer>/);
  assert.match(x, /<Schluessel>linear<\/Schluessel>/);
  assert.equal((x.match(/<Typ>A<\/Typ>/g) ?? []).length, 2);
  assert.equal((x.match(/<Fachverband>83<\/Fachverband>/g) ?? []).length, 2);

  // der Lauf bleibt, wie er war – auch wenn sich der Stamm danach ändert
  await sql`update tco.verein set lsvs_vereinsnr = '9999' where id = 1`;
  assert.match(String((await call('GET', `${L}/laeufe/${id}/xml`)).body), /<Nummer>4711<\/Nummer>/);
  r = await call('GET', `${L}/laeufe/${id}/pdf`);
  assert.equal(r.status, 200);
  assert.equal(r.raw.subarray(0, 5).toString(), '%PDF-');
  r = await call('POST', `${L}/laeufe/${id}/paperless`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await call('GET', `${L}/laeufe/9999/xml`)).status, 404);
  r = await call('GET', `${L}/vorschau?stichtag=${st}`);
  assert.equal(r.body.laeufe_zum_stichtag, 1);
  assert.equal((await call('GET', `${L}/vorschau?stichtag=kaputt`)).status, 400);
});

test('LSVS-Bestandsmeldung: Bestätigung des LSVS am Lauf – Datei nach Paperless, Link, Entfernen', async () => {
  const L = '/api/m/tco/lsvs';
  const { anlagenAblegen } = await import('../../modules/tco/server/vorstand/anlagen-ablage.js');
  let r = await call('GET', `${L}/laeufe`);
  const id = r.body[0].id as number;
  assert.deepEqual(r.body[0].anlagen, []);

  // Datei ablegen: erst im Portal, dann mit eigenem Kontext in Paperless – das Portal behält nur die Verknüpfung
  const pdf = Buffer.from('%PDF-1.4 Bestaetigung des LSVS');
  assert.equal((await call('POST', `${L}/laeufe/${id}/anlagen`, { dateien: [] })).status, 400);
  assert.equal((await call('POST', `${L}/laeufe/9999/anlagen`, { dateien: [{ name: 'x.pdf', data: pdf.toString('base64') }] })).status, 404);
  r = await call('POST', `${L}/laeufe/${id}/anlagen`, { dateien: [{ name: 'Bestaetigung Bestandserhebung.pdf', data: pdf.toString('base64') }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /1 Dokument gesichert/);
  await anlagenAblegen({ alle: true });
  r = await call('GET', `${L}/laeufe`);
  const [a] = r.body[0].anlagen;
  assert.equal(r.body[0].anlagen.length, 1);
  assert.equal(a.dateiname, 'Bestaetigung Bestandserhebung.pdf');
  assert.equal(a.groesse, pdf.length);
  assert.equal(a.url, null);
  assert.ok(a.paperless_id, `in Paperless abgelegt: ${JSON.stringify(a)}`);
  assert.equal(mock.docs.get(a.paperless_id)!.title, `LSVS-Bestandsmeldung ${jahr} – Bestaetigung Bestandserhebung`);
  assert.match(mock.docs.get(a.paperless_id)!.notes.join(' '), new RegExp(`Dokument zu LSVS-Bestandsmeldung ${jahr} \\(Lauf ${id}\\), hochgeladen von Admin`));
  const [zeile] = await sql`select inhalt is null as leer from tco.lsvs_anlagen where id = ${a.id}`;
  assert.equal(zeile.leer, true, 'Inhalt nach bestätigter Ablage geleert');

  // Link verknüpfen: nur vollständige Web-Adressen, Öffnen leitet weiter
  assert.equal((await call('POST', `${L}/laeufe/${id}/links`, { url: 'kein link' })).status, 400);
  r = await call('POST', `${L}/laeufe/${id}/links`, { url: 'https://lsvs-net.intelliverband.de/', bezeichnung: 'LSVSnet' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', `${L}/laeufe`);
  const link = r.body[0].anlagen[1];
  assert.equal(link.dateiname, 'LSVSnet');
  r = await call('GET', `${L}/anlagen/${link.id}`);
  assert.equal(r.status, 302);
  assert.equal(r.headers.location, 'https://lsvs-net.intelliverband.de/');

  // Entfernen löst nur die Verknüpfung – das Dokument bleibt in Paperless
  r = await call('DELETE', `${L}/anlagen/${a.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(mock.docs.has(a.paperless_id));
  assert.equal((await call('DELETE', `${L}/anlagen/${a.id}`)).status, 404);
  assert.equal((await call('GET', `${L}/anlagen/${a.id}`)).status, 404);
  assert.equal((await call('GET', `${L}/laeufe`)).body[0].anlagen.length, 1);
});

test('Berechtigungen: Leser ohne Rechte bekommt 403', async () => {
  assert.equal((await call('POST', '/api/admin/roles', { id: 'TN', name: 'Nur Teilnehmer', permissions: ['tco.teilnehmer:display'] })).status, 200);
  assert.equal((await call('POST', '/api/admin/users', { username: 'leser', displayName: 'Lea Leser', password: 'start-passwort', roles: ['TN'] })).status, 200);
  const leser = client();
  assert.equal((await leser('POST', '/api/auth/login', { username: 'leser', password: 'start-passwort' })).status, 200);
  assert.equal((await leser('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  assert.equal((await leser('GET', T)).status, 200);
  assert.equal((await leser('GET', `${A}/init`)).status, 403);
  assert.equal((await leser('POST', `${A}/daten`, {})).status, 403);
  assert.equal((await leser('GET', '/api/m/tco/lsvs/vorschau')).status, 403);
  assert.equal((await leser('GET', '/api/m/tco/lsvs/laeufe')).status, 403);
  assert.equal((await leser('POST', '/api/m/tco/lsvs/laeufe', {})).status, 403);
  assert.equal((await leser('POST', '/api/m/tco/lsvs/laeufe/1/anlagen', {})).status, 403);
  assert.equal((await leser('GET', '/api/m/tco/lsvs/anlagen/1')).status, 403);
  assert.equal((await leser('GET', `${U}/stamm`)).status, 403);
  assert.equal((await leser('POST', `${U}/datei`, {})).status, 403);
  assert.equal((await leser('GET', '/api/paperless/mapping')).status, 403);
});
