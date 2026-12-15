/** Regeln der Abstimmung per QR-Code im Dialog „Neuer Beschluss“ (modules/tco/server/vorstand/beschluss-qr-regeln.ts) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abstimmenMoeglich, beschlussLink, kommentarNormal, standAus, type QrStimme } from '../../modules/tco/server/vorstand/beschluss-qr-regeln.js';

const st = (adrnr: string, stimme: QrStimme['stimme']): QrStimme => ({ adrnr, name: adrnr, stimme, kommentar: null, weg: 'QR', zeit: '2026-12-15T19:00:00.000Z' });

test('Adresse im QR-Code: Portal ohne Schrägstrich am Ende, Code kodiert', () => {
  assert.equal(beschlussLink('https://portal.example.org/', 'abc_DEF-123456'), 'https://portal.example.org/tco/beschluss?c=abc_DEF-123456');
});

test('abstimmen nur während der Sitzung oder im Entwurf', () => {
  assert.deepEqual(['GEPLANT', 'LAEUFT', 'ENTWURF', 'FREIGEGEBEN'].map(abstimmenMoeglich), [false, true, true, false]);
});

test('Kommentar: getrimmt, Leerraum zusammengefasst, leer = keiner, höchstens 500 Zeichen', () => {
  assert.equal(kommentarNormal('  nur   wenn \n Raphael  '), 'nur wenn Raphael');
  assert.equal(kommentarNormal('   '), null);
  assert.equal(kommentarNormal(null), null);
  assert.equal(kommentarNormal('x'.repeat(600))!.length, 500);
});

test('Stand: Zahlen, offene Stimmberechtigte, Tendenz nach einfacher Mehrheit', () => {
  const ber = [{ adrnr: 'A', name: 'Anna' }, { adrnr: 'B', name: 'Bernd' }, { adrnr: 'C', name: 'Clara' }];
  let s = standAus([], ber);
  assert.deepEqual([s.ja, s.nein, s.enthaltung, s.abgegeben, s.berechtigt, s.offen.length, s.tendenz], [0, 0, 0, 0, 3, 3, null]);
  s = standAus([st('A', 'JA'), st('B', 'ENTHALTUNG')], ber);
  assert.deepEqual([s.ja, s.enthaltung, s.berechtigt, s.offen.map((o) => o.name), s.tendenz], [1, 1, 3, ['Clara'], 'ANGENOMMEN']);
  // Gleichstand ist abgelehnt; wer nicht auf der Liste steht, aber abgestimmt hat, zählt bei den Berechtigten mit
  s = standAus([st('A', 'JA'), st('B', 'NEIN'), st('X', 'ENTHALTUNG')], ber);
  assert.deepEqual([s.tendenz, s.berechtigt, s.offen.length], ['ABGELEHNT', 4, 1]);
});
