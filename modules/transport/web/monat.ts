/**
 * Auftragsliste Euroflex – Filter „Monat“ (reine Funktionen, Test: server/test/transport_monatsfilter.test.ts).
 * Es zählt das Anlagedatum wie beim Filter „Geschäftsjahr“; mit „Alle Jahre“ gilt der Monat in jedem Jahr.
 */
export const MONATE_ALLE = 'ALL';
const NAMEN = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/** Monat „01“ … „12“ aus einem Datum JJJJ-MM-TT, sonst leer */
const monatVon = (datum: string | null | undefined) => /^\d{4}-(\d{2})/.exec(datum ?? '')?.[1] ?? '';

export const imMonat = (datum: string | null | undefined, monat: string) => monat === MONATE_ALLE || monatVon(datum) === monat;

/** Auswahl „Alle Monate“ und Januar bis Dezember, je mit der Zahl der Aufträge */
export function monatsAuswahl(daten: readonly (string | null | undefined)[]): { key: string; text: string }[] {
  const n = new Map<string, number>();
  for (const d of daten) { const m = monatVon(d); n.set(m, (n.get(m) ?? 0) + 1); }
  return [
    { key: MONATE_ALLE, text: 'Alle Monate' },
    ...NAMEN.map((name, i) => { const key = String(i + 1).padStart(2, '0'); return { key, text: `${name} (${n.get(key) ?? 0})` }; }),
  ];
}
