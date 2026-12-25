import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { DB } from '../verein.js';
import { heute } from '../format.js';
import { mfGruppen } from '../rueckmeldungen/daten.js';
import { dcLadeStand, dcLadenStarten, dcLesen, dcLoeschen, dcSpieltag, dcSpieltage, type DcSicht } from './daten.js';

/**
 * App „Doppel-Check“ (Sport, 25.12.2026): bisherige Doppel des Gegners für die Mannschaftsführer am Spieltag. Nur Aktive und Senioren.
 * Rechte: display = Gegner der eigenen Mannschaften (Rolle „Mannschaftsführer“ in der Mitgliedergruppe), alle = alle Mannschaften,
 * dazu geladene Doppel löschen.
 */
export const P_DC = { display: 'tco.doppelcheck:display', alle: 'tco.doppelcheck:alle' };

const id = z.object({ id: z.coerce.number().int().positive() });
const sichtVon = async (req: FastifyRequest): Promise<DcSicht> => ({ alle: can(req, P_DC.alle), mfGruppen: await mfGruppen(DB, req.user?.id || null) });

export async function doppelCheckRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_DC.display) };

  /** Spieltage zur Auswahl: kommende und die der letzten zwei Wochen; ohne solche die letzten zehn */
  app.get('/doppel-check', lesen, async (req) => {
    const h = heute(), sicht = await sichtVon(req);
    const d = new Date(`${h}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 14);
    const aktuell = await dcSpieltage(DB, sicht, d.toISOString().slice(0, 10));
    return { heute: h, loeschen: can(req, P_DC.alle), spieltage: aktuell.length ? aktuell : (await dcSpieltage(DB, sicht, '2000-01-01')).slice(-10) };
  });

  app.get('/doppel-check/:id', lesen, async (req) => dcLesen(DB, await dcSpieltag(DB, id.parse(req.params).id, await sichtVon(req))));

  /** Doppel dieses Gegners aus nuLiga laden (im Hintergrund, Stand über …/laden) */
  app.post('/doppel-check/:id/laden', lesen, async (req) =>
    dcLadenStarten(DB, heute(), await dcSpieltag(DB, id.parse(req.params).id, await sichtVon(req)), (t) => req.log.warn(t)));
  app.get('/doppel-check/:id/laden', lesen, async (req) => dcLadeStand((await dcSpieltag(DB, id.parse(req.params).id, await sichtVon(req))).id));

  /** geladene Doppel löschen: dieses Gegners bzw. alle */
  app.delete('/doppel-check/:id/doppel', { preHandler: requireAuth(P_DC.alle) }, async (req) => {
    const st = await dcSpieltag(DB, id.parse(req.params).id, await sichtVon(req));
    return { text: await change(req, (tx) => dcLoeschen(tx, st), { action: 'DC_LOESCHEN' }) };
  });
  app.delete('/doppel-check/doppel', { preHandler: requireAuth(P_DC.alle) }, async (req) =>
    ({ text: await change(req, (tx) => dcLoeschen(tx, null), { action: 'DC_LOESCHEN' }) }));
}
