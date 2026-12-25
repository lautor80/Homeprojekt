import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skelettKopie } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { FigurFarben } from './figur';

/**
 * Tennissimulator – lädt die Figuren aus Modelldateien vom Portal selbst (`/tennis/figuren/`, MakeHuman-Daten, CC0;
 * erzeugt mit `scripts/tennis-figuren/bauen.mjs`, dort stehen Quelle und Lizenzen).
 *
 * Eine Figur setzt sich zusammen aus Körper (Haut, Gesicht, Schuhe, Socken, Bewegungen), Oberteil, Unterteil und Frisur.
 * Alle Dateien eines Geschlechts teilen dasselbe Skelett; Kleidung und Haare hängen sich über die Knochennamen daran.
 * Die Dateien sind weiß/neutral – Hautton, Haarfarbe und Kleidungsfarben setzt der Lader je Figur über eigene Materialien.
 * Geometrie und Texturen liegen einmal im Zwischenspeicher und gehören allen Figuren gemeinsam.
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

export async function figurLaden(f: FigurFarben): Promise<GeladeneFigur> {
  const g: Geschlecht = f.frau ? 'frau' : 'mann', v = await verzeichnisLaden();
  const hat = (teil: string) => v.teile[g].includes(teil);
  const oben = f.aermelLang && hat('langarm') ? 'langarm' : 'kurzarm';
  const unten = f.hoseLang && hat('hose') ? 'hose' : f.rock && hat('rock') ? 'rock' : 'shorts';
  // Frisur: Glatze hat keine Haare, das Stirnband liegt um die kurzen Haare; Unbekanntes fällt auf kurz zurück
  const frisur = f.frisur ?? 'kurz', haar = frisur === 'glatze' ? null : frisur === 'stirnband' || !v.frisuren[g].includes(frisur) ? 'kurz' : frisur;
  const zusatz = [oben, unten, ...(haar ? [`haar-${haar}`] : []), ...(frisur === 'stirnband' ? ['stirnband'] : [])];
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
    }
    n.material = m; n.castShadow = true; n.frustumCulled = false;
  }

  const clips: GeladeneFigur['clips'] = {};
  for (const c of koerper.animations) clips[c.name as ClipName] = c;
  return {
    wurzel, knochen, clips, netze, massstab, hoehe: v.hoehe[g] * gross,
    entsorgen() { for (const m of eigene.values()) m.dispose(); for (const s of skelette) s.dispose(); },
  };
}
