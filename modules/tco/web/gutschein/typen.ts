import { TCO } from '../util';
import type { Fortschritt } from '../../server/gutschein/regeln';

/** Gemeinsame Typen der Apps „Gutscheine“ (Tennishalle) und „Meine Gutscheine“ (Mein Bereich) */
export const GS = `${TCO}/gutscheine`;
export type Art = 'WERT' | 'STUNDEN';
export type Status = 'BESTELLT' | 'AUSGESTELLT' | 'EINGELOEST' | 'STORNIERT';
export interface Gutschein {
  id: number; nummer: string; art: Art; art_text: string; wert: number; preis: number; fuer: string | null; von: string | null; widmung: string | null;
  gueltig_bis: string; abgelaufen: boolean; status: Status; status_text: string; adrnr: string | null; inhaber: string | null; konto: string;
  bezahlt_am: string | null; zahlart: string | null; ausgestellt_am: string; ausgestellt_von: string | null; eingeloest_am: string | null; verbraucht: number; rest: number;
  /** Bestellung mit Überweisung: Rechnung im Hintergrund */
  rgnr?: string | null;
  /** wer gekauft hat (Online-Kauf, Bestellung); leer bei von der Verwaltung ausgestellten */
  kaeufer?: string | null;
  versendet_am: string | null; fortschritt: Fortschritt;
}
export const ZAHLART_TEXT: Record<string, string> = { BAR: 'bar', UEBERWEISUNG: 'Überweisung', RECHNUNG: 'Rechnung', GESCHENK: 'vom Verein verschenkt', ONLINE: 'online bezahlt' };
/** „50,00 €“ bzw. „7,5 Std.“ */
export const menge = (art: Art, v: number) => (art === 'WERT'
  ? `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
  : `${v.toLocaleString('de-DE', { maximumFractionDigits: 2 })} Std.`);
