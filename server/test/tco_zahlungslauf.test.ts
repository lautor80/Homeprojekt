/**
 * Zahlungslauf mit Freigabe: offene Trainerentgelte, Lauf anlegen, Freigaberegeln (Vier-Augen-Prinzip einschaltbar,
 * Betragsgrenzen, freigabefreie Bereiche, über Claude immer), SEPA-Überweisungsdatei pain.001, Storno,
 * Pauschalen-Hinweis zur Jahresgrenze, Vergütungsart in der Trainerpflege.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { istTarget2Tag, pain001, plusTage } = await import('../src/lib/sepa.js');
const { heute } = await import('../../modules/tco/server/format.js');
const { freigabePruefen, pauschalenHinweis } = await import('../../modules/tco/server/zahlungslauf/logik.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client(bearer?: string) {
  let cookie = '';
  return async (method: string, path: string, payload?: unknown) => {
    const headers: Record<string, string> = bearer ? { authorization: `Bearer ${bearer}` } : { cookie, 'x-portal-request': '1' };
    const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers });
    const set = res.headers['set-cookie'];
    if (set && !bearer) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    const ct = String(res.headers['content-type'] ?? '');
    return { status: res.statusCode, body: ct.includes('json') ? JSON.parse(res.body) : res.body };
  };
}
const admin = client();
const Z = '/api/m/tco/zahlungslauf';
const JAN = '0000000801';   // Trainer A, Übungsleiterpauschale
const JURI = '0000000802';  // Trainer B, Gutschrift
function bankTag(n: number) {
  let d = plusTage(heute(), n);
  while (!istTarget2Tag(d)) d = plusTage(d, 1);
  return d;
}
// Die Jahressumme im Vorschlag zählt das laufende Jahr, die eines Laufs das Jahr der Ausführung: Die Ausführung darf beim Test
// deshalb nicht ins Folgejahr rutschen (Ende Dezember).
const ausfTag = (): string => {
  let d = bankTag(2);
  const jahr = bankTag(0).slice(0, 4);
  while (d.slice(0, 4) > jahr) { d = plusTage(d, -1); while (!istTarget2Tag(d)) d = plusTage(d, -1); }
  return d;
};
const AUSF = ausfTag();
const JAHR = Number(AUSF.slice(0, 4));

async function person(name: string, rechte: string[]) {
  assert.equal((await admin('POST', '/api/admin/roles', { id: `R_${name.toUpperCase()}`, name, permissions: rechte })).status, 200);
  const r = await admin('POST', '/api/admin/users', { username: name, displayName: name, email: `${name}@example.org`, password: 'start-passwort', roles: [`R_${name.toUpperCase()}`] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`update tco.verein set iban = 'DE02120300000000202051', bic = 'BYLADEM1001', name = 'Tennisclub Oberthal e.V.' where id = 1`;
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, iban1, bic1) values
            (${JAN}, 'Tom', 'Übungsleiter', 'DE89370400440532013000', 'COBADEFFXXX'), (${JURI}, 'Max', 'Profi', 'DE75512108001245126199', null)`;
  await sql`insert into tco.mitgliedera (adrnr, trainer, verguetungsart) values (${JAN}, true, 'UL'), (${JURI}, true, null)`;
  // Tom: im Jahr der Ausführung schon 2.800 € bezahlt, November freigegeben mit 400 € offen; Max: 900 € offen; Dezember nicht freigegeben
  await sql`insert into tco.jt_doku (adrnr, monat, belegnr, doc_id, bezahlt_am, betrag, bezahlt_betrag, freigegeben_am) values
            (${JAN}, ${`${JAHR}01`}, 'JT-1', 11, ${`${JAHR}-02-01`}, 2800, 2800, now()),
            (${JAN}, '202511', 'JT-2', 12, null, 400, 0, now()),
            (${JURI}, '202511', 'JT-3', 13, null, 900, 0, now()),
            (${JURI}, '202512', 'JT-4', 14, null, 300, 0, null)`;
});
after(async () => { await app?.close(); await sql.end(); });

test('Reine Funktionen: pain.001 prüft und schreibt, Freigaberegeln, Pauschalen-Hinweis', () => {
  const a = { name: 'Tennisclub Oberthal e.V.', iban: 'DE02120300000000202051', bic: 'BYLADEM1001' };
  let r = pain001({ auftraggeber: a, ausfuehrung: AUSF, heute: heute(), zeit: '10:00:00', posten: [
    { empfaengerNr: '1', name: 'Tom Übungsleiter', iban: 'DE89 3704 0044 0532 0130 00', betrag: 400, zweck: 'Trainerentgelt 11/2025', endToEndId: 'TCOZL1-1' },
    { empfaengerNr: '2', name: 'Max', iban: 'DE75512108001245126199', betrag: 900, zweck: 'Trainerentgelt' },
  ] });
  assert.equal(r.fehler, false, JSON.stringify(r.meldungen));
  assert.match(r.xml!, /urn:iso:std:iso:20022:tech:xsd:pain\.001\.001\.09/);
  assert.match(r.xml!, /<CtrlSum>1300\.00<\/CtrlSum>/);
  assert.match(r.xml!, /<Nm>Tom Uebungsleiter<\/Nm>/);
  assert.match(r.xml!, /<ReqdExctnDt>\s*<Dt>\d{4}-\d{2}-\d{2}<\/Dt>/);
  assert.equal((r.xml!.match(/<CdtTrfTxInf>/g) ?? []).length, 2);
  r = pain001({ auftraggeber: a, ausfuehrung: AUSF, heute: heute(), zeit: '10:00:00', posten: [{ empfaengerNr: '1', name: 'X', iban: 'DE00123', betrag: 0, zweck: '' }] });
  assert.equal(r.xml, null);
  assert.deepEqual(r.meldungen.map((m) => m.feld).sort(), ['Betrag', 'IBAN']);

  const k = { freigabe_aktiv: true, grenze_position: 100, grenze_lauf: 1000, freigabefrei: ['JT' as const], ul_grenze: 3300, ea_grenze: 960, warnung_prozent: 80 };
  assert.deepEqual(freigabePruefen({ ...k, freigabe_aktiv: false }, [{ quelle: 'FREI', betrag: 5000 }], false).lauf, false, 'ausgeschaltet');
  assert.deepEqual(freigabePruefen({ ...k, freigabe_aktiv: false }, [{ quelle: 'FREI', betrag: 5 }], true).lauf, true, 'über Claude immer');
  assert.deepEqual(freigabePruefen(k, [{ quelle: 'JT', betrag: 900 }, { quelle: 'FREI', betrag: 50 }], false).je, [false, false], 'Jugendtraining frei, kleine Position frei');
  const f = freigabePruefen(k, [{ quelle: 'FREI', betrag: 150 }], false);
  assert.deepEqual([f.lauf, f.je], [true, [true]]);
  assert.equal(freigabePruefen(k, [{ quelle: 'BELEG', betrag: 90 }, { quelle: 'BELEG', betrag: 99 }, ...Array(10).fill({ quelle: 'BELEG', betrag: 90 })], false).lauf, true, 'Laufsumme über 1.000 €');

  const s = { adrnr: JAN, jahr: 2026, art: 'UL' as const, grenze: 3300, bezahlt: 2800, geplant: 0 };
  assert.equal(pauschalenHinweis(s, 100, 80)?.schwere, 'W');
  assert.match(pauschalenHinweis(s, 600, 80)!.text, /überschritten: 3\.400,00 € von 3\.300,00 € – 100,00 € darüber/);
  assert.equal(pauschalenHinweis({ ...s, bezahlt: 100 }, 100, 80), null);
});

test('Lauf ohne Freigabe: offene Trainerentgelte, Pauschalen-Hinweis, Datei, doppelt geht nicht, Storno gibt frei', async () => {
  const kw = await person('kassenwart', ['tco.zahlungslauf:display', 'tco.zahlungslauf:edit', 'tco.zahlungslauf:freigeben', 'tco.bankdaten:display']);
  let r = await kw('GET', `${Z}/init`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.offen.map((o: any) => [o.quelle, o.ref, o.betrag]), [['JT', `${JAN}|202511`, 400], ['JT', `${JURI}|202511`, 900]], 'nur freigegebene, nicht bezahlte');
  const jan = r.body.offen.find((o: any) => o.adrnr === JAN);
  assert.equal(jan.pauschale.schwere, 'W', '2.800 + 400 = 3.200 € ≥ 80 % von 3.300 €');
  assert.match(jan.pauschale.text, /Übungsleiterpauschale/);
  assert.equal(r.body.jahressummen.length, 1);
  assert.equal(r.body.konfig.freigabe_aktiv, false);
  // ohne Bankdaten-Recht maskiert
  const leser = await person('leser', ['tco.zahlungslauf:display']);
  assert.match((await leser('GET', `${Z}/init`)).body.offen[0].iban, /•/);
  assert.equal((await leser('POST', `${Z}/laeufe`, { ausfuehrung: AUSF, auswahl: [{ quelle: 'JT', ref: `${JAN}|202511` }] })).status, 403);

  r = await kw('POST', `${Z}/laeufe`, { ausfuehrung: AUSF, bezeichnung: 'Trainer November', auswahl: [{ quelle: 'JT', ref: `${JAN}|202511` }, { quelle: 'JT', ref: `${JURI}|202511` }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'FREIGEGEBEN', 'Vier-Augen-Prinzip aus');
  const id = r.body.id as number;
  r = await kw('POST', `${Z}/laeufe`, { ausfuehrung: AUSF, auswahl: [{ quelle: 'JT', ref: `${JAN}|202511` }] });
  assert.equal(r.status, 400);
  assert.match(r.body.message ?? r.body.error, /nicht mehr offen/);
  assert.equal((await kw('GET', `${Z}/init`)).body.offen.length, 0);

  r = await kw('GET', `${Z}/laeufe/${id}`);
  assert.deepEqual(r.body.positionen.map((p: any) => [p.empfaenger, p.betrag, p.iban]), [['Tom Übungsleiter', 400, 'DE89370400440532013000'], ['Max Profi', 900, 'DE75512108001245126199']]);
  assert.match(r.body.positionen[0].hinweis, /Übungsleiterpauschale/);
  // Datei
  r = await kw('POST', `${Z}/laeufe/${id}/datei`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ok, true);
  r = await kw('GET', `${Z}/laeufe/${id}/datei`);
  assert.equal(r.status, 200);
  assert.match(String(r.body), /<MsgId>TCOZL\d+T\d+<\/MsgId>/);
  assert.match(String(r.body), /<IBAN>DE02120300000000202051<\/IBAN>/);
  assert.match(String(r.body), /<EndToEndId>TCOZL\d+-\d+<\/EndToEndId>/);
  assert.equal((await kw('GET', `${Z}/laeufe/${id}`)).body.status, 'EXPORTIERT');
  assert.equal((await leser('GET', `${Z}/laeufe/${id}/datei`)).status, 403);
  // Storno: Positionen wieder offen
  assert.equal((await kw('POST', `${Z}/laeufe/${id}/storno`, { grund: '' })).status, 400);
  r = await kw('POST', `${Z}/laeufe/${id}/storno`, { grund: 'Betrag falsch' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Online-Banking/);
  assert.equal((await kw('GET', `${Z}/init`)).body.offen.length, 2);
  assert.equal((await kw('POST', `${Z}/laeufe/${id}/ausgefuehrt`)).status, 400);
});

test('Vier-Augen-Prinzip: Grenzen, nicht selbst freigeben, zweites Vorstandsmitglied gibt frei, ausgeführt mit Hinweis ohne Paperless', async () => {
  const kw = client();
  assert.equal((await kw('POST', '/api/auth/login', { username: 'kassenwart', password: 'neues-passwort' })).status, 200);
  const vs = await person('vorsitz', ['tco.zahlungslauf:display', 'tco.zahlungslauf:freigeben']);
  // Einstellungen nur mit Admin-Recht
  assert.equal((await kw('PUT', `${Z}/konfig`, { freigabe_aktiv: true, grenze_position: 100, grenze_lauf: null, freigabefrei: [], ul_grenze: 3300, ea_grenze: 960, warnung_prozent: 80 })).status, 403);
  let r = await admin('PUT', `${Z}/konfig`, { freigabe_aktiv: true, grenze_position: 100, grenze_lauf: null, freigabefrei: [], ul_grenze: 3300, ea_grenze: 960, warnung_prozent: 80 });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  r = await kw('POST', `${Z}/laeufe`, {
    ausfuehrung: AUSF, auswahl: [{ quelle: 'JT', ref: `${JURI}|202511` }],
    frei: [{ empfaenger: 'Getränke Müller', iban: 'DE89370400440532013000', betrag: 80, zweck: 'Rechnung 4711' }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'FREIGABE_OFFEN');
  assert.match(r.body.text, /1 Position über 100,00 €/);
  const id = r.body.id as number;
  r = await kw('GET', `${Z}/laeufe/${id}`);
  assert.deepEqual(r.body.positionen.map((p: any) => p.freigabe_noetig), [true, false]);
  // ohne Freigabe keine Datei, nicht selbst freigeben
  assert.equal((await kw('POST', `${Z}/laeufe/${id}/datei`)).status, 400);
  r = await kw('POST', `${Z}/laeufe/${id}/freigeben`);
  assert.equal(r.status, 403);
  assert.match(r.body.message ?? r.body.error, /Vier-Augen-Prinzip/);
  r = await vs('POST', `${Z}/laeufe/${id}/freigeben`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await vs('POST', `${Z}/laeufe/${id}/freigeben`)).status, 400, 'nur einmal');
  assert.equal((await kw('POST', `${Z}/laeufe/${id}/datei`)).body.ok, true);
  // ausgeführt: ohne Paperless lässt sich der Zeitnachweis nicht neu ablegen → Hinweis, Lauf trotzdem ausgeführt
  r = await kw('POST', `${Z}/laeufe/${id}/ausgefuehrt`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.hinweise.length, 1);
  assert.match(r.body.hinweise[0], /bitte von Hand als bezahlt kennzeichnen/);
  r = await kw('GET', `${Z}/laeufe/${id}`);
  assert.deepEqual([r.body.status, r.body.freigegeben_von, r.body.ausgefuehrt_von], ['AUSGEFUEHRT', 'vorsitz', 'kassenwart']);
  assert.equal((await kw('POST', `${Z}/laeufe/${id}/storno`, { grund: 'zu spät' })).status, 400);
  // Änderungsbelege
  const n = await sql`select count(*)::int as n from core.change_header where action like 'ZAHLUNGSLAUF%'`;
  assert.ok(n[0].n >= 4);
});

test('Über Claude (API-Schlüssel): Freigabe immer Pflicht, Freigabe und Datei nie über den Schlüssel', async () => {
  let r = await admin('PUT', `${Z}/konfig`, { freigabe_aktiv: false, grenze_position: null, grenze_lauf: null, freigabefrei: ['JT'], ul_grenze: 3300, ea_grenze: 960, warnung_prozent: 80 });
  assert.equal(r.status, 200);
  r = await admin('POST', '/api/admin/api-keys', { module: 'tco', name: 'claude', permissions: ['tco.zahlungslauf:display', 'tco.zahlungslauf:edit', 'tco.zahlungslauf:freigeben', 'tco.bankdaten:display'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const claude = client(r.body.key as string);
  r = await claude('POST', `${Z}/laeufe`, { ausfuehrung: AUSF, auswahl: [{ quelle: 'JT', ref: `${JAN}|202511` }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /Über Claude angelegt – Freigabe durch einen Menschen ist immer Pflicht/);
  const id = r.body.id as number;
  const [l] = await sql`select status, erstellt_ueber, erstellt_von from tco.zahlungslaeufe where id = ${id}`;
  assert.deepEqual([l.status, l.erstellt_ueber], ['FREIGABE_OFFEN', 'CLAUDE']);
  assert.match(l.erstellt_von, /^Claude \(claude\) im Auftrag von/);
  assert.equal((await claude('POST', `${Z}/laeufe/${id}/freigeben`)).status, 403);
  const vs = client();
  assert.equal((await vs('POST', '/api/auth/login', { username: 'vorsitz', password: 'neues-passwort' })).status, 200);
  assert.equal((await vs('POST', `${Z}/laeufe/${id}/freigeben`)).status, 200);
  assert.equal((await claude('POST', `${Z}/laeufe/${id}/datei`)).status, 403);
  assert.equal((await claude('POST', `${Z}/pruefen`, { positionen: [{ quelle: 'JT', betrag: 1 }] })).body.lauf, true);
});

test('Trainerpflege: Vergütungsart setzen und lesen', async () => {
  let r = await admin('PUT', '/api/m/tco/jt/trainer', { adrnr: JURI, aktiv: true, verguetungsart: 'GUTSCHRIFT' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('GET', '/api/m/tco/jt/entgelte');
  assert.equal(r.body.trainer.find((t: any) => t.adrnr === JURI).verguetungsart, 'GUTSCHRIFT');
  // Spalte „Pauschale Jahr“ im Reiter Trainer: nur Übungsleiter-/Ehrenamtspauschale, gleiche Summen wie im Zahlungslauf
  const zl = (await admin('GET', `${Z}/init`)).body;
  assert.equal(r.body.pauschalen.warnung_prozent, zl.konfig.warnung_prozent);
  assert.deepEqual(r.body.pauschalen.je.map((p: any) => [p.adrnr, p.art, p.grenze]), [[JAN, 'UL', 3300]]);
  const jan = zl.jahressummen.find((j: any) => j.adrnr === JAN);
  if (jan && jan.jahr === r.body.pauschalen.jahr) assert.equal(r.body.pauschalen.je[0].bezahlt, jan.bezahlt);
  // Steuernummer ändern lässt die Vergütungsart stehen
  await admin('PUT', '/api/m/tco/jt/trainer', { adrnr: JURI, aktiv: true, steuernummer: '040/123/45678' });
  assert.equal((await sql`select verguetungsart from tco.mitgliedera where adrnr = ${JURI}`)[0].verguetungsart, 'GUTSCHRIFT');
  assert.equal((await admin('PUT', '/api/m/tco/jt/trainer', { adrnr: JURI, aktiv: true, verguetungsart: 'X' })).status, 400);
});
