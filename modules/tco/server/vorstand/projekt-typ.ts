/** Projekt in Vorstandsdaten (Issue 692) – ohne Abhängigkeiten, damit Schritte, Themen und Sitzungen es nutzen können */
export interface ProjektKurz { id: number; nr: string | null; bezeichnung: string; status: string }

/** Text für Auswahl und Anzeige: „P-2026-01 Flutlicht Platz 3“ */
export const projektText = (p: { nr: string | null; bezeichnung: string }) => (p.nr ? `${p.nr} ${p.bezeichnung}` : p.bezeichnung);

/** aus einer Abfrage mit pj_id, pj_nr, pj_bez, pj_status */
export function projektAus(r: Record<string, unknown>): ProjektKurz | null {
  return r.pj_id == null ? null : { id: Number(r.pj_id), nr: (r.pj_nr as string) ?? null, bezeichnung: r.pj_bez as string, status: r.pj_status as string };
}
