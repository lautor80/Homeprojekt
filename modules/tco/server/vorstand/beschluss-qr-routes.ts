import type { FastifyInstance, FastifyRequest } from 'fastify';
import QRCode from 'qrcode';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { DB } from '../verein.js';
import { P_VS } from './logik.js';
import { meinMitglied, nr, pId, wer } from './routen-basis.js';
import { beschlussLink, kommentarNormal } from './beschluss-qr-regeln.js';
import { abstimmungAnlegen, handStimme, scanLesen, scanStimme, standLesen, textSetzen, verwerfen } from './beschluss-qr.js';
import type { Ich } from './signatur.js';

/**
 * Routen der Abstimmung per QR-Code im Dialog „Neuer Beschluss“ (beschluss-qr.ts).
 *  - Dialog (Pflegerecht): anlegen, Wortlaut, Stand (Polling), Stimme von Hand, verwerfen. Geschlossen wird beim Sichern des
 *    Beschlusses (routes.ts, Eintrag mit `abstimmung`).
 *  - Seite für das Handy (/tco/beschluss?c=…): nur Anmeldung – abgestimmt wird immer für das Mitglied der eigenen Anmeldung.
 */
const code = z.string().min(12).max(64);
const stimme = z.enum(['JA', 'NEIN', 'ENTHALTUNG']);
const kommentar = z.string().max(2000).nullish().transform(kommentarNormal);
const pCode = z.object({ code });

export async function beschlussQrRoutes(app: FastifyInstance) {
  const pflege = { preHandler: requireAuth(P_VS.edit) };
  const angemeldet = { preHandler: requireAuth() };

  /** Dialog öffnet: Abstimmung anlegen, QR-Code liefern */
  app.post('/vorstand/tops/:id/abstimmung', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ text: z.string().max(20_000).default(''), eintrag_id: nr.nullish() }).parse(req.body);
    const portal = await portalUrl();
    if (!portal) return { portal_fehlt: true };
    const c = await change(req, (tx) => abstimmungAnlegen(tx, id, { text: b.text, eintragId: b.eintrag_id ?? null }, wer(req)), { action: 'VS_ABSTIMMUNG', reason: 'QR-Code' });
    const link = beschlussLink(portal, c);
    return { code: c, link, qr: await QRCode.toDataURL(link, { errorCorrectionLevel: 'M', margin: 1, width: 480 }), ...(await standLesen(DB, c)) };
  });

  /** Stand – der Dialog fragt alle paar Sekunden mit der zuletzt bekannten Version */
  app.get('/vorstand/abstimmung/:code', pflege, async (req) => {
    const { code: c } = pCode.parse(req.params);
    const q = z.object({ seit: z.coerce.number().int().min(0).optional() }).parse(req.query);
    return standLesen(DB, c, q.seit ?? null);
  });

  /** Wortlaut des Entwurfs (automatisch aus dem Dialog) */
  app.put('/vorstand/abstimmung/:code/text', pflege, async (req) => {
    const { code: c } = pCode.parse(req.params);
    const b = z.object({ text: z.string().max(20_000) }).parse(req.body);
    await change(req, (tx) => textSetzen(tx, c, b.text), { action: 'VS_ABSTIMMUNG', reason: 'Wortlaut' });
    return { ok: true };
  });

  /** Stimme von Hand (Anwesende ohne Handy); stimme null nimmt sie zurück */
  app.post('/vorstand/abstimmung/:code/stimme', pflege, async (req) => {
    const { code: c } = pCode.parse(req.params);
    const b = z.object({ adrnr: z.string().trim().min(1).max(20), stimme: stimme.nullable(), kommentar }).parse(req.body);
    return { text: await change(req, (tx) => handStimme(tx, c, b.adrnr, b.stimme, b.kommentar, wer(req)), { action: 'VS_ABSTIMMUNG', reason: 'von Hand' }) };
  });

  /** Abbrechen im Dialog: verwerfen */
  app.delete('/vorstand/abstimmung/:code', pflege, async (req) => {
    const { code: c } = pCode.parse(req.params);
    await change(req, (tx) => verwerfen(tx, c), { action: 'VS_ABSTIMMUNG', reason: 'verworfen' });
    return { text: 'Abstimmung verworfen.' };
  });

  // ---------------------------------------------------------------- Seite für das eigene Handy
  const ich = async (req: FastifyRequest): Promise<Ich | null> => {
    const m = await meinMitglied(DB, req.user?.id);
    return m ? { adrnr: m.adrnr, name: m.anzeige || wer(req), userId: req.user?.id ?? null } : null;
  };
  app.get('/vorstand/beschluss/scan', angemeldet, async (req) => {
    const q = z.object({ c: code }).parse(req.query);
    return scanLesen(DB, q.c, await ich(req));
  });
  app.post('/vorstand/beschluss/scan', angemeldet, async (req) => {
    const b = z.object({ c: code, stimme, kommentar }).parse(req.body);
    const i = await ich(req);
    if (!i) throw new BusinessError('Dein Benutzer ist keinem Mitglied zugeordnet – abstimmen können nur Mitglieder. Bitte bei der Sitzungsleitung melden.', 403);
    return { text: await change(req, (tx) => scanStimme(tx, b.c, i, b.stimme, b.kommentar), { action: 'VS_ABSTIMMUNG', reason: 'QR-Code' }) };
  });
}
