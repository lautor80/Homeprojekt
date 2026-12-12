import type { NavEntry } from './platform';
import type { Version } from './versionen';

/**
 * Hilfe und Neuigkeiten (08.12.2026) – die Regeln ohne Oberfläche (geprüft in server/test/hilfe_regeln.test.ts):
 *  - Erklärvideos gehören zu Apps (Portalpfade). Jeder sieht die Videos ohne App und die zu Apps seines Menüs; der Knopf
 *    „Hilfe“ einer Seite zeigt die Videos ihrer App (auch auf Unterseiten wie /tco/spielberichte/12).
 *  - „Was ist neu“: neue Apps kommen automatisch aus der Versionsliste (versionen.json, beim Bau erzeugt), dazu eigene
 *    Neuigkeiten eines Admins. Beides nur zu Apps, die der Benutzer im Menü hat. Als neu zählt, was in den letzten
 *    NEU_TAGE Tagen erschien und noch nicht gelesen ist.
 * Wer was sieht, folgt damit genau dem Menü (Rechte und Funktionsschalter, shell/nav.ts).
 */

/** Hilfe-Eintrag: Erklärvideo (datei) und/oder Anleitung als PDF (pdf) zu Apps */
export interface HilfeVideo {
  id: number;
  /** hilfe = Erklärvideo/Anleitung; dokument = Vereinsdokument (eigener Bereich in „Hilfe und Videos“, nicht am Knopf „Hilfe“) */
  art?: HilfeArt;
  titel: string; beschreibung: string; pfade: string[]; reihenfolge: number;
  dateiname: string; groesse: number; datei: boolean; geaendert_am: string;
  pdf?: boolean; anleitung_name?: string; anleitung_groesse?: number;
  /** nur in der Pflege sichtbar (09.12.2026) */
  ausgeblendet?: boolean;
}
export type HilfeArt = 'hilfe' | 'dokument';
/** Vereinsdokument (Satzung, Ordnungen, Protokolle) statt Hilfe zu einer App */
export const istDokument = (v: HilfeVideo): boolean => v.art === 'dokument';

export interface NeuigkeitGespeichert {
  id: number; schluessel: string | null; titel: string; text: string; pfad: string; datum: string; ausgeblendet: boolean;
  /** angehängtes PDF (nur eigene Neuigkeiten) */
  pdf?: boolean; pdf_name?: string; pdf_groesse?: number;
}
/** persönliche Meldung (Abo, Alarm) – nur für diesen Benutzer; schluessel 'pers:<id>:<zeitpunkt>' */
export interface Persoenlich { id: number; schluessel: string; titel: string; text: string; pfad: string; datum: string }
export interface HilfeDaten { videos: HilfeVideo[]; neuigkeiten: NeuigkeitGespeichert[]; gelesen: string[]; persoenlich?: Persoenlich[] }

export interface Neuigkeit {
  /** 'app:<pfad>' (automatisch), 'eigen:<id>' oder 'pers:<id>:<zeitpunkt>' (persönliche Meldung) */
  schluessel: string;
  art: 'app' | 'eigen' | 'persoenlich';
  /** Id der eigenen Neuigkeit (Pflege) */
  id?: number;
  titel: string;
  text: string;
  /** eigener Text des Admins zu einer automatischen Neuigkeit (leer = Standardtext) */
  eigenerText?: string;
  pfad: string;
  datum: string;
  modul?: string;
  ausgeblendet: boolean;
  /** eigene Neuigkeit mit angehängtem PDF (neuigkeitPdfUrl) */
  pdf?: boolean;
}

/** PDF einer eigenen Neuigkeit (öffnet im PdfDialog) */
export const neuigkeitPdfUrl = (id: number) => `/api/hilfe/neuigkeiten/${id}/pdf`;

export interface AppEintrag { pfad: string; text: string; gruppe: string; icon?: string; stichworte?: string }

/** so lange gilt eine Neuigkeit als neu (Hinweis an der Glocke) */
export const NEU_TAGE = 30;

export const pfadPasst = (app: string, seite: string): boolean => !!app && (seite === app || seite.startsWith(`${app}/`));

/** Apps des Menüs mit Pfad (ohne Start), mit der Gruppe darüber – für Auswahl und Anzeige */
export function appsAusNav(nav: NavEntry[], gruppe = ''): AppEintrag[] {
  return nav.flatMap((e) => [
    ...(e.path && e.path !== '/' && !e.extern ? [{ pfad: e.path, text: e.text, gruppe, ...(e.icon ? { icon: e.icon } : {}), ...(e.stichworte ? { stichworte: e.stichworte } : {}) }] : []),
    ...appsAusNav(e.children ?? [], e.children ? (gruppe ? `${gruppe} › ${e.text}` : e.text) : gruppe),
  ]);
}

/** App, zu der eine Seite gehört (längster passender Pfad) */
export function appZuSeite(apps: string[], seite: string): string | null {
  return apps.filter((a) => pfadPasst(a, seite)).sort((a, b) => b.length - a.length)[0] ?? null;
}

/** Darf der Benutzer das Video sehen? Ohne App für alle, sonst mit einer seiner Apps */
export const videoSichtbar = (v: HilfeVideo, apps: string[]): boolean => !v.pfade.length || v.pfade.some((p) => apps.includes(p));

/** Eintrag mit Inhalt: Video oder Anleitung (PDF) hochgeladen */
export const hatInhalt = (v: HilfeVideo): boolean => v.datei || !!v.pdf;

/** Hilfe zur App der Seite (Video oder PDF) – für den Knopf „Hilfe“ */
export function videosZurSeite(videos: HilfeVideo[], apps: string[], seite: string): HilfeVideo[] {
  const app = appZuSeite(apps, seite);
  return app ? videos.filter((v) => hatInhalt(v) && !istDokument(v) && v.pfade.includes(app)) : [];
}

/**
 * Hinweis beim ersten Öffnen einer App mit Hilfe („Neu hier? Erklärvideo ansehen“): einmal je Benutzer und App.
 * Gemerkt wird wie bei den Neuigkeiten (core.neuigkeiten_gelesen) unter 'hilfe:<pfad der App>'.
 */
export const hinweisSchluessel = (app: string) => `hilfe:${app}`;
export function ersterBesuchHinweis(videos: HilfeVideo[], apps: string[], seite: string, gelesen: string[]): { app: string; videos: HilfeVideo[] } | null {
  const app = appZuSeite(apps, seite);
  if (!app || gelesen.includes(hinweisSchluessel(app))) return null;
  const zur = videosZurSeite(videos, apps, seite);
  return zur.length ? { app, videos: zur } : null;
}

/**
 * Neuigkeiten aus Versionsliste und gespeicherten Einträgen, neueste zuerst.
 * apps = Pfade, die der Benutzer sieht (null = alle, für die Pflege); mitAusgeblendeten nur für die Pflege.
 */
export function neuigkeitenBilden(versionen: Version[], gespeichert: NeuigkeitGespeichert[], apps: string[] | null, mitAusgeblendeten = false,
                                  persoenlich: Persoenlich[] = []): Neuigkeit[] {
  const zuApp = new Map(gespeichert.filter((g) => g.schluessel).map((g) => [g.schluessel!, g]));
  const sieht = (pfad: string) => !pfad || !apps || apps.includes(pfad);
  const out: Neuigkeit[] = [];
  const schon = new Set<string>();
  for (const v of versionen) {
    for (const a of v.neueApps) {
      const schluessel = `app:${a.path}`;
      if (schon.has(schluessel)) continue;
      schon.add(schluessel);
      const g = zuApp.get(schluessel);
      // Datum: Tag, an dem die App ins Portal kam (Eintrag ihres Pull Requests), sonst Beginn der Version
      const datum = v.eintraege.find((e) => e.nr && e.nr === a.nr)?.datum ?? v.von;
      out.push({
        schluessel, art: 'app', titel: `Neue App: ${a.text}`, text: g?.text || `Neu in ${a.modul}. Zu finden im Menü unter „${a.text}“.`,
        eigenerText: g?.text ?? '', pfad: a.path, datum, modul: a.modul, ausgeblendet: !!g?.ausgeblendet,
      });
    }
  }
  for (const g of gespeichert) {
    if (g.schluessel) continue;
    out.push({ schluessel: `eigen:${g.id}`, art: 'eigen', id: g.id, titel: g.titel, text: g.text, pfad: g.pfad, datum: g.datum, ausgeblendet: g.ausgeblendet, pdf: !!g.pdf });
  }
  // persönliche Meldungen hat der Server schon auf diesen Benutzer beschränkt (Pfad mit ?… zählt nicht als App)
  const pers: Neuigkeit[] = persoenlich.map((p) => ({ schluessel: p.schluessel, art: 'persoenlich', titel: p.titel, text: p.text, pfad: p.pfad, datum: p.datum, ausgeblendet: false }));
  return [...out.filter((n) => sieht(n.pfad) && (mitAusgeblendeten || !n.ausgeblendet)), ...pers]
    .sort((a, b) => b.datum.localeCompare(a.datum) || a.titel.localeCompare(b.titel));
}

/** Datum (JJJJ-MM-TT) vor n Tagen */
export function vorTagen(heute: string, n: number): string {
  const d = new Date(`${heute}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/** neu = erschienen in den letzten NEU_TAGE Tagen (nicht in der Zukunft) und noch nicht gelesen */
export function ungelesen(liste: Neuigkeit[], gelesen: string[], heute: string, tage = NEU_TAGE): Neuigkeit[] {
  const ab = vorTagen(heute, tage);
  const g = new Set(gelesen);
  return liste.filter((n) => n.datum >= ab && n.datum <= heute && !g.has(n.schluessel));
}

export const groesseMb = (b: number) => `${(b / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;

/** Text für den Vergleich von Dateinamen und App-Namen: klein, Umlaute ausgeschrieben, nur Buchstaben und Ziffern */
const vergleich = (s: string) => ` ${s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/\.[a-z0-9]{2,4}$/, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;

/**
 * Massenupload (09.12.2026): Apps, deren Name im Dateinamen steht („TCO_Erklaervideo_Platz_buchen.mp4“ → Platz buchen) – als
 * Vorschlag für neue Einträge. Steht ein kürzerer App-Name in einem längeren (Zeiten in Meine Zeiten), zählt nur der längere.
 */
export function appsVorschlagen(dateiname: string, apps: AppEintrag[]): string[] {
  const n = vergleich(dateiname);
  const treffer = apps.map((a) => ({ a, t: vergleich(a.text) })).filter((x) => x.t.trim().length >= 4 && n.includes(x.t));
  const laengste = treffer.filter((x) => !treffer.some((y) => y.t.length > x.t.length && y.t.includes(x.t)));
  return [...new Set(laengste.map((x) => x.a.pfad))];
}
