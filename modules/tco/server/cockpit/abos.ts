/**
 * Abos und Alarme zu Cockpits (BI-Stufe B3, 09.12.2026) – die Regeln ohne Datenbank (server/test/tco_cockpit_abos_logik.test.ts).
 *
 *  - Abo: Ein Benutzer abonniert ein Cockpit wöchentlich (montags) oder monatlich (am 1.). Er bekommt eine persönliche
 *    Meldung unter der Glocke mit den Kennzahlen des Cockpits – berechnet mit seinen Rechten, wie wenn er es öffnet.
 *  - Alarm: auf eine Kennzahl eines Cockpits, „über“ oder „unter“ einer Schwelle. Gemeldet wird beim Überschreiten
 *    (Wechsel von „nicht erfüllt“ nach „erfüllt“), nicht jeden Tag erneut. Fällt der Wert zurück, ist der Alarm wieder scharf.
 *  - Nur im Portal (Glocke „Was ist neu“), keine Mail und kein Push (Entscheidung Torsten 09.12.2026).
 * Der tägliche Job „tco.cockpit.abos“ (jobs.ts) prüft alles; Ablauf in abolauf.ts.
 */

export type AboArt = 'ABO' | 'ALARM';
export type Rhythmus = 'WOCHE' | 'MONAT';
export type Bedingung = 'UEBER' | 'UNTER';

export const RHYTHMUS_TEXT: Record<Rhythmus, string> = { WOCHE: 'wöchentlich (montags)', MONAT: 'monatlich (am 1.)' };
export const BEDINGUNG_TEXT: Record<Bedingung, string> = { UEBER: 'über', UNTER: 'unter' };
/** so viele Abos und Alarme darf ein Benutzer haben */
export const MAX_JE_BENUTZER = 50;

/** Zahl aus einem angezeigten Kennzahlwert („1.234,5“, „-12 %“, „3,4 T€“) – null, wenn keiner drinsteht („–“, „k. A.“) */
export function zahlAus(text: string | number | null | undefined): number | null {
  if (typeof text === 'number') return Number.isFinite(text) ? text : null;
  if (!text) return null;
  const m = /[-−–]?\s*\d[\d.]*(?:,\d+)?/.exec(String(text).replace(/ /g, ' '));
  if (!m) return null;
  const roh = m[0].replace(/\s/g, '');
  const negativ = /^[-−–]/.test(roh);
  const z = Number(roh.replace(/^[-−–]/, '').replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(z)) return null;
  return negativ ? -z : z;
}

export function alarmErfuellt(wert: number, bedingung: Bedingung, schwelle: number): boolean {
  return bedingung === 'UEBER' ? wert > schwelle : wert < schwelle;
}

/** Melden nur beim Wechsel auf „erfüllt“ (vorher nicht erfüllt oder noch nie geprüft) */
export function alarmMelden(vorher: boolean | null, jetzt: boolean): boolean {
  return jetzt && vorher !== true;
}

/** Montag der Woche eines Datums (JJJJ-MM-TT) */
export function wochenAnfang(tag: string): string {
  const d = new Date(`${tag}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/**
 * Abo fällig? Einmal je Woche ab Montag bzw. je Monat ab dem 1. – ein neues Abo meldet sich beim nächsten Lauf. Fällt ein
 * Lauf aus (Server aus), kommt die Meldung beim nächsten Lauf derselben Woche bzw. desselben Monats nach.
 */
export function aboFaellig(rhythmus: Rhythmus, heute: string, letzte: string | null): boolean {
  const ab = rhythmus === 'WOCHE' ? wochenAnfang(heute) : `${heute.slice(0, 7)}-01`;
  return !letzte || letzte < ab;
}

/** Text der Abo-Meldung: je Kennzahl eine Zeile, höchstens max; der Rest steht im Cockpit */
export function aboText(kpis: { titel: string; wert: string; einheit: string }[], hinweise: number, max = 8): string {
  const zeilen = kpis.slice(0, max).map((k) => `${k.titel}: ${k.wert}${k.einheit ? ` ${k.einheit}` : ''}`);
  if (kpis.length > max) zeilen.push(`… und ${kpis.length - max} weitere Kennzahlen im Cockpit`);
  if (!kpis.length) zeilen.push('Dieses Cockpit hat keine Kennzahlen – Diagramme und Tabellen siehst du im Cockpit.');
  if (hinweise) zeilen.push(`${hinweise} Baustein${hinweise === 1 ? '' : 'e'} ohne Berechtigung oder Daten.`);
  return zeilen.join('\n');
}

export const zahlText = (z: number) => z.toLocaleString('de-DE', { maximumFractionDigits: 2 });

export function alarmText(titel: string, wert: string, einheit: string, bedingung: Bedingung, schwelle: number): string {
  return `${titel} ist jetzt ${wert}${einheit ? ` ${einheit}` : ''} – ${BEDINGUNG_TEXT[bedingung]} deiner Schwelle ${zahlText(schwelle)}.`;
}

export const cockpitPfad = (id: number) => `/tco/cockpits?cockpit=${id}`;
