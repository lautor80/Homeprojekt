/**
 * Integrationstest Bankabruf per FinTS (modules/tco/server/fi/bankabruf.ts) mit der Testbank aus fints-testbank.ts:
 * Einrichten mit PIN-Abfrage und Freigabe in der App, Job ohne Rückfrage, Abruf, Eingang im Bankimport, Senden eines
 * Zahlungslaufs (Schalter aus/an, doppelt senden gesperrt), Sammellastschrift ohne Angebot der Bank.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { IBAN, testbank } from './fints-testbank.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { verbindungSpeichern } = await import('../src/lib/verbindungen.js');
const { bankTransportSetzen, abrufJob } = await import('../../modules/tco/server/fi/bankabruf.js');

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
async function call(method: string, path: string, payload?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: path, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
  const set = res.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}
const F = '/api/m/tco/fi';

const verbindung = (o: { pin?: string | null; senden?: boolean } = {}) => verbindungSpeichern(sql as never, {
  id: 'tco.bank1', url: 'https://bank.test/fints', auth_art: 'token', auth_user: null, header_name: null, geheimnis: o.pin ?? null,
  einstellungen: { blz: '12345678', benutzer: 'kunde', kunden_id: '', produkt_id: 'TEST', senden: o.senden ? 'ja' : '' },
}, 'test');

/** Vorgang bis zum Ende durchspielen: PIN geben, Freigaben bestätigen, Abweichungen bestätigen */
async function durchspielen(start: { status: number; body: any }, o: { pin?: string; bestaetigen?: boolean } = {}) {
  let r = start;
  const fragen: string[] = [];
  for (let i = 0; i < 20 && r.status === 200 && !r.body.fertig; i++) {
    const f = r.body.frage;
    fragen.push(f.art);
    const antwort = f.art === 'pin' ? { pin: o.pin ?? '12345' } : f.art === 'medium' ? { medium: 'Handy' } : f.art === 'vop' ? { bestaetigt: !!o.bestaetigen, abbrechen: !o.bestaetigen } : f.decoupled ? {} : { tan: '123456' };
    r = await call('POST', `${F}/bank/vorgang/${r.body.id}`, antwort);
  }
  return { r, fragen };
}

before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await call('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
});
after(async () => {
  bankTransportSetzen(null);
  await app?.close();
  await sql.end();
});

test('Bankabruf: Einrichten mit PIN-Abfrage, Job ohne Rückfrage, Abruf und Eingang im Bankimport', async () => {
  const bank = testbank();
  bankTransportSetzen(bank.transport);

  // nicht eingerichtet
  let r = await call('POST', `${F}/bank/vorgang`, { art: 'einrichten', verbindung: 'tco.bank1' });
  assert.equal(r.status, 400);
  assert.match(r.body.error ?? r.body.message, /nicht eingerichtet/);

  await verbindung({ pin: null });
  const e = await durchspielen(await call('POST', `${F}/bank/vorgang`, { art: 'einrichten', verbindung: 'tco.bank1' }));
  assert.equal(e.r.status, 200, JSON.stringify(e.r.body));
  assert.deepEqual(e.fragen, ['pin', 'medium', 'tan', 'tan']);   // PIN, Gerät, Freigabe in der App (einmal noch ausstehend)
  assert.match(e.r.body.ergebnis.text, /eingerichtet: Testbank, TAN-Verfahren „SecureGo plus“, 1 Konto/);

  r = await call('GET', `${F}/bank/zugaenge`);
  const z = r.body.zugaenge.find((x: any) => x.id === 'tco.bank1');
  assert.equal(z.eingerichtet, true);
  assert.equal(z.pinGespeichert, false);
  assert.equal(z.tanVerfahren, '946');
  assert.equal(z.tanMedium, 'Handy');
  assert.equal(z.konten[0].iban, IBAN);
  assert.deepEqual(z.konten[0].senden, ['UEBERWEISUNG']);

  // Job: ohne PIN nichts, mit PIN scheitert er an der verlangten Freigabe (mit Hinweis am Zugang)
  const log: string[] = [];
  assert.equal(await abrufJob(sql as never, (t) => log.push(t)), null);
  assert.match(log[0], /keine PIN gespeichert/);
  await verbindung({ pin: '12345' });
  await assert.rejects(abrufJob(sql as never, () => undefined), /verlangt eine Freigabe \(TAN\)/);
  r = await call('GET', `${F}/bank/zugaenge`);
  assert.match(r.body.zugaenge[0].letzterFehler, /Freigabe/);

  // Abruf im Bankimport: Freigabe, zwei Seiten camt → zwei Umsätze; ein zweiter Abruf bringt nichts Neues
  const a = await durchspielen(await call('POST', `${F}/bank/vorgang`, { art: 'abrufen', verbindung: 'tco.bank1' }));
  assert.equal(a.r.status, 200, JSON.stringify(a.r.body));
  assert.match(a.r.body.ergebnis.text, /2 Umsätze seit .*davon 2 neu/);
  const a2 = await durchspielen(await call('POST', `${F}/bank/vorgang`, { art: 'abrufen', verbindung: 'tco.bank1' }));
  assert.match(a2.r.body.ergebnis.text, /davon 0 neu/);
  const [n] = await sql`select count(*)::int as n from tco.bank_umsatz where iban = ${IBAN}`;
  assert.equal(n.n, 2);
  r = await call('GET', `${F}/bank/zugaenge`);
  assert.equal(r.body.zugaenge[0].letzterFehler, null);

  // Eingang: FI-Konto 1200 noch ohne IBAN → Bankkonto wählen; danach Abgleich wie bei einer Datei
  r = await call('POST', `${F}/bank/eingang`, { konto: '1200', von: '2030-01-01' });
  assert.equal(r.status, 400);
  assert.match(r.body.error ?? r.body.message, /bitte das Bankkonto wählen/);
  r = await call('POST', `${F}/bank/eingang`, { konto: '1200', iban: IBAN, von: '2030-01-01' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.umsaetze.length, 2);
  assert.deepEqual(r.body.umsaetze.map((u: any) => u.betrag), [1, 2]);
  assert.match(r.body.info, /Abruf per FinTS/);

  // abgelaufene bzw. fremde Vorgänge
  r = await call('POST', `${F}/bank/vorgang/00000000-0000-4000-8000-000000000000`, {});
  assert.equal(r.status, 404);
});

const PAIN = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09"><CstmrCdtTrfInitn><GrpHdr><MsgId>TCO-ZL-1</MsgId><NbOfTxs>1</NbOfTxs><CtrlSum>10.00</CtrlSum></GrpHdr>
<PmtInf><ReqdExctnDt><Dt>2030-03-02</Dt></ReqdExctnDt><DbtrAcct><Id><IBAN>${IBAN}</IBAN></Id></DbtrAcct><DbtrAgt><FinInstnId><BICFI>GENODEF1XXX</BICFI></FinInstnId></DbtrAgt>
<CdtTrfTxInf><PmtId><EndToEndId>E1</EndToEndId></PmtId><Amt><InstdAmt Ccy="EUR">10.00</InstdAmt></Amt></CdtTrfTxInf></PmtInf></CstmrCdtTrfInitn></Document>`;

test('Bankabruf: Zahlungslauf an die Bank senden – Schalter, Empfängerprüfung, nicht doppelt', async () => {
  bankTransportSetzen(testbank({ vop: 'RVNM' }).transport);
  const [l] = await sql`insert into tco.zahlungslaeufe (status, ausfuehrung_am, summe, erstellt_von, xml) values ('EXPORTIERT', '2030-03-02', 10, 'Test', ${PAIN}) returning id`;
  const start = () => call('POST', `${F}/bank/vorgang`, { art: 'senden', quelle: 'ZAHLUNGSLAUF', ref: String(l.id) });

  // Senden am Zugang ausgeschaltet
  let r = await start();
  assert.equal(r.status, 400);
  assert.match(r.body.error ?? r.body.message, /Senden von Aufträgen ausgeschaltet/);

  // eingeschaltet: Name stimmt nicht → Abbrechen wird protokolliert, nichts gesendet
  await verbindung({ pin: '12345', senden: true });
  let s = await durchspielen(await start(), { bestaetigen: false });
  assert.equal(s.r.status, 400);
  assert.deepEqual(s.fragen, ['tan', 'tan', 'vop']);   // Anmeldung (Freigabe einmal ausstehend), Empfängerprüfung
  assert.match(s.r.body.error ?? s.r.body.message, /Abgebrochen/);

  // bestätigt → Freigabe → gesendet
  s = await durchspielen(await start(), { bestaetigen: true });
  assert.equal(s.r.status, 200, JSON.stringify(s.r.body));
  assert.deepEqual(s.fragen, ['tan', 'vop', 'tan']);
  assert.match(s.r.body.ergebnis.text, /Zahlungslauf \d+ an die Bank gesendet: 1 Posten, 10,00 €/);
  r = await call('GET', `${F}/bank/auftraege?quelle=ZAHLUNGSLAUF&ref=${l.id}`);
  assert.deepEqual(r.body.auftraege.map((x: any) => x.status), ['ABGEBROCHEN', 'GESENDET']);

  // ein zweites Mal nicht
  r = await start();
  assert.equal(r.status, 400);
  assert.match(r.body.error ?? r.body.message, /bereits am .* an die Bank gesendet/);

  // Sammellastschrift: bietet die Testbank nicht an
  const lastschrift = PAIN.replace('pain.001.001.09', 'pain.008.001.08').replace('CstmrCdtTrfInitn', 'CstmrDrctDbtInitn').replace('</CstmrCdtTrfInitn>', '</CstmrDrctDbtInitn>')
    .replace('<DbtrAcct>', '<CdtrAcct>').replace('</DbtrAcct>', '</CdtrAcct>').replace('<DbtrAgt>', '<CdtrAgt>').replace('</DbtrAgt>', '</CdtrAgt>');
  await sql`insert into tco.soll_kopf (laufid, status, faellig, xml) values ('LS-TEST', 'E', current_date + 5, ${lastschrift})`;
  s = await durchspielen(await call('POST', `${F}/bank/vorgang`, { art: 'senden', quelle: 'SOLL', ref: 'LS-TEST' }));
  assert.equal(s.r.status, 400);
  assert.match(s.r.body.error ?? s.r.body.message, /keine SEPA-Sammellastschrift/);
});
