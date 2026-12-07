import fs from 'node:fs';
import path from 'node:path';

/** Wurzel des Repos (e2e/tests → zwei Ebenen höher) */
export const ROOT = path.resolve(__dirname, '../..');

/**
 * Alle festen Seiten des Portals, aus dem Quelltext gelesen: jede Angabe `path: '/…'` im Menü und in den Routen des Kerns
 * (web/src/shell/core.tsx) und der Module (modules/<modul>/web/index.ts[x]). So kommt jede neue App von selbst in den Test.
 * Seiten mit Platzhalter (`/:id`, `*`) brauchen Daten und bleiben außen vor.
 */
export function seitenAusQuelltext(root = ROOT): string[] {
  const dateien = [path.join(root, 'web/src/shell/core.tsx')];
  const mod = path.join(root, 'modules');
  for (const m of fs.readdirSync(mod)) {
    for (const f of ['index.ts', 'index.tsx']) {
      const p = path.join(mod, m, 'web', f);
      if (fs.existsSync(p)) dateien.push(p);
    }
  }
  const out = new Set<string>();
  for (const d of dateien) {
    for (const m of fs.readFileSync(d, 'utf8').matchAll(/\bpath:\s*['"`](\/[^'"`]*)['"`]/g)) {
      const p = m[1];
      if (/[:*$]/.test(p)) continue;
      out.add(p.length > 1 ? p.replace(/\/$/, '') : p);
    }
  }
  return [...out].sort();
}
