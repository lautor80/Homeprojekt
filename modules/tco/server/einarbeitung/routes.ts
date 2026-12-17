import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB } from '../verein.js';
import { ressortsLesen } from '../vorstand/ressorts.js';
import {
  autoAbhaken, cfgLesen, cfgSpeichern, kandidatenLesen, meinePlaene, planAbhaken, planAnlegen, planeLesen, planLesen, planLoeschen, regelSpeichern, vorlageLesen,
} from './logik.js';
import { AUTO, erinnerungTage, P_EA, REGELN, type Auto, type Regel } from './regeln.js';

/**
 * Einarbeitungsplan für Neumitglieder (Issue #811).
 *  - Mitglied (tco.meinedaten:edit): GET /einarbeitung/mein, POST /einarbeitung/mein/:id/schritte/:schritt (eigener Plan, Eltern: Plan der Kinder)
 *  - Vorstand (tco.einarbeitung:display): GET /einarbeitung, GET /einarbeitung/plaene/:id
 *  - Pflege (tco.einarbeitung:edit): Plan anlegen/löschen, für andere abhaken, Vorlage, Regeln und Einstellungen
 */
const wer = (req: FastifyRequest) => req.user!.displayName || req.user!.username;
const pId = z.object({ id: z.coerce.number().int().positive() });
const pSchritt = z.object({ id: z.coerce.number().int().positive(), schritt: z.coerce.number().int().positive() });
const REGEL = Object.keys(REGELN) as [Regel, ...Regel[]];
const AUTOS = Object.keys(AUTO) as [Auto, ...Auto[]];

export async function einarbeitungRoutes(app: FastifyInstance) {
  const mitglied = { preHandler: requireAuth(P_EA.mein) };
  const ansehen = { preHandler: requireAuth(P_EA.display) };
  const pflege = { preHandler: requireAuth(P_EA.edit) };

  app.get('/einarbeitung/mein', mitglied, async (req) => {
    if (req.user!.apiKey) return { plaene: [] };
    return { plaene: await DB.begin((tx) => meinePlaene(tx, req.user!.id)) };
  });
  app.post('/einarbeitung/mein/:id/schritte/:schritt', mitglied, async (req) => {
    const p = pSchritt.parse(req.params);
    const b = z.object({ erledigt: z.boolean() }).parse(req.body);
    await change(req, (tx) => planAbhaken(tx, p.id, p.schritt, b.erledigt, wer(req), { benutzerId: req.user!.apiKey ? null : req.user!.id, vorstand: false }),
      { action: 'EINARBEITUNG_ABHAKEN', reason: `${p.id}/${p.schritt}` });
    return { ok: true };
  });

  app.get('/einarbeitung', ansehen, async (req) => {
    await DB.begin((tx) => autoAbhaken(tx));
    const c = await cfgLesen(DB);
    return {
      cfg: c, plaene: await planeLesen(DB), pflege: can(req, P_EA.edit), checklisten: can(req, 'tco.checklisten:display'),
      regeln: REGELN, auto: AUTO,
    };
  });
  app.get('/einarbeitung/plaene/:id', ansehen, async (req) => planLesen(DB, pId.parse(req.params).id));
  app.post('/einarbeitung/plaene/:id/schritte/:schritt', pflege, async (req) => {
    const p = pSchritt.parse(req.params);
    const b = z.object({ erledigt: z.boolean() }).parse(req.body);
    await change(req, (tx) => planAbhaken(tx, p.id, p.schritt, b.erledigt, wer(req), { vorstand: true }), { action: 'EINARBEITUNG_ABHAKEN', reason: `${p.id}/${p.schritt}` });
    return planLesen(DB, p.id);
  });
  app.get('/einarbeitung/kandidaten', pflege, async () => kandidatenLesen(DB));
  app.post('/einarbeitung/plaene', pflege, async (req) => {
    const b = z.object({ adrnr: z.string().min(1).max(20), start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish() }).parse(req.body);
    const id = await change(req, (tx) => planAnlegen(tx, b.adrnr, { start: b.start ?? undefined }), { action: 'EINARBEITUNG_ANLEGEN', reason: b.adrnr });
    return { id, text: id ? 'Einarbeitungsplan angelegt.' : 'Für dieses Mitglied gibt es schon einen Plan (oder keine Vorlage).' };
  });
  app.delete('/einarbeitung/plaene/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => planLoeschen(tx, id), { action: 'EINARBEITUNG_LOESCHEN', reason: String(id) });
    return { ok: true };
  });

  // Vorlage und Regeln
  app.get('/einarbeitung/vorlage', ansehen, async () => {
    const c = await cfgLesen(DB);
    const checklisten = await DB`select id, titel from tco.cl_checklisten order by lower(titel), id`;
    return {
      cfg: c, schritte: await vorlageLesen(DB, c.checkliste_id), regeln: REGELN, auto: AUTO,
      ressorts: (await ressortsLesen(DB)).map((r) => ({ id: r.id, name: r.name, handelt: r.handelt })),
      checklisten: checklisten.map((x) => ({ id: Number(x.id), titel: x.titel as string })),
    };
  });
  app.put('/einarbeitung/einstellungen', pflege, async (req) => {
    const b = z.object({
      checkliste_id: z.number().int().positive().nullable(), anlegen: z.boolean(), erinnerung: z.string().max(60).default(''),
      jugend_bis: z.number().int().min(10).max(25), ressort_jugend_id: z.number().int().positive().nullable(), ressort_sport_id: z.number().int().positive().nullable(),
    }).parse(req.body);
    let tage: number[];
    try { tage = erinnerungTage(b.erinnerung); } catch (e) { throw new BusinessError((e as Error).message); }
    await change(req, (tx) => cfgSpeichern(tx, { ...b, erinnerung_tage: tage }, wer(req)), { action: 'EINARBEITUNG_EINSTELLUNGEN', reason: '' });
    return { ok: true };
  });
  app.put('/einarbeitung/vorlage/schritte/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ regel: z.enum(REGEL), ressort_id: z.number().int().positive().nullable().default(null), auto: z.enum(AUTOS).nullable().default(null) }).parse(req.body);
    await change(req, (tx) => regelSpeichern(tx, id, b), { action: 'EINARBEITUNG_REGEL', reason: String(id) });
    return { ok: true };
  });
}

