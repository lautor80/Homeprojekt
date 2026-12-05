/**
 * Eigene Werte (reine Funktionen, ohne Datenbank): Formelparser und -rechner, sicherer Abfragebau (SQL-Text + Parameter),
 * Mindestgruppe, Ergebnis und Ausgaben (Kachel, Diagramm, Tabelle), Sperren der Felder.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abfrageBauen, AbfrageFehler, arrayLiteral, jahreZurueck, perioden, zeitraumVon } from '../../modules/tco/server/werte/abfrage.js';
import { brauchtVorjahr, FormelFehler, namensAufloesung, parsen, rechnen, type Kontext } from '../../modules/tco/server/werte/formel.js';
import { ampel, diagramm, ergebnisBauen, formelnPruefen, kacheln, tabelle, vorjahrNoetig } from '../../modules/tco/server/werte/ergebnis.js';
import { gesamtErlaubt, mindestgruppe } from '../../modules/tco/server/werte/mindestgruppe.js';
import { feldTyp, spalteGesperrt } from '../../modules/tco/server/werte/quellen.js';
import type { Definition, Quelle, Spalte } from '../../modules/tco/server/werte/modell.js';

// ---------------------------------------------------------------- Formeln
const namen = namensAufloesung([{ id: 'k1', name: 'Mitglieder' }, { id: 'k2', name: 'Beiträge gesamt' }, { id: 'b1', name: 'Quote' }]);
const ctx = (w: Record<string, (number | null)[]>, vorjahr?: Kontext): Kontext => ({ n: Object.values(w)[0].length, wert: (id) => w[id], vorjahr });
const r = (f: string, c: Kontext) => rechnen(parsen(f, namen), c);

test('Formel: Rechenarten, Vorrang, Klammern, Zeichen × ÷ −, Dezimalkomma', () => {
  const c = ctx({ k1: [10, 20], k2: [5, 0] });
  assert.deepEqual(r('k1 + k2 * 2', c), [20, 20]);
  assert.deepEqual(r('(k1 + k2) × 2', c), [30, 40]);
  assert.deepEqual(r('k1 ÷ 4 − 1,5', c), [1, 3.5]);
  assert.deepEqual(r('-k1 + 1.5', c), [-8.5, -18.5]);
  assert.deepEqual(r('Mitglieder / [Beiträge gesamt]', c), [2, null], 'Division durch 0 → kein Wert');
  assert.deepEqual(r('k1 >= 15', c), [0, 1]);
  assert.deepEqual(r('k1 ≠ 10', c), [0, 1]);
});

test('Formel: WENN, RUNDEN, ABS, MIN, MAX, KUMULIERT, ANTEIL, VORJAHR', () => {
  const vj = ctx({ k1: [8, 25], k2: [1, 1] });
  const c = ctx({ k1: [10, 20, null], k2: [3, -4, 1] });
  const c2 = ctx({ k1: [10, 20], k2: [3, -4] }, vj);
  assert.deepEqual(r('WENN(k1 > 15; 1; 0)', c), [0, 1, null]);
  assert.deepEqual(r('RUNDEN(k1 / 3; 2)', c), [3.33, 6.67, null]);
  assert.deepEqual(r('ABS(k2)', c), [3, 4, 1]);
  assert.deepEqual(r('MIN(k1; k2; 5)', c), [3, -4, 1], 'fehlende Werte zählen bei MIN nicht');
  assert.deepEqual(r('MAX(k1, k2)', c), [10, 20, 1], 'Komma mit Leerzeichen trennt Argumente');
  assert.deepEqual(r('KUMULIERT(k1)', c), [10, 30, null]);
  assert.deepEqual(r('ANTEIL(k1)', c2).map((x) => Math.round(x! * 10) / 10), [33.3, 66.7]);
  assert.deepEqual(r('k1 - VORJAHR(k1)', c2), [2, -5]);
  assert.deepEqual(r('VORJAHR(k1)', c), [null, null, null], 'ohne Vorjahr: keine Werte');
  assert.equal(brauchtVorjahr(parsen('RUNDEN(VORJAHR(k1); 0)', namen)), true);
  assert.equal(brauchtVorjahr(parsen('k1', namen)), false);
});

test('Formel: Fehler mit verständlicher Meldung, kein eval', () => {
  const fehler = (f: string) => { try { parsen(f, namen); return ''; } catch (e) { assert.ok(e instanceof FormelFehler); return (e as Error).message; } };
  assert.match(fehler(''), /leer/);
  assert.match(fehler('k1 +'), /zu früh/);
  assert.match(fehler('(k1'), /„\)“ erwartet/);
  assert.match(fehler('k9'), /Unbekannte Kennzahl „k9“/);
  assert.match(fehler('process.exit(1)'), /Unbekannt|Unerwartet/);
  assert.match(fehler('eval(k1)'), /Unbekannte Funktion „eval“/);
  assert.match(fehler('WENN(k1; 1)'), /WENN erwartet 3 Argumente/);
  assert.match(fehler('k1 $ 2'), /Unbekanntes Zeichen „\$“/);
  assert.match(fehler('[Beiträge gesamt'), /Eckige Klammer/);
});

// ---------------------------------------------------------------- Abfragebau
const sp = (name: string, typ: Spalte['typ'], extra: Partial<Spalte> = {}): Spalte => ({ name, typ, text: name, gesperrt: false, immerGesperrt: false, ...extra });
const MITGLIEDER: Quelle = {
  tabelle: 'mitglieder', name: 'Mitglieder', beschreibung: '', freigegeben: true, leserecht: 'tco.mitglieder:display', person: 'adrnr',
  zeitfeld: 'eintritt', bisfeld: 'austritt', bekannt: true, verknuepfungen: [],
  spalten: [sp('adrnr', 'TEXT'), sp('geschlecht', 'TEXT'), sp('eintritt', 'DATUM'), sp('austritt', 'DATUM'), sp('iban1', 'TEXT', { gesperrt: true, immerGesperrt: true }),
    sp('email', 'TEXT', { gesperrt: true }), sp('alter', 'ZAHL', { sql: 'extract(year from age($B, $A."geburtsdatum"))::int' })],
};
const VZ: Quelle = {
  tabelle: 'vz_posten', name: 'Verzehr', beschreibung: '', freigegeben: true, leserecht: 'tco.verzehr:display', person: null, zeitfeld: 'datum', bisfeld: null, bekannt: true,
  verknuepfungen: [{ feld: 'adrnr', tabelle: 'mitglieder', ziel: 'adrnr', herkunft: 'BEKANNT' }, { feld: 'rgnr', tabelle: 'vz_belege', ziel: 'rgnr', herkunft: 'FK' }],
  spalten: [sp('id', 'ZAHL'), sp('datum', 'DATUM'), sp('adrnr', 'TEXT'), sp('rgnr', 'TEXT'), sp('betrag', 'ZAHL'), sp('erfasst_am', 'DATUM', { zeitstempel: true })],
};
const BELEGE: Quelle = { ...VZ, tabelle: 'vz_belege', name: 'Belege', freigegeben: false, verknuepfungen: [], spalten: [sp('rgnr', 'TEXT'), sp('status', 'TEXT')] };
const Q = new Map([[MITGLIEDER.tabelle, MITGLIEDER], [VZ.tabelle, VZ], [BELEGE.tabelle, BELEGE]]);

const def = (x: Partial<Definition> = {}): Definition => ({
  quelle: 'mitglieder', kennzahlen: [{ id: 'k1', name: 'Mitglieder', funktion: 'ANZAHL', feld: null, filter: [], einheit: '', stellen: 0 }], filter: [],
  zeitraum: { art: 'STICHTAG', stichtag: 'JAHRESENDE' }, gruppierung: { art: 'KEINE', einheit: 'MONAT' }, berechnet: [],
  ausgabe: { art: 'KACHEL', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [] }, ...x,
});
const O = { jahr: 2026, heute: '2026-12-05' };

test('Abfrage: Stichtag mit Austritt, Werte nur als Parameter, Personen gezählt', () => {
  const a = abfrageBauen(Q, def(), O);
  assert.equal(a.text, 'select null::text as g, true as gesamt, (coalesce(count(*), 0))::float8 as "w_k1", count(distinct t."adrnr")::int as personen'
    + ' from tco."mitglieder" t where t."eintritt" <= $1::date and (t."austritt" is null or t."austritt" > $1::date)');
  assert.deepEqual(a.params, ['2026-12-31']);
  assert.equal(a.personenbezogen, true);
  assert.deepEqual(a.tabellen, ['mitglieder']);
  assert.equal(a.zeitraumText, 'Stichtag 31.12.2026');
  // Vorjahr: Stichtag ein Jahr früher
  assert.deepEqual(abfrageBauen(Q, def(), { ...O, vorjahr: true }).params, ['2025-12-31']);
});

test('Abfrage: Gruppierung nach Feld mit Gesamtzeile, Filter mit Parametern, Gruppen begrenzt', () => {
  const a = abfrageBauen(Q, def({
    gruppierung: { art: 'FELD', feld: 'geschlecht', einheit: 'MONAT' },
    filter: [{ feld: 'geschlecht', op: 'LISTE', wert: 'W; M' }, { feld: 'alter', op: '>=', wert: '18' }],
  }), O);
  assert.match(a.text, /^select coalesce\(t\."geschlecht"::text, ''\) as g, grouping\(coalesce\(t\."geschlecht"::text, ''\)\) = 1 as gesamt, /);
  assert.match(a.text, /t\."geschlecht"::text = any\(\$2::text\[\]\)/);
  assert.match(a.text, /\(extract\(year from age\(\$3::date, t\."geburtsdatum"\)\)::int\) >= \$4::numeric/, 'berechnete Spalte mit Bezugstag (Stichtag)');
  assert.match(a.text, /group by grouping sets \(\(coalesce\(t\."geschlecht"::text, ''\)\), \(\)\) order by 2 desc, 1 limit 502$/);
  assert.deepEqual(a.params, ['2026-12-31', '{"W","M"}', '2026-12-31', '18']);
  assert.equal(arrayLiteral(['a"b', 'c\\d']), '{"a\\"b","c\\\\d"}');
});

test('Abfrage: SQL-Injection über Feldnamen und Werte ist nicht möglich', () => {
  const boese = ['geschlecht"; drop table tco.mitglieder; --', 'geschlecht) or 1=1 --', 'pg_catalog.pg_user', 'adrnr.passwort', "x' or '1'='1"];
  for (const f of boese) {
    assert.throws(() => abfrageBauen(Q, def({ filter: [{ feld: f, op: '=', wert: 'x' }] }), O), AbfrageFehler, f);
    assert.throws(() => abfrageBauen(Q, def({ gruppierung: { art: 'FELD', feld: f, einheit: 'MONAT' } }), O), AbfrageFehler, f);
    assert.throws(() => abfrageBauen(Q, def({ kennzahlen: [{ id: 'k1', name: 'x', funktion: 'EINDEUTIG', feld: f, filter: [], einheit: '', stellen: 0 }] }), O), AbfrageFehler, f);
  }
  // Wert bleibt Parameter – er steht nie im SQL-Text
  const w = "M'; delete from tco.mitglieder; --";
  const a = abfrageBauen(Q, def({ filter: [{ feld: 'geschlecht', op: '=', wert: w }] }), O);
  assert.ok(!a.text.includes('delete'), a.text);
  assert.ok(a.params.includes(w));
  // Quelle, Operator, Funktion und Id nur aus festen Listen
  assert.throws(() => abfrageBauen(Q, def({ quelle: 'mitglieder; drop table x' }), O), /gibt es nicht/);
  assert.throws(() => abfrageBauen(Q, def({ filter: [{ feld: 'geschlecht', op: 'or 1=1' as '=', wert: '' }] }), O), /Unbekannter Operator/);
  assert.throws(() => abfrageBauen(Q, def({ kennzahlen: [{ id: 'k1"; --', name: 'x', funktion: 'ANZAHL', filter: [], einheit: '', stellen: 0 }] }), O), /Ungültige Id/);
  assert.throws(() => abfrageBauen(Q, def({ kennzahlen: [{ id: 'k1', name: 'x', funktion: 'pg_sleep(10)' as 'ANZAHL', filter: [], einheit: '', stellen: 0 }] }), O), /Unbekannte Berechnung/);
});

test('Abfrage: gesperrte Felder, nicht freigegebene Quellen und Verknüpfungen', () => {
  assert.throws(() => abfrageBauen(Q, def({ filter: [{ feld: 'iban1', op: 'NICHT_LEER', wert: '' }] }), O), /„iban1“ \(Mitglieder\) ist gesperrt/);
  assert.throws(() => abfrageBauen(Q, def({ gruppierung: { art: 'FELD', feld: 'email', einheit: 'MONAT' } }), O), /gesperrt/);
  assert.throws(() => abfrageBauen(Q, def({ quelle: 'vz_belege' }), O), /nicht freigegeben/);
  const vz = (x: Partial<Definition>) => def({ quelle: 'vz_posten', zeitraum: { art: 'JAHR', stichtag: 'JAHRESENDE' }, ...x });
  assert.throws(() => abfrageBauen(Q, vz({ gruppierung: { art: 'FELD', feld: 'rgnr.status', einheit: 'MONAT' } }), O), /„Belege“ ist nicht freigegeben/);
  assert.throws(() => abfrageBauen(Q, vz({ gruppierung: { art: 'FELD', feld: 'betrag.x', einheit: 'MONAT' } }), O), /keine Verknüpfung/);
  // über adrnr zum Mitglied: Join entlang der bekannten Verknüpfung; personenbezogen über die verknüpfte Tabelle
  const a = abfrageBauen(Q, vz({ kennzahlen: [{ id: 'k1', name: 'Umsatz', funktion: 'SUMME', feld: 'betrag', filter: [{ feld: 'adrnr.geschlecht', op: '=', wert: 'W' }], einheit: '€', stellen: 2 }] }), O);
  assert.match(a.text, /from tco\."vz_posten" t left join tco\."mitglieder" j1 on j1\."adrnr" = t\."adrnr" where t\."datum" >= \$1::date and t\."datum" <= \$2::date$/);
  assert.match(a.text, /coalesce\(sum\(t\."betrag"\) filter \(where j1\."geschlecht" = \$3::text\), 0\)/);
  assert.match(a.text, /count\(distinct j1\."adrnr"\)::int as personen/);
  assert.deepEqual(a.tabellen, ['vz_posten', 'mitglieder']);
  assert.throws(() => abfrageBauen(Q, vz({ kennzahlen: [{ id: 'k1', name: 'Umsatz', funktion: 'SUMME', feld: 'adrnr', filter: [], einheit: '', stellen: 0 }] }), O), /braucht ein Zahlenfeld/);
});

test('Abfrage: Zeitraum, Gruppierung nach Zeit, relative Filter, Bestand je Monat', () => {
  const vz = def({ quelle: 'vz_posten', zeitraum: { art: 'LETZTE12', stichtag: 'JAHRESENDE' }, gruppierung: { art: 'ZEIT', einheit: 'QUARTAL' },
    filter: [{ feld: 'erfasst_am', op: 'RELATIV', wert: '6', einheit: 'MONAT' }] });
  const a = abfrageBauen(Q, vz, O);
  assert.deepEqual(a.params.slice(0, 2), ['2026-01-01', '2026-12-05']);
  assert.match(a.text, /to_char\(t\."datum", 'YYYY-"Q"Q'\)/);
  assert.match(a.text, /\(\(t\."erfasst_am"\)::date >= \(\$3::date - \$4::int \* interval '1 month'\)::date and \(t\."erfasst_am"\)::date <= \$3::date\)/);
  assert.deepEqual(a.perioden?.map((p) => p.key), ['2026-Q1', '2026-Q2', '2026-Q3', '2026-Q4']);
  assert.equal(a.zeitraumText, 'letzte 12 Monate bis 05.12.2026');
  assert.throws(() => abfrageBauen(Q, def({ filter: [{ feld: 'geschlecht', op: 'RELATIV', wert: '3' }] }), O), /nur mit einem Datumsfeld/);
  assert.throws(() => abfrageBauen(Q, def({ filter: [{ feld: 'eintritt', op: '>', wert: '31.02.2026' }] }), O), /kein Datum/);
  assert.deepEqual(abfrageBauen(Q, def({ filter: [{ feld: 'eintritt', op: '>', wert: '01.02.2026' }] }), O).params.at(-1), '2026-02-01');
  // Bestand je Monat: Stichtag + Zeit → je Monatsende, alter am Monatsende
  const b = abfrageBauen(Q, def({ gruppierung: { art: 'ZEIT', einheit: 'MONAT' }, filter: [{ feld: 'alter', op: '<', wert: '18' }] }), O);
  assert.equal(b.bestand, true);
  assert.match(b.text, /from unnest\(\$2::text\[\], \$3::date\[\]\) as p\(k, d\) cross join tco\."mitglieder" t where t\."eintritt" <= p\.d and \(t\."austritt" is null or t\."austritt" > p\.d\) and \(extract\(year from age\(p\.d, t\."geburtsdatum"\)\)::int\) < \$1::numeric group by p\.k/);
  assert.equal(b.perioden!.length, 12);
  assert.equal(b.perioden![1].ende, '2026-02-28');
  assert.equal(b.perioden![11].ende, '2026-12-31');
});

test('Zeiträume und Datum', () => {
  assert.equal(jahreZurueck('2024-02-29', 1), '2023-02-28');
  assert.deepEqual(perioden('2025-11-15', '2026-02-10', 'MONAT').map((p) => [p.key, p.label, p.ende]),
    [['2025-11', 'Nov 25', '2025-11-30'], ['2025-12', 'Dez 25', '2025-12-31'], ['2026-01', 'Jan 26', '2026-01-31'], ['2026-02', 'Feb 26', '2026-02-10']]);
  assert.deepEqual(perioden('2017-01-01', '2026-12-05', 'JAHR').map((p) => p.key).slice(-2), ['2025', '2026']);
  assert.equal(zeitraumVon(def({ zeitraum: { art: 'STICHTAG', stichtag: 'DATUM', datum: '30.06.2026' } }), { ...O, vorjahr: true }).stichtag, '2025-06-30');
  assert.equal(zeitraumVon(def({ zeitraum: { art: 'JAHR', stichtag: 'JAHRESENDE' } }), { jahr: 2091, heute: O.heute }).text, '2091');
});

// ---------------------------------------------------------------- Mindestgruppe und Ergebnis
test('Mindestgruppe: Feld → zusammenfassen, Zeit → ausblenden, Gesamtwert nur ohne entfallene Gruppen', () => {
  const g = [{ key: 'A', personen: 10 }, { key: 'B', personen: 2 }, { key: 'C', personen: 1 }, { key: 'Gast', personen: 0 }];
  assert.deepEqual(mindestgruppe(g, 'FELD').zusammenfassen, ['B', 'C']);
  assert.deepEqual([...mindestgruppe(g, 'ZEIT').verborgen], ['B', 'C']);
  assert.equal(gesamtErlaubt(2, 0), false);
  assert.equal(gesamtErlaubt(12, 1), false);
  assert.equal(gesamtErlaubt(12, 0), true);
});

const zeile = (g: string | null, k1: number, personen: number, gesamt = false) => ({ g, gesamt, w_k1: k1, personen });

test('Ergebnis: kleine Gruppen zusammengefasst, Gesamtzeile, Tabelle mit Anteil, Diagramm, Kacheln mit Vorjahr und Ampel', () => {
  const d = def({
    gruppierung: { art: 'FELD', feld: 'geschlecht', einheit: 'MONAT' },
    berechnet: [{ id: 'b1', name: 'Anteil', formel: 'RUNDEN(ANTEIL(k1); 1)', einheit: '%', stellen: 1 }, { id: 'b2', name: 'Zuwachs', formel: 'k1 - VORJAHR(k1)', einheit: '', stellen: 0 }],
    ausgabe: { art: 'TABELLE', diagramm: 'KOMBI', reihen: [], linien: ['b1'], anteil: true, summe: true, ampel: [{ kennzahl: 'k1', gut: 50, schlecht: 20 }] },
  });
  const a = abfrageBauen(Q, d, O);
  const vor = ergebnisBauen(d, a, [zeile(null, 40, 40, true), zeile('M', 25, 25), zeile('W', 15, 15)]);
  const e = ergebnisBauen(d, a, [zeile(null, 45, 45, true), zeile('M', 30, 30), zeile('W', 13, 13), zeile('X', 1, 1), zeile('Y', 1, 1)], zeile(null, 2, 2), vor);
  // Sammelgruppe hat nur 2 Personen → entfällt, Gesamtwert ebenfalls
  assert.deepEqual(e.gruppen.map((g) => g.label), ['M', 'W']);
  assert.equal(e.gesamt.k1, null);
  assert.match(e.hinweise.join(' '), /2 Gruppen mit weniger als 3 Personen nicht angezeigt/);
  assert.deepEqual(e.werte.b2, [5, -2]);
  // mit ausreichend großer Sammelgruppe
  const e2 = ergebnisBauen(d, a, [zeile(null, 48, 48, true), zeile('M', 30, 30), zeile('W', 13, 13), zeile('X', 3, 2), zeile('Y', 2, 2)], zeile(null, 5, 4), vor);
  assert.deepEqual(e2.gruppen.map((g) => g.label), ['M', 'W', 'weniger als 3 Personen (2 Gruppen)']);
  assert.equal(e2.gesamt.k1, 48);
  assert.equal(e2.vorjahr!.k1, 40);
  const t = tabelle(d, e2, 'Geschlecht');
  assert.deepEqual(t.kopf, ['Geschlecht', 'Mitglieder', 'Anteil Mitglieder', 'Anteil (%)', 'Anteil Anteil', 'Zuwachs', 'Anteil Zuwachs']);
  assert.deepEqual(t.zeilen[0].slice(0, 4), ['M', '30', '62,5 %', '62,5']);
  assert.deepEqual(t.zeilen.at(-1)!.slice(0, 3), ['Gesamt', '48', '100,0 %']);
  const dia = diagramm(d, e2);
  assert.deepEqual(dia.kategorien, ['M', 'W', 'weniger als 3 Personen (2 Gruppen)']);
  assert.deepEqual(dia.serien.map((s) => s.typ), ['saeulen', 'linie', 'saeulen']);
  const k = kacheln(d, e2, 'EW_7');
  assert.deepEqual(k.map((x) => x.key), ['EW_7_1', 'EW_7_2', 'EW_7_3']);
  assert.equal(k[0].value, '48');
  assert.equal(k[0].delta, '(+8)');
  assert.equal(k[0].trend, 'Up');
  assert.equal(k[0].state, 'Critical');
  assert.equal(k[0].details, 'Vorjahr: 40');
  assert.equal(ampel(4, { gut: 5, schlecht: 20 }), 'Positive');
  assert.equal(ampel(10, { gut: 5, schlecht: 20 }), 'Critical');
  assert.equal(ampel(25, { gut: 5, schlecht: 20 }), 'Negative');
});

test('Ergebnis: Zeit lückenlos, kleine Zeiträume ausgeblendet, Bestand = letzter Monat, Einzelwert unter 3 Personen ausgeblendet', () => {
  const d = def({ gruppierung: { art: 'ZEIT', einheit: 'QUARTAL' }, berechnet: [{ id: 'b1', name: 'Laufend', formel: 'KUMULIERT(k1)', einheit: '', stellen: 0 }] });
  const a = abfrageBauen(Q, d, O);
  const e = ergebnisBauen(d, a, [zeile('2026-Q1', 10, 10), zeile('2026-Q3', 2, 2), zeile('2026-Q4', 12, 12)]);
  assert.deepEqual(e.gruppen.map((g) => g.label), ['Q1', 'Q2', 'Q3', 'Q4']);
  assert.deepEqual(e.werte.k1, [10, 0, null, 12]);
  assert.deepEqual(e.werte.b1, [10, 10, null, 22]);
  assert.equal(e.gesamt.k1, 12, 'Bestand: Gesamtwert = letzter Zeitraum');
  const einzel = ergebnisBauen(def(), abfrageBauen(Q, def(), O), [zeile(null, 2, 2, true)]);
  assert.equal(einzel.gesamt.k1, null);
  assert.deepEqual(einzel.hinweise, ['Weniger als 3 Personen – Wert ausgeblendet.']);
  assert.equal(kacheln(def(), einzel)[0].value, '–');
});

test('Formeln prüfen: Bezug nur auf vorher stehende Felder; Vorjahr nötig?', () => {
  const d = def({ berechnet: [{ id: 'b1', name: 'A', formel: 'b2 + 1', einheit: '', stellen: 0 }, { id: 'b2', name: 'B', formel: 'k1', einheit: '', stellen: 0 }] });
  assert.throws(() => formelnPruefen(d), /„B“ steht erst weiter unten/);
  assert.throws(() => formelnPruefen(def({ berechnet: [{ id: 'b1', name: 'A', formel: 'b1', einheit: '', stellen: 0 }] })), /weiter unten \(oder ist das Feld selbst\)/);
  assert.throws(() => formelnPruefen(def({ ausgabe: { ...def().ausgabe, reihen: ['k5'] } })), /Kennzahl „k5“ gibt es nicht/);
  formelnPruefen(def({ berechnet: [{ id: 'b1', name: 'A', formel: 'k1 * 2', einheit: '', stellen: 0 }] }));
  assert.equal(vorjahrNoetig(def()), true, 'Kachel zeigt das Vorjahr');
  assert.equal(vorjahrNoetig(def({ ausgabe: { ...def().ausgabe, art: 'TABELLE' } })), false);
  assert.equal(vorjahrNoetig(def({ ausgabe: { ...def().ausgabe, art: 'TABELLE' }, berechnet: [{ id: 'b1', name: 'A', formel: 'VORJAHR(k1)', einheit: '', stellen: 0 }] })), true);
});

test('Sperren der Felder: Bank- und Kontaktdaten, Geheimnisse nie freigebbar', () => {
  for (const s of ['iban1', 'bic1', 'abwkontoinh', 'pw_hash', 'token', 'mandatsrefenz', 'n8n_mail_key', 'bank1', 'blz1']) assert.deepEqual(spalteGesperrt('mitglieder', s, []), { gesperrt: true, immer: true }, s);
  for (const s of ['email', 'telefon6', 'strasse', 'vorname', 'nachname', 'notiz']) assert.deepEqual(spalteGesperrt('mitglieder', s, null), { gesperrt: true, immer: false }, s);
  assert.deepEqual(spalteGesperrt('mitglieder', 'geburtsdatum', null), { gesperrt: true, immer: false }, 'Vorgabe der bekannten Tabelle');
  assert.deepEqual(spalteGesperrt('mitglieder', 'email', []), { gesperrt: false, immer: false }, 'in der Administration freigegeben');
  assert.deepEqual(spalteGesperrt('mitglieder', 'geschlecht', null), { gesperrt: false, immer: false });
  assert.deepEqual(feldTyp('timestamp with time zone'), { typ: 'DATUM', zeitstempel: true });
  assert.equal(feldTyp('bytea'), null);
  assert.equal(feldTyp('jsonb'), null);
});
