/**
 * Diagramm-Baukasten ohne Datenbank: Zeitachse (Zeitraum × Raster), Verdichtung von Monatswerten auf Quartal/Jahr
 * (Bestand: letzter Wert, Fluss: Summe), Aufbau des Diagramms aus den Werten je Reihe (an/aus, Linie/Säule, Achse,
 * Farbe, Vorjahr, Ziellinie) – für die Voransicht der App, die Folien-Voransicht und PowerPoint.
 */
import { perioden, type Periode } from '../werte/abfrage.js';
import { vorjahrKey } from '../werte/ergebnis.js';
import type { Diagramm, DiagrammAufbau } from '../praesentation/pptx.js';
import { jahreVon, PALETTE, ZIEL_FARBE, type Achse, type BkDefinition, type BkTyp, type BkZeitraum, type GroessenArt, type Raster } from './modell.js';

/** Werte einer Reihe je Zeitraum-Schlüssel (2026-03, 2026-Q1, 2026) */
export type Werte = Map<string, number>;

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Zeitachse: JAHR = Januar bis Dezember des Jahres, JAHRE2 … JAHRE10 = Januar des ersten bis Dezember des Jahres (also
 * das Jahr und die 1 … 9 Jahre davor), LETZTE12/LETZTE24 = die letzten 12/24 Monate bis heute (einschließlich des laufenden
 * Monats). Bei Quartal/Jahr wird der Anfang auf ganze Quartale bzw. Jahre erweitert.
 */
export function zeitachse(z: BkZeitraum, raster: Raster, jahr: number, heute: string): Periode[] {
  if (z === 'JAHR') return perioden(`${jahr}-01-01`, `${jahr}-12-31`, raster);
  const jahre = jahreVon(z);
  if (jahre) return perioden(`${jahr - jahre + 1}-01-01`, `${jahr}-12-31`, raster);
  const n = z === 'LETZTE24' ? 24 : 12;
  const [j, m] = heute.split('-').map(Number);
  const start = j * 12 + (m - 1) - (n - 1);
  return perioden(`${Math.floor(start / 12)}-${pad((start % 12) + 1)}-01`, heute.slice(0, 10), raster);
}

/** Jahre, deren Werte die Achse braucht (mit Vorjahr ein Jahr früher) */
export function jahreDerAchse(achse: Periode[], vorjahr: boolean): number[] {
  const j = [...new Set(achse.map((p) => Number(p.key.slice(0, 4))))].sort((a, b) => a - b);
  if (!j.length) return [];
  const von = j[0] - (vorjahr ? 1 : 0), bis = j[j.length - 1];
  return Array.from({ length: bis - von + 1 }, (_x, i) => von + i);
}

/** Monate (JJJJ-MM) eines Zeitraum-Schlüssels */
export function monateVon(key: string): string[] {
  const j = key.slice(0, 4);
  const q = /^\d{4}-Q([1-4])$/.exec(key);
  if (q) { const s = (Number(q[1]) - 1) * 3; return [1, 2, 3].map((i) => `${j}-${pad(s + i)}`); }
  if (/^\d{4}$/.test(key)) return Array.from({ length: 12 }, (_x, i) => `${j}-${pad(i + 1)}`);
  return [key];
}

/** Schlüssel des Rasters zu einem Monat (JJJJ-MM) */
export function rasterKey(monat: string, raster: Raster): string {
  const j = monat.slice(0, 4), m = Number(monat.slice(5, 7));
  return raster === 'JAHR' ? j : raster === 'QUARTAL' ? `${j}-Q${Math.floor((m - 1) / 3) + 1}` : monat;
}

/**
 * Monatswerte auf das Raster verdichten: Fluss = Summe der vorhandenen Monate, Bestand = Wert des letzten vorhandenen
 * Monats. Ein Zeitraum ohne einen einzigen Monatswert bleibt leer. bisMonat: spätere Monate zählen nicht (Ende der Achse).
 */
export function verdichten(monate: Werte, raster: Raster, art: GroessenArt, bisMonat?: string): Werte {
  if (raster === 'MONAT') return new Map([...monate].filter(([k]) => !bisMonat || k <= bisMonat));
  const out: Werte = new Map();
  const sortiert = [...monate].filter(([k]) => !bisMonat || k <= bisMonat).sort(([a], [b]) => a.localeCompare(b));
  for (const [monat, v] of sortiert) {
    const k = rasterKey(monat, raster);
    if (art === 'FLUSS') out.set(k, (out.get(k) ?? 0) + v);
    else out.set(k, v);
  }
  return out;
}

/** Reihe für den Aufbau: Werte je Schlüssel, Name, Einheit */
export interface ReiheDaten { name: string; einheit: string; werte: Werte }

/** Reihe der Voransicht (wie VorschauSerie der Folien, dazu Achse, Rolle und Lücken) */
export interface BkSerie {
  name: string; werte: number[]; leer: number[]; farbe: string; gestrichelt: boolean; typ: BkTyp; achse: Achse;
  rolle: 'reihe' | 'vorjahr' | 'ziel'; einheit: string;
}
export interface BkDiagramm {
  titel: string; art: 'LINIE' | 'SAEULEN' | 'KOMBI'; kategorien: string[]; serien: BkSerie[];
  gestapelt: boolean; werteZeigen: boolean; hinweise: string[];
}

const farbeOk = (f: string | undefined, i: number) => (f && /^#[0-9A-Fa-f]{6}$/.test(f) ? f.toUpperCase() : PALETTE[i % PALETTE.length]);

/**
 * Diagramm aus den Werten je Reihe. daten: Werte je Reihen-Id (fehlt = Reihe nicht lesbar bzw. nicht berechenbar → Hinweis).
 * Regeln:
 *   - nur eingeschaltete Reihen; Säulen an der rechten Achse werden als Linie gezeichnet (PowerPoint: Säulen links,
 *     Linien links oder rechts); liegt nichts an der linken Achse, rückt alles nach links;
 *   - Vorjahr: je Linie eine gestrichelte Reihe „<Name> Vorjahr“ (gleiche Farbe, gleiche Achse) mit den Werten ein Jahr früher;
 *   - Ziellinie: konstante gestrichelte Linie mit der Beschriftung (rechts nur, wenn dort auch eine Reihe liegt);
 *   - Art: nur Linien → LINIE, nur Säulen → SAEULEN, sonst (auch mit rechter Achse) KOMBI.
 */
export function diagrammAufbauen(titel: string, d: BkDefinition, achse: Periode[], daten: Map<string, ReiheDaten | string>): BkDiagramm {
  const hinweise: string[] = [];
  const keys = achse.map((p) => p.key);
  const kategorien = achse.map((p) => p.label);
  const reihe = (w: Werte, verschoben: boolean) => {
    const werte: number[] = [], leer: number[] = [];
    keys.forEach((k, i) => {
      const v = w.get(verschoben ? vorjahrKey(k, true) : k);
      if (v === undefined || v === null || !Number.isFinite(v)) { werte.push(0); leer.push(i); } else werte.push(Math.round(v * 10_000) / 10_000);
    });
    return { werte, leer };
  };
  const basis: BkSerie[] = [];
  const quelle: Werte[] = [];
  d.reihen.forEach((r, i) => {
    if (!r.an) return;
    const x = daten.get(r.id);
    if (!x || typeof x === 'string') { hinweise.push(typeof x === 'string' ? x : `Reihe ${r.name || r.id}: gibt es nicht (mehr).`); return; }
    let typ: BkTyp = r.typ === 'saeulen' ? 'saeulen' : 'linie';
    if (typ === 'saeulen' && r.achse === 'R') {
      typ = 'linie';
      hinweise.push(`„${r.name || x.name}“: Säulen an der rechten Achse werden als Linie gezeichnet.`);
    }
    basis.push({ name: (r.name ?? '').trim() || x.name, ...reihe(x.werte, false), farbe: farbeOk(r.farbe, i), gestrichelt: !!r.gestrichelt, typ, achse: r.achse === 'R' ? 'R' : 'L', rolle: 'reihe', einheit: x.einheit });
    quelle.push(x.werte);
  });
  if (basis.length && basis.every((s) => s.achse === 'R')) for (const s of basis) s.achse = 'L';
  const serien = [...basis];
  if (d.vorjahr) {
    basis.forEach((s, i) => {
      if (s.typ === 'linie') serien.push({ ...s, name: `${s.name} Vorjahr`, ...reihe(quelle[i], true), gestrichelt: true, rolle: 'vorjahr' });
    });
  }
  if (d.ziel && Number.isFinite(d.ziel.wert)) {
    const rechts = d.ziel.achse === 'R' && basis.some((s) => s.achse === 'R');
    serien.push({
      name: d.ziel.text.trim() || 'Ziel', werte: keys.map(() => d.ziel!.wert), leer: [], farbe: ZIEL_FARBE, gestrichelt: true,
      typ: 'linie', achse: rechts ? 'R' : 'L', rolle: 'ziel', einheit: '',
    });
  }
  const typen = new Set(serien.map((s) => s.typ));
  const art = serien.some((s) => s.achse === 'R') || typen.size > 1 ? 'KOMBI' : typen.has('saeulen') ? 'SAEULEN' : 'LINIE';
  const gestapelt = d.stapeln && serien.filter((s) => s.typ === 'saeulen').length > 1;
  if (!basis.length && !hinweise.length) hinweise.push('Keine Reihe eingeschaltet.');
  return { titel, art, kategorien, serien, gestapelt, werteZeigen: d.werte, hinweise };
}

/** Diagramm für PowerPoint (diagrammFuellen mit Aufbau: Achsen, Stapeln, Datenbeschriftungen, Lücken) */
export function alsPptx(b: BkDiagramm): Diagramm {
  const aufbau: DiagrammAufbau = {
    gestapelt: b.gestapelt, werte: b.werteZeigen,
    reihen: b.serien.map((s) => ({ farbe: s.farbe, gestrichelt: s.gestrichelt, achse: s.achse, ziel: s.rolle === 'ziel', leer: s.leer })),
  };
  return { kategorien: b.kategorien, serien: b.serien.map((s) => ({ name: s.name, werte: s.werte, typ: s.typ })), aufbau };
}

/** Zahl deutsch mit höchstens 2 Nachkommastellen */
export const zahlDe = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 2 });

/** Werte als Tabelle: Zeitraum × Reihen (leere Werte „–“) */
export function alsTabelle(b: BkDiagramm): { kopf: string[]; zeilen: string[][] } {
  return {
    kopf: ['Zeitraum', ...b.serien.map((s) => (s.einheit ? `${s.name} (${s.einheit})` : s.name))],
    zeilen: b.kategorien.map((k, i) => [k, ...b.serien.map((s) => (s.leer.includes(i) ? '–' : zahlDe(s.werte[i])))]),
  };
}
