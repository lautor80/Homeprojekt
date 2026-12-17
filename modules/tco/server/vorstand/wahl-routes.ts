import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { DB } from '../verein.js';
import { P_VS } from './logik.js';
import { pId, wer } from './routen-basis.js';
import {
  abstimmungVorbereiten, abstimmungZuruecksetzen, annahmeSetzen, ergebnisEintragen, uebernehmen, wahlAnlegen, wahlLesen, wahlSichern,
} from './wahl.js';

/** Routen der Blockwahl in der Generalversammlung (wahl.ts, Issue #806): lesen mit „ansehen“, alles andere mit „pflegen“ */
export async function wahlRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_VS.display) };
  const pflege = { preHandler: requireAuth(P_VS.edit) };
  const stimmen = z.coerce.number().int().min(0).max(100_000);

  app.get('/vorstand/sitzungen/:id/wahl', lesen, async (req) => wahlLesen(DB, pId.parse(req.params).id));
  app.post('/vorstand/sitzungen/:id/wahl', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    return { text: await change(req, (tx) => wahlAnlegen(tx, id, wer(req)), { action: 'VS_WAHL', reason: String(id) }) };
  });
  app.put('/vorstand/sitzungen/:id/wahl', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({
      wahlleiter: z.string().trim().max(120).nullish().transform((v) => v ?? null),
      aemter: z.array(z.object({
        id: z.number().int().positive().nullish(), amt: z.string().trim().min(1, 'Bitte jedes Amt benennen.').max(80),
        adrnr: z.string().max(20).nullish().transform((v) => v || null), einzel: z.boolean().default(false),
      })).max(40),
    }).parse(req.body);
    return { text: await change(req, (tx) => wahlSichern(tx, id, b, wer(req)), { action: 'VS_WAHL', reason: String(id) }) };
  });
  app.post('/vorstand/sitzungen/:id/wahl/abstimmung', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    return { text: await change(req, (tx) => abstimmungVorbereiten(tx, id, wer(req)), { action: 'VS_WAHL', reason: String(id) }) };
  });
  app.delete('/vorstand/sitzungen/:id/wahl/abstimmung', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    return { text: await change(req, (tx) => abstimmungZuruecksetzen(tx, id, wer(req)), { action: 'VS_WAHL', reason: String(id) }) };
  });
  app.post('/vorstand/sitzungen/:id/wahl/ergebnis', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ eintrag_id: z.number().int().positive(), ja: stimmen, nein: stimmen, enthaltung: stimmen }).parse(req.body);
    return { text: await change(req, (tx) => ergebnisEintragen(tx, id, b, wer(req)), { action: 'VS_WAHL', reason: String(id) }) };
  });
  app.post('/vorstand/sitzungen/:id/wahl/annahme/:amt', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const { amt } = z.object({ amt: z.coerce.number().int().positive() }).parse(req.params);
    const b = z.object({ angenommen: z.boolean(), text: z.string().trim().max(200).nullish().transform((v) => v ?? null) }).parse(req.body);
    return { text: await change(req, (tx) => annahmeSetzen(tx, id, amt, b, wer(req)), { action: 'VS_WAHL', reason: String(id) }) };
  });
  app.post('/vorstand/sitzungen/:id/wahl/uebernehmen', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    return { text: await change(req, (tx) => uebernehmen(tx, id, wer(req)), { action: 'VS_WAHL_UEBERNAHME', reason: String(id) }) };
  });
}
