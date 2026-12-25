import * as THREE from 'three';
import { fehlerMelden } from '@core/fehler';
import { KOLLEKTION, SWEATPANTS } from '../tour/kollektion';
import type { Aussehen } from '../tour/regeln';
import { BEREIT, FigurEinfach, bahn, freigeben, glatt, klemme, kurve, schlaegerBauen, type Bahn, type Wert } from './figurEinfach';
import { figurLaden, type ClipName, type GeladeneFigur } from './figurLader';

/**
 * Tennissimulator – Spielfigur aus einem Modell mit Skelett (`figurLader.ts`): Stehen, Gehen, Laufen, Seitschritte und Jubel
 * stammen aus Bewegungsaufnahmen und werden nach der Laufrichtung gemischt. Darüber liegt der Schlag: Der Rumpf dreht mit,
 * der Schlagarm wird so gestellt, dass die Schlägermitte beim Treffen am Ball liegt (Bahnen aus `figurEinfach.ts`), die
 * freie Hand stützt den Schlägerhals, greift bei der beidhändigen Rückhand mit zu oder wirft beim Aufschlag den Ball an.
 * Solange das Modell lädt – oder falls es nicht lädt –, steht die errechnete Figur (`FigurEinfach`) an seiner Stelle.
 */
export interface FigurFarben {
  hemd: number; hose: number; haut: number; haar: number; schlaeger: number;
  /** Kragen, Bündchen, Stirnband, Streifen am Schuh */ akzent?: number; griff?: number;
  frisur?: Aussehen['frisur']; statur?: Aussehen['statur']; groesse?: Aussehen['groesse'];
  aermelLang?: boolean; hoseLang?: boolean; kapuze?: boolean; stehkragen?: boolean;
  /** Artikel der Vereinskollektion (Kennung): Druck auf Brust und Rücken, Kapuze */ outfit?: string; /** Kopfbedeckung (Kennung) */ kopf?: string;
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
/** Die Outfits der Figur: die Artikel der Vereinskollektion (tour/kollektion.ts), auf das übersetzt, was die Figur zum Bauen braucht */
export const OUTFITS: Record<string, Outfit> = Object.fromEntries(Object.entries(KOLLEKTION).map(([id, a]) => [id, {
  name: a.name, hemd: a.hemd, hose: a.hose, akzent: a.akzent, aermelLang: a.schnitt !== 'shirt', hoseLang: 'hoseLang' in a && a.hoseLang, kapuze: a.schnitt === 'hoodie', stehkragen: a.schnitt === 'jacke', rock: !('hoseLang' in a && a.hoseLang),
}]));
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
  const id = OUTFITS[a.outfit] ? a.outfit : 'vereinsshirt', o = OUTFITS[id], s = SCHLAEGER[a.schlaeger] ?? SCHLAEGER.schwarz;
  const lang = !!o.hoseLang || a.unterteil === 'lang';
  const i = (n: number, l: number) => Math.max(0, Math.min(l - 1, Math.round(Number(n) || 0)));
  const frau = a.geschlecht === 'frau';
  return {
    frau, rock: !!o.rock && (a.unterteil ?? (frau ? 'rock' : 'hose')) === 'rock', outfit: id, kopf: a.kopf,
    hemd: o.hemd, hose: a.unterteil === 'lang' ? SWEATPANTS.farbe : o.hose, akzent: o.akzent, haut: HAUT[i(a.haut, HAUT.length)], haar: HAAR[i(a.haar, HAAR.length)], schlaeger: s.farbe, griff: s.griff,
    frisur: a.frisur, statur: a.statur, groesse: a.groesse, aermelLang: o.aermelLang, hoseLang: lang, kapuze: o.kapuze, stehkragen: o.stehkragen,
  };
}

// ---------- Modellfigur ----------
/** Maße der Bahntabellen (`figurEinfach.ts`): Schulterhöhe über der Hüfte, Armlänge bis zum Griff, Griff bis Schlägermitte */
const SCHULTER_T = 0.475, ARM_T = 0.56, KOPF_ORT = 0.5, GRIFF_ORT = 0.045;
/** Griff: Winkel der Schlägerachse aus der Querrichtung der Hand zu den Fingern hin; Beugung der Daumenglieder */
const GRIFF_WINKEL = 0.5, DAUMEN = [-0.45, 0, 0.3];
const BEIN = ['UpLeg', 'Leg', 'Foot'], ARM = ['Arm', 'ForeArm', 'Hand'], FINGER = ['Index', 'Middle', 'Ring', 'Pinky'];
const GAENGE: ClipName[] = ['idle', 'walk', 'run', 'zurueck', 'links', 'rechts', 'jubel'];
const OBEN = new THREE.Vector3(0, 1, 0), VORN = new THREE.Vector3(0, 0, 1);
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();
const ort = (o: THREE.Object3D, aus: THREE.Vector3) => aus.setFromMatrixPosition(o.matrixWorld);
const lage = (o: THREE.Object3D, aus: THREE.Quaternion) => { o.matrixWorld.decompose(_p, aus, _s); return aus; };
/** Matrix eines Knochens aus seinem Elternteil neu rechnen (ohne die Kinder) */
const frisch = (o: THREE.Object3D) => { o.updateMatrix(); o.matrixWorld.multiplyMatrices(o.parent!.matrixWorld, o.matrix); };
/** Drehung `d` zusätzlich auf den Knochen legen */
const drehen = (o: THREE.Object3D, d: THREE.Quaternion) => { lage(o.parent!, _q); o.quaternion.premultiply(_q2.copy(_q).invert().multiply(d).multiply(_q)); frisch(o); };
/** Lage des Knochens setzen */
const stellen = (o: THREE.Object3D, w: THREE.Quaternion) => { lage(o.parent!, _q); o.quaternion.copy(_q.invert().multiply(w)); frisch(o); };
const ausBasis = (x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3, aus: THREE.Quaternion) => aus.setFromRotationMatrix(_m.makeBasis(x, y, z));
const winkel = (a: number) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

/** Gelenkkette aus zwei Gliedern (Arm, Bein): `qA`/`qB` führen die Achsen (Beugeachse, Längsachse) in den Knochenraum zurück */
interface Glied { A: THREE.Bone; B: THREE.Bone; C: THREE.Bone; ab: number; bc: number; qA: THREE.Quaternion; qB: THREE.Quaternion; ruhe: THREE.Quaternion }
interface Hand {
  glied: Glied; schulter: THREE.Bone;
  /** im Raum der Hand: Schlägerachse (Griff → Kopf), Handfläche, Griffmitte, Mitte der Handfläche */ D: THREE.Vector3; P: THREE.Vector3; g: THREE.Vector3; mitte: THREE.Vector3;
  finger: { b: THREE.Bone; griff: THREE.Quaternion }[];
  /** Haltung aus der Bewegungsaufnahme (zum Mischen) */ alt: [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion];
}
interface Gang { a: THREE.AnimationAction; dauer: number; tempo: number; phase: number; g: number }
/** Schrittmaße je Bewegungsaufnahme im Maß des Skeletts: Weg des Standfußes je Sekunde und Lage des Schritts im Umlauf */
const SCHRITT = new WeakMap<THREE.AnimationClip, { vx: number; vz: number; phase: number }>();

/**
 * Gerechnet wird im Raum des Skeletts (Elternteil der Hüfte): Dort sind die Knochen starr, auch wenn der Lader die Figur für
 * Statur und Größe ungleich streckt. Ziele aus dem Raum der Figur (Meter, x zur linken Hand, z in Blickrichtung) werden
 * dorthin umgerechnet; der Schläger hängt an der Figur selbst und bleibt deshalb unverzerrt.
 */
class Modell {
  readonly traeger = new THREE.Group();
  readonly schlaeger: THREE.Group | null = null;
  private mixer: THREE.AnimationMixer;
  private gang: Partial<Record<ClipName, Gang>> = {};
  private k: Record<string, THREE.Bone>; private S: THREE.Object3D;
  private arme: [Hand, Hand]; private beine: [Glied, Glied];
  private kopfVor = new THREE.Vector3(); private einhand: boolean; private h: 1 | -1;
  /** Tabellenmaß → Meter, Höhe des Tabellenursprungs, Schulterhöhe, Reichweite des Arms bis zum Griff nach oben */
  private s: number; private ursprungY: number; private schulterY: number; private armHoch: number;
  // Raum der Figur ↔ Raum des Skeletts
  private zuS = new THREE.Matrix4(); private vonS = new THREE.Matrix4(); private qS = new THREE.Quaternion(); private qI = new THREE.Quaternion(); private mS = new THREE.Vector3(1, 1, 1);
  // Bewegungszustand
  private erst = true; private umlauf = 0; private ruheZeit = 0; private psi = 0;
  private wert: Wert = [...BEREIT]; private versatz: Wert = new Array<number>(11).fill(0); private zuletzt: Wert = new Array<number>(11).fill(0);
  private altArt: Schwung | null = null; private altBis = 0;
  private weg: Bahn | null = null; private wegArt: Schwung | null = null; private wegHoehe = 0; private wegNull = 0;
  private tp = new THREE.Vector3(); private ballAlt = new THREE.Vector3(); private ballV = new THREE.Vector3(); private ballDa = false;
  private stuetz = 1; private beid = 0; private blickY = 0; private blickX = 0; private freiOrt = new THREE.Vector3(); private wArm = 1; private wFrei = 1;
  // Arbeitsspeicher
  private v = Array.from({ length: 30 }, () => new THREE.Vector3());
  private q = Array.from({ length: 10 }, () => new THREE.Quaternion());
  /** Knochen, die `setzen` verstellt, mit ihrer Haltung aus der Bewegungsaufnahme */
  private eigen: { b: THREE.Bone; q: THREE.Quaternion }[] = []; private hueftOrt = new THREE.Vector3();
  private e = new THREE.Euler(); private fuss = [new THREE.Vector3(), new THREE.Vector3()]; private fussLage = [new THREE.Quaternion(), new THREE.Quaternion()];

  constructor(private g: GeladeneFigur, f: FigurFarben, private links: boolean) {
    const k = this.k = g.knochen, w = g.wurzel;
    for (const n of ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...['Left', 'Right'].flatMap((s) => [...ARM, ...BEIN, 'Shoulder', 'HandMiddle1', 'HandIndex1', 'HandPinky1'].map((t) => s + t))])
      if (!k[n]) throw new Error(`Knochen ${n} fehlt`);
    if (!k.Hips.parent) throw new Error('Skelett ohne Wurzel');
    this.S = k.Hips.parent; this.h = links ? 1 : -1; this.einhand = !!f.einhand;
    this.traeger.add(w);
    // Ruhehaltung vermessen
    this.raum(this.traeger);
    const [a, b, c, u, fv, hx, e, y, t] = this.v, qa = this.q[0];
    const glied = (A: THREE.Bone, B: THREE.Bone, C: THREE.Bone, arm: boolean): Glied => {
      ort(A, a); ort(B, b); ort(C, c);
      u.subVectors(b, a).normalize(); fv.subVectors(c, b).normalize();
      hx.crossVectors(u, fv);
      // fast gestreckt: Beugeachse aus der Bauart (Ellbogen beugt nach vorn, Knie nach hinten)
      if (!arm || hx.length() < 0.14) { e.set(0, 0, arm ? 1 : -1).applyQuaternion(this.qI); e.addScaledVector(u, -e.dot(u)); hx.crossVectors(u, e); }
      hx.normalize();
      const achse = (K: THREE.Bone, laengs: THREE.Vector3) => {
        lage(K, qa).invert();
        y.copy(laengs).applyQuaternion(qa); t.copy(hx).applyQuaternion(qa); t.addScaledVector(y, -t.dot(y)).normalize();
        return ausBasis(t, y, e.crossVectors(t, y), new THREE.Quaternion()).invert();
      };
      return { A, B, C, ab: B.position.length(), bc: C.position.length(), qA: achse(A, u), qB: achse(B, fv), ruhe: C.quaternion.clone() };
    };
    const hand = (s: 'Left' | 'Right'): Hand => {
      const H = k[s + 'Hand'], gl = glied(k[s + 'Arm'], k[s + 'ForeArm'], H, true);
      // Achsen der Hand: Finger, Daumenseite, Handfläche (rechte Hand: Finger × Daumenseite zeigt zum Handrücken)
      const F = k[s + 'HandMiddle1'].position.clone(), einheit = F.length() / 0.105; F.normalize();
      const R = k[s + 'HandIndex1'].position.clone().sub(k[s + 'HandPinky1'].position); R.addScaledVector(F, -R.dot(F)).normalize();
      const P = new THREE.Vector3().crossVectors(F, R).multiplyScalar(s === 'Right' ? -1 : 1);
      // Griff: Der Schläger liegt schräg in der Hand und tritt an der Daumenseite aus
      const D = R.clone().multiplyScalar(Math.cos(GRIFF_WINKEL)).addScaledVector(F, Math.sin(GRIFF_WINKEL)).normalize();
      const gm = F.clone().multiplyScalar(0.098 * einheit).addScaledVector(P, 0.03 * einheit).addScaledVector(R, -0.004 * einheit);
      const mitte = F.clone().multiplyScalar(0.07 * einheit).addScaledVector(P, 0.018 * einheit);
      // Finger schließen sich um den Griff: jedes Glied beugt um die Querachse der Hand
      const finger: Hand['finger'] = [], dreh = new THREE.Quaternion(), um = new THREE.Quaternion(), elter = new THREE.Quaternion(), welt = new THREE.Quaternion();
      const achse = R.clone().multiplyScalar(s === 'Right' ? 1 : -1);
      const kette = (name: string, w2: number[]) => {
        elter.identity(); let sum = 0;
        for (let i = 1; i <= 3; i++) {
          const B = k[s + 'Hand' + name + i]; if (!B) return;
          // Lage des Glieds im Raum der Hand in Ruhe; davor die Beugung
          welt.copy(B.quaternion); for (let p = B.parent; p && p !== H; p = p.parent) welt.premultiply(p.quaternion);
          sum += w2[i - 1]; um.setFromAxisAngle(achse, sum);
          dreh.copy(um).multiply(welt);
          finger.push({ b: B, griff: elter.clone().invert().multiply(dreh) });
          elter.copy(dreh);
        }
      };
      FINGER.forEach((n, i) => kette(n, [0.78 + i * 0.05, 1.08, 0.7]));
      // Daumen: liegt von der anderen Seite am Griff an
      kette('Thumb', DAUMEN);
      return { glied: gl, schulter: k[s + 'Shoulder'], D, P, g: gm, mitte, finger, alt: [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()] };
    };
    this.arme = [hand('Left'), hand('Right')];
    this.beine = [glied(k.LeftUpLeg, k.LeftLeg, k.LeftFoot, false), glied(k.RightUpLeg, k.RightLeg, k.RightFoot, false)];
    lage(k.Head, qa).invert(); this.kopfVor.copy(VORN).applyQuaternion(this.qI).applyQuaternion(qa);
    const arm = this.arme[links ? 0 : 1], lang = arm.glied.ab + arm.glied.bc + arm.g.length();
    this.armHoch = lang * this.mS.y; this.s = lang * (this.mS.x + this.mS.y + this.mS.z) / 3 / ARM_T;
    this.schulterY = ort(arm.glied.A, a).applyMatrix4(this.vonS).y; this.ursprungY = this.schulterY - SCHULTER_T * this.s;
    for (const b of [k.Hips, k.Spine, k.Spine1, k.Spine2, k.Neck, k.Head, ...this.beine.flatMap((x) => [x.A, x.B, x.C]), ...this.arme.flatMap((x) => [x.glied.A, x.glied.B, x.glied.C, ...x.finger.map((fi) => fi.b)])])
      this.eigen.push({ b, q: b.quaternion.clone() });
    this.hueftOrt.copy(k.Hips.position);
    if (!f.ohneSchlaeger) this.schlaeger = schlaegerBauen(f.schlaeger, f.griff ?? 0xffffff);
    // Bewegungsaufnahmen: alle laufen ständig mit, gemischt wird über die Gewichte; die Zeit setzt `setzen` selbst
    this.mixer = new THREE.AnimationMixer(w);
    for (const n of GAENGE) {
      const clip = g.clips[n]; if (!clip) continue;
      const a2 = this.mixer.clipAction(clip); a2.play(); a2.setEffectiveWeight(0);
      this.gang[n] = { a: a2, dauer: clip.duration || 1, tempo: 1, phase: 0, g: 0 };
    }
    if (!this.gang.idle) throw new Error('Bewegung „idle“ fehlt');
    for (const n of GAENGE) { const gg = this.gang[n]; if (gg && n !== 'idle' && n !== 'jubel') this.schrittMessen(gg); }
  }

  /**
   * Raum des Skeletts einrichten: Matrizen `zuS`/`vonS` zwischen Figur (`W`) und Skelett merken und die Knochen so
   * durchrechnen, als stünde das Skelett im Ursprung. Vor dem Zeichnen rechnet three.js alle Matrizen ohnehin neu.
   */
  private raum(W: THREE.Object3D) {
    W.updateMatrixWorld(true);
    this.vonS.copy(W.matrixWorld).invert().multiply(this.S.matrixWorld);
    this.vonS.decompose(_p, this.qS, this.mS); this.qI.copy(this.qS).invert(); this.zuS.copy(this.vonS).invert();
    this.S.matrixWorld.identity();
    for (const c of this.S.children) c.updateMatrixWorld(true);
  }
  /** Punkt, Richtung (Länge 1) und Strecke aus dem Raum der Figur in den des Skeletts */
  private punkt(p: THREE.Vector3) { return p.applyMatrix4(this.zuS); }
  private strecke(p: THREE.Vector3) { return p.applyQuaternion(this.qI).divide(this.mS); }
  private richt(p: THREE.Vector3) { return this.strecke(p).normalize(); }
  /** Richtung aus dem Raum des Skeletts in den der Figur */
  private zurueck(p: THREE.Vector3) { return p.multiply(this.mS).applyQuaternion(this.qS).normalize(); }

  /** Tempo am Boden und Schrittlage einer Bewegungsaufnahme: Der Fuß, der gerade steht, wandert unter dem Körper nach hinten */
  private schrittMessen(gg: Gang) {
    const clip = gg.a.getClip();
    let m = SCHRITT.get(clip);
    if (!m) {
      const N = 32, L = this.k.LeftFoot, R = this.k.RightFoot, orte: THREE.Vector3[][] = [[], []];
      gg.a.setEffectiveWeight(1);
      for (let i = 0; i < N; i++) {
        gg.a.time = (i / N) * gg.dauer; this.mixer.update(0);
        for (const c of this.S.children) c.updateMatrixWorld(true);
        orte[0].push(ort(L, new THREE.Vector3()).applyQuaternion(this.qS)); orte[1].push(ort(R, new THREE.Vector3()).applyQuaternion(this.qS));
      }
      gg.a.setEffectiveWeight(0);
      const tief = [0, 1].map((s) => Math.min(...orte[s].map((p) => p.y)));
      let vx = 0, vz = 0, n = 0, re = 0, im = 0;
      for (let i = 0; i < N; i++) {
        const s = orte[0][i].y - tief[0] < orte[1][i].y - tief[1] ? 0 : 1, p0 = orte[s][(i + N - 1) % N], p1 = orte[s][(i + 1) % N];
        if (orte[s][i].y - tief[s] < 0.025) { vx += (p1.x - p0.x) / (2 * gg.dauer / N); vz += (p1.z - p0.z) / (2 * gg.dauer / N); n++; }
        const d = orte[0][i].y - orte[1][i].y, w = (2 * Math.PI * i) / N; re += d * Math.cos(w); im += d * Math.sin(w);
      }
      m = { vx: vx / Math.max(1, n), vz: vz / Math.max(1, n), phase: Math.atan2(im, re) / (2 * Math.PI) };
      SCHRITT.set(clip, m);
    }
    gg.tempo = Math.max(0.4, Math.hypot(m.vx * this.mS.x, m.vz * this.mS.z)); gg.phase = m.phase;
  }

  /** Zwei Glieder so stellen, dass das Ende `ziel` erreicht; das Gelenk weicht in Richtung `pol` aus */
  private kette(g: Glied, ziel: THREE.Vector3, pol: THREE.Vector3) {
    const [a, d, e, u, f, hx, z] = this.v, Q = this.q[0], ab = g.ab, bc = g.bc;
    frisch(g.A); ort(g.A, a);
    d.subVectors(ziel, a);
    const l = klemme(d.length(), Math.abs(ab - bc) + 0.02, (ab + bc) * 0.998);
    if (d.lengthSq() < 1e-10) d.set(0, -1, 0); d.normalize();
    const ca = klemme((ab * ab + l * l - bc * bc) / (2 * ab * l), -1, 1), sa = Math.sqrt(1 - ca * ca);
    e.copy(pol).addScaledVector(d, -pol.dot(d)); if (e.lengthSq() < 1e-8) e.set(d.y, -d.x, 0); e.normalize();
    u.copy(d).multiplyScalar(ca).addScaledVector(e, sa);
    f.copy(d).multiplyScalar(l).addScaledVector(u, -ab).normalize();
    hx.crossVectors(u, f); if (hx.lengthSq() < 1e-8) hx.crossVectors(e, d); hx.normalize();
    stellen(g.A, ausBasis(hx, u, z.crossVectors(hx, u), Q).multiply(g.qA));
    stellen(g.B, ausBasis(hx, f, z.crossVectors(hx, f), Q).multiply(g.qB));
  }

  /** Anteil, um den ein geglätteter Wert in `dt` Sekunden seinem Ziel folgt; beim ersten Bild sofort */
  private zu(dt: number, rate: number) { return this.erst ? 1 : 1 - Math.exp(-dt * rate); }
  /** Knochen um Hoch-, Quer- und Längsachse der Figur drehen */
  private beugen(K: THREE.Bone, y: number, x: number, r: number) {
    const q = this.q; q[2].setFromEuler(this.e.set(x, y, r, 'YXZ'));
    drehen(K, q[3].copy(this.qI).multiply(q[2]).multiply(this.qS));
  }

  /** `W`: Wurzel der Figur (steht am Ort des Spielers, schaut nach `blick`) */
  setzen(z: FigurZustand, dt: number, ball: { x: number; y: number; z: number } | undefined, W: THREE.Group, blick: 1 | -1) {
    const k = this.k, h = this.h, s = this.s, erst = this.erst, w = this.wert, v = this.v, q = this.q;
    const vor = z.vz * blick, seit = z.vx * blick, tempo = Math.hypot(vor, seit), lauf = Math.min(1, tempo / 5.5);
    const leer = !this.schlaeger, art = leer ? null : z.schwung, t = -z.bis;
    const oben = art === 'aufschlag' || art === 'schmetter', rh = art === 'RH' || art === 'volleyRH', volley = art === 'volleyVH' || art === 'volleyRH';
    const nah = art ? glatt(-0.5, -0.12, t) * (1 - glatt(0.08, 0.45, t)) : 0;
    const jubel = z.jubel > 0 ? glatt(0, 0.2, z.jubel) * (1 - glatt(0.95, 1.2, z.jubel)) : 0;

    // ---------- Laufen: Aufnahmen nach Richtung und Tempo mischen ----------
    // Zur Seite geht es nur langsam in Seitschritten (die Aufnahme schafft rund 0,4 m/s); darüber dreht der Körper in die
    // Laufrichtung und läuft vorwärts, statt zu rutschen – der Rumpf dreht zum Teil zurück, der Kopf bleibt am Ball
    const psiZiel = tempo > 0.3 ? glatt(0.7, 2.0, tempo) * (1 - nah) * klemme(Math.atan2(seit, Math.max(0.3, vor + 0.6 * Math.abs(seit))), -1.25, 1.25) : 0;
    this.psi += (psiZiel - this.psi) * this.zu(dt, 7);
    const cp = Math.cos(this.psi), sp = Math.sin(this.psi), kv = vor * cp + seit * sp, ks = -vor * sp + seit * cp;
    const G = this.gang, geh = z.ruhig ? 0 : glatt(0.12, 0.8, tempo) * (1 - jubel), t2 = Math.max(1e-6, tempo * tempo);
    const rennen = G.walk && G.run ? glatt(G.walk.tempo * 1.25, G.run.tempo * 0.8, tempo) : G.run ? 1 : 0;
    const vw = (kv > 0 ? kv * kv : 0) / t2;
    let summe = 0, takt = 0;
    for (const n of GAENGE) {
      const gg = G[n]; if (!gg) continue;
      let ziel = 0;
      if (n === 'idle') ziel = 1 - geh - jubel;
      else if (n === 'jubel') ziel = jubel;
      else if (n === 'walk') ziel = geh * vw * (1 - rennen);
      else if (n === 'run') ziel = geh * vw * rennen;
      else if (n === 'zurueck') ziel = geh * (kv < 0 ? kv * kv : 0) / t2;
      else if (n === 'links') ziel = geh * (ks > 0 ? ks * ks : 0) / t2;
      else ziel = geh * (ks < 0 ? ks * ks : 0) / t2;
      gg.g += (ziel - gg.g) * this.zu(dt, 10);
      if (n !== 'idle' && n !== 'jubel') { summe += gg.g; takt += gg.g * klemme(tempo / gg.tempo, 0.55, n === 'links' || n === 'rechts' ? 2.4 : 1.7) / gg.dauer; }
    }
    // fehlt eine Richtung im Modell, steht die Figur für diesen Anteil
    let rest = 1; for (const n of GAENGE) if (n !== 'idle' && G[n]) rest -= G[n].g;
    G.idle!.g = Math.max(0, rest);
    if (summe > 1e-4) this.umlauf = (this.umlauf + dt * takt / summe) % 1;
    this.ruheZeit += dt;
    for (const n of GAENGE) {
      const gg = G[n]; if (!gg) continue;
      gg.a.setEffectiveWeight(gg.g);
      if (n === 'idle') gg.a.time = this.ruheZeit % gg.dauer;
      else if (n === 'jubel') gg.a.time = Math.max(0, z.jubel) % gg.dauer;
      else gg.a.time = ((this.umlauf + gg.phase + 2) % 1) * gg.dauer;
    }
    // Der Mischer schreibt nur Werte, die sich geändert haben – deshalb erst die Haltung der Aufnahme vom letzten Mal
    // zurücklegen, sonst blieben die eigenen Eingriffe stehen und häuften sich auf
    const eigen = this.eigen;
    for (let i = 0; i < eigen.length; i++) eigen[i].b.quaternion.copy(eigen[i].q);
    k.Hips.position.copy(this.hueftOrt);
    this.mixer.update(0);
    for (let i = 0; i < eigen.length; i++) eigen[i].q.copy(eigen[i].b.quaternion);
    this.hueftOrt.copy(k.Hips.position);
    const steh = G.idle!.g;

    // ---------- Schlag: Treffpunkt im Raum der Figur ----------
    const tp = this.tp, bl = v[20];
    if (ball) bl.set((ball.x - z.x) * blick, ball.y, (ball.z - z.z) * blick);
    const neu = art !== this.altArt || (!!art && z.bis > this.altBis + 0.08);
    if (art && (neu || erst)) {
      // erwarteter Treffpunkt nach der Schlagart; der Spieler stellt sich so zum Ball
      if (oben) tp.set(0.15 * h, z.hoehe, 0.35); else if (volley) tp.set((rh ? -0.75 : 0.78) * h, z.hoehe, rh ? 0.4 : 0.38); else tp.set((rh ? -0.72 : 0.72) * h, z.hoehe, 0.22);
    }
    if (ball) {
      if (this.ballDa && dt > 0) this.ballV.subVectors(bl, this.ballAlt).divideScalar(dt);
      else if (!this.ballDa) this.ballV.set(0, 0, 0);
      // kurz vor dem Treffen: Der Ball selbst sagt, wo er getroffen wird (der Spieler erreicht seinen Platz nicht immer ganz)
      if (art && z.bis > 0 && this.ballDa && !neu) {
        const g2 = glatt(0.28, 0.1, z.bis) * this.zu(dt, 30), ex = klemme(bl.x + this.ballV.x * z.bis, -2, 2), ez = klemme(bl.z + this.ballV.z * z.bis, -0.5, 1.4);
        if (Math.hypot(ex - tp.x, ez - tp.z) < 2.2) { tp.x += (ex - tp.x) * g2; tp.z += (ez - tp.z) * g2; }
      }
      this.ballAlt.copy(bl);
    }
    this.ballDa = !!ball;
    if (art) tp.y = z.hoehe;

    // Körper: in die Knie bei tiefen Bällen, Ausfallschritt zu weiten Bällen, Absprung zu hohen
    const hoeheT = art ? klemme((z.hoehe - this.ursprungY) / s, -0.62, 1.95) : 0;
    const tiefer = Math.max(0, 0.1 - hoeheT) * nah * (oben ? 0 : 1);
    const weit = art && !oben ? nah : 0, ausX = weit * Math.sign(tp.x) * klemme(Math.abs(tp.x) - 0.92, 0, 0.42), ausZ = weit * klemme(tp.z - 0.5, -0.25, 0.32);
    const ft = art === 'schmetter' ? t / 0.55 : t;
    const beuge = oben ? 0.11 * glatt(-0.62, -0.32, ft) * (1 - glatt(-0.2, -0.04, ft)) : 0;
    const sprung = oben ? klemme(tp.y - (this.schulterY + (this.armHoch + KOPF_ORT - GRIFF_ORT) * 0.985), 0, 0.5) * glatt(-0.2, -0.02, t) * (1 - glatt(0.03, 0.32, t)) : 0;
    // in Grundstellung leicht in den Knien und in Bewegung (Tänzeln)
    const hocke = z.ruhig ? 0 : (0.035 + 0.012 * Math.sin(this.ruheZeit * 9)) * steh * (1 - nah) + 0.015 + 0.26 * tiefer + 0.05 * nah * (oben ? 0 : 1) + 0.12 * Math.hypot(ausX, ausZ) + beuge;
    this.traeger.rotation.y = this.psi; this.traeger.position.y = sprung;
    this.raum(W);
    const U = v[21].set(ausX, this.ursprungY - hocke + sprung, ausZ);
    for (let i = 0; i < 2; i++) { ort(this.beine[i].C, this.fuss[i]); lage(this.beine[i].C, this.fussLage[i]); }

    // ---------- Bahn der Schlaghand ----------
    if (art) {
      if (art !== this.wegArt || Math.abs(hoeheT - this.wegHoehe) > 1e-4 || !this.weg) {
        // Ausholen und Ausschwung bleiben auch bei hohen Bällen neben dem Körper; den Treffpunkt setzt `treffpunkt` genau
        this.weg = bahn(art, Math.min(hoeheT, 0.55), 1); this.wegArt = art; this.wegHoehe = hoeheT; this.wegNull = this.weg.findIndex((p) => p[0] === 0);
      }
      this.treffpunkt(this.weg, art, U, hoeheT);
      kurve(this.weg, t, w);
    } else for (let j = 0; j < 11; j++) w[j] = BEREIT[j];
    // Wechsel des Schlags mitten in der Bewegung: Sprung auffangen und ausklingen lassen – am Treffpunkt ist er abgeklungen
    if (!erst && neu) for (let j = 0; j < 11; j++) this.versatz[j] = this.zuletzt[j] - w[j];
    this.altArt = art; this.altBis = z.bis;
    const ab = Math.exp(-dt * 7), eng = art && z.bis > 0 ? Math.min(1, z.bis / 0.12) : 1;
    for (let j = 0; j < 11; j++) { this.versatz[j] *= ab; w[j] += this.versatz[j] * eng; this.zuletzt[j] = w[j]; }

    // Rumpfrahmen der Tabelle im Raum der Figur: Drehung zur Schlagseite, Neigung nach vorn
    const qT = q[8].setFromEuler(this.e.set(w[1], w[0] * h, 0, 'YXZ'));
    const H = v[22].set(w[2] * h, w[3], w[4]), D = v[23].set(w[5] * h, w[6], w[7]), N = v[24].set(w[8] * h, w[9], w[10]);
    // Vorschau: Schläger locker vor dem Körper
    if (z.ruhig && !art) { H.set(0.14 * h, -0.01, 0.2); D.set(-0.42 * h, 0.75, 0.5); N.set(0.9 * h, 0, 0.44); }
    if (!art && !z.ruhig) H.y += 0.015 * Math.sin(this.umlauf * 4 * Math.PI) * lauf;
    H.multiplyScalar(s).applyQuaternion(qT).add(U); D.applyQuaternion(qT).normalize(); N.applyQuaternion(qT);

    // ---------- Becken und Rumpf ----------
    // in der Hocke geht das Becken nach hinten und der Oberkörper nach vorn (sonst säße die Figur wie auf einem Stuhl)
    const dreh = w[0] * h, vorlage = w[1] + (z.ruhig ? 0 : 0.1 * steh * (1 - nah)) + 1.1 * hocke - 0.1 * jubel;
    const seitlage = oben ? -h * 0.2 * glatt(-0.3, -0.05, t) * (1 - glatt(0.02, 0.3, t)) : 0;
    k.Hips.position.add(this.strecke(v[25].set(ausX, -hocke, ausZ - 0.45 * hocke)));
    this.beugen(k.Hips, dreh * 0.3, vorlage * 0.15, 0);
    const ry = (dreh * 0.7 - this.psi * 0.55) / 3, rx = vorlage * 0.85 / 3, rz = seitlage / 3;
    this.beugen(k.Spine, ry, rx, rz); this.beugen(k.Spine1, ry, rx, rz); this.beugen(k.Spine2, ry, rx, rz);

    // ---------- Beine: Füße bleiben, wo die Aufnahme sie hinstellt; in Grundstellung etwas breiter ----------
    const breit = z.ruhig ? 0 : 0.07 * steh + 0.05 * tiefer + 0.04 * nah, pol = v[26];
    for (let i = 0; i < 2; i++) {
      const gl = this.beine[i], ziel = this.strecke(v[27].set((i === 0 ? 1 : -1) * breit, 0, 0)).add(this.fuss[i]);
      this.richt(pol.set((i === 0 ? 1 : -1) * (0.12 + 0.5 * breit) + Math.sin(this.psi + dreh * 0.3), 0, Math.cos(this.psi + dreh * 0.3)));
      this.kette(gl, ziel, pol);
      stellen(gl.C, this.fussLage[i]);
    }

    // ---------- Schlagarm ----------
    const a = this.links ? 0 : 1, arm = this.arme[a], frei = this.arme[1 - a];
    for (let i = 0; i < 2; i++) { const A = this.arme[i]; frisch(A.schulter); frisch(A.glied.A); frisch(A.glied.B); frisch(A.glied.C); A.alt[0].copy(A.glied.A.quaternion); A.alt[1].copy(A.glied.B.quaternion); A.alt[2].copy(A.glied.C.quaternion); }
    const wArm = leer ? 0 : (art ? 1 : 1 - 0.8 * glatt(0.3, 0.7, lauf)) * (1 - jubel);
    this.wArm += (wArm - this.wArm) * this.zu(dt, 12);
    // Fläche: Vorhand und Aufschlag treffen mit der Seite der Handfläche, die Rückhand mit dem Handrücken
    N.multiplyScalar(rh ? -1 : 1);
    if (this.wArm > 0.001) {
      const flaeche = art ? glatt(-0.3, -0.1, t) * (1 - glatt(0.12, 0.4, t)) : 0;
      this.richt(pol.set(h * 0.55, -1, oben ? -0.25 : -0.6).applyQuaternion(qT));
      this.greifen(arm, this.punkt(v[12].copy(H).addScaledVector(D, GRIFF_ORT)), this.richt(v[10].copy(D)), this.richt(v[11].copy(N)), flaeche, 1, pol, this.wArm, 1);
    }
    for (let i = 0; i < arm.finger.length; i++) arm.finger[i].b.quaternion.copy(arm.finger[i].griff);
    // Schläger folgt der Hand, wie sie wirklich steht: Griffmitte, Achse, Fläche – im Raum der Figur, in Metern
    const Dr = v[10], Pr = v[11], Gr = v[12];
    if (this.schlaeger) {
      const Hd = arm.glied.C, r = this.schlaeger; lage(Hd, q[5]);
      Gr.copy(arm.g).applyMatrix4(Hd.matrixWorld).applyMatrix4(this.vonS);
      this.zurueck(Dr.copy(arm.D).applyQuaternion(q[5])); this.zurueck(Pr.copy(arm.P).applyQuaternion(q[5]));
      Pr.addScaledVector(Dr, -Pr.dot(Dr)).normalize();
      const Y = v[13].copy(Dr).negate();
      r.quaternion.copy(ausBasis(v[14].crossVectors(Y, Pr), Y, Pr, q[5])); r.position.copy(Gr).addScaledVector(Dr, -GRIFF_ORT);
    }

    // ---------- freier Arm ----------
    let stuetz = 1 - glatt(0.4, 0.75, lauf), beid = 0, wFrei = leer ? 0 : stuetz;
    const F = v[13].set(-0.2, 0.2, 0.25);
    if (art) {
      wFrei = 1;
      if (oben) {
        // Ballwurf: Arm führt den Ball nach oben, zeigt ihm nach und fällt mit dem Schlag vor den Körper
        const hoch = glatt(-0.97, -0.6, ft), fall = glatt(-0.24, 0.02, ft);
        stuetz = 1 - glatt(-1, -0.9, ft) + glatt(0.5, 0.72, t);
        F.set(-0.12, 0.14, 0.34).lerp(v[14].set(-0.2, 1.0, 0.26), hoch).lerp(v[14].set(0.02, 0.16, 0.2), fall);
      } else if (art === 'RH' && this.einhand) {
        // einhändig: die freie Hand führt den Schlägerhals, löst sich kurz vor dem Treffen und streckt sich nach hinten
        const los = glatt(-0.3, -0.12, t) * (1 - glatt(0.45, 0.72, t));
        stuetz = 1 - los; F.set(-0.42, 0.12, -0.3);
      } else if (art === 'RH') { stuetz = 1; beid = glatt(-0.62, -0.42, t) * (1 - glatt(0.42, 0.7, t)); }
      else if (rh) { const los = glatt(-0.22, -0.08, t) * (1 - glatt(0.3, 0.5, t)); stuetz = 1 - los; F.set(-0.5, 0.22, -0.22); }
      else {
        // Vorhand: die freie Hand zeigt beim Ausholen zur Seite des Balls und zieht dann vor die Brust
        const los = glatt(-0.7, -0.5, t) * (1 - glatt(0.4, 0.7, t));
        stuetz = 1 - los; F.set(0.06, 0.4, 0.44).lerp(v[14].set(-0.3, 0.26, 0.16), glatt(-0.16, 0.1, t));
      }
    }
    // Ball in der Hand: vor dem Aufschlag und beim Anwurf, solange der Arm ihn erreicht
    const haelt = !!ball && !leer && (oben || !art) && bl.x * h < 0.05 && Math.abs(bl.x) < 0.6 && Math.abs(bl.z) < 0.75 && bl.y > 0.8 && bl.y < this.schulterY + 0.42 && (!art || ft < -0.5);
    if (haelt) { stuetz = 0; wFrei = 1; }
    wFrei *= 1 - jubel;
    this.stuetz += (stuetz - this.stuetz) * this.zu(dt, 12); this.beid += (beid - this.beid) * this.zu(dt, 14); this.wFrei += (wFrei - this.wFrei) * this.zu(dt, 10);
    if (this.wFrei > 0.001) {
      if (haelt) F.set(bl.x, bl.y - 0.045, bl.z); else { F.x *= h; F.multiplyScalar(s).applyQuaternion(qT).add(U); }
      // freies Ziel im Raum der Figur glätten (kein Sprung zwischen den Aufgaben der Hand)
      this.freiOrt.lerp(F, this.zu(dt, haelt ? 40 : 16));
      // Ort am Schläger: am Hals stützen oder über der Schlaghand mit zugreifen
      const G2 = v[15].copy(Gr).addScaledVector(Dr, 0.19 + (0.1 - 0.19) * this.beid).lerp(this.freiOrt, 1 - this.stuetz);
      this.richt(pol.set(-h * 0.6, -1, -0.5).applyQuaternion(qT));
      // am Schlägerhals liegen die Finger locker um den Rahmen, bei der beidhändigen Rückhand fest um den Griff
      const halt = Math.max(this.beid, 0.85 * this.stuetz);
      this.greifen(frei, this.punkt(G2), this.richt(v[16].copy(Dr)), this.richt(v[17].copy(N).negate()), this.beid, halt, pol, this.wFrei, halt);
    }
    const fg = Math.max(this.beid, 0.7 * this.stuetz * this.wFrei, 0.3);
    if (fg > 0.001) for (let i = 0; i < frei.finger.length; i++) frei.finger[i].b.quaternion.slerp(frei.finger[i].griff, fg);

    // ---------- Kopf schaut zum Ball ----------
    let zy = 0, zx = 0;
    frisch(k.Neck); frisch(k.Head);
    if (ball) {
      const zum = v[1].copy(bl).sub(ort(k.Head, v[0]).applyMatrix4(this.vonS));
      if (zum.length() > 0.6) {
        const jetzt = this.zurueck(v[2].copy(this.kopfVor).applyQuaternion(lage(k.Head, q[2])));
        zy = klemme(winkel(Math.atan2(zum.x, zum.z) - Math.atan2(jetzt.x, jetzt.z)), -1.2, 1.2);
        zx = klemme(Math.atan2(zum.y, Math.hypot(zum.x, zum.z)) - Math.asin(klemme(jetzt.y, -1, 1)), -0.5, 0.6);
      }
    }
    this.blickY += (zy - this.blickY) * this.zu(dt, 9); this.blickX += (zx - this.blickX) * this.zu(dt, 9);
    if (Math.abs(this.blickY) + Math.abs(this.blickX) > 1e-4) {
      const hoch = this.richt(v[3].copy(OBEN));
      drehen(k.Neck, q[2].setFromAxisAngle(hoch, this.blickY * 0.4)); frisch(k.Head);
      const vorn = v[4].copy(this.kopfVor).applyQuaternion(lage(k.Head, q[3])), rechts = v[5].crossVectors(hoch, vorn).normalize();
      drehen(k.Head, q[2].setFromAxisAngle(hoch, this.blickY * 0.6).multiply(q[3].setFromAxisAngle(rechts, -this.blickX)));
    }
    this.erst = false;
  }

  /** Treffpunkt in die Bahn schreiben: Die Schlägermitte liegt am Ball `tp`; der Schläger zeigt vom Drehpunkt am Körper zum Ball */
  private treffpunkt(b: Bahn, art: Schwung, U: THREE.Vector3, hoeheT: number) {
    const i = this.wegNull; if (i < 0) return;
    const w = b[i][1], h = this.h, [p, d, n] = this.v, qi = this.q[0];
    const rh = art === 'RH' || art === 'volleyRH', volley = art === 'volleyVH' || art === 'volleyRH';
    qi.setFromEuler(this.e.set(w[1], w[0] * h, 0, 'YXZ')).invert();
    p.copy(this.tp).sub(U).divideScalar(this.s).applyQuaternion(qi); p.x *= h;
    if (art === 'aufschlag' || art === 'schmetter') d.set(0.19, SCHULTER_T, 0);
    else if (volley) d.set(rh ? 0.02 : 0.2, hoeheT * 0.5 - 0.02, rh ? 0.15 : 0.08);
    else d.set(rh ? 0 : 0.16, hoeheT * 0.5 + 0.08, rh ? 0.12 : 0.04);
    d.subVectors(p, d).normalize();
    n.copy(VORN).applyQuaternion(qi); n.x *= h;
    const lang = KOPF_ORT / this.s;
    w[2] = p.x - lang * d.x; w[3] = p.y - lang * d.y; w[4] = p.z - lang * d.z; w[5] = d.x; w[6] = d.y; w[7] = d.z; w[8] = n.x; w[9] = n.y; w[10] = n.z;
    if (volley && b[i + 1]) {
      // Volley: kurzer Weg nach vorn unten durch den Ball
      const nach = b[i + 1][1]; for (let j = 0; j < 11; j++) nach[j] = w[j];
      nach[3] -= 0.07; nach[4] += 0.16; nach[0] += rh ? 0.25 : -0.25;
    }
  }

  /**
   * Arm so stellen, dass die Hand bei `ziel` greift und der Griff in Richtung `D` zeigt (Raum des Skeletts). Die Hand dreht
   * dabei so wenig wie möglich aus der Verlängerung des Unterarms; `flaeche` (0–1) dreht die Handfläche zusätzlich nach `N`.
   * `griff`: 1 = Griffmitte der Faust, 0 = offene Handfläche am Ziel; `fest`: wie streng die Hand der Achse `D` folgt;
   * `gewicht`: Anteil gegenüber der Haltung aus der Bewegungsaufnahme.
   */
  private greifen(A: Hand, ziel: THREE.Vector3, D: THREE.Vector3, N: THREE.Vector3, flaeche: number, griff: number, pol: THREE.Vector3, gewicht: number, fest: number) {
    const v = this.v, q = this.q, gl = A.glied, Qh = q[6], Qn = q[7];
    const versatz = v[7].copy(A.mitte).lerp(A.g, griff), hand = v[8], d0 = v[9];
    hand.copy(ziel);
    for (let lauf = 0; lauf < 3; lauf++) {
      this.kette(gl, hand, pol);
      if (lauf === 2) break;
      // neutrale Hand: gerade Verlängerung des Unterarms
      lage(gl.B, Qn).multiply(gl.ruhe);
      d0.copy(A.D).applyQuaternion(Qn);
      Qh.setFromUnitVectors(d0, D); if (fest < 1) Qh.slerp(q[1].identity(), 1 - fest); Qh.multiply(Qn);
      if (flaeche > 0.001) {
        // um die Griffachse drehen, bis die Handfläche nach N schaut
        const n0 = v[18].copy(A.P).applyQuaternion(Qh), ax = v[19].copy(A.D).applyQuaternion(Qh);
        const n1 = v[28].copy(N).addScaledVector(ax, -N.dot(ax));
        if (n1.lengthSq() > 1e-6) {
          n1.normalize(); n0.addScaledVector(ax, -n0.dot(ax)).normalize();
          const roll = Math.atan2(ax.dot(v[29].crossVectors(n0, n1)), n0.dot(n1));
          Qh.premultiply(q[1].setFromAxisAngle(ax, klemme(roll, -2.2, 2.2) * flaeche));
        }
      }
      // Handgelenk: Griffmitte minus Versatz in der Hand
      hand.copy(versatz).applyQuaternion(Qh).negate().add(ziel);
    }
    // Verdrehung um den Unterarm (Pro- und Supination) übernimmt zum größeren Teil der Unterarm selbst
    lage(gl.B, q[1]); const rel = q[2].copy(q[1]).invert().multiply(Qh).multiply(q[3].copy(gl.ruhe).invert());
    const y = v[18].copy(gl.C.position).normalize(), dreh = klemme(winkel(2 * Math.atan2(rel.x * y.x + rel.y * y.y + rel.z * y.z, rel.w)), -1.9, 1.9) * 0.7;
    gl.B.quaternion.multiply(q[3].setFromAxisAngle(y, dreh)); frisch(gl.B);
    stellen(gl.C, Qh);
    if (gewicht < 0.999) {
      gl.A.quaternion.copy(q[1].copy(A.alt[0]).slerp(gl.A.quaternion, gewicht)); frisch(gl.A);
      gl.B.quaternion.copy(q[1].copy(A.alt[1]).slerp(gl.B.quaternion, gewicht)); frisch(gl.B);
      gl.C.quaternion.copy(q[1].copy(A.alt[2]).slerp(gl.C.quaternion, gewicht)); frisch(gl.C);
    }
  }

  entsorgen() {
    this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.g.wurzel);
    if (this.schlaeger) { this.schlaeger.removeFromParent(); freigeben(this.schlaeger); }
    this.traeger.removeFromParent();
    this.g.entsorgen();
  }
}

let gemeldet = false;
export class Figur {
  readonly wurzel = new THREE.Group();
  /** erfüllt, sobald das Modell steht oder feststeht, dass die errechnete Figur bleibt */
  readonly bereit: Promise<void>;
  private ersatz: FigurEinfach | null; private modell: Modell | null = null; private fort = false;
  private ez: FigurZustand = { x: 0, z: 0, vx: 0, vz: 0, schwung: null, bis: 0, hoehe: 1, jubel: 0 }; private eb = { x: 0, y: 0, z: 0 };

  /** `blick`: +1 schaut nach +z, −1 nach −z; `links`: Linkshänder */
  constructor(f: FigurFarben, private blick: 1 | -1, links: boolean) {
    this.ersatz = new FigurEinfach(f, 1, links);
    this.wurzel.add(this.ersatz.wurzel);
    this.wurzel.rotation.y = blick === 1 ? 0 : Math.PI;
    this.bereit = figurLaden(f).then((g) => {
      if (this.fort) { g.entsorgen(); return; }
      const m = new Modell(g, f, links);
      this.wurzel.add(m.traeger); if (m.schlaeger) this.wurzel.add(m.schlaeger); this.modell = m;
      if (this.ersatz) { this.wurzel.remove(this.ersatz.wurzel); this.ersatz.entsorgen(); this.ersatz = null; }
    }).catch((e: unknown) => {
      // einmal melden; die errechnete Figur spielt weiter
      if (!gemeldet) { gemeldet = true; fehlerMelden('Spielfiguren')(e); } else console.warn('Spielfigur:', e);
    });
  }

  /** `ball`: Ort des Balls – der Kopf schaut hin, die Schlägermitte trifft ihn */
  setzen(z: FigurZustand, dt: number, ball?: { x: number; y: number; z: number }) {
    this.wurzel.position.set(z.x, 0, z.z);
    if (this.modell) { this.modell.setzen(z, dt, ball, this.wurzel, this.blick); return; }
    if (!this.ersatz) return;
    // die errechnete Figur steht im Raum dieser Wurzel
    const e = this.ez, b = this.blick;
    e.vx = z.vx * b; e.vz = z.vz * b; e.schwung = z.schwung; e.bis = z.bis; e.hoehe = z.hoehe; e.jubel = z.jubel; e.ruhig = z.ruhig;
    if (ball) { this.eb.x = (ball.x - z.x) * b; this.eb.y = ball.y; this.eb.z = (ball.z - z.z) * b; }
    this.ersatz.setzen(e, dt, ball ? this.eb : undefined);
  }

  /** Modell, Schläger und Ersatzfigur freigeben – auch während das Modell noch lädt */
  entsorgen() {
    this.fort = true;
    this.modell?.entsorgen(); this.modell = null;
    this.ersatz?.entsorgen(); this.ersatz = null;
  }
}
