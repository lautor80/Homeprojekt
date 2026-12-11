import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { suchen } from '../lib/suche.js';

/** Suche auf der Startseite (#646) – für jeden angemeldeten Benutzer, Treffer nur aus Apps, die er lesen darf */
export async function sucheRoutes(app: FastifyInstance) {
  app.get('/api/suche', { preHandler: requireAuth() }, async (req) => {
    const { q } = z.object({ q: z.string().max(100).default('') }).parse(req.query);
    return suchen(req, q);
  });
}
