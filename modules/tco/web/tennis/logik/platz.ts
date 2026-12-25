/**
 * Tennissimulator – Maße des Einzelfelds in Metern (ITF) und Beläge.
 * Achsen: x = quer, y = hoch, z = längs; Netz bei z = 0. Spieler 0 (du) steht bei z > 0, Spieler 1 (Gegner) bei z < 0.
 */
export const LAENGE = 11.885;
export const BREITE = 4.115;
export const DOPPEL = 5.485;
export const AUFSCHLAG = 6.4;
export const NETZ_MITTE = 0.914;
export const NETZ_PFOSTEN = 1.07;
export const PFOSTEN = 5.03;
/** Ball berührt die Linie noch: halber Balldurchmesser plus Linie */
export const LINIE = 0.05;

export type Seite = 0 | 1;
export interface Punkt2 { x: number; z: number }
export interface Punkt3 { x: number; y: number; z: number }

/** Vorzeichen der eigenen Hälfte */
export const vz = (s: Seite) => (s === 0 ? 1 : -1);
export const andere = (s: Seite): Seite => (s === 0 ? 1 : 0);
export const netzHoehe = (x: number) => NETZ_MITTE + (NETZ_PFOSTEN - NETZ_MITTE) * Math.min(1, Math.abs(x) / PFOSTEN);
export const klemme = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const misch = (a: number, b: number, t: number) => a + (b - a) * t;
export const abstand = (a: Punkt2, b: Punkt2) => Math.hypot(a.x - b.x, a.z - b.z);

export type BelagId = 'sand' | 'halle' | 'hart';
export interface Belag { name: string; /** Höhe nach dem Aufsprung */ hoch: number; /** Tempo nach dem Aufsprung */ schnell: number }
export const BELAEGE: Record<BelagId, Belag> = {
  sand: { name: 'Sandplatz', hoch: 0.79, schnell: 0.64 },
  halle: { name: 'Tennishalle', hoch: 0.72, schnell: 0.76 },
  hart: { name: 'Hartplatz am Abend', hoch: 0.75, schnell: 0.71 },
};

/** Reproduzierbarer Zufall (mulberry32) – für Tests, Wiederholungen und „noch einmal spielen“ */
export type Zufall = () => number;
export function zufall(saat: number): Zufall {
  let a = saat >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function normal(r: Zufall): number {
  return Math.sqrt(-2 * Math.log(Math.max(1e-9, r()))) * Math.cos(2 * Math.PI * r());
}
/** Verteilungsfunktion der Normalverteilung (Näherung nach Abramowitz/Stegun) */
export function phi(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
