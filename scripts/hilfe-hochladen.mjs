#!/usr/bin/env node
/**
 * Massenupload für Hilfe und Neuigkeiten per Skript (09.12.2026): alle Videos (MP4, M4V, WebM, MOV) und PDF-Anleitungen eines
 * Ordners (mit Unterordnern) ins Portal laden – z. B. vom eigenen Rechner oder aus einer Claude-Sitzung dort.
 *
 *   PORTAL_URL=https://portal.example.de PORTAL_API_KEY=pk_core_… node scripts/hilfe-hochladen.mjs <ordner> [--pfade=/tco/platz] [--probe]
 *
 * Schlüssel: Administration → API-Schlüssel → Projekt „Basis“, Recht „Hilfe und Neuigkeiten pflegen“.
 * Der Server ordnet jede Datei über ihren Namen zu (gleicher Name = neue Version, Video und PDF gleichen Namens = ein Eintrag,
 * sonst neu). Apps ordnet man danach in der Tabelle zu (Administration → Einstellungen → Hilfe und Neuigkeiten).
 * --pfade: Apps für neu angelegte Einträge (kommagetrennt). --probe: nur auflisten, nichts hochladen.
 * Liegt im Ordner eine katalog.json ({ filme: [{ name, pfad, titel, … }] }, name = Dateiname ohne Endung), gelten deren App-Pfad und
 * Titel für neue Einträge (Namensregel TCO_<Art>_<App>[_<Thema>], Projektordner Videos).
 * Braucht Node 20 oder neuer, keine weiteren Pakete.
 */
import { openAsBlob } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const TYPEN = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.pdf': 'application/pdf' };

const args = process.argv.slice(2);
const ordner = args.find((a) => !a.startsWith('--'));
const pfade = (args.find((a) => a.startsWith('--pfade=')) ?? '').slice('--pfade='.length);
const probe = args.includes('--probe');
const url = (process.env.PORTAL_URL ?? '').replace(/\/+$/, '');
const key = process.env.PORTAL_API_KEY ?? '';
if (!ordner || (!probe && (!url || !key))) {
  console.error('Aufruf: PORTAL_URL=… PORTAL_API_KEY=pk_core_… node scripts/hilfe-hochladen.mjs <ordner> [--pfade=/tco/platz] [--probe]');
  process.exit(2);
}

async function dateien(dir) {
  const liste = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) liste.push(...(await dateien(p)));
    else if (TYPEN[path.extname(e.name).toLowerCase()]) liste.push(p);
  }
  return liste.sort();
}

/** Katalog: Dateiname ohne Endung → App-Pfad und Titel */
const katalog = new Map();
try {
  const k = JSON.parse(await readFile(path.join(ordner, 'katalog.json'), 'utf8'));
  for (const e of Array.isArray(k) ? k : k.filme ?? k.eintraege ?? []) if (e?.name) katalog.set(String(e.name).toLowerCase(), e);
} catch { /* ohne Katalog: der Server ordnet über den Namen zu, Apps danach in der Tabelle */ }

const liste = await dateien(ordner);
console.log(`${liste.length} Dateien in ${ordner}${katalog.size ? ` (Katalog mit ${katalog.size} Einträgen)` : ''}`);
if (probe) { for (const d of liste) console.log(`  ${path.relative(ordner, d)}`); process.exit(0); }

let fehler = 0;
for (const [i, datei] of liste.entries()) {
  const name = path.basename(datei);
  const mb = ((await stat(datei)).size / 1024 / 1024).toFixed(1);
  process.stdout.write(`[${i + 1}/${liste.length}] ${name} (${mb} MB) … `);
  try {
    const k = katalog.get(name.replace(/\.[^.]*$/, '').toLowerCase());
    const q = new URLSearchParams();
    const p = k?.pfad ? String(k.pfad) : pfade;
    if (p) q.set('pfade', p);
    if (k?.titel) q.set('titel', String(k.titel));
    const res = await fetch(`${url}/api/hilfe/dateien${q.size ? `?${q}` : ''}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': TYPEN[path.extname(name).toLowerCase()], 'x-dateiname': encodeURIComponent(name) },
      body: await openAsBlob(datei),
    });
    const text = await res.text();
    const daten = text ? JSON.parse(text) : {};
    if (!res.ok) throw new Error(daten.message ?? `HTTP ${res.status}`);
    console.log(daten.text ?? 'ok');
  } catch (e) {
    fehler++;
    console.log(`FEHLER: ${e.message}`);
  }
}
console.log(fehler ? `${fehler} von ${liste.length} Dateien fehlgeschlagen.` : 'Fertig.');
process.exit(fehler ? 1 : 0);
