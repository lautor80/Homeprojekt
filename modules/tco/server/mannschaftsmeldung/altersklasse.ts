/**
 * Mannschaftsmeldung: Für welche Mannschaften kommt eine Person infrage? – reine Rechenlogik ohne Datenbank.
 *
 * Gemeldet wird für die kommende Saison, deshalb zählt das Alter im Jahr der Abfrage (Vorgabe: das Folgejahr), nicht das
 * heutige. Stichtag ist der 31.12. des Jahres – wie in „Altersklassen Folgejahr“ (gruppen/folgejahr-logik.ts).
 *
 * Je Mannschaft (Gruppe) wird der ganze Zweig betrachtet (die Gruppe und alle Untergruppen):
 *  - Gruppen mit aktivem Regelwerk: Es zählt allein die Regel (Alter, Geschlecht, „Kalenderjahr zählt“), gerechnet für das
 *    Jahr der Abfrage, über alle aktiven Mitglieder. Die gespeicherte Zuordnung (heutiges Alter) spielt dort keine Rolle.
 *  - Gruppen ohne Regelwerk: Es zählt die gespeicherte Zuordnung (von Hand gepflegt).
 */
import { passtZurRegel, type AltersRegel, type RegelGeschlecht } from '../gruppen/alter.js';

export interface MmGruppe { id: number; parent_id: number | null }
export interface MmRegel extends AltersRegel { gruppe_id: number }
export interface MmPerson { adrnr: string; geburtsdatum: string | null; geschlecht: RegelGeschlecht }

/** Geschlecht aus dem Mitgliedsstamm: 1 = männlich, 2 = weiblich (auch 'M'/'W') */
export const regelGeschlecht = (g: unknown): RegelGeschlecht => { const s = String(g ?? '').trim().toUpperCase(); return s === '1' || s === 'M' ? 'M' : s === '2' || s === 'W' ? 'W' : ''; };

/**
 * Jahr, dessen Altersklassen für eine Saison gelten: die Jahreszahl aus Saison oder Titel („Sommer 2027“ → 2027); bei einer
 * Winterrunde über den Jahreswechsel („Winter 2026/27“) das zweite Jahr. Ohne Jahreszahl das Folgejahr.
 */
export function altersklassenJahr(saison: string, titel = '', heute: Date = new Date()): number {
  const m = /(20\d\d)(?:\s*\/\s*(?:20)?(\d\d))?(?!\d)/.exec(`${saison} ${titel}`);
  if (!m) return heute.getFullYear() + 1;
  return m[2] ? Number(m[1].slice(0, 2) + m[2]) : Number(m[1]);
}

/** je Person die Mannschaften (Gruppen-IDs in der übergebenen Reihenfolge), für die sie im Jahr infrage kommt */
export function moeglichImJahr(o: {
  gruppen: MmGruppe[];
  /** nur aktive Regeln */
  regeln: MmRegel[];
  /** aktive Mitglieder (mit Eintritt, ohne Austritt) */
  personen: MmPerson[];
  /** gespeicherte Zuordnungen (tco.kal_gruppe_mitglieder) */
  zuordnungen: { gruppe_id: number; adrnr: string }[];
  mannschaften: number[];
  jahr: number;
}): Map<string, number[]> {
  const stichtag = `${o.jahr}-12-31`;
  const kinder = new Map<number, number[]>();
  for (const g of o.gruppen) if (g.parent_id != null) kinder.set(g.parent_id, [...(kinder.get(g.parent_id) ?? []), g.id]);
  const regeln = new Map<number, MmRegel[]>();
  for (const r of o.regeln) regeln.set(r.gruppe_id, [...(regeln.get(r.gruppe_id) ?? []), r]);
  const zugeordnet = new Map<number, string[]>();
  for (const z of o.zuordnungen) zugeordnet.set(z.gruppe_id, [...(zugeordnet.get(z.gruppe_id) ?? []), z.adrnr]);

  /** Personen einer einzelnen Gruppe: nach Regel im Jahr, sonst nach Zuordnung */
  const cache = new Map<number, string[]>();
  const eigene = (id: number): string[] => {
    let e = cache.get(id);
    if (!e) {
      const r = regeln.get(id);
      e = r ? o.personen.filter((p) => r.some((x) => passtZurRegel(p.geburtsdatum, x, stichtag, p.geschlecht))).map((p) => p.adrnr) : zugeordnet.get(id) ?? [];
      cache.set(id, e);
    }
    return e;
  };
  const out = new Map<string, number[]>();
  for (const m of o.mannschaften) {
    const personen = new Set<string>(), gesehen = new Set<number>(), offen = [m];
    while (offen.length) {
      const id = offen.pop()!;
      if (gesehen.has(id)) continue;
      gesehen.add(id);
      for (const a of eigene(id)) personen.add(a);
      offen.push(...(kinder.get(id) ?? []));
    }
    for (const a of personen) out.set(a, [...(out.get(a) ?? []), m]);
  }
  return out;
}
