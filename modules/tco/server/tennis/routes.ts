import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { sql } from '../../../../server/src/db.js';
import { P_TOUR } from '../tour/regeln.js';

/**
 * Tennissimulator (Reiter „Training“ der Club-Tour): Das Spiel rechnet im Browser. Der Server merkt je Benutzer nur den Stand
 * (Profil, Einstellungen samt Schwierigkeitsgrad, Übungsstände, letzte Spiele, „Anleitung gesehen“) – GET und PUT /tennis. Ohne Änderungsbeleg: Es sind Spielstände, keine
 * Vereinsdaten. Es gilt das Recht der Club-Tour (tco.tour:edit); ein eigenes Recht gibt es seit Migration 268 nicht mehr.
 */
const GRENZE = 40_000;
const profil = z.object({
  name: z.string().max(30), lk: z.number().min(1).max(25), hand: z.enum(['rechts', 'links']),
  vorhand: z.number().min(-2).max(2), rueckhand: z.number().min(-2).max(2), laufen: z.number().min(-2).max(2), netz: z.number().min(-2).max(2), aufschlag: z.number().min(-2).max(2),
  stil: z.enum(['allround', 'grundlinie', 'konter', 'angriff', 'netz', 'slice']),
});
const daten = z.object({
  profil, eigener: profil.nullable(),
  einst: z.object({ belag: z.enum(['sand', 'halle', 'hart']), format: z.enum(['tiebreak', 'kurz', 'satz', 'match']), zeit: z.enum(['echt', 'lupe', 'halt']), ton: z.boolean(), gegner: z.string().max(20),
    // Schwierigkeitsgrad: fehlt in älteren Ständen (dann Einsteiger)
    grad: z.enum(['einsteiger', 'fortgeschritten', 'profi']).optional() }),
  uebungen: z.record(z.string().max(20), z.object({ beste: z.number().min(0).max(100), sterne: z.number().int().min(0).max(3), versuche: z.number().int().min(0), grad: z.number().int().min(0).max(2).optional() })),
  spiele: z.array(z.object({ am: z.string().max(30), modus: z.enum(['match', 'coach']), gegner: z.string().max(30), ergebnis: z.string().max(30), sieg: z.boolean(), taktik: z.number().min(0).max(100) })).max(30),
  /** die Anleitung wurde durchgespielt oder übersprungen */ tutorial: z.boolean().optional(),
});

export async function tennisRoutes(app: FastifyInstance) {
  const recht = { preHandler: requireAuth(P_TOUR.edit) };
  app.get('/tennis', recht, async (req) => {
    if (!req.user!.id || req.user!.apiKey) return { daten: null };
    const [r] = await sql`select daten from tco.tennis_stand where user_id = ${req.user!.id}`;
    return { daten: r?.daten ?? null };
  });
  app.put('/tennis', recht, async (req) => {
    if (!req.user!.id || req.user!.apiKey) throw new BusinessError('Der Spielstand gehört zu einem angemeldeten Benutzer.');
    const b = z.object({ daten }).parse(req.body);
    if (JSON.stringify(b.daten).length > GRENZE) throw new BusinessError('Der Spielstand ist zu groß.');
    await sql`insert into tco.tennis_stand (user_id, daten) values (${req.user!.id}, ${sql.json(b.daten)})
              on conflict (user_id) do update set daten = excluded.daten, geaendert_am = now()`;
    return { ok: true };
  });
}
