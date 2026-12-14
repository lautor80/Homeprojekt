import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { heute } from '../format.js';
import { betragOpt } from '../haushalt/routes.js';
import { DB } from '../verein.js';
import { angebotSichern, kapazitaetLesen, pauschaleSichern } from './kapazitaet.js';
import { monatPlus } from './kapazitaet-regeln.js';
import { P_VS } from './logik.js';
import { meinMitglied, wer } from './routen-basis.js';

/**
 * Routen der Kapazitätsplanung (kapazitaet.ts): Gesamtsicht für alle, die Vorstandssitzungen ansehen dürfen. Das eigene
 * Angebot pflegt jede Person selbst; für andere und die Pauschale braucht es „Vorstandssitzungen pflegen“.
 * Die Sicht im Projekt liegt bei den Projekten (/projekte/:id/kapazitaet).
 */
const monat = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Monat im Format JJJJ-MM');
const stunden = betragOpt.refine((v) => v == null || (v >= 0 && v <= 744), 'Die Stunden je Monat liegen zwischen 0 und 744.');
export const kapZeitraum = z.object({ von: monat.optional(), monate: z.coerce.number().int().min(1).max(24).default(12) });
/** ohne Angabe: ab dem Vormonat – so bleibt das jüngste Ist im Blick */
export const kapVon = (von: string | undefined) => von ?? monatPlus(heute().slice(0, 7), -1);

export async function kapazitaetRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_VS.display) };

  app.get('/vorstand/kapazitaet', lesen, async (req) => {
    const q = kapZeitraum.parse(req.query);
    const k = await kapazitaetLesen(DB, { heute: heute(), von: kapVon(q.von), monate: q.monate });
    return { ...k, pflege: can(req, P_VS.edit), mein: (await meinMitglied(DB, req.user?.id))?.adrnr ?? null };
  });

  app.put('/vorstand/kapazitaet/angebot', lesen, async (req) => {
    const b = z.object({
      adrnr: z.string().trim().min(1).max(20), standard: stunden,
      monate: z.array(z.object({ monat, stunden: stunden.transform((v) => v ?? null) })).max(36).optional(),
    }).parse(req.body);
    if (!can(req, P_VS.edit) && (await meinMitglied(DB, req.user?.id))?.adrnr !== b.adrnr) {
      throw new BusinessError('Das Angebot einer anderen Person ändert nur, wer Vorstandssitzungen pflegt.', 403);
    }
    await change(req, (tx) => angebotSichern(tx, b, wer(req)), { action: 'VS_KAPAZITAET' });
    return { text: 'Angebot gesichert.' };
  });

  app.put('/vorstand/kapazitaet/pauschale', { preHandler: requireAuth(P_VS.edit) }, async (req) => {
    const b = z.object({ stunden: betragOpt.refine((v): v is number => typeof v === 'number' && v >= 0 && v <= 99, 'Die Pauschale liegt zwischen 0 und 99 Stunden.') }).parse(req.body);
    await change(req, (tx) => pauschaleSichern(tx, b.stunden), { action: 'VS_KAPAZITAET' });
    return { text: 'Pauschale gesichert.' };
  });
}
