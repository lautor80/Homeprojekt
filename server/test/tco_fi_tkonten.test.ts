/**
 * T-Konten-Sicht der FI-Belege – Rechenkern ohne Datenbank: Zeilen je Konto nach Soll/Haben, Summen, Saldo,
 * Vortrag und Reihenfolge der Konten.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buchungssatzBilden, tkontenBilden, type TZeile } from '../../modules/tco/server/fi/tkonten.js';

const z = (internenr: string, konto: string, posnr: number, soll: number, haben: number, mehr: Partial<TZeile> = {}): TZeile => ({
  internenr, konto, kontoName: `Konto ${konto}`, posnr, datum: '2026-11-11', text: `Buchung ${internenr}`, soll, haben,
  belnr: '7', anhaenge: 0, storniert: null, stornoZu: null, ...mehr,
});

test('T-Konten: Aufteilung auf mehrere Gegenkonten, Summen und Saldo', () => {
  const k = tkontenBilden([
    z('0000000002', '8003', 0, 0, 33.33), z('0000000002', '1200', 0, 60, 0), z('0000000002', '8100', 0, 0, 10),
    z('0000000002', '8005', 0, 0, 16.67), z('0000000001', '1200', 0, 0, 25.5, { datum: '2026-11-03', anhaenge: 2 }),
    z('0000000001', '4980', 0, 25.5, 0, { datum: '2026-11-03', anhaenge: 2 }),
  ], '1200', 1000);
  assert.deepEqual(k.map((x) => x.konto), ['1200', '4980', '8003', '8005', '8100'], 'gewähltes Konto vorn, dann nach Kontonummer');
  const bank = k[0];
  assert.equal(bank.vortrag, 1000);
  assert.deepEqual([bank.summeSoll, bank.summeHaben, bank.saldo], [60, 25.5, 1034.5]);
  assert.deepEqual(bank.soll.map((p) => [p.internenr, p.betrag]), [['0000000002', 60]]);
  assert.deepEqual(bank.haben.map((p) => [p.internenr, p.betrag, p.anhaenge]), [['0000000001', 25.5, 2]]);
  // Soll und Haben gleichen sich über alle Konten aus
  const soll = k.reduce((s, x) => s + x.summeSoll, 0);
  const haben = k.reduce((s, x) => s + x.summeHaben, 0);
  assert.equal(Math.round(soll * 100), Math.round(haben * 100));
  assert.equal(k.find((x) => x.konto === '8003')!.saldo, -33.33, 'Habensaldo ist negativ');
  assert.ok(k.slice(1).every((x) => x.vortrag === null), 'Vortrag nur am gewählten Konto');
});

test('T-Konten: mehrere Positionen auf einem Konto, Storno und Reihenfolge nach Datum', () => {
  const k = tkontenBilden([
    z('0000000005', '8003', 1, 0, 12, { datum: '2026-11-20' }), z('0000000005', '8003', 0, 0, 24, { datum: '2026-11-20' }),
    z('0000000005', '1200', 0, 36, 0, { datum: '2026-11-20', storniert: '0000000006' }),
    z('0000000006', '1200', 0, 0, 36, { datum: '2026-11-21', stornoZu: '0000000005' }),
    z('0000000004', '8003', 0, 0, 5, { datum: '2026-11-19' }),
  ]);
  assert.deepEqual(k.map((x) => x.konto), ['1200', '8003']);
  assert.deepEqual(k[1].haben.map((p) => [p.internenr, p.posnr, p.betrag]), [['0000000004', 0, 5], ['0000000005', 0, 24], ['0000000005', 1, 12]]);
  assert.equal(k[0].saldo, 0, 'Buchung und Storno heben sich auf');
  assert.equal(k[0].soll[0].storniert, '0000000006');
  assert.equal(k[0].haben[0].stornoZu, '0000000005');
  assert.equal(k[0].vortrag, null);
  assert.deepEqual(tkontenBilden([]), []);
});

test('Buchungssatz: ein T für den ganzen Beleg – jede Zeile einmal, voller Text, Soll = Haben', () => {
  const lang = 'Winterhallenrunde HE40 7.11.2026, Winterhallenrunde HE40 21.11.2026 2026_084';
  const satz = buchungssatzBilden(tkontenBilden([
    z('0000036665', '8009', 0, 0, 35.62, { text: lang, belnr: '714', anhaenge: 1 }),
    z('0000036665', '1200', 0, 107.62, 0, { text: 'Konstantin Born Rechnung 2026084', belnr: '714', anhaenge: 1 }),
    z('0000036665', '8003', 1, 0, 12, { text: 'Hallenrechnung 2026_084 Rest', belnr: '714', anhaenge: 1 }),
    z('0000036665', '8003', 0, 0, 60, { text: 'Hallenrechnung 2026_084', belnr: '714', anhaenge: 1 }),
  ]))!;
  assert.deepEqual(satz.soll, [{ konto: '1200', name: 'Konto 1200', posnr: 0, text: 'Konstantin Born Rechnung 2026084', betrag: 107.62 }]);
  assert.deepEqual(satz.haben.map((x) => [x.konto, x.posnr, x.betrag]), [['8003', 0, 60], ['8003', 1, 12], ['8009', 0, 35.62]], 'nach Konto, dann Position');
  assert.equal(satz.haben[2].text, lang, 'Text ungekürzt');
  assert.deepEqual([satz.summeSoll, satz.summeHaben, satz.ausgeglichen], [107.62, 107.62, true]);
  assert.deepEqual([satz.internenr, satz.datum, satz.belnr, satz.anhaenge, satz.storniert, satz.stornoZu], ['0000036665', '2026-11-11', '714', 1, null, null]);
});

test('Buchungssatz: Storno-Kennzeichen, unausgeglichene Zeilen und leere Buchung', () => {
  const storno = buchungssatzBilden(tkontenBilden([
    z('0000000006', '1200', 0, 0, 36, { stornoZu: '0000000005' }), z('0000000006', '8003', 0, 36, 0, { stornoZu: '0000000005' }),
  ]))!;
  assert.equal(storno.stornoZu, '0000000005');
  assert.deepEqual([storno.soll[0].konto, storno.haben[0].konto, storno.ausgeglichen], ['8003', '1200', true]);
  const schief = buchungssatzBilden(tkontenBilden([z('0000000007', '1200', 0, 10, 0), z('0000000007', '8003', 0, 0, 9.99)]))!;
  assert.deepEqual([schief.summeSoll, schief.summeHaben, schief.ausgeglichen], [10, 9.99, false]);
  assert.equal(buchungssatzBilden([]), null);
});
