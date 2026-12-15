/**
 * Vorstandssitzungen: Sitzungen mit Teilnehmern (Vorstand + Gäste), Tagesordnung, Beschlüssen, Aufgaben und Anlagen,
 * Verknüpfung mit einer Veranstaltung des Vereinskalenders, Freigabe des Protokolls und Import alter Protokolle (Markdown).
 *
 * Der Vorstand ist die Mitgliedergruppe aus der Einstellung (tco.vs_cfg) – ohne Einstellung die Gruppe mit dem Namen
 * „Vorstand“ –, samt ihrer Untergruppen. Die Rolle eines Mitglieds ist seine Rolle in der Gruppe, sonst der Name der Untergruppe.
 */
import { projektAus, type ProjektKurz } from './projekt-typ.js';
import { offeneEntscheidungen, type ProjektEntscheidung } from './projekt-beschluss.js';
import { folieKurztext, folieNormalisieren, type FolieDaten } from '../praesentation/layouts.js';
import { katalogTitel } from '../praesentation/titel.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { stand as checklistenStand } from '../checklisten/logik.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { dat, heute } from '../format.js';
import { onlineLinkPruefen } from '../kalender/regeln.js';
import type { Db } from '../verein.js';
import { themenZuordnen, vorschlaegeEinplanen } from './themen.js';
import { automatischVerketten, verlaufLesen, type VerlaufPunkt } from './verlauf.js';
import {
  ART_TEXT, beschlussfaehig, beschlussNr, ergebnisAus, gvTagesordnung, istGv, reiheVon, sitzungNr, STATUS_TEXT, UEBERGAENGE,
  verantwortlicheAnzeigen, verlaufTeilen, type Art, type Ergebnis, type Person, type Reihe, type Status, type Teilnahme,
} from './regeln.js';

export const P_VS = { display: 'tco.vorstand:display', edit: 'tco.vorstand:edit', approve: 'tco.vorstand:approve', folie: 'tco.vorstand:folie', helfer: 'tco.vorstand:helfer' };

/** Anlagen: je Datei und je Sitzung zusammen */
export const ANLAGE_MAX = 15 * 1024 * 1024;
export const ANLAGEN_SITZUNG_MAX = 60 * 1024 * 1024;

const leer = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
const tagZeit = (z: unknown) => (z ? new Date(z as string).toISOString() : null);

// ---------------------------------------------------------------- Vorstand (Mitgliedergruppe)

/** Generalversammlung: Wahlturnus, Einladungsfrist und Checkliste (Einstellungen der App) */
export interface GvCfg { wahl_letzte: number; wahl_turnus: number; gv_frist_tage: number; gv_checkliste_id: number | null }
export interface Cfg extends GvCfg { gruppe_id: number | null; gruppe: string | null; automatisch: boolean }

export async function cfgLesen(db: Db): Promise<Cfg> {
  const [c] = await db`select c.gruppe_id, g.name, c.wahl_letzte, c.wahl_turnus, c.gv_frist_tage, c.gv_checkliste_id
                         from tco.vs_cfg c left join tco.kal_gruppen g on g.id = c.gruppe_id where c.id = 1`;
  const gv: GvCfg = {
    wahl_letzte: Number(c?.wahl_letzte ?? 2026), wahl_turnus: Number(c?.wahl_turnus ?? 3), gv_frist_tage: Number(c?.gv_frist_tage ?? 14),
    gv_checkliste_id: c?.gv_checkliste_id == null ? null : Number(c.gv_checkliste_id),
  };
  if (c?.gruppe_id) return { gruppe_id: Number(c.gruppe_id), gruppe: c.name as string, automatisch: false, ...gv };
  const [g] = await db`select id, name from tco.kal_gruppen where lower(trim(name)) = 'vorstand' order by (parent_id is null) desc, id limit 1`;
  return { gruppe_id: g ? Number(g.id) : null, gruppe: (g?.name as string) ?? null, automatisch: true, ...gv };
}

/**
 * Personen für die Anzeige der Verantwortlichen („Vorname Nachname“ statt „laub“): Mitglieder der Vorstandsgruppe und alle
 * Mitglieder, die je als Vorstand an einer Sitzung teilgenommen haben (auch frühere Vorstände in alten Protokollen).
 */
export async function namensPersonen(db: Db): Promise<Person[]> {
  const vs = await vorstandLesen(db, (await cfgLesen(db)).gruppe_id);
  const tn = await db`select distinct m.adrnr, coalesce(m.vorname, '') as vorname, coalesce(m.nachname, '') as nachname
                        from tco.vs_teilnehmer p join tco.mitglieder m on m.adrnr = p.adrnr`;
  const alle = new Map<string, Person>();
  for (const p of [...vs, ...tn.map((r) => ({ adrnr: r.adrnr as string, vorname: r.vorname as string, nachname: r.nachname as string }))]) {
    if (p.nachname.trim() && !alle.has(p.adrnr)) alle.set(p.adrnr, { adrnr: p.adrnr, vorname: p.vorname.trim(), nachname: p.nachname.trim() });
  }
  return [...alle.values()];
}
/** Verantwortliche beim Sichern in die Form „Vorname Nachname“ bringen (Unklares bleibt, wie eingegeben) */
export async function verantwortlicheNormal(db: Db, v: string | null | undefined): Promise<string | null> {
  const t = leer(v);
  return t ? verantwortlicheAnzeigen(t, await namensPersonen(db)) : null;
}

export async function cfgSpeichern(tx: Db, gruppeId: number | null, gv?: Partial<GvCfg>) {
  if (gruppeId != null) {
    const [g] = await tx`select 1 from tco.kal_gruppen where id = ${gruppeId}`;
    if (!g) throw new BusinessError('Die Mitgliedergruppe gibt es nicht (mehr).');
  }
  await tx`insert into tco.vs_cfg (id, gruppe_id) values (1, ${gruppeId}) on conflict (id) do update set gruppe_id = excluded.gruppe_id`;
  if (!gv) return;
  if (gv.gv_checkliste_id != null) {
    const [c] = await tx`select 1 from tco.cl_checklisten where id = ${gv.gv_checkliste_id}`;
    if (!c) throw new BusinessError('Die Checkliste gibt es nicht (mehr).');
  }
  await tx`update tco.vs_cfg set wahl_letzte = coalesce(${gv.wahl_letzte ?? null}::int, wahl_letzte), wahl_turnus = coalesce(${gv.wahl_turnus ?? null}::int, wahl_turnus),
                                 gv_frist_tage = coalesce(${gv.gv_frist_tage ?? null}::int, gv_frist_tage),
                                 gv_checkliste_id = ${gv.gv_checkliste_id === undefined ? tx`gv_checkliste_id` : gv.gv_checkliste_id}
            where id = 1`;
}

export interface VorstandMitglied extends Person { name: string; rolle: string | null }

/** Mitglieder der Vorstandsgruppe samt Untergruppen (ohne Ausgetretene) */
export async function vorstandLesen(db: Db, gruppeId: number | null): Promise<VorstandMitglied[]> {
  if (!gruppeId) return [];
  const rows = await db`
    with recursive baum as (
      select id, name, 0 as tiefe from tco.kal_gruppen where id = ${gruppeId}
      union all select g.id, g.name, b.tiefe + 1 from tco.kal_gruppen g join baum b on g.parent_id = b.id
    )
    select distinct on (m.adrnr) m.adrnr, coalesce(m.vorname, '') as vorname, coalesce(m.nachname, '') as nachname,
           coalesce(nullif(trim(gm.rolle), ''), case when b.tiefe > 0 then b.name end) as rolle
      from baum b join tco.kal_gruppe_mitglieder gm on gm.gruppe_id = b.id join tco.mitglieder m on m.adrnr = gm.adrnr
     where m.austritt is null or m.austritt >= current_date
     order by m.adrnr, (gm.rolle is null), b.tiefe`;
  return rows.map((r) => ({
    adrnr: r.adrnr as string, vorname: r.vorname as string, nachname: r.nachname as string, rolle: (r.rolle as string) ?? null,
    name: [r.nachname, r.vorname].filter(Boolean).join(', '),
  })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

// ---------------------------------------------------------------- Lesen

export interface Sitzung {
  id: number; nr: string; jahr: number; lfd: number; titel: string; art: Art; art_text: string; reihe: Reihe;
  datum: string; beginn: string | null; ende: string | null; ort: string | null;
  /** Link zur Online-Teilnahme (z. B. Teams): aus der Veranstaltung, sonst aus der Sitzung */
  online_link: string | null;
  status: Status; status_text: string; leitung: string | null; protokoll_von: string | null; bemerkung: string | null; importiert: boolean;
  freigegeben_am: string | null; freigegeben_von: string | null; geaendert_am: string; geaendert_von: string | null;
  event: { id: number; titel: string; beginn: string; ende: string | null; ort: string | null; abgesagt: boolean; zusagen: number; absagen: number } | null;
}
export interface Teilnehmer { id: number; adrnr: string | null; name: string; rolle: string | null; art: 'VORSTAND' | 'GAST'; status: Teilnahme; rueckmeldung: string | null }
export interface Eintrag {
  id: number; top_id: number; pos: number; art: 'BESCHLUSS' | 'AUFGABE' | 'INFO' | 'FOLIE'; text: string;
  nr: string | null; ja: number | null; nein: number | null; enthaltung: number | null; ergebnis: Ergebnis | null;
  verantwortlich: string | null; faellig: string | null; erledigt_am: string | null; erledigt_von: string | null;
  /** Eintragsart FOLIE: Layout und Inhalt je Bereich (praesentation/layouts.ts), Kurztext für die Zeile im TOP */
  folie: FolieDaten | null; folie_kurz: string | null;
  /** wer hat erfasst bzw. zuletzt inhaltlich geändert, und wann (Zeitpunkt ISO) */
  erstellt_am: string | null; erstellt_von: string | null; geaendert_am: string | null; geaendert_von: string | null;
  /** Art AUFGABE: die vollwertige Aufgabe am Thema zu dieser Protokollzeile (protokoll-aufgabe.ts); null = nur Protokollzeile */
  schritt_id?: number | null;
  /** aus einem Umlaufbeschluss übertragen (vs_umlauf.eintrag_id): Umlauf und sein Thema, damit beides aus dem TOP erreichbar ist */
  umlauf?: { id: number; thema_id: number; titel: string } | null;
}
export interface Top {
  id: number; pos: number; nr: number; titel: string; verantwortlich: string | null; text: string | null; status: 'OFFEN' | 'ERLEDIGT' | 'VERTAGT'; eintraege: Eintrag[];
  /** geplante Dauer in Minuten (Zeitplan siehe zeitplan.ts) */
  dauer_min: number | null;
  /** aus dem Themenparkplatz (Thema-Id) */
  thema_id: number | null;
  /** Projekt des Themas (Issue 692) */
  projekt: ProjektKurz | null;
  /** Projekt des Punkts ist noch beantragt und es gibt einen Beschluss dazu: Entscheidung steht aus */
  projekt_entscheidung?: ProjektEntscheidung | null;
  /** Ressort des Themas (Issue 687) mit der Person, die heute handelt */
  ressort: { id: number; name: string; handelt_adrnr: string | null; handelt: string | null; vertretung_aktiv: boolean } | null;
  /** Kette zusammenhängender Punkte über mehrere Sitzungen und deren Verlauf (frühere und spätere Behandlungen) */
  kette: number; verlauf_vorher: VerlaufPunkt[]; verlauf_nachher: VerlaufPunkt[];
}
/** Datei oder Verknüpfung (url gesetzt, dann ist dateiname die Bezeichnung und groesse 0) */
export interface Anlage {
  id: number; top_id: number | null; dateiname: string; mime: string; groesse: number; url: string | null; erstellt_am: string; erstellt_von: string | null; paperless_id: number | null; ablage_fehler: string | null;
  /** 'PROTOKOLL' = das in Paperless abgelegte Protokoll der Sitzung (Issue 666, von der Ablage gepflegt) */
  /** 'BILD' = in einer Folie hochgeladenes Bild: Ablage in Immich (immich_id) bzw. im Portal, nicht in Paperless */
  art: 'PROTOKOLL' | 'BILD' | null;
  immich_id: string | null;
}
export interface SitzungDetail extends Sitzung {
  teilnehmer: Teilnehmer[]; tops: Top[]; anlagen: Anlage[];
  /** anwesende Mitglieder laut Anwesenheitsliste (QR-Code oder von Hand eingetragen, siehe anwesenheit.ts) – Namen, alphabetisch */
  anwesende: string[];
  beschlussfaehig: ReturnType<typeof beschlussfaehig>;
  /** Folgestatus, die von hier aus erreichbar sind */
  naechste: Status[];
}

const SITZUNG_SQL = (db: Db) => db`
  s.id, s.jahr, s.lfd, s.reihe, s.titel, s.art, s.status, s.leitung, s.protokoll_von, s.bemerkung, s.importiert, s.freigegeben_am, s.freigegeben_von,
  s.geaendert_am, s.geaendert_von, s.event_id,
  coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum) as datum,
  to_char(case when e.id is not null and not e.ganztags then (e.beginn at time zone 'Europe/Berlin')::time else s.beginn end, 'HH24:MI') as beginn,
  to_char(case when e.id is not null and e.ende is not null and not e.ganztags then (e.ende at time zone 'Europe/Berlin')::time else s.ende end, 'HH24:MI') as ende,
  coalesce(e.ort, s.ort) as ort, coalesce(e.online_link, s.online_link) as online_link,
  e.titel as e_titel, e.beginn as e_beginn, e.ende as e_ende, e.ort as e_ort, e.abgesagt as e_abgesagt,
  (select count(*) from tco.kal_anmeldungen a where a.event_id = e.id and a.status = 'ZUSAGE')::int as e_zusagen,
  (select count(*) from tco.kal_anmeldungen a where a.event_id = e.id and a.status = 'ABSAGE')::int as e_absagen`;

function sitzungAus(r: Record<string, unknown>): Sitzung {
  const status = r.status as Status, art = r.art as Art;
  return {
    id: Number(r.id), nr: sitzungNr(Number(r.jahr), Number(r.lfd), r.reihe as string), jahr: Number(r.jahr), lfd: Number(r.lfd), titel: r.titel as string,
    art, art_text: ART_TEXT[art], reihe: reiheVon(art), datum: r.datum as string, beginn: (r.beginn as string) ?? null, ende: (r.ende as string) ?? null, ort: (r.ort as string) ?? null, online_link: (r.online_link as string) ?? null,
    status, status_text: STATUS_TEXT[status], leitung: (r.leitung as string) ?? null, protokoll_von: (r.protokoll_von as string) ?? null,
    bemerkung: (r.bemerkung as string) ?? null, importiert: !!r.importiert,
    freigegeben_am: tagZeit(r.freigegeben_am), freigegeben_von: (r.freigegeben_von as string) ?? null,
    geaendert_am: tagZeit(r.geaendert_am)!, geaendert_von: (r.geaendert_von as string) ?? null,
    event: r.event_id && r.e_titel ? {
      id: Number(r.event_id), titel: r.e_titel as string, beginn: tagZeit(r.e_beginn)!, ende: tagZeit(r.e_ende), ort: (r.e_ort as string) ?? null,
      abgesagt: !!r.e_abgesagt, zusagen: Number(r.e_zusagen), absagen: Number(r.e_absagen),
    } : null,
  };
}

export interface SitzungZeile extends Sitzung { tops: number; beschluesse: number; aufgaben_offen: number; anlagen: number; anwesend: number; vorstand: number }

export async function sitzungenLesen(db: Db, f: { jahr?: number | null; suche?: string | null } = {}): Promise<SitzungZeile[]> {
  const q = leer(f.suche) ? `%${f.suche!.trim()}%` : null;
  const rows = await db`
    select ${SITZUNG_SQL(db)},
      (select count(*) from tco.vs_tops t where t.sitzung_id = s.id)::int as n_tops,
      (select count(*) from tco.vs_eintraege x join tco.vs_tops t on t.id = x.top_id where t.sitzung_id = s.id and x.art = 'BESCHLUSS')::int as n_beschl,
      (select count(*) from tco.vs_eintraege x join tco.vs_tops t on t.id = x.top_id where t.sitzung_id = s.id and x.art = 'AUFGABE' and x.erledigt_am is null)::int as n_aufg,
      (select count(*) from tco.vs_anlagen a where a.sitzung_id = s.id)::int as n_anl,
      (select count(*) from tco.vs_teilnehmer p where p.sitzung_id = s.id and p.art = 'VORSTAND' and p.status = 'ANWESEND')::int as n_anw,
      (select count(*) from tco.vs_teilnehmer p where p.sitzung_id = s.id and p.art = 'VORSTAND')::int as n_vs
    from tco.vs_sitzungen s left join tco.kal_events e on e.id = s.event_id
    where (${f.jahr ?? null}::int is null or extract(year from coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum))::int = ${f.jahr ?? null}::int)
      and (${q}::text is null or s.titel ilike ${q} or s.bemerkung ilike ${q}
           or exists (select 1 from tco.vs_tops t left join tco.vs_eintraege x on x.top_id = t.id
                       where t.sitzung_id = s.id and (t.titel ilike ${q} or t.text ilike ${q} or x.text ilike ${q})))
    order by coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum) desc, s.id desc`;
  return rows.map((r) => ({
    ...sitzungAus(r), tops: Number(r.n_tops), beschluesse: Number(r.n_beschl), aufgaben_offen: Number(r.n_aufg), anlagen: Number(r.n_anl),
    anwesend: Number(r.n_anw), vorstand: Number(r.n_vs),
  }));
}

export const EINTRAG_SQL = (db: Db) => db`
  x.id, x.top_id, x.pos, x.art, x.text, x.nr_jahr, x.nr_lfd, x.ja, x.nein, x.enthaltung, x.ergebnis, x.verantwortlich, x.faellig, x.erledigt_am, x.erledigt_von, x.folie,
  x.erstellt_am, x.erstellt_von, x.geaendert_am, x.geaendert_von,
  (select min(sc.id) from tco.vs_schritte sc where sc.eintrag_id = x.id and x.art = 'AUFGABE') as schritt_id`;
export const eintragAus = (r: Record<string, unknown>): Eintrag => ({
  id: Number(r.id), top_id: Number(r.top_id), pos: Number(r.pos), art: r.art as Eintrag['art'], text: r.text as string,
  nr: r.nr_jahr ? beschlussNr(Number(r.nr_jahr), Number(r.nr_lfd)) : null,
  ja: (r.ja as number) ?? null, nein: (r.nein as number) ?? null, enthaltung: (r.enthaltung as number) ?? null, ergebnis: (r.ergebnis as Ergebnis) ?? null,
  verantwortlich: (r.verantwortlich as string) ?? null, faellig: (r.faellig as string) ?? null,
  erledigt_am: tagZeit(r.erledigt_am), erledigt_von: (r.erledigt_von as string) ?? null,
  erstellt_am: tagZeit(r.erstellt_am), erstellt_von: (r.erstellt_von as string) ?? null, geaendert_am: tagZeit(r.geaendert_am), geaendert_von: (r.geaendert_von as string) ?? null,
  schritt_id: r.schritt_id == null ? null : Number(r.schritt_id),
  folie: r.folie ? folieNormalisieren(r.folie as FolieDaten) : null,
  folie_kurz: r.folie ? folieKurztext(folieNormalisieren(r.folie as FolieDaten), (b) => (b.schluessel ? katalogTitel(b.schluessel) : null)) : null,
});

export async function sitzungLesen(db: Db, id: number): Promise<SitzungDetail> {
  const [r] = await db`select ${SITZUNG_SQL(db)} from tco.vs_sitzungen s left join tco.kal_events e on e.id = s.event_id where s.id = ${id}`;
  if (!r) throw new BusinessError('Die Sitzung gibt es nicht (mehr).', 404);
  const s = sitzungAus(r);
  const teilnehmer = (await db`
    select p.id, p.adrnr, p.name, p.rolle, p.art, p.status, a.status as rueckmeldung
      from tco.vs_teilnehmer p left join tco.kal_anmeldungen a on a.event_id = ${s.event?.id ?? null}::int and a.adrnr = p.adrnr
     where p.sitzung_id = ${id} order by (p.art = 'GAST'), lower(p.name), p.id`).map((t) => ({
    id: Number(t.id), adrnr: (t.adrnr as string) ?? null, name: t.name as string, rolle: (t.rolle as string) ?? null,
    art: t.art as Teilnehmer['art'], status: t.status as Teilnahme, rueckmeldung: (t.rueckmeldung as string) ?? null,
  }));
  const tops = (await db`select t.id, t.pos, t.titel, t.verantwortlich, t.text, t.status, t.dauer_min, th.id as thema_id, coalesce(t.kette, t.id) as kette,
                                  pj.id as pj_id, pj.projektnr as pj_nr, pj.bezeichnung as pj_bez, pj.status as pj_status
                           from tco.vs_tops t left join tco.vs_themen th on th.top_id = t.id left join tco.hh_projekt pj on pj.id = th.projekt_id
                          where t.sitzung_id = ${id} order by t.pos, t.id`)
    .map((t, i): Top => ({ id: Number(t.id), pos: Number(t.pos), nr: i + 1, titel: t.titel as string, verantwortlich: (t.verantwortlich as string) ?? null,
      text: (t.text as string) ?? null, status: t.status as Top['status'], dauer_min: t.dauer_min == null ? null : Number(t.dauer_min), eintraege: [] as Eintrag[], thema_id: t.thema_id == null ? null : Number(t.thema_id), projekt: projektAus(t), ressort: null,
      kette: Number(t.kette), verlauf_vorher: [], verlauf_nachher: [] }));
  // Beschluss wirkt auf das Projekt: steht für das Projekt eines Punkts die Entscheidung aus? (projekt-beschluss.ts)
  const offen = await offeneEntscheidungen(db, tops.map((t) => t.projekt?.id).filter((x): x is number => !!x));
  for (const t of tops) t.projekt_entscheidung = (t.projekt && offen.get(t.projekt.id)) || null;
  // dynamisch: ressorts.ts importiert diese Datei (cfgLesen, vorstandLesen)
  const ressorts = await (await import('./ressorts.js')).ressortJeTop(db, tops.map((t) => t.id));
  for (const t of tops) t.ressort = ressorts.get(t.id) ?? null;
  const verlauf = await verlaufLesen(db, tops.map((t) => t.kette));
  for (const t of tops) {
    const v = verlaufTeilen(verlauf.get(t.kette) ?? [], { datum: s.datum, sitzung_id: s.id, top_id: t.id });
    t.verlauf_vorher = v.vorher;
    t.verlauf_nachher = v.nachher;
  }
  const eintraege = (await db`select ${EINTRAG_SQL(db)} from tco.vs_eintraege x join tco.vs_tops t on t.id = x.top_id where t.sitzung_id = ${id} order by x.pos, x.id`).map(eintragAus);
  for (const e of eintraege) tops.find((t) => t.id === e.top_id)?.eintraege.push(e);
  if (eintraege.length) {
    const umlaeufe = await db`select id, thema_id, titel, eintrag_id from tco.vs_umlauf where eintrag_id = any(${eintraege.map((e) => e.id)})`;
    for (const u of umlaeufe) {
      const e = eintraege.find((x) => x.id === Number(u.eintrag_id));
      if (e) e.umlauf = { id: Number(u.id), thema_id: Number(u.thema_id), titel: u.titel as string };
    }
  }
  // Verantwortliche immer mit Vornamen anzeigen (auch alte Kürzel wie „laub“, „kas“)
  const personen = tops.some((t) => t.verantwortlich || t.eintraege.some((e) => e.verantwortlich)) ? await namensPersonen(db) : [];
  for (const t of tops) {
    t.verantwortlich = verantwortlicheAnzeigen(t.verantwortlich, personen);
    for (const e of t.eintraege) e.verantwortlich = verantwortlicheAnzeigen(e.verantwortlich, personen);
  }
  const anlagen = (await db`select id, top_id, dateiname, mime, groesse, url, erstellt_am, erstellt_von, paperless_id, ablage_fehler, art, immich_id from tco.vs_anlagen where sitzung_id = ${id}
                         order by (art = 'PROTOKOLL') desc nulls last, id`)
    .map((a) => ({ id: Number(a.id), top_id: a.top_id == null ? null : Number(a.top_id), dateiname: a.dateiname as string, mime: a.mime as string,
      groesse: Number(a.groesse), url: (a.url as string) ?? null, erstellt_am: tagZeit(a.erstellt_am)!, erstellt_von: (a.erstellt_von as string) ?? null,
      paperless_id: a.paperless_id == null ? null : Number(a.paperless_id), ablage_fehler: (a.ablage_fehler as string) ?? null,
      art: (a.art as 'PROTOKOLL' | 'BILD' | null) ?? null, immich_id: (a.immich_id as string | null) ?? null }));
  const anwesende = (await db`select coalesce(nullif(trim(concat_ws(' ', m.vorname, m.nachname)), ''), a.adrnr) as name
                                from tco.vs_anwesenheit a left join tco.mitglieder m on m.adrnr = a.adrnr
                               where a.sitzung_id = ${id} order by lower(m.nachname), lower(m.vorname), a.adrnr`).map((a) => a.name as string);
  return { ...s, teilnehmer, tops, anlagen, anwesende, beschlussfaehig: beschlussfaehig(teilnehmer), naechste: UEBERGAENGE[s.status] };
}

export interface BeschlussZeile extends Eintrag { sitzung_id: number; sitzung_nr: string; sitzung_titel: string; datum: string; top: string }

/** Beschlüsse über alle Sitzungen (Register) */
export async function beschluesseLesen(db: Db, f: { jahr?: number | null; suche?: string | null } = {}): Promise<BeschlussZeile[]> {
  const q = leer(f.suche) ? `%${f.suche!.trim()}%` : null;
  const rows = await db`
    select ${EINTRAG_SQL(db)}, s.id as sitzung_id, s.jahr as s_jahr, s.lfd as s_lfd, s.reihe as s_reihe, s.titel as s_titel, t.titel as t_titel,
           coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum) as s_datum
      from tco.vs_eintraege x join tco.vs_tops t on t.id = x.top_id join tco.vs_sitzungen s on s.id = t.sitzung_id
      left join tco.kal_events e on e.id = s.event_id
     where x.art = 'BESCHLUSS' and (${f.jahr ?? null}::int is null or x.nr_jahr = ${f.jahr ?? null}::int)
       and (${q}::text is null or x.text ilike ${q} or t.titel ilike ${q})
     order by x.nr_jahr desc, x.nr_lfd desc`;
  return rows.map((r) => ({ ...eintragAus(r), sitzung_id: Number(r.sitzung_id), sitzung_nr: sitzungNr(Number(r.s_jahr), Number(r.s_lfd), r.s_reihe as string),
    sitzung_titel: r.s_titel as string, datum: r.s_datum as string, top: r.t_titel as string }));
}

export interface AufgabeZeile extends Eintrag { sitzung_id: number; sitzung_nr: string; datum: string; top: string; stand: 'ERLEDIGT' | 'UEBERFAELLIG' | 'BALD' | 'OFFEN' }

/** Stand einer Aufgabe aus dem Protokoll – dieselbe Regel wie bei den Checklisten („bald fällig“ = in 7 Tagen) */
export const aufgabeStand = (erledigt: boolean, faellig: string | null, stichtag: string): AufgabeZeile['stand'] => checklistenStand(erledigt, faellig, stichtag);

/** Aufgaben aus allen Sitzungen; offen = nur nicht erledigte */
export async function aufgabenLesen(db: Db, f: { offen?: boolean; ohneAufgabe?: boolean } = {}): Promise<AufgabeZeile[]> {
  const rows = await db`
    select ${EINTRAG_SQL(db)}, s.id as sitzung_id, s.jahr as s_jahr, s.lfd as s_lfd, s.reihe as s_reihe, t.titel as t_titel,
           coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum) as s_datum
      from tco.vs_eintraege x join tco.vs_tops t on t.id = x.top_id join tco.vs_sitzungen s on s.id = t.sitzung_id
      left join tco.kal_events e on e.id = s.event_id
     where x.art = 'AUFGABE' and (not ${!!f.offen}::boolean or x.erledigt_am is null)
       -- ohneAufgabe: Zeilen mit vollwertiger Aufgabe am Thema stehen dort (protokoll-aufgabe.ts)
       and (not ${!!f.ohneAufgabe}::boolean or not exists (select 1 from tco.vs_schritte sc where sc.eintrag_id = x.id))
     order by (x.erledigt_am is not null), x.faellig nulls last, s_datum desc, x.id`;
  const h = heute();
  const personen = rows.some((r) => r.verantwortlich) ? await namensPersonen(db) : [];
  return rows.map((r) => {
    const e = eintragAus(r);
    e.verantwortlich = verantwortlicheAnzeigen(e.verantwortlich, personen);
    return { ...e, sitzung_id: Number(r.sitzung_id), sitzung_nr: sitzungNr(Number(r.s_jahr), Number(r.s_lfd), r.s_reihe as string), datum: r.s_datum as string,
      top: r.t_titel as string, stand: aufgabeStand(!!e.erledigt_am, e.faellig, h) };
  });
}

/** Veranstaltungen zur Auswahl: Sitzungen zuerst, ab 60 Tagen zurück */
export async function eventsZurAuswahl(db: Db) {
  const rows = await db`
    select e.id, e.titel, e.kategorie, e.beginn, e.ort, e.abgesagt,
           (select s.id from tco.vs_sitzungen s where s.event_id = e.id limit 1) as sitzung_id
      from tco.kal_events e where e.beginn >= now() - interval '60 days'
     order by (e.kategorie = 'SITZUNG') desc, e.beginn, e.id limit 300`;
  return rows.map((r) => ({ id: Number(r.id), titel: r.titel as string, kategorie: r.kategorie as string, beginn: tagZeit(r.beginn)!,
    ort: (r.ort as string) ?? null, abgesagt: !!r.abgesagt, sitzung_id: r.sitzung_id == null ? null : Number(r.sitzung_id) }));
}

// ---------------------------------------------------------------- Schreiben: Sitzung

export async function sitzungFuerAenderung(tx: Db, id: number, o: { auchFreigegeben?: boolean } = {}) {
  const [s] = await tx`select id, status, jahr from tco.vs_sitzungen where id = ${id} for update`;
  if (!s) throw new BusinessError('Die Sitzung gibt es nicht (mehr).', 404);
  if (s.status === 'FREIGEGEBEN' && !o.auchFreigegeben) {
    throw new BusinessError('Das Protokoll ist freigegeben und kann nicht mehr geändert werden. Für Korrekturen die Freigabe zurücknehmen.');
  }
  return { id: Number(s.id), status: s.status as Status, jahr: Number(s.jahr) };
}

export async function beruehren(tx: Db, id: number, wer: string) {
  await tx`update tco.vs_sitzungen set geaendert_am = now(), geaendert_von = ${wer} where id = ${id}`;
}

async function sitzungZuTop(tx: Db, topId: number) {
  const [t] = await tx`select sitzung_id from tco.vs_tops where id = ${topId}`;
  if (!t) throw new BusinessError('Den Tagesordnungspunkt gibt es nicht (mehr).', 404);
  return Number(t.sitzung_id);
}

export async function naechsteLfd(tx: Db, jahr: number, reihe: Reihe) {
  // gegen gleichzeitiges Anlegen: Sperre je Jahr
  await tx`select pg_advisory_xact_lock(hashtext('tco.vs_sitzungen'), ${jahr})`;
  const [n] = await tx`select coalesce(max(lfd), 0) + 1 as n from tco.vs_sitzungen where jahr = ${jahr} and reihe = ${reihe}`;
  return Number(n.n);
}

/**
 * Nummern der Sitzungen (VS <jahr>/<lfd>, GV <jahr>) neu ordnen: je Reihe und Jahr aufsteigend nach dem Datum der Sitzung (bei verknüpfter
 * Veranstaltung deren Datum), bei gleichem Datum nach Beginn und Anlage; das Jahr ist das Jahr dieses Datums.
 * Nach jedem Anlegen, Import, Löschen und jeder Änderung von Datum oder Veranstaltung aufrufen. Ändert nur abweichende Zeilen.
 */
export async function nummernOrdnen(tx: Db): Promise<number> {
  await tx`lock table tco.vs_sitzungen in share row exclusive mode`;
  const neu = (db: Db) => db`
    select x.id, extract(year from x.d)::int as jahr,
           row_number() over (partition by x.reihe, extract(year from x.d) order by x.d, x.beginn nulls last, x.id)::int as lfd
      from (select s.id, s.reihe, s.beginn, coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum) as d
              from tco.vs_sitzungen s left join tco.kal_events e on e.id = s.event_id) x`;
  // erst die abweichenden Nummern freimachen (eindeutig je Jahr), dann setzen
  const weg = await tx`update tco.vs_sitzungen s set lfd = -s.id
                         from (${neu(tx)}) n where n.id = s.id and (s.jahr, s.lfd) is distinct from (n.jahr, n.lfd) returning s.id`;
  if (!weg.length) return 0;
  await tx`update tco.vs_sitzungen s set jahr = n.jahr, lfd = n.lfd from (${neu(tx)}) n where n.id = s.id and s.lfd < 0`;
  return weg.length;
}

export async function naechsteBeschlussNr(tx: Db, jahr: number) {
  await tx`select pg_advisory_xact_lock(hashtext('tco.vs_beschluss'), ${jahr})`;
  // gemeinsame Reihe mit den Umlaufbeschlüssen (umlauf.ts) – die Nummer bleibt beim Übertrag ins Protokoll gleich
  const [n] = await tx`select coalesce(greatest((select max(nr_lfd) from tco.vs_eintraege where nr_jahr = ${jahr}),
                                                (select max(nr_lfd) from tco.vs_umlauf where nr_jahr = ${jahr})), 0) + 1 as n`;
  return Number(n.n);
}

/** Vorstandsmitglieder als Teilnehmer eintragen, die noch fehlen (Rolle wird nachgezogen) */
export async function vorstandEintragen(tx: Db, sitzungId: number): Promise<number> {
  const cfg = await cfgLesen(tx);
  const vs = await vorstandLesen(tx, cfg.gruppe_id);
  let n = 0;
  for (const m of vs) {
    const r = await tx`
      insert into tco.vs_teilnehmer (sitzung_id, adrnr, name, rolle, art) values (${sitzungId}, ${m.adrnr}, ${m.name}, ${m.rolle}, 'VORSTAND')
      on conflict (sitzung_id, adrnr) where adrnr is not null do update set rolle = coalesce(excluded.rolle, tco.vs_teilnehmer.rolle)
      returning (xmax = 0) as neu`;
    if (r[0]?.neu) n++;
  }
  return n;
}

/** Absagen aus der Veranstaltung als „entschuldigt“ übernehmen (nur offene Teilnehmer) */
export async function rueckmeldungenUebernehmen(tx: Db, sitzungId: number): Promise<number> {
  const r = await tx`
    update tco.vs_teilnehmer p set status = 'ENTSCHULDIGT'
      from tco.vs_sitzungen s, tco.kal_anmeldungen a
     where p.sitzung_id = ${sitzungId} and s.id = p.sitzung_id and a.event_id = s.event_id and a.adrnr = p.adrnr
       and a.status = 'ABSAGE' and p.status = 'OFFEN'`;
  return r.count;
}

export interface KopfEingabe {
  titel: string; art: Art; datum: string; beginn?: string | null; ende?: string | null; ort?: string | null;
  leitung?: string | null; protokoll_von?: string | null; bemerkung?: string | null;
  /** Online-Teilnahme: bei verknüpfter Veranstaltung wird der Link dort gepflegt */
  online_link?: string | null;
}

/** Veranstaltung im Vereinskalender für die Sitzung anlegen (Kategorie Sitzung, Gruppe Vorstand, An-/Abmeldung) */
export async function eventFuerSitzung(tx: Db, s: { titel: string; datum: string; beginn: string | null; ende: string | null; ort: string | null; art?: Art }, wer: string, vergangen = false): Promise<number> {
  const cfg = await cfgLesen(tx);
  // Generalversammlung: Veranstaltung für alle Mitglieder (keine Gruppe), Vorstandssitzung: Gruppe Vorstand
  const gruppe = istGv(s.art) ? null : cfg.gruppe_id;
  const beginn = s.beginn ?? '19:00';
  const [n] = await tx`
    insert into tco.kal_events (titel, ort, kategorie, beginn, ende, ganztags, anmeldung, gruppen, teilnehmer_sichtbar, erstellt_von)
    values (${s.titel}, ${s.ort}, 'SITZUNG', (${s.datum}::date + ${beginn}::time) at time zone 'Europe/Berlin',
            case when ${s.ende}::text is null then null else (${s.datum}::date + ${s.ende}::time) at time zone 'Europe/Berlin' end,
            ${!s.beginn}, ${!vergangen}, ${gruppe ? `{${gruppe}}` : '{}'}::int[], true, ${wer})
    returning id`;
  return Number(n.id);
}

async function eventPruefen(tx: Db, eventId: number, sitzungId: number | null) {
  const [e] = await tx`select e.id, (select s.id from tco.vs_sitzungen s where s.event_id = e.id and s.id is distinct from ${sitzungId}::int limit 1) as andere
                         from tco.kal_events e where e.id = ${eventId}`;
  if (!e) throw new BusinessError('Die Veranstaltung gibt es nicht (mehr).');
  if (e.andere) throw new BusinessError('Diese Veranstaltung ist schon mit einer anderen Sitzung verknüpft.');
}

/**
 * Standard-Tagesordnung einer neuen Sitzung: Begrüßung, Protokoll der letzten Sitzung, vertagte Punkte, Verschiedenes.
 * Vertagte Punkte aus dem Themenparkplatz werden als Thema neu zugeordnet (samt Anlagen); danach werden die Themen
 * eingeplant, in deren Zeitraum die Sitzung fällt.
 */
async function tagesordnungVorschlagen(tx: Db, sitzungId: number, datum: string, wer: string, art: Art = 'VORSTAND') {
  if (istGv(art)) {
    // Generalversammlung: feste Tagesordnung, „Neuwahlen“ nur im Wahljahr – ohne Themenparkplatz und vertagte Punkte des Vorstands
    const cfg = await cfgLesen(tx);
    let p = 0;
    for (const t of gvTagesordnung(art as 'GV' | 'AO_GV', Number(datum.slice(0, 4)), cfg)) {
      await tx`insert into tco.vs_tops (sitzung_id, pos, titel, verantwortlich) values (${sitzungId}, ${p++}, ${t.titel}, ${t.verantwortlich})`;
    }
    // Umlaufbeschlüsse seit der letzten GV sind optional: Hinweis mit Knopf in der GV (umlauf.ts umlaeufeFuerGv), nicht automatisch
    return;
  }
  const [vor] = await tx`select id, jahr, lfd from tco.vs_sitzungen where id <> ${sitzungId} and reihe = 'VS' and datum < ${datum}::date order by datum desc, id desc limit 1`;
  const titel = ['Begrüßung und Feststellung der Beschlussfähigkeit'];
  if (vor) titel.push(`Genehmigung des Protokolls ${sitzungNr(Number(vor.jahr), Number(vor.lfd))}`);
  const vertagt = vor ? await tx`select t.titel, t.verantwortlich, coalesce(t.kette, t.id) as kette, th.id as thema_id from tco.vs_tops t left join tco.vs_themen th on th.top_id = t.id
                                  where t.sitzung_id = ${vor.id} and t.status = 'VERTAGT' order by t.pos, t.id` : [];
  let pos = 0;
  for (const t of titel) await tx`insert into tco.vs_tops (sitzung_id, pos, titel) values (${sitzungId}, ${pos++}, ${t})`;
  for (const t of vertagt.filter((x) => x.thema_id == null)) {
    // vertagter Punkt: setzt die Kette fort (Verlauf über die Sitzungen)
    await tx`insert into tco.vs_tops (sitzung_id, pos, titel, verantwortlich, kette) values (${sitzungId}, ${pos++}, ${t.titel as string}, ${(t.verantwortlich as string) ?? null}, ${Number(t.kette)})`;
  }
  await tx`insert into tco.vs_tops (sitzung_id, pos, titel) values (${sitzungId}, ${pos++}, 'Verschiedenes')`;
  // Themenparkplatz: vertagte Themen der Vorsitzung, dann die Themen, in deren Zeitraum die Sitzung fällt (vor „Verschiedenes“)
  await themenZuordnen(tx, sitzungId, vertagt.filter((x) => x.thema_id != null).map((x) => Number(x.thema_id)), wer);
  await vorschlaegeEinplanen(tx, sitzungId, wer);
  // Umlaufbeschlüsse seit der letzten Sitzung (umlauf.ts): eigener Punkt nach der Genehmigung des Protokolls
  // dynamisch: umlauf.ts importiert selbst logik.ts (sonst Zyklus beim Laden)
  const { umlaeufeUebertragen } = await import('./umlauf.js');
  await umlaeufeUebertragen(tx, sitzungId, wer);
}

export async function sitzungAnlegen(tx: Db, e: KopfEingabe & { event_id?: number | null; event_anlegen?: boolean; vorlage?: boolean }, wer: string): Promise<number> {
  let d = { datum: e.datum, beginn: leer(e.beginn), ende: leer(e.ende), ort: leer(e.ort) };
  if (e.event_id) {
    await eventPruefen(tx, e.event_id, null);
    const [ev] = await tx`select (beginn at time zone 'Europe/Berlin')::date as datum, to_char((beginn at time zone 'Europe/Berlin')::time, 'HH24:MI') as beginn,
                                 to_char((ende at time zone 'Europe/Berlin')::time, 'HH24:MI') as ende, ort, ganztags from tco.kal_events where id = ${e.event_id}`;
    d = { datum: ev.datum as string, beginn: ev.ganztags ? d.beginn : (ev.beginn as string), ende: ev.ganztags ? d.ende : ((ev.ende as string) ?? d.ende), ort: (ev.ort as string) ?? d.ort };
  }
  const jahr = Number(d.datum.slice(0, 4));
  const lfd = await naechsteLfd(tx, jahr, reiheVon(e.art));
  const eventId = e.event_id ?? (e.event_anlegen ? await eventFuerSitzung(tx, { titel: e.titel.trim(), ...d, art: e.art }, wer) : null);
  const [r] = await tx`
    insert into tco.vs_sitzungen (jahr, lfd, titel, art, datum, beginn, ende, ort, event_id, leitung, protokoll_von, bemerkung, erstellt_von, geaendert_von)
    values (${jahr}, ${lfd}, ${e.titel.trim()}, ${e.art}, ${d.datum}, ${d.beginn}, ${d.ende}, ${d.ort}, ${eventId}, ${leer(e.leitung)}, ${leer(e.protokoll_von) ?? wer},
            ${leer(e.bemerkung)}, ${wer}, ${wer})
    returning id`;
  const id = Number(r.id);
  await nummernOrdnen(tx);
  await vorstandEintragen(tx, id);
  if (eventId) await rueckmeldungenUebernehmen(tx, id);
  if (e.online_link) await onlineLinkSetzen(tx, id, e.online_link);
  if (e.vorlage !== false) await tagesordnungVorschlagen(tx, id, d.datum, wer, e.art);
  await checklisteAbgleichen(tx, id, wer);
  return id;
}

/**
 * Generalversammlung: Checkliste aus den Einstellungen mit dem Tag der Versammlung zuordnen (cl_bezuege mit Termin) bzw.
 * Termin und Bezeichnung nachziehen. Andere Sitzungsarten: eine vorhandene Zuordnung bleibt (Erledigtes geht nicht verloren).
 */
export async function checklisteAbgleichen(tx: Db, id: number, wer: string): Promise<void> {
  const [s] = await tx`select s.art, s.titel, s.checkliste_bezug_id, coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum)::text as datum
                         from tco.vs_sitzungen s left join tco.kal_events e on e.id = s.event_id where s.id = ${id}`;
  if (!s) return;
  const bezeichnung = `${s.titel as string}`.slice(0, 200);
  if (s.checkliste_bezug_id) {
    await tx`update tco.cl_bezuege set termin = ${s.datum as string}, bezeichnung = ${bezeichnung} where id = ${s.checkliste_bezug_id} and termin is not null`;
    return;
  }
  if (!istGv(s.art as string)) return;
  const cfg = await cfgLesen(tx);
  if (!cfg.gv_checkliste_id) return;
  const [b] = await tx`insert into tco.cl_bezuege (checkliste_id, termin, bezeichnung) values (${cfg.gv_checkliste_id}, ${s.datum as string}, ${bezeichnung}) returning id`;
  await tx`update tco.vs_sitzungen set checkliste_bezug_id = ${b.id} where id = ${id}`;
  await tx`update tco.cl_checklisten set geaendert_am = now(), geaendert_von = ${wer} where id = ${cfg.gv_checkliste_id}`;
}

export async function sitzungAendern(tx: Db, id: number, e: KopfEingabe, wer: string) {
  await sitzungFuerAenderung(tx, id);
  await tx`
    update tco.vs_sitzungen set titel = ${e.titel.trim()}, art = ${e.art}, datum = ${e.datum},
           -- andere Nummernreihe (Vorstandssitzung ↔ Generalversammlung): Nummer freimachen, nummernOrdnen vergibt sie neu
           lfd = case when reihe is distinct from ${reiheVon(e.art)} then -id else lfd end, beginn = ${leer(e.beginn)}, ende = ${leer(e.ende)},
           ort = ${leer(e.ort)}, leitung = ${leer(e.leitung)}, protokoll_von = ${leer(e.protokoll_von)}, bemerkung = ${leer(e.bemerkung)},
           geaendert_am = now(), geaendert_von = ${wer}
     where id = ${id}`;
  if (e.online_link !== undefined) await onlineLinkSetzen(tx, id, e.online_link);
  await nummernOrdnen(tx);
  await checklisteAbgleichen(tx, id, wer);
}

/** Link zur Online-Teilnahme: an der verknüpften Veranstaltung (gilt dann auch im Vereinskalender), sonst an der Sitzung */
export async function onlineLinkSetzen(tx: Db, id: number, link: string | null | undefined) {
  const url = onlineLinkPruefen(link);
  const [s] = await tx`select event_id from tco.vs_sitzungen where id = ${id}`;
  if (s?.event_id) await tx`update tco.kal_events set online_link = ${url} where id = ${s.event_id}`;
  else await tx`update tco.vs_sitzungen set online_link = ${url} where id = ${id}`;
}

export async function sitzungLoeschen(tx: Db, id: number) {
  const s = await sitzungFuerAenderung(tx, id);
  if (s.status !== 'GEPLANT' && s.status !== 'ENTWURF') throw new BusinessError('Löschen geht nur bei geplanten Sitzungen und Protokollen im Entwurf.');
  const [sig] = await tx`select 1 from tco.vs_signaturen where sitzung_id = ${id} limit 1`;
  if (sig) throw new BusinessError('Das Protokoll ist bereits signiert – eine signierte Sitzung lässt sich nicht mehr löschen.');
  const [b] = await tx`select checkliste_bezug_id as id from tco.vs_sitzungen where id = ${id}`;
  await tx`delete from tco.vs_sitzungen where id = ${id}`;
  // Checklisten-Zuordnung der Sitzung mit entfernen, solange darin nichts abgehakt ist (sonst bleibt sie in der App Checklisten)
  if (b?.id) await tx`delete from tco.cl_bezuege x where x.id = ${b.id} and not exists (select 1 from tco.cl_erledigt e where e.bezug_id = x.id)`;
  await nummernOrdnen(tx);
}

/** Veranstaltung verknüpfen (event_id), neu anlegen (anlegen) oder lösen (beides leer) */
export async function eventSetzen(tx: Db, id: number, o: { event_id?: number | null; anlegen?: boolean }, wer: string) {
  await sitzungFuerAenderung(tx, id);
  let eventId = o.event_id ?? null;
  if (eventId) await eventPruefen(tx, eventId, id);
  else if (o.anlegen) {
    const [s] = await tx`select titel, art, datum, to_char(beginn, 'HH24:MI') as beginn, to_char(ende, 'HH24:MI') as ende, ort from tco.vs_sitzungen where id = ${id}`;
    eventId = await eventFuerSitzung(tx, { titel: s.titel as string, datum: s.datum as string, beginn: (s.beginn as string) ?? null, ende: (s.ende as string) ?? null, ort: (s.ort as string) ?? null, art: s.art as Art }, wer);
  }
  // beim Lösen die Daten der Veranstaltung in die Sitzung übernehmen, damit Datum und Ort erhalten bleiben
  await tx`
    update tco.vs_sitzungen s set
      datum = (e.beginn at time zone 'Europe/Berlin')::date,
      beginn = case when e.ganztags then s.beginn else (e.beginn at time zone 'Europe/Berlin')::time end,
      ende = case when e.ende is null or e.ganztags then s.ende else (e.ende at time zone 'Europe/Berlin')::time end,
      ort = coalesce(e.ort, s.ort), online_link = coalesce(e.online_link, s.online_link)
      from tco.kal_events e
     where s.id = ${id} and e.id = s.event_id`;
  await tx`update tco.vs_sitzungen set event_id = ${eventId}, geaendert_am = now(), geaendert_von = ${wer} where id = ${id}`;
  // Link der Sitzung an die (neue) Veranstaltung weitergeben, wenn die noch keinen hat – dort wird er ab jetzt gepflegt
  if (eventId) await tx`update tco.kal_events e set online_link = s.online_link from tco.vs_sitzungen s where s.id = ${id} and e.id = ${eventId} and e.online_link is null`;
  await nummernOrdnen(tx);
  await checklisteAbgleichen(tx, id, wer);
  if (eventId) await rueckmeldungenUebernehmen(tx, id);
  return eventId;
}

export async function statusSetzen(tx: Db, id: number, neu: Status, wer: string, darfFreigeben: boolean) {
  const s = await sitzungFuerAenderung(tx, id, { auchFreigegeben: true });
  if (s.status === neu) return;
  if (!UEBERGAENGE[s.status].includes(neu)) throw new BusinessError(`Von „${STATUS_TEXT[s.status]}“ geht es nicht nach „${STATUS_TEXT[neu]}“.`);
  if ((neu === 'FREIGEGEBEN' || s.status === 'FREIGEGEBEN') && !darfFreigeben) {
    throw new BusinessError('Protokolle freigeben bzw. die Freigabe zurücknehmen darf nur, wer das Recht zur Freigabe hat.', 403);
  }
  if (neu === 'FREIGEGEBEN') {
    const [t] = await tx`select count(*)::int as n from tco.vs_tops where sitzung_id = ${id}`;
    if (!Number(t.n)) throw new BusinessError('Ein Protokoll ohne Tagesordnungspunkte kann nicht freigegeben werden.');
    const [o] = await tx`select count(*)::int as n from tco.vs_teilnehmer where sitzung_id = ${id} and art = 'VORSTAND' and status = 'OFFEN'`;
    if (Number(o.n)) throw new BusinessError(`Bei ${o.n} Vorstandsmitglied${Number(o.n) === 1 ? '' : 'ern'} fehlt noch die Teilnahme (anwesend, entschuldigt oder fehlt).`);
  }
  const frei = neu === 'FREIGEGEBEN';
  await tx`update tco.vs_sitzungen set status = ${neu},
             freigegeben_am = ${frei ? new Date() : null}, freigegeben_von = ${frei ? wer : null},
             geaendert_am = now(), geaendert_von = ${wer} where id = ${id}`;
}

// ---------------------------------------------------------------- Teilnehmer

export async function teilnahmeSetzen(tx: Db, tid: number, status: Teilnahme, wer: string) {
  const [p] = await tx`select sitzung_id from tco.vs_teilnehmer where id = ${tid}`;
  if (!p) throw new BusinessError('Teilnehmer nicht gefunden.', 404);
  await sitzungFuerAenderung(tx, Number(p.sitzung_id));
  await tx`update tco.vs_teilnehmer set status = ${status} where id = ${tid}`;
  await beruehren(tx, Number(p.sitzung_id), wer);
}

/** alle noch offenen Teilnehmer auf einen Status setzen (z. B. „alle anwesend“) */
export async function teilnahmeAlle(tx: Db, id: number, status: Teilnahme, wer: string) {
  await sitzungFuerAenderung(tx, id);
  await tx`update tco.vs_teilnehmer set status = ${status} where sitzung_id = ${id} and status = 'OFFEN'`;
  await beruehren(tx, id, wer);
}

export async function gastAnlegen(tx: Db, id: number, g: { name: string; rolle?: string | null; status?: Teilnahme }, wer: string) {
  await sitzungFuerAenderung(tx, id);
  const [r] = await tx`insert into tco.vs_teilnehmer (sitzung_id, name, rolle, art, status) values (${id}, ${g.name.trim()}, ${leer(g.rolle)}, 'GAST', ${g.status ?? 'ANWESEND'}) returning id`;
  await beruehren(tx, id, wer);
  return Number(r.id);
}

export async function teilnehmerLoeschen(tx: Db, tid: number, wer: string) {
  const [p] = await tx`select sitzung_id from tco.vs_teilnehmer where id = ${tid}`;
  if (!p) throw new BusinessError('Teilnehmer nicht gefunden.', 404);
  await sitzungFuerAenderung(tx, Number(p.sitzung_id));
  await tx`delete from tco.vs_teilnehmer where id = ${tid}`;
  await beruehren(tx, Number(p.sitzung_id), wer);
}

// ---------------------------------------------------------------- Tagesordnung

export interface TopEingabe { titel: string; verantwortlich?: string | null; text?: string | null; status?: Top['status']; /** fehlt = unverändert */ dauer_min?: number | null }

/**
 * Neuer Punkt; o.kette setzt eine bestehende Kette fort (z. B. Thema aus dem Parkplatz), sonst wird automatisch verkettet,
 * wenn der letzte gleichnamige Punkt einer früheren Sitzung vertagt wurde.
 */
export async function topAnlegen(tx: Db, id: number, t: TopEingabe, wer: string, o: { kette?: number | null } = {}): Promise<number> {
  await sitzungFuerAenderung(tx, id);
  // vor „Verschiedenes“ einordnen, wenn es der letzte Punkt ist
  const [letzt] = await tx`select id, pos, titel from tco.vs_tops where sitzung_id = ${id} order by pos desc, id desc limit 1`;
  const vorVerschiedenes = letzt && /^verschiedenes$/i.test(String(letzt.titel).trim()) && !/^verschiedenes$/i.test(t.titel.trim());
  const pos = vorVerschiedenes ? Number(letzt.pos) : letzt ? Number(letzt.pos) + 1 : 0;
  if (vorVerschiedenes) await tx`update tco.vs_tops set pos = pos + 1 where id = ${letzt.id}`;
  const [r] = await tx`insert into tco.vs_tops (sitzung_id, pos, titel, verantwortlich, text, status, dauer_min)
                       values (${id}, ${pos}, ${t.titel.trim()}, ${await verantwortlicheNormal(tx, t.verantwortlich)}, ${leer(t.text)}, ${t.status ?? 'OFFEN'}, ${t.dauer_min ?? null}) returning id`;
  if (o.kette != null) await tx`update tco.vs_tops set kette = ${o.kette} where id = ${r.id}`;
  else await automatischVerketten(tx, Number(r.id));
  await beruehren(tx, id, wer);
  return Number(r.id);
}

export async function topAendern(tx: Db, topId: number, t: TopEingabe, wer: string) {
  const sid = await sitzungZuTop(tx, topId);
  await sitzungFuerAenderung(tx, sid);
  await tx`update tco.vs_tops set titel = ${t.titel.trim()}, verantwortlich = ${await verantwortlicheNormal(tx, t.verantwortlich)}, text = ${leer(t.text)}, status = ${t.status ?? 'OFFEN'} where id = ${topId}`;
  if (t.dauer_min !== undefined) await tx`update tco.vs_tops set dauer_min = ${t.dauer_min} where id = ${topId}`;
  await beruehren(tx, sid, wer);
}

export async function topLoeschen(tx: Db, topId: number, wer: string) {
  const sid = await sitzungZuTop(tx, topId);
  await sitzungFuerAenderung(tx, sid);
  // Thema aus dem Parkplatz ist danach wieder geparkt (zuletzt in dieser Sitzung)
  await tx`update tco.vs_themen set zuletzt_sitzung_id = ${sid}, kette = coalesce(kette, (select coalesce(kette, id) from tco.vs_tops where id = ${topId}))
            where top_id = ${topId}`;
  await tx`delete from tco.vs_tops where id = ${topId}`;
  await beruehren(tx, sid, wer);
}

/** Reihenfolge der Tagesordnungspunkte (alle Ids der Sitzung in der neuen Reihenfolge) */
export async function topsOrdnen(tx: Db, id: number, ids: number[], wer: string) {
  await sitzungFuerAenderung(tx, id);
  const vorhanden = (await tx`select id from tco.vs_tops where sitzung_id = ${id}`).map((r) => Number(r.id));
  if (vorhanden.length !== ids.length || !vorhanden.every((x) => ids.includes(x))) throw new BusinessError('Die Tagesordnung hat sich inzwischen geändert – bitte neu laden.');
  for (let i = 0; i < ids.length; i++) await tx`update tco.vs_tops set pos = ${i} where id = ${ids[i]}`;
  await beruehren(tx, id, wer);
}

// ---------------------------------------------------------------- Einträge (Beschluss, Aufgabe, Info)

export interface EintragEingabe {
  art: 'BESCHLUSS' | 'AUFGABE' | 'INFO' | 'FOLIE'; text: string;
  /** nur FOLIE */
  folie?: Partial<FolieDaten> | null;
  ja?: number | null; nein?: number | null; enthaltung?: number | null; ergebnis?: Ergebnis | null;
  verantwortlich?: string | null; faellig?: string | null; erledigt?: boolean;
}

function eintragWerte(e: EintragEingabe) {
  const b = e.art === 'BESCHLUSS', a = e.art === 'AUFGABE';
  return {
    ja: b ? e.ja ?? null : null, nein: b ? e.nein ?? null : null, enthaltung: b ? e.enthaltung ?? null : null,
    ergebnis: b ? e.ergebnis ?? ergebnisAus(e.ja, e.nein) : null,
    verantwortlich: a ? leer(e.verantwortlich) : null, faellig: a ? e.faellig || null : null,
    folie: e.art === 'FOLIE' ? folieNormalisieren({ ...(e.folie ?? {}), titel: e.text }) : null,
  };
}

export async function eintragAnlegen(tx: Db, topId: number, e: EintragEingabe, wer: string, o: { erledigtVon?: string } = {}): Promise<number> {
  const sid = await sitzungZuTop(tx, topId);
  const s = await sitzungFuerAenderung(tx, sid);
  const w = eintragWerte(e);
  w.verantwortlich = await verantwortlicheNormal(tx, w.verantwortlich);
  const nr = e.art === 'BESCHLUSS' ? await naechsteBeschlussNr(tx, s.jahr) : null;
  const [p] = await tx`select coalesce(max(pos), -1) + 1 as p from tco.vs_eintraege where top_id = ${topId}`;
  const [r] = await tx`
    insert into tco.vs_eintraege (top_id, pos, art, text, nr_jahr, nr_lfd, ja, nein, enthaltung, ergebnis, verantwortlich, faellig, erledigt_am, erledigt_von, folie, erstellt_von)
    values (${topId}, ${Number(p.p)}, ${e.art}, ${e.text.trim()}, ${nr ? s.jahr : null}, ${nr}, ${w.ja}, ${w.nein}, ${w.enthaltung}, ${w.ergebnis},
            ${w.verantwortlich}, ${w.faellig}, ${e.art === 'AUFGABE' && e.erledigt ? new Date() : null}, ${e.art === 'AUFGABE' && e.erledigt ? o.erledigtVon ?? wer : null},
            ${w.folie ? tx.json(w.folie as never) : null}, ${wer})
    returning id`;
  await beruehren(tx, sid, wer);
  return Number(r.id);
}

async function eintragSitzung(tx: Db, eid: number) {
  const [x] = await tx`select x.art, t.sitzung_id from tco.vs_eintraege x join tco.vs_tops t on t.id = x.top_id where x.id = ${eid}`;
  if (!x) throw new BusinessError('Den Eintrag gibt es nicht (mehr).', 404);
  return { art: x.art as EintragEingabe['art'], sid: Number(x.sitzung_id) };
}

export async function eintragAendern(tx: Db, eid: number, e: EintragEingabe, wer: string) {
  const alt = await eintragSitzung(tx, eid);
  await sitzungFuerAenderung(tx, alt.sid);
  if ((alt.art === 'BESCHLUSS') !== (e.art === 'BESCHLUSS')) {
    throw new BusinessError('Ein Beschluss behält seine Nummer – aus einem Beschluss wird kein anderer Eintrag und umgekehrt. Bitte löschen und neu anlegen.');
  }
  const w = eintragWerte(e);
  w.verantwortlich = await verantwortlicheNormal(tx, w.verantwortlich);
  const [vorher] = await tx`select text, verantwortlich, faellig::text as faellig, folie from tco.vs_eintraege where id = ${eid}`;
  await tx`update tco.vs_eintraege set art = ${e.art}, text = ${e.text.trim()}, ja = ${w.ja}, nein = ${w.nein}, enthaltung = ${w.enthaltung},
             ergebnis = ${w.ergebnis}, verantwortlich = ${w.verantwortlich}, faellig = ${w.faellig},
             folie = ${w.folie ? tx.json(w.folie as never) : null} where id = ${eid}`;
  // „geändert“ nur bei inhaltlicher Änderung (Text, Verantwortlich, Frist, Folie) – nicht beim bloßen Sichern
  const inhaltNeu = vorher.text !== e.text.trim() || (vorher.verantwortlich ?? null) !== (w.verantwortlich ?? null) || (vorher.faellig ?? null) !== (w.faellig || null)
    || JSON.stringify(vorher.folie ?? null) !== JSON.stringify(w.folie ?? null);
  if (inhaltNeu) await tx`update tco.vs_eintraege set geaendert_am = now(), geaendert_von = ${wer} where id = ${eid}`;
  await beruehren(tx, alt.sid, wer);
}

export async function eintragLoeschen(tx: Db, eid: number, wer: string) {
  const alt = await eintragSitzung(tx, eid);
  await sitzungFuerAenderung(tx, alt.sid);
  await tx`delete from tco.vs_eintraege where id = ${eid}`;
  await beruehren(tx, alt.sid, wer);
}

/**
 * Folie im TOP nach oben (-1) bzw. unten (+1) schieben: tauscht die Stelle mit der benachbarten Folie desselben TOP
 * (andere Einträge behalten ihre Stelle). Liefert false, wenn es keine Nachbarfolie gibt.
 */
export async function folieVerschieben(tx: Db, eid: number, richtung: -1 | 1, wer: string): Promise<boolean> {
  const alt = await eintragSitzung(tx, eid);
  if (alt.art !== 'FOLIE') throw new BusinessError('Nur Folien lassen sich hier verschieben.');
  await sitzungFuerAenderung(tx, alt.sid);
  const [x] = await tx`select top_id from tco.vs_eintraege where id = ${eid}`;
  const l = await tx`select id, pos from tco.vs_eintraege where top_id = ${x.top_id} and art = 'FOLIE' order by pos, id`;
  // Stellen eindeutig machen (ältere Einträge können dieselbe Stelle haben)
  const alle = await tx`select id from tco.vs_eintraege where top_id = ${x.top_id} order by pos, id`;
  for (const [i, r] of alle.entries()) await tx`update tco.vs_eintraege set pos = ${i} where id = ${r.id}`;
  const pos = new Map(alle.map((r, i) => [Number(r.id), i]));
  const i = l.findIndex((r) => Number(r.id) === eid);
  const n = l[i + richtung];
  if (!n) return false;
  const a = pos.get(eid)!, b = pos.get(Number(n.id))!;
  await tx`update tco.vs_eintraege set pos = ${b} where id = ${eid}`;
  await tx`update tco.vs_eintraege set pos = ${a} where id = ${n.id}`;
  await beruehren(tx, alt.sid, wer);
  return true;
}

/** Ziele für „Zur Folie“: Sitzungen, deren Protokoll noch nicht freigegeben ist, mit ihren Tagesordnungspunkten */
export async function folienZiele(db: Db) {
  const s = await db`
    select s.id, s.titel, s.art, s.jahr, s.lfd, s.reihe, coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum)::text as datum
      from tco.vs_sitzungen s left join tco.kal_events e on e.id = s.event_id
     where s.status <> 'FREIGEGEBEN' order by 7 desc, s.id desc limit 30`;
  const ids = s.map((r) => Number(r.id));
  const tops = ids.length ? await db`select id, sitzung_id, titel from tco.vs_tops where sitzung_id = any(${ids}) order by pos, id` : [];
  return s.map((r) => ({
    id: Number(r.id), nr: sitzungNr(Number(r.jahr), Number(r.lfd), r.reihe as string), titel: r.titel as string, art: r.art as string, datum: r.datum as string,
    tops: tops.filter((t) => Number(t.sitzung_id) === Number(r.id)).map((t, i) => ({ id: Number(t.id), nr: i + 1, titel: t.titel as string })),
  }));
}

/** Aufgabe erledigt / wieder offen – geht auch nach der Freigabe des Protokolls */
export async function aufgabeErledigt(tx: Db, eid: number, erledigt: boolean, wer: string) {
  const alt = await eintragSitzung(tx, eid);
  if (alt.art !== 'AUFGABE') throw new BusinessError('Nur Aufgaben lassen sich abhaken.');
  await tx`update tco.vs_eintraege set erledigt_am = ${erledigt ? new Date() : null}, erledigt_von = ${erledigt ? wer : null} where id = ${eid}`;
}

// ---------------------------------------------------------------- Arbeitsvorrat

/** offene Aufgaben (überfällig oder in 7 Tagen fällig) und Protokolle, die auf die Freigabe warten */
export async function aufgaben(db: Db, o: { aufgaben: boolean; freigabe: boolean }): Promise<Aufgabe[]> {
  const out: Aufgabe[] = [];
  if (o.aufgaben) {
    const h = heute();
    for (const a of (await aufgabenLesen(db, { offen: true, ohneAufgabe: true })).filter((x) => x.stand === 'UEBERFAELLIG' || x.stand === 'BALD')) {
      out.push({
        key: `VS_AUFGABE:${a.id}`, bereich: 'Vorstand', icon: 'task', state: a.stand === 'UEBERFAELLIG' ? 'Negative' : 'Critical',
        titel: `${a.stand === 'UEBERFAELLIG' ? 'Überfällig' : 'Fällig'}: ${a.text.length > 80 ? `${a.text.slice(0, 79)}…` : a.text}`,
        text: `${a.verantwortlich ? `${a.verantwortlich} · ` : ''}bis ${dat(a.faellig)} · aus ${a.sitzung_nr} (${a.top})`,
        datum: a.faellig ?? h, pfad: `/tco/vorstand?sitzung=${a.sitzung_id}`,
        erledigen: { text: 'erledigt', url: `/vorstand/aufgaben/${a.id}/erledigt`, body: { erledigt: true } },
      });
    }
  }
  if (o.freigabe) {
    const rows = await db`select s.id, s.jahr, s.lfd, s.reihe, s.titel, s.datum, s.geaendert_am from tco.vs_sitzungen s where s.status = 'ENTWURF' order by s.datum`;
    for (const r of rows) {
      out.push({
        key: `VS_FREIGABE:${r.id}`, bereich: 'Vorstand', icon: 'approvals', state: 'Information',
        titel: `Protokoll freigeben: ${sitzungNr(Number(r.jahr), Number(r.lfd), r.reihe as string)}`, text: `${r.titel} vom ${dat(r.datum as string)} wartet auf die Freigabe.`,
        datum: r.datum as string, pfad: `/tco/vorstand?sitzung=${r.id}`,
      });
    }
  }
  return out;
}

/**
 * Folien aus der letzten früheren Sitzung derselben Art übernehmen (z. B. letzte Generalversammlung): Folien des
 * gleichnamigen (Groß-/Kleinschreibung und Leerraum egal) oder verketteten Tagesordnungspunkts werden hinten angehängt;
 * Jahr und Kopfzeile werden zurückgesetzt (gelten dann für die neue Sitzung). Liefert die Anzahl.
 */
export async function folienAusVorjahr(tx: Db, topId: number, wer: string): Promise<number> {
  const [t] = await tx`
    select t.id, t.titel, t.kette, t.sitzung_id, s.art, coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum) as datum
      from tco.vs_tops t join tco.vs_sitzungen s on s.id = t.sitzung_id left join tco.kal_events e on e.id = s.event_id where t.id = ${topId}`;
  if (!t) throw new BusinessError('Den Tagesordnungspunkt gibt es nicht (mehr).', 404);
  await sitzungFuerAenderung(tx, Number(t.sitzung_id));
  const [v] = await tx`
    select t2.id from tco.vs_tops t2 join tco.vs_sitzungen s2 on s2.id = t2.sitzung_id left join tco.kal_events e2 on e2.id = s2.event_id
     where s2.art = ${t.art} and s2.id <> ${t.sitzung_id}
       and coalesce((e2.beginn at time zone 'Europe/Berlin')::date, s2.datum) < ${t.datum}
       and (lower(regexp_replace(trim(t2.titel), '\\s+', ' ', 'g')) = lower(regexp_replace(trim(${t.titel as string}), '\\s+', ' ', 'g'))
            or (${t.kette ?? null}::int is not null and t2.kette = ${t.kette ?? null}::int))
       and exists (select 1 from tco.vs_eintraege x where x.top_id = t2.id and x.art = 'FOLIE')
     order by coalesce((e2.beginn at time zone 'Europe/Berlin')::date, s2.datum) desc, s2.id desc limit 1`;
  if (!v) return 0;
  const folien = await tx`select text, folie from tco.vs_eintraege where top_id = ${v.id} and art = 'FOLIE' order by pos, id`;
  for (const f of folien) {
    // Beschlüsse gehören zum alten TOP: die Auswahl fällt weg
    const alt = f.folie as FolieDaten;
    const bereiche = (alt.bereiche ?? []).map((b) => (b.typ === 'BESCHLUSS' ? { ...b, eintrag_id: null } : b));
    await eintragAnlegen(tx, topId, { art: 'FOLIE', text: f.text as string, folie: { ...alt, bereiche, jahr: null, kopf: null } }, wer);
  }
  return folien.length;
}
