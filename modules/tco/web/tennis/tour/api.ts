import { api } from '@core/api';
import type { PlanId } from '../logik/spieler';
import { TCO } from '../../util';
import type { DuellErgebnis, DuellOpt } from './duell';
import type { Aussehen, Kategorie, TourSpieler, WertId } from './regeln';

/**
 * Club-Tour – Antworten der Server-API (`${TCO}/tour`, Recht tco.tour:edit) und die Aufrufe dazu.
 * Der Server rechnet Spiele, Rangliste, Kraft und Form; die Oberfläche zeigt nur an und meldet Eingaben.
 */
export type TurnierStatus = 'anmeldung' | 'laeuft' | 'fertig' | 'geplant';
export interface TurnierKurz {
  /** null = noch nicht angelegt (kommende Woche, nur aus dem Kalender berechnet) */ id: string | null;
  /** Montag der Woche, JJJJ-MM-TT */ woche: string; name: string; kategorie: Kategorie; status: TurnierStatus;
  feld: number; gemeldet: number; ichGemeldet: boolean; meinPlan: PlanId | null; /** ISO-Zeit */ meldeschluss: string;
  meinErgebnis: { runde: string; punkte: number } | null; sieger: string | null;
}
export interface SpielSeite { name: string; cpu: boolean; ich: boolean; gesetzt: number | null }
export type SpielStatus = 'offen' | 'laeuft' | 'fertig';
export interface SpielKurz {
  id: string; /** 0 = erste Runde */ runde: number; pos: number; /** ISO-Zeit */ termin: string; status: SpielStatus;
  a: SpielSeite | null; b: SpielSeite | null; saetze: [number, number][] | null; sieger: 0 | 1 | null;
}
export interface TurnierVoll extends TurnierKurz { runden: number; spiele: SpielKurz[] }
export interface SpielVoll {
  id: string; turnier: TurnierKurz; runde: number; termin: string; status: SpielStatus; namen: [string, string];
  aussehen: [Aussehen | null, Aussehen | null]; /** erst ab Spielbeginn */ duell: DuellOpt | null; ergebnis: DuellErgebnis | null;
}
export interface TourStand {
  /** false: dem Benutzer ist kein Mitglied zugeordnet – er kann nicht mitspielen */ mitglied: boolean;
  spieler: TourSpieler | null; /** 0..100 */ kraft: number; /** −10..+10 */ form: number; punkteFrei: number;
  woche: { gesammelt: number; hoechstens: number }; rang: number | null; ranglistenPunkte: number; titel: number;
  bilanz: [number, number]; /** Turnier der laufenden Woche */ turnier: TurnierKurz | null; naechstes: TurnierKurz | null;
  /** nächstes oder gerade laufendes eigenes Spiel */ meinSpiel: SpielKurz | null;
}
export interface RangZeile { platz: number; vorher: number | null; name: string; /** Anzeigename des Mitglieds oder „CPU“ */ mitglied: string; punkte: number; turniere: number; ich: boolean }
export interface TrainingAntwort { punkt: boolean; gesammelt: number }

const T = `${TCO}/tour`;
export const tourApi = {
  stand: () => api.get<TourStand>(T),
  spielerSichern: (spieler: TourSpieler) => api.put<unknown>(`${T}/spieler`, { spieler }),
  steigern: (wert: WertId) => api.post<unknown>(`${T}/steigern`, { wert }),
  skill: (id: string) => api.post<unknown>(`${T}/skill`, { id }),
  training: (uebung: string, sterne: number) => api.post<TrainingAntwort>(`${T}/training`, { uebung, sterne }),
  turniere: () => api.get<TurnierKurz[]>(`${T}/turniere`),
  turnier: (id: string) => api.get<TurnierVoll>(`${T}/turnier/${encodeURIComponent(id)}`),
  melden: (id: string, plan: PlanId) => api.post<unknown>(`${T}/turnier/${encodeURIComponent(id)}/meldung`, { plan }),
  abmelden: (id: string) => api.del<unknown>(`${T}/turnier/${encodeURIComponent(id)}/meldung`),
  spiel: (id: string) => api.get<SpielVoll>(`${T}/spiel/${encodeURIComponent(id)}`),
  rangliste: () => api.get<RangZeile[]>(`${T}/rangliste`),
};

/** Fehlertext des Servers (oder des Netzes) für die Anzeige */
export const fehlerText = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'Unbekannter Fehler');

const TAG = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
const KURZ = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'Europe/Berlin' });
/** „Montag, 28.12., 20:00 Uhr“ in Vereinszeit */
export const termin = (iso: string): string => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${TAG.format(d)} Uhr`; };
/** „Mo., 28.12.“ */
export const tagKurz = (iso: string): string => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : KURZ.format(d); };
/** „21.12.“ aus JJJJ-MM-TT */
export const wocheKurz = (mo: string): string => `${mo.slice(8, 10)}.${mo.slice(5, 7)}.`;
/** Punkte mit Tausenderpunkt */
export const zahl = (n: number): string => n.toLocaleString('de-DE');
export const STATUS_TEXT: Record<TurnierStatus, string> = { anmeldung: 'Anmeldung offen', laeuft: 'läuft', fertig: 'beendet', geplant: 'geplant' };
