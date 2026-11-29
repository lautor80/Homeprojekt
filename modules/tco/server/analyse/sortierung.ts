/**
 * Sortierung der Mitglieder-Analyse nach jeder Spalte der Trefferliste (Klick auf den Spaltenkopf).
 * Sortiert wird immer das MITGLIED – seine Folgeverträge bleiben unter ihm stehen; bei einer Vertragsspalte
 * zählt der Vertrag des Mitglieds, der in der gewählten Richtung vorn steht. Ohne Wert (kein Geburtsdatum,
 * kein Vertrag …) steht ein Mitglied in beiden Richtungen am Ende.
 * Bewusst ohne Importe, damit die Regeln ohne Datenbank prüfbar sind.
 */

export const ALTERSGRUPPEN = ['bis 18 Jahre', '19 bis 26 Jahre', '27 bis 40 Jahre', '41 bis 60 Jahre', 'über 60 Jahre', 'ohne Geburtsdatum'];

/** Spalten ohne eigene Sortierung: Gruppenname und „Anzahl“ (je Mitglied immer 1) */
export const NICHT_SORTIERBAR = ['gruppe', 'anzahl'];
export const STANDARD_SORTIERUNG = 'nachname';

/** frühere Schlüssel aus dem Filterdialog (stehen noch in gesicherten Varianten) */
const ALT: Record<string, string> = {
  NACHNAME: 'nachname', MITGLNR: 'mitglnr', EINTRITT: 'eintritt', ALTER: 'lebensalter', JAHRE: 'mitgliedsjahre', ORT: 'ort', BETRAG: 'vertraege_betrag',
};

export interface SortMitglied {
  mitglnr: string; nachname: string; vorname: string; geschlecht: string; plz: string; ort: string; status: string;
  zahlungsart: string; zahlweise: string; eintritt: string | null; austritt: string | null; geburtsdatum: string | null;
  lebensalter: number; mitgliedsjahre: number; altersgruppe: string;
  vertraege_anzahl: number; vertraege_aktiv: number; vertraege_betrag: number;
}
export interface SortVertrag { beginn: string | null; art: string; ende: string | null; betrag: number; aktiv: boolean }

const zahl = (n: number, w = 16) => String(Math.max(0, Math.trunc(n))).padStart(w, '0');
const text = (t: string | null | undefined) => (t ? t : null);

/** Sortierfeld normieren: Spaltenname, früherer Schlüssel oder (unbekannt) der Standard */
export function sortFeld(s: string | null | undefined, spalten: string[]): string {
  const f = ALT[s ?? ''] ?? s ?? '';
  return spalten.includes(f) && !NICHT_SORTIERBAR.includes(f) ? f : STANDARD_SORTIERUNG;
}

export const istVertragsfeld = (feld: string) => feld.startsWith('vertrag_');

/** Sortierwert des Mitglieds zu einer Mitgliedsspalte; null = ohne Wert */
export function sortWertMitglied(feld: string, b: SortMitglied): string | null {
  switch (feld) {
    case 'vorname': return text(`${b.vorname}#${b.nachname}`.replace(/^#$/, ''));
    case 'mitglnr': return b.mitglnr ? zahl(Number(b.mitglnr) || 0) : null;
    case 'lebensalter': return b.geburtsdatum ? zahl(b.lebensalter) : null;
    case 'jahrgang': return b.geburtsdatum ? b.geburtsdatum.slice(0, 4) : null;
    case 'mitgliedsjahre': return zahl(b.mitgliedsjahre);
    case 'altersgruppe': { const i = ALTERSGRUPPEN.indexOf(b.altersgruppe); return b.geburtsdatum && i >= 0 ? zahl(i) : null; }
    case 'geschlecht': return text(b.geschlecht);
    case 'plz': return text(b.plz);
    case 'ort': return text(b.ort);
    case 'status': return text(b.status);
    case 'eintritt': return text(b.eintritt);
    case 'austritt': return text(b.austritt);
    case 'zahlungsart': return text(b.zahlungsart);
    case 'zahlweise': return text(b.zahlweise);
    case 'vertraege_anzahl': return zahl(b.vertraege_anzahl);
    case 'vertraege_aktiv': return zahl(b.vertraege_aktiv);
    case 'vertraege_betrag': return zahl(Math.round(b.vertraege_betrag * 100));
    default: return text(`${b.nachname}#${b.vorname}`.replace(/^#$/, ''));
  }
}

/** Sortierwert eines Vertrags zu einer Vertragsspalte; null = ohne Wert */
export function sortWertVertrag(feld: string, v: SortVertrag | null): string | null {
  if (!v) return null;
  switch (feld) {
    case 'vertrag_art': return text(v.art);
    case 'vertrag_beginn': return text(v.beginn);
    case 'vertrag_ende': return v.ende ?? '9999-12-31'; // „laufend“ nach allen befristeten
    case 'vertrag_betrag': return zahl(Math.round(v.betrag * 100));
    case 'vertrag_status': return v.aktiv ? 'aktiv' : 'beendet';
    default: return null;
  }
}

/** Vergleich zweier Sortierwerte; ohne Wert steht in beiden Richtungen hinten */
export function vergleich(a: string | null, b: string | null, desc: boolean): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  return (desc ? -1 : 1) * a.localeCompare(b, 'de');
}

/** der Wert, mit dem ein Mitglied bei einer Vertragsspalte einsortiert wird: der in Sortierrichtung vorderste seiner Verträge */
export function vordersterWert(werte: (string | null)[], desc: boolean): string | null {
  let w: string | null = null;
  for (const x of werte) if (x !== null && (w === null || vergleich(x, w, desc) < 0)) w = x;
  return w;
}
