import { DB, type Db } from '../verein.js';
import { GEWERTET, WOCHEN_GUELTIG } from '../../web/tennis/tour/regeln.js';
import { SPIEL_MINUTEN, berlinZeit, plusTage, wocheVon } from './regeln.js';

/**
 * Club-Tour – Rangliste nach ATP-Muster: je Spieler die besten 18 Ergebnisse der letzten 52 Wochen. Auch Computergegner
 * stehen darin. Ein Ergebnis zählt erst, wenn das Spiel im Tableau sichtbar ist (`sichtbar_ab`), damit die Rangliste
 * während des Nachspielens nichts verrät. `vorher` ist der Platz zum Ende der Vorwoche.
 */
export interface RangZeile {
  /** 's<id>' für Tour-Spieler, 'c<name>' für Computergegner */
  schluessel: string; spielerId: string | null; platz: number; vorher: number | null; name: string; mitglied: string; punkte: number; turniere: number;
  /** gewonnene Tassen: Turniersiege insgesamt (nicht nur der letzten 52 Wochen) */ tassen: number;
}
interface Stand { schluessel: string; spielerId: string | null; cpu: string | null; punkte: number; turniere: number }

/** Stand zur Turnierwoche `woche` (Montag), gezählt wird, was bis `sichtbar` sichtbar war */
async function stand(db: Db, woche: string, sichtbar: Date): Promise<Stand[]> {
  const ab = plusTage(woche, -7 * WOCHEN_GUELTIG);
  const z = await db`
    with e as (
      select spieler_id, cpu_name, punkte, row_number() over (partition by spieler_id, cpu_name order by punkte desc, id) as n
        from tco.tour_punkte where woche > ${ab}::date and woche <= ${woche}::date and sichtbar_ab <= ${sichtbar})
    select spieler_id::text as spieler_id, cpu_name, coalesce(sum(punkte) filter (where n <= ${GEWERTET}), 0)::int as punkte, count(*)::int as turniere
      from e group by spieler_id, cpu_name`;
  return z.map((r) => ({
    schluessel: r.spieler_id ? `s${r.spieler_id}` : `c${r.cpu_name}`, spielerId: (r.spieler_id as string | null) ?? null, cpu: (r.cpu_name as string | null) ?? null,
    punkte: r.punkte as number, turniere: r.turniere as number,
  }));
}

/** Formkurve: je Teilnehmer die letzten fünf Turnierspiele, die im Tableau entschieden sind – ältestes zuerst, true = Sieg */
export const KURVE = 5;
export async function kurven(jetzt: Date, db: Db = DB): Promise<Map<string, boolean[]>> {
  const z = await db`
    with g as (select * from tco.tour_spiele where status = 'fertig' and turnier_id is not null and sieger is not null and termin <= ${new Date(jetzt.getTime() - SPIEL_MINUTEN * 60000)}),
         s as (select case when a_spieler is not null then 's' || a_spieler when a_cpu is not null then 'c' || a_name end as wer, sieger = 0 as sieg, termin, id from g
               union all select case when b_spieler is not null then 's' || b_spieler when b_cpu is not null then 'c' || b_name end, sieger = 1, termin, id from g),
         n as (select *, row_number() over (partition by wer order by termin desc, id desc) as nr from s where wer is not null)
    select wer, array_agg(sieg order by nr desc) as kurve from n where nr <= ${KURVE} group by wer`;
  return new Map(z.map((x) => [x.wer as string, x.kurve as boolean[]]));
}

/** Punkte je Teilnehmer zum Zeitpunkt `jetzt` – Grundlage der Setzung bei der Auslosung */
export async function punkteStand(jetzt: Date, db: Db = DB): Promise<Map<string, number>> {
  return new Map((await stand(db, wocheVon(jetzt), jetzt)).map((s) => [s.schluessel, s.punkte]));
}

export async function rangliste(jetzt: Date, db: Db = DB): Promise<RangZeile[]> {
  const woche = wocheVon(jetzt);
  const [aktuell, vorwoche, namen, siege] = await Promise.all([
    stand(db, woche, jetzt),
    stand(db, plusTage(woche, -7), berlinZeit(woche, 0)),
    db`select s.id::text as id, s.name, nullif(trim(coalesce(m.vorname, '') || ' ' || coalesce(m.nachname, '')), '') as mitglied
         from tco.tour_spieler s left join tco.mitglieder m on m.adrnr = s.adrnr`,
    db`select spieler_id::text as spieler_id, cpu_name, count(*)::int as n from tco.tour_punkte where sieg and sichtbar_ab <= ${jetzt} group by spieler_id, cpu_name`,
  ]);
  const tassen = new Map(siege.map((z) => [z.spieler_id ? `s${z.spieler_id}` : `c${z.cpu_name}`, z.n as number]));
  const wer = new Map(namen.map((n) => [n.id as string, n]));
  const name = (s: Stand) => (s.spielerId ? (wer.get(s.spielerId)?.name as string | undefined) ?? '' : s.cpu ?? '');
  const ordnen = (l: Stand[]) => [...l].sort((a, b) => b.punkte - a.punkte || a.turniere - b.turniere || name(a).localeCompare(name(b), 'de') || a.schluessel.localeCompare(b.schluessel));
  const vorher = new Map(ordnen(vorwoche).map((s, i) => [s.schluessel, i + 1]));
  return ordnen(aktuell).map((s, i) => ({
    schluessel: s.schluessel, spielerId: s.spielerId, platz: i + 1, vorher: vorher.get(s.schluessel) ?? null, name: name(s),
    mitglied: s.spielerId ? (wer.get(s.spielerId)?.mitglied as string | null | undefined) ?? '' : 'CPU', punkte: s.punkte, turniere: s.turniere, tassen: tassen.get(s.schluessel) ?? 0,
  }));
}
