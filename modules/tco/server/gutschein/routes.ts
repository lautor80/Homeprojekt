import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { betragOpt } from '../haushalt/routes.js';
import { ichLesen } from '../platz/logik.js';
import { DB, vereinLesen } from '../verein.js';
import {
  ZAHLARTEN, ausstellen, einloesen, einstellungLesen, einstellungSichern, gutscheineLesen, gutscheinLesen, meineLesen, personenLesen, stornieren, zahlungVermerken, zuordnen,
} from './logik.js';
import { gutscheinPdf, gutscheinTitel } from './pdf.js';
import { gueltigBisVorschlag } from './regeln.js';
import { heute } from '../format.js';

/**
 * Gutscheine und Zehnerkarten für die Hallennutzung.
 *
 *  - Tennishalle → Gutscheine (tco.gutschein:display): alle Gutscheine mit Rest, Inhaber und Verbrauch, Gutschein als PDF.
 *    Mit tco.gutschein:edit: ausstellen, einer Person zuordnen, Zahlung vermerken, stornieren, Erlöskonto festlegen.
 *  - Mein Bereich → Meine Gutscheine (tco.gutschein:einloesen): eigenes Guthaben sehen, Code einlösen.
 *    Die Person kommt allein aus der Anmeldung (Mitglied bzw. Hallennutzer), nie aus der Anfrage.
 *
 * Verrechnet wird automatisch in der Hallenabrechnung (halle/daten.ts, gutscheineVerrechnen).
 */
export const P_GS = { display: 'tco.gutschein:display', edit: 'tco.gutschein:edit', einloesen: 'tco.gutschein:einloesen' };

const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const pId = z.object({ id: z.coerce.number().int().positive() });
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Bitte ein Datum angeben.');
const adrnr = z.string().trim().min(1).max(20);
const zahl = (text: string) => betragOpt.refine((v): v is number => typeof v === 'number' && v >= 0, text);
const KEINE_PERSON = 'Ihr Benutzer ist weder einem Mitglied noch einem Hallennutzer zugeordnet – Gutscheine lösen nur Personen ein, die Plätze buchen.';

export async function gutscheinRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_GS.display) };
  const pflege = { preHandler: requireAuth(P_GS.edit) };
  const eigene = { preHandler: requireAuth(P_GS.einloesen) };

  // ---------------------------------------------------------------- Mein Bereich
  const meine = async (req: FastifyRequest) => {
    const ich = req.user?.id ? await ichLesen(DB, req.user.id) : null;
    return { person: ich?.name ?? null, hinweis: ich ? null : KEINE_PERSON, gutscheine: ich ? await meineLesen(DB, ich.adrnr) : [] };
  };
  app.get('/gutscheine/meine', eigene, async (req) => meine(req));
  app.post('/gutscheine/meine/einloesen', eigene, async (req) => {
    const b = z.object({ code: z.string().trim().min(1, 'Bitte den Code eingeben.').max(40) }).parse(req.body);
    const ich = req.user?.id ? await ichLesen(DB, req.user.id) : null;
    if (!ich) throw new BusinessError(KEINE_PERSON, 403);
    const text = await change(req, (tx) => einloesen(tx, b.code, ich.adrnr, ich.name || wer(req)), { action: 'GS_EINLOESEN' });
    return { ...(await meine(req)), text };
  });

  // ---------------------------------------------------------------- Verwaltung
  app.get('/gutscheine', lesen, async (req) => {
    const pflegt = can(req, P_GS.edit);
    return {
      gutscheine: await gutscheineLesen(DB), einstellung: await einstellungLesen(DB), pflege: pflegt, zahlarten: ZAHLARTEN,
      gueltig_bis: gueltigBisVorschlag(heute()), personen: pflegt ? await personenLesen(DB) : [],
    };
  });
  app.put('/gutscheine/einstellung', pflege, async (req) => {
    const b = z.object({ konto: z.string().trim().min(1, 'Bitte das Erlöskonto angeben.').max(20) }).parse(req.body);
    await change(req, (tx) => einstellungSichern(tx, b.konto), { action: 'GS_EINSTELLUNG' });
    return { text: `Erlöskonto ${b.konto} für Gutscheine gesichert.` };
  });
  app.post('/gutscheine', pflege, async (req) => {
    const b = z.object({
      art: z.enum(['WERT', 'STUNDEN']), wert: zahl('Bitte den Wert angeben.'), preis: zahl('Bitte den Verkaufspreis angeben (0 = verschenkt).'),
      fuer: z.string().max(120).nullish(), von: z.string().max(120).nullish(), widmung: z.string().max(400).nullish(), gueltig_bis: datum.nullish(),
      konto: z.string().trim().max(20).nullish(), bezahlt_am: datum.nullish(), zahlart: z.enum(ZAHLARTEN).nullish(), adrnr: adrnr.nullish(),
    }).parse(req.body);
    const id = await change(req, (tx) => ausstellen(tx, b, wer(req)), { action: 'GS_AUSSTELLEN' });
    const g = await gutscheinLesen(DB, id);
    return { id, nummer: g.nummer, text: `${g.art_text} ${g.nummer} ausgestellt.` };
  });
  app.get('/gutscheine/:id', lesen, async (req) => {
    const g = await gutscheinLesen(DB, pId.parse(req.params).id);
    // der Einlösecode ist wie Bargeld: nur wer ausstellen darf, sieht ihn
    return can(req, P_GS.edit) ? g : { ...g, code: null };
  });
  /** Gutschein als PDF – enthält den Einlösecode, darum nur mit dem Recht zum Ausstellen */
  app.get('/gutscheine/:id/pdf', pflege, async (req, reply) => {
    const g = await gutscheinLesen(DB, pId.parse(req.params).id);
    if (g.status === 'STORNIERT') throw new BusinessError('Der Gutschein ist storniert – er wird nicht mehr gedruckt.');
    const pdf = await gutscheinPdf(await vereinLesen(), g, await portalUrl());
    return reply.type('application/pdf').header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(`${gutscheinTitel(g)}.pdf`)}`).send(pdf);
  });
  app.post('/gutscheine/:id/zuordnen', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ adrnr }).parse(req.body);
    return { text: await change(req, (tx) => zuordnen(tx, id, b.adrnr, wer(req)), { action: 'GS_ZUORDNEN' }) };
  });
  app.post('/gutscheine/:id/zahlung', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ bezahlt_am: datum.nullable(), zahlart: z.enum(ZAHLARTEN).nullable() }).parse(req.body);
    await change(req, (tx) => zahlungVermerken(tx, id, b), { action: 'GS_ZAHLUNG' });
    return { text: b.bezahlt_am ? 'Zahlung vermerkt.' : 'Vermerk zurückgenommen.' };
  });
  app.post('/gutscheine/:id/storno', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ grund: z.string().trim().min(1, 'Bitte einen Grund angeben.').max(300) }).parse(req.body);
    return { text: await change(req, (tx) => stornieren(tx, id, b.grund), { action: 'GS_STORNO', reason: b.grund }) };
  });
}
