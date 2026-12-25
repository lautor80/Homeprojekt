/**
 * Jahresabrechnung in fünf Schritten (25.12.2026): Prüfpunkte, Vergleich mit dem Vorjahr je Tag, gemeinsames Festschreiben,
 * neuer Abschlag vor dem Versand, Versandnachweis. E-Mail und PDF laufen gegen kleine Ersatzdienste.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { abschlagBeginn, mailVorschlag, vergleichen } from '../../modules/miete/server/jahresvergleich.js';
import type { Verteilung } from '../../modules/miete/server/logik.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'miete';

const mails: any[] = [];
let mailAntwort: any = { status: 'gesendet', von: 'absender@example.org' };
const seiten: string[] = [];
const dienst = http.createServer((q, r) => {
  const teile: Buffer[] = [];
  q.on('data', (x) => teile.push(x));
  q.on('end', () => {
    const roh = Buffer.concat(teile);
    if (q.url === '/mail') { mails.push(JSON.parse(roh.toString())); r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(mailAntwort)); return; }
    seiten.push(roh.toString()); r.end(`%PDF-1.4 ${seiten.length}`); // Ersatz für Gotenberg
  });
});
await new Promise<void>((ok) => { dienst.listen(0, () => ok()); });
const basis = `http://127.0.0.1:${(dienst.address() as AddressInfo).port}`;
process.env.GOTENBERG_URL = basis;

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');
const { verbindungenCacheLeeren } = await import('../src/lib/verbindungen.js');
let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
const M = '/api/m/miete';
async function c(method: string, pfad: string, body?: unknown) {
  const r = await app.inject({ method: method as 'GET', url: pfad, headers: { cookie, 'content-type': 'application/json', 'x-portal-request': '1' }, payload: body === undefined ? undefined : JSON.stringify(body) });
  const s = r.headers['set-cookie'];
  if (s) cookie = ([] as string[]).concat(s).map((x) => x.split(';')[0]).join('; ');
  return { status: r.statusCode, body: r.headers['content-type']?.toString().includes('json') ? r.json() : r.body };
}
const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const nein = (r: { status: number; body: any }, m: RegExp) => { assert.ok(r.status >= 400, JSON.stringify(r.body)); assert.match(r.body.message, m); };

before(async () => {
  await sql.unsafe(`${['tco', 'transport', 'beispiel', 'miete', 'core'].map((s) => `drop schema if exists ${s} cascade;`).join(' ')} drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  ok(await c('POST', '/api/setup', { orgName: 'Test', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' }));
});
after(async () => {
  await app.close();
  dienst.close();
  await sql.unsafe('drop schema if exists miete cascade');
  await sql.end();
});

const V = (von: string, bis: string, p: [number, string, number][]): Verteilung => ({ von, bis, hinweise: [],
  positionen: p.map(([kostenart_id, bezeichnung, gesamt]) => ({ kostenart_id, bezeichnung, gesamt, umlagefaehig: true, schluessel: 'flaeche', p35a: false, einheiten: {}, anteile: [], hinweise: [] })) });

test('Vergleich je Tag: ein verkürztes Vorjahr ist kein Kostensprung', () => {
  const v = vergleichen(V('2027-01-01', '2027-12-31', [[1, 'Wasser', 365], [2, 'Müll', 200], [4, 'Neu', 50], [5, 'Klein', 15]]), V('2026-02-01', '2026-12-31', [[1, 'Wasser', 334], [2, 'Müll', 100], [3, 'Schornsteinfeger', 80], [5, 'Klein', 5]]))!;
  assert.deepEqual(v.zeilen.map((z) => [z.bezeichnung, z.stand]), [['Wasser', 'gleich'], ['Müll', 'hoeher'], ['Neu', 'neu'], ['Klein', 'gleich'], ['Schornsteinfeger', 'fehlt']]);
  assert.deepEqual([v.tage, v.tageJetzt, v.zeilen[0].vorherAngepasst, v.zeilen[0].prozent], [334, 365, 365, 0]);
  assert.equal(vergleichen(V('2026-01-01', '2026-12-31', [[1, 'Wasser', 1]]), V('2025-01-01', '2025-12-31', [])), null);
});

test('Beginn des Abschlags mit Vorlauf; Text der E-Mail', () => {
  assert.deepEqual(['2027-01-10', '2027-01-18', '2027-12-20', '2027-01-20', '2027-02-15'].map(abschlagBeginn), ['2027-02-01', '2027-02-01', '2028-02-01', '2027-03-01', '2027-03-01']);
  const m = { jahr: 2026, name: 'Familie Muster', einheit: 'EG', anschrift: 'Weg 1, 66000 Ort', von: '2026-02-01', bis: '2026-12-31', ergebnis: 116.68, iban: 'DE12', vermieter: 'V. Mieter', abschlag: { neu: 210, ab: '2027-03-01' } };
  const t = mailVorschlag(m).text;
  assert.match(t, /Nachzahlung von 116,68 €.*Konto DE12/s);
  assert.match(t, /ab dem 01\.03\.2027 210,00 €/);
  assert.match(mailVorschlag({ ...m, ergebnis: -5, abschlag: { neu: 180, ab: null } }).text, /Guthaben von 5,00 €.*bleibt bei 180,00 €/s);
  assert.doesNotMatch(mailVorschlag({ ...m, abschlag: null }).text, /Vorauszahlung/);
});

test('Vom Prüfen bis zum Versand', async () => {
  const heute = new Date().toLocaleDateString('sv', { timeZone: 'Europe/Berlin' });
  const jahr = +heute.slice(0, 4) - 1;
  const eg = ok(await c('POST', `${M}/einheiten`, { kuerzel: 'EG', bezeichnung: 'Erdgeschoss', flaeche: 60, personen: 2 })).id;
  const og = ok(await c('POST', `${M}/einheiten`, { kuerzel: 'OG', bezeichnung: 'Obergeschoss', flaeche: 40, personen: 1 })).id;
  const neu = async (e: number, name: string, ende: string | null) => ok(await c('POST', `${M}/vertraege`, { einheit_id: e, name, beginn: `${jahr}-01-01`, ende, personen: 1, auto_ab: null, kondition: { kaltmiete: 500, nk_abschlag: 100 } })).id as number;
  const v1 = await neu(eg, 'Familie Muster', null), v2 = await neu(og, 'Anna Beispiel', `${jahr}-06-30`);
  for (const [v, n] of [[v1, 12], [v2, 5]]) for (let m = 1; m <= n; m++) await sql`insert into miete.zahlungen (vertrag_id, datum, monat, betrag, anteil_miete, anteil_nk, angenommen) values (${v}, ${`${jahr}-0${1}-03`}, ${`${jahr}-${String(m).padStart(2, '0')}-01`}, 600, 500, 100, ${v === v1 && m === 12})`;
  const arten = ok(await c('GET', `${M}/kostenarten`));
  const ka = arten.find((a: any) => a.umlagefaehig && a.schluessel === 'flaeche').id;
  const k = ok(await c('POST', `${M}/kosten`, { kostenart_id: ka, datum: `${jahr}-03-01`, von: `${jahr}-01-01`, bis: `${jahr}-12-31`, betrag: 2400, lieferant: 'X' })).id;
  ok(await c('POST', `${M}/kosten`, { kostenart_id: ka, datum: `${jahr - 1}-03-01`, von: `${jahr - 1}-01-01`, bis: `${jahr - 1}-12-31`, betrag: 1000, lieferant: 'X' }));
  const lade = async () => ok(await c('GET', `${M}/abrechnung?jahr=${jahr}`));

  // 1 und 2: Annahme sperrt, fehlender Abschlag und fehlender Absender sind Hinweise, Verdopplung fällt auf
  let x = await lade();
  assert.deepEqual(x.punkte.filter((p: any) => p.stand === 'offen').map((p: any) => p.titel), ['Mieteingänge bestätigen']);
  assert.ok(x.punkte.some((p: any) => p.titel === 'Absender unvollständig'));
  assert.equal(x.vergleich.zeilen[0].stand, 'hoeher');
  nein(await c('POST', `${M}/abrechnung/festschreiben`, { jahr }), /noch nicht bestätigt/);
  assert.equal((await sql`select 1 from miete.abrechnungen`).length, 0, 'keine halbe Abrechnung: ganz oder gar nicht');
  await sql`update miete.zahlungen set angenommen = false`;
  x = await lade();
  assert.match(x.punkte.find((p: any) => p.titel === 'Vorauszahlungen unter dem Soll').text, /Anna Beispiel: 500,00 € von 600,00 €/);

  // 3: beide zusammen; danach meldet der Arbeitsvorrat den offenen Versand
  assert.equal(ok(await c('POST', `${M}/abrechnung/festschreiben`, { jahr })).ids.length, 2);
  nein(await c('POST', `${M}/abrechnung/festschreiben`, { jahr }), /bereits festgeschrieben/);
  const aufgaben = async () => ok(await c('GET', `${M}/cockpit`)).aufgaben.map((a: any) => a.key.split(':')[0]);
  assert.ok((await aufgaben()).includes('MIETE_NKVERSAND'));
  x = await lade();
  const a1 = x.abrechnungen.find((a: any) => a.vertrag_id === v1), a2 = x.abrechnungen.find((a: any) => a.vertrag_id === v2);
  const id = a1.festgeschrieben.id as number;
  assert.deepEqual([a1.beendet, a2.beendet, a1.neuerAbschlag], [false, true, 121]);
  assert.deepEqual(ok(await c('GET', `${M}/abrechnung/festgeschrieben`)).map((f: any) => f.jahr), [jahr, jahr]);

  // 4: Abschlag erst nur vorgemerkt; „bleibt“ passt nicht zu einem schon hinterlegten neuen Abschlag
  const ab = x.abschlagAb as string;
  const konditionen = async () => (await sql`select gueltig_ab::text as ab, kaltmiete::float8 as m, nk_abschlag::float8 as nk from miete.konditionen where vertrag_id = ${v1} order by gueltig_ab`).map((r) => [r.ab, r.m, r.nk]);
  const start = [`${jahr}-01-01`, 500, 100];
  nein(await c('PUT', `${M}/abrechnungen/${id}/abschlag`, { betrag: 121, ab: heute.slice(0, 7) + '-01' }), /künftigen Monatsersten/);
  ok(await c('POST', `${M}/vertraege/${v1}/konditionen`, { gueltig_ab: ab, kaltmiete: 550, nk_abschlag: 110 }));
  nein(await c('PUT', `${M}/abrechnungen/${id}/abschlag`, { betrag: 100, ab: null }), /schon 110,00 € hinterlegt/);
  ok(await c('PUT', `${M}/abrechnungen/${id}/abschlag`, { betrag: 121, ab }));
  assert.deepEqual(await konditionen(), [start, [ab, 550, 110]], 'gilt erst mit dem Versand');

  // 5: ohne Mailversand klare Meldung; Probe zählt nicht; Fehler lässt sich wiederholen; zweites Senden nur ausdrücklich
  const mail = { an: 'mieter@example.org', betreff: 'Abrechnung', text: 'Text' };
  nein(await c('POST', `${M}/abrechnungen/${id}/senden`, mail), /nicht eingerichtet/);
  await sql`insert into core.verbindungen (id, url, auth_art) values ('mail', ${`${basis}/mail`}, 'keine') on conflict (id) do update set url = excluded.url, auth_art = excluded.auth_art`;
  verbindungenCacheLeeren();
  nein(await c('POST', `${M}/abrechnungen/${id}/senden`, { ...mail, an: 'mieter@example.org, falsch' }), /gültige E-Mail/);
  await sql`update core.users set email = 'ich@example.org'`;
  assert.match(ok(await c('POST', `${M}/abrechnungen/${id}/senden`, { ...mail, probe: true })).text, /Probe an ich@example\.org gesendet, Absender absender@/);
  assert.equal(mails.at(-1).an, 'ich@example.org');
  assert.equal((await lade()).abrechnungen.find((a: any) => a.vertrag_id === v1).festgeschrieben.versendet_am, null);
  mailAntwort = { status: 'fehler', fehler: 'Postfach voll' };
  nein(await c('POST', `${M}/abrechnungen/${id}/senden`, mail), /Postfach voll/);
  assert.deepEqual((await konditionen()).at(-1), [ab, 550, 110]);
  mailAntwort = { status: 'gesendet', von: 'absender@example.org', abgelehnt: 'zweit@example.org' };
  ok(await c('POST', `${M}/abrechnungen/${id}/senden`, { ...mail, an: 'mieter@example.org, zweit@example.org' }));
  assert.deepEqual(await konditionen(), [start, [ab, 550, 121]], 'mit dem Versand eingetragen, die Mieterhöhung bleibt');
  assert.match(seiten.at(-1)!, /ab dem .* <b>121,00 €<\/b>/, 'der neue Abschlag steht in der Abrechnung');
  const m = mails.at(-1);
  assert.deepEqual([m.an.split(',')[0], m.anhaenge.length, m.anhaenge[0].dateiname], ['mieter@example.org', 1, `Nebenkostenabrechnung_${jahr}_EG.pdf`]);
  nein(await c('POST', `${M}/abrechnungen/${id}/senden`, mail), /bereits am/);
  const vorher = seiten.length;
  ok(await c('POST', `${M}/abrechnungen/${id}/senden`, { ...mail, nochmal: true }));
  assert.equal(Buffer.from(mails.at(-1).anhaenge[0].inhalt_base64, 'base64').toString(), Buffer.from(m.anhaenge[0].inhalt_base64, 'base64').toString(), 'dasselbe Dokument');
  assert.ok(seiten.length - vorher <= 1);
  nein(await c('PUT', `${M}/abrechnungen/${id}/abschlag`, { betrag: 130, ab }), /schon versendet/);
  // im E-Mail-Protokoll liegt keine Kopie der Abrechnung
  assert.equal((await sql`select count(*)::int as n from core.mail_protokoll where nachricht::text like '%inhalt%'`)[0].n, 0);

  // Anna bekommt sie auf Papier
  const id2 = a2.festgeschrieben.id;
  nein(await c('POST', `${M}/abrechnungen/${id2}/versendet`, { datum: '2099-01-01' }), /Zukunft/);
  ok(await c('POST', `${M}/abrechnungen/${id2}/versendet`, { datum: heute }));
  assert.ok(!(await aufgaben()).includes('MIETE_NKVERSAND'));

  // nachträgliche Änderung fällt auf; wieder geöffnet bleibt der Nachweis samt PDF und der mitgeteilte Abschlag
  await sql`update miete.kosten set betrag = 3000 where id = ${k}`;
  assert.ok((await aufgaben()).includes('MIETE_NKABWEICHUNG'));
  ok(await c('DELETE', `${M}/abrechnungen/${id}`, { reason: 'Korrektur' }));
  assert.deepEqual((await konditionen()).at(-1), [ab, 550, 121]);
  ok(await c('POST', `${M}/abrechnung/festschreiben`, { jahr }));
  const neuFest = (await lade()).abrechnungen.find((a: any) => a.vertrag_id === v1).festgeschrieben;
  assert.deepEqual([neuFest.abschlag_neu, neuFest.abschlag_ab, neuFest.versendet_am], [121, ab, null], 'korrigierte Fassung nennt den mitgeteilten Abschlag');
  await sql`insert into miete.abrechnung_versand (vertrag_id, jahr, abrechnung_id, art, datum, status) values (${v1}, ${jahr}, ${neuFest.id}, 'email', ${heute}, 'laeuft')`;
  nein(await c('DELETE', `${M}/abrechnungen/${neuFest.id}`, { reason: 'x' }), /gerade verschickt/);
  await sql`delete from miete.abrechnung_versand where status = 'laeuft'`;
  const versand = (await lade()).abrechnungen.find((a: any) => a.vertrag_id === v1).versand;
  assert.deepEqual(versand.map((s: any) => [s.status, s.abrechnung_id]), [['fehler', null], ['gesendet', null], ['gesendet', null]]);
  assert.deepEqual([versand[1].an, versand[1].fehler], ['mieter@example.org', 'Abgelehnt: zweit@example.org.'], 'Nachweis nennt nur, wen sie erreicht hat');
  assert.match(String(ok(await c('GET', `${M}/abrechnung/versand/${versand[1].id}/pdf`))), /^%PDF/);
  nein(await c('DELETE', `${M}/vertraege/${v1}`, { reason: 'x' }), /Ende eintragen/);
});
