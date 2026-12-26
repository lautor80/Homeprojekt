/**
 * Rechnungen verwalten → Automatische Zuordnung: Summen je Tag und Person (modules/tco/web/autoSummen.ts),
 * reine Funktionen ohne Datenbank. Der erwartete Betrag zählt alle angezeigten Buchungen – auch nicht gewählte künftige.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { auswahlAbweichend, summen } from '../../modules/tco/web/autoSummen.js';

const b = (betrag: number | null, auswahl = false, fehler: string | null = null) => ({ betrag, auswahl, fehler });

test('Auto-Zuordnung: künftige, nicht gewählte Buchungen zählen zum erwarteten Betrag', () => {
  const s = summen([b(12), b(24), b(18)]);
  assert.deepEqual(s, { anzahl: 3, erwartet: 54, anzahlGewaehlt: 0, gewaehlt: 0 });
  assert.equal(auswahlAbweichend(s), true);
});

test('Auto-Zuordnung: gewählter Anteil getrennt, ohne Abweichung keine Zusatzzeile', () => {
  const teil = summen([b(12, true), b(23.75), b(47.5, true)]);
  assert.equal(teil.erwartet, 83.25);
  assert.equal(teil.gewaehlt, 59.5);
  assert.equal(teil.anzahlGewaehlt, 2);
  assert.equal(auswahlAbweichend(teil), true);
  assert.equal(auswahlAbweichend(summen([b(12, true), b(23.75, true)])), false);
});

test('Auto-Zuordnung: Preisfehler zählen nicht zum erwarteten Betrag, Cent ohne Rundungsfehler', () => {
  const s = summen([b(0.1), b(0.2), b(null, false, 'kein Preis'), b(99, false, 'Preis unklar')]);
  assert.equal(s.erwartet, 0.3);
  assert.equal(s.anzahl, 4);
  assert.deepEqual(summen([]), { anzahl: 0, erwartet: 0, anzahlGewaehlt: 0, gewaehlt: 0 });
});

test('Auto-Zuordnung: Tages- und Personenzeile zeigen den erwarteten Betrag', () => {
  const q = readFileSync(new URL('../../modules/tco/web/AutoZuordnung.tsx', import.meta.url), 'utf8');
  assert.match(q, /<SummenZelle s=\{summen\(alle\)\} \/>/);
  assert.match(q, /<SummenZelle s=\{summen\(s\)\} \/>/);
  assert.doesNotMatch(q, /portal-az__summe">\{eur\((gew|pg)\.reduce/);
});
