import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import type { ServerModule } from '../../../server/src/module.js';
import { sql } from '../../../server/src/db.js';
import { can, change, requireAuth } from '../../../server/src/auth.js';
import { BusinessError } from '../../../server/src/errors.js';
import type { Aufgabe } from '../../../server/src/lib/arbeitsvorrat.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { anlagenRoutes } from './anlagen.js';
import { dauerkostenLesen, kostenLesen, versorgungLesen } from './daten.js';
import { betragFuer, dauerFristen, dauerName, jahresBetrag, ohneBeleg, spannenText, tageAus, type Spanne } from './dauerkosten.js';
import { hausId, hausVon, imHaus } from './haus.js';
import { r2, ueberlappung } from './logik.js';
import { K } from './paperless.js';
import { liefernd } from './versorgung.js';

/** Wiederkehrende Kosten (25.12.2026): Verträge ohne Zähler und Bescheide, siehe dauerkosten.ts und docs/vermietung.md */
type App = Parameters<NonNullable<ServerModule['routes']>>[0];
const PK = { display: 'miete.kosten:display', edit: 'miete.kosten:edit' };
const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum JJJJ-MM-TT');
const datumOpt = datum.nullish().or(z.literal('')).transform((v) => v || null);
const idParam = z.object({ id: z.coerce.number().int().positive() });
const betrag = z.coerce.number().finite().min(0).max(10_000_000).transform(r2);
const de = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

const body = z.object({
  kostenart_id: z.coerce.number().int().positive(),
  einheit_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
  bezeichnung: z.string().trim().min(1, 'Bezeichnung fehlt').max(200), anbieter: opt(200), vertragsnummer: opt(100),
  geschaetzt: z.boolean().default(false),
  rhythmus: z.coerce.number().int().refine((v) => [1, 3, 6, 12].includes(v), 'Rhythmus: monatlich, vierteljährlich, halbjährlich oder jährlich').default(12),
  beginn: datum, ende: datumOpt, kuendbar: z.boolean().default(false),
  mindestlaufzeit_monate: z.coerce.number().int().min(0).max(120).default(0),
  frist_wert: z.coerce.number().int().min(0).max(365).default(3), frist_einheit: z.enum(['tage', 'wochen', 'monate']).default('monate'),
  verlaengerung_monate: z.coerce.number().int().min(0).max(60).default(12), notiz: opt(5000),
}).refine((v) => !v.ende || v.ende >= v.beginn, { message: 'Das Ende liegt vor dem Beginn.', path: ['ende'] });
const betragBody = z.object({ gueltig_ab: datum, betrag });

/** Kostenart mit Versorgungsvertrag: Dessen berechnete Kosten ersetzen alles andere – beides zusammen ergäbe eine Lücke */
async function versorgungKonflikt(o: number, b: { kostenart_id: number; beginn: string; ende: string | null }): Promise<void> {
  const v = (await versorgungLesen(o)).find((x) => liefernd(x) && x.kostenart_id === b.kostenart_id && ueberlappung(x.beginn, x.ende, b.beginn, b.ende));
  if (v) throw new BusinessError(`Die Kostenart „${v.kostenart}“ wird schon aus dem Versorgungsvertrag ${v.anbieter} berechnet. Wähle eine andere Kostenart.`);
}
/** umgekehrt beim Versorgungsvertrag: Kostenart mit laufenden wiederkehrenden Kosten ablehnen */
export async function dauerkostenKonflikt(o: number, b: { kostenart_id: number | null; beginn: string; ende: string | null }): Promise<void> {
  const d = b.kostenart_id ? (await dauerkostenLesen(o)).find((x) => x.kostenart_id === b.kostenart_id && ueberlappung(x.beginn, x.ende, b.beginn, b.ende)) : undefined;
  if (d) throw new BusinessError(`Die Kostenart „${d.kostenart}“ hat schon wiederkehrende Kosten (${dauerName(d)}). Beende sie zuerst unter Laufende Kosten → Wiederkehrend.`);
}

/**
 * Beleg zu wiederkehrenden Kosten: gleiche Kostenart (sonst fehlte der Betrag dort) und keine Überschneidung mit einem anderen
 * Beleg desselben Eintrags (sonst zählten die gemeinsamen Tage doppelt).
 */
export async function belegPruefen(d: { id: number; kostenart_id: number; bezeichnung: string }, belege: { id: number | null; kostenart_id: number; von: string | null; bis: string | null }[]): Promise<void> {
  if (belege.some((b) => b.kostenart_id !== d.kostenart_id)) throw new BusinessError(`Der Beleg hat eine andere Kostenart als „${d.bezeichnung}“.`);
  const da = await sql<{ von: string; bis: string }[]>`select von::text as von, bis::text as bis from miete.kosten where dauerkosten_id = ${d.id} and von is not null and not (id = any(${belege.flatMap((b) => (b.id ? [b.id] : []))}::int[]))`;
  const alle = [...da, ...belege.flatMap((b) => (b.von && b.bis ? [{ von: b.von, bis: b.bis }] : []))].sort((a, b) => a.von.localeCompare(b.von));
  const i = alle.findIndex((b, n) => n > 0 && alle.slice(0, n).some((a) => a.bis >= b.von));
  if (i > 0) throw new BusinessError(`Zu „${d.bezeichnung}“ gibt es für diese Zeit schon einen Beleg, beide zusammen würden doppelt zählen (ab ${de(alle[i].von)}). Passe den Leistungszeitraum an, ändere den vorhandenen Beleg, oder wähle „nein, zusätzliche Kosten“.`);
}

/** Arbeitsvorrat: Kündigungsfristen, Beitragserhöhungen und fehlende Rechnungen des Vorjahres */
export async function dauerkostenAufgaben(req: FastifyRequest, h: { id: number; nutzung: string }, name = '', haus = ''): Promise<Aufgabe[]> {
  if (!can(req, PK.display)) return [];
  const heute = tagHeute(), vorjahr = +heute.slice(0, 4) - 1;
  const [liste, belege] = await Promise.all([dauerkostenLesen(h.id), kostenLesen(h.id, `${vorjahr}-01-01`, `${vorjahr}-12-31`)]);
  const pfad = `/miete/kosten?reiter=wiederkehrend${haus}`;
  const out: Aufgabe[] = [];
  for (const d of liste) {
    const f = dauerFristen(d, heute);
    if (f.ampel !== 'gelb' && f.ampel !== 'rot') continue;
    out.push({ key: `MIETE_VERTRAG:${d.id}`, bereich: 'Vermietung', icon: 'document-text', state: f.ampel === 'rot' ? 'Negative' : 'Critical',
      titel: `${dauerName(d)}${name}`, text: f.texte.join(' '), datum: f.kuendigenBis ?? heute, pfad: `${pfad}&id=${d.id}`, stand: f.texte.join('|') });
  }
  const offen = h.nutzung === 'vermietet' ? liste.filter((d) => d.geschaetzt && ohneBeleg(d, belege, `${vorjahr}-01-01`, `${vorjahr}-12-31`).length) : [];
  if (offen.length) {
    out.push({ key: `MIETE_BELEGE:${h.id}:${vorjahr}`, bereich: 'Vermietung', icon: 'receipt', state: 'Information',
      titel: `Rechnungen ${vorjahr} erfassen: ${offen.length}${name}`, text: `Es fehlen ${offen.map((d) => d.bezeichnung).join(', ')}. Bis dahin rechnet das Portal mit dem geschätzten Betrag.`,
      datum: `${vorjahr + 1}-01-01`, pfad: `${pfad}&jahr=${vorjahr}` });
  }
  return out;
}

export function dauerkostenRoutes(app: App) {
  const eigene = async (req: FastifyRequest, id: number) => {
    const d = (await dauerkostenLesen(await hausId(req))).find((x) => x.id === id);
    if (!d) throw new BusinessError('Wiederkehrende Kosten nicht gefunden.', 404);
    return d;
  };
  /** Belege derselben Kostenart im Zeitraum, die noch nicht zugeordnet sind: zählen zusätzlich, meist ist das doppelt */
  const nichtZugeordnet = (o: number, jahr: Spanne, d: { kostenart_id: number; beginn: string; ende: string | null }) => sql<{ id: number; von: string | null; bis: string | null; datum: string; betrag: number; lieferant: string | null }[]>`
    select id, von::text as von, bis::text as bis, datum::text as datum, betrag::float8 as betrag, lieferant from miete.kosten
     where objekt_id = ${o} and kostenart_id = ${d.kostenart_id} and dauerkosten_id is null and not dauerkosten_zusatz
       and coalesce(bis, datum) >= ${jahr.von} and coalesce(von, datum) <= ${jahr.bis}
       and coalesce(bis, datum) >= ${d.beginn} and (${d.ende}::date is null or coalesce(von, datum) <= ${d.ende}) order by datum`;

  app.get('/dauerkosten', { preHandler: requireAuth(PK.display) }, async (req) => {
    const heute = tagHeute();
    const { jahr } = z.object({ jahr: z.coerce.number().int().min(2000).max(2100).default(+heute.slice(0, 4)) }).parse(req.query);
    const o = await hausId(req);
    const von = `${jahr}-01-01`, bis = `${jahr}-12-31`;
    const [liste, belege] = await Promise.all([dauerkostenLesen(o), kostenLesen(o, von, bis)]);
    const anlagen = await sql`select id, dauerkosten_id, dateiname, url, groesse, paperless_id, ablage_fehler, erstellt_von,
                 to_char(erstellt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as erstellt_am from miete.dauerkosten_anlagen
           where dauerkosten_id = any(${liste.map((d) => d.id)}::int[]) order by id`;
    const arten = new Map<number, number>();
    for (const d of liste) arten.set(d.kostenart_id, (arten.get(d.kostenart_id) ?? 0) + 1);
    return Promise.all(liste.map(async (d) => {
      const luecken = ohneBeleg(d, belege, von, bis);
      const laeuft = ueberlappung(d.beginn, d.ende, von, bis);
      return {
        ...d, fristen: dauerFristen(d, heute), jahresbetrag: jahresBetrag(d, heute > bis ? bis : heute), anlagen: anlagen.filter((a) => a.dauerkosten_id === d.id),
        /** im Jahr berechnet (ohne die Tage mit Beleg) und Stand der Belege */
        berechnet: r2(luecken.reduce((s, l) => s + betragFuer(d, l.von, l.bis), 0)),
        stand: !laeuft ? 'keine' : !luecken.length ? 'beleg' : tageAus(luecken) < laeuft.tage ? 'teilweise' : 'berechnet',
        luecken: spannenText(luecken), luecke: luecken[0] ?? null,
        // mehrere Verträge derselben Kostenart (zwei Versicherungen): keine Vermutung, welcher Beleg wozu gehört
        moeglicheBelege: arten.get(d.kostenart_id) === 1 ? await nichtZugeordnet(o, { von, bis }, d) : [],
      };
    }));
  });
  const pruefen = async (o: number, b: z.infer<typeof body>) => {
    await imHaus('kostenarten', b.kostenart_id, o);
    await imHaus('einheiten', b.einheit_id, o);
    await versorgungKonflikt(o, b);
  };
  app.post('/dauerkosten', { preHandler: requireAuth(PK.edit) }, async (req) => {
    const b = body.parse(req.body);
    const erster = z.object({ betrag }).parse(req.body);
    const o = await hausId(req);
    await pruefen(o, b);
    return change(req, async (tx) => {
      const [d] = await tx`insert into miete.dauerkosten ${tx({ ...b, objekt_id: o })} returning id`;
      await tx`insert into miete.dauerkosten_betraege (dauerkosten_id, gueltig_ab, betrag) values (${d.id}, ${b.beginn}, ${erster.betrag})`;
      return { id: d.id as number };
    });
  });
  app.put('/dauerkosten/:id', { preHandler: requireAuth(PK.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = body.parse(req.body);
    const alt = await eigene(req, id);
    await pruefen(alt.objekt_id, b);
    if (alt.rhythmus !== b.rhythmus && alt.betraege.length > 1) throw new BusinessError('Der Rhythmus gilt für alle Beträge. Beende diesen Eintrag und lege einen neuen an.');
    await change(req, async (tx) => {
      await tx`update miete.dauerkosten set ${tx(b)} where id = ${id}`;
      // zugeordnete Belege wandern mit in die neue Kostenart, sonst fehlte der Betrag dort
      if (alt.kostenart_id !== b.kostenart_id) await tx`update miete.kosten set kostenart_id = ${b.kostenart_id} where dauerkosten_id = ${id}`;
      // der erste Betrag gilt ab Beginn und wandert mit
      if (alt.beginn !== b.beginn && !alt.betraege.some((x) => x.gueltig_ab === b.beginn)) await tx`update miete.dauerkosten_betraege set gueltig_ab = ${b.beginn} where dauerkosten_id = ${id} and gueltig_ab = ${alt.beginn}
        and not exists (select 1 from miete.dauerkosten_betraege x where x.dauerkosten_id = ${id} and x.gueltig_ab > ${alt.beginn} and x.gueltig_ab < ${b.beginn})`;
    });
    return { ok: true };
  });
  app.delete('/dauerkosten/:id', { preHandler: requireAuth(PK.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { reason } = z.object({ reason: z.string().trim().min(1, 'Begründung ist Pflicht') }).parse(req.body ?? {});
    await eigene(req, id);
    await change(req, (tx) => tx`delete from miete.dauerkosten where id = ${id}`, { action: 'LOESCHEN', reason });
    return { ok: true };
  });
  app.post('/dauerkosten/:id/betraege', { preHandler: requireAuth(PK.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = betragBody.parse(req.body);
    const d = await eigene(req, id);
    if (b.gueltig_ab < d.beginn) throw new BusinessError(`Der Stichtag liegt vor dem Beginn (${de(d.beginn)}).`);
    await change(req, (tx) => tx`insert into miete.dauerkosten_betraege (dauerkosten_id, gueltig_ab, betrag) values (${id}, ${b.gueltig_ab}, ${b.betrag})
                                 on conflict (dauerkosten_id, gueltig_ab) do update set betrag = excluded.betrag`);
    return { ok: true };
  });
  app.delete('/dauerkosten/betraege/:id', { preHandler: requireAuth(PK.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    await change(req, async (tx) => {
      const [p] = await tx`select dauerkosten_id, gueltig_ab::text as gueltig_ab from miete.dauerkosten_betraege where id = ${id}`;
      if (!p) throw new BusinessError('Betrag nicht gefunden.', 404);
      const [{ n }] = await tx`select count(*)::int as n from miete.dauerkosten_betraege where dauerkosten_id = ${p.dauerkosten_id} and gueltig_ab < ${p.gueltig_ab}`;
      if (!n) throw new BusinessError('Der erste Betrag gilt ab Beginn und bleibt stehen, sonst änderten sich vergangene Jahre. Ändere ihn stattdessen.');
      await tx`delete from miete.dauerkosten_betraege where id = ${id}`;
    }, { action: 'LOESCHEN' });
    return { ok: true };
  });
  /** vorhandene Belege zuordnen (ersetzen den berechneten Betrag in ihrem Leistungszeitraum) oder als zusätzlich merken */
  app.post('/dauerkosten/:id/belege', { preHandler: requireAuth(PK.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const liste = z.array(z.coerce.number().int().positive()).max(200).default([]);
    const { ids, zusaetzlich } = z.object({ ids: liste, zusaetzlich: liste }).parse(req.body);
    const d = await eigene(req, id);
    const belege = await sql<{ id: number; kostenart_id: number; von: string; bis: string }[]>`select id, kostenart_id, von::text as von, bis::text as bis from miete.kosten
      where id = any(${ids}::int[]) and objekt_id = ${d.objekt_id} and dauerkosten_id is null and von is not null`;
    await belegPruefen(d, belege);
    return change(req, async (tx) => {
      const r = await tx`update miete.kosten set dauerkosten_id = ${id}, dauerkosten_zusatz = false where id = any(${belege.map((b) => b.id)}::int[])`;
      await tx`update miete.kosten set dauerkosten_zusatz = true where id = any(${zusaetzlich}::int[]) and objekt_id = ${d.objekt_id} and dauerkosten_id is null`;
      return { zugeordnet: r.count };
    });
  });
  anlagenRoutes(app, {
    pfad: 'dauerkosten', recht: PK, kontext: K.dauer,
    kopf: async (req, id) => {
      const d = await eigene(req, id);
      return { haus: await hausVon(req), werte: { bezeichnung: d.bezeichnung, anbieter: d.anbieter ?? '', kostenart: d.kostenart, beginn: d.beginn } };
    },
  });
}
