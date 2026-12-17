import { TCO } from '../util';
import type { Kpi } from '../dashboard/typen';
import type { VorschauDiagramm } from '../folien/folien';

/** API der Eigenen Werte (modules/tco/server/werte/routes.ts) */
export const EW = `${TCO}/werte`;

export type FeldTyp = 'ZAHL' | 'DATUM' | 'TEXT' | 'JANEIN';
export type Funktion = 'ANZAHL' | 'SUMME' | 'MITTEL' | 'MIN' | 'MAX' | 'EINDEUTIG' | 'VERBLEIB';
export type Operator = '=' | '<>' | '<' | '<=' | '>' | '>=' | 'ENTHAELT' | 'BEGINNT' | 'LEER' | 'NICHT_LEER' | 'LISTE' | 'RELATIV' | 'HAT' | 'HAT_NICHT';

export interface Feld { name: string; typ: FeldTyp; text: string }
export interface QuelleInfo {
  tabelle: string; name: string; beschreibung: string; personenbezogen: boolean; zeitfeld: string | null; bisfeld: string | null;
  felder: Feld[];
  verknuepfungen: { feld: string; tabelle: string; name: string; personenbezogen: boolean; felder: Feld[] }[];
  /** Tabellen „hat viele“ (1:n): ihre Spalte feld verweist auf diese Quelle (#656) */
  kinder?: { tabelle: string; feld: string; name: string; personenbezogen: boolean; zeitfeld: string | null; felder: Feld[] }[];
  /** Wege zu Tabellen, die es gibt, die der Benutzer aber nicht lesen darf – mit Grund (#656, Stufe 3) */
  gesperrt?: { tabelle: string; feld: string; art: 'EINS' | 'VIELE'; name: string; grund: string }[];
}

export interface Filter { feld: string; op: Operator; wert: string; einheit?: 'TAG' | 'MONAT' | 'JAHR'; bedingungen?: Filter[] }
/** ueber/innen: Wert aus einer Tabelle „hat viele“ (innen je Zeile der Quelle, funktion über die Gruppe), #656 */
export interface Kennzahl { id: string; name: string; funktion: Funktion; feld?: string | null; filter: Filter[]; einheit: string; stellen: number; ueber?: string | null; innen?: Funktion | null; jahre?: number | null }
export interface Berechnet { id: string; name: string; formel: string; einheit: string; stellen: number }
export interface Ausgabe {
  art: 'KACHEL' | 'DIAGRAMM' | 'TABELLE' | 'LISTE'; diagramm: 'LINIE' | 'SAEULEN' | 'KOMBI'; reihen: string[]; linien: string[];
  anteil: boolean; summe: boolean; ampel: { kennzahl: string; gut: number; schlecht: number }[];
  /** Liste (#704, L3): Spalten und Sortierung */
  spalten?: string[]; sortierung?: { feld: string; absteigend: boolean } | null;
  /** Tabelle als Heatmap – nur mit zwei Gruppenfeldern (Hallenauswertung 2026-12) */
  heatmap?: boolean;
}
/** weiteres Ergebnis (#704, E1): eigene Darstellung derselben Berechnung; Ergebnis 1 ist `ausgabe` (keine Liste) */
export interface WeiteresErgebnis extends Ausgabe { id: string; name: string }
/** Zweig (#704, Z1): eigene Filter, Gruppe und Kennzahlen ab der Start-Tabelle; Zweig 1 sind filter/gruppierung/kennzahlen */
export interface Zweig { id: string; name: string; filter: Filter[]; gruppierung: Definition['gruppierung']; kennzahlen: Kennzahl[] }
export type AuswahlOperator = '<' | '<=' | '>' | '>=' | '=' | '<>';
export interface GruppenAuswahl {
  bedingungen: { kennzahl: string; op: AuswahlOperator; wert: number }[];
  rang?: { kennzahl: string; anzahl: number; absteigend: boolean } | null;
}
export interface Definition {
  quelle: string;
  kennzahlen: Kennzahl[];
  filter: Filter[];
  zeitraum: { art: 'ALLE' | 'JAHR' | 'LETZTE12' | 'STICHTAG'; feld?: string | null; bisFeld?: string | null; stichtag: 'JAHRESENDE' | 'HEUTE' | 'DATUM'; datum?: string | null };
  gruppierung: { art: 'KEINE' | 'ZEIT' | 'FELD'; feld?: string | null; feld2?: string | null; einheit: 'MONAT' | 'QUARTAL' | 'JAHR' };
  berechnet: Berechnet[];
  ausgabe: Ausgabe;
  /** weitere Ergebnisse (#704, E1) */
  ergebnisse?: WeiteresErgebnis[];
  /** weitere Zweige (#704, Z1) */
  zweige?: Zweig[];
  /** Gruppen auswählen (#704, K1): nur Gruppen mit passenden Werten bzw. die größten/kleinsten n */
  auswahl?: GruppenAuswahl;
  /** Einzelwerte ohne Mindestgruppe – nur für Betrachter mit tco.werte:einzeln (#656) */
  einzeln?: boolean;
  /** Ablauf-Ansicht (#704): Lage verschobener Knoten, rechnet nicht mit */
  ablauf?: { pos?: Record<string, { x: number; y: number }> };
}

export interface DefListe {
  praesentation: boolean;
  definitionen: { id: number; name: string; beschreibung: string | null; quelle: string; quelleName: string; ausgabe: string; gruppiert: boolean; kennzahlen: number; angelegt_von: string | null; geaendert_am: string | null; angelegt_am: string }[];
}

export interface VorschauAusgabe {
  kacheln: (Kpi & { wert: number | null; vorjahr: number | null })[];
  diagramm: VorschauDiagramm;
  tabelle: { kopf: string[]; zeilen: string[][] };
  /** Heatmap (nur Tabelle mit zwei Gruppenfeldern und „als Heatmap“) */
  heatmap?: HeatmapDaten | null;
}
export interface HeatmapDaten { zeilen: string[]; spalten: string[]; werte: (number | null)[][]; kennzahl: string; einheit: string; stellen: number; min: number; max: number }
export interface Vorschau extends VorschauAusgabe {
  ergebnis: { hinweise: string[]; zeitraumText: string; personenbezogen: boolean; gekuerzt: boolean; gruppen: { key: string; label: string }[] };
  /** weitere Ergebnisse (#704, E1): dieselbe Berechnung je Ergebnis dargestellt */
  weitere?: (VorschauAusgabe & { id: string; name: string })[];
}

export const FUNKTION_TEXT: Record<Funktion, string> = {
  ANZAHL: 'Anzahl', SUMME: 'Summe', MITTEL: 'Mittelwert', MIN: 'Minimum', MAX: 'Maximum', EINDEUTIG: 'Anzahl eindeutig', VERBLEIB: 'Verbleib',
};
export const OPERATOR_TEXT: Record<Operator, string> = {
  '=': '=', '<>': '≠', '<': '<', '<=': '≤', '>': '>', '>=': '≥', ENTHAELT: 'enthält', BEGINNT: 'beginnt mit',
  LEER: 'ist leer', NICHT_LEER: 'ist nicht leer', LISTE: 'ist einer von (;)', RELATIV: 'in den letzten …',
  HAT: 'hat Einträge in', HAT_NICHT: 'hat keine Einträge in',
};
export const TYP_ICON: Record<FeldTyp, string> = { ZAHL: 'number-sign', DATUM: 'calendar', TEXT: 'text', JANEIN: 'checklist-item' };

export const leereDefinition = (quelle: string): Definition => ({
  quelle,
  kennzahlen: [{ id: 'k1', name: 'Anzahl', funktion: 'ANZAHL', feld: null, filter: [], einheit: '', stellen: 0 }],
  filter: [],
  zeitraum: { art: 'JAHR', feld: null, bisFeld: null, stichtag: 'JAHRESENDE', datum: null },
  gruppierung: { art: 'KEINE', feld: null, einheit: 'MONAT' },
  berechnet: [],
  ausgabe: { art: 'KACHEL', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [] },
});

/** nächste freie Id k1, k2 … bzw. b1, b2 … */
export const naechsteId = (p: 'k' | 'b', l: { id: string }[]) => `${p}${Math.max(0, ...l.map((x) => Number(x.id.slice(1)) || 0)) + 1}`;

export type FeldMitRef = Feld & { ref: string; gruppe: string };
/** Verknüpfung „gehört zu“ (n:1) wie sie der Server liefert */
export type Verknuepfung = QuelleInfo['verknuepfungen'][number];

/** höchstens so viele Verknüpfungen hintereinander (wie MAX_EBENEN im Server, #656) */
export const MAX_EBENEN = 3;

/** Anzeigename einer Verknüpfung – gibt es mehrere zur selben Tabelle (Konto, Gegenkonto), mit der Spalte */
export const verknuepfungText = (q: QuelleInfo, v: Verknuepfung) =>
  (q.verknuepfungen.filter((x) => x.tabelle === v.tabelle).length > 1 ? `${v.name} (${v.feld})` : v.name);

/** Tabelle am Ende eines Pfads („konto.profitcenter“) ab der Start-Quelle; '' = Start */
export function quelleAmPfad(quellen: QuelleInfo[], start: QuelleInfo | undefined, pfad: string): QuelleInfo | undefined {
  let q = start;
  for (const h of pfad ? pfad.split('.') : []) {
    const v = q?.verknuepfungen.find((x) => x.feld === h);
    q = v ? quellen.find((x) => x.tabelle === v.tabelle) : undefined;
  }
  return q;
}

/** Text eines Pfads: „Konto › Tätigkeitsbereich“ */
export function pfadText(quellen: QuelleInfo[], start: QuelleInfo | undefined, pfad: string): string {
  const out: string[] = [];
  let q = start;
  for (const h of pfad ? pfad.split('.') : []) {
    const v = q?.verknuepfungen.find((x) => x.feld === h);
    if (!q || !v) return pfad;
    out.push(verknuepfungText(q, v));
    q = quellen.find((x) => x.tabelle === v.tabelle);
  }
  return out.join(' › ');
}

/** Pfade (Verknüpfungen) aller Feldbezüge einer Definition, mit allen Zwischenstufen */
export function pfadeVon(d: Definition | null): string[] {
  if (!d) return [];
  const refs = [d.gruppierung.feld, d.gruppierung.feld2, d.zeitraum.feld, d.zeitraum.bisFeld, ...d.filter.map((f) => f.feld),
    ...d.kennzahlen.flatMap((k) => [k.feld, ...k.filter.map((f) => f.feld)])];
  const out = new Set<string>();
  for (const r of refs) {
    const t = (r ?? '').split('.').slice(0, -1);
    for (let i = 1; i <= t.length; i++) out.add(t.slice(0, i).join('.'));
  }
  return [...out];
}

/**
 * Felder mit Bezug („feld“ bzw. Pfad „verknuepfung.….feld“) und Anzeigetext: die Start-Quelle, alle direkt verknüpften Tabellen
 * und zusätzlich die Tabellen an den übergebenen Pfaden (aufgeklappt im Datenbaum oder in der Definition verwendet).
 */
export function alleFelder(quellen: QuelleInfo[], start: QuelleInfo | undefined, pfade: Iterable<string> = []): FeldMitRef[] {
  if (!start) return [];
  const liste = new Set(['', ...start.verknuepfungen.map((v) => v.feld), ...pfade]);
  const out: FeldMitRef[] = [];
  for (const p of liste) {
    if (p.split('.').length > MAX_EBENEN) continue;
    const q = quelleAmPfad(quellen, start, p);
    if (!q) continue;
    const t = pfadText(quellen, start, p);
    out.push(...q.felder.map((f) => ({ ...f, ref: p ? `${p}.${f.name}` : f.name, text: p ? `${t} › ${f.text}` : f.text, gruppe: p ? `${t} (über ${p.replace(/\./g, ' › ')})` : q.name })));
  }
  return out;
}
