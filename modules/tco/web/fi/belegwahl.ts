/**
 * Belegauswahl im Bankimport: Ein Beleg, der im selben Import schon einem anderen Umsatz fest zugeordnet ist,
 * steht in Paperless noch als offen (Belegnummer und „SAP“ setzt erst das Buchen) – er darf beim nächsten Umsatz
 * trotzdem nicht mehr angeboten werden.
 */

interface Zeile { uid: number | string; belege: number[]; belegText?: string; neu?: boolean }

/** Belege, die andere Umsätze des Imports fest gewählt haben (bloße Vorschläge und schon gebuchte Zeilen zählen nicht) */
export function anderweitigBelegt(rows: Zeile[], uid: number | string | null | undefined): number[] {
  const ids = new Set<number>();
  for (const r of rows) {
    if (r.uid === uid || r.belegText || r.neu === false) continue;
    for (const b of r.belege) ids.add(b);
  }
  return [...ids];
}

/** Offene Belege ohne die anderweitig gewählten; die eigene Vorauswahl bleibt immer sichtbar */
export function ohneBelegte<T extends { id: number }>(belege: T[], belegt: number[], vorauswahl: number[]): T[] {
  if (!belegt.length) return belege;
  const weg = new Set(belegt.filter((id) => !vorauswahl.includes(id)));
  return belege.filter((b) => !weg.has(b.id));
}
