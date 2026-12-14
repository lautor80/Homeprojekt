import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { DB } from '../verein.js';
import { P_VS } from './logik.js';
import { datum, meinMitglied, nr, pId, text, wer } from './routen-basis.js';
import { grenzenLesen, ressortLoeschen, ressortSpeichern, ressortsLesen } from './ressorts.js';
import { personenLesen } from './schritte.js';
import { meineRessorts, ressortSicht } from './ressort-sicht.js';
import { heute } from '../format.js';

/**
 * Routen der Zuständigkeiten (ressorts.ts, Issue 687): Übersicht für alle, die Vorstandssitzungen ansehen dürfen;
 * anlegen, ändern und löschen mit „Vorstandssitzungen pflegen“.
 */
const betrag = z.preprocess((v) => (v === '' ? null : v), z.coerce.number().min(0).max(10_000_000).nullish());
const eingabe = z.object({
  name: z.string().trim().min(1, 'Bitte das Ressort benennen.').max(80), beschreibung: text(500),
  adrnr: z.string().max(20).nullish(), vertretung_adrnr: z.string().max(20).nullish(), betrag_max: betrag,
  position: z.coerce.number().int().min(0).max(9999).nullish(), aktiv: z.boolean().optional(),
  // Abwesenheit der zuständigen Person: in dieser Zeit handelt die Vertretung (fehlt = unverändert, leer = keine)
  abwesend_von: datum.nullish().or(z.literal('').transform(() => null)), abwesend_bis: datum.nullish().or(z.literal('').transform(() => null)),
});

export async function ressortRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_VS.display) };
  const pflege = { preHandler: requireAuth(P_VS.edit) };

  app.get('/vorstand/ressorts', lesen, async (req) => {
    const q = z.object({ alle: z.enum(['0', '1']).optional() }).parse(req.query);
    const grenzen = await grenzenLesen(DB);
    const darf = can(req, P_VS.edit);
    const ressorts = await ressortsLesen(DB, { alle: q.alle === '1' && darf, grenzen });
    return {
      ressorts, grenzen, pflege: darf,
      // „Mein Ressort“: wo das Mitglied des angemeldeten Benutzers zuständig ist oder vertritt
      mein: meineRessorts(ressorts, (await meinMitglied(DB, req.user?.id))?.adrnr),
      // Auswahl für zuständig und Vertretung: die Vorstandsgruppe
      vorstand: darf ? (await personenLesen(DB)).vorstand.map((p) => ({ adrnr: p.adrnr, name: p.name, rolle: p.rolle ?? null })) : [],
    };
  });

  /** Sicht eines Ressorts: offene Themen, Aufgaben, Projekte und Checklisten (ressort-sicht.ts) */
  app.get('/vorstand/ressorts/:id/sicht', lesen, async (req) => ressortSicht(DB, pId.parse(req.params).id, req.user?.id ?? null, heute()));

  app.post('/vorstand/ressorts', pflege, async (req) => {
    const b = eingabe.parse(req.body);
    const id = await change(req, (tx) => ressortSpeichern(tx, null, b, wer(req)), { action: 'VS_RESSORT' });
    return { id, text: `Ressort „${b.name}“ angelegt.` };
  });

  app.put('/vorstand/ressorts/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = eingabe.parse(req.body);
    await change(req, (tx) => ressortSpeichern(tx, id, b, wer(req)), { action: 'VS_RESSORT' });
    return { text: 'Gesichert.' };
  });

  app.delete('/vorstand/ressorts/:id', pflege, async (req) => {
    const { id } = z.object({ id: nr }).parse(req.params);
    const name = await change(req, (tx) => ressortLoeschen(tx, id), { action: 'VS_RESSORT' });
    return { text: `Ressort „${name}“ gelöscht.` };
  });
}
