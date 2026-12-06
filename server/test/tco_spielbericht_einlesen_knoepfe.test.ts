/**
 * Spielbericht: Knöpfe „Vorlage Erfassungsbogen“ und „Handschriftlicher Bericht einlesen“ bieten beide
 * „Kamera“ (capture) und „Galerie / Datei“ (Bild oder PDF) an.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lies = (p: string) => readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), 'utf8');

test('Spielbericht: neue Knopfnamen, alte entfernt', () => {
  const wz = lies('modules/tco/web/sport/SpielberichtWerkzeuge.tsx');
  assert.match(wz, /text="Vorlage Erfassungsbogen"/);
  assert.match(wz, /text="Handschriftlicher Bericht einlesen"/);
  assert.ok(!wz.includes('>Foto/PDF übernehmen<'));
  assert.ok(!wz.includes('>Mit KI lesen<'));
});

test('Spielbericht: Kamera und Galerie für beide Knöpfe', () => {
  const wz = lies('modules/tco/web/sport/SpielberichtWerkzeuge.tsx');
  assert.match(wz, /<input ref=\{kamera\} type="file" accept="image\/\*" capture="environment"/);
  assert.match(wz, /<input ref=\{datei\} type="file" accept="image\/\*,application\/pdf,\.pdf"(?! capture)/);
  assert.match(wz, /text: 'Kamera'.*waehlen\(k, 'kamera'\)/);
  assert.match(wz, /text: 'Galerie \/ Datei'.*waehlen\(k, 'datei'\)/);
  assert.match(wz, /items=\{quellen\(false\)\}/);
  assert.match(wz, /items=\{quellen\(true\)\}/);
});

test('Erfassungsbogen verweist auf den neuen Knopf', () => {
  const b = lies('modules/tco/server/sport/erfassungsbogen-pdf.ts');
  assert.ok(b.includes('Vorlage Erfassungsbogen'));
  assert.ok(!b.includes('Foto/PDF übernehmen'));
});
