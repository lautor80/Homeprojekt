/** Projekt in Vorstandsdaten (Issue 692) – ohne Abhängigkeiten, damit Schritte, Themen und Sitzungen es nutzen können */
export interface ProjektKurz {
  id: number; nr: string | null; bezeichnung: string; status: string;
  /** geplante Kosten des Projekts (Summe der Kostenpositionen) – nur wo die Abfrage pj_kosten liefert (Thema, Auswahl) */
  kosten?: number | null;
}

/** SQL-Ausdruck für pj_kosten: Summe der Kostenpositionen wie `budget()` in haushalt/projekt.ts (HAND = Summe der Monate); 0 = null */
export const PJ_KOSTEN_SQL = (alias: string) => `(select nullif(coalesce(sum(case when ps.verteilung = 'HAND'
    then (select coalesce(sum(m.v::numeric), 0) from jsonb_each_text(ps.monate) as m(k, v)) else ps.betrag end), 0), 0)
    from tco.hh_projekt_position ps where ps.projekt_id = ${alias}.id and ps.art = 'KOSTEN')`;

/** Text für Auswahl und Anzeige: „P-2026-01 Flutlicht Platz 3“ */
export const projektText = (p: { nr: string | null; bezeichnung: string }) => (p.nr ? `${p.nr} ${p.bezeichnung}` : p.bezeichnung);

/** aus einer Abfrage mit pj_id, pj_nr, pj_bez, pj_status */
export function projektAus(r: Record<string, unknown>): ProjektKurz | null {
  if (r.pj_id == null) return null;
  const p: ProjektKurz = { id: Number(r.pj_id), nr: (r.pj_nr as string) ?? null, bezeichnung: r.pj_bez as string, status: r.pj_status as string };
  if ('pj_kosten' in r) p.kosten = r.pj_kosten == null ? null : Number(r.pj_kosten);
  return p;
}
