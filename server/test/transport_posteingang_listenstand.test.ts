/**
 * Posteingang Euroflex – verarbeitete E-Mails verschwinden sofort aus der Liste (modules/transport/web/eingang/listenstand.ts),
 * reine Funktionen ohne Datenbank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ladeZaehler, nachAktion, naechsteAuswahl, passtZuAnsicht, statusAus } from '../../modules/transport/web/eingang/listenstand.js';

const zeilen = [{ id: 9101 }, { id: 9102 }, { id: 9103 }];

test('passtZuAnsicht: „neu“ zählt als „Zu prüfen“, ohne Status bleibt die Zeile', () => {
  assert.equal(passtZuAnsicht('neu', 'pruefen'), true);
  assert.equal(passtZuAnsicht('pruefen', 'pruefen'), true);
  assert.equal(passtZuAnsicht('abgelegt', 'pruefen'), false);
  assert.equal(passtZuAnsicht('ignoriert', 'fehler'), false);
  assert.equal(passtZuAnsicht('abgelegt', 'abgelegt'), true);
  assert.equal(passtZuAnsicht(null, 'pruefen'), true);
});

test('nachAktion: abgelegte bzw. ignorierte E-Mail fällt sofort aus „Zu prüfen“', () => {
  assert.deepEqual(nachAktion(zeilen, 9102, 'abgelegt', 'pruefen'), [{ id: 9101 }, { id: 9103 }]);
  assert.deepEqual(nachAktion(zeilen, 9101, 'ignoriert', 'pruefen'), [{ id: 9102 }, { id: 9103 }]);
  assert.deepEqual(nachAktion(zeilen, 9103, 'abgelegt', 'fehler'), [{ id: 9101 }, { id: 9102 }]);
});

test('nachAktion: Vormerken, Teilablage und Umhängen lassen die Zeile stehen', () => {
  // vormerken / nur ein Teil der Dateien abgelegt → Status bleibt „pruefen“
  assert.equal(nachAktion(zeilen, 9102, 'pruefen', 'pruefen'), zeilen);
  // an anderen Auftrag gehängt: bleibt in „Abgelegt“
  assert.equal(nachAktion(zeilen, 9102, 'abgelegt', 'abgelegt'), zeilen);
  // Antwort ohne Status: nichts herausnehmen, das Neuladen entscheidet
  assert.equal(nachAktion(zeilen, 9102, null, 'pruefen'), zeilen);
  assert.equal(nachAktion(null, 9102, 'abgelegt', 'pruefen'), null);
});

test('naechsteAuswahl: folgende E-Mail, am Ende die vorherige, auf dem Handy keine', () => {
  const ohne2 = nachAktion(zeilen, 9102, 'abgelegt', 'pruefen');
  assert.equal(naechsteAuswahl(zeilen, ohne2, 9102, false), 9103);
  const ohne3 = nachAktion(zeilen, 9103, 'abgelegt', 'pruefen');
  assert.equal(naechsteAuswahl(zeilen, ohne3, 9103, false), 9102);
  assert.equal(naechsteAuswahl(zeilen, ohne2, 9102, true), null);
  assert.equal(naechsteAuswahl(zeilen, ohne2, 9101, false), 9101);
  assert.equal(naechsteAuswahl(zeilen, [], 9101, false), null);
  assert.equal(naechsteAuswahl(null, zeilen, null, false), 9101);
});

test('statusAus: Status aus der Server-Antwort', () => {
  assert.equal(statusAus({ status: 'abgelegt', text: 'Auftrag 2026_9999: 1 in Paperless abgelegt.' }), 'abgelegt');
  assert.equal(statusAus({ text: 'ok' }), null);
  assert.equal(statusAus({ status: '' }), null);
  assert.equal(statusAus(null), null);
  assert.equal(statusAus('abgelegt'), null);
});

test('ladeZaehler: nur das zuletzt gestartete Laden zählt', () => {
  const z = ladeZaehler();
  const a = z.start();
  const b = z.start();
  assert.equal(z.aktuell(a), false);
  assert.equal(z.aktuell(b), true);
});
