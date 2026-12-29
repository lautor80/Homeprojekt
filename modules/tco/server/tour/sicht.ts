import { RUNDEN_NAME, ansehbar, cpuAussehen, feldGroesse, staerke, staerkeCpu, sterne, turnierDerWoche, type Aussehen, type Kategorie, type TourSpieler } from '../../web/tennis/tour/regeln.js';
import { MOTOR_VERSION, type DuellErgebnis, type DuellOpt } from '../../web/tennis/tour/duell.js';
import type { PlanId, Profil } from '../../web/tennis/logik/spieler.js';
import { DB, type Db } from '../verein.js';
import { liveStelle, naechstesSpiel, planVon, wechselUebrig } from './ablauf.js';
import { kurven } from './rangliste.js';
import { SPIEL_MINUTEN, meldeschluss, nachSpiel, plusTage, wocheVon } from './regeln.js';

/**
 * Club-Tour – was die Oberfläche sieht (TurnierKurz, SpielKurz, Spiel). Ein Spiel gilt ab dem Termin für die Dauer des
 * Nachspielens als „läuft“: Ergebnis, Sieger und der Platz in der nächsten Runde erscheinen im Tableau erst danach.
 */
export interface TurnierKurz {
  id: string | null; woche: string; name: string; kategorie: Kategorie; status: 'anmeldung' | 'laeuft' | 'fertig' | 'geplant';
  feld: number; gemeldet: number; ichGemeldet: boolean; meinPlan: PlanId | null; meldeschluss: string;
  meinErgebnis: { runde: string; punkte: number } | null; sieger: string | null;
}
export interface SeiteKurz { /** Kennung für das Profil (profil.ts), null: Tour-Spieler gelöscht */ wer: string | null; name: string; cpu: boolean; ich: boolean; gesetzt: number | null }
export interface SpielKurz {
  id: string; runde: number; pos: number; termin: string; status: 'offen' | 'laeuft' | 'fertig';
  a: SeiteKurz | null; b: SeiteKurz | null; saetze: [number, number][] | null; sieger: 0 | 1 | null;
  /** true: Forderungsspiel außer der Reihe (kein Turnier) */ forderung?: boolean;
}
type Zeile = Record<string, unknown>;

/** noch nicht angelegtes Turnier einer kommenden Woche – nur aus dem Kalender berechnet */
export function geplant(woche: string): TurnierKurz {
  const t = turnierDerWoche(woche);
  return {
    id: null, woche, name: t.name, kategorie: t.kategorie, status: 'geplant', feld: feldGroesse(0), gemeldet: 0, ichGemeldet: false, meinPlan: null,
    meldeschluss: meldeschluss(woche).toISOString(), meinErgebnis: null, sieger: null,
  };
}
function kurz(t: Zeile, jetzt: Date): TurnierKurz {
  const fertig = t.status === 'fertig' && t.ende !== null && (t.ende as Date) <= jetzt, mein = t.mein as { punkte: number; gewonnen: number; sieg: boolean } | null;
  return {
    id: t.id as string, woche: t.woche as string, name: t.name as string, kategorie: t.kategorie as Kategorie,
    status: t.status === 'anmeldung' ? 'anmeldung' : fertig ? 'fertig' : 'laeuft',
    feld: (t.feld as number | null) ?? feldGroesse(t.gemeldet as number), gemeldet: t.gemeldet as number, ichGemeldet: t.mein_plan !== null, meinPlan: t.mein_plan as PlanId | null,
    meldeschluss: meldeschluss(t.woche as string).toISOString(),
    meinErgebnis: mein ? { runde: mein.sieg ? 'Sieg' : RUNDEN_NAME(t.runden as number, mein.gewonnen), punkte: mein.punkte } : null,
    sieger: fertig ? (t.sieger as string | null) : null,
  };
}
/** Turniere der Wochen `von`..`bis` (Montage, einschließlich) bzw. eines mit `id`; `ich` = eigener Tour-Spieler */
export async function turniereLesen(wo: { von: string; bis: string } | { id: string }, ich: string | null, jetzt: Date, db: Db = DB): Promise<(TurnierKurz & { runden: number | null })[]> {
  const l = await db`
    select t.id::text as id, t.woche::text as woche, t.name, t.kategorie, t.status, t.feld, t.runden, t.ende,
           (select count(*)::int from tco.tour_meldungen m where m.turnier_id = t.id) as gemeldet,
           (select m.plan from tco.tour_meldungen m where m.turnier_id = t.id and m.spieler_id = ${ich}::bigint) as mein_plan,
           (select jsonb_build_object('punkte', p.punkte, 'gewonnen', p.runden_gewonnen, 'sieg', p.sieg) from tco.tour_punkte p
             where p.turnier_id = t.id and p.spieler_id = ${ich}::bigint and p.sichtbar_ab <= ${jetzt}) as mein,
           (select case when f.sieger = 0 then f.a_name else f.b_name end from tco.tour_spiele f where f.turnier_id = t.id and f.runde = t.runden - 1 and f.status = 'fertig') as sieger
      from tco.tour_turniere t
     where ${'id' in wo ? db`t.id = ${wo.id}` : db`t.woche between ${wo.von}::date and ${wo.bis}::date`}
     order by t.woche`;
  return l.map((t) => ({ ...kurz(t, jetzt), runden: t.runden as number | null }));
}
/** Liste für die Oberfläche: die letzten `zurueck` Wochen, die laufende und die nächsten `voraus` – kommende ohne Datensatz berechnet */
export async function kalender(woche: string, zurueck: number, voraus: number, ich: string | null, jetzt: Date): Promise<TurnierKurz[]> {
  const da = await turniereLesen({ von: plusTage(woche, -7 * zurueck), bis: plusTage(woche, 7 * voraus) }, ich, jetzt);
  const nach = new Map(da.map(({ runden: _r, ...t }) => [t.woche, t as TurnierKurz]));
  const l: TurnierKurz[] = [];
  for (let i = -zurueck; i <= voraus; i++) {
    // ohne Datensatz: kommende Wochen aus dem Kalender; die laufende nur, solange sie noch angelegt wird (vor dem Meldeschluss)
    const w = plusTage(woche, 7 * i), t = nach.get(w) ?? (i > 0 || (i === 0 && jetzt < meldeschluss(w)) ? geplant(w) : null);
    if (t) l.push(t);
  }
  return l;
}

export const spielFelder = () => DB`g.id::text as id, g.turnier_id::text as turnier_id, g.forderung_id::text as forderung_id, g.runde, g.pos, g.a_spieler::text as a_spieler, g.a_cpu, g.a_name, g.a_gesetzt,
  g.b_spieler::text as b_spieler, g.b_cpu, g.b_name, g.b_gesetzt, g.termin, g.duell, g.ergebnis, g.sieger, g.status, g.stand`;
const sichtbarFertig = (g: Zeile, jetzt: Date) => g.status === 'fertig' && nachSpiel(g.termin as Date) <= jetzt;
/** Ist die Seite eines Spiels schon zu sehen? In späteren Runden erst, wenn das Spiel davor im Tableau entschieden ist. */
function seiteSichtbar(g: Zeile, seite: 0 | 1, alle: Map<string, Zeile>, jetzt: Date): boolean {
  if ((g.runde as number) === 0) return true;
  const vor = alle.get(`${(g.runde as number) - 1}:${(g.pos as number) * 2 + seite}`);
  return !!vor && sichtbarFertig(vor, jetzt);
}
function seite(g: Zeile, s: 0 | 1, alle: Map<string, Zeile>, ich: string | null, jetzt: Date): SeiteKurz | null {
  const k = s === 0 ? 'a' : 'b', spieler = g[`${k}_spieler`] as string | null, name = g[`${k}_name`] as string | null;
  if (!name || !seiteSichtbar(g, s, alle, jetzt)) return null;
  return { wer: spieler ? `s${spieler}` : g[`${k}_cpu`] !== null ? `c${name}` : null, name, cpu: !spieler && g[`${k}_cpu`] !== null, ich: !!ich && spieler === ich, gesetzt: g[`${k}_gesetzt`] as number | null };
}
export const spielStatus = (g: Zeile, jetzt: Date): SpielKurz['status'] => (sichtbarFertig(g, jetzt) ? 'fertig' : (g.termin as Date) <= jetzt ? 'laeuft' : 'offen');
function spielKurz(g: Zeile, alle: Map<string, Zeile>, ich: string | null, jetzt: Date): SpielKurz {
  const fertig = sichtbarFertig(g, jetzt), e = g.ergebnis as DuellErgebnis | null;
  return {
    id: g.id as string, runde: g.runde as number, pos: g.pos as number, termin: (g.termin as Date).toISOString(), status: spielStatus(g, jetzt),
    a: seite(g, 0, alle, ich, jetzt), b: seite(g, 1, alle, ich, jetzt), saetze: fertig && e ? e.saetze : null, sieger: fertig ? (g.sieger as 0 | 1 | null) : null,
    ...(g.forderung_id ? { forderung: true } : {}),
  };
}
async function spieleRoh(turnierId: string, db: Db): Promise<{ liste: Zeile[]; alle: Map<string, Zeile> }> {
  const liste = await db`select ${spielFelder()} from tco.tour_spiele g where g.turnier_id = ${turnierId} order by g.runde, g.pos` as unknown as Zeile[];
  return { liste, alle: new Map(liste.map((g) => [`${g.runde}:${g.pos}`, g])) };
}
export async function spieleLesen(turnierId: string, ich: string | null, jetzt: Date, db: Db = DB): Promise<SpielKurz[]> {
  const { liste, alle } = await spieleRoh(turnierId, db);
  return liste.map((g) => spielKurz(g, alle, ich, jetzt));
}
export interface TeilnehmerZeile extends SeiteKurz { sterne: number | null; /** letzte Turnierspiele, ältestes zuerst */ kurve: boolean[] }
/**
 * Teilnehmer mit Stärke in Sternen und Formkurve: nach der Auslosung alle der ersten Runde (Gesetzte zuerst, dann nach
 * Stärke), davor die Gemeldeten. Der gewählte Matchplan bleibt geheim.
 */
export async function teilnehmerLesen(turnierId: string, ich: string | null, jetzt: Date, db: Db = DB): Promise<TeilnehmerZeile[]> {
  const [{ liste, alle }, kurve] = await Promise.all([spieleRoh(turnierId, db), kurven(jetzt, db)]), erste = liste.filter((g) => g.runde === 0);
  const ids = erste.flatMap((g) => [g.a_spieler, g.b_spieler]).filter(Boolean) as string[];
  const da = erste.length
    ? ids.length ? await db`select id::text as id, name, daten from tco.tour_spieler where id = any(${ids}::bigint[])` : []
    : await db`select s.id::text as id, s.name, s.daten from tco.tour_meldungen m join tco.tour_spieler s on s.id = m.spieler_id where m.turnier_id = ${turnierId}`;
  const daten = new Map(da.map((s) => [s.id as string, s.daten as TourSpieler]));
  const zeile = (x: SeiteKurz, s: TourSpieler | undefined, cpu: Profil | null): TeilnehmerZeile =>
    ({ ...x, sterne: s ? sterne(staerke(s)) : cpu ? sterne(staerkeCpu(cpu)) : null, kurve: (x.wer && kurve.get(x.wer)) || [] });
  const l = erste.length
    ? erste.flatMap((g) => ([0, 1] as const).flatMap((n) => {
      const x = seite(g, n, alle, ich, jetzt), k = n === 0 ? 'a' : 'b';
      return x ? [zeile(x, daten.get(g[`${k}_spieler`] as string), g[`${k}_cpu`] as Profil | null)] : [];
    }))
    : da.map((s) => zeile({ wer: `s${s.id}`, name: s.name as string, cpu: false, ich: s.id === ich, gesetzt: null }, s.daten as TourSpieler, null));
  return l.sort((a, b) => (a.gesetzt ?? 99) - (b.gesetzt ?? 99) || (b.sterne ?? 0) - (a.sterne ?? 0) || a.name.localeCompare(b.name, 'de'));
}
/** ein Spiel, wie es im Tableau steht – null, wenn es das nicht gibt */
export async function spielKurzLesen(id: string, ich: string | null, jetzt: Date, db: Db = DB): Promise<SpielKurz | null> {
  const [g] = await db`select ${spielFelder()} from tco.tour_spiele g where g.id = ${id}` as unknown as Zeile[];
  return g ? spielKurz(g, g.turnier_id ? (await spieleRoh(g.turnier_id as string, db)).alle : new Map(), ich, jetzt) : null;
}
/** nächstes oder gerade laufendes eigenes Spiel */
export async function meinSpiel(ich: string, jetzt: Date, db: Db = DB): Promise<SpielKurz | null> {
  const [g] = await db`select ${spielFelder()} from tco.tour_spiele g
                        where (g.a_spieler = ${ich} or g.b_spieler = ${ich}) and (g.status <> 'fertig' or g.termin > ${new Date(jetzt.getTime() - SPIEL_MINUTEN * 60000)})
                        order by g.termin, g.runde limit 1` as unknown as Zeile[];
  if (!g) return null;
  // Forderungsspiel: steht für sich, beide Seiten sind von Anfang an bekannt
  if (!g.turnier_id) return spielKurz(g, new Map(), ich, jetzt);
  const { liste, alle } = await spieleRoh(g.turnier_id as string, db);
  const z = liste.find((x) => x.id === g.id)!, k = spielKurz(z, alle, ich, jetzt);
  // das eigene Weiterkommen ist erst zu sehen, wenn das Spiel davor im Tableau entschieden ist
  return k.a?.ich || k.b?.ich ? k : null;
}

/**
 * Taktikwechsel – nur für das eigene laufende Spiel: wie viele Wechsel übrig sind, ob an der Live-Stelle noch einer wirkt,
 * und der Matchplan, der zuletzt gilt. Solange das Ergebnis noch gerechnet wird, gilt der Wechsel als möglich.
 */
function wechselSicht(g: Zeile, k: SpielKurz, jetzt: Date): { uebrig: number; moeglich: boolean; plan: PlanId } | null {
  const seite = k.a?.ich ? 0 : k.b?.ich ? 1 : null, duell = g.duell as DuellOpt | null;
  if (seite === null || k.status !== 'laeuft' || !duell) return null;
  const e = g.status === 'fertig' ? (g.ergebnis as DuellErgebnis | null) : null, uebrig = wechselUebrig(duell, seite);
  const offen = !e || (Array.isArray(e.spielEnde) && naechstesSpiel(e, liveStelle(g.termin as Date, jetzt)) !== null);
  return { uebrig, moeglich: uebrig > 0 && duell.version === MOTOR_VERSION && offen, plan: planVon(duell, seite) };
}

/** Ein Forderungsspiel gehört zu keinem Turnier – für die Bühne steht an dessen Stelle nur der Name „Forderungsspiel“ */
function forderungsTurnier(g: Zeile, jetzt: Date): TurnierKurz {
  return {
    id: null, woche: wocheVon(g.termin as Date), name: 'Forderungsspiel', kategorie: 250, status: sichtbarFertig(g, jetzt) ? 'fertig' : 'laeuft', feld: 2, gemeldet: 2,
    ichGemeldet: false, meinPlan: null, meldeschluss: (g.termin as Date).toISOString(), meinErgebnis: null, sieger: null,
  };
}

/**
 * Ein Spiel zum Zuschauen: Eingaben des Duells ab Spielbeginn, Ergebnis sobald gerechnet. `stand` zählt jedes Neurechnen
 * (Taktikwechsel); `nachspielbar` ist false, wenn das Spiel mit einer anderen Version des Motors gerechnet wurde oder
 * länger als `ANSEHEN_TAGE` her ist (dann fehlt auch `duell`, gespeichert bleibt es) – dann gilt nur das gespeicherte Ergebnis.
 */
export async function spielLesen(id: string, ich: string | null, jetzt: Date, db: Db = DB) {
  const [g] = await db`select ${spielFelder()} from tco.tour_spiele g where g.id = ${id}` as unknown as Zeile[];
  if (!g) return null;
  const [[turnier], { alle }] = g.turnier_id
    ? await Promise.all([turniereLesen({ id: g.turnier_id as string }, ich, jetzt, db), spieleRoh(g.turnier_id as string, db)])
    : [[{ ...forderungsTurnier(g, jetzt), runden: 1 }], { alle: new Map<string, Zeile>() }];
  const k = spielKurz(g, alle, ich, jetzt), begonnen = (g.termin as Date) <= jetzt, zuAlt = k.status === 'fertig' && !ansehbar(g.termin as Date, jetzt);
  const ids = [k.a ? g.a_spieler : null, k.b ? g.b_spieler : null].filter(Boolean) as string[];
  const bilder = new Map((ids.length ? await db`select id::text as id, daten from tco.tour_spieler where id = any(${ids}::bigint[])` : [])
    .map((s) => [s.id as string, (s.daten as TourSpieler).aussehen]));
  // Computergegner: Aussehen fest aus dem Namen (Vera Volley ist eine Spielerin)
  const aussehen = (sp: unknown, da: SeiteKurz | null): Aussehen | null => (!da ? null : da.cpu ? cpuAussehen(da.name) : sp ? bilder.get(sp as string) ?? null : null);
  const { runden: _r, ...t } = turnier;
  return {
    id: k.id, turnier: t as TurnierKurz, runde: k.runde, termin: k.termin, status: k.status,
    namen: [k.a?.name ?? 'noch offen', k.b?.name ?? 'noch offen'] as [string, string],
    aussehen: [aussehen(g.a_spieler, k.a), aussehen(g.b_spieler, k.b)] as [Aussehen | null, Aussehen | null],
    duell: begonnen && !zuAlt ? (g.duell as DuellOpt | null) : null,
    ergebnis: begonnen && g.status === 'fertig' ? (g.ergebnis as DuellErgebnis | null) : null,
    stand: g.stand as number,
    nachspielbar: !zuAlt && (!begonnen || !g.duell || (g.duell as DuellOpt).version === MOTOR_VERSION),
    wechsel: wechselSicht(g, k, jetzt),
  };
}
