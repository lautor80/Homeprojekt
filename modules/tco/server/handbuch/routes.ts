import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { Bremse } from '../../../../server/src/bremse.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { DB, vereinLesen } from '../verein.js';
import { P_VS } from '../vorstand/logik.js';
import {
  kapitelAlle, kapitelGeprueft, kapitelListe, kapitelLesen, kapitelLoeschen, kapitelSpeichern, P_HB, platzhalterLesen, SICHTEN, SICHT_TEXT, TEILE, type Leser,
} from './logik.js';
import { aushangDrucken, handbuchDrucken } from './pdf.js';
import { pruefAufgabeErledigen } from './pruefung.js';

/**
 * Vereinshandbuch (Issue 715).
 *   GET  /handbuch                      Kapitel (nur die für den Leser sichtbaren) mit Stand und offenen Angaben
 *   GET  /handbuch/kapitel/:id          ein Kapitel, Text mit gefüllten Platzhaltern (Pflege zusätzlich Rohtext)
 *   POST /handbuch/kapitel, PUT/DELETE /handbuch/kapitel/:id, POST /handbuch/kapitel/:id/geprueft   (tco.handbuch:edit; geprüft hakt die Prüfaufgabe ab)
 *   GET  /handbuch/platzhalter          verfügbare Platzhalter mit aktuellem Wert (Pflege)
 *   GET  /handbuch/druck.pdf?teil=      Papierfassung der sichtbaren Kapitel
 *   GET  /handbuch/aushang.pdf          Aushang „Notfall“ mit QR-Code zur Notfallseite (Pflege)
 * Öffentlich (ohne Anmeldung, gebremst): GET /handbuch/oeffentlich – nur Kapitel „öffentlich“, ohne Telefonnummern aus dem Mitgliederstamm.
 */
const bremse = new Bremse({ fensterMs: 10 * 60_000 });
const pId = z.object({ id: z.coerce.number().int().positive() });
const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
/** Vorstand und Pflege sehen alle Kapitel, Mitglieder die öffentlichen und die für Mitglieder */
const leser = (req: FastifyRequest): Leser => (can(req, P_HB.edit) || can(req, P_VS.display) ? 'VORSTAND' : 'MITGLIED');

const kapitelSchema = z.object({
  teil: z.coerce.number().int().min(1).max(3),
  titel: z.string().trim().min(1, 'Bitte das Kapitel benennen.').max(200),
  inhalt: z.string().max(50_000).default(''),
  sicht: z.enum(SICHTEN),
  entwurf: z.boolean().default(true),
  ressort_id: z.coerce.number().int().positive().nullish(),
  checkliste_id: z.coerce.number().int().positive().nullish(),
  position: z.coerce.number().int().min(0).max(100_000).nullish(),
  pruef_monate: z.coerce.number().int().min(1).max(60).nullish(),
});

export async function notfallLink() {
  const url = await portalUrl();
  if (!url) throw new BusinessError('Die Portal-Adresse ist nicht eingerichtet (Administration → Einstellungen) – ohne sie funktioniert der QR-Code nicht.');
  return `${url}/notfall`;
}

export async function handbuchRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_HB.display) };
  const pflegen = { preHandler: requireAuth(P_HB.edit) };

  app.get('/handbuch', lesen, async (req) => ({
    kapitel: await kapitelListe(DB, leser(req)),
    teile: TEILE, sichten: SICHT_TEXT, pflege: can(req, P_HB.edit),
    notfall: (await portalUrl()) ? `${await portalUrl()}/notfall` : null,
    // Auswahl im Bearbeiten-Dialog – hier mitgeliefert, damit die Pflege nicht die Rechte der Vorstandssitzungen braucht
    auswahl: can(req, P_HB.edit) ? {
      ressorts: (await DB`select id, name from tco.vs_ressorts where aktiv order by position, lower(name)`).map((r) => ({ id: Number(r.id), name: r.name as string })),
      checklisten: (await DB`select id, titel from tco.cl_checklisten order by lower(titel)`).map((c) => ({ id: Number(c.id), titel: c.titel as string })),
    } : null,
  }));

  app.get('/handbuch/kapitel/:id', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    return kapitelLesen(DB, id, leser(req), { pflege: can(req, P_HB.edit), markieren: true });
  });

  app.get('/handbuch/platzhalter', pflegen, async () => ({ platzhalter: await platzhalterLesen(DB) }));

  app.post('/handbuch/kapitel', pflegen, async (req) => {
    const b = kapitelSchema.parse(req.body);
    const id = await change(req, (tx) => kapitelSpeichern(tx, null, b, wer(req)), { action: 'HB_KAPITEL' });
    return { id, text: `Kapitel „${b.titel}“ angelegt.` };
  });

  app.put('/handbuch/kapitel/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = kapitelSchema.parse(req.body);
    await change(req, (tx) => kapitelSpeichern(tx, id, b, wer(req)), { action: 'HB_KAPITEL' });
    return { id, text: 'Gesichert.' };
  });

  app.delete('/handbuch/kapitel/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const titel = await change(req, (tx) => kapitelLoeschen(tx, id), { action: 'HB_KAPITEL' });
    return { text: `Kapitel „${titel}“ gelöscht.` };
  });

  app.post('/handbuch/kapitel/:id/geprueft', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const aufgabe = await change(req, async (tx) => {
      await kapitelGeprueft(tx, id, wer(req));
      return pruefAufgabeErledigen(tx, id, { name: wer(req), userId: req.user?.id ?? null });
    }, { action: 'HB_KAPITEL' });
    return { text: `Als geprüft vermerkt – das Kapitel gilt als aktuell bis zur nächsten Prüfung.${aufgabe ? ' Die Prüfaufgabe ist erledigt.' : ''}` };
  });

  app.get('/handbuch/druck.pdf', lesen, async (req, reply) => {
    const { teil } = z.object({ teil: z.coerce.number().int().min(1).max(3).optional() }).parse(req.query);
    const kapitel = await kapitelAlle(DB, leser(req), { teil });
    const pdf = await handbuchDrucken(await vereinLesen(), kapitel, { teil });
    return reply.type('application/pdf').header('content-disposition', `inline; filename="vereinshandbuch${teil ? `-teil-${teil}` : ''}.pdf"`).send(pdf);
  });

  app.get('/handbuch/aushang.pdf', pflegen, async (_req, reply) => {
    const pdf = await aushangDrucken(await vereinLesen(), await notfallLink(), null);
    return reply.type('application/pdf').header('content-disposition', 'inline; filename="aushang-notfall.pdf"').send(pdf);
  });

  /** Notfallseite ohne Anmeldung: nur Kapitel „öffentlich“ – erreichbar über den QR-Code am Aushang */
  app.get('/handbuch/oeffentlich', async (req, reply) => {
    bremse.pruefen(req, 300, 'handbuch');
    reply.header('cache-control', 'public, max-age=300');
    const v = await vereinLesen();
    const kapitel = await kapitelAlle(DB, 'OEFFENTLICH');
    return { verein: v.name, kapitel: kapitel.map((k) => ({ id: k.id, titel: k.titel, text: k.text })) };
  });
}
