/**
 * Einnahmen und Ausgaben in Präsentationen und Folien (Datenbank): Katalog mit den neuen Schlüsseln, Werte wie
 * GET /finanz/uebersicht, Folien mit FIN_GELDKARTE und FIN_TOP5 (Voransicht und PowerPoint), Sammelkorb, ohne Leserecht
 * der App kein Zugriff (nicht im Katalog, Hinweis statt Werten), Funktionsschalter tco.finanz.praesentation.
 *
 * Eigene Testdaten: Konten 1291/1292 (Geld), 8901–8906 (Einnahmen), 7901/7902 (Ausgaben), Jahre 2094/2095.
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
const { lesen, folienPfade } = await import('../../modules/tco/server/praesentation/pptx.js');

let app: Awaited<ReturnType<typeof buildApp>>;
function client() {
  let cookie = '';
  return async (method: string, p: string, payload?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url: p, payload: payload as object, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'];
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
}
const admin = client();
const V = '/api/m/tco/vorstand';
const P = '/api/m/tco/praesentation';
const KPIS = ['FIN_EINNAHMEN', 'FIN_AUSGABEN', 'FIN_GEWINN_JAHR', 'FIN_GELDBESTAND', 'FIN_GELD_AB', 'FIN_GELD_DELTA', 'FIN_LIQUIDITAET', 'FIN_OFFEN', 'FIN_FORDERUNG', 'FIN_KREDIT',
  ...['E', 'A'].flatMap((a) => [1, 2, 3, 4, 5].map((i) => `FIN_TOP_${a}${i}`))];
const TABELLEN = ['FIN_GELDKARTE', 'FIN_TOP5', 'FIN_TOP5_EIN', 'FIN_TOP5_AUS'];
const zahl = (v: number) => v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function benutzer(name: string, rechte: string[]) {
  const r = await admin('POST', '/api/admin/roles', { id: name.toUpperCase(), name, permissions: rechte });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await admin('POST', '/api/admin/users', { username: name, displayName: name, password: 'start-passwort', roles: [name.toUpperCase()] })).status, 200);
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}

let nr = 0;
/** Buchung Erlös/Aufwand gegen ein Geldkonto (beide Seiten) */
async function buchen(jahr: number, monat: number, konto: string, betrag: number, geld = '1291') {
  const id = `FF-${++nr}`;
  const datum = `${jahr}-${String(monat).padStart(2, '0')}-15`;
  const einnahme = konto.startsWith('8');
  await sql`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, gkonto, soll, haben) values
    (${id}, ${konto}, 1, ${jahr}, ${monat}, ${datum}, 'Test', ${betrag}, ${geld}, ${einnahme ? 0 : betrag}, ${einnahme ? betrag : 0}),
    (${id}, ${geld}, 2, ${jahr}, ${monat}, ${datum}, 'Test', ${betrag}, ${konto}, ${einnahme ? betrag : 0}, ${einnahme ? 0 : betrag})`;
}

let tid = 0;
before(async () => {
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false });
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.fikonten (konto, name) values ('1291', 'Testbank FF'), ('1292', 'Testkasse FF'),
    ('8901', 'Beiträge FF'), ('8902', 'Spenden FF'), ('8903', 'Kurse FF'), ('8904', 'Hallenmiete FF'), ('8905', 'Zinsen FF'), ('8906', 'Sonstiges FF'),
    ('7901', 'Energie FF'), ('7902', 'Material FF')`;
  await sql`insert into tco.fibankab (jahr, konto, anfangsbestand) values (2095, '1291', 5000), (2095, '1292', 100)`;
  // 2095: Einnahmen 5.060, Ausgaben 1.500 (Kasse: 150 Material)
  for (const [k, b] of [['8901', 1000], ['8902', 3000], ['8903', 200], ['8904', 800], ['8905', 50], ['8906', 10], ['7901', 1200]] as const) await buchen(2095, 3, k, b);
  await buchen(2095, 5, '7902', 150, '1292');
  await buchen(2095, 6, '7902', 150);
  // 2094: Vorjahr
  for (const [k, b] of [['8901', 500], ['8903', 400], ['8904', 800], ['8905', 10], ['7901', 1000], ['7902', 600]] as const) await buchen(2094, 4, k, b);
  // Sitzung 2095 mit TOP für die Folien
  const r = await admin('POST', `${V}/sitzungen`, { titel: 'Finanz-Sitzung', art: 'VORSTAND', datum: '2095-11-01', vorlage: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await admin('POST', `${V}/sitzungen/${r.body.id}/tops`, { titel: 'Finanzen', status: 'OFFEN' });
  tid = (await admin('GET', `${V}/sitzungen/${r.body.id}`)).body.tops[0].id;
});
after(async () => { await app?.close(); await sql.end(); });

const bereich = (body: { bereiche: { z: string }[] }, z: string) => body.bereiche.find((b) => b.z === z) as Record<string, any>;

test('Katalog: neue Kennzahlen und Tabellen im Bereich „Einnahmen und Ausgaben“', async () => {
  const r = await admin('GET', `${P}/katalog?jahr=2095`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const kpis = r.body.kpis.filter((k: { bereich: string }) => k.bereich === 'Einnahmen und Ausgaben').map((k: { key: string }) => k.key);
  assert.deepEqual(kpis, KPIS);
  const tab = r.body.tabellen.filter((k: { bereich: string }) => k.bereich === 'Einnahmen und Ausgaben').map((k: { key: string }) => k.key);
  assert.deepEqual(tab, TABELLEN);
  // bestehende Schlüssel bleiben (keine doppelte Bedeutung)
  assert.ok(r.body.kpis.some((k: { key: string; bereich: string }) => k.key === 'FIN_GEWINN' && k.bereich === 'Finanzen'));
  // auch im Katalog der Folien
  const f = await admin('GET', `${V}/folien/katalog?jahr=2095`);
  assert.equal(f.status, 200, JSON.stringify(f.body));
  assert.ok(f.body.tabellen.some((k: { key: string }) => k.key === 'FIN_GELDKARTE'));
});

test('Kennzahlen auf der Folie: genau die Werte von /finanz/uebersicht', async () => {
  const u = (await admin('GET', '/api/m/tco/finanz/uebersicht?jahr=2095')).body;
  assert.equal(u.ergebnis.einnahmen, 5060);
  assert.equal(u.ergebnis.ausgaben, 1500);
  const folie = { layout: 'L03', titel: 'Finanzen', bereiche: ['FIN_EINNAHMEN', 'FIN_AUSGABEN', 'FIN_GEWINN_JAHR', 'FIN_GELDBESTAND'].map((s, i) => ({ z: 'ABCD'[i], typ: 'KENNZAHL', schluessel: s })) };
  let r = await admin('POST', `${V}/folien/voransicht`, { top_id: tid, folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.hinweise.filter((h: string) => !/Bereich E/.test(h)), []);
  const a = bereich(r.body, 'A').kpi, b = bereich(r.body, 'B').kpi, c = bereich(r.body, 'C').kpi, d = bereich(r.body, 'D').kpi;
  assert.equal(a.value, zahl(u.ergebnis.einnahmen));
  assert.equal(a.title, 'Einnahmen');
  assert.equal(a.state, 'Positive');
  assert.equal(a.unit, '€');
  assert.equal(a.delta, `(+${zahl(5060 - 1710)} € zu 2094)`);
  assert.equal(b.value, zahl(u.ergebnis.ausgaben));
  assert.equal(b.state, 'Critical');
  assert.equal(c.value, zahl(u.ergebnis.gewinn));
  assert.equal(c.subtitle, 'Einnahmen − Ausgaben 2095');
  assert.equal(d.value, zahl(u.ergebnis.geld_eb));
  assert.equal(d.details, `Veränderung ${zahl(u.ergebnis.geld_delta)} €`);
  assert.equal(u.ergebnis.geld_eb, 5000 + 100 + 5060 - 1500);

  // Große Zahl (L13): Liquidität mit Stand
  r = await admin('POST', `${V}/folien/voransicht`, { top_id: tid, folie: { layout: 'L13', titel: 'Liquidität', bereiche: [{ z: 'A', typ: 'ZAHL', schluessel: 'FIN_LIQUIDITAET' }] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const z = bereich(r.body, 'A').zahl;
  assert.equal(z.value, zahl(u.liquiditaet.liquiditaet));
  assert.equal(z.subtitle, `Stand ${String(u.liquiditaet.monat).padStart(2, '0')}/${u.liquiditaet.jahr}`);
});

test('Folie mit FIN_GELDKARTE und FIN_TOP5: Voransicht mit Zeilenstilen, PowerPoint herunterladen', async () => {
  const u = (await admin('GET', '/api/m/tco/finanz/uebersicht?jahr=2095')).body;
  const karte = { layout: 'L08', titel: 'Geldbestände', bereiche: [{ z: 'A', typ: 'TABELLE', schluessel: 'FIN_GELDKARTE' }] };
  let r = await admin('POST', `${V}/folien/voransicht`, { top_id: tid, folie: karte });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const t = bereich(r.body, 'A').tabelle;
  assert.equal(t.titel, 'Kontostände Geldkonten');
  assert.equal(t.ohneKopf, true);
  assert.equal(t.karte, true);
  const zeile = (anfang: string) => t.zeilen.findIndex((x: string[]) => x[0].startsWith(anfang));
  assert.deepEqual(t.zeilen[zeile('1291')], ['1291 Testbank FF', `${zahl(u.geldkonten[0].endbestand)} €`]);
  assert.equal(t.stile[zeile('1292')].zellen[1].farbe, 'BB0000', 'Kasse negativ rot');
  assert.deepEqual(t.zeilen[zeile('Gesamt')], ['Gesamt', `${zahl(u.ergebnis.geld_eb)} €`]);
  assert.equal(t.stile[zeile('Gesamt')].fett, true);
  assert.deepEqual(t.zeilen[zeile('Liquidität')], [`Liquidität 12/2095`, `${zahl(u.liquiditaet.liquiditaet)} €`]);
  assert.equal(t.zeilen[zeile('Anfangsbestand')][0], `Anfangsbestand 2095: ${zahl(u.ergebnis.geld_ab)} €`);

  r = await admin('POST', `${V}/folien/pptx`, { top_id: tid, folie: karte });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let pp = lesen(Buffer.from(r.body.datei, 'base64'));
  assert.equal(folienPfade(pp).length, 1);
  let xml = pp.get(folienPfade(pp)[0])!.toString('utf8');
  assert.match(xml, /Kontostände Geldkonten/);
  assert.match(xml, /1291 Testbank FF/);
  assert.match(xml, /gridSpan="2"/);
  assert.match(xml, /algn="r"/);
  assert.match(xml, /BB0000/);
  assert.ok(!/>Konto</.test(xml), 'ohne Kopfzeile');

  const top = { layout: 'L08', titel: 'Top 5', bereiche: [{ z: 'A', typ: 'TABELLE', schluessel: 'FIN_TOP5' }] };
  r = await admin('POST', `${V}/folien/voransicht`, { top_id: tid, folie: top });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const t5 = bereich(r.body, 'A').tabelle;
  assert.deepEqual(t5.kopf, ['Konto', 'Bezeichnung', '2095', '2094', 'Veränderung €', 'Veränderung %']);
  assert.deepEqual(t5.zeilen.map((x: string[]) => x[0]), ['Einnahmen', '8902', '8901', '8904', '8903', '8905', 'Ausgaben', '7901', '7902']);
  assert.deepEqual(t5.zeilen[1].slice(2), ['3.000,00 €', '0,00 €', '+3.000,00 €', 'neu']);
  assert.deepEqual(t5.zeilen[2].slice(2), ['1.000,00 €', '500,00 €', '+500,00 €', '+100,0 %']);
  assert.deepEqual(t5.zeilen[8].slice(2), ['300,00 €', '600,00 €', '−300,00 €', '−50,0 %']);
  assert.equal(t5.stile[7].zellen[4].farbe, 'BB0000', 'mehr Ausgaben rot');
  assert.equal(t5.stile[8].zellen[4].farbe, '188918', 'weniger Ausgaben grün');
  // gleiche Werte wie die Konten der App
  const k8901 = u.einnahmen.find((k: { konto: string }) => k.konto === '8901');
  assert.deepEqual([k8901.wert, k8901.wert_vj], [1000, 500]);

  r = await admin('POST', `${V}/folien/pptx`, { top_id: tid, folie: top });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  pp = lesen(Buffer.from(r.body.datei, 'base64'));
  xml = pp.get(folienPfade(pp)[0])!.toString('utf8');
  assert.match(xml, /Spenden FF/);
  assert.match(xml, /\+100,0 %/);
  assert.ok(!/Sonstiges FF/.test(xml), 'nur die fünf größten');

  // Sammelkorb: Kennzahl + Karte + Top 5 → Titel, Kacheln, 2 Tabellen, Schluss
  r = await admin('PUT', `${P}/korb`, [{ art: 'KPI', schluessel: 'FIN_EINNAHMEN' }, { art: 'TABELLE', schluessel: 'FIN_GELDKARTE' }, { art: 'TABELLE', schluessel: 'FIN_TOP5_AUS' }]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await admin('POST', `${P}/korb/erzeugen`, { jahr: 2095 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.folien, 5);
  pp = lesen(Buffer.from(r.body.datei, 'base64'));
  const alle = folienPfade(pp).map((p) => pp.get(p)!.toString('utf8')).join('');
  assert.match(alle, /1291 Testbank FF/);
  assert.match(alle, /Energie FF/);
  assert.match(alle, new RegExp(zahl(5060).replace('.', '\\.')));
});

test('ohne Leserecht der App: nicht im Katalog, Hinweis statt Werten, kein Zugriff auf /finanz', async () => {
  const vs = await benutzer('ffvs', ['tco.dashboard:display', 'tco.praesentation:display', 'tco.vorstand:display', 'tco.vorstand:folie']);
  let r = await vs('GET', '/api/m/tco/finanz/uebersicht?jahr=2095');
  assert.equal(r.status, 403);
  r = await vs('GET', `${P}/katalog?jahr=2095`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const keys = JSON.stringify([r.body.kpis, r.body.tabellen]);
  for (const k of [...KPIS, ...TABELLEN]) assert.ok(!keys.includes(`"${k}"`), k);
  r = await vs('GET', `${V}/folien/katalog?jahr=2095`);
  assert.ok(!JSON.stringify(r.body.tabellen).includes('FIN_GELDKARTE'));

  const folie = { layout: 'L23', titel: 'Finanzen', bereiche: [{ z: 'A', typ: 'TABELLE', schluessel: 'FIN_GELDKARTE' }, { z: 'B', typ: 'KENNZAHL', schluessel: 'FIN_EINNAHMEN' }] };
  r = await vs('POST', `${V}/folien/voransicht`, { top_id: tid, folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(bereich(r.body, 'B').kpi.value, '–');
  assert.match(bereich(r.body, 'B').kpi.subtitle, /Keine Berechtigung/);
  assert.deepEqual(bereich(r.body, 'A').tabelle.zeilen, [['Keine Berechtigung für „Einnahmen und Ausgaben“']]);
  assert.ok(!JSON.stringify(r.body).includes('Testbank'));
  r = await vs('POST', `${V}/folien/pptx`, { top_id: tid, folie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const pp = lesen(Buffer.from(r.body.datei, 'base64'));
  assert.ok(!pp.get(folienPfade(pp)[0])!.toString('utf8').includes('Testbank'));
});

test('Funktionsschalter tco.finanz.praesentation: abgeschaltet keine Schlüssel', async () => {
  assert.equal((await admin('PUT', '/api/funktionen', { id: 'tco.finanz.praesentation', aktiv: false })).status, 200);
  try {
    let r = await admin('GET', `${P}/katalog?jahr=2095`);
    const keys = JSON.stringify([r.body.kpis, r.body.tabellen]);
    for (const k of [...KPIS, ...TABELLEN]) assert.ok(!keys.includes(`"${k}"`), k);
    r = await admin('POST', `${V}/folien/voransicht`, { top_id: tid, folie: { layout: 'L08', titel: 'x', bereiche: [{ z: 'A', typ: 'TABELLE', schluessel: 'FIN_TOP5' }] } });
    assert.ok(r.body.hinweise.includes('Bereich A: Tabelle FIN_TOP5 gibt es nicht.'), JSON.stringify(r.body.hinweise));
    // die App selbst bleibt nutzbar
    assert.equal((await admin('GET', '/api/m/tco/finanz/uebersicht?jahr=2095')).status, 200);
  } finally {
    assert.equal((await admin('PUT', '/api/funktionen', { id: 'tco.finanz.praesentation', aktiv: true })).status, 200);
  }
});
