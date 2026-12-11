/**
 * App „Auswertungen“ (ein Designer für Eigene Werte + Diagramme): Regeln ohne Datenbank (modules/tco/server/werte/designer.ts).
 * Felder ablegen, Darstellung vorschlagen, Diagramm-Extras ↔ Baukasten-Definition, häufige Fragen.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alsDiagramm, ausDiagramm, darstellungSetzen, darstellungVorschlag, extrasNeu, feldAblegen, haeufigeFragen, kennzahlEntfernen,
  MAX_KENNZAHLEN, naechsteId, stilVon, type DesignerFeld, type QuelleKurz,
} from '../../modules/tco/server/werte/designer.js';
import type { Definition } from '../../modules/tco/server/werte/modell.js';
import { definitionSchema as ewSchema } from '../../modules/tco/server/werte/schema.js';
import { definitionSchema as bkSchema } from '../../modules/tco/server/baukasten/schema.js';
import { basisReihe } from '../../modules/tco/server/baukasten/modell.js';

const QUELLE: QuelleKurz = {
  tabelle: 'mitglieder', name: 'Mitglieder', zeitfeld: 'eintritt', bisfeld: 'austritt',
  felder: [
    { name: 'id', typ: 'ZAHL', text: 'Id' },
    { name: 'eintritt', typ: 'DATUM', text: 'Eintritt' },
    { name: 'ort', typ: 'TEXT', text: 'Ort' },
    { name: 'geschlecht', typ: 'TEXT', text: 'Geschlecht' },
    { name: 'beitrag', typ: 'ZAHL', text: 'Beitrag' },
    { name: 'aktiv', typ: 'JANEIN', text: 'Aktiv' },
  ],
};
const feld = (name: string): DesignerFeld => {
  const f = QUELLE.felder.find((x) => x.name === name)!;
  return { ref: f.name, typ: f.typ, text: f.text };
};
const start = (): Definition => haeufigeFragen(QUELLE)[0].definition;
const ok = (x: Definition | string): Definition => {
  assert.equal(typeof x, 'object', String(x));
  return x as Definition;
};

test('Auswertungen: nächste Id', () => {
  assert.equal(naechsteId('k', []), 'k1');
  assert.equal(naechsteId('k', [{ id: 'k1' }, { id: 'k7' }]), 'k8');
  assert.equal(naechsteId('b', [{ id: 'b2' }]), 'b3');
});

test('Auswertungen: Feld anklicken legt es dorthin, wo es meist hingehört', () => {
  // Datum → Gruppe nach Zeit
  const zeit = ok(feldAblegen(start(), feld('eintritt')));
  assert.deepEqual(zeit.gruppierung, { art: 'ZEIT', feld: 'eintritt', einheit: 'MONAT' });
  // Text → Gruppe nach Feld
  assert.deepEqual(ok(feldAblegen(start(), feld('ort'))).gruppierung, { art: 'FELD', feld: 'ort', einheit: 'MONAT' });
  // Zahl → Summe als neue Kennzahl
  const summe = ok(feldAblegen(start(), feld('beitrag')));
  assert.equal(summe.kennzahlen.length, 2);
  assert.deepEqual(summe.kennzahlen[1], { id: 'k2', name: 'Summe Beitrag', funktion: 'SUMME', feld: 'beitrag', filter: [], einheit: '', stellen: 2 });
  // Text als Wert → Anzahl eindeutig
  const eindeutig = ok(feldAblegen(start(), feld('ort'), 'WERT'));
  assert.equal(eindeutig.kennzahlen[1].funktion, 'EINDEUTIG');
  assert.equal(eindeutig.kennzahlen[1].stellen, 0);
});

test('Auswertungen: Bestand (Stichtag) – Datumsfeld wird zum Feld des Zeitraums', () => {
  const bestand = haeufigeFragen(QUELLE).find((f) => f.titel === 'Bestand am Monatsende')!.definition;
  const d = ok(feldAblegen(bestand, feld('eintritt'), 'GRUPPE'));
  assert.equal(d.zeitraum.feld, 'eintritt');
  assert.deepEqual(d.gruppierung, { art: 'ZEIT', feld: null, einheit: 'MONAT' });
});

test('Auswertungen: Hinweise statt stiller Fehler', () => {
  assert.match(feldAblegen(start(), null) as string, /schon dabei/, 'Anzahl ist in der Startdefinition schon da');
  assert.match(feldAblegen(start(), null, 'GRUPPE') as string, /gruppieren/);
  assert.match(feldAblegen(start(), null, 'FILTER') as string, /Filter brauchen ein Feld/);
  let d = start();
  for (let i = 0; i < MAX_KENNZAHLEN - 1; i++) d = ok(feldAblegen(d, { ref: `x${i}`, typ: 'ZAHL', text: `X${i}` }));
  assert.equal(d.kennzahlen.length, MAX_KENNZAHLEN);
  assert.match(feldAblegen(d, feld('beitrag')) as string, /Höchstens 12/);
});

test('Auswertungen: Filter mit sinnvoller Vorgabe je Feldtyp', () => {
  let d = ok(feldAblegen(start(), feld('eintritt'), 'FILTER'));
  d = ok(feldAblegen(d, feld('aktiv'), 'FILTER'));
  d = ok(feldAblegen(d, feld('ort'), 'FILTER'));
  assert.deepEqual(d.filter, [
    { feld: 'eintritt', op: 'RELATIV', wert: '12', einheit: 'MONAT' },
    { feld: 'aktiv', op: '=', wert: 'ja' },
    { feld: 'ort', op: '=', wert: '' },
  ]);
});

test('Auswertungen: Kennzahl entfernen räumt Ausgabe-Bezüge mit ab, die letzte bleibt', () => {
  let d = ok(feldAblegen(start(), feld('beitrag')));
  d = darstellungSetzen({ ...d, gruppierung: { art: 'ZEIT', feld: null, einheit: 'MONAT' } }, 'KOMBI');
  d = { ...d, ausgabe: { ...d.ausgabe, reihen: ['k1', 'k2'], ampel: [{ kennzahl: 'k2', gut: 1, schlecht: 0 }] } };
  assert.deepEqual(d.ausgabe.linien, ['k2'], 'Kombi: alle außer der ersten als Linie');
  const weg = kennzahlEntfernen(d, 'k2');
  assert.deepEqual(weg.kennzahlen.map((k) => k.id), ['k1']);
  assert.deepEqual(weg.ausgabe.reihen, ['k1']);
  assert.deepEqual(weg.ausgabe.linien, []);
  assert.deepEqual(weg.ausgabe.ampel, []);
  assert.equal(kennzahlEntfernen(weg, 'k1'), weg, 'die letzte Kennzahl bleibt');
});

test('Auswertungen: Darstellung vorschlagen', () => {
  const d = start();
  assert.equal(darstellungVorschlag(d), 'KACHEL');
  const zeit: Definition = { ...d, gruppierung: { art: 'ZEIT', feld: null, einheit: 'MONAT' } };
  assert.equal(darstellungVorschlag(zeit), 'SAEULEN');
  assert.equal(darstellungVorschlag(zeit, 1), 'KOMBI', 'Reihe aus anderer Quelle dazu → Kombi');
  assert.equal(darstellungVorschlag({ ...zeit, zeitraum: { ...zeit.zeitraum, art: 'STICHTAG' } }), 'LINIE');
  assert.equal(darstellungVorschlag({ ...d, gruppierung: { art: 'FELD', feld: 'ort', einheit: 'MONAT' } }), 'SAEULEN');
  assert.equal(darstellungSetzen(d, 'TABELLE').ausgabe.art, 'TABELLE');
  const s = darstellungSetzen(zeit, 'LINIE');
  assert.equal(s.ausgabe.art, 'DIAGRAMM');
  assert.equal(s.ausgabe.diagramm, 'LINIE');
});

test('Auswertungen: Extras → Baukasten-Definition (Vorschau BASIS:, gesichert EW:<id>:) und zurück', () => {
  let d = ok(feldAblegen(start(), feld('beitrag')));
  d = darstellungSetzen({ ...d, gruppierung: { art: 'ZEIT', feld: 'eintritt', einheit: 'QUARTAL' } }, 'KOMBI');
  const e = { ...extrasNeu(d), vorjahr: true, ziel: { wert: 100, text: 'Ziel', achse: 'L' as const },
    reihen: [{ id: 'KAT:FI_ERTRAG:1', name: null, an: true, typ: 'linie' as const, achse: 'R' as const, farbe: '#111111', gestrichelt: true }] };
  e.stil.k1 = { typ: 'saeulen', achse: 'L', farbe: '#E2701F', an: true };

  const vorschau = alsDiagramm(d, e, null);
  assert.deepEqual(vorschau.reihen.map((r) => r.id), ['BASIS:k1', 'BASIS:k2', 'KAT:FI_ERTRAG:1']);
  assert.equal(vorschau.basis, null);
  assert.equal(vorschau.raster, 'QUARTAL');
  assert.deepEqual(vorschau.reihen.map((r) => basisReihe(r.id)), ['k1', 'k2', null]);
  assert.equal(stilVon(d, e, 'k2', 1).achse, 'R', 'Kombi: Linie rechts');
  assert.doesNotThrow(() => bkSchema.parse(vorschau), 'Vorschau ist eine gültige Baukasten-Definition');

  const gesichert = alsDiagramm(d, e, 42);
  assert.deepEqual(gesichert.reihen.map((r) => r.id), ['EW:42:k1', 'EW:42:k2', 'KAT:FI_ERTRAG:1']);
  assert.equal(gesichert.basis, 42);
  const zurueck = ausDiagramm(bkSchema.parse(gesichert));
  assert.deepEqual(zurueck.stil.k1, { typ: 'saeulen', achse: 'L', farbe: '#E2701F', an: true });
  assert.deepEqual(Object.keys(zurueck.stil), ['k1', 'k2']);
  assert.deepEqual(zurueck.reihen.map((r) => r.id), ['KAT:FI_ERTRAG:1']);
  assert.equal(zurueck.vorjahr, true);
  assert.deepEqual(zurueck.ziel, { wert: 100, text: 'Ziel', achse: 'L' });

  // altes Diagramm ohne Basis: alles sind fremde Reihen („nur Reihen“)
  const alt = ausDiagramm({ ...gesichert, basis: null });
  assert.deepEqual(alt.stil, {});
  assert.equal(alt.reihen.length, 3);
  // nur Reihen, ohne eigene Auswertung
  assert.deepEqual(alsDiagramm(null, e, null).reihen.map((r) => r.id), ['KAT:FI_ERTRAG:1']);
});

test('Auswertungen: häufige Fragen passen zur Quelle und sind gültige Eigene Werte', () => {
  const fragen = haeufigeFragen(QUELLE);
  assert.deepEqual(fragen.map((f) => f.titel), [
    'Wie viele insgesamt?', 'Wie viele je Monat?', 'Bestand am Monatsende', 'Wie lange bleiben sie? (Verbleib je Jahrgang)', 'Wie viele nach Geschlecht?', 'Beitrag je Monat',
  ]);
  for (const f of fragen) assert.doesNotThrow(() => ewSchema.parse(f.definition), f.titel);
  // ohne Zeitfeld nur, was geht
  const ohneZeit = haeufigeFragen({ ...QUELLE, zeitfeld: null, bisfeld: null, felder: [QUELLE.felder[4]] });
  assert.deepEqual(ohneZeit.map((f) => f.titel), ['Wie viele insgesamt?']);
});
