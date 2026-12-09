/** Abos und Alarme zu Cockpits (BI B3): Regeln ohne Datenbank (modules/tco/server/cockpit/abos.ts) und Glocke (web/src/hilfe.ts) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aboFaellig, aboText, alarmErfuellt, alarmMelden, alarmText, cockpitPfad, wochenAnfang, zahlAus } from '../../modules/tco/server/cockpit/abos.js';
import { neuigkeitenBilden, ungelesen } from '../../web/src/hilfe.js';
import { schwelleAus } from '../../modules/tco/web/cockpit/abo-regeln.js';

test('Kennzahlwert lesen: deutsches Format, Einheiten, Minus, kein Wert', () => {
  assert.equal(zahlAus('1.234'), 1234);
  assert.equal(zahlAus('1.234,56 €'), 1234.56);
  assert.equal(zahlAus('-12 %'), -12);
  assert.equal(zahlAus('− 3,5'), -3.5);
  assert.equal(zahlAus('3,4 T€'), 3.4);
  assert.equal(zahlAus('–'), null);
  assert.equal(zahlAus(''), null);
  assert.equal(zahlAus(42), 42);
});

test('Alarm: nur beim Wechsel auf „erfüllt“, danach wieder scharf', () => {
  assert.equal(alarmErfuellt(10, 'UEBER', 5), true);
  assert.equal(alarmErfuellt(5, 'UEBER', 5), false);
  assert.equal(alarmErfuellt(4, 'UNTER', 5), true);
  assert.equal(alarmMelden(null, true), true);
  assert.equal(alarmMelden(false, true), true);
  assert.equal(alarmMelden(true, true), false);
  assert.equal(alarmMelden(false, false), false);
  assert.match(alarmText('Mitglieder', '312', '', 'UEBER', 300), /Mitglieder ist jetzt 312 – über deiner Schwelle 300/);
});

test('Abo fällig: einmal je Woche ab Montag bzw. je Monat ab dem 1.', () => {
  assert.equal(wochenAnfang('2026-12-09'), '2026-12-07'); // Mittwoch → Montag
  assert.equal(wochenAnfang('2026-12-13'), '2026-12-07'); // Sonntag
  assert.equal(wochenAnfang('2026-12-07'), '2026-12-07');
  assert.equal(aboFaellig('WOCHE', '2026-12-09', null), true);
  assert.equal(aboFaellig('WOCHE', '2026-12-09', '2026-12-07'), false);
  assert.equal(aboFaellig('WOCHE', '2026-12-14', '2026-12-09'), true);
  assert.equal(aboFaellig('MONAT', '2026-12-09', '2026-12-01'), false);
  assert.equal(aboFaellig('MONAT', '2027-01-01', '2026-12-01'), true);
});

test('Abo-Text: je Kennzahl eine Zeile, Rest und fehlende Rechte als Hinweis', () => {
  const k = Array.from({ length: 10 }, (_, i) => ({ titel: `K${i}`, wert: String(i), einheit: i ? '€' : '' }));
  const t = aboText(k, 1).split('\n');
  assert.equal(t[0], 'K0: 0');
  assert.equal(t[1], 'K1: 1 €');
  assert.equal(t[8], '… und 2 weitere Kennzahlen im Cockpit');
  assert.equal(t[9], '1 Baustein ohne Berechtigung oder Daten.');
  assert.match(aboText([], 0), /keine Kennzahlen/);
  assert.equal(cockpitPfad(0), '/tco/cockpits?cockpit=0');
});

test('Glocke: persönliche Meldungen erscheinen ohne App-Filter und zählen als ungelesen', () => {
  const pers = [{ id: 1, schluessel: 'pers:1:1765300000000', titel: 'Alarm: Mitglieder', text: 'x', pfad: '/tco/cockpits?cockpit=0', datum: '2026-12-09' }];
  const l = neuigkeitenBilden([], [], ['/tco/uebersicht'], false, pers);
  assert.equal(l.length, 1);
  assert.equal(l[0].art, 'persoenlich');
  assert.equal(ungelesen(l, [], '2026-12-09').length, 1);
  assert.equal(ungelesen(l, ['pers:1:1765300000000'], '2026-12-09').length, 0);
});

test('Schwelle eingeben: Komma und Punkt', () => {
  assert.equal(schwelleAus('1.234,5'), 1234.5);
  assert.equal(schwelleAus('1234.5'), 1234.5);
  assert.equal(schwelleAus('300'), 300);
  assert.equal(schwelleAus('abc'), null);
  assert.equal(schwelleAus(''), null);
});
