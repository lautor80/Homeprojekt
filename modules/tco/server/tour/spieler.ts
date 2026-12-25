import { BusinessError } from '../../../../server/src/errors.js';
import type { Tx } from '../../../../server/src/db.js';
import {
  COACHES, HOECHST_WERT, TRAINER_SPERRE_TAGE, WERT_NAME, coachRabatt, coachesFrei, freischaltbar, knoten, kraftProTag, preis, skillPreis,
  trainingSterne, trainingWoche, type Aussehen, type CoachId, type CoachStand, type Erfolge, type Kategorie, type TourSpieler, type TrainerId, type WertId,
} from '../../web/tennis/tour/regeln.js';
import { gesperrt, kopfFrei, outfitsFrei, tasseFuer, type KollektionStand, type Tasse } from '../../web/tennis/tour/kollektion.js';
import { UEBUNGEN } from '../../web/tennis/logik/uebungen.js';
import { DB, type Db } from '../verein.js';
import { rangliste } from './rangliste.js';
import { SPIEL_MINUTEN, berlinTag, namePruefen, neuPruefen, plusTage, tageZwischen, wocheVon } from './regeln.js';

/**
 * Club-Tour – der Tour-Spieler eines Mitglieds: anlegen, Name und Aussehen ändern, Werte steigern, Skills freischalten,
 * Trainingspunkte aus Übungen, Coach wählen (Spalte `trainer`), Erfolge und freigeschaltete Outfits und Coaches. Genau ein Spieler je Mitglied
 * (Adressnummer aus tco.mitglied_benutzer).
 */
export interface SpielerZeile {
  id: string; adrnr: string; name: string; daten: TourSpieler; kraft: number; form: number; punkte_frei: number; kraft_stand: string;
  trainer: TrainerId | null; trainer_seit: string | null;
}
// als Funktion: beim Laden des Moduls ist DB (verein.ts) im Importkreis noch nicht bereit
const felder = () => DB`id::text as id, adrnr, name, daten, kraft, form, punkte_frei, kraft_stand::text as kraft_stand, trainer, trainer_seit::text as trainer_seit`;

/** Adressnummer des Mitglieds, dem der Benutzer zugeordnet ist */
export async function mitgliedVon(benutzerId: string | null, db: Db = DB): Promise<string | null> {
  if (!benutzerId) return null;
  const [a] = await db`select adrnr from tco.mitglied_benutzer where benutzer_id = ${benutzerId}`;
  return (a?.adrnr as string | undefined) ?? null;
}
export async function spielerLesen(adrnr: string | null, db: Db = DB, sperren = false): Promise<SpielerZeile | null> {
  if (!adrnr) return null;
  const [s] = await db`select ${felder()} from tco.tour_spieler where adrnr = ${adrnr} ${sperren ? db`for update` : db``}`;
  return s ? { ...(s as unknown as SpielerZeile), daten: { ...(s.daten as TourSpieler), name: s.name as string } } : null;
}
const braucht = (s: SpielerZeile | null): SpielerZeile => {
  if (!s) throw new BusinessError('Lege zuerst deinen Tour-Spieler an.');
  return s;
};

async function nameFrei(tx: Tx, roh: string, ausser: string | null): Promise<string> {
  const p = namePruefen(roh);
  if ('fehler' in p) throw new BusinessError(p.fehler);
  const [da] = await tx`select 1 from tco.tour_spieler where lower(name) = lower(${p.name}) and id is distinct from ${ausser}::bigint`;
  if (da) throw new BusinessError('Diesen Namen gibt es schon in der Club-Tour – bitte wähle einen anderen.');
  return p.name;
}
/** neuen Namen überall nachziehen, wo er angezeigt wird (Tableau) */
async function umbenennen(tx: Tx, s: SpielerZeile, name: string, daten: TourSpieler): Promise<void> {
  await tx`update tco.tour_spieler set name = ${name}, daten = ${tx.json({ ...daten, name } as never)}, geaendert_am = now() where id = ${s.id}`;
  if (name === s.name) return;
  await tx`update tco.tour_spiele set a_name = ${name} where a_spieler = ${s.id}`;
  await tx`update tco.tour_spiele set b_name = ${name} where b_spieler = ${s.id}`;
}

// ---------- Erfolge und Outfits ----------
export const KEINE_ERFOLGE: Required<Erfolge> = { siege: 0, turniere: 0, halbfinale: 0, titel: 0, finale: 0, echt: 0, dezember: 0 };
/**
 * Erfolge eines Spielers – nur was im Tableau schon sichtbar ist (wie Bilanz und Rangliste): gewonnene Spiele, gespielte
 * Turniere (mit Wertung), erreichte Halbfinals und Finals (Sieg in der Runde davor) und Turniersiege. Für die
 * Vereinskollektion dazu: gespielte Turniere im Dezember (Montag der Turnierwoche) und Gutschriften aus echtem Tennis.
 */
export async function erfolgeLesen(spielerId: string, jetzt: Date, db: Db = DB): Promise<Required<Erfolge>> {
  const sichtbar = new Date(jetzt.getTime() - SPIEL_MINUTEN * 60000);
  const [[g], [p], [x]] = await Promise.all([
    db`select count(*)::int as siege, count(distinct g.turnier_id) filter (where g.runde >= t.runden - 3)::int as halbfinale,
              count(distinct g.turnier_id) filter (where g.runde >= t.runden - 2)::int as finale
         from tco.tour_spiele g join tco.tour_turniere t on t.id = g.turnier_id
        where g.status = 'fertig' and g.termin <= ${sichtbar} and ((g.a_spieler = ${spielerId} and g.sieger = 0) or (g.b_spieler = ${spielerId} and g.sieger = 1))`,
    db`select count(*)::int as turniere, count(*) filter (where sieg)::int as titel, count(*) filter (where extract(month from woche) = 12)::int as dezember
         from tco.tour_punkte where spieler_id = ${spielerId} and sichtbar_ab <= ${jetzt}`,
    db`select count(*)::int as echt from tco.tour_echt where spieler_id = ${spielerId}`,
  ]);
  return {
    siege: g.siege as number, turniere: p.turniere as number, halbfinale: g.halbfinale as number, titel: p.titel as number,
    finale: g.finale as number, echt: x.echt as number, dezember: p.dezember as number,
  };
}
export { kopfFrei, outfitsFrei };

/** Sammelstück: die Tasse zu einem Turniersieg mit Turnier und Tag */
export interface TasseZeile extends Tasse { turnier: string; kategorie: Kategorie; /** Montag der Turnierwoche */ woche: string; /** ISO-Zeit, ab der der Sieg im Tableau stand */ am: string }
/**
 * Die Tassen eines Spielers: je gewertetem Turniersieg eine – nichts wird eigens gespeichert. Ein Sieg zählt wie in
 * Rangliste und Bilanz erst, wenn das Finale im Tableau sichtbar ist; nimmt ein Matchplan-Wechsel den Sieg zurück,
 * ist auch die Tasse wieder weg. Neueste zuerst.
 */
export async function tassenLesen(spielerId: string, jetzt: Date, db: Db = DB): Promise<TasseZeile[]> {
  const l = await db`select p.woche::text as woche, p.sichtbar_ab, t.name, t.kategorie from tco.tour_punkte p join tco.tour_turniere t on t.id = p.turnier_id
                      where p.spieler_id = ${spielerId} and p.sieg and p.sichtbar_ab <= ${jetzt} order by p.woche desc`;
  return l.map((z) => ({ ...tasseFuer(z.woche as string, z.kategorie as Kategorie, z.name as string), turnier: z.name as string, kategorie: z.kategorie as Kategorie, woche: z.woche as string, am: (z.sichtbar_ab as Date).toISOString() }));
}

/**
 * Anlegen (Werte ab dem Startwert, Steigerungen aus dem Startguthaben, keine Skills, höchstens drei Züge) oder – wenn es
 * den Spieler schon gibt – nur Name und Aussehen ändern. Outfit, Kopfbedeckung und lange Hose, die erst durch Erfolge frei
 * werden (kollektion.ts), lehnt der Server ab; beim Anlegen ist deshalb nur das Freie wählbar. Schon Getragenes darf bleiben.
 */
export async function spielerSichern(tx: Tx, adrnr: string, eingabe: TourSpieler, heute: string, jetzt: Date = new Date()): Promise<void> {
  // zwei gleichzeitige Anlagen desselben Mitglieds nacheinander
  await tx`select pg_advisory_xact_lock(hashtext(${`tco.tour:${adrnr}`}))`;
  const alt = await spielerLesen(adrnr, tx, true);
  const name = await nameFrei(tx, eingabe.name, alt?.id ?? null);
  // Outfit, Kopfbedeckung und lange Hose: nur prüfen, was sich ändert – was schon getragen wird, darf bleiben
  const neu = eingabe.aussehen, war = alt?.daten.aussehen;
  const teile = ([['outfit', neu.outfit, war?.outfit], ['kopf', neu.kopf, war?.kopf], ['unterteil', neu.unterteil, war?.unterteil]] as const).filter(([, n, w]) => n !== w);
  if (teile.length) {
    const stand: KollektionStand = alt ? await coachStand(alt.id, jetzt, tx) : { ...KEINE_ERFOLGE, rang: null };
    for (const [teil, wert] of teile) { const f = gesperrt(teil, wert, stand); if (f) throw new BusinessError(f); }
  }
  if (alt) return umbenennen(tx, alt, name, { ...alt.daten, aussehen: eingabe.aussehen as Aussehen });
  const p = neuPruefen(eingabe);
  if ('fehler' in p) throw new BusinessError(p.fehler);
  await tx`insert into tco.tour_spieler (adrnr, name, daten, punkte_frei, kraft_stand)
           values (${adrnr}, ${name}, ${tx.json({ ...eingabe, name } as never)}, ${p.rest}, ${heute}::date)`;
}

/** Pflege durch den Vorstand: Namen eines Tour-Spielers ändern */
export async function nameSetzen(tx: Tx, adrnr: string, roh: string): Promise<string> {
  const s = await spielerLesen(adrnr, tx, true);
  if (!s) throw new BusinessError('Dieses Mitglied hat keinen Tour-Spieler.', 404);
  const name = await nameFrei(tx, roh, s.id);
  await umbenennen(tx, s, name, s.daten);
  return name;
}

export async function steigern(tx: Tx, adrnr: string, wert: WertId): Promise<void> {
  const s = braucht(await spielerLesen(adrnr, tx, true)), jetzt = s.daten.werte[wert];
  if (jetzt >= HOECHST_WERT) throw new BusinessError(`${WERT_NAME[wert]} ist schon auf dem Höchstwert.`);
  // der eigene Coach macht die Fähigkeiten seines Spezialgebiets einen Punkt billiger
  const p = preis(jetzt, coachRabatt(s.trainer, wert));
  if (p > s.punkte_frei) throw new BusinessError(`Dafür brauchst du ${p} Trainingspunkt${p === 1 ? '' : 'e'} – du hast ${s.punkte_frei}.`);
  const daten = { ...s.daten, werte: { ...s.daten.werte, [wert]: jetzt + 1 } };
  await tx`update tco.tour_spieler set daten = ${tx.json(daten as never)}, punkte_frei = punkte_frei - ${p}, geaendert_am = now() where id = ${s.id}`;
}

/** frühester Tag für einen Trainerwechsel (JJJJ-MM-TT); null ohne Trainer */
export const trainerWechselAb = (s: Pick<SpielerZeile, 'trainer' | 'trainer_seit'> | null): string | null =>
  (s?.trainer && s.trainer_seit ? plusTage(s.trainer_seit, TRAINER_SPERRE_TAGE) : null);
/** Erfolge und Ranglistenplatz eines Spielers – daran hängt, welche Coaches er wählen darf */
export async function coachStand(spielerId: string, jetzt: Date, db: Db = DB): Promise<CoachStand> {
  const [e, rang] = await Promise.all([erfolgeLesen(spielerId, jetzt, db), rangliste(jetzt, db)]);
  return { ...e, rang: rang.find((x) => x.spielerId === spielerId)?.platz ?? null };
}
/**
 * Coach wählen: nur einen, den die eigenen Erfolge freigeschaltet haben; ein anderer Coach geht frühestens 28 Tage nach der
 * letzten Wahl. Die Kraft wird vorher bis heute fortgeschrieben, damit die Erholung der vergangenen Tage noch nach dem
 * alten Coach zählt.
 */
export async function trainerWaehlen(tx: Tx, adrnr: string, trainer: CoachId, heute: string, jetzt: Date = new Date()): Promise<void> {
  const s = braucht(await spielerLesen(adrnr, tx, true));
  if (s.trainer === trainer) return;
  const ab = trainerWechselAb(s);
  if (ab && heute < ab) {
    const alt = s.trainer ? COACHES[s.trainer]?.name : null;
    throw new BusinessError(`Deinen Coach${alt ? ` (${alt})` : ''} kannst du erst ab dem ${ab.slice(8, 10)}.${ab.slice(5, 7)}.${ab.slice(0, 4)} wechseln.`);
  }
  const c = COACHES[trainer];
  if (!coachesFrei(await coachStand(s.id, jetzt, tx)).includes(trainer)) throw new BusinessError(`${c.name} ist noch gesperrt: ${c.bedingung}.`);
  const tage = Math.max(0, tageZwischen(s.kraft_stand, heute)), kraft = Math.min(100, s.kraft + tage * kraftProTag(s.daten, s.trainer));
  await tx`update tco.tour_spieler set trainer = ${trainer}, trainer_seit = ${heute}::date, kraft = ${kraft}, kraft_stand = greatest(kraft_stand, ${heute}::date), geaendert_am = now() where id = ${s.id}`;
}

export async function skillFreischalten(tx: Tx, adrnr: string, id: string): Promise<void> {
  const s = braucht(await spielerLesen(adrnr, tx, true)), k = knoten(id);
  if (!k) throw new BusinessError('Diesen Skill gibt es nicht.');
  if (s.daten.skills.includes(k.id)) throw new BusinessError(`„${k.name}“ hast du schon freigeschaltet.`);
  if (!freischaltbar(s.daten, k)) throw new BusinessError(`„${k.name}“ kannst du erst freischalten, wenn du den Skill davor hast.`);
  // Spezial-Skills kosten mit dem passenden Coach einen Punkt weniger
  const p = skillPreis(k, s.trainer);
  if (p > s.punkte_frei) throw new BusinessError(`Dafür brauchst du ${p} Trainingspunkt${p === 1 ? '' : 'e'} – du hast ${s.punkte_frei}.`);
  const daten = { ...s.daten, skills: [...s.daten.skills, k.id] };
  await tx`update tco.tour_spieler set daten = ${tx.json(daten as never)}, punkte_frei = punkte_frei - ${p}, geaendert_am = now() where id = ${s.id}`;
}

/** in dieser Woche (Montag bis Sonntag, Berliner Kalender) mit Übungen gesammelte Trainingspunkte */
export async function gesammelt(spielerId: string, jetzt: Date, db: Db = DB): Promise<number> {
  const woche = wocheVon(jetzt);
  const [z] = await db`select count(*)::int as n from tco.tour_training where spieler_id = ${spielerId} and tag >= ${woche}::date and tag < ${plusTage(woche, 7)}::date`;
  return z.n as number;
}
/**
 * Übung im Simulator beendet: ab zwei Sternen (mit dem Zug „Trainingsfleißig“ oder dem passenden Coach ab einem) gibt es
 * einen Trainingspunkt – je Übung höchstens einen pro Tag, höchstens sechs je Woche (mit dem passenden Coach sieben). Der
 * Zug „Ehrgeizig“ bringt mit dem letzten der Woche einen dazu.
 */
export async function trainingMelden(tx: Tx, adrnr: string, uebung: string, sterne: number, jetzt: Date): Promise<{ punkt: boolean; gesammelt: number }> {
  const s = await spielerLesen(adrnr, tx, true);
  if (!s) return { punkt: false, gesammelt: 0 };
  const hoechstens = trainingWoche(s.trainer);
  if (!UEBUNGEN.some((u) => u.id === uebung)) throw new BusinessError('Diese Übung gibt es nicht.');
  const bisher = await gesammelt(s.id, jetzt, tx);
  if (sterne < trainingSterne(s.daten, s.trainer) || bisher >= hoechstens) return { punkt: false, gesammelt: bisher };
  const punkte = bisher + 1 === hoechstens && s.daten.zuege.includes('ehrgeizig') ? 2 : 1;
  const neu = await tx`insert into tco.tour_training (spieler_id, tag, uebung, punkt) values (${s.id}, ${berlinTag(jetzt)}::date, ${uebung}, ${punkte})
                       on conflict (spieler_id, tag, uebung) do nothing returning id`;
  if (!neu.length) return { punkt: false, gesammelt: bisher };
  await tx`update tco.tour_spieler set punkte_frei = punkte_frei + ${punkte} where id = ${s.id}`;
  return { punkt: true, gesammelt: bisher + 1 };
}
