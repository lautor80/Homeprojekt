/**
 * Fotos aus Immich auswählen (Folien der Vorstandssitzungen, Veröffentlichen): Alben, Fotos eines Albums und Miniaturen
 * über die Schnittstelle „Immich“ des Vereins. Der Browser spricht nie selbst mit Immich – der API-Schlüssel bleibt im Portal.
 * Zugriff: wer Folien pflegen (tco.vorstand:folie), Beiträge bearbeiten (tco.veroeffentlichen:edit) oder die Verzehr-Preisliste pflegen (tco.verzehr:admin) darf.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../../../server/src/auth.js';
import { BusinessError } from '../../../server/src/errors.js';
import { ImmichError } from '../../../server/src/lib/immich.js';
import { hasPermission } from '../../../server/src/permissions.js';
import { immichLesen } from './immich.js';
import { verwendungen } from './veroeffentlichen/bild-verwendung.js';

/** Rechte, mit denen die Auswahl offen ist (eines genügt) */
export const IMMICH_AUSWAHL_RECHTE = ['tco.vorstand:folie', 'tco.veroeffentlichen:edit', 'tco.verzehr:admin'];
/** höchstens so viele Fotos je Album in der Auswahl (neueste zuerst) */
export const IMMICH_AUSWAHL_MAX = 200;
const kennung = z.string().uuid('Das ist keine Kennung eines Immich-Fotos.');

async function zugang() {
  const i = await immichLesen();
  if (!i) throw new BusinessError('Immich ist nicht eingerichtet (Administration → Schnittstellen → Immich).');
  return i.immich;
}
/** Fehler von Immich als verständliche Meldung (kein 500) */
async function mitImmich<T>(tun: () => Promise<T>): Promise<T> {
  try { return await tun(); } catch (e) {
    if (e instanceof ImmichError) throw new BusinessError(e.message, e.status === 404 ? 404 : 502);
    throw e;
  }
}

export async function immichRoutes(app: FastifyInstance) {
  const angemeldet = requireAuth();
  const darf = {
    preHandler: async (req: FastifyRequest, reply: FastifyReply) => {
      await angemeldet(req, reply);
      if (reply.sent) return;
      if (!IMMICH_AUSWAHL_RECHTE.some((r) => hasPermission(req.user!.permissions, r))) return reply.code(403).send({ message: 'Keine Berechtigung für die Auswahl aus Immich.' });
    },
  };

  /** Alben des Immich-Zugangs; eingerichtet = false: Schnittstelle fehlt (kein Fehler, die Oberfläche blendet die Auswahl aus) */
  app.get('/immich/alben', darf, async () => {
    const i = await immichLesen();
    if (!i) return { eingerichtet: false, album: null, alben: [] };
    return { eingerichtet: true, album: i.album, alben: await mitImmich(() => i.immich.alben()) };
  });
  /** Fotos eines Albums (ohne album: die neuesten Fotos des Zugangs), neueste zuerst */
  app.get('/immich/bilder', darf, async (req) => {
    const q = z.object({ album: kennung.optional() }).parse(req.query);
    const immich = await zugang();
    const bilder = await mitImmich(() => immich.bilder(q.album ?? null, IMMICH_AUSWAHL_MAX));
    // Veröffentlichen: zeigen, wo ein Foto schon steht
    if (!hasPermission(req.user!.permissions, 'tco.veroeffentlichen:edit')) return { bilder, max: IMMICH_AUSWAHL_MAX };
    const v = await verwendungen(bilder.map((b) => b.id));
    return { bilder: bilder.map((b) => ({ ...b, verwendet: v.get(b.id) ?? [] })), max: IMMICH_AUSWAHL_MAX };
  });
  /** Miniatur eines Fotos (für <img>; der Browser darf sie kurz zwischenspeichern) */
  app.get('/immich/bilder/:id/miniatur', darf, async (req, reply) => {
    const { id } = z.object({ id: kennung }).parse(req.params);
    const immich = await zugang();
    const m = await mitImmich(() => immich.miniatur(id));
    if (!/^image\/(jpeg|webp|png)$/.test(m.mime)) throw new BusinessError('Immich hat keine Miniatur geliefert.', 502);
    return reply.header('Content-Type', m.mime).header('Cache-Control', 'private, max-age=3600').header('X-Content-Type-Options', 'nosniff').send(m.inhalt);
  });
}
