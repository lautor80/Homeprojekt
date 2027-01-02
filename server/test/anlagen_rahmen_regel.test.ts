/**
 * Anlagen-Rahmen (docs/portal/anlagen.md, 14.12.2026): Anwendungen mit Anlagen nutzen die eine Darstellung
 * (@core/components/AnlagenRahmen) mit Ablagefläche, „Link verknüpfen“ und Hinweis – keine eigenen Listen mehr. Ohne Datenbank.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const WURZEL = path.resolve(import.meta.dirname, '..', '..');
const lesen = (f: string) => fs.readFileSync(path.join(WURZEL, f), 'utf8');

/** umgestellte Anwendungen – Liste wie in docs/portal/anlagen.md */
const UMGESTELLT = [
  'modules/tco/web/vorstand/UmlaufAnlagen.tsx',
  'modules/tco/web/vorstand/Themen.tsx',
  'modules/tco/web/vorstand/AufgabeDetail.tsx',
  'modules/tco/web/projekte/Projektplanung.tsx',
  'modules/tco/web/checklisten/ChecklistenZusatz.tsx',
  'web/src/components/zaehler/Versorgung.tsx',
  'modules/tco/web/kalender/Bilder.tsx',
  'modules/tco/web/lsvs/Bestandsmeldung.tsx',
  'modules/tco/web/unterlagen/Vereinsunterlagen.tsx',
];

test('der Rahmen hat Liste, Ablagefläche per Drag & Drop/Strg+V, Link verknüpfen und den Paperless-Hinweis', () => {
  const r = lesen('web/src/components/AnlagenRahmen.tsx');
  assert.match(r, /<AblageFlaeche ziel=\{ziel\} kompakt text=\{ablageText\} scannen=\{scannen\} accept=\{accept\} \/>/);
  assert.match(r, /ablageText = 'Dateien hierher ziehen, klicken oder Strg\+V'/);
  assert.match(r, /useAblageZiel\(seitenZiel \? ziel : null\)/, 'die ganze Seite nimmt Dateien an');
  assert.match(r, />Link verknüpfen</);
  assert.match(r, /Dateien gehen nach Paperless, das Portal speichert nur die Verknüpfung\./);
});

test('umgestellte Anwendungen nutzen den Rahmen und keine eigene Ablagefläche', () => {
  for (const f of UMGESTELLT) {
    const s = lesen(f);
    assert.match(s, /<AnlagenRahmen\b/, `${f}: AnlagenRahmen fehlt`);
    assert.doesNotMatch(s, /<AblageFlaeche\b/, `${f}: eigene Ablagefläche statt AnlagenRahmen`);
    assert.doesNotMatch(s, /type="file"/, `${f}: eigene Dateiauswahl statt AnlagenRahmen`);
  }
  const doku = lesen('docs/portal/anlagen.md');
  for (const f of UMGESTELLT) assert.ok(doku.includes(f), `docs/portal/anlagen.md nennt ${f} nicht`);
});

test('Adressen der Anlagen tragen `/api` nur einmal (Modulkonstanten wie TCO enthalten es schon)', () => {
  for (const f of UMGESTELLT) assert.doesNotMatch(lesen(f), /`\/api\$\{/, `${f}: „/api“ doppelt vor einer Modulkonstante – der Link führt zu „Nicht gefunden.“`);
});
