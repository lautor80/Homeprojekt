/**
 * Einarbeitungsplan für Neumitglieder (Issue #811) – reine Regeln ohne Datenbank: Altersklasse, Ansprechpartner je
 * Schritt, Erinnerungen und Hinweise für den Vorstand.
 */
import { addTage } from '../format.js';
import { alterAm } from '../gruppen/alter.js';

export const P_EA = {
  /** Übersicht der Neumitglieder sehen */
  display: 'tco.einarbeitung:display',
  /** Pläne anlegen, löschen, für andere abhaken, Vorlage und Regeln einstellen */
  edit: 'tco.einarbeitung:edit',
  /** eigenen Plan (und den der eigenen Kinder) sehen und abhaken */
  mein: 'tco.meinedaten:edit',
} as const;

export const REGELN = {
  CHECKLISTE: 'Verantwortliche Person des Schritts bzw. der Checkliste',
  SPORT: 'Sport nach Altersklasse (Jugend bzw. Sport) und Mannschaftsführer der eigenen Gruppen',
  VERANSTALTUNG: 'Wer die nächsten Veranstaltungen organisiert',
  RESSORT: 'Ein Amt aus den Zuständigkeiten des Vorstands',
} as const;
export type Regel = keyof typeof REGELN;

export const AUTO = {
  PORTALZUGANG: 'hakt sich ab, sobald das Mitglied sich mit eigenem Kennwort angemeldet hat',
  SPIELERPROFIL: 'hakt sich ab, sobald es ein Profil bei „Spielpartner finden“ gibt',
  PLATZBUCHUNG: 'hakt sich mit der ersten Platzbuchung ab',
  VERANSTALTUNG: 'hakt sich ab, sobald das Mitglied an einer Veranstaltung teilgenommen hat (Zusage, Termin vorbei)',
} as const;
export type Auto = keyof typeof AUTO;

/** Wer Schritte automatisch abhakt (steht in der Historie) */
export const AUTOMATISCH = 'automatisch';

/** Gruppenrollen, die bei „Sport“ zusätzlich Ansprechpartner sind */
export const MANNSCHAFT_ROLLE = /^(stellv\.\s*)?(mannschaftsführer|trainer|betreuer)/i;

/** Jugendlich ist, wer am Stichtag höchstens `bis` Jahre alt ist; ohne Geburtsdatum: erwachsen */
export function istJugend(geburtsdatum: string | null | undefined, stichtag: string, bis = 17): boolean {
  return !!geburtsdatum && alterAm(geburtsdatum, stichtag) <= bis;
}

export interface Person { adrnr: string | null; name: string }
export interface Ansprechpartner extends Person { /** warum diese Person: „Jugendwart“, „Mannschaftsführer Herren 40“, „organisiert Sommerfest am 12.07.“ */ rolle: string }
export interface RessortPerson { id: number; name: string; handelt_adrnr: string | null; handelt: string | null; vertretung_aktiv: boolean }

export interface AnsprechKontext {
  jugend: boolean;
  ressorts: RessortPerson[];
  /** eingestellte Ressorts für Sport; leer = das erste aktive Ressort mit „Jugend“ bzw. „Sport“ im Namen */
  ressortJugendId: number | null; ressortSportId: number | null;
  /** Mannschaftsführer/Trainer der Gruppen, in denen das Mitglied ist */
  mannschaft: (Person & { rolle: string; gruppe: string })[];
  /** Organisatoren der nächsten Veranstaltungen */
  veranstaltungen: (Person & { titel: string; datum: string })[];
  /** Person am Schritt bzw. an der Checkliste (Freitext oder Benutzer) */
  checkliste: Person | null;
}

/** Ressort für Sport nach Altersklasse: eingestellt oder nach dem Namen gesucht */
export function sportRessort(k: Pick<AnsprechKontext, 'jugend' | 'ressorts' | 'ressortJugendId' | 'ressortSportId'>): RessortPerson | null {
  const id = k.jugend ? k.ressortJugendId : k.ressortSportId;
  if (id) return k.ressorts.find((r) => r.id === id) ?? null;
  const such = k.jugend ? /jugend/i : /sport/i;
  return k.ressorts.find((r) => such.test(r.name) && (k.jugend || !/jugend/i.test(r.name))) ?? null;
}

const ausRessort = (r: RessortPerson | null): Ansprechpartner[] =>
  r?.handelt ? [{ adrnr: r.handelt_adrnr, name: r.handelt, rolle: `${r.name}${r.vertretung_aktiv ? ' (Vertretung)' : ''}` }] : [];

const datumKurz = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;

/**
 * Ansprechpartner eines Schritts nach seiner Regel. Ohne Treffer: die Person der Checkliste (falls vorhanden) – so steht
 * an jedem Schritt jemand, solange die Vorlage eine verantwortliche Person hat. Doppelte Personen erscheinen einmal.
 */
export function ansprechpartner(regel: Regel, ressortId: number | null, k: AnsprechKontext): Ansprechpartner[] {
  let l: Ansprechpartner[] = [];
  if (regel === 'SPORT') {
    l = [...ausRessort(sportRessort(k)), ...k.mannschaft.map((m) => ({ adrnr: m.adrnr, name: m.name, rolle: `${m.rolle} ${m.gruppe}` }))];
  } else if (regel === 'VERANSTALTUNG') {
    l = k.veranstaltungen.map((v) => ({ adrnr: v.adrnr, name: v.name, rolle: `organisiert „${v.titel}“ am ${datumKurz(v.datum)}` }));
  } else if (regel === 'RESSORT') {
    l = ausRessort(ressortId ? k.ressorts.find((r) => r.id === ressortId) ?? null : null);
  }
  if (!l.length && k.checkliste) l = [{ ...k.checkliste, rolle: 'verantwortlich' }];
  const gesehen = new Set<string>();
  return l.filter((p) => {
    const key = p.adrnr ?? p.name.toLowerCase();
    if (gesehen.has(key)) return false;
    gesehen.add(key);
    return true;
  });
}

/** Erinnerungstage aus der Eingabe „14, 42“: aufsteigend, ohne Doppelte, 1–365 */
export function erinnerungTage(text: string): number[] {
  const l = text.split(/[^0-9]+/).filter(Boolean).map(Number);
  if (l.some((n) => n < 1 || n > 365)) throw new Error('Erinnerungen bitte als Tage zwischen 1 und 365 angeben, z. B. „14, 42“.');
  return [...new Set(l)].sort((a, b) => a - b).slice(0, 5);
}

/** Erinnerungsstufe (ab 1), die heute fällig ist: die höchste erreichte, noch nicht gesendete; ältere verpasste entfallen */
export function erinnerungFaellig(start: string, stichtag: string, tage: number[], gesendet: number[]): number | null {
  let stufe: number | null = null;
  tage.forEach((t, i) => { if (addTage(start, t) <= stichtag) stufe = i + 1; });
  if (stufe === null || gesendet.some((g) => g >= stufe!)) return null;
  return stufe;
}

/** Nach so vielen Tagen zeigt die Übersicht des Vorstands Hinweise */
export const HINWEIS_TAGE = 28;

/** Hinweise für den Vorstand: nach einigen Wochen nichts erledigt bzw. nie gebucht */
export function hinweise(o: { start: string; stichtag: string; erledigt: number; gesamt: number; gebucht: boolean | null }): string[] {
  if (o.erledigt >= o.gesamt || addTage(o.start, HINWEIS_TAGE) > o.stichtag) return [];
  const h: string[] = [];
  if (o.erledigt === 0) h.push('noch nichts erledigt');
  if (o.gebucht === false) h.push('noch nie gebucht');
  return h;
}
