import { sql } from '../db.js';

/**
 * Persönliche Benachrichtigungen (BI B3, 09.12.2026): Meldung an genau einen Benutzer, sichtbar nur im Portal unter der
 * Glocke „Was ist neu“ (web/src/hilfe.ts, art 'persoenlich'). Keine Mail und kein Push.
 * schluessel = Anlass (z. B. 'cockpit-alarm:12'). Derselbe Anlass erneuert den Eintrag; er ist dann wieder ungelesen,
 * weil der Lese-Schlüssel den Zeitpunkt enthält (lesSchluessel).
 * Beschreibung: docs/portal/hilfe-und-neuigkeiten.md
 */
export interface Benachrichtigung { schluessel: string; titel: string; text?: string; pfad?: string }

/** so lange bleibt eine Meldung unter der Glocke */
export const BENACHRICHTIGUNG_TAGE = 60;

export async function benachrichtigen(userId: string, b: Benachrichtigung): Promise<void> {
  await sql`insert into core.benachrichtigungen (user_id, schluessel, titel, text, pfad)
            values (${userId}, ${b.schluessel}, ${b.titel.slice(0, 200)}, ${(b.text ?? '').slice(0, 2000)}, ${b.pfad ?? ''})
            on conflict (user_id, schluessel) do update
              set titel = excluded.titel, text = excluded.text, pfad = excluded.pfad, erzeugt = now()`;
}

/** Meldungen eines Benutzers der letzten BENACHRICHTIGUNG_TAGE Tage, neueste zuerst; alte werden dabei gelöscht */
export async function benachrichtigungenLesen(userId: string) {
  await sql`delete from core.benachrichtigungen where user_id = ${userId} and erzeugt < now() - make_interval(days => ${BENACHRICHTIGUNG_TAGE})`;
  const rows = await sql`select id, titel, text, pfad, to_char(erzeugt at time zone 'Europe/Berlin', 'YYYY-MM-DD') as datum,
                                (extract(epoch from erzeugt) * 1000)::bigint as stempel
                           from core.benachrichtigungen where user_id = ${userId} order by erzeugt desc limit 100`;
  return rows.map((r) => ({
    id: Number(r.id), titel: r.titel as string, text: r.text as string, pfad: r.pfad as string, datum: r.datum as string,
    schluessel: `pers:${r.id}:${r.stempel}`,
  }));
}
