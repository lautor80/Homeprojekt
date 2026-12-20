/**
 * Import von Zählerständen (20.12.2026): CSV aus der Energy-Tracker-App, auch in ZIPs (Namen als UTF-8 in NFD wie vom Mac),
 * Zusammenführen gleicher Zähler über mehrere ZIPs, je Tag die spätere Ablesung, fallende Stände, Kopfzeile, Dezimalkomma.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { artRaten, csvLesen, zaehlerAusDateien, zaehlerName, zipLesen } from '../../modules/miete/server/zaehler-import.js';

/** kleines ZIP (deflate) für den Test */
function zip(dateien: { name: string; text: string }[]): Buffer {
  const lokal: Buffer[] = [], zentral: Buffer[] = [];
  let off = 0;
  for (const d of dateien) {
    const name = Buffer.from(d.name, 'utf8');
    const roh = Buffer.from(d.text, 'utf8');
    const pack = deflateRawSync(roh);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(8, 8);
    l.writeUInt32LE(pack.length, 18); l.writeUInt32LE(roh.length, 22); l.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(pack.length, 20); c.writeUInt32LE(roh.length, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    lokal.push(l, name, pack);
    zentral.push(c, name);
    off += 30 + name.length + pack.length;
  }
  const z = Buffer.concat(zentral);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(dateien.length, 8); e.writeUInt16LE(dateien.length, 10); e.writeUInt32LE(z.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...lokal, z, e]);
}

const NFD = 'Zählerstände'.normalize('NFD');

test('CSV: Kopfzeile, Dezimalkomma, Uhrzeit, deutsches Datum', () => {
  const { zeilen, fehler } = csvLesen('Datum;Zählerstand;Beschreibung\n2024-11-02 20:43:08;5962,61;\n02.11.2024;5960;abgelesen\nkaputt;x;\n');
  assert.deepEqual(zeilen.map((z) => [z.datum, z.zeit, z.stand, z.notiz]), [['2024-11-02', '20:43:08', 5962.61, null], ['2024-11-02', '00:00:00', 5960, 'abgelesen']]);
  assert.equal(fehler.length, 1);
});

test('Zählername und Art aus dem Dateinamen', () => {
  assert.equal(zaehlerName(`gas sls - ${NFD}.csv`), 'gas sls');
  assert.equal(zaehlerName('Strom | Einspeisung SLS - Zählerstände.csv'), 'Strom | Einspeisung SLS');
  assert.deepEqual(artRaten('gas sls'), { art: 'gas', masseinheit: 'm³' });
  assert.deepEqual(artRaten('Strom | Einspeisung SLS'), { art: 'strom', masseinheit: 'kWh' });
});

test('mehrere ZIPs: gleiche Zähler zusammengeführt, je Tag die spätere Ablesung, fallender Stand gemeldet', () => {
  const kopf = 'Datum;Zählerstand;Beschreibung\n';
  const z2023 = zip([
    { name: `gas sls - ${NFD}.csv`, text: `${kopf}2023-12-30 10:09:46;5383,31;\n2023-12-09 00:00:00;5261,31;\n` },
    { name: `strom Sls - ${NFD}.csv`, text: kopf },
  ]);
  const z2024 = zip([
    { name: `gas sls - ${NFD}.csv`, text: `${kopf}2024-11-02 20:43:08;5962,61;\n2024-11-02 20:42:58;5960;\n2024-01-01 10:28:16;5395,33;\n2024-01-01 10:28:16;5395,33;\n` },
    { name: `strom Sls - ${NFD}.csv`, text: `${kopf}2024-02-11 00:00:00;6847;\n2024-03-13 00:00:00;6800;\n` },
    { name: '__MACOSX/._x.csv', text: 'Müll' },
  ]);
  assert.equal(zipLesen(z2024).length, 2);
  const r = zaehlerAusDateien([{ name: 'a.zip', daten: z2023 }, { name: 'b.zip', daten: z2024 }]);
  assert.deepEqual(r.map((x) => x.name), ['gas sls', 'strom Sls']);
  const gas = r[0];
  assert.deepEqual(gas.ablesungen.map((a) => [a.datum, a.stand]), [['2023-12-09', 5261.31], ['2023-12-30', 5383.31], ['2024-01-01', 5395.33], ['2024-11-02', 5962.61]]);
  assert.deepEqual(gas.doppelt, [{ datum: '2024-11-02', stand: 5960, genommen: 5962.61 }]);
  assert.equal(gas.gleich, 1);
  assert.equal(gas.dateien.length, 2);
  assert.deepEqual(r[1].fallend, [{ datum: '2024-03-13', vorher: 6847, stand: 6800 }]);
});
