/**
 * Euroflex: Sammelrechnung – Warnung bei verschiedenen Rechnungsempfängern (keine Sperre), reine Logik ohne Datenbank.
 * Konzept: docs/transport/konzept-rechnungen-festschreiben.md, Abschnitt 6.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { empfaengerPruefen, type EmpfaengerZeile } from '../../modules/transport/server/sammelrechnung-empfaenger.js';

const z = (auftragsnr: string, adrnr: number | null, name: string | null, anschrift: string | null = null): EmpfaengerZeile =>
  ({ auftragsnr, adrnr, name, anschrift });

test('ein Empfänger: keine Warnung', () => {
  const r = empfaengerPruefen([z('2026_0002', 10, 'Muster GmbH'), z('2026_0001', 10, 'Muster GmbH')]);
  assert.equal(r.verschieden, false);
  assert.equal(r.text, '');
  assert.deepEqual(r.empfaenger.map((g) => g.auftraege), [['2026_0001', '2026_0002']]);
});

test('verschiedene Empfänger: Warnung nennt den Empfänger auf der Rechnung (erster Auftrag in Nummernfolge)', () => {
  const r = empfaengerPruefen([
    z('2026_0003', 20, 'Beispiel AG', 'Weg 2, 54321 Beispielort'),
    z('2026_0001', 10, 'Muster GmbH', 'Musterstraße 1, 12345 Musterstadt'),
    z('2026_0002', 10, 'Muster GmbH', 'Musterstraße 1, 12345 Musterstadt'),
  ]);
  assert.equal(r.verschieden, true);
  assert.equal(r.empfaenger[0].name, 'Muster GmbH');
  assert.deepEqual(r.empfaenger[1].auftraege, ['2026_0003']);
  assert.match(r.text, /2 verschiedene Rechnungsempfänger/);
  assert.match(r.text, /steht nur Muster GmbH, Musterstraße 1, 12345 Musterstadt/);
  assert.match(r.text, /Auftrag 2026_0003 wird damit an Muster GmbH berechnet/);
});

test('mehrere fremde Aufträge und Auftrag ohne Kunde', () => {
  const r = empfaengerPruefen([z('A1', 1, 'Erster'), z('A2', null, null), z('A3', 3, '')]);
  assert.equal(r.empfaenger.length, 3);
  assert.deepEqual(r.empfaenger.map((g) => g.name), ['Erster', 'ohne Kunde', 'Adresse 3']);
  assert.match(r.text, /die Aufträge A2, A3 werden damit an Erster berechnet/);
});
