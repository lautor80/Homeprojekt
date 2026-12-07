/**
 * Bankimport: Kontierungsvorschlag einer Hallenrechnung aus den Rechnungspositionen (ohne Datenbank).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kontierungsVorschlag, positionsText, vorbelegung } from '../../modules/tco/server/fi/vorbelegung.js';

test('Vorbelegung: je Erlöskonto eine Position, Hallenmiete nur mit Rechnungsnummer, sonst Beschreibung und Rechnungsnummer', () => {
  const v = vorbelegung('2026_098', [{ konto: '8003', betrag: 24 }, { konto: '8009', betrag: 11.87 }], [
    { konto: '8009', beschreibung: 'Winterhallenrunde HE40 7.11.2026', betrag: 11.87 },
    { konto: '8003', beschreibung: 'Einzelbuchung\tSonntag\t15.11.2026\t16:00 - 17:00 Uhr', betrag: 12 },
    { konto: '8003', beschreibung: 'Einzelbuchung\tFreitag\t20.11.2026\t09:00 - 10:00 Uhr', betrag: 12 },
  ], '8003');
  assert.deepEqual(v, [
    { gkonto: '8003', betrag: 24, rgnr: '2026_098', text: 'Hallenrechnung 2026_098' },
    { gkonto: '8009', betrag: 11.87, rgnr: '2026_098', text: 'Winterhallenrunde HE40 7.11.2026 2026_098' },
  ]);
});

test('Vorbelegung: mehrere Beschreibungen werden auf 60 Zeichen gekürzt, die Rechnungsnummer bleibt', () => {
  const t = positionsText('2026_084', '8009', '8003', ['Winterhallenrunde HE40 7.11.2026', 'Winterhallenrunde HE30 21.11.2026', 'Winterhallenrunde HE40 7.11.2026']);
  assert.equal(t.length, 60);
  assert.match(t, /^Winterhallenrunde HE40 7\.11\.2026, Winterhallenrund.*… 2026_084$/);
  assert.equal(positionsText('2026_084', '8009', '8003', []), 'Hallenrechnung 2026_084');
});

test('Kontierungsvorschlag: Rechnung nur auf Sonstige Erlöse → eine Position auf 8009 mit Rechnung (Gross 2026_091 wurde auf 8003 vorgeschlagen)', () => {
  const pos = [
    { konto: '8009', beschreibung: 'Winterhallenrunde HE40 7.11.2026', betrag: 23.75 },
    { konto: '8009', beschreibung: 'Winterhallenrunde 05.12.2026', betrag: 23.75 },
  ];
  // eine Position: kein eigener Text (gebucht wird der Buchungstext des Umsatzes), Rechnung bleibt dran
  assert.deepEqual(kontierungsVorschlag('2026_091', [{ konto: '8009', betrag: 47.5 }], pos, '8003'),
    [{ gkonto: '8009', betrag: 47.5, text: null, rgnr: '2026_091' }]);
  // reine Hallenmiete bleibt eine Position auf 8003
  assert.deepEqual(kontierungsVorschlag('2026_101', [{ konto: '8003', betrag: 48 }], [], '8003'),
    [{ gkonto: '8003', betrag: 48, text: null, rgnr: '2026_101' }]);
});

test('Kontierungsvorschlag: mehrere Erlöskonten je Konto verdichtet mit Texten; abgeschlossene Rechnung ohne Rechnungsbezug', () => {
  const teile = [{ konto: '8003', betrag: 24 }, { konto: '8009', betrag: 35.62 }];
  const pos = [
    { konto: '8009', beschreibung: 'Winterhallenrunde HE40 7.11.2026', betrag: 11.87 },
    { konto: '8003', beschreibung: 'Einzelbuchung', betrag: 24 },
    { konto: '8009', beschreibung: 'Winterhallenrunde HE30 21.11.2026', betrag: 23.75 },
  ];
  assert.deepEqual(kontierungsVorschlag('2026_098', teile, pos, '8003'), [
    { gkonto: '8003', betrag: 24, text: 'Hallenrechnung 2026_098', rgnr: '2026_098' },
    { gkonto: '8009', betrag: 35.62, text: 'Winterhallenrunde HE40 7.11.2026, Winterhallenrund… 2026_098', rgnr: '2026_098' },
  ]);
  assert.deepEqual(kontierungsVorschlag('2026_098', teile, pos, '8003', false).map((p) => [p.gkonto, p.betrag, p.rgnr]),
    [['8003', 24, null], ['8009', 35.62, null]]);
});
