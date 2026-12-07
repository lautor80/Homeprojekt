/**
 * Versionen (Benutzermenü → „Version 0.n“): aktive Version und je Version die neuen Apps und alle Änderungen nach Modul.
 * Daten aus web/src/versionen.json (scripts/versionen.mjs, beim Bau erzeugt) – erst beim Öffnen geladen.
 */
export interface VersionApp { text: string; path: string; modul: string; nr: number | null }
export interface VersionEintrag { datum: string; nr: number | null; titel: string; art: string; modul: string }
export interface Version {
  v: string; von: string; bis: string; kw: number; anzahl: number; fehlerbehebungen: number;
  neueApps: VersionApp[]; eintraege: VersionEintrag[];
}
export interface VersionenDaten { start: string; repo: string; module: string[]; versionen: Version[] }

export const datumKurz = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
export const datumLang = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** Filter: Suche in Titel, App und PR-Nummer; „nur Neues“ blendet Fehlerbehebungen aus */
export function versionenFiltern(liste: Version[], suche: string, nurNeu: boolean): Version[] {
  const s = suche.trim().toLowerCase().replace(/^#/, '');
  return liste.map((v) => {
    const eintraege = v.eintraege.filter((e) => (!nurNeu || e.art !== 'Fehlerbehebung')
      && (!s || e.titel.toLowerCase().includes(s) || String(e.nr ?? '') === s || e.modul.toLowerCase().includes(s)));
    const neueApps = v.neueApps.filter((a) => !s || a.text.toLowerCase().includes(s) || a.modul.toLowerCase().includes(s) || String(a.nr ?? '') === s);
    return { ...v, eintraege, neueApps };
  }).filter((v) => !s || v.eintraege.length || v.neueApps.length);
}
