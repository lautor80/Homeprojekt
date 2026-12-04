/**
 * Filterzeile im Kopfbereich: UI5-Select hat eine feste Mindestbreite und ragte bei „Geburtstage und Jubiläen“ über den
 * Filter „Jahr“ (7rem) ins Suchfeld – das Pfeil-Icon lag mitten im Platzhaltertext. Felder füllen deshalb genau ihren Filter,
 * die Checkbox fluchtet links mit ihrer Beschriftung.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(import.meta.dirname, '..', '..', 'web/src/styles.css'), 'utf8');

test('Filterfelder füllen die Breite ihres Filters (Select, Input, Datum)', () => {
  const regel = css.match(/\.portal-filter > :is\(([^)]*)\) \{([^}]*)\}/);
  assert.ok(regel, 'Regel für Felder in .portal-filter fehlt');
  for (const el of ['ui5-select', 'ui5-input', 'ui5-date-picker']) assert.ok(regel[1].includes(el), `${el} fehlt`);
  assert.match(regel[2], /width: 100%/);
  assert.match(regel[2], /min-width: 0/);
});

test('Checkbox in der Filterzeile fluchtet mit ihrer Beschriftung', () => {
  assert.match(css, /\.portal-filter > ui5-checkbox \{[^}]*margin-inline-start: calc\(-1/);
});
