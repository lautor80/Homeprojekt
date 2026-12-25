import { BusinessError } from '../../../../server/src/errors.js';
import type { Tx } from '../../../../server/src/db.js';
import { HOECHST_WERT, WERT_NAME, freischaltbar, knoten, preis, type Aussehen, type TourSpieler, type WertId } from '../../web/tennis/tour/regeln.js';
import { UEBUNGEN } from '../../web/tennis/logik/uebungen.js';
import { DB, type Db } from '../verein.js';
import { TRAINING_WOCHE, berlinTag, namePruefen, neuPruefen, plusTage, wocheVon } from './regeln.js';

/**
 * Club-Tour – der Tour-Spieler eines Mitglieds: anlegen, Name und Aussehen ändern, Werte steigern, Skills freischalten,
 * Trainingspunkte aus Übungen. Genau ein Spieler je Mitglied (Adressnummer aus tco.mitglied_benutzer).
 */
export interface SpielerZeile { id: string; adrnr: string; name: string; daten: TourSpieler; kraft: number; form: number; punkte_frei: number; kraft_stand: string }
// als Funktion: beim Laden des Moduls ist DB (verein.ts) im Importkreis noch nicht bereit
const felder = () => DB`id::text as id, adrnr, name, daten, kraft, form, punkte_frei, kraft_stand::text as kraft_stand`;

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

/**
 * Anlegen (Werte ab dem Startwert, Steigerungen aus dem Startguthaben, keine Skills, höchstens drei Züge) oder – wenn es
 * den Spieler schon gibt – nur Name und Aussehen ändern.
 */
export async function spielerSichern(tx: Tx, adrnr: string, eingabe: TourSpieler, heute: string): Promise<void> {
  // zwei gleichzeitige Anlagen desselben Mitglieds nacheinander
  await tx`select pg_advisory_xact_lock(hashtext(${`tco.tour:${adrnr}`}))`;
  const alt = await spielerLesen(adrnr, tx, true);
  const name = await nameFrei(tx, eingabe.name, alt?.id ?? null);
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
  const p = preis(jetzt);
  if (p > s.punkte_frei) throw new BusinessError(`Dafür brauchst du ${p} Trainingspunkt${p === 1 ? '' : 'e'} – du hast ${s.punkte_frei}.`);
  const daten = { ...s.daten, werte: { ...s.daten.werte, [wert]: jetzt + 1 } };
  await tx`update tco.tour_spieler set daten = ${tx.json(daten as never)}, punkte_frei = punkte_frei - ${p}, geaendert_am = now() where id = ${s.id}`;
}

export async function skillFreischalten(tx: Tx, adrnr: string, id: string): Promise<void> {
  const s = braucht(await spielerLesen(adrnr, tx, true)), k = knoten(id);
  if (!k) throw new BusinessError('Diesen Skill gibt es nicht.');
  if (s.daten.skills.includes(k.id)) throw new BusinessError(`„${k.name}“ hast du schon freigeschaltet.`);
  if (!freischaltbar(s.daten, k)) throw new BusinessError(`„${k.name}“ kannst du erst freischalten, wenn du den Skill davor hast.`);
  if (k.preis > s.punkte_frei) throw new BusinessError(`Dafür brauchst du ${k.preis} Trainingspunkt${k.preis === 1 ? '' : 'e'} – du hast ${s.punkte_frei}.`);
  const daten = { ...s.daten, skills: [...s.daten.skills, k.id] };
  await tx`update tco.tour_spieler set daten = ${tx.json(daten as never)}, punkte_frei = punkte_frei - ${k.preis}, geaendert_am = now() where id = ${s.id}`;
}

/** in dieser Woche (Montag bis Sonntag, Berliner Kalender) mit Übungen gesammelte Trainingspunkte */
export async function gesammelt(spielerId: string, jetzt: Date, db: Db = DB): Promise<number> {
  const woche = wocheVon(jetzt);
  const [z] = await db`select count(*)::int as n from tco.tour_training where spieler_id = ${spielerId} and tag >= ${woche}::date and tag < ${plusTage(woche, 7)}::date`;
  return z.n as number;
}
/**
 * Übung im Simulator beendet: ab zwei Sternen (mit dem Zug „Trainingsfleißig“ ab einem) gibt es einen Trainingspunkt –
 * je Übung höchstens einen pro Tag, höchstens sechs je Woche. Der Zug „Ehrgeizig“ bringt mit dem sechsten einen dazu.
 */
export async function trainingMelden(tx: Tx, adrnr: string, uebung: string, sterne: number, jetzt: Date): Promise<{ punkt: boolean; gesammelt: number }> {
  const s = await spielerLesen(adrnr, tx, true);
  if (!s) return { punkt: false, gesammelt: 0 };
  if (!UEBUNGEN.some((u) => u.id === uebung)) throw new BusinessError('Diese Übung gibt es nicht.');
  const bisher = await gesammelt(s.id, jetzt, tx);
  if (sterne < (s.daten.zuege.includes('trainingsfleissig') ? 1 : 2) || bisher >= TRAINING_WOCHE) return { punkt: false, gesammelt: bisher };
  const punkte = bisher + 1 === TRAINING_WOCHE && s.daten.zuege.includes('ehrgeizig') ? 2 : 1;
  const neu = await tx`insert into tco.tour_training (spieler_id, tag, uebung, punkt) values (${s.id}, ${berlinTag(jetzt)}::date, ${uebung}, ${punkte})
                       on conflict (spieler_id, tag, uebung) do nothing returning id`;
  if (!neu.length) return { punkt: false, gesammelt: bisher };
  await tx`update tco.tour_spieler set punkte_frei = punkte_frei + ${punkte} where id = ${s.id}`;
  return { punkt: true, gesammelt: bisher + 1 };
}
