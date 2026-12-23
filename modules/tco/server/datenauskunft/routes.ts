import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { bankSchutz, P_BANK } from '../bankdaten.js';
import { heute } from '../format.js';
import { eigeneAdrnr } from '../mitglieder/selbst.js';
import { DB, vereinLesen } from '../verein.js';
import { auskunftLesen, auswahlLesen, cfgLesen, cfgSichern, fristenLesen, P_DA, protokollieren, protokollLesen, type Format } from './logik.js';
import { bereinigen, bereinigungLesen } from './bereinigen.js';
import { auskunftPdf } from './pdf.js';
import { dateiname, fristenCsv, type Auskunft, type AuskunftArt } from './regeln.js';

export { P_DA };

/**
 * Datenauskunft (Art. 15 DSGVO) und Übersicht der Löschfristen
 *
 *  - /datenauskunft/auskunft/:adrnr …  Verwaltung (tco.datenauskunft:display): Auskunft zu einem Mitglied als Ansicht, JSON und PDF
 *  - /datenauskunft/meine …            Selbstauskunft (tco.selbstauskunft:display): nur die eigene Person
 *  - /datenauskunft/fristen …          Löschfristen ausgetretener Mitglieder mit Hinderungsgründen, CSV
 *  - /datenauskunft/bereinigen         Kontaktdaten entfernen bzw. anonymisieren (tco.datenauskunft:bereinigen, siehe bereinigen.ts)
 *  - /datenauskunft/protokoll          wer wann für wen eine Auskunft erzeugt hat
 *
 * Bankdaten stehen nur mit `tco.bankdaten:display` im Klartext in der Auskunft, sonst maskiert. Jede erzeugte Auskunft wird
 * protokolliert (tco.da_protokoll, mit Änderungsbeleg).
 */
const pAdrnr = z.object({ adrnr: z.string().regex(/^[A-Za-z0-9]{1,20}$/, 'Ungültige Adressnummer.') });
const txt = (max: number) => z.string().trim().max(max);

export async function datenauskunftRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_DA.display) };
  const admin = { preHandler: requireAuth(P_DA.admin) };
  const selbst = { preHandler: requireAuth(P_DA.selbst) };
  const wer = (req: FastifyRequest) => ({ id: req.user!.apiKey ? null : req.user!.id, name: req.user!.displayName || req.user!.username });

  /** Auskunft lesen und protokollieren – ohne Protokolleintrag verlässt keine Auskunft den Server */
  async function erzeugen(req: FastifyRequest, adrnr: string, art: AuskunftArt, format: Format): Promise<Auskunft> {
    const a = await auskunftLesen(DB, await vereinLesen(), adrnr, art, bankSchutz(req), wer(req).name);
    await change(req, (tx) => protokollieren(tx, a, format, wer(req)), { action: art === 'SELBST' ? 'DATENAUSKUNFT_SELBST' : 'DATENAUSKUNFT', reason: `${adrnr} ${format}` });
    return a;
  }
  async function senden(req: FastifyRequest, reply: FastifyReply, adrnr: string, art: AuskunftArt, format: 'JSON' | 'PDF') {
    const a = await erzeugen(req, adrnr, art, format);
    const name = dateiname(a.person.name, a.person.adrnr, heute(), format === 'PDF' ? 'pdf' : 'json');
    if (format === 'JSON') {
      return reply.type('application/json; charset=utf-8').header('content-disposition', `attachment; filename="${name}"`).send(JSON.stringify(a, null, 2));
    }
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${name}"`).send(await auskunftPdf(await vereinLesen(), a));
  }
  const eigene = async (req: FastifyRequest) => {
    if (!req.user?.id || req.user.apiKey) throw new BusinessError('Bitte mit einem persönlichen Benutzer anmelden.', 403);
    return eigeneAdrnr(DB, req.user.id);
  };

  // ------------------------------------------------------------------ Verwaltung
  app.get('/datenauskunft', lesen, async (req) => ({
    mitglieder: await auswahlLesen(DB), frist_jahre: (await cfgLesen(DB)).frist_jahre,
    darf: { admin: can(req, P_DA.admin), bankdaten: can(req, P_BANK.display) },
  }));

  app.get('/datenauskunft/auskunft/:adrnr', lesen, async (req) => erzeugen(req, pAdrnr.parse(req.params).adrnr, 'VERWALTUNG', 'ANSICHT'));
  app.get('/datenauskunft/auskunft/:adrnr/datei.json', lesen, async (req, reply) => senden(req, reply, pAdrnr.parse(req.params).adrnr, 'VERWALTUNG', 'JSON'));
  app.get('/datenauskunft/auskunft/:adrnr/datei.pdf', lesen, async (req, reply) => senden(req, reply, pAdrnr.parse(req.params).adrnr, 'VERWALTUNG', 'PDF'));

  app.get('/datenauskunft/protokoll', lesen, async (req) => {
    const q = z.object({ adrnr: z.string().max(20).optional() }).parse(req.query);
    return protokollLesen(DB, q.adrnr || null);
  });

  // ------------------------------------------------------------------ Löschfristen und Bereinigung (nur auf Knopfdruck, kein Job)
  app.get('/datenauskunft/fristen', lesen, async (req) => ({ ...(await bereinigungLesen(DB)), darf: can(req, P_DA.bereinigen) }));
  /** Schritt 1: Kontakt- und Bankdaten entfernen, Schritt 2: anonymisieren – endgültig */
  app.post('/datenauskunft/bereinigen', { preHandler: requireAuth(P_DA.bereinigen) }, async (req) => {
    const b = z.object({ schritt: z.union([z.literal(1), z.literal(2)]), adrnrs: z.array(pAdrnr.shape.adrnr).min(1, 'Bitte mindestens ein Mitglied wählen.').max(200) }).parse(req.body);
    return { text: await change(req, (tx) => bereinigen(tx, b.schritt, [...new Set(b.adrnrs)], wer(req).name), { action: b.schritt === 1 ? 'DA_BEREINIGEN' : 'DA_ANONYMISIEREN' }) };
  });
  app.get('/datenauskunft/fristen.csv', lesen, async (_req, reply) => {
    const f = await fristenLesen(DB);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="loeschfristen_${f.heute}.csv"`).send(fristenCsv(f.zeilen));
  });

  // ------------------------------------------------------------------ Selbstauskunft (nur die eigene Person)
  app.get('/datenauskunft/meine', selbst, async (req) => erzeugen(req, await eigene(req), 'SELBST', 'ANSICHT'));
  app.get('/datenauskunft/meine/datei.json', selbst, async (req, reply) => senden(req, reply, await eigene(req), 'SELBST', 'JSON'));
  app.get('/datenauskunft/meine/datei.pdf', selbst, async (req, reply) => senden(req, reply, await eigene(req), 'SELBST', 'PDF'));

  // ------------------------------------------------------------------ Einstellungen
  app.get('/datenauskunft/einstellungen/daten', admin, async () => cfgLesen(DB));
  app.put('/datenauskunft/einstellungen/daten', admin, async (req) => {
    const b = z.object({
      wartezeit_monate: z.coerce.number().int().min(0, 'Die Wartezeit kann nicht negativ sein.').max(120, 'Höchstens 120 Monate.').default(14),
      frist_jahre: z.coerce.number().int().min(0, 'Die Frist kann nicht negativ sein.').max(30, 'Höchstens 30 Jahre.'),
      zwecke: txt(3000).default(''), empfaenger: txt(3000).default(''), speicherdauer: txt(3000).default(''), hinweis: txt(3000).default(''),
    }).parse(req.body);
    return { text: await change(req, (tx) => cfgSichern(tx, b), { action: 'DA_CFG' }) };
  });
}
