/**
 * Euroflex: „bereit zur Rechnung“ in der Auftragsliste und Eingangsrechnungen an DATEV im Dialog „Versenden…“.
 * n8n (Workflow „Euroflex Mailversand“) und Paperless sind nachgestellt. Doku: docs/euroflex-auftragsliste.md, docs/euroflex-mailworkflows.md
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'transport';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { bereitZurRechnung } = await import('../../modules/transport/server/fakturabereit.js');
const { datevText } = await import('../../modules/transport/server/sammelversand-logik.js');
const { einstellungenMischen } = await import('../../modules/transport/server/mailworkflows.js');
const { papiereText } = await import('../../modules/transport/web/bereit.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: String(res.headers['content-type'] ?? '').includes('json') ? JSON.parse(res.body) : res.body };
}
const T = '/api/m/transport';
const NR = '2099_9500';
const DATEV = 'eingang@upload.example';
type Aufruf = { modus: string; absender: string; anhaenge: { dateiname: string; inhalt_base64: string }[]; mails: { nr: number; rolle: string; an: string[]; cc: string[]; bcc: string[]; betreff: string }[] };
const aufrufe: Aufruf[] = [];
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const send = (data: unknown) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.url === '/webhook') {
      const b = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Aufruf;
      aufrufe.push(b);
      return send({ status: 'entwurf', mails: b.mails.map((m) => ({ nr: m.nr, status: 'entwurf', message_id: `<${aufrufe.length}@x>` })) });
    }
    if (/\/api\/documents\/\d+\/download\//.test(req.url ?? '')) {
      res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="x.pdf"' });
      return res.end(Buffer.from('%PDF-1.4 Eingangsrechnung'));
    }
    return send({ count: 0, results: [], next: null });
  });
});

/** Auftrag mit Paperless-Dokument aus dem Posteingang */
let doc = 500;
async function auftrag(nr: string, d: { rolle?: string | null; ocr?: string; art?: string; datei?: string } | null, mail: { status?: string; punkte?: number; vorgemerkt?: boolean } = {}) {
  await sql`insert into transport.auftraege (auftragsnr, anlagedatum) values (${nr}, '2099-01-05')`;
  if (!d) return 0;
  const id = ++doc;
  const [v] = await sql`insert into transport.eing_vorgaenge (message_id, auftragsnr, status, punkte) values (${`m${id}`}, ${nr}, 'abgelegt', 90) returning id`;
  await sql`insert into transport.eing_dokumente (vorgang_id, art, datei, mime, status, ziel, paperless_id, rolle, ocr_text)
            values (${v.id}, ${d.art ?? 'anhang'}, ${d.datei ?? 'Scan.pdf'}, 'application/pdf', 'abgelegt', 'paperless', ${id}, ${d.rolle ?? null}, ${d.ocr ?? ''})`;
  await sql`insert into transport.auftrag_dokumente (auftragsnr, doc_id, titel, datei) values (${nr}, ${id}, 'x', ${d.datei ?? 'Scan.pdf'})`;
  if (mail.status) await sql`insert into transport.eing_vorgaenge (message_id, auftragsnr, status, punkte, vorgemerkt_am) values (${`o${id}`}, ${nr}, ${mail.status}, ${mail.punkte ?? 90}, ${mail.vorgemerkt ? new Date() : null})`;
  return id;
}

before(async () => {
  await sql.unsafe(`drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'Euroflex', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let r = await call('PUT', '/api/verbindungen/transport.mail', { url: `${basis}/webhook`, auth_art: 'header', header_name: 'X-Euroflex-Key', geheimnis: 'k', einstellungen: { postfaecher: 'admin=dispo@example.org', kopie_an: 'ablage@example.org' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('PUT', '/api/verbindungen/transport.paperless', { url: basis, auth_art: 'token', geheimnis: 'geheim' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
after(async () => { await app.close(); await new Promise((ok) => server.close(ok)); await sql.end(); });

test('Regel: nur offene Aufträge mit Papieren, ohne offene E-Mail und ohne „Dokumente fehlen“', () => {
  const a = { faktura: null, inKorrektur: false, abgeschlossen: false, dokFehlen: false };
  const p = { rechnungen: 1, belege: 2 };
  assert.deepEqual(bereitZurRechnung(a, p, false), p);
  assert.equal(bereitZurRechnung(a, undefined, false), null);
  assert.equal(bereitZurRechnung(a, { rechnungen: 0, belege: 0 }, false), null);
  assert.equal(bereitZurRechnung(a, p, true), null, 'noch eine E-Mail zu prüfen');
  for (const x of [{ faktura: 'R1' }, { inKorrektur: true }, { abgeschlossen: true }, { dokFehlen: true }]) assert.equal(bereitZurRechnung({ ...a, ...x }, p, false), null, JSON.stringify(x));
  assert.equal(papiereText(p), '1 Eingangsrechnung, 2 Ablieferbelege');
});

test('Auftragsliste: bereit je Auftrag', async () => {
  await auftrag('2099_0001', { rolle: 'rechnung' });
  await auftrag('2099_0002', { rolle: 'ablieferbeleg' }, { status: 'pruefen', punkte: 30 });
  await auftrag('2099_0003', { rolle: 'rechnung' }, { status: 'pruefen', punkte: 90 });
  await auftrag('2099_0004', { rolle: 'rechnung' }, { status: 'pruefen', punkte: 10, vorgemerkt: true });
  await auftrag('2099_0005', { rolle: null, ocr: 'Bestellung über Frachtkosten Nr. 4711, bitte laden am Montag' });
  await auftrag('2099_0006', { rolle: null, ocr: '' });
  await auftrag('2099_0007', { rolle: null, art: 'mail', datei: 'E-Mail.pdf' });
  await auftrag('2099_0008', null);
  await sql`insert into transport.auftrag_dokumente (auftragsnr, doc_id, titel, datei) values ('2099_0008', 9999, 'x', 'Transportauftrag_2099_0008.pdf')`;
  await auftrag('2099_0009', { rolle: 'rechnung' }, { status: 'fehler', punkte: 0 });
  const r = await call('GET', `${T}/auftraege?jahr=2099`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const b = Object.fromEntries((r.body as { auftragsnr: string; bereit: unknown }[]).map((x) => [x.auftragsnr.slice(-1), x.bereit]));
  assert.deepEqual(b, {
    1: { rechnungen: 1, belege: 0 },
    2: { rechnungen: 0, belege: 1 }, // unsicherer Vorschlag hält nicht auf
    3: null, 4: null, // zu prüfen bzw. vorgemerkt
    5: null, // Bestellung des Kunden
    6: { rechnungen: 0, belege: 1 }, // Scan ohne lesbaren Text
    7: null, // nur die E-Mail selbst
    8: null, // nur eigener Ausdruck
    9: null, // Ablage gescheitert
  });
  await sql`update transport.auftraege set faktura = '2099_R1', fakturadatum = '2099-01-06' where auftragsnr = '2099_0001'`;
  const f = await call('GET', `${T}/auftraege?jahr=2099`);
  assert.equal(f.body.find((x: { auftragsnr: string }) => x.auftragsnr === '2099_0001').bereit, null, 'fakturiert: nicht mehr grün');
});

test('Einstellungen: DATEV-Adresse geprüft, ältere Oberfläche löscht sie nicht', async () => {
  assert.deepEqual(einstellungenMischen({}, {}).datev, { an: '', absender: '', modus: 'entwurf' });
  assert.equal(einstellungenMischen({}, { datev: { an: 'kaputt' } }).datev.an, '');
  assert.equal((await call('GET', `${T}/versand/einstellungen`)).body.datev, false);
  const { body } = await call('GET', `${T}/workflow-einstellungen`);
  assert.equal((await call('PUT', `${T}/workflow-einstellungen`, { ...body, datev: { an: 'kaputt', absender: '', modus: 'entwurf' } })).status, 400);
  assert.equal((await call('PUT', `${T}/workflow-einstellungen`, { ...body, datev: { an: ` ${DATEV} `, absender: 'buchhaltung@example.org', modus: 'senden' } })).status, 200);
  const { datev: _weg, ...alt } = body;
  assert.equal((await call('PUT', `${T}/workflow-einstellungen`, alt)).status, 200);
  assert.deepEqual((await call('GET', `${T}/workflow-einstellungen`)).body.datev, { an: DATEV, absender: 'buchhaltung@example.org', modus: 'senden' });
  assert.equal((await call('GET', `${T}/versand/einstellungen`)).body.datev, true);
});

test('Versenden…: Eingangsrechnung geht als eigene E-Mail nur an DATEV, die Adresse kommt vom Server', async () => {
  const id = await auftrag(NR, { rolle: 'rechnung', datei: 'Invoice 1.pdf' });
  const cmr = await auftrag('2099_9501', { rolle: 'ablieferbeleg' });
  const dok = await call('GET', `${T}/auftraege/${NR}/dokumente`);
  assert.deepEqual(dok.body.dokumente.map((d: { doc_id: number; eingangsrechnung: boolean }) => [d.doc_id, d.eingangsrechnung]), [[id, true]]);

  assert.equal((await call('POST', `${T}/versand/vorschau`, { auftraege: [NR], arten: [] })).status, 400, 'nichts gewählt');
  assert.equal((await call('POST', `${T}/versand/vorschau`, { auftraege: [NR, '2099_9501'], arten: [], datev: ['Invoice 1.pdf'] })).status, 400, 'nur ein Auftrag');
  let r = await call('POST', `${T}/versand/vorschau`, { auftraege: [NR], arten: [], datev: ['Invoice 1.pdf'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.mails.length, 1);
  const m = r.body.mails[0];
  assert.deepEqual([m.schluessel, m.rolle, m.an, m.absender, m.modus, m.betreff, m.hinweis], [`${NR}||datev`, 'datev', DATEV, 'buchhaltung@example.org', 'senden', `Eingangsrechnung ${NR}`, undefined]);

  const mails = [{ schluessel: m.schluessel, an: 'falsch@example.org', cc: 'falsch@example.org', betreff: m.betreff, text: m.text }];
  r = await call('POST', `${T}/versand/ausfuehren`, { auftraege: [NR], arten: [], mails, datev: { paperless: [cmr] } });
  assert.equal(r.status, 400, 'Dokument eines anderen Auftrags');
  assert.equal(aufrufe.length, 0);
  r = await call('POST', `${T}/versand/ausfuehren`, { auftraege: [NR], arten: [], mails, nur_entwurf: true, datev: { paperless: [id] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.ergebnisse.map((e: { status: string }) => e.status), ['entwurf']);
  assert.equal(aufrufe.length, 1);
  const a = aufrufe[0];
  assert.deepEqual([a.modus, a.absender, a.anhaenge.map((x) => x.dateiname)], ['entwurf', 'buchhaltung@example.org', ['Invoice 1.pdf']]);
  assert.deepEqual(a.mails.map((x) => [x.rolle, x.an, x.cc, x.bcc]), [['kunde', [DATEV], [], []]], 'nur an DATEV, ohne Kopie an die feste zweite Adresse');

  r = await call('POST', `${T}/versand/vorschau`, { auftraege: [NR], arten: [], datev: ['Invoice 1.pdf'] });
  assert.match(r.body.mails[0].hinweis, /schon eine E-Mail an DATEV \(Entwurf am /);

  r = await call('POST', `${T}/versand/eml`, { auftraege: [NR], arten: [], mails, datev: { paperless: [id] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const eml = Buffer.from(r.body.dateien[0].inhalt_base64, 'base64').toString('utf8');
  assert.match(eml, new RegExp(`^From: buchhaltung@example.org\\r\\nTo: ${DATEV}\\r\\nSubject`));
});

test('Versenden…: zusammen mit dem Lieferschein getrennt – der Kunde bekommt die Eingangsrechnung nicht', async () => {
  aufrufe.length = 0;
  const [d] = await sql`select doc_id from transport.auftrag_dokumente where auftragsnr = ${NR} limit 1`;
  const r = await call('POST', `${T}/versand/ausfuehren`, {
    auftraege: [NR], arten: ['L'], datev: { zusatz: [{ name: 'Rechnung Spedition.pdf', mime: 'application/pdf', inhalt_base64: Buffer.from('%PDF-1.4').toString('base64') }] },
    zusatz: [], paperless: [d.doc_id],
    mails: [{ schluessel: `${NR}||kunde`, an: 'kunde@example.org', cc: '', betreff: 'Lieferschein', text: '' }, { schluessel: `${NR}||datev`, betreff: 'E', text: '' }],
  });
  // ohne PDF-Dienst scheitert der Lieferschein, die E-Mail an DATEV geht trotzdem getrennt hinaus
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const anDatev = aufrufe.filter((x) => x.mails.some((m) => m.an.includes(DATEV)));
  assert.equal(anDatev.length, 1);
  assert.deepEqual(anDatev[0].anhaenge.map((x) => x.dateiname), ['Rechnung Spedition.pdf']);
  for (const x of aufrufe.filter((y) => y !== anDatev[0])) assert.ok(!x.anhaenge.some((y) => y.dateiname === 'Rechnung Spedition.pdf'));
});

test('Text an DATEV nennt Auftrag, Unternehmer und Dateien', () => {
  assert.deepEqual(datevText('2099_1', 'Spedition  Muster', ['a.pdf', 'b.pdf']), {
    betreff: 'Eingangsrechnung 2099_1 – Spedition Muster', text: 'Eingangsrechnungen zum Auftrag 2099_1 – Spedition Muster:\n- a.pdf\n- b.pdf',
  });
});
