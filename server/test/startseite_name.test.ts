/**
 * Startseite (#646): Begrüßung mit dem Vornamen und gelesene Einträge, die am nächsten Tag nicht wiederkommen.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { vornameAusAnzeigename } from '../src/lib/name.js';
import { stand, type Aufgabe } from '../src/lib/arbeitsvorrat.js';

test('Vorname aus dem Anzeigenamen: „Nachname, Vorname“, Titel und Zusätze', () => {
  assert.equal(vornameAusAnzeigename('Laub, Torsten'), 'Torsten');
  assert.equal(vornameAusAnzeigename('Torsten Laub'), 'Torsten');
  assert.equal(vornameAusAnzeigename('Dr. Mia Matchball'), 'Mia');
  assert.equal(vornameAusAnzeigename('Matchball, Dr. Mia'), 'Mia');
  assert.equal(vornameAusAnzeigename('Mia Matchball (Jugend)'), 'Mia');
  assert.equal(vornameAusAnzeigename('Hallenwart'), 'Hallenwart');
  assert.equal(vornameAusAnzeigename('Laub,'), 'Laub');
});

test('Stand eines Eintrags: Angabe des Moduls schlägt Text und Datum', () => {
  const a: Aufgabe = { key: 'HH:4711', bereich: 'Kassenwart', titel: 'Budget überschritten', text: 'Hochrechnung 1.000 €', datum: '2026-12-11', icon: 'x', state: 'Negative', pfad: '/' };
  assert.notEqual(stand(a), stand({ ...a, datum: '2026-12-12' }), 'ohne Angabe zählt das Datum');
  const m = { ...a, stand: '2026:500' };
  assert.equal(stand(m), stand({ ...m, datum: '2026-12-12', text: 'Hochrechnung 1.050 €' }), 'mit Angabe: am Folgetag gleich');
  assert.notEqual(stand(m), stand({ ...m, stand: '2026:600' }));
});

/** Wächter: Ein Eintrag mit „datum: heute“ ändert sich jeden Tag – er muss angeben, was als Änderung zählt (stand) */
test('Arbeitsvorrat: Einträge mit „datum: heute“ geben ihren Stand an', () => {
  const wurzel = fileURLToPath(new URL('../../modules', import.meta.url));
  const dateien = (d: string): string[] => readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? (e.name === 'web' || e.name === 'node_modules' ? [] : dateien(join(d, e.name))) : e.name.endsWith('.ts') ? [join(d, e.name)] : []));
  const fehlt: string[] = [];
  for (const f of dateien(wurzel)) {
    const z = readFileSync(f, 'utf8').split('\n');
    z.forEach((l, i) => {
      if (!/\bdatum: heute\b(?!\()/.test(l) || !/pfad:/.test(l)) return; // nur Arbeitsvorrats-Einträge (mit Pfad)
      if (!z.slice(i, i + 5).some((x) => /\bstand: /.test(x))) fehlt.push(`${f.slice(wurzel.length)}:${i + 1}`);
    });
  }
  assert.deepEqual(fehlt, [], 'Eintrag mit datum: heute ohne stand – erscheint sonst jeden Tag wieder als ungelesen');
});
