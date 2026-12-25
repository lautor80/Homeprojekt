import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skelettKopie } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { artikel, kopfArtikel, type Artikel, type KopfArtikel } from '../tour/kollektion';
import { logoLaden, seiteMalen } from './druck';
import type { FigurFarben } from './figur';

/**
 * Tennissimulator – lädt die Figuren aus Modelldateien vom Portal selbst (`/tennis/figuren/`, MakeHuman-Daten, CC0;
 * erzeugt mit `scripts/tennis-figuren/bauen.mjs`, dort stehen Quelle und Lizenzen).
 *
 * Eine Figur setzt sich zusammen aus Körper (Haut, Gesicht, Schuhe, Socken, Bewegungen), Oberteil, Unterteil und Frisur.
 * Alle Dateien eines Geschlechts teilen dasselbe Skelett; Kleidung und Haare hängen sich über die Knochennamen daran.
 * Die Dateien sind weiß/neutral – Hautton, Haarfarbe und Kleidungsfarben setzt der Lader je Figur über eigene Materialien.
 * Geometrie und Texturen liegen einmal im Zwischenspeicher und gehören allen Figuren gemeinsam.
 *
 * Vereinskollektion: Der Druck eines Outfits ist eine gezeichnete Fläche (druck.ts), die das Material des Oberteils über
 * Brust und Rücken legt – gerechnet aus der Ruhelage der Eckpunkte, deshalb wandert er bei keiner Bewegung. Kapuze und
 * Mütze sind erzeugte Körper an Rumpf- und Kopfknochen; unter der Mütze schneidet das Haarmaterial alles über dem Rand weg.
 */
export type ClipName = 'idle' | 'walk' | 'run' | 'zurueck' | 'links' | 'rechts' | 'jubel';
export interface GeladeneFigur {
  /** Figur im Ursprung, Füße auf y = 0, Blick nach +z, Maße in Metern */ wurzel: THREE.Group;
  /** Knochen nach Mixamo-Namen (Hips, Spine, Spine1, Spine2, Neck, Head, RightShoulder, RightArm, RightForeArm, RightHand, …) */ knochen: Record<string, THREE.Bone>;
  clips: Partial<Record<ClipName, THREE.AnimationClip>>;
  /** Körpergröße in Metern (Scheitel), Statur und Größe eingerechnet */ hoehe: number;
  /** alle Netze der Figur (Körper, Kleidung, Haare) – etwa um Schatten oder Sichtbarkeit zu schalten */ netze: THREE.SkinnedMesh[];
  /** Maßstab der Figur gegenüber der Datei: Breite, Höhe, Tiefe (Statur und Größe) */ massstab: THREE.Vector3;
  /** gibt die eigenen Materialien frei; Geometrie und Texturen bleiben im Zwischenspeicher */ entsorgen(): void;
}

const ORT = '/tennis/figuren/';
type Geschlecht = 'mann' | 'frau';
type Gltf = { scene: THREE.Group; animations: THREE.AnimationClip[] };
interface Verzeichnis {
  /** Scheitelhöhe der Datei in Metern */ hoehe: Record<Geschlecht, number>;
  /** Hauttexturen mit ihrer mittleren Farbe */ haut: Record<Geschlecht, { datei: string; farbe: string }[]>;
  frisuren: Record<Geschlecht, string[]>; teile: Record<Geschlecht, string[]>;
}
/** Angaben, die `bauen.mjs` an Material und Hautnetz hängt */
interface MaterialAngaben { rolle?: 'haut' | 'mund' | 'haar' | 'braue' | 'hemd' | 'hose' | 'akzent' | 'fest'; bild?: string; normal?: string; rau?: string }
interface Bereich { ab: number; n: number; unter: string[] }

const STATUR = { schmal: [0.93, 0.92], athletisch: [1, 1], kraeftig: [1.09, 1.13] } as const;
const GROESSE = { klein: 0.94, mittel: 1, gross: 1.06 } as const;
/** hellster Hautton der Farbtabelle (`HAUT[0]`); Gang der Helligkeit zwischen den Tönen; Anteil des Farbstichs */
const HAUT_HELL = 0xf1cfb4, HAUT_GANG = 0.72, HAUT_STICH = 0.3;
/** Die Haartextur ist ein mittleres Grau; so viel heller muss die Farbe sein, damit der gewünschte Ton herauskommt */
const HAAR_HEBEN = 1.55;

/** Stärke des Gewebe-Reliefs: voll wirkt der Stoff wie grober Strick */
const STOFF_RELIEF = 0.3;

const lader = new GLTFLoader(), bildLader = new THREE.TextureLoader();
const dateien = new Map<string, Promise<Gltf>>(), bilder = new Map<string, Promise<THREE.Texture>>(), teilNetze = new Map<string, THREE.BufferGeometry>();
let verzeichnis: Promise<Verzeichnis> | null = null;

/** lädt einmal und merkt sich das Ergebnis; ein Fehlschlag wird nicht gemerkt, damit ein späterer Versuch wieder lädt */
function einmal<T>(speicher: Map<string, Promise<T>>, name: string, laden: () => Promise<T>): Promise<T> {
  let p = speicher.get(name);
  if (!p) { p = laden(); speicher.set(name, p); p.then(undefined, () => speicher.delete(name)); }
  return p;
}
const datei = (name: string) => einmal(dateien, name, () => lader.loadAsync(`${ORT}${name}.glb`) as Promise<Gltf>);
const bild = (name: string, farbig: boolean) => einmal(bilder, name, async () => {
  const t = await bildLader.loadAsync(`${ORT}tex/${name}.webp`);
  // wie in glTF: nicht gespiegelt, kachelbar; nur Farbbilder sind sRGB
  t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = farbig ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4;
  return t;
});
function verzeichnisLaden(): Promise<Verzeichnis> {
  if (!verzeichnis) {
    verzeichnis = fetch(`${ORT}figuren.json`).then((r) => { if (!r.ok) throw new Error(`Figuren fehlen (${r.status})`); return r.json() as Promise<Verzeichnis>; });
    verzeichnis.then(undefined, () => { verzeichnis = null; });
  }
  return verzeichnis;
}
const netzeIn = (o: THREE.Object3D): THREE.SkinnedMesh[] => { const l: THREE.SkinnedMesh[] = []; o.traverse((x) => { if ((x as THREE.SkinnedMesh).isSkinnedMesh) l.push(x as THREE.SkinnedMesh); }); return l; };
const angaben = (m: THREE.Material): MaterialAngaben => m.userData as MaterialAngaben;

/**
 * Netz ohne die Bereiche, die ein getragenes Kleidungsstück verdeckt: Haut unter dem Stoff und der Bund unter dem Oberteil
 * stächen sonst beim Laufen durch. Die Eckpunkte bleiben gemeinsam, nur die Dreiecksliste ist eine eigene – je Kombination einmal.
 */
function netzOhne(name: string, quelle: THREE.BufferGeometry, bereiche: Bereich[], getragen: string[]): THREE.BufferGeometry {
  const sichtbar = bereiche.filter((b) => !b.unter.some((u) => getragen.includes(u)));
  if (sichtbar.length === bereiche.length) return quelle;
  const schluessel = `${name}|${getragen.join('+')}`;
  let g = teilNetze.get(schluessel);
  if (!g) {
    const alt = quelle.index!, idx = new (alt.array.constructor as Uint16ArrayConstructor)(sichtbar.reduce((s, b) => s + b.n, 0));
    let ab = 0; for (const b of sichtbar) { idx.set((alt.array as Uint16Array).subarray(b.ab, b.ab + b.n), ab); ab += b.n; }
    g = new THREE.BufferGeometry();
    for (const [n, a] of Object.entries(quelle.attributes)) g.setAttribute(n, a);
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.boundingBox = quelle.boundingBox; g.boundingSphere = quelle.boundingSphere;
    teilNetze.set(schluessel, g);
  }
  return g;
}

/**
 * Hauttextur und Tönung zu einem Hautton der Farbtabelle. Der hellste Ton entspricht der hellsten Textur, wie sie ist;
 * dunklere Töne nehmen die Textur, die ihnen in der Helligkeit am nächsten liegt, und dunkeln oder hellen sie nach.
 * Der Farbstich des Tons fließt nur gedämpft ein: Die Textur behält ihre natürlichen Farben (Lippen, Wangen, Handflächen).
 */
function hautWahl(liste: Verzeichnis['haut'][Geschlecht], ton: number): { datei: string; farbe: THREE.Color } {
  const hell = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b + 1e-4;
  const ziel = new THREE.Color(ton), mitten = liste.map((h) => new THREE.Color(h.farbe));
  const soll = Math.max(...mitten.map(hell)) * Math.min(1.2, hell(ziel) / hell(new THREE.Color(HAUT_HELL))) ** HAUT_GANG;
  let nr = 0;
  mitten.forEach((m, i) => { if (Math.abs(Math.log(hell(m) / soll)) < Math.abs(Math.log(hell(mitten[nr]) / soll))) nr = i; });
  const m = mitten[nr], k = soll / hell(m), stich = (z: number, q: number) => k * ((z / hell(ziel)) / (q / hell(m))) ** HAUT_STICH;
  return { datei: liste[nr].datei, farbe: new THREE.Color(stich(ziel.r, m.r), stich(ziel.g, m.g), stich(ziel.b, m.b)) };
}

// ---------- Vereinskollektion: Druck, Kapuze, Mütze ----------
/** Kantenlänge einer Seite der Druckfläche in Pixeln und in Metern am Körper; Oberkante über dem Boden je Geschlecht */
const DRUCK_PX = 512, DRUCK_M = 0.5, DRUCK_OBEN: Record<Geschlecht, number> = { mann: 1.555, frau: 1.44 };
const drucke = new Map<string, THREE.CanvasTexture>();
/** Druckfläche eines Artikels: links die Vorderseite, rechts der Rücken; wird neu gezeichnet, sobald das Logo da ist */
function druckTextur(id: string, a: Artikel): THREE.CanvasTexture {
  let t = drucke.get(id);
  if (!t) {
    const flaeche = document.createElement('canvas'); flaeche.width = DRUCK_PX * 2; flaeche.height = DRUCK_PX;
    const malen = () => { const c = flaeche.getContext('2d'); if (!c) return; seiteMalen(c, a, 'vorn', 0, DRUCK_PX); seiteMalen(c, a, 'hinten', DRUCK_PX, DRUCK_PX); };
    malen();
    const neu = t = new THREE.CanvasTexture(flaeche); neu.colorSpace = THREE.SRGBColorSpace; neu.anisotropy = 4;
    drucke.set(id, neu);
    void logoLaden().then(() => { malen(); neu.needsUpdate = true; });
  }
  return t;
}
/**
 * Material des Oberteils um den Druck erweitern: Im Rechteck über dem Rumpf ersetzt die Druckfläche die Grundfarbe. Ort
 * und Seite (vorn/hinten) kommen aus Ruhelage und Normale des Eckpunkts – vor dem Verformen durch das Skelett.
 */
function druckAnlegen(m: THREE.MeshStandardMaterial, t: THREE.Texture, oben: number, ton: THREE.Color) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uDruck = { value: t }; sh.uniforms.uDruckOrt = { value: new THREE.Vector2(oben, DRUCK_M) }; sh.uniforms.uDruckTon = { value: ton };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vDruck;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDruck = vec3( position.xy, normal.z );');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uDruck; uniform vec2 uDruckOrt; uniform vec3 uDruckTon; varying vec3 vDruck;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `vec3 grund = diffuse;
        vec2 dOrt = vec2( vDruck.x / uDruckOrt.y, ( uDruckOrt.x - vDruck.y ) / uDruckOrt.y );
        if ( abs( dOrt.x ) < 0.5 && dOrt.y > 0.0 && dOrt.y < 1.0 ) {
          vec2 dUv = vec2( vDruck.z >= 0.0 ? 0.25 + dOrt.x * 0.5 : 0.75 - dOrt.x * 0.5, 1.0 - dOrt.y );
          grund = texture2D( uDruck, dUv ).rgb * uDruckTon;
        }
        vec4 diffuseColor = vec4( grund, opacity );`);
  };
  m.customProgramCacheKey = () => 'tco-druck';
}
/** Haare über dem Mützenrand nicht zeichnen (Ebene in der Ruhelage: Punkt und Richtung nach oben) */
function haarSchneiden(m: THREE.MeshStandardMaterial, punkt: THREE.Vector3, hoch: THREE.Vector3) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRandOrt = { value: punkt }; sh.uniforms.uRandHoch = { value: hoch };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uRandOrt; uniform vec3 uRandHoch; varying float vUeberRand;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvUeberRand = dot( position - uRandOrt, uRandHoch );');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vUeberRand;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif ( vUeberRand > 0.0 ) discard;');
  };
  m.customProgramCacheKey = () => 'tco-haarschnitt';
}
/** Ort eines Knochens in der Ruhelage (Raum der Eckpunkte) */
const ruheOrt = (s: THREE.Skeleton, b: THREE.Bone): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(s.boneInverses[s.bones.indexOf(b)]).invert());
/** Gruppe an einem Knochen, in der in den Maßen der Ruhelage gebaut wird */
function amKnochen(s: THREE.Skeleton, b: THREE.Bone): THREE.Group {
  const g = new THREE.Group(); g.matrixAutoUpdate = false; g.matrix.copy(s.boneInverses[s.bones.indexOf(b)]); b.add(g);
  return g;
}
interface KopfMass { /** Scheitel */ oben: number; /** Mitte und halbe Breite/Tiefe des Schädels über den Ohren */ x: number; z: number; rx: number; rz: number }
const kopfMasse = new Map<string, KopfMass>();
/** Schädel aus den Eckpunkten der Haut messen, die am Kopfknochen hängen (einmal je Geschlecht) */
function kopfMessen(g: Geschlecht, netze: THREE.SkinnedMesh[], kopf: THREE.Bone): KopfMass {
  let m = kopfMasse.get(g);
  if (m) return m;
  const orte: THREE.Vector3[] = [];
  for (const n of netze) {
    if (angaben(n.material as THREE.Material).rolle !== 'haut') continue;
    const nr = n.skeleton.bones.indexOf(kopf), p = n.geometry.attributes.position, si = n.geometry.attributes.skinIndex, sw = n.geometry.attributes.skinWeight;
    for (let i = 0; i < p.count; i++) {
      let w = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === nr) w += sw.getComponent(i, k);
      if (w > 0.6) orte.push(new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)));
    }
  }
  if (!orte.length) throw new Error('Kopf nicht gefunden');
  const oben = Math.max(...orte.map((o) => o.y)), kappe = orte.filter((o) => o.y > oben - 0.1), xs = kappe.map((o) => o.x), zs = kappe.map((o) => o.z);
  m = { oben, x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2, rx: (Math.max(...xs) - Math.min(...xs)) / 2, rz: (Math.max(...zs) - Math.min(...zs)) / 2 };
  kopfMasse.set(g, m);
  return m;
}
/** Neigung der Mütze: hinten tiefer als an der Stirn; Höhe des Rands unter dem Scheitel */
const MUETZE_NEIGUNG = 0.25, MUETZE_TIEF = 0.08;
let patchBild: THREE.CanvasTexture | null = null;
/**
 * Mütze (Beanie oder Bommelmütze) in den Maßen der Ruhelage: Kuppel mit Umschlag, um die Querachse geneigt.
 * Rückgabe: das Teil, die Ebene des Rands (für die Haare) und alles, was beim Entsorgen freizugeben ist.
 */
function muetzeBauen(k: KopfArtikel, m: KopfMass, lang: boolean): { teil: THREE.Group; rand: THREE.Vector3; hoch: THREE.Vector3; frei: () => void } {
  // etwas Luft über dem Schädel; über längeren Haaren mehr, damit der Ansatz darunter verschwindet
  const luft = lang ? 0.02 : 0.012, hoehe = MUETZE_TIEF + luft + 0.012, profil: THREE.Vector2[] = [];
  const umschlag = 0.05 / hoehe;
  // Umschlag (außen, leicht dicker), dann die Kuppel bis zum Scheitel
  profil.push(new THREE.Vector2(1.0, -0.02), new THREE.Vector2(1.05, -0.01), new THREE.Vector2(1.06, umschlag * 0.5), new THREE.Vector2(1.05, umschlag), new THREE.Vector2(1.02, umschlag + 0.02));
  for (let i = 1; i <= 10; i++) { const w = (i / 10) * Math.PI / 2, a = Math.max(Math.asin(Math.min(1, umschlag + 0.02)), w); profil.push(new THREE.Vector2(Math.cos(a) * 1.02 + 0.0001, Math.sin(a))); }
  const geo = new THREE.LatheGeometry(profil, 36), n = geo.attributes.position.count, farbe = new Float32Array(n * 3);
  const f1 = new THREE.Color(k.farbe), f2 = new THREE.Color(k.farbe2);
  for (let i = 0; i < n; i++) { const y = geo.attributes.position.getY(i), c = y <= umschlag + 0.001 ? f2 : f1; farbe.set([c.r, c.g, c.b], i * 3); }
  geo.setAttribute('color', new THREE.BufferAttribute(farbe, 3));
  geo.scale(m.rx + luft, hoehe, m.rz + luft); geo.computeVertexNormals();
  const stoff = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }), teil = new THREE.Group(), frei: (THREE.BufferGeometry | THREE.Material)[] = [geo, stoff];
  const kuppel = new THREE.Mesh(geo, stoff); kuppel.castShadow = true; teil.add(kuppel);
  if (k.art === 'bommel') {
    const kg = new THREE.SphereGeometry(0.042, 16, 12), km = new THREE.MeshStandardMaterial({ color: k.farbe2, roughness: 1 }), kugel = new THREE.Mesh(kg, km);
    kugel.position.y = hoehe + 0.02; kugel.castShadow = true; teil.add(kugel); frei.push(kg, km);
  }
  if (k.patch !== undefined) {
    // gesticktes Emblem vorn auf dem Umschlag
    if (!patchBild) {
      const fl = document.createElement('canvas'); fl.width = fl.height = 128;
      const malen = () => { const c = fl.getContext('2d'); if (!c) return; c.clearRect(0, 0, 128, 128); c.fillStyle = '#f4f4f0'; c.beginPath(); c.arc(64, 64, 62, 0, Math.PI * 2); c.fill(); seiteMalen(c, { name: '', gruppe: 'shirts', schnitt: 'shirt', hemd: 0xf4f4f0, hose: 0, akzent: 0, druck: '', bedingung: { mass: 'frei', n: 0 }, vorn: { motiv: 'emblem', farbe: 0x17191d } }, 'vorn', -70, 268); };
      // nur das Emblem zählt: die Grundfläche des Quadrats bleibt außerhalb des Kreises verborgen (Kreisnetz)
      malen(); const neu = patchBild = new THREE.CanvasTexture(fl); neu.colorSpace = THREE.SRGBColorSpace;
      void logoLaden().then(() => { malen(); neu.needsUpdate = true; });
    }
    const pg = new THREE.CircleGeometry(0.02, 20), pm = new THREE.MeshStandardMaterial({ map: patchBild, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), patch = new THREE.Mesh(pg, pm);
    patch.position.set(0, umschlag * hoehe * 0.5, (m.rz + luft) * 1.062 + 0.001); teil.add(patch); frei.push(pg, pm);
  }
  const rand = new THREE.Vector3(m.x, m.oben - MUETZE_TIEF, m.z), hoch = new THREE.Vector3(0, Math.cos(MUETZE_NEIGUNG), -Math.sin(MUETZE_NEIGUNG));
  teil.position.copy(rand); teil.rotation.x = -MUETZE_NEIGUNG;
  return { teil, rand: rand.clone().addScaledVector(hoch, 0.012), hoch, frei: () => { for (const x of frei) x.dispose(); } };
}
/** Kapuze, die im Nacken liegt: flacher Wulst hinter dem Hals, in den Maßen der Ruhelage */
function kapuzeBauen(farbe: number, hals: THREE.Vector3, breit: number): { teil: THREE.Mesh; frei: () => void } {
  const geo = new THREE.SphereGeometry(1, 20, 14), mat = new THREE.MeshStandardMaterial({ color: farbe, roughness: 0.95 });
  geo.scale(breit, 0.085, 0.042);
  const teil = new THREE.Mesh(geo, mat); teil.castShadow = true;
  teil.position.set(hals.x, hals.y - 0.06, hals.z - 0.062); teil.rotation.x = 0.22;
  return { teil, frei: () => { geo.dispose(); mat.dispose(); } };
}

export async function figurLaden(f: FigurFarben): Promise<GeladeneFigur> {
  const g: Geschlecht = f.frau ? 'frau' : 'mann', v = await verzeichnisLaden();
  const hat = (teil: string) => v.teile[g].includes(teil);
  const oben = f.aermelLang && hat('langarm') ? 'langarm' : 'kurzarm';
  const unten = f.hoseLang && hat('hose') ? 'hose' : f.rock && hat('rock') ? 'rock' : 'shorts';
  // Frisur: Glatze hat keine Haare, das Stirnband liegt um die kurzen Haare; Unbekanntes fällt auf kurz zurück
  const frisur = f.frisur ?? 'kurz', haar = frisur === 'glatze' ? null : frisur === 'stirnband' || !v.frisuren[g].includes(frisur) ? 'kurz' : frisur;
  const outfit = f.outfit ? artikel(f.outfit) : undefined, muetze = kopfArtikel(f.kopf);
  const zusatz = [oben, unten, ...(haar ? [`haar-${haar}`] : []), ...(frisur === 'stirnband' && !muetze ? ['stirnband'] : [])];
  const haut = hautWahl(v.haut[g], f.haut);
  const [koerper, ...teile] = await Promise.all([`${g}-koerper`, ...zusatz.map((t) => `${g}-${t}`)].map(datei));

  // Texturen aller Materialien vorab laden, damit die Figur vollständig erscheint
  const quellNetze = [koerper, ...teile].flatMap((d) => netzeIn(d.scene)), texte = new Map<string, boolean>([[haut.datei, true]]);
  for (const n of quellNetze) { const a = angaben(n.material as THREE.Material); if (a.bild) texte.set(a.bild, true); if (a.normal) texte.set(a.normal, false); if (a.rau) texte.set(a.rau, false); }
  const geladen = new Map<string, THREE.Texture>();
  await Promise.all([...texte].map(async ([name, farbig]) => { geladen.set(name, await bild(name, farbig)); }));

  // Körper mit eigenem Skelett; Statur und Größe als Maßstab einer inneren Gruppe, damit `wurzel` frei bleibt
  const wurzel = new THREE.Group(), innen = skelettKopie(koerper.scene) as THREE.Group;
  const [breit, tief] = STATUR[f.statur ?? 'athletisch'] ?? STATUR.athletisch, gross = GROESSE[f.groesse ?? 'mittel'] ?? 1;
  const massstab = new THREE.Vector3(breit * gross, gross, tief * gross);
  innen.scale.copy(massstab); wurzel.add(innen);
  const knochen: Record<string, THREE.Bone> = {};
  innen.traverse((o) => { if ((o as THREE.Bone).isBone) knochen[o.name] = o as THREE.Bone; });
  // Der Kopf wächst mit der Statur nicht in die Breite
  knochen.Head?.scale.set(1 / breit, 1, 1 / tief);
  const netze = netzeIn(innen), skelett = netze[0].skeleton, skelette = new Set<THREE.Skeleton>([skelett]);
  const getragen = [oben, unten];
  /** Geometrie eines Netzes der Datei `d`, ohne das Verdeckte */
  const ohne = (d: string, q: THREE.SkinnedMesh) => { const b = q.userData.bereiche as Bereich[] | undefined; return b ? netzOhne(`${g}-${d}/${q.name}`, q.geometry, b, getragen) : q.geometry; };
  for (const n of netze) n.geometry = ohne('koerper', n);
  // Kleidung und Haare: dieselbe Geometrie für alle Figuren, gebunden an die Knochen dieser Figur
  teile.forEach((d, nr) => { for (const q of netzeIn(d.scene)) {
    const passt = q.skeleton.bones.length === skelett.bones.length && q.skeleton.bones.every((b, i) => b.name === skelett.bones[i].name);
    const s = passt ? skelett : new THREE.Skeleton(q.skeleton.bones.map((b) => knochen[b.name] ?? knochen.Hips), q.skeleton.boneInverses);
    const n = new THREE.SkinnedMesh(ohne(zusatz[nr], q), q.material);
    n.name = q.name; n.bind(s, q.bindMatrix); skelette.add(s);
    netze[0].parent!.add(n); netze.push(n);
  } });

  // Kapuze im Nacken und Mütze auf dem Kopf (erzeugte Körper an den Knochen)
  const eigenes: (() => void)[] = [];
  let rand: { rand: THREE.Vector3; hoch: THREE.Vector3 } | null = null;
  if (outfit?.schnitt === 'hoodie' && knochen.Spine2 && knochen.Neck) {
    const k = kapuzeBauen(outfit.hemd, ruheOrt(skelett, knochen.Neck), g === 'frau' ? 0.115 : 0.13);
    amKnochen(skelett, knochen.Spine2).add(k.teil); eigenes.push(k.frei);
  }
  if (muetze && knochen.Head) {
    const mz = muetzeBauen(muetze, kopfMessen(g, netze, knochen.Head), !!haar && haar !== 'kurz');
    amKnochen(skelett, knochen.Head).add(mz.teil); eigenes.push(mz.frei); rand = mz;
  }
  // eigene Materialien je Figur: Farben nach Rolle, Texturen aus dem Zwischenspeicher
  const farbe = { hemd: new THREE.Color(f.hemd), hose: new THREE.Color(f.hose), akzent: new THREE.Color(f.akzent ?? 0xffffff), haar: new THREE.Color(f.haar).multiplyScalar(HAAR_HEBEN), braue: new THREE.Color(f.haar).multiplyScalar(0.55), haut: haut.farbe, mund: haut.farbe };
  const eigene = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  for (const n of netze) {
    const q = n.material as THREE.MeshStandardMaterial; let m = eigene.get(q);
    if (!m) {
      m = q.clone(); eigene.set(q, m);
      const a = angaben(q), ton = a.rolle && a.rolle !== 'fest' ? farbe[a.rolle] : null;
      if (ton) m.color.multiply(ton);
      const karte = a.rolle === 'haut' || a.rolle === 'mund' ? haut.datei : a.bild;
      if (karte) m.map = geladen.get(karte) ?? null;
      if (a.normal) { m.normalMap = geladen.get(a.normal) ?? null; m.normalScale.setScalar(STOFF_RELIEF); }
      if (a.rau) m.roughnessMap = geladen.get(a.rau) ?? null;
      if (a.rolle === 'hemd' && outfit && f.outfit) druckAnlegen(m, druckTextur(f.outfit, outfit), DRUCK_OBEN[g], q.color.clone());
      if (a.rolle === 'haar' && rand) haarSchneiden(m, rand.rand, rand.hoch);
    }
    n.material = m; n.castShadow = true; n.frustumCulled = false;
  }

  const clips: GeladeneFigur['clips'] = {};
  for (const c of koerper.animations) clips[c.name as ClipName] = c;
  return {
    wurzel, knochen, clips, netze, massstab, hoehe: v.hoehe[g] * gross,
    entsorgen() { for (const m of eigene.values()) m.dispose(); for (const s of skelette) s.dispose(); for (const x of eigenes) x(); },
  };
}
