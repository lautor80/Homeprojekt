/**
 * Cockpits (BI-Stufe B1): Aufbau, Regeln und Rechte ohne Datenbank (getestet in server/test/tco_cockpits_logik.test.ts).
 *
 * Ein Cockpit ist eine Reihe von Bausteinen aus dem Katalog der Präsentationen – Kennzahl (KPI), Diagramm oder Tabelle,
 * auch Eigene Werte (EW_…) und Eigene Diagramme (ED_…). Jeder Baustein lädt einzeln und zeigt nur, was der Betrachter
 * sehen darf: Bereiche der Vereinsübersicht über ihr Bereichsrecht (tco.dashboard:<bereich>), Eigene Werte/Diagramme
 * über das Leserecht ihrer Quellen, „Einnahmen und Ausgaben“ über das Recht der App.
 */
import { z } from 'zod';

export const P_COCKPIT = { display: 'tco.cockpit:display', edit: 'tco.cockpit:edit' };

export type BausteinTyp = 'KPI' | 'DIAGRAMM' | 'TABELLE';
export interface Baustein { id: string; typ: BausteinTyp; schluessel: string; breite: number }
export type Freigabe = 'PRIVAT' | 'ALLE';
export interface CockpitKopf { name: string; beschreibung: string; freigabe: Freigabe; bausteine: Baustein[] }

export const MAX_BAUSTEINE = 40;
/** Breite im Raster aus 4 Spalten: Kennzahl 1, Diagramm 2, Tabelle 4 */
export const BREITE_VORGABE: Record<BausteinTyp, number> = { KPI: 1, DIAGRAMM: 2, TABELLE: 4 };

const schluessel = z.string().regex(/^[A-Z][A-Z0-9_]{1,59}$/, 'Schlüssel des Katalogs (z. B. MTG_GESAMT, EW_3, ED_2)');
export const bausteinSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  typ: z.enum(['KPI', 'DIAGRAMM', 'TABELLE']),
  schluessel,
  breite: z.coerce.number().int().min(1).max(4),
});
export const cockpitSchema = z.object({
  name: z.string().trim().min(1, 'Name fehlt').max(120),
  beschreibung: z.string().max(500).default(''),
  freigabe: z.enum(['PRIVAT', 'ALLE']).default('PRIVAT'),
  bausteine: z.array(bausteinSchema).max(MAX_BAUSTEINE, `Höchstens ${MAX_BAUSTEINE} Bausteine je Cockpit.`)
    .refine((l) => new Set(l.map((b) => b.id)).size === l.length, 'Jeder Baustein braucht eine eigene Id.'),
});

/**
 * Bereiche des Katalogs → Leserecht. Bereiche der Vereinsübersicht über ihr Bereichsrecht (Migration 166);
 * null = der Baustein prüft selbst (Eigene Werte/Diagramme: Quelle; Einnahmen und Ausgaben: Recht der App).
 */
export const BEREICH_RECHT: Record<string, string | null> = {
  Mitglieder: 'tco.dashboard:mitglieder',
  Finanzen: 'tco.dashboard:finanzen',
  Clubhaus: 'tco.dashboard:clubhaus',
  Jugend: 'tco.dashboard:jugend',
  Halle: 'tco.dashboard:halle',
  Instandhaltung: 'tco.dashboard:instandhaltung',
  Portal: 'tco.dashboard:benutzer',
};

/** Darf der Betrachter Bausteine dieses Bereichs sehen? Unbekannte Bereiche (Eigene Werte, Einnahmen und Ausgaben …) prüfen selbst. */
export function bereichErlaubt(bereich: string, darf: (recht: string) => boolean): boolean {
  const r = BEREICH_RECHT[bereich];
  return !r || darf(r);
}

/** fehlendes Recht als Text (für den Hinweis im Baustein) */
export const bereichHinweis = (bereich: string) => `Für „${bereich}“ fehlt die Berechtigung (${BEREICH_RECHT[bereich] ?? '–'}).`;

/** Wer darf ein Cockpit sehen bzw. ändern? Eigene immer; geteilte (ALLE) sieht jeder mit Ansehen und ändert jeder mit Pflegen. */
export function darfSehen(c: { besitzer: string; freigabe: Freigabe }, user: string): boolean {
  return c.besitzer === user || c.freigabe === 'ALLE';
}
export function darfAendern(c: { besitzer: string; freigabe: Freigabe }, user: string, pflegen: boolean): boolean {
  return pflegen && (c.besitzer === user || c.freigabe === 'ALLE');
}

/** Baustein ans Ende setzen (Breite nach Typ); doppelte gleiche Inhalte sind erlaubt (z. B. dieselbe Kennzahl zweimal) */
export function bausteinDazu(l: Baustein[], typ: BausteinTyp, key: string, id: string): Baustein[] | string {
  if (l.length >= MAX_BAUSTEINE) return `Höchstens ${MAX_BAUSTEINE} Bausteine je Cockpit.`;
  return [...l, { id, typ, schluessel: key, breite: BREITE_VORGABE[typ] }];
}

/** Baustein von Position a nach b schieben (Ziehen oder Pfeile) */
export function verschieben<T>(l: T[], a: number, b: number): T[] {
  if (a === b || a < 0 || a >= l.length) return l;
  const out = [...l];
  const [x] = out.splice(a, 1);
  out.splice(Math.max(0, Math.min(b, out.length)), 0, x);
  return out;
}

/** Kopie unter neuem Namen: „Name (Kopie)“, „Name (Kopie 2)“ … */
export function kopieName(name: string, vorhanden: string[]): string {
  const basis = name.replace(/ \(Kopie(?: \d+)?\)$/, '');
  for (let i = 1; ; i++) {
    const n = `${basis} (Kopie${i > 1 ? ` ${i}` : ''})`;
    if (!vorhanden.includes(n)) return n.slice(0, 120);
  }
}

/**
 * Standard-Cockpit „Verein“ (BI-Stufe B4): die Vereinsübersicht als Cockpit – je Bereich die Kennzahlen und Diagramme,
 * nur die Bereiche, die der Betrachter sehen darf. Nicht änderbar, aber kopierbar (dann ein eigenes Cockpit).
 */
export const STANDARD_ID = 0;
const STANDARD: { bereich: string; bausteine: [BausteinTyp, string, number][] }[] = [
  { bereich: 'Mitglieder', bausteine: [['KPI', 'MTG_GESAMT', 1], ['KPI', 'MTG_EINTRITT', 1], ['KPI', 'MTG_AUSTRITT', 1], ['KPI', 'MTG_JUBILAEUM', 1], ['DIAGRAMM', 'MTG_KOMBI', 2], ['DIAGRAMM', 'MTG_JAHRE', 2]] },
  { bereich: 'Finanzen', bausteine: [['KPI', 'FIN_SALDO', 1], ['KPI', 'FIN_GEWINN', 1], ['KPI', 'FIN_OHNE_BELEG', 1], ['DIAGRAMM', 'FIN_KOMBI', 2], ['DIAGRAMM', 'HH_SOLLIST', 2]] },
  { bereich: 'Clubhaus', bausteine: [['KPI', 'CLUB_UMSATZ', 1], ['KPI', 'CLUB_FORD', 1], ['KPI', 'CLUB_EINZ', 1], ['DIAGRAMM', 'CLUBHAUS', 2]] },
  { bereich: 'Jugend', bausteine: [['KPI', 'JUG_MITGL', 1], ['KPI', 'JUG_TRAINING', 1]] },
  { bereich: 'Halle', bausteine: [['KPI', 'HAL_BELEGUNG', 1], ['KPI', 'HAL_ABR', 1], ['KPI', 'HAL_GUTSCHEIN', 1], ['DIAGRAMM', 'HAL_JAHRE', 2]] },
  { bereich: 'Portal', bausteine: [['DIAGRAMM', 'BENUTZER', 2]] },
];

/** Bausteine des Standard-Cockpits für den Betrachter (Ids stabil: „std-<schluessel>“) */
export function standardBausteine(darf: (recht: string) => boolean): Baustein[] {
  return STANDARD.filter((b) => bereichErlaubt(b.bereich, darf))
    .flatMap((b) => b.bausteine.map(([typ, schluessel, breite]) => ({ id: `std-${schluessel.toLowerCase().replace(/_/g, '-')}`, typ, schluessel, breite })));
}
