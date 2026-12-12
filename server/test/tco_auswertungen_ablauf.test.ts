/**
 * Auswertungen als Ablauf (#704): Knoten und Kanten aus einer Definition, Anordnung, Lage im Schema (ohne Datenbank).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ablaufAus, ablaufLage, ablaufPosBereinigen, feldEntfernen, feldGenutzt, genutzteFelder, verbindungPruefen, verbindungsZiel, type AblaufNamen } from '../../modules/tco/server/werte/ablauf.js';
import type { Definition } from '../../modules/tco/server/werte/modell.js';
import { definitionSchema } from '../../modules/tco/server/werte/schema.js';

const NAMEN: AblaufNamen = {
  quelle: 'Clubhaus: Verkäufe',
  pfad: (p) => ({ adrnr: 'Mitglieder', 'adrnr.konto': 'Konten' } as Record<string, string>)[p] ?? p,
  feld: (ref) => ref.split('.').pop()!,
  kind: (u) => (u === 'halle_preisteile.adrnr' ? 'Hallenstunden' : u),
};

const def = (p: Partial<Definition> = {}): Definition => definitionSchema.parse({
  quelle: 'vz_posten',
  kennzahlen: [{ id: 'k1', name: 'Umsatz', funktion: 'SUMME', feld: 'betrag' }, { id: 'k2', name: 'Verkäufe', funktion: 'ANZAHL' }],
  filter: [{ feld: 'adrnr.status', op: 'NICHT_LEER' }],
  gruppierung: { art: 'FELD', feld: 'adrnr.geschlecht' },
  berechnet: [{ id: 'b1', name: 'Ø', formel: 'k1 / k2' }],
  ausgabe: { art: 'TABELLE' },
  ...p,
});

test('Ablauf: Knoten aus der Definition – Start, verknüpfte Tabelle, Filter, Gruppe, Werte, Ergebnis', () => {
  const { knoten, kanten } = ablaufAus(def(), NAMEN);
  assert.deepEqual(knoten.map((k) => k.id), ['start', 'pfad:adrnr', 'filter', 'gruppe', 'wert:k1', 'wert:k2', 'wert:b1', 'ergebnis']);
  const mitglied = knoten.find((k) => k.id === 'pfad:adrnr')!;
  assert.equal(mitglied.titel, 'Mitglieder');
  assert.deepEqual(mitglied.chips.sort(), ['geschlecht', 'status']);
  assert.deepEqual(knoten.find((k) => k.id === 'start')!.chips, ['betrag']);
  assert.equal(knoten.find((k) => k.id === 'gruppe')!.titel, 'nach geschlecht');
  assert.equal(knoten.find((k) => k.id === 'ergebnis')!.titel, 'Tabelle');
  const ids = kanten.map((e) => e.id);
  for (const e of ['start>pfad:adrnr', 'start>filter', 'filter>gruppe', 'gruppe>wert:k1', 'wert:b1>ergebnis', 'feld:adrnr>filter', 'feld:adrnr>gruppe']) assert.ok(ids.includes(e), e);
  // Felder fließen gestrichelt aus der verknüpften Tabelle; gleiche Spalte → senkrecht
  assert.equal(kanten.find((e) => e.id === 'feld:adrnr>gruppe')!.gestrichelt, true);
  assert.equal(kanten.find((e) => e.id === 'start>pfad:adrnr')!.senkrecht, true);
  assert.equal(kanten.find((e) => e.id === 'filter>gruppe')!.senkrecht, true);
  assert.equal(new Set(ids).size, ids.length, 'Kanten-Ids eindeutig');
});

test('Ablauf: Pfade über mehrere Ebenen als Baum, aufgeklappte Wege ohne Feld, „hat viele“', () => {
  const d = def({
    filter: [{ feld: 'halle_preisteile.adrnr', op: 'HAT', wert: '', bedingungen: [] }],
    gruppierung: { art: 'FELD', feld: 'adrnr.konto.name', einheit: 'MONAT' },
    kennzahlen: [{ id: 'k1', name: 'Stunden', funktion: 'SUMME', innen: 'SUMME', ueber: 'halle_preisteile.adrnr', feld: 'stunden', filter: [], einheit: '', stellen: 0 }],
    berechnet: [],
  });
  const { knoten, kanten } = ablaufAus(d, NAMEN, ['adrnr', 'adrnr.zahler']);
  const ids = knoten.map((k) => k.id);
  assert.ok(ids.includes('pfad:adrnr') && ids.includes('pfad:adrnr.konto') && ids.includes('pfad:adrnr.zahler'));
  assert.ok(kanten.some((e) => e.id === 'pfad:adrnr>pfad:adrnr.konto'));
  assert.match(knoten.find((k) => k.id === 'pfad:adrnr.konto')!.kopf, /über Mitglieder/);
  const hat = knoten.find((k) => k.id === 'hat:halle_preisteile.adrnr')!;
  assert.equal(hat.titel, 'Hallenstunden');
  assert.deepEqual(hat.chips, ['stunden']);
  assert.ok(kanten.some((e) => e.id === 'hat:halle_preisteile.adrnr>wert:k1' && e.gestrichelt));
  assert.match(knoten.find((k) => k.id === 'wert:k1')!.kopf, /je Zeile/);
  assert.ok(knoten.find((k) => k.id === 'filter')!.chips.includes('hat Hallenstunden'));
});

test('Ablauf: Anordnung – breit nach Spalten mit gespeicherten Lagen, schmal untereinander', () => {
  const { knoten } = ablaufAus(def(), NAMEN);
  const breit = ablaufLage(knoten, false, { ergebnis: { x: 5, y: 7 } });
  assert.deepEqual(breit.ergebnis, { x: 5, y: 7 });
  assert.equal(breit.start.x, 0);
  assert.ok(breit['wert:k1'].x > breit.gruppe.x && breit.gruppe.x > breit.start.x);
  const schmal = ablaufLage(knoten, true, { ergebnis: { x: 5, y: 7 } });
  const ys = knoten.map((k) => schmal[k.id].y);
  assert.equal(new Set(ys).size, ys.length, 'jeder Knoten eine eigene Zeile');
  assert.notDeepEqual(schmal.ergebnis, { x: 5, y: 7 }, 'schmal ignoriert gespeicherte Lagen');
  assert.deepEqual(ablaufPosBereinigen({ ergebnis: { x: 1.4, y: 2.6 }, 'wert:k9': { x: 1, y: 1 } }, knoten), { ergebnis: { x: 1, y: 3 } });
});

test('Ablauf: Lage gehört zur Definition (Schema), rechnet nicht mit und ist begrenzt', () => {
  const d = def({ ablauf: { pos: { start: { x: 10, y: 20 } } } });
  assert.deepEqual(d.ablauf, { pos: { start: { x: 10, y: 20 } } });
  assert.equal(def().ablauf, undefined);
  assert.throws(() => def({ ablauf: { pos: { 'x y': { x: 1, y: 1 } } } }));
  assert.throws(() => def({ ablauf: { pos: { start: { x: 1e9, y: 1 } } } }));
  const viele = Object.fromEntries(Array.from({ length: 81 }, (_x, i) => [`n${i}`, { x: 0, y: 0 }]));
  assert.throws(() => def({ ablauf: { pos: viele } }));
});

test('Ablauf L2: Verbindungen nur von Tabellen an Filter, Gruppe, Wert – mit Grund', () => {
  for (const von of ['START', 'PFAD', 'HAT'] as const) {
    assert.equal(verbindungPruefen(von, 'FILTER'), null);
    assert.equal(verbindungPruefen(von, 'WERT'), null);
  }
  assert.equal(verbindungPruefen('START', 'GRUPPE'), null);
  assert.match(verbindungPruefen('HAT', 'GRUPPE')!, /mehrfach/);
  assert.match(verbindungPruefen('START', 'PFAD')!, /Beziehungen/);
  assert.match(verbindungPruefen('PFAD', 'START')!, /Beziehungen/);
  assert.match(verbindungPruefen('START', 'ERGEBNIS')!, /Werte-Knoten/);
  assert.match(verbindungPruefen('START', 'BERECHNET')!, /Werte/);
  assert.match(verbindungPruefen('FILTER', 'GRUPPE')!, /beginnen an einer Tabelle/);
  assert.match(verbindungPruefen('WERT', 'ERGEBNIS')!, /beginnen an einer Tabelle/);
  assert.ok(verbindungPruefen(undefined, 'WERT'));
  assert.equal(verbindungsZiel('GRUPPE'), 'GRUPPE');
  assert.equal(verbindungsZiel('FILTER'), 'FILTER');
  assert.equal(verbindungsZiel('WERT'), 'WERT');
});

test('Ablauf L2: Feldhaken – verwendete Felder und Feld überall herausnehmen', () => {
  const d = def({ zeitraum: { art: 'JAHR', feld: 'datum', stichtag: 'JAHRESENDE' }, ausgabe: { art: 'TABELLE', diagramm: 'SAEULEN', reihen: ['k1'], linien: ['k1'], anteil: false, summe: true, ampel: [{ kennzahl: 'k1', gut: 1, schlecht: 0 }] } });
  assert.deepEqual([...genutzteFelder(d)].sort(), ['adrnr.geschlecht', 'adrnr.status', 'betrag', 'datum']);
  assert.ok(feldGenutzt(d, 'betrag'));
  // Kennzahl über das Feld fällt weg, samt Ausgabe-Bezügen
  const a = feldEntfernen(d, 'betrag');
  assert.deepEqual(a.kennzahlen.map((k) => k.id), ['k2']);
  assert.deepEqual(a.ausgabe.reihen, []);
  assert.deepEqual(a.ausgabe.ampel, []);
  // Gruppe aufheben, Filter weg, Zeitraum auf Vorgabe
  assert.equal(feldEntfernen(d, 'adrnr.geschlecht').gruppierung.art, 'KEINE');
  assert.equal(feldEntfernen(d, 'adrnr.status').filter.length, 0);
  assert.equal(feldEntfernen(d, 'datum').zeitraum.feld, null);
  // die letzte Kennzahl wird zu „Anzahl“
  const e = feldEntfernen(def({ kennzahlen: [{ id: 'k1', name: 'Umsatz', funktion: 'SUMME', feld: 'betrag', filter: [], einheit: '', stellen: 2 }], berechnet: [] }), 'betrag');
  assert.deepEqual(e.kennzahlen.map((k) => [k.id, k.funktion, k.feld]), [['k1', 'ANZAHL', null]]);
});
