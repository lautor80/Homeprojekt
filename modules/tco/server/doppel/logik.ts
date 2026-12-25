/**
 * Doppel-Check: Rechnen mit den bisherigen Doppeln eines Gegners – reine Logik ohne Datenbank, läuft im Browser (die Anwesenden
 * und der Spielstand ändern sich am Platz laufend) und in den Tests.
 *
 * Aufstellungswahrscheinlichkeit: Alle Doppelaufstellungen aus den Anwesenden werden gebildet. Jede bekommt ein Gewicht = Produkt
 * über ihre Paare aus (GRUND + Summe der bisherigen gemeinsamen Spiele). Neuere Spieltage zählen mehr, Spieltage in gleicher
 * Ausgangslage (der Gegner brauchte nach den Einzeln gleich viele Doppel) doppelt. Geteilt durch die Summe aller Gewichte ergibt
 * das den Anteil. Es ist eine Schätzung; `rueckpruefung` zeigt, wie gut sie an den alten Spieltagen getroffen hätte.
 */
import { MATCHPUNKTE } from '../sport/spielbericht-logik.js';

/** Gewicht eines Paares, das noch nie zusammen gespielt hat */
const GRUND = 0.35;
/** jeder ältere Spieltag zählt so viel vom nächstneueren */
const ALTERUNG = 0.92;
/** mehr Anwesende ergeben zu viele Möglichkeiten */
export const MAX_ANWESEND = 12;

export interface DcDoppel { nr: number; namen: [string, string]; keys: [string, string]; gewonnen: boolean | null; /** aus Sicht des Gegners */ saetze: string }
/** ein Spieltag aus Sicht des Gegners */
export interface DcSpiel {
  id: string; datum: string; konkurrenz: string; gegen: string;
  /** Zahl der Doppel: 3 (6er) oder 2 (4er) */
  doppelZahl: 2 | 3;
  /** Punkte nach den Einzeln [Gegner, dessen Gegner]; null = nicht bekannt */
  einzel: [number, number] | null;
  doppel: DcDoppel[];
}
export interface DcSpieler { key: string; name: string; rang: number | null; lk: number | null; mannschaft: number | null }

/** Name vergleichbar machen: „Müller, Jan“ = „Jan Mueller“ */
export function nameKey(name: string): string {
  return name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean).sort().join(' ');
}
export const paarKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Punkte aller Einzel: 6er 12, 4er 8 */
export const einzelPunkte = (n: 2 | 3) => 2 * n * MATCHPUNKTE.einzel;
/** Doppel bis zum Sieg (mehr als die Hälfte der Punkte); 0 = schon gewonnen, n + 1 = nicht mehr möglich */
export function benoetigt(eigene: number, n: 2 | 3): number {
  const alle = einzelPunkte(n) + n * MATCHPUNKTE.doppel;
  for (let k = 0; k <= n; k++) if ((eigene + k * MATCHPUNKTE.doppel) * 2 > alle) return k;
  return n + 1;
}
export function bedarfText(k: number, n: 2 | 3): string {
  if (k === 0) return 'hat schon gewonnen';
  if (k > n) return 'kann nicht mehr gewinnen';
  if (k === n) return n === 2 ? 'braucht beide Doppel' : 'braucht alle 3 Doppel';
  return `braucht noch ${k} von ${n} Doppeln`;
}
/** gleiche Ausgangslage: gleiche Mannschaftsgröße und der Gegner brauchte gleich viele Doppel */
export const gleicheLage = (s: DcSpiel, bedarf: number, n: 2 | 3) => s.doppelZahl === n && !!s.einzel && benoetigt(s.einzel[0], n) === bedarf;

function auswahl<T>(l: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (l.length < k) return [];
  const [a, ...r] = l;
  return [...auswahl(r, k - 1).map((x) => [a, ...x]), ...auswahl(r, k)];
}
function paarungen<T>(l: T[]): [T, T][][] {
  if (!l.length) return [[]];
  const [a, ...r] = l;
  return r.flatMap((b, i) => paarungen(r.filter((_, j) => j !== i)).map((m) => [[a, b] as [T, T], ...m]));
}

export interface DcAufstellung {
  /** Doppel 1 bis n nach Platzziffer-Summe; summe null ohne Rang */
  paare: { a: DcSpieler; b: DcSpieler; summe: number | null }[];
  anteil: number;
}
export interface DcPrognose { aufstellungen: DcAufstellung[]; /** Anteil je Paar (paarKey) */ paare: Map<string, number> }

const nachRang = (a: DcSpieler, b: DcSpieler) => (a.rang ?? 9999) - (b.rang ?? 9999) || a.name.localeCompare(b.name, 'de');

/** `spiele` neueste zuerst; `bedarf` = Doppel, die der Gegner noch braucht (null: Ausgangslage nicht berücksichtigen) */
export function prognose(anwesend: DcSpieler[], n: 2 | 3, spiele: DcSpiel[], bedarf: number | null): DcPrognose {
  const leer = { aufstellungen: [], paare: new Map<string, number>() };
  if (anwesend.length < 2 * n || anwesend.length > MAX_ANWESEND) return leer;
  const gewicht = new Map<string, number>();
  spiele.forEach((s, i) => {
    const g = ALTERUNG ** i * (bedarf != null && gleicheLage(s, bedarf, n) ? 2 : 1);
    for (const d of s.doppel) { const k = paarKey(...d.keys); gewicht.set(k, (gewicht.get(k) ?? 0) + g); }
  });
  const sortiert = [...anwesend].sort(nachRang);
  // Einzel spielen die Bestplatzierten der Anwesenden; Platzziffer = Platz unter allen Einzel- und Doppelspielern, höchstens die letzte Einzelposition
  const einzel = sortiert.slice(0, 2 * n);
  const roh = auswahl(sortiert, 2 * n).flatMap((sp) => {
    const alle = [...new Set([...einzel, ...sp])].sort(nachRang);
    const pos = new Map(alle.map((x, i) => [x.key, x.rang == null ? null : Math.min(2 * n, i + 1)] as const));
    return paarungen(sp).map((m) => ({
      m, pos, g: m.reduce((p, [a, b]) => p * (GRUND + (gewicht.get(paarKey(a.key, b.key)) ?? 0)), 1),
    }));
  });
  const summe = roh.reduce((s, x) => s + x.g, 0);
  const paare = new Map<string, number>();
  for (const x of roh) for (const [a, b] of x.m) { const k = paarKey(a.key, b.key); paare.set(k, (paare.get(k) ?? 0) + x.g / summe); }
  const aufstellungen = roh.sort((x, y) => y.g - x.g).slice(0, 3).map((x) => ({
    anteil: x.g / summe,
    paare: x.m.map(([a, b]) => {
      const pa = x.pos.get(a.key) ?? null, pb = x.pos.get(b.key) ?? null;
      return { a, b, summe: pa != null && pb != null ? pa + pb : null };
    }).sort((p, q) => (p.summe ?? 99) - (q.summe ?? 99) || nachRang(p.a, q.a)),
  }));
  return { aufstellungen, paare };
}

export interface DcPaar { key: string; namen: [string, string]; spiele: { spiel: DcSpiel; doppel: DcDoppel }[]; siege: number; niederlagen: number }
/** alle bisherigen Paare, deren beide Spieler anwesend sind */
export function paareDerAnwesenden(keys: Set<string>, spiele: DcSpiel[]): DcPaar[] {
  const m = new Map<string, DcPaar>();
  for (const spiel of spiele) for (const doppel of spiel.doppel) {
    if (!doppel.keys.every((k) => keys.has(k))) continue;
    const key = paarKey(...doppel.keys);
    const p = m.get(key) ?? { key, namen: doppel.namen, spiele: [], siege: 0, niederlagen: 0 };
    p.spiele.push({ spiel, doppel });
    if (doppel.gewonnen === true) p.siege++; else if (doppel.gewonnen === false) p.niederlagen++;
    m.set(key, p);
  }
  return [...m.values()];
}

/**
 * Rückprüfung: je altem Spieltag mit vollständig bekannten Doppeln dieselbe Rechnung nur mit den Spieltagen davor (Anwesende = die
 * Doppelspieler dieses Tages). Treffer = die gespielte Aufstellung war die erste bzw. unter den ersten drei. Mindestens drei frühere.
 */
export function rueckpruefung(spiele: DcSpiel[], rang: Map<string, number | null> = new Map()): { geprueft: number; erste: number; ersteDrei: number } {
  const r = { geprueft: 0, erste: 0, ersteDrei: 0 };
  spiele.forEach((s, i) => {
    const vorher = spiele.slice(i + 1).filter((x) => x.datum < s.datum);
    const keys = s.doppel.flatMap((d) => d.keys);
    if (vorher.length < 3 || s.doppel.length !== s.doppelZahl || new Set(keys).size !== 2 * s.doppelZahl) return;
    const anwesend = keys.map((key) => ({ key, name: key, rang: rang.get(key) ?? null, lk: null, mannschaft: null }));
    const p = prognose(anwesend, s.doppelZahl, vorher, s.einzel ? benoetigt(s.einzel[0], s.doppelZahl) : null);
    const ist = s.doppel.map((d) => paarKey(...d.keys)).sort().join('#');
    const platz = p.aufstellungen.findIndex((a) => a.paare.map((x) => paarKey(x.a.key, x.b.key)).sort().join('#') === ist);
    r.geprueft++;
    if (platz === 0) r.erste++;
    if (platz >= 0) r.ersteDrei++;
  });
  return r;
}
