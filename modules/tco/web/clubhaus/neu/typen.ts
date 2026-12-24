import { TCO } from '../../util';

export const CHN = `${TCO}/clubhaus`;
export const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export type Reiter = 'monat' | 'geldeingang' | 'einkauf' | 'verzehr' | 'auswertung';

export interface Monat {
  jahr: number; monat: number; wirt: string; konto: string; zahlungstagAb: string | null;
  rechnungen: number; montage: number; reinigungJe: number; provisionProz: number;
  vk: number; reinigung: number; provision: number; forderung: number;
  eingang: { gesamt: number; karte: number; bar: number; sonst: number };
  offenMonat: number; vortrag: number; offen: number; abgelegt: number | null;
  sumup: null | {
    da: boolean; hinweis: string | null; anzahl: number; kassiert: number; ausgezahlt: number; gebucht: number; gebuehren: number;
    nurSumup: { anzahl: number; summe: number }; nurPortal: { anzahl: number; summe: number };
  };
  kasse: null | { letzter: null | { id: number; datum: string; differenz: number; abgabe: number; bestaetigt: boolean }; offen: number };
  aufgaben: { klaeren: number | null; pruefen: number; abgaben: number | null };
}

export interface Karte {
  id: string; tag: string | null; zeitpunkt: string | null; betrag: number; beleg: string | null; wofuer: string | null; karte: string | null; code: string | null;
  abgleich: string; abgleich_text: string; hinweis: string | null; klaeren: boolean; gebuehr: number | null; ausgezahlt: string | null; internenr: string | null;
}
export interface Auszahlung { tag: string; anzahl: number; brutto: number; gebuehr: number; internenr: string | null }
export interface Abgabe { id: number; datum: string; abgabe: number; differenz: number; bestaetigt_von: string | null; bestaetigt_am: string | null }
export interface Buchung { datum: string; text: string; betrag: number; gkonto: string; internenr: string; bar: boolean; sumup: boolean }
export interface GeldeingangDaten {
  jahr: number; monat: number; konto: string; zahlungstagAb: string | null; hinweis: string | null;
  karten: Karte[] | null; auszahlungen: Auszahlung[] | null; bar: Abgabe[] | null; buchungen: Buchung[];
}

export interface Rechnung {
  rgnr: string; datum: string; brutto: number; positionen: number; belege: string[]; pruefen: boolean;
  vk: number; hinweis: string; bezahlt: { datum: string; internenr: string } | null;
}
export interface NichtAngelegt { doknr: string; titel: string; datum: string | null; betrag: number; lieferant: string; grund: string; neu: boolean }

/** Stand einer Kartenzahlung auf ihrem Weg zum FI-Beleg */
export function kartenStand(k: Pick<Karte, 'klaeren' | 'abgleich_text' | 'ausgezahlt' | 'internenr'>): 'klaeren' | 'gebucht' | 'ausgezahlt' | 'unterwegs' {
  return k.klaeren ? 'klaeren' : k.internenr ? 'gebucht' : k.ausgezahlt ? 'ausgezahlt' : 'unterwegs';
}

export type EinkaufFilter = 'pruefen' | 'ohne' | 'unbezahlt' | 'alle';
export function einkaufFiltern(l: Rechnung[], f: EinkaufFilter): Rechnung[] {
  return f === 'pruefen' ? l.filter((r) => r.pruefen) : f === 'ohne' ? l.filter((r) => !r.belege.length) : f === 'unbezahlt' ? l.filter((r) => !r.bezahlt) : l;
}
/** nächste zu prüfende Rechnung nach der gerade gesicherten (älteste zuerst), null = keine mehr */
export function naechstePruefung(l: Rechnung[], aktuell: string | null): string | null {
  const offen = l.filter((r) => r.pruefen && r.rgnr !== aktuell).sort((a, b) => a.datum.localeCompare(b.datum) || a.rgnr.localeCompare(b.rgnr));
  return offen[0]?.rgnr ?? null;
}
