/**
 * Kamera-Scan (ScanDialog): Namen und Dokument-Optimierung – ohne pdf-lib, damit der Dialog klein bleibt.
 * Das PDF baut scan-pdf.ts (nachgeladen beim Ablegen).
 */
/** Dateiname für den Scan: „Scan 2026-12-20 10-30.pdf“ (wie die Screenshot-Namen der Ablage) */
export function scanName(d = new Date(), endung = 'pdf'): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `Scan ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}.${endung}`;
}

/** eingegebenen Namen säubern und die Endung sicherstellen */
export function dateiName(name: string, endung: string): string {
  const n = name.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\.(pdf|jpe?g|png)$/i, '').trim();
  return `${n || scanName(new Date(), '').slice(0, -1)}.${endung}`;
}

/**
 * Dokument-Optimierung auf Graustufen-Pixeln (0–255): Tonwerte spreizen (2 %/98 %-Grenzen), dadurch wird Papier weiß
 * und Schrift dunkel – besser lesbar, kleinere Datei, bessere Texterkennung in Paperless. Arbeitet direkt auf RGBA.
 */
export function dokumentFilter(rgba: Uint8ClampedArray): void {
  const n = rgba.length / 4;
  const grau = new Uint8Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const g = Math.round(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]);
    grau[i] = g; hist[g]++;
  }
  const grenze = (anteil: number) => { let s = 0; for (let v = 0; v < 256; v++) { s += hist[v]; if (s >= n * anteil) return v; } return 255; };
  const lo = grenze(0.02), hi = Math.max(grenze(0.98), lo + 1);
  for (let i = 0; i < n; i++) {
    // spreizen, dann leicht aufhellen (Papier), Schrift bleibt dunkel
    const t = Math.min(1, Math.max(0, (grau[i] - lo) / (hi - lo)));
    const v = Math.round(255 * Math.pow(t, 0.8));
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = v;
  }
}
