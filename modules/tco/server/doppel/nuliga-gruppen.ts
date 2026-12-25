/**
 * Doppel-Check: Runden, Gruppen und Begegnungen aus nuLiga lesen (stb.liga.nu, öffentlich, ohne Anmeldung) – reine Textlogik ohne
 * Datenbank. Weg: Rundenübersicht (leaguePage) → Gruppen (groupPage) → Begegnungen mit Spielbericht (meetingReport). Adressen werden
 * immer selbst gebaut.
 *
 * Frühere Spielzeiten sperrt nuLiga: „Der Zugriff auf personenbezogene Inhalte früherer Spielzeiten ist nuLiga-Nutzern vorbehalten“.
 * Das wird erkannt und respektiert – kein Anmelden, kein Umgehen.
 */
import { NULIGA_BASIS, begegnungenLesen, htmlText, type NuBegegnung } from '../kalender/nuliga-spielplan.js';
import { istJugend } from '../halle/spieltag-anteile.js';
import { ligaAusgeschrieben } from '../sport/meldeliste.js';
import type { NuBericht, NuBerichtMatch } from '../sport/nuliga-spielbericht.js';
import { MATCHPUNKTE } from '../sport/spielbericht-logik.js';
import { nameKey } from './logik.js';

const seite = (name: string) => NULIGA_BASIS.replace(/clubMeetings$/, name);
/** Reiter der Rundenübersicht: 2 = Damen/Herren, 3 = Altersklassen (1 = Jugend wird nicht gelesen) */
export const REITER = ['2', '3'] as const;
export const rundeUrl = (runde: string, tab: string) => `${seite('leaguePage')}?championship=${encodeURIComponent(runde)}&tab=${tab}`;
export const gruppeUrl = (runde: string, gruppe: string) => `${seite('groupPage')}?championship=${encodeURIComponent(runde)}&group=${encodeURIComponent(gruppe)}`;

export interface Runde { name: string; reihe: 'sommer' | 'winter'; von: string; bis: string }
/** Runden bis zum Stichtag, neueste zuerst (Archiv in nuLiga: Sommer ab 2016, Winter ab 2017) */
export function rundenBis(heute: string): Runde[] {
  const out: Runde[] = [];
  for (let j = Number(heute.slice(0, 4)); j >= 2016; j--) {
    out.push({ name: `STB Winter ${j}/${j + 1}`, reihe: 'winter', von: `${j}-10-01`, bis: `${j + 1}-04-30` });
    out.push({ name: `Verband ${j}`, reihe: 'sommer', von: `${j}-04-01`, bis: `${j}-09-30` });
  }
  return out.filter((r) => r.von <= heute);
}

/**
 * Gruppen aus der Rundenübersicht (nur dieser Runde) mit der Konkurrenz ihrer Zeile: Die Übersicht nennt je Altersklasse eine Zeile
 * („Herren 40“ | SL 1 | VL 1 VL 2 | …). Gelesen wird der Reihe nach – die letzte Beschriftung vor dem Link zählt. Ohne erkannte
 * Beschriftung bleibt die Konkurrenz null (dann entscheidet die Überschrift der Gruppenseite).
 */
export function gruppenLesen(html: string, runde: string): { gruppe: string; konkurrenz: string | null }[] {
  const out = new Map<string, string | null>();
  let konkurrenz: string | null = null;
  for (const t of html.matchAll(/<a\b[^>]*href="([^"]*groupPage[^"]*)"|>([^<>]{4,40})(?=<)/gi)) {
    if (t[2] != null) {
      const text = htmlText(t[2]);
      // jede Altersklassen-Beschriftung setzt den Stand – auch Jugend (→ null), sonst erbt eine Jugendzeile die Klasse davor
      if (/^(herren|damen|mixed)(\s+(ak\s*)?\d{2}(-\d{2})?|\s+aktive)?$/i.test(text) || istJugend(ligaAusgeschrieben(text))) konkurrenz = konkurrenzKurz(text);
      continue;
    }
    const q = t[1].replace(/&amp;/g, '&');
    const p = new URLSearchParams(q.slice(q.indexOf('?') + 1));
    const g = p.get('group');
    if (g && /^\d{1,12}$/.test(g) && p.get('championship') === runde && !out.has(g)) out.set(g, konkurrenz);
  }
  return [...out].map(([gruppe, k]) => ({ gruppe, konkurrenz: k }));
}

/** Konkurrenz in Kurzform: „Herren 40 Verbandsliga VL 2“ → „herren 40“, „Mixed AK 40“ → „mixed 40“; Jugend und Unbekanntes: null */
export function konkurrenzKurz(text: string): string | null {
  const t = ligaAusgeschrieben(text);
  if (istJugend(t)) return null;
  const m = /(?:^|[^a-zäöüß])(herren|damen|mixed)(?:\s+(?:AK\s*)?(\d{2}(?:-\d{2})?)(?!\d))?/i.exec(t);
  return m ? `${m[1].toLowerCase()}${m[2] ? ` ${m[2]}` : ''}` : null;
}

export const istGesperrt = (html: string) => /personenbezogene\s+Inhalte\s+fr(?:ü|&uuml;|&#252;)herer\s+Spielzeiten/i.test(html);

export interface GruppeGelesen { titel: string; konkurrenz: string | null; begegnungen: NuBegegnung[]; gesperrt: boolean }
export function gruppeLesen(html: string, runde: string): GruppeGelesen {
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  const titel = h1 ? htmlText(h1[1]) : '';
  const begegnungen = begegnungenLesen(html).filter((b) => !b.entfaellt);
  return {
    titel, konkurrenz: konkurrenzKurz(titel.replace(runde, ' ')), begegnungen,
    gesperrt: istGesperrt(html) && !begegnungen.some((b) => b.meeting),
  };
}

export interface DoppelZeile { nr: number; heim: string[]; gast: string[]; heim_keys: string[]; gast_keys: string[]; sieger: 'a' | 'b' | null; saetze: string }
export interface DoppelAusBericht { doppelZahl: 2 | 3; einzel: [number, number] | null; doppel: DoppelZeile[] }

const sieger = (m: NuBerichtMatch): 'a' | 'b' | null => {
  const p = m.matches ?? m.saetzeSumme;
  return p && p[0] !== p[1] ? (p[0] > p[1] ? 'a' : 'b') : null;
};

/**
 * Doppel und Stand nach den Einzeln aus einem Spielbericht. Nicht gespielte Doppel (kampflos, fehlende Namen) fallen weg – sie sagen
 * nichts über eine Paarung. Der Stand zählt nur, wenn jedes Einzel einen Sieger hat (kampflos zählt als gewonnen).
 */
export function doppelAusBericht(b: NuBericht): DoppelAusBericht {
  const doppelZahl = b.einzel.length > 4 || b.doppel.length > 2 ? 3 : 2;
  const s = b.einzel.map(sieger);
  const punkte = (x: 'a' | 'b') => s.filter((y) => y === x).length * MATCHPUNKTE.einzel;
  const name = (p: { nachname: string; vorname: string }) => (p.vorname ? `${p.nachname}, ${p.vorname}` : p.nachname);
  return {
    doppelZahl,
    einzel: s.length === 2 * doppelZahl && s.every(Boolean) ? [punkte('a'), punkte('b')] : null,
    doppel: b.doppel.flatMap((m, i) => {
      if (m.kampflos || m.heim.length !== 2 || m.gast.length !== 2) return [];
      const heim = m.heim.map(name), gast = m.gast.map(name);
      return [{ nr: i + 1, heim, gast, heim_keys: heim.map(nameKey), gast_keys: gast.map(nameKey), sieger: sieger(m), saetze: m.saetze.map((x) => x.join(':')).join(' ') }];
    }),
  };
}
