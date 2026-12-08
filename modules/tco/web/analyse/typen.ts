import { TCO } from '../util';

export const AN = `${TCO}/analyse`;

export interface Filter {
  status: '' | 'A' | 'X';
  geschlecht: string; altersgruppe: string; ort: string; plz: string; zahlungsart: string; zahlweise: string;
  eintritt_von: string; eintritt_bis: string; alter_von: string; alter_bis: string;
  vertragsart: string; vertrag_scope: '' | 'A' | 'B'; vertragsbest: '' | 'M' | 'O';
  sort_by: string; sort_desc: boolean;
}
export interface Sicht { filter: Filter; group_by: string; details: boolean; search: string; cols: string[] }

export interface Spalte { field: string; label: string; width: number; halign: 'Begin' | 'End'; visible: boolean }
export interface Werte { orte: string[]; zahlungsarten: string[]; zahlweisen: string[]; vertragsarten: string[]; altersgruppen: string[]; geschlechter: string[] }
export interface Init {
  werte: Werte; spalten: Spalte[]; gruppen: [string, string][]; sortierungen: [string, string][]; sicht: Sicht;
}

export interface Zeile {
  rowtype: 'D' | 'V' | 'G' | 'T'; highlight: 'None' | 'Information' | 'Critical' | 'Positive'; adrnr: string;
  gruppe: string; mitglnr: string; nachname: string; vorname: string; geschlecht: string; plz: string; ort: string; status: string;
  zahlungsart: string; zahlweise: string; eintritt: string; austritt: string; altersgruppe: string; lebensalter: string; jahrgang: string; mitgliedsjahre: string;
  anzahl: string; vertraege_anzahl: string; vertraege_aktiv: string; vertraege_betrag: string;
  vertrag_art: string; vertrag_beginn: string; vertrag_ende: string; vertrag_betrag: string; vertrag_status: string;
}
export interface Kpi { mitglieder: number; aktiv: number; alter: number | null; jahre: number | null; betrag: number; vertraege: number }
export interface Diagramme {
  alter: { label: string; wert: number }[];
  geschlecht: { label: string; wert: number }[];
  jahre: { jahr: number; eintritte: number; austritte: number }[];
  vertragsarten: { label: string; anzahl: number; betrag: number }[];
  orte: { label: string; wert: number }[];
}
export interface Ergebnis { rows: Zeile[]; kpi: Kpi; diagramme: Diagramme; filterCount: number; titel: string }

export const FILTER_STANDARD: Filter = {
  status: 'A', geschlecht: '', altersgruppe: '', ort: '', plz: '', zahlungsart: '', zahlweise: '', eintritt_von: '', eintritt_bis: '',
  alter_von: '', alter_bis: '', vertragsart: '', vertrag_scope: 'A', vertragsbest: '', sort_by: 'nachname', sort_desc: false,
};
export const sichtStandard = (spalten: Spalte[]): Sicht => ({
  filter: { ...FILTER_STANDARD }, group_by: '', details: true, search: '', cols: spalten.filter((s) => s.visible).map((s) => s.field),
});

/**
 * Gespeicherte Variante (core.varianten, Kennung tco.analyse) in eine Sicht übernehmen: nur bekannte Felder mit passendem Typ,
 * nur bekannte Spalten und Gruppierungen – die Spaltendefinition kann sich seit dem Sichern geändert haben.
 */
export function sichtAusVariante(a: Record<string, unknown>, init: Pick<Init, 'spalten' | 'gruppen'>): Sicht {
  const std = sichtStandard(init.spalten);
  const f = a.filter && typeof a.filter === 'object' && !Array.isArray(a.filter) ? a.filter as Record<string, unknown> : {};
  const filter = { ...std.filter } as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(FILTER_STANDARD)) if (typeof f[k] === typeof v) filter[k] = f[k];
  const cols = Array.isArray(a.cols) ? a.cols.filter((c): c is string => typeof c === 'string' && init.spalten.some((s) => s.field === c)) : std.cols;
  return {
    filter: filter as unknown as Filter,
    group_by: typeof a.group_by === 'string' && init.gruppen.some(([k]) => k === a.group_by) ? a.group_by : '',
    details: typeof a.details === 'boolean' ? a.details : std.details,
    search: typeof a.search === 'string' ? a.search : '',
    cols: cols.length ? cols : std.cols,
  };
}

/** Spalten ohne eigene Sortierung (wie NICHT_SORTIERBAR im Server) */
export const NICHT_SORTIERBAR = ['gruppe', 'anzahl'];
/** Klick auf einen Spaltenkopf: neue Spalte aufsteigend, dieselbe Spalte dreht die Richtung */
export function sortKlick(f: Filter, feld: string): Filter {
  return f.sort_by === feld ? { ...f, sort_desc: !f.sort_desc } : { ...f, sort_by: feld, sort_desc: false };
}
