import { eur } from '../../../../server/src/zahlen.js';

/**
 * Zuständigkeiten im Vorstand (Issue 687) – Regeln ohne Datenbank (auch für Tests und die Oberfläche).
 *
 * Betragsgrenzen als Treppe, eine Regel für Ressorts und Umlaufbeschlüsse:
 *  - bis zur Ressortgrenze entscheidet das zuständige Ressort allein (RESSORT),
 *  - darüber braucht es einen Beschluss des Vorstands: bis zur Grenze der Umlaufbeschlüsse reicht die Online-Abstimmung (UMLAUF),
 *  - über der Umlaufgrenze gehört es in die Sitzung (SITZUNG).
 * Ressortgrenze = eigener Betrag des Ressorts, sonst die allgemeine Ressortgrenze, sonst die Umlaufgrenze (eine Zahl für beides).
 * Die Ressortgrenze liegt nie über der Umlaufgrenze. Ohne jede Grenze (alles leer) gibt es keinen Hinweis.
 * Das Portal weist nur hin – es sperrt nichts; maßgeblich bleiben Satzung und Geschäftsordnung.
 */
export type BetragStufe = 'RESSORT' | 'UMLAUF' | 'SITZUNG';
export interface Grenzen { /** allgemeine Ressortgrenze (leer = wie Umlauf) */ ressort: number | null; /** Grenze der Umlaufbeschlüsse (leer = keine) */ umlauf: number | null }

/** wirksame Grenze, bis zu der ein Ressort allein entscheidet (null = keine Grenze hinterlegt) */
export function ressortGrenze(eigen: number | null | undefined, g: Grenzen): number | null {
  const r = eigen ?? g.ressort ?? g.umlauf;
  if (r == null) return null;
  return g.umlauf != null && r > g.umlauf ? g.umlauf : r;
}

export interface Entscheidung { stufe: BetragStufe; text: string }

/** Wer entscheidet über diesen Betrag? null = kein Betrag bzw. keine Grenze hinterlegt */
export function betragEntscheidung(betrag: number | null | undefined, ressort: { name: string; betrag_max: number | null; zustaendig?: string | null } | null, g: Grenzen): Entscheidung | null {
  if (betrag == null || Number.isNaN(betrag)) return null;
  const grenze = ressortGrenze(ressort?.betrag_max, g);
  if (grenze == null && g.umlauf == null) return null;
  if (ressort && grenze != null && betrag <= grenze) {
    return { stufe: 'RESSORT', text: `${eur(betrag)} liegt innerhalb der Grenze des Ressorts ${ressort.name} (${eur(grenze)})${ressort.zustaendig ? ` – ${ressort.zustaendig} kann allein entscheiden` : ' – das Ressort kann allein entscheiden'}.` };
  }
  const warum = !ressort ? 'Ohne Ressort entscheidet der Vorstand'
    : `${eur(betrag)} liegt über der Grenze des Ressorts ${ressort.name} (${grenze == null ? 'keine' : eur(grenze)}) – Beschluss des Vorstands nötig`;
  if (g.umlauf == null || betrag <= g.umlauf) {
    return { stufe: 'UMLAUF', text: `${warum}${ressort ? '' : ` über ${eur(betrag)}`}: als Umlaufbeschluss online${g.umlauf == null ? '' : ` (bis ${eur(g.umlauf)})`} oder in der Sitzung.` };
  }
  return { stufe: 'SITZUNG', text: `${warum}${ressort ? '' : ` über ${eur(betrag)}`}: über der Grenze für Umlaufbeschlüsse (${eur(g.umlauf)}) – bitte in der Sitzung beschließen.` };
}

/** Vertretung aktiv: die zuständige Person ist am Stichtag abwesend (von–bis einschließlich) und es gibt eine Vertretung */
export function vertretungAktiv(r: { vertretung_adrnr: string | null; abwesend_von: string | null; abwesend_bis: string | null }, stichtag: string): boolean {
  return !!r.vertretung_adrnr && !!r.abwesend_von && !!r.abwesend_bis && r.abwesend_von <= stichtag && stichtag <= r.abwesend_bis;
}

/** Abwesenheit prüfen (Fehlertext oder null) */
export function abwesenheitFehler(e: { vertretung_adrnr: string | null; abwesend_von: string | null; abwesend_bis: string | null }): string | null {
  if (!e.abwesend_von && !e.abwesend_bis) return null;
  if (!e.abwesend_von || !e.abwesend_bis) return 'Bitte für die Abwesenheit Beginn und Ende angeben.';
  if (e.abwesend_bis < e.abwesend_von) return 'Das Ende der Abwesenheit liegt vor dem Beginn.';
  if (!e.vertretung_adrnr) return 'Eine Abwesenheit braucht eine Vertretung – bitte zuerst die Vertretung wählen.';
  return null;
}

/** Eingabe eines Ressorts prüfen (Fehlertext oder null) */
export function ressortFehler(e: { name: string; adrnr: string | null; vertretung_adrnr: string | null; betrag_max: number | null }, g: Grenzen): string | null {
  if (!e.name.trim()) return 'Bitte das Ressort benennen.';
  if (e.vertretung_adrnr && !e.adrnr) return 'Eine Vertretung braucht zuerst eine zuständige Person.';
  if (e.vertretung_adrnr && e.vertretung_adrnr === e.adrnr) return 'Zuständig und Vertretung müssen verschiedene Personen sein.';
  if (e.betrag_max != null && g.umlauf != null && e.betrag_max > g.umlauf) {
    return `Die Grenze des Ressorts (${eur(e.betrag_max)}) darf nicht über der Grenze für Umlaufbeschlüsse (${eur(g.umlauf)}) liegen – darüber entscheidet der Vorstand in der Sitzung.`;
  }
  return null;
}
