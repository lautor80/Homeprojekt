import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { ferienSynchronisieren } from '../jt/logik.js';
import { DB, vereinLesen } from '../verein.js';
import { ferienUmJahr, kalenderTermine, planBerechnen, planLesen, planSichern, planZahlen } from './logik.js';
import { trainingsplanPdf } from './pdf.js';

/**
 * Berechtigungsobjekte Trainingsplan (Menü Jugend):
 *  - tco.trainingsplan:display  freigegebene Trainingspläne ansehen und als PDF drucken (Mitglieder, Jugendliche, Eltern)
 *  - tco.trainingsplan:edit     Plan je Jahr erstellen: Vorgaben, Sondertermine, Ferien laden, freigeben (Jugendwart)
 * Endpunkte:
 *  GET  /trainingsplan?jahr=&ansicht=1  Plan, Tage des Jahres, Zahlen; ohne Pflegerecht bzw. mit ansicht=1 nur freigegebene Pläne
 *  PUT  /trainingsplan/:jahr         Vorgaben, Hinweis, Freigabe und Sondertermine sichern
 *  POST /trainingsplan/:jahr/ferien  Schulferien und Feiertage des Jahres über n8n laden
 *  GET  /trainingsplan/:jahr/pdf     Ausdruck (A4 quer, TCO-Layout)
 */
export const P_TP = { display: 'tco.trainingsplan:display', edit: 'tco.trainingsplan:edit' };

const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const jahrSchema = z.coerce.number().int().min(2000).max(2100);
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const planSchema = z.object({
  sa_vor: z.boolean().default(false), so_vor: z.boolean().default(false), sa_nach: z.boolean().default(false), so_nach: z.boolean().default(false),
  hinweis: z.string().max(300).nullish(), freigegeben: z.boolean().default(false),
  termine: z.array(z.object({
    datum, titel: z.string().trim().min(1, 'Bitte den Sondertermin benennen.').max(60),
    kein_training: z.boolean().default(false), event_id: z.coerce.number().int().positive().nullish(),
  })).max(60).default([]),
});

export async function trainingsplanRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_TP.display) };
  const pflege = { preHandler: requireAuth(P_TP.edit) };
  const aktuellesJahr = async () => Number((await DB`select extract(year from current_date)::int as j`)[0].j);

  async function laden(jahr: number) {
    const plan = await planLesen(DB, jahr);
    const ferien = await ferienUmJahr(DB, jahr);
    const imJahr = ferien.filter((f) => f.datum.startsWith(`${jahr}-`));
    return { plan, tage: planBerechnen(jahr, ferien, plan, plan.termine), ferienGeladen: imJahr.length > 0 };
  }

  app.get('/trainingsplan', lesen, async (req) => {
    const q = z.object({ jahr: jahrSchema.optional(), ansicht: z.enum(['1']).optional() }).parse(req.query);
    // ansicht=1 (Mein Bereich → Trainingsplan): nur ansehen – auch wer pflegen darf, sieht dort nur freigegebene Pläne
    const pflegen = can(req, P_TP.edit) && !q.ansicht;
    const heuer = await aktuellesJahr();
    const freigegebene = (await DB`select jahr from tco.trainingsplan where freigegeben order by jahr`).map((r) => r.jahr as number);
    // ohne Jahr: wer pflegt, das laufende; sonst das laufende, wenn freigegeben – sonst das nächste freigegebene, sonst das letzte
    const jahr = q.jahr ?? (pflegen || freigegebene.includes(heuer) ? heuer : freigegebene.find((j) => j > heuer) ?? freigegebene[freigegebene.length - 1] ?? heuer);
    // Auswahl der Jahre: wer pflegt, kann auch das nächste Jahr anlegen; sonst nur die freigegebenen
    const jahre = pflegen ? [...new Set([...freigegebene, heuer - 1, heuer, heuer + 1, heuer + 2, jahr])].sort((a, b) => a - b) : freigegebene;
    let ferienFehler: string | null = null;
    let d = await laden(jahr);
    if (!d.ferienGeladen && pflegen) {
      // Ferien des Jahres fehlen noch: gleich laden (wie in der Abrechnung Jugendtraining)
      const v = await vereinLesen();
      if (v.n8n_ferien_url) {
        try {
          await change(req, (tx) => ferienSynchronisieren(tx, v, jahr, wer(req)), { action: 'FERIEN_SYNC' });
          d = await laden(jahr);
        } catch (e) { ferienFehler = (e as Error).message; }
      } else ferienFehler = 'Der Webhook für die Schulferien ist nicht eingerichtet (Administration → Schnittstellen).';
    }
    if (!pflegen && !d.plan.freigegeben) {
      return { jahr, jahre, pflege: false, freigegeben: false, text: `Für ${jahr} ist noch kein Trainingsplan veröffentlicht.` };
    }
    return {
      jahr, jahre, pflege: pflegen, freigegeben: d.plan.freigegeben, plan: d.plan, tage: d.tage, zahlen: planZahlen(d.tage),
      ferienGeladen: d.ferienGeladen, ferienFehler, kalender: pflegen ? await kalenderTermine(DB, jahr) : [],
    };
  });

  app.put('/trainingsplan/:jahr', pflege, async (req) => {
    const { jahr } = z.object({ jahr: jahrSchema }).parse(req.params);
    const b = planSchema.parse(req.body);
    await change(req, (tx) => planSichern(tx, jahr, b, wer(req)), { action: 'TRAININGSPLAN' });
    return { text: `Trainingsplan ${jahr} gesichert${b.freigegeben ? ' und für Mitglieder freigegeben' : ''}.` };
  });

  app.post('/trainingsplan/:jahr/ferien', pflege, async (req) => {
    const { jahr } = z.object({ jahr: jahrSchema }).parse(req.params);
    const r = await change(req, async (tx) => ferienSynchronisieren(tx, await vereinLesen(tx), jahr, wer(req)), { action: 'FERIEN_SYNC' });
    return { text: `Schulferien ${jahr} geladen: ${r.ferien} Ferientage, ${r.feiertage} Feiertage.` };
  });

  app.get('/trainingsplan/:jahr/pdf', lesen, async (req, reply) => {
    const { jahr } = z.object({ jahr: jahrSchema }).parse(req.params);
    const d = await laden(jahr);
    if (!d.plan.freigegeben && !can(req, P_TP.edit)) throw new BusinessError(`Für ${jahr} ist noch kein Trainingsplan veröffentlicht.`, 404);
    if (!d.ferienGeladen) throw new BusinessError(`Für ${jahr} sind noch keine Schulferien und Feiertage geladen – bitte zuerst „Ferien laden“.`);
    const { pdf, titel } = await trainingsplanPdf(await vereinLesen(), d.plan, d.tage);
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${titel.replace(/[^\wäöüÄÖÜß .()-]/g, '_')}.pdf"`).send(pdf);
  });
}
