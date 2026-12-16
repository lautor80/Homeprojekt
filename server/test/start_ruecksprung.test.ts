import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lesen = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('Startseite: Rücksprung zur Kachel – merken beim Öffnen, Sprung beim Laden, Bereich in der Kennung', () => {
  const home = lesen('web/src/pages/HomePage.tsx');
  assert.ok(home.includes('useStartRuecksprung(wurzel)'));
  assert.ok(home.includes('startStelleMerken(anker'));
  // jede Kachelgruppe (Behälter) hat ihre eigene Kennung – Favoriten getrennt vom eigentlichen Bereich
  assert.ok(home.includes('anker={(pfad) => startAnker(behaelter, pfad)}'), 'Anker je Behälter');
  assert.ok(home.includes("flaeche(favApps, 'Favoriten'"), 'Favoriten getrennt vom eigentlichen Bereich');
  assert.ok(lesen('web/src/components/Tile.tsx').includes('data-start-anker={anker}'));
  const r = lesen('web/src/startRuecksprung.ts');
  assert.ok(r.includes('sessionStorage'), 'je Browser-Tab');
  assert.ok(r.includes('sessionStorage.removeItem'), 'Merker nur einmal');
  assert.ok(r.includes('ResizeObserver'), 'nachjustieren, solange Kennzahlen nachladen');
});
