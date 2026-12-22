import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { DB, vereinLesen } from '../verein.js';
import { heute } from '../format.js';
import {
  ablehnen, aendern, anlegen, ausVorschlag, bestaetigen, dateiErstellen, dateiLesen, dateiVerwerfen, freigeben, liste, stornieren, vorschlaege, type Ich,
} from './logik.js';
import { ARTEN, P_UEB } from './regeln.js';
import { bankSchutz, P_BANK } from '../bankdaten.js';
import { istMaskiert } from '../../../../server/src/schutz.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { sql } from '../../../../server/src/db.js';

/** IBAN/BIC von Personen nur mit „Bankdaten von Personen anzeigen“ im Klartext (wie Sollstellung und Mitglieder) */
function geschuetzt<T extends { iban: string; bic: string | null }>(req: FastifyRequest, rows: T[]): T[] {
  const s = bankSchutz(req);
  return s.klar ? rows : rows.map((r) => ({ ...r, iban: s.iban(r.iban), bic: r.bic ? s.bic(r.bic) : r.bic }));
}
/** maskiert zurückgeschickte IBAN/BIC: gespeicherten Wert behalten */
async function entmaskieren<T extends { iban: string; bic: string | null }>(id: number | null, b: T): Promise<T> {
  if (!istMaskiert(b.iban) && !istMaskiert(b.bic)) return b;
  if (!id) throw new BusinessError('Bitte die IBAN vollständig eingeben.');
  const [alt] = await sql`select iban, bic from tco.ueberweisung where id = ${id}`;
  return { ...b, iban: istMaskiert(b.iban) ? alt?.iban ?? b.iban : b.iban, bic: istMaskiert(b.bic) ? alt?.bic ?? null : b.bic };
}

/**
 * App „Überweisungen“ (Finanzen) mit Vier-Augen-Freigabe:
 *  - GET  /ueberweisungen?alle=1          Liste und Bankdateien
 *  - GET  /ueberweisungen/vorschlaege     freigegebene, unbezahlte Zeitnachweise Jugendtraining
 *  - POST /ueberweisungen, PUT /ueberweisungen/:id, POST /ueberweisungen/vorschlag   erfassen (edit)
 *  - POST /ueberweisungen/freigeben {ids}, POST /ueberweisungen/:id/ablehnen          zweite Person (freigeben)
 *  - POST /ueberweisungen/:id/stornieren                                              edit
 *  - POST /ueberweisungen/dateien, GET /ueberweisungen/dateien/:id/xml, DELETE /ueberweisungen/dateien/:id,
 *    POST /ueberweisungen/dateien/:id/bestaetigen                                     edit
 */
const ich = (req: FastifyRequest): Ich => ({
  id: req.user?.apiKey ? null : req.user?.id ?? null, name: req.user?.displayName || req.user?.username || 'unbekannt', darfFreigeben: can(req, P_UEB.freigeben),
});
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const pId = z.object({ id: z.coerce.number().int().positive() });
const grund = z.object({ grund: z.string().trim().min(3, 'Bitte einen Grund angeben.').max(300) });
const eingabe = z.object({
  art: z.enum(Object.keys(ARTEN) as [keyof typeof ARTEN, ...(keyof typeof ARTEN)[]]),
  adrnr: z.string().trim().nullish().transform((x) => x || null),
  empfaenger: z.string().trim().min(2, 'Bitte den Empfänger angeben.').max(70),
  iban: z.string().trim().min(15, 'Bitte die IBAN angeben.').max(42),
  bic: z.string().trim().max(11).nullish().transform((x) => x || null),
  betrag: z.coerce.number().positive('Betrag muss größer als 0 sein.').max(50_000, 'Über 50.000 € bitte direkt im Online-Banking.'),
  zweck: z.string().trim().max(140).default(''),
  beleg_id: z.coerce.number().int().positive().nullish().transform((x) => x ?? null),
});

export async function ueberweisungRoutes(app: FastifyInstance) {
  const sehen = { preHandler: requireAuth(P_UEB.display) };
  const pflegen = { preHandler: requireAuth(P_UEB.edit) };
  const freigabe = { preHandler: requireAuth(P_UEB.freigeben) };

  app.get('/ueberweisungen', sehen, async (req) => {
    const q = z.object({ alle: z.coerce.boolean().default(false) }).parse(req.query);
    const l = await liste(DB, ich(req), q.alle);
    return { ...l, ueberweisungen: geschuetzt(req, l.ueberweisungen), ich: ich(req).id, bankKlar: can(req, P_BANK.display),
      darf: { bearbeiten: can(req, P_UEB.edit), freigeben: can(req, P_UEB.freigeben) } };
  });
  app.get('/ueberweisungen/vorschlaege', pflegen, async (req) => geschuetzt(req, await vorschlaege(DB)));
  app.post('/ueberweisungen', pflegen, async (req) => {
    const b = await entmaskieren(null, eingabe.parse(req.body));
    return { id: await change(req, (tx) => anlegen(tx, b, ich(req))) };
  });
  app.post('/ueberweisungen/vorschlag', pflegen, async (req) => {
    const { quelle } = z.object({ quelle: z.string().regex(/^JT:[^:]+:\d{6}$/) }).parse(req.body);
    return { id: await change(req, (tx) => ausVorschlag(tx, quelle, ich(req))) };
  });
  app.put('/ueberweisungen/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = await entmaskieren(id, eingabe.parse(req.body));
    await change(req, (tx) => aendern(tx, id, b));
    return { ok: true };
  });
  app.post('/ueberweisungen/freigeben', freigabe, async (req) => {
    const { ids } = z.object({ ids: z.array(z.number().int().positive()).min(1).max(200) }).parse(req.body);
    return change(req, (tx) => freigeben(tx, ids, ich(req)), { action: 'FREIGEBEN' });
  });
  app.post('/ueberweisungen/:id/ablehnen', freigabe, async (req) => {
    const { id } = pId.parse(req.params);
    const b = grund.parse(req.body);
    await change(req, (tx) => ablehnen(tx, id, b.grund, ich(req)), { action: 'ABLEHNEN', reason: b.grund });
    return { ok: true };
  });
  app.post('/ueberweisungen/:id/stornieren', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = grund.parse(req.body);
    await change(req, (tx) => stornieren(tx, id, b.grund), { action: 'STORNO', reason: b.grund });
    return { ok: true };
  });

  app.post('/ueberweisungen/dateien', pflegen, async (req) => {
    const b = z.object({ ausfuehrung: datum.default(heute()), ids: z.array(z.number().int().positive()).nullish() }).parse(req.body);
    const v = await vereinLesen();
    return change(req, (tx) => dateiErstellen(tx, v, b.ausfuehrung, b.ids ?? null, ich(req).name), { action: 'BANKDATEI' });
  });
  app.get('/ueberweisungen/dateien/:id/xml', pflegen, async (req, reply) => {
    const { id } = pId.parse(req.params);
    if (!can(req, P_BANK.display)) throw new BusinessError('Die Bankdatei enthält IBANs im Klartext – dafür brauchst du das Recht „Bankdaten von Personen anzeigen“.');
    const d = await dateiLesen(DB, id);
    return reply.header('content-type', 'application/xml; charset=utf-8')
      .header('content-disposition', `attachment; filename="${d.name}"`).send(d.xml);
  });
  app.delete('/ueberweisungen/dateien/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => dateiVerwerfen(tx, id), { action: 'BANKDATEI_VERWERFEN' });
    return { ok: true };
  });
  app.post('/ueberweisungen/dateien/:id/bestaetigen', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ datum: datum.default(heute()) }).parse(req.body);
    const r = await change(req, (tx) => bestaetigen(tx, id, b.datum, ich(req).name), { action: 'AUSGEFUEHRT' });
    // Zeitnachweise Jugendtraining über die bestehende Funktion „bezahlt“ kennzeichnen (Nachweis-PDF, Paperless, Änderungsbeleg)
    const warnungen: string[] = [];
    for (const z2 of r.zeitnachweise) {
      const res = await app.inject({
        method: 'POST', url: '/api/m/tco/jt/nachweis/bezahlt', payload: { adrnr: z2.adrnr, monat: z2.monat, datum: b.datum },
        headers: { cookie: req.headers.cookie ?? '', 'x-portal-request': '1', ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}) },
        remoteAddress: req.ip,
      });
      if (res.statusCode >= 400) {
        let t = res.body;
        try { t = JSON.parse(res.body).message ?? t; } catch { /* Text */ }
        warnungen.push(`Zeitnachweis ${z2.adrnr} ${z2.monat}: ${t} – bitte im Jugendtraining als bezahlt kennzeichnen.`);
      }
    }
    return { anzahl: r.anzahl, warnungen };
  });
}
