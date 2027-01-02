import { api } from '@core/api';
import type { PlanId, StilId } from '../logik/spieler';
import { TCO } from '../../util';
import type { DuellErgebnis, DuellOpt } from './duell';
import type { PlanTipp } from './plan';
import type { Tasse } from './kollektion';
import type { Achse, Aussehen, CoachId, Erfolge, Kategorie, TourSpieler, TrainerId, WertId, ZugId } from './regeln';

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
export interface SpielSeite { /** Kennung für das Profil: s<Nummer> oder c<Name des Computergegners>; null: Tour-Spieler gelöscht */ wer: string | null; name: string; cpu: boolean; ich: boolean; gesetzt: number | null }
export type SpielStatus = 'offen' | 'laeuft' | 'fertig';
export interface SpielKurz {
  id: string; /** 0 = erste Runde */ runde: number; pos: number; /** ISO-Zeit */ termin: string; status: SpielStatus;
  a: SpielSeite | null; b: SpielSeite | null; saetze: [number, number][] | null; sieger: 0 | 1 | null;
  /** true: Forderungsspiel außer der Reihe (kein Turnier) */ forderung?: boolean;
}
/** Teilnehmer eines ausgelosten Turniers mit Stärke in Sternen (0,5 bis 5) */
export interface Teilnehmer extends SpielSeite { sterne: number | null; /** letzte Turnierspiele, ältestes zuerst: gewonnen? */ kurve: boolean[] }
export interface TurnierVoll extends TurnierKurz { runden: number; spiele: SpielKurz[]; teilnehmer: Teilnehmer[] }
/** Ergebnis im Gegnerprofil – Sätze aus Sicht des gezeigten Spielers */
export interface ProfilSpiel { id: string; termin: string; turnier: string; /** null: Forderungsspiel */ kategorie: Kategorie | null; runde: string; gegner: string; saetze: [number, number][] | null; gewonnen: boolean }
/** Öffentliches Profil eines Teilnehmers (Gegnerprofil) */
export interface SpielerProfil {
  wer: string; name: string; /** Anzeigename des Mitglieds, null bei Computergegnern */ mitglied: string | null; cpu: boolean; ich: boolean; aussehen: Aussehen;
  hand: 'rechts' | 'links'; rueckhand: 'ein' | 'beid' | null; stil: StilId; zuege: ZugId[]; /** Namen der Spezial-Skills */ spezial: string[];
  sterne: number; achsen: Achse[]; staerken: string[]; schwaechen: string[];
  rang: number | null; punkte: number; turniere: number; titel: number; bilanz: [number, number]; /** neueste zuerst */ spiele: ProfilSpiel[];
  /** eigener Tour-Spieler daneben; null ohne eigenen Spieler und beim eigenen Profil */ vergleich: ProfilVergleich | null;
}
/** Achsen und Sterne des eigenen Spielers, Spiele gegeneinander (aus eigener Sicht, mit Forderungsspielen), Tipp zum Matchplan */
export interface ProfilVergleich { name: string; sterne: number; achsen: Achse[]; bilanz: [number, number]; spiele: ProfilSpiel[]; tipp: PlanTipp & { coach: string | null } }
export interface SpielVoll {
  id: string; turnier: TurnierKurz; runde: number; termin: string; status: SpielStatus; namen: [string, string];
  aussehen: [Aussehen | null, Aussehen | null]; /** erst ab Spielbeginn */ duell: DuellOpt | null; ergebnis: DuellErgebnis | null;
  /** zählt bei jedem Neurechnen hoch (Matchplan-Wechsel) */ stand: number;
  /** false: mit einer älteren Fassung des Motors gerechnet oder länger als zwei Tage her – nur das gespeicherte Ergebnis zeigen */ nachspielbar: boolean;
  /** nur für das eigene laufende Spiel: Wechsel des Matchplans */ wechsel: SpielWechsel | null;
}
export interface SpielWechsel { /** so viele Wechsel sind noch übrig */ uebrig: number; /** false: keiner übrig oder das Spiel ist an der Live-Stelle schon vorbei */ moeglich: boolean; /** Plan, der gerade gilt */ plan: PlanId }
/** Gutschrift aus echtem Tennis: gespielte Platzbuchung, Trainerstunde, Sieg im Spielbericht, verbesserte LK */
export interface EchtZeile { art: 'buchung' | 'trainer' | 'sieg' | 'lk' | 'halle'; /** JJJJ-MM-TT */ tag: string; text: string; /** Trainingspunkte */ punkte: number; form: number }
export interface EchtStand { /** Trainingspunkte dieser Woche aus Buchungen und Trainerstunden */ woche: number; hoechstens: number; /** letzte 14 Tage */ liste: EchtZeile[] }
export interface TourStand {
  /** false: dem Benutzer ist kein Mitglied zugeordnet – er kann nicht mitspielen */ mitglied: boolean;
  spieler: TourSpieler | null; /** 0..100 */ kraft: number; /** −10..+10 */ form: number; punkteFrei: number;
  woche: { gesammelt: number; hoechstens: number }; rang: number | null; ranglistenPunkte: number; titel: number;
  bilanz: [number, number]; /** Turnier der laufenden Woche */ turnier: TurnierKurz | null; naechstes: TurnierKurz | null;
  /** nächstes oder gerade laufendes eigenes Spiel */ meinSpiel: SpielKurz | null;
  /** vor dem Beginn von `meinSpiel`: gewählter Matchplan und Tipp (null, solange der Gegner nicht feststeht) */ vorbereitung: { plan: PlanId; tipp: PlanTipp | null } | null;
  /** der eigene Coach */ trainer: TrainerId | null; /** ISO-Datum: frühestens dann darf der Coach wieder gewechselt werden */ trainerWechselAb: string | null;
  /** Kennungen der Coaches, die mit den eigenen Erfolgen wählbar sind */ coaches: CoachId[];
  erfolge: Erfolge; /** Kennungen der freigeschalteten Outfits */ outfits: string[]; echt: EchtStand;
  /** Kennungen der freigeschalteten Kopfbedeckungen */ kopf: string[]; /** Sammelstücke: je Turniersieg eine Tasse, neueste zuerst */ tassen: TasseZeile[];
  /** Forderungsspiele: eingegangene offene Forderungen (Zähler am Reiter „Turniere“) und gewertete Spiele dieser Woche */
  forderungen?: { offen: number; gewertet: number; hoechstens: number };
}
export type ForderungStatus = 'offen' | 'angenommen' | 'gespielt' | 'abgelehnt' | 'zurueckgezogen' | 'verfallen' | 'abgesagt';
/** Forderung außer der Reihe aus eigener Sicht – genannt wird nur der Spielername des Gegners */
export interface ForderungZeile {
  id: string; /** von: ich habe gefordert; an: ich bin gefordert */ rolle: 'von' | 'an'; gegner: string; status: ForderungStatus;
  /** ISO-Zeiten */ angelegt: string; verfaellt: string; meinPlan: PlanId | null;
  /** das angesetzte Spiel; Sätze (eigene zuerst) und Sieg erst, wenn das Ergebnis sichtbar ist */
  spiel: { id: string; termin: string; status: SpielStatus; saetze: [number, number][] | null; gewonnen: boolean | null } | null;
  /** gutgeschriebene Trainingspunkte */ punkte: number | null;
}
export interface ForderungGegner { /** Nummer des Tour-Spielers */ id: string; name: string; /** Grund, warum man ihn gerade nicht fordern kann */ sperre: string | null }
export interface ForderungenStand {
  woche: { gewertet: number; hoechstens: number }; /** eigene Kraft in Prozent */ kraft: number; kraftMin: number; offenMax: number;
  gegner: ForderungGegner[]; liste: ForderungZeile[];
}
/** belegte Hallenzeit, die sich gerade bestätigen lässt */
export interface HallenZeit { id: string; /** Spieltag */ tag: string; platz: string; von: string; bis: string; art: string }
export interface HalleScanStand { spieler: string | null; zeiten: HallenZeit[]; woche: number; hoechstens: number; /** für den Spieltag schon bestätigt */ bestaetigt: boolean }
/** Aushang für die Halle (Recht tco.tour:pflege) */
export interface HalleAushang { portal_fehlt: boolean; seit: string | null; von: string | null; link: string | null; /** SVG als Data-URL */ qr: string | null }
/** Zeile der Pflege: Forderung mit beiden Spielernamen */
export interface PflegeForderung { id: string; von: string; an: string; status: ForderungStatus; angelegt: string; termin: string | null; absagbar: boolean }
/** Tasse zu einem Turniersieg */
export interface TasseZeile extends Tasse { turnier: string; kategorie: Kategorie; /** Montag der Turnierwoche, JJJJ-MM-TT */ woche: string; /** ISO-Zeit */ am: string }
export interface TrainerAntwort { ok: boolean; trainer: TrainerId; trainerWechselAb: string | null }
/** Zeile der Pflege (Recht tco.tour:pflege): Tour-Spieler mit seinem Mitglied */
export interface PflegeSpieler { mitglied_id: string; mitglied: string | null; name: string; angelegt_am: string }
export interface RangZeile { /** Kennung für das Profil */ wer: string; platz: number; vorher: number | null; name: string; /** Anzeigename des Mitglieds oder „CPU“ */ mitglied: string; punkte: number; turniere: number; /** gewonnene Tassen (Turniersiege insgesamt) */ tassen: number; /** letzte Turnierspiele, ältestes zuerst: gewonnen? */ kurve: boolean[]; ich: boolean; /** Nummer des Tour-Spielers zum Fordern; null bei Computergegnern und bei sich selbst */ spieler?: string | null }
export interface TrainingAntwort { punkt: boolean; gesammelt: number }

const T = `${TCO}/tour`;
/** Aushang als PDF mit dem gültigen QR-Code (Recht tco.tour:pflege) */
export const AUSHANG_PDF = `${T}/pflege/halle/pdf`;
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
  spielStand: (id: string) => api.get<{ stand: number }>(`${T}/spiel/${encodeURIComponent(id)}/stand`),
  /** Matchplan für das eigene Spiel vor dem Beginn */
  plan: (id: string, plan: PlanId) => api.post<unknown>(`${T}/spiel/${encodeURIComponent(id)}/plan`, { plan }),
  /** Matchplan im eigenen laufenden Spiel wechseln; die Antwort ist das neu gerechnete Spiel */
  wechsel: (id: string, plan: PlanId) => api.post<SpielVoll>(`${T}/spiel/${encodeURIComponent(id)}/wechsel`, { plan }),
  trainer: (trainer: TrainerId) => api.post<TrainerAntwort>(`${T}/trainer`, { trainer }),
  pflegeSpieler: () => api.get<PflegeSpieler[]>(`${T}/pflege/spieler`),
  pflegeName: (mitglied_id: string, name: string) => api.put<{ ok: boolean; name: string }>(`${T}/pflege/name`, { mitglied_id, name }),
  profil: (wer: string) => api.get<SpielerProfil>(`${T}/profil/${encodeURIComponent(wer)}`),
  rangliste: () => api.get<RangZeile[]>(`${T}/rangliste`),
  forderungen: () => api.get<ForderungenStand>(`${T}/forderungen`),
  fordern: (gegner: string, plan: PlanId) => api.post<{ ok: boolean; id: string }>(`${T}/forderung`, { gegner, plan }),
  /** Forderung annehmen: Das Spiel beginnt zur nächsten vollen Viertelstunde (Antwort: Termin als ISO-Zeit) */
  forderungAnnehmen: (id: string, plan: PlanId) => api.post<{ ok: boolean; spiel: string; termin: string }>(`${T}/forderung/${encodeURIComponent(id)}/annehmen`, { plan }),
  forderungAblehnen: (id: string) => api.post<unknown>(`${T}/forderung/${encodeURIComponent(id)}/ablehnen`, {}),
  forderungZurueck: (id: string) => api.del<unknown>(`${T}/forderung/${encodeURIComponent(id)}`),
  halle: (c: string) => api.get<HalleScanStand>(`${T}/halle?c=${encodeURIComponent(c)}`),
  halleBestaetigen: (c: string, zeit: string) => api.post<{ ok: boolean; woche: number; hoechstens: number }>(`${T}/halle`, { c, zeit }),
  halleFoto: (data: string) => api.post<{ c: string }>(`${T}/halle/foto`, { data }),
  pflegeHalle: () => api.get<HalleAushang>(`${T}/pflege/halle`),
  pflegeHalleCode: () => api.post<HalleAushang>(`${T}/pflege/halle/code`, {}),
  pflegeForderungen: () => api.get<PflegeForderung[]>(`${T}/pflege/forderungen`),
  pflegeAbsagen: (id: string) => api.post<unknown>(`${T}/pflege/forderung/${encodeURIComponent(id)}/absagen`, {}),
};

/** Fehlertext des Servers (oder des Netzes) für die Anzeige */
export const fehlerText = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'Unbekannter Fehler');

const TAG = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
const KURZ = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'Europe/Berlin' });
/** „Montag, 28.12., 20:00 Uhr“ in Vereinszeit */
export const termin = (iso: string): string => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${TAG.format(d)} Uhr`; };
/** „Mo., 28.12.“ */
export const tagKurz = (iso: string): string => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : KURZ.format(d); };
const DATUM = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' });
/** „28.12.2026“ aus einem ISO-Datum oder einer ISO-Zeit */
export const datum = (iso: string): string => { const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso); return Number.isNaN(d.getTime()) ? '' : DATUM.format(d); };
/** „21.12.“ aus JJJJ-MM-TT */
export const wocheKurz = (mo: string): string => `${mo.slice(8, 10)}.${mo.slice(5, 7)}.`;
/** Punkte mit Tausenderpunkt */
export const zahl = (n: number): string => n.toLocaleString('de-DE');
export const STATUS_TEXT: Record<TurnierStatus, string> = { anmeldung: 'Anmeldung offen', laeuft: 'läuft', fertig: 'beendet', geplant: 'geplant' };
