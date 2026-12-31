/**
 * Euroflex: Erinnerung an die Frachtführer am Lade- und Entladetag – Regeln, E-Mail, Job, Rückmeldung, Einstellungen.
 * Doku: docs/transport/erinnerung-an-frachtfuehrer.md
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
const { jobAusfuehren } = await import('../src/jobs.js');
const { heute } = await import('../../modules/transport/server/format.js');
const { erinnerungenPlanen, fahrtTermine, sicht } = await import('../../modules/transport/server/erinnerung-logik.js');
const A = await import('../../modules/transport/server/erinnerung-antwort-logik.js');
const { passtZurRueckmeldung, rueckmeldungHinweis, rueckmeldungenStand } = await import('../../modules/transport/web/rueckmeldung.js');
type Fahrt = Parameters<typeof sicht>[0];

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: String(res.headers['content-type'] ?? '').includes('json') ? JSON.parse(res.body) : res.body };
}
const T = '/api/m/transport';
const TAG = heute();
const plus = (n: number) => new Date(Date.parse(`${TAG}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const JOB = 'transport.erinnerung';

// nachgestellter n8n-Workflow „Euroflex Mailversand“
type Aufruf = { modus: string; absender: string; mails: { nr: number; rolle: string; an: string[]; cc: string[]; betreff: string; text: string }[] };
const mock = { aufrufe: [] as Aufruf[], kaputt: false };
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const b = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Aufruf;
    if (b.modus !== 'pruefen') mock.aufrufe.push(b);
    const s = b.modus === 'senden' ? 'gesendet' : 'entwurf';
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(b.modus === 'pruefen' ? { status: 'ok', postfach: b.absender }
      : { status: mock.kaputt ? 'fehler' : s, postfach: b.absender, mails: b.mails.map((m) => ({ nr: m.nr, rolle: m.rolle, an: m.an.join(', '), status: mock.kaputt ? 'fehler' : s, fehler: mock.kaputt ? 'Postfach gesperrt' : undefined, message_id: `<${m.nr}@x>` })) }));
  });
});

let kunde = 0, adler = 0, berger = 0, ohneMail = 0;
async function kontakt(kundenname: string, email: string, weitere: object = {}) {
  const r = await call('POST', `${T}/adressen`, { kundenname, email, ort: 'Musterstadt', land: 'DE', force: true, ...weitere });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return Number(r.body.adrnr);
}
const fahrt = (unternehmer: number, w: object = {}) => ({ unternehmer, kennzeichen: null, fahrzeugtyp: null, frachtpreis_vk: 0, ladedatum: null, entladedatum: null, posAlt: null, ...w });
const werte = (unternehmer: number, datum: string, datum_e: string, fahrten: object[] = [], weitere: object = {}) => ({
  typ: 'F', anlagedatum: TAG, kunde, unternehmer, kennzeichen: 'XX-A 1', steuerrelevant: true, dok_fehlen: false, frachtpreis_ek: 0, frachtpreis_vk: 0,
  stops: [{ firma: 'Lager', plzort: '66111 Saarbrücken', plzort_e: '95444 Bayreuth', datum, zeit: '07:00', datum_e, zeit_e: '15:00' }], fahrten, ...weitere,
});
async function auftrag(...a: Parameters<typeof werte>) {
  const r = await call('POST', `${T}/auftraege`, werte(...a));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.auftragsnr as string;
}
const detail = async (nr: string) => (await call('GET', `${T}/auftraege/${nr}`)).body;
const melden = (nr: string, pos: number, art: string, status: string, notiz = '') => call('PUT', `${T}/auftraege/${nr}/fahrten/${pos}/rueckmeldung/${art}`, { status, notiz });
const einstellen = async (erinnerung: object, weitere: object = {}) => {
  const { erinnerungPlan: _p, portalAdresse: _a, ...e } = (await call('GET', `${T}/workflow-einstellungen`)).body;
  const r = await call('PUT', `${T}/workflow-einstellungen`, { ...e, erinnerung: { laden: true, entladen: true, modus: 'entwurf', absender: 'dispo@example.org', ...erinnerung }, ...weitere });
  assert.equal(r.status, 200, JSON.stringify(r.body));
};
const lauf = async (manuell = false) => {
  mock.aufrufe = [];
  const { laufId, status } = await jobAusfuehren(JOB, { manuell, von: { id: null, name: 'system' } });
  const [l] = await sql`select * from core.job_laeufe where id = ${laufId}`.catch(() => []);
  return { status, text: String(l?.ergebnis ?? l?.meldung ?? l?.text ?? ''), mails: mock.aufrufe.flatMap((a) => a.mails.map((m) => ({ ...m, modus: a.modus, absender: a.absender }))) };
};

before(async () => {
  await sql.unsafe(`drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'Euroflex', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const r = await call('PUT', '/api/verbindungen/transport.mail', { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/w`, auth_art: 'header', header_name: 'X-Euroflex-Key', geheimnis: 'k', einstellungen: { kopie_an: 'ablage@example.org', postfaecher: '', max_mb: 10 } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  kunde = await kontakt('Holzbau Lindner', 'einkauf@lindner.example');
  adler = await kontakt('Spedition Adler', 'info@adler.example');
  berger = await kontakt('Berger Transport', 'office@berger.example', { land: 'PL' });
  ohneMail = await kontakt('Transporte Kranz', '');
});
after(async () => { await app.close(); await new Promise((ok) => server.close(ok)); await sql.end(); });

// ---------------------------------------------------------------- Regeln
const stop = (datum: string | null, datum_e: string | null, plzort_e: string | null = null) => ({ plzort: 'A', datum, zeit: null, plzort_e, datum_e, zeit_e: null });
const F = (w: Partial<Fahrt> = {}): Fahrt => ({
  auftragsnr: '2099_0001', pos: 1, kennung: '2099_0001', kennzeichen: null, offen: true, nichtErinnern: false,
  empfaenger: { adrnr: 1, kundenname: 'Adler', email: 'info@adler.example', land: 'DE', anrede: null, vorname: null, name: null },
  laden: { datum: '2099-01-05', zeit: '07:00', ort: '66111 Saarbrücken' }, entladen: { datum: '2099-01-06', zeit: null, ort: '95444 Bayreuth' }, zeilen: [], ...w });
const Z = (w: object = {}) => ({ pos: 1, art: 'L' as const, datum: '2099-01-05', status: 'offen' as const, notiz: null, gemeldetAm: null, gemeldetVon: null, erinnertAm: null, erinnertModus: null, fehler: null, quelle: null, antwort: null, ...w });

test('Termine: letzte Entladestelle, abweichende Daten der Fahrt, unbekannter Entladetag', () => {
  const t = (stops: ReturnType<typeof stop>[], ladedatum: string | null = null, entladedatum: string | null = null) => {
    const r = fahrtTermine(stops, { ladedatum, entladedatum }); return [r.laden.datum, r.entladen.datum];
  };
  assert.deepEqual(t([stop('2099-01-05', '2099-01-06')]), ['2099-01-05', '2099-01-06']);
  assert.deepEqual(t([stop('2099-01-05', '2099-01-06'), stop(null, '2099-01-07', 'B')]), ['2099-01-05', '2099-01-07']);
  assert.deepEqual(t([stop('2099-01-05', '2099-01-06')], '2099-01-08', '2099-01-09'), ['2099-01-08', '2099-01-09']);
  assert.deepEqual(t([stop('2099-01-05', '2099-01-06')], '2099-01-08'), ['2099-01-08', null], 'lädt nach dem Entladetag des Auftrags');
});

test('Plan: eine E-Mail je Adresse, ok/erinnert/Problem außen vor, „Nochmal“ nur ohne ok', () => {
  const o = { laden: true, entladen: true };
  const vor = [{ art: 'U', sprache: 'D', text: '{ANREDE}\n{TERMINE}\nGruß' }] as Parameters<typeof erinnerungenPlanen>[3];
  const plan = (l: Fahrt[], x: object = {}, tag = '2099-01-05') => erinnerungenPlanen(l, tag, { ...o, ...x }, vor);
  const p = plan([F({ kennzeichen: 'Bitte angeben' }), F({ auftragsnr: '2099_0002', kennung: '2099_0002', kennzeichen: 'TR-A 12' })]);
  assert.equal(p.mails.length, 1);
  assert.match(p.mails[0].text, /2099_0001: Laden in 66111 Saarbrücken, geplant 07:00\n2099_0002 \(TR-A 12\): Laden/);
  assert.match(p.mails[0].betreff, /05\.01\. \(2099_0001, 2099_0002\)/);
  assert.equal(plan([F()], {}, '2099-01-06').mails[0].termine[0].art, 'E');
  assert.equal(plan([F()], { laden: false }).mails.length, 0);
  for (const z of [{ status: 'ok' }, { status: 'problem' }, { erinnertAm: 'x' }]) assert.equal(plan([F({ zeilen: [Z(z)] })]).mails.length, 0, JSON.stringify(z));
  assert.equal(plan([F({ zeilen: [Z({ status: 'problem' })] })], { nochmal: true }).mails.length, 1);
  assert.equal(plan([F({ zeilen: [Z({ status: 'ok' })] })], { nochmal: true }).mails.length, 0);
  assert.equal(plan([F({ zeilen: [Z({ status: 'ok', datum: '2099-01-02' })] })]).mails.length, 1, 'verschobener Termin');
  assert.equal(plan([F({ offen: false }), F({ nichtErinnern: true })]).mails.length, 0);
  assert.equal(plan([F({ empfaenger: null })]).ohneAdresse.length, 1);
});

test('Anzeige: Filter, Stand, kleine Zeile', () => {
  const s = sicht(F(), '2099-01-05');
  assert.deepEqual([s.laden.faellig, s.laden.status, s.entladen.status], [true, 'offen', null]);
  assert.equal(sicht(F({ nichtErinnern: true }), '2099-01-05').laden.status, null);
  const ok = sicht(F({ zeilen: [Z({ status: 'ok' })] }), '2099-01-05');
  const problem = sicht(F({ zeilen: [Z({ status: 'problem', notiz: 'LKW steht' })] }), '2099-01-07');
  assert.deepEqual([passtZurRueckmeldung([s], 'HEUTE'), passtZurRueckmeldung([s], 'FEHLT'), passtZurRueckmeldung([ok], 'FEHLT'), passtZurRueckmeldung([problem], 'HEUTE'), passtZurRueckmeldung([problem], 'PROBLEM'), passtZurRueckmeldung(undefined, 'ALL')],
    [true, true, false, false, true, true]);
  assert.deepEqual(rueckmeldungenStand([s, ok], 'L'), { da: 1, alle: 2, problem: false });
  assert.equal(rueckmeldungenStand([s, ok], 'E'), null);
  assert.deepEqual(rueckmeldungHinweis(problem.laden, true), { text: 'LKW steht', warnung: true });
  assert.equal(rueckmeldungHinweis(s.laden, false).text, 'keine E-Mail-Adresse');
});

test('Antwort lesen: nur Eindeutiges zählt', () => {
  const d = (t: string, art: 'L' | 'E' = 'L') => { const r = A.deuten(t, art); return r && ('text' in r ? 'unklar' : r.notiz ?? r.status); };
  assert.deepEqual(['OK', 'ok.', 'Geladen!', 'ist geladen', 'done', '14:30', 'ca. 14.30 Uhr', '9 Uhr', '9h'].map((t) => d(t)),
    ['ok', 'ok', 'ok', 'ok', 'ok', 'kommt später, ca. 14:30 Uhr', 'kommt später, ca. 14:30 Uhr', 'kommt später, ca. 09:00 Uhr', 'kommt später, ca. 09:00 Uhr']);
  assert.deepEqual(['geladen 14:30', 'nicht ok', 'noch nicht geladen', '14', '02.01.', '25:00', 'ok, aber ein Karton fehlt', 'entladen'].map((t) => d(t)), Array(8).fill('unklar'));
  assert.equal(d('entladen', 'E'), 'ok');
  assert.equal(d('  '), null);
});

test('Antwortformular: hinter dem Pfeil, darunter, zitiert; freier Text; Absender', () => {
  const T2 = [{ kennung: '2099_0001-1', art: 'L' as const }, { kennung: '2099_0001-1', art: 'E' as const }, { kennung: '2099_0002', art: 'E' as const }];
  const block = A.antwortBlock(T2, 'D', { link: 'https://p.example/rueckmeldung?t=x', code: 'EF-ABCDEFGH23' });
  assert.match(block, /2099_0001-1 Laden >>> \n2099_0001-1 Entladen >>> \n2099_0002 Entladen >>> \n\nReferenz: EF-ABCDEFGH23/);
  assert.equal(A.codeImText('AW: x', block), 'EF-ABCDEFGH23');
  assert.equal(A.antwortBlock(T2, 'D', { link: null, code: null }), 'Eine kurze Antwort auf diese E-Mail genügt.');
  const lesen = (t: string, l = T2) => Object.fromEntries([...A.antwortLesen(t, l, block)].map(([i, d]) => [i, 'text' in d ? `? ${d.text}` : d.notiz ?? d.status]));
  assert.deepEqual(lesen(block), {}, 'leeres Formular');
  const voll = block.replace('-1 Laden >>> ', '-1 Laden >>> OK').replace('-1 Entladen >>> ', '-1 Entladen >>>\n16:15').replace('2099_0002 Entladen >>> ', '2099_0002 Entladen >>> Reifenpanne,\nkommt morgen');
  const soll = { 0: 'ok', 1: 'kommt später, ca. 16:15 Uhr', 2: '? Reifenpanne, kommt morgen' };
  assert.deepEqual(lesen(`Guten Tag,\n\n${voll}\n\nMit freundlichen Grüßen\nPeter`), soll);
  assert.deepEqual(lesen(voll.split('\n').map((z) => `> ${z}`).join('\n')), soll, 'zitiert ausgefüllt');
  assert.deepEqual(lesen(`Tor war zu\n${voll}`)[0], '? OK – Tor war zu', 'Text über dem Formular geht nicht verloren');
  assert.deepEqual(lesen(`ok\n\nVon: Dispo\n${block}`), { 0: '? ok', 1: '? ok', 2: '? ok' }, 'mehrere Termine: nicht eindeutig');
  assert.deepEqual(lesen('Hallo zusammen,\nok\n\nAm 5.1.2099 schrieb Dispo <d@example.org>:\n> alt', [T2[0]]), { 0: 'ok' });
  assert.deepEqual([A.absenderPasst('Fahrer@adler.example', ['info@adler.example']), A.absenderPasst('x@boese.example', ['info@adler.example']), A.absenderPasst('b@gmail.com', ['a@gmail.com']), A.absenderPasst('a@gmail.com', ['A@gmail.com'])], [true, false, false, true]);
});

// ---------------------------------------------------------------- Job, Speichern, Einstellungen
let a = '', b = '', c = '';
test('Ohne Absender-Postfach ruht der Job', async () => {
  a = await auftrag(adler, TAG, plus(1), [fahrt(berger), fahrt(adler, { ladedatum: plus(2) })]);
  b = await auftrag(adler, plus(-1), TAG);
  c = await auftrag(ohneMail, TAG, TAG);
  await auftrag(adler, plus(-3), plus(-2));
  await auftrag(adler, TAG, TAG, [], { nicht_erinnern: true });
  assert.equal((await lauf()).mails.length, 0);
  assert.equal((await call('POST', `${T}/erinnerungen`, { auftraege: [a] })).status, 400);
  // Laden a-1, a-2, c; Entladen b, c
  assert.deepEqual((await call('GET', `${T}/erinnerungen/heute`)).body, { fehlt: 5, problem: 0, antworten: 0 });
});

test('Job: Entwürfe je Frachtführer, ohne feste zweite Adresse, kein zweites Mal', async () => {
  const f = await call('PUT', '/api/funktionen', { id: 'transport.versand.automatisch', aktiv: false });
  assert.equal(f.status, 200, JSON.stringify(f.body));
  await einstellen({ modus: 'senden' }); // Funktion „Automatisch senden“ ist aus → trotzdem Entwurf
  const l = await lauf();
  assert.deepEqual(l.mails.map((m) => [m.modus, m.absender, m.an, m.cc]), [['entwurf', 'dispo@example.org', ['info@adler.example'], []], ['entwurf', 'dispo@example.org', ['office@berger.example'], []]]);
  assert.match(l.mails[0].text, new RegExp(`${a}-1 \\(XX-A 1\\): Laden in 66111 Saarbrücken, geplant 07:00\\n${b} \\(XX-A 1\\): Entladen in 95444 Bayreuth, geplant 15:00`));
  assert.match(l.mails[1].text, /loading in 66111 Saarbrücken/);
  assert.doesNotMatch(l.mails.map((m) => m.text).join(), /\{/);
  assert.equal((await lauf()).mails.length, 0);
  const d = await detail(a);
  assert.deepEqual(d.rueckmeldungen.map((r: { laden: { erinnertAm: string; entwurf: boolean; status: string } }) => [!!r.laden.erinnertAm, r.laden.entwurf, r.laden.status]), [[true, true, 'offen'], [true, true, 'offen'], [false, false, null]]);
});

test('Rückmeldung setzen; Liste, Hinweis, „Nochmal erinnern“', async () => {
  assert.equal((await melden(a, 9, 'L', 'ok')).status, 404);
  assert.equal((await melden(a, 1, 'L', 'ok')).body.rueckmeldungen[0].laden.von, 'admin');
  await melden(a, 2, 'L', 'problem', 'LKW steht');
  assert.deepEqual((await call('GET', `${T}/erinnerungen/heute`)).body, { fehlt: 3, problem: 1, antworten: 0 });
  const zeile = (await call('GET', `${T}/auftraege`)).body.find((x: { auftragsnr: string }) => x.auftragsnr === a);
  assert.equal(zeile.rueckmeldungen[1].laden.notiz, 'LKW steht');
  mock.aufrufe = [];
  const r = await call('POST', `${T}/erinnerungen`, { auftraege: [a, c] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(mock.aufrufe.flatMap((x) => x.mails.map((m) => m.an[0])), ['office@berger.example']);
  assert.match(r.body.text, new RegExp(`ohne E-Mail-Adresse: ${c}`));
  assert.equal((await detail(a)).rueckmeldungen[1].laden.status, 'problem', 'Problem bleibt stehen');
});

test('Speichern: Rückmeldung bleibt bei ihrer Fahrt, verschobener Termin macht sie hinfällig', async () => {
  let d = await detail(a);
  const speichern = (fahrten: object[], datum = TAG) => call('PUT', `${T}/auftraege/${a}`, { ...werte(adler, datum, plus(1), fahrten) });
  // Fahrt 2 (Berger) bekommt ein eigenes Entladedatum, Fahrt 3 entfällt
  assert.equal((await speichern([fahrt(berger, { posAlt: 2, entladedatum: plus(3) })])).status, 200);
  d = await detail(a);
  assert.equal(d.fahrten[0].entladedatum, plus(3));
  assert.deepEqual(d.rueckmeldungen.map((r: { laden: { status: string }; entladen: { datum: string } }) => [r.laden.status, r.entladen.datum]), [['ok', plus(1)], ['problem', plus(3)]]);
  await speichern([fahrt(berger, { posAlt: 2 })], plus(1));
  assert.deepEqual((await detail(a)).rueckmeldungen.map((r: { laden: { status: string | null } }) => r.laden.status), [null, null]);
  await speichern([fahrt(berger, { posAlt: 2 })]);
  assert.deepEqual((await detail(a)).rueckmeldungen.map((r: { laden: { status: string | null } }) => r.laden.status), ['ok', 'problem'], 'Termin doch wieder heute');
});

test('Zusammenführen nimmt die Rückmeldungen mit', async () => {
  const x = await auftrag(adler, TAG, plus(1)); const y = await auftrag(berger, TAG, plus(1));
  await melden(y, 1, 'L', 'ok');
  const r = await call('POST', `${T}/auftraege/zusammenfuehren`, { auftraege: [x, y] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await detail(x)).rueckmeldungen.map((q: { laden: { status: string } }) => q.laden.status), ['offen', 'ok']);
  await melden(x, 1, 'L', 'ok');
});

test('Fehler beim Versand: vermerkt und beim nächsten Lauf erneut versucht; direkt senden nur mit Funktion', async () => {
  const x = await auftrag(adler, TAG, plus(1));
  mock.kaputt = true;
  await lauf();
  mock.kaputt = false;
  assert.equal((await detail(x)).rueckmeldungen[0].laden.fehler, 'Postfach gesperrt');
  const f = await call('PUT', '/api/funktionen', { id: 'transport.versand.automatisch', aktiv: true });
  assert.equal(f.status, 200, JSON.stringify(f.body));
  const l = await lauf();
  assert.deepEqual(l.mails.map((m) => m.modus), ['senden']);
  assert.deepEqual([(await detail(x)).rueckmeldungen[0].laden.fehler, (await detail(x)).rueckmeldungen[0].laden.entwurf], [null, false]);
});

test('Einstellungen: Uhrzeit schreibt den Plan des Jobs', async () => {
  assert.deepEqual((await call('GET', `${T}/workflow-einstellungen`)).body.erinnerungPlan, { eingeplant: true, uhrzeit: '11:30' });
  await einstellen({}, { erinnerungUhrzeit: '10:15' });
  assert.deepEqual((await call('GET', `${T}/workflow-einstellungen`)).body.erinnerungPlan, { eingeplant: true, uhrzeit: '10:15' });
  const texte = (await call('GET', `${T}/mailtexte`)).body as { art: string }[];
  assert.equal(texte.filter((t) => t.art === 'U').length, 2);
});

// ---------------------------------------------------------------- Antwortseite und Antwortformular
type Oeff = { sprache: string; termine: { kennung: string; art: string; zustand: string; status: string | null; notiz: string | null; zeit: string | null }[] };
const ohne = async (method: string, path: string, payload?: unknown) => {
  const r = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { 'x-portal-request': '1' } });
  return { status: r.statusCode, body: JSON.parse(r.body), roh: r.body };
};
let n1 = '', n2 = '', token = '', betreff = '', mailText = '';
const stand = async (nr: string, art: 'laden' | 'entladen' = 'laden') => { const x = (await detail(nr)).rueckmeldungen[0][art]; return [x.status, x.notiz, x.antwort, x.von]; };

test('Antwortseite: persönlicher Link zeigt nur die Termine dieser E-Mail und nimmt die Meldung an', async () => {
  const falk = await kontakt('Falk Spedition', 'dispo@falk.example');
  n1 = await auftrag(falk, TAG, TAG); n2 = await auftrag(falk, TAG, plus(1));
  assert.equal((await call('PUT', '/api/settings', { 'portal.url': 'https://portal.example.org' })).status, 200);
  const m = (await lauf()).mails.find((x) => x.an[0] === 'dispo@falk.example')!;
  mailText = m.text; betreff = m.betreff;
  assert.doesNotMatch(mailText, /\{/);
  token = /https:\/\/portal\.example\.org\/rueckmeldung\?t=([\w-]{43})\n/.exec(mailText)![1];
  assert.match(betreff, /\[EF-[A-Z0-9]{10}\]$/);
  assert.equal((await sql`select count(*)::int as n from transport.erinnerung_links where token_hash = ${token}`)[0].n, 0, 'Token nur als Hash');

  const g = await ohne('GET', `${T}/rueckmeldung?t=${token}`);
  assert.equal(g.status, 200, g.roh);
  assert.deepEqual((g.body as Oeff).termine.map((t) => [t.kennung, t.art, t.zustand, t.status, t.zeit]), [[n1, 'L', 'offen', null, '07:00'], [n1, 'E', 'offen', null, '15:00'], [n2, 'L', 'offen', null, '07:00']]);
  assert.doesNotMatch(g.roh, /Lindner|frachtpreis/i, 'kein Kunde, keine Preise');
  assert.equal((await ohne('GET', `${T}/rueckmeldung?t=${'x'.repeat(43)}`)).status, 404);

  const post = (b: object) => ohne('POST', `${T}/rueckmeldung`, { t: token, ...b });
  assert.equal((await post({ nr: 0, status: 'spaeter' })).status, 400);
  assert.equal((await post({ nr: 0, status: 'problem' })).status, 400);
  assert.equal((await post({ nr: 9, status: 'ok' })).status, 404);
  assert.equal((await post({ nr: 0, status: 'spaeter', uhrzeit: '14:30', notiz: 'Stau' })).body.termine[0].notiz, 'kommt später, ca. 14:30 Uhr – Stau');
  assert.deepEqual(await stand(n1), ['problem', 'kommt später, ca. 14:30 Uhr – Stau', null, 'Frachtführer (Link)']);
  await post({ nr: 0, status: 'ok' });
  assert.deepEqual(await stand(n1), ['ok', null, null, 'Frachtführer (Link)'], 'eigene Meldung darf er ändern');

  // von Hand Eingetragenes bleibt; seine Meldung steht daneben, bis sie jemand geprüft hat
  await melden(n2, 1, 'L', 'ok');
  await post({ nr: 2, status: 'problem', notiz: 'Panne' });
  assert.deepEqual(await stand(n2), ['ok', null, 'Panne', 'admin']);
  assert.equal((await call('GET', `${T}/erinnerungen/heute`)).body.antworten, 1);
  await melden(n2, 1, 'L', 'ok');
  assert.deepEqual(await stand(n2), ['ok', null, null, 'admin']);
});

test('Antwortformular im Posteingang: Eindeutiges wird übernommen, der Rest geprüft', async () => {
  const key = (await call('POST', '/api/admin/api-keys', { module: 'transport', name: 'n8n', permissions: ['transport.eingang:execute'] })).body.key as string;
  let nr = 0;
  const mail = async (w: object) => {
    const r = await app.inject({ method: 'POST', url: `${T}/eingang/mail`, headers: { authorization: `Bearer ${key}` },
      payload: { postfach: 'dispo@example.org', message_id: `<a${nr++}@falk>`, von: 'Falk <fahrer@falk.example>', an: 'dispo@example.org', betreff: `AW: ${betreff}`, datum: new Date().toISOString(), text: '', ...w } });
    assert.ok(r.statusCode < 300, r.body);
    return (await sql`select status, hinweis from transport.eing_vorgaenge order by id desc limit 1`)[0];
  };
  const form = (l: string, e: string) => mailText.replace(`${n1} Laden >>> `, `${n1} Laden >>> ${l}`).replace(`${n1} Entladen >>> `, `${n1} Entladen >>> ${e}`);
  let v = await mail({ text: form('', 'OK'), von: 'x@fremd.example' });
  assert.match(v.hinweis, /1 bitte am Auftrag prüfen/);
  assert.deepEqual((await stand(n1, 'entladen')).slice(0, 3), ['offen', null, 'in Ordnung (von x@fremd.example)'], 'fremder Absender hakt nichts ab');
  v = await mail({ text: form('', '16:15') });
  assert.equal(v.status, 'ignoriert', v.hinweis);
  assert.equal(v.hinweis, 'Antwort auf eine Erinnerung: 1 Rückmeldung(en) übernommen.');
  assert.deepEqual(await stand(n1, 'entladen'), ['problem', 'kommt später, ca. 16:15 Uhr', null, 'Frachtführer (E-Mail)']);
  v = await mail({ text: form('', 'zwei Paletten beschädigt') });
  assert.match(v.hinweis, /1 bitte am Auftrag prüfen/);
  assert.deepEqual((await stand(n1, 'entladen')).slice(0, 3), ['problem', 'kommt später, ca. 16:15 Uhr', 'zwei Paletten beschädigt']);
  await mail({ text: form('', 'OK'), datum: new Date(Date.now() - 3_600_000).toISOString() });
  assert.equal((await stand(n1, 'entladen'))[0], 'problem', 'ältere E-Mail überschreibt nichts Neueres');
  v = await mail({ text: form('', 'OK'), betreff: `Abwesenheitsnotiz: ${betreff}`, auto: 'auto-replied' });
  assert.equal((await stand(n1, 'entladen'))[0], 'problem');
});

test('Antwortseite: verschobener, abgeschlossener Termin, abgelaufener Link, abgeschaltete Funktion', async () => {
  const falk = (await detail(n2)).unternehmer as number;
  await call('PUT', `${T}/auftraege/${n2}`, werte(falk, plus(1), plus(2)));
  assert.equal((await ohne('GET', `${T}/rueckmeldung?t=${token}`)).body.termine[2].zustand, 'verschoben');
  assert.equal((await ohne('POST', `${T}/rueckmeldung`, { t: token, nr: 2, status: 'ok' })).status, 409);
  await call('PUT', `${T}/auftraege/${n2}`, werte(adler, TAG, plus(1)));
  const w = await ohne('GET', `${T}/rueckmeldung?t=${token}`);
  assert.deepEqual([w.body.termine[2].zustand, w.body.termine[2].ort], ['geschlossen', null], 'anderer Frachtführer: nichts mehr zu sehen');
  await sql`update transport.erinnerung_links set gueltig_bis = now() - interval '1 minute'`;
  assert.equal((await ohne('GET', `${T}/rueckmeldung?t=${token}`)).status, 410);
  assert.equal((await call('PUT', '/api/funktionen', { id: 'transport.erinnerung.antwort', aktiv: false })).status, 200);
  assert.ok([403, 404].includes((await ohne('GET', `${T}/rueckmeldung?t=${token}`)).status));
  const neu = await auftrag(berger, TAG, plus(1));
  const m = (await lauf()).mails.find((x) => x.text.includes(neu))!;
  assert.match(m.text, /A short reply to this e-mail is enough\./);
  assert.doesNotMatch(m.text + m.betreff, /EF-|rueckmeldung/);
});
