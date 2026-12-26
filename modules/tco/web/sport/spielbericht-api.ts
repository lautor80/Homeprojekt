import { TCO } from '../util';
import { saisonZu, type SbDaten, type SbSpieler } from '../../server/sport/spielbericht-logik';
import { heute } from '@core/datum';

/** Spielberichte (Sport → Spielberichte): Pfade und Typen der Antworten */
export const SB = `${TCO}/sport/spielberichte`;
export const BERICHT_STATUS: Record<string, { text: string; state: 'None' | 'Information' | 'Positive' | 'Critical' }> = {
  kein: { text: 'kein Bericht', state: 'None' },
  entwurf: { text: 'Entwurf', state: 'Critical' },
  eingereicht: { text: 'eingereicht', state: 'Information' },
  geprueft: { text: 'geprüft', state: 'Positive' },
  uebertragen: { text: 'in nuLiga', state: 'Positive' },
};
/** Anzeige des Status; Berichte von Auswärtsspielen kommen aus nuLiga */
export const statusAnzeige = (status: keyof typeof BERICHT_STATUS, quelle?: string | null) =>
  (quelle === 'nuliga' ? { text: 'aus nuLiga', state: 'Positive' as const } : BERICHT_STATUS[status]);
export type BerichtStatus = 'entwurf' | 'eingereicht' | 'geprueft' | 'uebertragen';

export interface SpieltagZeile {
  id: number; saison: string; datum: string; uhrzeit: string | null; nr: string; halle: string; platz: string; liga: string; heim: string; gast: string;
  status: 'kein' | BerichtStatus; punkte: [number, number] | null; fertig: number; anzahl: number; freigaben: number;
  /** nicht erfüllte Prüfungen des Berichts */
  offen: string[]; rueckgabe: string | null; nuliga_hinweis: string | null; eingereicht: { am: string; von: string } | null;
  /** der angemeldete Benutzer darf den Bericht bearbeiten (alle Mannschaften oder eigene als Mannschaftsführer) */
  darf: boolean;
  listeHeim: number | null; listeGast: number | null;
  /** Bericht aus nuLiga übernommen (Auswärtsspiel); null = kein Bericht */
  quelle?: 'portal' | 'nuliga' | null;
  /** Auswärtsspiel – der Bericht kommt aus nuLiga und wird im Portal nicht gepflegt */
  auswaerts?: boolean;
  /** in der App „Rechnungen verwalten“ abgerechnet (Zeitpunkt); null = offen */
  abgerechnet?: string | null;
}
export interface Spieltage { saisons: string[]; zeilen: SpieltagZeile[]; mannschaftsfuehrer: boolean }
export interface Mannschaften {
  verein: string | null;
  gruppen: { id: number; name: string }[];
  mannschaften: { konkurrenz: string; nr: number; team: string; spieltage: number; saisons: string[]; gruppe_id: number | null; mannschaftsfuehrer: string[];
    /** Zuordnung vom nuLiga-Abgleich gelernt (sonst von Hand) */ auto: boolean; /** Mannschaftsführer laut nuLiga */ nuliga_mf: string | null }[];
}
export interface VorschauSpieltag {
  zeile: number; tag: string; datum: string; uhrzeit: string | null; nr: string; halle: string; platz: string; liga: string; heim: string; gast: string;
  fehler: string | null; saison: string; status: 'neu' | 'vorhanden' | 'fehler';
}
export interface ListeKopf { id: number; saison: string; verein: string; konkurrenz: string; spieler: number; stand: string }
export interface MeldeSpieler { rang: number; mannschaft: number | null; nachname: string; vorname: string; id_nr: string | null; lk: number | null; nation: string; adrnr?: string | null; zeile?: number }
export interface ListeDetail extends Omit<ListeKopf, 'spieler'> { spieler: MeldeSpieler[] }
export interface ListeVorschau { spieler: MeldeSpieler[]; fehler: { zeile: number; text: string }[]; ignoriert: number; konkurrenz: string | null }

export interface Freigabe { name: string; am: string; von: string }
export interface Seite {
  team: string; verein: string; nr: number;
  liste: { id: number; konkurrenz: string; verein: string } | null;
  spieler: (SbSpieler & { lk: number | null })[];
}
export interface BerichtAntwort {
  spieltag: { id: number; saison: string; datum: string; uhrzeit: string | null; nr: string; halle: string; platz: string; liga: string; heim: string; gast: string };
  heim: Seite; gast: Seite;
  /** Auswärtsspiel: Bericht aus nuLiga, schreibgeschützt */
  auswaerts?: boolean;
  quelle?: 'portal' | 'nuliga';
  nuligaMeeting?: string | null;
  daten: SbDaten; gespeichert: boolean; status: BerichtStatus; stand: string | null;
  freigaben: { heim: Freigabe | null; gast: Freigabe | null; osr: Freigabe | null };
  /** Pflicht-Freigaben (eigene Mannschaft); die des Gegners ist freiwillig */
  freigabePflicht?: ('heim' | 'gast')[];
  /** Gegner (bekommt den Bericht als PDF per E-Mail); null bei Vereinsduell */
  gegner?: 'heim' | 'gast' | null;
  gegnerMail?: { email: string | null; vorschlag: string | null; gesendet: { am: string; an: string; von: string } | null; fehler: string | null } | null;
  eingereicht: { am: string; von: string } | null;
  geprueft: { am: string; von: string } | null;
  nuliga: { am: string | null; von: string | null; hinweis: string | null } | null;
  rueckgabe: { text: string; am: string; von: string } | null;
  /** in der App „Rechnungen verwalten“ abgerechnet (jede Übernahme in Rechnungen) – mit Rechnungsnummern */
  abgerechnet?: { am: string; von: string | null; rechnungen: string[] } | null;
  /** Foto-Erkennung mit KI auf dem Server eingerichtet (ANTHROPIC_API_KEY) */
  ki?: boolean;
  /** darf bearbeiten (Recht „erfassen“ oder Mannschaftsführer dieser Mannschaft) */
  darf: boolean;
  /** darf prüfen, zurückgeben, nach nuLiga übertragen (Sportwart) */
  pruefen: boolean;
}

export const lkText = (v: number | null | undefined) => (v == null ? '' : `LK ${v.toFixed(1).replace('.', ',')}`);
export const zeitpunkt = (iso: string | null | undefined) => (iso
  ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '');
/** Saison zu heute (gleiche Regel wie im Server) */
export const saisonHeute = () => saisonZu(heute());
