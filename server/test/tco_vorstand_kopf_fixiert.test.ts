/**
 * Vorstandssitzung: Die Seite füllt den Bildschirm und rollt selbst nicht. Die linke Spalte rollt für sich; rechts steht die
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

test('die Sitzung füllt den Bildschirm: linke Spalte rollt für sich, rechts rollen nur die Punkte im eigenen Rahmen', () => {
  const css = lies('modules/tco/web/vorstand/vorstand.css');
  // Höhe beider Spalten: sichtbarer Bereich unter dem Seitentitel abzüglich dessen, was über den Spalten steht
  assert.match(css, /--vs-hoehe:\s*calc\(100vh - var\(--vs-oben[^;]*var\(--vs-vor/);
  const links = /\.portal-vs__links\s*\{([^}]*max-height[^}]*)\}/.exec(css);
  assert.ok(links, 'linke Spalte mit eigener Höhe');
  assert.match(links![1], /max-height:\s*var\(--vs-hoehe\)/);
  assert.match(links![1], /overflow-y:\s*auto/);
  assert.match(css, /\.portal-vs__rechts \{ max-height: var\(--vs-hoehe\); \}/);
  const ab = /\.portal-section\.portal-vs__agenda\s*\{([^}]*)\}/.exec(css);
  assert.ok(ab, 'Regel für den Abschnitt');
  assert.match(ab![1], /display:\s*flex/);
  assert.match(ab![1], /min-height:\s*0/);
  const body = /\.portal-section\.portal-vs__agenda > \.portal-section__body\s*\{([^}]*)\}/.exec(css);
  assert.ok(body, 'Regel für den Rahmen der Punkte');
  assert.match(body![1], /overflow-y:\s*auto/);
  assert.match(body![1], /min-height:\s*0/);
  assert.match(lies('modules/tco/web/vorstand/Sitzung.tsx'), /setProperty\('--vs-vor'/);
});
