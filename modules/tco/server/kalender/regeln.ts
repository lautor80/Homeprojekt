/**
 * Vereinskalender – Regeln ohne Datenbank (Test: server/test/tco_kalender_regeln.test.ts).
 *
 *  - Warteliste: Nachrücker in der Reihenfolge der Anmeldung. Wer mit seinen Begleitpersonen nicht mehr hineinpasst, wird
 *    übersprungen und bleibt vorn auf der Liste – so bleibt kein Platz leer, nur weil vorn eine größere Gruppe wartet.
 *  - Teilnahmegebühr: je Person, Begleitpersonen zählen mit. Je Veranstaltung und Mitglied höchstens eine Forderung.
 *  - Online-Teilnahme: Link (z. B. Teams-Meeting) nur mit https – „www.…“ wird ergänzt; Anzeigename aus dem Dienst.
 */
import { BusinessError } from '../../../../server/src/errors.js';

/** Link zur Online-Teilnahme prüfen: leer = kein Link; sonst nur https-Adressen (www. wird ergänzt) */
export function onlineLinkPruefen(link: string | null | undefined): string | null {
  const t = (link ?? '').trim();
  if (!t) return null;
  const mitSchema = /^www\./i.test(t) ? `https://${t}` : t;
  try {
    const u = new URL(mitSchema);
    if (u.protocol === 'https:' && u.hostname.includes('.')) return u.toString();
  } catch { /* unten */ }
  throw new BusinessError('Der Link zur Online-Teilnahme muss mit https:// beginnen (z. B. der Link zum Teams-Meeting).');
}

/** Name des Dienstes für die Anzeige („Teams-Meeting beitreten“) */
export function onlineDienst(link: string): string {
  const h = (() => { try { return new URL(link).hostname.toLowerCase(); } catch { return ''; } })();
  if (h.endsWith('teams.microsoft.com') || h.endsWith('teams.live.com')) return 'Teams-Meeting';
  if (h.endsWith('zoom.us')) return 'Zoom-Meeting';
  if (h === 'meet.google.com') return 'Google Meet';
  if (h.includes('webex')) return 'Webex-Meeting';
  return 'Online-Meeting';
}

export interface Wartender { adrnr: string; begleitung: number; wartet_seit: string | null }

/** Wer rückt nach? `frei` = freie Plätze; null = keine Begrenzung (alle rücken nach) */
export function nachrueckerWaehlen(warteliste: Wartender[], frei: number | null): string[] {
  const reihe = [...warteliste].sort((a, b) => (a.wartet_seit ?? '').localeCompare(b.wartet_seit ?? '') || a.adrnr.localeCompare(b.adrnr));
  if (frei === null) return reihe.map((w) => w.adrnr);
  const out: string[] = [];
  let rest = frei;
  for (const w of reihe) {
    const plaetze = 1 + Math.max(0, w.begleitung);
    if (plaetze > rest) continue;
    out.push(w.adrnr);
    rest -= plaetze;
    if (rest <= 0) break;
  }
  return out;
}

const cent = (v: number) => Math.round(Number((v * 100).toPrecision(12))) / 100;

export interface GebuehrForderung { id: number; adrnr: string; betrag: number; status: 'OFFEN' | 'BEZAHLT'; laufid: string | null }
export type GebuehrStatus = 'NEU' | 'GESTELLT' | 'IM_LAUF' | 'BEZAHLT' | 'ENTFAELLT';
export const GEBUEHR_TEXT: Record<GebuehrStatus, string> = {
  NEU: 'noch nicht gestellt', GESTELLT: 'gestellt – wartet auf die Sollstellung', IM_LAUF: 'im Lastschriftlauf', BEZAHLT: 'bezahlt',
  ENTFAELLT: 'gestellt, aber nicht mehr angemeldet',
};
export interface GebuehrZeile {
  adrnr: string; name: string; personen: number; betrag: number; status: GebuehrStatus; forderung_id: number | null; gestellt: number | null;
  /** gestellter Betrag passt nicht mehr (Begleitpersonen geändert, abgesagt) */
  abweichend: boolean;
}

/** Plan der Teilnahmegebühren: je Zusage eine Zeile, dazu gestellte Forderungen von Personen, die nicht mehr zugesagt haben */
export function gebuehrPlanen(gebuehr: number, zusagen: { adrnr: string; name: string; begleitung: number }[], forderungen: GebuehrForderung[], namen: Map<string, string> = new Map()): GebuehrZeile[] {
  const fo = new Map(forderungen.map((f) => [f.adrnr, f]));
  const stand = (f: GebuehrForderung): GebuehrStatus => (f.status === 'BEZAHLT' ? 'BEZAHLT' : f.laufid ? 'IM_LAUF' : 'GESTELLT');
  const out: GebuehrZeile[] = [];
  const dabei = new Set<string>();
  for (const z of zusagen) {
    dabei.add(z.adrnr);
    const personen = 1 + Math.max(0, z.begleitung);
    const betrag = cent(gebuehr * personen);
    const f = fo.get(z.adrnr);
    out.push(f
      ? { adrnr: z.adrnr, name: z.name, personen, betrag, status: stand(f), forderung_id: f.id, gestellt: cent(f.betrag), abweichend: cent(f.betrag) !== betrag }
      : { adrnr: z.adrnr, name: z.name, personen, betrag, status: 'NEU', forderung_id: null, gestellt: null, abweichend: false });
  }
  for (const f of forderungen) {
    if (dabei.has(f.adrnr)) continue;
    out.push({ adrnr: f.adrnr, name: namen.get(f.adrnr) ?? f.adrnr, personen: 0, betrag: 0, status: f.status === 'BEZAHLT' ? 'BEZAHLT' : f.laufid ? 'IM_LAUF' : 'ENTFAELLT',
      forderung_id: f.id, gestellt: cent(f.betrag), abweichend: true });
  }
  return out;
}
