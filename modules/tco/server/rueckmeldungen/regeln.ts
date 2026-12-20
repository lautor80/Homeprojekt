/**
 * Rückmeldungen (Sport, 20.12.2026): reine Rechenregeln ohne Datenbank – welcher Bereich ein Termin ist, wer ihn sehen darf,
 * wie viele gebraucht werden, Quoten, Reihenfolge der Ersatzvorschläge und wann automatisch erinnert wird.
 * Die Daten liest daten.ts; getestet in server/test/tco_rueckmeldungen_regeln.test.ts.
 */
import { istJugend } from '../halle/spieltag-anteile.js';

/** MANNSCHAFT = Medenspiele und Mannschaftstermine (Erwachsene und Jugend), JUGEND = Jugendtraining und Jugend-Events, VEREIN = alles andere */
export type RmBereich = 'MANNSCHAFT' | 'JUGEND' | 'VEREIN';
export const RM_BEREICH_TEXT: Record<RmBereich, string> = { MANNSCHAFT: 'Mannschaften', JUGEND: 'Jugend', VEREIN: 'Verein' };
export type RmStatus = 'ZUSAGE' | 'ERSATZ' | 'VIELLEICHT' | 'ABSAGE' | 'WARTELISTE';
export const RM_STATUS_TEXT: Record<RmStatus, string> = { ZUSAGE: 'Zusage', ERSATZ: 'Als Ersatz', VIELLEICHT: 'Vielleicht', ABSAGE: 'Absage', WARTELISTE: 'Warteliste' };

/** Wer was sieht – aus den Rechten und den Gruppen, in denen man Mannschaftsführer ist (samt Untergruppen) */
export interface RmSicht { alle: boolean; mannschaften: boolean; jugend: boolean; mfGruppen: number[] }

/** Jugend? Konkurrenz („U12 gemischt“, „Junioren“), ein Gruppenpfad („Jugend / U15“) oder „Jugend“ im Titel */
export function rmIstJugend(t: { titel: string; konkurrenz?: string | null; gruppenPfade: string[] }): boolean {
  return istJugend(t.konkurrenz ?? '') || t.gruppenPfade.some((p) => istJugend(p)) || /jugend/i.test(t.titel);
}

export function rmBereich(t: { kategorie: string; medenspiel: boolean; titel: string; konkurrenz?: string | null; gruppenPfade: string[] }): RmBereich {
  if (t.medenspiel || t.kategorie === 'MANNSCHAFT') return 'MANNSCHAFT';
  return rmIstJugend(t) ? 'JUGEND' : 'VEREIN';
}

/** darf die Sicht diesen Termin sehen? Mannschaftsführer nur Termine ihrer Mannschaftsgruppen */
export function rmSichtbar(s: RmSicht, bereich: RmBereich, gruppen: number[]): boolean {
  if (s.alle) return true;
  if (bereich === 'MANNSCHAFT' && s.mannschaften) return true;
  if (bereich === 'JUGEND' && s.jugend) return true;
  return bereich === 'MANNSCHAFT' && gruppen.some((g) => s.mfGruppen.includes(g));
}

/** Bereiche, die die Sicht überhaupt hat (für den Umschalter) */
export function rmBereiche(s: RmSicht): RmBereich[] {
  if (s.alle) return ['MANNSCHAFT', 'JUGEND', 'VEREIN'];
  return [...(s.mannschaften || s.mfGruppen.length ? ['MANNSCHAFT' as const] : []), ...(s.jugend ? ['JUGEND' as const] : [])];
}

/**
 * Wie viele werden gebraucht? „Ziel Teilnehmer“ des Termins, sonst beim Medenspiel die Mannschaftsgröße (4er/6er, unbekannt = 6),
 * sonst „max. Teilnehmer“; null = kein Maßstab
 */
export function rmBedarf(t: { ziel_teilnehmer: number | null; medenspiel: boolean; format: string | null; max_teilnehmer: number | null }): number | null {
  if (t.ziel_teilnehmer) return t.ziel_teilnehmer;
  if (t.medenspiel) return t.format === '4er' ? 4 : 6;
  return t.max_teilnehmer ?? null;
}

/** Anteil in Prozent (gerundet), null ohne Grundmenge */
export const rmQuote = (teil: number, ganz: number): number | null => (ganz > 0 ? Math.round((teil / ganz) * 100) : null);

/** Ampel eines Termins: zu wenige Zusagen (Personen samt Begleitung) gegenüber dem Bedarf */
export function rmZuWenig(t: { bedarf: number | null; zusagen: number; begleitung: number; abgesagt: boolean }): boolean {
  return !t.abgesagt && t.bedarf != null && t.zusagen + t.begleitung < t.bedarf;
}

/** Ersatzvorschlag: zuerst „Als Ersatz“, dann „Vielleicht“, dann ohne Rückmeldung – je nach LK (beste zuerst), dann Name */
const ERSATZ_RANG: Record<string, number> = { ERSATZ: 0, VIELLEICHT: 1, OFFEN: 2 };
export function rmErsatzReihenfolge<T extends { status: RmStatus | null; lk: number | null; name: string }>(l: T[]): T[] {
  return l.filter((x) => x.status !== 'ZUSAGE' && x.status !== 'ABSAGE' && x.status !== 'WARTELISTE')
    .sort((a, b) => ERSATZ_RANG[a.status ?? 'OFFEN'] - ERSATZ_RANG[b.status ?? 'OFFEN'] || (a.lk ?? 99) - (b.lk ?? 99) || a.name.localeCompare(b.name, 'de'));
}

/**
 * Automatische Erinnerung fällig? Eingeschaltet, Termin offen (nicht abgesagt, Anmeldung möglich, Anmeldeschluss nicht vorbei),
 * Beginn innerhalb der eingestellten Tage, noch nicht automatisch erinnert; auf Wunsch nur Termine mit Gruppen
 * (Mannschaften, Jugend) – bei Terminen für alle Mitglieder gingen sonst Hunderte Nachrichten hinaus.
 */
export function rmErinnerungFaellig(
  cfg: { auto: boolean; tage: number; nur_gruppen: boolean },
  e: { beginn: string; anmeldung: boolean; abgesagt: boolean; anmeldeschluss: string | null; gruppen: number[]; schonAuto: boolean },
  jetzt = new Date(),
): boolean {
  if (!cfg.auto || !e.anmeldung || e.abgesagt || e.schonAuto) return false;
  if (cfg.nur_gruppen && !e.gruppen.length) return false;
  const beginn = new Date(e.beginn).getTime();
  if (beginn <= jetzt.getTime()) return false;
  if (e.anmeldeschluss && new Date(e.anmeldeschluss).getTime() <= jetzt.getTime()) return false;
  return beginn - jetzt.getTime() <= cfg.tage * 86_400_000;
}

/** Saison für den Zeitraum: Sommer 1.4.–30.9., Winter 1.10.–31.3. (zählt zum Jahr, in dem er beginnt) */
export interface RmSaison { key: string; text: string; von: string; bis: string }
export function rmSaison(jahr: number, winter: boolean): RmSaison {
  return winter
    ? { key: `W${jahr}`, text: `Winter ${jahr}/${String(jahr + 1).slice(2)}`, von: `${jahr}-10-01`, bis: `${jahr + 1}-03-31` }
    : { key: `S${jahr}`, text: `Sommer ${jahr}`, von: `${jahr}-04-01`, bis: `${jahr}-09-30` };
}
/** laufende Saison zum Tag (YYYY-MM-DD) und die Saisons drumherum (nächste, laufende, drei frühere) */
export function rmSaisons(heute: string): { aktuell: RmSaison; liste: RmSaison[] } {
  const j = Number(heute.slice(0, 4)), m = Number(heute.slice(5, 7));
  const winter = m >= 10 || m <= 3;
  const start = { j: winter && m <= 3 ? j - 1 : j, w: winter };
  const schritt = (s: { j: number; w: boolean }, d: number) => {
    let x = s;
    for (let i = 0; i < Math.abs(d); i++) x = d > 0 ? (x.w ? { j: x.j + 1, w: false } : { j: x.j, w: true }) : (x.w ? { j: x.j, w: false } : { j: x.j - 1, w: true });
    return x;
  };
  const liste = [1, 0, -1, -2, -3].map((d) => { const s = schritt(start, d); return rmSaison(s.j, s.w); });
  return { aktuell: liste[1], liste };
}
