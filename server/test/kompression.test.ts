/** Gepackte Auslieferung (kompression.ts, scripts/komprimieren.mjs): Regeln ohne Server und ohne Datenbank */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { MINDESTGROESSE, kodierungWaehlen, komprimierbar, packen, varyMit, vorabGepackt } from '../src/kompression.js';
import { ordnerPacken } from '../../scripts/komprimieren.mjs';

test('Kodierung aus Accept-Encoding: Brotli vor gzip, q=0 schließt aus', () => {
  assert.equal(kodierungWaehlen('gzip, deflate, br, zstd'), 'br');
  assert.equal(kodierungWaehlen('gzip, deflate'), 'gzip');
  assert.equal(kodierungWaehlen('GZIP'), 'gzip');
  assert.equal(kodierungWaehlen('br;q=0, gzip;q=0.5'), 'gzip');
  assert.equal(kodierungWaehlen('br;q=0, gzip;q=0'), null);
  assert.equal(kodierungWaehlen('*'), 'br');
  assert.equal(kodierungWaehlen('identity, *;q=0'), null);
  assert.equal(kodierungWaehlen('deflate'), null);
  assert.equal(kodierungWaehlen(''), null);
  assert.equal(kodierungWaehlen(undefined), null);
  assert.equal(kodierungWaehlen(['gzip']), null, 'nur eine Kopfzeile als Text');
});

test('gepackt wird nur Text: JSON, HTML, JavaScript, SVG – keine PDFs, Bilder, Archive, Ereignisströme', () => {
  for (const t of ['application/json; charset=utf-8', 'text/html', 'text/css', 'application/javascript', 'image/svg+xml', 'text/csv', 'application/problem+json', 'application/xml'])
    assert.equal(komprimierbar(t), true, t);
  for (const t of ['application/pdf', 'image/png', 'application/zip', 'application/octet-stream', 'font/woff2', 'text/event-stream', '', undefined])
    assert.equal(komprimierbar(t), false, String(t));
});

test('Packen ist verlustfrei und verkleinert typische API-Antworten deutlich', async () => {
  const json = Buffer.from(JSON.stringify({ gruppen: Array.from({ length: 200 }, (_, i) => ({ key: `AUFGABE:${i}`, bereich: 'Hallenwart', titel: `Halle aufsperren: Termin ${i}`, state: 'Critical' })) }));
  assert.ok(json.length > MINDESTGROESSE);
  const br = await packen(json, 'br');
  const gz = await packen(json, 'gzip');
  assert.deepEqual(zlib.brotliDecompressSync(br), json);
  assert.deepEqual(zlib.gunzipSync(gz), json);
  assert.ok(br.length < json.length / 4 && gz.length < json.length / 4, `${json.length} → br ${br.length}, gzip ${gz.length}`);
});

test('Vary: Accept-Encoding wird ergänzt, vorhandene Werte bleiben', () => {
  assert.equal(varyMit(undefined), 'Accept-Encoding');
  assert.equal(varyMit('Origin'), 'Origin, Accept-Encoding');
  assert.equal(varyMit('origin, accept-encoding'), 'origin, accept-encoding');
  assert.equal(varyMit('*'), '*');
});

test('Bau: Dateien der Oberfläche vorab packen – der Server findet nur vollständige, bekannte Dateien', () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-dist-'));
  const assets = path.join(dist, 'assets');
  fs.mkdirSync(assets);
  const js = `export const texte = ${JSON.stringify(Array.from({ length: 400 }, (_, i) => `Mitgliederverwaltung Eintrag ${i}`))};`;
  fs.writeFileSync(path.join(assets, 'index-abc123.js'), js);
  fs.writeFileSync(path.join(assets, 'klein-1.css'), 'a{b:c}');                       // unter 1 KB: bleibt ungepackt
  fs.writeFileSync(path.join(assets, 'schrift-1.woff2'), Buffer.alloc(5000, 7));      // schon gepackt: nicht anfassen
  fs.writeFileSync(path.join(assets, 'verwaist-9.js.br'), 'x');                       // gepackte Fassung ohne Original
  const e = ordnerPacken(assets);
  assert.equal(e.dateien, 1);
  assert.ok(e.br < e.vorher / 3 && e.gz < e.vorher / 3, JSON.stringify(e));
  assert.deepEqual(zlib.brotliDecompressSync(fs.readFileSync(path.join(assets, 'index-abc123.js.br'))).toString(), js);
  assert.deepEqual(zlib.gunzipSync(fs.readFileSync(path.join(assets, 'index-abc123.js.gz'))).toString(), js);
  assert.equal(fs.existsSync(path.join(assets, 'klein-1.css.br')), false);
  assert.equal(fs.existsSync(path.join(assets, 'schrift-1.woff2.br')), false);

  const m = vorabGepackt(dist);
  assert.deepEqual([...m.keys()], ['/assets/index-abc123.js']);
  const d = m.get('/assets/index-abc123.js')!;
  assert.ok(d.br?.endsWith('.js.br') && d.gzip?.endsWith('.js.gz'));
  assert.match(d.typ, /^application\/javascript/);
  assert.equal(vorabGepackt(path.join(dist, 'gibt-es-nicht')).size, 0);
  // zweiter Lauf (erneuter Bau) packt die gepackten Fassungen nicht noch einmal
  assert.equal(ordnerPacken(assets).dateien, 1);
  fs.rmSync(dist, { recursive: true, force: true });
});
