import {
  BAUM, RUNDEN_NAME, achsenCpu, achsenVon, coach, cpuAussehen, profil, staerke, staerkeCpu, staerkenSchwaechen, sterne,
  type Achse, type Aussehen, type CoachId, type Kategorie, type TourSpieler, type ZugId,
} from '../../web/tennis/tour/regeln.js';
import type { DuellErgebnis } from '../../web/tennis/tour/duell.js';
import { planTipp, type PlanTipp } from '../../web/tennis/tour/plan.js';
import type { PlanId, Profil, StilId } from '../../web/tennis/logik/spieler.js';
import { DB, type Db } from '../verein.js';
import { rangliste } from './rangliste.js';
import { SPIEL_MINUTEN } from './regeln.js';
import type { SpielKurz } from './sicht.js';

/**
 * Club-Tour – Gegnerprofil: was jeder über einen Teilnehmer sehen darf. Kennung wie in der Rangliste: s<Nummer> für
 * Tour-Spieler, c<Name> für Computergegner.
 * Bewusst nicht dabei: der Matchplan (bleibt geheim) sowie Kraft und Form – die bucht schon das Rechnen, sie verrieten das
 * Ergebnis, während das Spiel noch als „läuft“ gilt. Auch die Spiele zählen erst, wenn sie im Tableau entschieden sind.
 * Forderungsspiele gehen nur die beiden Beteiligten an: Sie stehen nur im direkten Vergleich mit einem selbst; echtes Tennis und Coach ebenso.
 */
export interface ProfilSpiel { id: string; termin: string; turnier: string; kategorie: Kategorie | null; runde: string; gegner: string; saetze: [number, number][] | null; gewonnen: boolean }
export interface SpielerProfil {
  wer: string; name: string; mitglied: string | null; cpu: boolean; ich: boolean; aussehen: Aussehen;
  hand: 'rechts' | 'links'; rueckhand: 'ein' | 'beid' | null; stil: StilId; zuege: ZugId[]; spezial: string[];
  sterne: number; achsen: Achse[]; staerken: string[]; schwaechen: string[];
  rang: number | null; punkte: number; turniere: number; titel: number; bilanz: [number, number]; spiele: ProfilSpiel[];
  vergleich: ProfilVergleich | null;
}
/** nur für den eigenen Tour-Spieler: seine Werte, die Spiele gegeneinander (hier auch Forderungsspiele) und der Tipp zum Matchplan (`coach`: Name des eigenen Coachs) */
export interface ProfilVergleich { name: string; sterne: number; achsen: Achse[]; bilanz: [number, number]; spiele: ProfilSpiel[]; tipp: PlanTipp & { coach: string | null } }
/** So viele Ergebnisse zeigt das Profil */
const SPIELE = 10;

type Figur = Pick<SpielerProfil, 'name' | 'mitglied' | 'cpu' | 'aussehen' | 'hand' | 'rueckhand' | 'stil' | 'zuege' | 'spezial' | 'sterne' | 'achsen'>;
/** `werte`: Profil für den Tipp, ausgeruht und ohne Form – geht nicht an den Browser */
interface Gefunden { figur: Figur; werte: Profil }

async function figurSpieler(id: string, db: Db): Promise<Gefunden | null> {
  const [z] = await db`select s.name, s.daten, nullif(trim(coalesce(m.vorname, '') || ' ' || coalesce(m.nachname, '')), '') as mitglied
                         from tco.tour_spieler s left join tco.mitglieder m on m.adrnr = s.adrnr where s.id = ${id}`;
  if (!z) return null;
  const s = z.daten as TourSpieler;
  return { werte: profil(s), figur: {
    name: z.name as string, mitglied: z.mitglied as string | null, cpu: false, aussehen: s.aussehen, hand: s.hand, rueckhand: s.rueckhand, stil: s.stil, zuege: s.zuege,
    spezial: BAUM.filter((k) => k.spezial && s.skills.includes(k.id)).map((k) => k.name), sterne: sterne(staerke(s)), achsen: achsenVon(s),
  } };
}
/** Computergegner bekommen je Turnier neue Werte: Es gilt das zuletzt ausgeloste Turnier. Gelesen wird die erste Runde – spätere Runden verrieten ein Weiterkommen. */
async function figurCpu(name: string, db: Db): Promise<Gefunden | null> {
  const [z] = await db`select case when a_name = ${name} and a_cpu is not null then a_cpu else b_cpu end as cpu from tco.tour_spiele
                        where turnier_id is not null and runde = 0 and ((a_cpu is not null and a_name = ${name}) or (b_cpu is not null and b_name = ${name}))
                        order by termin desc, id desc limit 1`;
  if (!z) return null;
  const p = z.cpu as Profil;
  return { werte: p, figur: { name, mitglied: null, cpu: true, aussehen: cpuAussehen(name), hand: p.hand, rueckhand: p.rueckhandArt ?? null, stil: p.stil, zuege: [], spezial: [], sterne: sterne(staerkeCpu(p)), achsen: achsenCpu(p) } };
}

const alsSpiel = (g: Record<string, unknown>): ProfilSpiel => {
  const a = g.a as boolean, s = g.saetze as DuellErgebnis['saetze'] | null;
  return {
    id: g.id as string, termin: (g.termin as Date).toISOString(), turnier: (g.turnier as string | null) ?? 'Forderungsspiel', kategorie: g.kategorie as Kategorie | null,
    runde: g.turnier ? RUNDEN_NAME(g.runden as number, g.runde as number) : 'außer der Reihe', gegner: ((a ? g.b_name : g.a_name) as string | null) ?? 'kein Gegner',
    saetze: s ? s.map((x): [number, number] => (a ? [x[0], x[1]] : [x[1], x[0]])) : null, gewonnen: g.sieger === (a ? 0 : 1),
  };
};
async function vergleichen({ figur, werte }: Gefunden, wer: string, ich: string, sichtbar: Date, db: Db): Promise<ProfilVergleich | null> {
  const [z] = await db`select name, daten, trainer from tco.tour_spieler where id = ${ich}`;
  if (!z) return null;
  const s = z.daten as TourSpieler, meins = profil(s), wert = wer.slice(1);
  const gegenA = figur.cpu ? db`(g.a_cpu is not null and g.a_name = ${wert})` : db`g.a_spieler = ${wert}`, gegenB = figur.cpu ? db`(g.b_cpu is not null and g.b_name = ${wert})` : db`g.b_spieler = ${wert}`;
  const l = (await db`select g.id::text as id, g.termin, g.runde, t.runden, t.name as turnier, t.kategorie, g.a_name, g.b_name, g.sieger, g.ergebnis->'saetze' as saetze, coalesce(g.a_spieler = ${ich}, false) as a
                        from tco.tour_spiele g left join tco.tour_turniere t on t.id = g.turnier_id
                       where g.status = 'fertig' and g.termin <= ${sichtbar} and ((g.a_spieler = ${ich} and ${gegenB}) or (g.b_spieler = ${ich} and ${gegenA}))
                       order by g.termin desc, g.id desc`).map(alsSpiel);
  const siege = l.filter((x) => x.gewonnen).length;
  return {
    name: z.name as string, sterne: sterne(staerke(s)),
    // gegen Computergegner dieselben fünf Achsen, sonst alle acht
    achsen: figur.cpu ? achsenCpu(meins) : achsenVon(s), bilanz: [siege, l.length - siege], spiele: l.slice(0, SPIELE),
    tipp: { ...planTipp(meins, werte), coach: coach(z.trainer as CoachId | null)?.name ?? null },
  };
}

/** Vor dem eigenen Spiel: der gewählte Matchplan und der Tipp gegen diesen Gegner (null, solange er nicht feststeht) */
export interface Vorbereitung { plan: PlanId; tipp: PlanTipp | null }
/** nur für das eigene Spiel vor dem Beginn; `k` ist die Sicht darauf – ein noch nicht sichtbarer Gegner bleibt geheim */
export async function vorbereitungLesen(k: SpielKurz | null, ich: string, db: Db = DB): Promise<Vorbereitung | null> {
  const seite = k?.a?.ich ? 'a' : k?.b?.ich ? 'b' : null;
  if (!k || !seite || k.status !== 'offen') return null;
  const [g] = await db`select g.a_cpu, g.b_cpu, sa.daten as a_daten, sb.daten as b_daten,
                              case when g.forderung_id is null then m.plan when f.von_spieler = ${ich} then f.plan_von else f.plan_an end as plan
                         from tco.tour_spiele g left join tco.tour_spieler sa on sa.id = g.a_spieler left join tco.tour_spieler sb on sb.id = g.b_spieler
                         left join tco.tour_forderungen f on f.id = g.forderung_id left join tco.tour_meldungen m on m.turnier_id = g.turnier_id and m.spieler_id = ${ich}
                        where g.id = ${k.id}`;
  if (!g) return null;
  const andere = seite === 'a' ? 'b' : 'a', meins = g[`${seite}_daten`] as TourSpieler | null, er = g[`${andere}_daten`] as TourSpieler | null;
  const gegner = !k[andere] ? null : er ? profil(er) : (g[`${andere}_cpu`] as Profil | null);
  return { plan: (g.plan as PlanId | null) ?? 'sicher', tipp: meins && gegner ? planTipp(profil(meins), gegner) : null };
}

/** `ich` = eigener Tour-Spieler; null, wenn es den Teilnehmer nicht gibt */
export async function profilLesen(wer: string, ich: string | null, jetzt: Date, db: Db = DB): Promise<SpielerProfil | null> {
  const id = wer.startsWith('s') ? wer.slice(1) : null, cpu = id ? null : wer.slice(1);
  const gefunden = id ? await figurSpieler(id, db) : await figurCpu(cpu!, db);
  if (!gefunden) return null;
  const { figur } = gefunden;
  const sichtbar = new Date(jetzt.getTime() - SPIEL_MINUTEN * 60000);
  const istA = id ? db`g.a_spieler = ${id}` : db`(g.a_cpu is not null and g.a_name = ${cpu})`, istB = id ? db`g.b_spieler = ${id}` : db`(g.b_cpu is not null and g.b_name = ${cpu})`;
  const [liste, rang, vergleich] = await Promise.all([
    db`select g.id::text as id, g.termin, g.runde, t.runden, t.name as turnier, t.kategorie, g.a_name, g.b_name, g.sieger, g.ergebnis->'saetze' as saetze, coalesce(${istA}, false) as a,
              count(*) over ()::int as alle, (count(*) filter (where g.sieger = case when ${istA} then 0 else 1 end) over ())::int as siege
         from tco.tour_spiele g join tco.tour_turniere t on t.id = g.turnier_id
        where g.status = 'fertig' and g.termin <= ${sichtbar} and (${istA} or ${istB})
        order by g.termin desc, g.id desc limit ${SPIELE}`,
    rangliste(jetzt, db),
    ich && ich !== id ? vergleichen(gefunden, wer, ich, sichtbar, db) : null,
  ]);
  const r = rang.find((x) => x.schluessel === wer), siege = (liste[0]?.siege as number | undefined) ?? 0, alle = (liste[0]?.alle as number | undefined) ?? 0;
  return {
    wer, ...figur, ich: !!id && id === ich, ...staerkenSchwaechen(figur.achsen),
    rang: r?.platz ?? null, punkte: r?.punkte ?? 0, turniere: r?.turniere ?? 0, titel: r?.tassen ?? 0, bilanz: [siege, alle - siege],
    spiele: liste.map(alsSpiel), vergleich,
  };
}
