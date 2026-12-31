/**
 * Clubhausabrechnung („Aus Zetteln übernehmen“): Anweisung, Berechnung, offene Punkte, Buchungssätze, Notiz, PDF und Endpunkte mit
 * nachgestelltem Paperless und nachgestellter KI. Alle Zettel, Namen und Beträge sind erfunden.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { degrees, PDFDocument } from 'pdf-lib';
import {
  abrechnungAusText, abrechnungLesen, buchungenBilden, datumLesen, kontoAusVorbild, notizBilden, offenePunkte, preisAusListe, rechnen, type Eingaben, type Preis,
} from '../../modules/tco/server/fi/zettel-logik.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
// greifen auf Datenbank und Konfiguration zu, deshalb erst nach DATABASE_URL laden
const { zettelAnweisung, ABRECHNUNG_SCHEMA } = await import('../../modules/tco/server/fi/zettel.js');
const { abrechnungZusammensetzen, eigeneSeiten, fruehereSeiten } = await import('../../modules/tco/server/fi/zettel-aufstellung.js');

const H = '2026-12-28';
const KONTEN = new Set(['4650', '3200', '4980']);
const pos = (id: string, block: string, text: string, betrag_cent: number, mehr: object = {}) => ({
  id, block, datum: '2026-10-03', text, berechnung: null, betrag_cent, bon_gesamt_cent: null, pfand_cent: null, konto: '4650', status: 'verrechnen', status_grund: '', fi_beleg_alt: null,
  nachweis: 'bon', nachweis_text: '', belegt_cent: betrag_cent, seiten: [1], vermerk: null, sicher: true, ...mehr });
/** Sammelzettel falsch addiert (2 € zu viel), eine Position doppelt, ein Bon nur teilweise, eine Position ohne Bon */
const antwort = {
  positionen: [
    pos('P1', 'Sammelzettel', 'Testsitzung', 3000, { berechnung: '10 x 3,00', nachweis: 'zettel', belegt_cent: 0 }),
    pos('P2', 'Sammelzettel', 'Testfest', 5000, { status: 'doppelt', status_grund: 'schon abgerechnet', fi_beleg_alt: 'Frühere Abrechnung 1, Seite 2' }),
    pos('P3', 'Sammelzettel', 'Limonade zum Verkauf', 2050, { konto: '3200', bon_gesamt_cent: 4100, seiten: [2, 1, 99] }),
    pos('P4', 'Einzelbelege', 'Putzmittel', 750, { konto: '4980', nachweis: 'keiner', belegt_cent: 0, nachweis_text: 'Bon fehlt' }),
  ],
  summenzettel: [{ name: 'Sammelzettel', seite: 1, notierte_summe_cent: 10250, enthaelt: ['P1', 'P2', 'P3', 'P77'], untergeordnet_zu_position: null }],
  unterpositionen: [{ zu_position: 'P1', datum: null, betrag_cent: 2900, nachweis_text: 'Bon 1' }, { zu_position: 'P77', datum: null, betrag_cent: 1, nachweis_text: '' }],
  widersprueche: [{ position: 'P1', beschreibung: 'zwei Zettel mit 30,00 € und 34,00 €' }],
  rueckfragen: [{ position: 'P4', frage: 'Gibt es den Bon noch?', auswirkung_cent: 750 }],
};
const lesen = (roh: unknown = antwort, preise: Preis[] = []) => abrechnungLesen(roh, { heute: H, konten: KONTEN, seiten: 2, preise });
const eingaben = (mehr: Partial<Eingaben> = {}): Eingaben => ({ name: 'Erika Muster', datum: '2026-12-01', bar: 100000, verrechnet: true, erstattet: false, bestand: 5000, stichtag: '2026-11-01', seitZaehlung: 0, bank: null, bestaetigt: true, ...mehr });
const K = { einnahme: '8005', bank: '1200' };

test('Anweisung aus der MD-Datei: Platzhalter gefüllt, Kommentar entfernt, AUSGABE und Schema haben dieselben Felder', () => {
  const a = zettelAnweisung({ VORHERIGE_ABRECHNUNGEN: '', KASSENBUCHUNGEN: 'Text $& bleibt', KONTENLISTE: '4650 Bewirtung', KONTIERUNGSBEISPIELE: 'x → 4650', JAHR: '2026' });
  assert.match(a, /^Du bereitest die Clubhausabrechnung/);
  assert.match(a, /Vorherige Abrechnung\(en\): keine\n/);
  assert.match(a, /FI-Beleg\): Text \$& bleibt\n/);
  assert.match(a, /Abrechnungsjahr: 2026/);
  assert.doesNotMatch(a, /<!--|-->|\{\{|\}\}/);
  const muster = JSON.parse(a.slice(a.indexOf('\n{\n') + 1, a.indexOf('\n}\n') + 2));
  const props = ABRECHNUNG_SCHEMA.properties as Record<string, any>;
  assert.deepEqual(Object.keys(muster), Object.keys(props));
  for (const k of Object.keys(props)) assert.deepEqual(Object.keys(muster[k][0]), Object.keys(props[k].items.properties), k);
});

test('Datum ohne Jahr: jüngstes, das nicht in der Zukunft liegt', () => {
  assert.equal(datumLesen('14.9.', H), '2026-09-14');
  assert.equal(datumLesen('30.12.', H), '2025-12-30');
  assert.equal(datumLesen('29.2.', H), '2024-02-29');
  assert.equal(datumLesen('14.09.25', H), '2025-09-14');
  assert.equal(datumLesen('31.02.2025', H), null);
});

test('Antwort der KI: fremde Konten, Seiten und Bezüge fallen weg, Unbekanntes gilt als unklar', () => {
  const a = lesen();
  assert.deepEqual(a.positionen[2].seiten, [1, 2]);
  assert.deepEqual([a.summenzettel[0].enthaelt, a.unterpositionen.length], [['P1', 'P2', 'P3'], 1]);
  const b = lesen({ positionen: [pos('X', '', 'A', 1.5, { konto: '9999', status: 'egal', sicher: 'ja' }), pos('X', '', 'B', 5)] });
  assert.deepEqual([b.positionen[0].konto, b.positionen[0].status, b.positionen[0].betrag, b.positionen[0].sicher, b.positionen[0].block], ['', 'unklar', 0, false, 'Einzelbelege']);
  assert.notEqual(b.positionen[0].id, b.positionen[1].id, 'Kennungen bleiben eindeutig');
  for (const kaputt of [null, {}, { positionen: 'x' }, { positionen: [null, 5] }]) assert.deepEqual(lesen(kaputt).positionen, []);
});

test('Berechnung: Doppelte abgezogen, Additionsfehler, Einnahme brutto und Sollbestand', () => {
  const r = rechnen(lesen(), eingaben({ bank: { betrag: 90000, nr: '0000000009', datum: '2026-11-20' }, seitZaehlung: -90000 - 1000 }));
  assert.deepEqual(r.bloecke, [{ name: 'Sammelzettel', summe: 10050 }, { name: 'Einzelbelege', summe: 750 }]);
  assert.deepEqual([r.lautBelegen, r.doppelt, r.zuVerrechnen, r.brutto], [10800, 5000, 5800, 105800]);
  assert.deepEqual(r.pruefungen, [{ name: 'Sammelzettel', notiert: 10250, gerechnet: 10050, fehler: 200 }]);
  assert.deepEqual(r.unterSummen, [{ position: 'P1', summe: 2900, differenz: 100 }]);
  assert.deepEqual(r.konten.map((k) => [k.konto, k.betrag]), [['3200', 2050], ['4650', 3000], ['4980', 750]]);
  // 50,00 gezählt − 10,00 andere Buchung + 1.000,00 bar − 900,00 Bank; die gebuchte Einzahlung zählt nur einmal
  assert.deepEqual([r.weitere, r.soll], [-1000, 5000 - 1000 + 100000 - 90000]);
  assert.equal(rechnen(lesen(), eingaben({ bestand: null })).soll, null);
});

test('Ohne Verrechnung: Einnahme nur bar, Erstattung erst nach Auszahlung gebucht und vom Sollbestand abgezogen', () => {
  const offen = eingaben({ verrechnet: false }), erstattet = eingaben({ verrechnet: false, erstattet: true });
  assert.deepEqual([rechnen(lesen(), offen).brutto, rechnen(lesen(), offen).zuErstatten, rechnen(lesen(), offen).soll], [100000, 5800, 105000]);
  assert.deepEqual([rechnen(lesen(), erstattet).zuErstatten, rechnen(lesen(), erstattet).soll], [0, 99200]);
  assert.deepEqual(buchungenBilden(lesen(), offen, K).map((s) => s.art), ['einnahme']);
  assert.deepEqual(buchungenBilden(lesen(), erstattet, K).map((s) => [s.art, s.betrag]), [['einnahme', 100000], ['ausgabe', -5800]]);
  assert.match(notizBilden(lesen(), offen), /Einnahme 1\.000,00 € bar\. Noch zu erstatten: 58,00 €\./);
});

test('Buchen erst frei, wenn nichts unklar ist, jedes Konto steht, Eingaben da sind und bestätigt wurde', () => {
  assert.deepEqual(offenePunkte(lesen(), eingaben()), []);
  assert.deepEqual(offenePunkte(lesen(), eingaben({ bar: null, verrechnet: null, bestaetigt: false, bank: { betrag: 0, nr: null, datum: null } })).map((o) => o.position), [null, null, null, null]);
  const a = lesen({ positionen: [pos('P1', 'A', 'Unklares', 0, { status: 'unklar', konto: null }), pos('P2', 'A', 'Verwischt', 500, { sicher: false }), pos('P3', 'A', 'Doppelt ohne Konto', 500, { status: 'doppelt', konto: null })] });
  assert.deepEqual(offenePunkte(a, eingaben()).map((o) => [o.position, o.feld]), [['P1', 'status'], ['P1', 'betrag'], ['P1', 'konto'], ['P2', 'lesbar']]);
});

test('Buchungssätze: Einnahme brutto, je Aufwandskonto eine Zeile, Bankeinzahlung nur wenn noch nicht gebucht', () => {
  const s = buchungenBilden(lesen(), eingaben({ bank: { betrag: 90000, nr: null, datum: null } }), K);
  assert.deepEqual(s.map((x) => [x.art, x.betrag, x.positionen.map((p) => [p.konto, p.betrag])]), [
    ['einnahme', 105800, [['8005', 105800]]], ['ausgabe', -5800, [['3200', -2050], ['4650', -3000], ['4980', -750]]], ['bank', -90000, [['1200', -90000]]]]);
  assert.equal(buchungenBilden(lesen(), eingaben({ bank: { betrag: 90000, nr: '9', datum: '2026-11-20' } }), K).length, 2);
});

test('Notiz nach Vorlage; leere Abschnitte entfallen', () => {
  const n = notizBilden(lesen(), eingaben({ bank: { betrag: 90000, nr: '0000036769', beleg: '9', datum: '2026-11-20' } }));
  assert.equal(n, `Clubhausabrechnung Erika Muster, 01.12.2026

Einnahme 1.058,00 € = 1.000,00 € bar + 58,00 € verrechnete Ausgaben.

Ausgaben 58,00 € = Sammelzettel 100,50 € + Einzelbelege 7,50 € (zusammen 108,00 €) abzüglich 50,00 € Doppelabrechnung.

Abgezogen/korrigiert:
- Testfest 03.10.2026 (50,00 €): schon abgerechnet (Frühere Abrechnung 1, Seite 2).
- Additionsfehler Sammelzettel: 100,50 € statt 102,50 €.
- Limonade zum Verkauf 03.10.2026, Bon über 41,00 €: nur 20,50 € Vereinsanteil.

Bank: 900,00 € am 20.11.2026 eingezahlt (FI-Beleg 9). Sollbestand der Kasse danach: 1.050,00 €.

Ohne Beleg:
- 7,50 € Putzmittel 03.10.2026: Bon fehlt

Offen:
- Putzmittel: Gibt es den Bon noch?
- Testsitzung: zwei Zettel mit 30,00 € und 34,00 €`);
  const schlicht = notizBilden(lesen({ positionen: [pos('P1', 'Einzelbelege', 'Brötchen', 500)] }), eingaben({ bestand: null }));
  assert.doesNotMatch(schlicht, /Offen|Ohne Beleg|Abgezogen|Bank|abzüglich/);
});

test('Text einfügen: Datum, Betrag am Ende, Excel-Spalten, Summe', () => {
  const t = abrechnungAusText('14.09. Vorstandssitzung 24,60\nServietten\t2,85 €\n\nBrötchen 3 x 0,95 2,85\nPfand -1,50\nHerbstfest 05.10.\nWasser 1.200,00\nSumme 1.228,80', { heute: H, vorbilder: [{ text: 'Sitzung Vorstandssitzung', konto: '4650' }] })!;
  assert.deepEqual(t.positionen.map((x) => [x.text, x.datum, x.betrag, x.konto]), [['Vorstandssitzung', '2026-09-14', 2460, '4650'], ['Servietten', null, 285, ''],
    ['Brötchen 3 x 0,95', null, 285, ''], ['Pfand', null, -150, ''], ['Herbstfest', '2026-10-05', 0, ''], ['Wasser', null, 120000, '']]);
  assert.equal(rechnen(t, eingaben()).pruefungen[0].fehler, 0);
  assert.equal(abrechnungAusText(' \n', { heute: H }), null);
});

test('Gegenkonto aus früheren Buchungen und Preis aus der Preisliste zum Stichtag', () => {
  const v = [{ text: 'Frühstück Bäcker', konto: '4650' }, { text: 'Frühstück', konto: '4980' }, { text: 'Sitzung', konto: '4650' }, { text: 'Sitzung', konto: '4650' }, { text: 'Sitzung', konto: '4900' }];
  assert.deepEqual(['FRUEHSTUECK, Bäcker', 'Sitzung', 'Leiter'].map((t) => kontoAusVorbild(t, v)), ['4650', '4650', '']);
  const preise: Preis[] = [{ text: 'Weizen 0,5 l', preis: 2.4, ab: '2020-01-01', bis: '2025-12-31' }, { text: 'Weizen 0,5 l', preis: 2.6, ab: '2026-01-01', bis: '9999-12-31' },
    { text: 'Sprudel groß', preis: 2.5, ab: '2020-01-01', bis: '9999-12-31' }, { text: 'Sprudel klein', preis: 1.5, ab: '2020-01-01', bis: '9999-12-31' }];
  assert.equal(preisAusListe('Weizen', '2025-10-12', preise)?.preis, 2.4);
  assert.equal(preisAusListe('Sprudel', H, preise), null, 'groß oder klein?');
  const a = lesen({ positionen: [pos('P1', 'A', 'Weizen Strichliste', 0, { status: 'unklar' })] }, preise);
  assert.equal(a.positionen[0].hinweis, 'Laut Preisliste kostet Weizen 0,5 l 2,60 € je Stück');
});

test('PDF: Bericht, alle Belegseiten auf A4, genannte frühere Seite; zweiter Durchlauf ersetzt den Bericht', async () => {
  const mach = async (n: number, b = 595, h = 842) => { const d = await PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage([b, h]).drawText(`S${i}`); return d; };
  const bericht = Buffer.from(await (await mach(2)).save());
  const quer = await mach(2, 300, 200); quer.getPage(1).setRotation(degrees(90));
  const beleg = Buffer.from(await quer.save());
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  assert.deepEqual(fruehereSeiten(lesen(), 1), [{ index: 0, seite: 2 }]);
  assert.deepEqual(fruehereSeiten(lesen(), 0), []);
  const eins = await abrechnungZusammensetzen(bericht, [{ data: beleg, typ: 'application/pdf' }, { data: png, typ: 'image/png' }], [{ data: bericht, typ: 'application/pdf', seite: 2, titel: 'Frühere Abrechnung' }]);
  const d = await PDFDocument.load(eins);
  assert.equal(d.getPageCount(), 2 + 2 + 1 + 1);
  assert.ok(d.getPages().slice(2).every((s) => Math.round(s.getWidth()) === 595 && Math.round(s.getHeight()) === 842));
  assert.match(d.getKeywords() ?? '', /tco-zettel-aufstellung=2 tco-zettel-eigen=2/);
  const eigen = await eigeneSeiten(eins);
  assert.deepEqual([eigen.anzahl, (await PDFDocument.load(eigen.data)).getPageCount()], [2, 2], 'nur die Seiten des eigenen Dokuments gehen wieder an die KI');
  const zwei = await PDFDocument.load(await abrechnungZusammensetzen(bericht, [{ data: eins, typ: 'application/pdf' }]));
  assert.equal(zwei.getPageCount(), 4, 'Bericht nicht gestapelt');
  assert.deepEqual(await eigeneSeiten(beleg), { data: beleg, anzahl: 2 });
});

// ---------------------------------------------------------------- Endpunkt
const PDF = Buffer.from('%PDF-1.4\n%%EOF\n');
/** Dokument 805: ein echtes PDF mit zwei Seiten; hochgeladene Versionen ersetzen es */
let zettelPdf: Buffer;
const versionen: { id: number; label: string; pdf: Buffer }[] = [];
const patches: { id: number; daten: any }[] = [];
const server = http.createServer((req, res) => {
  const teile: Buffer[] = [];
  req.on('data', (c) => teile.push(c));
  req.on('end', () => {
    const u = decodeURIComponent(req.url ?? '');
    const send = (code: number, d: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    const dl = /^\/api\/documents\/(\d+)\/download\//.exec(u);
    if (dl) { const text = dl[1] === '803'; res.writeHead(200, { 'content-type': text ? 'text/plain' : 'application/pdf' }); return res.end(text ? 'hallo' : dl[1] === '805' ? zettelPdf : PDF); }
    const ver = /^\/api\/documents\/(\d+)\/update_version\//.exec(u);
    if (ver && req.method === 'POST') {
      const roh = Buffer.concat(teile);
      const pdf = roh.subarray(roh.indexOf('%PDF-'), roh.lastIndexOf('%%EOF') + 5);
      versionen.push({ id: Number(ver[1]), label: /name="version_label"\r\n\r\n([^\r]*)/.exec(roh.toString('latin1'))?.[1] ?? '', pdf });
      if (ver[1] === '805') zettelPdf = pdf;
      return send(200, 'aufgabe-1');
    }
    if (u.startsWith('/api/tasks/')) return send(200, [{ status: 'SUCCESS', related_document: 805, result: null }]);
    if (u.startsWith('/api/document_types/')) return send(200, { results: [{ id: 7, name: 'Eingangsrechnung' }], next: null });
    if (u.startsWith('/api/custom_fields/')) return send(200, { results: [{ id: 4, name: 'SAP', data_type: 'boolean' }, { id: 1, name: 'Belegnummer', data_type: 'string' }], next: null });
    const m = /^\/api\/documents\/(\d+)\/$/.exec(u);
    if (m && req.method === 'PATCH') { patches.push({ id: Number(m[1]), daten: JSON.parse(Buffer.concat(teile).toString('utf8')) }); return send(200, {}); }
    if (m) return send(200, { id: Number(m[1]), title: 'Zettel', document_type: m[1] === '899' ? 8 : 7, custom_fields: patches.length ? [{ field: 1, value: 'schon da' }] : [], versions: [] });
    return send(200, { results: [], next: null });
  });
});
let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const F = '/api/m/tco/fi';
const echt = globalThis.fetch;
const alterKey = process.env.ANTHROPIC_API_KEY;
let anfrage: any = null;
let ki: { status: number; body: unknown } = { status: 200, body: {} };
const kiText = (t: unknown, stop = 'end_turn') => ({ status: 200, body: { stop_reason: stop, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: typeof t === 'string' ? t : JSON.stringify(t) }] } });

before(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  globalThis.fetch = (async (u: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (!String(u).startsWith('https://api.anthropic.com/')) return echt(u, init);
    anfrage = JSON.parse(String(init!.body));
    return new Response(JSON.stringify(ki.body), { status: ki.status });
  }) as typeof fetch;
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1000', 'Kasse', 'BK'), ('4650', 'Bewirtung', ''), ('4980', 'Betriebsbedarf', ''), ('4100', 'Löhne', ''), ('3200', 'Wareneingang', ''), ('1200', 'Bank', 'BA'), ('8005', 'Clubheimerträge', '')`;
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', ${`http://127.0.0.1:${(server.address() as AddressInfo).port}`}, 'token', 'geheim')`;
  (await import('../src/lib/verbindungen.js')).verbindungenCacheLeeren();
});
after(async () => {
  globalThis.fetch = echt;
  if (alterKey !== undefined) process.env.ANTHROPIC_API_KEY = alterKey; else delete process.env.ANTHROPIC_API_KEY;
  await app?.close(); server.close(); await sql.end();
});

test('Ohne Schlüssel: Dialog weiß es vorher, Lesen meldet es verständlich', async () => {
  const v = await call('GET', `${F}/zettel?konto=1000`);
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.deepEqual([v.body.ki, v.body.paperless, v.body.einnahmenKonto, v.body.vorbilder, v.body.zaehlung, v.body.fruehere], [false, true, '8005', [], null, []]);
  const r = await call('POST', `${F}/zettel/lesen`, { konto: '1000', doks: [801] });
  assert.equal(r.status, 400);
  assert.match(JSON.stringify(r.body), /nicht eingerichtet.*Text einfügen/);
});

const texte = () => anfrage.messages[0].content.filter((x: any) => x.type === 'text').map((x: any) => x.text).join('\n');
const eingabe = (mehr: object = {}) => { const { seitZaehlung: _, ...e } = eingaben({ bestand: null, stichtag: null }); return { ...e, ...mehr }; };

test('Lesen, Buchen, Notiz und PDF; der nächste Lauf kennt frühere Abrechnung und Kassenausgaben', async () => {
  process.env.ANTHROPIC_API_KEY = 'test-schluessel';
  const leer = await PDFDocument.create(); leer.addPage([595, 842]); leer.addPage([595, 842]);
  zettelPdf = Buffer.from(await leer.save());
  ki = kiText(antwort);
  let r = await call('POST', `${F}/zettel/lesen`, { konto: '1000', doks: [805, 805], jahr: 2026 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.abrechnung.positionen.length, r.body.schonGebucht, r.body.seiten], [4, [], [{ dok: 805, von: 1, bis: 2 }]]);
  assert.deepEqual(anfrage.messages[0].content.map((x: any) => x.type), ['text', 'document', 'text']);
  assert.deepEqual([anfrage.model, anfrage.output_config.format.type, anfrage.temperature], ['claude-sonnet-5-6', 'json_schema', undefined]);
  assert.match(texte(), /Erlaubte Konten: .*4650 Bewirtung/);
  assert.doesNotMatch(texte(), /1000 Kasse|8005/, 'Geldkonten und Erlöse werden nicht angeboten');

  const abrechnung = r.body.abrechnung;
  // ungeklärt oder unbestätigt bucht der Server nicht, auch wenn die Oberfläche es schickt
  r = await call('POST', `${F}/zettel/buchen`, { konto: '1000', doks: [805], abrechnung, eingaben: eingabe({ verrechnet: null, bestaetigt: false }) });
  assert.equal(r.status, 400);
  assert.match(JSON.stringify(r.body), /zusätzlich zum Bargeld verrechnet/);
  assert.equal((await sql`select count(*)::int as n from tco.fibuchungen`)[0].n, 0);

  r = await call('POST', `${F}/zettel/buchen`, { konto: '1000', doks: [805], abrechnung, eingaben: eingabe({ bank: { betrag: 90000, nr: null } }) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.gebucht.length, 3);
  assert.match(r.body.text, /3 FI-Belege \(1 bis 3\), PDF an Dokument 805 angehängt/);
  const zeilen = await sql`select konto, soll::float8 as soll, haben::float8 as haben from tco.fibuchungen order by internenr, konto`;
  assert.deepEqual(zeilen.map((z) => [z.konto, z.soll, z.haben]), [['1000', 1058, 0], ['8005', 0, 1058], ['1000', 0, 58], ['3200', 20.5, 0], ['4650', 30, 0], ['4980', 7.5, 0], ['1000', 0, 900], ['1200', 900, 0]]);
  const [n] = await sql`select notiz from tco.finotiz where internenr = ${r.body.gebucht[0].internenr}`;
  assert.equal(n.notiz, r.body.notiz);
  assert.ok(n.notiz.length > 255, 'die Notiz wird nicht gekürzt');
  // ein Dokument an drei Buchungen: Belegnummer nur einmal gesetzt
  assert.deepEqual(r.body.gebucht.map((g: any) => patches.some((p) => JSON.stringify(p.daten).includes(g.internenr))), [true, false, false]);
  assert.equal(versionen.length, 1);
  assert.equal(versionen[0].label, 'Clubhausabrechnung zu FI-Beleg 1 bis 3');
  const seiten = (await PDFDocument.load(versionen[0].pdf)).getPageCount();
  assert.ok(seiten >= 3, 'Bericht und zwei Belegseiten');

  await sql`insert into tco.fikassensturz (konto, stichtag, soll, gezaehlt, differenz, gezaehlt_von, erfasst_von) values ('1000', '2026-11-30', 20, 20, 0, 'Test', 'Test')`;
  const v = (await call('GET', `${F}/zettel?konto=1000`)).body;
  assert.deepEqual(v.zaehlung, { stichtag: '2026-11-30', bestand: 2000, seit: 10000 });
  assert.deepEqual(v.einzahlungen, [{ nr: '0000000003', beleg: '3', datum: '2026-12-01', betrag: 90000 }]);
  assert.deepEqual(v.fruehere, [{ dok: 805, datum: '2026-12-01', betrag: 1058 }]);

  r = await call('POST', `${F}/zettel/lesen`, { konto: '1000', doks: [801], fruehere: [805] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(texte(), /Frühere Abrechnung 1 \(Paperless 805\)/);
  assert.match(texte(), /01\.12\.2026 \| Clubhausabrechnung Auslagen: Testsitzung \| 30,00 € \| FI-Beleg 2 \| Konto 4650/);
  assert.match(texte(), /Testsitzung → 4650/);
  assert.doesNotMatch(texte(), /4100 Löhne/, 'mit Verlauf nur die üblichen Konten und die der Anweisung');

  // hängt ein weiteres Dokument an derselben Buchung, ist es keine frühere Abrechnung
  await sql`insert into tco.fipapermap (internenr, konto, doknr) values ('0000000001', '', '802')`;
  r = await call('POST', `${F}/zettel/lesen`, { konto: '1000', doks: [805], fruehere: [802, 801] });
  assert.deepEqual(r.body.fruehere, [801]);
  await sql`delete from tco.fipapermap where doknr = '802'`;

  // zweiter Lauf am selben Dokument: Warnung, Bericht wird ersetzt; gebuchte Einzahlung kommt aus der Buchung, nicht aus dem Dialog
  r = await call('POST', `${F}/zettel/lesen`, { konto: '1000', doks: [805] });
  assert.deepEqual(r.body.schonGebucht, [{ dok: 805, buchungen: ['FI-Beleg 1', 'FI-Beleg 2', 'FI-Beleg 3'] }]);
  assert.doesNotMatch(texte(), /Clubhausabrechnung Auslagen: Testsitzung \|/, 'die eigenen Buchungen des Dokuments machen seine Positionen nicht doppelt');
  r = await call('POST', `${F}/zettel/buchen`, { konto: '1000', doks: [805], abrechnung, eingaben: eingabe({ bestand: 2000, stichtag: '2026-11-30', bank: { betrag: 1, nr: '0000000003' } }) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.gebucht.length, 2, 'Einzahlung nicht noch einmal');
  assert.match(r.body.notiz, /Bank: 900,00 € am 01\.12\.2026 eingezahlt \(FI-Beleg 3\)/);
  assert.equal((await PDFDocument.load(versionen[1].pdf)).getPageCount(), seiten);
  r = await call('POST', `${F}/zettel/buchen`, { konto: '1000', abrechnung, eingaben: eingabe({ bank: { betrag: 1, nr: '0000000001' } }) });
  assert.match(JSON.stringify(r.body), /keine Bankeinzahlung/);
});

test('Preisliste hilft bei Strichlisten, geht aber nicht an die KI', async () => {
  await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ, menge) values ('101', '2020-01-01', '9999-12-31', 'Testweizen 0,5 l', 2.6, 'G', '1')`;
  ki = kiText({ ...antwort, positionen: [pos('P1', 'Einzelbelege', 'Testweizen', 0, { status: 'unklar' })] });
  const r = await call('POST', `${F}/zettel/lesen`, { konto: '1000', doks: [802] });
  assert.match(r.body.abrechnung.positionen[0].hinweis, /2,60 € je Stück/);
  assert.doesNotMatch(texte(), /Testweizen/);
});

test('Fremde Dokumente, falsche Dateien, falsches Konto und Fehler der KI', async () => {
  const lese = (doks: number[], konto = '1000') => call('POST', `${F}/zettel/lesen`, { konto, doks });
  anfrage = null;
  assert.ok((await lese([899])).status >= 400, 'Dokument ohne FI-Bezug');
  assert.match(JSON.stringify((await lese([803])).body), /weder PDF noch Bild/);
  assert.equal((await lese([801], '4650')).status, 400);
  assert.equal((await lese([])).status, 400);
  assert.equal(anfrage, null, 'nichts davon geht an die KI');
  const faelle: [typeof ki, RegExp][] = [
    [kiText('', 'refusal'), /nicht bearbeitet/], [kiText('{"positionen":[', 'max_tokens'), /zu umfangreich/], [kiText('{', 'schema_enforcement_failed'), /keine brauchbare Antwort/],
    [kiText('kein json'), /nicht lesbar/], [kiText({ positionen: [] }), /keine Auslagen gefunden/], [{ status: 400, body: { error: { message: 'credit balance is too low' } } }, /abgelehnt \(400: credit balance/],
  ];
  for (const [a, muster] of faelle) {
    ki = a;
    const r = await lese([801]);
    assert.equal(r.status, 400);
    assert.match(JSON.stringify(r.body), muster);
  }
});
