/**
 * Blattränder gerade ziehen (Kamera-Scan, 20.12.2026): Ecken eines schräg fotografierten Blatts finden und entzerren.
 * Ohne Datenbank und ohne Browser – synthetische Bilder.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { eckenFinden, entzerren, homographie, ordnen, otsu, zielGroesse, type Ecken, type Punkt } from '../../web/src/scan-ecken';

/** Punkt im Viereck? (konvex, Ecken im Uhrzeigersinn im Bild) */
const drin = (p: Punkt, q: Punkt[]) => q.every((a, i) => { const b = q[(i + 1) % 4]; return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= 0; });

function bild(w: number, h: number, q: Punkt[], papier = 220, grund = 70) {
  const g = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = drin({ x: x + 0.5, y: y + 0.5 }, q) ? papier : grund;
  return g;
}

test('schräges Blatt: die vier Ecken werden gefunden (auf 3 % genau)', () => {
  const w = 300, h = 400;
  const soll: Ecken = [{ x: 60, y: 50 }, { x: 250, y: 80 }, { x: 230, y: 360 }, { x: 40, y: 330 }];
  const e = eckenFinden(bild(w, h, soll), w, h);
  assert.ok(e, 'Ecken gefunden');
  e.forEach((p, i) => {
    assert.ok(Math.abs(p.x * w - soll[i].x) < 0.03 * w && Math.abs(p.y * h - soll[i].y) < 0.03 * h, `Ecke ${i}: ${JSON.stringify(p)}`);
  });
});

test('gedrehtes Blatt (Raute) wird auch erkannt', () => {
  const w = 300, h = 300;
  const soll: Ecken = [{ x: 150, y: 30 }, { x: 270, y: 150 }, { x: 150, y: 270 }, { x: 30, y: 150 }];
  const e = eckenFinden(bild(w, h, soll), w, h);
  assert.ok(e);
  const px = e.map((p) => ({ x: Math.round(p.x * w), y: Math.round(p.y * h) }));
  for (const s of soll) assert.ok(px.some((p) => Math.hypot(p.x - s.x, p.y - s.y) < 10), `Ecke ${JSON.stringify(s)} in ${JSON.stringify(px)}`);
});

test('kein Blatt erkennbar (ganzes Bild hell oder gleichmäßig) → null', () => {
  assert.equal(eckenFinden(new Uint8Array(100 * 100).fill(200), 100, 100), null);
  const w = 100, h = 100;
  assert.equal(eckenFinden(bild(w, h, [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]), w, h), null);
});

test('ordnen: oben links, oben rechts, unten rechts, unten links', () => {
  const e = ordnen([{ x: 9, y: 9 }, { x: 1, y: 1 }, { x: 1, y: 9 }, { x: 9, y: 1 }]);
  assert.deepEqual(e, [{ x: 1, y: 1 }, { x: 9, y: 1 }, { x: 9, y: 9 }, { x: 1, y: 9 }]);
});

test('Otsu trennt zwei Helligkeiten', () => {
  const g = new Uint8Array(200); g.fill(50, 0, 100); g.fill(200, 100);
  const t = otsu(g);
  assert.ok(t >= 50 && t < 200);
});

test('Homographie bildet die Rechteckecken auf die Blattecken ab', () => {
  const e: Ecken = [{ x: 10, y: 20 }, { x: 200, y: 5 }, { x: 220, y: 300 }, { x: 0, y: 280 }];
  const H = homographie(e, 100, 150);
  const ab = (x: number, y: number) => { const z = H[6] * x + H[7] * y + 1; return { x: (H[0] * x + H[1] * y + H[2]) / z, y: (H[3] * x + H[4] * y + H[5]) / z }; };
  [[0, 0], [100, 0], [100, 150], [0, 150]].forEach(([x, y], i) => {
    const p = ab(x, y);
    assert.ok(Math.abs(p.x - e[i].x) < 1e-6 && Math.abs(p.y - e[i].y) < 1e-6);
  });
});

test('entzerren: das schräge Blatt füllt danach das ganze Bild, der Untergrund ist weg', () => {
  const w = 300, h = 400;
  const q: Ecken = [{ x: 60, y: 50 }, { x: 250, y: 80 }, { x: 230, y: 360 }, { x: 40, y: 330 }];
  const g = bild(w, h, q);
  const rgba = new Uint8ClampedArray(w * h * 4);
  g.forEach((v, i) => rgba.set([v, v, v, 255], i * 4));
  const innen: Ecken = [{ x: 64, y: 55 }, { x: 245, y: 85 }, { x: 226, y: 355 }, { x: 45, y: 326 }];
  const { breite, hoehe } = zielGroesse(innen, 2000);
  assert.ok(hoehe > breite, 'hochkant bleibt hochkant');
  const o = entzerren(rgba, w, h, innen, breite, hoehe);
  let dunkel = 0; for (let i = 0; i < o.length; i += 4) if (o[i] < 150) dunkel++;
  assert.ok(dunkel / (breite * hoehe) < 0.01, `Untergrund-Anteil ${dunkel / (breite * hoehe)}`);
});

test('zielGroesse begrenzt die lange Seite', () => {
  const e: Ecken = [{ x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 3000, y: 4000 }, { x: 0, y: 4000 }];
  assert.deepEqual(zielGroesse(e, 2000), { breite: 1500, hoehe: 2000 });
});
