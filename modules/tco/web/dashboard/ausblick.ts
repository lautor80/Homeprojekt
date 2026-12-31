import type { AusblickMonat, Verlauf } from './typen';

/** Verlauf um den Ausblick ergänzen: künftige Monate bekommen `erwartet`, Monate nach dem letzten Jahr werden angehängt */
export function mitAusblick<T extends Verlauf>(verlauf: T[], ausblick: AusblickMonat[] = []): (T & { erwartet?: number })[] {
  const passt = (p: { jahr: number; monat: number }, a: AusblickMonat) => p.jahr === a.jahr && p.monat === a.monat;
  const neu = ausblick.filter((a) => !verlauf.some((p) => passt(p, a)))
    .map((a) => ({ jahr: a.jahr, monat: a.monat, einnahmen: 0, ausgaben: 0, bestand: verlauf.filter((p) => !p.zukunft).at(-1)?.bestand ?? 0, zukunft: true, offen: 0, erwartet: a.erwartet }) as T & { erwartet: number });
  return [...verlauf.map((p) => ({ ...p, erwartet: ausblick.find((a) => passt(p, a))?.erwartet })), ...neu];
}

/** „04.01.2027“ bzw. „04.01.2027 bis 20.01.2027“ */
export function terminText(termine: { faellig: string }[]): string {
  const d = (s: string) => s.split('-').reverse().join('.');
  const a = termine[0]?.faellig, b = termine.at(-1)?.faellig;
  return !a || !b ? '' : a === b ? d(a) : `${d(a)} bis ${d(b)}`;
}
