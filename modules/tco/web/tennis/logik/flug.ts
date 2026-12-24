import { klemme, netzHoehe, type Belag, type Punkt2, type Punkt3 } from './platz';

/**
 * Ballflug mit Schwerkraft, Drall (Topspin drückt den Ball nach unten, Slice trägt ihn) und linearem Luftwiderstand.
 * Alles geschlossen lösbar: Aus Treffpunkt, Ziel und Flugzeit folgt der Abflug – so kann die Taktikbewertung in
 * Millisekunden hunderte Schläge durchrechnen.
 */
const K = 0.32;
const G = 9.81;
const E = (t: number) => (1 - Math.exp(-K * t)) / K;

export interface Bogen { von: Punkt3; v: Punkt3; g: number; dauer: number }

export function ort(b: Bogen, t: number): Punkt3 {
  const e = E(t);
  return { x: b.von.x + b.v.x * e, y: b.von.y + (b.v.y + b.g / K) * e - (b.g * t) / K, z: b.von.z + b.v.z * e };
}
export function tempo(b: Bogen, t: number): Punkt3 {
  const a = Math.exp(-K * t);
  return { x: b.v.x * a, y: (b.v.y + b.g / K) * a - b.g / K, z: b.v.z * a };
}

/** Bogen vom Treffpunkt zum Ziel (Boden) mit gegebener Flugzeit */
export function bogen(von: Punkt3, ziel: Punkt3, dauer: number, spin: number): Bogen {
  const g = G * spin, e = E(dauer);
  return { von, g, dauer, v: { x: (ziel.x - von.x) / e, y: (ziel.y - von.y + (g * dauer) / K) / e - g / K, z: (ziel.z - von.z) / e } };
}

/** Zeitpunkt, zu dem der Ball die Netzebene kreuzt (null: kreuzt nicht) */
export function netzZeit(b: Bogen): number | null {
  if (b.von.z === 0 || b.v.z === 0) return null;
  const e = -b.von.z / b.v.z;
  if (e <= 0 || e * K >= 1) return null;
  const t = -Math.log(1 - e * K) / K;
  return t <= b.dauer ? t : null;
}
/** Abstand über der Netzkante (negativ: im Netz) */
export function netzAbstand(b: Bogen): { abstand: number; x: number; t: number } | null {
  const t = netzZeit(b);
  if (t === null) return null;
  const p = ort(b, t);
  return { abstand: p.y - netzHoehe(p.x), x: p.x, t };
}

/**
 * Schlag zum Ziel mit Wunschtempo: fliegt der Ball zu flach übers Netz, wird er langsamer und höher gespielt, bis der
 * gewünschte Sicherheitsabstand stimmt. Genau das begrenzt das Tempo bei tiefen Bällen und kurzen Winkeln.
 */
export function schlagBogen(von: Punkt3, ziel: Punkt2, schnitt: number, spin: number, sicher: number): Bogen {
  const weg = Math.hypot(ziel.x - von.x, ziel.z - von.z);
  let t = Math.max(0.18, weg / schnitt);
  let b = bogen(von, { x: ziel.x, y: 0.033, z: ziel.z }, t, spin);
  for (let i = 0; i < 60; i++) {
    const n = netzAbstand(b);
    if (!n || n.abstand >= sicher) break;
    t += 0.03;
    b = bogen(von, { x: ziel.x, y: 0.033, z: ziel.z }, t, spin);
  }
  return b;
}

export type Drall = 'topspin' | 'flach' | 'slice' | 'stopp' | 'lob';
/** Bogen nach dem Aufsprung bis zum zweiten Aufsprung */
export function absprung(b: Bogen, belag: Belag, drall: Drall): Bogen {
  const p = ort(b, b.dauer), v = tempo(b, b.dauer);
  const hoch = belag.hoch + ({ topspin: 0.05, flach: 0, slice: -0.11, stopp: -0.14, lob: -0.04 })[drall];
  const schnell = klemme(belag.schnell + ({ topspin: 0.08, flach: 0.02, slice: 0.05, stopp: -0.24, lob: 0.05 })[drall], 0.2, 0.95);
  const n: Bogen = { von: { x: p.x, y: 0.033, z: p.z }, v: { x: v.x * schnell, y: Math.max(1.2, Math.abs(v.y) * hoch), z: v.z * schnell }, g: G * (drall === 'topspin' ? 1.08 : 1), dauer: 0 };
  // zweiter Aufsprung: Nullstelle nach dem Scheitel
  let a = n.v.y / n.g, c = a * 2.6;
  for (let i = 0; i < 24; i++) { const m = (a + c) / 2; if (ort(n, m).y > 0.033) a = m; else c = m; }
  n.dauer = a;
  return n;
}
