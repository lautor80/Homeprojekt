/**
 * QR-Codes in Fotos, Scans und PDFs lesen (jsQR) – lokal im Container, ohne fremden Dienst. Genutzt für den GiroCode auf
 * Rechnungen (Zahlungslauf). Kein Fehler, wenn nichts zu lesen ist: dann kommt null zurück und der Aufrufer liest den Text.
 */
import jpeg from 'jpeg-js';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { bildart, pdfErsteSeiteAlsBild, pdfSeitenzahl } from './texterkennung.js';

/** größere Bilder werden für die Suche verkleinert – ein QR-Code bleibt lesbar, die Rechenzeit klein */
const MAX_KANTE = 2400;

interface Bild { width: number; height: number; data: Uint8ClampedArray }

/** Bild auf höchstens `kante` Pixel verkleinern (Mittelwert je Kästchen, damit feine Muster nicht ausfransen) */
function verkleinern(b: Bild, kante: number): Bild {
  const f = Math.max(b.width, b.height) / kante;
  if (f <= 1) return b;
  const w = Math.floor(b.width / f), h = Math.floor(b.height / f);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * f), y1 = Math.max(y0 + 1, Math.floor((y + 1) * f));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * f), x1 = Math.max(x0 + 1, Math.floor((x + 1) * f));
      let r = 0, g = 0, bl = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const i = (yy * b.width + xx) * 4;
        r += b.data[i]; g += b.data[i + 1]; bl += b.data[i + 2]; n++;
      }
      const o = (y * w + x) * 4;
      data[o] = r / n; data[o + 1] = g / n; data[o + 2] = bl / n; data[o + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

function dekodieren(b: Buffer): Bild | null {
  try {
    if (bildart(b) === 'png') { const p = PNG.sync.read(b); return { width: p.width, height: p.height, data: new Uint8ClampedArray(p.data) }; }
    if (bildart(b) !== 'jpg') return null;
    const j = jpeg.decode(b, { useTArray: true, maxMemoryUsageInMB: 512, maxResolutionInMP: 60 });
    return { width: j.width, height: j.height, data: new Uint8ClampedArray(j.data) };
  } catch {
    return null; // beschädigtes oder zu großes Bild: dann ohne QR-Code weiter
  }
}

/** Inhalt des ersten QR-Codes in einem Bild (PNG/JPEG); in zwei Größen, weil jsQR je nach Schärfe mal die eine, mal die andere liest */
export function qrImBild(b: Buffer): string | null {
  const bild = dekodieren(b);
  if (!bild) return null;
  for (const kante of [MAX_KANTE, 1200]) {
    const k = verkleinern(bild, kante);
    const r = jsQR(k.data, k.width, k.height, { inversionAttempts: 'dontInvert' });
    if (r?.data) return r.data;
    if (Math.max(bild.width, bild.height) <= 1200) break;
  }
  return null;
}

/** QR-Code in Foto oder PDF (höchstens die ersten `seiten` Seiten); `passt` wählt, welcher Inhalt zählt */
export async function qrLesen(b: Buffer, passt: (text: string) => boolean = () => true, seiten = 3): Promise<string | null> {
  if (b.subarray(0, 5).toString('latin1') !== '%PDF-') {
    const t = qrImBild(b);
    return t && passt(t) ? t : null;
  }
  const n = Math.min(await pdfSeitenzahl(b), seiten);
  for (let s = 1; s <= n; s++) {
    const t = await pdfErsteSeiteAlsBild(b, 150, s).then(qrImBild, () => null);
    if (t && passt(t)) return t;
  }
  return null;
}
