/**
 * Versorgungsverträge (Modul miete) gegen eine echte Test-Datenbank: Vertrag mit Preisen anlegen, ein Vertrag je Zähler,
 * Wechsel mit Beenden des Vorgängers, Auswertung (Kosten, letzte zwölf Monate, Hochrechnung, Tarifvergleich), direkte
 * Übernahme in die Nebenkostenabrechnung (ersetzt Belege der Kostenart), Rechte, Arbeitsvorrat. Paperless läuft in der CI
 * nicht – geprüft wird nur die klare Meldung.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder Datenbankname enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'miete';

const { sql } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { activeModules } = await import('../src/modules.js');
const { buildApp } = await import('../src/app.js');

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;

function client() {
  let cookie = '';
  return async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    let body: any = null;
    try { body = res.body ? JSON.parse(res.body) : null; } catch { body = res.body; }
    return { status: res.statusCode, body };
  };
}

const ALLE = ['tco', 'transport', 'beispiel', 'miete', 'core'];
before(async () => {
  await sql.unsafe(`${ALLE.map((s) => `drop schema if exists ${s} cascade;`).join(' ')} drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
});
after(async () => {
  await app.close();
  await sql.unsafe('drop schema if exists miete cascade');
  await sql.end();
});

test('Versorgungsverträge: anlegen, wechseln, auswerten und direkt in die Nebenkosten übernehmen', async () => {
  const admin = client();
  assert.equal((await admin('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' })).status, 200);
  const M = '/api/m/miete';
  const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };

  const eg = ok(await admin('POST', `${M}/einheiten`, { kuerzel: 'EG', bezeichnung: 'Erdgeschoss', flaeche: 100, personen: 2 })).id;
  ok(await admin('POST', `${M}/vertraege`, { einheit_id: eg, name: 'Mieter EG', beginn: '2025-01-01', personen: 2, kondition: { kaltmiete: 700, nk_abschlag: 150 } }));
  const wp = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Wärmepumpe', nummer: '1EMH0016223350', art: 'strom' })).id;
  // 10 kWh je Tag
  for (const [d, s] of [['2024-12-31', 1000], ['2025-12-31', 4650], ['2026-06-30', 6460]] as const) ok(await admin('POST', `${M}/zaehler/${wp}/ablesungen`, { datum: d, stand: s }));
  const arten = ok(await admin('GET', `${M}/kostenarten`));
  const heiz = arten.find((a: any) => a.bezeichnung === 'Heizstrom');
  ok(await admin('PUT', `${M}/kostenarten/${heiz.id}`, { ...heiz, zaehler_id: wp }));

  // Versorger-Jahresrechnung 2025 als Beleg: wird im Vertragszeitraum durch die Vertragskosten ersetzt
  ok(await admin('POST', `${M}/kosten`, { kostenart_id: heiz.id, datum: '2025-12-31', von: '2025-01-01', bis: '2025-12-31', betrag: 999, lieferant: 'Süwag' }));

  // Vertrag Süwag ab 01.07.2025 – Kostenart wird aus dem Zähler vorgeschlagen
  const s = ok(await admin('POST', `${M}/versorgung`, { zaehler_id: wp, anbieter: 'Süwag', tarif: 'SmartLine Wärmepumpe', beginn: '2025-07-01', mindestlaufzeit_monate: 12, frist_wert: 1, frist_einheit: 'monate',
    preis: { arbeitspreis: 30, grundpreis: 10, abschlag: 120 } }));
  // Preiserhöhung zum 01.02.2027 → Sonderkündigung
  ok(await admin('POST', `${M}/versorgung/${s.id}/preise`, { gueltig_ab: '2027-02-01', arbeitspreis: 36, grundpreis: 12, abschlag: 150 }));

  let d = ok(await admin('GET', `${M}/versorgung?jahr=2025`));
  let v = d.vertraege.find((x: any) => x.id === s.id);
  assert.equal(v.kostenart_id, heiz.id, 'Kostenart aus dem Hauptzähler vorgeschlagen');
  assert.equal(v.kosten.verbrauch, 1840);
  assert.equal(v.kosten.summe, Math.round((1840 * 0.3 + 60) * 100) / 100);
  assert.ok(v.fristen.sonderkuendigung, 'Preiserhöhung erkannt');
  const z = d.zaehler.find((x: any) => x.id === wp);
  assert.equal(Math.round(z.verbrauch12.verbrauch), 3650);
  assert.equal(z.aktuell_id, s.id);

  // App „Zähler“: derselbe Trend je Zähler, ohne Verträge und Preise
  const tr = ok(await admin('GET', `${M}/zaehler/trends?jahr=2026`));
  const t26 = tr.zaehler.find((x: any) => x.id === wp);
  assert.deepEqual(Object.keys(t26).sort(), ['id', 'masseinheit', 'trend']);
  assert.deepEqual(t26.trend, ok(await admin('GET', `${M}/versorgung?jahr=2026`)).zaehler.find((x: any) => x.id === wp).trend);
  assert.deepEqual([t26.trend.erwartetAus, Math.round(t26.trend.erwartet), Math.round(t26.trend.ist)], ['vorjahr', 3650, 1810]);

  // Nebenkostenabrechnung 2025: Heizstrom = Beleg 01.01.–30.06. anteilig + Vertragskosten 01.07.–31.12.
  const abr = ok(await admin('GET', `${M}/abrechnung?jahr=2025`));
  const pos = abr.verteilung.positionen.find((p: any) => p.kostenart_id === heiz.id);
  assert.equal(pos.gesamt, Math.round((999 * 181 / 365 + v.kosten.summe) * 100) / 100);

  // Laufende Kosten: Vertrag je Monat (Juli–Dezember), Versorger-Jahresrechnung zählt nur noch für Januar–Juni
  const lk = ok(await admin('GET', `${M}/kosten/versorgung?jahr=2025`));
  assert.deepEqual(lk.zeilen.map((x: any) => x.monat), ['2025-07-01', '2025-08-01', '2025-09-01', '2025-10-01', '2025-11-01', '2025-12-01']);
  assert.equal(Math.round(lk.zeilen.reduce((s2: number, x: any) => s2 + x.betrag, 0) * 100) / 100, v.kosten.summe);
  assert.ok(lk.zeilen.every((x: any) => !x.geschaetzt && x.kostenart === 'Heizstrom'));
  const beleg = ok(await admin('GET', `${M}/kosten?jahr=2025`)).find((x: any) => x.betrag === 999);
  assert.equal(lk.ersetzt[beleg.id].rest, Math.round(999 * 181 / 365 * 100) / 100);

  // ein Vertrag je Zähler: überschneidender Vertrag wird abgelehnt …
  const neu = { zaehler_id: wp, anbieter: 'EnBW', tarif: 'EnBW Strom Wärmepumpe M', beginn: '2027-02-01', mindestlaufzeit_monate: 12, frist_wert: 4, frist_einheit: 'wochen', bonus: 196.66,
    preis: { arbeitspreis: 26.08, grundpreis: 8.03, abschlag: 130 } };
  const abgelehnt = await admin('POST', `${M}/versorgung`, neu);
  assert.equal(abgelehnt.status, 400);
  assert.match(abgelehnt.body.message ?? abgelehnt.body.error ?? JSON.stringify(abgelehnt.body), /Ein Vertrag je Zähler/);
  // … mit „Vorgänger beenden“ endet Süwag am 31.01.2027
  const e = ok(await admin('POST', `${M}/versorgung`, { ...neu, vorgaengerBeenden: true }));
  assert.match(e.vorgaenger, /Süwag endet zum 31\.01\.2027/);
  // Angebot darf sich überschneiden und erscheint im Tarifvergleich
  ok(await admin('POST', `${M}/versorgung`, { zaehler_id: wp, status: 'angebot', anbieter: 'Billig mit Vorkasse', beginn: '2027-02-01', vorkasse: true, preis: { arbeitspreis: 20, grundpreis: 5 } }));
  d = ok(await admin('GET', `${M}/versorgung?jahr=2027`));
  v = d.vertraege.find((x: any) => x.id === s.id);
  assert.deepEqual([v.ende, v.status], ['2027-01-31', 'gekuendigt']);
  const angebot = d.vertraege.find((x: any) => x.status === 'angebot');
  assert.equal(angebot.kostenart_id, null, 'Angebote gehen nicht in die Nebenkosten');
  assert.ok(d.zaehler[0].vergleich.some((x: any) => x.vorkasse), 'Vorkasse-Angebot im Vergleich (Oberfläche blendet es aus)');

  // Auslesen: kein PDF → klare Meldung; Anlagen ohne Paperless → klare Meldung
  const r = ok(await admin('POST', `${M}/versorgung/auslesen`, { name: 'x.txt', data: `data:text/plain;base64,${Buffer.from('hallo').toString('base64')}` }));
  assert.equal(r.erkannt, null);
  const pl = await admin('POST', `${M}/versorgung/${e.id}/anlagen`, { dateien: [{ name: 'a.pdf', data: `data:application/pdf;base64,${Buffer.from('%PDF-1.4').toString('base64')}` }] });
  assert.equal(pl.status, 400);
  assert.match(JSON.stringify(pl.body), /Paperless ist für die Vermietung nicht eingerichtet/);
  ok(await admin('POST', `${M}/versorgung/${e.id}/links`, { url: 'https://www.enbw.com/', bezeichnung: 'Kundenportal' }));
  d = ok(await admin('GET', `${M}/versorgung?jahr=2027`));
  assert.equal(d.vertraege.find((x: any) => x.id === e.id).anlagen.length, 1);

  // Online-Zugang: Adresse (ohne Schema → https://), Benutzer, Passwort nur auf Abruf, nie in der Liste, im Änderungsbeleg maskiert
  const mitZugang = { ...neu, anbieter: 'EnBW', beginn: '2027-02-01', zugang_url: 'www.enbw.com/kundenportal', zugang_benutzer: 'kunde@example.org', zugang_passwort: 'Geheim!42' };
  delete (mitZugang as any).preis;
  ok(await admin('PUT', `${M}/versorgung/${e.id}`, mitZugang));
  d = ok(await admin('GET', `${M}/versorgung?jahr=2027`));
  let ez = d.vertraege.find((x: any) => x.id === e.id);
  assert.deepEqual([ez.zugang_url, ez.zugang_benutzer, ez.zugang_passwort_gesetzt], ['https://www.enbw.com/kundenportal', 'kunde@example.org', true]);
  assert.ok(!JSON.stringify(d).includes('Geheim!42'), 'Passwort nie in der Liste');
  assert.equal(ok(await admin('GET', `${M}/versorgung/${e.id}/zugang`)).passwort, 'Geheim!42');
  const belege = await sql`select * from core.change_item`;
  assert.ok(!JSON.stringify(belege).includes('Geheim!42'), 'Passwort im Änderungsbeleg maskiert');
  // ohne Passwort im Body bleibt es unverändert, leer löscht es
  const { zugang_passwort: _pw, ...ohnePasswort } = mitZugang;
  ok(await admin('PUT', `${M}/versorgung/${e.id}`, ohnePasswort));
  assert.equal(ok(await admin('GET', `${M}/versorgung/${e.id}/zugang`)).passwort, 'Geheim!42');
  ok(await admin('PUT', `${M}/versorgung/${e.id}`, { ...mitZugang, zugang_passwort: '' }));
  ez = ok(await admin('GET', `${M}/versorgung?jahr=2027`)).vertraege.find((x: any) => x.id === e.id);
  assert.equal(ez.zugang_passwort_gesetzt, false);
  assert.equal((await admin('PUT', `${M}/versorgung/${e.id}`, { ...mitZugang, zugang_url: 'ftp://x' })).status, 400);

  // Lieferbeginn verschieben: der erste Preis wandert mit; Preis samt „Gültig ab“ ändern, doppelter Stichtag abgelehnt
  ok(await admin('PUT', `${M}/versorgung/${e.id}`, { ...ohnePasswort, beginn: '2027-03-01' }));
  ez = ok(await admin('GET', `${M}/versorgung?jahr=2027`)).vertraege.find((x: any) => x.id === e.id);
  assert.deepEqual(ez.preise.map((x: any) => x.gueltig_ab), ['2027-03-01']);
  ok(await admin('POST', `${M}/versorgung/${e.id}/preise`, { gueltig_ab: '2027-06-01', arbeitspreis: 28, grundpreis: 9, abschlag: 130 }));
  ez = ok(await admin('GET', `${M}/versorgung?jahr=2027`)).vertraege.find((x: any) => x.id === e.id);
  const juni = ez.preise.find((x: any) => x.gueltig_ab === '2027-06-01');
  ok(await admin('PUT', `${M}/versorgung/preise/${juni.id}`, { gueltig_ab: '2027-05-01', arbeitspreis: 27.5, grundpreis: 9, abschlag: 130 }));
  ez = ok(await admin('GET', `${M}/versorgung?jahr=2027`)).vertraege.find((x: any) => x.id === e.id);
  assert.deepEqual(ez.preise.map((x: any) => [x.gueltig_ab, x.arbeitspreis]).sort(), [['2027-03-01', 26.08], ['2027-05-01', 27.5]]);
  assert.equal((await admin('PUT', `${M}/versorgung/preise/${juni.id}`, { gueltig_ab: '2027-03-01', arbeitspreis: 27.5, grundpreis: 9 })).status, 400);

  // Arbeitsvorrat läuft mit den Prüfungen der Versorgungsverträge durch
  ok(await admin('GET', '/api/arbeitsvorrat'));

  // Löschen nur mit Begründung
  assert.equal((await admin('DELETE', `${M}/versorgung/${angebot.id}`, {})).status, 400);
  ok(await admin('DELETE', `${M}/versorgung/${angebot.id}`, { reason: 'Test' }));
});
