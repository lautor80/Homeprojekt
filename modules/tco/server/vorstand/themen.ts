/**
 * Vorstandssitzungen – Themenparkplatz: Themen sammeln, beschreiben, priorisieren und für einen Zeitraum vormerken.
 *
 *  - Ein Thema hat einen Einreicher (verantwortlich, wird Verantwortlicher des Tagesordnungspunkts), eine Priorität
 *    (1 hoch, 2 mittel, 3 niedrig), einen Zeitraum für die Besprechung (von–bis, Pflicht) und Anlagen (Dateien, Links).
 *  - Zuordnen: aus dem Thema wird ein Tagesordnungspunkt der Sitzung (Titel, Einreicher, Beschreibung, Anlagen kopiert).
 *  - Wieder parken: Punkt einer geplanten Sitzung ohne Protokoll wird entfernt, sonst „vertagt“; das Thema ist wieder frei.
 *    Wird ein zugeordneter Punkt anders vertagt oder gelöscht, ist das Thema ebenfalls wieder geparkt.
 *  - Vorschlag: Liegt das Datum einer Sitzung im Zeitraum eines geparkten Themas, wird es in der Sitzung vorgeschlagen;
 *    beim Anlegen mit „Tagesordnung vorschlagen“ wird es gleich eingeplant (nach Priorität).
 *  - Stand: GEPARKT · EINGEPLANT (Punkt offen) · BESPROCHEN (Punkt erledigt) · ABGESCHLOSSEN (ohne Sitzung erledigt/zurückgezogen)
 *  - Verlauf: Das Thema merkt sich die Kette seiner Tagesordnungspunkte (verlauf.ts) – parken und wieder aufnehmen setzt sie fort.
 *  - Zusammenführen: geparkte Themen in ein geparktes Hauptthema – sie bleiben unverändert erhalten (Beschreibung, Anlagen,
 *    Schritte, Anmerkungen), verweisen nur auf das Hauptthema und stehen nicht mehr einzeln im Parkplatz. Wird das Hauptthema
 *    eingeplant, kommen ihre Beschreibungen und Anlagen mit in den Tagesordnungspunkt. Trennen macht sie wieder zu geparkten Themen.
 *
 * Rechte: Themen einreichen und eigene ändern mit tco.vorstand:display; fremde Themen ändern, zuordnen und parken mit
 * tco.vorstand:edit.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { addTage, dat } from '../format.js';
import { BALD_TAGE } from '../checklisten/logik.js';
import type { Db } from '../verein.js';
import { linkPruefen } from './format.js';
import { ANLAGE_MAX, namensPersonen, topAnlegen, verantwortlicheNormal } from './logik.js';
import { anlageAnlegen, linkAnlegen } from './anlagen.js';
import { beschlussNr, sitzungNr, verantwortlicheAnzeigen } from './regeln.js';
import { verlaufLesen, type VerlaufPunkt } from './verlauf.js';
import { hatAnmerkungen, systemEintrag } from './anmerkungen.js';
import { fortschrittJeThema, offeneAnzahl, offeneEntfallen } from './schritte.js';
import { offeneEntscheidungen, type ProjektEntscheidung } from './projekt-beschluss.js';
import { PJ_KOSTEN_SQL } from './projekt-typ.js';
import { projektAus, projektPruefen, themaProjektSetzen, type ProjektKurz } from './projekt.js';
import { grenzenLesen, ressortPruefen, ressortsLesen, type Ressort } from './ressorts.js';
import { betragEntscheidung, type Entscheidung, type Grenzen } from './ressort-regeln.js';

export type ThemaStand = 'GEPARKT' | 'EINGEPLANT' | 'BESPROCHEN' | 'ABGESCHLOSSEN' | 'ZUSAMMENGEFUEHRT';
export const STAND_TEXT: Record<ThemaStand, string> = { GEPARKT: 'geparkt', EINGEPLANT: 'eingeplant', BESPROCHEN: 'besprochen', ABGESCHLOSSEN: 'abgeschlossen', ZUSAMMENGEFUEHRT: 'zusammengeführt' };
export const PRIO_TEXT: Record<number, string> = { 1: 'hoch', 2: 'mittel', 3: 'niedrig' };
/** Anlagen je Thema zusammen */
export const THEMA_ANLAGEN_MAX = 30 * 1024 * 1024;

export interface ThemaAnlage { id: number; dateiname: string; mime: string; groesse: number; url: string | null; erstellt_am: string; erstellt_von: string | null; schritt_id: number | null; paperless_id: number | null; ablage_fehler: string | null }
export interface Thema {
  id: number; titel: string; beschreibung: string | null; prioritaet: 1 | 2 | 3; prioritaet_text: string;
  /** letzter Umlaufbeschluss zum Thema (umlauf.ts) – OFFEN = Abstimmung läuft */
  umlauf: { id: number; status: string; nr: string | null; frist: string } | null;
  einreicher: string; eigenes: boolean; von: string; bis: string;
  /** Projekt des Themas ist noch beantragt und es gibt einen Beschluss dazu: Entscheidung steht aus */
  projekt_entscheidung?: ProjektEntscheidung | null;
  /** Kurzinfo für Helfer (die Beschreibung sehen nur Vorstand und Pflege) */
  helfer_info: string | null;
  /** geplante Dauer in Minuten – wird beim Einplanen in den Tagesordnungspunkt übernommen */
  dauer_min: number | null;
  /** Projekt aus der App Projekte (Issue 692) – gilt auch für den Tagesordnungspunkt des Themas */
  projekt: ProjektKurz | null;
  /** Zuständigkeit (Issue 687): Ressort mit zuständiger Person und Vertretung, voraussichtlicher Betrag und wer darüber entscheidet */
  ressort: ThemaRessort | null; betrag: number | null; entscheidung: Entscheidung | null;
  /** Checklistenthema (Issue 713): nur aus einer Checkliste entstanden, steht (noch) nicht im Themenparkplatz */
  nur_checkliste: boolean;
  /** Checklistenschritte: gesamt (ohne „entfällt“), erledigt, offen, davon überfällig */
  schritte_stand: { gesamt: number; erledigt: number; offen: number; ueberfaellig: number };
  stand: ThemaStand; stand_text: string; ueberfaellig: boolean;
  /** geparkt und der Besprechungszeitraum beginnt in höchstens 7 Tagen (BALD) bzw. hat schon begonnen (VERSPAETET) */
  frist: ThemaFrist;
  /** zugeordnete Sitzung (eingeplant/besprochen) bzw. zuletzt zugeordnete (geparkt) */
  sitzung: { id: number; nr: string; datum: string; status: string; top_id: number | null; vertagt: boolean } | null;
  abgeschlossen_am: string | null; abgeschlossen_von: string | null; abschluss_grund: string | null;
  anlagen: ThemaAnlage[];
  /** in dieses Hauptthema zusammengeführt (Stand ZUSAMMENGEFUEHRT) */
  zusammengefuehrt_in: { id: number; titel: string; am: string | null; von: string | null } | null;
  /** hierher zusammengeführte Themen */
  teile: ThemaTeil[];
  /** Kette der Tagesordnungspunkte (leer = noch nie in einer Sitzung) und – beim Lesen eines einzelnen Themas – deren Verlauf */
  kette: number | null; verlauf?: VerlaufPunkt[];
  erstellt_am: string; erstellt_von: string | null; geaendert_am: string; geaendert_von: string | null;
}
export interface ThemaRessort {
  id: number; name: string; adrnr: string | null; zustaendig: string | null; vertretung_adrnr: string | null; vertretung: string | null; grenze: number | null;
  /** wer heute handelt (bei Abwesenheit die Vertretung) */
  handelt_adrnr: string | null; handelt: string | null; vertretung_aktiv: boolean;
}
export interface ThemaTeil {
  id: number; titel: string; beschreibung: string | null; einreicher: string; anlagen: ThemaAnlage[];
  schritte_stand: { gesamt: number; erledigt: number; offen: number; ueberfaellig: number }; am: string | null; von: string | null;
}
export interface ThemaEingabe { titel: string; beschreibung?: string | null; prioritaet: 1 | 2 | 3; einreicher?: string | null; von: string; bis: string; helfer_info?: string | null; dauer_min?: number | null; /** undefined = unverändert, null = lösen */ projekt_id?: number | null; /** undefined = unverändert */ ressort_id?: number | null; betrag?: number | null }

const leer = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
const zeit = (z: unknown) => (z ? new Date(z as string).toISOString() : null);

// ---------------------------------------------------------------- reine Regeln (ohne Datenbank)

/** Stand eines Themas aus Abschluss und zugeordnetem Tagesordnungspunkt */
export function themaStand(t: { abgeschlossen: boolean; top_status: 'OFFEN' | 'ERLEDIGT' | 'VERTAGT' | null; zusammengefuehrt?: boolean }): ThemaStand {
  if (t.zusammengefuehrt) return 'ZUSAMMENGEFUEHRT';
  if (t.abgeschlossen) return 'ABGESCHLOSSEN';
  if (t.top_status === 'ERLEDIGT') return 'BESPROCHEN';
  if (t.top_status === 'OFFEN') return 'EINGEPLANT';
  return 'GEPARKT';
}

export type ThemaFrist = 'VERSPAETET' | 'BALD' | null;
/** Vorlauf, ab dem ein geparktes Thema als „bald fällig“ gilt (Tage vor Beginn des Zeitraums) */
export const FRIST_VORLAUF_TAGE = BALD_TAGE;

/**
 * Frist eines geparkten Themas: Beginn des Zeitraums erreicht (≤ heute) = verspätet (rot);
 * Beginn in den nächsten 7 Tagen (≤ heute + 7, wie „bald fällig“ bei Aufgaben und Checklisten) = bald (orange). Eingeplante und erledigte Themen haben keine Frist.
 */
export function themaFrist(t: { stand: ThemaStand; von: string }, stichtag: string): ThemaFrist {
  if (t.stand !== 'GEPARKT') return null;
  if (t.von <= stichtag) return 'VERSPAETET';
  if (t.von <= addTage(stichtag, FRIST_VORLAUF_TAGE)) return 'BALD';
  return null;
}

/** Kennzahl für die Übersicht: geparkte Themen, davon verspätet und bald fällig */
export function themenZaehlen(l: { stand: ThemaStand; frist: ThemaFrist }[]) {
  const geparkt = l.filter((t) => t.stand === 'GEPARKT');
  return { geparkt: geparkt.length, verspaetet: geparkt.filter((t) => t.frist === 'VERSPAETET').length, bald: geparkt.filter((t) => t.frist === 'BALD').length };
}

/** Liegt die Sitzung im Zeitraum des Themas? (Daten als JJJJ-MM-TT) */
export const imZeitraum = (t: { von: string; bis: string }, datum: string) => t.von <= datum && datum <= t.bis;

/** Reihenfolge der Vorschläge: Priorität, dann früheres Zeitraum-Ende, dann älteres Thema */
export function vorschlagOrdnung(a: { prioritaet: number; bis: string; id: number }, b: { prioritaet: number; bis: string; id: number }) {
  return a.prioritaet - b.prioritaet || a.bis.localeCompare(b.bis) || a.id - b.id;
}

export function zeitraumPruefen(von: string, bis: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis)) throw new BusinessError('Bitte den Zeitraum für die Besprechung angeben (von und bis).');
  if (bis < von) throw new BusinessError('Das Ende des Zeitraums liegt vor dem Beginn.');
}

/**
 * Darf `quelle` in `ziel` zusammengeführt werden? Beide müssen geparkt sein; das Hauptthema ist selbst nicht zusammengeführt,
 * das zusammengeführte hat keine eigenen Teile (eine Ebene – so lässt sich jedes Thema für sich wieder trennen).
 * Rückgabe: Grund, warum nicht – sonst null.
 */
export function zusammenfuehrenGrund(ziel: { id: number; titel: string; stand: ThemaStand; teile: number },
  quelle: { id: number; titel: string; stand: ThemaStand; teile: number }): string | null {
  if (ziel.id === quelle.id) return 'Ein Thema lässt sich nicht mit sich selbst zusammenführen.';
  if (ziel.stand !== 'GEPARKT') return `„${ziel.titel}“ ist ${STAND_TEXT[ziel.stand]} – zusammenführen geht nur in ein geparktes Thema.`;
  if (quelle.stand !== 'GEPARKT') return `„${quelle.titel}“ ist ${STAND_TEXT[quelle.stand]} – nur geparkte Themen lassen sich zusammenführen.`;
  if (quelle.teile) return `In „${quelle.titel}“ sind schon Themen zusammengeführt – erst trennen oder „${quelle.titel}“ als Hauptthema nehmen.`;
  return null;
}

/** Text des Tagesordnungspunkts aus Hauptthema und zusammengeführten Themen (je Teil Titel und Einreicher fett, dann die Beschreibung) */
export function textMitTeilen(beschreibung: string | null, teile: { titel: string; einreicher: string; beschreibung: string | null }[]): string | null {
  const bloecke = [beschreibung?.trim() || null,
    ...teile.map((t) => [`**${t.titel.trim()}** (${t.einreicher.trim()})`, t.beschreibung?.trim() || null].filter(Boolean).join('\n'))];
  return bloecke.filter(Boolean).join('\n\n') || null;
}

// ---------------------------------------------------------------- lesen

const THEMA_SQL = (db: Db) => db`
  th.*, h.titel as haupt_titel, t.status as top_status, t.sitzung_id as top_sitzung, coalesce(th.kette, t.kette, t.id) as kette_k,
  coalesce(t.sitzung_id, th.zuletzt_sitzung_id) as s_id,
  s.jahr as s_jahr, s.lfd as s_lfd, s.reihe as s_reihe, s.status as s_status,
  coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum)::text as s_datum,
  ul.id as u_id, ul.status as u_status, ul.nr_jahr as u_nr_jahr, ul.nr_lfd as u_nr_lfd, ul.frist::text as u_frist,
  pj.id as pj_id, pj.projektnr as pj_nr, pj.bezeichnung as pj_bez, pj.status as pj_status, ${db.unsafe(PJ_KOSTEN_SQL('pj'))} as pj_kosten`;
const THEMA_FROM = (db: Db) => db`
  tco.vs_themen th
  left join tco.vs_themen h on h.id = th.zusammengefuehrt_in
  left join tco.vs_tops t on t.id = th.top_id
  left join tco.vs_sitzungen s on s.id = coalesce(t.sitzung_id, th.zuletzt_sitzung_id)
  left join tco.kal_events e on e.id = s.event_id
  left join tco.hh_projekt pj on pj.id = th.projekt_id
  left join lateral (select u.id, u.status, u.nr_jahr, u.nr_lfd, u.frist from tco.vs_umlauf u where u.thema_id = th.id order by u.id desc limit 1) ul on true`;

const OHNE_SCHRITTE = { gesamt: 0, erledigt: 0, offen: 0, ueberfaellig: 0 };

function themaAus(r: Record<string, unknown>, anlagen: ThemaAnlage[], userId: string | null, stichtag: string, schritte = OHNE_SCHRITTE, teile: ThemaTeil[] = []): Thema {
  const topStatus = (r.top_status as 'OFFEN' | 'ERLEDIGT' | 'VERTAGT' | null) ?? null;
  const stand = themaStand({ abgeschlossen: !!r.abgeschlossen_am, top_status: topStatus, zusammengefuehrt: r.zusammengefuehrt_in != null });
  const prio = Number(r.prioritaet) as 1 | 2 | 3;
  const bis = r.bis as string;
  return {
    id: Number(r.id), titel: r.titel as string, beschreibung: (r.beschreibung as string) ?? null, prioritaet: prio, prioritaet_text: PRIO_TEXT[prio],
    einreicher: r.einreicher as string, eigenes: !!userId && r.einreicher_user === userId, von: r.von as string, bis,
    helfer_info: (r.helfer_info as string) ?? null, dauer_min: r.dauer_min == null ? null : Number(r.dauer_min), projekt: projektAus(r), nur_checkliste: !!r.nur_checkliste, schritte_stand: schritte,
    ressort: null, betrag: r.betrag == null ? null : Number(r.betrag), entscheidung: null,
    stand, stand_text: STAND_TEXT[stand], ueberfaellig: stand === 'GEPARKT' && bis < stichtag, frist: themaFrist({ stand, von: r.von as string }, stichtag),
    sitzung: r.s_id ? {
      id: Number(r.s_id), nr: sitzungNr(Number(r.s_jahr), Number(r.s_lfd), r.s_reihe as string), datum: r.s_datum as string, status: r.s_status as string,
      top_id: r.top_sitzung ? Number(r.top_id) : null, vertagt: topStatus === 'VERTAGT' || !r.top_id,
    } : null,
    abgeschlossen_am: zeit(r.abgeschlossen_am), abgeschlossen_von: (r.abgeschlossen_von as string) ?? null, abschluss_grund: (r.abschluss_grund as string) ?? null,
    anlagen,
    zusammengefuehrt_in: r.zusammengefuehrt_in == null ? null
      : { id: Number(r.zusammengefuehrt_in), titel: (r.haupt_titel as string) ?? '', am: zeit(r.zusammengefuehrt_am), von: (r.zusammengefuehrt_von as string) ?? null },
    umlauf: r.u_id == null ? null : { id: Number(r.u_id), status: r.u_status as string, nr: r.u_nr_lfd ? beschlussNr(Number(r.u_nr_jahr), Number(r.u_nr_lfd)) : null, frist: r.u_frist as string },
    teile, kette: r.kette_k == null ? null : Number(r.kette_k), erstellt_am: zeit(r.erstellt_am)!, erstellt_von: (r.erstellt_von as string) ?? null,
    geaendert_am: zeit(r.geaendert_am)!, geaendert_von: (r.geaendert_von as string) ?? null,
  };
}

async function anlagenLesen(db: Db, ids: number[]): Promise<Map<number, ThemaAnlage[]>> {
  const m = new Map<number, ThemaAnlage[]>();
  if (!ids.length) return m;
  for (const a of await db`select id, thema_id, dateiname, mime, groesse, url, erstellt_am, erstellt_von, schritt_id, paperless_id, ablage_fehler from tco.vs_themen_anlagen where thema_id = any(${ids}) order by id`) {
    const l = m.get(Number(a.thema_id)) ?? [];
    l.push({ id: Number(a.id), dateiname: a.dateiname as string, mime: a.mime as string, groesse: Number(a.groesse), url: (a.url as string) ?? null,
      erstellt_am: zeit(a.erstellt_am)!, erstellt_von: (a.erstellt_von as string) ?? null, schritt_id: a.schritt_id == null ? null : Number(a.schritt_id),
      paperless_id: a.paperless_id == null ? null : Number(a.paperless_id), ablage_fehler: (a.ablage_fehler as string) ?? null });
    m.set(Number(a.thema_id), l);
  }
  return m;
}

/** Themen des Parkplatzes; offen = geparkt oder eingeplant */
export async function themenLesen(db: Db, o: { offen?: boolean; ids?: number[]; userId?: string | null; stichtag: string }): Promise<Thema[]> {
  const rows = await db`
    select ${THEMA_SQL(db)} from ${THEMA_FROM(db)}
     where (${o.ids ?? null}::int[] is null or th.id = any(${o.ids ?? null}::int[]))
       -- Projektthemen (Issue 692) stehen nicht im Themenparkplatz, nur gezielt (ids)
       -- ebenso Checklistenthemen (Issue 713), bis sie in den Themenparkplatz aufgenommen werden
       and (${o.ids ?? null}::int[] is not null or not (th.nur_projekt or th.nur_checkliste))
       and (${!!o.offen}::boolean = false or (th.abgeschlossen_am is null and th.zusammengefuehrt_in is null and (t.id is null or t.status <> 'ERLEDIGT')))
     order by (th.zusammengefuehrt_in is not null), (th.abgeschlossen_am is not null), (t.status is not distinct from 'ERLEDIGT'), th.prioritaet, th.bis, th.id`;
  const ids = rows.map((r) => Number(r.id));
  const teile = await teileLesen(db, ids, o.stichtag);
  const anl = await anlagenLesen(db, ids);
  const fs = await fortschrittJeThema(db, ids, o.stichtag);
  const l = rows.map((r) => themaAus(r, anl.get(Number(r.id)) ?? [], o.userId ?? null, o.stichtag, fs.get(Number(r.id)), teile.get(Number(r.id))));
  await zustaendigkeitErgaenzen(db, l, rows, o.stichtag);
  // Beschluss wirkt auf das Projekt: steht für das Projekt des Themas die Entscheidung aus? (projekt-beschluss.ts)
  const pids = l.map((t) => t.projekt?.id).filter((x): x is number => !!x);
  if (pids.length) {
    const offen = await offeneEntscheidungen(db, pids);
    for (const t of l) t.projekt_entscheidung = (t.projekt && offen.get(t.projekt.id)) || null;
  }
  // Einreicher immer als „Vorname Nachname“ (auch alte Einträge wie „kaspe“) – wie die Verantwortlichen im Protokoll
  if (l.length) {
    const personen = await namensPersonen(db);
    const anzeigen = (x: { einreicher: string }) => { x.einreicher = verantwortlicheAnzeigen(x.einreicher, personen) ?? x.einreicher; };
    for (const t of l) { anzeigen(t); t.teile.forEach(anzeigen); }
  }
  return l;
}

/** Ressort und Entscheidungshinweis je Thema (nur wenn eines von beiden gepflegt ist) */
async function zustaendigkeitErgaenzen(db: Db, l: Thema[], rows: readonly Record<string, unknown>[], stichtag: string) {
  if (!rows.some((r) => r.ressort_id != null || r.betrag != null || r.pj_kosten != null)) return;
  const grenzen: Grenzen = await grenzenLesen(db);
  const ressorts = new Map<number, Ressort>((await ressortsLesen(db, { alle: true, grenzen, stichtag })).map((x) => [x.id, x]));
  rows.forEach((r, i) => {
    const x = r.ressort_id == null ? null : ressorts.get(Number(r.ressort_id)) ?? null;
    l[i].ressort = x && { id: x.id, name: x.name, adrnr: x.adrnr, zustaendig: x.zustaendig, vertretung_adrnr: x.vertretung_adrnr, vertretung: x.vertretung, grenze: x.grenze,
      handelt_adrnr: x.handelt_adrnr, handelt: x.handelt, vertretung_aktiv: x.vertretung_aktiv };
    // Betrag aus dem Projekt: ohne eigenen Betrag zählen die geplanten Kosten des Projekts
    l[i].entscheidung = betragEntscheidung(l[i].betrag ?? l[i].projekt?.kosten ?? null, x && { name: x.name, betrag_max: x.betrag_max, zustaendig: x.handelt && x.vertretung_aktiv ? `${x.handelt} (Vertretung)` : x.handelt }, grenzen);
  });
}

/** zusammengeführte Themen je Hauptthema (mit Anlagen und Stand der Schritte) */
async function teileLesen(db: Db, hauptIds: number[], stichtag: string): Promise<Map<number, ThemaTeil[]>> {
  const m = new Map<number, ThemaTeil[]>();
  if (!hauptIds.length) return m;
  const rows = await db`select id, zusammengefuehrt_in, titel, beschreibung, einreicher, zusammengefuehrt_am, zusammengefuehrt_von
                          from tco.vs_themen where zusammengefuehrt_in = any(${hauptIds}) order by zusammengefuehrt_am, id`;
  const ids = rows.map((r) => Number(r.id));
  const anl = await anlagenLesen(db, ids);
  const fs = await fortschrittJeThema(db, ids, stichtag);
  for (const r of rows) {
    const l = m.get(Number(r.zusammengefuehrt_in)) ?? [];
    l.push({ id: Number(r.id), titel: r.titel as string, beschreibung: (r.beschreibung as string) ?? null, einreicher: r.einreicher as string,
      anlagen: anl.get(Number(r.id)) ?? [], schritte_stand: fs.get(Number(r.id)) ?? OHNE_SCHRITTE, am: zeit(r.zusammengefuehrt_am), von: (r.zusammengefuehrt_von as string) ?? null });
    m.set(Number(r.zusammengefuehrt_in), l);
  }
  return m;
}

export async function themaLesen(db: Db, id: number, userId: string | null, stichtag: string): Promise<Thema> {
  const [t] = await themenLesen(db, { ids: [id], userId, stichtag });
  if (!t) throw new BusinessError('Das Thema gibt es nicht (mehr).', 404);
  t.verlauf = t.kette == null ? [] : (await verlaufAlle(db, t.kette));
  return t;
}

/** Datum einer Sitzung (bei verknüpfter Veranstaltung deren Datum) */
async function sitzungDatum(db: Db, sitzungId: number): Promise<{ datum: string; status: string } | null> {
  const [s] = await db`select coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum)::text as datum, s.status
                         from tco.vs_sitzungen s left join tco.kal_events e on e.id = s.event_id where s.id = ${sitzungId}`;
  return s ? { datum: s.datum as string, status: s.status as string } : null;
}

/**
 * Themen für eine Sitzung: vorgeschlagen = geparkt und das Sitzungsdatum liegt im Zeitraum (nach Priorität);
 * weitere = übrige geparkte Themen (überfällige zuerst).
 */
export async function themenFuerSitzung(db: Db, sitzungId: number, userId: string | null, stichtag: string): Promise<{ vorgeschlagen: Thema[]; weitere: Thema[] }> {
  const s = await sitzungDatum(db, sitzungId);
  if (!s) return { vorgeschlagen: [], weitere: [] };
  // Themen im laufenden Umlauf werden gerade online entschieden – nicht vorschlagen
  const geparkt = (await themenLesen(db, { offen: true, userId, stichtag })).filter((t) => t.stand === 'GEPARKT' && t.umlauf?.status !== 'OFFEN');
  // gerade in dieser Sitzung wieder geparkt/vertagt: nicht erneut vorschlagen
  const hier = (t: Thema) => t.sitzung?.id === sitzungId;
  const vorgeschlagen = geparkt.filter((t) => imZeitraum(t, s.datum) && !hier(t)).sort(vorschlagOrdnung);
  const weitere = geparkt.filter((t) => !imZeitraum(t, s.datum) || hier(t))
    .sort((a, b) => Number(b.bis < s.datum) - Number(a.bis < s.datum) || vorschlagOrdnung(a, b));
  return { vorgeschlagen, weitere };
}

// ---------------------------------------------------------------- ändern

/** Thema im laufenden Umlaufbeschluss: nicht einplanen und nicht abschließen (umlauf.ts) */
async function umlaufSperre(tx: Db, themaId: number, meldung: string) {
  const [u] = await tx`select 1 from tco.vs_umlauf where thema_id = ${themaId} and status = 'OFFEN'`;
  if (u) throw new BusinessError(meldung);
}

export async function themaFuerAenderung(tx: Db, id: number, o: { userId: string | null; alle: boolean }) {
  const [t] = await tx`select th.*, tp.status as top_status from tco.vs_themen th left join tco.vs_tops tp on tp.id = th.top_id where th.id = ${id} for update of th`;
  if (!t) throw new BusinessError('Das Thema gibt es nicht (mehr).', 404);
  if (!o.alle && (!o.userId || t.einreicher_user !== o.userId)) throw new BusinessError('Nur der Einreicher oder wer Vorstandssitzungen pflegt, darf das Thema ändern.', 403);
  if (t.zusammengefuehrt_in != null) throw new BusinessError('Das Thema ist mit einem anderen zusammengeführt – erst trennen, dann ändern.');
  return t;
}

export async function themaAnlegen(tx: Db, e: ThemaEingabe, wer: { name: string; userId: string | null }): Promise<number> {
  zeitraumPruefen(e.von, e.bis);
  await projektPruefen(tx, e.projekt_id);
  await ressortPruefen(tx, e.ressort_id);
  const [r] = await tx`
    insert into tco.vs_themen (titel, beschreibung, prioritaet, einreicher, einreicher_user, von, bis, helfer_info, dauer_min, projekt_id, ressort_id, betrag, erstellt_von, geaendert_von)
    values (${e.titel.trim()}, ${leer(e.beschreibung)}, ${e.prioritaet}, ${(await verantwortlicheNormal(tx, e.einreicher)) ?? wer.name}, ${wer.userId}, ${e.von}, ${e.bis}, ${leer(e.helfer_info)}, ${e.dauer_min ?? null},
            ${e.projekt_id ?? null}, ${e.ressort_id ?? null}, ${e.betrag ?? null}, ${wer.name}, ${wer.name})
    returning id`;
  return Number(r.id);
}

export async function themaAendern(tx: Db, id: number, e: ThemaEingabe, wer: { name: string; userId: string | null; alle: boolean }) {
  await themaFuerAenderung(tx, id, wer);
  zeitraumPruefen(e.von, e.bis);
  await tx`update tco.vs_themen set titel = ${e.titel.trim()}, beschreibung = ${leer(e.beschreibung)}, prioritaet = ${e.prioritaet},
                                    einreicher = coalesce(${await verantwortlicheNormal(tx, e.einreicher)}, einreicher), von = ${e.von}, bis = ${e.bis}, helfer_info = ${leer(e.helfer_info)},
                                    geaendert_am = now(), geaendert_von = ${wer.name}
            where id = ${id}`;
  if (e.dauer_min !== undefined) await tx`update tco.vs_themen set dauer_min = ${e.dauer_min} where id = ${id}`;
  if (e.projekt_id !== undefined) await themaProjektSetzen(tx, id, e.projekt_id, wer);
  if (e.ressort_id !== undefined) { await ressortPruefen(tx, e.ressort_id); await tx`update tco.vs_themen set ressort_id = ${e.ressort_id} where id = ${id}`; }
  if (e.betrag !== undefined) await tx`update tco.vs_themen set betrag = ${e.betrag} where id = ${id}`;
}

/**
 * abschließen ohne Sitzung (erledigt oder zurückgezogen) bzw. wieder öffnen. Offene Checklistenschritte verhindern den
 * Abschluss – außer sie sollen dabei auf „entfällt“ gesetzt werden (offeneEntfallen). Beides steht im Verlauf.
 */
export async function themaAbschliessen(tx: Db, id: number, zu: boolean, grund: string | null, wer: { name: string; userId: string | null; alle: boolean },
  o: { offeneEntfallen?: boolean } = {}) {
  const t = await themaFuerAenderung(tx, id, wer);
  if (zu && t.top_status === 'OFFEN') throw new BusinessError('Das Thema ist in einer Sitzung eingeplant – dort abschließen oder erst wieder parken.');
  if (zu) await umlaufSperre(tx, id, 'Zum Thema läuft ein Umlaufbeschluss – erst den Umlauf zurückziehen, dann abschließen.');
  if (zu) {
    const offen = await offeneAnzahl(tx, id);
    if (offen && !o.offeneEntfallen) {
      throw new BusinessError(`Es ${offen === 1 ? 'ist noch ein Schritt' : `sind noch ${offen} Schritte`} offen – erst erledigen oder auf „entfällt“ setzen.`, 409);
    }
    if (offen) await offeneEntfallen(tx, id, wer);
  }
  await systemEintrag(tx, id, zu ? `Thema abgeschlossen${leer(grund) ? `: ${leer(grund)}` : ''}` : 'Thema wieder geöffnet (geparkt)', wer);
  await tx`update tco.vs_themen set abgeschlossen_am = case when ${zu} then now() end, abgeschlossen_von = ${zu ? wer.name : null}, abschluss_grund = ${zu ? leer(grund) : null},
                                    geaendert_am = now(), geaendert_von = ${wer.name} where id = ${id}`;
}

/** löschen nur, solange es nie einer Sitzung zugeordnet war */
export async function themaLoeschen(tx: Db, id: number, wer: { name: string; userId: string | null; alle: boolean }) {
  const t = await themaFuerAenderung(tx, id, wer);
  if (t.top_id || t.zuletzt_sitzung_id) throw new BusinessError('Das Thema war schon in einer Sitzung – statt löschen bitte abschließen.');
  const [s] = await tx`select 1 from tco.vs_schritte where thema_id = ${id} limit 1`;
  const [u] = await tx`select 1 from tco.vs_umlauf where thema_id = ${id} limit 1`;
  if (u) throw new BusinessError('Zum Thema gibt es einen Umlaufbeschluss – statt löschen bitte abschließen.');
  if (s || await hatAnmerkungen(tx, id)) throw new BusinessError('Zum Thema gibt es schon Schritte oder Anmerkungen – statt löschen bitte abschließen.');
  await tx`delete from tco.vs_themen where id = ${id}`;
}

// ---------------------------------------------------------------- zusammenführen und trennen

/** Stand und Teile eines Themas für das Zusammenführen (gesperrt bis zum Ende der Buchung) */
async function themaFuerZusammenfuehren(tx: Db, id: number) {
  const [t] = await tx`select th.id, th.titel, th.abgeschlossen_am, th.zusammengefuehrt_in, tp.status as top_status,
                              (select count(*) from tco.vs_themen x where x.zusammengefuehrt_in = th.id)::int as teile
                         from tco.vs_themen th left join tco.vs_tops tp on tp.id = th.top_id where th.id = ${id} for update of th`;
  if (!t) throw new BusinessError('Das Thema gibt es nicht (mehr).', 404);
  const stand = themaStand({ abgeschlossen: !!t.abgeschlossen_am, top_status: (t.top_status as 'OFFEN' | 'ERLEDIGT' | 'VERTAGT' | null) ?? null, zusammengefuehrt: t.zusammengefuehrt_in != null });
  return { id: Number(t.id), titel: t.titel as string, stand, teile: Number(t.teile) };
}

/**
 * Geparkte Themen in ein geparktes Hauptthema zusammenführen. An den Themen selbst ändert sich nichts außer dem Verweis –
 * Beschreibung, Anlagen, Schritte und Anmerkungen bleiben, wo sie sind; beide Seiten bekommen einen Eintrag im Verlauf.
 */
export async function themenZusammenfuehren(tx: Db, zielId: number, quellIds: number[], wer: { name: string; userId: string | null }): Promise<number> {
  const ziel = await themaFuerZusammenfuehren(tx, zielId);
  let n = 0;
  for (const qid of [...new Set(quellIds)]) {
    const q = await themaFuerZusammenfuehren(tx, qid);
    const grund = zusammenfuehrenGrund(ziel, q);
    if (grund) throw new BusinessError(grund);
    await tx`update tco.vs_themen set zusammengefuehrt_in = ${zielId}, zusammengefuehrt_am = now(), zusammengefuehrt_von = ${wer.name},
                                      geaendert_am = now(), geaendert_von = ${wer.name} where id = ${qid}`;
    await systemEintrag(tx, qid, `Zusammengeführt in „${ziel.titel}“`, wer);
    await systemEintrag(tx, zielId, `„${q.titel}“ hierher zusammengeführt`, wer);
    n++;
  }
  if (n) await tx`update tco.vs_themen set geaendert_am = now(), geaendert_von = ${wer.name} where id = ${zielId}`;
  return n;
}

/** Zusammengeführtes Thema wieder trennen: es steht danach wieder für sich geparkt im Parkplatz (auch wenn das Hauptthema schon besprochen ist) */
export async function themaTrennen(tx: Db, id: number, wer: { name: string; userId: string | null }): Promise<{ haupt: string }> {
  const [t] = await tx`select th.id, th.titel, th.zusammengefuehrt_in, h.titel as haupt from tco.vs_themen th left join tco.vs_themen h on h.id = th.zusammengefuehrt_in
                        where th.id = ${id} for update of th`;
  if (!t) throw new BusinessError('Das Thema gibt es nicht (mehr).', 404);
  if (t.zusammengefuehrt_in == null) throw new BusinessError(`„${t.titel}“ ist mit keinem anderen Thema zusammengeführt.`);
  await tx`update tco.vs_themen set zusammengefuehrt_in = null, zusammengefuehrt_am = null, zusammengefuehrt_von = null,
                                    geaendert_am = now(), geaendert_von = ${wer.name} where id = ${id}`;
  await systemEintrag(tx, id, `Von „${t.haupt}“ getrennt – wieder eigenes Thema`, wer);
  await systemEintrag(tx, Number(t.zusammengefuehrt_in), `„${t.titel}“ wieder getrennt`, wer);
  await tx`update tco.vs_themen set geaendert_am = now(), geaendert_von = ${wer.name} where id = ${Number(t.zusammengefuehrt_in)}`;
  return { haupt: t.haupt as string };
}

// ---------------------------------------------------------------- Anlagen

export async function themaAnlageAnlegen(tx: Db, id: number, a: { dateiname: string; mime: string; inhalt: Buffer } | { url: string; bezeichnung?: string | null },
  wer: { name: string; userId: string | null; alle: boolean }, o: { schritt_id?: number | null; ohnePruefung?: boolean } = {}) {
  // ohnePruefung: Anlage eines Helfers zu seinem Schritt (die Zuständigkeit hat der Aufrufer geprüft)
  if (!o.ohnePruefung) await themaFuerAenderung(tx, id, wer);
  const schritt = o.schritt_id ?? null;
  if ('url' in a) {
    const url = linkPruefen(a.url);
    if (!url) throw new BusinessError('Bitte eine vollständige Web-Adresse angeben, z. B. https://www.tc-oberthal.de/…');
    const name = (a.bezeichnung ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || new URL(url).hostname.replace(/^www\./, '');
    await tx`insert into tco.vs_themen_anlagen (thema_id, dateiname, mime, groesse, url, erstellt_von, schritt_id) values (${id}, ${name}, 'text/uri-list', 0, ${url}, ${wer.name}, ${schritt})`;
    if (schritt) await systemEintrag(tx, id, `Link „${name}“ zum Schritt hinzugefügt`, wer, { schritt_id: schritt, sichtbarkeit: 'GETEILT' });
    return;
  }
  if (a.inhalt.length > ANLAGE_MAX) throw new BusinessError(`„${a.dateiname}“ ist zu groß (höchstens ${ANLAGE_MAX / 1024 / 1024} MB je Datei).`);
  const [s] = await tx`select coalesce(sum(groesse), 0)::bigint as g from tco.vs_themen_anlagen where thema_id = ${id}`;
  if (Number(s.g) + a.inhalt.length > THEMA_ANLAGEN_MAX) throw new BusinessError(`Die Anlagen des Themas wären zusammen größer als ${THEMA_ANLAGEN_MAX / 1024 / 1024} MB.`);
  const name = a.dateiname.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 200);
  await tx`insert into tco.vs_themen_anlagen (thema_id, dateiname, mime, groesse, inhalt, erstellt_von, schritt_id) values (${id}, ${name}, ${a.mime}, ${a.inhalt.length}, ${a.inhalt}, ${wer.name}, ${schritt})`;
  if (schritt) await systemEintrag(tx, id, `Anlage „${name}“ zum Schritt hinzugefügt`, wer, { schritt_id: schritt, sichtbarkeit: 'GETEILT' });
}

export async function themaAnlageLoeschen(tx: Db, id: number, aid: number, wer: { name: string; userId: string | null; alle: boolean }) {
  await themaFuerAenderung(tx, id, wer);
  const r = await tx`delete from tco.vs_themen_anlagen where id = ${aid} and thema_id = ${id} returning id`;
  if (!r.length) throw new BusinessError('Die Anlage gibt es nicht (mehr).', 404);
}

// ---------------------------------------------------------------- Sitzung: zuordnen und wieder parken

/** Thema als Tagesordnungspunkt in die Sitzung übernehmen (Titel, Einreicher, Beschreibung, Anlagen) */
export async function themaZuordnen(tx: Db, sitzungId: number, themaId: number, wer: string): Promise<number> {
  const [t] = await tx`select th.*, tp.status as top_status from tco.vs_themen th left join tco.vs_tops tp on tp.id = th.top_id where th.id = ${themaId} for update of th`;
  if (!t) throw new BusinessError('Das Thema gibt es nicht (mehr).', 404);
  const stand = themaStand({ abgeschlossen: !!t.abgeschlossen_am, top_status: (t.top_status as 'OFFEN' | 'ERLEDIGT' | 'VERTAGT' | null) ?? null, zusammengefuehrt: t.zusammengefuehrt_in != null });
  if (stand !== 'GEPARKT') throw new BusinessError(`„${t.titel}“ ist nicht mehr geparkt (${STAND_TEXT[stand]}).`);
  await umlaufSperre(tx, themaId, `„${t.titel}“ wird gerade im Umlauf online abgestimmt – erst den Umlauf zurückziehen, dann in die Sitzung nehmen.`);
  // vorige Zuordnung (vertagter Punkt) merken
  const [alt] = t.top_id ? await tx`select sitzung_id, coalesce(kette, id) as kette from tco.vs_tops where id = ${t.top_id}` : [];
  // Verlauf: der neue Punkt setzt die Kette des Themas fort (bzw. die des vertagten Punkts)
  const kette = t.kette != null ? Number(t.kette) : alt ? Number(alt.kette) : null;
  // zusammengeführte Themen: ihre Beschreibungen hängen am Text, ihre Anlagen kommen mit
  const teile = await tx`select id, titel, einreicher, beschreibung from tco.vs_themen where zusammengefuehrt_in = ${themaId} order by zusammengefuehrt_am, id`;
  const text = textMitTeilen((t.beschreibung as string) ?? null, teile.map((x) => ({ titel: x.titel as string, einreicher: x.einreicher as string, beschreibung: (x.beschreibung as string) ?? null })));
  const topId = await topAnlegen(tx, sitzungId, { titel: t.titel as string, verantwortlich: t.einreicher as string, text, dauer_min: t.dauer_min == null ? null : Number(t.dauer_min) }, wer, { kette });
  const themen = [themaId, ...teile.map((x) => Number(x.id))];
  // Dateien in Paperless: nur die Verknüpfung übernehmen (Issue 639); noch nicht abgelegte kommen mit Inhalt und werden über die
  // Prüfsumme demselben Paperless-Dokument zugeordnet
  for (const a of await tx`select dateiname, mime, inhalt, url, paperless_id, immich_id, art, groesse from tco.vs_themen_anlagen where thema_id = any(${themen}) order by array_position(${themen}::int[], thema_id), id`) {
    if (a.url) await linkAnlegen(tx, sitzungId, { top_id: topId, url: a.url as string, bezeichnung: a.dateiname as string }, wer);
    else await anlageAnlegen(tx, sitzungId, { top_id: topId, dateiname: a.dateiname as string, mime: a.mime as string, art: a.art === 'BILD' ? 'BILD' : null,
      ...(a.inhalt ? { inhalt: Buffer.from(a.inhalt as Uint8Array) } : a.immich_id ? { immich_id: a.immich_id as string, groesse: Number(a.groesse) }
        : { paperless_id: Number(a.paperless_id), groesse: Number(a.groesse) }) }, wer);
  }
  await tx`update tco.vs_themen set top_id = ${topId}, zuletzt_sitzung_id = ${alt ? Number(alt.sitzung_id) : (t.zuletzt_sitzung_id as number | null) ?? null},
                                    kette = (select coalesce(kette, id) from tco.vs_tops where id = ${topId}),
                                    geaendert_am = now(), geaendert_von = ${wer} where id = ${themaId}`;
  return topId;
}

/** mehrere Themen zuordnen (z. B. alle Vorschläge); bereits nicht mehr geparkte werden übersprungen */
export async function themenZuordnen(tx: Db, sitzungId: number, ids: number[], wer: string): Promise<number> {
  let n = 0;
  for (const id of ids) {
    const [t] = await tx`select th.abgeschlossen_am, th.zusammengefuehrt_in, tp.status as top_status from tco.vs_themen th left join tco.vs_tops tp on tp.id = th.top_id where th.id = ${id}`;
    if (!t || themaStand({ abgeschlossen: !!t.abgeschlossen_am, top_status: (t.top_status as 'OFFEN' | 'ERLEDIGT' | 'VERTAGT' | null) ?? null, zusammengefuehrt: t.zusammengefuehrt_in != null }) !== 'GEPARKT') continue;
    await themaZuordnen(tx, sitzungId, id, wer);
    n++;
  }
  return n;
}

/**
 * Wieder parken: Bei einer geplanten Sitzung ohne Protokoll (kein Text, keine Einträge) wird der Punkt samt kopierten Anlagen
 * entfernt, sonst als „vertagt“ markiert. Das Thema ist danach wieder geparkt (zuletzt in dieser Sitzung).
 */
export async function themaParken(tx: Db, themaId: number, wer: string): Promise<'ENTFERNT' | 'VERTAGT'> {
  const [t] = await tx`select th.id, th.top_id, tp.sitzung_id, tp.status, tp.text,
                              (select count(*) from tco.vs_eintraege x where x.top_id = tp.id)::int as eintraege, s.status as s_status
                         from tco.vs_themen th join tco.vs_tops tp on tp.id = th.top_id join tco.vs_sitzungen s on s.id = tp.sitzung_id
                        where th.id = ${themaId} for update of th`;
  if (!t) throw new BusinessError('Das Thema ist keiner Sitzung zugeordnet.');
  if (t.s_status === 'FREIGEGEBEN') throw new BusinessError('Das Protokoll ist freigegeben – das Thema kann dort nicht mehr geparkt werden.');
  if (t.status === 'ERLEDIGT') throw new BusinessError('Der Tagesordnungspunkt ist abgeschlossen – erst wieder öffnen.');
  const sid = Number(t.sitzung_id);
  const entfernen = t.s_status === 'GEPLANT' && !t.text && !Number(t.eintraege);
  // vertagt: Verknüpfung bleibt (Stand „geparkt“), damit die Folgesitzung den vertagten Punkt als Thema übernimmt statt ihn zu kopieren
  // Verlauf: die Kette bleibt am Thema, auch wenn der Punkt entfernt wird
  await tx`update tco.vs_themen set top_id = ${entfernen ? null : t.top_id}, zuletzt_sitzung_id = ${sid},
                                    kette = coalesce(kette, (select coalesce(kette, id) from tco.vs_tops where id = ${t.top_id})),
                                    geaendert_am = now(), geaendert_von = ${wer} where id = ${themaId}`;
  if (entfernen) {
    await tx`delete from tco.vs_anlagen where top_id = ${t.top_id}`;
    await tx`delete from tco.vs_tops where id = ${t.top_id}`;
  } else {
    await tx`update tco.vs_tops set status = 'VERTAGT' where id = ${t.top_id}`;
  }
  await tx`update tco.vs_sitzungen set geaendert_am = now(), geaendert_von = ${wer} where id = ${sid}`;
  return entfernen ? 'ENTFERNT' : 'VERTAGT';
}

/**
 * Beliebigen Tagesordnungspunkt in den Themenparkplatz verschieben: Gehört er schon zu einem Thema, wird dieses wieder
 * geparkt. Sonst entsteht ein Thema aus dem Punkt (Titel, Protokolltext als Beschreibung, Verantwortlicher als Einreicher,
 * Anlagen kopiert) mit Priorität und Zeitraum – und wird dann wie ein Thema geparkt (Punkt entfernt bzw. vertagt).
 */
export async function topParken(tx: Db, topId: number, e: { prioritaet: 1 | 2 | 3; von: string; bis: string }, wer: { name: string; userId: string | null }) {
  const [t] = await tx`select tp.id, tp.titel, tp.text, tp.verantwortlich, tp.status, tp.sitzung_id, coalesce(tp.kette, tp.id) as kette, s.status as s_status, th.id as thema_id
                         from tco.vs_tops tp join tco.vs_sitzungen s on s.id = tp.sitzung_id left join tco.vs_themen th on th.top_id = tp.id
                        where tp.id = ${topId} for update of tp`;
  if (!t) throw new BusinessError('Den Tagesordnungspunkt gibt es nicht (mehr).', 404);
  if (t.s_status === 'FREIGEGEBEN') throw new BusinessError('Das Protokoll ist freigegeben – der Punkt kann nicht mehr geparkt werden.');
  if (t.status === 'ERLEDIGT') throw new BusinessError('Der Tagesordnungspunkt ist abgeschlossen – erst wieder öffnen.');
  let themaId = t.thema_id == null ? null : Number(t.thema_id);
  if (!themaId) {
    zeitraumPruefen(e.von, e.bis);
    const einreicher = leer(t.verantwortlich as string | null) ?? wer.name;
    const [n] = await tx`
      insert into tco.vs_themen (titel, beschreibung, prioritaet, einreicher, einreicher_user, von, bis, top_id, kette, erstellt_von, geaendert_von)
      values (${t.titel as string}, ${leer(t.text as string | null)}, ${e.prioritaet}, ${einreicher}, ${einreicher === wer.name ? wer.userId : null},
              ${e.von}, ${e.bis}, ${topId}, ${Number(t.kette)}, ${wer.name}, ${wer.name})
      returning id`;
    themaId = Number(n.id);
    await tx`insert into tco.vs_themen_anlagen (thema_id, dateiname, mime, groesse, inhalt, url, paperless_id, immich_id, art, ablage_fehler, ablage_versuch, erstellt_von)
             select ${themaId}, dateiname, mime, groesse, inhalt, url, paperless_id, immich_id, case when art = 'BILD' then art end, ablage_fehler, ablage_versuch, coalesce(erstellt_von, ${wer.name})
               from tco.vs_anlagen where top_id = ${topId} order by id`;
  }
  const ergebnis = await themaParken(tx, themaId, wer.name);
  return { thema_id: themaId, ergebnis, neu: t.thema_id == null };
}

/** neue Sitzung mit Vorlage: vorgeschlagene Themen gleich einplanen; Rückgabe: Anzahl */
export async function vorschlaegeEinplanen(tx: Db, sitzungId: number, wer: string): Promise<number> {
  const s = await sitzungDatum(tx, sitzungId);
  if (!s) return 0;
  const rows = await tx`
    select th.id, th.prioritaet, th.bis::text as bis from tco.vs_themen th left join tco.vs_tops tp on tp.id = th.top_id
     where th.abgeschlossen_am is null and th.zusammengefuehrt_in is null and not th.nur_projekt and not th.nur_checkliste and (tp.id is null or tp.status = 'VERTAGT') and ${s.datum}::date between th.von and th.bis
       -- Thema im laufenden Umlauf: nicht einplanen (es wird gerade online entschieden)
       and not exists (select 1 from tco.vs_umlauf u where u.thema_id = th.id and u.status = 'OFFEN')`;
  const ids = rows.map((r) => ({ id: Number(r.id), prioritaet: Number(r.prioritaet), bis: r.bis as string })).sort(vorschlagOrdnung).map((r) => r.id);
  return themenZuordnen(tx, sitzungId, ids, wer);
}

/** Thema, das zu einem Tagesordnungspunkt gehört (für vertagte Punkte der Vorsitzung) */
export async function themaZuTop(db: Db, topId: number): Promise<number | null> {
  const [r] = await db`select id from tco.vs_themen where top_id = ${topId}`;
  return r ? Number(r.id) : null;
}

/** Text für Hinweise: „VS 2026/04 vom 23.11.2026“ */
export const sitzungText = (s: { nr: string; datum: string }) => `${s.nr} vom ${dat(s.datum)}`;

/** Verlauf einer Kette (alle Punkte, chronologisch – auch wenn das Thema erst in einer Sitzung war) */
async function verlaufAlle(db: Db, kette: number): Promise<VerlaufPunkt[]> {
  return (await verlaufLesen(db, [kette], { auchEinzeln: true })).get(kette) ?? [];
}
