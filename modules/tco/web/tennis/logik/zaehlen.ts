import type { Seite } from './platz';

/** Tennissimulator – Zählweise: Spiele, Sätze, Tiebreak, Match-Tiebreak */
export type FormatId = 'tiebreak' | 'kurz' | 'satz' | 'match';
export const FORMATE: Record<FormatId, { name: string; text: string; spiele: number; saetze: number }> = {
  tiebreak: { name: 'Tiebreak bis 7', text: 'etwa 5 Minuten', spiele: 0, saetze: 1 },
  kurz: { name: 'Kurzsatz bis 4', text: 'etwa 10 Minuten', spiele: 4, saetze: 1 },
  satz: { name: 'Ein Satz bis 6', text: 'etwa 20 Minuten', spiele: 6, saetze: 1 },
  match: { name: 'Zwei Gewinnsätze', text: 'dritter Satz als Match-Tiebreak', spiele: 6, saetze: 2 },
};
export interface Stand {
  format: FormatId; saetze: [number, number][]; spiele: [number, number]; punkte: [number, number];
  tiebreak: boolean; /** Ziel des laufenden Tiebreaks (7 oder 10) */ tbBis: number;
  aufschlag: Seite; /** Aufschläger zu Beginn des Tiebreaks */ tbStart: Seite; sieger: Seite | null;
}
export function neuerStand(format: FormatId, aufschlag: Seite): Stand {
  const tb = format === 'tiebreak';
  return { format, saetze: [], spiele: [0, 0], punkte: [0, 0], tiebreak: tb, tbBis: 7, aufschlag, tbStart: aufschlag, sieger: null };
}
export function feld(s: Stand): 'einstand' | 'vorteil' {
  return (s.punkte[0] + s.punkte[1]) % 2 === 0 ? 'einstand' : 'vorteil';
}
const saetzeVon = (s: Stand, w: Seite) => s.saetze.filter((x) => x[w] > x[w === 0 ? 1 : 0]).length;

export function punkt(alt: Stand, w: Seite): Stand {
  const s: Stand = { ...alt, saetze: alt.saetze.map((x) => [...x] as [number, number]), spiele: [...alt.spiele], punkte: [...alt.punkte] };
  if (s.sieger !== null) return s;
  const v = w === 0 ? 1 : 0, f = FORMATE[s.format];
  s.punkte[w]++;
  const satzEnde = () => {
    s.saetze.push([...s.spiele]); s.spiele = [0, 0]; s.punkte = [0, 0]; s.tiebreak = false;
    if (saetzeVon(s, w) >= f.saetze) { s.sieger = w; return; }
    if (f.saetze === 2 && s.saetze.length === 2) { s.tiebreak = true; s.tbBis = 10; s.tbStart = s.aufschlag; }
  };
  if (s.tiebreak) {
    const n = s.punkte[0] + s.punkte[1];
    if (s.punkte[w] >= s.tbBis && s.punkte[w] - s.punkte[v] >= 2) {
      if (s.format === 'tiebreak') { s.saetze.push([...s.punkte]); s.sieger = w; return s; }
      s.spiele[w]++;
      // im Match-Tiebreak zählt der Tiebreak selbst als Satz
      if (s.tbBis === 10) s.spiele = [...s.punkte];
      s.aufschlag = s.tbStart === 0 ? 1 : 0;
      satzEnde();
    } else if (n % 2 === 1) s.aufschlag = s.aufschlag === 0 ? 1 : 0;
    return s;
  }
  if (s.punkte[w] >= 4 && s.punkte[w] - s.punkte[v] >= 2) {
    s.spiele[w]++; s.punkte = [0, 0]; s.aufschlag = s.aufschlag === 0 ? 1 : 0;
    if (s.spiele[w] >= f.spiele && s.spiele[w] - s.spiele[v] >= 2) satzEnde();
    else if (s.spiele[0] === f.spiele && s.spiele[1] === f.spiele) { s.tiebreak = true; s.tbBis = 7; s.tbStart = s.aufschlag; }
  }
  return s;
}
const P = ['0', '15', '30', '40'];
/** Punktestand des laufenden Spiels als Text je Seite */
export function punkteText(s: Stand): [string, string] {
  if (s.tiebreak) return [String(s.punkte[0]), String(s.punkte[1])];
  const [a, b] = s.punkte;
  if (a >= 3 && b >= 3) return a === b ? ['40', '40'] : a > b ? ['Vort.', ''] : ['', 'Vort.'];
  return [P[a], P[b]];
}
/** Spielball, Satzball oder Matchball für eine Seite? */
export function grosserPunkt(s: Stand): { text: string; seite: Seite } | null {
  if (s.sieger !== null) return null;
  for (const w of [0, 1] as Seite[]) {
    const n = punkt(s, w);
    if (n.sieger === w) return { text: 'Matchball', seite: w };
    if (n.saetze.length > s.saetze.length) return { text: 'Satzball', seite: w };
    if (!s.tiebreak && w !== s.aufschlag && n.spiele[w] > s.spiele[w]) return { text: 'Breakball', seite: w };
  }
  return null;
}
