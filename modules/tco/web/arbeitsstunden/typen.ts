import type { Einstellung, EinzugStatus, EinzugSummen, EinzugZeile, Pflicht, Stand, Summen } from '../../server/arbeitsstunden/regeln';
import { TCO } from '../util';

/** Gemeinsame Typen und Helfer der Apps „Arbeitsstunden“ (Verwaltung) und „Meine Arbeitsstunden“ (Mein Bereich) */
export const AS = `${TCO}/arbeitsstunden`;
export type { Einstellung, Pflicht, Summen };
export type Status = 'GEMELDET' | 'BESTAETIGT' | 'ABGELEHNT';
export interface JahrEinstellung extends Einstellung { jahr: number; gepflegt: boolean; konto: string | null }
export interface Zeile extends Stand { adrnr: string; name: string; mitglnr: string; eintritt: string | null; austritt: string | null; pflicht_text: string; grund: string | null }
export interface Stunde {
  id: number; adrnr: string; name: string; datum: string; stunden: number; taetigkeit: string; event_id: number | null; event: string | null;
  quelle: 'MITGLIED' | 'VERWALTUNG'; status: Status; status_text: string; grund: string | null; erfasst_von: string | null; entschieden_von: string | null;
}
export interface Einsatz { id: number; titel: string; datum: string }
export interface Projektzeit { datum: string; stunden: number; projekt: string; taetigkeit: string }
export interface MitgliedStand { jahr: number; einstellung: JahrEinstellung; zeile: Zeile | null; stunden: Stunde[]; projektzeiten: Projektzeit[] }

export const STATUS_STATE: Record<Status, 'Critical' | 'Positive' | 'Negative'> = { GEMELDET: 'Critical', BESTAETIGT: 'Positive', ABGELEHNT: 'Negative' };
export const PFLICHT_STATE: Record<Pflicht, 'None' | 'Information'> = { PFLICHT: 'None', BEFREIT: 'Information', ALTER: 'Information', KEINE: 'None', KEIN_MITGLIED: 'None' };
export const std = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 2 });
export const heute = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Was wurde gemacht: Tätigkeit, davor der Arbeitseinsatz aus dem Kalender */
export const wasText = (s: Pick<Stunde, 'taetigkeit' | 'event'>) => [s.event, s.taetigkeit].filter(Boolean).join(' – ');

/** Fehlbeträge einziehen: Stand der Forderungen eines Jahres */
export interface Einzug {
  jahr: number; laeuft: boolean; konto: string | null; konto_text: string | null; betrag_je_stunde: number; abrechnen: boolean;
  zeilen: (EinzugZeile & { status_text: string })[]; summen: EinzugSummen;
}
export const EINZUG_STATE: Record<EinzugStatus, 'None' | 'Information' | 'Critical' | 'Positive'> = { NEU: 'None', MELDUNG_OFFEN: 'Critical', GESTELLT: 'Information', IM_LAUF: 'Information', BEZAHLT: 'Positive' };
