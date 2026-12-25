import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Figur, farbenAus, type FigurZustand } from '../szene/figur';
import type { Aussehen } from './regeln';
import '../tennis.css';

/**
 * Club-Tour – kleine 3D-Bühne mit der eigenen Figur: steht ruhig mit dem Schläger auf einer Scheibe und dreht sich langsam.
 * Eigener Renderer mit durchsichtigem Hintergrund; hält an, solange die Bühne nicht zu sehen ist, und gibt beim Abbau alles frei.
 */
const RUHE: FigurZustand = { x: 0, z: 0, vx: 0, vz: 0, schwung: null, bis: 0, hoehe: 1, jubel: 0, ruhig: true };

export function FigurVorschau(p: { aussehen: Aussehen; links?: boolean; hoehe?: number; dunkel?: boolean }) {
  const rahmen = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const setzen = useRef<((a: Aussehen, links: boolean) => void) | null>(null);
  const [fehler, setFehler] = useState(false);
  const { haut, haar, frisur, statur, groesse, outfit, schlaeger, geschlecht, unterteil, kopf } = p.aussehen, links = !!p.links, dunkel = !!p.dunkel;

  useEffect(() => {
    const c = canvas.current!, r = rahmen.current!;
    // Auf dichten Handy-Bildschirmen sparsam zeichnen: Die Vorschau teilt sich die Rechenzeit mit dem Scrollen der Seite.
    const dichte = window.devicePixelRatio || 1;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ canvas: c, antialias: dichte < 2, alpha: true, powerPreference: 'low-power' }); } catch { setFehler(true); return; }
    renderer.setPixelRatio(Math.min(dichte, 1.5));
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.outputColorSpace = THREE.SRGBColorSpace;
    const szene = new THREE.Scene(), kamera = new THREE.PerspectiveCamera(24, 1, 0.5, 30);
    // weiches Licht: Himmel/Boden, Hauptlicht von vorn oben mit Schatten, Aufhellung, Kante von hinten
    const haupt = new THREE.DirectionalLight(0xfff4e6, 2.3); haupt.position.set(2.2, 4.5, 3.4); haupt.castShadow = true;
    haupt.shadow.mapSize.set(512, 512); haupt.shadow.radius = 6; haupt.shadow.bias = -0.0005; haupt.shadow.normalBias = 0.02;
    const sk = haupt.shadow.camera; sk.left = -1.6; sk.right = 1.6; sk.top = 2.4; sk.bottom = -0.6; sk.near = 1; sk.far = 12;
    const auf = new THREE.DirectionalLight(0xdfe9ff, 0.7); auf.position.set(-3, 2.2, 2.5);
    const kante = new THREE.DirectionalLight(0xffffff, 1.1); kante.position.set(-1.5, 3, -4);
    szene.add(new THREE.HemisphereLight(0xffffff, dunkel ? 0x39485c : 0xb9b4ac, dunkel ? 1.0 : 1.25), haupt, auf, kante);
    // Bodenscheibe und weicher Schatten
    const scheibe = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.64, 0.05, 64), new THREE.MeshStandardMaterial({ color: dunkel ? 0x24364d : 0xe9ecef, roughness: 0.9 }));
    scheibe.position.y = -0.025; scheibe.receiveShadow = true;
    const schatten = new THREE.Mesh(new THREE.CircleGeometry(2.6, 48), new THREE.ShadowMaterial({ opacity: dunkel ? 0.3 : 0.16 }));
    schatten.rotation.x = -Math.PI / 2; schatten.position.y = -0.051; schatten.receiveShadow = true;
    const buehne = new THREE.Group();
    szene.add(scheibe, schatten, buehne);

    let figur: Figur | null = null;
    setzen.current = (a, li) => {
      if (figur) { buehne.remove(figur.wurzel); figur.entsorgen(); }
      figur = new Figur(farbenAus(a), 1, li);
      buehne.add(figur.wurzel);
      zeichnen(0);
      // das Modell lädt nach: neu zeichnen, sobald es steht (auch wenn die Bühne gerade ruht)
      const f = figur; void f.bereit.then(() => { if (figur === f) zeichnen(0); });
    };
    const messen = () => {
      const b = Math.max(2, r.clientWidth), h = Math.max(2, r.clientHeight);
      renderer.setSize(b, h, false);
      kamera.aspect = b / h;
      // Figur (1,55 bis 1,90 m, Schläger vor dem Körper) füllt die Höhe; bei schmaler Bühne weiter weg
      const halb = Math.tan((kamera.fov * Math.PI) / 360), weit = Math.max(1.05 / halb, 0.8 / (halb * kamera.aspect));
      kamera.position.set(0, 1.5, weit); kamera.lookAt(0, 0.93, 0); kamera.updateProjectionMatrix();
      zeichnen(0);
    };
    let winkel = 0.45, zuletzt = 0, lauf = 0, sichtbar = true, ruhe = 0, ruheUhr = 0;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const TAKT = 1000 / 30; // 30 Bilder je Sekunde reichen für die langsame Drehung
    const zeichnen = (dt: number) => {
      if (!figur) return;
      winkel += dt * 0.5; buehne.rotation.y = winkel;
      figur.setzen(RUHE, dt);
      renderer.render(szene, kamera);
    };
    const bild = (jetzt: number) => {
      lauf = requestAnimationFrame(bild);
      if (jetzt - zuletzt < TAKT - 2) return;
      const dt = Math.min(0.05, (jetzt - zuletzt) / 1000); zuletzt = jetzt;
      zeichnen(dt);
    };
    const schalten = () => {
      const an = sichtbar && !document.hidden && !still && !ruhe;
      if (an && !lauf) { zuletzt = performance.now(); lauf = requestAnimationFrame(bild); }
      else if (!an && lauf) { cancelAnimationFrame(lauf); lauf = 0; }
    };
    const ro = new ResizeObserver(messen); ro.observe(r);
    const io = new IntersectionObserver((e) => { sichtbar = e[e.length - 1].isIntersecting; schalten(); }); io.observe(r);
    document.addEventListener('visibilitychange', schalten);
    // Solange gescrollt oder getippt wird (Seite, Menü), steht die Figur: Sonst hakt das Bild auf dem Handy.
    const pause = () => {
      ruhe = 1; window.clearTimeout(ruheUhr);
      ruheUhr = window.setTimeout(() => { ruhe = 0; schalten(); }, 350);
      schalten();
    };
    const EREIGNISSE = ['scroll', 'touchstart', 'touchmove', 'wheel'] as const;
    for (const e of EREIGNISSE) window.addEventListener(e, pause, { capture: true, passive: true });
    messen(); schalten();
    return () => {
      window.clearTimeout(ruheUhr);
      for (const e of EREIGNISSE) window.removeEventListener(e, pause, { capture: true });
      cancelAnimationFrame(lauf); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', schalten);
      setzen.current = null;
      figur?.entsorgen();
      for (const m of [scheibe, schatten]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
      renderer.dispose();
    };
  }, [dunkel]);

  // Figur neu bauen, sobald sich das Aussehen oder die Schlaghand ändert
  useEffect(() => {
    setzen.current?.({ haut, haar, frisur, statur, groesse, outfit, schlaeger, geschlecht, unterteil, kopf }, links);
  }, [haut, haar, frisur, statur, groesse, outfit, schlaeger, geschlecht, unterteil, kopf, links, dunkel]);

  return (
    <div ref={rahmen} className="tco-tour-figur" data-dunkel={dunkel} style={{ height: p.hoehe ?? 280 }}>
      <canvas ref={canvas} role="img" aria-label="Vorschau deiner Spielfigur" />
      {fehler && <span className="tco-tour-figur__fehler">Die 3D-Vorschau startet in diesem Browser nicht.</span>}
    </div>
  );
}
