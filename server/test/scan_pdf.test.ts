/**
 * Kamera-Scan → PDF (20.12.2026): mehrere fotografierte Seiten werden zu einem PDF, jede Seite auf A4 eingepasst.
 * Ohne Datenbank und ohne Browser (die Bildaufbereitung im Dialog nutzt Canvas, das PDF entsteht hier rein in JS).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PDFDocument } from 'pdf-lib';
import { A4, seiteEinpassen, seitenZuPdf } from '../../web/src/scan-pdf';
import { dateiName, dokumentFilter, scanName } from '../../web/src/scan';

const WURZEL = path.resolve(import.meta.dirname, '..', '..');
const bild = (width: number, height: number) => {
  const data = Buffer.alloc(width * height * 4, 200);
  return new Uint8Array(jpeg.encode({ data, width, height }, 80).data);
};

test('mehrere Seiten werden ein PDF, hochkant und quer auf A4', async () => {
  const pdf = await seitenZuPdf([{ jpeg: bild(300, 400) }, { jpeg: bild(400, 300) }, { jpeg: bild(30, 40) }], 'Lieferschein');
  const doc = await PDFDocument.load(pdf);
  assert.equal(doc.getPageCount(), 3);
  assert.equal(doc.getTitle(), 'Lieferschein');
  const [a, b] = doc.getPages();
  assert.deepEqual([Math.round(a.getWidth()), Math.round(a.getHeight())], [595, 842]);
  assert.deepEqual([Math.round(b.getWidth()), Math.round(b.getHeight())], [842, 595]);
});

test('ohne Seite gibt es kein PDF', async () => {
  await assert.rejects(seitenZuPdf([]), /Keine Seite/);
});

test('Bild wird ins Blatt eingepasst und zentriert', () => {
  const { seite, bild: l } = seiteEinpassen(1000, 1000);
  assert.equal(seite.breite, A4.breite);
  assert.ok(l.breite <= A4.breite && l.hoehe <= A4.hoehe);
  assert.ok(Math.abs(l.x * 2 + l.breite - seite.breite) < 0.01 && Math.abs(l.y * 2 + l.hoehe - seite.hoehe) < 0.01);
});

test('Namen: Vorschlag mit Datum, Endung und verbotene Zeichen', () => {
  assert.equal(scanName(new Date(2026, 11, 20, 9, 5)), 'Scan 2026-12-20 09-05.pdf');
  assert.equal(dateiName('Rechnung 12/2026.pdf', 'pdf'), 'Rechnung 12-2026.pdf');
  assert.equal(dateiName('Foto', 'jpg'), 'Foto.jpg');
  assert.match(dateiName('  ', 'pdf'), /^Scan \d{4}-\d\d-\d\d \d\d-\d\d\.pdf$/);
});

test('Dokument-Optimierung: graues Papier wird weiß, Schrift bleibt dunkel', () => {
  const px = new Uint8ClampedArray(100 * 4);
  for (let i = 0; i < 100; i++) { const v = i < 10 ? 60 : 170; px.set([v, v, v, 255], i * 4); }
  dokumentFilter(px);
  assert.equal(px[0], 0);
  assert.equal(px[50 * 4], 255);
  assert.equal(px[50 * 4 + 3], 255, 'Deckkraft bleibt');
});

test('Scannen steht im Anlagen-Rahmen und in den Paperless-Ablagen, nicht in Importen', () => {
  const lesen = (f: string) => fs.readFileSync(path.join(WURZEL, f), 'utf8');
  assert.match(lesen('web/src/components/AnlagenRahmen.tsx'), /scannen = true/);
  for (const f of ['modules/tco/web/upload/Upload.tsx', 'modules/tco/web/mitglieder/Dokumente.tsx',
    'modules/transport/web/AuftragDokumente.tsx', 'modules/transport/web/Kontakte.tsx']) assert.match(lesen(f), /scannen/, f);
  for (const f of ['modules/transport/web/Datenimport.tsx', 'modules/wca/web/WcaImport.tsx']) assert.doesNotMatch(lesen(f), /scannen/, f);
  // Ablagebox der Navigation: Scannen auf jeder Seite, über denselben Baustein
  assert.match(lesen('modules/tco/web/upload/Ablage.tsx'), /<ScanKnopf [^>]*onAblegen=\{annehmen\}/);
  // Dialog und Kamera hängen am AblageProvider, nicht am Knopf: klappt am Handy nach dem Foto die Navigation zu,
  // verschwand sonst der Dialog mit dem Knopf und es blieb beim bloßen Foto (Torsten 20.12.2026)
  const ablage = lesen('web/src/ablage.tsx');
  const provider = ablage.slice(ablage.indexOf('export function AblageProvider'), ablage.indexOf('export function useAblage'));
  assert.match(provider, /<ScanDialog /);
  assert.match(provider, /capture="environment"/);
  const knopf = ablage.slice(ablage.indexOf('export function ScanKnopf'), ablage.indexOf('/** Dialog mit Ablagefeld'));
  assert.doesNotMatch(knopf, /<ScanDialog|<input/);
  // pdf-lib nur nachladen, nicht in den Startcode
  assert.match(lesen('web/src/components/ScanDialog.tsx'), /nachgeladen\(\(\) => import\('\.\.\/scan-pdf'\)\)/);
  assert.match(lesen('web/src/ablage.tsx'), /nachSeite\(\(\) => import\('\.\/components\/ScanDialog'\), 'ScanDialog'\)/);
});
