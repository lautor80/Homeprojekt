/**
 * Auswertungen als Ablauf (#704): Knoten und Kanten aus einer Definition, Anordnung, Lage im Schema (ohne Datenbank).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ablaufAus, ablaufLage, ergebnisKnoten, ablaufPosBereinigen, feldEntfernen, feldGenutzt, genutzteFelder, knotenEntfernbar, knotenEntfernen, verbindungPruefen, verbindungsZiel, type AblaufNamen } from '../../modules/tco/server/werte/ablauf.js';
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
  // Stufe E1: Werte lassen sich Ergebnissen zuordnen – nicht aber Filtern o. ä., und nicht bei einer Liste
  assert.equal(verbindungPruefen('WERT', 'ERGEBNIS'), null);
  assert.equal(verbindungPruefen('BERECHNET', 'ERGEBNIS'), null);
  assert.match(verbindungPruefen('WERT', 'FILTER')!, /nur zu einem Ergebnis/);
  assert.match(verbindungPruefen('WERT', 'ERGEBNIS', true)!, /Liste/);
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

// ---------------------------------------------------------------- Stufe L3: Ergebnis „Liste“
import { abfrageBauen } from '../../modules/tco/server/werte/abfrage.js';
import { listeBauen, tabelle, vorjahrNoetig, zelleText } from '../../modules/tco/server/werte/ergebnis.js';
import { darstellungSetzen } from '../../modules/tco/server/werte/designer.js';
import type { Quelle, Spalte } from '../../modules/tco/server/werte/modell.js';

const sp = (name: string, typ: Spalte['typ']): Spalte => ({ name, typ, text: name, gesperrt: false, immerGesperrt: false });
const quelle = (tabelle: string, spalten: Spalte[], verknuepfungen: Quelle['verknuepfungen'] = [], x: Partial<Quelle> = {}): Quelle => ({
  tabelle, name: tabelle, beschreibung: '', freigegeben: true, leserecht: `tco.${tabelle}:display`, person: null, zeitfeld: null, bisfeld: null,
  bekannt: true, spalten, verknuepfungen, ...x,
});
const VZ = quelle('vz_posten', [sp('adrnr', 'TEXT'), sp('betrag', 'ZAHL'), sp('datum', 'DATUM'), sp('text', 'TEXT')], [{ feld: 'adrnr', tabelle: 'mitglieder', ziel: 'adrnr', herkunft: 'SCHLUESSEL' }], { zeitfeld: 'datum' });
const MG = quelle('mitglieder', [sp('adrnr', 'TEXT'), sp('name', 'TEXT'), sp('geschlecht', 'TEXT')], [], { person: 'adrnr' });
const QL = new Map([VZ, MG].map((q) => [q.tabelle, q]));
const O = { jahr: 2026, heute: '2026-12-12' };
const liste = (p: Partial<Definition['ausgabe']> = {}, x: Partial<Definition> = {}) => def({
  ausgabe: { art: 'LISTE', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [], spalten: ['text', 'betrag'], ...p },
  filter: [{ feld: 'betrag', op: '>', wert: '0' }], gruppierung: { art: 'KEINE', einheit: 'MONAT' }, ...x,
});

test('Liste L3: Abfrage mit Spalten, Filter, Zeitraum, Sortierung und Grenze – ohne Kennzahlen', () => {
  const a = abfrageBauen(QL, liste({ sortierung: { feld: 'betrag', absteigend: true } }), O);
  assert.match(a.text, /^select t\."text" as "c0", t\."betrag" as "c1" from tco\."vz_posten" t where /);
  assert.match(a.text, /order by t\."betrag" desc nulls last, 1, 2 limit 501$/);
  assert.ok(!/count\(|sum\(/.test(a.text), 'keine Kennzahlen');
  assert.deepEqual(a.liste, [{ text: 'text', typ: 'TEXT' }, { text: 'betrag', typ: 'ZAHL' }]);
  assert.equal(a.personenbezogen, false);
  // Spalte über eine Verknüpfung → personenbezogen
  const p = abfrageBauen(QL, liste({ spalten: ['adrnr.name', 'betrag'] }), O);
  assert.match(p.text, /left join tco\."mitglieder" j1/);
  assert.equal(p.personenbezogen, true);
  assert.deepEqual(p.tabellen, ['vz_posten', 'mitglieder']);
  assert.throws(() => abfrageBauen(QL, liste({ spalten: [] }), O), /mindestens ein Feld/);
  const gesperrt = new Map(QL); gesperrt.set('mitglieder', { ...MG, spalten: [sp('adrnr', 'TEXT'), { ...sp('name', 'TEXT'), gesperrt: true }] });
  assert.throws(() => abfrageBauen(gesperrt, liste({ spalten: ['adrnr.name'] }), O), /gesperrt/);
});

test('Liste L3: Zeilen als Text, Grenze 500 mit Hinweis, Tabelle = Liste, kein Vorjahr', () => {
  const a = abfrageBauen(QL, liste({ spalten: ['text', 'betrag', 'datum'] }), O);
  const e = listeBauen(a, [{ c0: 'Bier', c1: 3.5, c2: '2026-05-01' }, { c0: null, c1: 2, c2: null }]);
  assert.deepEqual(e.liste!.kopf, ['text', 'betrag', 'datum']);
  assert.deepEqual(e.liste!.zeilen, [['Bier', '3,50', '01.05.2026'], ['', '2', '']]);
  assert.deepEqual(tabelle(liste(), e), e.liste);
  const viele = listeBauen(a, Array.from({ length: 501 }, (_x, i) => ({ c0: `x${i}`, c1: i, c2: null })));
  assert.equal(viele.liste!.zeilen.length, 500);
  assert.ok(viele.gekuerzt && /ersten 500/.test(viele.hinweise[0]));
  assert.deepEqual(listeBauen(a, []).liste!.zeilen, [['Keine Daten', '', '']]);
  assert.equal(zelleText(true, 'JANEIN'), 'Ja');
  assert.equal(vorjahrNoetig(liste()), false);
});

test('Liste L3: Darstellung, Ablauf und Verbindungen', () => {
  // Wechsel zu Liste schlägt die verwendeten Felder als Spalten vor
  const d = darstellungSetzen(def(), 'LISTE');
  assert.equal(d.ausgabe.art, 'LISTE');
  assert.deepEqual(d.ausgabe.spalten, ['adrnr.geschlecht', 'betrag']);
  assert.deepEqual(darstellungSetzen({ ...d, ausgabe: { ...d.ausgabe, art: 'TABELLE' } }, 'LISTE').ausgabe.spalten, ['adrnr.geschlecht', 'betrag'], 'Spalten bleiben');
  const { knoten, kanten } = ablaufAus(d, NAMEN);
  assert.ok(!knoten.some((k) => k.art === 'WERT'), 'Liste ohne Werte-Knoten');
  const erg = knoten.find((k) => k.id === 'ergebnis')!;
  assert.equal(erg.titel, 'Liste');
  assert.deepEqual(erg.chips, ['geschlecht', 'betrag']);
  assert.ok(kanten.some((e) => e.id === 'filter>ergebnis'));
  assert.equal(knoten.find((k) => k.id === 'gruppe')!.titel, 'zählt bei einer Liste nicht');
  assert.ok(kanten.some((e) => e.id === 'feld:adrnr>ergebnis' && e.gestrichelt));
  assert.deepEqual([...genutzteFelder(d)].sort(), ['adrnr.geschlecht', 'adrnr.status', 'betrag'].sort());
  assert.equal(verbindungPruefen('START', 'ERGEBNIS', true), null);
  assert.match(verbindungPruefen('HAT', 'ERGEBNIS', true)!, /vervielfachen/);
  assert.equal(verbindungsZiel('ERGEBNIS'), 'SPALTE');
  assert.deepEqual(feldEntfernen(d, 'betrag').ausgabe.spalten, ['adrnr.geschlecht']);
  // Schema: Liste mit Spalten und Sortierung
  const s = def({ ausgabe: { art: 'LISTE', spalten: ['text'], sortierung: { feld: 'text' } } as unknown as Definition['ausgabe'] });
  assert.deepEqual(s.ausgabe.sortierung, { feld: 'text', absteigend: false });
  assert.throws(() => def({ ausgabe: { art: 'LISTE', spalten: Array.from({ length: 13 }, (_x, i) => `f${i}`) } as unknown as Definition['ausgabe'] }));
});

test('Ablauf: Knoten entfernen – was entfernbar ist und was aus der Definition fällt', () => {
  const d = def({ ausgabe: { art: 'TABELLE', reihen: ['k1', 'b1'], linien: ['k1'], ampel: [{ kennzahl: 'k1', gut: 1, schlecht: 0 }] } as Definition['ausgabe'] });
  // Start und Ergebnis nie
  assert.equal(knotenEntfernbar(d, { art: 'START' }), false);
  assert.equal(knotenEntfernbar(d, { art: 'ERGEBNIS' }), false);
  // Wert: Kennzahl samt Reihe, Linie und Ampel weg
  const ohneK1 = knotenEntfernen(d, { art: 'WERT', bezug: 'k1' });
  assert.deepEqual(ohneK1.kennzahlen.map((k) => k.id), ['k2']);
  assert.deepEqual(ohneK1.ausgabe.reihen, ['b1']);
  assert.deepEqual(ohneK1.ausgabe.linien, []);
  assert.deepEqual(ohneK1.ausgabe.ampel, []);
  // die letzte Kennzahl bleibt
  assert.equal(knotenEntfernbar(ohneK1, { art: 'WERT', bezug: 'k2' }), false);
  assert.equal(knotenEntfernen(ohneK1, { art: 'WERT', bezug: 'k2' }), ohneK1);
  // Berechnung
  assert.deepEqual(knotenEntfernen(d, { art: 'BERECHNET', bezug: 'b1' }).berechnet, []);
  // Filter und Gruppe
  assert.deepEqual(knotenEntfernen(d, { art: 'FILTER' }).filter, []);
  assert.equal(knotenEntfernbar(def({ filter: [] }), { art: 'FILTER' }), false);
  const g = knotenEntfernen(d, { art: 'GRUPPE' }).gruppierung;
  assert.equal(g.art, 'KEINE');
  assert.equal(g.feld, null);
  assert.equal(knotenEntfernbar(def({ gruppierung: { art: 'KEINE', feld: null, einheit: 'MONAT' } }), { art: 'GRUPPE' }), false);
  // verknüpfte Tabelle: alle ihre Felder überall heraus – der Knoten verschwindet
  const ohnePfad = knotenEntfernen(d, { art: 'PFAD', bezug: 'adrnr' });
  assert.deepEqual(ohnePfad.filter, []);
  assert.equal(ohnePfad.gruppierung.art, 'KEINE');
  assert.ok(!ablaufAus(ohnePfad, NAMEN).knoten.some((k) => k.id === 'pfad:adrnr'));
});

test('Ablauf: Knoten „hat viele“ entfernen – Werte und Filter der Tabelle weg, zuletzt bleibt „Anzahl“', () => {
  const d = def({
    filter: [{ feld: 'halle_preisteile.adrnr', op: 'HAT', wert: '', bedingungen: [] }, { feld: 'adrnr.status', op: 'NICHT_LEER', wert: '', bedingungen: [] }],
    kennzahlen: [{ id: 'k1', name: 'Stunden', funktion: 'SUMME', innen: 'SUMME', ueber: 'halle_preisteile.adrnr', feld: 'stunden', filter: [], einheit: '', stellen: 0 }],
    berechnet: [],
  });
  const r = knotenEntfernen(d, { art: 'HAT', bezug: 'halle_preisteile.adrnr' });
  assert.deepEqual(r.filter.map((f) => f.feld), ['adrnr.status']);
  assert.equal(r.kennzahlen.length, 1);
  assert.equal(r.kennzahlen[0].funktion, 'ANZAHL');
  assert.equal(r.kennzahlen[0].ueber, null);
  assert.ok(!ablaufAus(r, NAMEN).knoten.some((k) => k.art === 'HAT'));
});

test('Ablauf: mehrere Ergebnisse (E1) – Knoten je Ergebnis, Werte nur zu den Ergebnissen, die sie zeigen; weitere Ergebnisse entfernbar', () => {
  const aus = def().ausgabe;
  const d = def({ ergebnisse: [{ ...aus, id: 'e2', name: 'Umsatz allein', art: 'KACHEL', reihen: ['k1'] }, { ...aus, id: 'e3', name: 'Alles', art: 'DIAGRAMM', diagramm: 'LINIE', reihen: [] }] });
  const { knoten, kanten } = ablaufAus(d, NAMEN);
  const erg = knoten.filter((k) => k.art === 'ERGEBNIS');
  assert.deepEqual(erg.map((k) => k.id), ['ergebnis', ergebnisKnoten('e2'), ergebnisKnoten('e3')]);
  assert.equal(erg[0].kopf, 'Ergebnis 1');
  assert.equal(erg[1].titel, 'Umsatz allein');
  assert.match(erg[2].kopf, /Ergebnis 3 · Diagramm · Linie/);
  const ids = new Set(kanten.map((e) => e.id));
  assert.ok(ids.has('wert:k1>ergebnis:e2'));
  assert.ok(!ids.has('wert:k2>ergebnis:e2'), 'k2 gehört nicht zu Ergebnis 2');
  for (const w of ['k1', 'k2', 'b1']) { assert.ok(ids.has(`wert:${w}>ergebnis:e3`)); assert.ok(ids.has(`wert:${w}>ergebnis`)); }
  // Ergebnis 1 mit Auswahl: nur diese Werte
  const nur = ablaufAus({ ...d, ausgabe: { ...aus, reihen: ['k2'] } }, NAMEN).kanten.map((e) => e.id);
  assert.ok(nur.includes('wert:k2>ergebnis') && !nur.includes('wert:k1>ergebnis'));
  // entfernen: nur weitere Ergebnisse
  assert.equal(knotenEntfernbar(d, { art: 'ERGEBNIS' }), false);
  assert.equal(knotenEntfernbar(d, { art: 'ERGEBNIS', bezug: 'e2' }), true);
  assert.deepEqual(knotenEntfernen(d, { art: 'ERGEBNIS', bezug: 'e2' }).ergebnisse!.map((e) => e.id), ['e3']);
  // eine Kennzahl entfernen nimmt sie auch aus den weiteren Ergebnissen
  assert.deepEqual(knotenEntfernen(d, { art: 'WERT', bezug: 'k1' }).ergebnisse![0].reihen, []);
  assert.deepEqual(feldEntfernen(d, 'betrag').ergebnisse![0].reihen, [], 'Kennzahl über das Feld fällt weg');
  // bei einer Liste gibt es keine weiteren Ergebnis-Knoten
  assert.equal(ablaufAus({ ...d, ausgabe: { ...aus, art: 'LISTE', spalten: ['betrag'] } }, NAMEN).knoten.filter((k) => k.art === 'ERGEBNIS').length, 1);
});

test('Ablauf: Zweige (Z1) – Filter/Gruppe je Zweig, Werte am Zweig, entfernen, Feld überall heraus', async () => {
  const { zweigSicht, zweigZurueck, zweigNeu, zweigEntfernen, filterKnoten, gruppeKnoten } = await import('../../modules/tco/server/werte/ablauf.js');
  const z2 = { id: 'z2', name: 'Frauen', filter: [{ feld: 'adrnr.geschlecht', op: '=' as const, wert: 'W' }], gruppierung: { art: 'FELD' as const, feld: 'adrnr.status', einheit: 'MONAT' as const },
    kennzahlen: [{ id: 'k201', name: 'Umsatz Frauen', funktion: 'SUMME' as const, feld: 'betrag', filter: [], einheit: '', stellen: 0 }] };
  const d = def({ zweige: [z2], berechnet: [{ id: 'b1', name: 'Anteil', formel: 'k201 / k1', einheit: '', stellen: 0 }] });
  const { knoten, kanten } = ablaufAus(d, NAMEN);
  const f2 = knoten.find((k) => k.id === filterKnoten('z2'))!;
  assert.equal(f2.zweig, 'z2');
  assert.equal(f2.kopf, 'Frauen · Filter');
  assert.equal(knoten.find((k) => k.id === 'filter')!.kopf, 'Zweig 1 · Filter und Zeitraum');
  assert.equal(knoten.find((k) => k.id === 'wert:k201')!.zweig, 'z2');
  const ids = new Set(kanten.map((e) => e.id));
  for (const e of ['start>filter:z2', 'filter:z2>gruppe:z2', 'gruppe:z2>wert:k201', 'feld:adrnr>filter:z2', 'feld:adrnr>gruppe:z2']) assert.ok(ids.has(e), e);
  assert.equal(gruppeKnoten(null), 'gruppe');
  // Sicht und zurück
  const t = zweigSicht(d, 'z2');
  assert.deepEqual(t.kennzahlen.map((k) => k.id), ['k201']);
  assert.deepEqual(t.berechnet, []);
  const r = zweigZurueck(d, { ...t, filter: [] }, 'z2');
  assert.deepEqual(r.zweige![0].filter, []);
  assert.deepEqual(r.kennzahlen.map((k) => k.id), ['k1', 'k2']);
  assert.equal(r.berechnet.length, 1);
  // neuer Zweig: Gruppierung wie Zweig 1, Kennzahl k301
  const n = zweigNeu(d)!;
  assert.equal(n.id, 'z3');
  assert.equal(n.kennzahlen[0].id, 'k301');
  assert.deepEqual(n.gruppierung, d.gruppierung);
  // Feld überall heraus (auch im Zweig), Zweig-Filter entfernt den Zweig samt Formel, die ihn braucht
  const ohne = feldEntfernen(d, 'adrnr.geschlecht');
  assert.deepEqual(ohne.zweige![0].filter, []);
  assert.equal(ohne.gruppierung.art, 'KEINE');
  assert.equal(knotenEntfernbar(d, { art: 'FILTER', zweig: 'z2' }), true);
  const weg = knotenEntfernen(d, { art: 'FILTER', zweig: 'z2' });
  assert.equal(weg.zweige, undefined);
  assert.deepEqual(weg.berechnet, []);
  assert.deepEqual(zweigEntfernen(d, 'z2').berechnet, []);
  // letzter Wert eines Zweigs bleibt, Gruppe des Zweigs entfernen
  assert.equal(knotenEntfernbar(d, { art: 'WERT', bezug: 'k201', zweig: 'z2' }), false);
  assert.equal(knotenEntfernen(d, { art: 'GRUPPE', zweig: 'z2' }).zweige![0].gruppierung.art, 'KEINE');
  assert.equal(knotenEntfernen(d, { art: 'GRUPPE', zweig: 'z2' }).gruppierung.art, 'FELD', 'Zweig 1 bleibt gruppiert');
});
