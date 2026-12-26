/**
 * Abo-Bewerbung für die Halle (#11).
 *
 * Grundregel: Bewerbung, Bestätigung und Angebot sind eigene Datensätze (tco.abo_wunsch) und führen NIE zu einer Buchung.
 * Ein Abo (tco.bookings, Status 3) entsteht ausschließlich in `freigeben` – durch den Kassenwart.
 *
 * Ablauf je Saison (tco.abo_saison, Fristen einstellbar):
 *  1. Saison eröffnen: Die Abos des Vorjahres werden als Bestätigung „OFFEN“ vorgemerkt, die Abonnenten per E-Mail gebeten zu bestätigen.
 *  2. Bis „bestaetigen_bis“ (30.07.): bestätigen oder abgeben; Interessenten bewerben sich (auch für mehrere Stunden am Stück)
 *     und sehen Anzahl der Interessenten und ihre Position. Mitglieder stehen vor Nichtmitgliedern, sonst zählt der Eingang.
 *  3. Am Tag danach: Erinnerung per E-Mail. Ohne E-Mail-Adresse (oder wenn der Versand scheitert) entsteht eine Ausnahme im Arbeitsvorrat.
 *  4. Ab „nachruecken_ab“ (15.08.): unbestätigte Stunden verfallen; freie Stunden werden dem Ersten der Warteliste angeboten
 *     (Annahmefrist `annahme_tage`, danach der Nächste). Nachgerückt wird immer für die ganze Saison.
 *  5. Freigabe durch den Kassenwart: erst dann wird das Abo für die Saison angelegt.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import type { Db } from '../verein.js';
import { vereinLesen } from '../verein.js';
import { addTage, dat, nameSchoen } from '../format.js';
import { minuten, preiseLesen, type Preise } from '../halle/preis.js';
import { mailSenden } from '../kommunikation.js';
import { mailtextFuellen } from '../mailtexte.js';
import { aboAnlegen, belegungLesen, hhmm, isoWochentag, jetzt, plaetzeLesen, preisVon, type Ich, type Platz } from './logik.js';
import { ADRNR_ZU_BENUTZER } from './schluessel.js';
import { festeLesen, festeTermine } from './belegungen.js';
import { aboAbrechnungSetzen, aboStaende, abrechnungGesperrt, einzelSetzen, folgeAbrechnungSetzen } from './aboabrechnung.js';
import { buchungssperreLesen } from '../mahnung/lauf.js';

/**
 * Feste Belegungen der Platzverwaltung (Jugendtraining, Sperren …) in der Saison: Stunden, die an mindestens der Hälfte der
 * Wochen geblockt sind, stehen für Abos nicht zur Verfügung. Schlüssel „platz|wochentag|stunde(min)“ → Bezeichnung.
 */
async function geblockt(db: Db, s: Saison, plaetze: Platz[], heute = jetzt().datum): Promise<Map<string, string>> {
  const von = heute > s.von ? heute : s.von;
  const out = new Map<string, string>();
  if (von > s.bis) return out;
  const wochen = Math.max(1, Math.floor((Date.parse(`${s.bis}T12:00:00Z`) - Date.parse(`${von}T12:00:00Z`)) / 604_800_000));
  const n = new Map<string, { n: number; text: string }>();
  for (const t of festeTermine(await festeLesen(db, von, s.bis, true, true), plaetze.map((p) => p.id), von, s.bis)) {
    for (let h = Math.floor(t.von / 60) * 60; h < t.bis; h += 60) {
      const k = `${t.platzId}|${isoWochentag(t.datum)}|${h}`;
      const e = n.get(k) ?? { n: 0, text: t.bezeichnung };
      e.n++;
      n.set(k, e);
    }
  }
  for (const [k, e] of n) if (e.n * 2 >= wochen) out.set(k, e.text);
  return out;
}
const istGeblockt = (g: Map<string, string>, f: Zeit) => { for (let h = Math.floor(f.von / 60) * 60; h < f.bis; h += 60) { const t = g.get(`${f.platz_id}|${f.wochentag}|${h}`); if (t) return t; } return null; };
/** Training wird nicht abgefragt – es steht als feste Belegung in der Platzverwaltung */
const istTraining = (name: string) => /training/i.test(name);

export const MAX_BEWERBUNGEN = 3;
const WT = ['', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
/** belegen die Stunde: bestätigt, angeboten, angenommen, freigegeben – und „OFFEN“, solange der Abonnent noch bestätigen kann */
const BELEGT = ['OFFEN', 'BESTAETIGT', 'ANGEBOTEN', 'ANGENOMMEN', 'FREIGEGEBEN', 'VORGEMERKT', 'RESERVIERT'];

export interface Saison {
  id: number; name: string; von: string; bis: string; bestaetigen_bis: string; nachruecken_ab: string; annahme_tage: number; erinnert_am: string | null; mail_pause_bis: string | null;
  uebernahme_abgeschlossen: string | null; start_am: string | null; gestartet_am: string | null;
}
export interface Wunsch {
  id: number; saison_id: number; art: 'BESTAETIGUNG' | 'BEWERBUNG' | 'VEREIN'; adrnr: string | null; name: string; mitglied: boolean; benutzer_id: string | null;
  platz_id: number; wochentag: number; von: number; bis: number; status: string; angelegt: string; angeboten_am: string | null; mail_fehler: string | null; abo_bid: string | null;
  verein_von: string | null; grund: string | null; umsatz: number;
  /** Abrechnung des künftigen Abos je Termin (Einzelabrechnung) statt als Serie – setzt nur der Verein */
  einzel: boolean;
}
export interface SaisonEingabe { name: string; von: string; bis: string; bestaetigen_bis: string; nachruecken_ab: string; annahme_tage: number; mail_pause_bis?: string | null; start_am?: string | null }

export const zeitText = (w: Pick<Wunsch, 'wochentag' | 'von' | 'bis'>) => `${WT[w.wochentag]} ${hhmm(w.von)}–${hhmm(w.bis)} Uhr`;

const SAISON_SPALTEN = (db: Db) => db`id, name, von::text as von, bis::text as bis, bestaetigen_bis::text as bestaetigen_bis, nachruecken_ab::text as nachruecken_ab,
  annahme_tage, erinnert_am::text as erinnert_am, mail_pause_bis::text as mail_pause_bis, start_am::text as start_am,
  to_char(gestartet_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as gestartet_am,
  to_char(uebernahme_abgeschlossen at time zone 'Europe/Berlin', 'YYYY-MM-DD') as uebernahme_abgeschlossen`;

/**
 * Aktive Saisons (20.12.2026): höchstens die laufende (Beginn erreicht, Ende nicht vorbei) und die Folgesaison (beginnt später).
 * Beworben werden kann nur auf diese beiden – weiter in die Zukunft nicht.
 */
export async function saisonenLesen(db: Db, heute = jetzt().datum): Promise<{ laufende: Saison | null; folge: Saison | null }> {
  const alle = (await db`select ${SAISON_SPALTEN(db)} from tco.abo_saison where aktiv and bis >= ${heute}::date order by von, id desc`) as unknown as Saison[];
  return { laufende: alle.filter((s) => s.von <= heute).pop() ?? null, folge: alle.find((s) => s.von > heute) ?? null };
}
/** eine aktive Saison: per id, sonst die laufende, sonst die Folgesaison */
export async function saisonLesen(db: Db, id?: number | null, heute = jetzt().datum): Promise<Saison | null> {
  if (id) {
    const [s] = await db`select ${SAISON_SPALTEN(db)} from tco.abo_saison where aktiv and id = ${id}`;
    return (s as Saison | undefined) ?? null;
  }
  const { laufende, folge } = await saisonenLesen(db, heute);
  if (laufende || folge) return laufende ?? folge;
  // abgelaufen, aber noch aktiv (z. B. Saison im Test oder nicht gepflegt): wie bisher die zuletzt eröffnete
  const [s] = await db`select ${SAISON_SPALTEN(db)} from tco.abo_saison where aktiv order by id desc limit 1`;
  return (s as Saison | undefined) ?? null;
}

/** Datum ein Jahr später (29.02. → 28.02.) */
export function plusJahr(iso: string): string {
  const [j, m, t] = iso.split('-').map(Number);
  const tag = m === 2 && t === 29 ? 28 : t;
  return `${j + 1}-${String(m).padStart(2, '0')}-${String(tag).padStart(2, '0')}`;
}
/** Name der Folgesaison: „2026/27“ → „2027/28“; sonst aus den Jahren der Daten */
export function folgeName(name: string, von: string, bis: string): string {
  const m = /^(\D*)(\d{4})\/(\d{2}|\d{4})(\D*)$/.exec(name.trim());
  if (m) {
    const a = Number(m[2]) + 1, b = Number(m[3]) + 1;
    return `${m[1]}${a}/${m[3].length === 2 ? String(b % 100).padStart(2, '0') : b}${m[4]}`;
  }
  const a = Number(plusJahr(von).slice(0, 4)), b = Number(plusJahr(bis).slice(0, 4));
  return a === b ? String(a) : `${a}/${String(b % 100).padStart(2, '0')}`;
}
/** Standard für den automatischen Start der Bestätigungsphase: acht Wochen vor der Bestätigungsfrist */
export const startVorschlag = (bestaetigenBis: string) => addTage(bestaetigenBis, -56);

/**
 * Folgesaison sicherstellen: Läuft eine Saison und gibt es noch keine spätere, legt das Portal sie mit denselben Fristen ein Jahr
 * später an – ohne Bestätigungen und ohne E-Mail. Ab dann kann sich jeder auf die Folgesaison bewerben; die Bestätigungsphase
 * beginnt automatisch am „start_am“.
 */
export async function folgeSicherstellen(db: Db, heute = jetzt().datum): Promise<Saison | null> {
  const { laufende, folge } = await saisonenLesen(db, heute);
  if (!laufende || folge) return folge;
  const [spaeter] = await db`select 1 from tco.abo_saison where aktiv and von > ${laufende.bis}::date limit 1`;
  if (spaeter) return null;
  const e = {
    name: folgeName(laufende.name, laufende.von, laufende.bis), von: plusJahr(laufende.von), bis: plusJahr(laufende.bis),
    bestaetigen_bis: plusJahr(laufende.bestaetigen_bis), nachruecken_ab: plusJahr(laufende.nachruecken_ab),
  };
  const start = laufende.start_am ? plusJahr(laufende.start_am) : startVorschlag(e.bestaetigen_bis);
  await db`insert into tco.abo_saison (name, von, bis, bestaetigen_bis, nachruecken_ab, annahme_tage, start_am, gestartet_am)
           values (${e.name}, ${e.von}, ${e.bis}, ${e.bestaetigen_bis}, ${e.nachruecken_ab}, ${laufende.annahme_tage}, ${start < heute ? heute : start}, null)`;
  return (await saisonenLesen(db, heute)).folge;
}

/**
 * Hallenumsatz je Person (Reihenfolge der Warteliste, 20.12.2026): Summe der abgerechneten Hallenbuchungen (Rechnungspositionen
 * mit Buchung) der letzten drei Jahre; ausgefallene Forderungen zählen nicht.
 */
export const UMSATZ_JAHRE = 3;
async function umsaetze(db: Db, adrnrs: string[], heute = jetzt().datum): Promise<Map<string, number>> {
  if (!adrnrs.length) return new Map();
  const ab = `${Number(heute.slice(0, 4)) - UMSATZ_JAHRE}${heute.slice(4)}`;
  const r = await db`select k.adrnr, sum(p.preis)::float8 as umsatz from tco.rgkopf k join tco.rgpos p on p.rgnr_txt = k.rgnr_txt
                      where k.adrnr = any(${adrnrs}) and p.bid is not null and coalesce(k.status, '') <> '6' and p.datum >= ${ab}::date
                      group by k.adrnr`;
  return new Map(r.map((x) => [x.adrnr as string, Math.round(Number(x.umsatz) * 100) / 100]));
}
/** Reihenfolge der Warteliste: Mitglied vor Nichtmitglied, dann höherer Hallenumsatz, dann früherer Eingang */
export function reihenfolge(a: Pick<Wunsch, 'mitglied' | 'umsatz' | 'angelegt' | 'id'>, b: Pick<Wunsch, 'mitglied' | 'umsatz' | 'angelegt' | 'id'>): number {
  return Number(b.mitglied) - Number(a.mitglied) || b.umsatz - a.umsatz || (a.angelegt < b.angelegt ? -1 : a.angelegt > b.angelegt ? 1 : 0) || a.id - b.id;
}

export async function wuensche(db: Db, saisonId: number): Promise<Wunsch[]> {
  const l = (await db`select id, saison_id, art, adrnr, name, mitglied, benutzer_id::text as benutzer_id, platz_id, wochentag, von, bis, status,
                          angelegt::text as angelegt, angeboten_am::text as angeboten_am, mail_fehler, abo_bid, verein_von, grund, einzel
                     from tco.abo_wunsch where saison_id = ${saisonId}`) as unknown as Wunsch[];
  const u = await umsaetze(db, [...new Set(l.filter((w) => w.adrnr).map((w) => w.adrnr!))]);
  for (const w of l) w.umsatz = (w.adrnr && u.get(w.adrnr)) || 0;
  return l.sort(reihenfolge);
}
const trifft = (a: Pick<Wunsch, 'platz_id' | 'wochentag' | 'von' | 'bis'>, b: Pick<Wunsch, 'platz_id' | 'wochentag' | 'von' | 'bis'>) =>
  a.platz_id === b.platz_id && a.wochentag === b.wochentag && a.von < b.bis && a.bis > b.von;

type Zeit = Pick<Wunsch, 'platz_id' | 'wochentag' | 'von' | 'bis'>;
/** laufende Abos der Saison (Buchungen, Status 3, ab heute) – diese Stunden sind vergeben, auch ohne Wunsch-Datensatz */
type AboZeit = Zeit & { kunde: string; name: string; bid: string };
async function laufendeAbos(db: Db, s: Pick<Saison, 'von' | 'bis'>, heute = jetzt().datum): Promise<AboZeit[]> {
  return (await db`
    select distinct b.bid, p.id as platz_id, extract(isodow from b.datum)::int as wochentag, upper(trim(coalesce(b.kunde, ''))) as kunde, trim(coalesce(b.kunde, '')) as name,
           extract(hour from b.time_start)::int * 60 + extract(minute from b.time_start)::int as von,
           case when b.time_ende = time '00:00' then 1440 else extract(hour from b.time_ende)::int * 60 + extract(minute from b.time_ende)::int end as bis
      from tco.bookings b join tco.plaetze p on upper(trim(p.name)) = upper(trim(b.platz)) and p.art = 'HALLE'
     where b.status = '3' and b.datum between greatest(${s.von}::date, ${heute}::date) and ${s.bis}::date`) as unknown as AboZeit[];
}

/** erster Termin eines Abos: Saisonbeginn, unterjährig ab heute – jeweils der nächste passende Wochentag */
function ersterTermin(s: Saison, wochentag: number, heute = jetzt().datum): string {
  let ab = heute > s.von ? heute : s.von;
  while (isoWochentag(ab) !== wochentag) ab = addTage(ab, 1);
  return ab;
}
/**
 * Unterjährig (Saison läuft schon): Einheiten bis zum Saisonende × Einzelpreis der jeweiligen Stunde.
 * Der Betrag steht mit der Freigabe fest (tco.bookings_ch.festpreis) und wird einmalig abgerechnet – kein Abo mit Einzelabrechnung.
 * Vor Saisonbeginn gilt der Abo-Preis der App „Rechnungen verwalten“ – dann null.
 */
type Einzel = { platzId: number; datum: string; von: number; bis: number }[];
/** Einzelbuchungen der Halle im Rest der Saison – ein Abo beginnt erst in der Woche nach der letzten Einzelbuchung auf seiner Zeit */
async function einzelLesen(db: Db, s: Saison, heute = jetzt().datum): Promise<Einzel> {
  const hallen = (await plaetzeLesen(db)).filter((p) => p.art === 'HALLE');
  const ab = heute > s.von ? heute : s.von;
  if (!hallen.length || ab > s.bis) return [];
  return (await belegungLesen(db, hallen, ab, s.bis)).filter((b) => b.status === '1' && !b.fest && !b.reserviert)
    .map((b) => ({ platzId: b.platzId, datum: b.datum, von: b.von, bis: b.bis }));
}
/** Beginn des Abos: nächster passender Wochentag – liegen auf der Zeit noch Einzelbuchungen, die Woche nach der letzten */
function beginn(s: Saison, w: Zeit, einzel: Einzel, heute = jetzt().datum): { ab: string; letzte: string | null } {
  const ab = ersterTermin(s, w.wochentag, heute);
  const letzte = einzel.filter((e) => e.platzId === w.platz_id && e.datum >= ab && isoWochentag(e.datum) === w.wochentag && e.von < w.bis && e.bis > w.von)
    .map((e) => e.datum).sort().pop() ?? null;
  return { ab: letzte ? addTage(letzte, 7) : ab, letzte };
}

export function unterjaehrig(s: Saison, w: Zeit, platz: Platz | undefined, preise: Preise, heute = jetzt().datum, einzel: Einzel = []): { ab: string; einheiten: number; betrag: number; termine: { datum: string; preis: number }[] } | null {
  if (heute <= s.von) return null;
  const termine: { datum: string; preis: number }[] = [];
  for (let d = beginn(s, w, einzel, heute).ab; d <= s.bis; d = addTage(d, 7)) termine.push({ datum: d, preis: preisVon(platz, d, w.von, w.bis, '1', preise).betrag ?? 0 });
  return { ab: termine[0]?.datum ?? heute, einheiten: termine.length, betrag: Math.round(termine.reduce((x, t) => x + t.preis, 0) * 100) / 100, termine };
}

function fristenPruefen(e: SaisonEingabe) {
  if (e.bis <= e.von) throw new BusinessError('Das Saisonende liegt vor dem Beginn.');
  if (e.nachruecken_ab <= e.bestaetigen_bis) throw new BusinessError('Das Nachrücken beginnt erst nach der Bestätigungsfrist.');
  if (e.nachruecken_ab > e.von) throw new BusinessError('Das Nachrücken muss vor dem Saisonbeginn liegen.');
}

async function emailVon(db: Db, w: Pick<Wunsch, 'adrnr' | 'benutzer_id'>): Promise<string | null> {
  const [r] = await db`select coalesce(
      (select nullif(trim(m.email), '') from tco.mitglieder m where m.adrnr = ${w.adrnr}),
      (select nullif(trim(u.email), '') from core.users u where u.id::text = ${w.benutzer_id})) as email`;
  return (r?.email as string | null) ?? null;
}

/** E-Mail an Abonnent bzw. Interessent; scheitert sie (keine Adresse, Versand nicht möglich), steht der Grund am Wunsch → Arbeitsvorrat */
async function benachrichtigen(db: Db, w: Wunsch, betreff: string, text: string, mail = true): Promise<boolean> {
  if (!mail) return false; // bewusst ohne E-Mail – keine Ausnahme im Arbeitsvorrat
  let fehler: string | null = null;
  const an = await emailVon(db, w);
  if (!an) fehler = 'keine E-Mail-Adresse gepflegt';
  else {
    try {
      const v = await vereinLesen();
      const url = await portalUrl().catch(() => null);
      // Anrede und Gruß: Einstellungen → E-Mail-Texte (Rahmen), sonst wie bisher; die Nachricht gibt der Vorgang vor (#232)
      const t = await mailtextFuellen(db, v, 'halle.abo', { Betreff: betreff, Name: w.name, Nachricht: text, Portal: url ? `Zum Portal: ${url}/tco/platz-buchen?ansicht=abo` : '' });
      await mailSenden(v, { modus: 'senden', anwendung: 'Abo-Bewerbung', objekt: String(w.id), an, benutzer: 'system', anhaenge: [], betreff: t.betreff, text: t.text });
    } catch (e) { fehler = `E-Mail nicht versendet: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300); }
  }
  // als erledigt gekennzeichnete Einträge melden keine Ausnahme mehr
  await db`update tco.abo_wunsch set mail_fehler = case when mail_ignorieren then null else ${fehler}::text end where id = ${w.id}`;
  return !fehler;
}

/** Abos des Vorjahres (Halle, Status 3 im Zeitraum) als offene Bestätigungen der Saison vormerken und die Abonnenten anschreiben */
async function vorjahrVormerken(tx: Db, s: Saison, vorjahrVon: string, vorjahrBis: string, mail: boolean): Promise<number> {
  const abos = await tx`
    select b.bid, p.id as platz_id, min(b.datum)::text as erster, min(b.kunde) as kunde, (array_agg(b.benutzer_id::text) filter (where b.benutzer_id is not null))[1] as benutzer_id,
           extract(hour from min(b.time_start))::int * 60 + extract(minute from min(b.time_start))::int as von,
           case when max(b.time_ende) = time '00:00' then 1440 else extract(hour from max(b.time_ende))::int * 60 + extract(minute from max(b.time_ende))::int end as bis
      from tco.bookings b join tco.plaetze p on upper(trim(p.name)) = upper(trim(b.platz)) and p.art = 'HALLE'
     where b.status = '3' and b.datum between ${vorjahrVon} and ${vorjahrBis}
       and not exists (select 1 from tco.abo_wunsch x where x.saison_id = ${s.id} and x.art = 'BESTAETIGUNG' and x.vorjahr_bid = b.bid)
     group by b.bid, p.id order by min(b.datum), b.bid`;
  let n = 0;
  for (const a of abos) {
    if (!(Number(a.bis) > Number(a.von)) || istTraining(String(a.kunde ?? ''))) continue;
    // Zuordnung: über den buchenden Benutzer, sonst über den Namen des Mitglieds
    const [ub] = a.benutzer_id ? await tx`select ${tx.unsafe(ADRNR_ZU_BENUTZER('u.id'))} as adrnr from core.users u where u.id::text = ${a.benutzer_id}` : [];
    const [un] = ub?.adrnr ? [] : await tx`select m.adrnr from tco.mitglieder m where upper(trim(concat_ws(' ', m.vorname, m.nachname))) = ${String(a.kunde ?? '').trim().toUpperCase()} order by m.adrnr limit 1`;
    const adrnr = (ub?.adrnr ?? un?.adrnr ?? null) as string | null;
    const [mg] = adrnr ? await tx`select 1 from tco.mitglieder m where m.adrnr = ${adrnr} and m.eintritt is not null and (m.austritt is null or m.austritt >= current_date)` : [];
    const name = String(a.kunde ?? '').toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase());
    // Abrechnung wie bisher – oder wie für die Verlängerung im Saisonplan gewählt (bookings_ch.folge_einzel)
    const [ch] = await tx`select coalesce(folge_einzel, coalesce(status_abw, '') = '1') as einzel from tco.bookings_ch where bid = ${a.bid}`;
    const [w] = await tx`insert into tco.abo_wunsch (saison_id, art, adrnr, name, mitglied, benutzer_id, platz_id, wochentag, von, bis, status, vorjahr_bid, einzel)
                         values (${s.id}, 'BESTAETIGUNG', ${adrnr}, ${name || 'Unbekannt'}, ${!!mg}, ${a.benutzer_id ?? null}, ${a.platz_id},
                                 ${isoWochentag(a.erster)}, ${a.von}, ${a.bis}, 'OFFEN', ${a.bid}, ${!!ch?.einzel}) returning id`;
    n++;
    const wunsch = (await wuensche(tx, s.id)).find((x) => x.id === w.id)!;
    await benachrichtigen(tx, wunsch, `Hallenabo ${s.name}: bitte bis ${dat(s.bestaetigen_bis)} bestätigen`,
      `dein Hallenabo ${zeitText(wunsch)} kannst du für die Saison ${s.name} (${dat(s.von)} bis ${dat(s.bis)}) behalten. Bitte bestätige es bis zum ${dat(s.bestaetigen_bis)} im Portal unter „Platz buchen → Abo-Bewerbung“ – einfach auf deine Stunde tippen. Ohne Bestätigung wird die Stunde ab dem ${dat(s.nachruecken_ab)} dem ersten Interessenten der Warteliste angeboten.`, mail);
  }
  await tx`update tco.abo_saison set gestartet_am = coalesce(gestartet_am, now()) where id = ${s.id}`;
  return n;
}

/** Saison von Hand eröffnen: ersetzt aktive Saisons im selben Zeitraum (eine laufende Saison bleibt neben der Folgesaison bestehen) */
export async function saisonEroeffnen(tx: Db, e: SaisonEingabe & { vorjahr_von?: string | null; vorjahr_bis?: string | null; mail?: boolean }): Promise<string> {
  fristenPruefen(e);
  const heute = jetzt().datum;
  await tx`update tco.abo_saison set aktiv = false where aktiv and (bis < ${heute}::date or (von <= ${e.bis}::date and bis >= ${e.von}::date))`;
  const [neu] = await tx`insert into tco.abo_saison (name, von, bis, bestaetigen_bis, nachruecken_ab, annahme_tage, mail_pause_bis, start_am, gestartet_am)
                       values (${e.name}, ${e.von}, ${e.bis}, ${e.bestaetigen_bis}, ${e.nachruecken_ab}, ${e.annahme_tage}, ${e.mail_pause_bis || null}, ${e.start_am || null}, now()) returning id`;
  // Läuft die Saison schon bzw. ist der Nachrück-Termin vorbei, gibt es nichts mehr zu bestätigen: die Abos sind gebucht, freie Stunden
  // können unterjährig beworben werden. Sonst würden die Vormerkungen beim nächsten Lauf sofort verfallen.
  if (!e.vorjahr_von || !e.vorjahr_bis || e.nachruecken_ab <= heute) {
    return `Saison ${e.name} eröffnet. Der Nachrück-Termin ist bereits erreicht – es wurden keine Abos zur Bestätigung vorgemerkt; freie Stunden können ab sofort beworben werden.`;
  }
  const n = await vorjahrVormerken(tx, (await saisonLesen(tx, neu.id))!, e.vorjahr_von, e.vorjahr_bis, !!e.mail);
  return `Saison ${e.name} eröffnet: ${n} Abo${n === 1 ? '' : 's'} des Vorjahres zur Bestätigung vorgemerkt${e.mail ? ' und per E-Mail angeschrieben' : ' (ohne E-Mail)'}.`;
}

/** Datum ein Jahr früher */
const minusJahr = (iso: string) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4, 8)}${iso.slice(5, 10) === '02-29' ? '28' : iso.slice(8)}`;

/**
 * Bestätigungsphase der Folgesaison starten (automatisch am „start_am“ oder von Hand): Die Hallenabos der Saison davor
 * (ein Jahr früher) werden zur Bestätigung vorgemerkt und die Abonnenten angeschrieben. Bereits gesammelte Bewerbungen bleiben.
 */
export async function bestaetigungStarten(tx: Db, id: number, mail: boolean, heute = jetzt().datum): Promise<string> {
  const s = await saisonLesen(tx, id);
  if (!s) throw new BusinessError('Saison nicht gefunden.', 404);
  if (s.gestartet_am) throw new BusinessError(`Die Bestätigungsphase der Saison ${s.name} läuft bereits seit ${dat(s.gestartet_am)}.`);
  if (s.nachruecken_ab <= heute) {
    await tx`update tco.abo_saison set gestartet_am = now() where id = ${s.id}`;
    return `Saison ${s.name}: Der Nachrück-Termin ist erreicht – keine Abos zur Bestätigung vorgemerkt.`;
  }
  const n = await vorjahrVormerken(tx, s, minusJahr(s.von), minusJahr(s.bis), mail);
  return `Bestätigungsphase ${s.name} gestartet: ${n} Abo${n === 1 ? '' : 's'} zur Bestätigung vorgemerkt${mail ? ' und per E-Mail angeschrieben' : ' (ohne E-Mail)'}.`;
}

export async function saisonAendern(tx: Db, id: number, e: SaisonEingabe): Promise<string> {
  fristenPruefen(e);
  const r = await tx`update tco.abo_saison set name = ${e.name}, von = ${e.von}, bis = ${e.bis}, bestaetigen_bis = ${e.bestaetigen_bis}, nachruecken_ab = ${e.nachruecken_ab},
                            annahme_tage = ${e.annahme_tage}, mail_pause_bis = ${e.mail_pause_bis || null},
                            start_am = case when ${e.start_am === undefined} then start_am else ${e.start_am || null}::date end
                      where id = ${id} returning id`;
  if (!r.length) throw new BusinessError('Saison nicht gefunden.', 404);
  return 'Fristen gespeichert.';
}

/** Raster für „Platz buchen → Abo“: je Hallenplatz, Wochentag und Stunde der Status aus Sicht des Benutzers */
const kostenText = (k: ReturnType<typeof unterjaehrig>) => (k ? `ab ${dat(k.ab)}: ${k.einheiten} Einheit${k.einheiten === 1 ? '' : 'en'} zum Einzelpreis = ${k.betrag.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € (Festbetrag, eine Rechnung)` : null);

export interface SaisonInfo { id: number; name: string; von: string; bis: string; bestaetigen_bis: string; nachruecken_ab: string; annahme_tage: number; art: 'LAUFEND' | 'FOLGE'; gestartet: boolean; start_am: string | null; mail_pause_bis: string | null; uebernahme_abgeschlossen: string | null }
const info = (s: Saison, art: SaisonInfo['art']): SaisonInfo => ({ id: s.id, name: s.name, von: s.von, bis: s.bis, bestaetigen_bis: s.bestaetigen_bis, nachruecken_ab: s.nachruecken_ab,
  annahme_tage: s.annahme_tage, art, gestartet: !!s.gestartet_am, start_am: s.start_am, mail_pause_bis: s.mail_pause_bis, uebernahme_abgeschlossen: s.uebernahme_abgeschlossen });

/** Saisons, auf die beworben werden kann, und die gewählte: ohne Wahl in der Bestätigungsphase die Folgesaison, sonst die laufende */
async function saisonWahl(db: Db, id?: number | null, heute = jetzt().datum) {
  const { laufende, folge } = await saisonenLesen(db, heute);
  const saisonen = [...(laufende ? [info(laufende, 'LAUFEND')] : []), ...(folge ? [info(folge, 'FOLGE')] : [])];
  let s = id ? [laufende, folge].find((x) => x?.id === id) ?? null : (folge?.gestartet_am ? folge : laufende ?? folge);
  if (!s && !id && !saisonen.length) s = await saisonLesen(db, null, heute);
  return { saisonen, s, laufende, folge };
}

interface Zelle {
  platz_id: number; wochentag: number; von: number; bis: number;
  wunsch: Wunsch | null; abo: AboZeit | null; bisher: AboZeit | null; sperre: string | null; warten: Wunsch[];
  preis: number | null; einheiten: number; gesamt: number;
}
/** alle Hallenstunden einer Saison mit Inhaber (Wunsch bzw. gebuchtes Abo), Warteliste in ihrer Reihenfolge und Preis */
async function zellen(db: Db, s: Saison, laufende: Saison | null, plaetze: Platz[]): Promise<{ zellen: Zelle[]; alle: Wunsch[]; unterj: boolean }> {
  const heute = jetzt().datum;
  const alle = await wuensche(db, s.id);
  const abos = await laufendeAbos(db, s);
  // Folgesaison vor der Bestätigungsphase: die Abos der laufenden Saison gelten als „bisher vergeben“ – die Abonnenten können verlängern
  const bisher = !s.gestartet_am && laufende && laufende.id !== s.id ? await laufendeAbos(db, laufende) : [];
  const einzel = await einzelLesen(db, s);
  const preise = await preiseLesen(db);
  const block = await geblockt(db, s, plaetze);
  const unterj = heute > s.von;
  const out: Zelle[] = [];
  for (const p of plaetze) {
    for (let wt = 1; wt <= 7; wt++) {
      if (!p.wochentage.includes(String(wt))) continue;
      for (let von = minuten(p.zeit_von); von + 60 <= (p.zeit_bis === '24:00' ? 1440 : minuten(p.zeit_bis)); von += 60) {
        const f = { platz_id: p.id, wochentag: wt, von, bis: von + 60 };
        const hier = alle.filter((w) => trifft(w, f));
        // Preis je Einheit: vor der Saison der Abo-Preis, unterjährig der Einzelpreis der Stunde
        const preis = preisVon(p, ersterTermin(s, wt), von, von + 60, unterj ? '1' : '3', preise);
        // Gesamtwert: unterjährig Einheiten bis zum Saisonende × Einzelpreis der jeweiligen Stunde (Festbetrag);
        // vor Saisonbeginn gilt der Abo-Preis einmal für die ganze Saison – so rechnet die App „Rechnungen verwalten“ ein Abo ab (eine Position)
        let einheiten = 0, gesamt = 0;
        for (let d = beginn(s, f, einzel).ab; d <= s.bis; d = addTage(d, 7)) { einheiten++; if (unterj) gesamt += preisVon(p, d, von, von + 60, '1', preise).betrag ?? 0; }
        if (!unterj) gesamt = preis.kostenfrei ? 0 : preis.betrag ?? 0;
        out.push({
          ...f, wunsch: hier.find((w) => BELEGT.includes(w.status)) ?? null, abo: abos.find((a) => trifft(a, f)) ?? null, bisher: bisher.find((a) => trifft(a, f)) ?? null,
          sperre: istGeblockt(block, f), warten: hier.filter((w) => w.status === 'WARTET'),
          preis: preis.kostenfrei ? 0 : preis.betrag, einheiten, gesamt: Math.round(gesamt * 100) / 100,
        });
      }
    }
  }
  return { zellen: out, alle, unterj };
}

export async function rasterLesen(db: Db, ich: Ich, saisonId?: number | null) {
  const { saisonen, s, laufende } = await saisonWahl(db, saisonId);
  const plaetze = (await plaetzeLesen(db, true)).filter((p) => p.art === 'HALLE');
  if (!s) return { saison: null, saisonen, unterjaehrig: false, plaetze: [], felder: [], meine: [], maxBewerbungen: MAX_BEWERBUNGEN };
  const { zellen: z, unterj } = await zellen(db, s, laufende, plaetze);
  const kunde = String(ich.kunde ?? '').trim().toUpperCase();
  const felder = z.map((c) => {
    const mein = c.wunsch?.adrnr === ich.adrnr && c.wunsch ? c.wunsch : c.warten.find((w) => w.adrnr === ich.adrnr) ?? null;
    const status = mein ? ({ OFFEN: 'offen', BESTAETIGT: 'bestaetigt', FREIGEGEBEN: 'freigegeben', ANGEBOTEN: 'angebot', ANGENOMMEN: 'angenommen', WARTET: 'bewerbung' } as Record<string, string>)[mein.status] ?? 'vergeben'
      : c.sperre ? 'gesperrt' : c.abo && c.abo.kunde === kunde ? 'freigegeben' : c.bisher && c.bisher.kunde === kunde ? 'bisher' : c.wunsch || c.abo || c.bisher ? 'vergeben' : 'frei';
    return {
      platz_id: c.platz_id, wochentag: c.wochentag, von: c.von, bis: c.bis, status, wartende: c.warten.length, wunsch_id: mein?.id ?? null,
      position: mein?.status === 'WARTET' ? c.warten.findIndex((w) => w.id === mein.id) + 1 : null,
      preis: c.preis, einheiten: c.einheiten, gesamt: c.gesamt,
      hinweis: !mein && c.sperre ? c.sperre : status === 'bisher' ? `Verlängern ab ${dat(s.start_am ?? s.bestaetigen_bis)}` : null,
    };
  });
  // meine Einträge aus beiden Saisons – die Karten zeigen, zu welcher Saison sie gehören
  const meine = [];
  for (const si of saisonen.length ? saisonen : [info(s, 'LAUFEND')]) {
    const ss = (await saisonLesen(db, si.id))!;
    const alle = si.id === s.id ? (await wuensche(db, s.id)) : await wuensche(db, si.id);
    const preise = await preiseLesen(db);
    const einzel = ss.von < jetzt().datum ? await einzelLesen(db, ss) : [];
    for (const w of alle.filter((x) => x.adrnr === ich.adrnr && x.art !== 'VEREIN' && !['ZURUECKGEZOGEN', 'RESERVIERT'].includes(x.status))) {
      const warten = alle.filter((x) => x.status === 'WARTET' && trifft(x, w));
      meine.push({ id: w.id, saison_id: si.id, saison: ss.name, art: w.art, platz: plaetze.find((p) => p.id === w.platz_id)?.name ?? '', platz_id: w.platz_id, wochentag: w.wochentag,
        von: hhmm(w.von), bis: hhmm(w.bis), status: w.status, text: zeitText(w), wartende: warten.length,
        position: w.status === 'WARTET' ? warten.findIndex((x) => x.id === w.id) + 1 : null,
        annehmen_bis: w.status === 'ANGEBOTEN' && w.angeboten_am ? addTage(w.angeboten_am, ss.annahme_tage) : null,
        kosten: ['WARTET', 'ANGEBOTEN', 'ANGENOMMEN'].includes(w.status) ? kostenText(unterjaehrig(ss, w, plaetze.find((p) => p.id === w.platz_id), preise, undefined, einzel)) : null });
    }
  }
  return { saison: { ...s, ...saisonen.find((x) => x.id === s.id) }, saisonen, unterjaehrig: unterj, plaetze: plaetze.map((p) => ({ id: p.id, name: p.name })), felder, meine, maxBewerbungen: MAX_BEWERBUNGEN };
}

/**
 * Saisonplan für Kassenwart und Hallenwart (Platzverwaltung → Abos): dasselbe Raster mit Namen – Inhaber jeder Stunde,
 * Stand, Warteliste in ihrer Reihenfolge (mit Hallenumsatz) und die Daten für die Aktionen.
 */
export async function planLesen(db: Db, saisonId?: number | null) {
  const { saisonen, s, laufende } = await saisonWahl(db, saisonId);
  const plaetze = (await plaetzeLesen(db, true)).filter((p) => p.art === 'HALLE');
  if (!s) return { saison: null, saisonen, unterjaehrig: false, plaetze: [], felder: [] };
  const { zellen: z, unterj } = await zellen(db, s, laufende, plaetze);
  const heute = jetzt().datum;
  // gebuchte Abos dieser Saison und der laufenden (für „bisher“): Nummer, Beginn, Notiz, Abrechnung
  const staende = await aboStaende(db, z.flatMap((c) => [c.abo?.bid ?? '', c.bisher?.bid ?? '', c.wunsch?.abo_bid ?? '']));
  // Buchungssperre wegen angemahnter Rechnungen (Mahnwesen) – Warnung vor Freigabe oder Angebot
  const gesperrt = new Set((await buchungssperreLesen(db, [...new Set(z.flatMap((c) => [c.wunsch?.adrnr ?? '', ...c.warten.map((w) => w.adrnr ?? '')]))]))
    .map((x) => x.schuldner));
  const warte = (w: Wunsch, l: Wunsch[]) => ({ id: w.id, name: w.name, mitglied: w.mitglied, umsatz: w.umsatz, angelegt: w.angelegt.slice(0, 10), text: zeitText(w), position: l.indexOf(w) + 1,
    sperre: !!w.adrnr && gesperrt.has(w.adrnr) });
  /** Feld „Abrechnung“: was es ändert (Wunsch, gebuchtes Abo oder die Verlängerung des laufenden Abos) und ob es gesperrt ist */
  const abrechnung = (c: Zelle) => {
    const w = c.wunsch;
    if (w && w.art === 'VEREIN') return null;
    const aboBid = w?.status === 'FREIGEGEBEN' ? w.abo_bid : !w ? c.abo?.bid ?? null : null;
    if (aboBid) {
      const a = staende.get(aboBid);
      return a ? { einzel: a.einzel, sperre: abrechnungGesperrt(a, laufende && laufende.id !== s.id ? laufende.bis : null, heute), ziel: { art: 'abo', bid: aboBid } } : null;
    }
    if (w) return { einzel: w.einzel, sperre: s.von <= heute ? 'Laufende Saison: Rest der Saison zum festen Betrag, eine Rechnung.' : null, ziel: { art: 'wunsch', id: w.id } };
    if (c.bisher) {
      const a = staende.get(c.bisher.bid);
      return a ? { einzel: a.folge_einzel ?? a.einzel, sperre: null, ziel: { art: 'folge', bid: c.bisher.bid } } : null;
    }
    return null;
  };
  const felder = z.map((c) => {
    const w = c.wunsch;
    const abo = staende.get(w?.abo_bid ?? c.abo?.bid ?? c.bisher?.bid ?? '') ?? null;
    const status = c.sperre && !w ? 'gesperrt' : w ? ({ OFFEN: 'offen', BESTAETIGT: 'bestaetigt', FREIGEGEBEN: 'abo', ANGEBOTEN: 'angebot', ANGENOMMEN: 'angenommen', VORGEMERKT: 'verein', RESERVIERT: 'reserviert' } as Record<string, string>)[w.status] ?? 'abo'
      : c.abo ? 'abo' : c.bisher ? 'bisher' : c.warten.length ? 'warte' : 'frei';
    return {
      platz_id: c.platz_id, wochentag: c.wochentag, von: c.von, bis: c.bis, status,
      name: w ? w.name : c.abo ? nameSchoen(c.abo.name) : c.bisher ? nameSchoen(c.bisher.name) : null,
      wunsch: w ? { id: w.id, art: w.art, status: w.status, text: zeitText(w), von: w.von, bis: w.bis, mitglied: w.mitglied, adrnr: w.adrnr, grund: w.grund, verein_von: w.verein_von, einzel: w.einzel,
        angeboten_am: w.angeboten_am, annehmen_bis: w.status === 'ANGEBOTEN' && w.angeboten_am ? addTage(w.angeboten_am, s.annahme_tage) : null } : null,
      abo_bid: c.abo?.bid ?? null, hinweis: c.sperre,
      warteliste: c.warten.map((x) => warte(x, c.warten)),
      preis: c.preis, einheiten: c.einheiten, gesamt: c.gesamt,
      abo: abo ? { bid: abo.bid, seit: abo.erster, bis: abo.letzter } : null,
      notiz: abo?.text ?? null,
      sperre: !!w?.adrnr && gesperrt.has(w.adrnr),
      abrechnung: abrechnung(c),
    };
  });
  return { saison: { ...s, ...saisonen.find((x) => x.id === s.id) }, saisonen, unterjaehrig: unterj, plaetze: plaetze.map((p) => ({ id: p.id, name: p.name })), felder, umsatzJahre: UMSATZ_JAHRE };
}

/** Saison für eine Bewerbung: laufende (Rest der Saison) oder Folgesaison – weiter in die Zukunft nicht */
async function bewerbbar(tx: Db, saisonId?: number | null): Promise<Saison> {
  const { laufende, folge } = await saisonenLesen(tx);
  const s = saisonId ? [laufende, folge].find((x) => x?.id === saisonId) ?? null : laufende ?? folge ?? await saisonLesen(tx);
  if (!s) throw new BusinessError(saisonId ? 'Beworben werden kann nur auf die laufende Saison oder die Folgesaison.' : 'Derzeit ist keine Abo-Saison zur Bewerbung geöffnet.');
  if (jetzt().datum > s.bis) throw new BusinessError('Die Saison ist beendet.');
  return s;
}
/** volle Stunden, Halle geöffnet */
async function hallenZeit(tx: Db, e: { platz_id: number; wochentag: number; von: string; bis: string }): Promise<{ p: Platz; f: Zeit }> {
  const p = (await plaetzeLesen(tx, true)).find((x) => x.id === e.platz_id) as Platz | undefined;
  if (!p || p.art !== 'HALLE') throw new BusinessError('Bewerbungen sind nur für die Halle möglich.');
  const von = minuten(e.von), bis = e.bis === '24:00' ? 1440 : minuten(e.bis);
  if (!(bis > von) || von % 60 || bis % 60) throw new BusinessError('Bitte volle Stunden wählen (z. B. 18:00 bis 20:00 Uhr).');
  if (von < minuten(p.zeit_von) || bis > (p.zeit_bis === '24:00' ? 1440 : minuten(p.zeit_bis)) || !p.wochentage.includes(String(e.wochentag))) throw new BusinessError('Zu dieser Zeit ist die Halle nicht geöffnet.');
  return { p, f: { platz_id: p.id, wochentag: e.wochentag, von, bis } };
}

/** Bewerbung auf eine oder mehrere Stunden am Stück – nur Warteliste, keine Buchung. Jederzeit, für die laufende Saison oder die Folgesaison. */
export async function bewerben(tx: Db, ich: Ich, e: { platz_id: number; wochentag: number; von: string; bis: string; saison_id?: number | null }): Promise<string> {
  const s = await bewerbbar(tx, e.saison_id);
  const { p, f } = await hallenZeit(tx, e);
  await tx`select pg_advisory_xact_lock(hashtext('tco.abo_wunsch'))`;
  const alle = await wuensche(tx, s.id);
  const meine = alle.filter((w) => w.adrnr === ich.adrnr && [...BELEGT, 'WARTET'].includes(w.status));
  const sperre = istGeblockt(await geblockt(tx, s, [p]), f);
  if (sperre) throw new BusinessError(`Diese Zeit ist fest belegt (${sperre}) und steht nicht für Abos zur Verfügung.`);
  if (meine.some((w) => trifft(w, f))) throw new BusinessError('Für diese Zeit hast du bereits ein Abo oder eine Bewerbung.');
  if (meine.filter((w) => w.status === 'WARTET').length >= MAX_BEWERBUNGEN) throw new BusinessError(`Je Saison sind höchstens ${MAX_BEWERBUNGEN} offene Bewerbungen möglich.`);
  const [m] = await tx`select 1 from tco.mitglieder where adrnr = ${ich.adrnr} and eintritt is not null and (austritt is null or austritt >= current_date)`;
  await tx`insert into tco.abo_wunsch (saison_id, art, adrnr, name, mitglied, benutzer_id, platz_id, wochentag, von, bis, status)
           values (${s.id}, 'BEWERBUNG', ${ich.adrnr}, ${ich.name}, ${!!m}, ${ich.benutzerId}, ${p.id}, ${f.wochentag}, ${f.von}, ${f.bis}, 'WARTET')`;
  const warten = (await wuensche(tx, s.id)).filter((w) => w.status === 'WARTET' && trifft(w, f));
  const pos = warten.findIndex((w) => w.adrnr === ich.adrnr) + 1;
  const k = kostenText(unterjaehrig(s, f, p, await preiseLesen(tx), undefined, await einzelLesen(tx, s)));
  return `Bewerbung für ${zeitText(f)} auf ${p.name} (Saison ${s.name}) gespeichert – vorläufig Position ${pos} von ${warten.length}.${k ? ` Rest der Saison ${k}.` : ''} Ein Abo entsteht erst mit der Freigabe durch den Kassenwart.`;
}

const UEBERGANG: Record<string, { von: string[]; nach: string; art: Wunsch['art']; text: string }> = {
  bestaetigen: { von: ['OFFEN'], nach: 'BESTAETIGT', art: 'BESTAETIGUNG', text: 'Abo bestätigt – die Freigabe erfolgt durch den Kassenwart.' },
  abgeben: { von: ['OFFEN', 'BESTAETIGT'], nach: 'ABGEGEBEN', art: 'BESTAETIGUNG', text: 'Abo abgegeben – die Stunde wird der Warteliste angeboten.' },
  zurueckziehen: { von: ['WARTET'], nach: 'ZURUECKGEZOGEN', art: 'BEWERBUNG', text: 'Bewerbung zurückgezogen.' },
  annehmen: { von: ['ANGEBOTEN'], nach: 'ANGENOMMEN', art: 'BEWERBUNG', text: 'Angebot angenommen – die Freigabe erfolgt durch den Kassenwart.' },
  ablehnen: { von: ['ANGEBOTEN'], nach: 'ABGELEHNT', art: 'BEWERBUNG', text: 'Angebot abgelehnt – die Stunde geht an den nächsten Interessenten.' },
};
export type Aktion = keyof typeof UEBERGANG | 'teilen';

/**
 * eigene Bestätigung/Bewerbung fortschreiben – ändert nur den Wunsch, nie eine Buchung.
 * „teilen“: von einem mehrstündigen Vorjahres-Abo nur einen Teil behalten (bestätigen) – der Rest wird abgegeben und geht an die Warteliste.
 */
export async function aktion(tx: Db, ich: Ich, id: number, a: string, teil?: { von: string; bis: string }): Promise<string> {
  const [w] = await tx`select * from tco.abo_wunsch where id = ${id} for update`;
  if (!w || w.adrnr !== ich.adrnr || (a !== 'teilen' && !UEBERGANG[a])) throw new BusinessError('Eintrag nicht gefunden.', 404);
  if (a === 'teilen') {
    if (w.art !== 'BESTAETIGUNG' || !['OFFEN', 'BESTAETIGT'].includes(w.status)) throw new BusinessError('Das ist in diesem Stand nicht (mehr) möglich.');
    const von = minuten(teil?.von ?? ''), bis = teil?.bis === '24:00' ? 1440 : minuten(teil?.bis ?? '');
    if (!(bis > von) || von % 60 || bis % 60 || von < w.von || bis > w.bis || (von === w.von && bis === w.bis)) throw new BusinessError('Bitte einen Teil deines Abos in vollen Stunden wählen.');
    await tx`update tco.abo_wunsch set von = ${von}, bis = ${bis}, status = 'BESTAETIGT', entschieden = now(), mail_fehler = null where id = ${id}`;
    const rest = [[w.von, von], [bis, w.bis]].filter(([x, y]) => y > x);
    for (const [x, y] of rest) {
      await tx`insert into tco.abo_wunsch (saison_id, art, adrnr, name, mitglied, benutzer_id, platz_id, wochentag, von, bis, status, vorjahr_bid, entschieden)
               values (${w.saison_id}, 'BESTAETIGUNG', ${w.adrnr}, ${w.name}, ${w.mitglied}, ${w.benutzer_id}, ${w.platz_id}, ${w.wochentag}, ${x}, ${y}, 'ABGEGEBEN', ${w.vorjahr_bid}, now())`;
    }
    const z = (x: number, y: number) => zeitText({ wochentag: w.wochentag, von: x, bis: y });
    return `${z(von, bis)} bestätigt – ${rest.map(([x, y]) => z(x, y)).join(' und ')} abgegeben; diese Zeit geht an die Warteliste. Die Freigabe erfolgt durch den Kassenwart.`;
  }
  const u = UEBERGANG[a];
  if (w.art !== u.art || !u.von.includes(w.status)) throw new BusinessError('Das ist in diesem Stand nicht (mehr) möglich.');
  await tx`update tco.abo_wunsch set status = ${u.nach}, entschieden = now(), mail_fehler = null where id = ${id}`;
  return u.text;
}

/** Angebot aus der Warteliste per E-Mail – Rest der Saison zum Festbetrag bzw. ganze Saison zum Abo-Preis */
async function angebotMelden(db: Db, s: Saison, w: Wunsch, heute: string, mail: boolean, verein = false): Promise<void> {
  const plaetze = await plaetzeLesen(db);
  const k = kostenText(unterjaehrig(s, w, plaetze.find((p) => p.id === w.platz_id), await preiseLesen(db), heute, await einzelLesen(db, s, heute)));
  await benachrichtigen(db, w, `Hallenabo ${s.name}: ${zeitText(w)} ist für dich frei`,
    `${verein ? 'der Verein hat dir ' : ''}die Stunde ${zeitText(w)} ${verein ? 'reserviert. Sie' : ''} wird dir als Abo ${k ? `für den Rest der Saison ${s.name} angeboten (${k} – fester Betrag, einmalig per Rechnung, keine Einzelabrechnung; einzelne Termine lassen sich nicht stornieren)` : `für die ganze Saison ${s.name} (${dat(s.von)} bis ${dat(s.bis)}) angeboten`}. Bitte nimm das Angebot bis zum ${dat(addTage(heute, s.annahme_tage))} im Portal unter „Platz buchen → Abo-Bewerbung“ an – sonst geht es an den nächsten Interessenten. Das Abo gilt erst nach der Freigabe durch den Kassenwart.`, mail);
}

/** fällige Schritte einer Saison: Start der Bestätigungsphase, Erinnerung, Verfall, Angebote aus der Warteliste */
async function saisonLauf(db: Db, s: Saison, heute: string, mail: boolean, manuell: boolean, r: { erinnert: number; verfallen: number; angeboten: number; gestartet: number }) {
  // E-Mail-Pause: der automatische Lauf ruht bis einschließlich des Datums (sonst liefen Fristen, ohne dass jemand davon erfährt)
  if (!manuell && s.mail_pause_bis && heute <= s.mail_pause_bis) return;
  if (!s.gestartet_am) {
    // Folgesaison: Bestätigungsphase beginnt automatisch am eingestellten Tag – vorher sammelt sie nur Bewerbungen
    if (!s.start_am || heute < s.start_am) return;
    await bestaetigungStarten(db, s.id, mail, heute);
    r.gestartet++;
    s = (await saisonLesen(db, s.id, heute))!;
  }
  if (heute > s.bestaetigen_bis && !s.erinnert_am && heute < s.nachruecken_ab) {
    const [frei] = await db`update tco.abo_saison set erinnert_am = ${heute} where id = ${s.id} and erinnert_am is null returning id`;
    if (frei) {
      for (const w of (await wuensche(db, s.id)).filter((x) => x.art === 'BESTAETIGUNG' && x.status === 'OFFEN')) {
        await benachrichtigen(db, w, `Erinnerung: Hallenabo ${s.name} bitte bestätigen`,
          `dein Hallenabo ${zeitText(w)} für die Saison ${s.name} ist noch nicht bestätigt. Bitte bestätige es im Portal unter „Platz buchen → Abo-Bewerbung“. Ohne Bestätigung wird die Stunde am ${dat(s.nachruecken_ab)} dem ersten Interessenten der Warteliste angeboten.`, mail);
        r.erinnert++;
      }
    }
  }
  if (heute < s.nachruecken_ab) return;
  r.verfallen += (await db`update tco.abo_wunsch set status = 'VERFALLEN', entschieden = now(), mail_fehler = null
                            where saison_id = ${s.id} and ((art = 'BESTAETIGUNG' and status = 'OFFEN')
                               or (status = 'ANGEBOTEN' and angeboten_am + ${s.annahme_tage}::int < ${heute}::date)) returning id`).length;
  const alle = await wuensche(db, s.id);
  const abos = await laufendeAbos(db, s, heute);
  for (const w of alle.filter((x) => x.status === 'WARTET')) {
    if (alle.some((x) => x.id !== w.id && BELEGT.includes(x.status) && trifft(x, w)) || abos.some((a) => trifft(a, w))) continue;
    const [ok] = await db`update tco.abo_wunsch set status = 'ANGEBOTEN', angeboten_am = ${heute} where id = ${w.id} and status = 'WARTET' returning id`;
    if (!ok) continue;
    w.status = 'ANGEBOTEN';
    r.angeboten++;
    await angebotMelden(db, s, w, heute, mail);
  }
}

/**
 * Fällige Schritte (stündlich, beliebig oft wiederholbar) für die laufende Saison und die Folgesaison: Folgesaison anlegen,
 * Bestätigungsphase am eingestellten Tag starten, Erinnerung nach der Bestätigungsfrist, ab dem Nachrück-Termin unbestätigte
 * Stunden verfallen lassen, abgelaufene Angebote zurücknehmen und freie Stunden dem Ersten der Warteliste anbieten.
 */
export async function aboLauf(db: Db, heute = jetzt().datum, o: { mail?: boolean; manuell?: boolean } = {}): Promise<{ erinnert: number; verfallen: number; angeboten: number; gestartet: number }> {
  const r = { erinnert: 0, verfallen: 0, angeboten: 0, gestartet: 0 };
  await folgeSicherstellen(db, heute);
  const { laufende, folge } = await saisonenLesen(db, heute);
  for (const s of [laufende, folge]) if (s) await saisonLauf(db, s, heute, o.mail !== false, !!o.manuell, r);
  return r;
}

/** Übersicht für den Kassenwart (Bestätigungen und Warteliste einer Saison) */
export async function verwaltungLesen(db: Db, saisonId?: number | null) {
  const { saisonen, s } = await saisonWahl(db, saisonId);
  if (!s) return { saison: null, saisonen, wuensche: [], umsatzJahre: UMSATZ_JAHRE, vorjahrAbos: 0, plaetze: [] };
  const plaetze = await plaetzeLesen(db);
  const hallen = plaetze.filter((p) => p.art === 'HALLE' && p.aktiv).map((p) => ({ id: p.id, name: p.name }));
  const alle = await wuensche(db, s.id);
  const preise = await preiseLesen(db);
  const einzel = await einzelLesen(db, s);
  const abos = alle.some((w) => w.status === 'UEBERNOMMEN') ? await laufendeAbos(db, s) : [];
  // Folgesaison vor dem Start: so viele Abos werden zur Bestätigung vorgemerkt (Hinweis vor dem automatischen Start)
  const [vj] = !s.gestartet_am ? await db`select count(distinct b.bid)::int as n from tco.bookings b join tco.plaetze p on upper(trim(p.name)) = upper(trim(b.platz)) and p.art = 'HALLE'
                                            where b.status = '3' and b.datum between ${minusJahr(s.von)}::date and ${minusJahr(s.bis)}::date and upper(coalesce(b.kunde, '')) not like '%TRAINING%'` : [];
  return {
    saison: s, saisonen, umsatzJahre: UMSATZ_JAHRE, vorjahrAbos: (vj?.n as number | undefined) ?? 0, plaetze: hallen,
    wuensche: alle.map((w) => {
      const warten = alle.filter((x) => x.status === 'WARTET' && trifft(x, w));
      return { id: w.id, art: w.art, name: w.name, mitglied: w.mitglied, umsatz: w.umsatz, platz: plaetze.find((p) => p.id === w.platz_id)?.name ?? '', wochentag: w.wochentag, von: hhmm(w.von), bis: hhmm(w.bis),
        text: zeitText(w), status: w.status, angelegt: w.angelegt.slice(0, 10), mail_fehler: w.mail_fehler, abo_bid: w.abo_bid, wartende: warten.length,
        grund: w.grund, verein_von: w.verein_von,
        position: w.status === 'WARTET' ? warten.findIndex((x) => x.id === w.id) + 1 : null,
        kosten: ['WARTET', 'ANGEBOTEN', 'ANGENOMMEN'].includes(w.status) ? kostenText(unterjaehrig(s, w, plaetze.find((p) => p.id === w.platz_id), preise, undefined, einzel))
          : w.status === 'UEBERNOMMEN' && !hatLaufendesAbo(abos, w) ? 'kein laufendes Abo in dieser Saison gefunden – bitte in „Abos“ prüfen' : null };
    }),
  };
}

const hatLaufendesAbo = (abos: AboZeit[], w: Wunsch) => abos.some((a) => trifft(a, w) && a.kunde === w.name.trim().toUpperCase());

/**
 * Übernahme der Vorjahres-Abos abschließen: Offene und bestätigte Vormerkungen werden „übernommen“ – die Abos laufen als gebuchte
 * Serien weiter. Es wird nichts gebucht, nichts storniert und keine E-Mail versendet; die Ausnahmen „nicht per E-Mail erreichbar“ entfallen.
 */
export async function uebernahmeAbschliessen(tx: Db, saisonId?: number | null): Promise<string> {
  const s = await saisonLesen(tx, saisonId);
  if (!s) throw new BusinessError('Es ist keine Abo-Saison eröffnet.');
  const r = await tx`update tco.abo_wunsch set status_vorher = status, status = 'UEBERNOMMEN', entschieden = now(), mail_fehler = null
                      where saison_id = ${s.id} and art = 'BESTAETIGUNG' and status in ('OFFEN', 'BESTAETIGT') returning id`;
  await tx`update tco.abo_saison set uebernahme_abgeschlossen = now() where id = ${s.id}`;
  const fehlt = (await wuensche(tx, s.id)).filter((w) => w.status === 'UEBERNOMMEN');
  const abos = await laufendeAbos(tx, s);
  const ohne = [...new Set(fehlt.filter((w) => !hatLaufendesAbo(abos, w)).map((w) => `${w.name} (${zeitText(w)})`))];
  const n = r.length;
  return `Übernahme abgeschlossen: ${n} Abo${n === 1 ? '' : 's'} des Vorjahres übernommen – gebucht, storniert oder per E-Mail informiert wurde niemand.`
    + (ohne.length ? ` Ohne laufendes Abo in dieser Saison: ${ohne.join(', ')} – bitte im Reiter „Abos“ prüfen.` : '');
}

/** Abschluss zurücknehmen: übernommene Einträge erhalten ihren vorherigen Stand zurück – ohne E-Mail, ohne Buchung */
export async function uebernahmeZuruecknehmen(tx: Db, saisonId?: number | null): Promise<string> {
  const s = await saisonLesen(tx, saisonId);
  if (!s) throw new BusinessError('Es ist keine Abo-Saison eröffnet.');
  const r = await tx`update tco.abo_wunsch set status = coalesce(status_vorher, 'OFFEN'), status_vorher = null, entschieden = null
                      where saison_id = ${s.id} and status = 'UEBERNOMMEN' returning id`;
  await tx`update tco.abo_saison set uebernahme_abgeschlossen = null where id = ${s.id}`;
  const n = r.length;
  return `Abschluss zurückgenommen: ${n} Abo${n === 1 ? '' : 's'} des Vorjahres wieder in Bestätigung – es wurde keine E-Mail versendet.`;
}

/** Stunde für den Verein frei? Nicht fest belegt, kein Inhaber, kein gebuchtes Abo – und vor der Bestätigungsphase kein Abo der laufenden Saison */
async function stundeFrei(tx: Db, s: Saison, p: Platz, f: Zeit, alle: Wunsch[], ohne?: number): Promise<void> {
  const sperre = istGeblockt(await geblockt(tx, s, [p]), f);
  if (sperre) throw new BusinessError(`Diese Zeit ist fest belegt (${sperre}) und steht nicht für Abos zur Verfügung.`);
  const inhaber = alle.find((w) => w.id !== ohne && BELEGT.includes(w.status) && trifft(w, f));
  if (inhaber) throw new BusinessError(`Die Zeit ist bereits vergeben (${inhaber.name}: ${STAND[inhaber.status] ?? inhaber.status}). Bitte zuerst dort „Ablehnen“.`);
  if ((await laufendeAbos(tx, s)).some((a) => trifft(a, f))) throw new BusinessError('In dieser Zeit läuft bereits ein gebuchtes Abo dieser Saison.');
  if (!s.gestartet_am) {
    const { laufende } = await saisonenLesen(tx);
    const a = laufende && laufende.id !== s.id ? (await laufendeAbos(tx, laufende)).find((x) => trifft(x, f)) : null;
    if (a) throw new BusinessError(`${nameSchoen(a.name)} hat diese Zeit im Abo der laufenden Saison und kann sie ab Beginn der Bestätigungsphase verlängern.`);
  }
}
const STAND: Record<string, string> = { OFFEN: 'Bestätigung offen', BESTAETIGT: 'bestätigt', ANGEBOTEN: 'Angebot offen', ANGENOMMEN: 'angenommen', FREIGEGEBEN: 'Abo', VORGEMERKT: 'vom Verein vorgemerkt' };

/**
 * Aus der Warteliste anbieten (Kassenwart/Hallenwart): Der Verein darf die Reihenfolge überspringen – dann mit Grund, der im Verlauf steht.
 */
export async function anbieten(tx: Db, wer: string, id: number, grund: string | null, mail: boolean): Promise<string> {
  const [roh] = await tx`select saison_id, status from tco.abo_wunsch where id = ${id} for update`;
  if (!roh) throw new BusinessError('Eintrag nicht gefunden.', 404);
  if (roh.status !== 'WARTET') throw new BusinessError('Angeboten werden kann nur eine wartende Bewerbung.');
  const s = await saisonLesen(tx, roh.saison_id);
  if (!s) throw new BusinessError('Die Saison ist nicht mehr aktiv.');
  const alle = await wuensche(tx, s.id);
  const w = alle.find((x) => x.id === id)!;
  const p = (await plaetzeLesen(tx)).find((x) => x.id === w.platz_id);
  if (!p) throw new BusinessError('Der Platz ist nicht mehr vorhanden.');
  await stundeFrei(tx, s, p, w, alle);
  const vor = alle.filter((x) => x.status === 'WARTET' && x.id !== w.id && trifft(x, w) && reihenfolge(x, w) < 0);
  if (vor.length && !grund?.trim()) throw new BusinessError(`Vor ${w.name} stehen ${vor.length} auf der Warteliste (${vor.map((x) => x.name).join(', ')}). Bitte einen Grund angeben – er steht im Verlauf.`);
  const heute = jetzt().datum;
  await tx`update tco.abo_wunsch set status = 'ANGEBOTEN', angeboten_am = ${heute}, verein_von = ${wer}, grund = ${grund?.trim() || null} where id = ${id}`;
  w.status = 'ANGEBOTEN';
  await angebotMelden(tx, s, w, heute, mail, true);
  return `${w.name}: ${zeitText(w)} angeboten – annehmen bis ${dat(addTage(heute, s.annahme_tage))}${mail ? ', per E-Mail informiert' : ' (ohne E-Mail)'}.`;
}

export interface Reservierung {
  saison_id: number; platz_id: number; wochentag: number; von: string; bis: string;
  /** RESERVIEREN: still reserviert, ohne Frist und ohne Nachricht – der Verein bestätigt oder lehnt später ab (dann mit E-Mail) */
  art: 'ANGEBOT' | 'ZUSAGE' | 'VORMERKEN' | 'RESERVIEREN'; adrnr?: string | null; bezeichnung?: string | null; grund?: string | null; mail?: boolean;
  /** Abrechnung je Termin – nur in der Folgesaison */
  einzel?: boolean;
}
/**
 * Für ein Mitglied reservieren (Kassenwart/Hallenwart) – bleibt im Ablauf der Abo-Saison, damit Warteliste, Fristen und Rechnung stimmen:
 *  ANGEBOT    das Mitglied nimmt selbst an (Annahmefrist), danach Freigabe
 *  ZUSAGE     gilt als angenommen (z. B. Telefonzusage, Mitglied ohne Portal) – das Abo entsteht mit der Freigabe
 *  VORMERKEN  vereinsintern ohne Person und ohne Rechnung (z. B. Medenspiele) – sperrt die Stunde für Bewerbungen
 * Warten andere auf diese Zeit, überspringt der Verein die Warteliste – dann ist ein Grund Pflicht.
 */
export async function vereinReservieren(tx: Db, wer: string, e: Reservierung): Promise<string> {
  const s = await bewerbbar(tx, e.saison_id);
  const { p, f } = await hallenZeit(tx, e);
  await tx`select pg_advisory_xact_lock(hashtext('tco.abo_wunsch'))`;
  const alle = await wuensche(tx, s.id);
  await stundeFrei(tx, s, p, f, alle);
  const andere = alle.filter((w) => w.status === 'WARTET' && trifft(w, f) && (e.art === 'VORMERKEN' || w.adrnr !== e.adrnr));
  const grund = e.grund?.trim() || null;
  if (andere.length && !grund) throw new BusinessError(`Auf diese Zeit warten ${andere.length} Bewerber (${andere.map((w) => w.name).join(', ')}). Du überspringst die Warteliste – bitte einen Grund angeben.`);
  const heute = jetzt().datum;
  if (e.art === 'VORMERKEN') {
    const name = e.bezeichnung?.trim();
    if (!name) throw new BusinessError('Bitte eine Bezeichnung für die Vormerkung angeben (z. B. Medenspiele Herren 40).');
    await tx`insert into tco.abo_wunsch (saison_id, art, adrnr, name, mitglied, platz_id, wochentag, von, bis, status, verein_von, grund, entschieden)
             values (${s.id}, 'VEREIN', null, ${name}, false, ${p.id}, ${f.wochentag}, ${f.von}, ${f.bis}, 'VORGEMERKT', ${wer}, ${grund}, now())`;
    return `${zeitText(f)} für „${name}“ vorgemerkt (Saison ${s.name}) – vereinsintern, ohne Rechnung; Bewerbungen auf diese Zeit sind gesperrt.`;
  }
  if (!e.adrnr) throw new BusinessError('Bitte ein Mitglied wählen.');
  const [m] = await tx`select adrnr, trim(concat_ws(' ', vorname, nachname)) as name, (eintritt is not null and (austritt is null or austritt >= current_date)) as aktiv
                         from tco.mitglieder where adrnr = ${e.adrnr}`;
  if (!m) throw new BusinessError('Mitglied nicht gefunden.', 404);
  const status = e.art === 'ANGEBOT' ? 'ANGEBOTEN' : e.art === 'RESERVIEREN' ? 'RESERVIERT' : 'ANGENOMMEN';
  const einzel = !!e.einzel;
  if (einzel && s.von <= heute) throw new BusinessError('Abrechnung je Termin gibt es nur in der Folgesaison – in der laufenden Saison gilt der Festbetrag.');
  // eine eigene Bewerbung des Mitglieds auf diese Zeit wird übernommen statt doppelt geführt
  const eigen = alle.find((w) => w.adrnr === e.adrnr && w.status === 'WARTET' && trifft(w, f));
  let id: number;
  if (eigen) {
    await tx`update tco.abo_wunsch set von = ${f.von}, bis = ${f.bis}, status = ${status}, angeboten_am = ${heute}, verein_von = ${wer}, grund = ${grund}, einzel = ${einzel}, entschieden = now() where id = ${eigen.id}`;
    id = eigen.id;
  } else {
    const [n] = await tx`insert into tco.abo_wunsch (saison_id, art, adrnr, name, mitglied, platz_id, wochentag, von, bis, status, angeboten_am, verein_von, grund, einzel, entschieden)
                         values (${s.id}, 'BEWERBUNG', ${m.adrnr}, ${m.name}, ${!!m.aktiv}, ${p.id}, ${f.wochentag}, ${f.von}, ${f.bis}, ${status}, ${heute}, ${wer}, ${grund}, ${einzel}, now()) returning id`;
    id = n.id;
  }
  const w = (await wuensche(tx, s.id)).find((x) => x.id === id)!;
  if (e.art === 'ANGEBOT') {
    await angebotMelden(tx, s, w, heute, e.mail !== false, true);
    return `${m.name}: ${zeitText(f)} reserviert und angeboten (Saison ${s.name}) – annehmen bis ${dat(addTage(heute, s.annahme_tage))}${e.mail !== false ? ', per E-Mail informiert' : ' (ohne E-Mail)'}.`;
  }
  if (e.art === 'RESERVIEREN') {
    return `${m.name}: ${zeitText(f)} reserviert (Saison ${s.name}) – ohne Frist und ohne Nachricht. Bestätigen oder ablehnen im Saisonplan; dann geht eine E-Mail raus.`;
  }
  if (e.mail !== false) {
    await benachrichtigen(tx, w, `Hallenabo ${s.name}: ${zeitText(f)} ist für dich reserviert`,
      `der Verein hat dir die Stunde ${zeitText(f)} für die Saison ${s.name} fest zugesagt. Das Abo wird mit der Freigabe durch den Kassenwart angelegt – du musst nichts weiter tun.`, true);
  }
  return `${m.name}: ${zeitText(f)} fest zugesagt (Saison ${s.name}) – das Abo entsteht mit der Freigabe.`;
}

/** Freigabe durch den Kassenwart – die EINZIGE Stelle, an der aus einem Wunsch ein Abo (Buchungen) wird */
export async function freigeben(tx: Db, id: number): Promise<string> {
  const [w] = await tx`select id, saison_id, adrnr, name, platz_id, wochentag, von, bis, status, einzel from tco.abo_wunsch where id = ${id} for update`;
  const s = w ? await saisonLesen(tx, w.saison_id) : null;
  if (!s || !w) throw new BusinessError('Eintrag nicht gefunden.', 404);
  if (!['BESTAETIGT', 'ANGENOMMEN'].includes(w.status)) throw new BusinessError('Freigegeben wird nur, was der Abonnent bestätigt bzw. der Interessent angenommen hat.');
  if (!w.adrnr) throw new BusinessError(`${w.name} ist keinem Mitglied oder Portalnutzer zugeordnet – bitte das Abo in der Platzverwaltung anlegen.`);
  let ab = ersterTermin(s, w.wochentag);
  // Reservierung dieses Wunsches aufheben, bevor das Abo die Termine belegt
  await tx`update tco.abo_wunsch set status = 'FREIGEGEBEN', entschieden = now() where id = ${id}`;
  // Im Abozeitraum darf kein Termin durch eine Einzelbuchung blockiert sein: Das Abo beginnt in der Woche nach der letzten Einzelbuchung
  // auf dieser Zeit (neue kommen nicht hinzu – die Stunde war reserviert).
  const platz = (await plaetzeLesen(tx)).find((p) => p.id === w.platz_id);
  if (!platz) throw new BusinessError('Der Platz ist nicht mehr vorhanden.');
  const einzel = (await belegungLesen(tx, [platz], ab, s.bis))
    .filter((b) => b.status === '1' && !b.fest && !b.reserviert && isoWochentag(b.datum) === w.wochentag && b.von < w.bis && b.bis > w.von).map((b) => b.datum).sort();
  const erster = ab;
  if (einzel.length) ab = addTage(einzel[einzel.length - 1], 7);
  if (ab > s.bis) throw new BusinessError(einzel.length ? `Bis zum Saisonende ist die Zeit durch Einzelbuchungen belegt (zuletzt am ${dat(einzel[einzel.length - 1])}).` : 'Bis zum Saisonende gibt es keinen Termin mehr.');
  const spaeter = ab !== erster ? ` Beginn erst am ${dat(ab)}, weil bis ${dat(einzel[einzel.length - 1])} noch Einzelbuchungen bestehen.` : '';
  const r0 = await aboAnlegen(tx, { platz_id: w.platz_id, adrnr: w.adrnr, kunde: w.name, ab, bis_datum: s.bis, von: hhmm(w.von), bis: hhmm(w.bis), text: `Abo ${s.name}` }, true);
  const r = { ...r0, text: r0.text + spaeter };
  await tx`update tco.abo_wunsch set abo_bid = ${r.bid} where id = ${id}`;
  // unterjährig: Rest der Saison zum festen Betrag = Summe der Einzelpreise der Termine. Abgerechnet wird die Serie einmalig in
  // EINER Position (tco.bookings_ch.festpreis, halle/daten.ts) – keine Einzelabrechnung, kein Storno einzelner Termine durch das Mitglied.
  const k = unterjaehrig(s, w as unknown as Zeit, (await plaetzeLesen(tx)).find((p) => p.id === w.platz_id), await preiseLesen(tx));
  if (!k) {
    // Folgesaison: Abrechnung wie am Eintrag gewählt
    if (w.einzel) { await einzelSetzen(tx, r.bid); return `${r.text} Abrechnung je Termin (Einzelabrechnung).`; }
    return r.text;
  }
  let summe = 0, n = 0;
  for (const t of k.termine) {
    const u = await tx`update tco.bookings set preis = ${t.preis} where bid = ${r.bid} and datum = ${t.datum} returning bid`;
    if (u.length) { summe += t.preis; n++; }
  }
  summe = Math.round(summe * 100) / 100;
  await tx`insert into tco.bookings_ch (bid, status_abw, festpreis) values (${r.bid}, null, ${summe})
           on conflict (bid) do update set status_abw = null, festpreis = excluded.festpreis`;
  return `${r.text} Unterjährig: ${n} Einheit${n === 1 ? '' : 'en'} zum Einzelpreis = ${summe.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € – fester Betrag, einmalige Abrechnung.`;
}

/**
 * Freigabe zurücknehmen (Saisonplan): Das mit der Freigabe angelegte Abo wird storniert und der Eintrag
 *  RESERVIERT  wieder still reserviert (ohne Frist, ohne Nachricht) – bestätigen oder ablehnen später im Saisonplan
 *  LOESCHEN    gelöscht (Stand „abgelehnt“) – die Stunde ist wieder frei, die Warteliste rückt auf
 * Nur solange das Abo noch nicht begonnen hat und kein Termin abgerechnet ist – sonst Abo-Liste → „Beenden“.
 * Stornierte Termine lösen keine Absage-Nachricht aus; die E-Mail an das Mitglied ist nur beim Löschen wählbar.
 */
export async function freigabeZuruecknehmen(tx: Db, id: number, ziel: 'RESERVIERT' | 'LOESCHEN', mail: boolean, grund?: string | null): Promise<string> {
  const [w0] = await tx`select id, saison_id, status, abo_bid from tco.abo_wunsch where id = ${id} for update`;
  if (!w0 || w0.status !== 'FREIGEGEBEN') throw new BusinessError('Zurücknehmen lässt sich nur ein freigegebenes Abo.');
  const s = (await saisonLesen(tx, w0.saison_id))!;
  const w = (await wuensche(tx, s.id)).find((x) => x.id === id)!;
  const heute = jetzt().datum;
  let n = 0;
  if (w0.abo_bid) {
    const [z] = await tx`
      select count(*) filter (where b.status = '3')::int as aktiv,
             count(*) filter (where b.status = '3' and b.datum < ${heute})::int as vergangen,
             count(*) filter (where b.status = '3' and (b.assigned = 'Y' or exists (select 1 from tco.rgpos r where r.bid = b.bid and (r.datum = b.datum or r.datum is null))))::int as abgerechnet
        from tco.bookings b where b.bid = ${w0.abo_bid}`;
    if (z.abgerechnet) throw new BusinessError(`Abo ${w0.abo_bid}: ${z.abgerechnet} Termin(e) sind bereits abgerechnet – bitte in der Abo-Liste „Beenden“ und die Rechnung in der App „Rechnungen verwalten“ prüfen.`);
    if (z.vergangen) throw new BusinessError(`Abo ${w0.abo_bid} läuft bereits (${z.vergangen} Termin(e) liegen zurück) – bitte in der Abo-Liste „Beenden“.`);
    const kommentar = grund?.trim() || (ziel === 'RESERVIERT' ? 'Freigabe zurückgenommen – wieder reserviert' : 'Freigabe zurückgenommen – gelöscht');
    const r = await tx`update tco.bookings set status = '2', geaendert = ${heute}, storno_portal = now(), storno_grund = ${kommentar}
                        where bid = ${w0.abo_bid} and status = '3' returning datum`;
    n = r.length;
    // Festbetrag / Einzelabrechnung hängen am Abo – mit dem Storno entfällt beides
    await tx`delete from tco.bookings_ch where bid = ${w0.abo_bid}`;
  }
  const abo = w0.abo_bid ? ` Abo ${w0.abo_bid} storniert (${n} Termin${n === 1 ? '' : 'e'}).` : '';
  if (ziel === 'RESERVIERT') {
    await tx`update tco.abo_wunsch set status = 'RESERVIERT', abo_bid = null, entschieden = now() where id = ${id}`;
    return `${w.name}: ${zeitText(w)} wieder reserviert (ohne Frist, ohne Nachricht).${abo} Bestätigen oder ablehnen im Saisonplan.`;
  }
  await tx`update tco.abo_wunsch set status = 'ABGELEHNT', abo_bid = null, entschieden = now() where id = ${id}`;
  if (mail) {
    await benachrichtigen(tx, w, `Hallenabo ${s.name}: ${zeitText(w)} – leider nicht möglich`,
      `die Stunde ${zeitText(w)} können wir dir für die Saison ${s.name} leider doch nicht als Abo geben – die Termine sind ausgetragen. Bei Fragen melde dich gern beim Vorstand.`, true);
  }
  return `${w.name}: ${zeitText(w)} gelöscht – die Stunde ist wieder frei.${abo}${mail ? ' Per E-Mail informiert.' : ''}`;
}

/** Kassenwart lehnt ab (z. B. Bestätigung trotz offener Rechnung) – die Stunde wird wieder frei */
export async function abweisen(tx: Db, id: number): Promise<string> {
  const r = await tx`update tco.abo_wunsch set status = 'ABGELEHNT', entschieden = now() where id = ${id} and status in ('OFFEN', 'BESTAETIGT', 'ANGEBOTEN', 'ANGENOMMEN', 'WARTET', 'VORGEMERKT', 'RESERVIERT') returning name`;
  if (!r.length) throw new BusinessError('Das ist in diesem Stand nicht (mehr) möglich.');
  return `${r[0].name}: abgelehnt.`;
}

/**
 * Stille Reservierung (RESERVIERT, ohne Frist, das Mitglied weiß noch nichts) entscheiden: bestätigen legt das Abo an wie die Freigabe,
 * ablehnen gibt die Stunde frei – in beiden Fällen bekommt das Mitglied eine E-Mail (wahlweise ohne).
 */
export async function reservierungEntscheiden(tx: Db, id: number, ja: boolean, mail: boolean): Promise<string> {
  const [w0] = await tx`select id, saison_id, status from tco.abo_wunsch where id = ${id} for update`;
  if (!w0 || w0.status !== 'RESERVIERT') throw new BusinessError('Das ist keine offene Reservierung (mehr).');
  const s = (await saisonLesen(tx, w0.saison_id))!;
  const w = (await wuensche(tx, s.id)).find((x) => x.id === id)!;
  if (!ja) {
    await tx`update tco.abo_wunsch set status = 'ABGELEHNT', entschieden = now() where id = ${id}`;
    await benachrichtigen(tx, w, `Hallenabo ${s.name}: ${zeitText(w)} – leider nicht möglich`,
      `die Stunde ${zeitText(w)} können wir dir für die Saison ${s.name} leider nicht als Abo geben. Bei Fragen melde dich gern beim Vorstand. Freie Stunden findest du im Portal unter „Platz buchen → Abo-Bewerbung“.`, mail);
    return `${w.name}: Reservierung ${zeitText(w)} abgelehnt – die Stunde ist wieder frei${mail ? ', per E-Mail informiert' : ''}.`;
  }
  await tx`update tco.abo_wunsch set status = 'ANGENOMMEN' where id = ${id}`;
  const text = await freigeben(tx, id);
  await benachrichtigen(tx, w, `Hallenabo ${s.name}: ${zeitText(w)} ist bestätigt`,
    `dein Hallenabo ${zeitText(w)} für die Saison ${s.name} (${dat(s.von)} bis ${dat(s.bis)}) ist bestätigt und eingetragen. Die Termine findest du im Portal unter „Platz buchen → Meine Buchungen“.`, mail);
  return `${w.name}: Reservierung bestätigt. ${text}${mail ? ' Per E-Mail informiert.' : ''}`;
}

/** Feld „Abrechnung“ im Saisonplan: am Eintrag (Wunsch), am gebuchten Abo oder für die Verlängerung des laufenden Abos */
export async function abrechnungAendern(tx: Db, ziel: { art: 'wunsch'; id: number } | { art: 'abo' | 'folge'; bid: string }, einzel: boolean): Promise<string> {
  const { laufende } = await saisonenLesen(tx, jetzt().datum);
  if (ziel.art !== 'wunsch') return ziel.art === 'abo' ? aboAbrechnungSetzen(tx, ziel.bid, einzel, laufende?.bis ?? null) : folgeAbrechnungSetzen(tx, ziel.bid, einzel);
  const [w] = await tx`select id, saison_id, name, status, abo_bid, art from tco.abo_wunsch where id = ${ziel.id} for update`;
  if (!w || w.art === 'VEREIN') throw new BusinessError('Eintrag nicht gefunden.', 404);
  if (w.status === 'FREIGEGEBEN' && w.abo_bid) return aboAbrechnungSetzen(tx, w.abo_bid, einzel, laufende?.bis ?? null);
  if (!BELEGT.includes(w.status) && w.status !== 'WARTET') throw new BusinessError('In diesem Stand lässt sich die Abrechnung nicht mehr ändern.');
  const s = (await saisonLesen(tx, w.saison_id))!;
  if (s.von <= jetzt().datum) throw new BusinessError('In der laufenden Saison gilt der Festbetrag – die Abrechnung lässt sich nur für die Folgesaison wählen.');
  await tx`update tco.abo_wunsch set einzel = ${einzel} where id = ${w.id}`;
  return `${w.name}: Abrechnung ${einzel ? 'je Termin (Einzelabrechnung)' : 'als Serie (Abo-Preis)'}.`;
}

const STAND_TEXT: Record<string, string> = {
  OFFEN: 'Bestätigung offen', BESTAETIGT: 'bestätigt', ABGEGEBEN: 'abgegeben', VERFALLEN: 'verfallen', WARTET: 'Warteliste', ANGEBOTEN: 'angeboten',
  ANGENOMMEN: 'angenommen', ABGELEHNT: 'abgelehnt', ZURUECKGEZOGEN: 'zurückgezogen', FREIGEGEBEN: 'freigegeben (Abo angelegt)', UEBERNOMMEN: 'übernommen',
  VORGEMERKT: 'vom Verein vorgemerkt', RESERVIERT: 'reserviert (ohne Frist)',
};
/** Verlauf einer Stunde im Saisonplan: Änderungen der Einträge (Status, Abrechnung, Grund) und der Abrechnung des Abos, jüngste zuerst */
export async function verlaufLesen(db: Db, ids: number[], bids: string[]) {
  const namen = new Map((ids.length ? await db`select id::text as id, name from tco.abo_wunsch where id = any(${ids}::int[])` : []).map((x) => [x.id as string, x.name as string]));
  const k = await db`
    select h.id, h.object_type as typ, h.object_key as key, h.change_ind as art, h.username, h.changed_at
      from core.change_header h
     where (h.object_type = 'ABOWUNSCH' and h.object_key = any(${ids.map(String)}::text[]))
        or (h.object_type = 'BUCHUNG' and h.table_name = 'tco.bookings_ch' and h.object_key = any(${bids}::text[]))
     order by h.changed_at desc, h.id desc limit 60`;
  if (!k.length) return [];
  const items = await db`select header_id, field, old_value, new_value from core.change_item where header_id = any(${k.map((x) => x.id)}) order by id`;
  const wert = (f: string, v: string | null) => (f === 'status_abw' ? (v === '1' ? 'je Termin' : 'als Serie')
    : f === 'einzel' || f === 'folge_einzel' ? (v === 'true' ? 'je Termin' : v === 'false' ? 'als Serie' : 'wie bisher')
      : v == null || v === '' ? '–' : f === 'status' ? STAND_TEXT[v] ?? v : v);
  const FELD: Record<string, string> = { status: 'Stand', einzel: 'Abrechnung', status_abw: 'Abrechnung', folge_einzel: 'Abrechnung der Verlängerung', grund: 'Grund', von: 'von', bis: 'bis' };
  return k.map((h) => {
    const wer = h.typ === 'ABOWUNSCH' ? namen.get(h.key) ?? `Eintrag ${h.key}` : `Abo ${h.key}`;
    const teile = items.filter((i) => i.header_id === h.id && FELD[i.field]).map((i) => `${FELD[i.field]}: ${wert(i.field, i.old_value)} → ${wert(i.field, i.new_value)}`);
    const was = h.art === 'I' && h.typ === 'ABOWUNSCH' ? 'Eintrag angelegt' : h.art === 'D' ? 'gelöscht' : teile.join(', ');
    return { wann: new Date(h.changed_at).toISOString(), wer: h.username as string, was: `${wer}: ${was || 'geändert'}` };
  }).filter((x) => !x.was.endsWith(': geändert'));
}

/** Ausnahme „nicht per E-Mail erreichbar“ erledigen: Fehler löschen und für diese Einträge künftig nicht mehr anzeigen (id leer = alle) */
export async function mailFehlerErledigen(tx: Db, id: number | null): Promise<string> {
  const r = await tx`update tco.abo_wunsch set mail_fehler = null, mail_ignorieren = true
                      where mail_fehler is not null and (${id}::int is null or id = ${id}::int) returning id`;
  return r.length === 1 ? 'Hinweis erledigt – wird nicht mehr angezeigt.' : `${r.length} Hinweise erledigt – sie werden nicht mehr angezeigt.`;
}
