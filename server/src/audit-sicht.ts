/**
 * Sicht auf die Änderungsbelege: Welche Module (Anwendungen) darf ein Benutzer in der Änderungshistorie sehen?
 *
 * Ein Beleg gehört zu dem Modul, in dessen Schema die geänderte Tabelle liegt (core.change_header.table_name =
 * „<schema>.<tabelle>“, Schema = Modul-Id, „core“ = Basis). Bewusst ohne Datenbank und ohne die Modulliste, damit
 * die Regel für sich prüfbar bleibt (server/test/audit_sicht.test.ts).
 *
 * Regel:
 *  - Für ein Modul berechtigt ist, wer mindestens ein Recht dieses Moduls hat. Das Recht auf die Änderungsbelege
 *    selbst (core.audit:display) zählt dabei nicht – sonst wäre die Basis für jeden Leser der Belege offen.
 *  - Freie Suche (core.audit:display): nur Belege der Module, für die der Benutzer berechtigt ist.
 *  - Historie eines Objekts: zusätzlich mit dem Anzeigerecht des Objekttyps – dann aber nur für das Modul, das
 *    diesen Typ anmeldet (gleiche Typnamen in zwei Modulen, z. B. ZAEHLER, bleiben getrennt).
 */
import { hasPermission } from './permissions.js';
import type { AuditObjectDef } from './module.js';

export const AUDIT_RECHT = 'core.audit:display';

export interface AuditModul {
  /** Modul-Id = Schema der protokollierten Tabellen; „core“ = Basis */
  modul: string;
  name: string;
  /** alle Rechte des Moduls (Katalog) */
  rechte: string[];
  /** angemeldete Objekttypen des Moduls */
  typen: AuditObjectDef[];
}

export interface AuditTyp { type: string; text: string; modul: string; modulName: string }

/** Hat der Benutzer mindestens ein Recht des Moduls (abgeschaltete Rechte hat niemand; das Belegrecht zählt nicht)? */
export function modulBerechtigt(granted: Set<string>, m: AuditModul): boolean {
  return m.rechte.some((r) => r !== AUDIT_RECHT && hasPermission(granted, r));
}

/** Module, deren Belege die freie Suche zeigt – leer ohne core.audit:display */
export function moduleFreieSuche(granted: Set<string>, module: AuditModul[]): string[] {
  if (!hasPermission(granted, AUDIT_RECHT)) return [];
  return module.filter((m) => modulBerechtigt(granted, m)).map((m) => m.modul);
}

/** Module, aus denen der Benutzer die Historie eines Objekts dieses Typs sehen darf – leer heißt: keine Berechtigung */
export function moduleFuerObjekt(granted: Set<string>, module: AuditModul[], type: string): string[] {
  const frei = new Set(moduleFreieSuche(granted, module));
  return module
    .filter((m) => frei.has(m.modul) || m.typen.some((t) => t.type === type && hasPermission(granted, t.permission)))
    .map((m) => m.modul);
}

/** Objekttypen, die der Benutzer überhaupt zu sehen bekommt (Auswahl „Objekt“ der Änderungsbelege) */
export function sichtbareTypen(granted: Set<string>, module: AuditModul[]): AuditTyp[] {
  const frei = new Set(moduleFreieSuche(granted, module));
  return module.flatMap((m) => m.typen
    .filter((t) => frei.has(m.modul) || hasPermission(granted, t.permission))
    .map((t) => ({ type: t.type, text: t.text, modul: m.modul, modulName: m.name })));
}
