import { randomInt } from 'node:crypto';
import { sql, type Tx } from '../../../../server/src/db.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { MOTOR_VERSION, ausspielen, type DuellErgebnis, type DuellOpt } from '../../web/tennis/tour/duell.js';
import {
  FORM_MAX, LIVE_TEMPO, PLAENE, cpuSpieler, feldGroesse, forderungForm, forderungKraft, formNach, kraftKosten, kraftProTag, profil, punkteFuer, rundenTage, setzOrdnung,
  turnierDerWoche, wechselMax, zufall, type CoachId, type Kategorie, type TourSpieler,
} from '../../web/tennis/tour/regeln.js';
import type { PlanId, Profil } from '../../web/tennis/logik/spieler.js';
import type { FormatId } from '../../web/tennis/logik/zaehlen.js';
import { DB, type Db } from '../verein.js';
import { echtesTennis } from './echt.js';
import { forderungenWerten } from './forderung.js';
import { gegnerMelden } from './melden.js';
import { punkteStand } from './rangliste.js';
import { CPU_NAMEN, berlinTag, berlinZeit, meldeschluss, nachSpiel, plusTage, tageZwischen, wocheVon } from './regeln.js';

/**
 * Club-Tour – Ablauf mit Datenbank. Jeder Schritt bekommt „jetzt“ als Parameter und darf beliebig oft laufen:
 *  1. Turnier der nächsten Woche anlegen (Anmeldung offen), das der laufenden Woche nur vor dem Meldeschluss.
 *  2. Kraft erholen (je Tag nach Berliner Kalender).
 *  3. Meldeschluss (Montag 20:00): auslosen – Setzung nach Rangliste, freie Plätze füllen Computergegner.
 *  4. Fällige Spiele: Eingaben einfrieren (Profile aus Spieler, Kraft, Form und Matchplan; Saat, Belag, Format),
 *     rechnen (`ausspielen`, nach jedem Punkt eine Pause für andere Anfragen), Sieger weitertragen, Punkte vergeben,
 *     Kraft und Form fortschreiben. Mit dem Finale ist das Turnier fertig. Auch das Spiel einer angenommenen Forderung
 *     (forderung.ts) ist ein solches Spiel – ohne Turnier: halbe Kraft, Form als Fleißpunkte, keine Ranglistenpunkte.
 *  4a. Forderungen: unbeantwortete verfallen lassen, Trainingspunkte gutschreiben, sobald das Ergebnis sichtbar ist.
 *  4b. Feststehende Paarungen per Push melden (melden.ts) – je Spiel genau einmal, nie vor dem sichtbaren Ergebnis.
 *  5. Echtes Tennis gutschreiben (echt.ts) – je Spieler höchstens einmal am Tag.
 * Dazu der Taktikwechsel im laufenden Spiel (`planWechseln`): hängt den Wechsel an die eingefrorenen Eingaben, rechnet das
 * Spiel neu und ersetzt alles, was das erste Rechnen bewirkt hat. Er reiht sich in dieselbe Kette ein wie die Läufe.
 * Aufrufer: Job `tco.tour.lauf` und – ohne die Anfrage aufzuhalten – GET /tour und GET /tour/turnier/:id (`anstossen`).
 */
export interface LaufOpt {
  /** Zählweise der Spiele; Tests verkürzen auf 'tiebreak' */
  format?: FormatId;
  signal?: AbortSignal;
  log?: (text: string) => void;
}
export interface LaufErgebnis { angelegt: number; ausgelost: number; gerechnet: number; fertig: number; echt: number }

const trans = <T>(fn: (tx: Tx) => Promise<T>): Promise<T> => sql.begin((tx) => fn(tx as unknown as Tx)) as Promise<T>;
const pause = () => new Promise<void>((r) => { setImmediate(r); });
export const BELAG = 'hart' as const;

// ---------- Uhr und Einstellungen ----------
const einst = { uhr: () => new Date(), format: 'match' as FormatId, faul: true, abstandMs: 15_000 };
/** die Uhr der Club-Tour (in Tests verstellbar) */
export const uhr = (): Date => einst.uhr();
/** Für Tests: Uhr vorstellen, Spiele verkürzen, den Anstoß aus der Oberfläche abschalten */
export function tourStellen(o: Partial<typeof einst>): void { Object.assign(einst, o); }


/** Kraft mit der täglichen Erholung bis `heute` (Berliner Kalendertag) */
export function kraftAm(s: { daten: TourSpieler; kraft: number; kraft_stand: string; trainer?: CoachId | null }, heute: string): number {
  const tage = Math.max(0, tageZwischen(s.kraft_stand, heute));
  return Math.min(100, s.kraft + tage * kraftProTag(s.daten, s.trainer));
}

// ---------- 1. Turniere anlegen ----------
export async function turniereAnlegen(jetzt: Date, db: Db = DB): Promise<number> {
  const woche = wocheVon(jetzt);
  // die laufende Woche nur, solange die Anmeldung noch möglich ist – sonst begänne die Tour mit einem Turnier ohne Meldungen
  const wochen = [...(jetzt < meldeschluss(woche) ? [woche] : []), plusTage(woche, 7)];
  let n = 0;
  for (const w of wochen) {
    const t = turnierDerWoche(w);
    n += (await db`insert into tco.tour_turniere (woche, kategorie, name) values (${w}::date, ${t.kategorie}, ${t.name}) on conflict (woche) do nothing returning id`).length;
  }
  return n;
}

// ---------- 2. Kraft ----------
export async function erholen(jetzt: Date, db: Db = DB): Promise<void> {
  const heute = berlinTag(jetzt);
  await db`update tco.tour_spieler set kraft_stand = ${heute}::date where kraft_stand < ${heute}::date and kraft >= 100`;
  const l = await db`select id::text as id, daten, kraft, kraft_stand::text as kraft_stand, trainer from tco.tour_spieler where kraft_stand < ${heute}::date`;
  for (const s of l) {
    await db`update tco.tour_spieler set kraft = ${kraftAm(s as never, heute)}, kraft_stand = ${heute}::date where id = ${s.id} and kraft_stand < ${heute}::date`;
  }
}

// ---------- 3. Auslosung ----------
interface Teilnehmer { spieler: string | null; cpu: Profil | null; name: string; punkte: number; gesetzt: number | null }
/** mischen mit dem gegebenen Zufall (Fisher-Yates) */
function mischen<T>(l: T[], r: () => number): T[] {
  const a = [...l];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/**
 * Tableau der ersten Runde: die besten der Rangliste (ein Viertel des Feldes, nur wer Punkte hat) werden gesetzt und
 * nach `setzOrdnung` verteilt, alle anderen zugelost. Rückgabe: Teilnehmer je Platz 0..feld−1.
 */
export function tableau(teilnehmer: Teilnehmer[], feld: number, r: () => number): Teilnehmer[] {
  const nachRang = [...teilnehmer].sort((a, b) => b.punkte - a.punkte);
  const gesetzt = nachRang.filter((t) => t.punkte > 0).slice(0, feld / 4).map((t, i) => ({ ...t, gesetzt: i + 1 }));
  const rest = mischen(nachRang.slice(gesetzt.length), r);
  const reihe = [...gesetzt, ...rest];
  return setzOrdnung(feld).map((i) => reihe[i]);
}

/** Lost ein Turnier aus, dessen Meldeschluss vorbei ist. false: nicht (mehr) in der Anmeldung. */
export async function turnierAuslosen(id: string, jetzt: Date): Promise<boolean> {
  return trans(async (tx) => {
    const [t] = await tx`select id::text as id, woche::text as woche, kategorie, status from tco.tour_turniere where id = ${id} for update`;
    if (!t || t.status !== 'anmeldung' || jetzt < meldeschluss(t.woche as string)) return false;
    const woche = t.woche as string, kat = t.kategorie as Kategorie;
    const gemeldet = await tx`select s.id::text as id, s.name from tco.tour_meldungen m join tco.tour_spieler s on s.id = m.spieler_id
                               where m.turnier_id = ${id} order by m.gemeldet_am, s.id`;
    const feld = feldGroesse(gemeldet.length), runden = Math.log2(feld), r = zufall(randomInt(1, 2 ** 31 - 1));
    const punkte = await punkteStand(jetzt, tx);
    const teilnehmer: Teilnehmer[] = gemeldet.slice(0, feld).map((s) => ({ spieler: s.id as string, cpu: null, name: s.name as string, punkte: punkte.get(`s${s.id}`) ?? 0, gesetzt: null }));
    // Computergegner: jede Woche andere, damit die Rangliste lebt
    const nummern = mischen(CPU_NAMEN.map((_, i) => i), r);
    for (let i = 0; teilnehmer.length < feld; i++) {
      const cpu = cpuSpieler(nummern[i % nummern.length], kat, r);
      teilnehmer.push({ spieler: null, cpu, name: cpu.name, punkte: punkte.get(`c${cpu.name}`) ?? 0, gesetzt: null });
    }
    const plaetze = tableau(teilnehmer, feld, r), tage = rundenTage(runden);
    for (let runde = 0; runde < runden; runde++) {
      const termin = berlinZeit(plusTage(woche, tage[runde]));
      for (let pos = 0; pos < feld / 2 ** (runde + 1); pos++) {
        const a = runde === 0 ? plaetze[pos * 2] : null, b = runde === 0 ? plaetze[pos * 2 + 1] : null;
        await tx`insert into tco.tour_spiele (turnier_id, runde, pos, a_spieler, a_cpu, a_name, a_gesetzt, b_spieler, b_cpu, b_name, b_gesetzt, termin, saat)
                 values (${id}, ${runde}, ${pos}, ${a?.spieler ?? null}, ${a?.cpu ? tx.json(a.cpu as never) : null}, ${a?.name ?? null}, ${a?.gesetzt ?? null},
                         ${b?.spieler ?? null}, ${b?.cpu ? tx.json(b.cpu as never) : null}, ${b?.name ?? null}, ${b?.gesetzt ?? null}, ${termin}, ${randomInt(1, 2 ** 31 - 1)})`;
      }
    }
    await tx`update tco.tour_turniere set status = 'laeuft', feld = ${feld}, runden = ${runden} where id = ${id}`;
    return true;
  });
}
export async function auslosen(jetzt: Date): Promise<number> {
  const offen = await sql`select id::text as id, woche::text as woche from tco.tour_turniere where status = 'anmeldung' order by woche`;
  let n = 0;
  for (const t of offen) if (jetzt >= meldeschluss(t.woche as string) && await turnierAuslosen(t.id as string, jetzt)) n++;
  return n;
}

// ---------- 4. Spiele ----------
interface SeiteDb { spieler: string | null; cpu: Profil | null; name: string | null; gesetzt: number | null }
const seiten = (g: Record<string, unknown>): [SeiteDb, SeiteDb] => [
  { spieler: g.a_spieler as string | null, cpu: g.a_cpu as Profil | null, name: g.a_name as string | null, gesetzt: g.a_gesetzt as number | null },
  { spieler: g.b_spieler as string | null, cpu: g.b_cpu as Profil | null, name: g.b_name as string | null, gesetzt: g.b_gesetzt as number | null },
];
const SPIEL = sql`id::text as id, turnier_id::text as turnier_id, forderung_id::text as forderung_id, runde, pos, a_spieler::text as a_spieler, a_cpu, a_name, a_gesetzt,
  b_spieler::text as b_spieler, b_cpu, b_name, b_gesetzt, termin, saat, duell, ergebnis, sieger, status, stand, gebucht`;
/** was das Rechnen bei einem Tour-Spieler gebucht hat: abgezogene Kraft und Änderung der Form */
interface Gebucht { kraft: number; form: number }
const zehntel = (x: number) => Math.round(x * 10) / 10;

/**
 * Spielbeginn: Eingaben des Duells einfrieren und speichern – daraus rechnet der Server, und der Browser spielt genau
 * dieses Spiel nach. Fehlt eine Seite (Spieler gelöscht), bleibt `duell` leer und das Spiel wird kampflos gewertet.
 * false: Spiel noch nicht fällig oder schon begonnen.
 */
export async function einfrieren(id: string, jetzt: Date, format: FormatId = einst.format): Promise<boolean> {
  return trans(async (tx) => {
    const [g] = await tx`select ${SPIEL} from tco.tour_spiele where id = ${id} for update`;
    if (!g || g.status !== 'offen' || (g.termin as Date) > jetzt) return false;
    // erst wenn beide Spiele der Vorrunde entschieden sind (beim Nachholen können mehrere Runden zugleich fällig sein)
    const pos = g.pos as number;
    const [vor] = await tx`select count(*)::int as n from tco.tour_spiele where turnier_id = ${g.turnier_id} and runde = ${(g.runde as number) - 1}
                            and pos in (${pos * 2}, ${pos * 2 + 1}) and status <> 'fertig'`;
    if (vor.n) return false;
    const heute = berlinTag(jetzt), profile: (Profil | null)[] = [], namen: (string | null)[] = [];
    // Forderungsspiel: Der Matchplan je Seite steht an der Forderung, nicht an einer Turniermeldung
    const [fo] = g.forderung_id ? await tx`select plan_von, plan_an from tco.tour_forderungen where id = ${g.forderung_id}` : [];
    for (const [i, s] of seiten(g).entries()) {
      if (s.spieler) {
        const [p] = await tx`select s.name, s.daten, s.kraft, s.form, s.kraft_stand::text as kraft_stand, s.trainer,
                                    (select m.plan from tco.tour_meldungen m where m.turnier_id = ${g.turnier_id} and m.spieler_id = s.id) as plan
                               from tco.tour_spieler s where s.id = ${s.spieler} for update`;
        const kraft = kraftAm(p as never, heute);
        await tx`update tco.tour_spieler set kraft = ${kraft}, kraft_stand = greatest(kraft_stand, ${heute}::date) where id = ${s.spieler}`;
        const plan = ((fo ? (i === 0 ? fo.plan_von : fo.plan_an) : p.plan) as PlanId | null) ?? 'sicher';
        profile.push(profil({ ...(p.daten as TourSpieler), name: p.name as string }, kraft, p.form as number, plan, p.trainer as CoachId | null));
        namen.push(p.name as string);
      } else {
        profile.push(s.cpu);
        namen.push(s.cpu?.name ?? s.name);
      }
    }
    const duell: DuellOpt | null = profile[0] && profile[1] ? { saat: g.saat as number, profile: [profile[0], profile[1]], belag: BELAG, format, version: MOTOR_VERSION } : null;
    await tx`update tco.tour_spiele set status = 'laeuft', duell = ${duell ? tx.json(duell as never) : null}, a_name = ${namen[0]}, b_name = ${namen[1]} where id = ${id}`;
    return true;
  });
}

/**
 * Ergebnis eintragen und alles Folgende in einer Transaktion: Kraft, Form, Punkte, nächste Runde bzw. Turnierende.
 * Mit `ersatz` (Taktikwechsel) wird ein schon gerechnetes Spiel ersetzt: Die gebuchte Kraft und Form des ersten Rechnens
 * werden zurückgenommen, die Punkte der beiden Seiten gelöscht und der Platz in der nächsten Runde neu besetzt. Das geht
 * nur, solange der Stand noch der gelesene ist und das Folgespiel nicht begonnen hat. null: nichts getan.
 */
async function abschliessen(id: string, ergebnis: DuellErgebnis | null, sieger: 0 | 1, ersatz?: { duell: DuellOpt; stand: number }): Promise<{ fertig: boolean } | null> {
  return trans(async (tx) => {
    const [g] = await tx`select ${SPIEL} from tco.tour_spiele where id = ${id} for update`;
    if (!g || (ersatz ? g.status !== 'fertig' || g.stand !== ersatz.stand : g.status === 'fertig')) return null;
    // Forderungsspiel: kein Turnier – halbe Kraft, Form als Fleißpunkte, keine Punkte und keine nächste Runde
    const fo = g.forderung_id !== null;
    const [t] = fo ? [{ id: null, woche: null, kategorie: 250, runden: 1 }] : await tx`select id::text as id, woche::text as woche, kategorie, runden from tco.tour_turniere where id = ${g.turnier_id}`;
    const runde = g.runde as number, runden = t.runden as number, kat = t.kategorie as Kategorie, sichtbar = nachSpiel(g.termin as Date), paar = seiten(g);
    const ziel = Math.floor((g.pos as number) / 2);
    if (ersatz && fo) {
      // sind die Trainingspunkte schon gutgeschrieben (Ergebnis sichtbar), bleibt das Ergebnis, wie es ist
      const [f] = await tx`select status from tco.tour_forderungen where id = ${g.forderung_id} for update`;
      if (f?.status !== 'angenommen') throw new BusinessError('Das Spiel ist schon gewertet – der Matchplan lässt sich nicht mehr wechseln.');
    }
    if (ersatz && !fo) {
      const [folge] = await tx`select status from tco.tour_spiele where turnier_id = ${t.id} and runde = ${runde + 1} and pos = ${ziel} for update`;
      if (folge && folge.status !== 'offen') throw new BusinessError('Die nächste Runde hat schon begonnen – der Matchplan lässt sich nicht mehr wechseln.');
      // Punkte aus dem ersten Rechnen: die des Verlierers, im Finale auch die des Siegers
      for (const s of paar) {
        if (s.spieler) await tx`delete from tco.tour_punkte where turnier_id = ${t.id} and spieler_id = ${s.spieler}`;
        else if (s.cpu) await tx`delete from tco.tour_punkte where turnier_id = ${t.id} and cpu_name = ${s.cpu.name}`;
      }
    }
    const alt = (g.gebucht as (Gebucht | null)[] | null) ?? [null, null], gebucht: (Gebucht | null)[] = [null, null];
    if (ergebnis) {
      for (const [i, s] of paar.entries()) {
        if (!s.spieler) continue;
        const [p] = await tx`select daten, kraft, form, trainer from tco.tour_spieler where id = ${s.spieler} for update`;
        const d = p.daten as TourSpieler, c = p.trainer as CoachId | null;
        // Stand ohne dieses Spiel (beim ersten Rechnen ist nichts zurückzunehmen)
        const kraft0 = Math.min(100, (p.kraft as number) + (alt[i]?.kraft ?? 0));
        const form0 = Math.max(-FORM_MAX, Math.min(FORM_MAX, zehntel((p.form as number) - (alt[i]?.form ?? 0))));
        const kosten = (fo ? forderungKraft : kraftKosten)(ergebnis.saetze.length, ergebnis.spiele, d, c);
        const kraft = Math.max(0, kraft0 - kosten), form = (fo ? forderungForm : formNach)(form0, i === sieger, d, c);
        await tx`update tco.tour_spieler set kraft = ${kraft}, form = ${form} where id = ${s.spieler}`;
        gebucht[i] = { kraft: kraft0 - kraft, form: zehntel(form - form0) };
      }
    }
    await tx`update tco.tour_spiele set status = 'fertig', sieger = ${sieger}, ergebnis = ${ergebnis ? tx.json(ergebnis as never) : null},
                                        gebucht = ${tx.json(gebucht as never)} where id = ${id}`;
    if (ersatz) await tx`update tco.tour_spiele set duell = ${tx.json(ersatz.duell as never)}, stand = stand + 1 where id = ${id}`;
    if (fo) return { fertig: false };
    const werten = async (s: SeiteDb, gewonnen: number) => {
      if (!s.spieler && !s.cpu) return;
      await tx`insert into tco.tour_punkte (turnier_id, woche, spieler_id, cpu_name, punkte, runden_gewonnen, sieg, sichtbar_ab)
               values (${t.id}, ${t.woche}::date, ${s.spieler}, ${s.spieler ? null : s.cpu!.name}, ${punkteFuer(kat, runden, gewonnen)}, ${gewonnen}, ${gewonnen === runden}, ${sichtbar})
               on conflict do nothing`;
    };
    const gewinner = paar[sieger];
    await werten(paar[sieger === 0 ? 1 : 0], runde);
    if (runde < runden - 1) {
      const oben = (g.pos as number) % 2 === 0, cpu = gewinner.cpu ? tx.json(gewinner.cpu as never) : null;
      if (oben) await tx`update tco.tour_spiele set a_spieler = ${gewinner.spieler}, a_cpu = ${cpu}, a_name = ${gewinner.name}, a_gesetzt = ${gewinner.gesetzt} where turnier_id = ${t.id} and runde = ${runde + 1} and pos = ${ziel}`;
      else await tx`update tco.tour_spiele set b_spieler = ${gewinner.spieler}, b_cpu = ${cpu}, b_name = ${gewinner.name}, b_gesetzt = ${gewinner.gesetzt} where turnier_id = ${t.id} and runde = ${runde + 1} and pos = ${ziel}`;
      return { fertig: false };
    }
    await werten(gewinner, runden);
    await tx`update tco.tour_turniere set status = 'fertig', ende = ${sichtbar} where id = ${t.id}`;
    return { fertig: true };
  });
}

/** Ein fälliges Spiel rechnen. null: nichts getan (nicht fällig oder schon fertig). */
export async function spielRechnen(id: string, jetzt: Date, format: FormatId = einst.format): Promise<{ fertig: boolean } | null> {
  await einfrieren(id, jetzt, format);
  const [g] = await sql`select status, duell, a_spieler, a_cpu, b_spieler, b_cpu from tco.tour_spiele where id = ${id}`;
  if (!g || g.status !== 'laeuft') return null;
  const duell = g.duell as DuellOpt | null;
  if (duell) {
    const e = await ausspielen(duell, pause);
    return abschliessen(id, e, e.sieger);
  }
  // kampflos: weiter kommt, wer da ist
  return abschliessen(id, null, g.a_spieler || g.a_cpu || !(g.b_spieler || g.b_cpu) ? 0 : 1);
}

/** Alle fälligen Spiele: erst einfrieren (damit das Nachspielen sofort beginnen kann), dann der Reihe nach rechnen */
export async function spieleRechnen(jetzt: Date, opt: LaufOpt = {}): Promise<{ gerechnet: number; fertig: number }> {
  const format = opt.format ?? einst.format;
  const faellig = () => sql`select id::text as id from tco.tour_spiele where status <> 'fertig' and termin <= ${jetzt} order by termin, turnier_id, runde, pos`;
  for (const g of await sql`select id::text as id from tco.tour_spiele where status = 'offen' and termin <= ${jetzt}
                              and (a_spieler is not null or a_cpu is not null) and (b_spieler is not null or b_cpu is not null) order by termin, turnier_id, runde, pos`) {
    await einfrieren(g.id as string, jetzt, format);
  }
  let gerechnet = 0, fertig = 0;
  // nach jedem Spiel neu lesen: Sieger rücken in die nächste Runde, die beim Nachholen ebenfalls schon fällig sein kann
  for (let sicher = 0; sicher < 500 && !opt.signal?.aborted; sicher++) {
    const [g] = await faellig();
    if (!g) break;
    const r = await spielRechnen(g.id as string, jetzt, format);
    if (!r) break;
    gerechnet++;
    if (r.fertig) fertig++;
  }
  return { gerechnet, fertig };
}

/** Läufe und Taktikwechsel in diesem Prozess nacheinander */
let kette: Promise<unknown> = Promise.resolve();

// ---------- Matchplan vor dem Spiel ----------
/**
 * Matchplan für das eigene Spiel vor dem Beginn ändern. Im Turnier bleibt er auch für die nächsten Runden (bis zur nächsten
 * Änderung), beim Forderungsspiel gilt er nur dort. Die Sperre auf dem Spiel hält `einfrieren` auf: Entweder zählt der
 * neue Plan, oder das Spiel hat schon begonnen. Ob das Spiel dem Spieler schon gezeigt wird, prüft der Aufrufer.
 */
export async function planVorSpiel(tx: Tx, id: string, spielerId: string, plan: PlanId, jetzt: Date): Promise<void> {
  const [g] = await tx`select turnier_id, forderung_id, a_spieler::text as a, b_spieler::text as b, termin, status from tco.tour_spiele where id = ${id} for update`;
  if (!g || (g.a !== spielerId && g.b !== spielerId)) throw new BusinessError('Den Matchplan änderst du nur für dein eigenes Spiel.');
  if (g.status !== 'offen' || (g.termin as Date) <= jetzt) throw new BusinessError('Dein Spiel hat schon begonnen. Solange es läuft, wechselst du den Matchplan beim Zuschauen.');
  if (g.turnier_id) await tx`update tco.tour_meldungen set plan = ${plan} where turnier_id = ${g.turnier_id} and spieler_id = ${spielerId}`;
  else await tx`update tco.tour_forderungen set plan_von = case when von_spieler = ${spielerId} then ${plan} else plan_von end,
                                               plan_an = case when an_spieler = ${spielerId} then ${plan} else plan_an end where id = ${g.forderung_id}`;
}

// ---------- Taktikwechsel im laufenden Spiel ----------
/** Stelle der Live-Übertragung in Sekunden Spielzeit: seit dem Termin vergangene Zeit mal Tempo des Nachspielens */
export const liveStelle = (termin: Date, jetzt: Date): number => Math.max(0, (jetzt.getTime() - termin.getTime()) / 1000) * LIVE_TEMPO;
/**
 * Nummer des Spiels (Game), ab dem ein Wechsel an dieser Stelle gilt: das nächste nach dem gerade laufenden.
 * null: Dann ist das Match zu Ende oder im letzten Spiel – ein Wechsel hätte keine Wirkung mehr.
 */
export function naechstesSpiel(e: Pick<DuellErgebnis, 'spielEnde'>, stelle: number): number | null {
  const vorbei = e.spielEnde.filter((ende) => ende <= stelle).length;
  return vorbei + 1 < e.spielEnde.length ? vorbei + 1 : null;
}
/** Matchplan, den eine Seite zuletzt spielt (nach allen Wechseln) */
export const planVon = (d: DuellOpt, seite: 0 | 1): PlanId => (d.wechsel ?? []).filter((w) => w.seite === seite).at(-1)?.plan ?? d.profile[seite].plan ?? 'sicher';
/** Wechsel, die eine Seite noch hat: drei, mit dem Taktik-Coach vier (im Profil eingefroren) */
export const wechselUebrig = (d: DuellOpt, seite: 0 | 1): number => Math.max(0, wechselMax(d.profile[seite]) - (d.wechsel ?? []).filter((w) => w.seite === seite).length);

async function wechselSchritt(id: string, spielerId: string, plan: PlanId, jetzt: Date): Promise<void> {
  // noch nicht gerechnet (Spielbeginn gerade eben): erst das Spiel rechnen – der Wechsel braucht den Verlauf
  await spielRechnen(id, jetzt);
  const [g] = await sql`select ${SPIEL} from tco.tour_spiele where id = ${id}`;
  if (!g) throw new BusinessError('Dieses Spiel gibt es nicht.', 404);
  const seite = g.a_spieler === spielerId ? 0 : g.b_spieler === spielerId ? 1 : null, termin = g.termin as Date;
  if (seite === null) throw new BusinessError('Den Matchplan wechselst du nur in deinem eigenen Spiel.');
  if (g.status !== 'fertig' || termin > jetzt || nachSpiel(termin) <= jetzt) throw new BusinessError('Dein Spiel läuft gerade nicht – den Matchplan wechselst du nur, solange es übertragen wird.');
  const duell = g.duell as DuellOpt | null, ergebnis = g.ergebnis as DuellErgebnis | null;
  if (!duell || !ergebnis) throw new BusinessError('Dieses Spiel wurde kampflos gewertet.');
  if (duell.version !== MOTOR_VERSION || !Array.isArray(ergebnis.spielEnde)) throw new BusinessError('Dieses Spiel wurde mit einer älteren Version gerechnet – ein Wechsel ist hier nicht möglich.');
  if (!wechselUebrig(duell, seite)) throw new BusinessError(`Du hast den Matchplan in diesem Spiel schon ${wechselMax(duell.profile[seite])}-mal gewechselt.`);
  if (planVon(duell, seite) === plan) throw new BusinessError(`„${PLAENE[plan].name}“ spielst du schon.`);
  const abSpiel = naechstesSpiel(ergebnis, liveStelle(termin, jetzt));
  if (abSpiel === null) throw new BusinessError('Das Spiel ist an dieser Stelle schon entschieden – ein Wechsel wirkt nicht mehr.');
  const neu: DuellOpt = { ...duell, wechsel: [...(duell.wechsel ?? []), { seite, abSpiel, plan }] };
  // gleiche Saat: bis zur Wechselstelle verläuft das Spiel wie zuvor
  const e = await ausspielen(neu, pause);
  if (!await abschliessen(id, e, e.sieger, { duell: neu, stand: g.stand as number })) throw new BusinessError('Das Spiel wurde gerade neu gerechnet – bitte versuche es noch einmal.');
}
/**
 * Matchplan im eigenen laufenden Spiel wechseln – gilt ab dem nächsten Spiel (Game) nach der Stelle, an der die
 * Live-Übertragung zum Zeitpunkt `jetzt` ist. Wartet auf laufende Läufe und andere Wechsel (dieselbe Kette).
 */
export function planWechseln(id: string, spielerId: string, plan: PlanId, jetzt: Date = uhr()): Promise<void> {
  const p = kette.then(() => wechselSchritt(id, spielerId, plan, jetzt));
  kette = p.then(() => undefined, () => undefined);
  return p;
}

// ---------- Lauf ----------
async function schritte(jetzt: Date, opt: LaufOpt): Promise<LaufErgebnis> {
  const angelegt = await turniereAnlegen(jetzt);
  await erholen(jetzt);
  const ausgelost = await auslosen(jetzt);
  const { gerechnet, fertig } = await spieleRechnen(jetzt, opt);
  await forderungenWerten(jetzt);
  // Push ist Beigabe: Ein Fehler dabei hält den Lauf nicht auf (gemeldet wird dann beim nächsten Mal)
  await gegnerMelden(jetzt).catch((e: unknown) => opt.log?.(`Push zum nächsten Gegner nicht möglich: ${e instanceof Error ? e.message : String(e)}`));
  // zuletzt: Ein Fehler in einer fremden Quelle (Buchungen, Spielberichte) hält die Turniere nicht auf
  const echt = (await echtesTennis(jetzt)).gutschriften;
  if (opt.log && (angelegt || ausgelost || gerechnet || echt)) opt.log(`${angelegt} Turnier(e) angelegt, ${ausgelost} ausgelost, ${gerechnet} Spiel(e) gerechnet, ${fertig} Turnier(e) beendet, ${echt} Gutschrift(en) aus echtem Tennis.`);
  return { angelegt, ausgelost, gerechnet, fertig, echt };
}

/** Alle fälligen Schritte – idempotent; Läufe in diesem Prozess warten aufeinander (Job und Anstoß aus der Oberfläche) */
export function lauf(jetzt: Date = uhr(), opt: LaufOpt = {}): Promise<LaufErgebnis> {
  const p = kette.then(() => schritte(jetzt, { format: einst.format, ...opt }));
  kette = p.then(() => undefined, () => undefined);
  return p;
}
/** wartet, bis kein Lauf mehr unterwegs ist (Tests, Herunterfahren) */
export const tourRuhe = (): Promise<unknown> => kette;

// ---------- Anstoß aus der Oberfläche ----------
let beschaeftigt = false, zuletzt = 0;
/**
 * Fällige Schritte anstoßen, ohne die Anfrage aufzuhalten – damit die Tour auch ohne eingeplanten Job weiterläuft.
 * Höchstens ein Lauf zugleich und nicht öfter als alle paar Sekunden. Rückgabe (für Tests): der gestartete Lauf.
 */
export function anstossen(warnen: (text: string) => void = (t) => console.warn(t)): Promise<void> | null {
  if (!einst.faul || beschaeftigt || Date.now() - zuletzt < einst.abstandMs) return null;
  beschaeftigt = true;
  zuletzt = Date.now();
  return lauf().then(() => undefined, (e: unknown) => warnen(`Club-Tour: Lauf fehlgeschlagen – ${e instanceof Error ? e.message : String(e)}`)).finally(() => { beschaeftigt = false; });
}
