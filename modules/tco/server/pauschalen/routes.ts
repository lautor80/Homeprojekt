import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { DB } from '../verein.js';
import {
  erklaerungSichern, grenzenLesen, grenzeSichern, personen, uebersicht, zahlungAendern, zahlungAnlegen, zahlungLoeschen,
} from './logik.js';
import { P_PAUSCHALE } from './regeln.js';

/**
 * App „Übungsleiter- und Ehrenamtspauschale“ (Finanzen):
 *  - GET  /pauschalen?jahr=          Übersicht je Person und Pauschale mit Zahlungen, Erklärung, Rest
 *  - GET  /pauschalen/personen       Auswahl für „Auszahlung erfassen“
 *  - POST /pauschalen/zahlungen, PUT/DELETE /pauschalen/zahlungen/:id   von Hand erfasste Auszahlungen
 *  - PUT  /pauschalen/erklaerung     Erklärung der Person (anderswo genutzter Betrag)
 *  - GET/PUT /pauschalen/grenzen     Freibeträge je Jahr
 */
const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const art = z.enum(['UL', 'EA']);
const jahr = z.coerce.number().int().min(2000).max(2100);
const zahlung = z.object({
  adrnr: z.string().trim().min(1, 'Bitte eine Person wählen.'), art, datum,
  betrag: z.coerce.number().positive('Betrag muss größer als 0 sein.').max(100_000),
  text: z.string().trim().max(200).default(''),
});
const pId = z.object({ id: z.coerce.number().int().positive() });

export async function pauschalenRoutes(app: FastifyInstance) {
  const sehen = { preHandler: requireAuth(P_PAUSCHALE.display) };
  const pflegen = { preHandler: requireAuth(P_PAUSCHALE.edit) };

  app.get('/pauschalen', sehen, async (req) => uebersicht(DB, z.object({ jahr: jahr.default(new Date().getFullYear()) }).parse(req.query).jahr));
  app.get('/pauschalen/personen', sehen, async () => personen(DB));
  app.get('/pauschalen/grenzen', sehen, async () => grenzenLesen(DB));

  app.post('/pauschalen/zahlungen', pflegen, async (req) => {
    const b = zahlung.parse(req.body);
    return { id: await change(req, (tx) => zahlungAnlegen(tx, b, wer(req))) };
  });
  app.put('/pauschalen/zahlungen/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = zahlung.parse(req.body);
    await change(req, (tx) => zahlungAendern(tx, id, b));
    return { ok: true };
  });
  app.delete('/pauschalen/zahlungen/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => zahlungLoeschen(tx, id), { action: 'LOESCHEN' });
    return { ok: true };
  });
  app.put('/pauschalen/erklaerung', pflegen, async (req) => {
    const b = z.object({
      adrnr: z.string().min(1), jahr, art, anderweitig: z.coerce.number().min(0).max(100_000),
      eingang: datum.nullish().or(z.literal('').transform(() => null)), bemerkung: z.string().trim().max(300).default(''),
    }).parse(req.body);
    await change(req, (tx) => erklaerungSichern(tx, { ...b, eingang: b.eingang ?? null }));
    return { ok: true };
  });
  app.put('/pauschalen/grenzen', pflegen, async (req) => {
    const b = z.object({ jahr, uebungsleiter: z.coerce.number().min(0).max(100_000), ehrenamt: z.coerce.number().min(0).max(100_000) }).parse(req.body);
    await change(req, (tx) => grenzeSichern(tx, b), { action: 'PAUSCHALE_GRENZE' });
    return { ok: true };
  });
}
