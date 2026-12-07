import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aufbewahrungText, inhaltBehalten, inhaltBehaltenPaperless, inPaperless, loeschenNachTagen, nachladenZuordnen, paperlessLoeschbar, ZUGEORDNET_ERLEDIGT,
} from '../../modules/transport/server/eingang/aufbewahrung.js';
import { einstellungenMischen } from '../../modules/transport/server/mailworkflows.js';

test('Aufbewahrung: Standard dauerhaft, auch für gespeicherte Einstellungen ohne das Feld', () => {
  assert.equal(einstellungenMischen({}, {}).eingang.aufbewahrenDauerhaft, true);
  assert.equal(einstellungenMischen({ aufbewahrenTage: 90 }, {}).eingang.aufbewahrenDauerhaft, true, 'Bestand mit 90 Tagen wird dauerhaft');
  assert.equal(einstellungenMischen({ aufbewahrenDauerhaft: false, aufbewahrenTage: 30 }, {}).eingang.aufbewahrenDauerhaft, false);
  assert.deepEqual([...ZUGEORDNET_ERLEDIGT], ['uebernommen', 'abgelegt', 'dublette']);
});

test('Aufbewahrung: behalten und löschen', () => {
  assert.equal(inhaltBehalten({ aufbewahrenDauerhaft: true, aufbewahrenTage: 0 }), true);
  assert.equal(inhaltBehalten({ aufbewahrenDauerhaft: false, aufbewahrenTage: 0 }), false);
  assert.equal(inhaltBehalten({ aufbewahrenDauerhaft: false, aufbewahrenTage: 7 }), true);
  assert.equal(loeschenNachTagen({ aufbewahrenDauerhaft: true, aufbewahrenTage: 7 }), null);
  assert.equal(loeschenNachTagen({ aufbewahrenDauerhaft: false, aufbewahrenTage: 7 }), 7);
  assert.match(aufbewahrungText({ aufbewahrenDauerhaft: true, aufbewahrenTage: 7 }), /dauerhaft/);
  assert.match(aufbewahrungText({ aufbewahrenDauerhaft: false, aufbewahrenTage: 0 }), /sofort/);
  assert.match(aufbewahrungText({ aufbewahrenDauerhaft: false, aufbewahrenTage: 30 }), /30 Tage/);
});

test('Nachladen: Prüfsumme vor Dateiname, jede Lieferung nur einmal, E-Mail-PDF nicht', () => {
  const fehlend = [
    { id: 1, art: 'anhang' as const, datei: 'Scan.pdf', sha256: 'aaa' },
    { id: 2, art: 'anhang' as const, datei: 'Rechnung.PDF', sha256: 'alt' },
    { id: 3, art: 'mail' as const, datei: '2026-11-17 Betreff.pdf', sha256: 'm' },
    { id: 4, art: 'anhang' as const, datei: 'Fehlt.pdf', sha256: null },
  ];
  const geliefert = [{ name: 'rechnung.pdf', sha256: 'neu' }, { name: 'Umbenannt.pdf', sha256: 'aaa' }, { name: 'Scan.pdf', sha256: 'x' }];
  assert.deepEqual(nachladenZuordnen(fehlend, geliefert), [{ id: 1, index: 1 }, { id: 2, index: 0 }]);
  assert.deepEqual(nachladenZuordnen([], geliefert), []);
  assert.deepEqual(nachladenZuordnen(fehlend.slice(0, 1), []), []);
});

test('In Paperless abgelegte Dateien im Portal löschen: Standard aus, nur bestätigte Paperless-Dokumente', () => {
  assert.equal(einstellungenMischen({}, {}).eingang.paperlessLoeschen, false, 'Bestand ohne das Feld: nichts wird gelöscht');
  assert.equal(einstellungenMischen({ paperlessLoeschen: true }, {}).eingang.paperlessLoeschen, true);
  // in Paperless liegt nur, was dort abgelegt (oder Dublette eines Paperless-Dokuments) ist und eine Dokumentnummer hat
  assert.equal(inPaperless({ status: 'abgelegt', ziel: 'paperless', paperless_id: 12 }), true);
  assert.equal(inPaperless({ status: 'dublette', ziel: 'paperless', paperless_id: 65 }), true);
  assert.equal(inPaperless({ status: 'dublette', ziel: null, paperless_id: null }), false, 'Dublette im Portal, nicht in Paperless');
  assert.equal(inPaperless({ status: 'uebernommen', ziel: 'lokal', paperless_id: null }), false, 'Ablageordner');
  assert.equal(inPaperless({ status: 'abgelegt', ziel: 'paperless', paperless_id: null }), false, 'ohne Nummer nicht nachweisbar');
  assert.equal(inPaperless({ status: 'ignoriert', ziel: null, paperless_id: null }), false, 'Original eines aufgeteilten PDFs');
  assert.equal(inPaperless({ status: 'fehler', ziel: 'paperless', paperless_id: 12 }), false);
  // nach der Ablage in Paperless: mit dem Schalter nie behalten, sonst wie die allgemeine Aufbewahrung
  assert.equal(inhaltBehaltenPaperless({ aufbewahrenDauerhaft: true, aufbewahrenTage: 90 }), true);
  assert.equal(inhaltBehaltenPaperless({ aufbewahrenDauerhaft: true, aufbewahrenTage: 90, paperlessLoeschen: true }), false);
  assert.equal(inhaltBehaltenPaperless({ aufbewahrenDauerhaft: false, aufbewahrenTage: 0, paperlessLoeschen: false }), false);
  assert.equal(inhaltBehalten({ aufbewahrenDauerhaft: true, aufbewahrenTage: 90, paperlessLoeschen: true }), true, 'Ablageordner und Dubletten im Portal bleiben');
  // Bestand: gelöscht wird nur, was Paperless bestätigt hat
  const kandidaten = [
    { id: 1, status: 'abgelegt', ziel: 'paperless', paperless_id: 12 },
    { id: 2, status: 'abgelegt', ziel: 'paperless', paperless_id: 13 },
    { id: 3, status: 'dublette', ziel: 'paperless', paperless_id: 12 },
    { id: 4, status: 'uebernommen', ziel: 'lokal', paperless_id: null },
  ];
  assert.deepEqual(paperlessLoeschbar(kandidaten, new Set([12])), [1, 3]);
  assert.deepEqual(paperlessLoeschbar(kandidaten, new Set()), [], 'Paperless nicht erreichbar: nichts');
  assert.match(aufbewahrungText({ aufbewahrenDauerhaft: true, aufbewahrenTage: 7, paperlessLoeschen: true }), /dauerhaft.*In Paperless abgelegte Dateien werden im Portal gelöscht/);
  assert.doesNotMatch(aufbewahrungText({ aufbewahrenDauerhaft: true, aufbewahrenTage: 7 }), /Paperless/);
});
