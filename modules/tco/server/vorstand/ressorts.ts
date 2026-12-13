/**
 * Vorstandssitzungen – Zuständigkeiten (Issue 687, docs/tco/vorstand-ressorts.md): Ressorts mit zuständigem Vorstandsmitglied,
 * Vertretung und Betragsgrenze. Zuständig und Vertretung kommen aus der Vorstandsgruppe (vorstandLesen). Genutzt wird das
 * Ressort am Thema: Vorschlag des Verantwortlichen für neue Aufgaben und Hinweis, wer über einen Betrag entscheiden darf
 * (ressort-regeln.ts). Die Grenze der Umlaufbeschlüsse (umlauf.ts) ist die obere Stufe derselben Regel.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { cfgLesen, vorstandLesen } from './logik.js';
import { heute } from '../format.js';
import { abwesenheitFehler, ressortFehler, ressortGrenze, vertretungAktiv, type Grenzen } from './ressort-regeln.js';

export interface Ressort {
  id: number; name: string; beschreibung: string | null; position: number; aktiv: boolean;
  /** zuständiges Vorstandsmitglied („Vorname Nachname“) und dessen Rolle im Vorstand */
  adrnr: string | null; zustaendig: string | null; rolle: string | null;
  vertretung_adrnr: string | null; vertretung: string | null;
  /** Abwesenheit der zuständigen Person (von–bis): in dieser Zeit handelt die Vertretung */
  abwesend_von: string | null; abwesend_bis: string | null; vertretung_aktiv: boolean;
  /** wer heute handelt: die zuständige Person oder – bei Abwesenheit – die Vertretung */
  handelt_adrnr: string | null; handelt: string | null;
  /** eigene Grenze (leer = allgemeine) und die wirksame Grenze, bis zu der das Ressort allein entscheidet */
  betrag_max: number | null; grenze: number | null;
  /** zuständige Person bzw. Vertretung ist nicht (mehr) in der Vorstandsgruppe */
  hinweis: string | null;
  /** offene Themen im Parkplatz mit diesem Ressort */
  themen_offen: number;
}
export interface RessortEingabe { name: string; beschreibung?: string | null; adrnr?: string | null; vertretung_adrnr?: string | null; betrag_max?: number | null; position?: number | null; aktiv?: boolean;
  /** undefined = unverändert */ abwesend_von?: string | null; abwesend_bis?: string | null }

const leer = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
const zahl = (v: unknown) => (v == null ? null : Number(v));
const vorNach = (r: { vorname?: unknown; nachname?: unknown }) => [r.vorname, r.nachname].filter((x) => typeof x === 'string' && x.trim()).join(' ') || null;

/** Grenzen aus den Einstellungen: allgemeine Ressortgrenze und Grenze der Umlaufbeschlüsse */
export async function grenzenLesen(db: Db): Promise<Grenzen> {
  const [c] = await db`select ressort_betrag_max, umlauf_betrag_max from tco.vs_cfg where id = 1`;
  return { ressort: zahl(c?.ressort_betrag_max), umlauf: c ? zahl(c.umlauf_betrag_max) : 500 };
}

/** Ressorts in der gepflegten Reihenfolge; ohne „alle“ nur aktive */
export async function ressortsLesen(db: Db, o: { alle?: boolean; grenzen?: Grenzen; stichtag?: string } = {}): Promise<Ressort[]> {
  const stichtag = o.stichtag ?? heute();
  const g = o.grenzen ?? await grenzenLesen(db);
  const rows = await db`
    select r.*, r.abwesend_von::text as ab_von, r.abwesend_bis::text as ab_bis, z.vorname as z_vorname, z.nachname as z_nachname, v.vorname as v_vorname, v.nachname as v_nachname,
           (select count(*) from tco.vs_themen th left join tco.vs_tops t on t.id = th.top_id
             where th.ressort_id = r.id and th.abgeschlossen_am is null and th.zusammengefuehrt_in is null and (t.id is null or t.status <> 'ERLEDIGT')) as themen_offen
      from tco.vs_ressorts r
      left join tco.mitglieder z on z.adrnr = r.adrnr
      left join tco.mitglieder v on v.adrnr = r.vertretung_adrnr
     where ${!!o.alle}::boolean or r.aktiv
     order by r.position, lower(r.name), r.id`;
  if (!rows.length) return [];
  const vs = new Map((await vorstandLesen(db, (await cfgLesen(db)).gruppe_id)).map((m) => [m.adrnr, m]));
  return rows.map((r) => {
    const zustaendig = vorNach({ vorname: r.z_vorname, nachname: r.z_nachname }), vertretung = vorNach({ vorname: r.v_vorname, nachname: r.v_nachname });
    const fehlt = [r.adrnr && !vs.has(r.adrnr as string) ? zustaendig ?? 'die zuständige Person' : null,
                   r.vertretung_adrnr && !vs.has(r.vertretung_adrnr as string) ? vertretung ?? 'die Vertretung' : null].filter(Boolean);
    const abw = { vertretung_adrnr: (r.vertretung_adrnr as string) ?? null, abwesend_von: (r.ab_von as string) ?? null, abwesend_bis: (r.ab_bis as string) ?? null };
    const vertritt = vertretungAktiv(abw, stichtag);
    return {
      abwesend_von: abw.abwesend_von, abwesend_bis: abw.abwesend_bis, vertretung_aktiv: vertritt,
      handelt_adrnr: vertritt ? abw.vertretung_adrnr : (r.adrnr as string) ?? null, handelt: vertritt ? vertretung : zustaendig,
      id: Number(r.id), name: r.name as string, beschreibung: (r.beschreibung as string) ?? null, position: Number(r.position), aktiv: !!r.aktiv,
      adrnr: (r.adrnr as string) ?? null, zustaendig, rolle: r.adrnr ? vs.get(r.adrnr as string)?.rolle ?? null : null,
      vertretung_adrnr: (r.vertretung_adrnr as string) ?? null, vertretung,
      betrag_max: zahl(r.betrag_max), grenze: ressortGrenze(zahl(r.betrag_max), g),
      hinweis: fehlt.length ? `${fehlt.join(' und ')} ${fehlt.length === 1 ? 'ist' : 'sind'} nicht (mehr) in der Vorstandsgruppe` : !r.adrnr ? 'noch niemand zuständig' : null,
      themen_offen: Number(r.themen_offen),
    };
  });
}

/** Ressort für ein Thema prüfen (aktiv, vorhanden) */
export async function ressortPruefen(db: Db, id: number | null | undefined): Promise<void> {
  if (id == null) return;
  const [r] = await db`select aktiv from tco.vs_ressorts where id = ${id}`;
  if (!r) throw new BusinessError('Das Ressort gibt es nicht (mehr).');
}

/** anlegen (id leer) bzw. ändern; zuständig und Vertretung müssen in der Vorstandsgruppe sein */
export async function ressortSpeichern(tx: Db, id: number | null, e: RessortEingabe, wer: string): Promise<number> {
  const name = e.name.trim(), adrnr = leer(e.adrnr), vertretung = leer(e.vertretung_adrnr), betrag = e.betrag_max ?? null;
  const f = ressortFehler({ name, adrnr, vertretung_adrnr: vertretung, betrag_max: betrag }, await grenzenLesen(tx));
  if (f) throw new BusinessError(f);
  const af = e.abwesend_von === undefined && e.abwesend_bis === undefined ? null
    : abwesenheitFehler({ vertretung_adrnr: vertretung, abwesend_von: leer(e.abwesend_von), abwesend_bis: leer(e.abwesend_bis) });
  if (af) throw new BusinessError(af);
  const vs = new Set((await vorstandLesen(tx, (await cfgLesen(tx)).gruppe_id)).map((m) => m.adrnr));
  for (const a of [adrnr, vertretung]) {
    if (a && !vs.has(a)) throw new BusinessError('Zuständig und Vertretung müssen Mitglieder der Vorstandsgruppe sein (Einstellungen → Vorstandssitzungen).');
  }
  const [doppelt] = await tx`select 1 from tco.vs_ressorts where lower(btrim(name)) = ${name.toLowerCase()} and id is distinct from ${id}`;
  if (doppelt) throw new BusinessError(`Das Ressort „${name}“ gibt es schon.`);
  if (id == null) {
    const [r] = await tx`
      insert into tco.vs_ressorts (name, beschreibung, adrnr, vertretung_adrnr, betrag_max, position, aktiv, erstellt_von, geaendert_von)
      values (${name}, ${leer(e.beschreibung)}, ${adrnr}, ${vertretung}, ${betrag},
              ${e.position ?? tx`(select coalesce(max(position), 0) + 10 from tco.vs_ressorts)`}, ${e.aktiv ?? true}, ${wer}, ${wer})
      returning id`;
    if (e.abwesend_von !== undefined) await tx`update tco.vs_ressorts set abwesend_von = ${leer(e.abwesend_von)}, abwesend_bis = ${leer(e.abwesend_bis)} where id = ${r.id}`;
    return Number(r.id);
  }
  const r = await tx`
    update tco.vs_ressorts set name = ${name}, beschreibung = ${leer(e.beschreibung)}, adrnr = ${adrnr}, vertretung_adrnr = ${vertretung}, betrag_max = ${betrag},
                               position = coalesce(${e.position ?? null}::int, position), aktiv = coalesce(${e.aktiv ?? null}::boolean, aktiv),
                               geaendert_am = now(), geaendert_von = ${wer}
     where id = ${id} returning id`;
  if (!r.length) throw new BusinessError('Das Ressort gibt es nicht (mehr).', 404);
  // ohne Vertretung keine Abwesenheit; sonst wie eingegeben (undefined = unverändert)
  if (!vertretung) await tx`update tco.vs_ressorts set abwesend_von = null, abwesend_bis = null where id = ${id}`;
  else if (e.abwesend_von !== undefined) await tx`update tco.vs_ressorts set abwesend_von = ${leer(e.abwesend_von)}, abwesend_bis = ${leer(e.abwesend_bis)} where id = ${id}`;
  return id;
}

/** löschen – Themen mit diesem Ressort bleiben, nur ohne Ressort */
export async function ressortLoeschen(tx: Db, id: number): Promise<string> {
  const [r] = await tx`delete from tco.vs_ressorts where id = ${id} returning name`;
  if (!r) throw new BusinessError('Das Ressort gibt es nicht (mehr).', 404);
  return r.name as string;
}

/** Ressort je Tagesordnungspunkt (über das Thema des Punkts) – für Kennzeichen und Vorschlag in der Sitzung */
export async function ressortJeTop(db: Db, topIds: number[]): Promise<Map<number, { id: number; name: string; handelt_adrnr: string | null; handelt: string | null; vertretung_aktiv: boolean }>> {
  const m = new Map<number, { id: number; name: string; handelt_adrnr: string | null; handelt: string | null; vertretung_aktiv: boolean }>();
  if (!topIds.length) return m;
  const rows = await db`select top_id, ressort_id from tco.vs_themen where top_id = any(${topIds}) and ressort_id is not null`;
  if (!rows.length) return m;
  const rs = new Map((await ressortsLesen(db, { alle: true })).map((r) => [r.id, r]));
  for (const x of rows) {
    const r = rs.get(Number(x.ressort_id));
    if (r) m.set(Number(x.top_id), { id: r.id, name: r.name, handelt_adrnr: r.handelt_adrnr, handelt: r.handelt, vertretung_aktiv: r.vertretung_aktiv });
  }
  return m;
}
