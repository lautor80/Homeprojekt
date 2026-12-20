/**
 * Vermietung mit mehreren Häusern (20.12.2026): neben dem vermieteten Haus das eigene Wohnhaus („selbst bewohnt“) nur zur
 * Dokumentation von Verträgen, Verbräuchen und Kosten. Jede Anfrage gilt dem Haus aus dem Kopf `x-miete-haus` (ohne = erstes Haus).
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
  return async (method: string, url: string, payload?: unknown, haus?: number) => {
    const headers: Record<string, string> = { cookie, 'x-portal-request': '1' };
    if (haus) headers['x-miete-haus'] = String(haus);
    const res = await app.inject({ method: method as 'GET', url, payload: payload as object, headers });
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

test('Eigenes Wohnhaus neben dem vermieteten Haus: getrennte Daten, keine Mieter, Kosten und Verträge dokumentiert', async () => {
  const admin = client();
  assert.equal((await admin('POST', '/api/setup', { orgName: 'Haus', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' })).status, 200);
  const M = '/api/m/miete';
  const ok = (r: { status: number; body: any }) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  const fehler = (r: { status: number; body: any }, muster: RegExp) => { assert.ok(r.status >= 400, JSON.stringify(r.body)); assert.match(r.body.message, muster); };

  // bestehendes Haus = Haus 1 (vermietet), Daten ohne Kopf landen dort
  const [h1] = ok(await admin('GET', `${M}/haeuser`));
  assert.equal(h1.nutzung, 'vermietet');
  const og = ok(await admin('POST', `${M}/einheiten`, { kuerzel: 'OG', bezeichnung: 'Obergeschoss', flaeche: 60, personen: 0 })).id;
  ok(await admin('POST', `${M}/vertraege`, { einheit_id: og, name: 'Erika Mieterin', beginn: '2024-01-01', personen: 1, kondition: { kaltmiete: 600, nk_abschlag: 150 } }));
  const zMiet = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Hausstrom Mietshaus', art: 'strom' })).id;

  // weiteres Haus: selbst bewohnt, Kostenarten des ersten Hauses als Vorlage
  const h2 = ok(await admin('POST', `${M}/haeuser`, { bezeichnung: 'Unser Wohnhaus', nutzung: 'eigen', ort: 'Oberthal' })).id;
  const haeuser = ok(await admin('GET', `${M}/haeuser`));
  assert.deepEqual(haeuser.map((h: any) => [h.bezeichnung, h.nutzung]), [[h1.bezeichnung, 'vermietet'], ['Unser Wohnhaus', 'eigen']]);
  assert.equal(ok(await admin('GET', `${M}/objekt`, undefined, h2)).bezeichnung, 'Unser Wohnhaus');
  const arten1 = ok(await admin('GET', `${M}/kostenarten`));
  const arten2 = ok(await admin('GET', `${M}/kostenarten`, undefined, h2));
  assert.equal(arten2.length, arten1.length);
  assert.ok(arten2.every((a: any) => !arten1.some((b: any) => b.id === a.id)), 'eigene Kostenarten je Haus');
  assert.ok(arten2.every((a: any) => a.schluessel !== 'verbrauch' && a.zaehler_id === null));

  // getrennte Sicht: im Wohnhaus keine Wohnungen, Mieter und Zähler des Mietshauses
  assert.deepEqual(ok(await admin('GET', `${M}/einheiten`, undefined, h2)), []);
  assert.deepEqual(ok(await admin('GET', `${M}/vertraege`, undefined, h2)), []);
  assert.deepEqual(ok(await admin('GET', `${M}/zaehler`, undefined, h2)), []);

  // Zähler, Ablesungen, Versorgungsvertrag und Kosten im Wohnhaus
  const zWohn = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Wärmepumpe Wohnhaus', nummer: '1ESY123', art: 'strom' }, h2)).id;
  ok(await admin('POST', `${M}/zaehler/${zWohn}/ablesungen`, { datum: '2025-01-01', stand: 1000 }, h2));
  ok(await admin('POST', `${M}/zaehler/${zWohn}/ablesungen`, { datum: '2025-12-31', stand: 5000 }, h2));
  const strom = arten2.find((a: any) => a.bezeichnung === 'Heizstrom');
  const vertrag = ok(await admin('POST', `${M}/versorgung`, {
    zaehler_id: zWohn, kostenart_id: strom.id, anbieter: 'EnBW', tarif: 'Wärmepumpe M', beginn: '2025-01-01',
    preis: { arbeitspreis: 25, grundpreis: 10, abschlag: 100 },
  }, h2));
  assert.ok(vertrag.id);
  const vers = ok(await admin('GET', `${M}/versorgung?jahr=2025`, undefined, h2));
  assert.deepEqual(vers.zaehler.map((z: any) => z.bezeichnung), ['Wärmepumpe Wohnhaus']);
  // 4.000 kWh × 25 ct + 12 × 10 € Grundpreis
  assert.equal(vers.vertraege[0].kosten.summe, 1120);
  // seit Vertragsbeginn bis zur letzten Ablesung
  assert.deepEqual([vers.vertraege[0].seitBeginn.verbrauch, vers.vertraege[0].seitBeginn.bis], [4000, '2025-12-31']);
  assert.deepEqual(ok(await admin('GET', `${M}/versorgung?jahr=2025`)).vertraege, [], 'Mietshaus sieht den Vertrag nicht');
  // Folgevertrag: Lieferbeginn in der Zukunft, Vorgänger endet am Vortag; geplanter Jahresverbrauch je Vertrag
  const folge = ok(await admin('POST', `${M}/versorgung`, {
    zaehler_id: zWohn, anbieter: 'Tibber', beginn: '2099-01-01', verbrauch_plan: 4500, vorgaengerBeenden: true, preis: { arbeitspreis: 22, grundpreis: 8 },
  }, h2));
  assert.match(folge.vorgaenger, /EnBW endet zum 31\.12\.2098/);
  const vf = ok(await admin('GET', `${M}/versorgung?jahr=2025`, undefined, h2));
  const alt = vf.vertraege.find((x: any) => x.id === vertrag.id);
  const neu = vf.vertraege.find((x: any) => x.id === folge.id);
  assert.deepEqual([alt.status, alt.ende], ['gekuendigt', '2098-12-31']);
  assert.equal(neu.verbrauch_plan, 4500);
  assert.ok(neu.fristen.texte.some((t: string) => /Folgevertrag – Lieferbeginn am 01\.01\.2099/.test(t)), JSON.stringify(neu.fristen));
  assert.equal(vf.zaehler[0].aktuell_id, vertrag.id, 'laufend bleibt der alte Vertrag bis zum Startdatum');
  ok(await admin('DELETE', `${M}/versorgung/${folge.id}`, { reason: 'Test' }, h2));
  const gv = arten2.find((a: any) => a.bezeichnung === 'Gebäudeversicherung');
  ok(await admin('POST', `${M}/kosten`, { kostenart_id: gv.id, datum: '2025-01-15', von: '2025-01-01', bis: '2025-12-31', betrag: 480, lieferant: 'Versicherung' }, h2));
  assert.equal(ok(await admin('GET', `${M}/kosten?jahr=2025`, undefined, h2)).length, 1);
  assert.equal(ok(await admin('GET', `${M}/kosten?jahr=2025`)).length, 0);

  // Übersicht des Wohnhauses: nur Kosten (Versicherung 480 + Strom 1.120), keine Mieten
  const ue = ok(await admin('GET', `${M}/uebersicht?jahr=2025`, undefined, h2));
  assert.equal(ue.nutzung, 'eigen');
  assert.equal(Math.round(ue.monate.reduce((s: number, m: any) => s + m.kosten, 0)), 1600);
  assert.deepEqual(ue.offen, []);

  // nie über Hausgrenzen verknüpfen
  fehler(await admin('POST', `${M}/kosten`, { kostenart_id: arten1[0].id, datum: '2025-02-01', betrag: 1 }, h2), /anderen Haus/);
  fehler(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Unterzähler', art: 'strom', haupt_id: zMiet }, h2), /anderen Haus/);
  fehler(await admin('POST', `${M}/versorgung`, { zaehler_id: zMiet, anbieter: 'X', beginn: '2025-01-01' }, h2), /anderen Haus/);

  // selbst bewohnt: keine Mieter, keine Abrechnung; mit Mietern nicht auf „selbst bewohnt“ umstellbar
  const eg = ok(await admin('POST', `${M}/einheiten`, { kuerzel: 'EG', bezeichnung: 'Wohnung', flaeche: 140, personen: 3, eigennutzung: true }, h2)).id;
  fehler(await admin('POST', `${M}/vertraege`, { einheit_id: eg, name: 'X', beginn: '2025-01-01', personen: 1, kondition: { kaltmiete: 1, nk_abschlag: 1 } }, h2), /selbst bewohnt/);
  fehler(await admin('GET', `${M}/abrechnung?jahr=2025`, undefined, h2), /selbst bewohnt/);
  const o1 = ok(await admin('GET', `${M}/objekt`));
  fehler(await admin('PUT', `${M}/objekt`, { ...o1, nutzung: 'eigen' }), /Mietverhältnisse/);
  ok(await admin('GET', `${M}/abrechnung?jahr=2025`));

  // Arbeitsvorrat: Wohnhaus mit Namen und Link auf das Haus, keine Miete/Abrechnung für das Wohnhaus
  const av = ok(await admin('GET', '/api/arbeitsvorrat'));
  const aufgaben = av.gruppen.find((g: any) => g.modul === 'miete')?.aufgaben ?? [];
  assert.ok(!aufgaben.some((x: any) => /Miete offen|Nebenkostenabrechnung/.test(x.titel) && /Unser Wohnhaus/.test(x.titel)), JSON.stringify(aufgaben));

  // Import von Zählerständen ins Wohnhaus: vorhandener Zähler per Name erkannt, neuer Zähler angelegt, nichts überschrieben
  const csv = (t: string) => `data:text/csv;base64,${Buffer.from(t).toString('base64')}`;
  const v = ok(await admin('POST', `${M}/zaehler/import/vorschau`, { dateien: [
    { name: 'Wärmepumpe Wohnhaus - Zählerstände.csv', data: csv('Datum;Zählerstand;Beschreibung\n2025-12-31 08:00:00;4999;\n2026-01-31 08:00:00;5400;\n') },
    { name: 'gas sls - Zählerstände.csv', data: csv('Datum;Zählerstand;Beschreibung\n2026-01-24 14:24:05;7774,281;\n2026-02-08 14:39:01;7881,3;\n') },
  ] }, h2));
  const wp = v.importe.find((i: any) => i.name === 'Wärmepumpe Wohnhaus');
  assert.equal(wp.vorschlag, zWohn);
  assert.equal(wp.vorhanden[zWohn]['2025-12-31'], 5000);
  const gasImp = v.importe.find((i: any) => i.name === 'gas sls');
  assert.equal(gasImp.vorschlag, null);
  assert.deepEqual([gasImp.art, gasImp.masseinheit], ['gas', 'm³']);
  const imp = ok(await admin('POST', `${M}/zaehler/import`, { zaehler: [
    { zaehler_id: zWohn, bezeichnung: 'Wärmepumpe Wohnhaus', art: 'strom', masseinheit: 'kWh', ablesungen: wp.ablesungen },
    { zaehler_id: null, bezeichnung: 'Gas', art: 'gas', masseinheit: 'm³', ablesungen: gasImp.ablesungen },
  ] }, h2));
  assert.deepEqual(imp.ergebnis.map((e: any) => [e.bezeichnung, e.neu, e.uebernommen, e.vorhanden]), [['Wärmepumpe Wohnhaus', false, 1, 1], ['Gas', true, 2, 0]]);
  const zs2 = ok(await admin('GET', `${M}/zaehler`, undefined, h2));
  assert.equal(zs2.find((x: any) => x.id === zWohn).ablesungen.find((a: any) => a.datum === '2025-12-31').stand, 5000, 'nicht überschrieben');
  assert.equal(zs2.find((x: any) => x.bezeichnung === 'Gas').ablesungen.length, 2);
  fehler(await admin('POST', `${M}/zaehler/import`, { zaehler: [{ zaehler_id: zMiet, bezeichnung: 'x', art: 'strom', masseinheit: 'kWh', ablesungen: [{ datum: '2026-01-01', stand: 1 }] }] }, h2), /anderen Haus/);

  // Zähler ausblenden (bleibt mit Ständen und Vertrag erhalten) und löschen (mit Ablesungen und Verträgen), nur im eigenen Haus
  ok(await admin('POST', `${M}/zaehler/${zWohn}/aktiv`, { aktiv: false }, h2));
  assert.equal(ok(await admin('GET', `${M}/zaehler`, undefined, h2)).find((x: any) => x.id === zWohn).aktiv, false);
  const versAus = ok(await admin('GET', `${M}/versorgung?jahr=2025`, undefined, h2));
  assert.equal(versAus.zaehler.find((x: any) => x.id === zWohn).aktiv, false, 'ausgeblendet, aber für „Ausgeblendete anzeigen“ geliefert');
  assert.equal(versAus.vertraege.length, 1);
  fehler(await admin('POST', `${M}/zaehler/${zMiet}/aktiv`, { aktiv: false }, h2), /anderen Haus/);
  fehler(await admin('DELETE', `${M}/zaehler/${zMiet}`, { reason: 'x' }, h2), /anderen Haus/);
  fehler(await admin('DELETE', `${M}/versorgung/${vertrag.id}`, { reason: 'x' }), /nicht gefunden/);
  const zUnter = ok(await admin('POST', `${M}/zaehler`, { bezeichnung: 'Wallbox', art: 'strom', haupt_id: zWohn }, h2)).id;
  fehler(await admin('DELETE', `${M}/zaehler/${zWohn}`, { reason: 'x' }, h2), /Hinter dem Zähler liegen „Wallbox“/);
  ok(await admin('DELETE', `${M}/zaehler/${zUnter}`, { reason: 'Test' }, h2));
  await sql`update miete.kostenarten set zaehler_id = ${zMiet} where id = ${arten1[0].id}`;
  fehler(await admin('DELETE', `${M}/zaehler/${zMiet}`, { reason: 'x' }), /verteilt nach diesem Zähler/);
  await sql`update miete.kostenarten set zaehler_id = null where id = ${arten1[0].id}`;
  fehler(await admin('DELETE', `${M}/zaehler/${zWohn}`, {}, h2), /reason/);
  const weg = ok(await admin('DELETE', `${M}/zaehler/${zWohn}`, { reason: 'Zähler doppelt angelegt' }, h2));
  assert.deepEqual(weg, { ablesungen: 3, vertraege: 1 });
  assert.deepEqual(ok(await admin('GET', `${M}/zaehler`, undefined, h2)).map((x: any) => x.bezeichnung), ['Gas']);
  assert.deepEqual(ok(await admin('GET', `${M}/versorgung?jahr=2025`, undefined, h2)).vertraege, []);
  assert.equal((await sql`select count(*)::int as n from miete.ablesungen where zaehler_id = ${zWohn}`)[0].n, 0);

  // Gas: Zähler in m³, Preis je kWh – Umrechnung mit Brennwert × Zustandszahl
  const gasZ = zs2.find((x: any) => x.bezeichnung === 'Gas');
  ok(await admin('PUT', `${M}/zaehler/${gasZ.id}`, { bezeichnung: 'Gas', art: 'gas', masseinheit: 'm³', aktiv: true, brennwert: 11.2, zustandszahl: 0.95 }, h2));
  const gz = ok(await admin('GET', `${M}/zaehler`, undefined, h2)).find((x: any) => x.id === gasZ.id);
  assert.deepEqual([gz.brennwert, gz.zustandszahl], [11.2, 0.95]);
  ok(await admin('POST', `${M}/versorgung`, { zaehler_id: gasZ.id, anbieter: 'Gaswerk', beginn: '2026-01-01', preis: { arbeitspreis: 10, grundpreis: 0 } }, h2));
  const vg = ok(await admin('GET', `${M}/versorgung?jahr=2026`, undefined, h2));
  const gk = vg.zaehler.find((x: any) => x.id === gasZ.id);
  assert.equal(gk.masseinheit, 'kWh');
  assert.equal(Math.round(gk.umrechnung.faktor * 1000), 10640);
  assert.equal(gk.umrechnung.einheit, 'm³');
  // Verbrauch und Kosten in kWh = m³ × 10,64 (ohne Brennwert/Zustandszahl: Zählerstand direkt)
  const gv2 = vg.vertraege.find((x: any) => x.zaehler_id === gasZ.id);
  ok(await admin('PUT', `${M}/zaehler/${gasZ.id}`, { bezeichnung: 'Gas', art: 'gas', masseinheit: 'm³', aktiv: true }, h2));
  const ohne = ok(await admin('GET', `${M}/versorgung?jahr=2026`, undefined, h2));
  assert.equal(ohne.zaehler.find((x: any) => x.id === gasZ.id).umrechnung, null);
  const gv0 = ohne.vertraege.find((x: any) => x.zaehler_id === gasZ.id);
  assert.ok(Math.abs(gv2.kosten.verbrauch / gv0.kosten.verbrauch - 10.64) < 0.001, `${gv2.kosten.verbrauch} / ${gv0.kosten.verbrauch}`);
  assert.ok(Math.abs(gv2.kosten.summe - gv2.kosten.verbrauch * 0.1) < 0.02);
  // seit Vertragsbeginn (01.01.2026) bis zur letzten Ablesung 08.02.2026, mit Umrechnung: Anteil ab 01.01. geschätzt, also nur Plausibilität
  assert.equal(gv2.seitBeginn.bis, '2026-02-08');
  assert.ok(Math.abs(gv0.seitBeginn.verbrauch * 10.64 - gv2.seitBeginn.verbrauch) < 0.01);

  // unbekanntes Haus: Fehler statt stiller Wechsel
  fehler(await admin('GET', `${M}/zaehler`, undefined, 999), /gibt es nicht mehr/);

  // Löschen: nur leere Häuser, das letzte bleibt
  fehler(await admin('DELETE', `${M}/haeuser/${h2}`, { reason: 'Test' }), /Wohnungen, Zähler, Kosten oder Zugriffe/);
  const h3 = ok(await admin('POST', `${M}/haeuser`, { bezeichnung: 'Ferienwohnung', nutzung: 'vermietet' })).id;
  ok(await admin('DELETE', `${M}/haeuser/${h3}`, { reason: 'versehentlich angelegt' }));
  assert.equal(ok(await admin('GET', `${M}/haeuser`)).length, 2);
});
