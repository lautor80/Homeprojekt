import { TCO } from '../util';
import { heute as isoHeute } from '@core/datum';

export const VZ = `${TCO}/verzehr`;

export type Rubrik = 'G' | 'S' | 'X';
export type Zahlart = 'BAR' | 'KARTE' | 'PAYPAL' | 'UEBERWEISUNG' | 'LASTSCHRIFT' | 'GUTSCHEIN';
export interface Produkt {
  prod_key: string; rubrik: Rubrik; text: string; preis: number; preis_gast: number | null; valid_from: string; valid_to: string;
  /** Anzeige an der Theke (unabhängig von der Preisversion) */
  gruppe_id?: number | null; reihenfolge?: number; ausverkauft?: boolean; theke?: boolean; mein_verzehr?: boolean; bild?: string | null; auswahlen?: number[];
}
export interface Gruppe { id: number; name: string; symbol: string; reihenfolge: number; rubrik: Rubrik | null }
export interface AuswahlOption { id: number; text: string; aufpreis: number }
export interface Auswahl { id: number; name: string; pflicht: boolean; mehrfach: boolean; reihenfolge: number; optionen: AuswahlOption[] }
export interface Preisliste {
  rubriken: Record<Rubrik, string>; zahlarten: Record<Zahlart, string>; produkte: Produkt[]; paperless: boolean; haeufig?: string[];
  gruppen?: Gruppe[]; auswahlen?: Auswahl[];
}
export interface Posten {
  id: number; datum: string; zeit: string; adrnr: string | null; rgnr: string | null; prod_key: string; text: string; anzahl: number; preis: number; betrag: number;
  selbst: boolean; erfasst_von: string | null; erfasst_am: string; storniert_am: string | null; storniert_von: string | null; storno_grund: string | null;
}
export interface Beleg {
  rgnr: string; art: 'GAST' | 'SAMMEL'; adrnr: string | null; gast_name: string | null; gast_gruppe: string | null; email?: string | null; mobil?: string | null;
  datum: string; monat: string | null; status: 'OFFEN' | 'GESTELLT' | 'BEZAHLT' | 'STORNIERT'; betrag: number; zahlart: Zahlart | null; faellig: string | null;
  bezahlt_am: string | null; doc_id: number | null; versand_am: string | null; versand_art: string | null; laufid: string | null; gutschein_betrag?: number; person?: string; posten?: number; mitglied_email?: string;
}
export type Mengen = Record<string, number>;

/** Kassensturz: Stückelung (Anzahl je Schein/Münze in Euro, Kleingeld als Betrag) und Soll je Zahlart seit dem letzten Abschluss */
export const STUECKE = [100, 50, 20, 10, 5, 2, 1] as const;
export type Stueckelung = Partial<Record<string, number>> & { kleingeld?: number };
export interface ZahlartenSoll { bar: number; karte_leser: number; karte_vermerkt: number; paypal: number; gutschein: number }
export interface Kassenbericht {
  id: number; art: 'ABSCHLUSS' | 'ZWISCHEN'; datum: string; anfang: number; einnahmen: number; gezaehlt: number; abgabe: number; differenz: number; bemerkung: string | null;
  belege: string[]; erfasst_von: string | null; erfasst_am: string; stueckelung: Stueckelung | null; zahlarten: ZahlartenSoll | null; bestaetigt_von: string | null; bestaetigt_am: string | null;
}
export interface KasseStand { stand: { anfang: number; einnahmen: number; belege: { rgnr: string; gast: string; bar: number }[]; zahlarten: ZahlartenSoll; letzter: string | null }; berichte: Kassenbericht[] }

export const STATUS_TEXT: Record<string, string> = { OFFEN: 'offen', GESTELLT: 'abgerechnet', ABGERECHNET: 'abgerechnet', BEZAHLT: 'bezahlt', STORNIERT: 'storniert' };
export const STATUS_STATE: Record<string, 'None' | 'Information' | 'Positive' | 'Critical' | 'Negative'> = { OFFEN: 'Critical', GESTELLT: 'Information', ABGERECHNET: 'Information', BEZAHLT: 'Positive', STORNIERT: 'None' };
export const ZAHLART_TEXT: Record<Zahlart, string> = { BAR: 'Bar', KARTE: 'Karte', PAYPAL: 'PayPal', UEBERWEISUNG: 'Überweisung', LASTSCHRIFT: 'Lastschrift', GUTSCHEIN: 'Gutschein' };

export { isoHeute };
export const aktMonat = () => isoHeute().slice(0, 7).replace('-', '');
export function monatVerschieben(m: string, n: number) {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(4, 6)) - 1 + n, 1));
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const monatsname = (m: string) => `${MONATE[Number(m.slice(4, 6)) - 1]} ${m.slice(0, 4)}`;
/**
 * Warenkorb: Schlüssel = Produktschlüssel, bei gewählten Optionen „Produkt|Option,Option“ (z. B. „201|3,7“) –
 * so stehen zwei Bratwürste mit verschiedener Beilage als zwei Zeilen im Warenkorb.
 */
export const korbSchluessel = (prod: string, optionen: number[] = []) => (optionen.length ? `${prod}|${[...optionen].sort((a, b) => a - b).join(',')}` : prod);
export const korbZerlegen = (k: string) => {
  const [prod_key, o] = k.split('|');
  return { prod_key, optionen: o ? o.split(',').map(Number) : [] };
};
export const BILD = (pfad: string) => `${VZ}/${pfad}`;
/** gewählte Optionen als Text und Aufpreis */
export function optionenText(liste: Preisliste, optionen: number[]) {
  const alle = (liste.auswahlen ?? []).flatMap((a) => a.optionen);
  const gew = optionen.map((id) => alle.find((o) => o.id === id)).filter((o): o is AuswahlOption => !!o);
  return { text: gew.map((o) => o.text).join(', '), aufpreis: gew.reduce((s, o) => s + o.aufpreis, 0) };
}
/** Einzelpreis einer Warenkorbzeile (Gästepreis, wenn hinterlegt, plus Aufpreise) */
export function korbPreis(liste: Preisliste, k: string, gast: boolean) {
  const { prod_key, optionen } = korbZerlegen(k);
  const p = liste.produkte.find((x) => x.prod_key === prod_key);
  if (!p) return 0;
  return Math.round(((gast && p.preis_gast != null ? p.preis_gast : p.preis) + optionenText(liste, optionen).aufpreis) * 100) / 100;
}
export const summe = (liste: Preisliste, mengen: Mengen, gast: boolean) =>
  Math.round(Object.entries(mengen).reduce((s, [k, n]) => s + (n > 0 ? n * korbPreis(liste, k, gast) : 0), 0) * 100) / 100;
export const wuensche = (mengen: Mengen) => Object.entries(mengen).filter(([, n]) => n > 0).map(([k, anzahl]) => {
  const { prod_key, optionen } = korbZerlegen(k);
  return optionen.length ? { prod_key, anzahl, optionen } : { prod_key, anzahl };
});

/** Auf dem Handy PDFs im neuen Tab öffnen */
export async function pdfOeffnen(url: string, onError: (t: string) => void) {
  const w = window.open('', '_blank');
  try {
    const r = await fetch(url, { credentials: 'same-origin' });
    if (!r.ok) throw new Error(JSON.parse((await r.text()) || '{}').message ?? `Fehler ${r.status}`);
    const blobUrl = URL.createObjectURL(await r.blob());
    if (w) w.location.href = blobUrl; else window.location.href = blobUrl;
  } catch (e) { w?.close(); onError((e as Error).message); }
}
