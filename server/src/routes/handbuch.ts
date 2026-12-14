import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { heute } from '../datum.js';
import { BusinessError } from '../errors.js';
import { kopfVon, ordnerLesen, zusammen, type Handbuch } from '../lib/handbuch.js';
import { handbuchDrucken, type Marke } from '../lib/handbuch-pdf.js';
import { activeModules } from '../modules.js';

/**
 * Anwenderhandbuch (13.12.2026) – für jeden angemeldeten Benutzer. Die Kapitel kommen aus den Ordnern der aktiven Module
 * (ServerModule.anwenderhandbuch). Welche Kapitel jemand sieht, entscheidet die Oberfläche nach den Apps seines Menüs
 * (web/src/handbuch.ts), wie bei den Erklärvideos: Die Texte erklären nur die Bedienung und sind nicht vertraulich.
 * Beschreibung: docs/portal/anwenderhandbuch.md
 */
let gemerkt: Handbuch | null = null;
export function handbuchLaden(): Handbuch {
  // im Betrieb ändern sich die Dateien nicht (Teil der Auslieferung); in Entwicklung und Test jedes Mal frisch lesen
  if (gemerkt && process.env.NODE_ENV === 'production') return gemerkt;
  gemerkt = zusammen(activeModules().flatMap((m) => (m.anwenderhandbuch ? [ordnerLesen(m.id, m.anwenderhandbuch.verzeichnis)] : [])));
  return gemerkt;
}

async function marke(): Promise<Marke> {
  const m = activeModules().find((x) => x.anwenderhandbuch?.marke);
  return m ? m.anwenderhandbuch!.marke!() : { name: 'Portal' };
}

export async function handbuchRoutes(app: FastifyInstance) {
  const angemeldet = { preHandler: requireAuth() };

  /** Inhaltsverzeichnis: Teile und Kapitel ohne Text */
  app.get('/api/hilfe/handbuch', angemeldet, async () => {
    const h = handbuchLaden();
    return { titel: h.titel, teile: h.teile, kapitel: h.kapitel.map(kopfVon) };
  });

  app.get('/api/hilfe/handbuch/kapitel/:id', angemeldet, async (req) => {
    const { id } = z.object({ id: z.string().max(120) }).parse(req.params);
    const k = handbuchLaden().kapitel.find((x) => x.id === id);
    if (!k) throw new BusinessError('Kapitel nicht gefunden.', 404);
    return k;
  });

  /** Handbuch als PDF: kapitel = Ids, durch Komma getrennt (die Oberfläche schickt, was der Benutzer sieht); ohne Angabe alle */
  app.get('/api/hilfe/handbuch/pdf', angemeldet, async (req, reply) => {
    const q = z.object({ kapitel: z.string().max(8000).optional() }).parse(req.query);
    const h = handbuchLaden();
    const ids = q.kapitel ? new Set(q.kapitel.split(',')) : null;
    const kapitel = h.kapitel.filter((k) => !ids || ids.has(k.id));
    if (!kapitel.length) throw new BusinessError('Kein Kapitel zum Drucken gewählt.');
    const pdf = await handbuchDrucken(h, kapitel, await marke(), heute());
    return reply.type('application/pdf').header('cache-control', 'private, no-store')
      .header('content-disposition', `inline; filename="Anwenderhandbuch.pdf"`).send(pdf);
  });
}
