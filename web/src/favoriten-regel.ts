/**
 * Favoriten (Startseite und Seitenleiste) – Regeln ohne Oberfläche, auch für Tests.
 *
 * Angepinnte Apps (Stern) stehen zuerst, in der Reihenfolge des Anpinnens. Solange weniger als FAVORITEN_ZAHL angepinnt
 * sind, füllen die häufigsten Apps der letzten 30 Tage die Zeile auf („häufig genutzt“) – jeder Stern ersetzt also einen
 * automatischen Eintrag. Gezählt werden die Aufrufe der Nutzungsstatistik; Unterseiten zählen für ihre App.
 */
export const FAVORITEN_ZAHL = 6;
/** höchstens so viele angepinnte Apps */
export const FAVORITEN_MAX = 24;
/** ab so vielen Aufrufen in 30 Tagen gilt eine App als häufig genutzt */
export const HAEUFIG_AB = 3;

export interface Haeufig { pfad: string; anzahl: number }
export interface Favorit { pfad: string; angepinnt: boolean }

/** App (Pfad aus dem Menü), zu der ein aufgerufener Pfad gehört – die längste passende; null = keine */
export function appZuPfad(pfad: string, apps: string[]): string | null {
  let treffer: string | null = null;
  for (const a of apps) if ((pfad === a || pfad.startsWith(`${a}/`)) && (!treffer || a.length > treffer.length)) treffer = a;
  return treffer;
}

/** Aufrufe je App zusammenzählen (Unterseiten zur App), häufigste zuerst; bei Gleichstand in der Reihenfolge des Menüs */
export function haeufigste(aufrufe: Haeufig[], apps: string[]): Haeufig[] {
  const n = new Map<string, number>();
  for (const a of aufrufe) {
    const app = appZuPfad(a.pfad, apps);
    if (app) n.set(app, (n.get(app) ?? 0) + a.anzahl);
  }
  return [...n.entries()].map(([pfad, anzahl]) => ({ pfad, anzahl })).sort((a, b) => b.anzahl - a.anzahl || apps.indexOf(a.pfad) - apps.indexOf(b.pfad));
}

/** Favoritenzeile: Angepinnte (nur Apps, die es im Menü noch gibt), aufgefüllt mit den häufig genutzten */
export function favoritenBilden(angepinnt: string[], aufrufe: Haeufig[], apps: string[], zahl = FAVORITEN_ZAHL): Favorit[] {
  const fest = [...new Set(angepinnt)].filter((p) => apps.includes(p));
  const auto = haeufigste(aufrufe, apps).filter((h) => h.anzahl >= HAEUFIG_AB && !fest.includes(h.pfad)).slice(0, Math.max(0, zahl - fest.length));
  return [...fest.map((pfad) => ({ pfad, angepinnt: true })), ...auto.map((h) => ({ pfad: h.pfad, angepinnt: false }))];
}

/** Stern umschalten: anpinnen (ans Ende) bzw. lösen */
export function favoritUmschalten(angepinnt: string[], pfad: string): string[] {
  return angepinnt.includes(pfad) ? angepinnt.filter((p) => p !== pfad) : [...angepinnt, pfad].slice(-FAVORITEN_MAX);
}
