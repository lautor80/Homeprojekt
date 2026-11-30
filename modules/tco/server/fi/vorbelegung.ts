import { runden } from '../format.js';

/**
 * Bankimport: Aufteilung einer Hallenrechnung aus ihren Rechnungspositionen vorbelegen – ohne Datenbank, damit testbar.
 *
 * Je Erlöskonto der Rechnung eine Position mit der Rechnungsnummer. Hallenmiete (Standard-Erlöskonto) trägt als Text nur
 * die Rechnungsnummer, alle anderen Erlöskonten (z. B. Sonstige Erlöse) die Beschreibung der Rechnungspositionen und die
 * Rechnungsnummer.
 */

export const TEXT_MAX = 60;

export interface RechnungsTeil { konto: string; betrag: number }
export interface RechnungsPosition { konto: string; beschreibung: string; betrag: number }
export interface VorbelegtePosition { gkonto: string; betrag: number; text: string; rgnr: string }

/** Positionstext: Hallenmiete „Hallenrechnung 2026_084“, sonst „<Beschreibung(en)> 2026_084“ (höchstens 60 Zeichen) */
export function positionsText(rgnr: string, konto: string, standard: string, beschreibungen: string[]): string {
  if (konto === standard) return `Hallenrechnung ${rgnr}`;
  const b = [...new Set(beschreibungen.map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean))].join(', ');
  if (!b) return `Hallenrechnung ${rgnr}`;
  const platz = TEXT_MAX - rgnr.length - 1;
  return `${b.length > platz ? `${b.slice(0, platz - 1).trimEnd()}…` : b} ${rgnr}`;
}

/** Vorbelegung je Erlöskonto (Reihenfolge und Beträge wie die Aufteilung der Rechnung) */
export function vorbelegung(rgnr: string, teile: RechnungsTeil[], positionen: RechnungsPosition[], standard: string): VorbelegtePosition[] {
  return teile.map((t) => ({
    gkonto: t.konto, betrag: runden(t.betrag), rgnr,
    text: positionsText(rgnr, t.konto, standard, positionen.filter((p) => p.konto === t.konto && p.betrag !== 0).map((p) => p.beschreibung)),
  }));
}

/** Entspricht eine erfasste Aufteilung (Summe je Konto) der erwarteten Aufteilung der Zahlung? */
export function aufteilungPasst(positionen: { gkonto: string; betrag: number }[], erwartet: RechnungsTeil[]): boolean {
  const ist = new Map<string, number>();
  for (const p of positionen) ist.set(p.gkonto, runden((ist.get(p.gkonto) ?? 0) + p.betrag));
  const soll = new Map<string, number>();
  for (const t of erwartet) soll.set(t.konto, runden((soll.get(t.konto) ?? 0) + t.betrag));
  return ist.size === soll.size && [...soll].every(([k, b]) => ist.get(k) === b);
}
