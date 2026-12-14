/** Weg-Leiste: Daten für die Stationen aus Thema bzw. Projekt zusammentragen (Regeln in weg-regeln.ts) */
import type { Db } from '../verein.js';
import { STATUS_TEXT, type ProjektStatus } from '../haushalt/projekt.js';
import { beschlussNr, sitzungNr } from './regeln.js';
import { wegBauen, type WegEingabe, type WegStation } from './weg-regeln.js';

/** jüngster Beschluss zum Thema: an seinen Tagesordnungspunkten (auch frühere derselben Kette) oder im Umlauf */
async function beschlussZumThema(db: Db, themaId: number): Promise<WegEingabe['beschluss']> {
  const [r] = await db`
    select x.nr_jahr, x.nr_lfd, x.ergebnis, x.id from tco.vs_themen th
      join tco.vs_tops t on t.id = th.top_id or (th.kette is not null and coalesce(t.kette, t.id) = th.kette)
      join tco.vs_eintraege x on x.top_id = t.id and x.art = 'BESCHLUSS'
     where th.id = ${themaId}
    union all
    select u.nr_jahr, u.nr_lfd, 'ANGENOMMEN', 2147483647 from tco.vs_umlauf u where u.thema_id = ${themaId} and u.status = 'ANGENOMMEN'
     order by 4 desc limit 1`;
  return r ? { nr: r.nr_lfd ? beschlussNr(Number(r.nr_jahr), Number(r.nr_lfd)) : null, ergebnis: (r.ergebnis as 'ANGENOMMEN' | 'ABGELEHNT' | null) ?? null } : null;
}

async function themaDaten(db: Db, themaId: number) {
  const [r] = await db`
    select th.id, th.erstellt_am, th.abgeschlossen_am, th.projekt_id, t.status as top_status, t.pos as top_pos, s.id as s_id, s.jahr, s.lfd, s.reihe,
           (select count(*) from tco.vs_tops o where o.sitzung_id = t.sitzung_id and o.pos <= t.pos)::int as top_nr,
           ul.status as u_status, ul.nr_jahr as u_jahr, ul.nr_lfd as u_lfd, ul.frist::text as u_frist,
           (select count(*) filter (where a.status <> 'ENTFAELLT') from tco.vs_schritte a where a.thema_id = th.id)::int as gesamt,
           (select count(*) filter (where a.status = 'ERLEDIGT') from tco.vs_schritte a where a.thema_id = th.id)::int as erledigt
      from tco.vs_themen th left join tco.vs_tops t on t.id = th.top_id
      left join tco.vs_sitzungen s on s.id = coalesce(t.sitzung_id, th.zuletzt_sitzung_id)
      left join lateral (select u.status, u.nr_jahr, u.nr_lfd, u.frist from tco.vs_umlauf u where u.thema_id = th.id order by u.id desc limit 1) ul on true
     where th.id = ${themaId}`;
  return r ?? null;
}
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);

async function projektKurz(db: Db, id: number | null): Promise<WegEingabe['projekt']> {
  if (!id) return null;
  const [p] = await db`select id, projektnr, bezeichnung, status from tco.hh_projekt where id = ${id}`;
  return p ? { id: Number(p.id), nr: (p.projektnr as string) ?? null, bezeichnung: p.bezeichnung as string, status: p.status as string, status_text: STATUS_TEXT[p.status as ProjektStatus] ?? (p.status as string) } : null;
}

function eingabeAus(r: Record<string, unknown>): Pick<WegEingabe, 'thema' | 'sitzung' | 'umlauf'> {
  return {
    thema: { id: Number(r.id), eingereicht: iso(r.erstellt_am), abgeschlossen: r.abgeschlossen_am ? iso(r.abgeschlossen_am) : null },
    sitzung: r.s_id ? { id: Number(r.s_id), nr: sitzungNr(Number(r.jahr), Number(r.lfd), r.reihe as string), top_nr: r.top_status ? Number(r.top_nr) : null,
      besprochen: !r.top_status || r.top_status === 'ERLEDIGT' } : null,
    umlauf: r.u_status ? { status: r.u_status as string, nr: r.u_lfd ? beschlussNr(Number(r.u_jahr), Number(r.u_lfd)) : null, frist: r.u_frist as string } : null,
  };
}

/** Weg eines Themas (mit seinem Projekt, falls verbunden) */
export async function wegZumThema(db: Db, themaId: number): Promise<WegStation[]> {
  const r = await themaDaten(db, themaId);
  if (!r) return [];
  return wegBauen({ ...eingabeAus(r), beschluss: await beschlussZumThema(db, themaId), projekt: await projektKurz(db, r.projekt_id as number | null),
    aufgaben: { gesamt: Number(r.gesamt), erledigt: Number(r.erledigt) } });
}

/** Weg eines Projekts: über sein jüngstes Thema im Vorstand (ohne das Projektthema); Aufgaben = alle Vorgänge des Projekts */
export async function wegZumProjekt(db: Db, projektId: number): Promise<WegStation[]> {
  const [t] = await db`
    select th.id from tco.vs_themen th left join tco.vs_tops o on o.id = th.top_id
     where th.projekt_id = ${projektId} and not th.nur_projekt and th.zusammengefuehrt_in is null
     order by (exists (select 1 from tco.vs_eintraege x where x.top_id = o.id and x.art = 'BESCHLUSS')) desc, th.id desc limit 1`;
  const r = t ? await themaDaten(db, Number(t.id)) : null;
  const [a] = await db`select count(*) filter (where status <> 'ENTFAELLT')::int as gesamt, count(*) filter (where status = 'ERLEDIGT')::int as erledigt from tco.vs_schritte where projekt_id = ${projektId}`;
  return wegBauen({ ...(r ? eingabeAus(r) : { thema: null, sitzung: null, umlauf: null }), beschluss: t ? await beschlussZumThema(db, Number(t.id)) : null,
    projekt: await projektKurz(db, projektId), aufgaben: { gesamt: Number(a.gesamt), erledigt: Number(a.erledigt) } });
}
