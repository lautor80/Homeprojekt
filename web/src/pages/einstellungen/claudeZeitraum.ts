/** Zeiträume im Kapitel „Claude-Verbrauch“ – reine Logik ohne Importe (server/test/kiverbrauch.test.ts) */

export const ZEITRAEUME = [
  { id: 'monat', text: 'Dieser Monat' },
  { id: 'vormonat', text: 'Letzter Monat' },
  { id: '7', text: 'Letzte 7 Tage' },
  { id: '30', text: 'Letzte 30 Tage' },
  { id: 'jahr', text: 'Dieses Jahr' },
] as const;
export type ZeitraumId = (typeof ZEITRAEUME)[number]['id'];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (j: number, m: number, t: number) => new Date(Date.UTC(j, m, t));

/** Von/Bis (JJJJ-MM-TT, einschließlich) – Tage wie bei Anthropic in UTC */
export function zeitraum(id: ZeitraumId, jetzt: Date = new Date()): { von: string; bis: string } {
  const j = jetzt.getUTCFullYear(), m = jetzt.getUTCMonth(), t = jetzt.getUTCDate();
  const heute = utc(j, m, t);
  switch (id) {
    case 'vormonat': return { von: iso(utc(j, m - 1, 1)), bis: iso(utc(j, m, 0)) };
    case '7': return { von: iso(utc(j, m, t - 6)), bis: iso(heute) };
    case '30': return { von: iso(utc(j, m, t - 29)), bis: iso(heute) };
    case 'jahr': return { von: iso(utc(j, 0, 1)), bis: iso(heute) };
    default: return { von: iso(utc(j, m, 1)), bis: iso(heute) };
  }
}

/** Tokens kurz für Kennzahlen: 950, 12,3 Tsd., 4,56 Mio. */
export function kurz(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 2 })} Mio.`;
  if (n >= 1e4) return `${(n / 1e3).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Tsd.`;
  return Math.round(n).toLocaleString('de-DE');
}
