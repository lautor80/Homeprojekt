/**
 * Auswertungen: Gruppen auswählen (#704, Stufe K1) – Schema, Auswahl auf dem fertigen Ergebnis, Prüfung, Ablauf (ohne Datenbank).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { benoetigt, formelnPruefen, gruppenAuswaehlen, type Ergebnis } from '../../modules/tco/server/werte/ergebnis.js';
import { ablaufAus, knotenEntfernbar, knotenEntfernen, verbindungPruefen, type AblaufNamen } from '../../modules/tco/server/werte/ablauf.js';
import { ausgabenOhne, type Definition } from '../../modules/tco/server/werte/modell.js';
import { definitionSchema } from '../../modules/tco/server/werte/schema.js';

const def = (p: Record<string, unknown> = {}): Definition => definitionSchema.parse({
  quelle: 'mitglieder',
  kennzahlen: [{ id: 'k1', name: 'Anzahl', funktion: 'ANZAHL' }, { id: 'k2', name: 'Summe', funktion: 'SUMME', feld: 'betrag' }],
  gruppierung: { art: 'FELD', feld: 'ort' },
  ausgabe: { art: 'TABELLE' },
  auswahl: { bedingungen: [{ kennzahl: 'k1', op: '>', wert: 10 }] },
  ...p,
});

const erg = (verborgen: string[] = []): Ergebnis => ({
  gruppen: ['A', 'B', 'C', 'D', 'E'].map((key) => ({ key, label: key, ...(verborgen.includes(key) ? { verborgen: true } : {}) })),
  spalten: ['k1', 'k2'].map((id) => ({ id, name: id, einheit: '', stellen: 0, berechnet: false })),
  werte: { k1: [30, 5, 12, null, 12], k2: [100, 50, 70, 10, 90] },
  gesamt: { k1: 59, k2: 320 }, vorjahr: null, hinweise: [], gekuerzt: false, zeitraumText: '2093', personenbezogen: false, gruppiert: true,
});

const namen: AblaufNamen = { quelle: 'Mitglieder', pfad: (p) => p, feld: (r) => r, kind: (u) => u };

test('Gruppenauswahl: Bedingung behält passende Gruppen, fehlende Werte und ausgeblendete Gruppen erfüllen nichts, Gesamt bleibt', () => {
  const e = gruppenAuswaehlen(def(), erg());
  assert.deepEqual(e.gruppen.map((g) => g.key), ['A', 'C', 'E']);
  assert.deepEqual(e.werte.k1, [30, 12, 12]);
  assert.deepEqual(e.werte.k2, [100, 70, 90]);
  assert.equal(e.gesamt.k1, 59);
  assert.match(e.hinweise.at(-1)!, /3 von 5 Gruppen/);
  // eine wegen Mindestgruppe ausgeblendete Gruppe bleibt weg, auch wenn ihr Wert (hier gesetzt) passen würde
  const e2 = gruppenAuswaehlen(def({ auswahl: { bedingungen: [{ kennzahl: 'k1', op: '>=', wert: 0 }] } }), erg(['A']));
  assert.deepEqual(e2.gruppen.map((g) => g.key), ['B', 'C', 'E']);
  assert.match(e2.hinweise.at(-1)!, /3 von 4 Gruppen/);
});

test('Gruppenauswahl: mehrere Bedingungen gelten gemeinsam; keine Treffer ergibt eine leere Auswahl mit Hinweis', () => {
  const d = def({ auswahl: { bedingungen: [{ kennzahl: 'k1', op: '>', wert: 10 }, { kennzahl: 'k2', op: '<', wert: 95 }] } });
  assert.deepEqual(gruppenAuswaehlen(d, erg()).gruppen.map((g) => g.key), ['C', 'E']);
  const keine = gruppenAuswaehlen(def({ auswahl: { bedingungen: [{ kennzahl: 'k1', op: '>', wert: 1000 }] } }), erg());
  assert.deepEqual(keine.gruppen, []);
  assert.deepEqual(keine.werte.k1, []);
  assert.match(keine.hinweise[0], /keine erfüllt/);
});

test('Gruppenauswahl: die größten/kleinsten n – geordnet nach dem Wert, Gleichstand in bisheriger Reihenfolge, fehlende Werte zuletzt', () => {
  const gross = gruppenAuswaehlen(def({ auswahl: { bedingungen: [], rang: { kennzahl: 'k2', anzahl: 3, absteigend: true } } }), erg());
  assert.deepEqual(gross.gruppen.map((g) => g.key), ['A', 'E', 'C']);
  const klein = gruppenAuswaehlen(def({ auswahl: { bedingungen: [], rang: { kennzahl: 'k2', anzahl: 2, absteigend: false } } }), erg());
  assert.deepEqual(klein.gruppen.map((g) => g.key), ['D', 'B']);
  // Gleichstand k1 = 12 bei C und E: C bleibt vor E; D (kein Wert) kommt nach allen mit Wert
  const gleich = gruppenAuswaehlen(def({ auswahl: { bedingungen: [], rang: { kennzahl: 'k1', anzahl: 5, absteigend: true } } }), erg());
  assert.deepEqual(gleich.gruppen.map((g) => g.key), ['A', 'C', 'E', 'B', 'D']);
  // Bedingung und Rang zusammen: erst filtern, dann die besten
  const beides = gruppenAuswaehlen(def({ auswahl: { bedingungen: [{ kennzahl: 'k1', op: '>', wert: 10 }], rang: { kennzahl: 'k2', anzahl: 2, absteigend: true } } }), erg());
  assert.deepEqual(beides.gruppen.map((g) => g.key), ['A', 'E']);
});

test('Gruppenauswahl: ohne Auswahl oder ohne Gruppen bleibt das Ergebnis unverändert (mit Hinweis ohne Gruppen)', () => {
  const e = erg();
  const { auswahl: _a, ...ohne } = def();
  assert.equal(gruppenAuswaehlen(ohne as Definition, e), e);
  assert.equal(gruppenAuswaehlen(def({ auswahl: { bedingungen: [] } }), e), e);
  const flach: Ergebnis = { ...e, gruppiert: false, gruppen: [], werte: { k1: [], k2: [] } };
  const r = gruppenAuswaehlen(def(), flach);
  assert.deepEqual(r.gruppen, []);
  assert.match(r.hinweise.at(-1)!, /keine Gruppen auszuwählen/);
});

test('Gruppenauswahl: Prüfung – unbekannter Wert, Liste, Rang; benoetigt zieht die Spalten der Auswahl mit', () => {
  formelnPruefen(def());
  assert.throws(() => formelnPruefen(def({ auswahl: { bedingungen: [{ kennzahl: 'k9', op: '>', wert: 1 }] } })), /gibt es nicht/);
  assert.throws(() => formelnPruefen(def({ auswahl: { bedingungen: [], rang: { kennzahl: 'k9', anzahl: 3, absteigend: true } } })), /gibt es nicht/);
  assert.throws(() => formelnPruefen(def({ ausgabe: { art: 'LISTE', spalten: ['name'] } })), /Liste/);
  // Schema: Operator, Anzahl, Zahl
  assert.throws(() => def({ auswahl: { bedingungen: [{ kennzahl: 'k1', op: 'ENTHAELT', wert: 1 }] } }));
  assert.throws(() => def({ auswahl: { bedingungen: [], rang: { kennzahl: 'k1', anzahl: 0, absteigend: true } } }));
  assert.throws(() => def({ auswahl: { bedingungen: [{ kennzahl: 'k1', op: '>', wert: 'abc' }] } }));
  // ein Ergebnis, das nur k2 zeigt, braucht k1 trotzdem für die Auswahl
  assert.deepEqual([...benoetigt(def({ ausgabe: { art: 'TABELLE', reihen: ['k2'] } }))].sort(), ['k1', 'k2']);
});

test('Gruppenauswahl: Kennzahl entfernen nimmt sie aus der Auswahl – ohne Rest entfällt die Auswahl', () => {
  const d = def({ auswahl: { bedingungen: [{ kennzahl: 'k1', op: '>', wert: 10 }, { kennzahl: 'k2', op: '<', wert: 5 }], rang: { kennzahl: 'k1', anzahl: 3, absteigend: true } } });
  const o = ausgabenOhne(d, (id) => id !== 'k1');
  assert.deepEqual(o.auswahl, { bedingungen: [{ kennzahl: 'k2', op: '<', wert: 5 }], rang: null });
  const leer = ausgabenOhne(def(), (id) => id !== 'k1');
  assert.equal('auswahl' in leer, true);
  assert.equal(leer.auswahl, undefined);
  // wie im Designer: `{ ...d, ...ausgabenOhne }` überschreibt die alte Auswahl
  assert.equal(({ ...def(), ...leer } as Definition).auswahl, undefined);
});

test('Ablauf: Auswahl-Knoten zwischen Werten und Ergebnis, entfernbar, nicht verbindbar', () => {
  const d = def();
  const { knoten, kanten } = ablaufAus(d, namen);
  const a = knoten.find((k) => k.art === 'AUSWAHL')!;
  assert.ok(a);
  assert.equal(a.spalte, 3);
  assert.equal(knoten.find((k) => k.id === 'ergebnis')!.spalte, 4);
  assert.ok(kanten.some((k) => k.von === 'wert:k1' && k.nach === 'auswahl'));
  assert.ok(kanten.some((k) => k.von === 'auswahl' && k.nach === 'ergebnis'));
  assert.equal(knotenEntfernbar(d, a), true);
  assert.equal(knotenEntfernen(d, a).auswahl, undefined);
  assert.match(verbindungPruefen('WERT', 'AUSWAHL')!, /Gruppenauswahl/);
  assert.match(verbindungPruefen('AUSWAHL', 'ERGEBNIS')!, /Gruppenauswahl/);
  // ohne Auswahl: kein Knoten, Ergebnis wieder in Spalte 3
  const ohne = ablaufAus(knotenEntfernen(d, a), namen).knoten;
  assert.equal(ohne.some((k) => k.art === 'AUSWAHL'), false);
  assert.equal(ohne.find((k) => k.id === 'ergebnis')!.spalte, 3);
  // Wert entfernen: Bedingung auf diesen Wert fällt mit weg
  const k1weg = knotenEntfernen(d, { art: 'WERT', bezug: 'k1' });
  assert.equal(k1weg.auswahl, undefined);
});
