import { GRADE, type GradId } from './logik/grad';
import type { BelagId } from './logik/platz';
import { EIGENES_PROFIL, type Profil } from './logik/spieler';
import type { FormatId } from './logik/zaehlen';

/** Tennissimulator – was das Portal je Benutzer merkt (Profil, Einstellungen, Übungsstände, letzte Spiele) */
export type Zeit = 'echt' | 'lupe' | 'halt';
export interface Einst { belag: BelagId; format: FormatId; zeit: Zeit; ton: boolean; gegner: string; /** Schwierigkeitsgrad aller selbst gespielten Spielarten */ grad: GradId }
export interface UebungStand { beste: number; sterne: number; versuche: number; /** höchster Schwierigkeitsgrad (0 bis 2), auf dem die Übung mit mindestens zwei Sternen gelang */ grad?: number }
export interface SpielEintrag { am: string; modus: 'match' | 'coach'; gegner: string; ergebnis: string; sieg: boolean; taktik: number }
export interface Speicher { profil: Profil; eigener: Profil | null; einst: Einst; uebungen: Record<string, UebungStand>; spiele: SpielEintrag[]; /** die Anleitung wurde durchgespielt oder übersprungen */ tutorial: boolean }

export const ZEITEN: Record<Zeit, { name: string; text: string }> = {
  halt: { name: 'Anhalten', text: 'Das Spiel wartet auf deine Entscheidung.' },
  lupe: { name: 'Zeitlupe', text: 'Der Ball fliegt langsamer, solange du am Zug bist.' },
  echt: { name: 'Echtzeit', text: 'Entscheiden wie auf dem Platz.' },
};
export function vorgabe(name: string): Speicher {
  return { profil: { ...EIGENES_PROFIL, name: name || 'Du' }, eigener: null, einst: { belag: 'sand', format: 'kurz', zeit: 'halt', ton: true, gegner: 'bruno', grad: 'einsteiger' }, uebungen: {}, spiele: [], tutorial: false };
}
/** gespeicherte Daten mit der Vorgabe auffüllen (ältere Stände, fehlende Felder) */
export function zusammen(name: string, d: Partial<Speicher> | null | undefined): Speicher {
  const v = vorgabe(name);
  if (!d || typeof d !== 'object') return v;
  const einst = { ...v.einst, ...(d.einst ?? {}) };
  // unbekannter Grad (älterer oder fremder Stand): Einsteiger
  if (!(einst.grad in GRADE)) einst.grad = 'einsteiger';
  return {
    profil: { ...v.profil, ...(d.profil ?? {}) }, eigener: d.eigener ? { ...EIGENES_PROFIL, ...d.eigener } : null,
    einst, uebungen: { ...(d.uebungen ?? {}) }, spiele: Array.isArray(d.spiele) ? d.spiele.slice(0, 30) : [], tutorial: d.tutorial === true,
  };
}
