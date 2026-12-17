/**
 * Sicht „Mein Ressort“ (Zusammenspiel, Punkt 4): alles, was zu einem Ressort gehört, auf einem Blick – offene Themen,
 * offene Aufgaben dieser Themen, die Projekte dieser Themen und die Checklisten des Ressorts. Das Ressort hängt am Thema
 * (und an der Checkliste); Aufgaben und Projekte erben es darüber. Es wird nichts Neues gespeichert.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { STATUS_TEXT, type ProjektStatus } from '../haushalt/projekt.js';
import { projektAus, type ProjektKurz } from './projekt-typ.js';
import { ressortsLesen, type Ressort } from './ressorts.js';
import { schritteLesen, type Schritt } from './schritte.js';
import { themenLesen, type Thema } from './themen.js';

export interface RessortSicht {
  ressort: Ressort;
  themen: Thema[]; aufgaben: Schritt[];
  projekte: (ProjektKurz & { status_text: string; themen: number })[];
  /** Checklisten des Ressorts mit dem nächsten Termin (Veranstaltung oder Datum) bzw. dem jährlichen Stichtag (MM-TT) */
  checklisten: { id: number; titel: string; naechster: string | null; jaehrlich: string | null }[];
  zahlen: { themen: number; aufgaben: number; ueberfaellig: number; projekte: number; checklisten: number };
}

/** Ressorts, in denen das Mitglied zuständig ist oder vertritt (für „Mein Ressort“) */
export const meineRessorts = (ressorts: Ressort[], adrnr: string | null | undefined): number[] =>
  (adrnr ? ressorts.filter((r) => r.aktiv && (r.adrnr === adrnr || r.vertretung_adrnr === adrnr)).map((r) => r.id) : []);

export async function ressortSicht(db: Db, id: number, userId: string | null, stichtag: string): Promise<RessortSicht> {
  const ressort = (await ressortsLesen(db, { alle: true, stichtag })).find((r) => r.id === id);
  if (!ressort) throw new BusinessError('Das Ressort gibt es nicht (mehr).', 404);
  const themen = (await themenLesen(db, { offen: true, userId, stichtag })).filter((t) => t.ressort?.id === id);
  const aufgaben = await schritteLesen(db, { ressortId: id, offen: true, stichtag });
  const pj = await db`
    select pj.id as pj_id, pj.projektnr as pj_nr, pj.bezeichnung as pj_bez, pj.status as pj_status, count(*)::int as themen
      from tco.vs_themen th join tco.hh_projekt pj on pj.id = th.projekt_id
     where th.ressort_id = ${id} and pj.status not in ('ABGELEHNT', 'ABGESCHLOSSEN')
     group by pj.id order by pj.beginn desc, pj.bezeichnung`;
  const cl = await db`
    select c.id, c.titel, c.jaehrlich,
           (select min(coalesce((e.beginn at time zone 'Europe/Berlin')::date, b.termin)) from tco.cl_bezuege b left join tco.kal_events e on e.id = b.event_id
             where b.checkliste_id = c.id and b.adrnr is null and coalesce((e.beginn at time zone 'Europe/Berlin')::date, b.termin) >= ${stichtag}::date)::text as naechster
      from tco.cl_checklisten c where c.ressort_id = ${id} order by lower(c.titel), c.id`;
  const projekte = pj.map((r) => ({ ...projektAus(r)!, status_text: STATUS_TEXT[r.pj_status as ProjektStatus] ?? (r.pj_status as string), themen: Number(r.themen) }));
  const checklisten = cl.map((r) => ({ id: Number(r.id), titel: r.titel as string, naechster: (r.naechster as string) ?? null, jaehrlich: (r.jaehrlich as string) ?? null }));
  return {
    ressort, themen, aufgaben, projekte, checklisten,
    zahlen: { themen: themen.length, aufgaben: aufgaben.length, ueberfaellig: aufgaben.filter((a) => a.frist === 'UEBERFAELLIG').length, projekte: projekte.length, checklisten: checklisten.length },
  };
}
