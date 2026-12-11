/**
 * Deckblatt (Layout L25) der Folien einer Sitzung – reine Regeln ohne Datenbank.
 *
 * - Texte der automatischen Bereiche: A Kopfzeile (Art der Sitzung in Großbuchstaben), B „Fr., 19. März 2027 · 19:30 Uhr ·
 *   Clubhaus“ (Datum/Uhrzeit/Ort wie bei L11: bei verknüpfter Veranstaltung von dort), C „Berichtszeitraum 01.01.–31.12.<Vorjahr>“
 *   (nur ordentliche Generalversammlung) und „Versammlungsleitung: …“ (Feld `leitung` der Sitzung, falls gesetzt).
 * - Export „Alle Folien der Sitzung“: das Deckblatt kommt an den Anfang, wenn es gewünscht ist und die erste Folie nicht schon
 *   eine Titelfolie (L11) oder ein Deckblatt (L25) ist.
 */
import { DECKBLATT, layoutVon, type FolieDaten } from './layouts.js';

/** Kopfzeile je Art der Sitzung (vorstand/regeln.ts ARTEN) */
export const DECKBLATT_KOPF: Record<string, string> = {
  GV: 'Ordentliche Mitgliederversammlung', AO_GV: 'Außerordentliche Mitgliederversammlung',
  VORSTAND: 'Vorstandssitzung', ERWEITERT: 'Erweiterte Vorstandssitzung',
};
/** Erste Folien, vor die kein (weiteres) Deckblatt kommt */
export const TITEL_LAYOUTS = ['L11', DECKBLATT];

const TAG = ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'];
const MONAT = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
/** Abstand zwischen Datum, Uhrzeit und Ort (Geviertleerzeichen) */
export const DECKBLATT_ABSTAND = ' ';

export interface DeckblattKontext { art: string; jahr: number; datum: string; beginn?: string | null; ort?: string | null; leitung?: string | null }

/** „Nachname, Vorname“ → „Vorname Nachname“ */
const anzeigeName = (n: string) => n.replace(/^\s*([^,]+?),\s*(.+?)\s*$/, '$2 $1');

/** „Fr., 19. März 2027“ aus JJJJ-MM-TT */
export function deckblattDatum(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const tag = new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00Z`).getUTCDay();
  return `${TAG[tag]}, ${Number(m[3])}. ${MONAT[Number(m[2]) - 1]} ${m[1]}`;
}

/** Automatische Texte der Bereiche A (Kopfzeile), B (Termin), C (Berichtszeitraum · Leitung; kann leer sein) */
export function deckblattTexte(k: DeckblattKontext): Record<'A' | 'B' | 'C', string> {
  const gv = k.art === 'GV' || k.art === 'AO_GV';
  const leitung = k.leitung?.trim() ? anzeigeName(k.leitung) : null;
  return {
    A: (DECKBLATT_KOPF[k.art] ?? 'Sitzung').toUpperCase(),
    B: [deckblattDatum(k.datum), k.beginn ? `${k.beginn.slice(0, 5)} Uhr` : null, k.ort?.trim() || null].filter(Boolean).join(DECKBLATT_ABSTAND),
    C: [
      k.art === 'GV' ? `Berichtszeitraum 01.01.–31.12.${k.jahr - 1}` : null,
      leitung ? `${gv ? 'Versammlungsleitung' : 'Sitzungsleitung'}: ${leitung}` : null,
    ].filter(Boolean).join(' · '),
  };
}

/** Kommt beim Export der Sitzung ein Deckblatt an den Anfang? (gewünscht und erste Folie keine Titelfolie) */
export function deckblattNoetig(gewuenscht: boolean, folien: { folie: Partial<FolieDaten> }[]): boolean {
  return gewuenscht && !(folien.length && TITEL_LAYOUTS.includes(layoutVon(folien[0].folie.layout, folien[0].folie.eigen).code));
}

/** Leeres Deckblatt: alles automatisch, Titel = Sitzungstitel */
export const deckblattFolie = (): FolieDaten => ({ layout: DECKBLATT, titel: '', kopf: null, jahr: null, notizen: null, bereiche: [] });

/** Wunsch aus Body oder Query: `deckblatt: false` (auch „false“, „0“, „nein“) schaltet es ab; Vorgabe an */
export function deckblattGewuenscht(...quellen: unknown[]): boolean {
  for (const q of quellen) {
    if (!q || typeof q !== 'object' || !('deckblatt' in q)) continue;
    const v = (q as { deckblatt: unknown }).deckblatt;
    if (v === false || v === 0 || (typeof v === 'string' && /^(false|0|nein|no)$/i.test(v.trim()))) return false;
    if (v != null && v !== '') return true;
  }
  return true;
}
