/** Cockpits (BI B1): Aufbau, Rechte je Bereich, Sehen/Ändern, Verschieben – ohne Datenbank (modules/tco/server/cockpit/modell.ts) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bausteinDazu, bereichErlaubt, cockpitSchema, darfAendern, darfSehen, kopieName, MAX_BAUSTEINE, standardBausteine, verschieben, type Baustein,
} from '../../modules/tco/server/cockpit/modell.js';

test('Cockpits: Bereiche der Vereinsübersicht über ihr Bereichsrecht, Eigene Werte prüfen selbst', () => {
  const darf = (r: string) => r === 'tco.dashboard:jugend';
  assert.equal(bereichErlaubt('Jugend', darf), true);
  assert.equal(bereichErlaubt('Finanzen', darf), false);
  assert.equal(bereichErlaubt('Portal', darf), false, 'Portal-Benutzer: tco.dashboard:benutzer');
  assert.equal(bereichErlaubt('Eigene Werte', darf), true);
  assert.equal(bereichErlaubt('Eigene Diagramme', darf), true);
});

test('Cockpits: eigene sehen und ändern, geteilte sehen alle und ändern alle mit Pflegerecht', () => {
  const privat = { besitzer: 'a', freigabe: 'PRIVAT' as const };
  const geteilt = { besitzer: 'a', freigabe: 'ALLE' as const };
  assert.equal(darfSehen(privat, 'a'), true);
  assert.equal(darfSehen(privat, 'b'), false);
  assert.equal(darfSehen(geteilt, 'b'), true);
  assert.equal(darfAendern(privat, 'a', true), true);
  assert.equal(darfAendern(privat, 'a', false), false, 'ohne Pflegerecht auch das eigene nicht');
  assert.equal(darfAendern(privat, 'b', true), false);
  assert.equal(darfAendern(geteilt, 'b', true), true);
});

test('Cockpits: Bausteine anhängen (Breite nach Typ), höchstens 40, verschieben', () => {
  let l: Baustein[] = [];
  l = bausteinDazu(l, 'KPI', 'MTG_GESAMT', 'a') as Baustein[];
  l = bausteinDazu(l, 'DIAGRAMM', 'ED_1', 'b') as Baustein[];
  l = bausteinDazu(l, 'TABELLE', 'HAL_ABR', 'c') as Baustein[];
  assert.deepEqual(l.map((b) => b.breite), [1, 2, 4]);
  assert.deepEqual(verschieben(l, 2, 0).map((b) => b.id), ['c', 'a', 'b']);
  assert.deepEqual(verschieben(l, 0, 9).map((b) => b.id), ['b', 'c', 'a']);
  assert.equal(verschieben(l, 5, 0), l);
  const voll = Array.from({ length: MAX_BAUSTEINE }, (_, i) => ({ id: `x${i}`, typ: 'KPI' as const, schluessel: 'MTG_GESAMT', breite: 1 }));
  assert.match(bausteinDazu(voll, 'KPI', 'MTG_GESAMT', 'y') as string, /Höchstens 40/);
});

test('Cockpits: Prüfung der Eingaben', () => {
  const ok = cockpitSchema.parse({ name: ' Jugend ', bausteine: [{ id: 'a1', typ: 'KPI', schluessel: 'JUG_MITGL', breite: '2' }] });
  assert.equal(ok.name, 'Jugend');
  assert.equal(ok.freigabe, 'PRIVAT');
  assert.equal(ok.bausteine[0].breite, 2);
  assert.throws(() => cockpitSchema.parse({ name: '', bausteine: [] }));
  assert.throws(() => cockpitSchema.parse({ name: 'x', bausteine: [{ id: 'a', typ: 'KPI', schluessel: "X';--", breite: 1 }] }));
  assert.throws(() => cockpitSchema.parse({ name: 'x', bausteine: [{ id: 'a', typ: 'KPI', schluessel: 'A_1', breite: 5 }] }));
  assert.throws(() => cockpitSchema.parse({ name: 'x', bausteine: [1, 2].map(() => ({ id: 'a', typ: 'KPI', schluessel: 'A_1', breite: 1 })) }), /eigene Id/);
});

test('Cockpits: Name der Kopie', () => {
  assert.equal(kopieName('Jugend', []), 'Jugend (Kopie)');
  assert.equal(kopieName('Jugend', ['Jugend (Kopie)']), 'Jugend (Kopie 2)');
  assert.equal(kopieName('Jugend (Kopie)', ['Jugend (Kopie)']), 'Jugend (Kopie 2)');
});

test('Standard-Cockpit „Verein“ (B4): Bereiche der Vereinsübersicht nach Recht, stabile Ids, gültiger Aufbau', () => {
  const alle = standardBausteine(() => true);
  assert.ok(alle.length > 15);
  assert.equal(new Set(alle.map((b) => b.id)).size, alle.length);
  assert.doesNotThrow(() => cockpitSchema.parse({ name: 'Verein', bausteine: alle }));
  const jugend = standardBausteine((r) => r === 'tco.dashboard:jugend');
  assert.deepEqual(jugend.map((b) => b.schluessel), ['JUG_MITGL', 'JUG_TRAINING']);
  assert.deepEqual(standardBausteine(() => false), []);
});

test('Drilldown (B2): Zeiträume und abgeleitete Definition', async () => {
  const { periodenAnfang, periodenEnde, aufschluesselnDefinition, merkmale } = await import('../../modules/tco/server/werte/aufschluesseln.js');
  assert.equal(periodenAnfang('2026-03'), '2026-03-01');
  assert.equal(periodenEnde('2026-02'), '2026-02-28');
  assert.equal(periodenAnfang('2026-Q2'), '2026-04-01');
  assert.equal(periodenEnde('2026-Q4'), '2026-12-31');
  assert.equal(periodenEnde('2024'), '2024-12-31');
  const q = {
    tabelle: 'mitglieder', name: 'Mitglieder', beschreibung: '', freigegeben: true, leserecht: null, person: 'adrnr', zeitfeld: 'eintritt', bisfeld: 'austritt',
    spalten: [
      { name: 'adrnr', typ: 'TEXT', text: 'Adressnummer', gesperrt: false, immerGesperrt: false },
      { name: 'ort', typ: 'TEXT', text: 'Ort', gesperrt: false, immerGesperrt: false },
      { name: 'geschlecht', typ: 'TEXT', text: 'Geschlecht', gesperrt: false, immerGesperrt: false },
      { name: 'iban', typ: 'TEXT', text: 'IBAN', gesperrt: true, immerGesperrt: true },
      { name: 'eintritt', typ: 'DATUM', text: 'Eintritt', gesperrt: false, immerGesperrt: false },
    ],
    verknuepfungen: [], bekannt: true,
  } as never;
  assert.deepEqual(merkmale(q).map((f: { ref: string }) => f.ref), ['ort', 'geschlecht'], 'ohne Person, ohne Gesperrtes; bekannte Merkmale zuerst');
  const d = {
    quelle: 'mitglieder', kennzahlen: [{ id: 'k1', name: 'Eintritte', funktion: 'ANZAHL', feld: null, filter: [], einheit: '', stellen: 0 }], filter: [],
    zeitraum: { art: 'JAHR', feld: null, bisFeld: null, stichtag: 'JAHRESENDE', datum: null }, gruppierung: { art: 'ZEIT', feld: null, einheit: 'MONAT' },
    berechnet: [{ id: 'b1', name: 'Kum', formel: 'KUMULIERT(k1)', einheit: '', stellen: 0 }, { id: 'b2', name: 'Doppelt', formel: 'k1*2', einheit: '', stellen: 0 }],
    ausgabe: { art: 'DIAGRAMM', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [] },
  } as never;
  const fl = aufschluesselnDefinition(d, q, { key: '2026-03' }, 'geschlecht');
  assert.deepEqual(fl.gruppierung, { art: 'FELD', feld: 'geschlecht', einheit: 'MONAT' });
  assert.equal(fl.zeitraum.art, 'ALLE');
  assert.deepEqual(fl.filter, [{ feld: 'eintritt', op: '>=', wert: '01.03.2026' }, { feld: 'eintritt', op: '<=', wert: '31.03.2026' }]);
  assert.deepEqual(fl.berechnet.map((b: { id: string }) => b.id), ['b2'], 'Kumuliert/Vorjahr entfallen');
  assert.equal(fl.ausgabe.art, 'TABELLE');
  const best = aufschluesselnDefinition({ ...(d as object), zeitraum: { art: 'STICHTAG', stichtag: 'JAHRESENDE' } } as never, q, { key: '2026-Q1' }, 'ort');
  assert.deepEqual([best.zeitraum.art, best.zeitraum.stichtag, best.zeitraum.datum], ['STICHTAG', 'DATUM', '31.03.2026']);
  assert.deepEqual(best.filter, []);
  assert.throws(() => aufschluesselnDefinition({ ...(d as object), gruppierung: { art: 'KEINE', einheit: 'MONAT' } } as never, q, { key: '2026-01' }, 'ort'), /je Monat/);
});
