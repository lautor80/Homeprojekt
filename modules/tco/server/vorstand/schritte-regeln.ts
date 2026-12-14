import { randomBytes, timingSafeEqual } from 'node:crypto';
import { addTage } from '../format.js';
import { BALD_TAGE, faelligAm } from '../checklisten/logik.js';

/**
 * Themenparkplatz – Checklistenschritte (Aufgaben) und Anmerkungen: reine Regeln ohne Datenbank und ohne Pakete
 * (Test: server/test/tco_vorstand_schritte_regeln.test.ts). Die Datenbankseite steht in schritte.ts und anmerkungen.ts.
 */

export type SchrittStatus = 'OFFEN' | 'IN_ARBEIT' | 'ERLEDIGT' | 'ENTFAELLT';
export type SchrittArt = 'VORSTAND' | 'HELFER' | 'EXTERN';
export type Sichtbarkeit = 'INTERN' | 'GETEILT';
export type AnmerkungArt = 'NOTIZ' | 'SYSTEM' | 'KORREKTUR' | 'RUECKNAHME';
/** Fälligkeit eines offenen Schritts: überfällig, in den nächsten Tagen fällig, sonst keine */
export type SchrittFrist = 'UEBERFAELLIG' | 'BALD' | null;

export const STATUS_TEXT: Record<SchrittStatus, string> = { OFFEN: 'offen', IN_ARBEIT: 'in Arbeit', ERLEDIGT: 'erledigt', ENTFAELLT: 'entfällt' };
export const ART_TEXT: Record<SchrittArt, string> = { VORSTAND: 'Vorstand', HELFER: 'Helfer', EXTERN: 'Extern' };
export const SICHT_TEXT: Record<Sichtbarkeit, string> = { INTERN: 'intern (nur Vorstand)', GETEILT: 'mit Helfern geteilt' };

/** ab so vielen Tagen vor dem Termin gilt ein Schritt als „bald fällig“ (Arbeitsvorrat, Erinnerung) */
export { BALD_TAGE } from '../checklisten/logik.js';
/** so lange gilt ein Link nach dem Termin (bzw. nach heute, wenn kein Termin oder schon vorbei) */
export const LINK_TAGE = 60;
/** höchstens so viele Schritte je Thema */
export const SCHRITTE_MAX = 100;


export const istOffen = (s: SchrittStatus) => s === 'OFFEN' || s === 'IN_ARBEIT';

/** Frist eines Schritts am Stichtag – nur offene Schritte mit Termin haben eine */
export function schrittFrist(s: { status: SchrittStatus; faellig: string | null }, stichtag: string): SchrittFrist {
  if (!istOffen(s.status) || !s.faellig) return null;
  if (s.faellig < stichtag) return 'UEBERFAELLIG';
  return s.faellig <= addTage(stichtag, BALD_TAGE) ? 'BALD' : null;
}

/** Fortschritt eines Themas: erledigt zählt, „entfällt“ fällt aus der Rechnung */
export function fortschritt(l: { status: SchrittStatus; faellig: string | null }[], stichtag: string) {
  const zaehlen = l.filter((s) => s.status !== 'ENTFAELLT');
  return {
    gesamt: zaehlen.length, erledigt: zaehlen.filter((s) => s.status === 'ERLEDIGT').length,
    offen: l.filter((s) => istOffen(s.status)).length, ueberfaellig: l.filter((s) => schrittFrist(s, stichtag) === 'UEBERFAELLIG').length,
  };
}

/** Ende der Gültigkeit des Links: Termin (oder heute, wenn später) plus LINK_TAGE */
export function linkBis(faellig: string | null, heute: string): string {
  return addTage(faellig && faellig > heute ? faellig : heute, LINK_TAGE);
}

/** neuer Link-Schlüssel (URL-sicher, 43 Zeichen) */
export const neuerToken = () => randomBytes(32).toString('base64url');

/** Schlüssel vergleichen, ohne über die Laufzeit etwas zu verraten */
export function tokenGleich(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** öffentlicher Link für den Verantwortlichen (ohne Anmeldung) */
export const aufgabeLink = (portal: string, token: string) => `${portal.replace(/\/+$/, '')}/aufgabe?t=${encodeURIComponent(token)}`;
/** Link auf „Meine Aufgaben“ im Portal (mit Anmeldung) */
export const meineLink = (portal: string, schrittId: number) => `${portal.replace(/\/+$/, '')}/tco/meine-aufgaben?schritt=${schrittId}`;

/** Was der Link noch erlaubt: alles, nur ansehen (Schritt abgeschlossen) oder nichts (abgelaufen) */
export function linkZustand(s: { status: SchrittStatus; token_bis: string | null }, heute: string): 'AKTIV' | 'NUR_LESEN' | 'ABGELAUFEN' {
  if (!s.token_bis || s.token_bis < heute) return 'ABGELAUFEN';
  return istOffen(s.status) ? 'AKTIV' : 'NUR_LESEN';
}

/**
 * Statuswechsel: Wer darf was?
 *  - pflege (Einreicher des Themas oder Recht „Vorstandssitzungen pflegen“): jeder Wechsel
 *  - der Verantwortliche selbst (Portal oder Link): offen ↔ in Arbeit → erledigt; „entfällt“ und Wiederöffnen nur pflege
 */
export function statusErlaubt(von: SchrittStatus, nach: SchrittStatus, rolle: 'PFLEGE' | 'VERANTWORTLICH'): boolean {
  if (von === nach) return false;
  if (rolle === 'PFLEGE') return true;
  return istOffen(von) && (nach === 'OFFEN' || nach === 'IN_ARBEIT' || nach === 'ERLEDIGT');
}

/** Text des Systemeintrags im Verlauf für Änderungen am Schritt (null = nichts Erwähnenswertes) */
export function aenderungText(titel: string, alt: { verantwortlich: string; faellig: string | null; status: SchrittStatus; titel: string },
  neu: { verantwortlich: string; faellig: string | null; status: SchrittStatus; titel: string }): string | null {
  const d = (x: string | null) => (x ? `${x.slice(8, 10)}.${x.slice(5, 7)}.${x.slice(0, 4)}` : 'ohne Termin');
  const teile: string[] = [];
  if (alt.titel !== neu.titel) teile.push(`umbenannt (vorher „${alt.titel}“)`);
  if (alt.verantwortlich !== neu.verantwortlich) teile.push(`verantwortlich: ${alt.verantwortlich} → ${neu.verantwortlich}`);
  if (alt.faellig !== neu.faellig) teile.push(`Termin: ${d(alt.faellig)} → ${d(neu.faellig)}`);
  if (alt.status !== neu.status) teile.push(`Status: ${STATUS_TEXT[alt.status]} → ${STATUS_TEXT[neu.status]}`);
  return teile.length ? `Aufgabe „${titel}“: ${teile.join(' · ')}` : null;
}

/** Name als „Vorname Nachname“ (aus „Nachname, Vorname“) – für E-Mail-Anrede und Vergleiche */
export const anzeigeName = (n: string) => (n.includes(',') ? n.split(',').map((x) => x.trim()).reverse().join(' ') : n.trim());
const normal = (n: string) => anzeigeName(n).toLowerCase().replace(/\s+/g, ' ');

/** Person zu einem Namen aus einer Vorlage suchen (Groß-/Kleinschreibung und Reihenfolge Vor-/Nachname egal) */
export function personZumNamen<T extends { name: string }>(name: string | null | undefined, personen: T[]): T | null {
  if (!name?.trim()) return null;
  const n = normal(name);
  return personen.find((p) => normal(p.name) === n) ?? null;
}

/**
 * Fälligkeit eines Schritts aus einer Checklisten-Vorlage: festes Datum geht vor, sonst Zieldatum minus Tage
 * (14 = zwei Wochen vorher, negativ = danach), ohne beides kein Termin.
 */
export const vorlageFaellig = (s: { tage_vor: number | null; faellig: string | null }, ziel: string): string | null => faelligAm(s, ziel);

/**
 * Gegenrichtung (Schritte eines Themas als Checkliste speichern): Termin → Tage vor dem Zieldatum (negativ = danach),
 * so dass vorlageFaellig daraus beim nächsten Thema wieder den passenden Termin rechnet; ohne Termin keine Angabe.
 */
export function vorlageTageVor(faellig: string | null, ziel: string): number | null {
  if (!faellig) return null;
  return Math.round((Date.parse(`${ziel}T12:00:00Z`) - Date.parse(`${faellig}T12:00:00Z`)) / 86_400_000);
}

/**
 * Sichtbarkeit einer Anmerkung für einen Helfer: nur geteilte – und nur zu seinen Schritten oder zum Thema allgemein.
 * Der Vorstand sieht alles.
 */
export function fuerHelferSichtbar(a: { sichtbarkeit: Sichtbarkeit; schritt_id: number | null }, eigeneSchritte: number[]): boolean {
  return a.sichtbarkeit === 'GETEILT' && (a.schritt_id === null || eigeneSchritte.includes(a.schritt_id));
}

export interface AnmerkungRoh { id: number; art: AnmerkungArt; bezug_id: number | null }
/** zurückgenommene Anmerkungen und die Korrekturen je Anmerkung (für die Anzeige: durchgestrichen bzw. „korrigiert“) */
export function bezuege(l: AnmerkungRoh[]): { zurueckgenommen: Set<number>; korrekturen: Map<number, number[]> } {
  const zurueckgenommen = new Set<number>();
  const korrekturen = new Map<number, number[]>();
  for (const a of l) {
    if (a.bezug_id === null) continue;
    if (a.art === 'RUECKNAHME') zurueckgenommen.add(a.bezug_id);
    if (a.art === 'KORREKTUR') korrekturen.set(a.bezug_id, [...(korrekturen.get(a.bezug_id) ?? []), a.id]);
  }
  return { zurueckgenommen, korrekturen };
}

/**
 * Titel und Beschreibung einer Aufgabe aus dem Text einer Protokollzeile: erste Zeile ohne Formatierungszeichen als Titel
 * (höchstens 200 Zeichen); der ganze Text als Beschreibung, wenn er mehr enthält als der Titel.
 */
export function aufgabeTitel(text: string): { titel: string; beschreibung: string | null } {
  const klar = (t: string) => t.replace(/\{\/?(rot|orange|gruen|blau)\}/g, '').replace(/==|\*\*|~~|__/g, '').replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  const zeilen = text.split(/\r?\n/).map((z) => z.trim()).filter(Boolean);
  const erste = klar(zeilen[0] ?? '') || 'Aufgabe';
  const titel = erste.length > 200 ? `${erste.slice(0, 199)}…` : erste;
  return { titel, beschreibung: zeilen.length > 1 || erste.length > 200 ? text.trim() : null };
}

/** Erste Person aus „Jan Weißing, Christian Kasper“ bzw. „Jan Weißing und Christian Kasper“ */
export function ersterName(v: string | null | undefined): string | null {
  const t = (v ?? '').split(/[,;/]|\s+und\s+|\s*&\s*/)[0]?.replace(/\s+/g, ' ').trim();
  return t || null;
}

/** Woher eine Aufgabe kommt – für die eine Aufgabenliste (Spalte „Herkunft“, filter- und gruppierbar) */
export type HerkunftArt = 'SITZUNG' | 'PROJEKT' | 'CHECKLISTE' | 'FREI' | 'THEMA';
export const HERKUNFT_TEXT: Record<HerkunftArt, string> = { SITZUNG: 'Sitzung', PROJEKT: 'Projekt', CHECKLISTE: 'Checkliste', FREI: 'Ohne Thema', THEMA: 'Thema' };
export function herkunftVon(s: { sitzung: boolean; nur_projekt: boolean; nur_checkliste: boolean; checkliste: boolean }): HerkunftArt {
  if (s.sitzung) return 'SITZUNG';
  if (s.nur_projekt) return 'PROJEKT';
  if (s.checkliste) return 'CHECKLISTE';
  return s.nur_checkliste ? 'FREI' : 'THEMA';
}
