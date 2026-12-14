/**
 * Vorstandssitzung: Die Bildlaufleiste der Seite rollt nur die linke Spalte, alles andere bleibt stehen; rechts steht die
 * Kopfzeile „Tagesordnung und Protokoll“ (mit „Aus dem Parkplatz“ und „+ Tagesordnungspunkt“) fest, nur die
 * Tagesordnungspunkte rollen in einem eigenen Rahmen.
 * Hintergrund: Die Karte (portal-section) schneidet mit overflow: hidden ab – ein „sticky“ Kopf darin wirkt nicht; und der
 * Seitentitel der DynamicPage liegt über dem Rollbereich, daher die gemessene Höhe (--vs-titel, --vs-oben).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lies = (p: string) => readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), 'utf8');

test('Abschnitt „Tagesordnung und Protokoll“ trägt die Klasse; Höhe des Seitentitels wird gemessen', () => {
  const tsx = lies('modules/tco/web/vorstand/Sitzung.tsx');
  assert.match(tsx, /title="Tagesordnung und Protokoll"[^>]*className="portal-vs__agenda"/);
  assert.match(tsx, /ui5-dynamic-page-title/);
  assert.match(tsx, /setProperty\('--vs-titel'/);
  assert.match(tsx, /setProperty\('--vs-oben'/);
});

test('die Bildlaufleiste der Seite rollt nur die linke Spalte: rechts und der Bereich darüber bleiben stehen', () => {
  const css = lies('modules/tco/web/vorstand/vorstand.css');
  // rechte Spalte bleibt an ihrem Platz und reicht bis zum unteren Rand
  const rechts = /\.portal-vs__rechts\s*\{([^}]*sticky[^}]*)\}/.exec(css);
  assert.ok(rechts, 'rechte Spalte steht fest');
  assert.match(rechts![1], /top:\s*calc\(var\(--vs-titel[^;]*var\(--vs-vor/);
  assert.match(rechts![1], /height:\s*calc\(100vh - var\(--vs-oben[^;]*var\(--vs-vor/);
  // die linke Spalte rollt mit der Seite – keine eigene Höhe, kein eigener Rollbalken
  assert.doesNotMatch(css, /\.portal-vs__links\s*\{[^}]*overflow-y/);
  const ab = /\.portal-section\.portal-vs__agenda\s*\{([^}]*)\}/.exec(css);
  assert.ok(ab, 'Regel für den Abschnitt');
  assert.match(ab![1], /display:\s*flex/);
  assert.match(ab![1], /min-height:\s*0/);
  const body = /\.portal-section\.portal-vs__agenda > \.portal-section__body\s*\{([^}]*)\}/.exec(css);
  assert.ok(body, 'Regel für den Rahmen der Punkte');
  assert.match(body![1], /overflow-y:\s*auto/);
  assert.match(body![1], /min-height:\s*0/);
  // Abdeckung und festgehaltene Elemente über den Spalten
  assert.match(css, /\.portal-vs__deckel\s*\{[^}]*position:\s*sticky/);
  const tsx = lies('modules/tco/web/vorstand/Sitzung.tsx');
  assert.match(tsx, /className="portal-vs__deckel"/);
  assert.match(tsx, /setProperty\('--vs-vor'/);
  assert.match(tsx, /e\.style\.position = 'sticky'/);
});
