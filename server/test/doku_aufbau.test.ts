/**
 * Aufbau der Dokumentation (Prüfung 07.12.2026): Das README war auf über 400 KB gewachsen – je Funktion eine Tabellenzeile mit
 * mehreren tausend Zeichen, bei fast jedem Pull Request ein Zusammenführungskonflikt. Seitdem steht jede Funktion in einer
 * eigenen Datei unter docs/<modul>/. Dieser Test hält das README schlank und die Verweise heil.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const lies = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const ORDNER = ['portal', 'tco', 'transport', 'miete', 'wca'];
const WOHIN = 'Funktionen bitte in docs/<modul>/<app>-<thema>.md beschreiben (eine Datei je Thema), nicht im README.';

test('README bleibt Einstieg: Installation, Betrieb, Entwicklung – keine Funktionsbeschreibungen', () => {
  const readme = lies('README.md');
  assert.ok(readme.length < 40_000, `README.md hat ${Math.round(readme.length / 1000)} KB. ${WOHIN}`);
  const lang = readme.split('\n').filter((z) => z.startsWith('|') && z.length > 600).map((z) => z.slice(0, 70));
  assert.deepEqual(lang, [], `Tabellenzeilen mit Funktionsbeschreibung im README. ${WOHIN}`);
  for (const o of ORDNER) assert.match(readme, new RegExp(`\\(docs/${o}/`), `Verweis auf docs/${o}/ fehlt`);
});

test('je Thema eine Datei mit Überschrift; Verweise im README und in docs/<modul>/ führen auf vorhandene Dateien', () => {
  const dateien = ['README.md', ...ORDNER.flatMap((o) => fs.readdirSync(path.join(ROOT, 'docs', o)).filter((f) => f.endsWith('.md')).map((f) => `docs/${o}/${f}`))];
  assert.ok(dateien.length > 150, `nur ${dateien.length} Dateien gefunden`);
  const kaputt: string[] = [];
  for (const d of dateien) {
    const text = lies(d);
    if (d !== 'README.md') {
      assert.match(text, /^# \S/, `${d}: beginnt nicht mit einer Überschrift („# Name der Funktion“)`);
      assert.match(path.basename(d), /^(README|[a-z0-9]+(-[a-z0-9]+)*)\.md$/, `${d}: Dateiname in Kleinbuchstaben mit Bindestrichen`);
    }
    // Beispiele in `Code` (z. B. `![Bild](bilder/<name>.png)` als Schreibregel) sind keine Verweise
    for (const [, ziel] of text.replace(/`[^`\n]*`/g, '').matchAll(/\[[^\]\n]*\]\(([^)\s]+)\)/g)) {
      if (/^(https?:|mailto:|#)/.test(ziel)) continue;
      const p = path.normalize(path.join(path.dirname(d), ziel.split('#')[0]));
      if (!fs.existsSync(path.join(ROOT, p))) kaputt.push(`${d} → ${ziel}`);
    }
  }
  assert.deepEqual(kaputt, [], 'Verweise ins Leere');
});
