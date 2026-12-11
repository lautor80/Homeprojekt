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
let halleBenutzer: ReturnType<typeof client>;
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
  const halle = halleBenutzer = await benutzer('vkhalle', ['tco.werte:display', 'tco.halle:display']);
  const h = await halle('POST', `${W}/vorschau`, { definition: d, jahr: 2094 });
  assert.equal(h.status, 403, JSON.stringify(h.body));
  assert.match(h.body.error ?? h.body.message ?? '', /Mitglieder/);
});

test('Hallenstunden je Preisklasse: Buchung über zwei Preisklassen wird geteilt, Mitglied aus der Rechnung (Stufe 1b)', { skip: !mitDb }, async () => {
  for (const [key, text, preis, von, bis] of [['005', 'Tagespreis', 12, '07:00', '17:00'], ['006', 'Abendpreis', 16, '17:00', '23:00']] as const) {
    await sql`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ) values (${key}, '2090-01-01', '2099-12-31', ${text}, ${preis}, '2')`;
    for (const t of ['MONTAG', 'DIENSTAG', 'MITTWOCH', 'DONNERSTAG', 'FREITAG', 'SAMSTAG', 'SONNTAG']) {
      await sql`insert into tco.prmatrix (prod_key, valid_from, valid_to, tag, zeit_von, zeit_bis) values (${key}, '2090-01-01', '2099-12-31', ${t}, ${von}, ${bis})`;
    }
  }
  await sql`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, preis) values
    ('VK-B1', '2094-11-03', '16:00', '17:30', 'KUNDE A', '1', 20), ('VK-B2', '2094-11-04', '18:00', '19:00', 'KUNDE B', '1', 16),
    ('VK-B3', '2094-11-05', '10:00', '11:00', 'KUNDE C', '1', 12), ('VK-B4', '2094-11-06', '10:00', '11:00', 'KUNDE D', '2', 12)`;
  await sql`insert into tco.rgpos (rgnr_txt, rgpos, bid, datum, time_start, time_ende, dauer, preis) values ('2094_901', 2, 'VK-B1', '2094-11-03', '16:00', '17:30', '90', 20)`;
  const { preisteileAufbauen } = await import('../../modules/tco/server/halle/preisteile.js');
  const r = await preisteileAufbauen((await import('../src/db.js')).sql as never);
  assert.deepEqual(r, { buchungen: 3, teile: 4, ohnePreis: 0 }, 'Stornierte Buchung nicht dabei');
  const t = await sql`select bid, teil, preisklasse, stunden::float8 as stunden, betrag::float8 as betrag, adrnr from tco.halle_preisteile where bid = 'VK-B1' order by teil`;
  assert.deepEqual(t.map((x) => ({ ...(x as object) })), [
    { bid: 'VK-B1', teil: 1, preisklasse: 'Tagespreis', stunden: 1, betrag: 12, adrnr: 'VK-01' },
    { bid: 'VK-B1', teil: 2, preisklasse: 'Abendpreis', stunden: 0.5, betrag: 8, adrnr: 'VK-01' },
  ]);
  // Auswertung: Stunden je Preisklasse (3 Kunden → Mindestgruppe erfüllt für den Gesamtwert)
  const d = {
    quelle: 'halle_preisteile', kennzahlen: [{ id: 'k1', name: 'Stunden', funktion: 'SUMME', feld: 'stunden', filter: [], einheit: 'h', stellen: 1 }],
    filter: [], zeitraum: { art: 'ALLE', stichtag: 'JAHRESENDE' }, gruppierung: { art: 'KEINE', einheit: 'MONAT' }, berechnet: [],
    ausgabe: { art: 'KACHEL', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [] },
  };
  const v = await admin('POST', `${W}/vorschau`, { definition: d, jahr: 2094 });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.equal(v.body.kacheln[0].value, '3,5');
  const q = (await admin('GET', `${W}/quellen`)).body.find((x: { tabelle: string }) => x.tabelle === 'halle_preisteile');
  assert.equal(q.name, 'Hallenstunden je Preisklasse');
  assert.ok(q.verknuepfungen.some((x: { feld: string; tabelle: string }) => x.feld === 'adrnr' && x.tabelle === 'mitglieder'));
});

// ---------------------------------------------------------------- Stufe 2: „hat viele“
const MG = quelle('mitglieder', [sp('adrnr', 'TEXT'), sp('geschlecht', 'TEXT'), sp('eintritt', 'DATUM')], [], {
  person: 'adrnr', zeitfeld: 'eintritt', kinder: [{ tabelle: 'vz_posten', feld: 'adrnr', ziel: 'adrnr', herkunft: 'BEKANNT' }],
});
const VK = quelle('vz_posten', [sp('adrnr', 'TEXT'), sp('betrag', 'ZAHL'), sp('datum', 'DATUM'), sp('prod_key', 'TEXT')], [], { person: 'adrnr', zeitfeld: 'datum' });
const Q2 = new Map([MG, VK].map((q) => [q.tabelle, q]));
const def2 = (x: Partial<Definition> = {}): Definition => def({ quelle: 'mitglieder', zeitraum: { art: 'JAHR', stichtag: 'JAHRESENDE' },
  kennzahlen: [{ id: 'k1', name: 'Mitglieder', funktion: 'ANZAHL', feld: null, filter: [], einheit: '', stellen: 0 }], ...x });

test('Hat viele: Wert je Mitglied als Unterabfrage mit Zeitraum der Auswertung, außen zusammengefasst – keine Vervielfachung', () => {
  const a = abfrageBauen(Q2, def2({ kennzahlen: [
    { id: 'k1', name: 'Umsatz', funktion: 'SUMME', innen: 'SUMME', ueber: 'vz_posten.adrnr', feld: 'betrag', filter: [{ feld: 'prod_key', op: '=', wert: 'BIER' }], einheit: '€', stellen: 2 },
    { id: 'k2', name: 'Käufe je Mitglied', funktion: 'MITTEL', innen: 'ANZAHL', ueber: 'vz_posten.adrnr', feld: null, filter: [], einheit: '', stellen: 1 },
  ] }), O);
  assert.match(a.text, /coalesce\(sum\(\(select coalesce\(sum\(u1\."betrag"\), 0\) from tco\."vz_posten" u1 where u1\."adrnr" = t\."adrnr" and u1\."datum" >= \$\d+::date and u1\."datum" <= \$\d+::date and u1\."prod_key" = \$\d+::text\)\), 0\)/);
  assert.match(a.text, /avg\(\(select count\(\*\) from tco\."vz_posten" u2 where u2\."adrnr" = t\."adrnr"/);
  assert.ok(!/join tco\."vz_posten"/.test(a.text), 'kein Join auf die Tabelle „hat viele“');
  assert.deepEqual(a.tabellen, ['mitglieder', 'vz_posten'], 'Leserecht der Verkäufe wird geprüft');
});

test('Hat viele: Filter „hat mindestens einen / keinen“ mit Bedingungen; Fehler bei unbekannter Tabelle und Verschachtelung', () => {
  const a = abfrageBauen(Q2, def2({ filter: [{ feld: 'vz_posten.adrnr', op: 'HAT', wert: '', bedingungen: [{ feld: 'betrag', op: '>', wert: '10' }] },
    { feld: 'vz_posten.adrnr', op: 'HAT_NICHT', wert: '' }] }), O);
  assert.match(a.text, / exists \(select 1 from tco\."vz_posten" u1 where u1\."adrnr" = t\."adrnr" and .* and u1\."betrag" > \$\d+::numeric\)/);
  assert.match(a.text, /not exists \(select 1 from tco\."vz_posten" u2 /);
  assert.throws(() => abfrageBauen(Q2, def2({ filter: [{ feld: 'gibts.adrnr', op: 'HAT', wert: '' }] }), O), /keine Tabelle, die zu „mitglieder“ gehört/);
  assert.throws(() => abfrageBauen(Q2, def2({ filter: [{ feld: 'vz_posten.adrnr', op: 'HAT', wert: '', bedingungen: [{ feld: 'vz_posten.adrnr', op: 'HAT', wert: '' }] }] }), O), /verschachteln/);
  assert.throws(() => abfrageBauen(Q2, def2({ zeitraum: { art: 'STICHTAG', stichtag: 'JAHRESENDE' }, gruppierung: { art: 'ZEIT', einheit: 'MONAT' },
    kennzahlen: [{ id: 'k1', name: 'U', funktion: 'SUMME', innen: 'SUMME', ueber: 'vz_posten.adrnr', feld: 'betrag', filter: [], einheit: '', stellen: 0 }] }), O), /Bestand je Zeitraum/);
});

test('Hat viele (Datenbank): Verkäufe je Mitglied nach Geschlecht, Filter „hat Verkäufe“', { skip: !mitDb }, async () => {
  await sql`insert into tco.vz_posten (datum, adrnr, prod_key, text, anzahl, preis, betrag) values
    ('2094-02-01', 'VK-01', 'BIER', 'Bier', 1, 5, 5), ('2094-02-02', 'VK-01', 'BIER', 'Bier', 1, 5, 5), ('2094-03-01', 'VK-02', 'BIER', 'Bier', 2, 5, 10),
    ('2094-03-01', 'VK-04', 'WASSER', 'Wasser', 1, 2, 2), ('2093-03-01', 'VK-05', 'BIER', 'Bier', 1, 50, 50)`;
  const d = {
    quelle: 'mitglieder', kennzahlen: [
      { id: 'k1', name: 'Mitglieder', funktion: 'ANZAHL', feld: null, filter: [], einheit: '', stellen: 0 },
      { id: 'k2', name: 'Umsatz', funktion: 'SUMME', innen: 'SUMME', ueber: 'vz_posten.adrnr', feld: 'betrag', filter: [], einheit: '€', stellen: 2 },
      { id: 'k3', name: 'Käufer', funktion: 'ANZAHL', innen: 'ANZAHL', ueber: 'vz_posten.adrnr', feld: null, filter: [], einheit: '', stellen: 0 },
    ],
    filter: [{ feld: 'adrnr', op: 'BEGINNT', wert: 'VK-' }], zeitraum: { art: 'STICHTAG', stichtag: 'JAHRESENDE' },
    gruppierung: { art: 'FELD', feld: 'geschlecht', einheit: 'MONAT' }, berechnet: [],
    ausgabe: { art: 'TABELLE', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [] },
  };
  const r = await admin('POST', `${W}/vorschau`, { definition: d, jahr: 2094 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Verkauf 2093 zählt nicht (Zeitraum: Jahr des Stichtags); Mitglieder werden nicht vervielfacht
  assert.deepEqual(r.body.tabelle.zeilen.map((z: string[]) => z.slice(0, 4)), [['M', '3', '2,00', '1'], ['W', '3', '20,00', '2'], ['Gesamt', '6', '22,00', '3']]);
  const f = await admin('POST', `${W}/vorschau`, { definition: { ...d, gruppierung: { art: 'KEINE', einheit: 'MONAT' }, kennzahlen: [d.kennzahlen[0]],
    filter: [...d.filter, { feld: 'vz_posten.adrnr', op: 'HAT_NICHT', wert: '', bedingungen: [{ feld: 'text', op: '=', wert: 'Bier' }] }] }, jahr: 2094 });
  assert.equal(f.status, 200, JSON.stringify(f.body));
  assert.equal(f.body.kacheln[0].value, '4', 'nur VK-01 und VK-02 haben 2094 Bier gekauft (VK-05 nur 2093)');
  const q = (await admin('GET', `${W}/quellen`)).body.find((x: { tabelle: string }) => x.tabelle === 'mitglieder');
  assert.ok(q.kinder.some((k: { tabelle: string; feld: string }) => k.tabelle === 'vz_posten' && k.feld === 'adrnr'));
});

// ---------------------------------------------------------------- Stufe 3: Rechte auf dem Pfad, Freigabe je Bereich, Einzelwerte
test('Rechte (Stufe 3): gesperrte Wege mit Grund im Datenbaum, Recht „Einzelwerte sehen“ hebt die Mindestgruppe auf', { skip: !mitDb }, async () => {
  const halle = halleBenutzer;
  const rk = (await halle('GET', `${W}/quellen`)).body.find((q: { tabelle: string }) => q.tabelle === 'rgkopf');
  assert.ok(!rk.verknuepfungen.some((v: { tabelle: string }) => v.tabelle === 'mitglieder'), 'Mitglieder nicht lesbar → kein Weg');
  const g = rk.gesperrt.find((x: { tabelle: string }) => x.tabelle === 'mitglieder');
  assert.ok(g, JSON.stringify(rk.gesperrt));
  assert.equal(g.art, 'EINS');
  assert.match(g.grund, /Leserecht tco\.mitglieder:display \(Mitglieder › Mitglieder\)/);

  // je Mitglied gruppiert, „Einzelwerte zeigen“ an: 1 Person je Gruppe → ohne Recht zusammengefasst, mit Recht sichtbar
  const d = {
    einzeln: true,
    quelle: 'rgkopf', kennzahlen: [{ id: 'k1', name: 'Betrag', funktion: 'SUMME', feld: 'betrag', filter: [], einheit: '€', stellen: 2 }],
    filter: [{ feld: 'rgnr_txt', op: 'BEGINNT', wert: '2094_90' }], zeitraum: { art: 'ALLE', stichtag: 'JAHRESENDE' },
    gruppierung: { art: 'FELD', feld: 'adrnr', einheit: 'MONAT' }, berechnet: [],
    ausgabe: { art: 'TABELLE', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [] },
  };
  const ohne = await benutzer('vkohne', ['tco.werte:display', 'tco.halle:display', 'tco.mitglieder:display']);
  const o = await ohne('POST', `${W}/vorschau`, { definition: d, jahr: 2094 });
  assert.equal(o.status, 200, JSON.stringify(o.body));
  assert.ok(!o.body.tabelle.zeilen.some((z: string[]) => z[0] === 'VK-01' && z[1] === '10,00'), JSON.stringify(o.body.tabelle.zeilen));
  const mit = await benutzer('vkeinzeln', ['tco.werte:display', 'tco.werte:einzeln', 'tco.halle:display', 'tco.mitglieder:display']);
  const m = await mit('POST', `${W}/vorschau`, { definition: d, jahr: 2094 });
  assert.equal(m.status, 200, JSON.stringify(m.body));
  assert.ok(m.body.tabelle.zeilen.some((z: string[]) => z[0] === 'VK-01' && z[1] === '10,00'), JSON.stringify(m.body.tabelle.zeilen));
  assert.match(m.body.ergebnis.hinweise[0], /Einzelwerte/);
  // ohne den Schalter gilt die Mindestgruppe auch mit Recht (bestehende Cockpits und Folien bleiben, wie sie sind)
  const n = await mit('POST', `${W}/vorschau`, { definition: { ...d, einzeln: false }, jahr: 2094 });
  assert.ok(!n.body.tabelle.zeilen.some((z: string[]) => z[0] === 'VK-01'), JSON.stringify(n.body.tabelle.zeilen));
});

test('Freigabe je Bereich (Stufe 3): alle Tabellen eines Bereichs mit dem Anzeigerecht ihrer App, bestehende bleiben', { skip: !mitDb }, async () => {
  const vorher = (await admin('GET', `${W}/datenquellen`)).body;
  const sp = vorher.quellen.filter((q: { bereich: string; app: string }) => q.bereich === 'Finanzen' && q.app === 'Sponsoren');
  assert.ok(sp.length, 'Sponsoren-Tabellen gefunden');
  assert.equal(sp[0].vorschlag, 'tco.sponsoren:display');
  const r = await admin('POST', `${W}/datenquellen/bereich`, { bereich: 'Finanzen' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.text, /^Finanzen: \d+ Tabellen? freigegeben/);
  const nachher = (await admin('GET', `${W}/datenquellen`)).body.quellen.filter((q: { bereich: string }) => q.bereich === 'Finanzen');
  for (const q of nachher.filter((x: { vorschlag: string | null; leserecht: string | null }) => x.vorschlag || x.leserecht)) assert.equal(q.freigegeben, true, q.tabelle);
  const s = nachher.find((q: { tabelle: string }) => q.tabelle === sp[0].tabelle);
  assert.equal(s.leserecht, 'tco.sponsoren:display');
  // vorher freigegebene behalten ihr Leserecht
  const fb = vorher.quellen.find((q: { tabelle: string; freigegeben: boolean }) => q.tabelle === 'fibuchungen');
  if (fb?.freigegeben) assert.equal(nachher.find((q: { tabelle: string }) => q.tabelle === 'fibuchungen').leserecht, fb.leserecht);
  assert.equal((await admin('POST', `${W}/datenquellen/bereich`, { bereich: 'Gibt es nicht' })).status, 404);
});

// ---------------------------------------------------------------- Stufe 4: Datenmodelle
test('Datenmodelle (Stufe 4): sichern mit Elternwegen, gleicher Name ersetzt, ungültige Wege abgelehnt, Liste nur lesbare, löschen', { skip: !mitDb }, async () => {
  const r = await admin('POST', `${W}/modelle`, { name: 'Rechnungsposition › Mitglied', quelle: 'rgpos', pfade: ['rgnr_txt.adrnr'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let l = (await admin('GET', `${W}/modelle`)).body;
  assert.deepEqual(l.find((m: { id: number }) => m.id === r.body.id).pfade, ['rgnr_txt', 'rgnr_txt.adrnr'], 'Elternweg mitgesichert');
  const r2 = await admin('POST', `${W}/modelle`, { name: 'Rechnungsposition › Mitglied', beschreibung: 'neu', quelle: 'rgpos', pfade: ['rgnr_txt'] });
  assert.equal(r2.body.id, r.body.id, 'gleicher Name ersetzt');
  assert.equal((await admin('POST', `${W}/modelle`, { name: 'x', quelle: 'rgpos', pfade: ['gibts.nicht'] })).status, 400);
  assert.equal((await admin('POST', `${W}/modelle`, { name: 'x', quelle: 'rgpos', pfade: ['a.b.c.d'] })).status, 400);
  assert.equal((await admin('POST', `${W}/modelle`, { name: 'Mitglied › Verkäufe', quelle: 'mitglieder', pfade: ['*vz_posten.adrnr'] })).status, 200);
  // Benutzer ohne Leserecht Mitglieder sieht das Mitglieder-Modell nicht
  l = (await halleBenutzer('GET', `${W}/modelle`)).body;
  assert.deepEqual(l.map((m: { name: string }) => m.name), ['Rechnungsposition › Mitglied']);
  assert.equal((await halleBenutzer('POST', `${W}/modelle`, { name: 'y', quelle: 'rgpos', pfade: [] })).status, 403, 'ohne tco.werte:edit');
  assert.equal((await admin('DELETE', `${W}/modelle/${r.body.id}`)).status, 200);
  assert.equal((await admin('DELETE', `${W}/modelle/${r.body.id}`)).status, 404);
});

// ---------------------------------------------------------------- Stufe 5: Verbleib (Kohorte)
test('Verbleib (Stufe 5): Anteil je Jahrgang nach n Jahren als Unterbedingung, Fehler ohne Gruppierung nach Zeit', () => {
  const MG = quelle('mitglieder', [sp('adrnr', 'TEXT'), sp('eintritt', 'DATUM'), sp('austritt', 'DATUM')], [], { person: 'adrnr', zeitfeld: 'eintritt', bisfeld: 'austritt' });
  const Q2 = new Map([[MG.tabelle, MG]]);
  const v = { id: 'k2', name: 'nach 3 Jahren', funktion: 'VERBLEIB' as const, feld: 'austritt', jahre: 3, filter: [], einheit: '%', stellen: 0 };
  const d = def({ quelle: 'mitglieder', kennzahlen: [v], zeitraum: { art: 'ALLE', stichtag: 'JAHRESENDE' }, gruppierung: { art: 'ZEIT', feld: 'eintritt', einheit: 'JAHR' } });
  const a = abfrageBauen(Q2, d, O);
  assert.match(a.text, /100\.0 \* count\(distinct t\."adrnr"\) filter \(where t\."eintritt" is not null and \(t\."eintritt" \+ \$\d+::int \* interval '1 year'\)::date <= \$\d+::date and \(t\."austritt" is null or t\."austritt" >= /);
  assert.match(a.text, /to_char\(t\."eintritt", 'YYYY'\)/);
  assert.throws(() => abfrageBauen(Q2, { ...d, gruppierung: { art: 'KEINE', einheit: 'MONAT' } }, O), /Gruppierung nach Zeit/);
  assert.throws(() => abfrageBauen(Q2, { ...d, kennzahlen: [{ ...v, feld: 'adrnr' }] }, O), /Datumsfelder/);
  assert.throws(() => abfrageBauen(Q2, { ...d, kennzahlen: [{ ...v, jahre: 99 }] }, O), /0 bis 30/);
});

test('Verbleib (Datenbank): Jahrgang 2010 nach 1, 2, 3 Jahren; junger Jahrgang ohne Wert; Vorlage „Wie lange bleiben sie?“', { skip: !mitDb }, async () => {
  await sql`insert into tco.mitglieder (adrnr, vorname, nachname, geschlecht, eintritt, austritt) values
    ('VB-01', 'A', 'B', 'W', '2010-03-01', '2010-12-01'), ('VB-02', 'A', 'B', 'W', '2010-03-01', '2012-06-01'), ('VB-03', 'A', 'B', 'W', '2010-03-01', null),
    ('VB-04', 'A', 'B', 'M', '2010-03-01', null), ('VB-05', 'A', 'B', 'M', '2010-03-01', null), ('VB-06', 'A', 'B', 'M', '2010-03-01', null),
    ('VB-07', 'A', 'B', 'M', ${`${new Date().getFullYear()}-01-02`}, null), ('VB-08', 'A', 'B', 'M', ${`${new Date().getFullYear()}-01-02`}, null),
    ('VB-09', 'A', 'B', 'M', ${`${new Date().getFullYear()}-01-02`}, null)`;
  const { verbleibDefinition, haeufigeFragen } = await import('../../modules/tco/server/werte/designer.js');
  const q = (await admin('GET', `${W}/quellen`)).body.find((x: { tabelle: string }) => x.tabelle === 'mitglieder');
  assert.ok(haeufigeFragen(q).some((f: { titel: string }) => /Wie lange bleiben sie/.test(f.titel)));
  const d = { ...verbleibDefinition(q, 'eintritt', 'austritt', [1, 2, 3]), filter: [{ feld: 'adrnr', op: 'BEGINNT', wert: 'VB-' }] };
  const r = await admin('POST', `${W}/vorschau`, { definition: d, jahr: 2026 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.tabelle.kopf, ['Jahr', 'Jahrgang', 'nach 1 Jahr (%)', 'nach 2 Jahren (%)', 'nach 3 Jahren (%)']);
  const z = r.body.tabelle.zeilen;
  assert.deepEqual(z[0], ['2010', '6', '83', '83', '67'], JSON.stringify(z));
  assert.deepEqual(z[1].slice(0, 3), [String(new Date().getFullYear()), '3', '–'], 'Jahrestag noch nicht erreicht → kein Wert');
});
