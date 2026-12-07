import { runden } from '../format.js';

/**
 * Bankimport: Kontierungsvorschlag einer Hallenrechnung aus ihren Rechnungspositionen – ohne Datenbank, damit testbar.
 *
 * Alle Rechnungszeilen werden je Erlöskonto verdichtet: je Konto eine Position mit der Summe und der Rechnungsnummer –
 * auch wenn die Rechnung nur ein Erlöskonto anspricht und das nicht die Hallenmiete ist (Winterhallenrunde auf 8009).
 * Hallenmiete (Standard-Erlöskonto) trägt als Text nur die Rechnungsnummer, alle anderen Erlöskonten (z. B. Sonstige
 * Erlöse) die Beschreibung der Rechnungspositionen und die Rechnungsnummer. Der Rechnungsbezug hängt nicht am Erlöskonto.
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

/**
 * Kontierungsvorschlag im Bankimport: je Erlöskonto der Rechnung eine Position (`teile` = Zahlung, bereits auf die
 * Erlöskonten verteilt). Eine einzelne Position trägt keinen eigenen Text – gebucht wird der Buchungstext des Umsatzes.
 * `verknuepfen = false` (Rechnung bereits abgeschlossen): Konten aus der Rechnung, aber ohne Rechnungsbezug.
 */
export function kontierungsVorschlag(rgnr: string, teile: RechnungsTeil[], positionen: RechnungsPosition[], standard: string,
  verknuepfen = true): { gkonto: string; betrag: number; text: string | null; rgnr: string | null }[] {
  const v = vorbelegung(rgnr, teile, positionen, standard);
  return v.map((p) => ({ gkonto: p.gkonto, betrag: p.betrag, text: v.length > 1 ? p.text : null, rgnr: verknuepfen ? rgnr : null }));
}
