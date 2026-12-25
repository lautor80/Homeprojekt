import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bildZeilen } from '../src/lib/bildtext.js';
import { anzeigeFeld, fotoAuswerten, type BildZeile, type FotoZaehler } from '../src/zaehlerfoto.js';

/** Textstelle; `rot` = Anzahl der rot unterlegten letzten Ziffern */
const zeile = (text: string, o: Partial<BildZeile> & { rote?: number } = {}): BildZeile => {
  const { rote = 0, ...rest } = o;
  const ziffern = rest.ziffern ?? text.replace(/[^\d.,]/g, '');
  const n = ziffern.replace(/[.,]/g, '').length;
  return { text, ziffern, sicher: 0.98, schwach: 0.95, rot: Array.from({ length: n }, (_, i) => i >= n - rote), x: 0.4, y: 0.3, b: 0.2, h: 0.03, ...rest };
};
const typenschild = [zeile('3×230/400V 10(60)A 50Hz', { h: 0.02 }), zeile('75U/kWh Kl.2 1987', { h: 0.02 }), zeile('2022MID M22', { h: 0.02 })];
const gas: FotoZaehler = { id: 1, geraetNr: '7974 0740', letzte: { stand: 21900.5 } };
const strom: FotoZaehler = { id: 2, geraetNr: '1 EMH00 2662 4729', letzte: { stand: 26000 } };

test('Zählerfoto: Zähler über die Nummer, Komma über die roten Ziffern', () => {
  const w = fotoAuswerten([...typenschild, zeile('22260630', { h: 0.045, rote: 3 }), zeile('Nr.79740740')], [gas, strom]);
  assert.deepEqual(w, { nummer: '7974 0740', zaehlerId: 1, stand: 22260.63, standSicher: true, einspeisung: false });
});

test('Zählerfoto: rotes Feld als eigene Textstelle wird angehängt', () => {
  const w = fotoAuswerten([zeile('026568', { x: 0.4, b: 0.24, h: 0.045 }), zeile('1', { x: 0.54, b: 0.03, h: 0.036, rote: 1 })], []);
  assert.equal(w.stand, 26568.1);
});

test('Zählerfoto: fehlt das Komma, entscheidet der vorige Stand', () => {
  const z = [zeile('0265681', { h: 0.045 })];
  assert.equal(fotoAuswerten(z, [strom], 2).stand, 26568.1);
  assert.equal(fotoAuswerten(z, []).stand, 265681, 'ohne Vorwissen wie gelesen');
});

test('Zählerfoto: passt der Stand nicht oder wackelt eine Ziffer, gilt er als unsicher', () => {
  assert.deepEqual([fotoAuswerten([zeile('0187', { h: 0.04 })], [gas], 1)].map((w) => [w.stand, w.standSicher]), [[187, false]]);
  assert.equal(fotoAuswerten([zeile('026199', { h: 0.04, schwach: 0.65 })], [strom], 2).standSicher, false);
  assert.equal(fotoAuswerten([zeile('4300')], [{ ...strom, letzte: { stand: 0 } }], 2).standSicher, false, 'großer Sprung bei neuem Zähler');
});

test('Zählerfoto: ein Lesefehler in der Nummer schadet nicht, zwei passende Zähler schon', () => {
  const foto = [zeile('Nr.79740748'), zeile('22260', { h: 0.04 })];
  assert.equal(fotoAuswerten(foto, [gas, strom]).zaehlerId, 1);
  const zwilling = { ...gas, id: 3 };
  assert.equal(fotoAuswerten(foto, [gas, zwilling]).zaehlerId, null, 'nicht eindeutig');
  assert.equal(fotoAuswerten(foto, [gas, zwilling], 3).zaehlerId, 3, 'der gewählte zählt');
});

test('Zählerfoto: Nummer eines unbekannten Zählers', () => {
  const stand = zeile('240240.8', { h: 0.06 });
  assert.equal(fotoAuswerten([stand, ...typenschild, zeile('1 EMH00 2662 4729')], []).nummer, '1EMH0026624729');
  assert.equal(fotoAuswerten([stand, ...typenschild, zeile('Nr. 71676909')], []).nummer, '71676909');
  assert.equal(fotoAuswerten([stand, ...typenschild, zeile('97822448')], []).nummer, '97822448');
});

test('Zählerfoto: technische Angaben sind weder Nummer noch Stand', () => {
  assert.deepEqual(fotoAuswerten([...typenschild, zeile('Q34R80H30°C'), zeile('x0,001'), zeile('0OO', { h: 0.08 })], [gas]),
    { nummer: null, zaehlerId: null, stand: null, standSicher: false, einspeisung: false });
});

test('Zählerfoto: digitale Anzeige – nur der Wert zwischen Kennzahl und Einheit zählt', () => {
  const kz = zeile('18.0', { x: 0.26, b: 0.03, h: 0.024 }), notiz = zeile('451278', { x: 0.42, y: 0.67, h: 0.06 });
  const anzeige = zeile('026127wh', { ziffern: '026127', x: 0.37, b: 0.17, h: 0.05, schwach: 0.8 });
  assert.deepEqual([fotoAuswerten([kz, notiz, anzeige], [])].map((w) => [w.stand, w.standSicher, w.einspeisung]), [[26127, true, false]]);
  assert.equal(fotoAuswerten([kz, notiz, zeile('kWh', { x: 0.42, b: 0.04 })], []).stand, null, 'Notiz auf dem Aufkleber ist kein Stand');
  assert.equal(fotoAuswerten([zeile('2025')], []).stand, null, 'Baujahr');
  // Schatten: Kennzahl und Einheit gefunden, der Stand dazwischen fehlt → dort gezielt nachlesen
  const feld = anzeigeFeld([kz, notiz, zeile('IkWh', { x: 0.42, b: 0.04 })]);
  assert.ok(feld && feld.x - feld.b / 2 > 0.27 && feld.x + feld.b / 2 < 0.42);
  assert.equal(anzeigeFeld([kz, anzeige, zeile('kWh', { x: 0.29, b: 0.02 })]), null);
});

test('Zählerfoto: Kennzahl 2.8.0 = Einspeisung, auch wenn sie mit dem Stand zusammenhängt', () => {
  const kz = zeile('2.8.0', { x: 0.21, b: 0.035, h: 0.023 });
  const werte = (z: BildZeile[]) => { const w = fotoAuswerten(z, []); return [w.stand, w.einspeisung]; };
  assert.deepEqual(werte([kz, zeile('00u0uukwh', { ziffern: '000000', x: 0.3, b: 0.14, schwach: 0.3 })]), [0, true]);
  assert.deepEqual(werte([zeile('280000123kWh', { ziffern: '280000123' })]), [123, true]);
  assert.deepEqual(werte([zeile('1.8.0004567kWh', { ziffern: '1.8.0004567' })]), [4567, false]);
  // Einheit halb gelesen („wwh“, „wh“)
  assert.deepEqual(werte([zeile('180004567wh', { ziffern: '180004567' })]), [4567, false]);
  assert.deepEqual(werte([zeile('004567wwh', { ziffern: '004567' })]), [4567, false]);
});

test('Zählerfoto: Bruchstücke weichen der ganzen Zahl, schlecht Gelesenes ohne Bezug zum vorigen Stand fällt weg', () => {
  const ganz = zeile('0264868', { x: 0.39, b: 0.18, h: 0.04, rote: 1 }), teil = zeile('648', { x: 0.39, b: 0.05, h: 0.045 });
  assert.equal(fotoAuswerten([teil, ganz], []).stand, 26486.8);
  assert.equal(fotoAuswerten([zeile('451278', { schwach: 0.4 })], [strom], 2).stand, null);
});

test('Zählerfoto: ganze Kette mit nachgestellten Fotos (Rollenzählwerk, Siebensegment-Anzeige)', async () => {
  const lesen = async (n: string) => fotoAuswerten(await bildZeilen(readFileSync(new URL(`./fixtures/${n}.jpg`, import.meta.url))), [gas, { ...strom, letzte: { stand: 239000 } }]);
  const [g, s, e] = await Promise.all([lesen('zaehlerfoto-gas'), lesen('zaehlerfoto-strom'), lesen('zaehlerfoto-einspeisung')]);
  assert.deepEqual([g.zaehlerId, g.stand], [1, 22260.63]);
  assert.deepEqual([s.zaehlerId, s.stand], [2, 240240.8]);
  assert.deepEqual([e.nummer, e.stand, e.einspeisung], ['1EMH0047110815', 123, true]);
  await assert.rejects(bildZeilen(Buffer.from('kein Bild')), /JPEG- oder PNG/);
  await assert.rejects(bildZeilen(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(50)])), /konnte nicht gelesen werden/);
});
