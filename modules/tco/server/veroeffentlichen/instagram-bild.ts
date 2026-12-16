/**
 * Bilder für Instagram aufbereiten (#699): Instagram nimmt über die Schnittstelle nur JPEG im Seitenverhältnis 4:5 bis
 * 1,91:1. Das Portal schneidet aus der Mitte zu (Regel in ./regeln.ts → igZuschnitt), verkleinert auf höchstens 1440 Pixel
 * Breite und speichert als JPEG. Reines JavaScript (jpeg-js, pngjs) – kein Bildprogramm im Container nötig.
 * Die Bilder im Beitrag sind schon beim Hochladen im Browser gedreht, verkleinert und ohne Ortsdaten gespeichert.
 */
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { IG_BREITE_MAX, igZuschnitt, type Zuschnitt } from './regeln.js';

interface Pixel { width: number; height: number; data: Uint8Array | Buffer }

export class BildFehler extends Error {}

function lesen(inhalt: Buffer, mime: string): Pixel {
  try {
    if (mime === 'image/jpeg') return jpeg.decode(inhalt, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 256 });
    if (mime === 'image/png') {
      const p = PNG.sync.read(inhalt);
      // Transparenz auf Weiß legen – JPEG kennt keine
      const d = p.data;
      for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3] / 255;
        if (a < 1) { d[i] = Math.round(d[i] * a + 255 * (1 - a)); d[i + 1] = Math.round(d[i + 1] * a + 255 * (1 - a)); d[i + 2] = Math.round(d[i + 2] * a + 255 * (1 - a)); d[i + 3] = 255; }
      }
      return { width: p.width, height: p.height, data: d };
    }
  } catch (e) {
    throw new BildFehler(`Das Bild lässt sich nicht lesen (${(e as Error).message}).`);
  }
  throw new BildFehler('Instagram nimmt nur JPG oder PNG.');
}

/** Ausschnitt nehmen und auf die Zielbreite verkleinern (Mittelwert der überdeckten Pixel – sauber auch bei starkem Verkleinern) */
function schneiden(p: Pixel, z: Zuschnitt, zielB: number): Pixel {
  const zielH = Math.max(1, Math.round(zielB * z.hoehe / z.breite));
  const out = new Uint8Array(zielB * zielH * 4);
  const fx = z.breite / zielB, fy = z.hoehe / zielH;
  for (let y = 0; y < zielH; y++) {
    const y0 = z.y + Math.floor(y * fy), y1 = Math.max(y0 + 1, z.y + Math.floor((y + 1) * fy));
    for (let x = 0; x < zielB; x++) {
      const x0 = z.x + Math.floor(x * fx), x1 = Math.max(x0 + 1, z.x + Math.floor((x + 1) * fx));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        let i = (yy * p.width + x0) * 4;
        for (let xx = x0; xx < x1; xx++, i += 4) { r += p.data[i]; g += p.data[i + 1]; b += p.data[i + 2]; n++; }
      }
      const o = (y * zielB + x) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
    }
  }
  return { width: zielB, height: zielH, data: out };
}

export interface IgBild { inhalt: Buffer; breite: number; hoehe: number; verhaeltnis: number }

/**
 * Bild für Instagram: zugeschnitten auf `ziel` (Seitenverhältnis des ersten Bildes im Karussell) bzw. das eigene
 * innerhalb der Grenzen, höchstens 1440 Pixel breit, als JPEG (Qualität 88).
 */
export function fuerInstagram(inhalt: Buffer, mime: string, ziel?: number): IgBild {
  const p = lesen(inhalt, mime);
  const z = igZuschnitt(p.width, p.height, ziel);
  const fertig = schneiden(p, z, Math.min(IG_BREITE_MAX, z.breite));
  const roh = jpeg.encode({ width: fertig.width, height: fertig.height, data: Buffer.from(fertig.data.buffer, fertig.data.byteOffset, fertig.data.byteLength) }, 88);
  return { inhalt: Buffer.from(roh.data), breite: fertig.width, hoehe: fertig.height, verhaeltnis: z.verhaeltnis };
}
