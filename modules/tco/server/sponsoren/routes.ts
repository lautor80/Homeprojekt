import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { heute } from '../format.js';
import { DB } from '../verein.js';
import {
  adressenLesen, csvSchreiben, merkSetzen, P_SPO, sponsorAendern, sponsorAnlegen, sponsorLoeschen, uebersicht, vertragAendern, vertragAnlegen, vertragLoeschen,
} from './logik.js';
import { ARTEN, istDatum, STATUS } from './regeln.js';

/**
 * Finanzen → Sponsoren: Sponsoren mit ihren Verträgen (Bandenwerbung, Trikot, Anzeige, Sachleistung, Sonstiges), Laufzeit mit
 * automatischer Verlängerung und Kündigungsfrist, Jahressummen, CSV und eine Merkliste der Abrechnung je Vertrag und Jahr.
 *
 *  - tco.sponsoren:display  Übersicht, Summen und CSV ansehen
 *  - tco.sponsoren:edit     Sponsoren und Verträge pflegen, Merkliste „abgerechnet am / bezahlt am“ führen
 *
 * Die Merkliste ist reine Notiz von Hand: Hier entsteht KEINE Rechnung, KEINE Sollstellung und KEIN FI-Beleg.
 * Auslaufende Verträge, ablaufende Kündigungsfristen und fällige Abrechnungen stehen im Arbeitsvorrat (./logik.ts, aufgaben).
 */
export { P_SPO };

const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const nr = z.coerce.number().int().positive();
const pId = z.object({ id: nr });
const jahrZ = z.coerce.number().int().min(2000).max(2200);
const txt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v ?? '');
const tag = z.string().refine(istDatum, 'Bitte ein gültiges Datum angeben (JJJJ-MM-TT).');
const tagOderLeer = z.union([tag, z.literal(''), z.null()]).optional().transform((v) => v || null);
const begruendung = z.object({ reason: z.string({ required_error: 'Bitte eine Begründung angeben.' }).trim().min(1, 'Bitte eine Begründung angeben.').max(500) });

const sponsorSchema = z.object({
  name: z.string().trim().min(1, 'Bitte Name bzw. Firma angeben.').max(160),
  ansprechpartner: txt(160), strasse: txt(160), plz: txt(10), ort: txt(120), telefon: txt(60),
  email: z.union([z.string().trim().email('Bitte eine gültige E-Mail-Adresse angeben.').max(200), z.literal(''), z.null()]).optional().transform((v) => v ?? ''),
  notiz: txt(2000), aktiv: z.boolean().default(true),
  adrnr: z.string().trim().max(20).nullish().transform((v) => v || null),
});
const vertragSchema = z.object({
  art: z.enum(ARTEN, { errorMap: () => ({ message: 'Bitte die Art des Vertrags wählen.' }) }),
  bezeichnung: z.string().trim().min(1, 'Bitte den Vertrag bezeichnen (z. B. „Bande Platz 2, 3 m“).').max(200),
  betrag: z.coerce.number().min(0, 'Der Betrag darf nicht negativ sein.').max(9_999_999).transform((n) => Math.round(n * 100) / 100),
  beginn: tag, ende: tagOderLeer,
  verlaengerung_monate: z.coerce.number().int().min(0).max(120).default(0),
  kuendigungsfrist_monate: z.coerce.number().int().min(0).max(36).default(0),
  abrechnungsmonat: z.coerce.number().int().min(1, 'Bitte den Abrechnungsmonat wählen.').max(12),
  status: z.enum(STATUS).default('AKTIV'),
  notiz: txt(2000),
});
const merkSchema = z.object({ abgerechnet_am: tagOderLeer, bezahlt_am: tagOderLeer, notiz: txt(300) });

export async function sponsorenRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_SPO.display) };
  const pflege = { preHandler: requireAuth(P_SPO.edit) };
  const jahrVon = (req: FastifyRequest) => z.object({ jahr: jahrZ.optional() }).parse(req.query).jahr ?? Number(heute().slice(0, 4));

  app.get('/sponsoren', lesen, async (req) => ({ ...(await uebersicht(DB, jahrVon(req), heute())), pflege: can(req, P_SPO.edit) }));

  app.get('/sponsoren/export.csv', lesen, async (req, reply) => {
    const jahr = jahrVon(req);
    const csv = csvSchreiben(await uebersicht(DB, jahr, heute()));
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="sponsoren_${jahr}.csv"`).send(csv);
  });

  /** Mitglieder zur Verknüpfung mit einer Adressnummer – nur, wer den Mitgliederstamm ohnehin sehen darf (sonst leer) */
  app.get('/sponsoren/adressen', pflege, async (req) => ({ adressen: can(req, 'tco.mitglieder:display') ? await adressenLesen(DB) : [] }));

  // ---------------------------------------------------------------- Sponsoren
  app.post('/sponsoren', pflege, async (req) => {
    const b = sponsorSchema.parse(req.body);
    const id = await change(req, (tx) => sponsorAnlegen(tx, b, wer(req)), { action: 'SPO_SPONSOR' });
    return { id, text: `Sponsor „${b.name}“ angelegt.` };
  });

  app.put('/sponsoren/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = sponsorSchema.parse(req.body);
    await change(req, (tx) => sponsorAendern(tx, id, b, wer(req)), { action: 'SPO_SPONSOR' });
    return { text: 'Gesichert.' };
  });

  app.delete('/sponsoren/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const { reason } = begruendung.parse(req.body ?? {});
    const name = await change(req, (tx) => sponsorLoeschen(tx, id), { action: 'SPO_SPONSOR_LOESCHEN', reason });
    return { text: `Sponsor „${name}“ gelöscht.` };
  });

  // ---------------------------------------------------------------- Verträge
  app.post('/sponsoren/:id/vertraege', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = vertragSchema.parse(req.body);
    const neu = await change(req, (tx) => vertragAnlegen(tx, id, b, wer(req)), { action: 'SPO_VERTRAG' });
    return { id: neu, text: `Vertrag „${b.bezeichnung}“ angelegt.` };
  });

  app.put('/sponsoren/vertraege/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = vertragSchema.parse(req.body);
    await change(req, (tx) => vertragAendern(tx, id, b, wer(req)), { action: 'SPO_VERTRAG' });
    return { text: 'Gesichert.' };
  });

  app.delete('/sponsoren/vertraege/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const { reason } = begruendung.parse(req.body ?? {});
    const name = await change(req, (tx) => vertragLoeschen(tx, id), { action: 'SPO_VERTRAG_LOESCHEN', reason });
    return { text: `Vertrag „${name}“ gelöscht.` };
  });

  /** Merkliste: „abgerechnet am“ und „bezahlt am“ je Vertrag und Jahr – reine Notiz, keine Rechnung und keine Buchung */
  app.put('/sponsoren/vertraege/:id/abrechnung/:jahr', pflege, async (req) => {
    const { id, jahr } = z.object({ id: nr, jahr: jahrZ }).parse(req.params);
    const b = merkSchema.parse(req.body);
    await change(req, (tx) => merkSetzen(tx, id, jahr, b, wer(req)), { action: 'SPO_ABRECHNUNG' });
    return { text: 'Merkliste gesichert.' };
  });
}
