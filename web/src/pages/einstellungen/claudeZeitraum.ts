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

/** Stufen der Zeitleiste im Verbrauchsdiagramm */
export const STUFEN = [
  { id: 'tag', text: 'Tag' },
  { id: 'monat', text: 'Monat' },
  { id: 'jahr', text: 'Jahr' },
] as const;
export type StufeId = (typeof STUFEN)[number]['id'];
/** so viele Monate bzw. Jahre zeigt die Zeitleiste (bis zum Ende des gewählten Zeitraums) */
export const VERLAUF_MONATE = 12;
export const VERLAUF_JAHRE = 5;

/** Von/Bis der Zeitleiste: Tag = gewählter Zeitraum, Monat = 12 Monate, Jahr = 5 Jahre – jeweils bis zum Ende des Zeitraums */
export function verlaufZeitraum(stufe: StufeId, von: string, bis: string): { von: string; bis: string } {
  const j = Number(bis.slice(0, 4)), m = Number(bis.slice(5, 7)) - 1;
  if (stufe === 'monat') return { von: iso(utc(j, m - VERLAUF_MONATE + 1, 1)), bis };
  if (stufe === 'jahr') return { von: `${j - VERLAUF_JAHRE + 1}-01-01`, bis };
  return { von, bis };
}

/** Schlüssel der Stufe aus dem Tag: 2026-12-09 → 2026-12-09 / 2026-12 / 2026 */
export const periode = (tag: string, stufe: StufeId) => tag.slice(0, stufe === 'tag' ? 10 : stufe === 'monat' ? 7 : 4);

/**
 * Tageswerte zu Säulen der Stufe verdichten – lückenlos von „von“ bis „bis“ (Tage/Monate ohne Verbrauch = 0),
 * bei Jahren erst ab dem ersten Jahr mit Verbrauch (sonst leere Jahre vor dem Start).
 */
export function verdichten(tage: { tag: string; summe: number; kosten: number }[], stufe: StufeId, von: string, bis: string): { periode: string; summe: number; kosten: number }[] {
  const summen = new Map<string, { summe: number; kosten: number }>();
  for (const t of tage) {
    const k = periode(t.tag, stufe), s = summen.get(k) ?? { summe: 0, kosten: 0 };
    s.summe += t.summe; s.kosten += t.kosten;
    summen.set(k, s);
  }
  const erstes = [...summen.keys()].sort()[0];
  const start = stufe === 'jahr' && erstes && erstes > von.slice(0, 4) ? `${erstes}-01-01` : von;
  const out: { periode: string; summe: number; kosten: number }[] = [];
  let d = new Date(`${start}T00:00:00Z`);
  const ende = periode(bis, stufe);
  for (let k = periode(start, stufe); k <= ende; k = periode(iso(d), stufe)) {
    out.push({ periode: k, ...(summen.get(k) ?? { summe: 0, kosten: 0 }) });
    d = stufe === 'tag' ? utc(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)
      : stufe === 'monat' ? utc(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) : utc(d.getUTCFullYear() + 1, 0, 1);
  }
  return out;
}

/** Farbe je Anbieter (Nummer der Diagrammpalette) – in Kennzahlen, Diagramm und Karte der Startseite gleich */
export const ANBIETER_FARBE = { anthropic: 2, openai: 1 } as const;

/** Werte eines Anbieters je Säule – passend zu den Säulen aus `verdichten` (gestapeltes Diagramm) */
export function anteilJePeriode<A extends string>(
  tage: { tag: string; je: Record<A, { summe: number; kosten: number }> }[], anbieter: A, stufe: StufeId, perioden: string[], wert: 'summe' | 'kosten',
): number[] {
  const summen = new Map<string, number>();
  for (const t of tage) { const k = periode(t.tag, stufe); summen.set(k, (summen.get(k) ?? 0) + t.je[anbieter][wert]); }
  return perioden.map((k) => summen.get(k) ?? 0);
}

const MONAT_KURZ = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
/** Beschriftung einer Säule: 09.12. / Dez 26 / 2026 – lang (Tooltip): 09.12.2026 / Dezember 2026 / 2026 */
export function periodeText(k: string, lang = false): string {
  if (k.length === 10) return lang ? k.split('-').reverse().join('.') : `${k.slice(8, 10)}.${k.slice(5, 7)}.`;
  if (k.length === 7) {
    const m = Number(k.slice(5, 7)) - 1;
    return lang ? `${new Date(Date.UTC(2000, m, 1)).toLocaleString('de-DE', { month: 'long', timeZone: 'UTC' })} ${k.slice(0, 4)}` : `${MONAT_KURZ[m]} ${k.slice(2, 4)}`;
  }
  return k;
}

// ------------------------------------------------------------------ Kachel „KI-Verbrauch“ auf der Startseite

/** Euro für die Kachel: unter 1.000 € mit Cent, sonst ganze Euro mit Tausenderpunkt */
export function euro(n: number): string {
  const d = Math.abs(n) < 1000 ? 2 : 0;
  return `${n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d })} €`;
}

export interface KachelPrognose { leerAm: string | null; aufladungAm: string | null; tage: number | null; unsicher: boolean }
/** reicht das Guthaben kürzer als so viele Tage, zeigt die Kachel den Termin als kritisch */
export const KNAPP_TAGE = 30;

/**
 * Inhalt der Kachel: genutztes Guthaben seit dem Start in Euro (von Startguthaben plus Aufladungen), Anteil für den Balken
 * und die Reichweite bis zum errechneten Termin (nächste automatische Aufladung bzw. Guthaben leer). null = kein Guthaben geführt.
 */
export function kachelInhalt(
  g: { verbraucht: number; startBetrag: number; aufgeladen: number } | null, p: KachelPrognose | null, kurs: number,
): { rest: string; genutzt: string; vonGesamt: string; anteil: number; reichtBis: string | null; unsicher: boolean; knapp: boolean } | null {
  if (!g) return null;
  const gesamt = g.startBetrag + g.aufgeladen;
  const termin = p?.aufladungAm ?? p?.leerAm ?? null;
  return {
    rest: euro((gesamt - g.verbraucht) * kurs),
    genutzt: euro(g.verbraucht * kurs),
    vonGesamt: euro(gesamt * kurs),
    anteil: gesamt > 0 ? Math.min(1, Math.max(0, g.verbraucht / gesamt)) : 0,
    reichtBis: termin ? termin.split('-').reverse().join('.') : null,
    unsicher: !!p?.unsicher,
    knapp: p?.tage != null && p.tage < KNAPP_TAGE,
  };
}
