/**
 * Anmeldeprotokoll und Sperren nach Fehlversuchen – in der Datenbank (core.anmeldungen, Sicherheitsprüfung 21.12.2026).
 *
 * Bis dahin zählte das Portal Fehlversuche nur im Speicher: Ein Neustart des Containers hob jede Sperre auf, und ein
 * dauerhaftes Protokoll gab es nicht. Jetzt steht jeder Versuch (Erfolg, falsches Kennwort, unbekanntes Konto, falscher
 * Code, Sperre) mit Adresse und Browser in core.anmeldungen; die Sperren zählen dieselben Zeilen im Zeitfenster.
 *
 * Gezählt wird wie bisher (routes/auth.ts): je Konto und Adresse, je Adresse über alle Konten, Codes der Zwei-Faktor-
 * Anmeldung je Adresse. Ein Erfolg setzt die Zählung je Konto und Adresse zurück. Einträge älter als ein Jahr fallen weg.
 */
import type { FastifyRequest } from 'fastify';
import { sql } from './db.js';

export type Ergebnis = 'OK' | 'NOTFALLCODE' | 'FALSCH' | 'UNBEKANNT' | 'GESPERRT' | 'CODE_FALSCH'
  | 'ABMELDUNG' | 'INAKTIV' | 'WECHSEL' | 'UEBERALL_ABGEMELDET';

export const ERGEBNIS_TEXT: Record<Ergebnis, string> = {
  OK: 'Angemeldet', NOTFALLCODE: 'Angemeldet mit Notfallcode', FALSCH: 'Kennwort falsch', UNBEKANNT: 'Konto unbekannt',
  GESPERRT: 'Gesperrt (zu viele Fehlversuche)', CODE_FALSCH: 'Code falsch', ABMELDUNG: 'Abgemeldet',
  INAKTIV: 'Abgemeldet wegen Inaktivität', WECHSEL: 'Benutzer gewechselt', UEBERALL_ABGEMELDET: 'Überall abgemeldet',
};

/** Fehlversuche zählen diese Ergebnisse */
const FEHLER = ['FALSCH', 'UNBEKANNT'];

export const FENSTER_MINUTEN = 15;
export const AUFBEWAHRUNG_TAGE = 365;

/** Eintrag ins Protokoll; Fehler beim Schreiben dürfen die Anmeldung nie verhindern */
export async function protokollieren(req: FastifyRequest, e: { konto: string; ergebnis: Ergebnis; userId?: string | null; info?: string | null }): Promise<void> {
  try {
    await sql`insert into core.anmeldungen (konto, user_id, ip, user_agent, ergebnis, info)
              values (${e.konto.toLowerCase().slice(0, 200)}, ${e.userId ?? null}, ${req.ip}, ${String(req.headers['user-agent'] ?? '').slice(0, 300) || null},
                      ${e.ergebnis}, ${e.info ?? null})`;
  } catch (err) { req.log.warn(err, 'Anmeldeprotokoll'); }
}

/** Fehlversuche mit diesem Konto von dieser Adresse im Zeitfenster – nach dem letzten Erfolg */
export async function fehlversucheKonto(konto: string, ip: string): Promise<number> {
  const [r] = await sql`
    select count(*)::int as n from core.anmeldungen
     where konto = ${konto.toLowerCase()} and ip = ${ip} and ergebnis = any(${FEHLER})
       and zeit > now() - make_interval(mins => ${FENSTER_MINUTEN})
       and zeit > coalesce((select max(zeit) from core.anmeldungen
                             where konto = ${konto.toLowerCase()} and ip = ${ip} and ergebnis in ('OK', 'NOTFALLCODE')), '-infinity')`;
  return r.n as number;
}

/** Fehlversuche von dieser Adresse über alle Konten (bzw. falsche Codes) im Zeitfenster */
export async function fehlversucheAdresse(ip: string, art: 'kennwort' | 'code'): Promise<number> {
  const welche = art === 'code' ? ['CODE_FALSCH'] : FEHLER;
  const [r] = await sql`
    select count(*)::int as n from core.anmeldungen
     where ip = ${ip} and ergebnis = any(${welche}) and zeit > now() - make_interval(mins => ${FENSTER_MINUTEN})`;
  return r.n as number;
}

/** alte Einträge entfernen (bei jeder erfolgreichen Anmeldung, höchstens einmal je Stunde) */
let aufgeraeumt = 0;
export async function protokollAufraeumen(): Promise<void> {
  if (Date.now() - aufgeraeumt < 3600_000) return;
  aufgeraeumt = Date.now();
  await sql`delete from core.anmeldungen where zeit < now() - make_interval(days => ${AUFBEWAHRUNG_TAGE})`;
}
