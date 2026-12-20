/**
 * Zahlen und Beträge in deutscher Schreibweise (server/src/zahlen.ts, in der Oberfläche @core/zahlen) – Prüfung 08.12.2026:
 * eine Regel für alle Apps, dazu eine Sperrklinke gegen neue eigene Umwandlungen.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { betragLesen, betragText, eur, runden, zahlEingabe, zahlLesen, zahlOder0, zahlText } from '../src/zahlen.js';
import * as web from '../../web/src/zahlen.js';
import { betragLesen as fiBetrag } from '../../modules/tco/server/fi/bank.js';
import { betragLesen as schluesselBetrag } from '../../modules/tco/server/schluessel/regeln.js';
import { BusinessError } from '../src/errors.js';

// Beitragsrouten nur über das Modul laden (sonst Ringabhängigkeit beim Einzelimport)
await import('../../modules/tco/server/index.js');
const { betragParse } = await import('../../modules/tco/server/beitraege/routes.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('zahlLesen: Komma ist Dezimalzeichen, Punkte vor drei Ziffern sind Tausenderpunkte', () => {
  assert.equal(zahlLesen('1.234,56'), 1234.56);
  assert.equal(zahlLesen('1234,5'), 1234.5);
  assert.equal(zahlLesen('1.000'), 1000, '„1.000“ ist tausend – vorher je nach App 1 oder 1000');
  assert.equal(zahlLesen('12.345.678'), 12345678);
  assert.equal(zahlLesen('65.50'), 65.5, 'ohne Komma: einzelner Punkt vor zwei Ziffern ist Dezimalzeichen (Ziffernblock am Handy)');
  assert.equal(zahlLesen('12.5'), 12.5);
  assert.equal(zahlLesen('1.200,50 €'), 1200.5);
  assert.equal(zahlLesen(' 25,00 EUR '), 25);
  assert.equal(zahlLesen('+5'), 5);
  assert.equal(zahlLesen('−5,5'), -5.5);
  assert.equal(zahlLesen('-1.000,10'), -1000.1);
  assert.equal(zahlLesen(',5'), 0.5);
  assert.equal(zahlLesen(7.25), 7.25);
});

test('zahlLesen: leer → null, keine Zahl → NaN', () => {
  for (const leer of ['', '  ', null, undefined, '€']) assert.equal(zahlLesen(leer), null, String(leer));
  for (const falsch of ['abc', '1,2,3', '1.2.3', '-', '12a', '1.234.5']) assert.ok(Number.isNaN(zahlLesen(falsch)), falsch);
  assert.equal(zahlOder0('abc'), 0);
  assert.equal(zahlOder0(''), 0);
  assert.equal(zahlOder0('3,5'), 3.5);
});

test('betragLesen rundet auf Cent; Ausgabe 1.234,56 €', () => {
  assert.equal(betragLesen('12,345'), 12.35);
  assert.equal(betragLesen('0,005'), 0.01);
  assert.equal(runden(1.005), 1.01);
  assert.equal(betragText(1234.5), '1.234,50');
  assert.equal(betragText(null), '0,00');
  assert.equal(eur(-1234.567), '-1.234,57 €');
  assert.equal(zahlText(3.14159, 3), '3,142');
  assert.equal(zahlEingabe(1234.5), '1234,5');
  assert.equal(zahlEingabe(null), '');
  assert.equal(web.zahlLesen('1.000'), 1000, 'Oberfläche: dieselbe Datei');
});

test('Module lesen Beträge gleich: „1.000“ ist überall tausend', () => {
  assert.equal(fiBetrag('1.000'), 1000);
  assert.equal(betragParse('1.000'), 1000);
  assert.equal(schluesselBetrag('1.000'), 1000);
  assert.equal(betragParse('65,00'), 65);
  assert.equal(fiBetrag('abc'), 0, 'FI-Import: ungültig → 0 wie bisher');
  assert.ok(Number.isNaN(schluesselBetrag('x') as number));
  assert.equal(schluesselBetrag('-20'), 20, 'Hallenschlüssel: Pfand ohne Vorzeichen wie bisher');
  assert.throws(() => betragParse(''), BusinessError);
  assert.throws(() => betragParse('-5'), BusinessError);
});

function dateien(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', 'migrations'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) dateien(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

test('Sperrklinke: Zahlen aus Eingaben über zahlLesen/betragLesen – keine neuen eigenen Umwandlungen', () => {
  // Stellen mit eigener, begründeter Regel: SAP- und Bankimporte (Minus hinten, Währungskürzel), Texterkennung, Excel,
  // Zählerstände (ein Punkt ist immer Dezimalzeichen), Stunden mit Einheit, LK-Werte, Formel-Zerlegung, Einstellungen
  // in Dollar, Geokoordinaten (Punkt ist immer Dezimalzeichen, deutsches Komma nur als Alternative). Neue Stellen: bitte zahlLesen/betragLesen aus server/src/zahlen.ts bzw. @core/zahlen verwenden.
  const ausnahmen = new Set([
    'server/src/zahlen.ts', 'server/src/lib/sapcsv.ts', 'server/src/lib/paperless.ts',
    'modules/tco/server/clubhaus/logik.ts', 'modules/tco/server/fi/belege.ts', 'modules/tco/server/jt/logik.ts',
    'modules/tco/server/halle/ep3.ts', 'modules/tco/server/halle/daten.ts', 'modules/tco/server/werte/formel.ts',
    'modules/tco/server/turnier/routes.ts', 'modules/tco/server/baukasten/excel.ts', 'modules/tco/server/zaehler/logik.ts',
    'web/src/components/zaehler/StandErfassung.tsx', 'modules/tco/web/baukasten/ExcelDialog.tsx', 'modules/wca/server/logik/csv.ts',
    'modules/transport/server/index.ts', 'modules/transport/server/mailversand.ts', 'modules/transport/server/importer.ts',
    'modules/transport/server/beleg/erkennung-helfer.ts', 'modules/transport/web/beleg/uebernahme.ts',
    'web/src/pages/einstellungen/ClaudeVerbrauch.tsx', 'modules/tco/server/kalender/spielorte.ts',
  ]);
  const treffer = ['server/src', 'web/src', 'modules'].flatMap((d) => dateien(path.join(ROOT, d)))
    .map((p) => path.relative(ROOT, p).split(path.sep).join('/'))
    .filter((r) => !ausnahmen.has(r) && fs.readFileSync(path.join(ROOT, r), 'utf8').includes(".replace(',', '.')"));
  assert.deepEqual(treffer, []);
});
