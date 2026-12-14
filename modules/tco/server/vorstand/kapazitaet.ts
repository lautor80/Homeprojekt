/**
 * Kapazitätsplanung im Vorstand: Belastung je Person und Monat aus Aufgaben (tco.vs_schritte) und Projekten
 * (Ressourcenplan tco.hh_projekt_arbeit, bestätigte Stunden tco.hh_projekt_zeit) gegen das Angebot der Person.
 *
 * Gespeichert ist nur das Angebot (tco.vs_kapazitaet_standard, tco.vs_kapazitaet) – alles andere wird bei jedem Lesen
 * gerechnet und ist damit immer aktuell. Rechenregeln in kapazitaet-regeln.ts.
 *
 * Woher die Stunden eines Postens kommen:
 *  - Vorgang mit Ressourcenplan: die Planzeilen der Person (nur diese – wer plant, legt fest, wer arbeitet),
 *  - Planzeile ohne Vorgang: über die Laufzeit des Projekts,
 *  - Aufgabe ohne Ressourcenplan: die Schätzung an der Aufgabe (aufwand_std), sonst die Pauschale (vs_cfg).
 * Projekte: genehmigt und in Umsetzung zählen, beantragt ist „vorgemerkt“; Ideen, Zurückgestelltes, Abgelehntes und
 * Abgeschlossenes haben keinen Bedarf (ihre Aufgaben zählen dann wie Aufgaben ohne Projekt).
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { vorgaengeTerminiert } from '../projekte/logik.js';
import { cfgLesen, vorstandLesen } from './logik.js';
import { monatsReihe, std2, summenZellen, verteilen, zellen, type IstEin, type Posten, type PostenEin, type Zelle } from './kapazitaet-regeln.js';

export interface KapPerson {
  adrnr: string; name: string; rolle: string | null; vorstand: boolean;
  /** üblicher Wert je Monat (leer = nichts hinterlegt) */
  standard: number | null;
  zellen: Zelle[];
  /** offene Posten gesamt, davon überfällig, ohne Termin und mit Pauschale gerechnet */
  offen: number; ueberfaellig: number; ohne_termin: number; pauschal: number;
  /** offene Stunden insgesamt (auch nach dem gezeigten Zeitraum) */
  rest: number;
  /** die Posten dahinter – in der Sicht im Projekt ohne Vorstandsrecht nur die des Projekts */
  posten: Posten[];
}
export interface Kapazitaet {
  monate: string[]; heute: string;
  /** Stunden je Aufgabe ohne Schätzung */
  pauschale: number;
  personen: KapPerson[]; summe: Zelle[];
  /** in der Sicht im Projekt */
  projekt?: { id: number; text: string; vorgemerkt: boolean; zaehlt: boolean };
}

const ZAEHLT = ['GENEHMIGT', 'UMSETZUNG'], VORGEMERKT = ['BEANTRAGT'];
const offenStatus = (s: string) => s === 'OFFEN' || s === 'IN_ARBEIT';
const name = (m: { nachname?: unknown; vorname?: unknown }) => [m.nachname, m.vorname].filter((x) => x && String(x).trim()).join(', ');
const pjText = (p: Record<string, unknown>) => (p.projektnr ? `${p.projektnr} ${p.bezeichnung}` : String(p.bezeichnung));

export async function pauschaleLesen(db: Db): Promise<number> {
  const [c] = await db`select aufgabe_pauschale_std::float8 as p from tco.vs_cfg where id = 1`;
  return c ? Number(c.p) : 2;
}

/** alle Posten (Bedarf) aus Projekten und Aufgaben, je Person mit Mitgliedsnummer */
async function postenLesen(db: Db, pauschale: number): Promise<PostenEin[]> {
  const out: PostenEin[] = [];
  const projekte = await db`select id, projektnr, bezeichnung, status, beginn::text as beginn, ende::text as ende from tco.hh_projekt where status = any(${[...ZAEHLT, ...VORGEMERKT]}) order by id`;
  const imProjekt = new Set<number>();
  for (const p of projekte) {
    const pid = Number(p.id);
    const projekt = { id: pid, text: pjText(p) };
    const vorgemerkt = VORGEMERKT.includes(p.status as string);
    const beginn = String(p.beginn).slice(0, 10), ende = String(p.ende).slice(0, 10) >= beginn ? String(p.ende).slice(0, 10) : beginn;
    const { vg, plan } = await vorgaengeTerminiert(db, pid, beginn);
    const arbeit = await db`select vorgang_id, adrnr, taetigkeit, sum(personen * stunden)::float8 as stunden from tco.hh_projekt_arbeit
                             where projekt_id = ${pid} group by vorgang_id, adrnr, taetigkeit order by vorgang_id nulls last, adrnr`;
    const zeit = await db`select vorgang_id, adrnr, sum(stunden)::float8 as stunden from tco.hh_projekt_zeit
                           where projekt_id = ${pid} and status = 'BESTAETIGT' and adrnr is not null group by vorgang_id, adrnr`;
    const aufwand = new Map((await db`select id, aufwand_std::float8 as a from tco.vs_schritte where projekt_id = ${pid}`).map((r) => [Number(r.id), r.a == null ? null : Number(r.a)]));
    const istVon = (vorgang: number | null, adrnr: string) => zeit.filter((z) => (z.vorgang_id ?? null) === vorgang && z.adrnr === adrnr).reduce((s, z) => s + Number(z.stunden), 0);
    // Planzeilen je Person und Vorgang zusammenfassen (das Ist wird je Person und Vorgang nur einmal abgezogen)
    const zeilen = new Map<string, { vorgang: number | null; adrnr: string; stunden: number; taetigkeit: string | null }>();
    for (const a of arbeit) {
      if (!a.adrnr) continue;
      const vorgang = a.vorgang_id == null ? null : Number(a.vorgang_id);
      const k = `${vorgang}|${a.adrnr}`;
      const z = zeilen.get(k);
      if (z) z.stunden += Number(a.stunden); else zeilen.set(k, { vorgang, adrnr: a.adrnr as string, stunden: Number(a.stunden), taetigkeit: (a.taetigkeit as string) ?? null });
    }
    const mitPlan = new Set(arbeit.filter((a) => a.vorgang_id != null).map((a) => Number(a.vorgang_id)));
    for (const z of zeilen.values()) {
      const v = z.vorgang == null ? null : vg.find((x) => x.id === z.vorgang) ?? null;
      const t = v ? plan.termine.get(String(v.id))! : null;
      out.push({
        adrnr: z.adrnr, art: 'PROJEKT', titel: v ? v.bezeichnung : z.taetigkeit || 'Arbeitseinsatz ohne Vorgang', projekt, schritt_id: v?.id ?? null,
        von: t ? t.beginn : plan.beginn < beginn ? plan.beginn : beginn, bis: t ? t.ende : plan.ende > ende ? plan.ende : ende,
        plan: std2(z.stunden), ist: std2(istVon(z.vorgang, z.adrnr)), quelle: 'RESSOURCENPLAN', erledigt: v ? !offenStatus(v.status) : false, vorgemerkt,
      });
    }
    for (const v of vg) {
      imProjekt.add(v.id);
      if (!v.adrnr || mitPlan.has(v.id) || !offenStatus(v.status)) continue;
      const t = plan.termine.get(String(v.id))!;
      const a = aufwand.get(v.id) ?? null;
      out.push({
        adrnr: v.adrnr, art: 'AUFGABE', titel: v.bezeichnung, projekt, schritt_id: v.id, von: t.beginn, bis: v.faellig && v.faellig > t.ende ? v.faellig : t.ende,
        plan: a ?? pauschale, ist: std2(istVon(v.id, v.adrnr)), quelle: a == null ? 'PAUSCHALE' : 'SCHAETZUNG', erledigt: false, vorgemerkt,
      });
    }
  }
  // Aufgaben ohne (zählendes) Projekt
  const frei = await db`
    select s.id, s.titel, s.adrnr, s.beginn::text as beginn, s.dauer, s.faellig::text as faellig, s.erstellt_am::date::text as erstellt, s.aufwand_std::float8 as aufwand,
           pj.id as pj_id, pj.projektnr, pj.bezeichnung
      from tco.vs_schritte s left join tco.hh_projekt pj on pj.id = s.projekt_id
     where s.status in ('OFFEN', 'IN_ARBEIT') and s.adrnr is not null order by s.id`;
  for (const s of frei) {
    if (imProjekt.has(Number(s.id))) continue;
    const von = (s.beginn as string) ?? (s.erstellt as string);
    const bis = (s.faellig as string) ?? (s.beginn && s.dauer != null ? tagPlus(s.beginn as string, Math.max(0, Number(s.dauer) - 1)) : null);
    out.push({
      adrnr: s.adrnr as string, art: 'AUFGABE', titel: s.titel as string, projekt: s.pj_id == null ? null : { id: Number(s.pj_id), text: pjText(s) }, schritt_id: Number(s.id),
      von, bis, plan: s.aufwand == null ? pauschale : Number(s.aufwand), ist: 0, quelle: s.aufwand == null ? 'PAUSCHALE' : 'SCHAETZUNG', erledigt: false, vorgemerkt: false,
    });
  }
  return out;
}
const tagPlus = (iso: string, n: number) => new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export interface KapFilter {
  heute: string;
  /** erster Monat (JJJJ-MM) und Anzahl */
  von: string; monate: number;
  /** Sicht im Projekt: die dort eingeplanten Personen; ohne `alles` nur die Posten des Projekts im Detail */
  projektId?: number; alles?: boolean;
}

export async function kapazitaetLesen(db: Db, f: KapFilter): Promise<Kapazitaet> {
  const monate = monatsReihe(f.von, f.monate);
  const pauschale = await pauschaleLesen(db);
  const alle = (await postenLesen(db, pauschale)).map((p) => verteilen(p, f.heute));
  const vorstand = await vorstandLesen(db, (await cfgLesen(db)).gruppe_id);
  let adrnrs = vorstand.map((v) => v.adrnr);
  let projekt: Kapazitaet['projekt'];
  if (f.projektId !== undefined) {
    const [p] = await db`select id, projektnr, bezeichnung, status from tco.hh_projekt where id = ${f.projektId}`;
    if (!p) throw new BusinessError(`Projekt ${f.projektId} nicht gefunden.`, 404);
    projekt = { id: f.projektId, text: pjText(p), vorgemerkt: VORGEMERKT.includes(p.status as string), zaehlt: ZAEHLT.includes(p.status as string) };
    const dabei = await db`
      select adrnr from tco.hh_projekt_arbeit where projekt_id = ${f.projektId} and adrnr is not null
      union select adrnr from tco.vs_schritte where projekt_id = ${f.projektId} and adrnr is not null and status <> 'ENTFAELLT'
      union select adrnr from tco.hh_projekt_zeit where projekt_id = ${f.projektId} and adrnr is not null and status = 'BESTAETIGT'`;
    adrnrs = dabei.map((r) => r.adrnr as string);
  }
  const erster = `${monate[0]}-01`, letzter = `${monate[monate.length - 1]}-31`;
  const istRoh = adrnrs.length ? await db`
    select adrnr, to_char(datum, 'YYYY-MM') as monat, projekt_id,
           coalesce(sum(stunden) filter (where status = 'BESTAETIGT'), 0)::float8 as stunden, coalesce(sum(stunden) filter (where status = 'GEMELDET'), 0)::float8 as gemeldet
      from tco.hh_projekt_zeit
     where adrnr = any(${adrnrs}) and status in ('BESTAETIGT', 'GEMELDET') and datum >= ${erster}::date and to_char(datum, 'YYYY-MM-DD') <= ${letzter}
     group by 1, 2, 3` : [];
  const ist: IstEin[] = istRoh.map((r) => ({ adrnr: r.adrnr as string, monat: r.monat as string, projekt_id: Number(r.projekt_id), stunden: Number(r.stunden), gemeldet: Number(r.gemeldet) }));
  const std = new Map((adrnrs.length ? await db`select adrnr, stunden::float8 as stunden from tco.vs_kapazitaet_standard where adrnr = any(${adrnrs})` : []).map((r) => [r.adrnr as string, Number(r.stunden)]));
  const abw = adrnrs.length ? await db`select adrnr, to_char(monat, 'YYYY-MM') as monat, stunden::float8 as stunden from tco.vs_kapazitaet where adrnr = any(${adrnrs})` : [];
  const namen = new Map((adrnrs.length ? await db`select adrnr, vorname, nachname from tco.mitglieder where adrnr = any(${adrnrs})` : []).map((m) => [m.adrnr as string, name(m)]));

  const personen: KapPerson[] = adrnrs.map((adrnr) => {
    const v = vorstand.find((x) => x.adrnr === adrnr);
    const posten = alle.filter((p) => p.adrnr === adrnr);
    const offen = posten.filter((p) => p.rest > 0);
    return {
      adrnr, name: v?.name ?? namen.get(adrnr) ?? adrnr, rolle: v?.rolle ?? null, vorstand: !!v, standard: std.get(adrnr) ?? null,
      zellen: zellen(monate, posten, ist.filter((z) => z.adrnr === adrnr),
        { standard: std.get(adrnr) ?? null, monate: new Map(abw.filter((a) => a.adrnr === adrnr).map((a) => [a.monat as string, Number(a.stunden)])) }, f.projektId),
      offen: offen.length, ueberfaellig: offen.filter((p) => p.ueberfaellig).length, ohne_termin: offen.filter((p) => p.ohne_termin).length,
      pauschal: offen.filter((p) => p.quelle === 'PAUSCHALE').length, rest: std2(offen.filter((p) => !p.vorgemerkt).reduce((s, p) => s + p.rest, 0)),
      posten: offen.filter((p) => f.projektId === undefined || f.alles || p.projekt?.id === f.projektId)
        .sort((a, b) => (a.bis ?? '9999').localeCompare(b.bis ?? '9999') || a.titel.localeCompare(b.titel, 'de')),
    };
  }).sort((a, b) => Number(b.vorstand) - Number(a.vorstand) || a.name.localeCompare(b.name, 'de'));
  return { monate, heute: f.heute, pauschale, personen, summe: summenZellen(monate, personen), ...(projekt ? { projekt } : {}) };
}

export interface AngebotEingabe { adrnr: string; standard?: number | null; monate?: { monat: string; stunden: number | null }[] }

/** Angebot sichern: üblicher Wert (null = löschen) und einzelne Monate (null = wieder der übliche Wert) */
export async function angebotSichern(tx: Db, e: AngebotEingabe, wer: string): Promise<void> {
  const [m] = await tx`select 1 from tco.mitglieder where adrnr = ${e.adrnr}`;
  if (!m) throw new BusinessError('Das Mitglied gibt es nicht.');
  if (e.standard !== undefined) {
    if (e.standard === null) await tx`delete from tco.vs_kapazitaet_standard where adrnr = ${e.adrnr}`;
    else await tx`insert into tco.vs_kapazitaet_standard (adrnr, stunden, geaendert_von) values (${e.adrnr}, ${e.standard}, ${wer})
                  on conflict (adrnr) do update set stunden = excluded.stunden, geaendert_am = now(), geaendert_von = excluded.geaendert_von
                  where tco.vs_kapazitaet_standard.stunden is distinct from excluded.stunden`;
  }
  for (const x of e.monate ?? []) {
    const tag = `${x.monat}-01`;
    if (x.stunden === null) await tx`delete from tco.vs_kapazitaet where adrnr = ${e.adrnr} and monat = ${tag}::date`;
    else await tx`insert into tco.vs_kapazitaet (adrnr, monat, stunden, geaendert_von) values (${e.adrnr}, ${tag}::date, ${x.stunden}, ${wer})
                  on conflict (adrnr, monat) do update set stunden = excluded.stunden, geaendert_am = now(), geaendert_von = excluded.geaendert_von
                  where tco.vs_kapazitaet.stunden is distinct from excluded.stunden`;
  }
}

export async function pauschaleSichern(tx: Db, stunden: number): Promise<void> {
  await tx`insert into tco.vs_cfg (id) values (1) on conflict (id) do nothing`;
  await tx`update tco.vs_cfg set aufgabe_pauschale_std = ${stunden} where id = 1`;
}
