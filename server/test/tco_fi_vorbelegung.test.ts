/**
 * Bankimport: Aufteilung einer Hallenrechnung aus den Rechnungspositionen vorbelegen (ohne Datenbank).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aufteilungPasst, positionsText, vorbelegung } from '../../modules/tco/server/fi/vorbelegung.js';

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

test('Aufteilung prüfen: Summe je Konto muss der Aufteilung der Rechnung entsprechen', () => {
  const soll = [{ konto: '8003', betrag: 72 }, { konto: '8009', betrag: 35.62 }];
  assert.ok(aufteilungPasst([{ gkonto: '8003', betrag: 72 }, { gkonto: '8009', betrag: 35.62 }], soll));
  assert.ok(aufteilungPasst([{ gkonto: '8009', betrag: 11.87 }, { gkonto: '8003', betrag: 72 }, { gkonto: '8009', betrag: 23.75 }], soll));
  assert.ok(!aufteilungPasst([{ gkonto: '8003', betrag: 70 }, { gkonto: '8009', betrag: 37.62 }], soll));
  assert.ok(!aufteilungPasst([{ gkonto: '8003', betrag: 72 }, { gkonto: '8005', betrag: 35.62 }], soll));
  assert.ok(!aufteilungPasst([{ gkonto: '8003', betrag: 107.62 }], soll));
});
