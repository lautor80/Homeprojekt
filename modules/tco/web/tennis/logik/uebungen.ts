import { LAENGE, vz, type Punkt2, type Zufall } from './platz';
import type { Profil, StilId } from './spieler';
import { ampel, type Lage, type Wahl } from './taktik';

/**
 * Tennissimulator – Übungen des Trainingsmodus. Jede Übung stellt eine typische Spielsituation her (Zuspiel des Gegners
 * oder Aufschlag) und nennt den Merksatz dazu. Bewertet wird die erste eigene Entscheidung, der Punkt wird ausgespielt.
 *
 * Jede Übung hat einen **Schwerpunkt** mit fester Regel für den ganzen Ballwechsel: Der Trainingspartner wählt nur unter
 * den Schlägen, die dazu passen (`partner`), und wer selbst vom Schwerpunkt abweicht (`pruefen`, `stellung`), verliert
 * den Punkt sofort. Der Coach empfiehlt und bewertet in einer Übung nur Schläge innerhalb des Schwerpunkts.
 */
/** Seite der Übung (+1 oder −1: in diese Ecke kommt das Zuspiel, 0 beim Aufschlag) und Zahl der eigenen Schläge bisher (ohne Aufschlag) */
export interface Kontext { seite: number; nr: number }
export interface Schwerpunkt {
  /** kurzer Name für Anzeige und Meldung („Schwerpunkt Cross: …“) */ name: string;
  /** Regel in einem Satz für die Anzeige auf dem Platz */ regel: string;
  /** Regeltabelle (Anleitung, Dokumentation): was der Partner tut, was als Missachtung gilt */ partnerText: string; verstossText: string;
  /** Partner: Diese Schläge passen zum Schwerpunkt – in jedem Schlag des Ballwechsels */ partner: (l: Lage, w: Wahl, k: Kontext) => boolean;
  /** Partner: feste Stellung nach seinem Schlag (sonst die übliche) */ partnerStellung?: (l: Lage, k: Kontext) => Punkt2 | null;
  /** Du: null = im Schwerpunkt, sonst was falsch war (Satzteil für die Meldung, z. B. „Dein Ball ging longline“) */ pruefen: (l: Lage, w: Wahl, k: Kontext) => string | null;
  /** Du: gewählte Stellung, während der Ball zum Partner fliegt (`vorn`: du stehst gerade am Netz) */ stellung?: (p: Punkt2, vorn: boolean) => string | null;
  /** so viele eigene Schläge im Schwerpunkt beenden den Ballwechsel als gewonnen */ halten?: number;
}
export const verstossText = (sp: Schwerpunkt, was: string) => `Schwerpunkt ${sp.name}: ${was} – Punkt weg.`;
const lang = (w: Wahl) => Math.abs(w.ziel.z) >= 7;
const hinten = (w: Wahl) => !w.vor && w.art !== 'stopp';

const SP: Record<string, Schwerpunkt> = {
  cross: {
    name: 'Cross', halten: 5,
    regel: 'Jeder Ball geht cross, auch deiner. Bleib an der Grundlinie. Nach fünf Bällen cross gehört der Punkt dir.',
    partnerText: 'spielt jeden Ball lang cross in deine Ecke (Topspin oder Slice), bleibt an der Grundlinie',
    verstossText: 'dein Ball geht longline oder durch die Mitte, du spielst einen Stopp oder rückst ans Netz auf',
    partner: (l, w, k) => !w.vor && (w.art === 'topspin' || w.art === 'slice') && w.ziel.x * k.seite >= 2.4 && Math.abs(w.ziel.z) >= 9,
    pruefen: (l, w, k) => (w.art === 'stopp' ? 'Dein Ball war ein Stopp' : w.vor ? 'Du bist ans Netz gerückt' : w.ziel.x * k.seite <= -1.1 ? null : Math.abs(w.ziel.x) < 1.1 ? 'Dein Ball ging durch die Mitte' : 'Dein Ball ging longline'),
  },
  kurz: {
    name: 'Angriff',
    regel: 'Greif den kurzen Ball an: lang spielen, kein Stopp und kein Lob.',
    partnerText: 'spielt kurz zu, verteidigt danach von der Grundlinie (Passierball oder Lob), kommt nie selbst ans Netz, spielt keinen Stopp',
    verstossText: 'dein erster Ball ist ein Stopp, ein Lob oder kürzer als 7 m',
    partner: (l, w) => hinten(w),
    pruefen: (l, w, k) => (k.nr > 0 ? null : w.art === 'stopp' ? 'Stopp statt Angriffsball' : w.art === 'lob' ? 'Lob statt Angriffsball' : lang(w) ? null : 'Dein Angriffsball war zu kurz'),
  },
  not: {
    name: 'Befreien',
    regel: 'In Bedrängnis lang und sicher spielen: kein Druckschlag, kein Stopp.',
    partnerText: 'greift weiter an: lange Bälle in die Ecken mit Topspin oder Druckschlag, bleibt an der Grundlinie',
    verstossText: 'beim ersten Ball und solange die Ampel auf Verteidigen steht: Druckschlag, Stopp oder ein Ball kürzer als 7 m',
    partner: (l, w) => !w.vor && (w.art === 'topspin' || w.art === 'druck') && Math.abs(w.ziel.x) >= 2.4 && Math.abs(w.ziel.z) >= 9,
    pruefen: (l, w, k) => (k.nr > 0 && ampel(l) !== 'verteidigung' ? null : w.art === 'druck' ? 'Druckschlag in Bedrängnis' : w.art === 'stopp' ? 'Stopp in Bedrängnis' : lang(w) ? null : 'Dein Ball war zu kurz'),
  },
  passier: {
    name: 'Passierball',
    regel: 'Der Partner steht am Netz: vorbei, auf die Füße oder drüber. Bleib selbst hinten, kein Stopp.',
    partnerText: 'rückt mit jedem Ball ans Netz auf und bleibt dort; spielt keinen Stopp und keinen Lob',
    verstossText: 'solange der Partner am Netz steht: Stopp, oder du rückst selbst ans Netz auf',
    // ans Netz, wann immer es geht (wie `moeglichkeiten`: nicht aus dem Volley, nicht von weit hinten)
    partner: (l, w) => w.art !== 'stopp' && w.art !== 'lob' && (w.vor || l.kontakt.volley || Math.abs(l.kontakt.ball.z) >= 10.4),
    pruefen: (l, w) => (Math.abs(l.gegner.nach.z) >= 7 ? null : w.art === 'stopp' ? 'Stopp gegen den Netzspieler' : w.vor ? 'Du bist selbst ans Netz gerückt' : null),
  },
  volley: {
    name: 'Am Netz',
    regel: 'Du bleibst am Netz und spielst den Volley. Nicht hinter die Aufschlaglinie zurückgehen.',
    partnerText: 'bleibt an der Grundlinie und versucht zu passieren (auch mit Lob), spielt keinen Stopp',
    verstossText: 'du stellst dich vom Netz hinter die Aufschlaglinie zurück (weiter als 7 m vom Netz)',
    partner: (l, w) => hinten(w),
    pruefen: () => null,
    stellung: (p, vorn) => (vorn && Math.abs(p.z) > 7 ? 'Du hast das Netz verlassen' : null),
  },
  stopp: {
    name: 'Stopp',
    regel: 'Der Partner steht weit hinten: Dein erster Ball ist der Stopp.',
    partnerText: 'verteidigt weit hinter der Grundlinie und stellt sich dort wieder hin; spielt Topspin, Slice oder Lob, greift nie an',
    verstossText: 'dein erster Ball ist kein Stopp',
    partner: (l, w) => !w.vor && (w.art === 'topspin' || w.art === 'slice' || w.art === 'lob'),
    partnerStellung: (l) => (Math.abs(l.kontakt.ball.z) > LAENGE - 1 ? { x: 0, z: vz(l.schlaeger) * 14.6 } : null),
    pruefen: (l, w, k) => (k.nr > 0 || w.art === 'stopp' ? null : 'Dein Ball war kein Stopp'),
  },
  aufschlag: {
    name: 'Aufschlag plus eins',
    regel: 'Nach dem Aufschlag folgt ein langer Grundschlag: kein Stopp, kein Lob.',
    partnerText: 'spielt den Return und bleibt den ganzen Ballwechsel an der Grundlinie, spielt keinen Stopp',
    verstossText: 'dein erster Schlag nach dem Aufschlag ist ein Stopp, ein Lob oder (außer als Volley) kürzer als 7 m',
    partner: (l, w) => hinten(w),
    pruefen: (l, w, k) => (l.aufschlag || k.nr > 0 ? null : w.art === 'stopp' ? 'Stopp statt langem Grundschlag' : w.art === 'lob' ? 'Lob statt langem Grundschlag' : l.kontakt.volley || lang(w) ? null : 'Dein Ball nach dem Aufschlag war zu kurz'),
  },
  return: {
    name: 'Return',
    regel: 'Der Return muss lang sein: kein Stopp, nicht kürzer als 8 m.',
    partnerText: 'schlägt auf und bleibt den ganzen Ballwechsel an der Grundlinie, spielt keinen Stopp',
    verstossText: 'dein Return ist ein Stopp oder kürzer als 8 m',
    partner: (l, w) => hinten(w),
    pruefen: (l, w, k) => (k.nr > 0 ? null : w.art === 'stopp' ? 'Stopp als Return' : Math.abs(w.ziel.z) >= 8 ? null : 'Dein Return war zu kurz'),
  },
};
/** Schwerpunkt allein (Anleitung): alles erlaubt, Partner frei */
export const FREI: Schwerpunkt = { name: 'Frei', regel: '', partnerText: 'spielt frei', verstossText: 'keine', partner: () => true, pruefen: () => null };

export interface Uebung {
  id: string; name: string; kurz: string; /** worum es geht */ text: string; merksatz: string;
  stufe: 1 | 2 | 3; gegner: { stil: StilId; lk: number };
  /** Regel für den ganzen Ballwechsel: was der Partner spielt und was als Missachtung gilt */ schwerpunkt: Schwerpunkt;
  /** Ausgangslage (Zuspiel) – oder Aufschlag einer Seite */ aufbau?: (r: Zufall) => { lage: Lage; wahl: Wahl; seite: number }; aufschlag?: 0 | 1;
  /** so viele eigene Entscheidungen je Durchgang werden bewertet */ bewertet: number;
}
export const DURCHGAENGE = 8;

/** Zuspiel: Gegner trifft bei `von`, ich stehe bei `ich` (beides aus meiner Sicht: +x rechts, Gegner bei z < 0) */
export function zuspiel(von: Punkt2, hoehe: number, ich: Punkt2, wahl: Omit<Wahl, 'vor'> & { vor?: boolean }, gegnerNach?: Punkt2): { lage: Lage; wahl: Wahl; seite: number } {
  return {
    // in diese Ecke kommt das Zuspiel (aus meiner Sicht)
    seite: Math.sign(wahl.ziel.x || ich.x) || 1,
    lage: {
      schlaeger: 1, nr: 2,
      kontakt: { ball: { x: von.x, y: hoehe, z: von.z }, stand: { x: von.x + 0.6 * Math.sign(von.x || 1), z: von.z - 0.2 }, t: 0, schlag: 'VH', volley: false, halb: false, druck: 0.1, weg: 0, herkunft: { x: 0, z: 11 }, tempo: 10 },
      gegner: { von: ich, nach: ich, t0: 0, warten: 0 },
    },
    wahl: { vor: false, ...wahl, stellung: gegnerNach ?? null },
  };
}
const seite = (r: Zufall) => (r() < 0.5 ? 1 : -1);
const streu = (r: Zufall, a: number) => (r() - 0.5) * 2 * a;

export const UEBUNGEN: Uebung[] = [
  {
    id: 'cross', schwerpunkt: SP.cross, name: 'Cross-Duell', kurz: 'Sicher aufbauen', stufe: 1, bewertet: 2, gegner: { stil: 'konter', lk: 17 },
    text: 'Der Gegner spielt lang cross in deine Ecke. Halte den Ballwechsel stabil und warte auf den kürzeren Ball.',
    merksatz: 'Cross ist der sichere Ball: Das Netz ist in der Mitte tiefer, der Platz diagonal länger und dein Weg zurück in die Stellung kürzer.',
    aufbau: (r) => { const s = seite(r); return zuspiel({ x: -2.8 * s, z: -12.2 }, 1, { x: 0.9 * s, z: 12.7 }, { ziel: { x: 3 * s + streu(r, 0.3), z: 10.3 + streu(r, 0.5) }, art: 'topspin' }); },
  },
  {
    id: 'kurz', schwerpunkt: SP.kurz, name: 'Der kurze Ball', kurz: 'Angreifen und nachrücken', stufe: 1, bewertet: 2, gegner: { stil: 'allround', lk: 16 },
    text: 'Der Gegner spielt zu kurz. Du triffst den Ball im Feld und in Ruhe: Das ist deine Gelegenheit.',
    merksatz: 'Kurzer Ball heißt Angriff: lang in eine Ecke oder auf die schwächere Seite spielen und dem Ball ans Netz folgen.',
    aufbau: (r) => { const s = seite(r); return zuspiel({ x: 2.6 * s, z: -12.6 }, 0.8, { x: 0.3 * s, z: 12.5 }, { ziel: { x: 1.4 * s + streu(r, 0.8), z: 6.3 + streu(r, 0.6) }, art: 'slice' }); },
  },
  {
    id: 'not', schwerpunkt: SP.not, name: 'In Bedrängnis', kurz: 'Befreien statt zaubern', stufe: 1, bewertet: 1, gegner: { stil: 'angriff', lk: 14 },
    text: 'Der Gegner greift aus dem Feld an, du erreichst den Ball nur im Lauf.',
    merksatz: 'Unter Druck gewinnst du keine Punkte, du verlierst nur keine: hoch und lang cross spielen und zurück in die Mitte.',
    aufbau: (r) => { const s = seite(r); return zuspiel({ x: -0.5 * s, z: -8.5 }, 1.1, { x: -0.7 * s, z: 12.6 }, { ziel: { x: 3.3 * s, z: 10.2 + streu(r, 0.4) }, art: 'topspin' }); },
  },
  {
    id: 'passier', schwerpunkt: SP.passier, name: 'Passierball', kurz: 'Gegner am Netz', stufe: 2, bewertet: 2, gegner: { stil: 'netz', lk: 14 },
    text: 'Der Gegner greift an und rückt ans Netz auf. Du hast drei Lösungen: vorbei, auf die Füße oder drüber.',
    merksatz: 'Gegen den Netzspieler zählt der erste Ball nicht: flach auf die Füße oder cross zwingen ihn zum schweren Volley, der zweite Ball geht in die offene Ecke. Steht er sehr dicht am Netz: Lob.',
    aufbau: (r) => { const s = seite(r); return zuspiel({ x: 1.2 * s, z: -7 }, 0.9, { x: 0.4 * s, z: 12.6 }, { ziel: { x: -2.9 * s + streu(r, 0.4), z: 10.2 + streu(r, 0.5) }, art: 'slice', vor: true }); },
  },
  {
    id: 'volley', schwerpunkt: SP.volley, name: 'Am Netz', kurz: 'Volley in die offene Ecke', stufe: 2, bewertet: 1, gegner: { stil: 'grundlinie', lk: 15 },
    text: 'Du stehst am Netz, der Gegner versucht aus der Ecke zu passieren.',
    merksatz: 'Der Volley geht dorthin, wo der Gegner nicht ist: aus seiner Ecke kommt der Ball, in die andere spielst du ihn. Tiefe Volleys lang zurück, hohe Volleys kurz cross.',
    aufbau: (r) => { const s = seite(r); return zuspiel({ x: 3.3 * s, z: -12.4 }, 0.9, { x: 0.7 * s, z: 2.9 }, { ziel: { x: (r() < 0.5 ? 2.3 : -1.6) * s, z: 8.5 + streu(r, 1) }, art: 'topspin' }); },
  },
  {
    id: 'stopp', schwerpunkt: SP.stopp, name: 'Stopp erkennen', kurz: 'Gegner weit hinten', stufe: 2, bewertet: 1, gegner: { stil: 'konter', lk: 16 },
    text: 'Der Gegner verteidigt weit hinter der Grundlinie und bringt den Ball nur noch halblang zurück.',
    merksatz: 'Der Stopp passt, wenn du im Feld stehst und der Gegner weit hinter der Grundlinie. Steht er an der Grundlinie, ist der lange Angriffsball besser.',
    aufbau: (r) => { const s = seite(r); return zuspiel({ x: 2.2 * s, z: -15.2 }, 1, { x: 0, z: 11.8 }, { ziel: { x: streu(r, 1.6), z: 6.6 + streu(r, 0.7) }, art: 'topspin' }, { x: 0.8 * s, z: -14.6 }); },
  },
  {
    id: 'aufschlag', schwerpunkt: SP.aufschlag, name: 'Aufschlag plus eins', kurz: 'Aufschlag und erster Schlag', stufe: 3, bewertet: 2, aufschlag: 0, gegner: { stil: 'allround', lk: 15 },
    text: 'Du schlägst auf. Plane den Aufschlag und den Schlag danach als Paar.',
    merksatz: 'Der Aufschlag bereitet den nächsten Ball vor: nach außen aufschlagen öffnet das Feld für den Ball in die andere Ecke, durch die Mitte nimmt dem Return den Winkel.',
  },
  {
    id: 'return', schwerpunkt: SP.return, name: 'Return', kurz: 'Sicher ins Spiel kommen', stufe: 3, bewertet: 2, aufschlag: 1, gegner: { stil: 'angriff', lk: 13 },
    text: 'Der Gegner schlägt auf. Bring den Return sicher zurück und nimm dem Aufschläger den einfachen zweiten Ball.',
    merksatz: 'Den ersten Aufschlag lang durch die Mitte oder cross zurück, den zweiten Aufschlag angreifen. Der Return muss nicht gewinnen, er muss lang sein.',
  },
];
export function uebungsGegner(u: Uebung): Profil {
  return { name: 'Trainingspartner', lk: u.gegner.lk, hand: 'rechts', vorhand: 0, rueckhand: 0, laufen: 0, netz: u.gegner.stil === 'netz' ? 1 : 0, aufschlag: 0, stil: u.gegner.stil };
}
export const sterne = (schnitt: number) => (schnitt >= 85 ? 3 : schnitt >= 70 ? 2 : schnitt >= 50 ? 1 : 0);
export { vz };
