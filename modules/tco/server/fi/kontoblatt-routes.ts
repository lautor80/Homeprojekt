import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../../../../server/src/auth.js';
import { DB, vereinLesen } from '../verein.js';
import { blaetterLesen, blattAuswahl } from './kontoblatt.js';
import { blattDatei, kontoblattPdf } from './kontoblatt-pdf.js';

const jahr = z.coerce.number().int().min(1990).max(2200);
const monat = z.preprocess((x) => (x === '' ? undefined : x), z.coerce.number().int().min(1).max(12).optional());

/** Kontoblätter unter `${basis}/kontoblaetter` – FI-Belege und Kassenprüfung nutzen dieselbe Ausgabe mit ihrem eigenen Leserecht */
export function kontoblattRoutes(app: FastifyInstance, basis: string, recht: string) {
  const lesen = { preHandler: requireAuth(recht) };
  app.get(`${basis}/kontoblaetter`, lesen, async (req) => {
    const q = z.object({ jahr, monat }).parse(req.query);
    return blattAuswahl(DB, q.jahr, q.monat ?? null);
  });
  app.get(`${basis}/kontoblaetter/pdf`, lesen, async (req, reply) => {
    const q = z.object({
      jahr, monat, fassung: z.enum(['kompakt', 'ausfuehrlich']).default('kompakt'),
      /** kommagetrennt, leer = alle Konten */
      konten: z.string().max(4000).regex(/^[\w,-]*$/, 'Kontonummern mit Komma trennen').default(''),
    }).parse(req.query);
    const b = await blaetterLesen(DB, { jahr: q.jahr, monat: q.monat ?? null, konten: q.konten.split(',').filter(Boolean) });
    const pdf = await kontoblattPdf(await vereinLesen(), b, q.fassung);
    return reply.type('application/pdf').header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(blattDatei(b, q.fassung))}`).send(pdf);
  });
}
