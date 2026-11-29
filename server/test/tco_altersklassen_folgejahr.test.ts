/**
 * Altersklassen Folgejahr: reine Rechenlogik (ohne Datenbank) – Baum der Mitgliedergruppen nach dem Regelwerk,
 * gerechnet mit dem Alter im Folgejahr, Auswahl „Für Meldung irrelevant“.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { folgejahrBaum, type FjGruppe, type FjPerson, type FjRegel } from '../../modules/tco/server/gruppen/folgejahr-logik.js';

const gruppen: FjGruppe[] = [
  { id: 1, parent_id: null, name: 'Mannschaftsspieler', pfad: 'Mannschaftsspieler', ebene: 0 },
  { id: 2, parent_id: 1, name: 'Jugend', pfad: 'Mannschaftsspieler › Jugend', ebene: 1 },
  { id: 3, parent_id: 2, name: 'Kleinfeld', pfad: 'Mannschaftsspieler › Jugend › Kleinfeld', ebene: 2 },
  { id: 4, parent_id: 2, name: 'Midfeld', pfad: 'Mannschaftsspieler › Jugend › Midfeld', ebene: 2 },
  { id: 5, parent_id: 1, name: 'U15 Weiblich', pfad: 'Mannschaftsspieler › U15 Weiblich', ebene: 1 },
  { id: 9, parent_id: null, name: 'Vorstand', pfad: 'Vorstand', ebene: 0 },
];
const regel = (gruppe_id: number, alter_von: number | null, alter_bis: number | null, geschlecht: '' | 'M' | 'W' = ''): FjRegel => ({ gruppe_id, alter_von, alter_bis, jahrgang: true, geschlecht });
const regeln = [regel(2, null, 13), regel(3, 4, 8), regel(4, 8, 10), regel(5, 13, 15, 'W')];
const p = (adrnr: string, name: string, geburtsdatum: string | null, geschlecht: '' | 'M' | 'W', x: Partial<FjPerson> = {}): FjPerson => ({ adrnr, name, geburtsdatum, geschlecht, irrelevant: false, gemeldet: false, ...x });
const personen = [
  p('A', 'Ass, Anna', '2019-06-01', 'W'),                        // 2027: 8 → Kleinfeld und Midfeld
  p('B', 'Ball, Ben', '2015-12-31', 'M', { gemeldet: true }),    // 2027: 12 → Jugend direkt
  p('C', 'Cross, Cleo', '2012-03-03', 'W', { irrelevant: true }), // 2027: 15 → U15 Weiblich
  p('D', 'Drop, Dan', '2010-03-03', 'M'),                         // 2027: 17 → passt zu nichts
  p('E', 'Ohne, Datum', null, 'W'),
];
const von = (k: ReturnType<typeof folgejahrBaum>, id: number) => k.find((x) => x.id === id)!;

test('Baum im Folgejahr: nur Gruppen mit Regel und ihre übergeordneten, Geburtsjahr und Alter je Person', () => {
  const k = folgejahrBaum(gruppen, regeln, personen, 2027);
  assert.deepEqual(k.map((x) => x.id), [1, 2, 3, 4, 5], 'Vorstand (ohne Regel) erscheint nicht');
  assert.deepEqual(von(k, 3).mitglieder, [{ adrnr: 'A', name: 'Ass, Anna', geburtsjahr: 2019, alter: 8, irrelevant: false, gemeldet: false }]);
  assert.deepEqual(von(k, 4).mitglieder.map((m) => m.adrnr), ['A']);
  // Hierarchie: Anna gehört über die Untergruppen zur Jugend, Ben direkt
  assert.deepEqual(von(k, 2).mitglieder.map((m) => [m.adrnr, m.geburtsjahr, m.alter, m.gemeldet]), [['B', 2015, 12, true]]);
  assert.equal(von(k, 2).gesamt, 2);
  assert.equal(von(k, 2).regel, 'bis 13 Jahre (Kalenderjahr zählt)');
  assert.deepEqual(von(k, 5).mitglieder.map((m) => [m.adrnr, m.alter, m.irrelevant]), [['C', 15, true]]);
  assert.equal(von(k, 1).regel, null);
  assert.deepEqual(von(k, 1).mitglieder, []);
  assert.equal(von(k, 1).gesamt, 3);
});

test('Das Jahr entscheidet: im laufenden Jahr steht Anna nur im Kleinfeld, 2029 nur im Midfeld', () => {
  const k26 = folgejahrBaum(gruppen, regeln, personen, 2026);
  assert.deepEqual(von(k26, 3).mitglieder.map((m) => [m.adrnr, m.alter]), [['A', 7]]);
  // „Kalenderjahr zählt“: Ben wird 2026 erst am 31.12. elf und zählt das ganze Jahr noch zu 8–10
  assert.deepEqual(von(k26, 4).mitglieder.map((m) => [m.adrnr, m.alter]), [['B', 11]]);
  assert.deepEqual(von(k26, 5).mitglieder.map((m) => m.adrnr), ['C']);
  const k28 = folgejahrBaum(gruppen, regeln, personen, 2029);
  assert.deepEqual(von(k28, 3).mitglieder, []);
  assert.deepEqual(von(k28, 4).mitglieder.map((m) => [m.adrnr, m.alter]), [['A', 10]]);
  // Ben ist 2030 das ganze Jahr mindestens 14 und fällt aus der Jugend
  assert.equal(von(folgejahrBaum(gruppen, regeln, personen, 2030), 2).mitglieder.length, 0);
});

test('Auswahl „Für Meldung irrelevant“: ausblenden, alle, nur diese', () => {
  assert.deepEqual(von(folgejahrBaum(gruppen, regeln, personen, 2027, 'OHNE'), 5).mitglieder, []);
  assert.equal(von(folgejahrBaum(gruppen, regeln, personen, 2027, 'OHNE'), 1).gesamt, 2);
  const nur = folgejahrBaum(gruppen, regeln, personen, 2027, 'NUR');
  assert.deepEqual(nur.flatMap((x) => x.mitglieder.map((m) => m.adrnr)), ['C']);
  assert.equal(von(nur, 1).gesamt, 1);
});

test('Regel ohne „Kalenderjahr zählt“ prüft das im Jahr erreichte Alter; verwaiste Gruppe steht oben', () => {
  const k = folgejahrBaum([{ id: 7, parent_id: 99, name: 'Herren 30', pfad: 'Herren 30', ebene: 0 }], [{ gruppe_id: 7, alter_von: 30, alter_bis: 39, jahrgang: false, geschlecht: 'M' }],
    [p('X', 'Dreißig, Tom', '1997-12-30', 'M'), p('Y', 'Jung, Tim', '1998-01-01', 'M')], 2027);
  assert.equal(k[0].parent_id, null);
  assert.deepEqual(k[0].mitglieder.map((m) => [m.adrnr, m.alter]), [['X', 30]]);
});
