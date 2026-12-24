import * as THREE from 'three';
import { BREITE, LAENGE, type BelagId, type Punkt2, type Punkt3 } from '../logik/platz';
import type { Zone } from '../logik/coach';
import { Figur, type FigurFarben, type FigurZustand } from './figur';
import { SCHAUPLATZ, weltBauen, type Welt } from './welt';

/**
 * Tennissimulator – 3D-Ansicht (three.js): Kamera hinter der eigenen Grundlinie wie in der Fernsehübertragung, Ball mit
 * Schweif und Schatten, Ballabdrücke, Zielmarke, Zielzonen des Coachs. Kennt keine Spielregeln; bekommt jeden Zustand gesetzt.
 */
export interface Bild {
  ball: Punkt3; ballSichtbar: boolean; figuren: [FigurZustand, FigurZustand];
  ziel: Punkt2 | null; stellung: Punkt2 | null; landung: Punkt2 | null; treffpunkt: Punkt2 | null;
}
const FARBEN: [FigurFarben, FigurFarben] = [
  { hemd: 0xf28c00, hose: 0x1d2430, haut: 0xe2b38f, haar: 0x3a2a1e, schlaeger: 0x1d2430 },
  { hemd: 0x2f6fb5, hose: 0xf3f3f0, haut: 0xd9a47c, haar: 0x1f1a17, schlaeger: 0xc8102e },
];

export class Szene {
  readonly renderer: THREE.WebGLRenderer;
  private szene = new THREE.Scene();
  private kamera = new THREE.PerspectiveCamera(30, 1, 0.5, 400);
  private welt!: Welt;
  private figuren: [Figur, Figur];
  private ball: THREE.Mesh; private ballSchatten: THREE.Mesh;
  private schweif: THREE.Mesh[] = []; private schweifOrte: THREE.Vector3[] = [];
  private ziel: THREE.Group; private stellung: THREE.Mesh; private landung: THREE.Mesh; private treff: THREE.Mesh;
  private zonen: THREE.Mesh; private zonenBild: HTMLCanvasElement; private zonenTextur: THREE.CanvasTexture;
  private abdruecke: { m: THREE.Mesh; alter: number }[] = [];
  private staub: { m: THREE.Mesh; v: THREE.Vector3; alter: number }[] = [];
  private strahl = new THREE.Raycaster(); private ebene = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private belag: BelagId = 'sand';
  private blickX = 0; private zeit = 0; private hoch = false;

  constructor(canvas: HTMLCanvasElement, belag: BelagId, verein: string, links: [boolean, boolean]) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.figuren = [new Figur(FARBEN[0], -1, links[0]), new Figur(FARBEN[1], 1, links[1])];
    this.szene.add(this.figuren[0].wurzel, this.figuren[1].wurzel);
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), new THREE.MeshStandardMaterial({ color: 0xd8ee32, emissive: 0x7c8a10, emissiveIntensity: 0.55, roughness: 0.7 }));
    this.ball.castShadow = true;
    this.ballSchatten = flach(new THREE.CircleGeometry(0.09, 16), 0x000000, 0.4);
    this.szene.add(this.ball, this.ballSchatten);
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.042 - i * 0.003, 8, 6), new THREE.MeshBasicMaterial({ color: 0xe9ff66, transparent: true, opacity: 0.32 - i * 0.032, depthWrite: false }));
      this.schweif.push(m); this.szene.add(m);
    }
    // Zielmarke: Ring mit Punkt
    this.ziel = new THREE.Group();
    this.ziel.add(flach(new THREE.RingGeometry(0.42, 0.52, 40), 0xffffff, 0.95), flach(new THREE.CircleGeometry(0.1, 20), 0xffffff, 0.95), flach(new THREE.RingGeometry(0.52, 0.6, 40), 0x000000, 0.25));
    this.stellung = flach(new THREE.RingGeometry(0.3, 0.38, 32), 0xffd54a, 0.9);
    this.landung = flach(new THREE.RingGeometry(0.16, 0.24, 28), 0xffffff, 0.75);
    this.treff = flach(new THREE.RingGeometry(0.34, 0.4, 32, 1, 0, Math.PI * 2), 0xffffff, 0.45);
    this.szene.add(this.ziel, this.stellung, this.landung, this.treff);
    // Zielzonen des Coachs als weiche Flächen auf der gegnerischen Hälfte
    this.zonenBild = document.createElement('canvas'); this.zonenBild.width = 256; this.zonenBild.height = 384;
    this.zonenTextur = new THREE.CanvasTexture(this.zonenBild); this.zonenTextur.colorSpace = THREE.SRGBColorSpace;
    this.zonen = new THREE.Mesh(new THREE.PlaneGeometry(BREITE * 2, LAENGE), new THREE.MeshBasicMaterial({ map: this.zonenTextur, transparent: true, depthWrite: false, opacity: 0.9 }));
    this.zonen.rotation.x = -Math.PI / 2; this.zonen.position.set(0, 0.012, -LAENGE / 2); this.zonen.visible = false; this.zonen.renderOrder = 2;
    this.szene.add(this.zonen);
    this.schauplatz(belag, verein);
  }

  schauplatz(belag: BelagId, verein: string) {
    this.welt?.entsorgen();
    this.belag = belag;
    this.welt = weltBauen(this.szene, belag, verein);
    for (const a of this.abdruecke) this.szene.remove(a.m);
    this.abdruecke = [];
  }
  haende(links: [boolean, boolean]) {
    this.szene.remove(this.figuren[0].wurzel, this.figuren[1].wurzel);
    this.figuren = [new Figur(FARBEN[0], -1, links[0]), new Figur(FARBEN[1], 1, links[1])];
    this.szene.add(this.figuren[0].wurzel, this.figuren[1].wurzel);
  }

  groesse(b: number, h: number) {
    this.renderer.setSize(b, h, false);
    const a = b / Math.max(1, h);
    this.hoch = a < 1;
    this.kamera.aspect = a;
    // Hochformat (Handy): höher und weiter weg, damit beide Hälften ins Bild passen
    if (a < 1) { this.kamera.fov = 50; this.kamera.position.set(0, 14 + (1 - a) * 9, 27 + (1 - a) * 6); }
    else { this.kamera.fov = a > 1.9 ? 30 : 34; this.kamera.position.set(0, 9.6, 28); }
    this.kamera.updateProjectionMatrix();
  }

  /** Zeiger (Maus, Finger) auf den Platz: Ort in Metern oder null */
  platzOrt(clientX: number, clientY: number): Punkt2 | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.strahl.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), this.kamera);
    const p = new THREE.Vector3();
    return this.strahl.ray.intersectPlane(this.ebene, p) ? { x: p.x, z: p.z } : null;
  }
  /** Bildschirmort eines Platzpunkts (für Beschriftungen) */
  bildOrt(p: Punkt3): { x: number; y: number } {
    const v = new THREE.Vector3(p.x, p.y, p.z).project(this.kamera), r = this.renderer.domElement.getBoundingClientRect();
    return { x: ((v.x + 1) / 2) * r.width, y: ((1 - v.y) / 2) * r.height };
  }

  zonenZeigen(zonen: Zone[] | null, spanne: [number, number] = [0, 1]) {
    this.zonen.visible = !!zonen;
    if (!zonen) return;
    const g = this.zonenBild.getContext('2d')!, B = 256, H = 384;
    g.clearRect(0, 0, B, H);
    const d = Math.max(0.08, spanne[1] - spanne[0]);
    // schlechteste zuerst, damit die guten Zonen oben liegen
    for (const z of [...zonen].sort((a, b) => a.wert - b.wert)) {
      const f = Math.max(0, Math.min(1, (z.wert - spanne[0]) / d));
      if (f < 0.3) continue;
      const x = ((z.ziel.x + BREITE) / (BREITE * 2)) * B, y = (1 - Math.abs(z.ziel.z) / LAENGE) * H;
      const farbe = f > 0.82 ? '60,200,90' : f > 0.6 ? '250,205,50' : '235,95,60';
      const v = g.createRadialGradient(x, y, 2, x, y, 40);
      v.addColorStop(0, `rgba(${farbe},${0.25 + f * 0.5})`); v.addColorStop(1, `rgba(${farbe},0)`);
      g.fillStyle = v; g.beginPath(); g.arc(x, y, 40, 0, 7); g.fill();
    }
    this.zonenTextur.needsUpdate = true;
  }

  aufsprung(p: Punkt2, gut: boolean) {
    const sand = this.belag === 'sand';
    const m = flach(new THREE.CircleGeometry(sand ? 0.075 : 0.06, 14), gut ? (sand ? 0x7a2c12 : 0xffffff) : 0xfff3a0, sand ? 0.55 : 0.35);
    m.scale.set(1, 1.5, 1); m.position.set(p.x, 0.008, p.z);
    this.szene.add(m); this.abdruecke.push({ m, alter: 0 });
    if (this.abdruecke.length > 60) { const a = this.abdruecke.shift()!; this.szene.remove(a.m); a.m.geometry.dispose(); (a.m.material as THREE.Material).dispose(); }
    const farbe = SCHAUPLATZ[this.belag].staub;
    if (farbe !== null) for (let i = 0; i < 7; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.035 + Math.random() * 0.03, 6, 5), new THREE.MeshBasicMaterial({ color: farbe, transparent: true, opacity: 0.55, depthWrite: false }));
      s.position.set(p.x, 0.03, p.z);
      this.szene.add(s); this.staub.push({ m: s, v: new THREE.Vector3((Math.random() - 0.5) * 1.3, 0.5 + Math.random() * 0.9, (Math.random() - 0.5) * 1.3), alter: 0 });
    }
  }

  zeichnen(b: Bild, dt: number) {
    this.zeit += dt;
    this.figuren[0].setzen(b.figuren[0], dt); this.figuren[1].setzen(b.figuren[1], dt);
    this.ball.visible = b.ballSichtbar; this.ballSchatten.visible = b.ballSichtbar;
    this.ball.position.set(b.ball.x, b.ball.y, b.ball.z);
    const hs = 1 + b.ball.y * 0.35;
    this.ballSchatten.position.set(b.ball.x + b.ball.y * 0.25, 0.006, b.ball.z - b.ball.y * 0.2);
    this.ballSchatten.scale.setScalar(hs); (this.ballSchatten.material as THREE.MeshBasicMaterial).opacity = Math.max(0.08, 0.42 - b.ball.y * 0.07);
    if (dt > 0) { this.schweifOrte.unshift(this.ball.position.clone()); this.schweifOrte.length = Math.min(this.schweifOrte.length, 10); }
    this.schweif.forEach((m, i) => { const p = this.schweifOrte[i + 1]; m.visible = b.ballSichtbar && !!p; if (p) m.position.copy(p); });
    const puls = 1 + Math.sin(this.zeit * 6) * 0.06;
    setzen(this.ziel, b.ziel, 0.02); this.ziel.scale.setScalar(puls);
    setzen(this.stellung, b.stellung, 0.018);
    setzen(this.landung, b.landung, 0.016); this.landung.scale.setScalar(1 + ((this.zeit * 1.6) % 1) * 0.5);
    setzen(this.treff, b.treffpunkt, 0.014);
    for (const a of this.abdruecke) { a.alter += dt; (a.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0.12, 0.55 - a.alter * 0.01); }
    this.staub = this.staub.filter((s) => {
      s.alter += dt; s.m.position.addScaledVector(s.v, dt); s.v.y -= 1.6 * dt; s.m.scale.setScalar(1 + s.alter * 3.5);
      (s.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.5 - s.alter * 1.1);
      if (s.alter < 0.5) return true;
      this.szene.remove(s.m); s.m.geometry.dispose(); (s.m.material as THREE.Material).dispose(); return false;
    });
    // Kamera folgt dem Ball leicht zur Seite
    this.blickX += ((b.ball.x * 0.16 + b.figuren[0].x * 0.1) - this.blickX) * Math.min(1, dt * 2.5);
    this.kamera.position.x = this.blickX * 1.4;
    this.kamera.lookAt(this.blickX, 0, this.hoch ? 2.5 : 2.2);
    this.renderer.render(this.szene, this.kamera);
  }

  entsorgen() {
    this.welt.entsorgen();
    this.szene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); const mat = m.material as THREE.Material | THREE.Material[] | undefined; (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose()); });
    this.zonenTextur.dispose();
    this.renderer.dispose();
  }
}
function flach(g: THREE.BufferGeometry, farbe: number, deck: number): THREE.Mesh {
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: farbe, transparent: true, opacity: deck, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 3;
  return m;
}
function setzen(o: THREE.Object3D, p: Punkt2 | null, y: number) { o.visible = !!p; if (p) o.position.set(p.x, y, p.z); }
