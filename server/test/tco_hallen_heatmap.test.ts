/**
 * Hallenauswertung, Stufe 1 (2026-12): zweites Gruppenfeld im Auswertungs-Designer (Paare „Wert 1 | Wert 2“) und Heatmap daraus –
 * ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abfrageBauen } from '../../modules/tco/server/werte/abfrage.js';
import { ergebnisBauen, heatmap, tabelle } from '../../modules/tco/server/werte/ergebnis.js';
import { definitionSchema } from '../../modules/tco/server/werte/schema.js';
import { BEKANNT } from '../../modules/tco/server/werte/quellen.js';
import type { Definition, Quelle, Spalte } from '../../modules/tco/server/werte/modell.js';

const sp = (name: string, typ: Spalte['typ'], extra: Partial<Spalte> = {}): Spalte => ({ name, typ, text: name, gesperrt: false, immerGesperrt: false, ...extra });
const virt = (n: string) => BEKANNT.bookings.virtuell!.find((v) => v.name === n)!;
const BOOKINGS: Quelle = {
  tabelle: 'bookings', name: 'Hallenbuchungen', beschreibung: '', freigegeben: true, leserecht: 'tco.halle:display', person: 'kunde', zeitfeld: 'datum', bisfeld: null,
  bekannt: true, verknuepfungen: [],
  spalten: [sp('datum', 'DATUM'), sp('kunde', 'TEXT'), sp('status', 'TEXT'), sp('preis', 'ZAHL'),
    ...['wochentag', 'uhrzeit', 'stunden', 'saison', 'vorlauf', 'buchungsart', 'storniert'].map((n) => sp(n, virt(n).typ, { sql: virt(n).sql }))],
};
const Q = new Map([[BOOKINGS.tabelle, BOOKINGS]]);
const O = { jahr: 2026, heute: '2026-12-17' };
const def = (x: Partial<Definition> = {}): Definition => ({
  quelle: 'bookings', kennzahlen: [{ id: 'k1', name: 'Stunden', funktion: 'SUMME', feld: 'stunden', filter: [], einheit: 'Std', stellen: 1 }], filter: [],
  zeitraum: { art: 'ALLE', stichtag: 'JAHRESENDE' }, gruppierung: { art: 'FELD', feld: 'wochentag', feld2: 'uhrzeit', einheit: 'MONAT' }, berechnet: [],
  ausgabe: { art: 'TABELLE', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [], heatmap: true }, ...x,
});

test('Heatmap: zweites Gruppenfeld wird als Paar gruppiert, Trenner fest im SQL, Felder der Hallenbuchungen berechnet', () => {
  const a = abfrageBauen(Q, def(), O);
  assert.ok(a.text.startsWith('select (coalesce(((extract(isodow from t."datum")'), a.text);
  assert.ok(a.text.includes(`|| ' | ' || coalesce((extract(hour from t."time_start")::int)::text, '')) as g`), a.text);
  assert.match(a.text, /group by grouping sets/);
  assert.equal(a.personenbezogen, true);
  // ohne zweites Feld wie bisher
  assert.doesNotMatch(abfrageBauen(Q, def({ gruppierung: { art: 'FELD', feld: 'wochentag', einheit: 'MONAT' } }), O).text, / \| /);
  // die neuen Felder lassen sich abfragen
  for (const f of ['saison', 'vorlauf', 'buchungsart', 'storniert']) assert.doesNotThrow(() => abfrageBauen(Q, def({ gruppierung: { art: 'FELD', feld: f, einheit: 'MONAT' } }), O), f);
});

test('Heatmap: Matrix aus den Paaren, Zahlen der Größe nach, Kleingruppen fehlen, Tabelle bleibt', () => {
  const d = def();
  const a = abfrageBauen(Q, d, O);
  const z = (g: string | null, w: number, personen: number, gesamt = false) => ({ g, gesamt, w_k1: w, personen });
  const e = ergebnisBauen(d, a, [z(null, 40, 30, true), z('1 Mo | 9', 2, 3), z('1 Mo | 19', 10, 5), z('4 Do | 19', 12, 6), z('4 Do | 20', 8, 4), z('7 So | 10', 1, 1)], z(null, 1, 1));
  const h = heatmap(d, e)!;
  assert.deepEqual(h.zeilen, ['1 Mo', '4 Do']);
  assert.deepEqual(h.spalten, ['9', '19', '20'], 'Uhrzeit numerisch sortiert, So 10 (1 Person) ausgeblendet');
  assert.deepEqual(h.werte, [[2, 10, null], [null, 12, 8]]);
  assert.equal(h.kennzahl, 'Stunden');
  assert.equal(h.max, 12);
  assert.deepEqual(e.gruppen.slice(0, 2).map((g) => g.key), ['1 Mo | 9', '1 Mo | 19'], 'Gruppen „natürlich“ sortiert');
  assert.equal(tabelle(d, e, 'Wochentag | Uhrzeit').zeilen[0][0], '1 Mo | 9');
  // keine Heatmap ohne Schalter, ohne zweites Feld oder bei anderer Darstellung
  assert.equal(heatmap({ ...d, ausgabe: { ...d.ausgabe, heatmap: false } }, e), null);
  assert.equal(heatmap({ ...d, ausgabe: { ...d.ausgabe, art: 'DIAGRAMM' } }, e), null);
  assert.equal(heatmap({ ...d, gruppierung: { ...d.gruppierung, feld2: null } }, e), null);
});

test('Heatmap: Schema nimmt zweites Feld und Schalter an, leeres Feld wird null', () => {
  const x = definitionSchema.parse({ ...def(), gruppierung: { art: 'FELD', feld: 'wochentag', feld2: '', einheit: 'MONAT' } });
  assert.equal(x.gruppierung.feld2, null);
  const y = definitionSchema.parse(def());
  assert.equal(y.gruppierung.feld2, 'uhrzeit');
  assert.equal(y.ausgabe.heatmap, true);
  assert.throws(() => definitionSchema.parse({ ...def(), gruppierung: { art: 'FELD', feld: 'wochentag', feld2: 'x; drop', einheit: 'MONAT' } }));
});
