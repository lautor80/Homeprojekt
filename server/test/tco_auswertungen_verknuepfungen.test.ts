/**
 * Auswertungen über verknüpfte Tabellen (#656): Pfade über mehrere Verknüpfungen „gehört zu“, Verknüpfungen über fachliche
 * Schlüssel (nur eindeutige Ziele), Rechte auf jeder Tabelle des Pfads.
 *
 * Eigene Testdaten: Mitglieder VK-01 … VK-06, Hallenrechnungen 2094_9xx.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Definition, Quelle, Spalte } from '../../modules/tco/server/werte/modell.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url.split('/').pop() ?? '')) throw new Error('TEST_DATABASE_URL fehlt oder enthält nicht "test".');
process.env.DATABASE_URL = url;
process.env.PORTAL_MODULES = 'tco';
const { abfrageBauen, AbfrageFehler } = await import('../../modules/tco/server/werte/abfrage.js');
const { schluesselVerknuepfungen } = await import('../../modules/tco/server/werte/verzeichnis.js');

// ---------------------------------------------------------------- ohne Datenbank
const sp = (name: string, typ: Spalte['typ']): Spalte => ({ name, typ, text: name, gesperrt: false, immerGesperrt: false });
const quelle = (tabelle: string, spalten: Spalte[], verknuepfungen: Quelle['verknuepfungen'] = [], x: Partial<Quelle> = {}): Quelle => ({
  tabelle, name: tabelle, beschreibung: '', freigegeben: true, leserecht: `tco.${tabelle}:display`, person: null, zeitfeld: null, bisfeld: null,
  bekannt: true, spalten, verknuepfungen, ...x,
});
const BUCHUNG = quelle('fibuchungen', [sp('konto', 'TEXT'), sp('betrag', 'ZAHL'), sp('datum', 'DATUM')], [{ feld: 'konto', tabelle: 'fikonten', ziel: 'konto', herkunft: 'BEKANNT' }]);
const KONTO = quelle('fikonten', [sp('konto', 'TEXT'), sp('name', 'TEXT'), sp('bereich', 'TEXT')], [{ feld: 'bereich', tabelle: 'bereiche', ziel: 'id', herkunft: 'SCHLUESSEL' }]);
const BEREICH = quelle('bereiche', [sp('id', 'TEXT'), sp('name', 'TEXT'), sp('art', 'TEXT')], [{ feld: 'art', tabelle: 'arten', ziel: 'art', herkunft: 'FK' }]);
const ART = quelle('arten', [sp('art', 'TEXT'), sp('text', 'TEXT'), sp('ober', 'TEXT')], [{ feld: 'ober', tabelle: 'arten', ziel: 'art', herkunft: 'FK' }]);
const Q = new Map([BUCHUNG, KONTO, BEREICH, ART].map((q) => [q.tabelle, q]));
const def = (x: Partial<Definition> = {}): Definition => ({
  quelle: 'fibuchungen', kennzahlen: [{ id: 'k1', name: 'Summe', funktion: 'SUMME', feld: 'betrag', filter: [], einheit: '€', stellen: 2 }], filter: [],
  zeitraum: { art: 'ALLE', stichtag: 'JAHRESENDE' }, gruppierung: { art: 'KEINE', einheit: 'MONAT' }, berechnet: [],
  ausgabe: { art: 'TABELLE', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [] }, ...x,
});
const O = { jahr: 2026, heute: '2026-12-11' };

test('Pfad über zwei Ebenen: Buchung › Konto › Bereich – ein Join je Pfad, Schlüssel als Text verglichen', () => {
  const a = abfrageBauen(Q, def({ gruppierung: { art: 'FELD', feld: 'konto.bereich.name', einheit: 'MONAT' }, filter: [{ feld: 'konto.name', op: '<>', wert: 'x' }] }), O);
  assert.match(a.text, /from tco\."fibuchungen" t left join tco\."fikonten" j1 on j1\."konto" = t\."konto" left join tco\."bereiche" j2 on j2\."id"::text = j1\."bereich"::text /);
  assert.equal((a.text.match(/left join/g) ?? []).length, 2, 'Konto nur einmal verknüpft, auch wenn zwei Felder es nutzen');
  assert.match(a.text, /coalesce\(j2\."name"::text, ''\) as g/);
  assert.deepEqual(a.tabellen, ['fibuchungen', 'fikonten', 'bereiche']);
});

test('Pfad über drei Ebenen erlaubt, vier nicht; unbekannte Verknüpfung und gesperrte Tabelle mit Meldung', () => {
  const drei = abfrageBauen(Q, def({ gruppierung: { art: 'FELD', feld: 'konto.bereich.art.text', einheit: 'MONAT' } }), O);
  assert.match(drei.text, /left join tco\."arten" j3 on j3\."art" = j2\."art"/);
  assert.throws(() => abfrageBauen(Q, def({ gruppierung: { art: 'FELD', feld: 'konto.bereich.art.ober.text', einheit: 'MONAT' } }), O), /Ungültiger Feldbezug/);
  assert.throws(() => abfrageBauen(Q, def({ gruppierung: { art: 'FELD', feld: 'konto.gibts.name', einheit: 'MONAT' } }), O), /„gibts“ ist keine Verknüpfung der Tabelle „fikonten“/);
  const ohne = new Map(Q); ohne.set('bereiche', { ...BEREICH, freigegeben: false });
  assert.throws(() => abfrageBauen(ohne, def({ gruppierung: { art: 'FELD', feld: 'konto.bereich.name', einheit: 'MONAT' } }), O), AbfrageFehler);
  const gesperrt = new Map(Q); gesperrt.set('bereiche', { ...BEREICH, spalten: [sp('id', 'TEXT'), { ...sp('name', 'TEXT'), gesperrt: true }] });
  assert.throws(() => abfrageBauen(gesperrt, def({ gruppierung: { art: 'FELD', feld: 'konto.bereich.name', einheit: 'MONAT' } }), O), /gesperrt/);
});

test('Fachliche Schlüssel: nur zu eindeutigen Zielspalten, nicht auf sich selbst, „auch“-Namen', () => {
  const sch = [{ tabelle: 'mitglieder', spalte: 'adrnr', auch: ['adrnr', 'mitglied_adrnr'] }, { tabelle: 'produkte', spalte: 'prod_key' }, { tabelle: 'rgkopf', spalte: 'rgnr_txt' }];
  const eindeutig = new Set(['mitglieder.adrnr', 'rgkopf.rgnr_txt']);
  assert.deepEqual(schluesselVerknuepfungen('vz_posten', ['adrnr', 'prod_key', 'betrag'], eindeutig, sch).map((v) => [v.feld, v.tabelle, v.ziel, v.herkunft]),
    [['adrnr', 'mitglieder', 'adrnr', 'SCHLUESSEL']], 'produkte.prod_key ist nicht eindeutig (gültig von/bis) → keine Verknüpfung');
  assert.deepEqual(schluesselVerknuepfungen('x', ['mitglied_adrnr', 'rgnr_txt'], eindeutig, sch).map((v) => v.feld), ['mitglied_adrnr', 'rgnr_txt']);
  assert.deepEqual(schluesselVerknuepfungen('mitglieder', ['adrnr'], eindeutig, sch), [], 'nicht auf sich selbst');
});

// ---------------------------------------------------------------- mit Datenbank
const mitDb = true;
type App = { inject: (o: object) => Promise<{ statusCode: number; body: string; headers: Record<string, unknown> }>; close: () => Promise<void> };
let app: App;
let sql: { end: () => Promise<void> } & ((s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown[]>) & { unsafe: (s: string) => Promise<unknown> };
function client() {
  let cookie = '';
  return async (method: string, p: string, payload?: unknown) => {
    const res = await app.inject({ method, url: p, payload, headers: { cookie, 'x-portal-request': '1' } });
    const set = res.headers['set-cookie'] as string | string[] | undefined;
    if (set) cookie = (Array.isArray(set) ? set : [set]).map((c) => c.split(';')[0]).join('; ');
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
}
const admin = client();
const W = '/api/m/tco/werte';

async function benutzer(name: string, rechte: string[]) {
  assert.equal((await admin('POST', '/api/admin/roles', { id: name.toUpperCase(), name, permissions: rechte })).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: name, displayName: name, password: 'start-passwort', roles: [name.toUpperCase()] })).status, 200);
  const c = client();
  assert.equal((await c('POST', '/api/auth/login', { username: name, password: 'start-passwort' })).status, 200);
  assert.equal((await c('POST', '/api/auth/password', { current: 'start-passwort', next: 'neues-passwort' })).status, 200);
  return c;
}

before(async () => {
  if (!mitDb) return;
  sql = (await import('../src/db.js')).sql as unknown as typeof sql;
  const { migrate } = await import('../src/migrate.js');
  const { activeModules } = await import('../src/modules.js');
  const { buildApp } = await import('../src/app.js');
  await sql.unsafe(`drop schema if exists tco cascade; drop schema if exists transport cascade; drop schema if exists beispiel cascade; drop schema if exists core cascade;
                    drop table if exists public.schema_migrations;`);
  await migrate(activeModules(), () => {});
  app = await buildApp({ logger: false }) as unknown as App;
  await admin('POST', '/api/setup', { orgName: 'TC Oberthal', username: 'admin', displayName: 'Admin', password: 'geheim-geheim' });
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, geschlecht, eintritt) values
    ('VK-01', 'A', 'V', 'W', '2090-01-01'), ('VK-02', 'B', 'V', 'W', '2090-01-01'), ('VK-03', 'C', 'V', 'W', '2090-01-01'),
    ('VK-04', 'D', 'V', 'M', '2090-01-01'), ('VK-05', 'E', 'V', 'M', '2090-01-01'), ('VK-06', 'F', 'V', 'M', '2090-01-01')`;
  await sql`insert into tco.rgkopf (rgnr_txt, jahr, rgnr, kunde, betrag, adrnr) values
    ('2094_901', 2094, 901, 'A', 10, 'VK-01'), ('2094_902', 2094, 902, 'B', 20, 'VK-02'), ('2094_903', 2094, 903, 'C', 30, 'VK-03'),
    ('2094_904', 2094, 904, 'D', 1, 'VK-04'), ('2094_905', 2094, 905, 'E', 2, 'VK-05'), ('2094_906', 2094, 906, 'F', 3, 'VK-06')`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, datum, dauer, preis)
    select rgnr_txt, 1, '2094-03-01', '60', betrag from tco.rgkopf where rgnr_txt like '2094_9%'`;
  for (const t of ['rgpos', 'rgkopf']) {
    const r = await admin('PUT', `${W}/datenquellen/${t}`, { freigegeben: true, leserecht: 'tco.halle:display', gesperrt: null, feldtexte: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
});
after(async () => { if (mitDb) { await app?.close(); await sql.end(); } });

test('Verzeichnis: Hallenrechnung gehört über die Adressnummer zum Mitglied (fachlicher Schlüssel)', { skip: !mitDb }, async () => {
  const r = await admin('GET', `${W}/quellen`);
  assert.equal(r.status, 200);
  const rk = r.body.find((q: { tabelle: string }) => q.tabelle === 'rgkopf');
  assert.ok(rk.verknuepfungen.some((v: { feld: string; tabelle: string }) => v.feld === 'adrnr' && v.tabelle === 'mitglieder'), JSON.stringify(rk.verknuepfungen));
  const rp = r.body.find((q: { tabelle: string }) => q.tabelle === 'rgpos');
  assert.ok(rp.verknuepfungen.some((v: { feld: string; tabelle: string }) => v.feld === 'rgnr_txt' && v.tabelle === 'rgkopf'));
  assert.ok(!rp.verknuepfungen.some((v: { tabelle: string }) => v.tabelle === 'bookings'), 'bookings.bid ist nicht eindeutig (bid + datum)');
});

test('Vorschau: Rechnungsposition › Rechnung › Mitglied, gruppiert nach Geschlecht, Rechte jeder Tabelle', { skip: !mitDb }, async () => {
  const d = {
    quelle: 'rgpos', kennzahlen: [{ id: 'k1', name: 'Betrag', funktion: 'SUMME', feld: 'preis', filter: [], einheit: '€', stellen: 2 }],
    filter: [{ feld: 'rgnr_txt.adrnr.eintritt', op: '<=', wert: '01.01.2090' }], zeitraum: { art: 'ALLE', stichtag: 'JAHRESENDE' },
    gruppierung: { art: 'FELD', feld: 'rgnr_txt.adrnr.geschlecht', einheit: 'MONAT' }, berechnet: [],
    ausgabe: { art: 'TABELLE', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [] },
  };
  const r = await admin('POST', `${W}/vorschau`, { definition: d, jahr: 2094 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.tabelle.zeilen.map((z: string[]) => [z[0], z[1]]), [['M', '6,00'], ['W', '60,00'], ['Gesamt', '66,00']]);
  assert.equal(r.body.ergebnis.personenbezogen, true, 'Mitglied auf dem Pfad → Mindestgruppe');
  // Halle lesen, Mitglieder nicht → keine Teilwerte
  const halle = await benutzer('vkhalle', ['tco.werte:display', 'tco.halle:display']);
  const h = await halle('POST', `${W}/vorschau`, { definition: d, jahr: 2094 });
  assert.equal(h.status, 403, JSON.stringify(h.body));
  assert.match(h.body.error ?? h.body.message ?? '', /Mitglieder/);
});
