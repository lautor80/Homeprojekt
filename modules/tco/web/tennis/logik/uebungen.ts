import { vz, type Punkt2, type Zufall } from './platz';
import type { Profil, StilId } from './spieler';
import type { Lage, Wahl } from './taktik';

/**
 * Tennissimulator – Übungen des Trainingsmodus. Jede Übung stellt eine typische Spielsituation her (Zuspiel des Gegners
 * oder Aufschlag) und nennt den Merksatz dazu. Bewertet wird die erste eigene Entscheidung, der Punkt wird ausgespielt.
 */
export interface Uebung {
  id: string; name: string; kurz: string; /** worum es geht */ text: string; merksatz: string;
  stufe: 1 | 2 | 3; gegner: { stil: StilId; lk: number };
  /** Ausgangslage (Zuspiel) – oder Aufschlag einer Seite */ aufbau?: (r: Zufall) => { lage: Lage; wahl: Wahl }; aufschlag?: 0 | 1;
  /** so viele eigene Entscheidungen je Durchgang werden bewertet */ bewertet: number;
}
export const DURCHGAENGE = 8;

/** Zuspiel: Gegner trifft bei `von`, ich stehe bei `ich` (beides aus meiner Sicht: +x rechts, Gegner bei z < 0) */
function zuspiel(von: Punkt2, hoehe: number, ich: Punkt2, wahl: Omit<Wahl, 'vor'> & { vor?: boolean }, gegnerNach?: Punkt2): { lage: Lage; wahl: Wahl } {
  return {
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
    id: 'cross', name: 'Cross-Duell', kurz: 'Sicher aufbauen', stufe: 1, bewertet: 2, gegner: { stil: 'konter', lk: 17 },
    text: 'Der Gegner spielt lang cross in deine Ecke. Halte den Ballwechsel stabil und warte auf den kürzeren Ball.',
    merksatz: 'Cross ist der sichere Ball: Das Netz ist in der Mitte tiefer, der Platz diagonal länger und dein Weg zurück in die Stellung kürzer.',
    aufbau: (r) => { const s = seite(r); return zuspiel({ x: -2.8 * s, z: -12.2 }, 1, { x: 0.9 * s, z: 12.7 }, { ziel: { x: 3 * s + streu(r, 0.3), z: 10.3 + streu(r, 0.5) }, art: 'topspin' }); },
  },
  {
    id: 'kurz', name: 'Der kurze Ball', kurz: 'Angreifen und nachrücken', stufe: 1, bewertet: 2, gegner: { stil: 'allround', lk: 16 },
    text: 'Der Gegner spielt zu kurz. Du triffst den Ball im Feld und in Ruhe: Das ist deine Gelegenheit.',
    merksatz: 'Kurzer Ball heißt Angriff: lang in eine Ecke oder auf die schwächere Seite spielen und dem Ball ans Netz folgen.',
    aufbau: (r) => { const s = seite(r); return zuspiel({ x: 2.6 * s, z: -12.6 }, 0.8, { x: 0.3 * s, z: 12.5 }, { ziel: { x: 1.4 * s + streu(r, 0.8), z: 6.3 + streu(r, 0.6) }, art: 'slice' }); },
  },
  {
    id: 'not', name: 'In Bedrängnis', kurz: 'Befreien statt zaubern', stufe: 1, bewertet: 1, gegner: { stil: 'angriff', lk: 14 },
    text: 'Der Gegner greift aus dem Feld an, du erreichst den Ball nur im Lauf.',
    merksatz: 'Unter Druck gewinnst du keine Punkte, du verlierst nur keine: hoch und lang cross spielen und zurück in die Mitte.',
    aufbau: (r) => { const s = seite(r); return zuspiel({ x: -0.5 * s, z: -8.5 }, 1.1, { x: -0.7 * s, z: 12.6 }, { ziel: { x: 3.3 * s, z: 10.2 + streu(r, 0.4) }, art: 'topspin' }); },
  },
  {
    id: 'passier', name: 'Passierball', kurz: 'Gegner am Netz', stufe: 2, bewertet: 2, gegner: { stil: 'netz', lk: 14 },
    text: 'Der Gegner greift an und rückt ans Netz auf. Du hast drei Lösungen: vorbei, auf die Füße oder drüber.',
    merksatz: 'Gegen den Netzspieler zählt der erste Ball nicht: flach auf die Füße oder cross zwingen ihn zum schweren Volley, der zweite Ball geht in die offene Ecke. Steht er sehr dicht am Netz: Lob.',
    aufbau: (r) => { const s = seite(r); return zuspiel({ x: 1.2 * s, z: -7 }, 0.9, { x: 0.4 * s, z: 12.6 }, { ziel: { x: -2.9 * s + streu(r, 0.4), z: 10.2 + streu(r, 0.5) }, art: 'slice', vor: true }); },
  },
  {
    id: 'volley', name: 'Am Netz', kurz: 'Volley in die offene Ecke', stufe: 2, bewertet: 1, gegner: { stil: 'grundlinie', lk: 15 },
    text: 'Du stehst am Netz, der Gegner versucht aus der Ecke zu passieren.',
    merksatz: 'Der Volley geht dorthin, wo der Gegner nicht ist: aus seiner Ecke kommt der Ball, in die andere spielst du ihn. Tiefe Volleys lang zurück, hohe Volleys kurz cross.',
    aufbau: (r) => { const s = seite(r); return zuspiel({ x: 3.3 * s, z: -12.4 }, 0.9, { x: 0.7 * s, z: 2.9 }, { ziel: { x: (r() < 0.5 ? 2.3 : -1.6) * s, z: 8.5 + streu(r, 1) }, art: 'topspin' }); },
  },
  {
    id: 'stopp', name: 'Stopp erkennen', kurz: 'Gegner weit hinten', stufe: 2, bewertet: 1, gegner: { stil: 'konter', lk: 16 },
    text: 'Der Gegner verteidigt weit hinter der Grundlinie und bringt den Ball nur noch halblang zurück.',
    merksatz: 'Der Stopp passt, wenn du im Feld stehst und der Gegner weit hinter der Grundlinie. Steht er an der Grundlinie, ist der lange Angriffsball besser.',
    aufbau: (r) => { const s = seite(r); return zuspiel({ x: 2.2 * s, z: -15.2 }, 1, { x: 0, z: 11.8 }, { ziel: { x: streu(r, 1.6), z: 6.6 + streu(r, 0.7) }, art: 'topspin' }, { x: 0.8 * s, z: -14.6 }); },
  },
  {
    id: 'aufschlag', name: 'Aufschlag plus eins', kurz: 'Aufschlag und erster Schlag', stufe: 3, bewertet: 2, aufschlag: 0, gegner: { stil: 'allround', lk: 15 },
    text: 'Du schlägst auf. Plane den Aufschlag und den Schlag danach als Paar.',
    merksatz: 'Der Aufschlag bereitet den nächsten Ball vor: nach außen aufschlagen öffnet das Feld für den Ball in die andere Ecke, durch die Mitte nimmt dem Return den Winkel.',
  },
  {
    id: 'return', name: 'Return', kurz: 'Sicher ins Spiel kommen', stufe: 3, bewertet: 2, aufschlag: 1, gegner: { stil: 'angriff', lk: 13 },
    text: 'Der Gegner schlägt auf. Bring den Return sicher zurück und nimm dem Aufschläger den einfachen zweiten Ball.',
    merksatz: 'Den ersten Aufschlag lang durch die Mitte oder cross zurück, den zweiten Aufschlag angreifen. Der Return muss nicht gewinnen, er muss lang sein.',
  },
];
export function uebungsGegner(u: Uebung): Profil {
  return { name: 'Trainingspartner', lk: u.gegner.lk, hand: 'rechts', vorhand: 0, rueckhand: 0, laufen: 0, netz: u.gegner.stil === 'netz' ? 1 : 0, aufschlag: 0, stil: u.gegner.stil };
}
export const sterne = (schnitt: number) => (schnitt >= 85 ? 3 : schnitt >= 70 ? 2 : schnitt >= 50 ? 1 : 0);
export { vz };
