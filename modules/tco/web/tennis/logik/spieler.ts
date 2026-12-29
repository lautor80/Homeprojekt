import { abstand, klemme, misch, type Punkt2 } from './platz';

/** Matchpläne der Club-Tour, in der Reihenfolge der Auswahl (sicher, Druck, Netz, Wechsel) */
export const PLAN_IDS = ['sicher', 'konter', 'druckRH', 'druckVH', 'vorhand', 'tempo', 'returnDruck', 'netz', 'aufschlagNetz', 'variation', 'locken'] as const;
export type PlanId = (typeof PLAN_IDS)[number];
export type StilId = 'allround' | 'grundlinie' | 'konter' | 'angriff' | 'netz' | 'slice';
/** Spielerprofil: Leistungsklasse als Grundlage, dazu Stärken und Schwächen von −2 bis +2 */
export interface Profil {
  name: string;
  /** LK 25 (Einsteiger) bis 1 */
  lk: number;
  hand: 'rechts' | 'links';
  vorhand: number; rueckhand: number; laufen: number; netz: number; aufschlag: number;
  stil: StilId;
  /** Matchplan (Club-Tour): färbt die Schlagwahl des Computers */ plan?: PlanId;
  /** Charakterzug (Club-Tour): spielt im entscheidenden Satz (Match-Tiebreak) etwas besser */ nervenstark?: boolean;
  /** Charakterzug (Club-Tour): spielt bei Satzrückstand etwas besser */ kaempfer?: boolean;
  /** Rückhand ein- oder beidhändig – nur für die Darstellung in 3D */ rueckhandArt?: 'ein' | 'beid';
  /** Club-Tour: zusätzliche Matchplan-Wechsel im laufenden Spiel (Coach) – ohne Wirkung auf den Spielverlauf */ wechselPlus?: number;
}
export const STILE: Record<StilId, { name: string; text: string; tipp: string }> = {
  allround: { name: 'Allrounder', text: 'Spielt alles ordentlich, nichts überragend.', tipp: 'Finde früh heraus, welche Seite fehleranfälliger ist, und spiele die großen Punkte dorthin.' },
  grundlinie: { name: 'Topspin-Spieler', text: 'Druckvoll mit viel Topspin von der Grundlinie, umläuft die Rückhand gern.', tipp: 'Halte den Ball lang auf die Rückhand und nimm ihm mit flachem Slice die Zeit für die Vorhand.' },
  konter: { name: 'Konterspieler', text: 'Läuft alles ab, macht kaum Fehler und wartet auf deine.', tipp: 'Nicht überziehen. Baue den Punkt mit zwei, drei langen Bällen auf und geh beim kurzen Ball ans Netz.' },
  angriff: { name: 'Draufgänger', text: 'Sucht früh den direkten Punkt und geht hohes Risiko.', tipp: 'Lange, hohe Bälle in die Mitte nehmen ihm den Winkel. Gib ihm die Gelegenheit, Fehler zu machen.' },
  netz: { name: 'Netzstürmer', text: 'Rückt bei jeder Gelegenheit ans Netz auf.', tipp: 'Spiel den ersten Passierball flach auf die Füße, den zweiten in die offene Ecke. Der Lob hält ihn hinten.' },
  slice: { name: 'Slice-Künstler', text: 'Flacher Slice, Stopps und Tempowechsel.', tipp: 'Geh früh in die Knie und spiel tiefe Bälle hoch und lang zurück. Rechne immer mit dem Stopp.' },
};

export interface Werte { koennen: number; praezision: number; tempo: number; lauf: number; antritt: number; reaktion: number; reichweite: number; netz: number; aufschlag: number }
export function werte(p: Profil): Werte {
  const s = klemme((25 - p.lk) / 24, 0, 1);
  return {
    koennen: s,
    praezision: misch(1.22, 0.6, s),
    tempo: misch(0.76, 1.1, s),
    lauf: misch(4.6, 6.3, s) + p.laufen * 0.32,
    antritt: misch(7.5, 11, s) + p.laufen * 0.7,
    reaktion: misch(0.3, 0.2, s),
    reichweite: 0.8,
    netz: klemme(1 - p.netz * 0.13, 0.6, 1.5),
    aufschlag: klemme(1 - p.aufschlag * 0.1, 0.7, 1.3),
  };
}

/** Zeit für eine Strecke: Antritt bis zum Höchsttempo, dann gleichmäßig */
export function laufZeit(w: Werte, d: number): number {
  const da = (w.lauf * w.lauf) / (2 * w.antritt);
  return d <= da ? Math.sqrt((2 * d) / w.antritt) : w.lauf / w.antritt + (d - da) / w.lauf;
}
export function laufWeg(w: Werte, t: number): number {
  const ta = w.lauf / w.antritt;
  return t <= 0 ? 0 : t <= ta ? (w.antritt * t * t) / 2 : (w.lauf * w.lauf) / (2 * w.antritt) + (t - ta) * w.lauf;
}

/** Laufbahn eines Spielers ab `t0`; `bis`: spätestens dann ist er am Ziel (läuft bei viel Zeit ruhiger) */
export interface Bahn { von: Punkt2; nach: Punkt2; t0: number; warten: number; bis?: number }
export function bahnOrt(b: Bahn, w: Werte, t: number): Punkt2 {
  const d = abstand(b.von, b.nach);
  if (d < 1e-4) return b.nach;
  let zeit = t - b.t0 - b.warten;
  if (b.bis !== undefined) {
    // bei Zeitreserve die Bewegung strecken, damit der Spieler nicht hinrennt und dort wartet
    const da = Math.max(0.01, b.bis - b.t0 - b.warten);
    zeit = (zeit / da) * Math.max(laufZeit(w, d), 0.01);
  }
  const f = klemme(laufWeg(w, zeit) / d, 0, 1);
  return { x: misch(b.von.x, b.nach.x, f), z: misch(b.von.z, b.nach.z, f) };
}
export function bahnTempo(b: Bahn, w: Werte, t: number): Punkt2 {
  const a = bahnOrt(b, w, t - 0.04), c = bahnOrt(b, w, t);
  return { x: (c.x - a.x) / 0.04, z: (c.z - a.z) / 0.04 };
}

const p = (name: string, lk: number, stil: StilId, o: Partial<Profil> = {}): Profil => ({ name, lk, hand: 'rechts', vorhand: 0, rueckhand: 0, laufen: 0, netz: 0, aufschlag: 0, stil, ...o });
export const EIGENES_PROFIL: Profil = p('Du', 15, 'allround');
/** Erfundene Gegner, aufsteigend nach Spielstärke */
export const GEGNER: (Profil & { id: string })[] = [
  { id: 'bruno', ...p('Bruno Ballwand', 21, 'konter', { laufen: 1, rueckhand: -1, vorhand: -1 }) },
  { id: 'sven', ...p('Sven Slice', 18, 'slice', { rueckhand: 1, laufen: -1 }) },
  { id: 'vera', ...p('Vera Volley', 15, 'netz', { netz: 2, aufschlag: 1, rueckhand: -1 }) },
  { id: 'theo', ...p('Theo Topspin', 13, 'grundlinie', { vorhand: 2, rueckhand: -2 }) },
  { id: 'lina', ...p('Lina Links', 10, 'allround', { hand: 'links', vorhand: 1, aufschlag: 1 }) },
  { id: 'rico', ...p('Rico Risiko', 8, 'angriff', { vorhand: 1, aufschlag: 2, laufen: -1 }) },
  { id: 'carla', ...p('Carla Center', 4, 'allround', { laufen: 1, rueckhand: 1 }) },
];
