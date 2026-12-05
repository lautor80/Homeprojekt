import { TCO } from '../util';
import type { Kpi } from '../dashboard/typen';
import type { VorschauDiagramm } from '../vorstand/folien';

/** API der Eigenen Werte (modules/tco/server/werte/routes.ts) */
export const EW = `${TCO}/werte`;

export type FeldTyp = 'ZAHL' | 'DATUM' | 'TEXT' | 'JANEIN';
export type Funktion = 'ANZAHL' | 'SUMME' | 'MITTEL' | 'MIN' | 'MAX' | 'EINDEUTIG';
export type Operator = '=' | '<>' | '<' | '<=' | '>' | '>=' | 'ENTHAELT' | 'BEGINNT' | 'LEER' | 'NICHT_LEER' | 'LISTE' | 'RELATIV';

export interface Feld { name: string; typ: FeldTyp; text: string }
export interface QuelleInfo {
  tabelle: string; name: string; beschreibung: string; personenbezogen: boolean; zeitfeld: string | null; bisfeld: string | null;
  felder: Feld[];
  verknuepfungen: { feld: string; tabelle: string; name: string; personenbezogen: boolean; felder: Feld[] }[];
}

export interface Filter { feld: string; op: Operator; wert: string; einheit?: 'TAG' | 'MONAT' | 'JAHR' }
export interface Kennzahl { id: string; name: string; funktion: Funktion; feld?: string | null; filter: Filter[]; einheit: string; stellen: number }
export interface Berechnet { id: string; name: string; formel: string; einheit: string; stellen: number }
export interface Definition {
  quelle: string;
  kennzahlen: Kennzahl[];
  filter: Filter[];
  zeitraum: { art: 'ALLE' | 'JAHR' | 'LETZTE12' | 'STICHTAG'; feld?: string | null; bisFeld?: string | null; stichtag: 'JAHRESENDE' | 'HEUTE' | 'DATUM'; datum?: string | null };
  gruppierung: { art: 'KEINE' | 'ZEIT' | 'FELD'; feld?: string | null; einheit: 'MONAT' | 'QUARTAL' | 'JAHR' };
  berechnet: Berechnet[];
  ausgabe: {
    art: 'KACHEL' | 'DIAGRAMM' | 'TABELLE'; diagramm: 'LINIE' | 'SAEULEN' | 'KOMBI'; reihen: string[]; linien: string[];
    anteil: boolean; summe: boolean; ampel: { kennzahl: string; gut: number; schlecht: number }[];
  };
}

export interface DefListe {
  praesentation: boolean;
  definitionen: { id: number; name: string; beschreibung: string | null; quelle: string; quelleName: string; ausgabe: string; gruppiert: boolean; kennzahlen: number; angelegt_von: string | null; geaendert_am: string | null; angelegt_am: string }[];
}

export interface Vorschau {
  ergebnis: { hinweise: string[]; zeitraumText: string; personenbezogen: boolean; gekuerzt: boolean; gruppen: { key: string; label: string }[] };
  kacheln: (Kpi & { wert: number | null; vorjahr: number | null })[];
  diagramm: VorschauDiagramm;
  tabelle: { kopf: string[]; zeilen: string[][] };
}

export const FUNKTION_TEXT: Record<Funktion, string> = {
  ANZAHL: 'Anzahl', SUMME: 'Summe', MITTEL: 'Mittelwert', MIN: 'Minimum', MAX: 'Maximum', EINDEUTIG: 'Anzahl eindeutig',
};
export const OPERATOR_TEXT: Record<Operator, string> = {
  '=': '=', '<>': '≠', '<': '<', '<=': '≤', '>': '>', '>=': '≥', ENTHAELT: 'enthält', BEGINNT: 'beginnt mit',
  LEER: 'ist leer', NICHT_LEER: 'ist nicht leer', LISTE: 'ist einer von (;)', RELATIV: 'in den letzten …',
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

/** alle Felder einer Quelle mit Bezug („feld“ bzw. „verknuepfung.feld“) und Anzeigetext */
export function alleFelder(q: QuelleInfo | undefined): (Feld & { ref: string; gruppe: string })[] {
  if (!q) return [];
  return [
    ...q.felder.map((f) => ({ ...f, ref: f.name, gruppe: q.name })),
    ...q.verknuepfungen.flatMap((v) => v.felder.map((f) => ({ ...f, ref: `${v.feld}.${f.name}`, text: `${v.name} › ${f.text}`, gruppe: `${v.name} (über ${v.feld})` }))),
  ];
}
