/**
 * Texterkennung für Fotos von Geräten (Zählwerke, Typenschilder) – Rechenteil in einem eigenen Thread, damit das Portal
 * währenddessen weiter antwortet. Zwei kleine neuronale Netze (PP-OCRv4 von PaddleOCR, Paket @gutenye/ocr-models) laufen
 * mit onnxruntime-web (WebAssembly) lokal im Container: kein fremder Dienst, keine Kosten je Foto.
 * Aufgerufen über server/src/lib/bildtext.ts.
 *
 * Ablauf: JPEG/PNG → Netz 1 findet Textstellen (Wahrscheinlichkeitskarte → schräge Rechtecke) → jede Stelle wird gerade
 * gedreht und auf 48 px Höhe gebracht → Netz 2 liest sie. Zusätzlich wird jede Stelle „nur als Ziffern“ gelesen: Bei
 * Siebensegment-Anzeigen hält das Netz sonst eine 4 für ein h oder eine 0 für ein D.
 * Die Suche läuft zweimal: fein (kleine Schrift) und grob, denn weit auseinanderstehende Ziffern eines Rollenzählwerks
 * findet das Netz nur im stark verkleinerten Bild als eine Zeile. Findet es bei einer digitalen Anzeige nur die Kennzahl
 * links und die Einheit rechts (Schatten auf der Anzeige), wird das Feld dazwischen gezielt gelesen.
 */
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parentPort } from 'node:worker_threads';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import * as ort from 'onnxruntime-web';
import { anzeigeFeld, type BildZeile } from '../zaehlerfoto.js';

/** Bild als RGBA, Zeile für Zeile */
interface Bild { breite: number; hoehe: number; px: Uint8Array }
/** schräges Rechteck: Mitte, Richtung der Schriftzeile (Einheitsvektor), Breite entlang und Höhe quer dazu */
interface Kasten { cx: number; cy: number; ux: number; uy: number; b: number; h: number }

/** längste Kante für die Suche nach Textstellen; gelesen wird aus dem Originalbild */
const SUCHE_FEIN = 1280;
const SUCHE_GROB = 480;
const ZEILE_HOEHE = 48;
/** höchstens so viele Textstellen lesen (die größten zuerst) – ein Zähler hat etwa 10 bis 30, Aufkleber kommen dazu */
const ZEILEN_MAX = 70;
const ZEILEN_GROB_MAX = 15;
/** Dokumentfotos (Kontoauszüge): viele kleine Zeilen, auch lange */
const ZEILEN_DOKUMENT_MAX = 300;

function lesenBild(daten: Uint8Array): Bild {
  const b = Buffer.from(daten.buffer, daten.byteOffset, daten.byteLength);
  if (b[0] === 0x89 && b[1] === 0x50) {
    const p = PNG.sync.read(b);
    return { breite: p.width, hoehe: p.height, px: p.data };
  }
  const j = jpeg.decode(b, { useTArray: true, maxResolutionInMP: 30, maxMemoryUsageInMB: 512 });
  return { breite: j.width, hoehe: j.height, px: j.data };
}

let netze: Promise<{ suchen: ort.InferenceSession; lesen: ort.InferenceSession; zeichen: string[] }> | null = null;
function laden() {
  netze ??= (async () => {
    ort.env.wasm.numThreads = 1;
    const ordner = join(dirname(createRequire(import.meta.url).resolve('@gutenye/ocr-models/node')), 'assets');
    const netz = async (name: string) => ort.InferenceSession.create(await readFile(join(ordner, name)), { executionProviders: ['wasm'] });
    const liste = (await readFile(join(ordner, 'ppocr_keys_v1.txt'), 'utf8')).split(/\r?\n/);
    if (liste[liste.length - 1] === '') liste.pop();
    return { suchen: await netz('ch_PP-OCRv4_det_infer.onnx'), lesen: await netz('ch_PP-OCRv4_rec_infer.onnx'), zeichen: ['', ...liste, ' '] };
  })();
  return netze;
}

/** verkleinern mit Mittelwert über die Quellfläche (sonst verschwinden dünne Ziffern), Ergebnis als Eingabe für Netz 1 */
function sucheEingabe(bild: Bild, max: number): { daten: Float32Array; b: number; h: number } {
  const f = Math.min(1, max / Math.max(bild.breite, bild.hoehe));
  const b = Math.max(32, Math.round((bild.breite * f) / 32) * 32), h = Math.max(32, Math.round((bild.hoehe * f) / 32) * 32);
  const daten = new Float32Array(3 * b * h), n = b * h;
  const mittel = [0.485, 0.456, 0.406], streu = [0.229, 0.224, 0.225];
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * bild.hoehe) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * bild.hoehe) / h));
    for (let x = 0; x < b; x++) {
      const x0 = Math.floor((x * bild.breite) / b), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * bild.breite) / b));
      let r = 0, g = 0, bl = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * bild.breite + xx) * 4; r += bild.px[i]; g += bild.px[i + 1]; bl += bild.px[i + 2]; }
      const anz = (y1 - y0) * (x1 - x0) * 255, o = y * b + x;
      // das Netz erwartet die Kanäle in der Reihenfolge Blau, Grün, Rot
      daten[o] = (bl / anz - mittel[0]) / streu[0];
      daten[n + o] = (g / anz - mittel[1]) / streu[1];
      daten[2 * n + o] = (r / anz - mittel[2]) / streu[2];
    }
  }
  return { daten, b, h };
}

/** kleinstes umschließendes schräges Rechteck einer Punktmenge (über die konvexe Hülle), Zeilenrichtung nach rechts */
function kleinstesRechteck(punkte: [number, number][]): Kasten {
  const p = punkte.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const kreuz = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const halb = (l: [number, number][]) => {
    const s: [number, number][] = [];
    for (const q of l) { while (s.length > 1 && kreuz(s[s.length - 2], s[s.length - 1], q) <= 0) s.pop(); s.push(q); }
    s.pop();
    return s;
  };
  const huelle = [...halb(p), ...halb([...p].reverse())];
  let best: Kasten | null = null, flaeche = Infinity;
  for (let i = 0; i < huelle.length; i++) {
    const a = huelle[i], c = huelle[(i + 1) % huelle.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (!l) continue;
    let ux = (c[0] - a[0]) / l, uy = (c[1] - a[1]) / l;
    // Richtung auf „eher waagerecht, nach rechts“ bringen
    if (Math.abs(uy) > Math.abs(ux)) [ux, uy] = [-uy, ux];
    if (ux < 0) { ux = -ux; uy = -uy; }
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const q of huelle) {
      const u = q[0] * ux + q[1] * uy, v = -q[0] * uy + q[1] * ux;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const b = u1 - u0 + 1, h = v1 - v0 + 1;
    if (b * h < flaeche) {
      flaeche = b * h;
      const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
      best = { cx: u * ux - v * uy, cy: u * uy + v * ux, ux, uy, b, h };
    }
  }
  return best ?? { cx: p[0][0], cy: p[0][1], ux: 1, uy: 0, b: 1, h: 1 };
}

/** Textstellen aus der Wahrscheinlichkeitskarte: zusammenhängende Flächen, um den Rand vergrößert, den das Netz weglässt */
function kaesten(karte: Float32Array, b: number, h: number): Kasten[] {
  const gesehen = new Uint8Array(b * h);
  const out: Kasten[] = [];
  for (let s = 0; s < karte.length; s++) {
    if (gesehen[s] || karte[s] <= 0.3) continue;
    const stapel = [s], punkte: [number, number][] = [];
    gesehen[s] = 1;
    let summe = 0;
    while (stapel.length) {
      const i = stapel.pop()!, x = i % b, y = (i - x) / b;
      punkte.push([x, y]); summe += karte[i];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, k = ny * b + nx;
        if (nx < 0 || ny < 0 || nx >= b || ny >= h || gesehen[k] || karte[k] <= 0.3) continue;
        gesehen[k] = 1; stapel.push(k);
      }
    }
    if (punkte.length < 24 || summe / punkte.length < 0.5) continue;
    const r = kleinstesRechteck(punkte);
    const rand = (r.b * r.h * 1.6) / (2 * (r.b + r.h));
    out.push({ ...r, b: r.b + 2 * rand, h: r.h + 2 * rand });
  }
  return out;
}

/** Textstelle gerade gedreht aus dem Originalbild (bilinear), Höhe ZEILE_HOEHE, RGB */
function ausschnitt(bild: Bild, k: Kasten): { breite: number; px: Float32Array } {
  const breite = Math.min(1600, Math.max(16, Math.round((k.b / k.h) * ZEILE_HOEHE)));
  const px = new Float32Array(breite * ZEILE_HOEHE * 3);
  for (let y = 0; y < ZEILE_HOEHE; y++) for (let x = 0; x < breite; x++) {
    const u = ((x + 0.5) / breite - 0.5) * k.b, v = ((y + 0.5) / ZEILE_HOEHE - 0.5) * k.h;
    const sx = Math.min(bild.breite - 1.001, Math.max(0, k.cx + u * k.ux - v * k.uy)), sy = Math.min(bild.hoehe - 1.001, Math.max(0, k.cy + u * k.uy + v * k.ux));
    const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0, i = (y0 * bild.breite + x0) * 4, j = i + bild.breite * 4, o = (y * breite + x) * 3;
    for (let c = 0; c < 3; c++) px[o + c] = (bild.px[i + c] * (1 - fx) + bild.px[i + 4 + c] * fx) * (1 - fy) + (bild.px[j + c] * (1 - fx) + bild.px[j + 4 + c] * fx) * fy;
  }
  return { breite, px };
}

/** Anteil deutlich roter Punkte im Rechteck [x0, x1) × [y0, y1) */
function rotAnteil(a: { breite: number; px: Float32Array }, x0: number, x1: number, y0: number, y1: number): number {
  let rot = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = Math.max(0, Math.floor(x0)); x < Math.min(a.breite, x1); x++) {
    const i = (y * a.breite + x) * 3, r = a.px[i], g = a.px[i + 1], b = a.px[i + 2];
    n++;
    if (r > 45 && r > 1.6 * g && r > 1.6 * b) rot++;
  }
  return n ? rot / n : 0;
}

/** Nachkommastellen sind bei Zählwerken rot unterlegt oder rot umrandet; `mitten`/`schritt` in Bruchteilen der Breite */
function roteZiffern(bild: Bild, k: Kasten, a: { breite: number; px: Float32Array }, mitten: number[], schritt: number): boolean[] {
  // Rahmen: etwas höherer Ausschnitt, darin waagerechte Streifen über und unter der Ziffer
  const hoch = ausschnitt(bild, { ...k, h: k.h * 1.6 });
  const streifen = [0, 6, 12, 30, 36, 42];
  return mitten.map((m) => rotAnteil(a, (m - schritt * 0.45) * a.breite, (m + schritt * 0.45) * a.breite, 6, ZEILE_HOEHE - 6) > 0.3
    || streifen.some((y) => rotAnteil(hoch, (m - schritt * 0.25) * hoch.breite, (m + schritt * 0.25) * hoch.breite, y, y + 6) > 0.4));
}

/** hellste und dunkelste Stellen auf den vollen Bereich ziehen – für Anzeigen im Schatten */
function kontrast(px: Float32Array): void {
  const s = Float32Array.from(px).sort(), u = s[Math.floor(s.length * 0.02)], o = s[Math.floor(s.length * 0.98)];
  for (let i = 0; i < px.length; i++) px[i] = Math.min(255, Math.max(0, ((px[i] - u) / (o - u + 1)) * 255));
}

async function suchen(bild: Bild, max: number): Promise<Kasten[]> {
  const { suchen: netz } = await laden();
  const e = sucheEingabe(bild, max);
  const karte = Object.values(await netz.run({ [netz.inputNames[0]]: new ort.Tensor('float32', e.daten, [1, 3, e.h, e.b]) }))[0].data as Float32Array;
  const fx = bild.breite / e.b, fy = bild.hoehe / e.h, f = (fx + fy) / 2;   // durch das Runden auf 32 minimal verschieden
  return kaesten(karte, e.b, e.h).sort((a, b) => b.b * b.h - a.b * a.h).map((k) => ({ ...k, cx: k.cx * fx, cy: k.cy * fy, b: k.b * f, h: k.h * f }));
}

/** eine Textstelle lesen; null, wenn dort nichts Lesbares steht */
async function lies(bild: Bild, k: Kasten, schatten = false): Promise<BildZeile | null> {
  const { lesen, zeichen } = await laden();
  const a = ausschnitt(bild, k);
  if (schatten) kontrast(a.px);
  const n = a.breite * ZEILE_HOEHE, ein = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) ein[c * n + i] = a.px[i * 3 + 2 - c] / 127.5 - 1;
  const erg = Object.values(await lesen.run({ [lesen.inputNames[0]]: new ort.Tensor('float32', ein, [1, 3, ZEILE_HOEHE, a.breite]) }))[0];
  const w = erg.data as Float32Array, schritte = erg.dims[1], arten = erg.dims[2];
  /** je Schritt das wahrscheinlichste Zeichen (aus allen oder nur aus `nur`); Wiederholungen und Leerstellen fallen weg */
  const entziffern = (nur?: number[]) => {
    let text = '', summe = 0, schwach = 1, vorher = 0;
    const mitten: number[] = [];
    for (let t = 0; t < schritte; t++) {
      let best = 0, p = -1;
      if (nur) { for (const i of nur) if (w[t * arten + i] > p) { p = w[t * arten + i]; best = i; } }
      else for (let i = 0; i < arten; i++) if (w[t * arten + i] > p) { p = w[t * arten + i]; best = i; }
      if (best && best !== vorher) { text += zeichen[best]; summe += p; schwach = Math.min(schwach, p); mitten.push((t + 0.5) / schritte); }
      vorher = best;
    }
    return { text, sicher: mitten.length ? summe / mitten.length : 0, schwach, mitten };
  };
  const alles = entziffern();
  if (!alles.text.trim() || alles.sicher < 0.4) return null;
  const z = entziffern(zeichen.map((c, i) => (/^[0-9.,]?$/.test(c) ? i : -1)).filter((i) => i >= 0));
  const mitten = z.mitten.filter((_, i) => /\d/.test(z.text[i]));
  const schritt = mitten.length > 1 ? (mitten[mitten.length - 1] - mitten[0]) / (mitten.length - 1) : 24 / a.breite;
  return {
    text: alles.text.trim(), sicher: alles.sicher, schwach: z.schwach, ziffern: z.text,
    rot: roteZiffern(bild, k, a, mitten, schritt),
    neigung: k.uy / k.ux, x: k.cx / bild.hoehe, y: k.cy / bild.hoehe, b: k.b / bild.hoehe, h: k.h / bild.hoehe,
  };
}

/** Feld zwischen Kennzahl und Einheit in mehreren Ausschnitten lesen; sicher ist nur, worin sich alle einig sind */
async function anzeigeLesen(bild: Bild, feld: { x: number; y: number; b: number; h: number }): Promise<BildZeile | null> {
  const stimmen = new Map<string, BildZeile[]>();
  const arten: [number, number][] = [[1.7, -0.3], [1.7, -0.15], [2, -0.3], [2, -0.15]];   // Höhe und Versatz in Höhen der Kennzahl
  for (const [hoch, versatz] of arten) {
    const f = bild.hoehe;
    const z = await lies(bild, { cx: feld.x * f, cy: (feld.y + versatz * feld.h) * f, ux: 1, uy: 0, b: feld.b * f, h: hoch * feld.h * f }, true);
    const text = z?.ziffern.replace(/[.,]+$/, '');
    if (z && text && text.length >= 4) stimmen.set(text, [...(stimmen.get(text) ?? []), { ...z, text, ziffern: text, rot: [] }]);
  }
  const beste = [...stimmen.values()].sort((a, b) => b.length - a.length)[0];
  if (!beste || beste.length < 2) return null;
  const z = beste.sort((a, b) => b.schwach - a.schwach)[0];
  return beste.length === arten.length ? z : { ...z, schwach: Math.min(z.schwach, 0.5) };
}

async function zeilen(daten: Uint8Array): Promise<BildZeile[]> {
  const bild = lesenBild(daten);
  // sehr lange Zeilen sind Fließtext auf Aufklebern: langsam zu lesen und nie Nummer oder Stand
  const fein = (await suchen(bild, SUCHE_FEIN)).filter((k) => k.b < 18 * k.h).slice(0, ZEILEN_MAX);
  // aus der groben Suche nur, was wie ein Zählwerk aussieht (breit) und nicht schon genauso gefunden ist
  const grob = (await suchen(bild, SUCHE_GROB)).filter((k) => k.b > 2 * k.h
    && !fein.some((q) => Math.abs(q.cx - k.cx) < k.h * 0.3 && Math.abs(q.cy - k.cy) < k.h * 0.3 && Math.abs(q.b - k.b) < k.h * 0.4)).slice(0, ZEILEN_GROB_MAX);
  const out: BildZeile[] = [];
  for (const k of fein) { const z = await lies(bild, k); if (z) out.push(z); }
  for (const k of grob) { const z = await lies(bild, k); if (z && (z.ziffern.match(/\d/g) ?? []).length >= 4) out.push(z); }
  const feld = anzeigeFeld(out);
  if (feld) { const z = await anzeigeLesen(bild, feld); if (z) out.push(z); }
  return out;
}

/** Foto eines Dokuments: alle Zeilen einmal lesen; `suche` = Kantenlänge für die Suche (andere Größe liest andere Stellen sicher) */
async function dokumentZeilen(daten: Uint8Array, suche: number): Promise<BildZeile[]> {
  const bild = lesenBild(daten);
  const alle = await suchen(bild, suche);
  const hoehen = alle.filter((k) => k.b > 3 * k.h).map((k) => k.h).sort((a, b) => a - b), mitte = hoehen[Math.floor(hoehen.length / 2)] ?? 0;
  const out: BildZeile[] = [];
  // senkrechte Randaufdrucke weglassen – sie kosten Zeit und stehen nie in einer Buchungszeile
  for (const k of alle.filter((q) => q.h < 2.5 * mitte && q.b > 0.3 * q.h).slice(0, ZEILEN_DOKUMENT_MAX)) { const z = await lies(bild, k); if (z) out.push(z); }
  return out;
}

parentPort?.on('message', async (m: { id: number; bild: Uint8Array; suche?: number }) => {
  try {
    parentPort!.postMessage({ id: m.id, zeilen: m.suche ? await dokumentZeilen(m.bild, m.suche) : await zeilen(m.bild) });
  } catch (e) {
    parentPort!.postMessage({ id: m.id, fehler: (e as Error).message });
  }
});
