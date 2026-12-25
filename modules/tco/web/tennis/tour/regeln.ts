import { klemme, misch, zufall, type Zufall } from '../logik/platz';
import type { PlanId, Profil, StilId } from '../logik/spieler';

/**
 * Club-Tour – Regeln ohne Oberfläche und ohne Datenbank: Tour-Spieler mit Fähigkeiten, Skill-Baum, Turnierkalender,
 * Auslosung, Ranglistenpunkte nach ATP-Muster, Kraft und Form. Läuft im Browser und auf dem Server gleich.
 */
export const GRUPPEN = {
  technik: { name: 'Technik', werte: ['aufschlag', 'return', 'vorhand', 'rueckhand', 'volley', 'topspin', 'slice', 'stopp'] },
  koerper: { name: 'Körper', werte: ['tempo', 'beinarbeit', 'ausdauer', 'erholung'] },
  kopf: { name: 'Kopf', werte: ['nerven', 'uebersicht', 'taktik', 'kampfgeist', 'konzentration'] },
} as const;
export type GruppeId = keyof typeof GRUPPEN;
export type WertId = (typeof GRUPPEN)[GruppeId]['werte'][number];
export const WERT_NAME: Record<WertId, string> = {
  aufschlag: 'Aufschlag', return: 'Return', vorhand: 'Vorhand', rueckhand: 'Rückhand', volley: 'Volley', topspin: 'Topspin', slice: 'Slice', stopp: 'Stopp',
  tempo: 'Tempo', beinarbeit: 'Beinarbeit', ausdauer: 'Ausdauer', erholung: 'Erholung',
  nerven: 'Nerven', uebersicht: 'Übersicht', taktik: 'Taktik', kampfgeist: 'Kampfgeist', konzentration: 'Konzentration',
};
export const ALLE_WERTE = Object.values(GRUPPEN).flatMap((g) => [...g.werte]) as WertId[];
export const START_WERT = 8, HOECHST_WERT = 20, START_PUNKTE = 40;
/** Preis der nächsten Stufe in Trainingspunkten: je höher, desto teurer */
export const preis = (wert: number, rabatt = false): number => {
  if (wert >= HOECHST_WERT) return Infinity;
  const p = wert < 12 ? 1 : wert < 16 ? 2 : 3;
  return rabatt ? Math.max(1, p - 1) : p;
};

/** Live läuft ein Spiel in doppeltem Tempo, damit es in das Zeitfenster des Servers (30 Minuten) passt */
export const LIVE_TEMPO = 2;
/** So oft darf der Matchplan während des eigenen laufenden Spiels gewechselt werden */
export const WECHSEL_MAX = 3;

// ---------- Trainer ----------
export type TrainerId = 'technik' | 'koerper' | 'kopf';
/** Drei Trainer zur Wahl: Fähigkeiten der eigenen Gruppe kosten beim Steigern einen Punkt weniger (mindestens 1) */
export const TRAINER: Record<TrainerId, { name: string; text: string }> = {
  technik: { name: 'Tessa Treffpunkt', text: 'Techniktrainerin: Aufschlag, Return, Vorhand, Rückhand, Volley, Topspin, Slice und Stopp kosten beim Steigern 1 Punkt weniger.' },
  koerper: { name: 'Kuno Kondition', text: 'Fitnesstrainer: Tempo, Beinarbeit, Ausdauer und Erholung kosten beim Steigern 1 Punkt weniger.' },
  kopf: { name: 'Mira Matchball', text: 'Mentaltrainerin: Nerven, Übersicht, Taktik, Kampfgeist und Konzentration kosten beim Steigern 1 Punkt weniger.' },
};
/** Den Trainer darf man frühestens nach so vielen Tagen wieder wechseln */
export const TRAINER_SPERRE_TAGE = 28;
/** Gruppe einer Fähigkeit – zugleich der Trainer, der sie billiger macht */
export function gruppeVon(w: WertId): TrainerId {
  return (Object.keys(GRUPPEN) as GruppeId[]).find((g) => (GRUPPEN[g].werte as readonly WertId[]).includes(w)) ?? 'technik';
}

// ---------- Outfits durch Erfolge, echtes Tennis ----------
export interface Erfolge { siege: number; turniere: number; halbfinale: number; titel: number }
/** Bedingung je Outfit (Kennung wie in szene/figur.ts): Text für die Umkleide und Prüfung gegen die Erfolge */
export const OUTFIT_BEDINGUNG: Record<string, { text: string; frei: (e: Erfolge) => boolean }> = {
  vereinsshirt: { text: 'Von Anfang an frei', frei: () => true },
  training: { text: 'Von Anfang an frei', frei: () => true },
  polo: { text: 'Gewinne dein erstes Spiel', frei: (e) => e.siege >= 1 },
  trainingsjacke: { text: 'Spiele 5 Turniere', frei: (e) => e.turniere >= 5 },
  hoodie: { text: 'Erreiche ein Halbfinale', frei: (e) => e.halbfinale >= 1 },
  meister: { text: 'Gewinne ein Turnier', frei: (e) => e.titel >= 1 },
};
/** Höchstzahl der Trainingspunkte je Woche aus echtem Tennis (Platzbuchung, Trainerstunde) */
export const ECHT_WOCHE = 3;

export const ZUEGE = {
  ehrgeizig: { name: 'Ehrgeizig', text: 'Ein Trainingspunkt mehr pro vollständiger Trainingswoche.' },
  nervenstark: { name: 'Nervenstark', text: 'Im entscheidenden Satz (Match-Tiebreak) spielst du etwas besser.' },
  erholt: { name: 'Erholt sich schnell', text: 'Kraft kommt pro Tag schneller zurück.' },
  kaempfer: { name: 'Kämpfer', text: 'Liegst du nach Sätzen zurück, spielst du etwas besser.' },
  ruhig: { name: 'Ruhig', text: 'Die Form schwankt weniger: Niederlagen kosten weniger, Siege bringen weniger.' },
  trainingsfleissig: { name: 'Trainingsfleißig', text: 'Übungen im Training zählen schon ab einem Stern.' },
} as const;
export type ZugId = keyof typeof ZUEGE;

export type Geschlecht = 'frau' | 'mann';
export interface Aussehen {
  haut: number; haar: number; frisur: 'kurz' | 'locken' | 'zopf' | 'glatze' | 'stirnband' | 'pferdeschwanz' | 'lang' | 'bob' | 'dutt';
  statur: 'schmal' | 'athletisch' | 'kraeftig'; groesse: 'klein' | 'mittel' | 'gross'; outfit: string; schlaeger: string;
  /** Spielerin oder Spieler; fehlt die Angabe (Spieler von vor der Auswahl), gilt 'mann' */ geschlecht?: Geschlecht;
  /** Rock (Skort) oder Hose bei kurzen Outfits; fehlt die Angabe, trägt die Spielerin Rock, der Spieler Hose */ unterteil?: 'rock' | 'hose';
}
export interface TourSpieler {
  name: string; hand: 'rechts' | 'links'; rueckhand: 'ein' | 'beid'; stil: StilId; zuege: ZugId[];
  aussehen: Aussehen; werte: Record<WertId, number>; skills: string[];
}
export const PLAENE: Record<PlanId, { name: string; text: string }> = {
  sicher: { name: 'Sicher von hinten', text: 'Wenig Risiko, lange Ballwechsel. Gut gegen Draufgänger, kostet Kraft.' },
  druckRH: { name: 'Druck auf die Rückhand', text: 'Die schwächere Seite des Gegners bespielen.' },
  netz: { name: 'Ans Netz', text: 'Punkte verkürzen. Gut bei starkem Volley und Aufschlag.' },
  tempo: { name: 'Tempo machen', text: 'Früh den direkten Punkt suchen. Mehr Gewinnschläge, mehr Fehler.' },
  variation: { name: 'Tempo rausnehmen', text: 'Slice und Stopp einstreuen, den Rhythmus des Gegners brechen.' },
};

// ---------- Skill-Baum ----------
export interface Knoten { id: string; ast: AstId; name: string; text: string; /** Vorgänger (einer genügt) */ nach: string[]; wert?: WertId; plus?: number; spezial?: boolean; spalte: number; zeile: number; preis: number }
export const AESTE = { aufschlag: 'Aufschlag', netz: 'Netz', angriff: 'Angriff', koerper: 'Körper', verteidigung: 'Verteidigung', konter: 'Konter' } as const;
export type AstId = keyof typeof AESTE;
const ast = (a: AstId, links: [WertId, string], rechts: [WertId, string], sp: [string, string, string][]): Knoten[] => {
  const k = (id: string, name: string, text: string, nach: string[], spalte: number, zeile: number, w?: WertId, spezial = false): Knoten =>
    ({ id: `${a}.${id}`, ast: a, name, text, nach: nach.map((n) => `${a}.${n}`), wert: w, plus: w ? 1 : undefined, spezial, spalte, zeile, preis: spezial ? 4 : zeile < 2 ? 1 : 2 });
  const [lw, ln] = links, [rw, rn] = rechts;
  return [
    k('start', `${AESTE[a]} I`, `Grundlage: ${WERT_NAME[lw]} +1.`, [], 1, 0, lw),
    k('l1', `${ln} I`, `${WERT_NAME[lw]} +1.`, ['start'], 0, 1, lw), k('r1', `${rn} I`, `${WERT_NAME[rw]} +1.`, ['start'], 2, 1, rw),
    k('l2', `${ln} II`, `${WERT_NAME[lw]} +1.`, ['l1'], 0, 2, lw), k('m2', 'Feinschliff', `${WERT_NAME[lw]} und ${WERT_NAME[rw]}: hier +1 auf ${WERT_NAME[rw]}.`, ['l2', 'r2'], 1, 2, rw), k('r2', `${rn} II`, `${WERT_NAME[rw]} +1.`, ['r1'], 2, 2, rw),
    k('l3', `${ln} III`, `${WERT_NAME[lw]} +1.`, ['l2'], 0, 3, lw), k('r3', `${rn} III`, `${WERT_NAME[rw]} +1.`, ['r2'], 2, 3, rw),
    k(sp[0][0], sp[0][1], sp[0][2], ['l3'], 0, 4, undefined, true), k(sp[1][0], sp[1][1], sp[1][2], ['r3'], 2, 4, undefined, true),
  ];
};
export const BAUM: Knoten[] = [
  ...ast('aufschlag', ['aufschlag', 'Tempo'], ['topspin', 'Drall'], [['kanone', 'Kanone', 'Dein erster Aufschlag wird deutlich schneller. Mehr freie Punkte, etwas mehr Fehler.'], ['kick', 'Extremer Kick', 'Dein Kick-Aufschlag springt höher ab und treibt den Gegner nach außen. Der Return wird kürzer.']]),
  ...ast('netz', ['volley', 'Volley'], ['uebersicht', 'Stellungsspiel'], [['wand', 'Die Wand', 'Am Netz erreichst du Bälle, die andere passieren lassen.'], ['schmetter', 'Sicherer Schmetterball', 'Lobs des Gegners werden zum Punkt für dich.']]),
  ...ast('angriff', ['vorhand', 'Vorhand'], ['taktik', 'Spielaufbau'], [['peitsche', 'Vorhand-Peitsche', 'Deine Vorhand macht aus dem Feld mehr Druck bei gleicher Sicherheit.'], ['oeffner', 'Platzöffner', 'Kurz-cross-Winkel landen sicherer und ziehen den Gegner aus dem Feld.']]),
  ...ast('koerper', ['tempo', 'Antritt'], ['ausdauer', 'Ausdauer'], [['sprinter', 'Sprinter', 'Du erreichst kurze Bälle und Stopps deutlich schneller.'], ['marathon', 'Marathon', 'Jede Runde kostet dich ein Viertel weniger Kraft.']]),
  ...ast('verteidigung', ['beinarbeit', 'Beinarbeit'], ['rueckhand', 'Rückhand'], [['gummiwand', 'Gummiwand', 'Aus der Bedrängnis kommen deine Bälle länger und höher zurück.'], ['slicewand', 'Giftiger Slice', 'Dein Slice bleibt flacher, der Gegner kann kaum angreifen.']]),
  ...ast('konter', ['return', 'Return'], ['nerven', 'Nerven'], [['passier', 'Passierschlag im Lauf', 'Gegen Netzangriffe triffst du auch aus dem Lauf präzise.'], ['eiskalt', 'Eiskalt', 'Bei Breakball, Satzball und im Tiebreak machst du weniger Fehler.']]),
];
export const knoten = (id: string): Knoten | undefined => BAUM.find((k) => k.id === id);
export const freischaltbar = (s: TourSpieler, k: Knoten): boolean => !s.skills.includes(k.id) && (k.nach.length === 0 || k.nach.some((n) => s.skills.includes(n)));
/** Fähigkeiten samt Stufen aus dem Skill-Baum */
export function werteMitSkills(s: TourSpieler): Record<WertId, number> {
  const w = { ...s.werte };
  for (const id of s.skills) { const k = knoten(id); if (k?.wert) w[k.wert] = Math.min(HOECHST_WERT + 2, w[k.wert] + (k.plus ?? 1)); }
  return w;
}
export const hat = (s: TourSpieler, spezial: string): boolean => s.skills.some((id) => id.endsWith(`.${spezial}`));

/** Gesamtstärke 0..1 und Sterne (halbe Schritte) */
export function staerke(s: TourSpieler): number {
  const w = werteMitSkills(s), g = (ids: readonly WertId[]) => ids.reduce((a, i) => a + w[i], 0) / ids.length;
  const m = g(GRUPPEN.technik.werte) * 0.5 + g(GRUPPEN.koerper.werte) * 0.28 + g(GRUPPEN.kopf.werte) * 0.22;
  return klemme((m - START_WERT) / (HOECHST_WERT - START_WERT - 1), 0, 1);
}
export const sterne = (x: number): number => Math.round((0.5 + x * 4.5) * 2) / 2;

/**
 * Übersetzt den Tour-Spieler in das Profil, mit dem der Simulator rechnet. `kraft` 0..100, `form` −10..+10.
 * Müdigkeit kostet vor allem Beine, Form verschiebt die Spielstärke leicht.
 */
export function profil(s: TourSpieler, kraft = 100, form = 0, plan?: PlanId): Profil {
  const w = werteMitSkills(s), st = staerke(s);
  const muede = klemme((70 - kraft) / 70, 0, 1);
  const rel = (v: number, mitte = 11) => klemme((v - mitte) / 2.6, -2, 2);
  const kopf = (w.nerven + w.konzentration + w.kampfgeist) / 3;
  let lk = misch(21, 3, st) - form * 0.12 + muede * 2.5 - (kopf - 10) * 0.12;
  if (hat(s, 'eiskalt')) lk -= 0.5;
  if (hat(s, 'gummiwand')) lk -= 0.3;
  return {
    name: s.name, lk: klemme(lk, 1, 25), hand: s.hand, stil: s.stil, plan,
    nervenstark: s.zuege.includes('nervenstark'), kaempfer: s.zuege.includes('kaempfer'), rueckhandArt: s.rueckhand,
    vorhand: klemme(rel((w.vorhand * 2 + w.topspin) / 3) + (hat(s, 'peitsche') ? 0.5 : 0) + (hat(s, 'oeffner') ? 0.2 : 0), -2, 2),
    rueckhand: klemme(rel((w.rueckhand * 2 + w.slice) / 3) + (hat(s, 'slicewand') ? 0.4 : 0) + (hat(s, 'passier') ? 0.2 : 0), -2, 2),
    laufen: klemme(rel((w.tempo + w.beinarbeit) / 2) - muede * 1.6 + (hat(s, 'sprinter') ? 0.5 : 0), -2, 2),
    netz: klemme(rel((w.volley * 2 + w.uebersicht) / 3) + (hat(s, 'wand') ? 0.5 : 0) + (hat(s, 'schmetter') ? 0.3 : 0), -2, 2),
    aufschlag: klemme(rel(w.aufschlag) + (hat(s, 'kanone') ? 0.5 : 0) + (hat(s, 'kick') ? 0.5 : 0), -2, 2),
  };
}

// ---------- Kalender, Auslosung, Punkte ----------
export type Kategorie = 250 | 500 | 1000 | 2000;
/** Punkte nach ATP: Sieg, Finale, Halbfinale, Viertelfinale, Achtelfinale, Runde der 32 */
export const PUNKTE: Record<Kategorie, number[]> = { 250: [250, 165, 100, 50, 25, 13], 500: [500, 330, 200, 100, 50, 25], 1000: [1000, 650, 400, 200, 100, 50], 2000: [2000, 1300, 800, 400, 200, 100] };
export const GEWERTET = 18, WOCHEN_GUELTIG = 52;
/** `runden`: Zahl der Runden des Turniers; `gewonnen`: gewonnene Runden. Wer in der ersten Runde verliert, bekommt nichts. */
export function punkteFuer(kat: Kategorie, runden: number, gewonnen: number): number {
  if (gewonnen <= 0) return 0;
  return PUNKTE[kat][runden - gewonnen] ?? 0;
}
export const RUNDEN_NAME = (runden: number, runde: number): string => ['Finale', 'Halbfinale', 'Viertelfinale', 'Achtelfinale', 'Runde der 32'][runden - 1 - runde] ?? `Runde ${runde + 1}`;
// Namen ohne Jahreszeit: Der 13-Wochen-Rhythmus wandert durchs Jahr, ein „Pfingst-Cup“ fiele sonst auf Weihnachten.
const NAMEN: Record<Kategorie, string[]> = {
  250: ['Flutlicht-Cup', 'Clubhaus-Open', 'Grundlinien-Cup', 'Sandplatz-Open', 'Terrassen-Cup', 'Netzroller-Open', 'Linien-Cup', 'Hallen-Open', 'Theken-Cup', 'Vereins-Open'],
  500: ['Oberthal-Cup', 'Blies-Cup', 'Schaumberg-Cup', 'Bostalsee-Cup', 'Nordsaar-Cup', 'Sankt-Wendel-Cup', 'Hochwald-Cup'],
  1000: ['Saar-Masters', 'Hunsrück-Masters', 'Oberthal-Masters', 'Bostalsee-Masters', 'Nahe-Masters'],
  2000: ['Oberthal Open', 'Saarland-Slam', 'Centercourt-Slam', 'Club-Slam'],
};
/** Montag (UTC) der Woche eines Datums als JJJJ-MM-TT */
export function montag(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())), wt = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - wt); return t.toISOString().slice(0, 10);
}
export const wochenNr = (mo: string): number => Math.floor(Date.parse(`${mo}T00:00:00Z`) / (7 * 86400000));
/** Turnier einer Woche: Kategorie im festen Rhythmus (13 Wochen: 4 große Blöcke im Jahr), Name dazu */
export function turnierDerWoche(mo: string): { kategorie: Kategorie; name: string } {
  const n = wochenNr(mo), i = ((n % 13) + 13) % 13, zyklus = Math.floor(n / 13);
  const kategorie: Kategorie = i === 6 ? 2000 : i === 2 || i === 10 ? 1000 : i % 2 === 0 ? 500 : 250;
  const liste = NAMEN[kategorie], je = kategorie === 2000 ? 1 : kategorie === 1000 ? 2 : kategorie === 500 ? 4 : 6;
  const lauf = kategorie === 2000 ? 0 : kategorie === 1000 ? (i === 2 ? 0 : 1) : kategorie === 500 ? [0, 4, 8, 12].indexOf(i) : [1, 3, 5, 7, 9, 11].indexOf(i);
  return { kategorie, name: liste[(((zyklus * je + lauf) % liste.length) + liste.length) % liste.length] };
}
/** Feldgröße: nächste Zweierpotenz, mindestens 8, höchstens 32 */
export const feldGroesse = (gemeldet: number): number => (gemeldet <= 8 ? 8 : gemeldet <= 16 ? 16 : 32);
/** Setzplätze im Tableau: 1 oben, 2 unten, 3/4 in den Hälften … (Positionen 0..n−1) */
export function setzOrdnung(n: number): number[] {
  let o = [0];
  while (o.length < n) { const m = o.length * 2; o = o.flatMap((p) => [p, m - 1 - p]); }
  return o;
}
/** Abendtermine der Runden in Tagen nach dem Montag (0 = Montag): Finale immer Sonntag */
export const rundenTage = (runden: number): number[] => (runden <= 3 ? [3, 5, 6] : runden === 4 ? [1, 3, 5, 6] : [1, 2, 3, 5, 6]).slice(-runden);

/** Computergegner zum Auffüllen: je Kategorie stärker */
const CPU_NAMEN = ['Bruno Ballwand', 'Sven Slice', 'Vera Volley', 'Theo Topspin', 'Lina Links', 'Rico Risiko', 'Carla Center', 'Paul Passier', 'Nora Netz', 'Kai Kick', 'Greta Grundlinie', 'Otto Out', 'Ida Inside', 'Max Mondball', 'Tina Tiebreak', 'Leo Lob', 'Ella Ass', 'Finn Filz', 'Rosa Return', 'Emil Einstand', 'Hanna Halbvolley', 'Jonas Longline', 'Mara Matchball', 'Ben Break', 'Lotte Linie', 'Till Tempo', 'Pia Punkt', 'Uwe Unterschnitt', 'Vicky Vorteil', 'Wim Winkel', 'Zoe Zweiter', 'Anton Aufsteiger'];
/** Vornamen der Computergegnerinnen – sie bekommen beim Zuschauen die Figur einer Spielerin */
const CPU_FRAUEN = ['Vera', 'Lina', 'Carla', 'Nora', 'Greta', 'Ida', 'Tina', 'Ella', 'Rosa', 'Hanna', 'Mara', 'Lotte', 'Pia', 'Vicky', 'Zoe'];
/** Trägt der Computergegner einen der weiblichen Vornamen? */
export const cpuFrau = (name: string): boolean => CPU_FRAUEN.includes(name.split(' ')[0]);
/**
 * Aussehen eines Computergegners, fest aus dem Namen abgeleitet (eigene Prüfsumme, kein Zufall des Spielmotors):
 * derselbe Name sieht immer gleich aus, und der Spielverlauf bleibt unberührt.
 */
export function cpuAussehen(name: string): Aussehen {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619) >>> 0;
  const zug = (n: number) => { h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; h = (h ^ (h >>> 13)) >>> 0; return h % n; };
  const frau = cpuFrau(name);
  const frisuren: Aussehen['frisur'][] = frau ? ['pferdeschwanz', 'lang', 'bob', 'dutt', 'zopf', 'locken'] : ['kurz', 'kurz', 'locken', 'stirnband', 'glatze'];
  return {
    geschlecht: frau ? 'frau' : 'mann', haut: zug(5), haar: zug(5), frisur: frisuren[zug(frisuren.length)],
    statur: (['schmal', 'athletisch', 'athletisch', 'kraeftig'] as const)[zug(4)], groesse: (['klein', 'mittel', 'mittel', 'gross'] as const)[zug(4)],
    outfit: ['training', 'polo', 'training', 'polo', 'hoodie'][zug(5)], schlaeger: ['schwarz', 'weiss', 'navy'][zug(3)],
  };
}
const CPU_STILE: StilId[] = ['konter', 'slice', 'netz', 'grundlinie', 'allround', 'angriff', 'allround'];
export function cpuSpieler(nr: number, kat: Kategorie, r: Zufall): Profil {
  const mitte = kat === 2000 ? 12 : kat === 1000 ? 14 : kat === 500 ? 16 : 18, w = () => Math.round((r() - 0.5) * 3);
  return { name: CPU_NAMEN[nr % CPU_NAMEN.length], lk: klemme(mitte + (r() - 0.5) * 7, 4, 23), hand: r() < 0.12 ? 'links' : 'rechts', stil: CPU_STILE[nr % CPU_STILE.length], vorhand: w(), rueckhand: w(), laufen: w(), netz: w(), aufschlag: w() };
}

// ---------- Kraft und Form ----------
export const KRAFT_TAG = 7, FORM_MAX = 10;
/** Kraftverlust eines Spiels: Grundpreis plus Länge */
export function kraftKosten(saetze: number, spiele: number, s: TourSpieler): number {
  const w = werteMitSkills(s), k = (9 + saetze * 3 + spiele * 0.35) * misch(1.2, 0.75, klemme((w.ausdauer - 6) / 14, 0, 1));
  return Math.round(k * (hat(s, 'marathon') ? 0.75 : 1));
}
export function kraftProTag(s: TourSpieler): number {
  const w = werteMitSkills(s);
  return Math.round(KRAFT_TAG * misch(0.8, 1.35, klemme((w.erholung - 6) / 14, 0, 1)) * (s.zuege.includes('erholt') ? 1.3 : 1));
}
export function formNach(form: number, sieg: boolean, s: TourSpieler): number {
  const f = s.zuege.includes('ruhig') ? 0.5 : 1;
  return klemme(Math.round((form + (sieg ? 2 : -1.5) * f) * 10) / 10, -FORM_MAX, FORM_MAX);
}
/** Neuer Spieler mit Grundwerten; die Startpunkte verteilt der Mensch selbst */
export function neuerSpieler(name: string): TourSpieler {
  return {
    name, hand: 'rechts', rueckhand: 'beid', stil: 'allround', zuege: [],
    aussehen: { haut: 1, haar: 0, frisur: 'kurz', statur: 'athletisch', groesse: 'mittel', outfit: 'vereinsshirt', schlaeger: 'schwarz' },
    werte: Object.fromEntries(ALLE_WERTE.map((w) => [w, START_WERT])) as Record<WertId, number>, skills: [],
  };
}
export { zufall };
