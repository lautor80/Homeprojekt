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

// ---------- Coaches ----------
/**
 * Was ein Coach nebenbei bewirkt – jede Wirkung nutzt eine Regel, die es ohnehin gibt:
 * trainingWoche (ein Trainingspunkt mehr je Woche aus Übungen), erholung (Kraft je Tag), formNiederlage (Formverlust),
 * nervenstark und kaempfer (Zusatz im Spielmotor wie die gleichnamigen Charakterzüge), wechsel (ein Matchplan-Wechsel mehr),
 * kraftKosten (Kraft je Spiel), trainingStern (Übungen zählen ab einem Stern), formSieg (Formgewinn), spezialSkill (Preis).
 */
export type CoachEffekt = 'trainingWoche' | 'erholung' | 'formNiederlage' | 'nervenstark' | 'wechsel' | 'kraftKosten' | 'trainingStern' | 'kaempfer' | 'formSieg' | 'spezialSkill';
/** Erfolge und Ranglistenplatz – daran hängt, welche Coaches frei sind */
export interface CoachStand extends Erfolge { rang: number | null }
export interface Coach {
  name: string; /** z. B. „Techniktrainerin“ */ rolle: string; /** ein Satz zum Charakter */ art: string;
  /** Spezialgebiet: Diese Fähigkeiten kosten beim Steigern 1 Punkt weniger (mindestens 1) */ werte: readonly WertId[];
  effekt: CoachEffekt; /** die Nebenwirkung in Worten */ wirkung: string;
  /** Sprüche des Coachs (Du-Form) für „Mein Spieler“ und das Training */ tipps: readonly string[];
  /** Bedingung in Worten und Prüfung; die drei Start-Coaches sind immer frei */ bedingung: string; frei: (e: CoachStand) => boolean;
}
const immer = () => true;
/**
 * Zehn erfundene Coaches. Die Kennungen `technik`, `koerper` und `kopf` sind die drei Trainer der ersten Fassung – wer einen
 * davon gewählt hat, behält ihn. Die übrigen schalten Erfolge frei (geprüft beim Wählen, auf dem Server).
 */
export const COACHES = {
  technik: {
    name: 'Tessa Treffpunkt', rolle: 'Techniktrainerin', art: 'Geduldig und genau. Sie hört am Klang, ob du den Ball sauber triffst.', werte: GRUPPEN.technik.werte,
    effekt: 'trainingWoche', wirkung: 'Aus den Übungen im Training holst du 7 statt 6 Trainingspunkte je Woche.',
    tipps: ['Erst der Treffpunkt, dann das Tempo. Triff den Ball vor dem Körper.', 'Schwing durch, auch wenn es eng wird. Ein halber Schlag ist ein ganzer Fehler.', 'Eine Übung mehr schadet nie. Sauber geht vor schnell.'],
    bedingung: 'Von Anfang an frei', frei: immer,
  },
  koerper: {
    name: 'Kuno Kondition', rolle: 'Fitnesstrainer', art: 'Immer gut gelaunt, auch beim zehnten Sprint. Pausen plant er wie Trainingseinheiten.', werte: GRUPPEN.koerper.werte,
    effekt: 'erholung', wirkung: 'Deine Kraft kommt pro Tag um 15 % schneller zurück.',
    tipps: ['Wer den ersten Schritt macht, hat den Ball schon halb.', 'Zurück in die Mitte, bevor du dem Ball nachschaust.', 'Pause ist auch Training. Morgen bist du wieder frisch.'],
    bedingung: 'Von Anfang an frei', frei: immer,
  },
  kopf: {
    name: 'Mira Matchball', rolle: 'Mentaltrainerin', art: 'Ruhig, klar, nie laut. Nach einer Niederlage fragt sie zuerst, was gut war.', werte: GRUPPEN.kopf.werte,
    effekt: 'formNiederlage', wirkung: 'Eine Niederlage kostet dich weniger Form: 1 statt 1,5.',
    tipps: ['Der letzte Punkt ist vorbei. Spiel den nächsten.', 'Atme aus, bevor du aufschlägst. Dann erst der Ballwurf.', 'Ein guter Plan bleibt gut, auch wenn der Ball knapp im Aus landet.'],
    bedingung: 'Von Anfang an frei', frei: immer,
  },
  aufschlag: {
    name: 'Arno Ass', rolle: 'Aufschlag-Coach', art: 'Redet wenig und zählt jeden ersten Aufschlag mit.', werte: ['aufschlag', 'return', 'topspin', 'nerven'],
    effekt: 'nervenstark', wirkung: 'Im entscheidenden Satz (Match-Tiebreak) spielst du etwas besser – wie mit dem Zug „Nervenstark“. Hast du den Zug schon, kommt nichts dazu.',
    tipps: ['Der zweite Aufschlag gewinnt das Spiel. Spiel ihn mit Drall, nicht mit Angst.', 'Beim Return: kurzer Ausholweg, lang in die Mitte.', 'Im Tiebreak zählt der erste Aufschlag doppelt. Nimm dir die Zeit.'],
    bedingung: 'Gewinne dein erstes Spiel', frei: (e) => e.siege >= 1,
  },
  taktik: {
    name: 'Viktor Variante', rolle: 'Taktik-Coach', art: 'Sieht das Spiel wie ein Schachbrett und hat immer einen zweiten Plan in der Tasche.', werte: ['taktik', 'uebersicht', 'slice', 'stopp'],
    effekt: 'wechsel', wirkung: 'In deinem laufenden Spiel darfst du den Matchplan 4-mal statt 3-mal wechseln.',
    tipps: ['Klappt Plan A nicht, wechsle. Stur verlieren kann jeder.', 'Spiel dorthin, wo dein Gegner nicht gern steht.', 'Nimm das Tempo raus, wenn er den Rhythmus gefunden hat.'],
    bedingung: 'Spiele 3 Turniere', frei: (e) => e.turniere >= 3,
  },
  athletik: {
    name: 'Jule Laufweg', rolle: 'Athletik-Coach', art: 'Früher Leichtathletin. Sie findet für jeden Ball den kürzeren Weg.', werte: ['tempo', 'beinarbeit', 'ausdauer', 'return'],
    effekt: 'kraftKosten', wirkung: 'Jedes Spiel kostet dich 10 % weniger Kraft.',
    tipps: ['Kleine Schritte vor dem Schlag, große Schritte auf dem Weg dorthin.', 'Lange Ballwechsel gewinnst du mit den Beinen.', 'Teil dir die Kraft ein. Das Turnier endet am Sonntag, nicht am Dienstag.'],
    bedingung: 'Gewinne 5 Spiele', frei: (e) => e.siege >= 5,
  },
  gefuehl: {
    name: 'Bodo Ballgefühl', rolle: 'Übungsleiter', art: 'Lobt zuerst und verbessert dann. Bei ihm üben auch die gern, die sonst nie üben.', werte: ['volley', 'stopp', 'slice', 'konzentration'],
    effekt: 'trainingStern', wirkung: 'Übungen im Training bringen schon ab einem Stern einen Trainingspunkt – wie mit dem Zug „Trainingsfleißig“. Hast du den Zug schon, kommt nichts dazu.',
    tipps: ['Weiche Hand am Netz. Der Ball soll sterben, nicht fliegen.', 'Der Stopp lohnt sich, wenn dein Gegner weit hinten steht.', 'Jede Übung zählt. Auch die, die heute nur halb geklappt hat.'],
    bedingung: 'Spiele 8 Turniere', frei: (e) => e.turniere >= 8,
  },
  kampf: {
    name: 'Rudi Rückstand', rolle: 'Wettkampf-Coach', art: 'Hat selbst mehr Spiele gedreht als glatt gewonnen. Aufgeben kennt er nicht.', werte: ['kampfgeist', 'ausdauer', 'rueckhand', 'return'],
    effekt: 'kaempfer', wirkung: 'Liegst du nach Sätzen zurück, spielst du etwas besser – wie mit dem Zug „Kämpfer“. Hast du den Zug schon, kommt nichts dazu.',
    tipps: ['Ein Satz Rückstand ist nur ein Satz. Der nächste beginnt bei null.', 'Mach den Ballwechsel lang, wenn es eng wird. Der andere wird auch nervös.', 'Hol dir erst dein Aufschlagspiel. Dann schauen wir weiter.'],
    bedingung: 'Erreiche ein Halbfinale', frei: (e) => e.halbfinale >= 1,
  },
  titel: {
    name: 'Hedi Henkelpott', rolle: 'Turnier-Coach', art: 'Kennt jede Siegerehrung der Region und weiß, wie man eine Serie am Laufen hält.', werte: ['vorhand', 'aufschlag', 'nerven', 'konzentration'],
    effekt: 'formSieg', wirkung: 'Ein Sieg hebt deine Form stärker: um 2,5 statt 2.',
    tipps: ['Nach dem Sieg ist vor der nächsten Runde. Bleib bei dem, was geklappt hat.', 'Geh mit deiner Vorhand in den Ball, wenn du vorn liegst.', 'Große Punkte spielst du auf deine sichere Seite.'],
    bedingung: 'Gewinne ein Turnier', frei: (e) => e.titel >= 1,
  },
  feinschliff: {
    name: 'Fred Feinschliff', rolle: 'Spezial-Coach', art: 'Arbeitet nur an Einzelheiten. Für ihn ist kein Schlag je ganz fertig.', werte: ['vorhand', 'rueckhand', 'taktik', 'volley'],
    effekt: 'spezialSkill', wirkung: 'Spezial-Skills im Skill-Baum kosten 3 statt 4 Trainingspunkte.',
    tipps: ['Das letzte bisschen macht den Unterschied. Übe, was schon gut ist.', 'Ein besonderer Schlag reicht. Du musst nur wissen, wann du ihn spielst.', 'Schau dir an, wie dein Gegner den Schläger hält. Dann weißt du, was kommt.'],
    bedingung: 'Stehe unter den besten 10 der Rangliste', frei: (e) => e.rang !== null && e.rang <= 10,
  },
} as const satisfies Record<string, Coach>;
export type CoachId = keyof typeof COACHES;
/** frühere Bezeichnung in API und Datenbank (`trainer`) */
export type TrainerId = CoachId;
export const COACH_IDS = Object.keys(COACHES) as CoachId[];
export const coach = (id: CoachId | null | undefined): Coach | null => (id ? COACHES[id] ?? null : null);
/** Den Coach darf man frühestens nach so vielen Tagen wieder wechseln */
export const TRAINER_SPERRE_TAGE = 28;
/** Gruppe einer Fähigkeit */
export function gruppeVon(w: WertId): GruppeId {
  return (Object.keys(GRUPPEN) as GruppeId[]).find((g) => (GRUPPEN[g].werte as readonly WertId[]).includes(w)) ?? 'technik';
}
/** Macht der Coach diese Fähigkeit beim Steigern billiger? */
export const coachRabatt = (id: CoachId | null | undefined, w: WertId): boolean => !!coach(id)?.werte.includes(w);
/** Hat der Coach diese Nebenwirkung? */
export const coachEffekt = (id: CoachId | null | undefined, e: CoachEffekt): boolean => coach(id)?.effekt === e;
/** Kennungen der Coaches, die mit diesen Erfolgen wählbar sind */
export const coachesFrei = (e: CoachStand): CoachId[] => COACH_IDS.filter((id) => COACHES[id].frei(e));
/** Spruch des Tages: wechselt täglich, bleibt am selben Tag gleich */
export const coachTipp = (id: CoachId, tag: number = Math.floor(Date.now() / 86400000)): string => { const t = COACHES[id].tipps; return t[((tag % t.length) + t.length) % t.length]; };
/** Preis eines Skills: Spezial-Skills kosten mit dem passenden Coach einen Punkt weniger */
export const skillPreis = (k: Knoten, id?: CoachId | null): number => (k.spezial && coachEffekt(id, 'spezialSkill') ? k.preis - 1 : k.preis);
/** Ab so vielen Sternen bringt eine Übung einen Trainingspunkt */
export const trainingSterne = (s: TourSpieler, id?: CoachId | null): number => (s.zuege.includes('trainingsfleissig') || coachEffekt(id, 'trainingStern') ? 1 : 2);
/** Trainingspunkte aus Übungen: höchstens so viele je Woche */
export const TRAINING_WOCHE = 6;
export const trainingWoche = (id?: CoachId | null): number => TRAINING_WOCHE + (coachEffekt(id, 'trainingWoche') ? 1 : 0);
/** So oft darf der Matchplan im eigenen laufenden Spiel gewechselt werden (`wechselPlus` friert `profil()` ein) */
export const wechselMax = (p: Pick<Profil, 'wechselPlus'>): number => WECHSEL_MAX + (p.wechselPlus ?? 0);

// ---------- Erfolge (Outfits dazu: kollektion.ts), echtes Tennis ----------
/**
 * Erfolge eines Spielers. Die letzten vier Zahlen kamen mit der Vereinskollektion dazu (`kollektion.ts`): erreichte Finals,
 * Gutschriften aus echtem Tennis, gespielte Turniere im Dezember. Fehlen sie (ältere Aufrufer), gelten sie als 0.
 */
export interface Erfolge { siege: number; turniere: number; halbfinale: number; titel: number; finale?: number; echt?: number; dezember?: number }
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
  /** Rock (Skort), kurze Hose oder lange Hose (Sweatpants); fehlt die Angabe, trägt die Spielerin Rock, der Spieler Hose */ unterteil?: 'rock' | 'hose' | 'lang';
  /** Kopfbedeckung aus der Vereinskollektion (Kennung aus `KOPF` in kollektion.ts); fehlt die Angabe: keine */ kopf?: string;
}
export interface TourSpieler {
  name: string; hand: 'rechts' | 'links'; rueckhand: 'ein' | 'beid'; stil: StilId; zuege: ZugId[];
  aussehen: Aussehen; werte: Record<WertId, number>; skills: string[];
}
export const PLAENE: Record<PlanId, { name: string; text: string }> = {
  sicher: { name: 'Sicher von hinten', text: 'Wenig Risiko, lange Ballwechsel. Gut gegen Draufgänger, schwach gegen Konterspieler.' },
  konter: { name: 'Kontern und passieren', text: 'Alles zurückbringen, am Netz vorbei oder darüber spielen. Gut, wenn deine Laufarbeit eine Stärke ist, und gegen Netzstürmer. Schwach gegen Slice-Künstler.' },
  druckRH: { name: 'Druck auf die Rückhand', text: 'Gut, wenn die Rückhand des Gegners schwächer ist als die Vorhand.' },
  druckVH: { name: 'Druck auf die Vorhand', text: 'Gut, wenn die Vorhand des Gegners schwächer ist als die Rückhand.' },
  vorhand: { name: 'Vorhand diktieren', text: 'Mit der eigenen Vorhand Druck machen, mit der Rückhand sicher bleiben. Gut, wenn deine Vorhand eine Stärke ist.' },
  tempo: { name: 'Tempo machen', text: 'Früh den direkten Punkt suchen. Gut gegen Gegner mit schwacher Laufarbeit.' },
  returnDruck: { name: 'Aufschlag angreifen', text: 'Schon mit dem Return Druck machen. Gut, wenn der Aufschlag des Gegners eine Schwäche ist.' },
  netz: { name: 'Ans Netz', text: 'Punkte verkürzen. Gut, wenn dein Netzspiel eine Stärke ist, und gegen Konterspieler.' },
  aufschlagNetz: { name: 'Serve-and-Volley', text: 'Dem eigenen Aufschlag gleich ans Netz folgen. Gut, wenn dein Aufschlag eine Stärke ist.' },
  variation: { name: 'Tempo rausnehmen', text: 'Slice und Stopp einstreuen. Gut gegen Topspin-Spieler, schwach gegen Slice-Künstler.' },
  locken: { name: 'Nach vorn locken', text: 'Mit dem Stopp nach vorn holen, dann vorbei oder darüber spielen. Gut, wenn das Netzspiel des Gegners eine Schwäche ist, schwach gegen Netzstürmer.' },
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

/** Achsen des Netzdiagramms: acht Bereiche, jeder der Schnitt seiner Fähigkeiten */
export const ACHSEN: readonly [string, readonly WertId[]][] = [
  ['Aufschlag', ['aufschlag']], ['Return', ['return']], ['Vorhand', ['vorhand', 'topspin']], ['Rückhand', ['rueckhand', 'slice']],
  ['Laufarbeit', ['tempo', 'beinarbeit']], ['Ausdauer', ['ausdauer', 'erholung']], ['Kopf', ['nerven', 'uebersicht', 'taktik', 'kampfgeist', 'konzentration']], ['Netz', ['volley', 'stopp']],
];
export interface Achse { name: string; /** Skala der Fähigkeiten: 8 (Start) bis 22 */ v: number }
export function achsenVon(s: TourSpieler): Achse[] {
  const w = werteMitSkills(s);
  return ACHSEN.map(([name, ids]) => ({ name, v: ids.reduce((a, i) => a + w[i], 0) / ids.length }));
}
/** Ab so viel Abstand zum eigenen Schnitt gilt ein Bereich als Stärke oder Schwäche */
const AUFFAELLIG = 0.75;
/** Die bis zu drei auffälligsten Bereiche über und unter dem eigenen Schnitt; ausgeglichene Spieler haben keine */
export function staerkenSchwaechen(werte: Achse[]): { staerken: string[]; schwaechen: string[] } {
  const mitte = werte.reduce((a, x) => a + x.v, 0) / Math.max(1, werte.length);
  const oben = werte.filter((x) => x.v - mitte >= AUFFAELLIG).sort((a, b) => b.v - a.v), unten = werte.filter((x) => mitte - x.v >= AUFFAELLIG).sort((a, b) => a.v - b.v);
  return { staerken: oben.slice(0, 3).map((x) => x.name), schwaechen: unten.slice(0, 3).map((x) => x.name) };
}
/** Computergegner haben keine 17 Fähigkeiten: Achsen und Stärke aus dem Profil, umgekehrt gerechnet wie in `profil()` */
export function achsenCpu(p: Profil): Achse[] {
  return ([['Aufschlag', p.aufschlag], ['Vorhand', p.vorhand], ['Rückhand', p.rueckhand], ['Laufarbeit', p.laufen], ['Netz', p.netz]] as const).map(([name, x]) => ({ name, v: 11 + x * 2.6 }));
}
export const staerkeCpu = (p: Pick<Profil, 'lk'>): number => klemme((21 - p.lk) / 18, 0, 1);

/**
 * Übersetzt den Tour-Spieler in das Profil, mit dem der Simulator rechnet. `kraft` 0..100, `form` −10..+10.
 * Müdigkeit kostet vor allem Beine, Form verschiebt die Spielstärke leicht. `coachId`: Nebenwirkung des Coachs im Spiel.
 */
export function profil(s: TourSpieler, kraft = 100, form = 0, plan?: PlanId, coachId?: CoachId | null): Profil {
  const w = werteMitSkills(s), st = staerke(s);
  const muede = klemme((70 - kraft) / 70, 0, 1);
  const rel = (v: number, mitte = 11) => klemme((v - mitte) / 2.6, -2, 2);
  const kopf = (w.nerven + w.konzentration + w.kampfgeist) / 3;
  let lk = misch(21, 3, st) - form * 0.12 + muede * 2.5 - (kopf - 10) * 0.12;
  if (hat(s, 'eiskalt')) lk -= 0.5;
  if (hat(s, 'gummiwand')) lk -= 0.3;
  return {
    name: s.name, lk: klemme(lk, 1, 25), hand: s.hand, stil: s.stil, plan,
    nervenstark: s.zuege.includes('nervenstark') || coachEffekt(coachId, 'nervenstark'), kaempfer: s.zuege.includes('kaempfer') || coachEffekt(coachId, 'kaempfer'), rueckhandArt: s.rueckhand,
    ...(coachEffekt(coachId, 'wechsel') ? { wechselPlus: 1 } : {}),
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
// Angelehnt an die ATP-Tour, mit Orten aus der Gegend; keine echten Turnier- oder Markennamen. Schon angelegte Turniere
// behalten ihren gespeicherten Namen.
const NAMEN: Record<Kategorie, string[]> = {
  250: ['Theken Classic', 'Nordsaar Open', 'Bliesbane International', 'Schaumberg Alpencup', 'Winterbach-Salem Open', 'Grand Prix Steinberg-Deckenhardt', 'Ostertal International', 'Rasenmäher Open', 'Balkonien Championships', 'Ziegelmehl Championships'],
  500: ['Clubhaus Championships', 'Oberthaler Hallen Open', 'Rio de la Blies Open', 'Nahe Dubai Championships', 'Trofeo Conde de Schaumberg', 'Saar Indoors', 'Ersatzbank Open'],
  1000: ['Blies Wells Masters', 'Bostalsee Beach Open', 'Monte Schaumberg Masters', 'Güdesweiler Masters', 'Hallen-Masters Oberthal'],
  2000: ['Oberthal Open', 'Roland Gronig', 'Wimblethal', 'U. S. Open (Unser Saarland Open)'],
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
    outfit: ['training', 'polo', 'vereinsshirt', 'light', 'established', 'hype', 'origin', 'hoodie'][zug(8)], schlaeger: ['schwarz', 'weiss', 'navy'][zug(3)],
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
export function kraftKosten(saetze: number, spiele: number, s: TourSpieler, coachId?: CoachId | null): number {
  const w = werteMitSkills(s), k = (9 + saetze * 3 + spiele * 0.35) * misch(1.2, 0.75, klemme((w.ausdauer - 6) / 14, 0, 1));
  return Math.round(k * (hat(s, 'marathon') ? 0.75 : 1) * (coachEffekt(coachId, 'kraftKosten') ? 0.9 : 1));
}
export function kraftProTag(s: TourSpieler, coachId?: CoachId | null): number {
  const w = werteMitSkills(s);
  return Math.round(KRAFT_TAG * misch(0.8, 1.35, klemme((w.erholung - 6) / 14, 0, 1)) * (s.zuege.includes('erholt') ? 1.3 : 1) * (coachEffekt(coachId, 'erholung') ? 1.15 : 1));
}
export function formNach(form: number, sieg: boolean, s: TourSpieler, coachId?: CoachId | null): number {
  const f = s.zuege.includes('ruhig') ? 0.5 : 1;
  const schritt = sieg ? (coachEffekt(coachId, 'formSieg') ? 2.5 : 2) : (coachEffekt(coachId, 'formNiederlage') ? -1 : -1.5);
  return klemme(Math.round((form + schritt * f) * 10) / 10, -FORM_MAX, FORM_MAX);
}
// ---------- Forderungsspiele ----------
/**
 * Forderungsspiel außer der Reihe: zählt für Form, Kraft und Trainingspunkte, nie für die Rangliste.
 *  - jeWoche: so viele gewertete Forderungsspiele hat ein Spieler höchstens je Woche (als Fordernder und Geforderter zusammen);
 *    gegen denselben Gegner höchstens eines je Woche
 *  - offenMax: so viele eigene Forderungen dürfen zugleich auf Antwort warten; tageOffen: danach verfällt eine Forderung
 *  - kraftMin: Kraft in Prozent, die man zum Fordern und zum Annehmen mindestens braucht
 *  - kraft: Anteil der Kraft, die ein gleich langes Turnierspiel kostet
 *  - formSieg / formNiederlage: Fleißpunkte für die Form – auch die Niederlage bringt etwas (Turnier: +2 / −1,5)
 *  - punkteSieg / punkteNiederlage: Trainingspunkte, gutgeschrieben sobald das Ergebnis sichtbar ist
 *  - vorlaufMin: frühestens so viele Minuten nach dem Annehmen beginnt das Spiel (zur nächsten vollen Viertelstunde)
 */
export const FORDERUNG = {
  jeWoche: 2, offenMax: 3, tageOffen: 3, kraftMin: 30, kraft: 0.5, formSieg: 1, formNiederlage: 0.3, punkteSieg: 2, punkteNiederlage: 1, vorlaufMin: 10,
} as const;
/** Kraftverlust eines Forderungsspiels: die Hälfte eines gleich langen Turnierspiels (mit Ausdauer, Skill und Coach), mindestens 1 */
export const forderungKraft = (saetze: number, spiele: number, s: TourSpieler, coachId?: CoachId | null): number =>
  Math.max(1, Math.round(kraftKosten(saetze, spiele, s, coachId) * FORDERUNG.kraft));
/** Form nach einem Forderungsspiel: Sieg +1 (mit dem Coach für Formgewinn ein Viertel mehr), Niederlage +0,3; „Ruhig“ halbiert beides */
export function forderungForm(form: number, sieg: boolean, s: TourSpieler, coachId?: CoachId | null): number {
  const f = s.zuege.includes('ruhig') ? 0.5 : 1;
  const schritt = sieg ? FORDERUNG.formSieg * (coachEffekt(coachId, 'formSieg') ? 1.25 : 1) : FORDERUNG.formNiederlage;
  return klemme(Math.round((form + schritt * f) * 10) / 10, -FORM_MAX, FORM_MAX);
}
/** Trainingspunkte für ein Forderungsspiel */
export const forderungPunkte = (sieg: boolean): number => (sieg ? FORDERUNG.punkteSieg : FORDERUNG.punkteNiederlage);

/** Neuer Spieler mit Grundwerten; die Startpunkte verteilt der Mensch selbst */
export function neuerSpieler(name: string): TourSpieler {
  return {
    name, hand: 'rechts', rueckhand: 'beid', stil: 'allround', zuege: [],
    aussehen: { haut: 1, haar: 0, frisur: 'kurz', statur: 'athletisch', groesse: 'mittel', outfit: 'vereinsshirt', schlaeger: 'schwarz' },
    werte: Object.fromEntries(ALLE_WERTE.map((w) => [w, START_WERT])) as Record<WertId, number>, skills: [],
  };
}
export { zufall };

/** So viele Tage nach Spielbeginn lässt sich ein Spiel ansehen; das Ergebnis bleibt danach dauerhaft stehen */
export const ANSEHEN_TAGE = 2;
export const ansehbar = (termin: string | Date, jetzt: Date = new Date()): boolean => jetzt.getTime() - new Date(termin).getTime() < ANSEHEN_TAGE * 86400000;
