import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * CSS-Klassen gehören genau einer Datei (Fehler 22.12.2026): Die Route zum Spielort (kalender.css) nutzte den Klassennamen
 * `.portal-rt` der Kartenansicht aller Tabellen (styles.css, ResponsiveTable). Sobald der Vereinskalender geladen war,
 * galt dessen `line-height: 0` für jede Tabellenkarte im Portal – auf dem Handy lagen alle Texte übereinander.
 * Deshalb: Eine Klasse (`.portal-xyz`, `.portal-xyz__teil`) wird nur in einer CSS-Datei gestaltet; neue Bausteine wählen
 * einen eigenen Block-Namen.
 * Andere Dateien dürfen ihn nur eingeschränkt anpassen – als Nachfahre (`.portal-meins .portal-xyz`) oder zusammen mit
 * einer eigenen Klasse bzw. `:has(…)` (`.portal-xyz.portal-meins`, `.portal-xyz:has(.portal-meins)`).
 */
const ROOT = path.resolve(import.meta.dirname, '../..');

function cssDateien(): string[] {
  return ['web/src', 'modules'].flatMap((d) => fs.readdirSync(path.join(ROOT, d), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.css') && !f.includes('node_modules') && !f.includes(`${path.sep}dist${path.sep}`)).map((f) => path.join(d, f)));
}

/** Selektorliste an Kommas der obersten Ebene teilen (nicht in :is(…)/:has(…)) */
function teilen(liste: string): string[] {
  const teile: string[] = [];
  let tiefe = 0, start = 0;
  for (let i = 0; i < liste.length; i++) {
    if (liste[i] === '(') tiefe++;
    else if (liste[i] === ')') tiefe--;
    else if (liste[i] === ',' && tiefe === 0) { teile.push(liste.slice(start, i)); start = i + 1; }
  }
  teile.push(liste.slice(start));
  return teile.map((s) => s.trim()).filter(Boolean);
}

/** Klasse, die ein Selektor uneingeschränkt gestaltet – oder null, wenn er nur eingeschränkt anpasst */
function eigeneKlasse(selektor: string): string | null {
  const m = /^\.(portal-[\w-]+)(?=$|[\s>+~:[)])/i.exec(selektor);
  if (!m) return null;
  const rest = selektor.slice(m[0].length);
  if (/^:has\(/.test(rest)) return null; // nur wenn etwas Bestimmtes darin steckt
  return m[1];
}

test('CSS: jede Klasse .portal-… wird nur in einer Datei gestaltet', () => {
  const besitzer = new Map<string, Set<string>>();
  for (const datei of cssDateien()) {
    const text = fs.readFileSync(path.join(ROOT, datei), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of text.matchAll(/([^{}]+)\{/g)) {
      if (m[1].trim().startsWith('@')) continue;
      for (const s of teilen(m[1])) {
        const klasse = eigeneKlasse(s);
        if (!klasse) continue;
        if (!besitzer.has(klasse)) besitzer.set(klasse, new Set());
        besitzer.get(klasse)!.add(datei);
      }
    }
  }
  const doppelt = [...besitzer].filter(([, d]) => d.size > 1).map(([k, d]) => `.${k}: ${[...d].sort().join(', ')}`);
  assert.deepEqual(doppelt, [], 'Klasse in mehreren CSS-Dateien gestaltet – eigenen Namen wählen (z. B. .portal-route statt .portal-rt)');
});
