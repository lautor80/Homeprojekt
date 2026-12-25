/** Mehrere Zählerfotos auf einmal: Zuordnung, Vergleich mit dem Stand zum Fotodatum, Freigabe zum Sichern (ohne Datenbank) */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BildZeile } from '../src/zaehlerfoto.js';
import { beurteilen, lesung, uebernehmen, zaehlerWaehlen, type FotoZeile, type SammelZaehler } from '../../web/src/components/zaehler/sammelRegeln.js';
import { aufnahmeDatum } from '../../web/src/foto.js';

const t = (text: string, o: Partial<BildZeile> = {}): BildZeile => {
  const ziffern = text.replace(/[^\d.,]/g, '');
  return { text, ziffern, sicher: 0.98, schwach: 0.95, rot: Array.from({ length: ziffern.replace(/\D/g, '').length }, () => false), x: 0.4, y: 0.3, b: 0.2, h: 0.03, ...o };
};
const stand = (s: string) => t(s, { h: 0.05, y: 0.2 });
const nr = (s: string) => t(s, { h: 0.02, y: 0.6 });
const zaehler = (id: number, titel: string, geraetNr: string | null, staende: [string, number][] = [], gruppe: string | null = null): SammelZaehler =>
  ({ id, titel, ort: null, geraetNr, einheit: 'kWh', aktiv: true, gruppe, staende: staende.map(([datum, s]) => ({ datum, stand: s })) });
let n = 0;
const foto = (text: BildZeile[] | null, o: Partial<FotoZeile> = {}): FotoZeile => ({ id: ++n, name: 'f.jpg', data: '', phase: 'gelesen', text, lesefehler: null, uebernommen: false, zaehlerId: 0,
  datum: '2026-12-20', datumAusFoto: true, stand: '', selbst: false, geprueft: false, nummerMerken: true, pruefung: null, meldung: null, ...o });
const ok = { fehler: null, warnung: null, verbrauch: 10, tagesverbrauch: 1, vorher: null };
const wert = (z: FotoZeile) => (z.stand ? Number(z.stand.replace(',', '.')) : null);

const a = zaehler(1, 'Strom Haus A', '11223344', [['2026-01-01', 5000], ['2026-12-01', 5900]], 'A');
const b = zaehler(2, 'Strom Haus B', '55667788', [['2026-01-01', 800]], 'B');

test('Zählerfotos: jedes Foto kommt zum Zähler mit seiner Nummer, auch über Häuser hinweg', () => {
  const zs = [a, b];
  const [x, y] = [foto([stand('005950'), nr('Nr. 11223344')]), foto([stand('000912'), nr('Nr. 55667788')])].map((z) => uebernehmen(z, zs));
  assert.deepEqual([x.zaehlerId, x.stand, y.zaehlerId, y.stand], [1, '5950', 2, '912']);
  assert.equal(beurteilen(x, 5950, zs, [x, y]).art, 'liest', 'erst nach der Prüfung des Servers');
  assert.equal(beurteilen({ ...x, pruefung: ok }, 5950, zs, [x, y]).art, 'bereit');
  assert.equal(beurteilen({ ...x, pruefung: { ...ok, fehler: 'kleiner als vorher' } }, 5950, zs, [x, y]).art, 'fehler');
  const w = { ...x, pruefung: { ...ok, warnung: 'dreimal so hoch' } };
  assert.equal(beurteilen(w, 5950, zs, [x, y]).art, 'pruefen');
  assert.equal(beurteilen({ ...w, geprueft: true }, 5950, zs, [x, y]).art, 'bereit');
});

test('Zählerfotos: ein älteres Foto wird mit dem Stand von damals verglichen', () => {
  const z = uebernehmen(foto([stand('005400'), nr('Nr. 11223344')], { datum: '2026-06-01' }), [a]);
  assert.equal(z.stand, '5400');
  assert.equal(lesung(z, [a])?.standSicher, true);
  assert.equal(lesung({ ...z, datum: '2026-12-20' }, [a])?.standSicher, false, 'heute wäre er zu klein');
});

test('Zählerfotos: unbekannte Nummer von Hand zuordnen gilt für alle Fotos mit dieser Nummer', () => {
  const zs = [a, zaehler(3, 'Wärmepumpe', null)];
  const alle = [foto([stand('004100'), nr('Nr. 99887766')]), foto([stand('004000'), nr('Nr. 99887766')], { datum: '2026-11-20' }), foto([stand('000300')])].map((z) => uebernehmen(z, zs));
  assert.equal(beurteilen(alle[0], wert(alle[0]), zs, alle).art, 'offen');
  const neu = zaehlerWaehlen(alle, alle[0].id, 3, zs);
  assert.deepEqual(neu.map((z) => z.zaehlerId), [3, 3, 0]);
  assert.equal(beurteilen({ ...neu[0], pruefung: ok }, 4100, zs, neu).neueNummer, '99887766');
});

test('Zählerfotos: Bezug und Einspeisung mit gleicher Nummer trennt die Kennzahl', () => {
  const zs = [zaehler(4, 'Strom Bezug', '1 EMH00 4711 0815', [['2026-01-01', 3000]]), zaehler(5, 'Strom Einspeisung', '1 EMH00 4711 0815', [['2026-01-01', 100]])];
  const anzeige = (kz: string, s: string) => [t(kz, { x: 0.2, y: 0.2, b: 0.04, h: 0.025 }), t(`${s}kWh`, { ziffern: s, x: 0.35, y: 0.2, b: 0.18, h: 0.05 }), nr('1 EMH00 4711 0815')];
  const [bezug, ein] = [foto(anzeige('1.8.0', '003210')), foto(anzeige('2.8.0', '000123'))].map((z) => uebernehmen(z, zs));
  assert.deepEqual([bezug.zaehlerId, bezug.stand, ein.zaehlerId, ein.stand], [4, '3210', 5, '123']);
  // ohne Zähler für die Einspeisung: nichts eintragen, sagen warum
  const nur = uebernehmen(foto(anzeige('2.8.0', '000123')), [zs[0]]);
  assert.equal(nur.stand, '');
  assert.match(beurteilen(nur, null, [zs[0]], [nur]).hinweise.join(' '), /Einspeisung/);
});

test('Zählerfotos: Handeingabe bleibt, doppelter Tag und fremder Zähler werden gemeldet', () => {
  const zs = [a, b];
  const erste = { ...uebernehmen(foto([stand('005950'), nr('Nr. 11223344')]), zs), pruefung: ok };
  const zweite = { ...uebernehmen(foto([stand('005960'), nr('Nr. 11223344')]), zs), pruefung: ok };
  assert.equal(beurteilen(zweite, 5960, zs, [erste, zweite]).art, 'fehler');
  const hand = uebernehmen({ ...erste, stand: '5951', selbst: true, datum: '2026-12-21' }, zs);
  assert.equal(hand.stand, '5951');
  const fremd = { ...uebernehmen({ ...erste, zaehlerId: 2 }, zs), pruefung: ok };
  const u = beurteilen(fremd, wert(fremd) ?? 1, zs, [fremd]);
  assert.equal(u.art, 'pruefen');
  assert.match(u.hinweise[0], /Strom Haus A/);
  const kaputt = uebernehmen(foto(null, { lesefehler: 'nicht lesbar' }), zs);
  assert.deepEqual([beurteilen(kaputt, null, zs, [kaputt]).art, beurteilen(kaputt, null, zs, [kaputt]).hinweise[0]], ['offen', 'nicht lesbar']);
});

test('Aufnahmedatum aus EXIF, sonst null', () => {
  // JPEG-Kopf, APP1 „Exif“, TIFF (little endian): IFD0 → Exif-IFD → DateTimeOriginal
  const x = new DataView(new ArrayBuffer(100));
  x.setUint16(0, 0xffd8); x.setUint16(2, 0xffe1); x.setUint16(4, 90); x.setUint32(6, 0x45786966);
  const o = 12;
  x.setUint16(o, 0x4949); x.setUint16(o + 2, 42, true); x.setUint32(o + 4, 8, true);
  x.setUint16(o + 8, 1, true); x.setUint16(o + 10, 0x8769, true); x.setUint32(o + 18, 26, true);
  x.setUint16(o + 26, 1, true); x.setUint16(o + 28, 0x9003, true); x.setUint32(o + 36, 44, true);
  [...'2026:11:30 08:15:00'].forEach((c, i) => x.setUint8(o + 44 + i, c.charCodeAt(0)));
  assert.equal(aufnahmeDatum(x.buffer), '2026-11-30');
  assert.equal(aufnahmeDatum(new ArrayBuffer(4)), null);
  assert.equal(aufnahmeDatum(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xdb, 0, 2, 0, 0, 0, 0]).buffer), null);
});
