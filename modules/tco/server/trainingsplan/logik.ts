import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';

/**
 * Trainingsplan (Menü Jugend): Jahreskalender des Jugendtrainings – zwölf Monatsspalten, je Tag Wochentag und Datum, farbig,
 * wann kein Training ist. Regeln:
 *  - Schulferien des Saarlands: nie Training
 *  - gesetzliche Feiertage des Saarlands: nie Training
 *  - wählbar: Samstag bzw. Sonntag vor Ferienbeginn und nach Ferienende ohne Training
 *  - Sondertermine (z. B. Weihnachtsfeier) mit Datum, wahlweise „an diesem Tag kein Training“; ein Sondertermin mit
 *    Training hebt das freie Wochenende vor/nach den Ferien auf (nicht aber Ferien und Feiertage)
 * Ferien und Feiertage kommen aus tco.ferien (n8n-Webhook „Schulferien“, wie in der Abrechnung Jugendtraining).
 * Hier die reine Rechnung (ohne Datenbank testbar) und das Lesen/Sichern; Druck in pdf.ts, Endpunkte in routes.ts.
 */

export interface Optionen { sa_vor: boolean; so_vor: boolean; sa_nach: boolean; so_nach: boolean }
export const OPTIONEN_STANDARD: Optionen = { sa_vor: false, so_vor: false, sa_nach: false, so_nach: false };
export interface Ferientag { datum: string; ferien: string | null; feiertag: string | null }
export interface Sondertermin { id?: number; datum: string; titel: string; kein_training: boolean; event_id?: number | null }

/** FERIEN und FEIERTAG wie im Muster; FREI = Wochenende vor/nach den Ferien (laut Vorgabe); SONDER = Sondertermin */
export type Tagart = 'FERIEN' | 'FEIERTAG' | 'FREI' | 'SONDER' | 'SONNTAG' | 'NORMAL';
export interface Plantag {
  datum: string;
  /** 1 = Montag … 7 = Sonntag */
  wochentag: number;
  art: Tagart;
  /** Name der Ferien, des Feiertags bzw. Grund („Wochenende vor den Osterferien“) */
  text: string | null;
  sonder: string[];
  /** false = an diesem Tag ist kein Training */
  training: boolean;
}
export const WOCHENTAGE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

const ms = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const TAG = 86_400_000;
export const plusTage = (d: string, n: number) => iso(ms(d) + n * TAG);
/** 1 = Montag … 7 = Sonntag */
export const wochentag = (d: string) => ((new Date(ms(d)).getUTCDay() + 6) % 7) + 1;
export const istDatum = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && iso(ms(d)) === d;

export interface Ferienblock { von: string; bis: string; name: string }

/**
 * Zusammenhängende Ferien: Ferientage, zwischen denen nur Wochenenden und Feiertage liegen, gehören zu einem Block
 * (die Quelle liefert je nach Jahr die Wochenenden in den Ferien mit oder nicht).
 */
export function ferienbloecke(ferien: Ferientag[]): Ferienblock[] {
  const feiertag = new Set(ferien.filter((f) => f.feiertag).map((f) => f.datum));
  const tage = ferien.filter((f) => f.ferien).sort((a, b) => a.datum.localeCompare(b.datum));
  const frei = (d: string) => wochentag(d) >= 6 || feiertag.has(d);
  const bloecke: Ferienblock[] = [];
  for (const t of tage) {
    const b = bloecke[bloecke.length - 1];
    let anschluss = false;
    if (b) {
      // Lücke zwischen dem letzten Ferientag und diesem: nur Samstage, Sonntage, Feiertage (höchstens vier Tage)?
      let d = plusTage(b.bis, 1), n = 0;
      while (d < t.datum && frei(d) && n < 4) { d = plusTage(d, 1); n++; }
      anschluss = d === t.datum;
    }
    if (b && anschluss) b.bis = t.datum;
    else bloecke.push({ von: t.datum, bis: t.datum, name: t.ferien! });
  }
  return bloecke;
}

/**
 * Wochenendtage vor Ferienbeginn bzw. nach Ferienende: vom ersten Ferientag rückwärts (bzw. vom letzten vorwärts) über
 * Samstag, Sonntag und Feiertage – so zählt auch das Osterwochenende, wenn die Ferien nach Ostermontag beginnen.
 */
function wochenenden(bloecke: Ferienblock[], ferien: Ferientag[], o: Optionen): Map<string, string> {
  const feiertag = new Set(ferien.filter((f) => f.feiertag).map((f) => f.datum));
  const ferientag = new Set(ferien.filter((f) => f.ferien).map((f) => f.datum));
  const erg = new Map<string, string>();
  const lauf = (start: string, schritt: 1 | -1, sa: boolean, so: boolean, text: string) => {
    if (!sa && !so) return;
    let d = plusTage(start, schritt);
    for (let n = 0; n < 4; n++, d = plusTage(d, schritt)) {
      const wt = wochentag(d);
      if (ferientag.has(d) || (wt < 6 && !feiertag.has(d))) break;
      if ((wt === 6 && sa) || (wt === 7 && so)) erg.set(d, text);
    }
  };
  for (const b of bloecke) {
    lauf(b.von, -1, o.sa_vor, o.so_vor, `Wochenende vor den Ferien (${b.name})`);
    lauf(b.bis, 1, o.sa_nach, o.so_nach, `Wochenende nach den Ferien (${b.name})`);
  }
  return erg;
}

/**
 * Alle Tage des Jahres mit Art und Text. ferien darf auch Tage der Nachbarjahre enthalten (Weihnachtsferien über den
 * Jahreswechsel) – sie zählen nur für die Blockbildung. Wie im Muster: Feiertag gelb (auch in den Ferien), Samstage in den
 * Ferien rot – auch wenn die Quelle nur die Schultage liefert –, Sonntage immer grau (in den Ferien trotzdem ohne Training);
 * dann das Wochenende vor/nach den Ferien, dann Sondertermin.
 */
export function planBerechnen(jahr: number, ferien: Ferientag[], o: Optionen, termine: Sondertermin[]): Plantag[] {
  const je = new Map(ferien.map((f) => [f.datum, f]));
  const bloecke = ferienbloecke(ferien);
  const wochenende = wochenenden(bloecke, ferien, o);
  const sonder = new Map<string, Sondertermin[]>();
  for (const t of termine) sonder.set(t.datum, [...(sonder.get(t.datum) ?? []), t]);
  const tage: Plantag[] = [];
  for (let d = `${jahr}-01-01`; d <= `${jahr}-12-31`; d = plusTage(d, 1)) {
    const f = je.get(d);
    const s = sonder.get(d) ?? [];
    const wt = wochentag(d);
    // Sondertermin ohne „kein Training“ hebt das Wochenende vor/nach den Ferien auf (z. B. Training am Samstag vor
    // den Weihnachtsferien); Ferien und Feiertage bleiben immer ohne Training
    const mitTraining = s.length > 0 && !s.some((x) => x.kein_training);
    const frei = mitTraining ? null : wochenende.get(d) ?? null;
    let art: Tagart = 'NORMAL';
    let text: string | null = null;
    // Ferien: der Tag selbst oder ein Tag (Wochenende) innerhalb eines Ferienblocks
    const inFerien = f?.ferien ?? bloecke.find((b) => b.von <= d && d <= b.bis)?.name ?? null;
    if (f?.feiertag) { art = 'FEIERTAG'; text = f.feiertag; }
    else if (inFerien) { art = wt === 7 ? 'SONNTAG' : 'FERIEN'; text = inFerien; }
    else if (frei) { art = 'FREI'; text = frei; }
    else if (s.length) { art = 'SONDER'; text = s.map((x) => x.titel).join(', '); }
    else if (wt === 7) art = 'SONNTAG';
    tage.push({
      datum: d, wochentag: wt, art, text, sonder: s.map((x) => x.titel),
      training: !(f?.feiertag || inFerien || frei || s.some((x) => x.kein_training)),
    });
  }
  return tage;
}

/** Trainingsfreier Tag laut Trainingsplan – gemeinsame Grundlage für Trainingsplan, Meine Trainingszeiten, Zeitnachweis und Kalenderprüfung */
export interface TrainingsfreierTag {
  datum: string;
  /** FEIERTAG, FERIEN (bzw. SONNTAG in den Ferien), FREI = Wochenende vor/nach den Ferien, SONDER = Sondertermin „kein Training“ */
  art: Tagart;
  /** Grund, z. B. „Herbstferien“, „Allerheiligen“, „Wochenende vor den Ferien (Osterferien)“, „Weihnachtsfeier“ */
  text: string;
}

/** Die Tage ohne Training aus der Rechnung des Plans (optional auf einen Zeitraum begrenzt) */
export function trainingsfreieTage(tage: Plantag[], von = '0000-01-01', bis = '9999-12-31'): TrainingsfreierTag[] {
  return tage.filter((t) => !t.training && t.datum >= von && t.datum <= bis)
    .map((t) => ({ datum: t.datum, art: t.art, text: t.art === 'SONDER' ? t.sonder.join(', ') : t.text ?? (t.sonder.join(', ') || 'Kein Training') }));
}

/** Zahlen für Kopf und Vorschau */
export function planZahlen(tage: Plantag[]) {
  return {
    ferien: tage.filter((t) => t.art === 'FERIEN' || (t.art === 'SONNTAG' && !t.training && !!t.text)).length,
    feiertage: tage.filter((t) => t.art === 'FEIERTAG').length,
    frei: tage.filter((t) => t.art === 'FREI').length,
    sonder: tage.filter((t) => t.sonder.length).length,
  };
}

// ---------------------------------------------------------------- Datenbank

export interface Plan extends Optionen {
  jahr: number; hinweis: string | null; freigegeben: boolean;
  /** false = für dieses Jahr noch nichts gesichert (Vorgaben aus dem Vorjahr) */
  gesichert: boolean; geaendert_am: string | null; geaendert_von: string | null;
  termine: Sondertermin[];
}

export async function planLesen(db: Db, jahr: number): Promise<Plan> {
  const [p] = await db`select jahr, sa_vor, so_vor, sa_nach, so_nach, hinweis, freigegeben,
                              to_char(geaendert_am at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as geaendert_am, geaendert_von
                         from tco.trainingsplan where jahr = ${jahr}`;
  if (!p) {
    // neues Jahr: Vorgaben (nur die Schalter) aus dem letzten gesicherten Plan davor
    const [v] = await db`select sa_vor, so_vor, sa_nach, so_nach from tco.trainingsplan where jahr < ${jahr} order by jahr desc limit 1`;
    return { jahr, ...OPTIONEN_STANDARD, ...(v as Optionen | undefined), hinweis: null, freigegeben: false, gesichert: false, geaendert_am: null, geaendert_von: null, termine: [] };
  }
  const t = await db`select id, to_char(datum, 'YYYY-MM-DD') as datum, titel, kein_training, event_id from tco.trainingsplan_termine where jahr = ${jahr} order by datum, id`;
  return {
    jahr, sa_vor: p.sa_vor, so_vor: p.so_vor, sa_nach: p.sa_nach, so_nach: p.so_nach, hinweis: p.hinweis ?? null, freigegeben: p.freigegeben,
    gesichert: true, geaendert_am: p.geaendert_am, geaendert_von: p.geaendert_von,
    termine: t.map((x) => ({ id: x.id as number, datum: x.datum as string, titel: x.titel as string, kein_training: x.kein_training as boolean, event_id: (x.event_id as number | null) ?? null })),
  };
}

export interface PlanDaten extends Optionen { hinweis?: string | null; freigegeben: boolean; termine: Sondertermin[] }

/** Plan eines Jahres sichern – die Sondertermine werden als Ganzes ersetzt */
export async function planSichern(tx: Db, jahr: number, d: PlanDaten, wer: string): Promise<void> {
  for (const t of d.termine) {
    if (!istDatum(t.datum) || Number(t.datum.slice(0, 4)) !== jahr) throw new BusinessError(`Sondertermin „${t.titel}“: Das Datum muss im Jahr ${jahr} liegen.`);
  }
  await tx`
    insert into tco.trainingsplan (jahr, sa_vor, so_vor, sa_nach, so_nach, hinweis, freigegeben, geaendert_am, geaendert_von)
    values (${jahr}, ${d.sa_vor}, ${d.so_vor}, ${d.sa_nach}, ${d.so_nach}, ${d.hinweis?.trim() || null}, ${d.freigegeben}, now(), ${wer})
    on conflict (jahr) do update set sa_vor = excluded.sa_vor, so_vor = excluded.so_vor, sa_nach = excluded.sa_nach, so_nach = excluded.so_nach,
      hinweis = excluded.hinweis, freigegeben = excluded.freigegeben, geaendert_am = now(), geaendert_von = excluded.geaendert_von`;
  await tx`delete from tco.trainingsplan_termine where jahr = ${jahr}`;
  const events = d.termine.map((t) => t.event_id).filter((x): x is number => typeof x === 'number');
  const vorhanden = new Set(events.length ? (await tx`select id from tco.kal_events where id = any(${events})`).map((r) => r.id as number) : []);
  for (const t of [...d.termine].sort((a, b) => a.datum.localeCompare(b.datum))) {
    await tx`insert into tco.trainingsplan_termine (jahr, datum, titel, kein_training, event_id)
             values (${jahr}, ${t.datum}, ${t.titel.trim()}, ${t.kein_training}, ${t.event_id && vorhanden.has(t.event_id) ? t.event_id : null})`;
  }
}

/** Ferien und Feiertage des Jahres samt Dezember davor und Januar danach (Blöcke über den Jahreswechsel) */
export async function ferienUmJahr(db: Db, jahr: number): Promise<Ferientag[]> {
  const r = await db`select to_char(datum, 'YYYY-MM-DD') as datum, ferien, feiertag from tco.ferien
                      where datum between ${`${jahr - 1}-12-01`}::date and ${`${jahr + 1}-01-31`}::date order by datum`;
  return r.map((x) => ({ datum: x.datum as string, ferien: (x.ferien as string) || null, feiertag: (x.feiertag as string) || null }));
}

/** Veranstaltungen des Vereinskalenders im Jahr – zur Übernahme als Sondertermin */
export async function kalenderTermine(db: Db, jahr: number): Promise<{ id: number; datum: string; titel: string }[]> {
  const r = await db`select id, to_char(beginn at time zone 'Europe/Berlin', 'YYYY-MM-DD') as datum, titel from tco.kal_events
                      where not abgesagt and beginn >= ${`${jahr}-01-01`}::date and beginn < ${`${jahr + 1}-01-01`}::date
                      order by beginn limit 400`;
  return r.map((x) => ({ id: x.id as number, datum: x.datum as string, titel: x.titel as string }));
}

/** Plan eines Jahres samt Ferien und berechneten Tagen (Trainingsplan-App und alle, die trainingsfreie Tage brauchen) */
export async function planJahrLesen(db: Db, jahr: number): Promise<{ plan: Plan; ferien: Ferientag[]; tage: Plantag[] }> {
  const plan = await planLesen(db, jahr);
  const ferien = await ferienUmJahr(db, jahr);
  return { plan, ferien, tage: planBerechnen(jahr, ferien, plan, plan.termine) };
}

/**
 * Trainingsfreie Tage im Zeitraum laut Trainingsplan. Es zählt der gesicherte Plan des Jahres – auch vor der Freigabe
 * (die Freigabe regelt nur, ob Mitglieder ihn sehen). Ist noch nichts gesichert, gelten die Vorgaben aus dem Vorjahr
 * samt Ferien und Feiertagen, also mindestens das, was bisher galt.
 */
export async function trainingsfreiLesen(db: Db, von: string, bis: string): Promise<TrainingsfreierTag[]> {
  const erg: TrainingsfreierTag[] = [];
  for (let j = Number(von.slice(0, 4)); j <= Number(bis.slice(0, 4)); j++) erg.push(...trainingsfreieTage((await planJahrLesen(db, j)).tage, von, bis));
  return erg;
}
