/**
 * Auswertungen mit Zweigen (#704, Stufe Z1): Schema, Spalten, Zusammenführen der Zweig-Ergebnisse (ohne Datenbank).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { benoetigt, formelnPruefen, kacheln, zusammenfuehren, type Ergebnis, type Teil } from '../../modules/tco/server/werte/ergebnis.js';
import { spaltenVon, zweigDefinition, zweigVon, type Definition } from '../../modules/tco/server/werte/modell.js';
import { definitionSchema } from '../../modules/tco/server/werte/schema.js';

const def = (p: Record<string, unknown> = {}): Definition => definitionSchema.parse({
  quelle: 'mitglieder',
  kennzahlen: [{ id: 'k1', name: 'Aktive', funktion: 'ANZAHL' }],
  gruppierung: { art: 'FELD', feld: 'geschlecht' },
  zweige: [{ id: 'z2', name: 'Neueintritte', filter: [{ feld: 'eintritt', op: 'RELATIV', wert: '12', einheit: 'MONAT' }], gruppierung: { art: 'FELD', feld: 'geschlecht' },
    kennzahlen: [{ id: 'k201', name: 'Neu', funktion: 'ANZAHL' }] }],
  berechnet: [{ id: 'b1', name: 'Quote', formel: 'k201 / k1 * 100', stellen: 1 }],
  ausgabe: { art: 'TABELLE' },
  ...p,
});

const erg = (ids: string[], gruppen: [string, number[]][], gesamt: number[], gruppiert = true): Ergebnis => ({
  gruppen: gruppen.map(([key]) => ({ key, label: key })), spalten: ids.map((id) => ({ id, name: id, einheit: '', stellen: 0, berechnet: false })),
  werte: Object.fromEntries(ids.map((id, j) => [id, gruppiert ? gruppen.map(([, w]) => w[j]) : []])),
  gesamt: Object.fromEntries(ids.map((id, j) => [id, gesamt[j]])), vorjahr: null, hinweise: [], gekuerzt: false, zeitraumText: '2093',
  personenbezogen: false, gruppiert,
});

test('Zweige: Schema, Spalten (Zweig-Kennzahlen hinten), Zweig einer Kennzahl, Zweig als eigene Definition', () => {
  const d = def();
  assert.deepEqual(spaltenVon(d).map((s) => s.id), ['k1', 'b1', 'k201']);
  assert.equal(zweigVon(d, 'k1'), 'z1');
  assert.equal(zweigVon(d, 'k201'), 'z2');
  const z = zweigDefinition(d, 'z2');
  assert.deepEqual(z.kennzahlen.map((k) => k.id), ['k201']);
  assert.equal(z.filter[0].feld, 'eintritt');
  assert.deepEqual(z.berechnet, []);
  assert.equal(z.zweige, undefined);
  formelnPruefen(d);
  // doppelte Kennzahl-Ids über Zweige, Liste mit Zweigen, ungültige Zweig-Id
  assert.throws(() => formelnPruefen(def({ zweige: [{ ...d.zweige![0], kennzahlen: [{ ...d.zweige![0].kennzahlen[0], id: 'k1' }] }] })), /eigene Id/);
  assert.throws(() => formelnPruefen(def({ berechnet: [], ausgabe: { art: 'LISTE', spalten: ['name'] } })), /Zweige/);
  assert.throws(() => def({ zweige: [{ ...d.zweige![0], id: 'z1' }] }));
});

test('Zweige zusammenführen: gleiche Gruppierung → Gruppen vereinigt, Formeln über Zweige; nur gebrauchte Zweige', () => {
  const d = def();
  const teile: Teil[] = [
    { zweig: 'z1', name: 'Zweig 1', gruppierung: d.gruppierung, e: erg(['k1'], [['M', [10]], ['W', [20]]], [30]), vor: null },
    { zweig: 'z2', name: 'Neueintritte', gruppierung: d.zweige![0].gruppierung, e: erg(['k201'], [['W', [5]], ['D', [1]]], [6]), vor: null },
  ];
  const e = zusammenfuehren(d, teile, benoetigt(d));
  assert.equal(e.gruppiert, true);
  assert.deepEqual(e.gruppen.map((g) => g.key), ['M', 'W', 'D']);
  assert.deepEqual(e.werte.k1, [10, 20, null]);
  assert.deepEqual(e.werte.k201, [null, 5, 1]);
  assert.deepEqual(e.werte.b1.map((x) => (x === null ? null : Math.round(x))), [null, 25, null]);
  assert.equal(e.gesamt.b1, 20);
  assert.deepEqual(e.spalten.map((s) => s.id), ['k1', 'b1', 'k201']);
  // Ausgabe nur mit k1: nur Zweig 1
  const nur1 = zusammenfuehren({ ...d, ausgabe: { ...d.ausgabe, reihen: ['k1'] } }, teile, benoetigt({ ...d, ausgabe: { ...d.ausgabe, reihen: ['k1'] } }));
  assert.deepEqual(nur1.gruppen.map((g) => g.key), ['M', 'W']);
  assert.deepEqual(nur1.spalten.map((s) => s.id), ['k1']);
  // Formel zieht ihre Kennzahlen mit
  assert.deepEqual([...benoetigt({ ...d, ausgabe: { ...d.ausgabe, reihen: ['b1'] } })].sort(), ['b1', 'k1', 'k201']);
  // Kachel-Schlüssel nach der Stelle in der Definition
  assert.deepEqual(kacheln(d, nur1, 'EW_9').map((k) => k.key), ['EW_9_1']);
  assert.deepEqual(kacheln(d, e, 'EW_9').map((k) => k.key), ['EW_9_1', 'EW_9_2', 'EW_9_3']);
});

test('Zweige zusammenführen: unterschiedliche Gruppierung → nur Gesamtwerte mit Hinweis; Hinweise je Zweig benannt', () => {
  const d = def({ zweige: [{ ...def().zweige![0], gruppierung: { art: 'KEINE', einheit: 'MONAT' } }] });
  const t2 = erg(['k201'], [], [6], false);
  t2.hinweise = ['Keine Daten'];
  const teile: Teil[] = [
    { zweig: 'z1', name: 'Zweig 1', gruppierung: d.gruppierung, e: erg(['k1'], [['M', [10]], ['W', [20]]], [30]), vor: null },
    { zweig: 'z2', name: 'Neueintritte', gruppierung: d.zweige![0].gruppierung, e: t2, vor: null },
  ];
  const e = zusammenfuehren(d, teile, benoetigt(d));
  assert.equal(e.gruppiert, false);
  assert.deepEqual(e.gruppen, []);
  assert.deepEqual(e.gesamt, { k1: 30, k201: 6, b1: 20 });
  assert.match(e.hinweise[0], /unterschiedlich gruppierten Zweigen/);
  assert.ok(e.hinweise.includes('Neueintritte: Keine Daten'));
  // nur Zweig 1 gebraucht: Gruppen bleiben
  const s = { ...d, ausgabe: { ...d.ausgabe, reihen: ['k1'] } };
  assert.equal(zusammenfuehren(s, teile, benoetigt(s)).gruppiert, true);
});
