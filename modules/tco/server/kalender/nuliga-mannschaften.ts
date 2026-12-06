/**
 * nuLiga-Mannschaften ↔ Mitgliedergruppen – reine Logik ohne Datenbank (Tests ohne Datenbank):
 *  - Mannschaftsführer von der Vereinsseite „Mannschaften“ (clubTeams) lesen,
 *  - zu einer Konkurrenz („Herren 40“, „Junioren U15“, „Mixed Aktive“) die passende Mitgliedergruppe finden: zuerst über den
 *    Namen (Kürzel ausgeschrieben, Junioren = männlich, Juniorinnen = weiblich), sonst über die Spieler der Meldeliste
 *    (die Gruppe, in der die meisten von ihnen stehen; bei Gleichstand die kleinere, also speziellere Gruppe),
 *  - den Namen des Mannschaftsführers („Celik Elina Rojin“ – ohne Komma) einem Mitglied zuordnen,
 *  - Heim- oder Auswärtsspiel aus Sicht des eigenen Vereins.
 */
import { ligaAusgeschrieben } from '../sport/meldeliste.js';
import { vereinUndNummer } from '../sport/spielbericht-logik.js';
import { htmlText, teamLink, type NuBegegnung, type NuTeamLink } from './nuliga-spielplan.js';

export interface NuFuehrer {
  /** „Herren 40“ – Mannschaftsname ohne laufende Nummer und Spielstärke */
  konkurrenz: string;
  nr: number;
  /** „Laub Torsten“ (nuLiga: Nachname Vorname, ohne Komma) */
  name: string;
  team: NuTeamLink | null;
}

/** Vereinsseite „Mannschaften“: Tabelle mit den Spalten Mannschaft | Mannschaftsführer | Gruppe … */
export function mannschaftsfuehrerLesen(html: string): NuFuehrer[] {
  const out: NuFuehrer[] = [];
  for (const tab of html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)) {
    const zeilen = [...tab[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => c[1]));
    const kopf = zeilen.findIndex((z) => z.some((c) => /^mannschaft$/i.test(htmlText(c))) && z.some((c) => /^mannschaftsf/i.test(htmlText(c))));
    if (kopf < 0) continue;
    const k = zeilen[kopf].map((c) => htmlText(c).toLowerCase());
    const im = k.findIndex((x) => x === 'mannschaft'), iF = k.findIndex((x) => x.startsWith('mannschaftsf'));
    for (const z of zeilen.slice(kopf + 1)) {
      if (z.length <= Math.max(im, iF)) continue;   // Zwischenzeilen („STB Winterrunde …“)
      const team = htmlText(z[im]).replace(/\s*\(\d\s*er\)\s*$/i, '').trim();
      const t = /^(.+?)\s+(\d{1,2})$/.exec(team);
      // Telefonnummer und Zusätze in Klammern weglassen
      const name = htmlText(z[iF]).replace(/\(.*?\)/g, ' ').replace(/[\d+/-]{6,}/g, ' ').replace(/\s+/g, ' ').trim();
      if (!t || !name || !/[a-zäöüß]/i.test(name)) continue;
      out.push({ konkurrenz: t[1].trim(), nr: Number(t[2]), name, team: teamLink(z[im]) });
    }
  }
  return out;
}

const UMLAUT: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };
const flach = (s: string) => s.toLowerCase().replace(/[äöüß]/g, (c) => UMLAUT[c]).normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Merkmale eines Konkurrenz- oder Gruppennamens: „Junioren U15“ und „U15 Männlich“ → {u15, maennlich} */
export function merkmale(name: string): string[] {
  const s = flach(ligaAusgeschrieben(name))
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/\bu\s+(\d{1,2})\b/g, 'u$1')
    .replace(/\bjunioren\b|\bknaben\b|\bjungen\b/g, 'maennlich')
    .replace(/\bjuniorinnen\b|\bmaedchen\b/g, 'weiblich');
  return [...new Set(s.split(/[^a-z0-9]+/).filter(Boolean))].sort();
}

export interface GruppeKandidat { id: number; name: string; /** Anzahl Mitglieder (Gleichstand: kleinere Gruppe ist spezieller) */ groesse: number }
export interface GruppeTreffer { id: number; grund: 'name' | 'spieler' }

/**
 * Gruppe zu einer Konkurrenz. `abdeckung`: je Gruppe, wie viele der in der Meldeliste gefundenen Mitglieder darin stehen;
 * `gefunden`: wie viele Spieler der Mannschaft als Mitglied erkannt wurden.
 */
export function gruppeFuerKonkurrenz(konkurrenz: string, gruppen: GruppeKandidat[], abdeckung: Map<number, number> = new Map(), gefunden = 0): GruppeTreffer | null {
  const ziel = merkmale(konkurrenz).join(' ');
  const namen = gruppen.filter((g) => merkmale(g.name).join(' ') === ziel);
  if (namen.length === 1) return { id: namen[0].id, grund: 'name' };
  if (namen.length > 1) {
    // gleicher Name mehrfach (z. B. auf zwei Ebenen): die mit den meisten Spielern
    const b = [...namen].sort((a, c) => (abdeckung.get(c.id) ?? 0) - (abdeckung.get(a.id) ?? 0) || a.groesse - c.groesse);
    return { id: b[0].id, grund: 'name' };
  }
  if (gefunden < 2) return null;
  const kand = gruppen.map((g) => ({ g, n: abdeckung.get(g.id) ?? 0 })).filter((x) => x.n >= 2 && x.n * 2 >= gefunden)
    .sort((a, b) => b.n - a.n || a.g.groesse - b.g.groesse);
  if (!kand.length) return null;
  if (kand.length > 1 && kand[1].n === kand[0].n && kand[1].g.groesse === kand[0].g.groesse) return null;   // nicht eindeutig
  return { id: kand[0].g.id, grund: 'spieler' };
}

export interface MitgliedName { adrnr: string; vorname: string; nachname: string }

/** Mitglied zum nuLiga-Namen „Nachname Vorname“ (mehrteilige Vor- oder Nachnamen: alle Trennstellen probieren); nur eindeutig */
export function mitgliedZumNamen<T extends MitgliedName>(name: string, mitglieder: T[]): T | null {
  const w = flach(name).split(/\s+/).filter(Boolean);
  const treffer = new Map<string, T>();
  for (let i = 1; i < w.length; i++) {
    const nach = w.slice(0, i).join(' '), vor = w.slice(i).join(' ');
    for (const m of mitglieder) {
      const mn = flach(m.nachname).replace(/\s+/g, ' ').trim(), mv = flach(m.vorname).replace(/\s+/g, ' ').trim();
      // Vorname: ganz gleich oder der erste Vorname („Elina“ zu „Elina Rojin“)
      if (mn === nach && (mv === vor || mv.split(' ')[0] === vor || vor.split(' ')[0] === mv)) treffer.set(m.adrnr, m);
    }
  }
  return treffer.size === 1 ? [...treffer.values()][0] : null;
}

/**
 * eigener Verein aus den Begegnungen (er spielt in jeder mit); bei Gleichstand (wenige Spiele gegen denselben Gegner)
 * entscheidet der Vereinsname aus den Stammdaten
 */
export function eigenerVerein(spiele: Pick<NuBegegnung, 'heim' | 'gast'>[], name?: string | null): string | null {
  const n = new Map<string, number>();
  for (const b of spiele) for (const t of [b.heim, b.gast]) { const v = vereinUndNummer(t).verein.toLowerCase(); n.set(v, (n.get(v) ?? 0) + 1); }
  const eigen = name ? name.replace(/\s+/g, ' ').trim().toLowerCase() : '';
  return [...n.entries()].sort((a, b) => b[1] - a[1] || Number(b[0] === eigen) - Number(a[0] === eigen) || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
}

/** Heimspiel aus Sicht des eigenen Vereins (Vereinsduell zählt als Heimspiel; ohne erkannten Verein: Heim) */
export function istHeimspiel(b: Pick<NuBegegnung, 'heim' | 'gast'>, verein: string | null): boolean {
  if (!verein) return true;
  if (vereinUndNummer(b.heim).verein.toLowerCase() === verein) return true;
  return vereinUndNummer(b.gast).verein.toLowerCase() !== verein;
}
