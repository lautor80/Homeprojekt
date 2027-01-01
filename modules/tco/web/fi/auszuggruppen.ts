/** Übersicht der Kontoauszüge je FI-Konto (31.12.2026, docs/tco/kontoauszuege.md) */
export interface AuszugGruppe<A> { konto: string | null; titel: string; auszuege: A[]; hinweise: string[]; /** Zeilen ohne Buchung */ offen: number }

/**
 * Auszüge nach Konto gruppieren: Konten aufsteigend, Auszüge ohne Konto zuletzt; die Reihenfolge innerhalb des Kontos bleibt.
 * Hinweise des Servers („Konto 1200: …“) stehen beim Konto und nennen es nicht noch einmal; was zu keinem Konto passt, steht in `rest`.
 */
export function jeKonto<A extends { konto: string | null; kontoName?: string; offen: unknown[] }>(auszuege: A[], hinweise: string[]): { gruppen: AuszugGruppe<A>[]; rest: string[] } {
  const m = new Map<string | null, A[]>();
  for (const a of auszuege) m.set(a.konto, [...(m.get(a.konto) ?? []), a]);
  const vor = (k: string | null) => `Konto ${k}: `;
  const gruppen = [...m].sort(([a], [b]) => Number(a === null) - Number(b === null) || (a ?? '').localeCompare(b ?? '', 'de', { numeric: true })).map(([konto, l]) => {
    const name = l.find((a) => a.kontoName)?.kontoName;
    return {
      konto, auszuege: l, offen: l.reduce((s, a) => s + a.offen.length, 0),
      titel: konto === null ? 'Ohne Konto' : name ? `${konto} ${name}` : `Konto ${konto}`,
      hinweise: konto === null ? [] : hinweise.filter((h) => h.startsWith(vor(konto))).map((h) => h.slice(vor(konto).length)),
    };
  });
  return { gruppen, rest: hinweise.filter((h) => !gruppen.some((g) => g.konto !== null && h.startsWith(vor(g.konto)))) };
}
