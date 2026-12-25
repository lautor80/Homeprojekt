import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import type { ServerModule } from '../../../server/src/module.js';
import type { Aufgabe } from '../../../server/src/lib/arbeitsvorrat.js';
import { change, requireAuth } from '../../../server/src/auth.js';
import { sql, type Tx } from '../../../server/src/db.js';
import { BusinessError } from '../../../server/src/errors.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { betragText } from '../../../server/src/zahlen.js';
import { kostenartenLesen, vertraegeLesen, zaehlerLesen, zeitraeumeLesen, type VertragZeile } from './daten.js';
import { vertragHaus } from './haus.js';
import { abrechnungsFrist, konditionAm, plusTage, r2, standAm, ueberlappung, unterzaehler, zeitraumFuer, type Zeitraum } from './logik.js';
import { annahmenAbgleichen } from './mieten-automatik.js';

/**
 * Mieterwechsel (25.12.2026): alles, was zu einem Auszug gehört, an einer Stelle – Mietende, Zählerstände, Nachmieter,
 * Abrechnung, Kaution und Zugang. Der Stand jedes Schritts ergibt sich aus den Daten, nichts wird doppelt gepflegt.
 */
type App = Parameters<NonNullable<ServerModule['routes']>>[0];
const STAMM = { display: 'miete.stammdaten:display', edit: 'miete.stammdaten:edit' };
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum JJJJ-MM-TT');
const datumOpt = datum.nullish().or(z.literal('')).transform((v) => v || null);
const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const idParam = z.object({ id: z.coerce.number().int().positive() });
const de = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

export type KautionArt = 'eingang' | 'zinsen' | 'abzug' | 'rueckzahlung';
/** was der Vermieter noch hält: Eingänge und Zinsen abzüglich Abzügen und Rückzahlungen */
export const kautionSaldo = (b: { art: KautionArt; betrag: number }[]) =>
  r2(b.reduce((s, x) => s + (x.art === 'eingang' || x.art === 'zinsen' ? x.betrag : -x.betrag), 0));

/** Zähler, die den eigenen Verbrauch einer Wohnung bestimmen: ihre eigenen und, bei Differenzmessung, der Hauptzähler mit allen dahinter */
async function wechselZaehler(o: number, einheitId: number) {
  const [zs, arten] = await Promise.all([zaehlerLesen(o), kostenartenLesen(o, true)]);
  const ids = new Set(zs.filter((x) => x.einheit_id === einheitId).map((x) => x.id));
  for (const k of arten) if (k.schluessel === 'verbrauch' && k.rest_einheit_id === einheitId && k.zaehler_id) for (const x of [k.zaehler_id, ...unterzaehler(zs, k.zaehler_id).map((u) => u.id)]) ids.add(x);
  return zs.filter((x) => x.aktiv && ids.has(x.id));
}
type WZaehler = Awaited<ReturnType<typeof wechselZaehler>>[number];
/** Stand zum Auszug: abgelesen am letzten Miettag oder am Tag danach – genauso rechnet die Abrechnung */
const standZum = (zz: WZaehler, ende: string) => zz.ablesungen.find((a) => a.datum === ende) ?? zz.ablesungen.find((a) => a.datum === plusTage(ende, 1)) ?? null;

/** Abrechnungszeitraum, in dem ein Tag liegt */
const zeitraumMit = (d: string, hinterlegt: Zeitraum[]): Zeitraum => {
  const j = +d.slice(0, 4);
  return [zeitraumFuer(j, hinterlegt), zeitraumFuer(j + 1, hinterlegt)].find((x) => d >= x.von && d <= x.bis) ?? zeitraumFuer(j, hinterlegt);
};

/** zwei Mietverhältnisse in derselben Wohnung dürfen sich nicht überschneiden: Die Abrechnung ließe sonst eines weg */
export async function ueberschneidungPruefen(tx: Tx, v: { id?: number; einheit_id: number; beginn: string; ende: string | null }): Promise<void> {
  await tx`select id from miete.einheiten where id = ${v.einheit_id} for update`;
  const andere = await tx`select name, beginn::text as beginn, ende::text as ende from miete.vertraege where einheit_id = ${v.einheit_id} and id <> ${v.id ?? 0}`;
  const x = andere.find((a) => ueberlappung(a.beginn as string, a.ende as string | null, v.beginn, v.ende));
  if (x) throw new BusinessError(`In der Wohnung gibt es in dieser Zeit schon das Mietverhältnis ${x.name} (${de(x.beginn as string)} – ${x.ende ? de(x.ende as string) : 'unbefristet'}). ${x.ende ? 'Wähle einen anderen Zeitraum.' : 'Trage dort zuerst das Mietende ein.'}`);
}

const kautionLesen = async (ids: number[]) => (await sql`select id, vertrag_id, datum::text as datum, art, betrag::float8 as betrag, notiz
  from miete.kautionen where vertrag_id = any(${ids}::int[]) order by datum, id`) as unknown as { id: number; vertrag_id: number; datum: string; art: KautionArt; betrag: number; notiz: string | null }[];

/** Kautionsstand für die Liste der Mietverhältnisse */
export async function kautionenJeVertrag(ids: number[]): Promise<Map<number, number>> {
  const bs = await kautionLesen(ids);
  return new Map(ids.map((id) => [id, kautionSaldo(bs.filter((b) => b.vertrag_id === id))]));
}

/** offene Punkte nach einem Auszug: fehlende Zwischenstände und eine nicht abgerechnete Kaution */
export async function wechselAufgaben(o: number, name: string, haus: string): Promise<Aufgabe[]> {
  const heute = tagHeute();
  const out: Aufgabe[] = [];
  const vs = (await vertraegeLesen(o)).filter((v) => v.ende && v.ende <= plusTage(heute, 7) && v.ende >= `${+heute.slice(0, 4) - 3}-01-01`);
  if (!vs.length) return out;
  const [salden, zeitraeume, fest] = await Promise.all([kautionenJeVertrag(vs.map((v) => v.id)), zeitraeumeLesen(o),
    sql`select vertrag_id, jahr from miete.abrechnungen where vertrag_id = any(${vs.map((v) => v.id)}::int[])`]);
  for (const v of vs) {
    const pfad = `/miete/haus?wechsel=${v.id}${haus}`;
    const jahr = zeitraumMit(v.ende!, zeitraeume).jahr;
    const abgerechnet = fest.some((f) => f.vertrag_id === v.id && f.jahr === jahr);
    if (!abgerechnet && v.ende! >= plusTage(heute, -365)) {
      const ohne = (await wechselZaehler(o, v.einheit_id)).filter((x) => !standZum(x, v.ende!));
      if (ohne.length) out.push({ key: `MIETE_AUSZUG:${v.id}`, bereich: 'Vermietung', icon: 'measure', state: 'Critical', titel: `Zählerstände zum Auszug: ${v.name} (${v.einheit})${name}`,
        text: `${ohne.map((x) => x.bezeichnung).join(', ')} am ${de(v.ende!)} ablesen. Ohne Zwischenstand schätzt die Abrechnung den Verbrauch.`, datum: v.ende!, pfad, stand: ohne.map((x) => x.id).join(',') });
    }
    const saldo = salden.get(v.id) ?? 0;
    if (saldo > 0 && v.ende! < heute) {
      // Richtwert: nach sechs Monaten sollte die Kaution abgerechnet sein (keine feste Frist im Gesetz)
      const spaet = v.ende! < plusTage(heute, -182);
      out.push({ key: `MIETE_KAUTION:${v.id}`, bereich: 'Vermietung', icon: 'money-bills', state: spaet ? 'Critical' : 'Information', titel: `Kaution abrechnen: ${v.name} (${v.einheit})${name}`,
        text: `${betragText(saldo)} € sind noch nicht zurückgezahlt oder verrechnet. Ausgezogen am ${de(v.ende!)}.`, datum: v.ende!, pfad, betrag: saldo, stand: String(saldo) });
    }
  }
  return out;
}

export function mieterwechselRoutes(app: App) {
  const vertragLesen = async (id: number): Promise<{ v: VertragZeile; o: number; alle: VertragZeile[] }> => {
    const o = await vertragHaus(id);
    const alle = await vertraegeLesen(o);
    return { v: alle.find((x) => x.id === id)!, o, alle };
  };

  app.get('/vertraege/:id/wechsel', { preHandler: requireAuth(STAMM.display) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { v, o, alle } = await vertragLesen(id);
    const heute = tagHeute();
    const [kaution, zugang, zeitraeume] = await Promise.all([kautionLesen([id]),
      sql`select u.id::text as user_id, u.display_name as name, z.gesperrt_ab::text as gesperrt_ab from miete.zugriff z join core.users u on u.id = z.user_id where z.vertrag_id = ${id} order by u.display_name`,
      zeitraeumeLesen(o)]);
    const [soll] = await sql`select kaution::float8 as kaution, kaution_anlage from miete.vertraege where id = ${id}`;
    const basis = { vertrag: v, heute, kaution: { soll: soll.kaution as number | null, anlage: soll.kaution_anlage as string | null, buchungen: kaution, saldo: kautionSaldo(kaution),
      /** § 551 BGB: höchstens drei Kaltmieten (Miete bei Mietbeginn) */
      hoechstens: r2(3 * Number(konditionAm(v.konditionen ?? [], v.beginn)?.kaltmiete ?? v.konditionen?.[0]?.kaltmiete ?? 0)) }, zugang };
    if (!v.ende) return { ...basis, zaehler: [], nachmieter: null, abrechnung: null };
    const jahr = zeitraumMit(v.ende, zeitraeume);
    const [abr] = await sql`select id, versendet_am::text as versendet_am from miete.abrechnungen where vertrag_id = ${id} and jahr = ${jahr.jahr}`;
    const nach = alle.filter((x) => x.einheit_id === v.einheit_id && x.beginn > v.ende!).sort((a, b) => a.beginn.localeCompare(b.beginn))[0] ?? null;
    return {
      ...basis,
      zaehler: (await wechselZaehler(o, v.einheit_id)).map((x) => {
        const s = standZum(x, v.ende!);
        return { id: x.id, bezeichnung: x.bezeichnung, nummer: x.nummer, masseinheit: x.masseinheit, stand: s ? { datum: s.datum, stand: s.stand } : null, geschaetzt: s ? null : standAm(x.ablesungen, v.ende!) };
      }),
      nachmieter: nach && { id: nach.id, name: nach.name, beginn: nach.beginn, leerTage: Math.round((Date.parse(nach.beginn) - Date.parse(v.ende)) / 86_400_000) - 1 },
      abrechnung: { jahr: jahr.jahr, bis: jahr.bis, frist: abrechnungsFrist(jahr.bis), stand: !abr ? 'offen' : abr.versendet_am ? 'versendet' : 'festgeschrieben', versendet_am: (abr?.versendet_am as string | null) ?? null },
    };
  });

  /** Mietende und neue Anschrift; ein leeres Ende nimmt den Auszug zurück */
  app.put('/vertraege/:id/auszug', { preHandler: requireAuth(STAMM.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({ ende: datumOpt, anschrift: opt(500), email: opt(200) }).parse(req.body);
    await change(req, async (tx) => {
      const [v] = await tx`select einheit_id, beginn::text as beginn from miete.vertraege where id = ${id} for update`;
      if (!v) throw new BusinessError('Mietverhältnis nicht gefunden.', 404);
      if (b.ende && b.ende < (v.beginn as string)) throw new BusinessError('Das Mietende liegt vor dem Mietbeginn.');
      await ueberschneidungPruefen(tx, { id, einheit_id: v.einheit_id as number, beginn: v.beginn as string, ende: b.ende });
      const [f] = await tx`select jahr from miete.abrechnungen where vertrag_id = ${id} and ${b.ende ?? '9999-12-31'}::date < bis limit 1`;
      if (f) throw new BusinessError(`Die Abrechnung ${f.jahr} ist für eine längere Mietzeit festgeschrieben. Öffne sie zuerst wieder.`);
      await tx`update miete.vertraege set ${tx(b)} where id = ${id}`;
    });
    await annahmenNachziehen(req, id);
    return { ok: true };
  });

  /** angenommene Mieten folgen dem neuen Mietende */
  const annahmenNachziehen = async (req: FastifyRequest, id: number) => {
    const { v } = await vertragLesen(id);
    await change(req, (tx) => annahmenAbgleichen(tx, [v]));
  };

  // ------------------------------------------------------------------ Kaution
  app.put('/vertraege/:id/kaution', { preHandler: requireAuth(STAMM.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({ kaution: z.coerce.number().min(0).transform(r2).nullish().transform((x) => x ?? null), kaution_anlage: opt(300) }).parse(req.body);
    await change(req, (tx) => tx`update miete.vertraege set ${tx(b)} where id = ${id}`);
    return { ok: true };
  });
  app.post('/vertraege/:id/kaution', { preHandler: requireAuth(STAMM.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({ datum, art: z.enum(['eingang', 'zinsen', 'abzug', 'rueckzahlung']), betrag: z.coerce.number().transform(r2).pipe(z.number().positive('Der Betrag muss größer als 0 sein.')), notiz: opt(500) })
      .refine((x) => x.art !== 'abzug' || x.notiz, { message: 'Bei einem Abzug gib den Grund an.', path: ['notiz'] }).parse(req.body);
    return change(req, async (tx) => {
      const [v] = await tx`select id from miete.vertraege where id = ${id} for update`;
      if (!v) throw new BusinessError('Mietverhältnis nicht gefunden.', 404);
      if (b.art === 'abzug' || b.art === 'rueckzahlung') {
        const saldo = kautionSaldo((await tx`select art, betrag::float8 as betrag from miete.kautionen where vertrag_id = ${id}`) as unknown as { art: KautionArt; betrag: number }[]);
        if (b.betrag > saldo + 0.001) throw new BusinessError(`Von der Kaution sind nur noch ${betragText(saldo)} € da.`);
      }
      return (await tx`insert into miete.kautionen ${tx({ ...b, vertrag_id: id })} returning id`)[0];
    });
  });
  app.delete('/kautionen/:id', { preHandler: requireAuth(STAMM.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { reason } = z.object({ reason: z.string().trim().min(1, 'Begründung ist Pflicht') }).parse(req.body ?? {});
    await change(req, async (tx) => {
      const [k] = await tx`select vertrag_id from miete.kautionen where id = ${id}`;
      if (!k) throw new BusinessError('Buchung nicht gefunden.', 404);
      await tx`select id from miete.vertraege where id = ${k.vertrag_id} for update`;
      await tx`delete from miete.kautionen where id = ${id}`;
      const saldo = kautionSaldo((await tx`select art, betrag::float8 as betrag from miete.kautionen where vertrag_id = ${k.vertrag_id}`) as unknown as { art: KautionArt; betrag: number }[]);
      if (saldo < 0) throw new BusinessError('Dann wäre mehr zurückgezahlt als eingegangen. Lösche zuerst die Rückzahlung oder den Abzug.');
    }, { action: 'LOESCHEN', reason });
    return { ok: true };
  });

  /** Zugang der Mieter dieses Mietverhältnisses beenden (ab einem Tag) oder wieder öffnen */
  app.put('/vertraege/:id/zugang', { preHandler: requireAuth(STAMM.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { gesperrt_ab } = z.object({ gesperrt_ab: datumOpt }).parse(req.body);
    await change(req, (tx) => tx`update miete.zugriff set gesperrt_ab = ${gesperrt_ab} where vertrag_id = ${id}`);
    return { ok: true };
  });
}
