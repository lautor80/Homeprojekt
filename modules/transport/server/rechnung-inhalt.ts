import type { Adresse, AuftragKomplett } from './data.js';
import { condense } from './format.js';

/**
 * Inhalt einer Rechnungsposition je Auftragsart – gemeinsam für Rechnungs-PDF und E-Rechnung (XRechnung/ZUGFeRD).
 *
 * Holzträgerauftrag:
 *  - die Holzträger stehen einzeln (Anzahl, Einzelpreis, Positionspreis), ein Frachtpreis als eigene Zeile „Fracht“;
 *  - ist ein abweichender Rechnungsempfänger eingetragen (z. B. Globus-Zentrale), ist der Kunde der belieferte Markt:
 *    Er steht mit Anschrift und GLN auf der Rechnung („Lieferung an …“).
 * Frachtauftrag: unverändert (Ladeort / Lieferort aus den Stops).
 */

export interface RechnungsZeile {
  text: string;
  produkt: string;
  menge: number;
  preis: number;
  netto: number;
}

export interface Lieferort {
  adrnr: number;
  name: string;
  /** Straße, PLZ Ort in einer Zeile */
  anschrift: string;
  strasse: string;
  plz: string;
  ort: string;
  land: string;
  gln: string;
}

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/** Belieferter Markt eines Holzträgerauftrags: der Kunde, wenn ein abweichender Rechnungsempfänger eingetragen ist */
export function lieferort(a: Pick<AuftragKomplett, 'typ' | 'kundeAdr' | 'reAdr'>): Lieferort | null {
  const k: Adresse | null = a.kundeAdr;
  if (a.typ !== 'H' || !k || !a.reAdr || a.reAdr.adrnr === k.adrnr) return null;
  const strasse = condense(`${k.strasse ?? ''} ${k.hausnummer ?? ''}`);
  const land = condense(k.land);
  const plz = condense(k.plz);
  const ort = condense(k.ort);
  const plzOrt = condense(`${land}${land ? '-' : ''}${plz} ${ort}`);
  return {
    adrnr: k.adrnr,
    name: condense(`${k.kundenname ?? ''} ${k.kundenname2 ?? ''}`),
    anschrift: [strasse, plzOrt].filter(Boolean).join(', '),
    strasse, plz, ort, land,
    gln: condense(k.gln).replace(/\s/g, ''),
  };
}

/** „Anschrift · GLN …“ für die zweite Zeile unter „Lieferung an …“ */
export const lieferortZeile = (l: Lieferort) => [l.anschrift, l.gln ? `GLN ${l.gln}` : ''].filter(Boolean).join(' · ');

/**
 * Einzelzeilen eines Holzträgerauftrags. Nur wenn sie zusammen genau den Nettobetrag des Auftrags ergeben
 * (sonst – z. B. Betrag nachträglich geändert oder aus SAP übernommen – bleibt es bei einer Sammelzeile: null).
 */
export function holztraegerZeilen(a: Pick<AuftragKomplett, 'typ' | 'traeger' | 'frachtpreis_ek'>, netto: number): RechnungsZeile[] | null {
  if (a.typ !== 'H') return null;
  const z: RechnungsZeile[] = a.traeger
    .filter((t) => t.menge >= 1)
    .map((t) => ({ text: condense(t.prod_txt || t.produkt), produkt: condense(t.produkt), menge: t.menge, preis: t.preis, netto: r2(t.menge * t.preis) }));
  if (a.frachtpreis_ek > 0) z.push({ text: 'Fracht', produkt: '', menge: 1, preis: a.frachtpreis_ek, netto: r2(a.frachtpreis_ek) });
  const summe = r2(z.reduce((s, x) => s + x.netto, 0));
  return z.length && Math.abs(summe - netto) < 0.005 ? z : null;
}
