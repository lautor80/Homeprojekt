import { absprung, bogen, netzAbstand, ort, schlagBogen, tempo, type Bogen, type Drall } from './flug';
import {
  abstand, andere, AUFSCHLAG, BREITE, klemme, LAENGE, LINIE, misch, netzHoehe, normal, phi, vz,
  type Belag, type Punkt2, type Punkt3, type Seite, type Zufall,
} from './platz';
import type { Treffen } from './grad';
import { bahnOrt, bahnTempo, laufZeit, werte, type Bahn, type Profil, type Werte } from './spieler';

/**
 * Tennissimulator – Taktikbewertung (das „Schachprogramm“ für Tennis).
 *
 * Jeder mögliche Schlag wird durchgerechnet: Wie sicher kommt er ins Feld? Wie weit muss der Gegner laufen? Was kann er
 * danach gegen deine Stellung spielen? Daraus folgt die Chance auf den Punkt. Dieselbe Rechnung steuert den Gegner,
 * bewertet deine Wahl und liefert dem Coach die Begründung. Ohne Zufall und ohne Browser – prüfbar in Tests.
 */
export type SchlagArt = 'topspin' | 'druck' | 'slice' | 'stopp' | 'lob';
export type AufschlagArt = 'gerade' | 'slice' | 'kick';
export const SCHLAGARTEN: Record<SchlagArt, { name: string; kurz: string; text: string }> = {
  topspin: { name: 'Topspin', kurz: 'sicher', text: 'Hoch übers Netz mit Vorwärtsdrall. Dein Arbeitsschlag.' },
  druck: { name: 'Druckschlag', kurz: 'schnell', text: 'Flach und schnell. Viel Druck, mehr Risiko.' },
  slice: { name: 'Slice', kurz: 'flach', text: 'Rückwärtsdrall, springt flach ab. Gut unter Druck und beim Vorrücken.' },
  stopp: { name: 'Stopp', kurz: 'kurz', text: 'Kurz hinters Netz, wenn der Gegner weit hinten steht.' },
  lob: { name: 'Lob', kurz: 'hoch', text: 'Hoch und lang. Verschafft Zeit oder überspielt den Netzspieler.' },
};
export const AUFSCHLAEGE: Record<AufschlagArt, { name: string; kurz: string; text: string }> = {
  gerade: { name: 'Gerade', kurz: 'schnell', text: 'Hartes Tempo, wenig Spielraum übers Netz.' },
  slice: { name: 'Slice', kurz: 'seitlich', text: 'Zieht nach außen weg, mittleres Risiko.' },
  kick: { name: 'Kick', kurz: 'sicher', text: 'Viel Drall, springt hoch ab. Der sichere zweite Aufschlag.' },
};

interface ArtWerte { schnitt: number; spin: number; sicher: number; streuung: number; drall: Drall }
const ART: Record<SchlagArt, ArtWerte> = {
  topspin: { schnitt: 20, spin: 1.3, sicher: 0.85, streuung: 1, drall: 'topspin' },
  druck: { schnitt: 27, spin: 1.12, sicher: 0.34, streuung: 1.5, drall: 'flach' },
  slice: { schnitt: 15, spin: 0.78, sicher: 0.42, streuung: 0.92, drall: 'slice' },
  stopp: { schnitt: 7, spin: 0.85, sicher: 0.35, streuung: 0.8, drall: 'stopp' },
  lob: { schnitt: 9.4, spin: 1.1, sicher: 3.2, streuung: 1.25, drall: 'lob' },
};
const AUF: Record<AufschlagArt, ArtWerte> = {
  gerade: { schnitt: 36, spin: 1.1, sicher: 0.1, streuung: 1.15, drall: 'flach' },
  slice: { schnitt: 30, spin: 1.22, sicher: 0.18, streuung: 0.95, drall: 'flach' },
  kick: { schnitt: 23, spin: 1.5, sicher: 0.45, streuung: 0.72, drall: 'topspin' },
};

/** So trifft ein Spieler den Ball: Ort, Zeit, Schlagseite und wie sehr er in Bedrängnis ist */
export interface Kontakt {
  ball: Punkt3; /** Standort des Spielers */ stand: Punkt2; /** Zeitpunkt (Sekunden seit Punktbeginn) */ t: number;
  schlag: 'VH' | 'RH'; volley: boolean; /** Halbvolley kurz nach dem Aufsprung */ halb: boolean;
  /** 0 = in Ruhe, 1 = gerade noch erreicht */ druck: number;
  /** gebrauchte und verfügbare Zeit – für die Erklärung */ weg: number;
  /** woher der Ball kommt und wie schnell */ herkunft: Punkt2; tempo: number;
}
export interface Umfeld { profile: [Profil, Profil]; belag: Belag }
export interface Lage {
  schlaeger: Seite; kontakt: Kontakt; /** Bahn des Gegenspielers im Augenblick des Treffens */ gegner: Bahn;
  aufschlag?: { zweiter: boolean; feld: 'einstand' | 'vorteil' };
  nr: number;
}
export interface Wahl { ziel: Punkt2; art: SchlagArt | AufschlagArt; /** nach dem Schlag ans Netz */ vor: boolean; /** eigene Stellung nach dem Schlag (sonst die empfohlene) */ stellung?: Punkt2 | null }

export interface Streuung { quer: number; laengs: number; netz: number }
export interface Ballweg { bogen: Bogen; sprung: Bogen; t0: number }

const cacheWerte = new WeakMap<Profil, Werte>();
export function W(p: Profil): Werte {
  let w = cacheWerte.get(p);
  if (!w) { w = werte(p); cacheWerte.set(p, w); }
  return w;
}

export const istSchmetterball = (k: Kontakt) => k.volley && k.ball.y > 2.15;

function artWerte(l: Lage, art: Wahl['art'], w: Werte, p: Profil): ArtWerte {
  if (l.aufschlag) {
    const a = AUF[art as AufschlagArt] ?? AUF.kick;
    return { ...a, schnitt: a.schnitt * misch(0.72, 1.06, w.koennen) * (1 + p.aufschlag * 0.03) };
  }
  const a = ART[art as SchlagArt] ?? ART.topspin;
  const k = l.kontakt, staerke = k.schlag === 'VH' ? p.vorhand : p.rueckhand;
  let schnitt = a.schnitt;
  if (art === 'topspin' || art === 'druck') schnitt *= w.tempo * (1 + staerke * 0.035) * (k.schlag === 'VH' ? 1 : 0.94) * (1 - 0.3 * k.druck);
  if (istSchmetterball(k) && art !== 'stopp' && art !== 'lob') return { schnitt: 29 * w.tempo, spin: 1.15, sicher: 0.3, streuung: 1.05, drall: 'flach' };
  if (k.volley && art !== 'stopp' && art !== 'lob') return { schnitt: art === 'druck' ? 21 : 16, spin: 0.92, sicher: 0.22, streuung: art === 'druck' ? 1.05 : 0.8, drall: 'slice' };
  return { ...a, schnitt };
}

/** Streuung um das Ziel: Können, Schlagart, Bedrängnis, Richtungswechsel, Treffhöhe, Schwächen */
export function streuung(l: Lage, wahl: Wahl, prof: Profil): Streuung {
  const w = W(prof), k = l.kontakt, a = artWerte(l, wahl.art, w, prof);
  const weite = Math.hypot(wahl.ziel.x - k.ball.x, wahl.ziel.z - k.ball.z) / 23;
  if (l.aufschlag) {
    const s = 0.78 * w.praezision * a.streuung * w.aufschlag * (l.aufschlag.zweiter ? 0.8 : 1);
    return { quer: s, laengs: s * 1.2, netz: 0.3 * a.streuung * w.praezision * w.aufschlag * (l.aufschlag.zweiter ? 0.8 : 1) };
  }
  const staerke = k.schlag === 'VH' ? prof.vorhand : prof.rueckhand - 0.6;
  let f = w.praezision * a.streuung * (1 - staerke * 0.085);
  f *= 1 + 1.5 * k.druck * k.druck + 0.35 * k.druck;
  // Slice und Lob verzeihen Bedrängnis eher
  if (k.druck > 0.3 && (wahl.art === 'slice' || wahl.art === 'lob')) f *= 0.72;
  if (wahl.art === 'druck') f *= 1 + 0.9 * k.druck;
  if (k.halb) f *= 1.22;
  // Stopp: je weiter hinten und je schneller der ankommende Ball, desto schwerer
  if (wahl.art === 'stopp') f *= 1.15 + 0.2 * Math.max(0, Math.abs(k.ball.z) - 4.5) + 0.5 * klemme((k.tempo - 8) / 10, 0, 1);
  if (k.volley) f *= w.netz * (istSchmetterball(k) ? 0.9 : k.ball.y < 0.8 ? 1.3 : 1);
  f *= 1 + 0.4 * Math.max(0, 0.55 - k.ball.y) + 0.35 * Math.max(0, k.volley ? 0 : k.ball.y - 1.45);
  // Richtungswechsel: Der Ball geht am leichtesten dorthin zurück, wo er herkommt
  const an = Math.atan2(k.herkunft.x - k.ball.x, Math.abs(k.herkunft.z - k.ball.z));
  const ab = Math.atan2(wahl.ziel.x - k.ball.x, Math.abs(wahl.ziel.z - k.ball.z));
  f *= 1 + 0.75 * Math.min(0.7, Math.abs(an - ab)) * klemme(k.tempo / 16, 0.3, 1.3) * (k.volley ? 0.4 : 1);
  return { quer: 0.72 * f * misch(0.45, 1, weite), laengs: (wahl.art === 'stopp' ? 1.7 : 1.05) * f * misch(0.45, 1, weite), netz: 0.27 * f * misch(0.7, 1, weite) };
}

/** Chance, dass der Schlag gültig ist (Netz, Seite, Länge) */
export function chanceImFeld(l: Lage, wahl: Wahl, b: Bogen, s: Streuung): number {
  const n = netzAbstand(b);
  const netz = n ? phi(n.abstand / s.netz) : 0;
  const tief = Math.abs(wahl.ziel.z);
  if (l.aufschlag) {
    const [x0, x1] = aufschlagFeld(l);
    const breit = phi((x1 + LINIE - wahl.ziel.x) / s.quer) - phi((x0 - LINIE - wahl.ziel.x) / s.quer);
    return netz * Math.max(0, breit) * phi((AUFSCHLAG + LINIE - tief) / s.laengs);
  }
  const breit = phi((BREITE + LINIE - wahl.ziel.x) / s.quer) - phi((-BREITE - LINIE - wahl.ziel.x) / s.quer);
  return netz * Math.max(0, breit) * phi((LAENGE + LINIE - tief) / s.laengs);
}

/** x-Bereich des Aufschlagfelds beim Gegner */
export function aufschlagFeld(l: Lage): [number, number] {
  // Einstandseite: Aufschläger steht (aus seiner Sicht) rechts und spielt diagonal
  const x = aufschlagStand(l.schlaeger, l.aufschlag!.feld).x;
  return x > 0 ? [-BREITE, 0] : [0, BREITE];
}
export function aufschlagStand(s: Seite, feld: 'einstand' | 'vorteil'): Punkt2 {
  return { x: (feld === 'einstand' ? 1 : -1) * vz(s) * 0.9, z: vz(s) * (LAENGE + 0.12) };
}
export function returnStand(s: Seite, feld: 'einstand' | 'vorteil'): Punkt2 {
  return { x: (feld === 'einstand' ? 1 : -1) * vz(s) * 3.35, z: vz(s) * (LAENGE + 1.1) };
}

export function ballweg(l: Lage, wahl: Wahl, prof: Profil, belag: Belag, tempo = 1): Ballweg {
  const a0 = artWerte(l, wahl.art, W(prof), prof), a = tempo === 1 ? a0 : { ...a0, schnitt: a0.schnitt * tempo };
  let sicher = a.sicher;
  // Passierball: gegen einen Netzspieler so flach wie möglich
  if (wahl.art === 'lob') sicher = klemme(Math.abs(wahl.ziel.z) * 0.36, 2.2, 4.2);
  const b = schlagBogen(l.kontakt.ball, wahl.ziel, a.schnitt, a.spin, sicher);
  return { bogen: b, sprung: absprung(b, belag, a.drall), t0: l.kontakt.t };
}

/** Ballort zu einer absoluten Zeit: Flug, dann Absprung */
export function ballOrt(w: Ballweg, t: number): Punkt3 {
  const d = t - w.t0;
  return d <= w.bogen.dauer ? ort(w.bogen, Math.max(0, d)) : ort(w.sprung, Math.min(d - w.bogen.dauer, w.sprung.dauer));
}

/**
 * Wo und wann erreicht der Spieler den Ball am besten? Geprüft werden Treffpunkte vor dem Aufsprung (nur am Netz) und
 * danach, jeweils mit Vorhand und Rückhand. null: nicht erreichbar.
 */
export function abfangen(weg: Ballweg, s: Seite, bahn: Bahn, prof: Profil, herkunft: Punkt2, istReturn = false): Kontakt | null {
  const w = W(prof), v = vz(s), start = bahnOrt(bahn, w, weg.t0), v0 = bahnTempo(bahn, w, weg.t0);
  const tb = weg.bogen.dauer, ende = tb + weg.sprung.dauer;
  const hand = prof.hand === 'rechts' ? 1 : -1;
  let best: Kontakt | null = null, bestKosten = Infinity;
  const pruefen = (d: number) => {
    const b = d <= tb ? ort(weg.bogen, d) : ort(weg.sprung, d - tb);
    if (b.z * v < 0.35) return;
    const volley = d < tb;
    if (volley && (istReturn || b.z * v > (b.y > 1.9 ? 12.5 : 7.2) || b.y > 3.1 || b.y < 0.18)) return;
    if (!volley && (b.y < 0.13 || b.y > 2.6 || Math.abs(b.z) > 17.8 || Math.abs(b.x) > 8.5)) return;
    const seit = d - tb;
    for (const seite of ['VH', 'RH'] as const) {
      const q = (seite === 'VH' ? 1 : -1) * hand * v;
      const stand = { x: b.x - q * 0.72, z: b.z + v * 0.22 };
      let dx = stand.x - start.x;
      const dz = stand.z - start.z;
      // Streckung: die letzten Zentimeter macht der Arm
      const streck = volley ? Math.min(1.15, Math.abs(dx) * 0.6) : Math.min(0.55, Math.abs(dx) * 0.35);
      const dist = Math.max(0, Math.hypot(dx, dz) - 0.12);
      const kurz = Math.max(0, dist - (Math.sign(dx) === q || Math.abs(dx) < 0.05 ? streck : streck * 0.4));
      const gegen = dist > 0.05 ? Math.max(0, -(v0.x * dx + v0.z * dz) / dist) : 0;
      const reak = w.reaktion * (volley ? 0.75 : 1) + gegen * 0.055;
      const braucht = reak + laufZeit(w, kurz);
      const eng = braucht / d;
      if (eng > 1) continue;
      const bequem = (reak + laufZeit(w, dist)) / d;
      let druck = klemme((bequem - 0.62) / 0.4, 0, 1);
      if (!volley && b.y > 1.55) druck = Math.max(druck, klemme((b.y - 1.55) * 0.55, 0, 0.5));
      if (!volley && b.y < 0.45) druck = Math.max(druck, 0.22 + (0.45 - b.y));
      if (volley && b.y > 1.9) druck = Math.max(druck, klemme(0.12 + (b.z * v - 5) * 0.06 + (b.y - 2.7) * 0.8, 0, 0.75));
      if (volley) druck = Math.max(druck, klemme((0.62 - d) * 1.5, 0, 0.6), klemme((0.75 - b.y) * 0.5, 0, 0.35));
      // tief hinter der Grundlinie gespielt: Winkel und Tempo gehen verloren
      const hinten = Math.max(0, b.z * v - (LAENGE + 1.6));
      druck = klemme(druck + hinten * 0.045, 0, 1);
      const halb = !volley && seit < 0.16;
      const schwach = seite === 'VH' ? -prof.vorhand * 0.05 : 0.09 - prof.rueckhand * 0.05;
      const kosten = druck * 1.5 + schwach + (halb ? 0.35 : 0) + Math.abs(b.y - 1.02) * 0.16 + Math.max(0, b.z * v - LAENGE) * 0.07 + (volley ? -0.35 : 0)
        + Math.max(0, d - tb) * 0.12;
      if (kosten < bestKosten) {
        bestKosten = kosten;
        const vb = d <= tb ? tempo(weg.bogen, d) : tempo(weg.sprung, d - tb);
        dx = Math.abs(dx) > 0.01 ? stand.x - q * 0 : stand.x;
        best = {
          ball: b, stand: { x: dx, z: stand.z }, t: weg.t0 + d, schlag: seite, volley, halb, druck, weg: dist, herkunft, tempo: Math.hypot(vb.x, vb.z),
        };
      }
    }
  };
  const naheNetz = Math.abs(start.z) < 7.5 || Math.abs(bahn.nach.z) < 6;
  if (!istReturn) for (let d = naheNetz ? 0.16 : Math.max(0.16, tb - 0.75); d < tb - 0.02; d += 0.05) pruefen(d);
  for (let d = tb + 0.08; d < ende - 0.02; d += 0.055) pruefen(d);
  return best;
}

/** Winkelhalbierende: Mitte zwischen den Bällen, die der Gegner von hier aus spielen kann */
export function ideal(s: Seite, gegnerBall: Punkt2, amNetz: boolean, tiefe?: number): Punkt2 {
  const v = vz(s), z = v * (tiefe ?? (amNetz ? 2.7 : LAENGE + 0.9));
  const ziel = amNetz ? 5 : 9;
  const w1 = Math.atan2(-BREITE + 0.3 - gegnerBall.x, Math.abs(v * ziel - gegnerBall.z));
  const w2 = Math.atan2(BREITE - 0.3 - gegnerBall.x, Math.abs(v * ziel - gegnerBall.z));
  const x = gegnerBall.x + Math.tan((w1 + w2) / 2) * Math.abs(z - gegnerBall.z);
  return { x: klemme(x, -3.2, 3.2), z };
}

/** Fehlerquote des Spielers bei einem Ball, den er so erreicht */
export function fehlerChance(k: Kontakt, prof: Profil): number {
  const w = W(prof), st = k.schlag === 'VH' ? prof.vorhand : prof.rueckhand - 0.5;
  return klemme(misch(0.11, 0.045, w.koennen) - st * 0.012 + 0.62 * Math.pow(k.druck, 1.9) + (k.halb ? 0.05 : 0), 0.02, 0.92);
}

export interface Bewertung {
  wahl: Wahl; /** Chance auf den Punktgewinn 0..1 */ wert: number;
  imFeld: number; /** Chance auf Fehler oder nicht erreicht beim Gegner */ zwang: number;
  /** wie gut der Gegner danach dasteht (0..1) */ gefahr: number;
  antwort: Kontakt | null; weg: Ballweg; laufGegner: number; eigenerDruck: number;
}

const ANTWORTEN: { x: number; z: number; art: SchlagArt }[] = [
  { x: 3.1, z: 10.2, art: 'topspin' }, { x: -3.1, z: 10.2, art: 'topspin' }, { x: 0, z: 10.4, art: 'topspin' },
  { x: 3.3, z: 9.6, art: 'druck' }, { x: -3.3, z: 9.6, art: 'druck' },
  { x: 3.4, z: 6.2, art: 'topspin' }, { x: -3.4, z: 6.2, art: 'topspin' },
];
const ANTWORT_STOPP: typeof ANTWORTEN = [{ x: 2.6, z: 2.4, art: 'stopp' }, { x: -2.6, z: 2.4, art: 'stopp' }];
const ANTWORT_LOB: typeof ANTWORTEN = [{ x: 2, z: 10.2, art: 'lob' }, { x: -2, z: 10.2, art: 'lob' }];

/** Stellung nach dem Schlag samt Laufbahn dorthin */
export function erholung(l: Lage, wahl: Wahl, gegnerBall: Punkt2): Bahn {
  const s = l.schlaeger, k = l.kontakt;
  const amNetz = wahl.vor || (k.volley && Math.abs(k.stand.z) < 7);
  let nach = wahl.stellung ?? ideal(s, gegnerBall, amNetz);
  // Aufschlag und Volley: niemand läuft durchs Netz
  if (nach.z * vz(s) < 1.2) nach = { x: nach.x, z: vz(s) * 1.2 };
  return { von: k.stand, nach, t0: k.t, warten: l.aufschlag ? 0.45 : 0.28 };
}

export function bewerten(l: Lage, wahl: Wahl, u: Umfeld): Bewertung {
  const s = l.schlaeger, g = andere(s), ich = u.profile[s], er = u.profile[g];
  const weg = ballweg(l, wahl, ich, u.belag), st = streuung(l, wahl, ich);
  const imFeld = chanceImFeld(l, wahl, weg.bogen, st);
  // Stopp und Lob: mit dem Ball rechnen, der etwas zu lang bzw. zu kurz gerät (so kommt er im Schnitt)
  const dz = wahl.art === 'stopp' ? st.laengs * 1.5 : wahl.art === 'lob' ? -st.laengs * 0.7 : 0;
  const wegB = dz ? ballweg(l, { ...wahl, ziel: { x: wahl.ziel.x, z: wahl.ziel.z + Math.sign(wahl.ziel.z) * dz } }, ich, u.belag) : weg;
  const antwort = abfangen(wegB, g, l.gegner, er, l.kontakt.ball, !!l.aufschlag);
  const laufGegner = antwort ? antwort.weg : 9;
  if (!antwort) return { wahl, wert: imFeld * 0.985, imFeld, zwang: 1, gefahr: 0, antwort, weg, laufGegner, eigenerDruck: 0 };
  const zwang = fehlerChance(antwort, er);
  // beste Antwort des Gegners gegen meine Stellung
  const bahn = erholung(l, wahl, antwort.ball);
  const l2: Lage = { schlaeger: g, kontakt: antwort, gegner: bahn, nr: l.nr + 1 };
  const w = W(ich);
  const meinOrt = bahnOrt(bahn, w, antwort.t);
  const amNetz = Math.abs(meinOrt.z) < 6.5;
  const liste = [...ANTWORTEN, ...(amNetz ? ANTWORT_LOB : Math.abs(meinOrt.z) > LAENGE + 0.4 && Math.abs(antwort.ball.z) < LAENGE ? ANTWORT_STOPP : [])];
  let gefahr = 0, eigenerDruck = 0, zweite = 0;
  for (const a of liste) {
    const wa: Wahl = { ziel: { x: a.x, z: vz(s) * a.z }, art: a.art, vor: false };
    const wb = ballweg(l2, wa, er, u.belag), sb = streuung(l2, wa, er), pi = chanceImFeld(l2, wa, wb.bogen, sb);
    const k3 = abfangen(wb, s, bahn, ich, antwort.ball);
    // danach offen: Wer in Ruhe trifft, hat die Initiative; am Netz ist sie größer
    const blatt = k3 ? klemme(0.5 + 0.34 * (k3.druck - 0.22) - (k3.volley ? 0.16 * (1 - k3.druck) : 0) - klemme((LAENGE - Math.abs(k3.ball.z)) * 0.012, 0, 0.09), 0.12, 0.9) : 1;
    const f = k3 ? fehlerChance(k3, ich) : 1;
    const wert = pi * (f + (1 - f) * blatt);
    if (wert > gefahr) { zweite = gefahr; gefahr = wert; eigenerDruck = k3 ? k3.druck : 1; } else if (wert > zweite) zweite = wert;
  }
  // der Gegner findet nicht immer die beste Antwort
  const g2 = misch(misch(gefahr, zweite || gefahr, 0.5), gefahr, W(er).koennen * 0.6 + 0.2);
  return { wahl, wert: imFeld * (zwang + (1 - zwang) * (1 - g2)), imFeld, zwang, gefahr: g2, antwort, weg, laufGegner, eigenerDruck };
}

const X = [-3.75, -3.2, -2.4, -1.2, 0, 1.2, 2.4, 3.2, 3.75];
const Z_LANG = [11.1, 10.3, 9.2, 7.6, 5.8];

/** Alle sinnvollen Möglichkeiten in dieser Lage */
export function moeglichkeiten(l: Lage): Wahl[] {
  const v = -vz(l.schlaeger), out: Wahl[] = [];
  if (l.aufschlag) {
    const [a, b] = aufschlagFeld(l);
    for (const f of [0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9]) for (const z of [5.9, 5.3]) for (const art of ['gerade', 'slice', 'kick'] as const) for (const vor of [false, true]) {
      out.push({ ziel: { x: misch(a, b, f), z: v * z }, art, vor });
    }
    return out;
  }
  const tiefe = Math.abs(l.kontakt.ball.z);
  const vorOk = !l.kontakt.volley && tiefe < 10.4;
  for (const x of X) {
    for (const z of Z_LANG) for (const art of ['topspin', 'druck', 'slice'] as const) {
      out.push({ ziel: { x, z: v * z }, art, vor: false });
      if (vorOk && z > 7) out.push({ ziel: { x, z: v * z }, art, vor: true });
    }
    for (const z of [11, 10, 8.8]) out.push({ ziel: { x, z: v * z }, art: 'lob', vor: false });
    if (Math.abs(x) > 1) for (const z of [2.2, 3.2]) { out.push({ ziel: { x, z: v * z }, art: 'stopp', vor: false }); if (vorOk) out.push({ ziel: { x, z: v * z }, art: 'stopp', vor: true }); }
  }
  return out;
}

/** `nur`: nur diese Möglichkeiten (Schwerpunkt einer Übung); bleibt keine übrig, gelten alle */
export function alleBewerten(l: Lage, u: Umfeld, nur?: (w: Wahl) => boolean): Bewertung[] {
  let m = moeglichkeiten(l);
  if (nur) { const e = m.filter(nur); if (e.length) m = e; }
  return m.map((w) => bewerten(l, w, u)).sort((a, b) => b.wert - a.wert);
}

export type Ampel = 'verteidigung' | 'neutral' | 'angriff';
/** Rot, Gelb, Grün: Darf ich in dieser Lage Druck machen? */
export function ampel(l: Lage): Ampel {
  const k = l.kontakt;
  if (l.aufschlag) return 'neutral';
  if (k.druck > 0.48) return 'verteidigung';
  if (k.druck < 0.34 && (k.volley || Math.abs(k.ball.z) < LAENGE - 1.7)) return 'angriff';
  return 'neutral';
}

/**
 * Wahl des Computergegners: beste Werte, gefärbt durch Spielstil, verwackelt nach Spielstärke.
 * `nur` (Übungen): Der Trainingspartner wählt nur unter den Schlägen, die zum Schwerpunkt passen.
 */
export function gegnerWahl(l: Lage, u: Umfeld, r: Zufall, nur?: (w: Wahl) => boolean): Wahl {
  const p = u.profile[l.schlaeger], w = W(p), rauschen = misch(0.085, 0.02, w.koennen);
  const gegnerVorn = Math.abs(bahnOrt(l.gegner, W(u.profile[andere(l.schlaeger)]), l.kontakt.t).z) < AUFSCHLAG;
  let best: Wahl | null = null, b0 = -Infinity;
  for (const b of alleBewerten(l, u, nur)) {
    const { art, vor } = b.wahl;
    let bonus = 0;
    if (!l.aufschlag) {
      if (p.stil === 'grundlinie') bonus += art === 'topspin' ? 0.05 : art === 'slice' ? -0.05 : 0;
      if (p.stil === 'konter') bonus += art === 'druck' ? -0.1 : art === 'topspin' ? 0.03 : 0;
      if (p.stil === 'angriff') bonus += (art === 'druck' ? 0.09 : 0) + 0.12 * b.zwang;
      if (p.stil === 'slice') bonus += art === 'slice' ? 0.09 : art === 'stopp' ? 0.05 : 0;
    }
    if (l.aufschlag) bonus += (art === 'kick') === l.aufschlag.zweiter ? 0.05 : 0;
    // Matchplan der Club-Tour. Der erste Teil gilt für jeden Plan: Die Bewertung schaut nur einen Schlag voraus und
    // unterschätzt deshalb, was ein Fehler kostet. Ohne ihn gewinnt immer der Plan mit den sichersten Bällen.
    if (p.plan && !l.aufschlag) {
      const riskant = art === 'druck' || art === 'stopp';
      bonus += 0.25 * (b.imFeld - 0.9);
      if (p.plan === 'sicher') bonus += art === 'topspin' ? 0.05 : riskant ? -0.07 : 0;
      if (p.plan === 'druckRH') bonus += (b.antwort?.schlag === 'RH' ? 0.06 : 0) + (riskant ? -0.07 : 0);
      if (p.plan === 'netz') bonus += (vor ? 0.1 : 0) + (riskant ? -0.05 : 0);
      if (p.plan === 'tempo') bonus += art === 'slice' || art === 'lob' ? -0.04 : 0;
      if (p.plan === 'variation') bonus += art === 'slice' || art === 'stopp' ? 0.05 : art === 'druck' ? -0.05 : 0;
      if (p.plan === 'druckVH') bonus += (b.antwort?.schlag === 'VH' ? 0.06 : 0) + (riskant ? -0.07 : 0);
      if (p.plan === 'vorhand') bonus += l.kontakt.schlag === 'VH' ? (art === 'druck' ? 0.05 : 0) : riskant ? -0.07 : 0;
      if (p.plan === 'returnDruck') bonus += l.nr === 1 ? (art === 'druck' ? 0.04 : 0) + (vor ? 0.03 : 0) : art === 'topspin' ? 0.03 : riskant ? -0.07 : 0;
      if (p.plan === 'aufschlagNetz') bonus += (vor ? 0.04 : 0) + (riskant ? -0.05 : 0);
      if (p.plan === 'locken') bonus += art === 'stopp' ? 0.08 : art === 'lob' && gegnerVorn ? 0.06 : art === 'druck' ? -0.04 : 0;
      if (p.plan === 'konter') bonus += (vor ? -0.02 : 0) + (art === 'topspin' ? 0.05 : riskant ? -0.07 : art === 'lob' && gegnerVorn ? 0.02 : 0);
    }
    if (p.plan === 'aufschlagNetz' && l.aufschlag && vor) bonus += 0.12;
    if (p.stil === 'netz' && vor) bonus += l.aufschlag ? 0.09 : 0.12;
    else if (vor && p.stil === 'konter') bonus -= 0.06;
    const v = b.wert + bonus + normal(r) * rauschen;
    if (v > b0) { b0 = v; best = b.wahl; }
  }
  return best!;
}

export type Ausgang = 'imSpiel' | 'netz' | 'aus' | 'gewinner';
export interface Schlag {
  lage: Lage; wahl: Wahl; weg: Ballweg; ausgang: Ausgang; /** tatsächlicher Aufsprung (bzw. Netzstelle) */ landung: Punkt2;
  tatsaechlich: Wahl; naechste: Lage | null; /** Laufbahnen ab diesem Schlag */ bahnSchlaeger: Bahn; bahnGegner: Bahn; imFeld: number;
}

/**
 * Schlag ausführen: Streuung würfeln, Ausgang bestimmen, Lage für den nächsten Schlag.
 * `treffen` (Schwierigkeitsgrad Fortgeschritten und Profi): Güte des selbst getroffenen Balls – Tempo, Streuung und
 * Länge als Faktoren, `rahmen` schickt den Ball ins Netz. Ohne `treffen` rechnet der Schlag unverändert.
 */
export function ausfuehren(l: Lage, wahl0: Wahl, u: Umfeld, r: Zufall, ruhe = 1, treffen?: Treffen): Schlag {
  const s = l.schlaeger, g = andere(s), ich = u.profile[s], er = u.profile[g];
  const tempo = treffen?.tempo ?? 1, fs = ruhe * (treffen?.streu ?? 1);
  // schlecht getroffen: Der Ball gerät kürzer als gezielt (nicht beim Stopp)
  const wahl: Wahl = treffen && treffen.laenge !== 1 && wahl0.art !== 'stopp' ? { ...wahl0, ziel: { x: wahl0.ziel.x, z: wahl0.ziel.z * treffen.laenge } } : wahl0;
  const st0 = streuung(l, wahl, ich);
  const st = { quer: st0.quer * fs, laengs: st0.laengs * fs, netz: st0.netz * fs };
  const plan = ballweg(l, wahl, ich, u.belag, tempo);
  const imFeld = chanceImFeld(l, wahl, plan.bogen, st);
  const v = -vz(s);
  const ziel = { x: wahl.ziel.x + normal(r) * st.quer, z: v * Math.max(0.6, Math.abs(wahl.ziel.z) + normal(r) * st.laengs) };
  const wirklich: Wahl = { ...wahl, ziel };
  let weg = ballweg(l, wirklich, ich, u.belag, tempo);
  const n = netzAbstand(weg.bogen), nPlan = netzAbstand(plan.bogen);
  const ab = treffen?.rahmen ? -0.4 : (nPlan ? nPlan.abstand : -1) + normal(r) * st.netz;
  const steht: Bahn = { ...l.gegner };
  if (ab < 0 || !n) {
    // ins Netz: flacher geschlagen, Bogen endet an der Netzkante
    const h = klemme(netzHoehe(n?.x ?? 0) + ab, 0.15, 0.95), nx = n?.x ?? 0;
    const dauer = Math.max(0.12, (n?.t ?? weg.bogen.dauer * 0.5) * 0.97);
    const b = bogen(l.kontakt.ball, { x: nx, y: h, z: -v * 0.06 }, dauer, 1.2);
    const fall: Bogen = { von: { x: nx, y: h, z: -v * 0.06 }, v: { x: 0, y: 0.2, z: -v * 0.7 }, g: 9.81, dauer: 0 };
    fall.dauer = (0.2 + Math.sqrt(0.04 + 2 * 9.81 * Math.max(0, h - 0.03))) / 9.81;
    weg = { bogen: b, sprung: fall, t0: l.kontakt.t };
    return { lage: l, wahl: wahl0, weg, ausgang: 'netz', landung: { x: nx, z: 0 }, tatsaechlich: wirklich, naechste: null, bahnSchlaeger: { von: l.kontakt.stand, nach: l.kontakt.stand, t0: l.kontakt.t, warten: 0 }, bahnGegner: steht, imFeld };
  }
  const tief = Math.abs(ziel.z);
  let gut: boolean;
  if (l.aufschlag) { const [a, b] = aufschlagFeld(l); gut = ziel.x > a - LINIE && ziel.x < b + LINIE && tief < AUFSCHLAG + LINIE; }
  else gut = Math.abs(ziel.x) < BREITE + LINIE && tief < LAENGE + LINIE;
  const kontakt = abfangen(weg, g, l.gegner, er, l.kontakt.ball, !!l.aufschlag);
  const erw = kontakt?.ball ?? { x: ziel.x * 1.2, z: ziel.z * 1.1 };
  const bahnSchlaeger = erholung(l, wahl, erw);
  const wg = W(er), von = bahnOrt(l.gegner, wg, l.kontakt.t);
  if (!gut) {
    const bg: Bahn = kontakt ? { von, nach: misch2(von, kontakt.stand, 0.7), t0: l.kontakt.t, warten: wg.reaktion } : { von, nach: von, t0: l.kontakt.t, warten: 0 };
    return { lage: l, wahl: wahl0, weg, ausgang: 'aus', landung: ziel, tatsaechlich: wirklich, naechste: null, bahnSchlaeger, bahnGegner: bg, imFeld };
  }
  if (!kontakt) {
    // Richtung Ball laufen, auch wenn es nicht reicht
    const t = weg.t0 + weg.bogen.dauer + weg.sprung.dauer * 0.6, b = ballOrt(weg, t);
    return { lage: l, wahl: wahl0, weg, ausgang: 'gewinner', landung: ziel, tatsaechlich: wirklich, naechste: null, bahnSchlaeger, bahnGegner: { von, nach: { x: b.x, z: b.z }, t0: l.kontakt.t, warten: wg.reaktion }, imFeld };
  }
  const bahnGegner: Bahn = { von, nach: kontakt.stand, t0: l.kontakt.t, warten: wg.reaktion, bis: kontakt.t - 0.05 };
  return {
    lage: l, wahl: wahl0, weg, ausgang: 'imSpiel', landung: ziel, tatsaechlich: wirklich, bahnSchlaeger, bahnGegner, imFeld,
    naechste: { schlaeger: g, kontakt, gegner: bahnSchlaeger, nr: l.nr + 1 },
  };
}
const misch2 = (a: Punkt2, b: Punkt2, t: number): Punkt2 => ({ x: misch(a.x, b.x, t), z: misch(a.z, b.z, t) });

/** Lage zu Beginn eines Punkts */
export function aufschlagLage(s: Seite, feld: 'einstand' | 'vorteil', zweiter: boolean, t = 0): Lage {
  const stand = aufschlagStand(s, feld), g = andere(s), rs = returnStand(g, feld);
  if (zweiter) rs.z -= vz(g) * 0.9;
  return {
    schlaeger: s, nr: 0, aufschlag: { zweiter, feld },
    kontakt: { ball: { x: stand.x + 0.15 * vz(s), y: 2.65, z: stand.z - vz(s) * 0.35 }, stand, t, schlag: 'VH', volley: false, halb: false, druck: 0, weg: 0, herkunft: { x: 0, z: -stand.z }, tempo: 0 },
    gegner: { von: rs, nach: rs, t0: t - 1, warten: 0 },
  };
}
export { abstand };
