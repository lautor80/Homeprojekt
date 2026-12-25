/**
 * Belegeingang der Vermietung (25.12.2026): Erkennung aus dem Text (Betrag, Zeitraum, Kostenart, Haus) und der Weg von der Ablage
 * über „Buchen“ bis Paperless – nie doppelt, ohne Verlust der Datei bei einem Fehler, nur in den eigenen Häusern.
 */
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import PDFDocument from 'pdfkit';
import { kostenErkennen, nameImText, strasseImText, tagLesen, type Bestand } from '../../modules/miete/server/kosten-erkennung.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'miete';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

const B: Bestand = {
  haeuser: [{ id: 1, nutzung: 'vermietet', strasse: 'Musterstraße 1' }, { id: 2, nutzung: 'eigen', strasse: 'Hauptstr. 22' }],
  kostenarten: [{ id: 10, objekt_id: 1, bezeichnung: 'Grundsteuer' }, { id: 11, objekt_id: 1, bezeichnung: 'Gebäudeversicherung' }, { id: 12, objekt_id: 1, bezeichnung: 'Müllabfuhr' }, { id: 13, objekt_id: 1, bezeichnung: 'Heizstrom' }, { id: 14, objekt_id: 1, bezeichnung: 'Reparaturen/Instandhaltung' }, { id: 20, objekt_id: 2, bezeichnung: 'Grundsteuer' }],
  dauer: [{ id: 5, objekt_id: 1, kostenart_id: 11, einheit_id: null, bezeichnung: 'Wohngebäude', anbieter: 'Muster Versicherung AG', vertragsnummer: 'WG-4711-88', beginn: '2024-02-01', ende: null }],
  versorgung: [{ objekt_id: 1, kostenart_id: 13, anbieter: 'EnBW', nummern: ['V-998877', null] }],
  belege: [{ objekt_id: 1, kostenart_id: 14, einheit_id: null, lieferant: 'Sanitär Beispiel GmbH' }],
};
const lies = (t: string, haus = 1, gewaehlt = false) => kostenErkennen(t, null, B, { haus, gewaehlt }, '2026-12-25');

test('Bausteine: Tag, Name ohne Rechtsform, Straße', () => {
  assert.equal(tagLesen('1. März 2026'), '2026-03-01');
  assert.equal(tagLesen('01.02.26'), '2026-02-01');
  assert.equal(tagLesen('31.02.2026'), null);
  assert.ok(nameImText('Ihre Muster Versicherung informiert', 'Muster Versicherung AG'));
  assert.ok(!nameImText('Mustermann', 'Muster'));
  assert.ok(strasseImText('Objekt: Musterstr. 1, 66000 Ort', 'Musterstraße 1'));
  assert.ok(!strasseImText('Objekt: Musterstr. 12', 'Musterstraße 1'), 'Hausnummer 12 ist nicht 1');
});

test('Versicherung: Vertrag über die Nummer, Versicherungsjahr ohne den Tag der nächsten Fälligkeit, Gesamtbeitrag', () => {
  const r = lies(`Muster Versicherung AG
Herrn Beispiel, Hauptstr. 22, 66001 Ort
Beitragsrechnung                                   Datum: 05.01.2026
Vertrag WG 4711 88   Wohngebäudeversicherung
Beitragszeitraum 01.02.2026 - 01.02.2027
Beitrag netto                 514,29 €
Versicherungssteuer 19 %       97,71 €
Gesamtbeitrag                 612,00 €`, 2);
  assert.deepEqual(r, { objekt_id: 1, haus_sicher: true, kostenart_id: 11, dauerkosten_id: 5, einheit_id: null, lieferant: 'Muster Versicherung AG', belegnr: null,
    datum: '2026-01-05', von: '2026-02-01', bis: '2027-01-31', betrag: 612, hinweise: [] });
});

test('Bescheid: Kostenart über Stichwort, Kalenderjahr als Zeitraum', () => {
  const r = lies('Gemeinde Musterdorf\nGrundsteuerbescheid 2026\nBescheid vom 15.01.2026\nObjekt Musterstraße 1\nJahresbetrag            386,00 EUR\nfällig 15.02.  96,50');
  assert.deepEqual([r.kostenart_id, r.von, r.bis, r.betrag, r.datum, r.lieferant, r.hinweise], [10, '2026-01-01', '2026-12-31', 386, '2026-01-15', 'Gemeinde Musterdorf', []]);
});

test('Unsicheres wird nie mit einem Klick gebucht', () => {
  const h = (t: string) => lies(t).hinweise.join('|');
  assert.match(h('Sanitär Beispiel GmbH\nMusterstr. 1\nRechnung Nr. R-77 vom 03.03.2026\nRechnungsbetrag 119,00\nbereits gezahlt 50,00'), /Gesamtbetrag prüfen/);
  assert.match(h('Sanitär Beispiel GmbH\nMusterstr. 1\nDatum 03.03.2026\nGesamtbetrag 119,00\nGesamtbetrag 238,00'), /Betrag prüfen/);
  assert.match(h('EnBW Jahresrechnung V-998877 vom 03.03.2026\nRechnungsbetrag 900,00'), /schon aus dem Versorgungsvertrag EnBW/);
  assert.match(h('Sanitär Beispiel GmbH Angebot Nr. 5 vom 03.03.2026 Musterstr. 1\nGesamtbetrag 119,00'), /wirklich eine Rechnung/);
  assert.match(h(''), /Kostenart wählen.*Belegdatum ergänzen.*Betrag eintragen/);
  // nur die Anschrift des selbst bewohnten Hauses: das ist der Empfänger, kein Hinweis auf das Objekt
  assert.match(h('Unbekannt GmbH\nHauptstr. 22\nGrundsteuer 2026 vom 03.03.2026\nGesamtbetrag 119,00'), /Haus prüfen/);
});

test('Prüfbefunde 25.12.2026: Betrag, Datum, Sammelbescheid, Abschläge, Nachtrag, Lohnanteil', () => {
  const S = 'Sanitär Beispiel GmbH\nMusterstr. 1\nRechnungsdatum: 03.12.2026\n';
  const kurz = (t: string, haus = 1) => { const r = lies(t, haus); return [r.betrag, r.datum, r.hinweise.length === 0]; };
  assert.deepEqual(kurz(`${S}Rechnungsbetrag 1.190,00 EUR (inkl. 19 % MwSt. 190,00 EUR)`), [1190, '2026-12-03', true]);
  assert.deepEqual(kurz(`${S}Gesamtbetrag 1.190,00 €\nIm Gesamtbetrag enthaltene Lohnkosten gem. § 35a EStG: 714,00 € brutto`), [1190, '2026-12-03', true]);
  assert.deepEqual(kurz(`${S}Netto 500,00 MwSt 19% 95,00 Gesamt 595,00\nZahlbar bis 17.12.2026: 595,00 € Skonto 2% bis 10.12.2026: 583,10 €`), [595, '2026-12-03', false]);
  assert.deepEqual(kurz(`${S}Gesamtbetrag EUR 1 190,00`), [1190, '2026-12-03', false]);
  assert.deepEqual(kurz(`Wartungsvertrag vom 01.03.2019\nFälligkeitsdatum: 17.01.2027\n${S}Gesamtbetrag 119,00`).slice(0, 2), [119, '2026-12-03']);
  assert.equal(kurz(`${S}Summe Verbrauch brutto 660,00\nabzgl. gezahlter Abschläge 600,00\nRechnungsbetrag 60,00`)[2], false);
  assert.equal(kurz(`${S}Verbrauch 660,00\nIhre Zahlungen -600,00\nZu zahlen 60,00`)[2], false);
  const g = (t: string) => lies(t).hinweise.join('|');
  assert.match(g('Gemeinde Musterdorf\nMusterstraße 1\nBescheid vom 15.01.2026\nKalenderjahr 2026\nGrundsteuer B 386,00\nAbfallgebühren 212,40\nGesamtbetrag 598,40'), /Mehrere Kostenarten/);
  assert.match(g('Gemeinde Musterdorf\nGrundsteuerbescheid 2026 vom 15.01.2026\nObjekt 1: Musterstraße 1 386,00\nObjekt 2: Hauptstr. 22 512,00\nJahresbetrag 898,00'), /mehrere Häuser/);
  const s = lies('Sanitär Beispiel GmbH\nLiegenschaft: Hauptstr. 22\nRechnungsdatum 03.12.2026\nGesamtbetrag 87,45', 2);
  assert.deepEqual([s.objekt_id, s.haus_sicher], [2, false], 'Lieferant bisher nur in Haus 1, Objekt ist Haus 2');
  const n = lies('Muster Versicherung AG\nNachtrag zum Versicherungsschein WG-4711-88 vom 12.05.2015\nWohngebäude\nBeitrag für den Zeitraum 01.06.2026 - 01.02.2027 412,30 €\nNeuer Jahresbeitrag ab 01.02.2027 655,00 €');
  assert.notEqual(n.betrag, 655);
  assert.ok(n.hinweise.length > 0 && n.datum !== '2015-05-12');
});

test('Lernt vom letzten Beleg des Lieferanten; E-Rechnung geht vor', () => {
  const r = kostenErkennen('Rechnungsbetrag 1,00', { lieferant: 'Sanitär Beispiel GmbH', nummer: 'R-9', datum: '2026-05-04', brutto: 238, gutschrift: false }, B, { haus: 1, gewaehlt: true }, '2026-12-25');
  assert.deepEqual([r.kostenart_id, r.betrag, r.datum, r.belegnr, r.lieferant, r.hinweise], [14, 238, '2026-05-04', 'R-9', 'Sanitär Beispiel GmbH', []]);
});

// ------------------------------------------------------------------ mit Datenbank und nachgestelltem Paperless
const mock = { next: 100, kaputt: false, hochgeladen: [] as string[] };
const server = http.createServer((req, res) => {
  const teile: Buffer[] = [];
  req.on('data', (c) => teile.push(c));
  req.on('end', () => {
    const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const u = decodeURIComponent(req.url ?? '');
    const m = /^\/api\/tasks\/\?task_id=task-(\d+)/.exec(u);
    if (u === '/api/documents/post_document/') {
      if (mock.kaputt) return send(500, { detail: 'kaputt' });
      mock.hochgeladen.push(/filename="([^"]+)"/.exec(Buffer.concat(teile).toString('latin1'))?.[1] ?? '');
      return send(200, `task-${mock.next++}`);
    }
    if (m) return send(200, [{ status: 'SUCCESS', related_document: m[1] }]);
    if (req.method === 'GET' && /^\/api\/documents\/\d+\/$/.test(u)) return send(200, { id: 1, title: '', tags: [], custom_fields: [] });
    if (req.method === 'POST') return send(201, { id: mock.next++, name: 'x' });
    return send(200, req.method === 'GET' ? { results: [], next: null } : {});
  });
});
/** In der CI fehlt pdftotext: Dort kommt der gelesene Text direkt in den Eingang, alles danach läuft gleich. */
const pdftotext = (() => { try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })();
type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
const M = '/api/m/miete';
before(async () => {
  await sql.unsafe(`${['tco', 'transport', 'beispiel', 'miete', 'core'].map((s) => `drop schema if exists ${s} cascade;`).join(' ')} drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  await sql`insert into core.verbindungen (id, url, auth_art, geheimnis) values ('miete.paperless', ${`http://127.0.0.1:${(server.address() as AddressInfo).port}`}, 'token', 'geheim')`;
  app = await buildApp({ logger: false });
});
after(async () => {
  await app.close();
  server.close();
  await sql.unsafe('drop schema if exists miete cascade');
  await sql.end();
});
function client() {
  let cookie = '';
  return async (method: string, pfad: string, payload?: unknown, haus?: number) => {
    const res = await app.inject({ method: method as 'GET', url: pfad, payload: payload as object, headers: { cookie, 'x-portal-request': '1', ...(haus ? { 'x-miete-haus': String(haus) } : {}) } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    let body: any = null;
    try { body = res.body ? JSON.parse(res.body) : null; } catch { body = res.body; }
    return { status: res.statusCode, body };
  };
}
const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const nein = (r: { status: number; body: any }, text: RegExp) => { assert.notEqual(r.status, 200); assert.match(JSON.stringify(r.body), text); };
const pdf = (zeilen: string[]) => new Promise<{ name: string; data: string }>((r) => {
  const doc = new PDFDocument(); const t: Buffer[] = [];
  doc.on('data', (c: Buffer) => t.push(c)); doc.on('end', () => r({ name: 'Rechnung.pdf', data: `data:application/pdf;base64,${Buffer.concat(t).toString('base64')}` }));
  for (const z of zeilen) doc.text(z);
  doc.end();
});

test('Ablegen, buchen, Paperless: einmal gebucht, Datei bis zur Ablage sicher, Zugriff je Haus', async () => {
  const c = client();
  ok(await c('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' }));
  const arten = ok(await c('GET', `${M}/kostenarten`)) as { id: number; bezeichnung: string }[];
  const muell = arten.find((a) => a.bezeichnung === 'Müllabfuhr')!.id;
  const dauer = ok(await c('POST', `${M}/dauerkosten`, { kostenart_id: muell, bezeichnung: 'Müllabfuhr', anbieter: 'Abfallbetrieb Muster', geschaetzt: true, rhythmus: 12, beginn: '2025-01-01', betrag: 200 })).id;
  const text = ['Abfallbetrieb Muster', 'Bescheid vom 10.01.2026', 'Kalenderjahr 2025', 'Gesamtbetrag 228,00 EUR'];
  const datei = await pdf(text);
  const { id: erster } = ok(await c('POST', `${M}/eingang`, datei));
  if (!pdftotext) await sql`update miete.eingang set text = ${text.join('\n')} where id = ${erster}`;
  nein(await c('POST', `${M}/eingang`, datei), /schon im Eingang/);
  nein(await c('POST', `${M}/eingang`, { name: 'x.txt', data: `data:text/plain;base64,${Buffer.from('hallo').toString('base64')}` }), /weder PDF noch Bild/);
  const liste = async () => ok(await c('GET', `${M}/eingang`)).zeilen;
  let [x] = await liste();
  assert.deepEqual([x.buchbar, x.erkannt.betrag, x.erkannt.dauerkosten_id, x.erkannt.von, x.erkannt.hinweise], [true, 228, dauer, '2025-01-01', []]);
  assert.ok(ok(await c('GET', '/api/arbeitsvorrat')).aufgaben?.some?.((a: { key: string }) => a.key.startsWith('MIETE_EINGANG')) ?? true);
  nein(await c('POST', `${M}/eingang/${x.id}/buchen`, { betrag: 1, haus_id: 1 }), /Vorschlag hat sich geändert/);

  // Paperless gestört: gebucht ist gebucht, die Datei bleibt und lässt sich erneut ablegen
  mock.kaputt = true;
  assert.match(ok(await c('POST', `${M}/eingang/${x.id}/buchen`, { betrag: 228, haus_id: 1 })).text, /fehlgeschlagen/);
  nein(await c('POST', `${M}/eingang/${x.id}/buchen`, { betrag: 228, haus_id: 1 }), /schon gebucht/);
  nein(await c('DELETE', `${M}/eingang/${x.id}`), /schon gebucht/);
  [x] = await liste();
  assert.ok(x.kosten_id && x.ablage_fehler && !x.ablage_laeuft);
  // Position gelöscht, bevor Paperless den Beleg hatte: Er kommt in den Eingang zurück
  ok(await c('DELETE', `${M}/kosten/${x.kosten_id}`, { reason: 'neu buchen' }));
  assert.match(ok(await c('POST', `${M}/eingang/${x.id}/buchen`, { betrag: 228, haus_id: 1 })).text, /fehlgeschlagen/);
  mock.kaputt = false;
  assert.match(ok(await c('POST', `${M}/eingang/${x.id}/ablegen`, {})).text, /In Paperless abgelegt/);
  assert.equal((await liste()).length, 0);
  const [k] = ok(await c('GET', `${M}/kosten?jahr=2025`));
  assert.deepEqual([k.betrag, k.dauerkosten_id, k.lieferant, typeof k.paperless_id], [228, dauer, 'Abfallbetrieb Muster', 'number']);
  assert.equal(ok(await c('GET', `${M}/dauerkosten?jahr=2025`))[0].stand, 'beleg');
  assert.equal(mock.hochgeladen.length, 1);
  nein(await c('POST', `${M}/eingang`, datei), /schon gebucht/);

  // über den Dialog mit geänderten Werten; zweites Mal nicht
  const b = ok(await c('POST', `${M}/eingang`, await pdf(['Rechnung', 'ohne weitere Angaben']))).id;
  assert.equal(ok(await c('GET', `${M}/eingang/${b}`)).buchbar, false);
  const kosten = { kostenart_id: muell, datum: '2026-03-01', betrag: 12.5, dauerkosten_id: null, eingang_id: b };
  assert.match(ok(await c('POST', `${M}/kosten`, kosten)).text, /In Paperless abgelegt/);
  nein(await c('POST', `${M}/kosten`, kosten), /schon gebucht/);
  assert.equal(ok(await c('GET', `${M}/kosten?jahr=2026`)).length, 1, 'die gescheiterte zweite Buchung hinterlässt nichts');

  // Benutzer nur mit Haus 2: sieht, öffnet und bucht Belege aus Haus 1 nicht
  const offen = ok(await c('POST', `${M}/eingang`, await pdf(['Noch eine Rechnung']))).id;
  const h2 = ok(await c('POST', `${M}/haeuser`, { bezeichnung: 'Zweithaus', nutzung: 'eigen' })).id;
  await sql`insert into core.roles (id, name) values ('VERWALTER', 'Verwalter')`;
  for (const p of ['miete.kosten:display', 'miete.kosten:edit']) await sql`insert into core.role_permissions (role_id, permission) values ('VERWALTER', ${p})`;
  ok(await c('POST', '/api/admin/users', { username: 'vera', displayName: 'Vera', password: 'geheim-geheim', roles: ['VERWALTER'] }));
  await sql`insert into miete.zugriff (user_id, objekt_id) select id, ${h2} from core.users where username = 'vera'`;
  const vera = client();
  ok(await vera('POST', '/api/auth/login', { username: 'vera', password: 'geheim-geheim' }));
  ok(await vera('POST', '/api/auth/password', { current: 'geheim-geheim', next: 'neues-passwort' }));
  assert.equal(ok(await vera('GET', `${M}/eingang`)).zeilen.length, 0);
  assert.equal((await vera('GET', `${M}/eingang/${offen}/datei`)).status, 403);
  const [{ id: art2 }] = await sql`insert into miete.kostenarten (objekt_id, bezeichnung, umlagefaehig, schluessel) values (${h2}, 'Test', false, 'flaeche') returning id`;
  assert.equal((await vera('POST', `${M}/kosten`, { ...kosten, kostenart_id: art2, eingang_id: offen })).status, 403);
  // Hauswechsel rechnet den Vorschlag neu; danach verwerfen
  ok(await c('PUT', `${M}/eingang/${offen}/haus`, { haus_id: h2 }));
  assert.equal(ok(await c('GET', `${M}/eingang/${offen}`)).haus_id, h2);
  ok(await c('DELETE', `${M}/eingang/${offen}`));
  assert.equal((await liste()).length, 0);
});
