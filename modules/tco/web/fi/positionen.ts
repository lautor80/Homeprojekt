/**
 * Aufteilung eines Umsatzes auf mehrere Gegenkonten (Bankimport, manuelle Buchung).
 * Position 1 trägt den Rest, im Summenmodus ergibt die Summe der Positionen den Kopfbetrag.
 *
 * Abzug (z. B. SumUp-Gebühren auf 4970): Der Betrag wird positiv eingegeben und vom Erlös abgezogen –
 * Einzahlung = Clubheimerträge − Kosten des Geldverkehrs, also Clubheimerträge = Einzahlung + Gebühr.
 * Gebucht wird die Abzugsposition mit negativem Vorzeichen (Soll auf dem Aufwandskonto).
 */
export interface Teil { gkonto: string; betrag: number; text: string | null; rgnr: string | null; abzug?: boolean; oz?: number | null }
export interface Gebucht { gkonto: string; betrag: number; text: string | null; rgnr: string | null; oz?: number }

const cent = (v: number) => Math.round(v * 100) / 100;
/** Online-Zahlung nur mitgeben, wenn es eine ist */
const online = (t: Teil) => (t.oz ? { oz: t.oz } : {});
const wert = (t: Teil): Gebucht => ({ gkonto: t.gkonto, betrag: t.abzug && t.betrag ? -Math.abs(t.betrag) : t.betrag, text: t.text, rgnr: t.rgnr, ...online(t) });

export function aufteilen(betrag: number, teile: Teil[], summenmodus: boolean): { betrag: number; positionen: Gebucht[] } {
  if (summenmodus) {
    const p = teile.map(wert);
    return { betrag: cent(p.reduce((s, x) => s + x.betrag, 0)), positionen: p };
  }
  const weitere = teile.slice(1).map(wert);
  const rest = cent(betrag - weitere.reduce((s, x) => s + x.betrag, 0));
  const erste = teile[0];
  return { betrag, positionen: erste ? [{ gkonto: erste.gkonto, betrag: rest, text: erste.text, rgnr: erste.rgnr, ...online(erste) }, ...weitere] : [] };
}

/** Hinweis unter einer Abzugsposition: bei zwei Positionen die ganze Rechnung, bei mehreren (SumUp mit Erstattung) nur der Abzug */
export function abzugText(einzahlung: number, positionen: { betrag: number }[], i: number, text: (v: number) => string): string {
  const abzug = text(Math.abs(positionen[i]?.betrag ?? 0));
  return positionen.length === 2
    ? `Wird abgezogen: Einzahlung ${text(einzahlung)} = ${text(positionen[0].betrag)} − ${abzug}`
    : `Wird von den Erlösen abgezogen: ${abzug}`;
}

/** Position, die eine Online-Zahlung auf dem Verrechnungskonto ausgleicht: Rechnung und Referenz stehen fest */
export const onlinePositionText = (p: { rgnr?: string | null; text?: string | null; abzug?: boolean }) =>
  `${p.abzug ? 'Erstattung einer Online-Zahlung' : 'Gleicht die Online-Zahlung aus'}: ${[p.rgnr ? `Rechnung ${p.rgnr}` : '', /TCO-OZ-\d+/.exec(p.text ?? '')?.[0] ?? ''].filter(Boolean).join(' · ')}`;
