import * as THREE from 'three';
import type { Aussehen } from '../tour/regeln';

/**
 * Tennissimulator – Spielfigur mit menschlichen Proportionen (Drehkörper für Rumpf, Kopf, Waden; Gesicht, Hände mit Daumen,
 * Schuhe) und errechneter Bewegung. Die Schlaghand folgt je Schlag einer Bahn aus Stützpunkten (Ausholen, Treffpunkt am Ball,
 * Ausschwung); Ober- und Unterarm ergeben sich daraus, die freie Hand stützt den Schlägerhals bzw. greift bei der Rückhand mit zu.
 * Keine Modelldateien: Das Portal lädt nichts von außen, und die Figur bleibt wenige Kilobyte groß.
 */
export interface FigurFarben {
  hemd: number; hose: number; haut: number; haar: number; schlaeger: number;
  /** Kragen, Bündchen, Stirnband, Streifen am Schuh */ akzent?: number; griff?: number;
  frisur?: Aussehen['frisur']; statur?: Aussehen['statur']; groesse?: Aussehen['groesse'];
  aermelLang?: boolean; hoseLang?: boolean; kapuze?: boolean; stehkragen?: boolean;
  /** Spielerin: schmalere Schultern, Taille, schlankere Arme und Beine */ frau?: boolean; /** Rock (Skort) statt Shorts */ rock?: boolean;
  /** Figur am Rand (Ballkind, Linienrichter): leere Hände, vor dem Körper gefaltet */ ohneSchlaeger?: boolean;
  /** einhändige Rückhand: Die freie Hand löst sich vor dem Treffen und schwingt als Gegengewicht nach hinten */ einhand?: boolean;
}
export type Schwung = 'VH' | 'RH' | 'aufschlag' | 'volleyVH' | 'volleyRH' | 'schmetter';
export interface FigurZustand {
  x: number; z: number; /** Laufgeschwindigkeit m/s */ vx: number; vz: number;
  /** laufender oder kommender Schlag: Art und Sekunden bis zum Treffen (negativ: danach) */ schwung: Schwung | null; bis: number;
  /** Treffhöhe des Balls */ hoehe: number; jubel: number;
  /** ruhig stehen (Vorschau): kein Tänzeln, aufrechter */ ruhig?: boolean;
}

// ---------- Aussehen: Farbtabellen für die Club-Tour ----------
/** Hauttöne, Index 0–4 (`Aussehen.haut`) */
export const HAUT = [0xf1cfb4, 0xe2b38f, 0xc68e63, 0x9a6541, 0x6a4129];
export const HAUT_NAME = ['Hell', 'Leicht gebräunt', 'Mittel', 'Braun', 'Dunkel'];
/** Haarfarben, Index 0–4 (`Aussehen.haar`) */
export const HAAR = [0x3a2a1e, 0x16130f, 0x8b5e34, 0xd8b871, 0xb4b4ae];
export const HAAR_NAME = ['Dunkelbraun', 'Schwarz', 'Hellbraun', 'Blond', 'Grau'];
export interface Outfit { name: string; hemd: number; hose: number; akzent: number; aermelLang?: boolean; hoseLang?: boolean; kapuze?: boolean; stehkragen?: boolean; /** gibt es auch mit Rock */ rock?: boolean }
export const OUTFITS: Record<string, Outfit> = {
  vereinsshirt: { name: 'Vereinsshirt', hemd: 0xf28c00, hose: 0x1d2430, akzent: 0xffffff, rock: true },
  training: { name: 'Trainingsshirt weiß', hemd: 0xf4f4f0, hose: 0xf4f4f0, akzent: 0x1d2430, rock: true },
  polo: { name: 'Polo navy', hemd: 0x1d3a6b, hose: 0xf4f4f0, akzent: 0xffffff, rock: true },
  trainingsjacke: { name: 'Trainingsjacke', hemd: 0x1d3a6b, hose: 0x1d3a6b, akzent: 0xf28c00, aermelLang: true, hoseLang: true, stehkragen: true },
  hoodie: { name: 'Heavyweight Hoodie grau', hemd: 0x8c9198, hose: 0x1d2430, akzent: 0xdfe2e6, aermelLang: true, kapuze: true },
  meister: { name: 'Meister-Trikot gold', hemd: 0xd9a514, hose: 0x16181d, akzent: 0xfff3c4, rock: true },
};
export const SCHLAEGER: Record<string, { name: string; farbe: number; griff: number }> = {
  schwarz: { name: 'Schwarz', farbe: 0x1d2430, griff: 0xffffff },
  weiss: { name: 'Weiß', farbe: 0xf2f2ee, griff: 0x1d2430 },
  navy: { name: 'Navy', farbe: 0x1d3a6b, griff: 0xffffff },
  gold: { name: 'Gold', farbe: 0xd9a514, griff: 0x16181d },
};
/** CSS-Farbe zu einem Tabellenwert, z. B. für Farbfelder in der Auswahl */
export const farbText = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
/** Farben und Körperbau der Figur aus dem Aussehen eines Tour-Spielers; unbekannte Werte fallen auf den Standard zurück */
export function farbenAus(a: Aussehen): FigurFarben {
  const o = OUTFITS[a.outfit] ?? OUTFITS.vereinsshirt, s = SCHLAEGER[a.schlaeger] ?? SCHLAEGER.schwarz;
  const i = (n: number, l: number) => Math.max(0, Math.min(l - 1, Math.round(Number(n) || 0)));
  const frau = a.geschlecht === 'frau';
  return {
    frau, rock: !!o.rock && (a.unterteil ?? (frau ? 'rock' : 'hose')) === 'rock',
    hemd: o.hemd, hose: o.hose, akzent: o.akzent, haut: HAUT[i(a.haut, HAUT.length)], haar: HAAR[i(a.haar, HAAR.length)], schlaeger: s.farbe, griff: s.griff,
    frisur: a.frisur, statur: a.statur, groesse: a.groesse, aermelLang: o.aermelLang, hoseLang: o.hoseLang, kapuze: o.kapuze, stehkragen: o.stehkragen,
  };
}

const STATUR = { schmal: { r: 0.9, s: 0.94, t: 0.57, bauch: -0.004 }, athletisch: { r: 1, s: 1, t: 0.62, bauch: 0 }, kraeftig: { r: 1.14, s: 1.06, t: 0.74, bauch: 0.022 } };
const GROESSE = { klein: 0.94, mittel: 1, gross: 1.06 };
const OBER = 0.29, UNTER = 0.27, SCHENKEL = 0.44, WADE = 0.4, SOHLE = 0.078, SCHULTER_Y = 0.475, KOPF_Y = 0.768;
const glatt = (a: number, b: number, t: number) => { const x = Math.max(0, Math.min(1, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
const klemme = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

// ---------- Schlagbahnen ----------
/** Stützpunkt: Rumpfdrehung, Rumpfneigung, Hand (3), Schlägerrichtung (3), Flächennormale (3) – für die Schlaghand auf der +x-Seite */
type Wert = number[];
type Bahn = [number, Wert][];
const BEREIT: Wert = [0, 0, 0.09, 0.19, 0.33, -0.45, 0.5, 0.74, 0.85, 0, 0.52];
/** Treffpunkt: Hand so, dass die Schlägermitte am Ball `bk` (Körperraum) liegt; `p` ist der Drehpunkt, von dem der Schläger zum Ball zeigt */
function treff(dreh: number, neig: number, bk: number[], p: number[]): Wert {
  const c = Math.cos(dreh), s = Math.sin(dreh), b = [bk[0] * c - bk[2] * s, bk[1], bk[0] * s + bk[2] * c];
  const d = [b[0] - p[0], b[1] - p[1], b[2] - p[2]], l = Math.hypot(d[0], d[1], d[2]) || 1;
  return [dreh, neig, b[0] - 0.5 * d[0] / l, b[1] - 0.5 * d[1] / l, b[2] - 0.5 * d[2] / l, d[0] / l, d[1] / l, d[2] / l, -s, 0, c];
}
function bahn(art: Schwung, by: number, k: number): Bahn {
  if (art === 'aufschlag' || art === 'schmetter') {
    const f = art === 'schmetter' ? 0.55 : 1, t = treff(-0.15, 0.1, [0.15 * k, by, 0.35 * k], [0.19, SCHULTER_Y, 0]);
    return [
      [-1 * f, BEREIT],
      [-0.7 * f, [0.45, 0, 0.3, 0.08, 0.12, 0.2, -0.6, 0.77, 1, 0, 0]],
      [-0.36 * f, [0.9, -0.18, 0.4, 0.6, -0.15, -0.1, 0.95, 0.25, 0.2, 0, 1]],
      [-0.14 * f, [0.6, -0.22, 0.3, 0.72, -0.12, -0.15, -0.9, -0.4, 1, 0, 0.2]],
      [0, t],
      [0.22, [-0.7, 0.38, -0.1, 0.1, 0.38, -0.35, -0.85, 0.35, 0.5, 0, 1]],
      [0.5, [-0.2, 0.1, 0.05, 0.16, 0.32, -0.5, 0.3, 0.7, 0.77, 0, 0.64]],
      [0.75, BEREIT],
    ];
  }
  const rh = art === 'RH' || art === 'volleyRH', tief = Math.max(-0.28, by - 0.14);
  if (art === 'volleyVH' || art === 'volleyRH') {
    const t = rh ? treff(-0.3, 0.05, [-0.75 * k, by, 0.4 * k], [0.02, by * 0.5 - 0.02, 0.15]) : treff(-0.05, 0.05, [0.78 * k, by, 0.38 * k], [0.2, by * 0.5 - 0.02, 0.08]);
    const vor = [...t]; vor[3] -= 0.07; vor[4] += 0.16; vor[0] += rh ? 0.25 : -0.25;
    return [
      [-0.5, BEREIT],
      [-0.2, rh ? [-0.55, 0, -0.04, Math.max(0.3, by * 0.8 + 0.12), 0.26, -0.5, 0.85, 0.1, 0.5, 0, 1] : [0.4, 0, 0.3, Math.max(0.3, by * 0.8 + 0.12), 0.14, 0.35, 0.9, 0.05, 0.2, 0, 1]],
      [0, t], [0.16, vor], [0.5, BEREIT],
    ];
  }
  if (rh) return [
    [-0.72, BEREIT],
    [-0.36, [-1.15, 0, -0.02, 0.32, 0.28, -0.5, 0.8, -0.3, 0.6, 0, 1]],
    [-0.13, [-0.95, 0.06, -0.1, tief, 0.24, -0.75, -0.5, -0.4, 0.5, 0.3, 1]],
    [0, treff(-0.5, 0.1, [-0.72 * k, by, 0.22 * k], [0, by * 0.5 + 0.08, 0.12])],
    [0.2, [0.35, 0.06, 0.3, 0.62, 0.2, 0.5, 0.7, -0.5, 1, 0, 0.3]],
    [0.46, [0.1, 0, 0.16, 0.32, 0.3, -0.3, 0.75, 0.55, 0.77, 0, 0.64]],
    [0.75, BEREIT],
  ];
  return [
    [-0.72, BEREIT],
    [-0.36, [1.0, 0, 0.36, 0.42, -0.05, 0.15, 0.93, -0.33, 1, 0, 0.2]],
    [-0.13, [0.6, 0.05, 0.42, tief, -0.12, 0.35, -0.5, -0.8, 0.9, 0.2, 0.3]],
    [0, treff(-0.12, 0.1, [0.72 * k, by, 0.22 * k], [0.16, by * 0.5 + 0.08, 0.04])],
    [0.2, [-0.75, 0.08, -0.02, 0.6, 0.3, -0.75, 0.55, -0.35, 0.3, 0.2, 1]],
    [0.46, [-0.3, 0, 0.06, 0.34, 0.3, -0.6, 0.6, 0.5, 0.77, 0, 0.64]],
    [0.75, BEREIT],
  ];
}
/** Weiche Kurve durch die Stützpunkte (kubisch, stetige Geschwindigkeit: kein Stocken am Treffpunkt) */
function kurve(b: Bahn, t: number, aus: Wert): void {
  const n = b.length;
  if (t <= b[0][0]) { for (let j = 0; j < 11; j++) aus[j] = b[0][1][j]; return; }
  if (t >= b[n - 1][0]) { for (let j = 0; j < 11; j++) aus[j] = b[n - 1][1][j]; return; }
  let i = 0; while (i < n - 2 && t >= b[i + 1][0]) i++;
  const t0 = b[i][0], t1 = b[i + 1][0], d = t1 - t0, s = (t - t0) / d, s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  for (let j = 0; j < 11; j++) {
    const p0 = b[i][1][j], p1 = b[i + 1][1][j];
    const m0 = i > 0 ? (p1 - b[i - 1][1][j]) / (t1 - b[i - 1][0]) : 0, m1 = i + 2 < n ? (b[i + 2][1][j] - p0) / (b[i + 2][0] - t0) : 0;
    aus[j] = h00 * p0 + h10 * d * m0 + h01 * p1 + h11 * d * m1;
  }
}

export class Figur {
  readonly wurzel = new THREE.Group();
  private koerper = new THREE.Group();
  private rumpf = new THREE.Group();
  private kopf = new THREE.Group();
  private arm: [THREE.Group, THREE.Group]; private unterarm: [THREE.Group, THREE.Group];
  private bein: [THREE.Group, THREE.Group]; private knie: [THREE.Group, THREE.Group]; private fuss: [THREE.Group, THREE.Group];
  private schulter: [THREE.Vector3, THREE.Vector3];
  private schlaeger = new THREE.Group();
  private zopf: THREE.Object3D | null = null; private leer: boolean; private einhand: boolean;
  private skala: number;
  private phase = 0; private drehung = 0; private stuetz = 1; private blickY = 0; private blickX = 0;
  private wert: Wert = [...BEREIT]; private versatz: Wert = new Array<number>(11).fill(0); private zuletzt: Wert | null = null;
  private altArt: Schwung | null = null; private altBis = 0;
  // Arbeitsspeicher für die Armberechnung
  private v = Array.from({ length: 12 }, () => new THREE.Vector3());
  private q = Array.from({ length: 5 }, () => new THREE.Quaternion());
  private m = new THREE.Matrix4(); private e = new THREE.Euler();

  /** `blick`: +1 schaut nach +z, −1 nach −z; `links`: Linkshänder */
  constructor(f: FigurFarben, private blick: 1 | -1, private links: boolean) {
    const frau = !!f.frau, rock = !!f.rock && !f.hoseLang;
    // Spielerin: Arme und Beine schlanker, Schultern schmaler
    const st = STATUR[f.statur ?? 'athletisch'] ?? STATUR.athletisch, R = st.r * (frau ? 0.89 : 1), akz = f.akzent ?? 0xffffff;
    this.skala = GROESSE[f.groesse ?? 'mittel'] ?? 1; this.leer = !!f.ohneSchlaeger; this.einhand = !!f.einhand;
    const mat = (c: number, rau = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: rau });
    const haut = mat(f.haut, 0.62), hemd = mat(f.hemd, 0.78), hose = mat(f.hose, 0.82), schuh = mat(0xf6f6f2, 0.5), sohle = mat(0xe6e6e0, 0.8);
    const akzent = mat(akz, 0.7), weiss = mat(0xffffff, 0.75), haarM = mat(f.haar, 0.95), dunkel = mat(0x1a1410, 0.4);
    const arm = f.aermelLang ? hemd : haut, beinM = f.hoseLang ? hose : haut;
    const teil = (g: THREE.BufferGeometry, m: THREE.Material, y = 0) => { const k = new THREE.Mesh(g, m); k.position.y = y; k.castShadow = true; return k; };
    const kapsel = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 6, 14);
    /** Drehkörper aus Stützpunkten (Radius, Höhe) */
    const dreh = (p: number[][], r = 1, fein = false) => new THREE.LatheGeometry(new THREE.SplineCurve(p.map(([a, y]) => new THREE.Vector2(a * r, y))).getPoints(fein ? 44 : 26), fein ? 64 : 28);
    const glied = (oben: number, unten: number, l: number) => new THREE.CylinderGeometry(oben, unten, l, 18);
    const kugel = (r: number) => new THREE.SphereGeometry(r, 20, 14);
    const ring = (r: number, d: number) => new THREE.TorusGeometry(r, d, 8, 28);
    this.wurzel.add(this.koerper); this.wurzel.scale.setScalar(this.skala);
    this.koerper.position.y = 0.86;
    this.koerper.add(this.rumpf);

    // Becken: läuft unten in die Hosenbeine aus, das Hemd fällt darüber
    const becken = teil(dreh([[0.16, 0.12], [0.178, 0.05], [0.186, -0.03], [0.184, -0.085], [0.13, -0.125], [0.001, -0.132]], st.s), hose); becken.scale.set(frau ? 0.95 : 1, 1, (frau ? 0.53 : 0.56) * st.t / 0.62);
    this.koerper.add(becken);
    if (rock) {
      // Rock (Skort): setzt unter dem Hemdsaum an und fällt leicht ausgestellt; darunter bleibt eine kurze Hose
      const r = teil(dreh([[0.196, -0.022], [0.207, -0.06], [0.229, -0.12], [0.252, -0.19], [0.264, -0.225]], st.s), hose); r.scale.set(1, 1, st.t * 1.06);
      (hose as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      const kante = teil(ring(0.264 * st.s, 0.004), akzent, -0.225); kante.rotation.x = Math.PI / 2; kante.scale.set(1, st.t * 1.06, 1);
      this.koerper.add(r, kante);
    }
    // Oberkörper: Schultern, Brust, Taille; unten offen mit Saum
    const brust = teil(dreh(frau
      ? [[0.202, -0.018], [0.194, 0.04], [0.158 + st.bauch, 0.16], [0.163 + st.bauch * 0.6, 0.26], [0.181, 0.35], [0.184, 0.41], [0.173, 0.475], [0.14, 0.525], [0.096, 0.568], [0.066, 0.598], [0.056, 0.616]]
      : [[0.208, -0.018], [0.198, 0.04], [0.172 + st.bauch, 0.15], [0.181 + st.bauch * 0.6, 0.27], [0.197, 0.37], [0.2, 0.43], [0.19, 0.485], [0.152, 0.53], [0.102, 0.57], [0.069, 0.598], [0.058, 0.616]], st.s, frau), hemd);
    brust.scale.set(1, 1, st.t * 1.03); (brust.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    const saum = teil(ring((frau ? 0.202 : 0.208) * st.s, 0.006), hemd, -0.018); saum.rotation.x = Math.PI / 2; saum.scale.set(1, st.t * 1.03, 1);
    const hals = teil(frau ? glied(0.046, 0.054, 0.13) : glied(0.052, 0.061, 0.13), haut, 0.65);
    const kragen = teil(f.stehkragen ? glied(0.062, 0.068, 0.05) : ring(0.062, 0.013), f.stehkragen ? hemd : akzent, f.stehkragen ? 0.63 : 0.612);
    if (!f.stehkragen) { kragen.rotation.x = Math.PI / 2; kragen.scale.set(1, 0.86, 1); }
    const zeichen = teil(new THREE.CircleGeometry(frau ? 0.019 : 0.022, 20), akzent, 0.4); zeichen.castShadow = false;
    if (frau) { zeichen.position.set(0.068 * st.s, 0.452, 0.166 * st.s * st.t + 0.004); zeichen.rotation.x = -0.12; } else zeichen.position.set(0.075 * st.s, 0.4, 0.183 * st.s * st.t + 0.004);
    this.rumpf.add(brust, saum, hals, kragen, zeichen);
    if (frau) {
      // dezente Brust: die Vorderseite des Hemds wölbt sich an zwei Stellen weich nach vorn (kein eigener Körper, keine Kante)
      const ort = brust.geometry.getAttribute('position');
      for (let i = 0; i < ort.count; i++) {
        const x = Math.abs(ort.getX(i)) - 0.068 * st.s, y = ort.getY(i) - 0.372;
        if (ort.getZ(i) > 0) ort.setZ(i, ort.getZ(i) + 0.034 * Math.exp(-(x * x) / 0.0032 - (y * y) / 0.0036));
      }
      brust.geometry.computeVertexNormals();
    }
    if (f.kapuze) { const k = teil(kugel(0.085), hemd, 0.6); k.position.z = -0.075 * st.t / 0.62; k.scale.set(1.3, 0.85, 0.75); this.rumpf.add(k); }

    // Kopf: Eiform, Gesicht, Ohren, Frisur
    this.kopf.position.y = KOPF_Y; if (frau) this.kopf.scale.setScalar(0.97);
    const schaedel = teil(dreh([[0.001, -0.108], [0.03, -0.105], [0.056, -0.085], [0.073, -0.045], [0.086, 0], [0.092, 0.04], [0.086, 0.07], [0.0695, 0.095], [0.051, 0.11], [0.028, 0.12], [0.001, 0.124]]), haut); schaedel.scale.set(0.9, 1, 1.04);
    const nase = teil(new THREE.ConeGeometry(0.016, 0.05, 10), haut, -0.006); nase.position.z = 0.091; nase.rotation.x = -0.35; nase.scale.x = 0.8;
    const mund = teil(new THREE.BoxGeometry(0.038, 0.006, 0.01), mat(new THREE.Color(f.haut).multiplyScalar(0.6).lerp(new THREE.Color(0x9a3d3d), 0.45).getHex(), 0.7), -0.06); mund.position.z = 0.068;
    this.kopf.add(schaedel, nase, mund);
    for (const sx of [-1, 1]) {
      const auge = teil(kugel(0.0135), weiss, 0.018); auge.position.set(0.034 * sx, 0.018, 0.08); auge.scale.set(1.05, 0.62, 0.5);
      const iris = teil(kugel(0.0082), dunkel, 0.018); iris.position.set(0.0335 * sx, 0.018, 0.0852); iris.scale.set(1, 1, 0.5);
      const braue = teil(new THREE.BoxGeometry(0.036, frau ? 0.005 : 0.007, 0.012), haarM, 0.04); braue.position.set(0.035 * sx, 0.04, 0.083); braue.rotation.z = -0.1 * sx;
      const ohr = teil(kugel(0.022), haut, 0); ohr.position.set(0.081 * sx, 0.004, -0.004); ohr.scale.set(0.4, 1, 0.7);
      this.kopf.add(auge, iris, braue, ohr);
    }
    const frisur = f.frisur ?? 'kurz';
    if (frisur !== 'glatze') {
      // Haarkappe: liegt knapp über dem Schädel, vorn bis zum Haaransatz, hinten bis in den Nacken
      const kappe = teil(new THREE.SphereGeometry(1, 30, 18, 0, Math.PI * 2, 0, Math.PI * 0.54), haarM, 0.03); kappe.scale.set(0.0915, 0.1, 0.103); kappe.rotation.x = -0.65;
      (haarM as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      this.kopf.add(kappe);
      if (frisur === 'locken') {
        // Locken: Kugeln in einer Spirale über Oberkopf und Hinterkopf
        const g = kugel(0.03);
        for (let i = 0; i < 34; i++) {
          const w = i * 2.39996, ho = 1 - (i + 0.5) / 34 * 1.15, rr = Math.sqrt(Math.max(0, 1 - ho * ho));
          const x = Math.cos(w) * rr * 0.094, y = 0.032 + ho * 0.102, zz = Math.sin(w) * rr * 0.106 - 0.006;
          if (zz > 0.02 && y < 0.085) continue; // Gesicht frei lassen
          const l = teil(g, haarM, y); l.position.set(x, y, zz); l.scale.setScalar(0.85 + ((i * 7) % 5) * 0.07); this.kopf.add(l);
        }
      }
      if (frisur === 'zopf') {
        const z = new THREE.Group(); z.position.set(0, 0.065, -0.1);
        const band = teil(kugel(0.02), akzent, 0), strang = teil(glied(0.03, 0.01, 0.2), haarM, -0.1), knoten = teil(kugel(0.03), haarM, -0.012);
        z.add(band, knoten, strang); z.rotation.x = 0.5; this.kopf.add(z); this.zopf = z;
      }
      /** Haare, die hinten und an den Seiten herabfallen; das Gesicht bleibt frei. `bogen`: Winkel um den Hinterkopf */
      const vorhang = (bis: number, weit: number, bogen: number) => {
        const g = new THREE.LatheGeometry(new THREE.SplineCurve([[0.05, 0.1], [0.08, 0.07], [0.095, 0.025], [0.099, -0.03], [weit, bis * 0.62], [weit * 0.95, bis]].map(([r, y]) => new THREE.Vector2(r, y))).getPoints(18), 26, Math.PI - bogen / 2, bogen);
        const v = teil(g, haarM, 0.012); v.scale.set(0.93, 1, 1.03); v.position.z = -0.006; this.kopf.add(v);
      };
      if (frisur === 'lang') vorhang(-0.215, 0.101, 3.9);
      if (frisur === 'bob') vorhang(-0.105, 0.109, 4.25);
      if (frisur === 'pferdeschwanz') {
        // hoher Pferdeschwanz: Band am Hinterkopf, der Strang fällt im Bogen bis auf Schulterhöhe (steht still)
        const z = new THREE.Group(); z.position.set(0, 0.092, -0.086);
        const bahn = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.022, -0.05), new THREE.Vector3(0, -0.03, -0.092), new THREE.Vector3(0, -0.13, -0.1), new THREE.Vector3(0, -0.22, -0.084)]);
        const strang = teil(new THREE.TubeGeometry(bahn, 18, 0.025, 10, false), haarM), spitze = teil(kugel(0.025), haarM, -0.22); spitze.position.z = -0.084; spitze.scale.set(1, 1.5, 1);
        z.add(teil(kugel(0.03), haarM), strang, spitze);
        const band = teil(ring(0.027, 0.008), akzent, 0.012); band.position.z = -0.028; band.rotation.x = 0.45; z.add(band);
        this.kopf.add(z);
      }
      if (frisur === 'dutt') {
        const d = teil(kugel(0.046), haarM, 0.128); d.position.z = -0.05; d.scale.set(1, 0.86, 1);
        const band = teil(ring(0.034, 0.007), akzent, 0.104); band.position.z = -0.04; band.rotation.x = Math.PI / 2 - 0.5;
        this.kopf.add(d, band);
      }
      if (frisur === 'stirnband') {
        const b = teil(ring(0.0895, 0.012), akzent, 0.06); b.rotation.x = Math.PI / 2 - 0.12; b.scale.set(0.98, 1.1, 1.5); this.kopf.add(b);
      }
    }
    this.rumpf.add(this.kopf);

    // Arme: Schulterkugel und Ärmel im Hemd, Ellbogen so dick wie die Enden von Ober- und Unterarm (kein Wulst), Hand mit Fingern und Daumen
    const sx0 = (frau ? 0.171 : 0.19) * st.s;
    this.schulter = [new THREE.Vector3(-sx0, SCHULTER_Y, 0), new THREE.Vector3(sx0, SCHULTER_Y, 0)];
    const armBau = (s: 1 | -1, schlag: boolean): [THREE.Group, THREE.Group] => {
      const a = new THREE.Group(); a.position.copy(this.schulter[s === 1 ? 1 : 0]);
      const u = new THREE.Group(); u.position.y = -OBER;
      const delta = teil(kugel(0.064 * R), hemd); delta.scale.y = 0.92;
      a.add(delta, teil(glied(0.063 * R, 0.055 * R, 0.16), hemd, -0.08), teil(glied(0.049 * R, 0.04 * R, OBER - 0.1), arm, -0.1 - (OBER - 0.1) / 2));
      if (!f.aermelLang) { const rand = teil(ring(0.054 * R, 0.006), akzent, -0.16); rand.rotation.x = Math.PI / 2; a.add(rand); }
      u.add(teil(kugel(0.04 * R), arm), teil(glied(0.04 * R, 0.029 * R, 0.245), arm, -0.1225));
      if (f.aermelLang) u.add(teil(glied(0.033 * R, 0.033 * R, 0.035), akzent, -0.225));
      else if (schlag) u.add(teil(glied(0.034 * R, 0.033 * R, 0.045), weiss, -0.2));
      if (!schlag) {
        // freie Hand: Handfläche zeigt zum Körper, Daumen nach vorn
        const h = new THREE.Group(); h.position.y = -0.245;
        const flaeche = teil(kugel(1), haut, -0.042); flaeche.scale.set(0.019, 0.047, 0.04);
        h.add(flaeche);
        for (let i = 0; i < 4; i++) { const fi = teil(kapsel(0.0088, 0.045), haut, -0.1); fi.position.set(-s * 0.012, -0.098 + (i === 0 || i === 3 ? 0.006 : 0), -0.028 + i * 0.0185); fi.rotation.z = -s * 0.32; h.add(fi); }
        const daumen = teil(kapsel(0.0105, 0.03), haut, -0.04); daumen.position.set(-s * 0.006, -0.045, 0.045); daumen.rotation.x = -0.75;
        h.add(daumen); u.add(h);
      }
      a.add(u); this.rumpf.add(a);
      return [a, u];
    };
    const [al, ul] = armBau(-1, !links), [ar, ur] = armBau(1, links);
    this.arm = [al, ar]; this.unterarm = [ul, ur];

    // Beine: Hosenbein, Oberschenkel, Knie, Wade, Socke, Schuh
    const fuesse: THREE.Group[] = [];
    const beinBau = (s: 1 | -1): [THREE.Group, THREE.Group] => {
      const b = new THREE.Group(); b.position.set(0.09 * st.s * s, 0, 0);
      const k = new THREE.Group(); k.position.y = -SCHENKEL;
      const fu = new THREE.Group(); fu.position.y = -WADE;
      const ober = teil(kapsel(0.046, 0.15), schuh, -0.028); ober.rotation.x = Math.PI / 2; ober.scale.set(1.04, 1, 0.82); ober.position.z = 0.065;
      const kappe = teil(kugel(0.047), schuh, -0.034); kappe.position.z = 0.15; kappe.scale.set(1.06, 0.62, 1.1);
      const sl = teil(kapsel(0.05, 0.165), sohle, -0.06); sl.rotation.x = Math.PI / 2; sl.scale.set(1.07, 1, 0.34); sl.position.z = 0.068;
      const lauf = teil(new THREE.BoxGeometry(0.09, 0.008, 0.24), mat(0x2a3140, 0.9), -0.074); lauf.position.z = 0.068;
      const streif = teil(new THREE.BoxGeometry(0.1, 0.016, 0.07), hemd, -0.034); streif.position.z = 0.06; streif.rotation.x = -0.45;
      const schaft = teil(glied(0.041, 0.046, 0.05), schuh, 0.0);
      fu.add(ober, kappe, sl, lauf, streif, schaft); fuesse.push(fu);
      k.add(teil(kugel(0.056 * R), beinM), fu);
      if (f.hoseLang) k.add(teil(glied(0.056 * R, 0.05 * R, WADE - 0.02), hose, -(WADE - 0.02) / 2));
      else k.add(teil(dreh([[0.054, 0], [0.062, -0.08], [0.064, -0.13], [0.056, -0.22], [0.043, -0.31], [0.038, -0.37]], R), haut), teil(glied(0.04, 0.041, 0.07), weiss, -0.355));
      b.add(teil(kugel(0.099 * R), hose), teil(glied((f.hoseLang ? 0.096 : 0.083) * R, 0.056 * R, SCHENKEL), beinM, -SCHENKEL / 2), k);
      if (!f.hoseLang) b.add(rock ? teil(glied(0.1 * R, 0.094 * R, 0.13), hose, -0.12) : teil(glied(0.1 * R, 0.104 * R, 0.2), hose, -0.155));
      this.koerper.add(b);
      return [b, k];
    };
    const [bl, kl] = beinBau(-1), [br, kr] = beinBau(1);
    this.bein = [bl, br]; this.knie = [kl, kr]; this.fuss = [fuesse[0], fuesse[1]];

    // Schläger samt greifender Hand: Rahmen, Herz, Saiten, Griffband
    const rm = mat(f.schlaeger, 0.35); rm.metalness = 0.3;
    const geraet = new THREE.Group(); geraet.visible = !this.leer; this.schlaeger.add(geraet);
    const rahmen = teil(new THREE.TorusGeometry(0.13, 0.011, 8, 36), rm); rahmen.scale.set(0.86, 1.18, 1); rahmen.position.y = -0.5;
    const sb = document.createElement('canvas'); sb.width = 128; sb.height = 160;
    const sg = sb.getContext('2d')!; sg.strokeStyle = 'rgba(255,255,255,0.85)'; sg.lineWidth = 1.4;
    for (let i = 6; i < 128; i += 9) { sg.beginPath(); sg.moveTo(i, 0); sg.lineTo(i, 160); sg.stroke(); }
    for (let i = 6; i < 160; i += 9) { sg.beginPath(); sg.moveTo(0, i); sg.lineTo(128, i); sg.stroke(); }
    const saiten = new THREE.Mesh(new THREE.CircleGeometry(0.124, 28), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sb), transparent: true, side: THREE.DoubleSide, alphaTest: 0.2 }));
    saiten.scale.set(0.86, 1.18, 1); saiten.position.y = -0.5;
    geraet.add(rahmen, saiten);
    for (const sx of [-1, 1]) { const herz = teil(new THREE.CylinderGeometry(0.008, 0.008, 0.13, 6), rm, -0.305); herz.position.x = 0.03 * sx; herz.rotation.z = 0.36 * sx; geraet.add(herz); }
    geraet.add(teil(new THREE.CylinderGeometry(0.013, 0.013, 0.08, 8), rm, -0.215), teil(new THREE.CylinderGeometry(0.016, 0.018, 0.2, 10), mat(f.griff ?? 0xffffff, 0.8), -0.08), teil(new THREE.CylinderGeometry(0.021, 0.021, 0.014, 10), dunkel, 0.02));
    const faust = teil(kugel(1), haut, -0.03); faust.scale.set(0.034, 0.046, 0.036); faust.position.z = -0.006;
    this.schlaeger.add(faust);
    for (let i = 0; i < 4; i++) { const fi = teil(kapsel(0.0095, 0.03), haut, -0.066 + i * 0.0195); fi.rotation.z = Math.PI / 2; fi.position.z = 0.022; this.schlaeger.add(fi); }
    const daumen = teil(kapsel(0.0105, 0.03), haut, -0.012); daumen.position.set(0.012, -0.012, -0.03); daumen.rotation.z = 0.9;
    this.schlaeger.add(daumen);
    this.schlaeger.position.y = -UNTER;
    this.unterarm[links ? 1 : 0].add(this.schlaeger);
    this.wurzel.rotation.y = blick === 1 ? 0 : Math.PI;
  }

  /**
   * Arm `i` so stellen, dass die Hand `ziel` (Rumpfraum) erreicht. Ergebnis: Drehung des Oberarms in `q`, Beugung des
   * Ellbogens als Rückgabe; `ziel` wird auf den tatsächlich erreichten Ort gesetzt (der Arm ist nur so lang, wie er ist).
   */
  private armZu(i: number, ziel: THREE.Vector3, pol: THREE.Vector3, q: THREE.Quaternion): number {
    const [d, e, u, f, X, Z] = this.v, S = this.schulter[i];
    d.subVectors(ziel, S);
    const l = klemme(d.length(), 0.14, OBER + UNTER - 0.004); d.normalize();
    const a = Math.acos(klemme((OBER * OBER + l * l - UNTER * UNTER) / (2 * OBER * l), -1, 1));
    e.copy(pol).addScaledVector(d, -pol.dot(d)); if (e.lengthSq() < 1e-6) e.set(0, 0, -1); e.normalize();
    u.copy(d).multiplyScalar(Math.cos(a)).addScaledVector(e, Math.sin(a));
    ziel.copy(S).addScaledVector(d, l);
    f.copy(ziel).sub(S).addScaledVector(u, -OBER).normalize();
    Z.copy(f).addScaledVector(u, -f.dot(u)); if (Z.lengthSq() < 1e-6) Z.copy(e).negate(); Z.normalize();
    u.negate(); X.crossVectors(u, Z);
    q.setFromRotationMatrix(this.m.makeBasis(X, u, Z));
    return -Math.acos(klemme(-f.dot(u), -1, 1));
  }

  /** `ball`: Ort des Balls – der Kopf schaut hin */
  setzen(z: FigurZustand, dt: number, ball?: { x: number; y: number; z: number }) {
    const tempo = Math.hypot(z.vx, z.vz), lauf = Math.min(1, tempo / 5.5), ruhe = z.ruhig ? 0.3 : 1 - lauf, k = 1 / this.skala;
    this.wurzel.position.set(z.x, 0, z.z);
    this.phase += dt * (4 + tempo * 2.1);
    // Laufrichtung relativ zum Blick: seitwärts wird der Körper leicht eingedreht
    const vor = z.vz * this.blick, seit = z.vx * this.blick;
    const zielDreh = lauf > 0.15 ? Math.atan2(seit, Math.abs(vor) + 2.5) * 0.9 : 0;
    this.drehung += (zielDreh - this.drehung) * Math.min(1, dt * 8);
    const s = Math.sin(this.phase), c = Math.cos(this.phase), h = this.links ? 1 : -1, a = this.links ? 1 : 0, n = 1 - a;

    // ---------- Schlag: Stützpunkte der Schlaghand ----------
    const t = -z.bis, art = z.schwung, w = this.wert;
    const by = klemme(z.hoehe * k - this.koerper.position.y, -0.62, 1.95);
    if (art) kurve(bahn(art, by, k), t, w); else for (let j = 0; j < 11; j++) w[j] = BEREIT[j];
    // Wechsel des Schlags mitten in der Bewegung: Sprung auffangen und ausklingen lassen
    if (this.zuletzt && (art !== this.altArt || (art && z.bis > this.altBis + 0.08))) for (let j = 0; j < 11; j++) this.versatz[j] = this.zuletzt[j] - w[j];
    this.altArt = art; this.altBis = z.bis;
    const ab = Math.exp(-dt * 7);
    this.zuletzt ??= new Array<number>(11).fill(0);
    for (let j = 0; j < 11; j++) { this.versatz[j] *= ab; w[j] += this.versatz[j]; this.zuletzt[j] = w[j]; }
    const oben = art === 'aufschlag' || art === 'schmetter', rh = art === 'RH' || art === 'volleyRH';
    const nah = art ? glatt(-0.5, -0.12, t) * (1 - glatt(0.08, 0.45, t)) : 0, tiefer = Math.max(0, -(by - 0.1)) * nah * (oben ? 0 : 1);
    const jubel = z.jubel > 0 ? glatt(0, 0.2, z.jubel) * (1 - glatt(0.9, 1.2, z.jubel)) : 0;

    // ---------- Beine und Körperhöhe: der tiefere Fuß steht auf dem Boden ----------
    const schritt = z.ruhig ? 0 : 0.05 + 0.9 * lauf;
    const neig = 0.05 + 0.16 * lauf * Math.sign(vor || 1) * (Math.abs(vor) > Math.abs(seit) ? 1 : 0.3);
    let hoch = 0;
    for (const i of [0, 1]) {
      const v = i === 0 ? s : -s;
      const hf = -v * schritt - 0.14 - 0.28 * ruhe - tiefer * 0.5 + (oben ? 0.12 * nah : 0);
      const kn = 0.2 + 0.6 * ruhe + Math.max(0, -v) * 1.1 * lauf + tiefer * 1.0 + (z.ruhig ? 0 : 0.04 * Math.sin(this.phase * 0.5)) - (oben ? 0.3 * nah : 0);
      this.bein[i].rotation.set(hf, 0, (i ? 1 : -1) * (0.06 + 0.07 * ruhe + 0.05 * tiefer));
      this.knie[i].rotation.x = kn;
      const w1 = neig + hf, w2 = w1 + kn;
      this.fuss[i].rotation.x = -w2 * (0.55 + 0.45 * ruhe);
      hoch = Math.max(hoch, SCHENKEL * Math.cos(w1) + WADE * Math.cos(w2) + SOHLE * Math.cos(w2 * 0.45 * (1 - ruhe)));
    }
    this.koerper.position.y = hoch + Math.abs(c) * 0.03 * lauf + (oben ? 0.12 * glatt(-0.12, 0, t) * (1 - glatt(0.02, 0.25, t)) : 0) + (z.jubel > 0 ? Math.abs(Math.sin(z.jubel * 9)) * 0.12 * jubel : 0);
    this.koerper.rotation.set(neig, this.drehung, -seit * 0.02);
    this.rumpf.rotation.set(w[1] + 0.2 * ruhe * (1 - nah) - 0.15 * jubel, w[0] * h, 0);

    // ---------- Schlagarm ----------
    const [, , , , , , H, D, N, G, pol, Y] = this.v, [qa, qe, qz, qf, qi] = this.q;
    H.set(w[2] * h, w[3], w[4]); D.set(w[5] * h, w[6], w[7]).normalize(); N.set(w[8] * h, w[9], w[10]);
    if (this.leer) { H.set(0.05 * h, 0.06, 0.2); D.set(-h, 0.1, 0.25).normalize(); N.set(0, 0, 1); }
    else if (z.ruhig) { H.set(0.17 * h, 0.13, 0.3); D.set(-0.3 * h, 0.72, 0.62).normalize(); N.set(0.9 * h, 0, 0.44); }
    if (!art) { H.y += 0.025 * Math.sin(this.phase * 2) * lauf; H.z += -s * 0.07 * lauf * h; }
    if (jubel > 0) { H.lerp(G.set(0.34 * h, 0.98, 0.08), jubel); D.lerp(G.set(0.15 * h, 1, 0), jubel).normalize(); }
    pol.set(h * 0.55, -1, oben ? -0.2 : -0.6);
    const beuge = this.armZu(a, H, pol, qa);
    this.arm[a].quaternion.copy(qa); this.unterarm[a].rotation.x = beuge;
    // Schläger: Längsachse D, Fläche N – unabhängig von der Verdrehung des Unterarms
    Y.copy(D).negate(); N.addScaledVector(Y, -N.dot(Y)); if (N.lengthSq() < 1e-6) N.set(0, 0, 1).addScaledVector(Y, -Y.z); N.normalize();
    G.crossVectors(Y, N);
    qz.setFromRotationMatrix(this.m.makeBasis(G, Y, N));
    qe.setFromEuler(this.e.set(beuge, 0, 0));
    this.schlaeger.quaternion.copy(qa).multiply(qe).invert().multiply(qz);

    // ---------- freier Arm: stützt den Schlägerhals, greift bei der Rückhand mit zu, sonst Schwung/Ballwurf/Laufen ----------
    let stuetz = 1 - glatt(0.4, 0.75, lauf), griff = this.leer ? 0.075 : 0.25;
    let fx = -0.35 - s * h * 0.55 * lauf, fz = -h * 0.2, fe = -1.25;
    if (art) {
      if (oben) {
        const wurf = glatt(-0.95, -0.5, t) * (1 - glatt(-0.12, 0.12, t));
        stuetz = 1 - glatt(-0.98, -0.86, t) + glatt(0.5, 0.72, t); fx = -0.5 - 2.5 * wurf; fe = -1.25 + 1.2 * wurf;
      } else if (rh && this.einhand && art === 'RH') {
        // einhändig: beim Ausholen führt die freie Hand den Schlägerhals, löst sich kurz vor dem Treffen und streckt sich nach hinten
        const frei = glatt(-0.3, -0.12, t) * (1 - glatt(0.45, 0.72, t));
        stuetz = 1 - frei; fx = -0.35 + 1.25 * frei; fz = -h * (0.2 + 0.4 * frei); fe = -1.25 + 1.0 * frei;
      } else if (rh) { stuetz = 1; griff = 0.25 - 0.14 * glatt(-0.62, -0.42, t) * (1 - glatt(0.42, 0.7, t)); }
      else { const frei = glatt(-0.7, -0.5, t) * (1 - glatt(0.4, 0.7, t)); stuetz = 1 - frei; fx = -0.9 * frei - 0.35; fz = -h * (0.2 + 0.45 * frei * (1 - glatt(-0.1, 0.2, t))); fe = -1.25 + 0.6 * frei; }
    }
    if (jubel > 0) { stuetz *= 1 - jubel; fx = -0.35 - 2.3 * jubel; fz = -h * (0.2 + 0.25 * jubel); fe = -1.25 + 0.9 * jubel; }
    this.stuetz += (stuetz - this.stuetz) * Math.min(1, dt * 12 + (dt === 0 ? 1 : 0));
    qf.setFromEuler(this.e.set(fx, 0, fz));
    G.copy(H).addScaledVector(D, griff); G.y -= 0.012;
    pol.set(-h * 0.55, -1, -0.55);
    const beugeF = this.armZu(n, G, pol, qi);
    this.arm[n].quaternion.copy(qf).slerp(qi, this.stuetz);
    this.unterarm[n].rotation.x = fe + (beugeF - fe) * this.stuetz;

    // ---------- Kopf schaut zum Ball ----------
    let zy = 0, zx = 0;
    if (ball) {
      const wy = this.wurzel.rotation.y, cw = Math.cos(wy), sw = Math.sin(wy), bx = ball.x - z.x, bz = ball.z - z.z;
      const dx = bx * cw - bz * sw, dz = bx * sw + bz * cw, dy = ball.y - (hoch + KOPF_Y) * this.skala;
      if (Math.hypot(dx, dz) > 0.6) { zy = klemme(Math.atan2(dx, dz) - this.drehung - w[0] * h, -1.1, 1.1); zx = klemme(-Math.atan2(dy, Math.hypot(dx, dz)) - neig - w[1], -0.55, 0.45); }
    }
    const r = dt === 0 ? 1 : Math.min(1, dt * 9);
    this.blickY += (zy - this.blickY) * r; this.blickX += (zx - this.blickX) * r;
    this.kopf.rotation.set(this.blickX, this.blickY, 0, 'YXZ');
    if (this.zopf) this.zopf.rotation.set(0.5 + 0.25 * lauf + 0.12 * s * lauf - this.blickX * 0.5, 0, 0.2 * c * lauf);
  }

  /** Geometrien, Materialien und die Saitentextur freigeben */
  entsorgen() {
    this.wurzel.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      m.geometry.dispose();
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose(); }
    });
  }
}
