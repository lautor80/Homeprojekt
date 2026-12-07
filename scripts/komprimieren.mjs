#!/usr/bin/env node
/**
 * Dateien der gebauten Oberfläche vorab packen (läuft nach `vite build`, siehe package.json `build:web`):
 * neben jede Textdatei unter web/dist/assets kommt eine .br- (Brotli, höchste Stufe) und eine .gz-Fassung.
 * Der Server liefert sie fertig aus (`server/src/kompression.ts`) – die Oberfläche geht dann mit etwa einem Fünftel der Größe
 * an den Browser, ohne Rechenzeit je Abruf. Ohne Abhängigkeiten (zlib von Node).
 *
 *   node scripts/komprimieren.mjs [ordner]     Vorgabe: web/dist/assets
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENDUNGEN = new Set(['.js', '.mjs', '.css', '.json', '.svg', '.html', '.map', '.txt']);
const MINDESTGROESSE = 1024;

/** packt die Dateien eines Ordners; gibt Anzahl und Größen zurück */
export function ordnerPacken(dir) {
  const erg = { dateien: 0, vorher: 0, br: 0, gz: 0 };
  if (!fs.existsSync(dir)) return erg;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (!fs.statSync(p).isFile() || !ENDUNGEN.has(path.extname(name).toLowerCase())) continue;
    const inhalt = fs.readFileSync(p);
    if (inhalt.length < MINDESTGROESSE) continue;
    const br = zlib.brotliCompressSync(inhalt, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: inhalt.length } });
    const gz = zlib.gzipSync(inhalt, { level: 9 });
    // nur ablegen, wenn es etwas bringt
    if (br.length < inhalt.length) fs.writeFileSync(`${p}.br`, br);
    if (gz.length < inhalt.length) fs.writeFileSync(`${p}.gz`, gz);
    erg.dateien++; erg.vorher += inhalt.length; erg.br += Math.min(br.length, inhalt.length); erg.gz += Math.min(gz.length, inhalt.length);
  }
  return erg;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.resolve(process.argv[2] ?? path.join(ROOT, 'web/dist/assets'));
  const e = ordnerPacken(dir);
  const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;
  console.log(e.dateien
    ? `Oberfläche gepackt: ${e.dateien} Dateien, ${mb(e.vorher)} → Brotli ${mb(e.br)}, gzip ${mb(e.gz)}`
    : `Nichts zu packen in ${dir}`);
}
