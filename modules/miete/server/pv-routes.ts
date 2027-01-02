import { z } from 'zod';
import type { ServerModule } from '../../../server/src/module.js';
import { sql } from '../../../server/src/db.js';
import { change, requireAuth } from '../../../server/src/auth.js';
import { BusinessError } from '../../../server/src/errors.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import type { Haus } from './daten.js';
import { haeuserFuer, hausVon } from './haus.js';
import { csvDateien } from './zaehler-import.js';
import { monateAusTagen, trendRechnen } from '../../../server/src/versorgung/trend.js';
import { PV_FELDER, preisAm, pvZusammenfuehren, type StromPreis } from './pv.js';

/**
 * Balkonkraftwerk (20.12.2026, Torsten): Tageswerte der Anker-App je Haus importieren und über mehrere Jahre auswerten.
 * Eigene Rechte miete.pv:display/edit (vorbelegt aus den Zählerrechten, Migration 013).
 */
type App = Parameters<NonNullable<ServerModule['routes']>>[0];
const R = { display: 'miete.pv:display', edit: 'miete.pv:edit' };
const importDatei = z.object({ name: z.string().trim().min(1).max(300), data: z.string().regex(/^data:[^;]*;base64,/, 'Datei fehlt') });
const dateienBody = z.object({ dateien: z.array(importDatei).min(1).max(50) });

/** CSV-Dateien aus den hochgeladenen Dateien (CSV direkt, ZIP entpackt) */
function texte(dateien: z.infer<typeof importDatei>[]): { name: string; text: string }[] {
  let out;
  try {
    out = csvDateien(dateien.map((d) => ({ name: d.name, daten: Buffer.from(d.data.slice(d.data.indexOf(',') + 1), 'base64') })));
  } catch (e) { throw new BusinessError((e as Error).message); }
  if (!out.length) throw new BusinessError('Keine CSV-Datei gefunden.');
  return out.map((d) => ({ name: d.name, text: d.daten.toString('utf8') }));
}

/** Arbeitspreise der Stromverträge des Hauses (ohne Einspeisezähler; Haushaltsstrom vor Heiz-/Wärmepumpenstrom) */
async function stromPreise(o: number): Promise<StromPreis[]> {
  const rows = await sql<{ bezeichnung: string; beginn: string; ende: string | null; gueltig_ab: string; ct: number }[]>`
    select z.bezeichnung, v.beginn::text, v.ende::text, p.gueltig_ab::text, p.arbeitspreis::float8 as ct
      from miete.versorgung v join miete.zaehler z on z.id = v.zaehler_id join miete.versorgung_preise p on p.versorgung_id = v.id
     where z.objekt_id = ${o} and z.art = 'strom' and v.status <> 'angebot' and z.bezeichnung !~* 'einspeis'`;
  const haushalt = rows.filter((r) => !/heiz|wärme|waerme|wp\b/i.test(r.bezeichnung));
  return (haushalt.length ? haushalt : rows).map(({ beginn, ende, gueltig_ab, ct }) => ({ beginn, ende, gueltig_ab, ct }));
}

const SPALTEN = PV_FELDER.map((f) => `${f}::float8 as ${f}`).join(', ');

/** gespeicherte Tageswerte, auf Wunsch nur bis zum Abbau */
export async function pvTage(o: number, bis: string | null = null) {
  return sql.unsafe(`select datum::text, ${SPALTEN}, geraet, quelle from miete.pv_tage where objekt_id = $1 and ($2::date is null or datum <= $2::date) order by datum`, [o, bis]) as unknown as
    ({ datum: string; geraet: string | null; quelle: 'csv' | 'anker' } & Record<(typeof PV_FELDER)[number], number | null>)[];
}

/** Haus mit eingeschaltetem Balkonkraftwerk – sonst lägen Werte dort, wo sie niemand sieht */
export function pvHaus(h: Haus): number {
  if (!h.pv) throw new BusinessError(`Für „${h.bezeichnung}“ ist kein Balkonkraftwerk eingeschaltet. Schalte es in den Einstellungen des Hauses ein.`);
  return h.id;
}

/** Export lesen; Tage nach dem Abbau gehören nicht mehr dazu */
function exportLesen(h: Haus, dateien: z.infer<typeof dateienBody>['dateien']) {
  const o = pvHaus(h);
  const r = pvZusammenfuehren(texte(dateien));
  if (!r.tage.length) throw new BusinessError(r.fehler.join(' ') || 'Keine Tageswerte gefunden.');
  const tage = h.pv_bis ? r.tage.filter((t) => t.datum <= h.pv_bis!) : r.tage;
  if (!tage.length) throw new BusinessError('Alle Tage liegen nach dem Abbau des Balkonkraftwerks (Einstellungen des Hauses).');
  if (tage.length < r.tage.length) r.fehler.push(`${r.tage.length - tage.length} Tage nach dem Abbau werden nicht übernommen.`);
  return { o, r: { ...r, tage } };
}

export function pvRoutes(app: App) {
  /** alle Tage des gewählten Hauses mit Ersparnis je Tag (selbst genutzt × Arbeitspreis des Stromvertrags) */
  app.get('/pv', { preHandler: requireAuth(R.display) }, async (req) => {
    const haus = await hausVon(req), o = haus.id;
    const [tage, preise] = await Promise.all([haus.pv ? pvTage(o, haus.pv_bis) : [], stromPreise(o)]);
    let geschaetzt = 0;
    const mit = tage.map((t) => {
      const p = preisAm(preise, t.datum);
      if (p?.geschaetzt) geschaetzt++;
      return { ...t, ct: p?.ct ?? null, ersparnis: p ? Math.round((t.genutzt ?? 0) * p.ct) / 100 : null };
    });
    // Trend je Jahr mit Daten: eigenes Profil (volle Jahre) + typischer PV-Jahresgang + bisheriger Ertrag des Jahres
    // nach dem Abbau kommt nichts mehr: das Jahr gilt als fertig, sonst rechnete die Prognose den Ertrag aufs ganze Jahr hoch
    const ende = haus.pv_bis && haus.pv_bis < tagHeute() && tage.length ? [{ datum: `${haus.pv_bis.slice(0, 4)}-12-31`, wert: 0 }] : [];
    const m = monateAusTagen([...tage.map((t) => ({ datum: t.datum, wert: t.erzeugung ?? 0 })), ...ende]);
    const jahre = [...new Set(tage.map((t) => +t.datum.slice(0, 4)))];
    return {
      trends: m ? jahre.map((j) => trendRechnen(m, 'pv', j)) : [],
      tage: mit,
      geraet: [...tage].reverse().find((t) => t.geraet)?.geraet ?? null,
      strompreis: preise.length > 0,
      preisGeschaetzt: geschaetzt,
    };
  });

  /** Vorschau: Dateien lesen, mit dem Bestand vergleichen (neu / schon da / abweichend) */
  app.post('/pv/import/vorschau', { preHandler: requireAuth(R.edit) }, async (req) => {
    const { dateien } = dateienBody.parse(req.body);
    const { o, r } = exportLesen(await hausVon(req), dateien);
    // aus der Anker-Cloud abgerufene Tage ersetzt der Export – sie zählen hier als neu
    const bestand = new Map((await pvTage(o)).filter((t) => t.quelle === 'csv').map((t) => [t.datum, t]));
    const schonDa = r.tage.filter((t) => bestand.has(t.datum));
    const abweichendBestand = schonDa.filter((t) => PV_FELDER.some((f) => Math.abs((bestand.get(t.datum)![f] ?? 0) - (t[f] ?? 0)) > 0.0005)).map((t) => t.datum);
    return {
      geraet: r.geraet, von: r.tage[0].datum, bis: r.tage[r.tage.length - 1].datum, tage: r.tage.length,
      neu: r.tage.length - schonDa.length, vorhanden: schonDa.length, abweichendBestand,
      doppelt: r.doppelt, abweichendDateien: r.abweichend, luecken: r.luecken, fehler: r.fehler,
      erzeugung: Math.round(r.tage.reduce((s, t) => s + (t.erzeugung ?? 0), 0) * 10) / 10,
    };
  });

  /** Übernahme ins gewählte Haus – importierte Tage bleiben unverändert; aus der Anker-Cloud abgerufene Tage ersetzt der Export (maßgeblich) */
  app.post('/pv/import', { preHandler: requireAuth(R.edit) }, async (req) => {
    const { dateien } = dateienBody.parse(req.body);
    const { o, r } = exportLesen(await hausVon(req), dateien);
    return change(req, async (tx) => {
      let neu = 0;
      for (let i = 0; i < r.tage.length; i += 500) {
        const teil = r.tage.slice(i, i + 500).map((t) => ({ objekt_id: o, geraet: r.geraet, datum: t.datum, ...Object.fromEntries(PV_FELDER.map((f) => [f, t[f] ?? (/^pv\d$/.test(f) ? null : 0)])) })) as Record<string, string | number | null>[];
        const x = await tx`insert into miete.pv_tage ${tx(teil, 'objekt_id', 'datum', 'geraet', ...PV_FELDER)} on conflict (objekt_id, datum) do update set
          ${tx.unsafe(PV_FELDER.map((f) => `${f} = excluded.${f}`).join(', '))}, geraet = excluded.geraet, quelle = 'csv', erfasst_am = now() where miete.pv_tage.quelle = 'anker'`;
        neu += x.count;
      }
      // „In Betrieb seit“ noch leer: der erste Tageswert
      await tx`update miete.objekt set pv_seit = ${r.tage[0].datum} where id = ${o} and pv_seit is null`;
      return { neu, vorhanden: r.tage.length - neu, von: r.tage[0].datum, bis: r.tage[r.tage.length - 1].datum };
    });
  });

  /** Kennzahl der Startseiten-Kachel: Erzeugung im laufenden Jahr gegen denselben Zeitraum im Vorjahr (gewähltes Haus, sonst das erste mit Daten) */
  app.get('/pv/kpi', { preHandler: requireAuth(R.display) }, async (req) => {
    const ids = (await haeuserFuer(req)).filter((h) => h.pv).map((h) => h.id);
    let o: number | null = null;
    try { o = (await hausVon(req)).id; } catch { /* kein Haus gewählt */ }
    const [mitDaten] = await sql<{ objekt_id: number }[]>`
      select p.objekt_id from miete.pv_tage p join miete.objekt h on h.id = p.objekt_id where h.id = any(${ids}::int[]) and p.datum <= coalesce(h.pv_bis, 'infinity'::date) group by p.objekt_id order by (p.objekt_id = ${o ?? 0}) desc, p.objekt_id limit 1`;
    if (!mitDaten) return { wert: null };
    // Vorjahr nur über Tage, die in beiden Jahren vorhanden sind (wie die Kennzahl der App) – eine Datenlücke ist kein Einbruch
    const [z] = await sql<{ letzter: string; jahr: number; vorjahr: number | null }[]>`
      with l as (select max(p.datum) as d from miete.pv_tage p join miete.objekt h on h.id = p.objekt_id where h.id = ${mitDaten.objekt_id} and p.datum <= coalesce(h.pv_bis, 'infinity'::date))
      select l.d::text as letzter,
             coalesce(sum(t.erzeugung), 0)::float8 as jahr,
             sum(v.erzeugung) filter (where v.datum is not null)::float8 as vorjahr
        from l join miete.pv_tage t on t.objekt_id = ${mitDaten.objekt_id} and t.datum between date_trunc('year', l.d) and l.d
        left join miete.pv_tage v on v.objekt_id = t.objekt_id and v.datum = (t.datum - interval '1 year')::date
       group by l.d`;
    const [g] = await sql<{ jahr: number }[]>`
      select coalesce(sum(t.erzeugung), 0)::float8 as jahr from miete.pv_tage t
       where t.objekt_id = ${mitDaten.objekt_id} and exists (select 1 from miete.pv_tage v where v.objekt_id = t.objekt_id and v.datum = (t.datum - interval '1 year')::date)
         and t.datum between date_trunc('year', ${z.letzter}::date) and ${z.letzter}::date`;
    return { wert: Math.round(z.jahr), vorjahr: z.vorjahr === null ? null : Math.round(z.vorjahr), vergleich: Math.round(g.jahr), letzter: z.letzter, heute: tagHeute() };
  });
}
