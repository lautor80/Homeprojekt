import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import type { ServerModule } from '../../../server/src/module.js';
import { sql } from '../../../server/src/db.js';
import { change, requireAuth } from '../../../server/src/auth.js';
import { BusinessError } from '../../../server/src/errors.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { kontextAblegen, type KontextDef } from '../../../server/src/lib/paperless-mapping.js';
import { paperless } from './paperless.js';
import { hausTagSetzen } from './dokumentzugriff.js';
import { paperlessFreiPruefen } from './zugriff.js';

/**
 * Anlagen an einem Vertrag der Vermietung (Versorgungsvertrag, wiederkehrende Kosten): Datei nach Paperless, das Portal speichert
 * nur die Verknüpfung; dazu Links und bereits abgelegte Paperless-Dokumente. Eine Routengruppe für beide Arten.
 */
type App = Parameters<NonNullable<ServerModule['routes']>>[0];
export interface AnlagenArt {
  /** Pfad unter /api/m/miete, zugleich Tabelle miete.<pfad>_anlagen mit der Spalte <pfad>_id */
  pfad: 'versorgung' | 'dauerkosten';
  recht: { display: string; edit: string };
  kontext: KontextDef;
  /** prüft den Vertrag im gewählten Haus und liefert Haus und Platzhalter für die Ablage */
  kopf: (req: FastifyRequest, id: number) => Promise<{ haus: { id: number; bezeichnung: string }; werte: Record<string, string> }>;
}

/** Portal-Adresse eines Dokuments im Paperless der Vermietung (…/api/m/miete/paperless/<id>/datei) → Paperless-ID, sonst null */
export function paperlessIdAusLink(url: string): number | null {
  let pfad: string;
  try { pfad = new URL(url, 'http://x').pathname; } catch { return null; }
  const m = /^\/api\/m\/miete\/paperless\/(\d{1,8})\/datei$/.exec(pfad);
  return m ? Number(m[1]) : null;
}

const idParam = z.object({ id: z.coerce.number().int().positive() });
const benutzer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'Portal';
export const dateiBody = z.object({ name: z.string().trim().min(1).max(200), data: z.string().regex(/^data:[^;]*;base64,/, 'Datei fehlt') });
export const dateiInhalt = (d: string) => Buffer.from(d.slice(d.indexOf(',') + 1), 'base64');

export function anlagenRoutes(app: App, a: AnlagenArt) {
  const tabelle = `miete.${a.pfad}_anlagen`;
  const spalte = `${a.pfad}_id`;
  const anlegen = (req: FastifyRequest, zeile: Record<string, unknown>) =>
    change(req, (tx) => tx`insert into ${tx(tabelle)} ${tx({ ...zeile, erstellt_von: benutzer(req) } as any)} returning id`);

  app.post(`/${a.pfad}/:id/anlagen`, { preHandler: requireAuth(a.recht.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { dateien } = z.object({ dateien: z.array(dateiBody).min(1).max(20) }).parse(req.body);
    const { haus, werte } = await a.kopf(req, id);
    const pl = await paperless();
    let ok = 0;
    const warnungen: string[] = [];
    for (const d of dateien) {
      const daten = dateiInhalt(d.data);
      const mime = d.data.slice(5, d.data.indexOf(';')) || 'application/octet-stream';
      const [row] = await anlegen(req, { [spalte]: id, dateiname: d.name, groesse: daten.length, ablage_fehler: 'Paperless verarbeitet die Datei noch' });
      const e = await kontextAblegen(pl, a.kontext, 'miete', { ...werte, objekt: haus.bezeichnung, datei: d.name, heute: tagHeute(), benutzer: benutzer(req) }, daten, d.name, {
        mime, benutzer: benutzer(req),
        nachlauf: {
          fertig: async (r) => {
            await sql`update ${sql(tabelle)} set paperless_id = ${r.id}, ablage_fehler = null where id = ${row.id}`;
            await hausTagSetzen(pl, r.id, haus.id);
          },
          fehler: (f) => { void sql`update ${sql(tabelle)} set ablage_fehler = ${String((f as Error)?.message ?? f).slice(0, 500)} where id = ${row.id}`; },
        },
      });
      warnungen.push(...e.warnungen);
      if (e.id) {
        await sql`update ${sql(tabelle)} set paperless_id = ${e.id}, ablage_fehler = null where id = ${row.id}`;
        ok++;
        const w = await hausTagSetzen(pl, e.id, haus.id);
        if (w) warnungen.push(w);
      }
    }
    const rest = dateien.length - ok;
    return { text: `${ok ? `${ok} Datei${ok === 1 ? '' : 'en'} in Paperless abgelegt.` : ''}${rest ? ` ${rest} Datei${rest === 1 ? '' : 'en'} an Paperless übergeben – die Verknüpfung folgt nach der Verarbeitung.` : ''}`.trim(), warnungen };
  });
  app.post(`/${a.pfad}/:id/links`, { preHandler: requireAuth(a.recht.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({ url: z.string().trim().url('Adresse ungültig').max(2000), bezeichnung: z.string().trim().max(200).nullish().transform((v) => v || null) }).parse(req.body);
    await a.kopf(req, id);
    // Treffer der Paperless-Suche der Vermietung („Paperless-Dokument verknüpfen“): als Paperless-Dokument verknüpfen, nicht als Link
    const plId = paperlessIdAusLink(b.url);
    if (plId) {
      await paperlessFreiPruefen(req);
      await (await paperless()).dokument(plId).catch(() => { throw new BusinessError(`Dokument ${plId} gibt es im Paperless der Vermietung nicht.`, 404); });
      await anlegen(req, { [spalte]: id, dateiname: b.bezeichnung ?? `Paperless-Dokument ${plId}`, paperless_id: plId });
      return { text: 'Paperless-Dokument verknüpft.' };
    }
    await anlegen(req, { [spalte]: id, dateiname: b.bezeichnung ?? b.url, url: b.url });
    return { text: 'Link verknüpft.' };
  });
  app.delete(`/${a.pfad}/anlagen/:id`, { preHandler: requireAuth(a.recht.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    await change(req, (tx) => tx`delete from ${tx(tabelle)} where id = ${id}`, { action: 'LOESCHEN' });
    return { text: 'Verknüpfung entfernt – das Dokument bleibt in Paperless.' };
  });
  app.get(`/${a.pfad}/anlagen/:id`, { preHandler: requireAuth(a.recht.display) }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const [x] = await sql`select url, paperless_id from ${sql(tabelle)} where id = ${id}`;
    if (!x) throw new BusinessError('Anlage nicht gefunden.', 404);
    if (x.url) return reply.redirect(x.url);
    if (!x.paperless_id) throw new BusinessError('Die Datei ist noch nicht in Paperless – bitte später öffnen.', 404);
    const d = await (await paperless()).download(x.paperless_id);
    return reply.type(d.contentType).header('content-disposition', `inline; filename="${encodeURIComponent(d.filename)}"`).send(d.data);
  });
}
