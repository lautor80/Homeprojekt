/**
 * Gutscheine und Zehnerkarten – Regeln ohne Datenbank (Test: server/test/tco_gutschein_regeln.test.ts).
 *
 *  - Gültigkeit: bis zum Ende des dritten Jahres nach der Ausstellung (Vorschlag, je Gutschein änderbar).
 *  - Verrechnung gegen die Buchungspositionen einer Hallenrechnung – manuelle Positionen (Pfand, Bälle …) bleiben außen vor:
 *      1. Stundenkarten (Zehnerkarte): je gespielter Stunde eine Stunde vom Guthaben, egal zu welchem Tarif; gutgeschrieben
 *         wird genau der Preis dieser Zeit. Abo-Positionen (eine Position für die ganze Serie) zählen dafür nicht.
 *      2. Wertgutscheine: höchstens der Betrag, der danach noch offen ist – auch auf Abo-Positionen.
 *    Zuerst der Gutschein, der zuerst verfällt. Eine Buchung nach „gültig bis“ wird nicht verrechnet.
 *  - Je Gutschein und Rechnung entsteht eine Zeile (eigene Rechnungsposition mit negativem Betrag).
 */

export type Art = 'WERT' | 'STUNDEN';
export const cent = (v: number) => Math.round(Number((v * 100).toPrecision(12))) / 100;

/** Vorschlag „gültig bis“: 31.12. des dritten Jahres nach der Ausstellung */
export const gueltigBisVorschlag = (ausgestellt: string) => `${Number(ausgestellt.slice(0, 4)) + 3}-12-31`;

/** Zeichen des Einlösecodes: ohne 0/O, 1/I/L – am Telefon und vom Ausdruck gut lesbar */
export const CODE_ZEICHEN = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** Code aus Zufallsbytes: 12 Zeichen in Dreiergruppen à vier (XXXX-XXXX-XXXX) */
export function codeBilden(bytes: Uint8Array): string {
  const z = [...bytes].slice(0, 12).map((b) => CODE_ZEICHEN[b % CODE_ZEICHEN.length]).join('');
  return `${z.slice(0, 4)}-${z.slice(4, 8)}-${z.slice(8, 12)}`;
}
/** Eingabe des Codes vereinheitlichen: Großbuchstaben, ohne Leerzeichen, Striche gesetzt; verwechselbare Zeichen korrigiert */
export function codeNormal(eingabe: string): string {
  const z = eingabe.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, 'Q').replace(/[IL]/g, 'J').replace(/0/g, 'Q').replace(/1/g, 'J');
  return z.length === 12 ? `${z.slice(0, 4)}-${z.slice(4, 8)}-${z.slice(8, 12)}` : z;
}

export const artText = (art: Art, wert: number) => (art === 'WERT' ? 'Gutschein' : wert === 10 ? 'Zehnerkarte' : 'Stundenkarte');
const std = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 2 });

/** Buchungsposition einer Rechnung: Minuten und Betrag; `abo` = eine Position für die ganze Serie */
export interface Position { rgpos: number; datum: string | null; minuten: number; betrag: number; abo: boolean }
export interface Guthaben { id: number; nummer: string; art: Art; wert: number; rest: number; gueltig_bis: string }
export interface Zeile {
  gutschein_id: number; nummer: string; art: Art;
  /** verbrauchte Euro (WERT) bzw. Stunden (STUNDEN) */
  menge: number;
  /** Gutschrift auf der Rechnung in Euro (positiv) */
  betrag: number;
  /** Text der Rechnungsposition */
  text: string;
}

/** Verrechnung der Guthaben einer Person gegen die Buchungspositionen einer Rechnung */
export function verrechnen(positionen: Position[], guthaben: Guthaben[]): Zeile[] {
  const pos = positionen.filter((p) => p.betrag > 0).sort((a, b) => (a.datum ?? '').localeCompare(b.datum ?? '') || a.rgpos - b.rgpos)
    .map((p) => ({ ...p, offen: cent(p.betrag), stunden: cent(p.minuten / 60) }));
  const reihe = [...guthaben].filter((g) => g.rest > 0).sort((a, b) => a.gueltig_bis.localeCompare(b.gueltig_bis) || a.id - b.id);
  const gilt = (g: Guthaben, p: { datum: string | null }) => !p.datum || p.datum <= g.gueltig_bis;
  const out: Zeile[] = [];
  for (const g of reihe.filter((x) => x.art === 'STUNDEN')) {
    let rest = cent(g.rest), menge = 0, betrag = 0;
    for (const p of pos) {
      if (rest <= 0) break;
      if (p.abo || !(p.minuten > 0) || p.stunden <= 0 || p.offen <= 0 || !gilt(g, p)) continue;
      const h = Math.min(rest, p.stunden);
      // Preis genau dieser Zeit; die letzte Teilmenge nimmt den Rest der Position, damit keine Cent-Differenz bleibt
      const gut = h >= p.stunden ? p.offen : Math.min(p.offen, cent((p.betrag * h * 60) / p.minuten));
      if (gut <= 0) continue;
      rest = cent(rest - h); menge = cent(menge + h); betrag = cent(betrag + gut);
      p.stunden = cent(p.stunden - h); p.offen = cent(p.offen - gut);
    }
    if (betrag > 0) out.push({ gutschein_id: g.id, nummer: g.nummer, art: g.art, menge, betrag, text: `${artText(g.art, g.wert)} ${g.nummer}: ${std(menge)} Std. eingelöst` });
  }
  for (const g of reihe.filter((x) => x.art === 'WERT')) {
    let rest = cent(g.rest), betrag = 0;
    for (const p of pos) {
      if (rest <= 0) break;
      if (p.offen <= 0 || !gilt(g, p)) continue;
      const gut = Math.min(rest, p.offen);
      rest = cent(rest - gut); betrag = cent(betrag + gut); p.offen = cent(p.offen - gut);
    }
    if (betrag > 0) out.push({ gutschein_id: g.id, nummer: g.nummer, art: g.art, menge: betrag, betrag, text: `Gutschein ${g.nummer} eingelöst` });
  }
  return out;
}
