/**
 * Euroflex: Rechnung des Unternehmers je Fahrt abhaken – Regeln, Auftragsliste, Speichern, Zusammenführen, Posteingang.
 * Doku: docs/transport/mehrere-fahrten-in-einem-auftrag.md
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'transport';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { fahrtenDerRechnung, hakenVerschieben, kennungenIm } = await import('../../modules/transport/server/fahrtrechnung.js');
const { bereitZurRechnung } = await import('../../modules/transport/server/fakturabereit.js');
const { istFahrtId, mitFahrten, passtZumFahrtFilter, rechnungenStand, zeilenId } = await import('../../modules/transport/web/fahrten.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: String(res.headers['content-type'] ?? '').includes('json') ? JSON.parse(res.body) : res.body };
}
const T = '/api/m/transport';
let kunde = 0, adler = 0, berger = 0, kranz = 0;

async function kontakt(kundenname: string, email: string) {
  const r = await call('POST', `${T}/adressen`, { kundenname, email, ort: 'Musterstadt', force: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return Number(r.body.adrnr);
}
/** Auftrag mit je einer Fahrt pro Unternehmer */
async function auftrag(unternehmer: (number | null)[], weitere: object = {}) {
  const [erster, ...rest] = unternehmer;
  const r = await call('POST', `${T}/auftraege`, {
    typ: 'F', anlagedatum: '2099-01-05', kunde, unternehmer: erster, steuerrelevant: true, dok_fehlen: false, frachtpreis_ek: 1000, frachtpreis_vk: 400,
    stops: [{ firma: 'Lager', plzort: '66111 Saarbrücken', plzort_e: '95444 Bayreuth', datum: '2099-01-11' }],
    fahrten: rest.map((u) => ({ unternehmer: u, kennzeichen: null, fahrzeugtyp: null, frachtpreis_vk: 400, ladedatum: null, posAlt: null })), ...weitere,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.auftragsnr as string;
}
const haken = async (nr: string) => (await call('GET', `${T}/auftraege/${nr}`)).body.fahrtRechnungen as { pos: number; am: string; ausPosteingang: boolean }[];
const zeile = async (nr: string) => (await call('GET', `${T}/auftraege?jahr=2099`)).body.find((x: { auftragsnr: string }) => x.auftragsnr === nr);
let n = 0;
async function mail(nr: string, d: { von: string; ocr?: string; datei?: string; rolle?: string; betreff?: string }) {
  const [v] = await sql`insert into transport.eing_vorgaenge (message_id, auftragsnr, status, punkte, von, betreff) values (${`f${++n}`}, ${nr}, 'pruefen', 90, ${d.von}, ${d.betreff ?? 'Rechnung'}) returning id`;
  await sql`insert into transport.eing_dokumente (vorgang_id, art, datei, mime, status, rolle, ocr_text, inhalt, sha256)
            values (${v.id}, 'anhang', ${d.datei ?? 'Rechnung.pdf'}, 'application/pdf', 'neu', ${d.rolle ?? 'rechnung'}, ${d.ocr ?? ''}, 'JVBERi0=', ${`sha${n}`})`;
  return Number(v.id);
}
async function ablegen(id: number, nr: string) {
  const r = await call('POST', `${T}/eingang/vorgaenge/${id}/ablegen`, { auftragsnr: nr });
  assert.equal(r.status, 200, JSON.stringify(r.body));
}

before(async () => {
  await sql.unsafe(`drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'Euroflex', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  kunde = await kontakt('Holzbau Lindner', 'einkauf@lindner.example');
  adler = await kontakt('Spedition Adler', 'info@adler.example; rechnung@adler.example');
  berger = await kontakt('Fuhrpark Berger', 'buero@berger.example');
  kranz = await kontakt('Transporte Kranz', 'post@kranz.example');
});
after(async () => { await app.close(); await sql.end(); });

test('Zuordnung: Kennung vor Unternehmer, nie bei Zweifel', () => {
  const f = [
    { pos: 1, adrnr: 1, name: 'Spedition Adler', email: 'info@adler.example' },
    { pos: 2, adrnr: 2, name: 'Fuhrpark Berger', email: 'buero@berger.example' },
    { pos: 3, adrnr: 1, name: 'Spedition Adler', email: 'info@adler.example' },
  ];
  const q = (x: object) => fahrtenDerRechnung({ auftragsnr: '2099_0001', fahrten: f, datei: 'Rechnung.pdf', text: '', betreff: '', von: '', ...x });
  assert.deepEqual(q({ text: 'Ihr Auftrag 2099_0001-3 vom 05.01.', von: 'buero@berger.example' }), [3]);
  assert.deepEqual(q({ text: 'Aufträge 2099_0001-1 und 2099_0001-3' }), [1, 3], 'eine Rechnung über mehrere Fahrten');
  assert.deepEqual(q({ datei: 'RE 2099_0001-2.pdf' }), [2]);
  assert.deepEqual(q({ betreff: 'Rechnung zu 2099_0001-1' }), [1]);
  assert.deepEqual(q({ text: '2099_0001-9' }), [], 'Fahrt gibt es nicht');
  assert.deepEqual(q({ von: 'buero@berger.example' }), [2]);
  assert.deepEqual(q({ von: 'info@adler.example' }), [], 'Unternehmer hat zwei Fahrten');
  assert.deepEqual(q({ von: 'fremd@x.example', text: 'Fuhrpark Berger\nRechnung 17' }), [2], 'Name in der Rechnung');
  assert.deepEqual(q({ von: 'fremd@x.example', text: 'Rechnung 17' }), []);
  assert.deepEqual(fahrtenDerRechnung({ auftragsnr: '2099_0001', fahrten: f.slice(0, 1), datei: '', text: '', betreff: '', von: '' }), [1]);
  assert.deepEqual(kennungenIm('2099_0001-12 2099_00011-2 12099_0001-3', '2099_0001'), [12]);
});

test('Haken wandern mit ihrer Fahrt', () => {
  const alt = [{ pos: 1 }, { pos: 3 }, { pos: 4 }];
  assert.deepEqual(hakenVerschieben(alt, [3, 4]), [{ pos: 1 }, { pos: 2 }, { pos: 3 }], 'Fahrt 2 entfernt');
  assert.deepEqual(hakenVerschieben(alt, [2, null, 4]), [{ pos: 1 }, { pos: 4 }], 'Fahrt 3 ersetzt');
});

test('Bereit bei mehreren Fahrten: erst, wenn alle Rechnungen da sind', () => {
  const a = { faktura: null, inKorrektur: false, abgeschlossen: false, dokFehlen: false };
  const p = { rechnungen: 1, belege: 0 };
  assert.equal(bereitZurRechnung({ ...a, alleRechnungenDa: false }, p, false), null);
  assert.deepEqual(bereitZurRechnung({ ...a, alleRechnungenDa: true }, p, false), p);
  assert.deepEqual(bereitZurRechnung({ ...a, alleRechnungenDa: true }, undefined, false), { rechnungen: 0, belege: 0 }, 'von Hand abgehakt');
  assert.equal(bereitZurRechnung({ ...a, alleRechnungenDa: true }, p, true), null, 'E-Mail noch zu prüfen');
});

test('Liste (Oberfläche): aufgeklappte Fahrten, Stand und Filter', () => {
  const f = (pos: number, rechnungDa: boolean) => ({ pos, unternehmer: 'X', kennzeichen: null, ladedatum: null, vk: 1, rechnungDa });
  const l = [{ auftragsnr: 'A', fahrtenListe: [f(1, true), f(2, false)] }, { auftragsnr: 'B' }];
  assert.deepEqual(mitFahrten(l, new Set()).map(zeilenId), ['A', 'B']);
  assert.deepEqual(mitFahrten(l, new Set(['A', 'B'])).map(zeilenId), ['A', 'A#1', 'A#2', 'B']);
  assert.equal(istFahrtId('A#1') && !istFahrtId('A'), true);
  assert.deepEqual(rechnungenStand(l[0].fahrtenListe!), { da: 1, alle: 2, komplett: false });
  assert.deepEqual(l.map((x) => passtZumFahrtFilter(x.fahrtenListe, 'FEHLT')), [true, false]);
  assert.deepEqual(l.map((x) => passtZumFahrtFilter(x.fahrtenListe, 'DA')), [false, false]);
});

test('Abhaken von Hand: Liste, Speichern, auch nach der Rechnung', async () => {
  const nr = await auftrag([adler, berger, null, kranz]);
  let z = await zeile(nr);
  assert.equal(z.fahrten, 4, 'Fahrt ohne Unternehmer bleibt');
  assert.deepEqual(z.fahrtenListe.map((f: { unternehmer: string; ladedatum: string }) => [f.unternehmer, f.ladedatum]),
    [['Spedition Adler', '2099-01-11'], ['Fuhrpark Berger', '2099-01-11'], ['', '2099-01-11'], ['Transporte Kranz', '2099-01-11']]);
  const setzen = (pos: number, da: boolean) => call('PUT', `${T}/auftraege/${nr}/fahrten/${pos}/rechnung`, { da });
  for (const p of [1, 4]) assert.equal((await setzen(p, true)).status, 200);
  assert.equal((await setzen(5, true)).status, 404);
  assert.equal((await call('PUT', `${T}/auftraege/2099_9999/fahrten/1/rechnung`, { da: true })).status, 404);

  // Fahrt 3 entfernen: der Haken von Fahrt 4 rückt auf 3
  const a = (await call('GET', `${T}/auftraege/${nr}`)).body;
  const r = await call('PUT', `${T}/auftraege/${nr}`, { ...a, fahrten: a.fahrten.filter((f: { pos: number }) => f.pos !== 3).map((f: { pos: number }) => ({ ...f, posAlt: f.pos })) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await haken(nr)).map((h) => [h.pos, h.ausPosteingang]), [[1, false], [3, false]]);
  assert.equal((await zeile(nr)).bereit, null);

  await setzen(2, true);
  z = await zeile(nr);
  assert.deepEqual(z.bereit, { rechnungen: 0, belege: 0 }, 'alle da: bereit');

  await sql`update transport.auftraege set faktura = '2099_R7', fakturadatum = '2099-01-20' where auftragsnr = ${nr}`;
  assert.equal((await setzen(2, false)).status, 200, 'auch nach der Rechnung');
  assert.deepEqual((await haken(nr)).map((h) => h.pos), [1, 3]);
});

test('Auftrag mit einer Fahrt: Liste und Bereit unverändert', async () => {
  const z = await zeile(await auftrag([adler]));
  assert.equal(z.fahrten, 1);
  assert.equal(z.fahrtenListe, undefined);
});

test('Posteingang: Ablage hakt die passende Fahrt ab, Umhängen nimmt den Haken mit', async () => {
  const nr = await auftrag([adler, berger, adler]);
  await ablegen(await mail(nr, { von: 'Adler <rechnung@adler.example>' }), nr);
  assert.deepEqual(await haken(nr), [], 'zwei Fahrten: nicht eindeutig');
  await ablegen(await mail(nr, { von: 'buero@berger.example', rolle: 'ablieferbeleg' }), nr);
  assert.deepEqual(await haken(nr), [], 'Ablieferbeleg ist keine Rechnung');
  const b = await mail(nr, { von: 'Büro <buero@berger.example>' });
  await ablegen(b, nr);
  await ablegen(await mail(nr, { von: 'rechnung@adler.example', ocr: `Rechnung zu ${nr}-3` }), nr);
  assert.deepEqual((await haken(nr)).map((h) => [h.pos, h.ausPosteingang]), [[2, true], [3, true]]);

  const ziel = await auftrag([kranz, null, berger]);
  const r = await call('POST', `${T}/eingang/vorgaenge/${b}/auftrag`, { auftragsnr: ziel });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await haken(nr)).map((h) => h.pos), [3]);
  assert.deepEqual((await haken(ziel)).map((h) => h.pos), [3]);
});

test('Zusammenführen: Haken und schon abgelegte Eingangsrechnungen kommen mit', async () => {
  const [a, b, c] = [await auftrag([adler]), await auftrag([berger, kranz]), await auftrag([kranz])];
  await call('PUT', `${T}/auftraege/${b}/fahrten/2/rechnung`, { da: true });
  // c: Rechnung lag schon vor den Haken in Paperless
  const [v] = await sql`insert into transport.eing_vorgaenge (message_id, auftragsnr, status) values ('alt', ${c}, 'abgelegt') returning id`;
  await sql`insert into transport.eing_dokumente (vorgang_id, art, datei, mime, status, ziel, paperless_id, rolle) values (${v.id}, 'anhang', 'R.pdf', 'application/pdf', 'abgelegt', 'paperless', 77, 'rechnung')`;
  await sql`insert into transport.auftrag_dokumente (auftragsnr, doc_id, titel, datei) values (${c}, 77, 'x', 'R.pdf')`;
  const r = await call('POST', `${T}/auftraege/zusammenfuehren`, { auftraege: [c, a, b] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.fahrten, 4);
  // a = Fahrt 1, b = Fahrten 2 und 3, c = Fahrt 4
  assert.deepEqual((await haken(a)).map((h) => h.pos), [3, 4]);
});
