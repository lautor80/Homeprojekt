/**
 * Aufteilung eines Umsatzes auf mehrere Gegenkonten (Bankimport, manuelle Buchung).
 * Position 1 trägt den Rest, im Summenmodus ergibt die Summe der Positionen den Kopfbetrag.
 *
 * Abzug (z. B. SumUp-Gebühren auf 4970): Der Betrag wird positiv eingegeben und vom Erlös abgezogen –
 * Einzahlung = Clubheimerträge − Kosten des Geldverkehrs, also Clubheimerträge = Einzahlung + Gebühr.
 * Gebucht wird die Abzugsposition mit negativem Vorzeichen (Soll auf dem Aufwandskonto).
 */
export interface Teil { gkonto: string; betrag: number; text: string | null; rgnr: string | null; abzug?: boolean }
export interface Gebucht { gkonto: string; betrag: number; text: string | null; rgnr: string | null }

const cent = (v: number) => Math.round(v * 100) / 100;
const wert = (t: Teil): Gebucht => ({ gkonto: t.gkonto, betrag: t.abzug && t.betrag ? -Math.abs(t.betrag) : t.betrag, text: t.text, rgnr: t.rgnr });

export function aufteilen(betrag: number, teile: Teil[], summenmodus: boolean): { betrag: number; positionen: Gebucht[] } {
  if (summenmodus) {
    const p = teile.map(wert);
    return { betrag: cent(p.reduce((s, x) => s + x.betrag, 0)), positionen: p };
  }
  const weitere = teile.slice(1).map(wert);
  const rest = cent(betrag - weitere.reduce((s, x) => s + x.betrag, 0));
  const erste = teile[0];
  return { betrag, positionen: erste ? [{ gkonto: erste.gkonto, betrag: rest, text: erste.text, rgnr: erste.rgnr }, ...weitere] : [] };
}
