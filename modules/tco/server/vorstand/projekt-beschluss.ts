/**
 * Beschluss wirkt auf das Projekt (Zusammenspiel, Punkt 3): Beschlüsse zu einem Projekt sind die Beschlüsse an den
 * Tagesordnungspunkten seiner Themen (auch frühere Behandlungen derselben Kette) und die Umlaufbeschlüsse dieser Themen.
 * Ist das Projekt noch „beantragt“ und gibt es einen Beschluss, der jünger ist als der Antrag, steht die Entscheidung aus:
 * Das Portal fragt dann (in der Sitzung am Punkt, im Thema, im Projekt), ob das Projekt genehmigt, abgelehnt oder
 * zurückgestellt wird – nie automatisch, denn Beschlüsse sind oft bedingt oder betreffen nur einen Teil.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { dat } from '../format.js';
import { beschlussNr, sitzungNr } from './regeln.js';

export interface ProjektBeschluss {
  art: 'SITZUNG' | 'UMLAUF';
  /** SITZUNG: Eintrag (vs_eintraege), UMLAUF: Umlaufbeschluss (vs_umlauf) */
  id: number; nr: string | null; text: string; ergebnis: 'ANGENOMMEN' | 'ABGELEHNT' | null; datum: string;
  ja: number | null; nein: number | null; enthaltung: number | null;
  sitzung: { id: number; nr: string } | null; thema_id: number;
  /** nach dem Antrag gefasst (Stand „beantragt“) – darauf kann die Entscheidung beruhen */
  neu: boolean;
}
export interface ProjektEntscheidung { projekt_id: number; beschluss: ProjektBeschluss; vorschlag: 'GENEHMIGT' | 'ABGELEHNT' }

/** Beschlüsse je Projekt, neueste zuerst. Ein im Umlauf gefasster Beschluss steht nur einmal da (nicht noch als Übertrag im Protokoll). */
export async function beschluesseJeProjekt(db: Db, projektIds: number[]): Promise<Map<number, ProjektBeschluss[]>> {
  const out = new Map<number, ProjektBeschluss[]>();
  if (!projektIds.length) return out;
  const rows = await db`
    select 'UMLAUF' as art, u.id, u.nr_jahr, u.nr_lfd, u.text, case when u.status = 'ANGENOMMEN' then 'ANGENOMMEN' end as ergebnis,
           u.ja, u.nein, u.enthaltung, (u.abgeschlossen_am at time zone 'Europe/Berlin')::date::text as datum, u.abgeschlossen_am as zeit,
           null::int as s_id, null::int as s_jahr, null::int as s_lfd, null::text as s_reihe, th.id as thema_id, th.projekt_id, pj.status_am, pj.status
      from tco.vs_umlauf u join tco.vs_themen th on th.id = u.thema_id join tco.hh_projekt pj on pj.id = th.projekt_id
     where th.projekt_id = any(${projektIds}::int[]) and u.status = 'ANGENOMMEN'
    union all
    select 'SITZUNG', x.id, x.nr_jahr, x.nr_lfd, x.text, x.ergebnis, x.ja, x.nein, x.enthaltung,
           coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum)::text,
           coalesce(x.erstellt_am, coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum)::timestamp at time zone 'Europe/Berlin' + interval '23 hours'),
           s.id, s.jahr, s.lfd, s.reihe, th.id, th.projekt_id, pj.status_am, pj.status
      from tco.vs_themen th join tco.hh_projekt pj on pj.id = th.projekt_id
      join tco.vs_tops t on t.id = th.top_id or (th.kette is not null and coalesce(t.kette, t.id) = th.kette)
      join tco.vs_eintraege x on x.top_id = t.id and x.art = 'BESCHLUSS'
      join tco.vs_sitzungen s on s.id = t.sitzung_id left join tco.kal_events e on e.id = s.event_id
     where th.projekt_id = any(${projektIds}::int[])
     order by 11 desc, 2 desc`;
  const umlaufNr = new Set(rows.filter((r) => r.art === 'UMLAUF' && r.nr_lfd).map((r) => `${r.projekt_id}:${r.nr_jahr}/${r.nr_lfd}`));
  const gesehen = new Set<string>();
  for (const r of rows) {
    const pid = Number(r.projekt_id);
    // Übertrag eines Umlaufbeschlusses ins nächste Protokoll trägt dieselbe Nummer
    if (r.art === 'SITZUNG' && r.nr_lfd && umlaufNr.has(`${pid}:${r.nr_jahr}/${r.nr_lfd}`)) continue;
    const key = `${pid}:${r.art}:${r.id}`;
    if (gesehen.has(key)) continue;
    gesehen.add(key);
    const l = out.get(pid) ?? [];
    l.push({
      art: r.art as ProjektBeschluss['art'], id: Number(r.id), nr: r.nr_lfd ? beschlussNr(Number(r.nr_jahr), Number(r.nr_lfd)) : null, text: r.text as string,
      ergebnis: (r.ergebnis as ProjektBeschluss['ergebnis']) ?? null, datum: r.datum as string,
      ja: (r.ja as number) ?? null, nein: (r.nein as number) ?? null, enthaltung: (r.enthaltung as number) ?? null,
      sitzung: r.s_id ? { id: Number(r.s_id), nr: sitzungNr(Number(r.s_jahr), Number(r.s_lfd), r.s_reihe as string) } : null, thema_id: Number(r.thema_id),
      neu: r.status === 'BEANTRAGT' && !!r.ergebnis && new Date(r.zeit as string) >= new Date(r.status_am as string),
    });
    out.set(pid, l);
  }
  return out;
}

/** Ausstehende Entscheidung je Projekt: beantragt und ein jüngerer Beschluss liegt vor (der neueste zählt) */
export async function offeneEntscheidungen(db: Db, projektIds: number[]): Promise<Map<number, ProjektEntscheidung>> {
  const out = new Map<number, ProjektEntscheidung>();
  for (const [pid, l] of await beschluesseJeProjekt(db, [...new Set(projektIds)])) {
    const b = l.find((x) => x.neu);
    if (b) out.set(pid, { projekt_id: pid, beschluss: b, vorschlag: b.ergebnis === 'ABGELEHNT' ? 'ABGELEHNT' : 'GENEHMIGT' });
  }
  return out;
}

/** Text für den Grund der Entscheidung im Projekt: „Beschluss B 2027/003 vom 12.01.2027 (VS 2027/01)“ */
export const beschlussGrund = (b: Pick<ProjektBeschluss, 'art' | 'nr' | 'datum' | 'sitzung'>, zusatz?: string | null) =>
  `${b.art === 'UMLAUF' ? 'Umlaufbeschluss' : 'Beschluss'}${b.nr ? ` ${b.nr}` : ''} vom ${dat(b.datum)}${b.sitzung ? ` (${b.sitzung.nr})` : ''}${zusatz?.trim() ? ` – ${zusatz.trim()}` : ''}`;

/** Beschluss eines Projekts für die Entscheidung prüfen (gehört er zu diesem Projekt?) */
export async function beschlussZumProjekt(db: Db, projektId: number, ref: { eintrag_id?: number | null; umlauf_id?: number | null }): Promise<ProjektBeschluss> {
  const l = (await beschluesseJeProjekt(db, [projektId])).get(projektId) ?? [];
  const b = l.find((x) => (ref.umlauf_id ? x.art === 'UMLAUF' && x.id === ref.umlauf_id : x.art === 'SITZUNG' && x.id === ref.eintrag_id));
  if (!b) throw new BusinessError('Der Beschluss gehört nicht zu einem Thema dieses Projekts.', 400);
  return b;
}

/** Nach projektStatus: die eben geschriebene Zeile des Verlaufs mit dem Beschluss verbinden */
export async function entscheidungVerbinden(tx: Db, projektId: number, b: ProjektBeschluss) {
  await tx`update tco.hh_projekt_verlauf set eintrag_id = ${b.art === 'SITZUNG' ? b.id : null}, umlauf_id = ${b.art === 'UMLAUF' ? b.id : null}
            where id = (select max(id) from tco.hh_projekt_verlauf where projekt_id = ${projektId})`;
}
