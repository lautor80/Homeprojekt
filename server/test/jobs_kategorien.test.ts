/**
 * Jobs-Seite (web/src/pages/jobsKategorien.ts): Gliederung nach Kategorie – Finanzen (Mahnwesen, Rechnungen verwalten, Zahlungen),
 * Mitglieder (Ausgetretene Mitglieder, Rundschreiben, Zugänge), System (Jobs, Sicherung, Claude-Verbrauch).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bereichTeile, nachKategorie } from '../../web/src/pages/jobsKategorien.js';
import { TCO_JOBS } from '../../modules/tco/server/jobs.js';
import { KERN_JOBS } from '../src/jobs-kern.js';

test('bereichTeile trennt Kategorie und Unterbereich', () => {
  assert.deepEqual(bereichTeile('Finanzen → Mahnwesen'), { kategorie: 'Finanzen', unterbereich: 'Mahnwesen' });
  assert.deepEqual(bereichTeile('Test'), { kategorie: 'Test', unterbereich: '' });
});

test('nachKategorie: je Kategorie, sortiert nach Unterbereich und Name', () => {
  const g = nachKategorie([
    { bereich: 'System → Sicherung', text: 'B' },
    { bereich: 'Finanzen → Mahnwesen', text: 'Z' },
    { bereich: 'Finanzen → Rechnungen verwalten', text: 'Y' },
    { bereich: 'System → Jobs', text: 'A' },
    { bereich: 'Finanzen → Rechnungen verwalten', text: 'X' },
  ]);
  assert.deepEqual(g.map(([k, l]) => [k, l.map((j) => j.text)]), [
    ['Finanzen', ['Z', 'X', 'Y']],
    ['System', ['A', 'B']],
  ]);
});

test('Portal-Jobs liegen in den Kategorien Finanzen, Mitglieder und System', () => {
  const alle = [...KERN_JOBS, ...TCO_JOBS].map((j) => ({ bereich: j.bereich, text: j.text }));
  const g = new Map(nachKategorie(alle).map(([k, l]) => [k, new Set(l.map((j) => bereichTeile(j.bereich).unterbereich))]));
  assert.deepEqual([...(g.get('Finanzen') ?? [])].sort(), ['FI-Belege', 'Mahnwesen', 'Onlinezahlungen', 'Rechnungen verwalten', 'Zahlungslauf']);
  assert.deepEqual([...(g.get('Mitglieder') ?? [])].sort(), ['Ankommen im Verein', 'Ausgetretene Mitglieder', 'Geburtstage', 'Rundschreiben', 'Umfragen', 'Veröffentlichen', 'Zugänge']);
  assert.deepEqual([...(g.get('System') ?? [])].sort(), ['Claude-Verbrauch', 'E-Mail', 'Jobs', 'Sicherung']);
});
