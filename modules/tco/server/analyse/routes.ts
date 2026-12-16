import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB } from '../verein.js';
import {
  auswerten, csvExport, datenLesen, GRUPPEN, sichtStandard, sortierfeld, SORTIERUNGEN, SPALTEN, wertehilfen, type Sicht,
} from './logik.js';
import { heute } from '../../../../server/src/datum.js';

export const P_AN = { display: 'tco.analyse:display' };

const txt = z.string().default('');
const filterSchema = z.object({
  status: z.enum(['', 'A', 'X']).default('A'),
  geschlecht: txt, altersgruppe: txt, ort: txt, plz: txt, zahlungsart: txt, zahlweise: txt,
  eintritt_von: txt, eintritt_bis: txt, alter_von: txt, alter_bis: txt, vertragsart: txt,
  vertrag_scope: z.enum(['', 'A', 'B']).default('A'), vertragsbest: z.enum(['', 'M', 'O']).default(''),
  sort_by: z.string().default('nachname'), sort_desc: z.boolean().default(false),
});
const sichtSchema = z.object({
  filter: filterSchema.prefault({}), group_by: z.string().default(''), details: z.boolean().default(true), search: z.string().default(''),
  cols: z.array(z.string()).optional(),
}).transform((s): Sicht => ({
  ...s, filter: { ...s.filter, sort_by: sortierfeld(s.filter.sort_by) }, cols: (s.cols ?? sichtStandard().cols).filter((c) => SPALTEN.some((x) => x.field === c)),
}));
const sichtAusQuery = (q: unknown) => {
  const { s } = z.object({ s: z.string().min(1, 'Sicht fehlt') }).parse(q);
  let j: unknown;
  try { j = JSON.parse(s); } catch { throw new BusinessError('Die Sicht ist nicht lesbar.'); }
  return sichtSchema.parse(j);
};

export async function analyseRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_AN.display) };

  /** Wertehilfen, Spalten und die Standardsicht – Varianten speichert die App im Kern (core.varianten, Kennung tco.analyse) */
  app.get('/analyse/init', lesen, async () => {
    const d = await datenLesen(DB);
    return { werte: wertehilfen(d), spalten: SPALTEN, gruppen: GRUPPEN, sortierungen: SORTIERUNGEN, sicht: sichtStandard() };
  });

  /** Auswertung zur übergebenen Sicht (Zeilen, Kennzahlen, Diagramme) */
  app.post('/analyse/daten', lesen, async (req) => auswerten(await datenLesen(DB), sichtSchema.parse(req.body ?? {})));

  /** CSV-Export der Trefferliste (UTF-8 mit BOM, Semikolon) */
  app.get('/analyse/export', lesen, async (req, reply) => {
    const s = sichtAusQuery(req.query);
    const e = auswerten(await datenLesen(DB), s);
    const name = `Mitglieder-Analyse_${heute()}.csv`;
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${name}"`).send(csvExport(e.rows, s.cols));
  });
}
