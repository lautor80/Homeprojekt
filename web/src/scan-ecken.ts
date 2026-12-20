/**
 * Blattränder gerade ziehen (Kamera-Scan, 20.12.2026, Wunsch Torsten): die vier Ecken des Blatts im Foto finden und das
 * Foto perspektivisch zu einem geraden Rechteck entzerren. Bewusst ohne OpenCV (rund 8 MB): reines JS auf Pixeln.
 *
 * Erkennung: Graustufen klein (≈ 320 px), weichzeichnen, Schwelle nach Otsu (Papier hell, Untergrund dunkler), größte
 * helle Fläche, ihre konvexe Hülle, daraus das Viereck mit der größten Fläche. Ohne klare Fläche → null (ganzes Foto).
 * Ecken sind relativ (0–1) zum Foto, Reihenfolge oben links, oben rechts, unten rechts, unten links.
 */
export interface Punkt { x: number; y: number }
export type Ecken = [Punkt, Punkt, Punkt, Punkt];

/** Schwelle nach Otsu */
export function otsu(grau: Uint8Array): number {
  const hist = new Float64Array(256);
  for (const g of grau) hist[g]++;
  const n = grau.length;
  let summe = 0; for (let i = 0; i < 256; i++) summe += i * hist[i];
  let sB = 0, wB = 0, best = 0, schwelle = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB, mF = (summe - sB) / wF;
    const v = wB * wF * (mB - mF) ** 2;
    if (v > best) { best = v; schwelle = t; }
  }
  return schwelle;
}

function weich(g: Uint8Array, w: number, h: number): Uint8Array {
  const o = new Uint8Array(g.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += g[yy * w + xx]; n++; }
    }
    o[y * w + x] = Math.round(s / n);
  }
  return o;
}

const kreuz = (o: Punkt, a: Punkt, b: Punkt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** konvexe Hülle (Andrew), gegen den Uhrzeigersinn im mathematischen Sinn */
export function huelle(p: Punkt[]): Punkt[] {
  const s = [...p].sort((a, b) => a.x - b.x || a.y - b.y);
  if (s.length < 3) return s;
  const unten: Punkt[] = [], oben: Punkt[] = [];
  for (const q of s) { while (unten.length >= 2 && kreuz(unten[unten.length - 2], unten[unten.length - 1], q) <= 0) unten.pop(); unten.push(q); }
  for (let i = s.length - 1; i >= 0; i--) { const q = s[i]; while (oben.length >= 2 && kreuz(oben[oben.length - 2], oben[oben.length - 1], q) <= 0) oben.pop(); oben.push(q); }
  return [...unten.slice(0, -1), ...oben.slice(0, -1)];
}

const flaeche = (q: Punkt[]) => Math.abs(q.reduce((s, a, i) => { const b = q[(i + 1) % q.length]; return s + a.x * b.y - b.x * a.y; }, 0)) / 2;

/** vier Punkte ordnen: oben links, oben rechts, unten rechts, unten links */
export function ordnen(p: Punkt[]): Ecken {
  const m = { x: p.reduce((s, a) => s + a.x, 0) / 4, y: p.reduce((s, a) => s + a.y, 0) / 4 };
  const w = [...p].sort((a, b) => Math.atan2(a.y - m.y, a.x - m.x) - Math.atan2(b.y - m.y, b.x - m.x));
  // nach Winkel sortiert (im Bild y nach unten): beginnt bei links-oben-ish; die Ecke mit kleinstem x+y ist oben links
  const start = w.reduce((bi, a, i) => (a.x + a.y < w[bi].x + w[bi].y ? i : bi), 0);
  return [0, 1, 2, 3].map((i) => w[(start + i) % 4]) as Ecken;
}

/** Ecken des Blatts in einem Graustufenbild (w × h) – relativ 0–1, oder null */
export function eckenFinden(grauRoh: Uint8Array, w: number, h: number): Ecken | null {
  const g = weich(grauRoh, w, h);
  const t = otsu(g);
  const hell = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) hell[i] = g[i] > t ? 1 : 0;
  // größte zusammenhängende helle Fläche
  const marke = new Int32Array(w * h);
  let bestId = 0, bestN = 0, id = 0;
  const stapel = new Int32Array(w * h);
  for (let i = 0; i < hell.length; i++) {
    if (!hell[i] || marke[i]) continue;
    id++; let n = 0, sp = 0; stapel[sp++] = i; marke[i] = id;
    while (sp) {
      const k = stapel[--sp]; n++;
      const x = k % w, y = (k - x) / w;
      if (x > 0 && hell[k - 1] && !marke[k - 1]) { marke[k - 1] = id; stapel[sp++] = k - 1; }
      if (x < w - 1 && hell[k + 1] && !marke[k + 1]) { marke[k + 1] = id; stapel[sp++] = k + 1; }
      if (y > 0 && hell[k - w] && !marke[k - w]) { marke[k - w] = id; stapel[sp++] = k - w; }
      if (y < h - 1 && hell[k + w] && !marke[k + w]) { marke[k + w] = id; stapel[sp++] = k + w; }
    }
    if (n > bestN) { bestN = n; bestId = id; }
  }
  const anteil = bestN / (w * h);
  if (anteil < 0.12 || anteil > 0.97) return null;
  // Randpunkte der Fläche (je Zeile ganz links und ganz rechts)
  const rand: Punkt[] = [];
  for (let y = 0; y < h; y++) {
    let l = -1, r = -1;
    for (let x = 0; x < w; x++) if (marke[y * w + x] === bestId) { if (l < 0) l = x; r = x; }
    if (l >= 0) { rand.push({ x: l, y }, { x: r, y }); }
  }
  let hu = huelle(rand);
  if (hu.length < 4) return null;
  // Hülle ausdünnen, dann Viereck mit größter Fläche
  while (hu.length > 48) hu = hu.filter((_, i) => i % 2 === 0);
  let best: Punkt[] | null = null, bestF = 0;
  const n = hu.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) {
    const q = [hu[a], hu[b], hu[c], hu[d]];
    const f = flaeche(q);
    if (f > bestF) { bestF = f; best = q; }
  }
  if (!best || bestF < 0.1 * w * h) return null;
  // die Fläche soll ein Viereck sein: die helle Fläche füllt das Viereck weitgehend
  if (bestN / bestF < 0.85) return null;
  return ordnen(best.map((p) => ({ x: (p.x + 0.5) / w, y: (p.y + 0.5) / h })));
}

/** Größe des entzerrten Blatts aus den Ecken (Pixel des Fotos), höchstens max an der langen Seite */
export function zielGroesse(e: Ecken, max: number): { breite: number; hoehe: number } {
  const d = (a: Punkt, b: Punkt) => Math.hypot(a.x - b.x, a.y - b.y);
  let breite = Math.max(d(e[0], e[1]), d(e[3], e[2]));
  let hoehe = Math.max(d(e[0], e[3]), d(e[1], e[2]));
  const f = Math.min(1, max / Math.max(breite, hoehe));
  breite = Math.max(1, Math.round(breite * f)); hoehe = Math.max(1, Math.round(hoehe * f));
  return { breite, hoehe };
}

/** Homographie, die das Rechteck (0,0)-(b,h) auf die Ecken abbildet (8 Koeffizienten, h33 = 1) */
export function homographie(e: Ecken, b: number, h: number): number[] {
  const von = [{ x: 0, y: 0 }, { x: b, y: 0 }, { x: b, y: h }, { x: 0, y: h }];
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = von[i], { x: u, y: v } = e[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  // Gauß mit Pivotsuche
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    if (Math.abs(A[c][c]) < 1e-12) throw new Error('Ecken liegen auf einer Linie');
    for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k]; }
  }
  return A.map((z, i) => z[8] / z[i]);
}

/** Foto (RGBA, sw × sh) entlang der Ecken (in Pixeln) auf breite × hoehe entzerren, bilinear */
export function entzerren(q: Uint8ClampedArray, sw: number, sh: number, e: Ecken, breite: number, hoehe: number): Uint8ClampedArray {
  const H = homographie(e, breite, hoehe);
  const o = new Uint8ClampedArray(breite * hoehe * 4);
  for (let y = 0; y < hoehe; y++) for (let x = 0; x < breite; x++) {
    const xx = x + 0.5, yy = y + 0.5;
    const z = H[6] * xx + H[7] * yy + 1;
    const u = Math.min(sw - 1.001, Math.max(0, (H[0] * xx + H[1] * yy + H[2]) / z - 0.5));
    const v = Math.min(sh - 1.001, Math.max(0, (H[3] * xx + H[4] * yy + H[5]) / z - 0.5));
    const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
    const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
    const k = (y * breite + x) * 4;
    for (let c = 0; c < 4; c++) {
      o[k + c] = (q[i00 + c] * (1 - fx) + q[i10 + c] * fx) * (1 - fy) + (q[i01 + c] * (1 - fx) + q[i11 + c] * fx) * fy;
    }
  }
  return o;
}
