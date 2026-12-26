import type { NavEntry } from '../platform';
import type { WebModule } from '../platform';
import { appId, type AusserhalbZeitraum } from '../session';
import { coreNav } from './core';
import { EINSTELLUNGEN_PFAD, kapitelGruppen } from '../einstellungen';
import { SCHNITTSTELLEN_PFAD, schnittstellenSichtbar } from '../schnittstellen';
import { anordnen, flach, type Anordnung, type Element } from '../anordnung-regel';

/**
 * Navigation (Seitenleiste und Startseite aus derselben Quelle): Start, Fachmodule, Administration –
 * gefiltert nach Berechtigung und Funktionsschaltern, leere Gruppen entfallen.
 *
 * Funktionsschalter (#232, F1): Eine abgeschaltete App verliert ihre Rechte und fällt damit von selbst heraus. Teilt sie
 * sich ihr Recht mit einer anderen App (z. B. Hallenpreise), greift der Name: App im Menü = App im Verzeichnis.
 *
 * `umbau`: Einträge eines Moduls aus Daten (navDaten.ts) – nach dem Filtern, damit Rechte und Schalter weiter gelten.
 */
export function navAufbauen(modules: WebModule[], can: (p?: string) => boolean, an: (id: string) => boolean = () => true,
  umbau: (m: WebModule, eintraege: NavEntry[]) => NavEntry[] = (_m, e) => e): NavEntry[] {
  const filter = (entries: NavEntry[], modul: string): NavEntry[] =>
    entries
      // App „Einstellungen“ (#232, E1): sichtbar, sobald man eines ihrer Kapitel sehen darf – nicht nur mit dem Recht des Portals
      // „Schnittstellen“ (S1) ebenso: sichtbar mit einem Zugang, den API-Schlüsseln oder einem Abschnitt eines Moduls (z. B. Übernahme aus SAP)
      .filter((e) => (e.path === EINSTELLUNGEN_PFAD ? kapitelGruppen(modules, can).length > 0 : e.path === SCHNITTSTELLEN_PFAD ? schnittstellenSichtbar(modules, can) : can(e.permission))
        && !(e.nurOhne && can(e.nurOhne)) && (!e.path || an(appId(modul, e.text))))
      .map((e) => (e.children ? { ...e, children: filter(e.children, modul) } : e))
      .filter((e) => !e.children || e.children.length > 0)
      // Trennlinie nur zwischen zwei sichtbaren Einträgen: am ersten Eintrag einer Liste entfällt sie
      .map((e, i) => (e.trenner && i === 0 ? { ...e, trenner: false } : e));
  return [...filter([coreNav.home], 'core'), ...modules.flatMap((m) => umbau(m, filter(m.nav, m.id))), ...filter([coreNav.hilfe, coreNav.admin], 'core')];
}

/** Pfade abgeschalteter Apps – ihre Seiten (auch Unterseiten) werden nicht mehr angezeigt */
export function abgeschaltetePfade(modules: WebModule[], an: (id: string) => boolean): string[] {
  const blaetter = (entries: NavEntry[], modul: string): string[] =>
    entries.flatMap((e) => [...(e.path && !an(appId(modul, e.text)) ? [e.path] : []), ...blaetter(e.children ?? [], modul)]);
  return [...modules.flatMap((m) => blaetter(m.nav, m.id)), ...blaetter([coreNav.admin], 'core')];
}

/**
 * Liegt die Seite in einer App, die gerade nur außerhalb ihres Zeitraums ist (z. B. Mannschaftsmeldung nur 01.11.–12.12.)?
 * Dann Zeitraum und Name der App – die Seite nennt, ab wann es sie wieder gibt, statt „nicht gefunden“.
 */
export function pfadAusserhalbZeitraum(modules: WebModule[], pfad: string, zeitraum: Record<string, AusserhalbZeitraum> = {}): (AusserhalbZeitraum & { app: string }) | null {
  const suchen = (entries: NavEntry[], modul: string): (AusserhalbZeitraum & { app: string }) | null => {
    for (const e of entries) {
      const z = e.path && zeitraum[appId(modul, e.text)];
      if (z && pfadAbgeschaltet(pfad, [e.path!])) return { ...z, app: e.text };
      const tiefer = suchen(e.children ?? [], modul);
      if (tiefer) return tiefer;
    }
    return null;
  };
  for (const m of modules) {
    const t = suchen(m.nav, m.id);
    if (t) return t;
  }
  return null;
}

export const pfadAbgeschaltet = (pfad: string, aus: string[]): boolean => aus.some((p) => pfad === p || pfad.startsWith(`${p}/`));

/** Apps eines Behälters in der persönlichen Anordnung als Menüeinträge; Ordner nur dort, wo das Menü eine Stufe frei hat */
export function behaelterEintraege(l: NavEntry[], behaelter: string, a: Anordnung, ordnerErlaubt: boolean): NavEntry[] {
  if (!a[behaelter]) return l;
  const jePfad = new Map(l.filter((e) => e.path).map((e) => [e.path!, { ...e, trenner: false }]));
  const { elemente } = anordnen(a[behaelter], [...jePfad.keys()]);
  const eintrag = (e: Element): NavEntry[] => (e.art === 'app' ? [jePfad.get(e.pfad)!]
    : ordnerErlaubt ? [{ text: e.name, icon: 'folder-blank', children: e.apps.map((p) => jePfad.get(p)!) }]
      : flach([e]).map((p) => jePfad.get(p)!));
  return elemente.flatMap(eintrag);
}

/**
 * Seitenleiste in der persönlichen Anordnung der Startseite (components/KachelAnordnung.tsx): gleiche Reihenfolge,
 * ausgeblendete Apps fehlen. Ordner der losen Apps eines Bereichs werden aufklappbare Einträge; in einer Gruppe
 * (z. B. „Vorstand“) hat die Seitenleiste keine weitere Stufe – dort stehen die Apps eines Ordners an seiner Stelle.
 */
export function navAnordnen(nav: NavEntry[], a: Anordnung): NavEntry[] {
  if (!Object.keys(a).length) return nav;
  return nav.map((b) => {
    if (!b.children?.length) return b;
    const direkt = b.children.filter((c) => !c.children && c.path);
    const gruppen = b.children
      .filter((c) => c.children?.length)
      .map((g) => ({ ...g, children: behaelterEintraege(g.children!, `${b.text}/${g.text}`, a, false) }))
      .filter((g) => g.children.length);
    return { ...b, children: [...behaelterEintraege(direkt, b.text, a, true), ...gruppen] };
  }).filter((b) => !b.children || b.children.length);
}
