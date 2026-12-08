/**
 * Ansicht der Listen von Instandhaltung (Schadensmeldungen) und Hallenschlüssel: Offene/Alle, Suche, Filter je Spalte, Sortierung.
 * Gesichert wird sie wie in allen Apps als Variante im Titel (core.varianten, Kennungen tco.instandhaltung und tco.schluessel).
 */
export interface Ansicht { alle: boolean; suche: string; filter: Record<string, string>; sort: { k: string; ab: boolean } | null }

export const LEER: Ansicht = { alle: false, suche: '', filter: {}, sort: null };

/** Gespeicherte Variante übernehmen: nur Felder mit passendem Typ, fehlende Felder aus der leeren Ansicht */
export function ansichtAus(a: Record<string, unknown>): Ansicht {
  const f = a.filter && typeof a.filter === 'object' && !Array.isArray(a.filter) ? a.filter as Record<string, unknown> : {};
  const s = a.sort && typeof a.sort === 'object' ? a.sort as Record<string, unknown> : null;
  return {
    alle: typeof a.alle === 'boolean' ? a.alle : LEER.alle,
    suche: typeof a.suche === 'string' ? a.suche : '',
    filter: Object.fromEntries(Object.entries(f).filter(([, v]) => typeof v === 'string')) as Record<string, string>,
    sort: s && typeof s.k === 'string' ? { k: s.k, ab: !!s.ab } : null,
  };
}
