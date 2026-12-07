/**
 * Halle verschlossen – Push an den Hallenwart bei einer Hallenbuchung ohne Hallenschlüssel: Inhalt der Nachricht
 * (Rechenteil ohne Datenbank). Versand, Empfänger und Art im Katalog: tco_platz.test.ts.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aufsperrenNachricht, HALLE_HINWEIS } from '../../modules/tco/server/platz/schluessel.js';

test('Nachricht: wer, wann (Datum deutsch, Uhrzeit), warum – Antippen öffnet den Tag in „Platz buchen“', () => {
  assert.deepEqual(aufsperrenNachricht('Anna Spielerin', '2026-12-09', '19:00', '20:00'), {
    titel: 'Halle aufsperren',
    text: 'Anna Spielerin · 09.12.2026 19:00–20:00 Uhr · kein Hallenschlüssel',
    pfad: '/tco/platz-buchen?datum=2026-12-09',
  });
  assert.equal(aufsperrenNachricht('X', '2027-01-03', '08:00', '10:00').pfad, '/tco/platz-buchen?datum=2027-01-03');
  // der Hinweis an den Buchenden bleibt unverändert
  assert.match(HALLE_HINWEIS, /grundsätzlich verschlossen/);
});
