import type { Db } from '../verein.js';
import { runden } from '../format.js';

/**
 * Stand der Online-Zahlungen auf dem Verrechnungskonto für die Anzeige: offen oder ausgeglichen, womit, und die offene Summe.
 * Nur Lesen, ohne die Buchungslogik (fi/onlineposten.ts) – die Buchungsliste (fi/daten.ts) bindet diese Datei ein.
 */
export type OzArt = 'ZAHLUNG' | 'AUSZAHLUNG' | 'ERSTATTUNG';
const cent = (b: number) => Math.round(b * 100);

/** Stand eines Postens auf dem Verrechnungskonto für die Anzeige */
export interface OnlineStand {
  id: number; referenz: string; anbieter: string; art: OzArt;
  /** noch nicht ausgeglichen */ offen: boolean;
  /** FI-Belege der Gegenseite (Auszahlung bzw. Einbuchung) */ gegen: string[];
}

/** Ausgleich je Zeile: Zahlung und Auszahlung, Erstattung und ihr Abzug stehen sich gegenüber; stornierte Buchungen zählen nicht */
export async function onlineStand(db: Db, ozIds: number[]): Promise<Map<string, OnlineStand>> {
  const ids = [...new Set(ozIds)];
  const out = new Map<string, OnlineStand>();
  if (!ids.length) return out;
  const rows = await db`
    select b.internenr, b.konto, b.posnr, b.oz_id, b.oz_art, b.soll::float8 as soll, b.haben::float8 as haben, z.referenz, z.anbieter,
           exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr) as storniert
      from tco.fibuchungen b join tco.oz_zahlungen z on z.id = b.oz_id
     where b.oz_id = any(${ids}::bigint[]) and b.storno_zu is null order by b.internenr`;
  for (const id of ids) {
    const alle = rows.filter((r) => Number(r.oz_id) === id);
    const seite = (r: (typeof rows)[number]) => (r.oz_art === 'ZAHLUNG' || (r.oz_art === 'AUSZAHLUNG' && Number(r.haben) > 0) ? 'zahlung' : 'erstattung');
    const netto = (l: typeof alle) => cent(l.reduce((s, r) => s + Number(r.soll) - Number(r.haben), 0));
    const aktiv = alle.filter((r) => !r.storniert);
    for (const r of alle) {
      const gegenueber = aktiv.filter((x) => seite(x) === seite(r));
      const rest = !!netto(aktiv) && !!netto(gegenueber);
      out.set(`${r.internenr}|${r.konto}|${r.posnr}`, {
        id, referenz: r.referenz as string, anbieter: r.anbieter as string, art: r.oz_art as OzArt, offen: !r.storniert && rest,
        gegen: r.storniert ? [] : [...new Set((rest ? [] : gegenueber).filter((x) => (Number(x.soll) > 0) !== (Number(r.soll) > 0)).map((x) => x.internenr as string))],
      });
    }
  }
  return out;
}

export interface OffeneOnline { anzahl: number; summe: number; seit: string | null }
/** offene Online-Zahlungen eines Kontos insgesamt, unabhängig vom gewählten Zeitraum; null = auf dem Konto gibt es keine Online-Posten */
export async function onlineOffen(db: Db, konto: string): Promise<OffeneOnline | null> {
  const [da] = await db`select 1 from tco.fibuchungen where konto = ${konto} and oz_id is not null limit 1`;
  if (!da) return null;
  const rows = await db`
    select b.oz_id, sum(b.soll - b.haben)::float8 as s, min(b.datum)::text as seit from tco.fibuchungen b
     where b.konto = ${konto} and b.oz_id is not null and b.storno_zu is null and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
     group by b.oz_id having sum(b.soll - b.haben) <> 0`;
  return { anzahl: rows.length, summe: runden(rows.reduce((s, r) => s + Number(r.s), 0)), seit: rows.length ? rows.map((r) => r.seit as string).sort()[0] : null };
}

