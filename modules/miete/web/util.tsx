import { heute } from '@core/datum';
import { betragText, eur, zahlEingabe, zahlOder0 } from '@core/zahlen';

// Felder und Tabelle gelten auch für die Zähler des Vereins (@core/components/Felder)
export * from '@core/components/Felder';

export const M = '/api/m/miete';

/** Beträge und Zahlen – aus dem Kern (@core/zahlen) */
export { betragText as betrag, eur, zahlOder0 as zahl, zahlEingabe as zahlText };
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const monatText = (iso: string) => `${MONATE[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;
export { heute };

export type Schluessel = 'flaeche' | 'personen' | 'einheiten' | 'anteil' | 'verbrauch' | 'direkt';
export const SCHLUESSEL: { key: Schluessel; text: string }[] = [
  { key: 'flaeche', text: 'Wohnfläche' },
  { key: 'personen', text: 'Personen (Personentage)' },
  { key: 'einheiten', text: 'Wohneinheiten (gleiche Teile)' },
  { key: 'anteil', text: 'Fester Anteil je Wohnung' },
  { key: 'verbrauch', text: 'Verbrauch (Haupt- und Unterzähler)' },
  { key: 'direkt', text: 'Direkt einer Wohnung zugeordnet' },
];
export type GemeinsamSchluessel = 'flaeche' | 'personen' | 'einheiten';
export const GEMEINSAM: { key: GemeinsamSchluessel; text: string }[] = [
  { key: 'flaeche', text: 'nach Wohnfläche (m²)' },
  { key: 'personen', text: 'nach Personen' },
  { key: 'einheiten', text: 'zu gleichen Teilen je Wohnung' },
];

export interface Einheit { id: number; kuerzel: string; bezeichnung: string; flaeche: number; personen: number; eigennutzung: boolean; sort: number }
export interface Kondition { id: number; gueltig_ab: string; kaltmiete: number; nk_abschlag: number }
export interface Vertrag {
  id: number; nummer: string; einheit_id: number; einheit: string; name: string; email: string | null; telefon: string | null; anschrift: string | null;
  beginn: string; ende: string | null; personen: number; notiz: string | null; konditionen: Kondition[];
  /** erster Monat mit automatisch gebuchter Miete; null = aus */
  auto_ab?: string | null;
  /** gehaltene Kaution (nur für den Vermieter) */
  kautionSaldo?: number;
}
export interface Kostenart { id: number; bezeichnung: string; umlagefaehig: boolean; schluessel: Schluessel; zaehler_id: number | null; grundanteil: number; rest_einheit_id: number | null; gemeinsam_schluessel: GemeinsamSchluessel; anteile: Record<number, number>; p35a: boolean; sort: number; aktiv: boolean }
export interface Ablesung { id: number; datum: string; stand: number; notiz: string | null;
  /** Ablesung oder Schätzung; Foto vom Zählwerk und wer erfasst hat (20.12.2026, wie TCO Zählerstände) */
  art?: 'ABLESUNG' | 'SCHAETZUNG'; hatFoto?: boolean; erfasstVon?: string | null }
export interface Zaehler { id: number; bezeichnung: string; nummer: string | null; art: string; masseinheit: string; einheit_id: number | null; haupt_id: number | null; aktiv: boolean; ablesungen: Ablesung[];
  /** Gas: kWh = Stand × Brennwert × Zustandszahl */
  brennwert?: number | null; zustandszahl?: number | null;
  /** Ableseintervall in Tagen und daraus die nächste Ablesung (Server) */
  intervall_tage?: number | null; faelligAm?: string | null; ueberfaellig?: boolean }

/** aktuelle Kondition eines Mietverhältnisses */
export const aktuell = (v: Vertrag, stichtag = heute()) =>
  [...v.konditionen].filter((k) => k.gueltig_ab <= stichtag).sort((a, b) => b.gueltig_ab.localeCompare(a.gueltig_ab))[0] ?? v.konditionen[0];
