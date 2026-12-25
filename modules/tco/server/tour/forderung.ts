import { randomInt } from 'node:crypto';
import { sql, type Tx } from '../../../../server/src/db.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { FORDERUNG, forderungPunkte, kraftProTag, type CoachId, type TourSpieler } from '../../web/tennis/tour/regeln.js';
import type { DuellErgebnis } from '../../web/tennis/tour/duell.js';
import type { PlanId } from '../../web/tennis/logik/spieler.js';
import { DB, type Db } from '../verein.js';
import { SPIEL_MINUTEN, berlinTag, nachSpiel, tageZwischen, wocheVon } from './regeln.js';

/**
 * Club-Tour – Forderungsspiele außer der Reihe. Ein Mitglied fordert den Tour-Spieler eines anderen Mitglieds; der
 * Geforderte nimmt an oder lehnt ab (ohne Nachteil), ohne Antwort verfällt die Forderung nach `FORDERUNG.tageOffen` Tagen.
 * Mit dem Annehmen entsteht ein Spiel in tco.tour_spiele (forderung_id statt turnier_id) zur nächsten vollen Viertelstunde,
 * frühestens `FORDERUNG.vorlaufMin` Minuten später. Der Lauf (ablauf.ts) rechnet es wie ein Turnierspiel – niemand muss
 * dabei sein; Zuschauen, Wartezeit bis zum Ergebnis und Matchplan-Wechsel sind dieselben.
 * Wirkung: halbe Kraft eines Turnierspiels, Form als Fleißpunkte (Sieg +1, Niederlage +0,3) – beides bucht `abschliessen`
 * in ablauf.ts –, dazu Trainingspunkte (Sieg 2, Niederlage 1): Die schreibt `forderungenWerten` genau einmal gut, sobald das
 * Ergebnis sichtbar ist (danach ändert kein Matchplan-Wechsel mehr das Ergebnis). Nie Ranglistenpunkte.
 * Grenzen (alle hier geprüft): je Spieler höchstens `FORDERUNG.jeWoche` gewertete Forderungsspiele je Woche (Montag bis
 * Sonntag, Woche des Annehmens; als Fordernder und Geforderter zusammen), gegen denselben Gegner höchstens eines je Woche,
 * zwischen zwei Spielern höchstens eine offene Forderung, höchstens `FORDERUNG.offenMax` eigene offene Forderungen,
 * mindestens `FORDERUNG.kraftMin` % Kraft zum Fordern und zum Annehmen, nur Tour-Spieler von Mitgliedern (keine Computergegner),
 * kein anderes eigenes Spiel im Abstand von weniger als einer Spieldauer.
 */
export type ForderungStatus = 'offen' | 'angenommen' | 'gespielt' | 'abgelehnt' | 'zurueckgezogen' | 'verfallen' | 'abgesagt';
export interface ForderungZeile {
  id: string; /** von: ich habe gefordert; an: ich bin gefordert */ rolle: 'von' | 'an'; gegner: string; status: ForderungStatus;
  /** ISO-Zeiten */ angelegt: string; verfaellt: string; meinPlan: PlanId | null;
  /** das angesetzte Spiel; Sätze und Sieg erst, wenn das Ergebnis sichtbar ist */
  spiel: { id: string; termin: string; status: 'offen' | 'laeuft' | 'fertig'; saetze: [number, number][] | null; gewonnen: boolean | null } | null;
  /** gutgeschriebene Trainingspunkte (erst mit dem sichtbaren Ergebnis) */ punkte: number | null;
}
export interface ForderungGegner { id: string; name: string; /** Grund, warum man diesen Spieler gerade nicht fordern kann */ sperre: string | null }
interface Kurz { id: string; name: string; daten: TourSpieler; kraft: number; kraft_stand: string; trainer: CoachId | null }
type Zeile = Record<string, unknown>;

const AKTIV = 28;
const kraftJetzt = (s: Kurz, heute: string): number => Math.min(100, s.kraft + Math.max(0, tageZwischen(s.kraft_stand, heute)) * kraftProTag(s.daten, s.trainer));
const mal = (n: number) => `${n} gewertete${n === 1 ? 's' : ''} Forderungsspiel${n === 1 ? '' : 'e'}`;

/** Spielbeginn nach dem Annehmen: nächste volle Viertelstunde, frühestens nach dem Vorlauf */
export function forderungTermin(jetzt: Date): Date {
  const v = 15 * 60000;
  return new Date(Math.ceil((jetzt.getTime() + FORDERUNG.vorlaufMin * 60000) / v) * v);
}

/** die beiden Spieler sperren (immer in derselben Reihenfolge) – so laufen Fordern und Annehmen derselben Leute nacheinander */
async function sperren(tx: Tx, ids: string[]): Promise<Map<string, Kurz>> {
  const l = await tx`select id::text as id, name, daten, kraft, kraft_stand::text as kraft_stand, trainer from tco.tour_spieler where id = any(${ids}::bigint[]) order by id for update`;
  return new Map(l.map((s) => [s.id as string, s as unknown as Kurz]));
}
/** gewertete Forderungsspiele eines Spielers in der Woche (angenommen oder gespielt) */
async function gewertet(db: Db | Tx, spielerId: string, woche: string): Promise<number> {
  const [z] = await db`select count(*)::int as n from tco.tour_forderungen where woche = ${woche}::date and (von_spieler = ${spielerId} or an_spieler = ${spielerId})`;
  return z.n as number;
}
async function paarGespielt(db: Db | Tx, a: string, b: string, woche: string): Promise<boolean> {
  const [z] = await db`select 1 from tco.tour_forderungen where woche = ${woche}::date and least(von_spieler, an_spieler) = least(${a}::bigint, ${b}::bigint)
                         and greatest(von_spieler, an_spieler) = greatest(${a}::bigint, ${b}::bigint)`;
  return !!z;
}

// ---------- Lauf: verfallen lassen und Trainingspunkte gutschreiben ----------
/**
 * Idempotent, läuft im Job und vor jedem Lesen: offene Forderungen ohne Antwort verfallen; für angenommene, deren Spiel
 * gerechnet und im Ergebnis sichtbar ist, gibt es die Trainingspunkte – genau einmal (Status „gespielt“).
 */
export async function forderungenWerten(jetzt: Date): Promise<{ verfallen: number; gewertet: number }> {
  const verfallen = (await sql`update tco.tour_forderungen set status = 'verfallen' where status = 'offen' and verfaellt_am <= ${jetzt} returning id`).length;
  const sichtbar = new Date(jetzt.getTime() - SPIEL_MINUTEN * 60000);
  const reif = await sql`select f.id::text as id from tco.tour_forderungen f join tco.tour_spiele g on g.forderung_id = f.id
                          where f.status = 'angenommen' and g.status = 'fertig' and g.termin <= ${sichtbar} order by f.id`;
  let n = 0;
  for (const z of reif) {
    n += await sql.begin(async (roh) => {
      const tx = roh as unknown as Tx;
      const [f] = await tx`select von_spieler::text as von, an_spieler::text as an, status from tco.tour_forderungen where id = ${z.id} for update`;
      if (!f || f.status !== 'angenommen') return 0;
      const [g] = await tx`select sieger, ergebnis, status, termin from tco.tour_spiele where forderung_id = ${z.id}`;
      if (!g || g.status !== 'fertig' || (g.termin as Date) > sichtbar) return 0;
      // kampflos (ein Spieler fehlt): keine Punkte
      const punkte: [number, number] = g.ergebnis ? [forderungPunkte(g.sieger === 0), forderungPunkte(g.sieger === 1)] : [0, 0];
      await tx`update tco.tour_spieler set punkte_frei = punkte_frei + ${punkte[0]} where id = ${f.von}`;
      await tx`update tco.tour_spieler set punkte_frei = punkte_frei + ${punkte[1]} where id = ${f.an}`;
      await tx`update tco.tour_forderungen set status = 'gespielt', punkte = ${tx.json(punkte as never)} where id = ${z.id}`;
      return 1;
    }) as number;
  }
  return { verfallen, gewertet: n };
}

// ---------- Fordern, Annehmen, Ablehnen, Zurückziehen ----------
/** Jemanden fordern. `ich` ist der eigene Tour-Spieler, `gegner` die Nummer des anderen Tour-Spielers. */
export async function fordern(tx: Tx, ich: string, gegner: string, plan: PlanId, jetzt: Date): Promise<string> {
  if (ich === gegner) throw new BusinessError('Dich selbst kannst du nicht fordern.');
  const beide = await sperren(tx, [ich, gegner]), a = beide.get(ich), b = beide.get(gegner);
  if (!a) throw new BusinessError('Lege zuerst deinen Tour-Spieler an.');
  if (!b) throw new BusinessError('Diesen Spieler gibt es nicht. Fordern kannst du nur Tour-Spieler von Mitgliedern.', 404);
  await tx`update tco.tour_forderungen set status = 'verfallen' where status = 'offen' and verfaellt_am <= ${jetzt} and (von_spieler = ${ich} or an_spieler = ${ich})`;
  const woche = wocheVon(jetzt);
  const [paar] = await tx`select 1 from tco.tour_forderungen where status = 'offen' and least(von_spieler, an_spieler) = least(${ich}::bigint, ${gegner}::bigint)
                            and greatest(von_spieler, an_spieler) = greatest(${ich}::bigint, ${gegner}::bigint)`;
  if (paar) throw new BusinessError(`Zwischen dir und ${b.name} ist schon eine Forderung offen.`);
  if (await paarGespielt(tx, ich, gegner, woche)) throw new BusinessError(`Gegen ${b.name} hast du diese Woche schon ein Forderungsspiel. Nächste Woche geht es wieder.`);
  if (await gewertet(tx, ich, woche) >= FORDERUNG.jeWoche) throw new BusinessError(`Du hast diese Woche schon ${mal(FORDERUNG.jeWoche)}. Nächste Woche geht es wieder.`);
  if (await gewertet(tx, gegner, woche) >= FORDERUNG.jeWoche) throw new BusinessError(`${b.name} hat diese Woche schon ${mal(FORDERUNG.jeWoche)}. Nächste Woche geht es wieder.`);
  const [offen] = await tx`select count(*)::int as n from tco.tour_forderungen where status = 'offen' and von_spieler = ${ich}`;
  if ((offen.n as number) >= FORDERUNG.offenMax) throw new BusinessError(`Du hast schon ${FORDERUNG.offenMax} offene Forderungen. Warte auf eine Antwort oder zieh eine zurück.`);
  const kraft = kraftJetzt(a, berlinTag(jetzt));
  if (kraft < FORDERUNG.kraftMin) throw new BusinessError(`Zum Fordern brauchst du mindestens ${FORDERUNG.kraftMin} % Kraft – du hast ${Math.round(kraft)} %.`);
  const [f] = await tx`insert into tco.tour_forderungen (von_spieler, an_spieler, plan_von, angelegt_am, verfaellt_am)
                       values (${ich}, ${gegner}, ${plan}, ${jetzt}, ${new Date(jetzt.getTime() + FORDERUNG.tageOffen * 86400000)}) returning id::text as id`;
  return f.id as string;
}

/** die eigene eingegangene (rolle 'an') oder ausgegangene ('von') offene Forderung – gesperrt; sonst Fehler */
async function offene(tx: Tx, id: string, ich: string, rolle: 'von' | 'an', jetzt: Date): Promise<Zeile> {
  const [f] = await tx`select id::text as id, von_spieler::text as von, an_spieler::text as an, status, verfaellt_am from tco.tour_forderungen where id = ${id} for update`;
  if (!f || f[rolle] !== ich) throw new BusinessError('Diese Forderung gibt es nicht.', 404);
  if (f.status === 'offen' && (f.verfaellt_am as Date) <= jetzt) throw new BusinessError('Diese Forderung ist verfallen.');
  if (f.status !== 'offen') throw new BusinessError('Diese Forderung ist nicht mehr offen.');
  return f;
}

/** Forderung annehmen: Spiel ansetzen. Rückgabe: Nummer und Termin des Spiels. */
export async function annehmen(tx: Tx, ich: string, id: string, plan: PlanId, jetzt: Date): Promise<{ spiel: string; termin: Date }> {
  // erst die Forderung lesen (wer fordert?), dann beide Spieler sperren, dann die Forderung
  const [vor] = await tx`select von_spieler::text as von, an_spieler::text as an from tco.tour_forderungen where id = ${id}`;
  if (!vor || vor.an !== ich) throw new BusinessError('Diese Forderung gibt es nicht.', 404);
  const beide = await sperren(tx, [vor.von as string, ich]), a = beide.get(vor.von as string), b = beide.get(ich);
  if (!a || !b) throw new BusinessError('Diese Forderung gibt es nicht.', 404);
  await offene(tx, id, ich, 'an', jetzt);
  const woche = wocheVon(jetzt), termin = forderungTermin(jetzt);
  if (await paarGespielt(tx, a.id, b.id, woche)) throw new BusinessError(`Gegen ${a.name} hast du diese Woche schon ein Forderungsspiel. Nächste Woche geht es wieder.`);
  if (await gewertet(tx, ich, woche) >= FORDERUNG.jeWoche) throw new BusinessError(`Du hast diese Woche schon ${mal(FORDERUNG.jeWoche)}. Nimm die Forderung nächste Woche an oder lehne sie ab.`);
  if (await gewertet(tx, a.id, woche) >= FORDERUNG.jeWoche) throw new BusinessError(`${a.name} hat diese Woche schon ${mal(FORDERUNG.jeWoche)}. Nimm die Forderung nächste Woche an oder lehne sie ab.`);
  const kraft = kraftJetzt(b, berlinTag(jetzt));
  if (kraft < FORDERUNG.kraftMin) throw new BusinessError(`Zum Annehmen brauchst du mindestens ${FORDERUNG.kraftMin} % Kraft – du hast ${Math.round(kraft)} %.`);
  // kein anderes Spiel der beiden rund um den Termin: Kraft und Form sollen aus einem Spiel nach dem anderen entstehen
  const dauer = SPIEL_MINUTEN * 60000;
  const [zugleich] = await tx`select a_spieler::text as a, b_spieler::text as b from tco.tour_spiele
                               where (a_spieler in (${a.id}, ${b.id}) or b_spieler in (${a.id}, ${b.id}))
                                 and termin > ${new Date(termin.getTime() - dauer)} and termin < ${new Date(termin.getTime() + dauer)} limit 1`;
  if (zugleich) {
    const wer = zugleich.a === ich || zugleich.b === ich ? 'Du hast' : `${a.name} hat`;
    throw new BusinessError(`${wer} um diese Zeit schon ein Spiel. Nimm die Forderung etwas später an.`);
  }
  await tx`update tco.tour_forderungen set status = 'angenommen', plan_an = ${plan}, beantwortet_am = ${jetzt}, woche = ${woche}::date where id = ${id}`;
  const [g] = await tx`insert into tco.tour_spiele (forderung_id, runde, pos, a_spieler, a_name, b_spieler, b_name, termin, saat)
                       values (${id}, 0, 0, ${a.id}, ${a.name}, ${b.id}, ${b.name}, ${termin}, ${randomInt(1, 2 ** 31 - 1)}) returning id::text as id`;
  return { spiel: g.id as string, termin };
}
/** Ablehnen – ohne jeden Nachteil für beide */
export async function ablehnen(tx: Tx, ich: string, id: string, jetzt: Date): Promise<void> {
  await offene(tx, id, ich, 'an', jetzt);
  await tx`update tco.tour_forderungen set status = 'abgelehnt', beantwortet_am = ${jetzt} where id = ${id}`;
}
/** eigene offene Forderung zurückziehen */
export async function zurueckziehen(tx: Tx, ich: string, id: string, jetzt: Date): Promise<void> {
  await offene(tx, id, ich, 'von', jetzt);
  await tx`update tco.tour_forderungen set status = 'zurueckgezogen', beantwortet_am = ${jetzt} where id = ${id}`;
}
/** Vorstand: Forderung absagen – offen oder angenommen, solange das Spiel nicht begonnen hat. Das Spiel entfällt, die Woche wird frei. */
export async function absagen(tx: Tx, id: string, jetzt: Date): Promise<void> {
  const [f] = await tx`select status from tco.tour_forderungen where id = ${id} for update`;
  if (!f) throw new BusinessError('Diese Forderung gibt es nicht.', 404);
  if (f.status !== 'offen' && f.status !== 'angenommen') throw new BusinessError('Diese Forderung ist schon erledigt.');
  if (f.status === 'angenommen') {
    const [g] = await tx`select status, termin from tco.tour_spiele where forderung_id = ${id} for update`;
    if (g && (g.status !== 'offen' || (g.termin as Date) <= jetzt)) throw new BusinessError('Das Spiel hat schon begonnen – es lässt sich nicht mehr absagen.');
    await tx`delete from tco.tour_spiele where forderung_id = ${id}`;
  }
  await tx`update tco.tour_forderungen set status = 'abgesagt', woche = null, beantwortet_am = ${jetzt} where id = ${id}`;
}

// ---------- Lesen ----------
const spielSicht = (z: Zeile, jetzt: Date): 'offen' | 'laeuft' | 'fertig' =>
  (z.spiel_status === 'fertig' && nachSpiel(z.termin as Date) <= jetzt ? 'fertig' : (z.termin as Date) <= jetzt ? 'laeuft' : 'offen');

/** Stand der Woche und eingegangene offene Forderungen – für GET /tour (Zähler am Reiter) */
export async function forderungStand(spielerId: string, jetzt: Date, db: Db = DB): Promise<{ offen: number; gewertet: number; hoechstens: number }> {
  const [[o], n] = await Promise.all([
    db`select count(*)::int as n from tco.tour_forderungen where status = 'offen' and an_spieler = ${spielerId} and verfaellt_am > ${jetzt}`,
    gewertet(db, spielerId, wocheVon(jetzt)),
  ]);
  return { offen: o.n as number, gewertet: n, hoechstens: FORDERUNG.jeWoche };
}

/**
 * Alles für den Abschnitt „Forderungen“: Stand der Woche, eigene Kraft, mögliche Gegner (mit Grund, falls gerade gesperrt),
 * die laufenden Forderungen und die erledigten der letzten vier Wochen. Gezeigt werden nur Spielernamen.
 */
export async function forderungenLesen(ich: { id: string; kraft: number } | null, jetzt: Date, db: Db = DB) {
  const woche = wocheVon(jetzt), id = ich?.id ?? null;
  const leer = { woche: { gewertet: 0, hoechstens: FORDERUNG.jeWoche as number }, kraft: 0, kraftMin: FORDERUNG.kraftMin as number, offenMax: FORDERUNG.offenMax as number, gegner: [] as ForderungGegner[], liste: [] as ForderungZeile[] };
  if (!ich || !id) return leer;
  const [alle, zahlen, zeilen] = await Promise.all([
    db`select id::text as id, name from tco.tour_spieler where id <> ${id} order by lower(name)`,
    db`select s.id::text as id, (select count(*)::int from tco.tour_forderungen f where f.woche = ${woche}::date and (f.von_spieler = s.id or f.an_spieler = s.id)) as n from tco.tour_spieler s`,
    db`select f.id::text as id, f.von_spieler::text as von, f.an_spieler::text as an, f.status, f.angelegt_am, f.verfaellt_am, f.plan_von, f.plan_an, f.woche::text as woche, f.punkte,
              sv.name as von_name, sa.name as an_name, g.id::text as spiel_id, g.termin, g.status as spiel_status, g.sieger, g.ergebnis
         from tco.tour_forderungen f join tco.tour_spieler sv on sv.id = f.von_spieler join tco.tour_spieler sa on sa.id = f.an_spieler
         left join tco.tour_spiele g on g.forderung_id = f.id
        where (f.von_spieler = ${id} or f.an_spieler = ${id})
          and (f.status in ('offen', 'angenommen') or coalesce(f.beantwortet_am, f.verfaellt_am) > ${new Date(jetzt.getTime() - AKTIV * 86400000)})
        order by (f.status in ('offen', 'angenommen')) desc, coalesce(g.termin, f.angelegt_am) desc, f.id desc limit 40`,
  ]);
  const jeWoche = new Map(zahlen.map((z) => [z.id as string, z.n as number])), meine = jeWoche.get(id) ?? 0;
  const andere = (z: Zeile) => (z.von === id ? z.an : z.von) as string;
  const offen = new Set(zeilen.filter((z) => z.status === 'offen').map(andere)), gespielt = new Set(zeilen.filter((z) => z.woche === woche).map(andere));
  const liste: ForderungZeile[] = zeilen.map((z) => {
    const von = z.von === id, sicht = z.spiel_id ? spielSicht(z, jetzt) : null, fertig = sicht === 'fertig', e = z.ergebnis as DuellErgebnis | null;
    const p = z.punkte as [number, number] | null;
    return {
      id: z.id as string, rolle: von ? 'von' : 'an', gegner: (von ? z.an_name : z.von_name) as string, status: z.status as ForderungStatus,
      angelegt: (z.angelegt_am as Date).toISOString(), verfaellt: (z.verfaellt_am as Date).toISOString(), meinPlan: (von ? z.plan_von : z.plan_an) as PlanId | null,
      spiel: z.spiel_id && sicht ? {
        id: z.spiel_id as string, termin: (z.termin as Date).toISOString(), status: sicht,
        // Sätze aus der eigenen Sicht (eigene Spiele zuerst)
        saetze: fertig && e ? e.saetze.map((s) => (von ? s : [s[1], s[0]]) as [number, number]) : null,
        gewonnen: fertig && z.sieger !== null ? (z.sieger === 0) === von : null,
      } : null,
      punkte: fertig && p ? p[von ? 0 : 1] : null,
    };
  });
  const gegner: ForderungGegner[] = alle.map((s) => {
    const gid = s.id as string;
    const sperre = offen.has(gid) ? 'Forderung ist schon offen' : gespielt.has(gid) ? 'diese Woche schon gespielt'
      : (jeWoche.get(gid) ?? 0) >= FORDERUNG.jeWoche ? `hat diese Woche schon ${FORDERUNG.jeWoche} Forderungsspiele` : null;
    return { id: gid, name: s.name as string, sperre };
  });
  return { ...leer, woche: { gewertet: meine, hoechstens: FORDERUNG.jeWoche }, kraft: Math.round(ich.kraft), gegner, liste };
}

/** Pflege (Vorstand): alle laufenden Forderungen und die der letzten vier Wochen – nur Spielernamen */
export async function forderungenPflege(jetzt: Date, db: Db = DB) {
  const l = await db`select f.id::text as id, sv.name as von, sa.name as an, f.status, f.angelegt_am, g.termin, g.status as spiel_status
                       from tco.tour_forderungen f join tco.tour_spieler sv on sv.id = f.von_spieler join tco.tour_spieler sa on sa.id = f.an_spieler
                       left join tco.tour_spiele g on g.forderung_id = f.id
                      where f.status in ('offen', 'angenommen') or f.angelegt_am > ${new Date(jetzt.getTime() - AKTIV * 86400000)}
                      order by (f.status in ('offen', 'angenommen')) desc, f.angelegt_am desc, f.id desc limit 200`;
  return l.map((z) => ({
    id: z.id as string, von: z.von as string, an: z.an as string, status: z.status as ForderungStatus, angelegt: (z.angelegt_am as Date).toISOString(),
    termin: z.termin ? (z.termin as Date).toISOString() : null,
    absagbar: z.status === 'offen' || (z.status === 'angenommen' && (!z.termin || (z.spiel_status === 'offen' && (z.termin as Date) > jetzt))),
  }));
}
