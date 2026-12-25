#!/usr/bin/env node
/**
 * Tennissimulator – Figuren aus Modelldateien bauen (läuft von Hand, nicht in der CI; siehe README.md daneben).
 *
 * 1. `ara3d` (MIT; Figuren aus MakeHuman-Daten, CC0) erzeugt je Geschlecht Rohfiguren: den Körper mit Schuhen und
 *    Bewegungen, jedes Kleidungsstück einzeln, jede Frisur einzeln, die Hauttexturen.
 * 2. Dieses Skript zerlegt die Rohfiguren und schreibt kleine Laufzeitdateien nach `web/public/tennis/figuren/`:
 *    Körper (Haut in Bereichen, die ein Kleidungsstück verdeckt), Kleidungsstücke, Frisuren, Stirnband, Texturen (WebP).
 *    Alles ist weiß/neutral; Farben setzt der Lader (`modules/tco/web/tennis/szene/figurLader.ts`) zur Laufzeit.
 *
 *   ARA3D="npx -y ara3d@0.34.0" WERKZEUG=/pfad/zu/node_modules/.. node scripts/tennis-figuren/bauen.mjs [--arbeit ORDNER] [--ohne-export]
 *
 * WERKZEUG: Ordner, in dem `@gltf-transform/core`, `@gltf-transform/extensions`, `meshoptimizer` und `sharp` installiert sind
 * (bewusst keine Abhängigkeit des Portals). Keine Kompression, die im Browser einen Dekoder bräuchte (Draco, meshopt).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HIER, '../..');
const ZIEL = path.join(ROOT, 'web/public/tennis/figuren');
const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? null : process.argv[i + 1]; };
const ARBEIT = path.resolve(arg('--arbeit') ?? path.join(os.tmpdir(), 'tennis-figuren'));
const OHNE_EXPORT = process.argv.includes('--ohne-export');
const WERKZEUG = path.resolve(process.env.WERKZEUG ?? process.cwd());
const ARA3D = (process.env.ARA3D ?? 'npx -y ara3d@0.34.0').split(' ');
const brauche = createRequire(path.join(WERKZEUG, 'x.js'));
const { Document, NodeIO } = brauche('@gltf-transform/core');
const { KHRMeshQuantization } = brauche('@gltf-transform/extensions');
const { MeshoptSimplifier } = brauche('meshoptimizer');
const sharp = brauche('sharp');

// ---------- Was gebaut wird ----------
const GESCHLECHTER = ['mann', 'frau'];
/** Kleidungsstücke: je eines allein auf dem Körper exportiert; `nur` beschränkt auf ein Geschlecht */
const TEILE = {
  kurzarm: { top: 'football_shirt', brustGlaetten: 'frau', saum: { runter: 0.035, weiten: 0.09 } },
  langarm: { top: 'techwear_jacket', brustGlaetten: 'frau', saum: { runter: 0.01, weiten: 0.085 } },
  shorts: { bottom: 'resort_shorts' },
  hose: { bottom: 'suit_trousers' },
  rock: { bottom: 'fitted_mini_skirt', nur: 'frau', ausstellen: 0.2, hautDarunterWeg: true },
  socken: { accessories: ['sport_socks'] },
};
/** Frisuren des Spiels → Frisur von MakeHuman; `glatze` hat keine Datei, `stirnband` nutzt `kurz` plus Band */
const FRISUREN = {
  mann: { kurz: 'short02', locken: 'afro01', zopf: 'braid01', pferdeschwanz: 'ponytail01', lang: 'long01', bob: 'toigo_blunt_bob', dutt: 'rehmanpolanski_hair_bun_brown' },
  frau: { kurz: 'culturalibre_hair_05', locken: 'afro01', zopf: 'braid01', pferdeschwanz: 'ponytail01', lang: 'long01', bob: 'toigo_blunt_bob', dutt: 'rehmanpolanski_hair_bun_brown' },
};
/** Hauttexturen: Der Lader nimmt die, deren mittlere Farbe dem gewünschten Ton am nächsten liegt, und färbt den Rest nach */
const HAUT = {
  mann: { hell: 'young_caucasian_male', mittel: 'young_asian_male', dunkel: 'young_african_male' },
  frau: { hell: 'young_asian_female', mittel: 'young_caucasian_female2', dunkel: 'young_african_female' },
};
const BEWEGUNGEN = { Idle: 'idle', Walk: 'walk', Run: 'run', 'Walk backwards': 'zurueck', 'Strafe left': 'links', 'Strafe right': 'rechts', Cheer: 'jubel' };
const BEWEGUNG_IDS = 'idle,walk,run,walk_back,strafe_left,strafe_right,cheer';

/**
 * Material der Rohfigur → Rolle. Der Lader färbt nach Rolle: haut, haar, braue, hemd, hose, akzent; `fest` bleibt, wie es ist.
 * `null` wird weggelassen (Zähne und Zunge: der Mund ist zu; Rückennummer; Ringel der Kniestrümpfe).
 */
const ROLLEN = [
  [/^Skin$/, 'haut'], [/^Mouth$/, 'mund'], [/^Eyes$/, 'fest'], [/^Eyebrows$/, 'braue'], [/^Eyelashes$/, 'fest'],
  [/^(Teeth|Tongue|Skin details|Jersey number.*|Sports sock bands|Loose shorts white drawstring)$/, null],
  [/collar and cuffs$/, 'akzent'], [/^(Football shirt|Techwear jacket)/, 'hemd'],
  [/^(Loose shorts|Suit trousers|Fitted mini skirt)/, 'hose'],
  [/^Sneaker/, 'fest'], [/^Sports socks$/, 'fest'], [/^Hair$/, 'haar'],
];
/** Dreiecke sparen, wo man es nicht sieht: Anteil der Dreiecke, der bleibt */
const VEREINFACHEN = [[/^Sneaker laces$/, 0.3], [/^Sneaker/, 0.45], [/^Fitted mini skirt/, 0.4], [/^Hair$/, 0.8]];
/** Texturen: größte Kante und WebP-Güte je Art */
const TEXTUR = { haut: [1024, 84], rau: [256, 80], stoff: [256, 80], normal: [512, 88], haar: [512, 82], klein: [256, 82] };
/** Socken enden so weit über dem Knöchelgelenk (Meter): aus Kniestrümpfen werden Sportsocken */
const SOCKE_UEBER_KNOECHEL = 0.085;

const io = new NodeIO().registerExtensions([KHRMeshQuantization]);
const log = (...a) => console.log(...a);

// ---------- 1. Rohfiguren exportieren ----------
function figurDatei(geschlecht, name, mehr) {
  const j = JSON.parse(fs.readFileSync(path.join(HIER, `${geschlecht}.json`), 'utf8'));
  Object.assign(j.params, mehr, { name });
  // jedes getragene Stück in reinem Weiß, einfarbig
  for (const g of [j.params.top, j.params.bottom, ...(j.params.accessories ?? [])]) if (g && g !== 'none') j.params.garmentStyles[g] = { pattern: 'solid', color: '#ffffff', color2: '#ffffff' };
  const p = path.join(ARBEIT, 'figuren', `${name}.json`);
  fs.writeFileSync(p, JSON.stringify(j));
  return p;
}
function ara(dateien, aus, bewegungen) {
  const args = [...ARA3D.slice(1), 'export', ...dateien.flatMap((d) => ['--params', d]), ...(bewegungen ? ['--animations', BEWEGUNG_IDS] : ['--no-animations']), '--out', aus];
  const r = spawnSync(ARA3D[0], args, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', env: { ...process.env, ARA3D_TELEMETRY: '0' } });
  if (r.status !== 0) throw new Error(`ara3d ist gescheitert (${r.status}): ${r.stdout?.slice(-400)}`);
}
function exportieren() {
  fs.rmSync(ARBEIT, { recursive: true, force: true });
  fs.mkdirSync(path.join(ARBEIT, 'figuren'), { recursive: true });
  const ohne = [], mit = [];
  for (const g of GESCHLECHTER) {
    mit.push(figurDatei(g, `${g}-basis`, {}));
    for (const [ton, skin] of Object.entries(HAUT[g])) ohne.push(figurDatei(g, `${g}-haut-${ton}`, { skin }));
    for (const [t, d] of Object.entries(TEILE)) if (!d.nur || d.nur === g) ohne.push(figurDatei(g, `${g}-${t}`, Object.fromEntries(Object.entries(d).filter(([k]) => ['top', 'bottom', 'accessories'].includes(k)))));
    for (const [f, hair] of Object.entries(FRISUREN[g])) ohne.push(figurDatei(g, `${g}-haar-${f}`, { hair }));
  }
  log(`ara3d: ${mit.length} Figuren mit Bewegungen, ${ohne.length} ohne …`);
  ara(mit, path.join(ARBEIT, 'roh'), true);
  ara(ohne, path.join(ARBEIT, 'roh'), false);
}

// ---------- 2. Rohfiguren lesen ----------
/** liest eine Rohfigur: Skelett und je Material ein Teil mit eigenen, dichten Eckpunktlisten */
async function lesen(name) {
  const doc = await io.read(path.join(ARBEIT, 'roh', `${name}.glb`)), wurzel = doc.getRoot();
  const skin = wurzel.listSkins()[0], gelenke = skin.listJoints();
  const teile = [];
  for (const mesh of wurzel.listMeshes()) for (const p of mesh.listPrimitives()) {
    const m = p.getMaterial(), idx = p.getIndices().getArray();
    const A = (s) => p.getAttribute(s), pos = A('POSITION'), nor = A('NORMAL'), uv = A('TEXCOORD_0'), jo = A('JOINTS_0'), we = A('WEIGHTS_0');
    const neu = new Map(), alt = [];
    const I = new Uint32Array(idx.length);
    for (let i = 0; i < idx.length; i++) { let n = neu.get(idx[i]); if (n === undefined) { n = alt.length; neu.set(idx[i], n); alt.push(idx[i]); } I[i] = n; }
    const hol = (acc, k) => { const a = acc.getArray(), o = new Float32Array(alt.length * k), norm = acc.getNormalized(); for (let i = 0; i < alt.length; i++) for (let c = 0; c < k; c++) o[i * k + c] = a[alt[i] * k + c]; if (norm) throw new Error('unerwartet: normalisierte Rohdaten'); return o; };
    const tex = (t) => (t ? { name: t.getName(), bild: t.getImage() } : null);
    teile.push({
      name: m.getName(), idx: I, pos: hol(pos, 3), nor: hol(nor, 3), uv: hol(uv, 2), jo: hol(jo, 4), we: hol(we, 4),
      mat: { farbe: m.getBaseColorFactor(), rau: m.getRoughnessFactor(), metall: m.getMetallicFactor(), alpha: m.getAlphaMode(), schwelle: m.getAlphaCutoff(), doppelt: m.getDoubleSided(), bild: tex(m.getBaseColorTexture()), normal: tex(m.getNormalTexture()), rauBild: tex(m.getMetallicRoughnessTexture()) },
    });
  }
  return { doc, teile, gelenke, ibm: skin.getInverseBindMatrices().getArray(), szene: wurzel.listScenes()[0] };
}
const rolleVon = (name) => { for (const [re, r] of ROLLEN) if (re.test(name)) return r; throw new Error(`Unbekanntes Material „${name}“ – ROLLEN ergänzen`); };
/** Schlüssel eines Dreiecks aus den Lagen seiner Ecken (auf 0,05 mm): dieselbe Hautfläche in zwei Rohfiguren */
function flaechenSchluessel(t) {
  const k = (i) => `${Math.round(t.pos[i * 3] * 2e4)},${Math.round(t.pos[i * 3 + 1] * 2e4)},${Math.round(t.pos[i * 3 + 2] * 2e4)}`;
  const aus = [];
  for (let i = 0; i < t.idx.length; i += 3) aus.push([k(t.idx[i]), k(t.idx[i + 1]), k(t.idx[i + 2])].sort().join('|'));
  return aus;
}
/** behält nur die Dreiecke, für die `behalten(nr)` gilt, und wirft unbenutzte Ecken weg */
function auswahl(t, behalten, reihenfolge) {
  const n = t.idx.length / 3, nrn = reihenfolge ?? [...Array(n).keys()].filter(behalten);
  const neu = new Map(), alt = [], I = new Uint32Array(nrn.length * 3);
  nrn.forEach((f, j) => { for (let c = 0; c < 3; c++) { const v = t.idx[f * 3 + c]; let m = neu.get(v); if (m === undefined) { m = alt.length; neu.set(v, m); alt.push(v); } I[j * 3 + c] = m; } });
  const hol = (a, k) => { const o = new Float32Array(alt.length * k); for (let i = 0; i < alt.length; i++) for (let c = 0; c < k; c++) o[i * k + c] = a[alt[i] * k + c]; return o; };
  return { ...t, idx: I, pos: hol(t.pos, 3), nor: hol(t.nor, 3), uv: hol(t.uv, 2), jo: hol(t.jo, 4), we: hol(t.we, 4) };
}
/** fügt Teile mit gleichem Material zu einem zusammen */
function verbinden(liste) {
  const n = liste.reduce((s, t) => s + t.pos.length / 3, 0), kat = (f, k) => { const o = new Float32Array(n * k); let ab = 0; for (const t of liste) { o.set(t[f], ab); ab += t[f].length; } return o; };
  const I = new Uint32Array(liste.reduce((s, t) => s + t.idx.length, 0)); let ab = 0, ecke = 0;
  for (const t of liste) { for (let i = 0; i < t.idx.length; i++) I[ab + i] = t.idx[i] + ecke; ab += t.idx.length; ecke += t.pos.length / 3; }
  return { ...liste[0], idx: I, pos: kat('pos', 3), nor: kat('nor', 3), uv: kat('uv', 2), jo: kat('jo', 4), we: kat('we', 4) };
}
function vereinfachen(t) {
  const regel = VEREINFACHEN.find(([re]) => re.test(t.name));
  if (!regel) return t;
  const ziel = Math.floor(t.idx.length / 3 * regel[1]) * 3;
  const [I] = MeshoptSimplifier.simplify(t.idx, t.pos, 3, ziel, 0.01, ['LockBorder']);
  const u = { ...t, idx: I };
  return auswahl(u, () => true);
}

/**
 * Glättet ein Netz dort, wo `gewicht(x, y, z)` > 0 ist: Jede Ecke rückt auf den flächengewichteten Mittelwert ihrer Umgebung
 * (Gauß, `sigma` Meter; Ecken gleicher Lage gelten als eine), die Normalen werden dort neu gerechnet.
 * Nimmt dem eng anliegenden Stoff die Abdrücke des Körpers darunter.
 */
function glaetten(t, gewicht, sigma = 0.028) {
  const n = t.pos.length / 3, nr = new Int32Array(n), map = new Map(), P = [];
  for (let i = 0; i < n; i++) { const k = `${Math.round(t.pos[i * 3] * 2e4)},${Math.round(t.pos[i * 3 + 1] * 2e4)},${Math.round(t.pos[i * 3 + 2] * 2e4)}`; let m = map.get(k); if (m === undefined) { m = P.length / 3; map.set(k, m); P.push(t.pos[i * 3], t.pos[i * 3 + 1], t.pos[i * 3 + 2]); } nr[i] = m; }
  const m = P.length / 3, w = new Float32Array(m), flaeche = new Float64Array(m), kreuz = (a, b, c) => { const e = (i, j, k) => P[j * 3 + k] - P[i * 3 + k]; return [e(a, b, 1) * e(a, c, 2) - e(a, b, 2) * e(a, c, 1), e(a, b, 2) * e(a, c, 0) - e(a, b, 0) * e(a, c, 2), e(a, b, 0) * e(a, c, 1) - e(a, b, 1) * e(a, c, 0)]; };
  for (let i = 0; i < m; i++) w[i] = gewicht(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
  for (let f = 0; f < t.idx.length; f += 3) { const e = [nr[t.idx[f]], nr[t.idx[f + 1]], nr[t.idx[f + 2]]], k = kreuz(...e), a = Math.hypot(...k) / 6; for (const v of e) flaeche[v] += a; }
  const Q = P.slice();
  for (let i = 0; i < m; i++) if (w[i] > 0) {
    const s = [0, 0, 0]; let g = 0;
    for (let j = 0; j < m; j++) { const d2 = (P[j * 3] - P[i * 3]) ** 2 + (P[j * 3 + 1] - P[i * 3 + 1]) ** 2 + (P[j * 3 + 2] - P[i * 3 + 2]) ** 2; if (d2 > 9 * sigma * sigma) continue; const k = flaeche[j] * Math.exp(-d2 / (2 * sigma * sigma)); g += k; for (let c = 0; c < 3; c++) s[c] += k * P[j * 3 + c]; }
    if (g > 0) for (let c = 0; c < 3; c++) Q[i * 3 + c] = P[i * 3 + c] + w[i] * (s[c] / g - P[i * 3 + c]);
  }
  for (let i = 0; i < P.length; i++) P[i] = Q[i];
  const N = new Float64Array(m * 3);
  for (let f = 0; f < t.idx.length; f += 3) { const e = [nr[t.idx[f]], nr[t.idx[f + 1]], nr[t.idx[f + 2]]], k = kreuz(...e); for (const v of e) for (let c = 0; c < 3; c++) N[v * 3 + c] += k[c]; }
  const pos = t.pos.slice(), nor = t.nor.slice();
  for (let i = 0; i < n; i++) { const j = nr[i]; if (w[j] <= 0) continue; const l = Math.hypot(N[j * 3], N[j * 3 + 1], N[j * 3 + 2]) || 1; for (let c = 0; c < 3; c++) { pos[i * 3 + c] = P[j * 3 + c]; nor[i * 3 + c] = t.nor[i * 3 + c] * (1 - w[j]) + N[j * 3 + c] / l * w[j]; } const k = Math.hypot(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]) || 1; for (let c = 0; c < 3; c++) nor[i * 3 + c] /= k; }
  return { ...t, pos, nor };
}
const stufe = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/**
 * Saum eines Oberteils: unten etwas länger und weiter, damit es über den Bund von Hose oder Rock fällt statt hineinzuschneiden.
 * Betrifft nur den Rumpf (Ecken, die an Hüfte oder Wirbelsäule hängen), nicht die Ärmel. Gibt die neue Saumhöhe zurück.
 */
function saum(liste, rumpf, { runter, weiten }, hoehe = 0.13) {
  const haupt = (t, v) => { let b = 0; for (let c = 1; c < 4; c++) if (t.we[v * 4 + c] > t.we[v * 4 + b]) b = c; return t.jo[v * 4 + b]; };
  let unten = 1e9; for (const t of liste) for (let v = 0; v < t.pos.length / 3; v++) if (rumpf.has(haupt(t, v))) unten = Math.min(unten, t.pos[v * 3 + 1]);
  let sx = 0, sz = 0, n = 0; for (const t of liste) for (let v = 0; v < t.pos.length / 3; v++) if (rumpf.has(haupt(t, v)) && t.pos[v * 3 + 1] < unten + hoehe) { sx += t.pos[v * 3]; sz += t.pos[v * 3 + 2]; n++; }
  const cx = sx / n, cz = sz / n;
  const neu = liste.map((t) => { const pos = t.pos.slice(); for (let v = 0; v < pos.length / 3; v++) if (rumpf.has(haupt(t, v))) { const k = stufe(unten + hoehe, unten, pos[v * 3 + 1]); pos[v * 3 + 1] -= runter * k; pos[v * 3] = cx + (pos[v * 3] - cx) * (1 + weiten * k); pos[v * 3 + 2] = cz + (pos[v * 3 + 2] - cz) * (1 + weiten * k); } return { ...t, pos }; });
  return { teile: neu, unten: unten - runter };
}
/** Bund eines Unterteils: oberhalb von `ab` etwas enger, damit er unter dem Saum des Oberteils bleibt */
function bundEnger(liste, ab, anteil = 0.07) {
  let sx = 0, sz = 0, n = 0; for (const t of liste) for (let i = 0; i < t.pos.length; i += 3) if (t.pos[i + 1] > ab) { sx += t.pos[i]; sz += t.pos[i + 2]; n++; }
  if (!n) return liste;
  const cx = sx / n, cz = sz / n;
  return liste.map((t) => { const pos = t.pos.slice(); for (let i = 0; i < pos.length; i += 3) { const f = 1 - anteil * stufe(ab, ab + 0.03, pos[i + 1]); pos[i] = cx + (pos[i] - cx) * f; pos[i + 2] = cz + (pos[i + 2] - cz) * f; } return { ...t, pos }; });
}
/** ordnet die Dreiecke nach „verdeckt von“ (Bitmaske je Dreieck) und hängt die Bereiche für den Lader an */
function mitBereichen(t, maske, namen, behalten = () => true) {
  const folge = [...Array(t.idx.length / 3).keys()].filter(behalten).sort((a, b) => maske[a] - maske[b] || a - b), bereiche = [];
  folge.forEach((f, i) => { const l = bereiche[bereiche.length - 1]; if (l && l.maske === maske[f]) l.n += 3; else bereiche.push({ maske: maske[f], ab: i * 3, n: 3 }); });
  return { ...auswahl(t, null, folge), extras: { bereiche: bereiche.map((b) => ({ ab: b.ab, n: b.n, unter: namen.filter((_, i) => b.maske & (1 << i)) })) } };
}
/** Rock ausstellen: unterhalb der Hüfte nach außen weiten, am Saum um `anteil` */
function ausstellen(liste, anteil) {
  let oben = -1e9, unten = 1e9, sx = 0, sz = 0, n = 0;
  for (const t of liste) for (let i = 0; i < t.pos.length; i += 3) { oben = Math.max(oben, t.pos[i + 1]); unten = Math.min(unten, t.pos[i + 1]); sx += t.pos[i]; sz += t.pos[i + 2]; n++; }
  const cx = sx / n, cz = sz / n;
  return liste.map((t) => { const pos = t.pos.slice(); for (let i = 0; i < pos.length; i += 3) { const f = 1 + anteil * stufe(oben - 0.06, unten, pos[i + 1]); pos[i] = cx + (pos[i] - cx) * f; pos[i + 2] = cz + (pos[i + 2] - cz) * f; } return { ...t, pos }; });
}

// ---------- 3. Texturen ----------
const texturen = new Map(); // Prüfsumme der Quelle + Art → Dateiname
const texturNamen = new Set();
async function textur(quelle, art, wunsch, wandeln) {
  const schluessel = `${crypto.createHash('sha1').update(quelle).digest('hex')}:${art}`;
  if (texturen.has(schluessel)) return texturen.get(schluessel);
  let name = wunsch; for (let i = 2; texturNamen.has(name); i++) name = `${wunsch}${i}`;
  texturNamen.add(name);
  const [kante, guete] = TEXTUR[art];
  let bild = sharp(quelle).resize(kante, kante, { fit: 'inside', withoutEnlargement: true });
  if (wandeln) { const { data, info } = await bild.ensureAlpha().raw().toBuffer({ resolveWithObject: true }); wandeln(data); bild = sharp(data, { raw: info }); }
  const aus = await bild.webp({ quality: guete, alphaQuality: 90, effort: 6, ...(art === 'normal' ? { smartSubsample: false } : {}) }).toBuffer();
  fs.writeFileSync(path.join(ZIEL, 'tex', `${name}.webp`), aus);
  texturen.set(schluessel, name);
  return name;
}
/**
 * Haare: Graustufen um eine mittlere Helligkeit – die Haarfarbe multipliziert der Lader hinein. Große Helligkeitsunterschiede
 * (dunkle Flecken mancher Vorlagen) werden gestaucht, die Zeichnung der Strähnen bleibt.
 */
function haarNeutral(d) {
  let s = 0, g = 0;
  for (let i = 0; i < d.length; i += 4) { const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2], a = d[i + 3] / 255; s += Math.log(l + 4) * a; g += a; }
  const mitte = Math.exp(s / Math.max(1, g));
  for (let i = 0; i < d.length; i += 4) { const l = Math.min(255, 170 * ((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] + 4) / mitte) ** 0.4); d[i] = d[i + 1] = d[i + 2] = l; }
}
/** Brauen: weiße Striche mit der alten Deckung, damit sie die Haarfarbe annehmen */
function braueNeutral(d) { for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255; }
/** mittlere Farbe einer Hauttextur dort, wo die Haut zu sehen ist (an den Ecken `uv` gemessen, linear gemittelt, als sRGB) */
async function mittlereFarbe(quelle, uv) {
  const K = 512, { data } = await sharp(quelle).resize(K, K, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }, srgb = (c) => Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
  const s = [0, 0, 0];
  for (let i = 0; i < uv.length; i += 2) { const o = (Math.min(K - 1, Math.floor(uv[i + 1] * K)) * K + Math.min(K - 1, Math.floor(uv[i] * K))) * 3; for (let c = 0; c < 3; c++) s[c] += lin(data[o + c]); }
  return '#' + s.map((x) => srgb(x / (uv.length / 2)).toString(16).padStart(2, '0')).join('');
}
/** Dateiname einer Textur nach dem Material, das sie zuerst trägt (gleiche Bilder werden nur einmal abgelegt) */
const TEXTUR_NAMEN = [[/^Sneaker/, 'schuh'], [/^Suit trousers/, 'hose'], [/^(Sports socks|Football shirt|Techwear jacket|Loose shorts|Fitted mini skirt)/, 'stoff'], [/^Eyes$/, 'augen'], [/^Eyebrows$/, 'brauen'], [/^Eyelashes$/, 'wimpern'], [/^Hair$/, 'haar']];
const texturName = (material) => TEXTUR_NAMEN.find(([re]) => re.test(material))?.[1] ?? kurz(material);
const kurz = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---------- 4. Laufzeitdatei schreiben ----------
/** neue Datei mit dem Skelett der Basisfigur; `teile` werden Netze an diesem Skelett */
async function schreiben(datei, basis, teile, bewegungen) {
  const doc = new Document(); const puffer = doc.createBuffer();
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  const szene = doc.createScene('Figur'), paar = new Map();
  const kopie = (n) => { const k = doc.createNode(n.getName()).setTranslation(n.getTranslation()).setRotation(n.getRotation()).setScale(n.getScale()); paar.set(n, k); for (const c of n.listChildren()) if (!c.getMesh()) k.addChild(kopie(c)); return k; };
  for (const n of basis.szene.listChildren()) if (!n.getMesh()) szene.addChild(kopie(n));
  const skin = doc.createSkin('Skelett');
  for (const g of basis.gelenke) skin.addJoint(paar.get(g));
  skin.setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(new Float32Array(basis.ibm)).setBuffer(puffer));
  for (const t of teile) {
    const n = t.pos.length / 3;
    // Normalen als Bytes, Gewichte als Bytes mit Summe 255, Gelenke als Bytes; Lagen bleiben Gleitkommazahlen
    const nor = new Int8Array(n * 3); for (let i = 0; i < n * 3; i++) nor[i] = Math.round(Math.max(-1, Math.min(1, t.nor[i])) * 127);
    const jo = new Uint8Array(n * 4), we = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      let s = 0; for (let c = 0; c < 4; c++) s += t.we[i * 4 + c];
      const w = [0, 1, 2, 3].map((c) => Math.round(t.we[i * 4 + c] / (s || 1) * 255)); let rest = 255 - w.reduce((a, b) => a + b, 0);
      const gr = w.indexOf(Math.max(...w)); w[gr] += rest;
      for (let c = 0; c < 4; c++) { we[i * 4 + c] = w[c]; jo[i * 4 + c] = w[c] ? t.jo[i * 4 + c] : 0; }
    }
    let uvBereich = true; for (let i = 0; i < n * 2; i++) if (t.uv[i] < 0 || t.uv[i] > 1) { uvBereich = false; break; }
    const uv = uvBereich ? Uint16Array.from(t.uv, (x) => Math.round(x * 65535)) : t.uv;
    const A = (typ, arr, norm = false) => doc.createAccessor().setType(typ).setArray(arr).setNormalized(norm).setBuffer(puffer);
    const mat = doc.createMaterial(t.name).setBaseColorFactor(t.mat.farbe).setRoughnessFactor(t.mat.rau).setMetallicFactor(t.mat.metall).setAlphaMode(t.mat.alpha).setAlphaCutoff(t.mat.schwelle).setDoubleSided(t.mat.doppelt)
      .setExtras({ rolle: t.rolle, ...(t.tex ?? {}) });
    const prim = doc.createPrimitive().setMaterial(mat).setIndices(A('SCALAR', n > 65535 ? t.idx : Uint16Array.from(t.idx)))
      .setAttribute('POSITION', A('VEC3', t.pos)).setAttribute('NORMAL', A('VEC3', nor, true)).setAttribute('TEXCOORD_0', A('VEC2', uv, uvBereich))
      .setAttribute('JOINTS_0', A('VEC4', jo)).setAttribute('WEIGHTS_0', A('VEC4', we, true));
    szene.addChild(doc.createNode(t.knoten ?? kurz(t.name)).setMesh(doc.createMesh(t.name).addPrimitive(prim)).setSkin(skin).setExtras(t.extras ?? {}));
  }
  if (bewegungen) for (const a of basis.doc.getRoot().listAnimations()) {
    const name = BEWEGUNGEN[a.getName()]; if (!name) continue;
    const neu = doc.createAnimation(name); const zeiten = new Map();
    for (const k of a.listChannels()) {
      const s = k.getSampler(), ein = s.getInput().getArray(), aus = s.getOutput().getArray(), pfad = k.getTargetPath(), b = pfad === 'rotation' ? 4 : 3, ziel = paar.get(k.getTargetNode());
      if (!ziel) continue;
      // ruhende Spur: ein Schlüsselbild genügt
      let ruht = true; for (let i = b; i < aus.length && ruht; i++) if (Math.abs(aus[i] - aus[i % b]) > 1e-4) ruht = false;
      const t = ruht ? new Float32Array([0]) : ein, w = ruht ? aus.slice(0, b) : aus;
      const zs = ruht ? 'ruht' : `${ein.length}:${ein[ein.length - 1]}`;
      if (!zeiten.has(zs)) zeiten.set(zs, doc.createAccessor().setType('SCALAR').setArray(new Float32Array(t)).setBuffer(puffer));
      // Drehungen als 16-Bit-Zahlen (normalisiert), Verschiebung der Hüfte als Gleitkommazahlen
      const werte = pfad === 'rotation' ? doc.createAccessor().setType('VEC4').setArray(Int16Array.from(w, (x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767))).setNormalized(true).setBuffer(puffer)
        : doc.createAccessor().setType('VEC3').setArray(new Float32Array(w)).setBuffer(puffer);
      const sampler = doc.createAnimationSampler().setInput(zeiten.get(zs)).setOutput(werte).setInterpolation('LINEAR');
      neu.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(ziel).setTargetPath(pfad).setSampler(sampler));
    }
  }
  const bytes = await io.writeBinary(doc);
  fs.writeFileSync(path.join(ZIEL, datei), bytes);
  const dreiecke = teile.reduce((s, t) => s + t.idx.length / 3, 0), ecken = teile.reduce((s, t) => s + t.pos.length / 3, 0);
  log(`  ${datei.padEnd(28)} ${String(Math.round(bytes.length / 1024)).padStart(5)} kB  ${String(dreiecke).padStart(6)} Dreiecke  ${String(ecken).padStart(6)} Ecken`);
  return { datei, bytes: bytes.length, dreiecke };
}

/** Teile einer Rohfigur für die Laufzeit: Rollen, Texturen, gleiche Materialien verbunden, vereinfacht */
async function aufbereiten(teile, texName) {
  const aus = [];
  for (const t of teile) {
    const rolle = rolleVon(t.name); if (!rolle) continue;
    const tex = {}, m = t.mat, art = rolle === 'haut' || rolle === 'mund' ? null : rolle === 'haar' ? 'haar' : /^(Eye|Eyebrows|Eyelashes)/.test(t.name) ? 'klein' : 'stoff';
    if (m.bild && art) tex.bild = await textur(m.bild.bild, art, texName?.(t) ?? texturName(t.name), rolle === 'haar' ? haarNeutral : rolle === 'braue' ? braueNeutral : null);
    if (m.normal) tex.normal = await textur(m.normal.bild, 'normal', `${texturName(t.name)}-n`);
    if (m.rauBild) tex.rau = await textur(m.rauBild.bild, 'rau', 'haut-rau');
    // einfarbige, gefärbte Teile: reines Weiß, die Farbe kommt vom Lader
    const farbe = ['hemd', 'hose', 'akzent', 'haar', 'braue', 'haut'].includes(rolle) ? [1, 1, 1, m.farbe[3]] : m.farbe;
    aus.push({ ...t, rolle, tex, mat: { ...m, farbe } });
  }
  const gruppen = new Map();
  for (const t of aus) { const k = JSON.stringify([t.rolle, t.tex, t.mat.farbe, t.mat.rau, t.mat.metall, t.mat.alpha, t.mat.doppelt]); (gruppen.get(k) ?? gruppen.set(k, []).get(k)).push(t); }
  return [...gruppen.values()].map((g) => vereinfachen(g.length > 1 ? verbinden(g) : g[0]));
}

/** Stirnband: ein Ring, der sich um Kopf und kurze Haare legt, vorn etwas höher als hinten; hängt allein am Kopf */
function stirnband(haut, haar, basis) {
  const kopf = basis.gelenke.findIndex((g) => g.getName() === 'Head');
  let oben = -1e9; for (let i = 1; i < haut.pos.length; i += 3) oben = Math.max(oben, haut.pos[i]);
  const mitteY = oben - 0.078, breite = 0.028, N = 56;
  // Achse: Schwerpunkt der Kopfhaut in Bandhöhe
  let sx = 0, sz = 0, sn = 0; for (let i = 0; i < haut.pos.length; i += 3) if (Math.abs(haut.pos[i + 1] - mitteY) < 0.03) { sx += haut.pos[i]; sz += haut.pos[i + 2]; sn++; }
  const cx = sx / sn, cz = sz / sn;
  const hoehe = (w) => mitteY + 0.012 * Math.cos(w);
  const radius = new Float32Array(N);
  for (const t of [haut, haar]) for (let i = 0; i < t.pos.length; i += 3) {
    const dx = t.pos[i] - cx, dz = t.pos[i + 2] - cz, w = Math.atan2(dx, dz), r = Math.hypot(dx, dz);
    for (let k = 0; k < N; k++) { const wk = k / N * Math.PI * 2 - Math.PI; let d = Math.abs(w - wk); if (d > Math.PI) d = 2 * Math.PI - d; if (d < 0.3 && Math.abs(t.pos[i + 1] - hoehe(wk)) < breite / 2 + 0.02) radius[k] = Math.max(radius[k], r); }
  }
  const pos = [], nor = [], uv = [], idx = [], profil = [[-0.5, 0.003], [-0.25, 0.0055], [0.25, 0.0055], [0.5, 0.003]];
  for (let k = 0; k <= N; k++) {
    const kk = k % N, w = kk / N * Math.PI * 2 - Math.PI, r = (radius[(kk + N - 1) % N] + 2 * radius[kk] + radius[(kk + 1) % N]) / 4;
    profil.forEach(([v, d], j) => { const rr = Math.max(r, radius[kk]) + d; pos.push(cx + Math.sin(w) * rr, hoehe(w) + v * breite, cz + Math.cos(w) * rr); nor.push(Math.sin(w), 0, Math.cos(w)); uv.push(k / N, j / 3); });
    if (k < N) for (let j = 0; j < 3; j++) { const a = k * 4 + j, b = a + 4; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  }
  const n = pos.length / 3, jo = new Float32Array(n * 4), we = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { jo[i * 4] = kopf; we[i * 4] = 1; }
  return { name: 'Stirnband', rolle: 'akzent', tex: {}, idx: Uint32Array.from(idx), pos: Float32Array.from(pos), nor: Float32Array.from(nor), uv: Float32Array.from(uv), jo, we, mat: { farbe: [1, 1, 1, 1], rau: 0.9, metall: 0, alpha: 'OPAQUE', schwelle: 0.5, doppelt: true } };
}

// ---------- Ablauf ----------
async function bauen() {
  await MeshoptSimplifier.ready;
  // nur die eigenen Laufzeitdateien ersetzen
  for (const f of fs.existsSync(ZIEL) ? fs.readdirSync(ZIEL) : []) if (/\.(glb|json)$/.test(f)) fs.rmSync(path.join(ZIEL, f));
  fs.rmSync(path.join(ZIEL, 'tex'), { recursive: true, force: true });
  fs.mkdirSync(path.join(ZIEL, 'tex'), { recursive: true });
  const verzeichnis = { quelle: 'ara3d 0.34.0 (MakeHuman, CC0)', hoehe: {}, haut: {}, frisuren: {}, teile: {} };
  const bericht = [];
  for (const g of GESCHLECHTER) {
    log(g);
    const basis = await lesen(`${g}-basis`);
    const gleichesSkelett = (r, n) => { if (r.gelenke.length !== basis.gelenke.length || r.gelenke.some((x, i) => x.getName() !== basis.gelenke[i].getName())) throw new Error(`${n}: anderes Skelett`); for (let i = 0; i < r.ibm.length; i++) if (Math.abs(r.ibm[i] - basis.ibm[i]) > 1e-4) throw new Error(`${n}: andere Ruhelage`); };
    const haut = basis.teile.find((t) => t.name === 'Skin'), schluessel = flaechenSchluessel(haut), nFl = schluessel.length;
    // Welche Hautflächen verdeckt welches Kleidungsstück? (Die Rohfigur lässt sie weg.)
    const namen = Object.keys(TEILE).filter((t) => !TEILE[t].nur || TEILE[t].nur === g), roh = {}, verdeckt = new Uint16Array(nFl);
    for (const [bit, t] of namen.entries()) {
      roh[t] = await lesen(`${g}-${t}`); gleichesSkelett(roh[t], t);
      const da = new Set(flaechenSchluessel(roh[t].teile.find((x) => x.name === 'Skin')));
      let fremd = 0; const alle = new Set(schluessel); for (const k of da) if (!alle.has(k)) fremd++;
      if (fremd > 40) throw new Error(`${g}-${t}: ${fremd} Hautflächen passen nicht zur Basisfigur`);
      for (let f = 0; f < nFl; f++) if (!da.has(schluessel[f])) verdeckt[f] |= 1 << bit;
      if (TEILE[t].hautDarunterWeg) {
        // enger Rock: auch die Haut der Oberschenkel darunter weglassen, sonst sticht sie beim Laufen durch
        let oben = -1e9, unten = 1e9; for (const x of roh[t].teile) if (!basis.teile.some((b) => b.name === x.name)) for (let i = 1; i < x.pos.length; i += 3) { oben = Math.max(oben, x.pos[i]); unten = Math.min(unten, x.pos[i]); }
        const beine = new Set(['Hips', 'LeftUpLeg', 'RightUpLeg', 'Spine'].map((k) => basis.gelenke.findIndex((x) => x.getName() === k)));
        const haupt = (v) => { let b = 0; for (let c = 1; c < 4; c++) if (haut.we[v * 4 + c] > haut.we[v * 4 + b]) b = c; return haut.jo[v * 4 + b]; };
        for (let f = 0; f < nFl; f++) { const e = [0, 1, 2].map((c) => haut.idx[f * 3 + c]); if (e.every((v) => haut.pos[v * 3 + 1] > unten + 0.03 && haut.pos[v * 3 + 1] < oben && beine.has(haupt(v)))) verdeckt[f] |= 1 << bit; }
      }
    }
    // Gürtelzone: zwischen den Säumen der Oberteile liegt immer Stoff (Oberteil oder Bund) – die Haut dort entfällt unter jedem Unterteil
    {
      const nrVon = (k) => basis.gelenke.findIndex((x) => x.getName() === k), zone = new Set(['Hips', 'Spine', 'Spine1', 'Spine2', 'LeftUpLeg', 'RightUpLeg'].map(nrVon)), rumpfNr = new Set(['Hips', 'Spine', 'Spine1', 'Spine2'].map(nrVon));
      const haupt = (t, v) => { let b = 0; for (let c = 1; c < 4; c++) if (t.we[v * 4 + c] > t.we[v * 4 + b]) b = c; return t.jo[v * 4 + b]; };
      const saeume = namen.filter((t) => TEILE[t].top).map((t) => { let u = 1e9; for (const x of roh[t].teile) if (!basis.teile.some((b) => b.name === x.name)) for (let v = 0; v < x.pos.length / 3; v++) if (rumpfNr.has(haupt(x, v))) u = Math.min(u, x.pos[v * 3 + 1]); return u; });
      const von = Math.min(...saeume) - 0.03, bis = Math.max(...saeume) + 0.03, bits = namen.reduce((m, t, i) => (TEILE[t].bottom ? m | (1 << i) : m), 0);
      for (let f = 0; f < nFl; f++) if ([0, 1, 2].every((c) => { const v = haut.idx[f * 3 + c], y = haut.pos[v * 3 + 1]; return y > von && y < bis && zone.has(haupt(haut, v)); })) verdeckt[f] |= bits;
    }
    const ort = (k) => basis.gelenke.find((x) => x.getName() === k).getWorldTranslation();
    const brust = (x, y, z) => stufe(ort('Spine2')[1] - 0.05, ort('Spine2')[1] - 0.01, y) * (1 - stufe(ort('Neck')[1] - 0.09, ort('Neck')[1] - 0.05, y)) * stufe(ort('Spine2')[2], ort('Spine2')[2] + 0.04, z) * (1 - stufe(0.13, 0.17, Math.abs(x)));
    // Socken kürzen: nur der Teil knapp über dem Knöchel bleibt, die Haut darüber ist wieder zu sehen
    const knoechel = basis.gelenke.find((x) => x.getName() === 'LeftFoot').getWorldTranslation()[1], sockenOben = knoechel + SOCKE_UEBER_KNOECHEL, sBit = 1 << namen.indexOf('socken');
    const maxY = (t, f) => Math.max(t.pos[t.idx[f * 3] * 3 + 1], t.pos[t.idx[f * 3 + 1] * 3 + 1], t.pos[t.idx[f * 3 + 2] * 3 + 1]);
    const weg = new Uint8Array(nFl);
    for (let f = 0; f < nFl; f++) if (verdeckt[f] & sBit) { if (maxY(haut, f) < sockenOben) weg[f] = 1; verdeckt[f] &= ~sBit; }
    // Haut nach „verdeckt von“ ordnen: Der Lader zeichnet nur die Bereiche, die kein getragenes Stück verdeckt
    const hautTeil = { ...mitBereichen(haut, verdeckt, namen, (f) => !weg[f]), knoten: 'haut' };
    // Körperdatei: Haut, Gesicht, Schuhe, Socken, Bewegungen
    const socken = roh.socken.teile.filter((t) => t.name !== 'Skin' && !basis.teile.some((b) => b.name === t.name)).map((t) => auswahl(t, (f) => maxY(t, f) < sockenOben));
    const koerper = await aufbereiten([hautTeil, ...basis.teile.filter((t) => t.name !== 'Skin'), ...socken]);
    bericht.push(await schreiben(`${g}-koerper.glb`, basis, koerper, true));
    let oben = 0; for (let i = 1; i < haut.pos.length; i += 3) oben = Math.max(oben, haut.pos[i]);
    verzeichnis.hoehe[g] = Math.round(oben * 1000) / 1000;
    // Hauttexturen; ihre mittlere Farbe zählt dort, wo auch in Shirt und Shorts Haut zu sehen ist
    const sichtbar = auswahl(haut, (f) => !weg[f] && !verdeckt[f]);
    verzeichnis.haut[g] = [];
    for (const ton of Object.keys(HAUT[g])) {
      const r = await lesen(`${g}-haut-${ton}`), bild = r.teile.find((t) => t.name === 'Skin').mat.bild.bild;
      verzeichnis.haut[g].push({ datei: await textur(bild, 'haut', `haut-${g}-${ton}`), farbe: await mittlereFarbe(bild, sichtbar.uv) });
    }
    // Kleidungsstücke: erst die Oberteile (ihr Saum bestimmt, was vom Unterteil darunter verschwindet), dann die Unterteile
    verzeichnis.teile[g] = [];
    const rumpf = new Set(['Hips', 'Spine', 'Spine1', 'Spine2'].map((k) => basis.gelenke.findIndex((x) => x.getName() === k))), saumHoehe = {};
    const stuecke = namen.filter((t) => t !== 'socken'), oberteile = stuecke.filter((t) => TEILE[t].top);
    for (const t of [...oberteile, ...stuecke.filter((t) => !TEILE[t].top)]) {
      let eigen = roh[t].teile.filter((x) => !basis.teile.some((b) => b.name === x.name));
      if (TEILE[t].ausstellen) eigen = ausstellen(eigen, TEILE[t].ausstellen);
      let fertig = await aufbereiten(eigen);
      if (TEILE[t].brustGlaetten === g) fertig = fertig.map((x) => glaetten(x, brust));
      if (TEILE[t].saum) { const r = saum(fertig, rumpf, TEILE[t].saum); fertig = r.teile; saumHoehe[t] = r.unten; }
      // Unterteil: Bund enger; was über dem Saum eines Oberteils liegt, zeichnet der Lader unter diesem Oberteil nicht
      if (!TEILE[t].top) fertig = bundEnger(fertig, Math.min(...Object.values(saumHoehe)) - 0.01);
      if (!TEILE[t].top) fertig = fertig.map((x) => { const maske = new Uint16Array(x.idx.length / 3); for (let f = 0; f < maske.length; f++) oberteile.forEach((o, bit) => { if ([0, 1, 2].every((c) => x.pos[x.idx[f * 3 + c] * 3 + 1] > saumHoehe[o] + 0.006)) maske[f] |= 1 << bit; }); return mitBereichen(x, maske, oberteile); });
      bericht.push(await schreiben(`${g}-${t}.glb`, basis, fertig));
      verzeichnis.teile[g].push(t);
    }
    // Frisuren und Stirnband
    verzeichnis.frisuren[g] = [];
    for (const [f, quelle] of Object.entries(FRISUREN[g])) {
      const r = await lesen(`${g}-haar-${f}`); gleichesSkelett(r, f);
      const haar = await aufbereiten(r.teile.filter((t) => t.name === 'Hair'), () => `haar-${kurz(quelle)}`);
      bericht.push(await schreiben(`${g}-haar-${f}.glb`, basis, haar));
      verzeichnis.frisuren[g].push(f);
      if (f === 'kurz') bericht.push(await schreiben(`${g}-stirnband.glb`, basis, [stirnband(haut, haar[0], basis)]));
    }
  }
  fs.copyFileSync(path.join(HIER, 'LIZENZ.txt'), path.join(ZIEL, 'LIZENZ.txt'));
  fs.writeFileSync(path.join(ZIEL, 'figuren.json'), JSON.stringify(verzeichnis, null, 1) + '\n');
  let tex = 0; for (const f of fs.readdirSync(path.join(ZIEL, 'tex'))) { const n = fs.statSync(path.join(ZIEL, 'tex', f)).size; tex += n; log(`  tex/${f.padEnd(32)} ${String(Math.round(n / 1024)).padStart(5)} kB`); }
  const glb = bericht.reduce((s, b) => s + b.bytes, 0);
  log(`Summe: ${bericht.length} Modelldateien ${(glb / 1048576).toFixed(2)} MB, Texturen ${(tex / 1048576).toFixed(2)} MB, zusammen ${((glb + tex) / 1048576).toFixed(2)} MB`);
}

if (!OHNE_EXPORT) exportieren();
await bauen();
