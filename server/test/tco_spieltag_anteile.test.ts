/**
 * Rechnungen ohne Hallenbuchung → „Aus Spielbericht“ (modules/tco/server/halle/spieltag-anteile.ts) – ohne Datenbank:
 * Winterhallenrunde, eigene Mannschaft bzw. SG, Einsätze je Spieler, Aufteilung auf den Cent.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leererBericht } from '../../modules/tco/server/sport/spielbericht-logik.js';
import { anteileVerteilen, eigeneSeiten, einsaetzeZaehlen, gegnerSchluessel, istEigeneMannschaft, istJugend, istWinterhallenrunde, konkurrenzAusLiga } from '../../modules/tco/server/halle/spieltag-anteile.js';
import type { SbDaten } from '../../modules/tco/server/sport/spielbericht-logik.js';

test('Winterhallenrunde: 1. Oktober bis 30. April', () => {
  for (const d of ['2026-10-01', '2026-12-31', '2027-01-15', '2027-04-30']) assert.ok(istWinterhallenrunde(d), d);
  for (const d of ['2026-09-30', '2027-05-01', '2026-07-12']) assert.ok(!istWinterhallenrunde(d), d);
});

test('eigene Mannschaft: gleicher Verein oder Spielgemeinschaft mit dem eigenen Ort', () => {
  assert.ok(istEigeneMannschaft('TC Oberthal 2', 'TC Oberthal'));
  // Stammdaten-Name mit Rechtsform, Gründungsjahr oder ausgeschrieben: eigene Mannschaften bleiben eigene (nicht nur die SG)
  for (const stamm of ['TC Oberthal e.V.', 'TC Oberthal e. V.', 'TC Oberthal 1975 e.V.', 'Tennisclub Oberthal e.V.', 'Tennis-Club Oberthal']) {
    assert.ok(istEigeneMannschaft('TC Oberthal 1', stamm), stamm);
    assert.ok(istEigeneMannschaft('SG Altenkessel/Oberthal 1', stamm), `SG ${stamm}`);
    assert.ok(!istEigeneMannschaft('TV Oberthal 1', stamm), `fremder Verein im selben Ort ${stamm}`);
    assert.ok(!istEigeneMannschaft('TC Riegelsberg 2', stamm));
  }
  assert.ok(istEigeneMannschaft('SG Altenkessel/Oberthal 1', 'TC Oberthal'));
  assert.ok(istEigeneMannschaft('SG Oberthal-Namborn', 'TC Oberthal'));
  assert.ok(!istEigeneMannschaft('SG Niedtal 1', 'TC Oberthal'));
  assert.ok(!istEigeneMannschaft('TV Oberthal 1', 'TC Oberthal'), 'anderer Verein im selben Ort ist keine SG');
  assert.ok(!istEigeneMannschaft('TC Oberthal 1', null));
  assert.deepEqual(eigeneSeiten('TV Musterdorf 1', 'SG Altenkessel/Oberthal 1', 'TC Oberthal'), ['b']);
  assert.deepEqual(eigeneSeiten('TC Oberthal 1', 'TC Oberthal 2', 'TC Oberthal'), ['a', 'b']);
});

const sp = (name: string, id_nr: string | null = null) => ({ rang: 1, name, id_nr });
const m = (a: unknown[], b: unknown[]) => ({ a, b, saetze: [], wertung: 'gespielt', sieger: null });
const BERICHT = {
  format: '4er', osr: '', zuschauer: null, beginn: '', ende: '', bemerkungen: '',
  einzel: [m([sp('Anna A', '1')], [sp('X')]), m([sp('Berta B', '2')], [sp('Y')]), m([sp('Carla C')], [sp('Z')]), m([null], [sp('W')])],
  doppel: [m([sp('Anna A', '1'), sp('Berta B', '2')], [sp('X'), sp('Y')]), m([sp('carla  c'), sp('Dora D')], [sp('Z'), sp('W')])],
} as unknown as SbDaten;

test('Einsätze: Einzel und Doppel bzw. nur eines; gleicher Spieler über ID-Nr. bzw. Namen, leere Plätze zählen nicht', () => {
  const z = (art?: 'beide' | 'einzel' | 'doppel') => einsaetzeZaehlen(BERICHT, ['a'], art).map((e) => [e.name, e.einzel, e.doppel, e.einsaetze]);
  assert.deepEqual(z(), [['Anna A', 1, 1, 2], ['Berta B', 1, 1, 2], ['Carla C', 1, 1, 2], ['Dora D', 0, 1, 1]]);
  assert.deepEqual(z('einzel'), [['Anna A', 1, 0, 1], ['Berta B', 1, 0, 1], ['Carla C', 1, 0, 1]]);
  assert.deepEqual(z('doppel'), [['Anna A', 0, 1, 1], ['Berta B', 0, 1, 1], ['carla  c', 0, 1, 1], ['Dora D', 0, 1, 1]]);
  assert.deepEqual(einsaetzeZaehlen(BERICHT, ['b']).map((e) => e.name), ['X', 'Y', 'Z', 'W'], 'Gastseite');
  assert.deepEqual(einsaetzeZaehlen(BERICHT, []), []);
});

test('Aufteilung: im Verhältnis der Einsätze, Summe auf den Cent, gleiche Gewichte wie bisher', () => {
  assert.deepEqual(anteileVerteilen(7000, [2, 2, 2, 1]), [2000, 2000, 2000, 1000]);
  const a = anteileVerteilen(10000, [2, 2, 2, 1, 1, 1]);
  assert.equal(a.reduce((x, y) => x + y, 0), 10000);
  assert.deepEqual(a, [2223, 2222, 2222, 1111, 1111, 1111]);
  // gleiche Gewichte: Cent-Rest auf die ersten (wie die bisherige gleichmäßige Splitbuchung)
  assert.deepEqual(anteileVerteilen(1000, [1, 1, 1]), [334, 333, 333]);
  assert.deepEqual(anteileVerteilen(500, [0, 0]), [250, 250], 'ohne Gewichte gleichmäßig');
  assert.deepEqual(anteileVerteilen(500, []), []);
  assert.deepEqual(anteileVerteilen(0, [1, 2]), [0, 0]);
  assert.deepEqual(anteileVerteilen(-301, [1, 2]), [-100, -201], 'Gutschrift');
});

test('Mannschaft aus der Liga: Konkurrenz vor Spielklasse bzw. Runde', () => {
  assert.equal(konkurrenzAusLiga('Herren 40 Verbandsliga VL 2'), 'Herren 40');
  assert.equal(konkurrenzAusLiga('Herren 40 Winter Bezirksliga'), 'Herren 40');
  assert.equal(konkurrenzAusLiga('Damen  Oberliga Gr. 1'), 'Damen');
  assert.equal(konkurrenzAusLiga('Junioren U15 Bezirksklasse'), 'Junioren U15');
  assert.equal(konkurrenzAusLiga('Herren 50 KL 3'), 'Herren 50');
  assert.equal(konkurrenzAusLiga('Herren Winter'), 'Herren');
  assert.equal(konkurrenzAusLiga('Mixed'), 'Mixed', 'ohne Spielklasse die ganze Liga');
});

test('Rechnungen verwalten: Jugendmannschaften werden nie abgerechnet', () => {
  for (const l of ['Ju U15 Bezirksliga', 'Junioren U18 Verbandsliga', 'Juniorinnen U12', 'Mäd U14 BL', 'Midcourt U10 Bezirksliga', 'U12 Mixed Kleinfeld', 'Knaben Bezirksliga']) assert.ok(istJugend(l), l);
  for (const l of ['Herren 40 Verbandsliga VL 2', 'Damen Landesliga LL', 'Mixed Aktive LL', 'Herren VL', 'Herren 30 SL', 'H50 BL']) assert.ok(!istJugend(l), l);
});

test('Rechnungen verwalten: Spieler aus der Meldeliste des Gegners zählen nie', () => {
  const sp = (name: string, id: string | null) => ({ rang: 1, name, id_nr: id, mannschaft: 1 });
  const d = leererBericht('4er');
  d.einzel[0].a = [sp('Fritz Gegner', 'G1')]; d.einzel[0].b = [sp('Otto Unser', 'U1')];
  // versehentlich auf unserer Seite (Gast): ein Gegner
  d.einzel[1].a = [sp('Karl Gegner', 'G2')]; d.einzel[1].b = [sp('Fritz Gegner', 'G1')];
  d.einzel[2].b = [sp('Paul Unser', null)];
  const gegner = gegnerSchluessel([{ id_nr: 'G1', vorname: 'Fritz', nachname: 'Gegner' }, { id_nr: 'G2', vorname: 'Karl', nachname: 'Gegner' }, { id_nr: 'U1', vorname: 'Otto', nachname: 'Unser' }],
    [{ id_nr: 'U1', vorname: 'Otto', nachname: 'Unser' }]);
  assert.ok(!gegner.has('id:U1'), 'steht auch in unserer Liste (Spielgemeinschaft)');
  assert.deepEqual(einsaetzeZaehlen(d, ['b'], 'beide', gegner).map((e) => e.name), ['Otto Unser', 'Paul Unser']);
  assert.deepEqual(einsaetzeZaehlen(d, ['b']).map((e) => e.name), ['Otto Unser', 'Fritz Gegner', 'Paul Unser'], 'ohne Liste wie bisher');
});
