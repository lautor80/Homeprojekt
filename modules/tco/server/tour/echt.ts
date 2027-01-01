import { sql, type Tx } from '../../../../server/src/db.js';
import { ECHT_WOCHE, FORM_MAX, montag } from '../../web/tennis/tour/regeln.js';
import { condense } from '../format.js';
import { matchWerten, type SbDaten, type SbMatch } from '../sport/spielbericht-logik.js';
import { saisonAm } from '../teilnehmer/zeiten.js';
import { trainingsfreiLesen } from '../trainingsplan/logik.js';
import { DB, type Db } from '../verein.js';
import { ueberschneidet } from './halle.js';
import { ECHT_LK_PUNKTE, ECHT_SIEG_FORM, ECHT_TAGE, berlinTag, berlinUhrzeit, plusTage } from './regeln.js';

/**
 * Club-Tour – echtes Tennis als Punktequelle. Der Lauf sieht je Tour-Spieler höchstens einmal am Tag nach
 * (`tour_spieler.echt_stand`) und schreibt gut, was das Mitglied in den letzten 14 Tagen – frühestens ab dem Anlagetag
 * des Tour-Spielers – wirklich gespielt hat:
 *  - buchung: gespielte Platzbuchung, Freiplatz oder Halle (tco.bookings, Status 1 = Einzel, Ende vorbei) → 1 Trainingspunkt.
 *             Abo-Termine zählen hier nicht: Der Inhaber ist nicht immer dabei – beim Abo zählt, wer den QR-Code in der Halle scannt (halle.ts).
 *             Wer gespielt hat: steht in `spieler` ein Name („gebucht für“), dieses Mitglied – sonst der Bucher (`benutzer_id`).
 *  - trainer: Trainerstunde als Teilnehmer – feste Trainingszeit (tco.tn_trainingszeit) an einem Tag, der laut
 *             Trainingsplan nicht trainingsfrei war → 1 Trainingspunkt.
 *  - halle:   Bestätigung über den QR-Code in der Halle – schreibt halle.ts sofort gut. Dieselbe Zeit zählt hier nicht noch einmal.
 *  - buchung, trainer und halle zusammen höchstens `ECHT_WOCHE` je Woche (Montag bis Sonntag des Ereignisses).
 *  - sieg:    gewonnenes Einzel oder Doppel in einem eingereichten Spielbericht (tco.sb_berichte; Spieler über die
 *             ID-Nr. aus nuLiga) → Form +2, einmal je Spiel. Kampflose Siege zählen nicht.
 *  - lk:      Leistungsklasse (tco.mitglieder_lk) kleiner als beim zuletzt gesehenen Stand → 2 Trainingspunkte.
 * Jede Gutschrift steht in tco.tour_echt, eindeutig je Spieler, Art und Quelle – der Schritt darf beliebig oft laufen.
 * Was sich nicht eindeutig einem Mitglied zuordnen lässt, bleibt weg (`ausgelassen`): Buchungen aus EP3 ohne Benutzer,
 * „gebucht für“-Namen, die es bei den Mitgliedern nicht genau einmal gibt, ID-Nummern, die an mehreren Mitgliedern stehen.
 */
export type EchtArt = 'buchung' | 'trainer' | 'sieg' | 'lk' | 'halle';
interface Ereignis { art: EchtArt; quelle: string; tag: string; text: string; punkte: number; form: number; /** Uhrzeit, um dieselbe Stunde nicht doppelt zu zählen */ zeit?: [string, string] }
export interface EchtErgebnis { spieler: number; gutschriften: number; ausgelassen: number }
interface SpielerKurz { id: string; adrnr: string; seit: string; echt_lk: number | null }

const trans = <T>(fn: (tx: Tx) => Promise<T>): Promise<T> => sql.begin((tx) => fn(tx as unknown as Tx)) as Promise<T>;
const datum = (tag: string) => `${tag.slice(8, 10)}.${tag.slice(5, 7)}.`;
const nameKey = (s: string | null | undefined) => condense(s ?? '').toLocaleUpperCase('de');
const wochentag = (tag: string) => ((new Date(`${tag}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
const wocheVonTag = (tag: string) => montag(new Date(`${tag}T00:00:00Z`));
/** Ist der Termin vorbei? `bis` als HH:MM; 00:00 heißt Mitternacht am Ende des Tages */
const vorbei = (tag: string, bis: string, heute: string, uhrzeit: string) => tag < heute || (tag === heute && bis !== '00:00' && bis <= uhrzeit);

/** Sammelt je Adressnummer; Schlüssel, die auf mehrere Mitglieder zeigen, gelten als nicht eindeutig */
function eindeutig(zeilen: { schluessel: string; adrnr: string }[]): Map<string, string | null> {
  const m = new Map<string, string | null>();
  for (const z of zeilen) {
    if (!z.schluessel) continue;
    m.set(z.schluessel, m.has(z.schluessel) && m.get(z.schluessel) !== z.adrnr ? null : z.adrnr);
  }
  return m;
}

async function buchungen(db: Db, adrnrs: Set<string>, ab: string, heute: string, uhrzeit: string, hin: (adrnr: string, e: Ereignis) => void): Promise<number> {
  const l = await db`
    select b.bid, b.datum::text as tag, to_char(b.time_start, 'HH24:MI') as von, to_char(b.time_ende, 'HH24:MI') as bis, coalesce(b.platz, '') as platz,
           b.benutzer_id is not null as portal, b.spieler, mb.adrnr as bucher
      from tco.bookings b left join tco.mitglied_benutzer mb on mb.benutzer_id = b.benutzer_id
     where b.datum between ${ab}::date and ${heute}::date and coalesce(b.status, '') = '1' and b.storno_portal is null
       and b.time_start is not null and b.time_ende is not null
     order by b.datum, b.time_start, b.bid`;
  if (!l.length) return 0;
  const namen = eindeutig((await db`select adrnr, vorname, nachname from tco.mitglieder`).map((m) => ({ schluessel: nameKey(`${m.vorname ?? ''} ${m.nachname ?? ''}`), adrnr: m.adrnr as string })));
  let ausgelassen = 0;
  for (const b of l) {
    if (!vorbei(b.tag as string, b.bis as string, heute, uhrzeit)) continue;
    const fuer = nameKey(b.spieler as string | null);
    // „gebucht für“: Dann spielt diese Person, nicht der Bucher. Ohne Benutzer (EP3) ist der Kunde nur ein Name auf der Rechnung.
    const adrnr = fuer ? namen.get(fuer) ?? null : (b.bucher as string | null);
    if (!adrnr) { if (fuer || !b.portal) ausgelassen++; continue; }
    if (!adrnrs.has(adrnr)) continue;
    hin(adrnr, { art: 'buchung', quelle: `${b.bid}|${b.tag}|${b.von}`, tag: b.tag as string, text: `Platz gebucht und gespielt: ${datum(b.tag as string)} ${b.von} Uhr${b.platz ? `, ${b.platz}` : ''}`, punkte: 1, form: 0, zeit: [b.von as string, b.bis as string] });
  }
  return ausgelassen;
}

async function trainerstunden(db: Db, spieler: SpielerKurz[], ab: string, heute: string, uhrzeit: string, hin: (adrnr: string, e: Ereignis) => void): Promise<void> {
  const zeiten = await db`select adrnr, jahr, saison, wochentag, to_char(von, 'HH24:MI') as von, to_char(bis, 'HH24:MI') as bis from tco.tn_trainingszeit
                           where adrnr = any(${spieler.map((s) => s.adrnr)}::text[]) and jahr >= ${Number(ab.slice(0, 4)) - 1}`;
  if (!zeiten.length) return;
  const frei = new Set((await trainingsfreiLesen(db, ab, heute)).map((t) => t.datum));
  for (let tag = ab; tag <= heute; tag = plusTage(tag, 1)) {
    if (frei.has(tag)) continue;
    const s = saisonAm(tag), wt = wochentag(tag);
    for (const z of zeiten) {
      if (z.jahr !== s.jahr || z.saison !== s.saison || z.wochentag !== wt || !vorbei(tag, z.bis as string, heute, uhrzeit)) continue;
      hin(z.adrnr as string, { art: 'trainer', quelle: `${tag}|${z.von}`, tag, text: `Training: ${datum(tag)} ${z.von} Uhr`, punkte: 1, form: 0, zeit: [z.von as string, z.bis as string] });
    }
  }
}

async function siege(db: Db, adrnrs: Set<string>, ab: string, heute: string, hin: (adrnr: string, e: Ereignis) => void): Promise<number> {
  const l = await db`select s.id, s.datum::text as tag, s.heim, s.gast, b.daten from tco.sb_berichte b join tco.sb_spieltage s on s.id = b.spieltag_id
                      where b.status = 'eingereicht' and s.datum between ${ab}::date and ${heute}::date order by s.datum, s.id`;
  if (!l.length) return 0;
  const nummern = eindeutig((await db`select adrnr, trim(id_nr) as id_nr from tco.mitgliedera where coalesce(trim(id_nr), '') <> ''`).map((m) => ({ schluessel: m.id_nr as string, adrnr: m.adrnr as string })));
  let ausgelassen = 0;
  for (const b of l) {
    const d = b.daten as SbDaten;
    for (const [art, spiele] of [['Einzel', d.einzel ?? []], ['Doppel', d.doppel ?? []]] as [string, SbMatch[]][]) {
      for (const [i, m] of spiele.entries()) {
        const e = matchWerten(m);
        if (e.status !== 'fertig' || !e.sieger || m.wertung === 'wo') continue;
        for (const p of m[e.sieger] ?? []) {
          const nr = p?.id_nr?.trim();
          if (!nr || !nummern.has(nr)) continue;
          const adrnr = nummern.get(nr);
          if (!adrnr) { ausgelassen++; continue; }
          if (!adrnrs.has(adrnr)) continue;
          hin(adrnr, { art: 'sieg', quelle: `${b.id}|${art[0].toLowerCase()}${i}`, tag: b.tag as string, text: `Sieg im ${art}: ${b.heim} – ${b.gast} (${datum(b.tag as string)})`, punkte: 0, form: ECHT_SIEG_FORM });
        }
      }
    }
  }
  return ausgelassen;
}

/** Gutschriften eines Spielers buchen – in einer Transaktion mit dem Deckel je Woche. Rückgabe: Zahl der neuen Gutschriften. */
async function buchen(s: SpielerKurz, ereignisse: Ereignis[], lk: { jahr: number; lk: number; stand: string } | undefined, ab: string, heute: string): Promise<number> {
  return trans(async (tx) => {
    const [da] = await tx`select echt_lk::float8 as echt_lk from tco.tour_spieler where id = ${s.id} for update`;
    if (!da) return 0;
    const liste = ereignisse.filter((e) => e.tag >= s.seit && e.tag >= ab).sort((a, b) => a.tag.localeCompare(b.tag) || a.art.localeCompare(b.art) || a.quelle.localeCompare(b.quelle));
    // LK: der erste Blick merkt sich nur den Stand; besser (kleiner) als zuletzt gesehen und frisch → Gutschrift
    const zuletzt = da.echt_lk as number | null;
    if (lk && zuletzt !== null && lk.lk < zuletzt && lk.stand >= s.seit && lk.stand >= ab && lk.stand <= heute) {
      const zahl = (x: number) => x.toLocaleString('de-DE', { minimumFractionDigits: 1 });
      liste.push({ art: 'lk', quelle: `${lk.jahr}|${lk.lk}`, tag: lk.stand, text: `LK verbessert: von ${zahl(zuletzt)} auf ${zahl(lk.lk)}`, punkte: ECHT_LK_PUNKTE, form: 0 });
    }
    const jeWoche = new Map<string, number>(), halle: string[] = [];
    for (const z of await tx`select art, quelle, tag::text as tag from tco.tour_echt where spieler_id = ${s.id} and art in ('buchung', 'trainer', 'halle') and tag >= ${wocheVonTag(ab)}::date`) {
      const w = wocheVonTag(z.tag as string);
      jeWoche.set(w, (jeWoche.get(w) ?? 0) + 1);
      if (z.art === 'halle') halle.push(z.quelle as string);
    }
    let neu = 0, punkte = 0, form = 0;
    for (const e of liste) {
      const gedeckelt = e.art === 'buchung' || e.art === 'trainer', w = wocheVonTag(e.tag);
      if (e.zeit && halle.some((q) => ueberschneidet(q, e.tag, ...e.zeit!))) continue;
      if (gedeckelt && (jeWoche.get(w) ?? 0) >= ECHT_WOCHE) continue;
      const [zeile] = await tx`insert into tco.tour_echt (spieler_id, art, quelle, tag, text, punkte, form)
                               values (${s.id}, ${e.art}, ${e.quelle}, ${e.tag}::date, ${e.text}, ${e.punkte}, ${e.form})
                               on conflict (spieler_id, art, quelle) do nothing returning id`;
      if (!zeile) continue;
      if (gedeckelt) jeWoche.set(w, (jeWoche.get(w) ?? 0) + 1);
      neu++; punkte += e.punkte; form += e.form;
    }
    await tx`update tco.tour_spieler set punkte_frei = punkte_frei + ${punkte}, form = least(${FORM_MAX}, form + ${form}), echt_stand = ${heute}::date,
                                         echt_lk = ${lk ? lk.lk : zuletzt} where id = ${s.id}`;
    return neu;
  });
}

/**
 * Echtes Tennis gutschreiben. Ohne `alle` nur für Spieler, bei denen heute noch nicht nachgesehen wurde.
 * `ausgelassen`: Ereignisse, die sich nicht eindeutig einem Mitglied zuordnen ließen.
 */
export async function echtesTennis(jetzt: Date, opt: { alle?: boolean } = {}): Promise<EchtErgebnis> {
  const heute = berlinTag(jetzt), uhrzeit = berlinUhrzeit(jetzt), ab = plusTage(heute, -ECHT_TAGE);
  const spieler = await sql`select id::text as id, adrnr, (angelegt_am at time zone 'Europe/Berlin')::date::text as seit, echt_lk::float8 as echt_lk
                              from tco.tour_spieler where ${opt.alle ? sql`true` : sql`echt_stand is null or echt_stand < ${heute}::date`} order by id` as unknown as SpielerKurz[];
  if (!spieler.length) return { spieler: 0, gutschriften: 0, ausgelassen: 0 };
  const adrnrs = new Set(spieler.map((s) => s.adrnr)), je = new Map<string, Ereignis[]>();
  const hin = (adrnr: string, e: Ereignis) => { je.set(adrnr, [...(je.get(adrnr) ?? []), e]); };
  let ausgelassen = await buchungen(DB, adrnrs, ab, heute, uhrzeit, hin);
  await trainerstunden(DB, spieler, ab, heute, uhrzeit, hin);
  ausgelassen += await siege(DB, adrnrs, ab, heute, hin);
  // LK: der Stand des jüngsten Jahres
  const lk = new Map((await sql`select distinct on (adrnr) adrnr, jahr, lk::float8 as lk, stand::text as stand from tco.mitglieder_lk
                                 where adrnr = any(${[...adrnrs]}::text[]) order by adrnr, jahr desc`).map((z) => [z.adrnr as string, z as unknown as { jahr: number; lk: number; stand: string }]));
  let gutschriften = 0;
  for (const s of spieler) gutschriften += await buchen(s, je.get(s.adrnr) ?? [], lk.get(s.adrnr), ab, heute);
  return { spieler: spieler.length, gutschriften, ausgelassen };
}

/** Gutschriften der letzten 14 Tage und der Stand der Woche – nur für das eigene Mitglied */
export async function echtLesen(spielerId: string, jetzt: Date, db: Db = DB) {
  const heute = berlinTag(jetzt), woche = wocheVonTag(heute);
  const [liste, [z]] = await Promise.all([
    db`select art, tag::text as tag, text, punkte, form::float8 as form from tco.tour_echt where spieler_id = ${spielerId} and tag >= ${plusTage(heute, -ECHT_TAGE)}::date order by tag desc, id desc`,
    db`select count(*)::int as n from tco.tour_echt where spieler_id = ${spielerId} and art in ('buchung', 'trainer', 'halle') and tag >= ${woche}::date and tag < ${plusTage(woche, 7)}::date`,
  ]);
  return { woche: z.n as number, hoechstens: ECHT_WOCHE, liste: liste.map((e) => ({ art: e.art as EchtArt, tag: e.tag as string, text: e.text as string, punkte: e.punkte as number, form: e.form as number })) };
}
