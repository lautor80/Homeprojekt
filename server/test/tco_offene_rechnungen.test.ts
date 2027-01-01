/**
 * „Offene Rechnungen“ im Zahlungslauf: Zahlungsart und Termin aus dem Dokument, gemerkte Wahl je Absender, Merkposten für Abbuchungen,
 * Abgleich im Bankimport, Startseite, Finanz-Ausblick. Paperless ist nachgestellt; Namen, Konten und Beträge sind erfunden.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';
delete process.env.ANTHROPIC_API_KEY;

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { addTage, heute } = await import('../../modules/tco/server/format.js');
const { terminImText, ueberweisungImText } = await import('../../modules/tco/server/zahlungslauf/rechnung-lesen.js');
const { eigeneRechnung, istKontoauszug, merkpostenFinden, terminAusHistorie, vorschlagen, wegAusBeleg } = await import('../../modules/tco/server/zahlungslauf/offene-rechnungen.js');
const { ausgeblieben } = await import('../../modules/tco/server/zahlungslauf/rechnung-stand.js');

const IBAN = 'DE89370400440532013000';
const H = heute();
const de = (iso: string) => iso.split('-').reverse().join('.');
const ABBUCHUNG = addTage(H, 40);

// ---------------------------------------------------------------- Paperless-Attrappe
type Dok = { id: number; title: string; content: string; created: string; correspondent: number; document_type: number; storage_path: null; custom_fields: { field: number; value: unknown }[] };
const F = { folge: 40, status: 41, sap: 42, betrag: 43, beleg: 44 };
const KORR = [{ id: 1, name: 'Musterschutz Versicherung' }, { id: 2, name: 'Sportfachhandel Beispiel GmbH' }, { id: 3, name: 'Gartenbau Grünschnitt' }, { id: 4, name: 'Kartendienst Muster' }, { id: 5, name: 'Erika Beispiel' }, { id: 6, name: 'Bank1Saar' }];
const FELDER = [
  { id: F.folge, name: 'Folgeaktion', data_type: 'select', extra_data: { select_options: [{ id: 'a1', label: 'Überweisung an Einreicher' }, { id: 'a2', label: 'Zahlung durch Verein' }] } },
  { id: F.status, name: 'Status', data_type: 'select', extra_data: { select_options: [{ id: 's1', label: 'Offen' }, { id: 's2', label: 'gezahlt' }] } },
  { id: F.sap, name: 'SAP', data_type: 'boolean' }, { id: F.betrag, name: 'Betrag', data_type: 'monetary' }, { id: F.beleg, name: 'Belegnummer', data_type: 'string' },
];
const docs = new Map<number, Dok>();
let stoerung = false;
const wert = (d: Dok, feld: number) => d.custom_fields.find((x) => x.field === feld)?.value ?? null;
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const u = decodeURIComponent(req.url ?? '');
    if (stoerung) return send(503, { detail: 'Wartung' });
    const roh = (d: Dok) => ({ ...d, tags: [], added: d.created, original_file_name: 'x.pdf' });
    let m: RegExpExecArray | null;
    if ((m = /^\/api\/custom_fields\/(\d+)\/$/.exec(u))) return send(200, FELDER.find((x) => x.id === Number(m![1])));
    if (/^\/api\/(correspondents|document_types|storage_paths|custom_fields|tags)\//.test(u)) {
      const lists: Record<string, unknown[]> = { correspondents: KORR, document_types: [{ id: 9, name: 'Rechnung' }], custom_fields: FELDER };
      return send(200, { results: lists[u.split('/')[2]] ?? [], next: null });
    }
    if ((m = /^\/api\/documents\/(\d+)\/(download|preview)\//.exec(u))) { res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end('%PDF-1.4'); }
    if ((m = /^\/api\/documents\/(\d+)\/$/.exec(u))) {
      const d = docs.get(Number(m[1]));
      if (!d) return send(404, {});
      if (req.method === 'PATCH') Object.assign(d, JSON.parse(Buffer.concat(chunks).toString('utf8')));
      return send(200, roh(d));
    }
    if (/^\/api\/documents\/\?/.test(u)) {
      const l = [...docs.values()].filter((d) => (u.includes('"isnull"') || u.includes(`[${F.sap},`) ? !wert(d, F.sap) : wert(d, F.folge) === 'a2'));
      return send(200, { count: l.length, next: null, results: l.map(roh) });
    }
    send(404, { u });
  });
});
const dok = (id: number, korr: number, betrag: number | null, content: string, mehr: Partial<Dok> = {}) => docs.set(id, {
  id, title: `Beleg ${id}`, content, created: H, correspondent: korr, document_type: 9, storage_path: null, custom_fields: betrag === null ? [] : [{ field: F.betrag, value: `EUR${betrag.toFixed(2)}` }], ...mehr,
});

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
const admin = async (method: string, path: string, payload?: unknown) => {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: String(res.headers['content-type'] ?? '').includes('json') ? JSON.parse(res.body) : res.body };
};
const Z = '/api/m/tco/zahlungslauf';
const liste = async () => { const r = await admin('GET', `${Z}/offene-rechnungen`); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body as { rechnungen: any[]; ausgeblendet: any; hinweis: string | null }; };
const zeile = async (id: number) => (await liste()).rechnungen.find((r) => r.id === id);
const entscheide = async (id: number, b: object, status = 200) => { const r = await admin('POST', `${Z}/offene-rechnungen/${id}`, b); assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const buchung = (nr: string, datum: string, text: string, haben: number, storno: string | null = null) => sql`
  insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, gkonto, soll, haben, storno_zu)
  values (${nr}, '1200', 0, ${Number(datum.slice(0, 4))}, ${Number(datum.slice(5, 7))}, ${datum}, ${text}, ${haben}, '4360', 0, ${haben}, ${storno})`;
const ausblick = async () => (await import('../../modules/tco/server/offeneposten.js')).faelligeJeMonat;

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`update tco.verein set name = 'Tennisclub Oberthal e.V.', fi_feld_sap = 'SAP', fi_feld_betrag = 'Betrag', fi_bankkonten = '1200,654' where id = 1`;
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('paperless', ${`http://127.0.0.1:${(server.address() as AddressInfo).port}`}, 'token', 'geheim')`;
  await sql`insert into tco.fikonten (konto, name, kennzahl) values ('1200', 'Girokonto', 'BA') on conflict (konto) do update set kennzahl = 'BA'`;
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag) values ('2026_164', 2026, 164, 'KARL KUNDE', 90)`;
  await buchung('0000000801', addTage(ABBUCHUNG, -365), 'MUSTERSCHUTZ VERS. Haftpflicht', 210.4);
});
after(async () => { await app?.close(); await sql.end(); server.close(); });

// ---------------------------------------------------------------- Regeln
test('Termin im Text: das Datum beim passenden Wort, nicht das Rechnungsdatum', () => {
  const t = (s: string, l = true) => terminImText(s, '2026-12-30', l);
  assert.equal(t('Rechnung vom 30.12.2026\n\nDen Beitrag buchen wir zum 16.02.2027 von Ihrem Konto ab.'), '2027-02-16');
  assert.equal(t('Der Betrag wird am 1. März 2027 eingezogen.'), '2027-03-01');
  assert.equal(t('Der Betrag ist am 15.01.27 fällig und wird abgebucht.'), '2027-01-15');
  assert.equal(t('Zahlbar bis 11.01.2027 ohne Abzug.', false), '2027-01-11');
  assert.equal(t('Ihre Versicherung läuft vom 01.01.2027 bis 31.12.2027. Der Beitrag wird abgebucht.'), null, 'Laufzeit im anderen Satz');
  assert.equal(t('Abbuchung am 16.02.2025.'), null, 'vor der Rechnung');
  assert.equal(t('Abbuchung am 31.02.2027.'), null, 'gibt es nicht');
});

test('Zahlungsart: Abbuchung vor IBAN, QR-Code und E-Rechnung zum Überweisen, sonst offen', () => {
  const v = (quelle: 'TEXT' | 'QR' | 'ERECHNUNG', iban: string | null = null) => ({ quelle, daten: { empfaenger: null, iban, bic: null, betrag: null, zweck: null, rechnungsnr: null }, hinweise: [] });
  assert.equal(wegAusBeleg('Der Betrag wird von Ihrem Konto abgebucht.', v('TEXT', IBAN)).weg, 'LASTSCHRIFT');
  assert.equal(wegAusBeleg('', v('QR', IBAN)).weg, 'UEBERWEISUNG');
  assert.equal(wegAusBeleg('', v('ERECHNUNG', IBAN)).weg, 'UEBERWEISUNG');
  assert.equal(wegAusBeleg('Bitte überweisen Sie den Betrag.', v('TEXT', IBAN)).weg, 'UEBERWEISUNG');
  assert.equal(wegAusBeleg('Bankverbindung siehe unten', v('TEXT', IBAN)).weg, null, 'eine IBAN allein reicht nicht');
  assert.equal(ueberweisungImText('zahlbar innerhalb von 14 Tagen'), true);
  const beleg = { weg: 'LASTSCHRIFT' as const, grund: 'Laut Beleg wird der Betrag abgebucht.' };
  assert.equal(vorschlagen(beleg, null)!.weg, 'LASTSCHRIFT');
  const streit = vorschlagen(beleg, 'UEBERWEISUNG')!;
  assert.equal(streit.weg, null, 'Widerspruch: der Mensch entscheidet');
  assert.match(streit.grund, /abgebucht.*gemerkt ist aber: Überweisung/);
  assert.equal(vorschlagen({ weg: null, grund: null }, 'UEBERWEISUNG')!.weg, 'UEBERWEISUNG');
  assert.equal(vorschlagen({ weg: null, grund: null }, null), null);
});

test('Termin nach Vorjahr, eigene Rechnungen, ausgebliebene Abbuchung, Merkposten zum Umsatz', () => {
  const z = (datum: string) => ({ datum, betrag: 10, text: '' });
  assert.equal(terminAusHistorie('2026-12-30', [z('2026-02-16'), z('2025-02-17'), z('2026-07-01')]), '2027-02-16');
  assert.equal(terminAusHistorie('2026-12-30', [z('2026-07-01')]), null);
  const nr = new Set(['2026_164']);
  assert.deepEqual(['2026_164_Karl', '2026.164', 'Rechnung 4711', '2026_999', '2026-12-30 Rechnung'].map((t) => eigeneRechnung(t, nr)), [true, true, false, false, false]);
  assert.equal(ausgeblieben('2027-02-16', '2027-02-20', '2027-02-25'), false, 'Bank noch nicht weit genug gebucht');
  assert.equal(ausgeblieben('2027-02-16', '2027-02-23', '2027-02-25'), true);
  assert.equal(ausgeblieben('2027-02-16', null, '2027-03-19'), true);
  const m = [{ dok: 1, absender: 'Musterschutz Versicherung', betrag: 210.4, termin: '2027-02-16' }, { dok: 2, absender: 'Stadtwerke Muster', betrag: 210.4, termin: '2027-02-10' }];
  const f = (betrag: number, text: string, datum = '2027-02-16') => { const r = merkpostenFinden(m, { datum, betrag, text }); return r && [r.merk.dok, r.abweichung]; };
  assert.deepEqual(f(-210.4, 'MUSTERSCHUTZ VERS.'), [1, false], 'gleicher Betrag zweimal: der Name entscheidet');
  assert.equal(f(-210.4, 'Unbekannt'), null);
  assert.deepEqual(f(-219.9, 'MUSTERSCHUTZ VERS.'), [1, true]);
  assert.equal(f(-900, 'MUSTERSCHUTZ VERS.'), null, 'zu große Abweichung');
  assert.equal(f(210.4, 'MUSTERSCHUTZ VERS.'), null, 'Gutschrift der Bank');
  assert.equal(f(-210.4, 'MUSTERSCHUTZ VERS.', '2027-06-16'), null, 'außerhalb des Zeitfensters');
});

// ---------------------------------------------------------------- Ablauf
test('Liste: liest neue Belege, blendet eigene Rechnungen, Gutschriften und Erstattungen aus', async () => {
  dok(501, 1, 210.4, `Beitragsrechnung vom ${de(H)}. Der Beitrag wird von Ihrem Konto abgebucht.`);
  dok(502, 2, 312.5, `Rechnungs-Nr.: 2026-118\nGesamtbetrag 312,50 €\nBitte überweisen Sie den Betrag bis ${de(addTage(H, 10))}.\nIBAN: DE89 3704 0044 0532 0130 00`);
  dok(503, 3, null, 'Rechnung über Heckenschnitt');
  dok(504, 4, 0.21, 'Gebühren');
  dok(505, 2, 90, 'Hallenrechnung', { title: '2026_164_Karl Kunde' });
  dok(506, 2, -4.4, 'Gutschrift');
  dok(507, 5, 20, 'Auslage', { custom_fields: [{ field: F.betrag, value: 'EUR20.00' }, { field: F.folge, value: 'a1' }, { field: F.status, value: 's1' }] });
  dok(508, 2, 55, 'schon bezahlt', { custom_fields: [{ field: F.betrag, value: 'EUR55.00' }, { field: F.status, value: 's2' }] });
  const l = await liste();
  assert.deepEqual(l.rechnungen.map((r) => r.id).sort(), [501, 502, 503, 504]);
  assert.deepEqual(l.ausgeblendet, { eigene: 1, gutschriften: 1, andere: 2 });
  const r = new Map(l.rechnungen.map((x) => [x.id, x]));
  assert.deepEqual([r.get(501).stand, r.get(501).vorschlag.weg, r.get(501).termin, r.get(501).geschaetzt], ['ENTSCHEIDEN', 'LASTSCHRIFT', ABBUCHUNG, true], 'Termin nach der Abbuchung im Vorjahr');
  assert.deepEqual([r.get(502).vorschlag.weg, r.get(502).termin, r.get(502).geschaetzt], ['UEBERWEISUNG', addTage(H, 10), false]);
  assert.deepEqual([r.get(503).vorschlag, r.get(503).betrag], [null, null]);
});

test('Startseite nennt neue Rechnungen; ohne Entscheidung kommt nichts in den Zahlungslauf', async () => {
  const v = await admin('GET', '/api/m/tco/dashboard/arbeitsvorrat');
  assert.equal(v.status, 200);
  assert.ok(JSON.stringify(v.body).includes('OFFENE_RECHNUNG'));
  const init = await admin('GET', `${Z}/init`);
  assert.deepEqual(init.body.offen, []);
});

test('Lastschrift: Merkposten mit Betrag und Tag, Finanz-Ausblick, zurücknehmen', async () => {
  const fj = await ausblick();
  const monat = async () => { const l = (await fj(sql as never, [Number(H.slice(0, 4))], H)).ausblick; return l.at(-1)!.abgang; };
  assert.equal(await monat(), 0);
  await entscheide(501, { weg: 'LASTSCHRIFT' }, 400);
  await entscheide(501, { weg: 'LASTSCHRIFT', betrag: 210.4, termin: ABBUCHUNG, merken: true });
  let z = await zeile(501);
  assert.deepEqual([z.stand, z.weg, z.betrag, z.termin], ['ERWARTET', 'LASTSCHRIFT', 210.4, ABBUCHUNG]);
  assert.equal(await monat(), 210.4);
  assert.equal((await admin('GET', `${Z}/init`)).body.offen.length, 0, 'eine Lastschrift wird nicht überwiesen');
  const d = (await admin('GET', `${Z}/offene-rechnungen/501`)).body;
  assert.deepEqual([d.zahlungen.length, d.zahlungen[0].betrag, d.bekannt, d.herkunft], [1, 210.4, 'LASTSCHRIFT', 'MUSTER']);
  await entscheide(501, { weg: 'OFFEN' });
  z = await zeile(501);
  assert.equal(z.stand, 'ENTSCHEIDEN');
  await entscheide(501, { weg: 'LASTSCHRIFT', betrag: 210.4, termin: ABBUCHUNG });
});

test('Bankimport schlägt den Beleg des Merkpostens vor, auch bei abweichendem Betrag', async () => {
  const { bankAbgleich } = await import('../../modules/tco/server/fi/bank.js');
  const csv = (betrag: string) => Buffer.from('sep=;\nBezeichnung Auftragskonto;IBAN Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Saldo nach Buchung\n'
    + `Girokonto;DE02120300000000202051;Testbank;${de(ABBUCHUNG)};${de(ABBUCHUNG)};MUSTERSCHUTZ VERSICHERUNG;DE77;Lastschrift;Haftpflicht;-${betrag};1.000,00\n`, 'latin1');
  const offen = [{ id: 501, titel: '', korrespondent: '', datum: H, betrag: 210.4 }];
  const vorschlag = async (betrag: string) => (await bankAbgleich(sql as never, '1200', csv(betrag), offen)).umsaetze[0].belegVorschlag;
  const gleich = await vorschlag('210,40');
  assert.deepEqual(gleich?.doks, [501]);
  assert.match(gleich!.text, /Merkposten Musterschutz Versicherung.*Betrag stimmt/);
  const anders = await vorschlag('219,90');
  assert.deepEqual(anders?.doks, [501]);
  assert.match(anders!.text, /Betrag weicht ab, erwartet waren 210,40/);
});

test('Abbuchung bleibt aus: Hinweis erst, wenn die Bankumsätze so weit gebucht sind', async () => {
  await sql`update tco.rechnung_zahlweg set termin = ${addTage(H, -10)} where doc_id = 501`;
  assert.equal((await zeile(501)).stand, 'ERWARTET');
  await buchung('0000000802', addTage(H, -1), 'Stromabschlag', 50);
  assert.equal((await zeile(501)).stand, 'AUSGEBLIEBEN');
  assert.ok(JSON.stringify((await admin('GET', '/api/m/tco/dashboard/arbeitsvorrat')).body).includes('ABBUCHUNG_FEHLT:501'));
});

test('Gebucht mit Beleg = erledigt, Zuordnung gelöst = wieder offen', async () => {
  await sql`insert into tco.fipapermap (internenr, konto, doknr) values ('0000000802', '', '501')`;
  docs.get(501)!.custom_fields.push({ field: F.sap, value: true });
  const z = await zeile(501);
  assert.deepEqual([z.stand, /Gebucht am/.test(z.grund)], ['BEZAHLT', true]);
  // auch mit Buchung entscheidbar, nur nicht überweisen
  assert.match(JSON.stringify(await entscheide(501, { weg: 'UEBERWEISUNG' }, 400)), /doppelt/);
  await entscheide(501, { weg: 'NICHTS', merken: true });
  assert.deepEqual([(await zeile(501)).stand, (await zeile(501)).gebucht], ['NICHTS', true]);
  await entscheide(501, { weg: 'OFFEN' });
  assert.equal(await zeile(501), undefined, 'gebucht und ohne Entscheidung: nicht mehr in der Liste');
  await sql`insert into tco.rechnung_zahlweg (doc_id, weg, betrag, termin, von) values (501, 'LASTSCHRIFT', 210.4, ${addTage(H, -10)}, 'Test')`;
  await sql`delete from tco.fipapermap where doknr = '501'`;
  docs.get(501)!.custom_fields.pop();
  assert.equal((await zeile(501)).stand, 'AUSGEBLIEBEN');
});

test('Kontoauszüge stehen nicht in der Liste, für die Bank 1 Saar ist nie etwas zu zahlen', async () => {
  assert.deepEqual(['Kontoauszug Nr. 2/2026 Musterbank', 'Kontoauszüge 2026', 'Rechnung 4711'].map(istKontoauszug), [true, true, false]);
  dok(550, 6, null, 'Bitte überweisen Sie auf unser Konto. IBAN: DE89 3704 0044 0532 0130 00', { title: 'Kontoauszug Nr. 2/2026 Bank1Saar' });
  dok(551, 6, 12, 'Entgelt', { title: 'Entgeltinformation' });
  assert.equal(await zeile(550), undefined);
  const z = await zeile(551);
  assert.deepEqual([z.stand, z.grund], ['NICHTS', 'Für diesen Absender gemerkt: nichts zu zahlen']);
});

test('Nichts zu zahlen mit gemerktem Absender: auch die nächste Rechnung ist gleich erledigt und lässt sich öffnen', async () => {
  await entscheide(504, { weg: 'NICHTS', merken: true, grund: 'einbehalten' });
  dok(514, 4, 0.33, 'Gebühren');
  const l = await liste();
  assert.deepEqual([504, 514].map((id) => l.rechnungen.find((r) => r.id === id).stand), ['NICHTS', 'NICHTS']);
  await entscheide(514, { weg: 'OFFEN' });
  assert.equal((await zeile(514)).stand, 'ENTSCHEIDEN');
});

test('Überweisung: prüfen, bereit, in den Lauf; danach ist die Zahlungsart gesperrt', async () => {
  await entscheide(502, { weg: 'UEBERWEISUNG' });
  assert.equal((await zeile(502)).stand, 'UEBERWEISEN');
  const r = await admin('GET', `${Z}/rechnungen/502`);
  assert.deepEqual([r.status, r.body.daten.iban, r.body.daten.betrag], [200, IBAN, 312.5], 'vorbelegt');
  const p = await admin('POST', `${Z}/rechnungen/502/pruefen`, { daten: { empfaenger: 'Sportfachhandel Beispiel GmbH', iban: IBAN, bic: null, betrag: 312.5, zweck: 'Rechnung 2026-118', rechnungsnr: '2026-118' }, bestaetigt: r.body.hinweise.map((h: any) => h.text) });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  assert.equal((await zeile(502)).stand, 'BEREIT');
  const init = (await admin('GET', `${Z}/init`)).body;
  assert.deepEqual(init.offen.map((o: any) => [o.quelle, o.ref]), [['VEREIN', '502']]);
  const lauf = await admin('POST', `${Z}/laeufe`, { ausfuehrung: init.ausfuehrung, bezeichnung: null, auswahl: [{ quelle: 'VEREIN', ref: '502' }] });
  assert.equal(lauf.status, 200, JSON.stringify(lauf.body));
  const z = await zeile(502);
  assert.deepEqual([z.stand, z.lauf], ['IM_LAUF', lauf.body.id]);
  await entscheide(502, { weg: 'LASTSCHRIFT', betrag: 312.5, termin: ABBUCHUNG }, 400);
});

test('E-Rechnung zum selben Beleg steht nur einmal in den offenen Auszahlungen', async () => {
  dok(520, 2, 80, 'E-Rechnung');
  const [vg] = await sql`insert into tco.eing_vorgaenge (message_id) values ('test-520') returning id`;
  const [dk] = await sql`insert into tco.eing_dokumente (vorgang_id, datei, paperless_id) values (${vg.id}, 'rechnung.pdf', 520) returning id`;
  const [er] = await sql`insert into tco.erechnungen (dokument_id, datei, format, quelle, nummer, rechnungsdatum, lieferant, zahlbetrag, iban, daten, xml)
    values (${dk.id}, 'rechnung.pdf', 'CII', 'pdf', 'E-80', ${H}, 'Sportfachhandel Beispiel GmbH', 80, ${IBAN}, '{}', '<x/>') returning id`;
  const offen = async () => (await admin('GET', `${Z}/init`)).body.offen.map((o: any) => `${o.quelle}:${o.ref}`);
  assert.equal((await liste()).rechnungen.filter((r) => r.erechnung === Number(er.id)).length, 1, 'Beleg und E-Rechnung in einer Zeile');
  assert.deepEqual(await offen(), [`RECHNUNG:${er.id}`]);
  const p = await admin('POST', `${Z}/rechnungen/520/pruefen`, { daten: { empfaenger: 'Sportfachhandel Beispiel GmbH', iban: IBAN, bic: null, betrag: 80, zweck: 'Rechnung E-80', rechnungsnr: null }, bestaetigt: [] });
  assert.equal(p.body.ok, true, JSON.stringify(p.body));
  assert.deepEqual(await offen(), ['VEREIN:520']);
  // abgebucht statt überwiesen: aus den Auszahlungen verschwunden
  await entscheide(520, { weg: 'LASTSCHRIFT', betrag: 80, termin: ABBUCHUNG });
  assert.deepEqual(await offen(), []);
});

test('Paperless nicht erreichbar: die Liste zeigt den letzten Stand mit Hinweis', async () => {
  stoerung = true;
  const l = await liste();
  stoerung = false;
  assert.match(l.hinweis ?? '', /letzten Stand/);
  assert.ok(l.rechnungen.some((r) => r.id === 503));
});
