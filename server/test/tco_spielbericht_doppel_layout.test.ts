/**
 * Spielbericht, Doppel: die beiden Partner einer Seite stehen untereinander (volle Breite, Namen lesbar),
 * die Positionssumme rechts daneben über beide Zeilen.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lies = (p: string) => readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), 'utf8');

test('Doppel: Partner untereinander, Summe rechts über beide Zeilen', () => {
  const css = lies('modules/tco/web/sport/spielbericht.css');
  const paar = css.match(/\.portal-spb__paar \{([^}]*)\}/)?.[1] ?? '';
  assert.match(paar, /display: grid/);
  assert.match(paar, /grid-template-columns: minmax\(0, 1fr\) auto/);
  assert.match(css, /\.portal-spb__paar > :not\(\.portal-spb__summe-pos\) \{[^}]*grid-column: 1/);
  assert.match(css, /\.portal-spb__paar > \.portal-spb__summe-pos \{[^}]*grid-row: 1 \/ span 2/);
});

test('Doppel: Zeile unter den Feldern nennt nur noch die Einzel-Positionen', () => {
  const sb = lies('modules/tco/web/sport/Spielbericht.tsx');
  assert.ok(sb.includes('`Einzel-Pos. ${doppelSumme(d, s, m).pos'));
  assert.ok(!sb.includes('${x.name} / ${y.name}'));
});
