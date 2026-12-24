/**
 * Themenparkplatz – Checklistenschritte: Ein Schritt ist die Aufgabe selbst (keine Kopie), mit Verweis auf das Thema.
 *
 *  - Verantwortlich: Vorstandsmitglied (VORSTAND), anderes Mitglied (HELFER – mit oder ohne Portalzugang) oder Externer
 *    (EXTERN – nur Name, kein Zugang). Wer zuweist, bleibt als Betreuer eingetragen (Erinnerungen bei Überschreitung).
 *  - Für jeden Verantwortlichen aus dem Mitgliederstamm wird immer ein persönlicher Link erzeugt – auch wenn er sich im
 *    Portal anmelden kann. Angemeldet ist der offizielle Weg „Meine Aufgaben“, der Link ist der Rückfallweg.
 *  - Status: offen → in Arbeit → erledigt; „entfällt“ und Wiederöffnen nur die Pflege. Jeder Wechsel von Status,
 *    Verantwortlichem und Termin steht als Systemeintrag im (unveränderlichen) Verlauf des Themas – mit Helfern geteilt.
 *  - Rechte: Schritte anlegen, ändern, löschen und Links verwalten darf der Einreicher des Themas oder wer
 *    Vorstandssitzungen pflegt (tco.vorstand:edit). Den Status setzt zusätzlich der Verantwortliche selbst.
 *
 * Reine Regeln in schritte-regeln.ts, Verlauf in anmerkungen.ts.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { addTage, dat } from '../format.js';
import { vorgaengeUmziehen } from '../projekte/umzug.js';
import type { Db } from '../verein.js';
import { mobilnummer, whatsappLink } from '../kommunikation.js';
import { cfgLesen, vorstandLesen } from './logik.js';
import { sitzungNr } from './regeln.js';
import { vertretungAktiv } from './ressort-regeln.js';
import { systemEintrag, type Wer } from './anmerkungen.js';
import {
  aenderungText, ART_TEXT, aufgabeLink, HERKUNFT_TEXT, herkunftVon, type HerkunftArt, istOffen, linkBis, neuerToken, personZumNamen, SCHRITTE_MAX, schrittFrist, statusErlaubt, STATUS_TEXT,
  vorlageTageVor, type SchrittArt, type SchrittFrist, type SchrittStatus,
} from './schritte-regeln.js';
import { heute as tagHeute } from '../../../../server/src/datum.js';
import { checklisteAnlegen, faelligAm, schrittAnlegen as clSchrittAnlegen } from '../checklisten/logik.js';
import { anlagenZurAufgabe } from '../checklisten/anlagen.js';

import { projektAus, type ProjektKurz } from './projekt-typ.js';

export interface SchrittAnlage { id: number; dateiname: string; groesse: number; url: string | null; erstellt_am: string; erstellt_von: string | null; paperless_id: number | null; ablage_fehler: string | null }
export interface Schritt {
  id: number; thema_id: number; thema_titel: string; pos: number; titel: string; beschreibung: string | null;
  art: SchrittArt; art_text: string; adrnr: string | null; verantwortlich: string; login: boolean;
  betreuer: string | null; faellig: string | null; status: SchrittStatus; status_text: string; frist: SchrittFrist;
  erledigt_am: string | null; erledigt_von: string | null;
  sitzung: { id: number; nr: string } | null; beschluss: string | null; vorlage_id: number | null;
  /** eine Aufgabenliste: Herkunft (Sitzung mit Nummer, Projekt, Checkliste, Ohne Thema, Thema), Gruppe für „nach Thema“, Ressort des Themas */
  herkunft: { art: HerkunftArt; text: string }; gruppe: string; ressort: string | null;
  anlagen: SchrittAnlage[];
  benachrichtigt_am: string | null;
  /** Projekt (Issue 692): beim Anlegen vom Thema geerbt, änderbar */
  projekt: ProjektKurz | null;
  /** Fortschritt in Prozent (erledigt/entfällt = 100) – Vorgang und Aufgabe sind dasselbe (Issue 692) */
  fertig: number;
  /** liegt am Projektthema (nur im Projekt angelegt, nicht im Themenparkplatz) */
  nur_projekt: boolean;
  /** liegt an einem Checklistenthema (nur aus einer Checkliste entstanden, nicht im Themenparkplatz – Issue 713) */
  nur_checkliste: boolean;
  /** Herkunft aus einer Checkliste: die Checkliste und – wenn für einen Termin angelegt – der Bezug (der Haken dort folgt der Aufgabe) */
  checkliste: { id: number; titel: string; bezug_id: number | null } | null;
  /** Plan/Ist im Projekt (Issue 692, Stufe 3): Planstunden aus dem Ressourcenplan, bestätigte Stunden – nur mit Projekt */
  stunden: { plan: number; ist: number } | null;
  /** geschätzter Aufwand in Stunden für die Kapazitätsplanung (leer = Pauschale; mit Ressourcenplan zählt der Plan) */
  aufwand: number | null;
  /** nur für die Pflege: persönlicher Link, gültig bis, WhatsApp-Link mit Text, E-Mail-Adresse vorhanden */
  link?: string | null; link_bis?: string | null; whatsapp?: string | null; email?: boolean;
  /** Antworten zum Schritt (ohne Systemeinträge) und davon neu seit dem letzten Öffnen durch den Leser (mitZaehlern) */
  antworten?: number; neu?: number;
}
export interface Person { adrnr: string; name: string; login: boolean; rolle?: string | null }
export interface SchrittEingabe {
  titel: string; beschreibung?: string | null; faellig?: string | null;
  /** Mitglied (Vorstand oder Helfer) – oder extern mit Name */
  adrnr?: string | null; extern?: string | null;
  /** Projekt: undefined = vom Thema erben (anlegen) bzw. unverändert (ändern), null = ohne */
  projekt_id?: number | null;
  /** geschätzter Aufwand in Stunden: undefined = unverändert, null = keine Schätzung */
  aufwand_std?: number | null;
}

const leer = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
const zeit = (z: unknown) => (z ? new Date(z as string).toISOString() : null);
const nameAus = (m: { nachname?: unknown; vorname?: unknown }) => [m.nachname, m.vorname].filter((x) => x && String(x).trim()).join(', ');

// ---------------------------------------------------------------- Personen

/** Vorstand (aus der Vorstandsgruppe) und Helfer (Mitglieder mit Zugang und dem Recht „Helfer“) zur Auswahl */
export async function personenLesen(db: Db): Promise<{ vorstand: Person[]; helfer: Person[] }> {
  const cfg = await cfgLesen(db);
  const vs = await vorstandLesen(db, cfg.gruppe_id);
  const logins = new Set((await db`select adrnr from tco.mitglied_benutzer where adrnr = any(${vs.map((v) => v.adrnr)})`).map((r) => r.adrnr as string));
  const vorstand = vs.map((v) => ({ adrnr: v.adrnr, name: v.name, rolle: v.rolle, login: logins.has(v.adrnr) }));
  const rows = await db`
    select distinct m.adrnr, m.vorname, m.nachname
      from core.users u
      join tco.mitglied_benutzer mb on mb.benutzer_id = u.id
      join tco.mitglieder m on m.adrnr = mb.adrnr
      join core.user_roles ur on ur.user_id = u.id
      join core.roles r on r.id = ur.role_id
      join core.role_permissions rp on rp.role_id = r.id
     where u.active and not core.rolle_inaktiv(r.inaktiv_von, r.inaktiv_bis) and rp.permission = 'tco.vorstand:helfer'
       and (m.austritt is null or m.austritt >= current_date)`;
  const helfer = rows.filter((r) => !vorstand.some((v) => v.adrnr === r.adrnr))
    .map((r) => ({ adrnr: r.adrnr as string, name: nameAus(r), login: true })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return { vorstand, helfer };
}

/** weitere Mitglieder (Helfer ohne Portalzugang, „per Link“): Suche im Namen, nur aktive */
export async function mitgliederSuchen(db: Db, q: string): Promise<Person[]> {
  const s = q.trim();
  if (s.length < 2) return [];
  const muster = `%${s.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const rows = await db`
    select m.adrnr, m.vorname, m.nachname, exists (select 1 from tco.mitglied_benutzer mb where mb.adrnr = m.adrnr) as login
      from tco.mitglieder m
     where (m.austritt is null or m.austritt >= current_date)
       and (coalesce(m.nachname, '') || ', ' || coalesce(m.vorname, '') ilike ${muster} or coalesce(m.vorname, '') || ' ' || coalesce(m.nachname, '') ilike ${muster})
     order by m.nachname, m.vorname limit 20`;
  return rows.map((r) => ({ adrnr: r.adrnr as string, name: nameAus(r), login: !!r.login }));
}

/** Verantwortlichen aus der Eingabe bestimmen – Name immer aus dem Mitgliederstamm, Art aus der Vorstandsgruppe */
async function verantwortlicher(tx: Db, e: SchrittEingabe): Promise<{ art: SchrittArt; adrnr: string | null; name: string }> {
  if (e.adrnr) {
    const [m] = await tx`select adrnr, vorname, nachname, austritt from tco.mitglieder where adrnr = ${e.adrnr}`;
    if (!m) throw new BusinessError('Das Mitglied gibt es nicht.');
    if (m.austritt && String(m.austritt) < tagHeute()) throw new BusinessError(`${nameAus(m)} ist ausgetreten.`);
    const cfg = await cfgLesen(tx);
    const vorstand = (await vorstandLesen(tx, cfg.gruppe_id)).some((v) => v.adrnr === e.adrnr);
    return { art: vorstand ? 'VORSTAND' : 'HELFER', adrnr: e.adrnr, name: nameAus(m) || e.adrnr };
  }
  const name = leer(e.extern)?.replace(/\s+/g, ' ').slice(0, 120);
  if (!name) throw new BusinessError('Bitte einen Verantwortlichen wählen – Vorstand, Helfer oder extern mit Namen.');
  return { art: 'EXTERN', adrnr: null, name };
}

// ---------------------------------------------------------------- lesen

const SCHRITT_SQL = (db: Db) => db`
  s.*, th.titel as thema_titel, th.nur_projekt, th.nur_checkliste, cl.id as cl_id, cl.titel as cl_titel,
  case when s.projekt_id is not null then (select coalesce(sum(a.personen * a.stunden), 0) from tco.hh_projekt_arbeit a where a.vorgang_id = s.id)::float8 end as plan_std,
  case when s.projekt_id is not null then (select coalesce(sum(z.stunden), 0) from tco.hh_projekt_zeit z where z.vorgang_id = s.id and z.status = 'BESTAETIGT')::float8 end as ist_std, vs.jahr as s_jahr, vs.lfd as s_lfd, vs.reihe as s_reihe, e.nr_jahr, e.nr_lfd,
  exists (select 1 from tco.mitglied_benutzer mb where mb.adrnr = s.adrnr) as login,
  pj.id as pj_id, pj.projektnr as pj_nr, pj.bezeichnung as pj_bez, pj.status as pj_status, rs.name as ressort_name`;
const SCHRITT_FROM = (db: Db) => db`
  tco.vs_schritte s join tco.vs_themen th on th.id = s.thema_id
  left join tco.vs_sitzungen vs on vs.id = s.sitzung_id left join tco.vs_eintraege e on e.id = s.eintrag_id
  left join tco.hh_projekt pj on pj.id = s.projekt_id
  left join tco.cl_checklisten cl on cl.id = coalesce(s.vorlage_id, th.checkliste_id)
  left join tco.vs_ressorts rs on rs.id = th.ressort_id`;

function schrittAus(r: Record<string, unknown>, stichtag: string, anlagen: SchrittAnlage[]): Schritt {
  const status = r.status as SchrittStatus;
  const faellig = (r.faellig as string) ?? null;
  return {
    id: Number(r.id), thema_id: Number(r.thema_id), thema_titel: r.thema_titel as string, pos: Number(r.pos), titel: r.titel as string,
    beschreibung: (r.beschreibung as string) ?? null, art: r.art as SchrittArt, art_text: ART_TEXT[r.art as SchrittArt], adrnr: (r.adrnr as string) ?? null,
    verantwortlich: r.verantwortlich as string, login: !!r.login, betreuer: (r.betreuer as string) ?? null, faellig, status,
    status_text: STATUS_TEXT[status], frist: schrittFrist({ status, faellig }, stichtag), erledigt_am: zeit(r.erledigt_am), erledigt_von: (r.erledigt_von as string) ?? null,
    sitzung: r.sitzung_id ? { id: Number(r.sitzung_id), nr: sitzungNr(Number(r.s_jahr), Number(r.s_lfd), r.s_reihe as string) } : null,
    beschluss: r.nr_jahr ? `${r.nr_jahr}/${String(r.nr_lfd).padStart(2, '0')}` : null, vorlage_id: r.vorlage_id == null ? null : Number(r.vorlage_id),
    anlagen, benachrichtigt_am: zeit(r.benachrichtigt_am), projekt: projektAus(r),
    fertig: istOffen(status) ? Math.min(Number(r.fertig ?? 0), 99) : 100, nur_projekt: !!r.nur_projekt, nur_checkliste: !!r.nur_checkliste,
    checkliste: r.cl_id == null ? null : { id: Number(r.cl_id), titel: r.cl_titel as string, bezug_id: r.cl_bezug_id == null ? null : Number(r.cl_bezug_id) },
    herkunft: ((a) => ({ art: a, text: a === 'SITZUNG' ? sitzungNr(Number(r.s_jahr), Number(r.s_lfd), r.s_reihe as string) : HERKUNFT_TEXT[a] }))(
      herkunftVon({ sitzung: !!r.sitzung_id, nur_projekt: !!r.nur_projekt, nur_checkliste: !!r.nur_checkliste, checkliste: r.cl_id != null })),
    gruppe: r.nur_checkliste && r.cl_id == null ? HERKUNFT_TEXT.FREI : (r.thema_titel as string),
    ressort: (r.ressort_name as string) ?? null,
    stunden: r.plan_std == null ? null : { plan: Number(r.plan_std), ist: Number(r.ist_std ?? 0) },
    aufwand: r.aufwand_std == null ? null : Number(r.aufwand_std),
  };
}

async function schrittAnlagen(db: Db, ids: number[]): Promise<Map<number, SchrittAnlage[]>> {
  const m = new Map<number, SchrittAnlage[]>();
  if (!ids.length) return m;
  for (const a of await db`select id, schritt_id, dateiname, groesse, url, erstellt_am, erstellt_von, paperless_id, ablage_fehler from tco.vs_themen_anlagen where schritt_id = any(${ids}) order by id`) {
    const k = Number(a.schritt_id);
    m.set(k, [...(m.get(k) ?? []), { id: Number(a.id), dateiname: a.dateiname as string, groesse: Number(a.groesse), url: (a.url as string) ?? null,
      erstellt_am: zeit(a.erstellt_am)!, erstellt_von: (a.erstellt_von as string) ?? null,
      paperless_id: a.paperless_id == null ? null : Number(a.paperless_id), ablage_fehler: (a.ablage_fehler as string) ?? null }]);
  }
  return m;
}

export interface SchrittFilter {
  themaIds?: number[]; ids?: number[]; adrnr?: string; offen?: boolean; stichtag: string;
  /** mit themaIds: dazu die Aufgaben der Projekte dieser Themen (Issue 692), sortiert nach Fälligkeit */
  mitProjekt?: boolean;
  /** Aufgaben der Themen dieses Ressorts (Sicht „Mein Ressort“) */
  ressortId?: number;
}

export async function schritteLesen(db: Db, f: SchrittFilter): Promise<Schritt[]> {
  const rows = await db`
    select ${SCHRITT_SQL(db)} from ${SCHRITT_FROM(db)}
     where (${f.themaIds ?? null}::int[] is null or s.thema_id = any(${f.themaIds ?? null}::int[])
            or (${!!f.mitProjekt}::boolean and s.projekt_id in (select x.projekt_id from tco.vs_themen x where x.id = any(${f.themaIds ?? null}::int[]) and x.projekt_id is not null)))
       and (${f.ids ?? null}::int[] is null or s.id = any(${f.ids ?? null}::int[]))
       and (${f.adrnr ?? null}::text is null or s.adrnr = ${f.adrnr ?? null}::text)
       and (${f.ressortId ?? null}::int is null or th.ressort_id = ${f.ressortId ?? null}::int)
       and (not ${!!f.offen}::boolean or s.status in ('OFFEN', 'IN_ARBEIT'))
     order by ${f.themaIds && f.mitProjekt ? db`(s.status not in ('OFFEN', 'IN_ARBEIT')), s.faellig nulls last, s.thema_id, s.pos, s.id`
       : f.themaIds ? db`s.thema_id, s.pos, s.id` : db`(s.status not in ('OFFEN', 'IN_ARBEIT')), s.faellig nulls last, s.thema_id, s.pos, s.id`}`;
  const anl = await schrittAnlagen(db, rows.map((r) => Number(r.id)));
  return rows.map((r) => schrittAus(r, f.stichtag, anl.get(Number(r.id)) ?? []));
}

/** Ohne „gelesen“-Zeile gilt der Einführungstag (Issue 643) als gelesen – ältere Anmerkungen sind nicht „neu“ */
export const GELESEN_AB = '2026-12-11T00:00:00Z';

/**
 * Zähler je Schritt: Antworten (Notizen und Korrekturen, ohne Systemeinträge und Rücknahmen) und davon neu – von anderen
 * geschrieben nach dem letzten Öffnen des Lesers. nurGeteilt: Helfer zählen nur, was sie sehen dürfen.
 */
export async function mitZaehlern(db: Db, l: Schritt[], o: { userId: string | null; nurGeteilt: boolean }): Promise<Schritt[]> {
  if (!l.length) return l;
  const rows = await db`
    select a.schritt_id, count(*)::int as antworten,
           count(*) filter (where (${o.userId}::uuid is null or a.erstellt_von_user is distinct from ${o.userId}::uuid)
                              and a.erstellt_am > coalesce(g.gelesen_am, ${GELESEN_AB}::timestamptz))::int as neu
      from tco.vs_anmerkungen a
      left join tco.vs_schritte_gelesen g on g.schritt_id = a.schritt_id and g.user_id = ${o.userId}::uuid
     where a.schritt_id = any(${l.map((s) => s.id)}) and a.art in ('NOTIZ', 'KORREKTUR')
       and (not ${o.nurGeteilt}::boolean or a.sichtbarkeit = 'GETEILT')
     group by a.schritt_id`;
  const m = new Map(rows.map((r) => [Number(r.schritt_id), { antworten: Number(r.antworten), neu: o.userId ? Number(r.neu) : 0 }]));
  return l.map((s) => ({ ...s, antworten: m.get(s.id)?.antworten ?? 0, neu: m.get(s.id)?.neu ?? 0 }));
}

/** bisher gelesen bis (für die Markierung „neu“) – ohne Eintrag der Einführungstag */
export async function gelesenBis(db: Db, schrittId: number, userId: string | null | undefined): Promise<string> {
  if (!userId) return GELESEN_AB;
  const [g] = await db`select gelesen_am from tco.vs_schritte_gelesen where schritt_id = ${schrittId} and user_id = ${userId}::uuid`;
  return g ? zeit(g.gelesen_am)! : GELESEN_AB;
}

/** Schritt im Portal angesehen: ab jetzt ist nichts mehr „neu“ für diesen Benutzer (eigener Aufruf, das Lesen ändert nichts) */
export async function gelesenSetzen(db: Db, schrittId: number, userId: string | null | undefined): Promise<void> {
  if (!userId) return;
  await db`insert into tco.vs_schritte_gelesen (schritt_id, user_id) values (${schrittId}, ${userId}::uuid)
           on conflict (schritt_id, user_id) do update set gelesen_am = now()`;
}

/** Pflege: persönlicher Link, WhatsApp und E-Mail zusätzlich (nur wer Schritte des Themas verwalten darf) */
export async function mitLinks(db: Db, l: Schritt[], portal: string, heute: string): Promise<Schritt[]> {
  if (!l.length) return l;
  const rows = await db`
    select s.id, s.token, s.token_bis::text as token_bis, m.email, m.telefon
      from tco.vs_schritte s left join tco.mitglieder m on m.adrnr = s.adrnr where s.id = any(${l.map((s) => s.id)})`;
  const m = new Map(rows.map((r) => [Number(r.id), r]));
  return l.map((s) => {
    const r = m.get(s.id);
    const link = r?.token && portal ? aufgabeLink(portal, r.token as string) : null;
    const gueltig = !!link && !!r?.token_bis && (r.token_bis as string) >= heute;
    const mobil = mobilnummer(r?.telefon as string | null);
    const text = link ? `Hallo ${s.verantwortlich.split(',').pop()?.trim() || ''}, für dich gibt es eine Aufgabe im Verein: „${s.titel}“${s.faellig ? ` bis ${dat(s.faellig)}` : ''}. Hier kannst du sie ansehen und erledigt melden: ${link}` : '';
    return { ...s, link: gueltig ? link : null, link_bis: (r?.token_bis as string) ?? null, whatsapp: gueltig && mobil ? whatsappLink(mobil, text) : null, email: !!(r?.email as string | null)?.trim() };
  });
}

/** Fortschritt je Thema (für die Liste des Parkplatzes) */
export async function fortschrittJeThema(db: Db, ids: number[], stichtag: string): Promise<Map<number, { gesamt: number; erledigt: number; offen: number; ueberfaellig: number }>> {
  const m = new Map<number, { gesamt: number; erledigt: number; offen: number; ueberfaellig: number }>();
  if (!ids.length) return m;
  for (const r of await db`
    select thema_id, count(*) filter (where status <> 'ENTFAELLT')::int as gesamt, count(*) filter (where status = 'ERLEDIGT')::int as erledigt,
           count(*) filter (where status in ('OFFEN', 'IN_ARBEIT'))::int as offen,
           count(*) filter (where status in ('OFFEN', 'IN_ARBEIT') and faellig < ${stichtag}::date)::int as ueberfaellig
      from tco.vs_schritte where thema_id = any(${ids}) group by thema_id`) {
    m.set(Number(r.thema_id), { gesamt: r.gesamt as number, erledigt: r.erledigt as number, offen: r.offen as number, ueberfaellig: r.ueberfaellig as number });
  }
  return m;
}

/** offene Schritte insgesamt (Kennzahl der Übersicht) */
export async function offeneZaehlen(db: Db, stichtag: string): Promise<{ offen: number; ueberfaellig: number }> {
  const [r] = await db`select count(*)::int as offen, count(*) filter (where faellig < ${stichtag}::date)::int as ueberfaellig
                         from tco.vs_schritte sc where status in ('OFFEN', 'IN_ARBEIT')
                          -- Aufgaben aus einer Protokollzeile zählen schon bei den Aufgaben der Sitzung (aufgaben_offen)
                          and not exists (select 1 from tco.vs_eintraege x where x.id = sc.eintrag_id and x.art = 'AUFGABE')`;
  return { offen: Number(r.offen), ueberfaellig: Number(r.ueberfaellig) };
}

// ---------------------------------------------------------------- Rechte

export interface Zugriff { name: string; userId: string | null; alle: boolean }

/** Thema für Änderungen an seinen Schritten: Einreicher oder Pflege; abgeschlossene Themen nur nach Wiederöffnen */
export async function themaFuerSchritte(tx: Db, themaId: number, z: Zugriff, o: { auchAbgeschlossen?: boolean } = {}) {
  const [t] = await tx`select id, titel, einreicher, einreicher_user, bis::text as bis, abgeschlossen_am, ressort_id from tco.vs_themen where id = ${themaId} for update`;
  if (!t) throw new BusinessError('Das Thema gibt es nicht (mehr).', 404);
  if (!z.alle && (!z.userId || t.einreicher_user !== z.userId)) throw new BusinessError('Aufgaben verwaltet der Einreicher des Themas oder wer Vorstandssitzungen pflegt.', 403);
  if (t.abgeschlossen_am && !o.auchAbgeschlossen) throw new BusinessError('Das Thema ist abgeschlossen – erst wieder parken.');
  return t;
}

async function schrittFuerAenderung(tx: Db, id: number) {
  const [s] = await tx`select * from tco.vs_schritte where id = ${id} for update`;
  if (!s) throw new BusinessError('Die Aufgabe gibt es nicht (mehr).', 404);
  return s;
}

/** Darf der Benutzer Schritte dieses Themas verwalten? (ohne Ausnahme, für die Anzeige) */
export async function darfSchritte(db: Db, themaId: number, z: Zugriff): Promise<boolean> {
  if (z.alle) return true;
  const [t] = await db`select einreicher_user from tco.vs_themen where id = ${themaId}`;
  return !!t && !!z.userId && t.einreicher_user === z.userId;
}

// ---------------------------------------------------------------- ändern

/** Projekt einer neuen bzw. geänderten Aufgabe: angegeben (geprüft) oder das des Themas */
async function projektFuerSchritt(tx: Db, themaId: number, projektId: number | null | undefined): Promise<number | null> {
  if (projektId === undefined) {
    const [t] = await tx`select projekt_id from tco.vs_themen where id = ${themaId}`;
    return t?.projekt_id == null ? null : Number(t.projekt_id);
  }
  if (projektId === null) return null;
  const [p] = await tx`select 1 from tco.hh_projekt where id = ${projektId}`;
  if (!p) throw new BusinessError('Das Projekt gibt es nicht (mehr).', 404);
  return projektId;
}

function terminPruefen(faellig: string | null | undefined) {
  if (faellig && !/^\d{4}-\d{2}-\d{2}$/.test(faellig)) throw new BusinessError('Termin im Format JJJJ-MM-TT.');
}

export async function schrittAnlegen(tx: Db, themaId: number, e: SchrittEingabe, z: Zugriff, heute: string,
  o: { sitzung_id?: number | null; eintrag_id?: number | null; vorlage_id?: number | null; cl_schritt_id?: number | null; cl_bezug_id?: number | null } = {}): Promise<number> {
  await themaFuerSchritte(tx, themaId, z);
  terminPruefen(e.faellig);
  const titel = leer(e.titel);
  if (!titel) throw new BusinessError('Bitte die Aufgabe benennen.');
  const [n] = await tx`select count(*)::int as n, coalesce(max(pos), 0)::int as pos,
                              (select nur_projekt or cl_bezug_id is not null from tco.vs_themen where id = ${themaId}) as nur_projekt
                         from tco.vs_schritte where thema_id = ${themaId}`;
  // am Projektthema gilt die Grenze der Projektplanung (300 Vorgänge), nicht die der Checkliste
  if (!n.nur_projekt && Number(n.n) >= SCHRITTE_MAX) throw new BusinessError(`Höchstens ${SCHRITTE_MAX} Aufgaben je Thema.`);
  const v = await verantwortlicher(tx, e);
  const token = v.adrnr ? neuerToken() : null;
  const projekt = await projektFuerSchritt(tx, themaId, e.projekt_id);
  const [r] = await tx`
    insert into tco.vs_schritte (thema_id, pos, titel, beschreibung, art, adrnr, verantwortlich, betreuer, betreuer_user, faellig,
                                 sitzung_id, eintrag_id, vorlage_id, cl_schritt_id, cl_bezug_id, token, token_bis, projekt_id, aufwand_std, erstellt_von, geaendert_von)
    values (${themaId}, ${Number(n.pos) + 1}, ${titel.slice(0, 200)}, ${leer(e.beschreibung)}, ${v.art}, ${v.adrnr}, ${v.name}, ${z.name}, ${z.userId},
            ${e.faellig || null}, ${o.sitzung_id ?? null}, ${o.eintrag_id ?? null}, ${o.vorlage_id ?? null},
            ${o.cl_schritt_id ?? null}, ${o.cl_bezug_id ?? null}, ${token}, ${token ? linkBis(e.faellig || null, heute) : null}, ${projekt}, ${e.aufwand_std ?? null}, ${z.name}, ${z.name})
    returning id`;
  const id = Number(r.id);
  // zum Thema (nicht zum Schritt): ein frisch angelegter Schritt lässt sich so noch löschen – auch das steht dann im Verlauf
  await systemEintrag(tx, themaId, `Aufgabe „${titel}“ angelegt – verantwortlich: ${v.name} (${ART_TEXT[v.art]})${e.faellig ? `, bis ${dat(e.faellig)}` : ''}`, z);
  await tx`update tco.vs_themen set geaendert_am = now(), geaendert_von = ${z.name} where id = ${themaId}`;
  return id;
}

/** Schritt ändern. Neuer Verantwortlicher: neuer Link (der alte gilt nicht mehr), Benachrichtigung wieder offen. */
export async function schrittAendern(tx: Db, id: number, e: SchrittEingabe, z: Zugriff, heute: string): Promise<{ neuerVerantwortlicher: boolean }> {
  const alt = await schrittFuerAenderung(tx, id);
  await themaFuerSchritte(tx, Number(alt.thema_id), z);
  terminPruefen(e.faellig);
  const titel = leer(e.titel);
  if (!titel) throw new BusinessError('Bitte die Aufgabe benennen.');
  const v = await verantwortlicher(tx, e);
  const wechsel = v.adrnr !== alt.adrnr || (v.adrnr === null && v.name !== alt.verantwortlich);
  const faellig = e.faellig || null;
  const token = wechsel ? (v.adrnr ? neuerToken() : null) : (alt.token as string | null);
  await tx`update tco.vs_schritte set titel = ${titel.slice(0, 200)}, beschreibung = ${leer(e.beschreibung)}, art = ${v.art}, adrnr = ${v.adrnr}, verantwortlich = ${v.name},
                                      faellig = ${faellig}, token = ${token}, token_bis = ${token ? linkBis(faellig, heute) : null},
                                      benachrichtigt_am = ${wechsel ? null : alt.benachrichtigt_am}, erinnert_am = ${wechsel || faellig !== alt.faellig ? null : alt.erinnert_am},
                                      betreuer = ${wechsel ? z.name : alt.betreuer}, betreuer_user = ${wechsel ? z.userId : alt.betreuer_user},
                                      geaendert_am = now(), geaendert_von = ${z.name}
            where id = ${id}`;
  if (e.aufwand_std !== undefined) await tx`update tco.vs_schritte set aufwand_std = ${e.aufwand_std} where id = ${id} and aufwand_std is distinct from ${e.aufwand_std}`;
  if (e.projekt_id !== undefined) {
    const projekt = await projektFuerSchritt(tx, Number(alt.thema_id), e.projekt_id);
    if (projekt !== (alt.projekt_id == null ? null : Number(alt.projekt_id))) {
      await tx`update tco.vs_schritte set projekt_id = ${projekt} where id = ${id}`;
      await vorgaengeUmziehen(tx, [id], projekt);
    }
  }
  const text = aenderungText(titel, { titel: alt.titel, verantwortlich: alt.verantwortlich, faellig: alt.faellig ?? null, status: alt.status },
    { titel, verantwortlich: v.name, faellig, status: alt.status });
  if (text) await systemEintrag(tx, Number(alt.thema_id), text, z, { schritt_id: id, sichtbarkeit: 'GETEILT' });
  return { neuerVerantwortlicher: wechsel };
}

/**
 * Status setzen. rolle PFLEGE: Einreicher/Pflege (geprüft vom Aufrufer über themaFuerSchritte), VERANTWORTLICH: der
 * Verantwortliche selbst (Portal oder Link, geprüft vom Aufrufer).
 */
export async function statusSetzen(tx: Db, id: number, status: SchrittStatus, wer: Wer, rolle: 'PFLEGE' | 'VERANTWORTLICH', weg: 'PORTAL' | 'LINK' = 'PORTAL') {
  const s = await schrittFuerAenderung(tx, id);
  if (!statusErlaubt(s.status as SchrittStatus, status, rolle)) {
    throw new BusinessError(s.status === status ? `Die Aufgabe ist schon „${STATUS_TEXT[status]}“.`
      : `Von „${STATUS_TEXT[s.status as SchrittStatus]}“ nach „${STATUS_TEXT[status]}“ – das darf nur der Einreicher des Themas oder wer Vorstandssitzungen pflegt.`, 403);
  }
  const [t] = await tx`select abgeschlossen_am, exists (select 1 from tco.vs_umlauf u where u.folge_schritt_id = ${id}) as umlauf_folge from tco.vs_themen where id = ${s.thema_id}`;
  // Folgeaufgabe eines angenommenen Umlaufbeschlusses: das Thema ist damit abgeschlossen, die Aufgabe bleibt abzuhaken (umlauf.ts)
  if (t?.abgeschlossen_am && !t.umlauf_folge) throw new BusinessError('Das Thema ist abgeschlossen.');
  const fertig = !istOffen(status);
  // Fortschritt folgt dem Status (Vorgang = Aufgabe): erledigt 100 %, wieder offen 0 %, in Arbeit höchstens 99 %
  const prozent = status === 'ERLEDIGT' ? 100 : status === 'OFFEN' ? 0 : status === 'IN_ARBEIT' ? Math.min(Number(s.fertig ?? 0), 99) : Number(s.fertig ?? 0);
  await tx`update tco.vs_schritte set status = ${status}, erledigt_am = ${fertig ? new Date() : null}, erledigt_von = ${fertig ? wer.name : null},
                                      fertig = ${prozent}, geaendert_am = now(), geaendert_von = ${wer.name} where id = ${id}`;
  await systemEintrag(tx, Number(s.thema_id), `Aufgabe „${s.titel}“: ${STATUS_TEXT[s.status as SchrittStatus]} → ${STATUS_TEXT[status]}`, wer,
    { schritt_id: id, sichtbarkeit: 'GETEILT', weg });
  // Aufgabe aus einer Protokollzeile (protokoll-aufgabe.ts): der Haken im Protokoll folgt der Aufgabe – auch nach der Freigabe
  if (s.eintrag_id) {
    await tx`update tco.vs_eintraege set erledigt_am = ${status === 'ERLEDIGT' ? new Date() : null}, erledigt_von = ${status === 'ERLEDIGT' ? wer.name : null}
              where id = ${s.eintrag_id} and art = 'AUFGABE' and (erledigt_am is not null) <> ${status === 'ERLEDIGT'}`;
  }
  // Aufgabe aus einem Checklistenpunkt für einen Termin (Issue 713): der Haken in der Checkliste folgt der Aufgabe
  if (s.cl_schritt_id && s.cl_bezug_id) {
    if (status === 'ERLEDIGT') {
      await tx`insert into tco.cl_erledigt (bezug_id, schritt_id, erledigt_von, notiz) values (${s.cl_bezug_id}, ${s.cl_schritt_id}, ${wer.name}, 'über die Aufgabe erledigt')
               on conflict (bezug_id, schritt_id) do nothing`;
    } else if (s.status === 'ERLEDIGT' && istOffen(status)) {
      await tx`delete from tco.cl_erledigt where bezug_id = ${s.cl_bezug_id} and schritt_id = ${s.cl_schritt_id}`;
    }
  }
  return { thema_id: Number(s.thema_id), titel: s.titel as string, betreuer_user: (s.betreuer_user as string) ?? null, verantwortlich: s.verantwortlich as string };
}

/**
 * Löschen nur, solange am Schritt noch nichts hängt (kein Verlauf, keine Anlage, nicht benachrichtigt, noch offen) –
 * sonst „entfällt“. Das Löschen selbst steht im Verlauf des Themas.
 */
export async function schrittLoeschen(tx: Db, id: number, z: Zugriff) {
  const s = await schrittFuerAenderung(tx, id);
  await themaFuerSchritte(tx, Number(s.thema_id), z);
  const [a] = await tx`select (select count(*) from tco.vs_anmerkungen where schritt_id = ${id})::int as notizen,
                              (select count(*) from tco.vs_themen_anlagen where schritt_id = ${id})::int as anlagen`;
  if (Number(a.notizen) || Number(a.anlagen) || s.status !== 'OFFEN' || s.benachrichtigt_am) {
    throw new BusinessError('Zur Aufgabe gibt es schon Verlauf, Anlagen oder eine Benachrichtigung – statt löschen bitte auf „entfällt“ setzen.');
  }
  await tx`delete from tco.vs_schritte where id = ${id}`;
  await systemEintrag(tx, Number(s.thema_id), `Aufgabe „${s.titel}“ (${s.verantwortlich}) gelöscht`, z);
}

/** neuen Link erzeugen (der alte gilt nicht mehr) */
export async function linkErneuern(tx: Db, id: number, z: Zugriff, heute: string) {
  const s = await schrittFuerAenderung(tx, id);
  await themaFuerSchritte(tx, Number(s.thema_id), z);
  if (!s.adrnr) throw new BusinessError('Externe bekommen keinen Link – bitte ein Mitglied als Verantwortlichen wählen.');
  await tx`update tco.vs_schritte set token = ${neuerToken()}, token_bis = ${linkBis((s.faellig as string) ?? null, heute)} where id = ${id}`;
  await systemEintrag(tx, Number(s.thema_id), `Aufgabe „${s.titel}“: neuer Link für ${s.verantwortlich} erzeugt (der bisherige gilt nicht mehr)`, z, { schritt_id: id });
}

/** offene Schritte eines Themas beim Abschließen auf „entfällt“ setzen (mit Systemeintrag je Schritt) */
export async function offeneEntfallen(tx: Db, themaId: number, wer: Wer): Promise<number> {
  const offen = await tx`select id from tco.vs_schritte where thema_id = ${themaId} and status in ('OFFEN', 'IN_ARBEIT') order by pos, id`;
  for (const s of offen) await statusSetzen(tx, Number(s.id), 'ENTFAELLT', wer, 'PFLEGE');
  return offen.length;
}

export async function offeneAnzahl(db: Db, themaId: number): Promise<number> {
  const [r] = await db`select count(*)::int as n from tco.vs_schritte where thema_id = ${themaId} and status in ('OFFEN', 'IN_ARBEIT')`;
  return Number(r.n);
}

// ---------------------------------------------------------------- Vorlage, Beschluss

/** Checklisten als Vorlage (nur die Schritte ohne Unterschritte zählen) */
export async function vorlagenLesen(db: Db) {
  const rows = await db`
    select c.id, c.titel, k.name as kategorie, c.verantwortlich,
           (select count(*) from tco.cl_schritte s where s.checkliste_id = c.id and not exists (select 1 from tco.cl_schritte u where u.parent_id = s.id))::int as schritte
      from tco.cl_checklisten c left join tco.cl_kategorien k on k.id = c.kategorie_id
     order by lower(c.titel), c.id`;
  return rows.map((r) => ({ id: Number(r.id), titel: r.titel as string, kategorie: (r.kategorie as string) ?? null, verantwortlich: (r.verantwortlich as string) ?? null, schritte: Number(r.schritte) }));
}

export interface VorlageOptionen {
  /** nur dieser Punkt: ein Punkt ohne Unterpunkte wird ein Schritt, bei einem Knoten werden es seine Unterpunkte (Issue 713) */
  punkt_id?: number | null;
  /** für diesen Termin der Checkliste: die Aufgaben halten den Haken dort aktuell; schon erledigte oder vorhandene Punkte werden übersprungen */
  bezug_id?: number | null;
  /** nur diese Punkte (ohne Unterpunkte) – für den Job, der einzelne fällige Punkte anlegt */
  nur?: number[];
  /** ohne die Sammelzeile im Verlauf (der Aufrufer schreibt eine eigene) */
  still?: boolean;
  /** verantwortlich, wenn weder Punkt noch Checkliste jemanden nennen (vor Ressort und Einreicher) */
  ersatz_adrnr?: string | null;
}

/**
 * Schritte aus einer Checkliste übernehmen: jeder Schritt ohne Unterschritte wird ein Schritt des Themas – die ganze
 * Checkliste oder nur ein Punkt bzw. Knoten (o.punkt_id). Texte, Dokumente und Links des Punkts gehen mit (Verknüpfung,
 * keine Kopie der Datei). Termin relativ zum Zieldatum (Standard: „spätestens bis“ des Themas) bzw. das feste Datum der
 * Vorlage. Verantwortlich: der Name aus der Vorlage, wenn er im Vorstand oder bei den Helfern vorkommt, sonst der
 * Einreicher bzw. – ist auch der nicht zuzuordnen – extern mit dem Namen aus der Vorlage. Rückgabe: die neuen Schritte.
 */
export async function vorlageUebernehmen(tx: Db, themaId: number, checklisteId: number, ziel: string | null, z: Zugriff, heute: string, o: VorlageOptionen = {}): Promise<number[]> {
  const t = await themaFuerSchritte(tx, themaId, z);
  const [c] = await tx`select id, titel, verantwortlich, jaehrlich, ressort_id from tco.cl_checklisten where id = ${checklisteId}`;
  if (!c) throw new BusinessError('Die Checkliste gibt es nicht (mehr).', 404);
  let punkt: string | null = null;
  if (o.punkt_id) {
    const [p] = await tx`select titel from tco.cl_schritte where id = ${o.punkt_id} and checkliste_id = ${checklisteId}`;
    if (!p) throw new BusinessError('Den Punkt gibt es in dieser Checkliste nicht (mehr).', 404);
    punkt = p.titel as string;
  }
  if (o.bezug_id) {
    const [b] = await tx`select 1 from tco.cl_bezuege where id = ${o.bezug_id} and checkliste_id = ${checklisteId}`;
    if (!b) throw new BusinessError('Der Termin gehört nicht zu dieser Checkliste.');
  }
  // Blätter in Baumreihenfolge (pfad = Positionen von der Wurzel); mit punkt_id nur der Teilbaum darunter
  const schritte = await tx`
    with recursive baum as (
      select s.id, s.parent_id, array[s.pos, s.id] as pfad from tco.cl_schritte s
       where s.checkliste_id = ${checklisteId} and (case when ${o.punkt_id ?? null}::int is null then s.parent_id is null else s.id = ${o.punkt_id ?? null}::int end)
      union all
      select s.id, s.parent_id, b.pfad || array[s.pos, s.id] from tco.cl_schritte s join baum b on s.parent_id = b.id
    )
    select s.id, s.titel, s.beschreibung, s.verantwortlich, s.tage_vor, s.faellig::text as faellig
      from baum b join tco.cl_schritte s on s.id = b.id
     where not exists (select 1 from tco.cl_schritte u where u.parent_id = s.id)
       and (${o.nur ?? null}::int[] is null or s.id = any(${o.nur ?? null}::int[]))
       and (${o.bezug_id ?? null}::int is null or (
             not exists (select 1 from tco.cl_erledigt e where e.bezug_id = ${o.bezug_id ?? null}::int and e.schritt_id = s.id)
         and not exists (select 1 from tco.vs_schritte v where v.cl_bezug_id = ${o.bezug_id ?? null}::int and v.cl_schritt_id = s.id)))
     order by b.pfad`;
  if (!schritte.length) {
    throw new BusinessError(o.bezug_id ? 'Für diesen Termin ist nichts mehr offen – alle Punkte sind erledigt oder haben schon eine Aufgabe.'
      : punkt ? `„${punkt}“ hat keine Punkte zum Übernehmen.` : `„${c.titel}“ hat keine Schritte.`);
  }
  const p = await personenLesen(tx);
  const alle = [...p.vorstand, ...p.helfer];
  const einreicher = personZumNamen(t.einreicher as string, alle);
  // Ressort der Checkliste (sonst des Themas): wer dafür handelt, übernimmt Punkte ohne eigene verantwortliche Person
  const ressortPerson = await ressortHandelt(tx, (c.ressort_id ?? t.ressort_id) as number | null, heute, alle);
  const zieldatum = ziel && /^\d{4}-\d{2}-\d{2}$/.test(ziel) ? ziel : (t.bis as string);
  const ersatz = o.ersatz_adrnr ? alle.find((x) => x.adrnr === o.ersatz_adrnr) ?? null : null;
  if (o.ersatz_adrnr && !ersatz) throw new BusinessError('Die gewählte Person gehört weder zum Vorstand noch zu den Helfern.');
  const ids: number[] = [];
  for (const s of schritte) {
    const name = (s.verantwortlich as string | null) ?? (c.verantwortlich as string | null);
    const person = personZumNamen(name, alle) ?? (name ? null : ersatz ?? ressortPerson ?? einreicher);
    const id = await schrittAnlegen(tx, themaId, {
      titel: s.titel as string, beschreibung: (s.beschreibung as string) ?? null,
      faellig: faelligAm({ tage_vor: s.tage_vor == null ? null : Number(s.tage_vor), faellig: (s.faellig as string) ?? null }, zieldatum, !!c.jaehrlich),
      adrnr: person?.adrnr ?? null, extern: person ? null : (name ?? (t.einreicher as string)),
    }, z, heute, { vorlage_id: checklisteId, cl_schritt_id: Number(s.id), cl_bezug_id: o.bezug_id ?? null });
    await anlagenZurAufgabe(tx, checklisteId, Number(s.id), themaId, id, z.name);
    ids.push(id);
  }
  if (!o.still) {
    await systemEintrag(tx, themaId, `${ids.length} Aufgabe${ids.length === 1 ? '' : 'n'} aus der Checkliste „${c.titel}“${punkt ? `, Punkt „${punkt}“,` : ''} übernommen (Zieldatum ${dat(zieldatum)})`, z);
  }
  return ids;
}

/** Person, die zum Stichtag für ein Ressort handelt (zuständig, bei aktiver Vertretung die Vertretung) – nur wenn sie wählbar ist */
async function ressortHandelt(tx: Db, ressortId: number | null, stichtag: string, personen: Person[]): Promise<Person | null> {
  if (!ressortId) return null;
  const [r] = await tx`select adrnr, vertretung_adrnr, abwesend_von::text as abwesend_von, abwesend_bis::text as abwesend_bis
                         from tco.vs_ressorts where id = ${ressortId} and aktiv`;
  if (!r) return null;
  const adrnr = vertretungAktiv(r as never, stichtag) ? r.vertretung_adrnr as string : r.adrnr as string | null;
  return personen.find((p) => p.adrnr === adrnr) ?? null;
}

/**
 * Gegenrichtung zu vorlageUebernehmen: die Schritte eines Themas (ohne „entfällt“) als neue Checkliste speichern – zum
 * Wiederverwenden, z. B. für die Eventplanung im nächsten Jahr. Termine werden relativ zu „spätestens bis“ des Themas
 * („x Tage vorher“), Verantwortliche wahlweise mit Namen übernommen. Die Checkliste lässt sich danach in der App Checklisten anpassen.
 */
export async function alsChecklisteSpeichern(tx: Db, themaId: number, e: { titel?: string | null; kategorie_id?: number | null; verantwortliche: boolean },
  z: Zugriff): Promise<{ id: number; titel: string; schritte: number }> {
  const t = await themaFuerSchritte(tx, themaId, z, { auchAbgeschlossen: true });
  const schritte = await tx`select titel, beschreibung, verantwortlich, faellig::text as faellig from tco.vs_schritte
                             where thema_id = ${themaId} and status <> 'ENTFAELLT' order by pos, id`;
  if (!schritte.length) throw new BusinessError('Das Thema hat noch keine Aufgaben.');
  const titel = (e.titel ?? '').trim() || (t.titel as string);
  const id = await checklisteAnlegen(tx, {
    titel, kategorie_id: e.kategorie_id ?? null, verantwortlich: e.verantwortliche ? (t.einreicher as string) : null,
    beschreibung: `Aus dem Thema „${t.titel as string}“ übernommen. Termine relativ zum Zieldatum (beim Thema: „spätestens bis“ ${dat(t.bis as string)}).`,
  }, z.name);
  for (const s of schritte) {
    await clSchrittAnlegen(tx, id, {
      titel: s.titel as string, beschreibung: (s.beschreibung as string) ?? null, verantwortlich: e.verantwortliche ? (s.verantwortlich as string) : null,
      tage_vor: vorlageTageVor((s.faellig as string) ?? null, t.bis as string),
    }, z.name);
  }
  await systemEintrag(tx, themaId, `${schritte.length} Aufgabe${schritte.length === 1 ? '' : 'n'} als Checkliste „${titel}“ gespeichert`, z);
  return { id, titel, schritte: schritte.length };
}

/**
 * Thema zu einem Tagesordnungspunkt (für Schritte aus der Sitzung, z. B. aus einem Beschluss): das zugeordnete Thema,
 * sonst wird eines aus dem Punkt angelegt (Titel, Verantwortlicher als Einreicher, Zeitraum = Sitzungsdatum).
 */
export async function themaFuerTop(tx: Db, topId: number, wer: { name: string; userId: string | null }): Promise<{ thema_id: number; sitzung_id: number }> {
  const [t] = await tx`
    select tp.id, tp.titel, tp.text, tp.verantwortlich, tp.sitzung_id, coalesce(tp.kette, tp.id) as kette, th.id as thema_id,
           coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum)::text as datum
      from tco.vs_tops tp join tco.vs_sitzungen s on s.id = tp.sitzung_id left join tco.kal_events e on e.id = s.event_id
      left join tco.vs_themen th on th.top_id = tp.id
     where tp.id = ${topId}`;
  if (!t) throw new BusinessError('Den Tagesordnungspunkt gibt es nicht (mehr).', 404);
  if (t.thema_id) return { thema_id: Number(t.thema_id), sitzung_id: Number(t.sitzung_id) };
  const einreicher = leer(t.verantwortlich as string | null) ?? wer.name;
  const [n] = await tx`
    insert into tco.vs_themen (titel, beschreibung, prioritaet, einreicher, einreicher_user, von, bis, top_id, kette, erstellt_von, geaendert_von)
    values (${t.titel as string}, ${leer(t.text as string | null)}, 2, ${einreicher}, ${einreicher === wer.name ? wer.userId : null},
            ${t.datum}, ${t.datum}, ${topId}, ${Number(t.kette)}, ${wer.name}, ${wer.name})
    returning id`;
  return { thema_id: Number(n.id), sitzung_id: Number(t.sitzung_id) };
}

// ---------------------------------------------------------------- Helfer und Link

/** Schritt des angemeldeten Mitglieds – sonst 404 (kein Hinweis, dass es ihn gibt) */
export async function meinSchritt(db: Db, id: number, adrnr: string | null) {
  const [s] = adrnr ? await db`select s.id, s.thema_id, s.titel, s.status from tco.vs_schritte s where s.id = ${id} and s.adrnr = ${adrnr}` : [];
  if (!s) throw new BusinessError('Diese Aufgabe gibt es nicht oder sie ist dir nicht zugewiesen.', 404);
  return { id: Number(s.id), thema_id: Number(s.thema_id), titel: s.titel as string, status: s.status as SchrittStatus };
}

/** Schritt zum Link – ungültige und unbekannte Links sehen gleich aus */
export async function schrittZumToken(db: Db, token: string) {
  const [s] = token.length >= 32 ? await db`select s.*, s.token_bis::text as bis from tco.vs_schritte s where s.token = ${token}` : [];
  if (!s) throw new BusinessError('Der Link ist ungültig oder wurde durch einen neuen ersetzt. Bitte beim Vorstand einen neuen Link anfordern.', 404);
  return s;
}

/** Thema aus Sicht eines Helfers: nur Titel und die freigegebene Kurzinfo */
export async function themaFuerHelfer(db: Db, ids: number[]): Promise<Map<number, { id: number; titel: string; info: string | null }>> {
  const m = new Map<number, { id: number; titel: string; info: string | null }>();
  if (!ids.length) return m;
  for (const t of await db`select id, titel, helfer_info from tco.vs_themen where id = any(${ids})`) {
    m.set(Number(t.id), { id: Number(t.id), titel: t.titel as string, info: (t.helfer_info as string) ?? null });
  }
  return m;
}

// ---------------------------------------------------------------- Arbeitsvorrat

/**
 * Pflege: überfällige und bald fällige Schritte aller Themen (VS_SCHRITT). Eigene: die Schritte des angemeldeten Mitglieds
 * mit Frist (VS_MEINSCHRITT) – zum Abhaken direkt im Arbeitsvorrat. Eigene erscheinen nur einmal.
 */
export async function aufgaben(db: Db, o: { pflege: boolean; adrnr: string | null; stichtag: string }): Promise<Aufgabe[]> {
  if (!o.pflege && !o.adrnr) return [];
  const l = (await schritteLesen(db, { offen: true, stichtag: o.stichtag, adrnr: o.pflege ? undefined : o.adrnr! })).filter((s) => s.frist);
  return l.map((s): Aufgabe => {
    const eigen = !!o.adrnr && s.adrnr === o.adrnr;
    const kopf = `${s.frist === 'UEBERFAELLIG' ? 'Überfällig' : 'Fällig'}: ${s.titel.length > 80 ? `${s.titel.slice(0, 79)}…` : s.titel}`;
    return eigen ? {
      key: `VS_MEINSCHRITT:${s.id}`, bereich: 'Meine Aufgaben', icon: 'task', state: s.frist === 'UEBERFAELLIG' ? 'Negative' : 'Critical', titel: kopf,
      text: `bis ${dat(s.faellig)} · Thema „${s.thema_titel}“`, datum: s.faellig ?? o.stichtag, pfad: `/tco/meine-aufgaben?schritt=${s.id}`,
      erledigen: { text: 'erledigt', url: `/vorstand/meine/schritte/${s.id}/status`, body: { status: 'ERLEDIGT' } },
    } : {
      key: `VS_SCHRITT:${s.id}`, bereich: 'Vorstand', icon: 'task', state: s.frist === 'UEBERFAELLIG' ? 'Negative' : 'Critical', titel: kopf,
      text: `${s.verantwortlich} (${s.art_text}) · bis ${dat(s.faellig)} · Thema „${s.thema_titel}“`, datum: s.faellig ?? o.stichtag,
      pfad: `/tco/vorstand?tab=aufgaben&schritt=${s.id}`,
      erledigen: { text: 'erledigt', url: `/vorstand/schritte/${s.id}/status`, body: { status: 'ERLEDIGT' } },
    };
  });
}

// ---------------------------------------------------------------- Benachrichtigung

export type Anlass = 'ZUGEWIESEN' | 'ERINNERUNG' | 'ERLEDIGT';
export interface MailEmpfaenger { schritt_id: number; an: string; anlass: Anlass; werte: Record<string, string>; mitLink: boolean; cc?: string | null }

/**
 * Empfänger und Werte der E-Mail zu einem Schritt. Wer sich im Portal anmelden kann, bekommt den Weg über „Meine Aufgaben“
 * und zusätzlich den persönlichen Link als Rückfallweg; ohne Zugang nur den Link. ERLEDIGT geht an den Betreuer.
 */
export async function mailDaten(db: Db, id: number, anlass: Anlass, portal: string): Promise<MailEmpfaenger | null> {
  const [s] = await db`
    select s.*, th.titel as thema_titel, th.helfer_info, m.vorname, m.email, u.email as betreuer_email, u.display_name as betreuer_name,
           exists (select 1 from tco.mitglied_benutzer mb where mb.adrnr = s.adrnr) as login
      from tco.vs_schritte s join tco.vs_themen th on th.id = s.thema_id left join tco.mitglieder m on m.adrnr = s.adrnr
      left join core.users u on u.id = s.betreuer_user
     where s.id = ${id}`;
  if (!s) return null;
  const basis = {
    Schritt: s.titel as string, Thema: s.thema_titel as string, Termin: s.faellig ? dat(s.faellig as string) : 'ohne Termin',
    Beschreibung: (s.beschreibung as string) ?? '', Info: (s.helfer_info as string) ?? '', Betreuer: (s.betreuer as string) ?? 'der Vorstand',
    Verantwortlich: s.verantwortlich as string,
  };
  if (anlass === 'ERLEDIGT') {
    const an = (s.betreuer_email as string | null)?.trim();
    if (!an) return null;
    return { schritt_id: id, an, anlass, mitLink: false, werte: { ...basis, Status: STATUS_TEXT[s.status as SchrittStatus], Link: `${portal.replace(/\/+$/, '')}/tco/vorstand?tab=aufgaben&schritt=${id}` } };
  }
  const an = (s.email as string | null)?.trim();
  if (!an || !s.adrnr || !s.token) return null;
  const link = aufgabeLink(portal, s.token as string);
  const portalWeg = s.login
    ? `Im Vereinsportal unter „Mein Bereich → Meine Aufgaben“: ${portal.replace(/\/+$/, '')}/tco/meine-aufgaben?schritt=${id}\nFalls die Anmeldung nicht klappt, geht es auch ohne über diesen persönlichen Link: ${link}`
    : `Über diesen persönlichen Link (ohne Anmeldung): ${link}`;
  const cc = anlass === 'ERINNERUNG' && s.faellig && (s.faellig as string) < tagHeute() ? ((s.betreuer_email as string | null)?.trim() || null) : null;
  return { schritt_id: id, an, anlass, mitLink: true, cc, werte: { ...basis, Vorname: (s.vorname as string) || 'zusammen', Link: link, Zugang: portalWeg } };
}

/** Schritte, an die heute erinnert wird: offen, Termin in höchstens BALD_TAGE Tagen oder vorbei, letzte Erinnerung ≥ 7 Tage her */
export async function erinnerungFaellig(db: Db, stichtag: string): Promise<number[]> {
  const rows = await db`
    select id from tco.vs_schritte
     where status in ('OFFEN', 'IN_ARBEIT') and adrnr is not null and token is not null and faellig is not null
       and faellig <= ${addTage(stichtag, 3)}::date and (erinnert_am is null or erinnert_am <= ${addTage(stichtag, -7)}::date)
     order by faellig, id`;
  return rows.map((r) => Number(r.id));
}
