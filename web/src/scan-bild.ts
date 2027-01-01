import { eckenFinden, entzerren, zielGroesse, type Ecken } from './scan-ecken';
import { dokumentFilter } from './scan';

/**
 * Bildarbeit des Kamera-Scans im Browser (Canvas): Blatt erkennen, entzerren, drehen, Dokument-Optimierung, JPEG.
 * Die Rechnerei selbst steckt ohne DOM in scan-ecken.ts und scan.ts (getestet).
 */
export const MAX_PX = 2000;

export const fotoLaden = (f: File) => createImageBitmap(f, { imageOrientation: 'from-image' });

/** Foto in eine Leinwand mit höchstens max px an der langen Seite */
function leinwand(bild: ImageBitmap, max: number) {
  const f = Math.min(1, max / Math.max(bild.width, bild.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bild.width * f)); c.height = Math.max(1, Math.round(bild.height * f));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bild, 0, 0, c.width, c.height);
  return { c, ctx };
}

/** Ecken des Blatts automatisch finden (relativ 0–1) oder null */
export function blattErkennen(bild: ImageBitmap): Ecken | null {
  const { c, ctx } = leinwand(bild, 320);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const g = new Uint8Array(c.width * c.height);
  for (let i = 0; i < g.length; i++) g[i] = Math.round(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
  return eckenFinden(g, c.width, c.height);
}

/** Blatt entzerren (oder ganzes Foto), gedreht, optional optimiert – als Leinwand */
function bauen(bild: ImageBitmap, ecken: Ecken | null, drehung: number, optimieren: boolean, max: number): HTMLCanvasElement {
  let quelle: HTMLCanvasElement;
  if (ecken) {
    const { c, ctx } = leinwand(bild, Math.round(max * 1.2));
    const px = ecken.map((p) => ({ x: p.x * c.width, y: p.y * c.height })) as Ecken;
    const { breite, hoehe } = zielGroesse(px, max);
    const o = entzerren(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, px, breite, hoehe);
    quelle = document.createElement('canvas'); quelle.width = breite; quelle.height = hoehe;
    quelle.getContext('2d')!.putImageData(new ImageData(o as Uint8ClampedArray<ArrayBuffer>, breite, hoehe), 0, 0);
  } else {
    quelle = leinwand(bild, max).c;
  }
  const quer = drehung === 90 || drehung === 270;
  const c = document.createElement('canvas');
  c.width = quer ? quelle.height : quelle.width; c.height = quer ? quelle.width : quelle.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((drehung * Math.PI) / 180);
  ctx.drawImage(quelle, -quelle.width / 2, -quelle.height / 2);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (optimieren) {
    const d = ctx.getImageData(0, 0, c.width, c.height);
    dokumentFilter(d.data);
    ctx.putImageData(d, 0, 0);
  }
  return c;
}

const blob = (c: HTMLCanvasElement, q: number) => new Promise<Blob>((ok, fehler) =>
  c.toBlob((b) => (b ? ok(b) : fehler(new Error('Bild konnte nicht aufbereitet werden'))), 'image/jpeg', q));

/** kleine Vorschau des entzerrten Blatts (ohne Drehung und Filter – die zeigt die Vorschau per CSS) */
export async function vorschau(bild: ImageBitmap, ecken: Ecken | null): Promise<string> {
  return URL.createObjectURL(await blob(bauen(bild, ecken, 0, false, 480), 0.8));
}

/** fertige Seite als JPEG */
export async function seiteJpeg(bild: ImageBitmap, ecken: Ecken | null, drehung: number, optimieren: boolean, max = MAX_PX): Promise<Uint8Array> {
  const b = await blob(bauen(bild, ecken, drehung, optimieren, max), optimieren ? 0.75 : 0.85);
  return new Uint8Array(await b.arrayBuffer());
}
