/**
 * Rundschreiben: Veranstaltungen aus dem Vereinskalender verlinken. Im Entwurf wählt man bis zu VERANSTALTUNGEN_MAX
 * Veranstaltungen (eigener Abschnitt wie die Empfänger); die Mail zeigt je Veranstaltung Titel, Termin, Ort und einen
 * Knopf, der das Mitglied direkt zur Veranstaltung im Vereinskalender führt – derselbe Link wie bei der Einladung aus
 * dem Kalender (veranstaltungLink). Wer nicht angemeldet ist, landet nach der Anmeldung dort (Anmeldeziel).
 *
 * Die Angaben werden bei jeder Vorschau und beim Versand frisch aus dem Kalender gelesen: Verschiebt jemand den Termin,
 * stimmt die Mail trotzdem. Eine gelöschte Veranstaltung fällt still heraus, eine abgesagte erscheint als „abgesagt“.
 */
import { type Db } from '../verein.js';
import { terminText, veranstaltungLink } from '../kalender/einladung.js';

/** höchstens so viele Veranstaltungen je Rundschreiben */
export const VERANSTALTUNGEN_MAX = 5;

/** eine verlinkte Veranstaltung, wie sie in Mail, Vorschau und Entwurf erscheint */
export interface Karte {
  id: number; titel: string; termin: string; ort: string | null; kategorie: string;
  abgesagt: boolean; vorbei: boolean; anmeldung: boolean;
  /** Gruppen, für die die Veranstaltung gilt (leer = alle Mitglieder) – nur Mitglieder dieser Gruppen sehen sie im Kalender */
  gruppen: string[];
  /** Adresse im Portal; null ohne eingerichtete Portal-Adresse */
  link: string | null;
}

/** Ids bereinigen: positiv, ohne Doppelte, Reihenfolge bleibt */
export const idsAus = (x: unknown): number[] =>
  [...new Set((Array.isArray(x) ? x : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, VERANSTALTUNGEN_MAX);

async function gruppenNamen(db: Db): Promise<Map<number, string>> {
  const g = await db`select id, name from tco.kal_gruppen`;
  return new Map(g.map((r) => [Number(r.id), r.name as string]));
}

/** Karten zu den gewählten Ids in der gewählten Reihenfolge; gelöschte Veranstaltungen fehlen */
export async function kartenLesen(db: Db, ids: number[], portal: string | null, jetzt = new Date()): Promise<Karte[]> {
  if (!ids.length) return [];
  const rows = await db`select id, titel, ort, kategorie, beginn::text as beginn, ende::text as ende, ganztags, anmeldung, abgesagt, gruppen
                          from tco.kal_events where id = any(${ids}::int[])`;
  const namen = await gruppenNamen(db);
  const nachId = new Map(rows.map((r) => [Number(r.id), r]));
  return ids.flatMap((id) => {
    const r = nachId.get(id);
    if (!r) return [];
    const e = { beginn: new Date(r.beginn as string).toISOString(), ende: r.ende ? new Date(r.ende as string).toISOString() : null, ganztags: !!r.ganztags };
    return [{
      id, titel: r.titel as string, termin: terminText(e), ort: (r.ort as string | null) || null, kategorie: r.kategorie as string,
      abgesagt: !!r.abgesagt, vorbei: new Date(e.ende ?? e.beginn) < jetzt, anmeldung: !!r.anmeldung,
      gruppen: ((r.gruppen as number[] | null) ?? []).map((g) => namen.get(Number(g)) ?? `Gruppe ${g}`),
      link: portal ? veranstaltungLink(portal, id) : null,
    }];
  });
}

/** Veranstaltungen, die sich im Entwurf wählen lassen: ab gestern, die nächsten 18 Monate, nicht abgesagt */
export async function waehlbarLesen(db: Db): Promise<Omit<Karte, 'link' | 'vorbei'>[]> {
  const rows = await db`select id, titel, ort, kategorie, beginn::text as beginn, ende::text as ende, ganztags, anmeldung, abgesagt, gruppen
                          from tco.kal_events
                         where not abgesagt and coalesce(ende, beginn) >= now() - interval '1 day' and beginn < now() + interval '18 months'
                         order by beginn, id limit 500`;
  const namen = await gruppenNamen(db);
  return rows.map((r) => ({
    id: Number(r.id), titel: r.titel as string, ort: (r.ort as string | null) || null, kategorie: r.kategorie as string,
    termin: terminText({ beginn: new Date(r.beginn as string).toISOString(), ende: r.ende ? new Date(r.ende as string).toISOString() : null, ganztags: !!r.ganztags }),
    abgesagt: false, anmeldung: !!r.anmeldung,
    gruppen: ((r.gruppen as number[] | null) ?? []).map((g) => namen.get(Number(g)) ?? `Gruppe ${g}`),
  }));
}
