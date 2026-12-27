import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { addTage, dat, runden } from '../format.js';
import { minuten } from '../halle/preis.js';
import { istJugendtraining, kalenderStunden, type KalenderEintrag } from '../jt/pruefung.js';
import { trainerLesen } from '../jt/logik.js';
import { trainingsfreiLesen } from '../trainingsplan/logik.js';
import { festeLesen, festeLoeschen, festeSpeichern, festeTermine, wiederkehrend, type BelegungArt, type FesteBelegung, type TrainerEinteilung } from './belegungen.js';
import { aboBeenden, belegungLesen, hhmm, isoWochentag, jetzt, plaetzeLesen, type Belegung, type Platz } from './logik.js';
import { kombinationen } from './serie.js';

/**
 * Trainingsplaner (Platzverwaltung → Feste Zeiten → Wochenplan): Jugendtraining und andere wiederkehrende
 * Belegungen je Saison im Wochenbild planen, zusammen mit Serien der Mannschaften und Mitglieder-Abos.
 *
 * Ein Training besteht aus einem oder mehreren Zeiträumen – jeder ist eine Zeile in tco.platzbelegungen, verbunden über
 * training_id – mit Trainern je Zeitraum (tco.platzbelegung_trainer). Buchungskalender, Statistik und Stundenprüfung lesen
 * dieselben Zeilen; hier gibt es keine zweite Datenhaltung.
 *
 * Ferienfreigabe (ferien_frei): an trainingsfreien Tagen laut Trainingsplan belegt das Training den Platz nicht.
 */

export type PlanerArt = 'HALLE' | 'FREI';
export interface PlanerSaison { key: string; name: string; von: string; bis: string }

/** Winter 16.09.–30.04., Sommer 01.05.–15.09. – Schlüssel W/S + Jahr des Beginns */
export function planerSaison(key: string): PlanerSaison {
  const j = Number(key.slice(1));
  return key[0] === 'W'
    ? { key, name: `Winter ${j}/${String(j + 1).slice(2)}`, von: `${j}-09-16`, bis: `${j + 1}-04-30` }
    : { key, name: `Sommer ${j}`, von: `${j}-05-01`, bis: `${j}-09-15` };
}

/** laufende Saison und die drei folgenden */
export function planerSaisonen(heute: string): PlanerSaison[] {
  const j = Number(heute.slice(0, 4));
  const alle = [j - 1, j, j + 1, j + 2].flatMap((x) => [planerSaison(`S${x}`), planerSaison(`W${x}`)]);
  const i = alle.findIndex((s) => heute <= s.bis);
  return alle.slice(i, i + 4);
}

export interface TrainingEingabe {
  /** bisherige Zeiträume des Trainings; fehlt einer in `zeitraeume`, wird er gelöscht */
  ids: number[];
  bezeichnung: string; art: BelegungArt; gruppe: string | null; hinweis: string | null; ferien_frei: boolean; status: 'AKTIV' | 'ENTWURF' | 'INAKTIV';
  zeitraeume: { id?: number | null; datum_von: string; datum_bis: string; wochentage: string; zeit_von: string; zeit_bis: string; plaetze: number[]; trainer: TrainerEinteilung[] }[];
}

export interface Konflikt { datum: string; platz: string; von: string; bis: string; mit: string }
export interface FreierTermin { datum: string; grund: string; stunden: number }

const ende = (z: string) => (z === '24:00' ? 1440 : minuten(z) || 1440);

/** Trainer prüfen: bekannt, Datum im Zeitraum, Uhrzeit im Training */
function trainerPruefen(z: TrainingEingabe['zeitraeume'][number], bekannt: Set<string>) {
  for (const t of z.trainer) {
    if (!bekannt.has(t.adrnr)) throw new BusinessError('Bitte nur Personen wählen, die unter Jugendtraining → Trainer als Trainer geführt sind.');
    const von = t.datum_von ?? z.datum_von, bis = t.datum_bis ?? z.datum_bis;
    if (bis < von) throw new BusinessError('Trainer: Das Ende liegt vor dem Beginn.');
    if (von < z.datum_von || bis > z.datum_bis) throw new BusinessError(`Trainer: Das Datum muss im Zeitraum ${dat(z.datum_von)} bis ${dat(z.datum_bis)} liegen.`);
    if (!t.zeit_von !== !t.zeit_bis) throw new BusinessError('Trainer: Bitte Beginn und Ende der Uhrzeit angeben – oder beides leer lassen.');
    if (t.zeit_von && t.zeit_bis) {
      if (ende(t.zeit_bis) <= minuten(t.zeit_von)) throw new BusinessError('Trainer: Die Endzeit liegt vor der Startzeit.');
      if (minuten(t.zeit_von) < minuten(z.zeit_von) || ende(t.zeit_bis) > ende(z.zeit_bis)) throw new BusinessError(`Trainer: Die Uhrzeit muss zwischen ${z.zeit_von} und ${z.zeit_bis} Uhr liegen.`);
    }
  }
}

/** Alle Zeilen eines Trainings – vor dem Ändern: gehören die ids wirklich zusammen? */
async function zusammengehoerig(tx: Db, ids: number[]) {
  if (!ids.length) return;
  const rows = await tx`select id, training_id from tco.platzbelegungen where id = any(${ids}::int[]) for update`;
  if (rows.length !== ids.length) throw new BusinessError('Das Training wurde zwischenzeitlich geändert – bitte neu laden.');
  if (ids.length > 1 && (rows[0].training_id === null || new Set(rows.map((r) => r.training_id)).size > 1)) throw new BusinessError('Die Zeiträume gehören nicht zum selben Training.');
}

/** Training mit allen Zeiträumen und Trainern sichern */
export async function trainingSpeichern(tx: Db, e: TrainingEingabe): Promise<{ id: number; text: string }> {
  await zusammengehoerig(tx, e.ids);
  const bekannt = new Set((await trainerLesen(tx)).map((t) => t.adrnr));
  // früher eingeteilte Trainer, die inzwischen keine mehr sind, bleiben an ihrem Zeitraum erlaubt
  if (e.ids.length) for (const t of await tx`select distinct adrnr from tco.platzbelegung_trainer where belegung_id = any(${e.ids}::int[])`) bekannt.add(t.adrnr);
  const behalten = e.zeitraeume.map((z) => z.id).filter((x): x is number => !!x);
  if (behalten.some((id) => !e.ids.includes(id)) || new Set(behalten).size !== behalten.length) throw new BusinessError('Ein Zeitraum gehört nicht zu diesem Training.');
  for (const id of e.ids) if (!behalten.includes(id)) await festeLoeschen(tx, id);
  const ids: number[] = [];
  for (const z of e.zeitraeume) {
    trainerPruefen(z, bekannt);
    const r = await festeSpeichern(tx, z.id ?? null, {
      bezeichnung: e.bezeichnung, art: e.art, plaetze: z.plaetze, wochentage: z.wochentage, datum_von: z.datum_von, datum_bis: z.datum_bis,
      zeit_von: z.zeit_von, zeit_bis: z.zeit_bis, hinweis: e.hinweis, aktiv: e.status === 'AKTIV', ferien_frei: e.ferien_frei, entwurf: e.status === 'ENTWURF', gruppe: e.gruppe,
    });
    ids.push(r.id);
    await tx`delete from tco.platzbelegung_trainer where belegung_id = ${r.id}`;
    for (const t of z.trainer) {
      await tx`insert into tco.platzbelegung_trainer (belegung_id, adrnr, datum_von, datum_bis, zeit_von, zeit_bis)
               values (${r.id}, ${t.adrnr}, ${t.datum_von}, ${t.datum_bis}, ${t.zeit_von}, ${t.zeit_bis === '24:00' ? '00:00' : t.zeit_bis})`;
    }
  }
  await tx`update tco.platzbelegungen set training_id = ${ids.length > 1 ? Math.min(...ids) : null} where id = any(${ids}::int[])`;
  return { id: ids[0], text: `„${e.bezeichnung}“ ${e.status === 'ENTWURF' ? 'als Entwurf ' : ''}gesichert${ids.length > 1 ? ` (${ids.length} Zeiträume)` : ''}.` };
}

export async function trainingLoeschen(tx: Db, ids: number[]): Promise<string> {
  await zusammengehoerig(tx, ids);
  let text = '';
  for (const id of ids) text = await festeLoeschen(tx, id);
  return text;
}

type Fest = Pick<FesteBelegung, 'id' | 'datum_von' | 'datum_bis' | 'wochentage' | 'zeit_von' | 'zeit_bis' | 'plaetze' | 'bezeichnung' | 'art' | 'hinweis' | 'quelle' | 'ferien_frei' | 'ausfall'>;
/** Termine unabhängig von Status und Ferienfreigabe */
const alleTermine = (f: Fest, plaetze: number[], von: string, bis: string) => festeTermine([{ ...f, aktiv: true, frei: undefined } as unknown as FesteBelegung], plaetze, von, bis);

/** Zählt nicht als Überschneidung: gerade ausgewählte Zeiten und die alten Abos „Jugendtraining“ (die eigenen Stunden, doppelt geführt) */
const zaehltNicht = (b: Belegung) => (b.reserviert && !b.abo) || (!b.fest && istJugendtraining(b.kunde));

function auswerten(f: Fest, eigene: number[], plaetze: Platz[], belegt: Belegung[], ferien: Map<string, string>, ab: string, bis: string) {
  const ids = plaetze.map((p) => p.id);
  const termine = alleTermine(f, ids, ab, bis);
  const serie = wiederkehrend(f);
  const statt = termine.filter((t) => !(serie && f.ferien_frei && ferien.has(t.datum)));
  const frei = serie ? termine.filter((t) => ferien.has(t.datum)) : [];
  const konflikte: Konflikt[] = [];
  for (const t of statt) {
    for (const b of belegt) {
      if (b.platzId !== t.platzId || b.datum !== t.datum || b.von >= t.bis || b.bis <= t.von || zaehltNicht(b) || (b.fest && eigene.includes(b.fest.id))) continue;
      konflikte.push({ datum: t.datum, platz: b.platz, von: hhmm(b.von), bis: hhmm(b.bis), mit: b.fest ? b.fest.bezeichnung : b.kunde || 'Buchung' });
    }
  }
  const jeTag = new Map<string, FreierTermin>();
  for (const t of frei) {
    const x = jeTag.get(t.datum) ?? { datum: t.datum, grund: ferien.get(t.datum)!, stunden: 0 };
    x.stunden = runden(x.stunden + (t.bis - t.von) / 60);
    jeTag.set(t.datum, x);
  }
  return { termine: new Set(statt.map((t) => t.datum)).size, frei: [...jeTag.values()], konflikte: konflikte.sort((a, b) => a.datum.localeCompare(b.datum)) };
}

const ferienMap = async (db: Db, von: string, bis: string) => new Map((await trainingsfreiLesen(db, von, bis)).map((t) => [t.datum, t.text]));

/** höchstens so weit wird die Vorschau gerechnet (Tage) – lang laufende Trainings bleiben schnell */
const VORSCHAU_TAGE = 400;

/** Vorschau zum Dialog: Termine, frei werdende Ferientage und Überschneidungen ab heute */
export async function trainingPruefen(db: Db, e: TrainingEingabe) {
  const heute = jetzt().datum;
  const plaetze = await plaetzeLesen(db, true);
  const beginn = e.zeitraeume.map((z) => z.datum_von).sort()[0];
  const von = beginn > heute ? beginn : heute;
  const letzter = e.zeitraeume.map((z) => z.datum_bis).sort().pop()!;
  const grenze = addTage(von, VORSCHAU_TAGE);
  const bis = letzter < grenze ? letzter : grenze;
  if (bis < von) return { bis, zeitraeume: e.zeitraeume.map(() => ({ termine: 0, frei: [] as FreierTermin[], konflikte: [] as Konflikt[] })) };
  const [belegt, ferien] = [await belegungLesen(db, plaetze, von, bis), await ferienMap(db, von, bis)];
  const fest = e.zeitraeume.map((z, i) => ({ ...z, id: z.id ?? -1 - i, bezeichnung: e.bezeichnung, art: e.art, hinweis: null, quelle: 'PORTAL', ferien_frei: e.ferien_frei, ausfall: [] }) as Fest);
  const erg = fest.map((f) => auswerten(f, e.ids, plaetze, belegt, ferien, von, bis));
  // Zeiträume desselben Trainings, die sich auf demselben Platz überschneiden (z. B. Enddatum vergessen)
  const termine = fest.map((f) => alleTermine(f, plaetze.map((p) => p.id), von, bis));
  for (let i = 1; i < fest.length; i++) for (let k = 0; k < i; k++) {
    const t = termine[i].find((x) => termine[k].some((y) => y.platzId === x.platzId && y.datum === x.datum && y.von < x.bis && y.bis > x.von));
    if (t) erg[i].konflikte.unshift({ datum: t.datum, platz: plaetze.find((p) => p.id === t.platzId)?.name ?? '', von: hhmm(t.von), bis: hhmm(t.bis), mit: `Zeitraum ${k + 1} desselben Trainings` });
  }
  return { bis, zeitraeume: erg };
}

export interface PlatzSuche {
  /** Zeiträume des Trainings, das gerade bearbeitet wird – zählen nicht als belegt */
  ids: number[];
  zeitraum: Pick<TrainingEingabe['zeitraeume'][number], 'datum_von' | 'datum_bis' | 'wochentage' | 'zeit_von' | 'zeit_bis'>;
  ferien_frei: boolean; art: PlanerArt | null; anzahl: number;
  /** nur diese Tage prüfen – für „alle zwei Wochen“ und „monatlich“, die als einzelne Termine angelegt werden */
  nur?: string[] | null;
}

/**
 * „Freie Plätze suchen“ im Dialog „Feste Zeit anlegen“ (26.12.2026): Für eine Veranstaltung, Sperrzeit oder ein Training, das n Plätze
 * braucht, aber keine bestimmten – z. B. ein Medenspiel auf drei Freiplätzen. Zeigt je Platz, an wie vielen Terminen er frei ist, und
 * schlägt Kombinationen vor (dieselbe Rechnung wie bei der Serie). Sichert nichts; die Auswahl landet als feste Plätze im Zeitraum.
 */
export async function freiePlaetzeSuchen(db: Db, e: PlatzSuche) {
  const heute = jetzt().datum;
  const z = e.zeitraum;
  const plaetze = (await plaetzeLesen(db, true)).filter((p) => !e.art || p.art === e.art);
  if (!plaetze.length) throw new BusinessError('Keine passenden aktiven Plätze.');
  if (e.anzahl > plaetze.length) throw new BusinessError(`Es gibt nur ${plaetze.length} passende Plätze.`);
  const von = z.datum_von > heute ? z.datum_von : heute;
  const grenze = addTage(von, VORSCHAU_TAGE);
  const bis = z.datum_bis < grenze ? z.datum_bis : grenze;
  if (bis < von) throw new BusinessError('Der Zeitraum liegt in der Vergangenheit.');
  const [belegt, ferien] = [await belegungLesen(db, plaetze, von, bis), await ferienMap(db, von, bis)];
  const f = { ...z, id: -1, plaetze: [], bezeichnung: '', art: 'VERANSTALTUNG', hinweis: null, quelle: 'PORTAL', ferien_frei: e.ferien_frei, ausfall: [] } as Fest;
  const serie = wiederkehrend(f);
  const termine = alleTermine(f, plaetze.map((p) => p.id), von, bis).filter((t) => !(serie && e.ferien_frei && ferien.has(t.datum)));
  const tage = [...new Set(termine.map((t) => t.datum))].filter((d) => !e.nur?.length || e.nur.includes(d)).sort();
  if (!tage.length) throw new BusinessError('Im Zeitraum liegt kein Termin.');
  const liste = plaetze.map((p) => {
    const t = tage.map((d) => {
      const x = termine.find((y) => y.platzId === p.id && y.datum === d)!;
      const b = belegt.find((y) => y.platzId === p.id && y.datum === d && y.von < x.bis && y.bis > x.von && !zaehltNicht(y) && !(y.fest && e.ids.includes(y.fest.id)));
      return b ? `${hhmm(b.von)}–${hhmm(b.bis)} ${b.fest ? b.fest.bezeichnung : b.kunde || 'Buchung'}` : null;
    });
    return { id: p.id, name: p.name, art: p.art, termine: t, frei: t.filter((x) => !x).length };
  });
  return {
    termine: tage.length, bis,
    plaetze: liste.map((p) => ({ id: p.id, name: p.name, art: p.art, frei: p.frei, belegt: p.termine.map((k, i) => (k ? `${dat(tage[i])} ${k}` : null)).filter(Boolean).slice(0, 3) })),
    kombinationen: kombinationen(liste, e.anzahl, tage.length),
  };
}

/** Stammdaten für „Feste Zeit anlegen“ außerhalb des Wochenplans: Plätze, Trainer und die laufende Saison als Vorgabe für das Ende */
export async function planerStamm(db: Db) {
  const heute = jetzt().datum;
  return {
    heute, saison: planerSaisonen(heute)[0],
    plaetze: (await plaetzeLesen(db, true)).map((p) => ({ id: p.id, name: p.name, art: p.art })),
    trainer: (await trainerLesen(db)).map((t) => ({ adrnr: t.adrnr, name: t.name })),
  };
}

/** alte Abos „Jugendtraining“ (aus der Zeit vor den festen Belegungen): belegen die Halle zusätzlich, auch in den Ferien */
async function altAbos(db: Db, plaetze: Platz[], heute: string) {
  const rows = (await db`
    select b.bid, b.datum::text as datum, b.kunde, b.platz, to_char(b.time_start, 'HH24:MI') as von, to_char(b.time_ende, 'HH24:MI') as bis
      from tco.bookings b
     where b.status = '3' and b.datum >= ${heute}::date and upper(b.kunde) like '%JUGEND%' and b.time_start is not null and b.time_ende is not null
     order by b.bid, b.datum`).filter((r) => istJugendtraining(r.kunde));
  if (!rows.length) return [];
  const bis = rows.map((r) => r.datum as string).sort().pop()!;
  // ohne Ferien: ein Ferientermin gilt als abgedeckt, weil dort bewusst kein Training ist
  const fest = festeTermine(await festeLesen(db, heute, bis, true, true), plaetze.map((p) => p.id), heute, bis).filter((t) => istJugendtraining(t.bezeichnung));
  const platzId = new Map(plaetze.flatMap((p) => [p.name, ...String(p.aliase ?? '').split(',')].map((n) => [n.trim().toUpperCase(), p.id] as const)));
  const out = new Map<string, { bid: string; kunde: string; wochentag: number; von: string; bis: string; letzter: string; termine: number; ohneTraining: number }>();
  for (const r of rows) {
    const a = out.get(r.bid) ?? { bid: r.bid, kunde: r.kunde, wochentag: isoWochentag(r.datum), von: r.von, bis: r.bis, letzter: r.datum, termine: 0, ohneTraining: 0 };
    a.termine++; a.letzter = r.datum;
    const id = platzId.get(String(r.platz ?? '').trim().toUpperCase());
    // Minutenscharf: mehrere Trainings hintereinander decken ein langes Abo gemeinsam ab
    let offen = minuten(r.von);
    for (const t of fest.filter((x) => x.datum === r.datum && (id === undefined || x.platzId === id)).sort((x, y) => x.von - y.von)) if (t.von <= offen && t.bis > offen) offen = t.bis;
    if (offen < ende(r.bis)) a.ohneTraining++;
    out.set(r.bid, a);
  }
  return [...out.values()].sort((a, b) => a.wochentag - b.wochentag || a.von.localeCompare(b.von));
}

/** In einer laufenden oder künftigen Saison zählen nur Serien und Abos, die noch laufen; eine vergangene Saison zeigt alle (Rückblick) */
const serienAb = (saison: PlanerSaison, heute: string): string => (saison.bis >= heute ? heute : saison.von);

/**
 * Serien und Abos aus dem Buchungskalender: je Abo-Nummer, Wochentag und Uhrzeit ein Block (ab zwei Terminen in der Saison).
 * `ab`: Blöcke, deren letzter Termin davor liegt, sind beendet und fallen weg (27.12.2026).
 */
async function serienLesen(db: Db, plaetze: Platz[], saison: PlanerSaison, ab: string) {
  const namen = plaetze.flatMap((p) => [p.name, ...String(p.aliase ?? '').split(',')].map((n) => n.trim().toUpperCase()).filter(Boolean));
  return (await db`
    select bid, min(kunde) as kunde, min(platz) as platz, extract(isodow from datum)::int as wochentag, to_char(time_start, 'HH24:MI') as von, to_char(time_ende, 'HH24:MI') as bis,
           min(datum)::text as erster, max(datum)::text as letzter, count(*)::int as termine, max(gruppe_id) as gruppe_id,
           bool_and(coalesce(assigned, '') = 'X' and coalesce(preis, 0) = 0) as intern
      from tco.bookings
     where status = '3' and datum between ${saison.von} and ${saison.bis} and time_start is not null and time_ende is not null
       and upper(trim(coalesce(platz, ''))) = any(${namen})
     group by bid, extract(isodow from datum), time_start, time_ende
     having count(*) > 1 and max(datum) >= ${ab}::date order by 4, 5`)
    .filter((r) => !istJugendtraining(r.kunde))
    .map((r) => ({ bid: r.bid as string, kunde: r.kunde as string, platz: r.platz as string, wochentag: r.wochentag as number, von: r.von as string, bis: (r.bis === '00:00' ? '24:00' : r.bis) as string,
      erster: r.erster as string, letzter: r.letzter as string, termine: r.termine as number, serie: r.gruppe_id !== null || r.intern === true }));
}

/** Termin einer Woche, der nicht zu den wiederkehrenden Blöcken des Wochenplans gehört */
export interface WochenTermin {
  schluessel: string; bid: string | null; fest: number | null; datum: string; platzId: number; platz: string; von: string; bis: string; titel: string;
  /** BUCHUNG = Einzelbuchung, ABO = einzelner (z. B. verlegter) Termin eines Abos, TAG = Belegung an einem Tag (Veranstaltung), RESERVIERT = Abo-Stunde wartet auf Freigabe */
  art: 'BUCHUNG' | 'ABO' | 'TAG' | 'RESERVIERT';
}

/**
 * Eine Kalenderwoche zum Wochenplan („Einzelbuchungen zeigen“, 26.12.2026): alles, was in dieser Woche zusätzlich zu Training, Serien
 * und Abos belegt ist, und welche der wiederkehrenden Blöcke stattfinden (`laeuft`) – in den Ferien ruht z. B. das Training.
 */
export async function planerWoche(db: Db, key: string, art: PlanerArt, montag: string) {
  const saison = planerSaison(key);
  const sonntag = addTage(montag, 6);
  if (isoWochentag(montag) !== 1) throw new BusinessError('Bitte einen Montag angeben.');
  if (sonntag < saison.von || montag > saison.bis) throw new BusinessError(`Die Woche liegt nicht in ${saison.name}.`);
  const plaetze = (await plaetzeLesen(db, true)).filter((p) => p.art === art);
  const belegt = plaetze.length ? await belegungLesen(db, plaetze, montag, sonntag) : [];
  const feste = await festeLesen(db, montag, sonntag);
  const imPlan = new Set(feste.filter((f) => wiederkehrend(f)).map((f) => f.id));
  const serien = new Set((await serienLesen(db, plaetze, saison, serienAb(saison, jetzt().datum))).map((x) => `${x.bid}|${x.wochentag}|${x.von}|${x.bis}`));
  const termine = new Map<string, WochenTermin>();
  const laeuft = { feste: new Set<string>(), serien: new Set<string>() };
  for (const b of belegt) {
    if (b.reserviert && !b.abo) continue; // gerade in Auswahl, noch keine Buchung
    const von = hhmm(b.von), bis = hhmm(b.bis);
    if (b.fest && imPlan.has(b.fest.id)) { laeuft.feste.add(`${b.fest.id}|${b.datum}`); continue; }
    if (!b.fest && !b.abo) {
      if (serien.has(`${b.bid}|${isoWochentag(b.datum)}|${von}|${bis}`)) { laeuft.serien.add(`${b.bid}|${b.datum}|${von}`); continue; }
      // altes Abo „Jugendtraining“ neben dem Training selbst: dieselbe Stunde nicht doppelt zeigen
      if (b.status === '3' && istJugendtraining(b.kunde) && belegt.some((f) => f.fest && f.platzId === b.platzId && f.datum === b.datum && f.von < b.bis && f.bis > b.von)) continue;
    }
    const wer = b.fest ? `f${b.fest.id}` : b.abo ? `w${b.wunsch?.id ?? b.kunde}-${b.platzId}` : `b${b.bid}-${b.platzId}`;
    const schluessel = `${wer}-${b.datum}-${von}`;
    const da = termine.get(schluessel);
    if (da) { da.platz += `, ${b.platz}`; continue; } // Veranstaltung auf mehreren Plätzen = ein Block
    termine.set(schluessel, {
      schluessel, bid: b.fest || b.abo ? null : b.bid, fest: b.fest?.id ?? null, datum: b.datum, platzId: b.platzId, platz: plaetze.find((p) => p.id === b.platzId)?.name ?? b.platz, von, bis,
      titel: b.fest?.bezeichnung ?? (b.wunsch?.name || b.kunde || 'Buchung'), art: b.fest ? 'TAG' : b.abo ? 'RESERVIERT' : b.status === '3' ? 'ABO' : 'BUCHUNG',
    });
  }
  return { montag, sonntag, termine: [...termine.values()], laeuft: { feste: [...laeuft.feste], serien: [...laeuft.serien] }, frei: Object.fromEntries(await ferienMap(db, montag, sonntag)) as Record<string, string> };
}

export async function planerLesen(db: Db, key: string | null, art: PlanerArt) {
  const heute = jetzt().datum;
  const saisonen = planerSaisonen(heute);
  const saison = saisonen.find((s) => s.key === key) ?? saisonen[0];
  const alle = await plaetzeLesen(db, true);
  const plaetze = alle.filter((p) => p.art === art);
  const ids = plaetze.map((p) => p.id);
  const ab = heute > saison.von ? heute : saison.von;
  const trainer = (await trainerLesen(db)).map((t) => ({ adrnr: t.adrnr, name: t.name }));
  const feste = (await festeLesen(db, saison.von, saison.bis)).filter((f) => wiederkehrend(f) && (f.aktiv || f.entwurf) && (!f.plaetze.length || f.plaetze.some((p) => ids.includes(p))));
  const belegt = plaetze.length ? await belegungLesen(db, plaetze, ab, saison.bis) : [];
  const ferien = await ferienMap(db, ab, saison.bis);

  const bloecke = feste.map((f) => {
    const { frei: _f, ausfall: _a, ...rest } = f;
    return { ...rest, ...auswerten(f, feste.filter((x) => x.id === f.id || (f.training_id !== null && x.training_id === f.training_id)).map((x) => x.id), plaetze, belegt, ferien, ab, saison.bis) };
  });

  // Kennzahlen: Zeiten auf demselben Platz zählen nur einmal (auch wenn zwei Belegungen übereinander liegen)
  const geplant = feste.filter((f) => ['TRAINING', 'SCHNUPPER'].includes(f.art));
  const eintraege = (l: FesteBelegung[], von: string, bis: string, nur?: Map<string, string>): KalenderEintrag[] => l.flatMap((f) => alleTermine(f, ids, von, bis)
    .filter((t) => !nur || nur.has(t.datum)).map((t) => ({ datum: t.datum, platz: String(t.platzId), von: t.von, bis: t.bis, bezeichnung: t.bezeichnung, hinweis: null })));
  const summe = (l: KalenderEintrag[]) => {
    const je = new Map<string, KalenderEintrag[]>();
    for (const x of l) je.set(x.datum, [...(je.get(x.datum) ?? []), x]);
    return runden([...je.values()].reduce((s, x) => s + kalenderStunden(x).stunden, 0));
  };
  const kennzahlen = {
    /** Trainingsstunden der Woche ab heute bzw. Saisonbeginn */
    woche: summe(eintraege(geplant, ab, addTage(ab, 6))),
    /** Stunden, die bis Saisonende in den Ferien frei sind, und wie viele es mit allen Trainings wären */
    ferien: summe(eintraege(geplant.filter((f) => f.ferien_frei && f.aktiv), ab, saison.bis, ferien)),
    ferienMoeglich: summe(eintraege(geplant.filter((f) => f.aktiv), ab, saison.bis, ferien)),
  };

  const serien = await serienLesen(db, plaetze, saison, serienAb(saison, heute));

  return {
    heute, saison, saisonen, art,
    plaetze: plaetze.map((p) => ({ id: p.id, name: p.name, zeit_von: p.zeit_von, zeit_bis: p.zeit_bis })), allePlaetze: alle.map((p) => ({ id: p.id, name: p.name, art: p.art })),
    kennzahlen, trainer, bloecke, serien, altabos: art === 'HALLE' ? await altAbos(db, plaetze, heute) : [],
    /** für die Saison sind noch keine Ferien geladen – dann wird nichts freigegeben */
    ferienFehlen: !(await db`select 1 from tco.ferien where ferien is not null and datum between ${saison.von} and ${saison.bis} limit 1`).length,
  };
}

/** Entwürfe der Saison gelten ab jetzt: Sie belegen die Plätze im Buchungskalender */
export async function entwuerfeVeroeffentlichen(tx: Db, key: string, art: PlanerArt): Promise<string> {
  const s = planerSaison(key);
  const ids = (await plaetzeLesen(tx, true)).filter((p) => p.art === art).map((p) => p.id);
  const r = await tx`update tco.platzbelegungen set entwurf = false, aktiv = true
                      where entwurf and datum_von <= ${s.bis} and datum_bis >= ${s.von} and (plaetze = '{}' or plaetze && ${ids}::int[]) returning id`;
  if (!r.length) throw new BusinessError('Keine Entwürfe in dieser Saison.');
  return `${r.length} Zeitraum/Zeiträume veröffentlicht – die Plätze sind im Buchungskalender belegt.`;
}

/** Ferienfreigabe für bestehende Trainings einschalten und die doppelten alten Abos ab heute beenden */
export async function ferienfreigabeEinrichten(tx: Db, e: { belegungen: number[]; abos: string[] }): Promise<string> {
  if (!e.belegungen.length && !e.abos.length) throw new BusinessError('Bitte mindestens ein Training oder ein altes Abo wählen.');
  const teile: string[] = [];
  if (e.belegungen.length) {
    const r = await tx`update tco.platzbelegungen set ferien_frei = true where id = any(${e.belegungen}::int[]) and datum_von <> datum_bis and not ferien_frei returning id`;
    teile.push(`${r.length} Trainingszeit(en) geben den Platz in den Ferien frei`);
  }
  for (const bid of e.abos) {
    const [b] = await tx`select kunde from tco.bookings where bid = ${bid} and status = '3' and datum >= ${jetzt().datum} limit 1`;
    if (!b || !istJugendtraining(b.kunde)) throw new BusinessError(`Abo ${bid} ist kein laufendes Abo „Jugendtraining“ – bitte neu laden.`);
    await aboBeenden(tx, bid, jetzt().datum, 'Ersetzt durch die feste Belegung (Trainingsplaner)');
  }
  if (e.abos.length) teile.push(`${e.abos.length} doppelte(s) Abo(s) „Jugendtraining“ ab heute beendet`);
  return `${teile.join(', ')}.`;
}
