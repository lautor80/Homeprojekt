import * as THREE from 'three';
import { AUFSCHLAG, BREITE, DOPPEL, LAENGE, NETZ_MITTE, NETZ_PFOSTEN, PFOSTEN, zufall, type BelagId } from '../logik/platz';

/**
 * Tennissimulator – Platz und Umgebung. Alle Oberflächen werden beim Start gezeichnet (Canvas), nichts wird geladen.
 * Drei Schauplätze: Sandplatz am Tag, Tennishalle, Hartplatz am Abend unter Flutlicht.
 */
export interface Schauplatz { feld: string; rand: string; linie: string; himmel: [string, string]; licht: number; sonne: number; umgebung: number; nebel: number; plane: string; halle: boolean; nacht: boolean; staub: number | null }
export const SCHAUPLATZ: Record<BelagId, Schauplatz> = {
  sand: { feld: '#c4592f', rand: '#b54f2a', linie: '#f6f1e7', himmel: ['#3f8fd6', '#cfe6f5'], licht: 0xfff1d6, sonne: 2.6, umgebung: 1.15, nebel: 0xcfe6f5, plane: '#1f5a3a', halle: false, nacht: false, staub: 0xd9794d },
  halle: { feld: '#2f6f9f', rand: '#3c8a5d', linie: '#ffffff', himmel: ['#d9dde0', '#eef0f1'], licht: 0xffffff, sonne: 1.5, umgebung: 1.7, nebel: 0xe6e9eb, plane: '#24476b', halle: true, nacht: false, staub: null },
  hart: { feld: '#2b5f9e', rand: '#2e7d5b', linie: '#ffffff', himmel: ['#0b1730', '#27406b'], licht: 0xdfe9ff, sonne: 2.2, umgebung: 0.55, nebel: 0x16264a, plane: '#10233f', halle: false, nacht: true, staub: null },
};
const RAND_X = 9.2, RAND_Z = 18.3;

function leinwand(b: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = b; c.height = h;
  return [c, c.getContext('2d')!];
}
function textur(c: HTMLCanvasElement, aniso = 8): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t;
}

/** Boden samt Linien: 1 m = 56 Pixel */
function bodenTextur(s: Schauplatz, belag: BelagId): THREE.CanvasTexture {
  const M = 56, [c, g] = leinwand(Math.round(RAND_X * 2 * M), Math.round(RAND_Z * 2 * M)), r = zufall(11);
  const px = (x: number) => (x + RAND_X) * M, pz = (z: number) => (z + RAND_Z) * M;
  g.fillStyle = s.rand; g.fillRect(0, 0, c.width, c.height);
  if (belag !== 'sand') { g.fillStyle = s.feld; g.fillRect(px(-DOPPEL), pz(-LAENGE), DOPPEL * 2 * M, LAENGE * 2 * M); }
  // Körnung
  const n = belag === 'sand' ? 52000 : 16000;
  for (let i = 0; i < n; i++) {
    const hell = r() < 0.5;
    g.fillStyle = hell ? `rgba(255,235,210,${0.03 + r() * 0.05})` : `rgba(40,10,0,${0.03 + r() * 0.06})`;
    const d = 1 + r() * (belag === 'sand' ? 3.5 : 2);
    g.fillRect(r() * c.width, r() * c.height, d, d);
  }
  if (belag === 'sand') {
    // Schleppnetz-Spuren und hellere, abgespielte Zonen an den Grundlinien
    g.lineWidth = 9;
    for (let i = 0; i < 46; i++) {
      g.strokeStyle = `rgba(255,220,190,${0.025 + r() * 0.03})`;
      const x = r() * c.width; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 30 - r() * 60, c.height * 0.3, x + 30 - r() * 60, c.height * 0.6, x + 40 - r() * 80, c.height); g.stroke();
    }
    for (const z of [-LAENGE - 0.5, LAENGE + 0.5]) {
      const v = g.createRadialGradient(px(0), pz(z), 10, px(0), pz(z), 5.2 * M);
      v.addColorStop(0, 'rgba(235,170,120,0.34)'); v.addColorStop(1, 'rgba(235,170,120,0)');
      g.fillStyle = v; g.fillRect(0, pz(z) - 5.5 * M, c.width, 11 * M);
    }
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(90,30,10,${0.05 + r() * 0.1})`;
      const z = (r() < 0.5 ? -1 : 1) * (LAENGE - 1.5 + r() * 3.5);
      g.beginPath(); g.ellipse(px((r() - 0.5) * 9), pz(z), 4 + r() * 5, 7 + r() * 9, r() * 3, 0, 7); g.fill();
    }
  }
  // Linien
  g.strokeStyle = s.linie; g.lineCap = 'butt';
  const linie = (x1: number, z1: number, x2: number, z2: number, breit = 0.05) => { g.lineWidth = breit * M; g.beginPath(); g.moveTo(px(x1), pz(z1)); g.lineTo(px(x2), pz(z2)); g.stroke(); };
  for (const z of [-LAENGE, LAENGE]) linie(-DOPPEL - 0.025, z, DOPPEL + 0.025, z, 0.1);
  for (const x of [-DOPPEL, -BREITE, BREITE, DOPPEL]) linie(x, -LAENGE, x, LAENGE);
  for (const z of [-AUFSCHLAG, AUFSCHLAG]) linie(-BREITE, z, BREITE, z);
  linie(0, -AUFSCHLAG, 0, AUFSCHLAG);
  for (const z of [-LAENGE, LAENGE]) linie(0, z, 0, z - Math.sign(z) * 0.12);
  if (belag === 'sand') for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(196,89,47,${0.15 + r() * 0.3})`; g.fillRect(r() * c.width, r() * c.height, 2 + r() * 3, 2 + r() * 3); }
  return textur(c, 16);
}

function netzTextur(): THREE.CanvasTexture {
  const [c, g] = leinwand(1024, 128);
  g.clearRect(0, 0, 1024, 128);
  g.strokeStyle = 'rgba(18,18,18,0.82)'; g.lineWidth = 1.6;
  for (let x = 0; x <= 1024; x += 8) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
  for (let y = 0; y <= 128; y += 8) { g.beginPath(); g.moveTo(0, y); g.lineTo(1024, y); g.stroke(); }
  g.fillStyle = '#fafafa'; g.fillRect(0, 0, 1024, 11);
  const t = textur(c); return t;
}
function planeTextur(farbe: string, text: string): THREE.CanvasTexture {
  const [c, g] = leinwand(2048, 256), r = zufall(5);
  g.fillStyle = farbe; g.fillRect(0, 0, 2048, 256);
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.035})`; g.fillRect(r() * 2048, r() * 256, 2, 2); }
  g.fillStyle = 'rgba(255,255,255,0.9)'; g.font = '600 92px "72", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const x of [512, 1536]) g.fillText(text, x, 132);
  return textur(c);
}
function himmelTextur(s: Schauplatz): THREE.CanvasTexture {
  const [c, g] = leinwand(32, 512), v = g.createLinearGradient(0, 0, 0, 512);
  v.addColorStop(0, s.himmel[0]); v.addColorStop(0.62, s.himmel[1]); v.addColorStop(1, s.himmel[1]);
  g.fillStyle = v; g.fillRect(0, 0, 32, 512);
  return textur(c, 1);
}

export interface Welt { gruppe: THREE.Group; sonne: THREE.DirectionalLight; entsorgen: () => void }

export function weltBauen(szene: THREE.Scene, belag: BelagId, verein: string): Welt {
  const s = SCHAUPLATZ[belag], gruppe = new THREE.Group(), weg: { dispose: () => void }[] = [];
  const merk = <T extends { dispose: () => void }>(x: T): T => { weg.push(x); return x; };
  const std = (o: THREE.MeshStandardMaterialParameters) => merk(new THREE.MeshStandardMaterial(o));
  const netz = (geo: THREE.BufferGeometry, m: THREE.Material, schatten = true, empf = false) => { const k = new THREE.Mesh(merk(geo), m); k.castShadow = schatten; k.receiveShadow = empf; gruppe.add(k); return k; };

  szene.background = merk(himmelTextur(s));
  szene.fog = new THREE.Fog(s.nebel, s.halle ? 90 : 55, s.halle ? 260 : 170);
  // Licht
  const umgebung = new THREE.HemisphereLight(s.nacht ? 0x8fa6d8 : 0xffffff, s.halle ? 0x9aa3a8 : belag === 'sand' ? 0xb86a45 : 0x35507a, s.umgebung);
  const sonne = new THREE.DirectionalLight(s.licht, s.sonne);
  sonne.position.set(s.halle ? 2 : -14, s.halle ? 30 : 26, s.halle ? 4 : 12);
  sonne.castShadow = true;
  sonne.shadow.mapSize.set(2048, 2048);
  const k = sonne.shadow.camera; k.left = -13; k.right = 13; k.top = 21; k.bottom = -21; k.near = 1; k.far = 80;
  sonne.shadow.bias = -0.0004; sonne.shadow.normalBias = 0.02; sonne.shadow.radius = s.halle ? 7 : 3.2;
  gruppe.add(umgebung, sonne, sonne.target);

  // Boden
  const boden = netz(new THREE.PlaneGeometry(RAND_X * 2, RAND_Z * 2), std({ map: merk(bodenTextur(s, belag)), roughness: belag === 'sand' ? 0.95 : 0.78 }), false, true);
  boden.rotation.x = -Math.PI / 2;
  const aussen = netz(new THREE.PlaneGeometry(260, 260), std({ color: s.halle ? 0x8c9296 : s.nacht ? 0x15202e : 0x5d8f4a, roughness: 1 }), false, true);
  aussen.rotation.x = -Math.PI / 2; aussen.position.y = -0.02;

  // Netz mit Durchhang
  const seg = 32, geo = new THREE.PlaneGeometry(PFOSTEN * 2, 1, seg, 1), pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), oben = pos.getY(i) > 0, h = NETZ_MITTE + (NETZ_PFOSTEN - NETZ_MITTE) * Math.pow(Math.abs(x) / PFOSTEN, 1.6);
    pos.setY(i, oben ? h : 0.02);
  }
  geo.computeVertexNormals();
  const nt = merk(netzTextur()); nt.wrapS = THREE.RepeatWrapping; nt.repeat.set(1.6, 1);
  netz(geo, merk(new THREE.MeshBasicMaterial({ map: nt, transparent: true, side: THREE.DoubleSide, alphaTest: 0.08 })), true);
  const stahl = std({ color: s.nacht ? 0x9aa7b8 : 0x2c3a33, roughness: 0.5, metalness: 0.4 });
  for (const x of [-PFOSTEN, PFOSTEN]) netz(new THREE.CylinderGeometry(0.04, 0.04, NETZ_PFOSTEN + 0.03, 12), stahl).position.set(x, (NETZ_PFOSTEN + 0.03) / 2, 0);
  netz(new THREE.BoxGeometry(0.05, NETZ_MITTE, 0.012), std({ color: 0xffffff, roughness: 0.8 }), false).position.set(0, NETZ_MITTE / 2, 0);

  // Zaun mit Sichtschutz und Vereinsname
  const plane = merk(planeTextur(s.plane, verein)), pm = std({ map: plane, roughness: 0.9, side: THREE.DoubleSide });
  const zaunM = std({ color: s.halle ? 0xd7dadd : 0x3b4a44, roughness: 0.7, transparent: !s.halle, opacity: s.halle ? 1 : 0.55, side: THREE.DoubleSide });
  // nur hinten: vorn steht die Kamera
  for (const z of [-RAND_Z]) {
    const p = netz(new THREE.PlaneGeometry(RAND_X * 2, 2), pm, true, true); p.position.set(0, 1, z);
    netz(new THREE.PlaneGeometry(RAND_X * 2, s.halle ? 6 : 1.6), zaunM, false).position.set(0, s.halle ? 5 : 2.8, z);
  }
  for (const x of [-RAND_X, RAND_X]) {
    const p = netz(new THREE.PlaneGeometry(RAND_Z * 2, 2), std({ color: s.plane, roughness: 0.9, side: THREE.DoubleSide }), true, true);
    p.position.set(x, 1, 0); p.rotation.y = Math.PI / 2;
    const o = netz(new THREE.PlaneGeometry(RAND_Z * 2, s.halle ? 6 : 1.6), zaunM, false); o.position.set(x, s.halle ? 5 : 2.8, 0); o.rotation.y = Math.PI / 2;
  }
  if (!s.halle) for (let x = -RAND_X; x <= RAND_X + 0.01; x += RAND_X / 3) for (const z of [-RAND_Z]) netz(new THREE.CylinderGeometry(0.045, 0.045, 3.6, 8), stahl).position.set(x, 1.8, z);

  // Schiedsrichterstuhl und Bank
  const holz = std({ color: 0x8a6a48, roughness: 0.8 }), weiss = std({ color: 0xf2f2ee, roughness: 0.7 });
  const stuhl = new THREE.Group();
  for (const [x, z] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) { const b = new THREE.Mesh(merk(new THREE.CylinderGeometry(0.025, 0.025, 1.8, 8)), stahl); b.position.set(x, 0.9, z); b.castShadow = true; stuhl.add(b); }
  const sitz = new THREE.Mesh(merk(new THREE.BoxGeometry(0.7, 0.06, 0.7)), weiss); sitz.position.y = 1.8; sitz.castShadow = true;
  const lehne = new THREE.Mesh(merk(new THREE.BoxGeometry(0.06, 0.6, 0.7)), weiss); lehne.position.set(0.32, 2.1, 0); lehne.castShadow = true;
  stuhl.add(sitz, lehne); stuhl.position.set(PFOSTEN + 1.2, 0, 0); gruppe.add(stuhl);
  for (const z of [-4.5, 4.5]) {
    const b = netz(new THREE.BoxGeometry(0.5, 0.07, 1.8), holz); b.position.set(PFOSTEN + 1.6, 0.45, z);
    const l = netz(new THREE.BoxGeometry(0.06, 0.45, 1.8), holz); l.position.set(PFOSTEN + 1.86, 0.72, z);
    for (const dz of [-0.75, 0.75]) netz(new THREE.BoxGeometry(0.45, 0.45, 0.06), stahl).position.set(PFOSTEN + 1.6, 0.22, z + dz);
  }

  const r = zufall(23);
  if (s.halle) {
    // Halle: Bogendach mit Trägern und Lichtbändern
    const dach = netz(new THREE.CylinderGeometry(19, 19, RAND_Z * 2 + 2, 40, 1, true, -Math.PI / 2 - 0.62, 1.24), std({ color: 0xf1f1ee, roughness: 0.95, side: THREE.BackSide }), false);
    dach.rotation.x = Math.PI / 2; dach.position.y = -7.4;
    for (let z = -RAND_Z; z <= RAND_Z; z += 6.1) {
      const t = netz(new THREE.TorusGeometry(18.7, 0.16, 8, 40, 1.24), std({ color: 0xb9805a, roughness: 0.7 }), false);
      t.position.set(0, -7.4, z); t.rotation.z = Math.PI / 2 - 0.62;
    }
    const lampe = merk(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    for (const x of [-7.6, 7.6]) for (let z = -15; z <= 15; z += 6) netz(new THREE.BoxGeometry(0.5, 0.08, 2.6), lampe, false).position.set(x, 7.4, z);
    for (const z of [-RAND_Z - 0.6]) netz(new THREE.PlaneGeometry(40, 14), std({ color: 0xe4e6e8, roughness: 1, side: THREE.DoubleSide }), false).position.set(0, 7, z);
  } else {
    // Bäume und Hecke, bei Nacht Flutlichtmasten
    const stamm = std({ color: 0x5b4636, roughness: 1 });
    const laub = [0x2f6b35, 0x3d7d3c, 0x2a5c31].map((c) => std({ color: s.nacht ? new THREE.Color(c).multiplyScalar(0.35) : c, roughness: 1, flatShading: true }));
    const baum = (x: number, z: number, h: number) => {
      netz(new THREE.CylinderGeometry(0.22, 0.32, h * 0.5, 7), stamm).position.set(x, h * 0.25, z);
      for (let i = 0; i < 3; i++) {
        const k = netz(new THREE.IcosahedronGeometry(h * (0.3 - i * 0.04), 1), laub[(i + Math.floor(r() * 3)) % 3]);
        k.position.set(x + (r() - 0.5) * h * 0.25, h * (0.55 + i * 0.16), z + (r() - 0.5) * h * 0.25); k.scale.y = 0.9 + r() * 0.3;
      }
    };
    for (let i = 0; i < 30; i++) { const x = -62 + i * 4.3 + r() * 2; baum(x, -RAND_Z - 9 - r() * 16, 5.5 + r() * 4); }
    for (let i = 0; i < 7; i++) { baum(-RAND_X - 9 - r() * 9, -18 + i * 6 + r() * 2, 5 + r() * 3); baum(RAND_X + 9 + r() * 9, -18 + i * 6 + r() * 2, 5 + r() * 3); }
    if (s.nacht) {
      for (const [x, z] of [[-RAND_X - 1, -12], [RAND_X + 1, -12], [-RAND_X - 1, 12], [RAND_X + 1, 12]]) {
        netz(new THREE.CylinderGeometry(0.09, 0.13, 11, 8), stahl).position.set(x, 5.5, z);
        const kopf = netz(new THREE.BoxGeometry(1.6, 0.5, 0.3), merk(new THREE.MeshBasicMaterial({ color: 0xfffbe8 })), false); kopf.position.set(x, 11, z); kopf.lookAt(0, 0, z * 0.3);
        const p = new THREE.PointLight(0xdfe9ff, 60, 45, 1.6); p.position.set(x * 0.9, 10.5, z); gruppe.add(p);
      }
    } else {
      // Wolken
      const wm = merk(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, fog: false }));
      for (let i = 0; i < 9; i++) {
        const w = new THREE.Group(), x = -90 + i * 24 + r() * 10;
        for (let j = 0; j < 5; j++) { const b = new THREE.Mesh(merk(new THREE.SphereGeometry(3 + r() * 3, 10, 8)), wm); b.position.set(j * 4 - 8, r() * 1.5, r() * 2); b.scale.y = 0.55; w.add(b); }
        w.position.set(x, 30 + r() * 14, -110 - r() * 20); gruppe.add(w);
      }
    }
  }
  szene.add(gruppe);
  return { gruppe, sonne, entsorgen: () => { szene.remove(gruppe); weg.forEach((x) => x.dispose()); } };
}
