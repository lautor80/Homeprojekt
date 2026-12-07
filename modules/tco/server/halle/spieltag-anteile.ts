/**
 * Rechnungen ohne Hallenbuchung → „Aus Spielbericht“: die Spieler eines Spieltags der Winterhallenrunde (1.10. bis 30.4.)
 * anteilig ihres Einsatzes an den Kosten eines Produkts beteiligen (z. B. Hallenkosten des Spieltags).
 *
 * Gezählt werden die Einsätze der eigenen Mannschaft(en) – TC Oberthal bzw. eine Spielgemeinschaft mit Oberthal – aus dem
 * Spielbericht: je Einzel 1, je Doppel 1 (je Spieler). Der Gesamtbetrag wird im Verhältnis der Einsätze verteilt,
 * Cent-Reste nach dem größten Rest (bei Gleichstand die zuerst Genannten). Ein verrechneter Spieltag wird nicht erneut angeboten.
 * Ohne Datenbank, damit auch die Oberfläche die Verteilung nutzen kann.
 */
import { vereinUndNummer, type SbDaten, type SbSpieler } from '../sport/spielbericht-logik';

export type EinsatzArt = 'beide' | 'einzel' | 'doppel';

/**
 * Mannschaft (Konkurrenz) aus dem Liganamen: alles vor der Spielklasse bzw. Runde –
 * „Herren 40 Verbandsliga VL 2“ → „Herren 40“, „Damen Winter Bezirksliga“ → „Damen“; ohne erkennbare Klasse die ganze Liga
 */
export function konkurrenzAusLiga(liga: string): string {
  const w = liga.replace(/\s+/g, ' ').trim().split(' ');
  const i = w.findIndex((x, j) => j > 0 && /(liga|klasse)$|^(gruppe|gr\.?|runde|winter|sommer|hallenrunde|(vl|ol|bl|kl|ll|sl|rl|bk|kk)\d*)$/i.test(x));
  return i > 0 ? w.slice(0, i).join(' ') : w.join(' ');
}

/** Winterhallenrunde: Spieltage vom 1. Oktober bis 30. April */
export function istWinterhallenrunde(datum: string): boolean {
  const m = Number(datum.slice(5, 7));
  return m >= 10 || (m >= 1 && m <= 4);
}

const klein = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Ist die Mannschaft eine eigene? Gleicher Verein wie der eigene („TC Oberthal 2“) oder eine Spielgemeinschaft („SG …“),
 * in deren Namen der Ort des eigenen Vereins vorkommt („SG Altenkessel/Oberthal 1“).
 */
export function istEigeneMannschaft(team: string, eigenerVerein: string | null): boolean {
  if (!eigenerVerein) return false;
  const v = klein(vereinUndNummer(team).verein), e = klein(eigenerVerein);
  if (v === e) return true;
  const ort = e.split(' ').filter((t) => t.length > 2 && !/^(tc|tv|tus|sv|tsv|sc|ev|e\.v\.|tk|tg)$/.test(t)).pop();
  return /^(sg|spg|spielgemeinschaft)\b/.test(v) && !!ort && v.split(/[\s/,-]+/).includes(ort);
}

/** Seiten (a = Heim, b = Gast), deren Einsätze zählen – beide bei einem Vereinsduell */
export function eigeneSeiten(heim: string, gast: string, eigenerVerein: string | null): ('a' | 'b')[] {
  return [istEigeneMannschaft(heim, eigenerVerein) && 'a', istEigeneMannschaft(gast, eigenerVerein) && 'b'].filter((x): x is 'a' | 'b' => !!x);
}

export interface Einsatz { key: string; name: string; id_nr: string | null; einzel: number; doppel: number; einsaetze: number }

const spielerKey = (s: SbSpieler) => (s.id_nr?.trim() ? `id:${s.id_nr.trim()}` : `n:${klein(s.name)}`);

/** Einsätze je Spieler der eigenen Seite(n), in der Reihenfolge des ersten Auftretens (Einzel vor Doppel) */
export function einsaetzeZaehlen(d: SbDaten, seiten: ('a' | 'b')[], art: EinsatzArt = 'beide'): Einsatz[] {
  const m = new Map<string, Einsatz>();
  const zaehle = (matches: SbDaten['einzel'], feld: 'einzel' | 'doppel') => {
    for (const match of matches) {
      for (const seite of seiten) {
        for (const s of match[seite] ?? []) {
          if (!s || !s.name?.trim()) continue;
          const k = spielerKey(s);
          const e = m.get(k) ?? { key: k, name: s.name.trim(), id_nr: s.id_nr?.trim() || null, einzel: 0, doppel: 0, einsaetze: 0 };
          e[feld]++;
          e.einsaetze++;
          m.set(k, e);
        }
      }
    }
  };
  if (art !== 'doppel') zaehle(d.einzel ?? [], 'einzel');
  if (art !== 'einzel') zaehle(d.doppel ?? [], 'doppel');
  return [...m.values()];
}

/**
 * Betrag (in Cent) im Verhältnis der Gewichte aufteilen; Summe stimmt immer auf den Cent. Rest nach dem größten Rest,
 * bei Gleichstand die zuerst Genannten – bei gleichen Gewichten wie die bisherige gleichmäßige Splitbuchung.
 */
export function anteileVerteilen(gesamtCent: number, gewichte: number[]): number[] {
  gesamtCent = Math.round(gesamtCent);
  const g = gewichte.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const summe = g.reduce((a, b) => a + b, 0);
  if (!g.length) return [];
  if (gesamtCent < 0) return anteileVerteilen(-gesamtCent, g).map((x) => (x === 0 ? 0 : -x));
  if (summe <= 0) return anteileVerteilen(gesamtCent, g.map(() => 1));
  const roh = g.map((x) => (gesamtCent * x) / summe);
  const basis = roh.map((x) => Math.floor(x + 1e-9));
  let rest = gesamtCent - basis.reduce((a, b) => a + b, 0);
  const reihe = roh.map((x, i) => ({ i, r: x - basis[i] })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let j = 0; rest > 0 && reihe.length; j = (j + 1) % reihe.length, rest--) basis[reihe[j].i]++;
  return basis;
}
