import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { kontextAblegen } from '../../../../server/src/lib/paperless-mapping.js';
import { DB, paperless, plAktiv, vereinLesen } from '../verein.js';
import { heute } from '../format.js';
import { K } from '../paperless-kontexte.js';
import { cfgLesen as zuwCfgLesen } from '../zuwendung/logik.js';
import {
  bescheidAbgleich, dokumentSetzen, P_UL, UL_ART_TEXT, UL_ARTEN, UL_GUELTIG_JAHRE, UL_VORLAUF_TAGE, unterlageLoeschen, unterlagenLesen, unterlageSichern,
} from './logik.js';

/**
 * Vereinsunterlagen (docs/tco/vereinsunterlagen.md): Register mit Ablage in Paperless. Ansehen mit tco.unterlagen:display
 * (Vorstand), pflegen mit tco.unterlagen:edit. Das Portal bietet kein Löschen in Paperless an – „Entfernen“ löst nur die
 * Verknüpfung bzw. den Eintrag im Register.
 */
const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const pId = z.object({ id: z.coerce.number().int().positive() });
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT').nullish().or(z.literal('').transform(() => null));
const schema = z.object({
  art: z.enum(UL_ARTEN), bezeichnung: z.string().trim().min(1, 'Bitte die Unterlage bezeichnen').max(200), datum, gueltig_bis: datum,
  notiz: z.string().max(2000).nullish(), aktiv: z.boolean().default(true),
});
const dateiSchema = z.object({ name: z.string().min(1).max(200), data: z.string().min(1) });
const inhalt = (s: string) => Buffer.from(s.replace(/^data:[^,]*,/, ''), 'base64');
/** Verknüpfung aus „Paperless-Dokument verknüpfen“ (Dokumentsuche) oder eine DOKID */
const dokidAus = (url: string) => { const m = /\/dokumentsuche\/dokument\/(\d+)\b/.exec(url) ?? /^\s*0*(\d{1,9})\s*$/.exec(url); return m ? Number(m[1]) : null; };

export async function unterlagenRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_UL.display) };
  const pflege = { preHandler: requireAuth(P_UL.edit) };

  app.get('/unterlagen', lesen, async (req) => {
    const unterlagen = await unterlagenLesen(DB, heute());
    return {
      unterlagen, arten: UL_ART_TEXT, gueltig_jahre: UL_GUELTIG_JAHRE, vorlauf_tage: UL_VORLAUF_TAGE, pflege: can(req, P_UL.edit),
      paperless: plAktiv(await vereinLesen()), hinweis: bescheidAbgleich(unterlagen, await zuwCfgLesen(DB)),
    };
  });

  /** Datei der Unterlage aus Paperless (ohne eigenen Paperless-Zugang) */
  app.get('/unterlagen/:id/datei', lesen, async (req, reply) => {
    const { id } = pId.parse(req.params);
    const [u] = await DB`select paperless_id from tco.vereinsunterlagen where id = ${id}`;
    if (!u?.paperless_id) throw new BusinessError('Zu dieser Unterlage ist keine Datei abgelegt.', 404);
    const d = await paperless(await vereinLesen()).download(Number(u.paperless_id));
    return reply.type(d.contentType).header('content-disposition', `inline; filename="${encodeURIComponent(d.filename)}"`).send(d.data);
  });

  app.post('/unterlagen', pflege, async (req) => {
    const b = schema.parse(req.body);
    const id = await change(req, (tx) => unterlageSichern(tx, null, b, wer(req)), { action: 'VEREINSUNTERLAGE' });
    return { id, text: `Unterlage „${b.bezeichnung}“ angelegt.` };
  });

  app.put('/unterlagen/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = schema.parse(req.body);
    await change(req, (tx) => unterlageSichern(tx, id, b, wer(req)), { action: 'VEREINSUNTERLAGE' });
    return { id, text: `Unterlage „${b.bezeichnung}“ gesichert.` };
  });

  app.post('/unterlagen/:id/loeschen', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const name = await change(req, (tx) => unterlageLoeschen(tx, id), { action: 'VEREINSUNTERLAGE' });
    return { text: `„${name}“ aus dem Register entfernt. Das Dokument bleibt in Paperless.` };
  });

  /** Datei ablegen: geht nach Paperless, das Portal merkt sich die Verknüpfung (ersetzt eine frühere Verknüpfung) */
  app.post('/unterlagen/:id/datei', { ...pflege, bodyLimit: 45 * 1024 * 1024 }, async (req) => {
    const { id } = pId.parse(req.params);
    const b = dateiSchema.parse(req.body);
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (Administration → Schnittstellen).');
    const [u] = await DB`select art, bezeichnung, datum::text as datum, gueltig_bis::text as gueltig_bis from tco.vereinsunterlagen where id = ${id}`;
    if (!u) throw new BusinessError('Die Unterlage gibt es nicht (mehr).', 404);
    const daten = inhalt(b.data);
    if (daten.length > 30 * 1024 * 1024) throw new BusinessError('Die Datei ist größer als 30 MB.');
    const werte = { datei: b.name, titel: u.bezeichnung, art: UL_ART_TEXT[u.art as keyof typeof UL_ART_TEXT] ?? u.art, datum: u.datum ?? heute(), gueltig_bis: u.gueltig_bis ?? '',
      verein: v.name, heute: heute(), benutzer: wer(req) };
    const r = await kontextAblegen(paperless(v), K.vereinsunterlage, 'tco', werte, daten, b.name, { benutzer: wer(req) });
    if (!r.id) throw new BusinessError('Hochgeladen, die DOKID ist aber noch nicht verfügbar – bitte in einer Minute das Dokument über „Paperless-Dokument verknüpfen“ zuordnen.');
    await change(req, (tx) => dokumentSetzen(tx, id, { paperless_id: r.id!, dateiname: b.name, groesse: daten.length }, wer(req)), { action: 'VEREINSUNTERLAGE' });
    return { text: `„${b.name}“ in Paperless abgelegt (DOKID ${String(r.id).padStart(6, '0')}).`, warnungen: r.warnungen };
  });

  /** vorhandenes Paperless-Dokument verknüpfen (Suche im Anlagen-Rahmen oder DOKID) */
  app.post('/unterlagen/:id/verknuepfen', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ url: z.string().min(1).max(500), bezeichnung: z.string().max(200).nullish() }).parse(req.body);
    const dok = dokidAus(b.url);
    if (!dok) throw new BusinessError('Bitte ein Dokument über „Paperless-Dokument verknüpfen“ wählen oder die DOKID angeben – andere Adressen kann das Register nicht verknüpfen.');
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (Administration → Schnittstellen).');
    const pl = paperless(v);
    if (!await pl.existiert(dok)) throw new BusinessError(`Das Dokument ${String(dok).padStart(6, '0')} gibt es in Paperless nicht.`, 404);
    const d = await pl.dokument(dok);
    const name = (b.bezeichnung?.trim() || (d.original_file_name as string) || (d.title as string) || `Dokument ${dok}`).slice(0, 200);
    await change(req, (tx) => dokumentSetzen(tx, id, { paperless_id: dok, dateiname: name, groesse: null }, wer(req)), { action: 'VEREINSUNTERLAGE' });
    return { text: `Dokument ${String(dok).padStart(6, '0')} verknüpft.` };
  });

  /** Verknüpfung lösen – das Dokument bleibt in Paperless */
  app.delete('/unterlagen/:id/datei', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => dokumentSetzen(tx, id, null, wer(req)), { action: 'VEREINSUNTERLAGE' });
    return { text: 'Verknüpfung gelöst. Das Dokument bleibt in Paperless.' };
  });
}
