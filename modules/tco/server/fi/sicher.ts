import { runden } from '../format.js';
import type { Position } from './buchen.js';
import type { Quelle } from './treffer.js';

/**
 * Sicherer Treffer im Bankimport: Zahlungseingang, der ohne Nachsehen gebucht werden darf. Ohne Datenbank, damit testbar.
 *
 * Sicher ist nur eine Hallenrechnung, die über die Rechnungsnummer im Verwendungszweck oder über die IBAN des Zahlers
 * gefunden wurde und deren offener Betrag genau bezahlt wird. Alles andere (nur der Betrag passt, Teil- und Überzahlung,
 * mehrere mögliche Rechnungen, Historie, SumUp …) bleibt ein Vorschlag, den jemand prüft.
 */
export interface SicherEingabe {
  status: 'neu' | 'gebucht';
  betrag: number;
  quelle: Quelle | null;
  positionen: Position[];
  laufid: string | null;
  rueck: unknown;
}
export interface SicherKontext {
  /** offener Betrag je gestellter Rechnung */
  offen: Map<string, number>;
  /** vorhandene Rechnungen, deren Nummer im Text steht */
  nummern: string[];
  /** offene Posten des über die IBAN erkannten Zahlers */
  posten: { art: 'halle' | 'verzehr'; nr: string; offen: number }[];
  /** Rechnungen, die in derselben Datei mehreren Umsätzen vorgeschlagen sind */
  mehrfach: Set<string>;
  /** Vorschläge dieser Quelle werden oft geändert (Trefferqualität) */
  auffaellig: boolean;
}

const summe = (l: number[]) => runden(l.reduce((s, x) => s + x, 0));

export function sicherPruefen(x: SicherEingabe, k: SicherKontext): { sicher: boolean; grund: string | null } {
  const nein = (grund: string | null = null) => ({ sicher: false, grund });
  if (x.status !== 'neu' || x.betrag <= 0 || x.laufid || x.rueck) return nein();
  if (x.quelle !== 'RECHNUNG_TEXT' && x.quelle !== 'RECHNUNG_IBAN') return nein();
  const nrn = [...new Set(x.positionen.map((p) => p.rgnr ?? ''))];
  if (!nrn.length || nrn.includes('')) return nein('Rechnung ist schon abgeschlossen');
  if (k.auffaellig) return nein('Vorschläge dieser Art werden oft geändert');
  if (nrn.some((n) => k.mehrfach.has(n))) return nein('mehrere Umsätze zur selben Rechnung');
  if (nrn.some((n) => !k.offen.has(n))) return nein('Rechnung ist noch nicht gestellt');
  if (summe(nrn.map((n) => k.offen.get(n)!)) !== runden(x.betrag)
    || nrn.some((n) => summe(x.positionen.filter((p) => p.rgnr === n).map((p) => p.betrag)) !== runden(k.offen.get(n)!))) {
    return nein('Betrag weicht vom offenen Betrag ab');
  }
  if (x.quelle === 'RECHNUNG_TEXT') {
    if (k.nummern.length > 1) return nein('mehrere Rechnungsnummern im Verwendungszweck');
    return { sicher: true, grund: `Rechnungsnummer ${nrn[0]} im Verwendungszweck, Betrag stimmt genau` };
  }
  if (nrn.length === 1) {
    // auch eine Verzehrrechnung mit gleichem Betrag macht den Treffer mehrdeutig
    if (k.posten.filter((p) => runden(p.offen) === runden(x.betrag)).length !== 1) return nein('mehrere offene Rechnungen mit diesem Betrag');
    return { sicher: true, grund: `IBAN des Zahlers bekannt, einzige offene Rechnung mit diesem Betrag (${nrn[0]})` };
  }
  // mehrere Rechnungen: nur wenn der Zahler genau alles bezahlt, was offen ist – sonst wären andere Kombinationen möglich
  if (k.posten.length !== nrn.length || k.posten.some((p) => !nrn.includes(p.nr))) return nein('mehrere Kombinationen offener Rechnungen möglich');
  return { sicher: true, grund: `IBAN des Zahlers bekannt, alle offenen Rechnungen bezahlt (${nrn.join(', ')})` };
}
