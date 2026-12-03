import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { heute } from '../format.js';
import { DB, vereinLesen } from '../verein.js';
import { cfgLesen, cfgSichern, ehrungAendern, ehrungAnlegen, ehrungLoeschen, LISTEN, listeCsv, listeWaehlen, mitgliederAuswahl, uebersicht } from './logik.js';
import { jubilaeenPdf } from './pdf.js';
import { MAX_STUFE, VORGABE } from './regeln.js';

/**
 * Mitglieder → Geburtstage und Jubiläen: runde Geburtstage und Vereinsjubiläen eines Jahres, alle Geburtstage der nächsten
 * 30 Tage, Ehrungen je Mitglied und Anlass („geehrt am“, durch wen, Notiz), CSV und Druckliste.
 *
 *  - tco.jubilaeen:display  Listen, CSV und Druckliste ansehen
 *  - tco.jubilaeen:edit     Ehrungen festhalten, ändern und zurücknehmen; Stufen pflegen (Einstellungen → TC Oberthal)
 *
 * Geburtsdaten sind Daten der Mitgliederverwaltung: Die Listen „Runde Geburtstage“ und „Demnächst“ sowie Ehrungen zu
 * Geburtstagen (das Alter verrät das Geburtsjahr) verlassen den Server nur mit dem Recht „Mitglieder anzeigen“
 * (tco.mitglieder:display) – auch in CSV und Druckliste. Ohne dieses Recht bleiben die Vereinsjubiläen.
 * Die App bucht nichts und ändert keine Mitgliederdaten.
 */
export const P_JUB = { display: 'tco.jubilaeen:display', edit: 'tco.jubilaeen:edit' };
const P_MITGLIEDER = 'tco.mitglieder:display';

const id = z.object({ id: z.coerce.number().int().positive() });
const tag = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Bitte ein Datum angeben.');
const jahrFeld = z.coerce.number().int().min(1950, 'Bitte ein Jahr ab 1950 angeben.').max(2200);
const stufe = z.number().int().min(1).max(MAX_STUFE);
const wahr = z.enum(['0', '1', 'true', 'false']).optional().transform((v) => v === '1' || v === 'true');
const auswahl = z.object({ jahr: jahrFeld.optional(), liste: z.enum(LISTEN), suche: z.string().max(80).optional(), offen: wahr });
const ehrung = z.object({
  adrnr: z.string().trim().min(1).max(20),
  art: z.enum(['GEBURTSTAG', 'JUBILAEUM', 'SONSTIGES']),
  zahl: stufe.nullable().default(null),
  anlass: z.string().max(120).default(''),
  geehrt_am: tag,
  geehrt_von: z.string().max(120).default(''),
  notiz: z.string().max(1000).default(''),
});
const aenderung = ehrung.pick({ anlass: true, geehrt_am: true, geehrt_von: true, notiz: true });
const stufen = z.object({ geburtstage: z.array(stufe).max(60), ab_jaehrlich: stufe.nullable(), jubilaeen: z.array(stufe).max(60) });

export async function jubilaeenRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_JUB.display) };
  const pflege = { preHandler: requireAuth(P_JUB.edit) };
  const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
  const mitGeb = (req: FastifyRequest) => can(req, P_MITGLIEDER);
  const dateiname = (t: string) => t.replace(/[^\wäöüÄÖÜß .()-]/g, '_');

  app.get('/jubilaeen', lesen, async (req) => {
    const q = z.object({ jahr: jahrFeld.optional() }).parse(req.query);
    const h = heute();
    return { ...(await uebersicht(DB, q.jahr ?? Number(h.slice(0, 4)), h, mitGeb(req))), pflege: can(req, P_JUB.edit) };
  });

  app.get('/jubilaeen/csv', lesen, async (req, reply) => {
    const q = auswahl.parse(req.query);
    const h = heute();
    const { name, csv } = listeCsv(await uebersicht(DB, q.jahr ?? Number(h.slice(0, 4)), h, mitGeb(req)), q);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${dateiname(name)}.csv"`).send(csv);
  });

  app.get('/jubilaeen/pdf', lesen, async (req, reply) => {
    const q = auswahl.parse(req.query);
    const h = heute();
    const u = await uebersicht(DB, q.jahr ?? Number(h.slice(0, 4)), h, mitGeb(req));
    const { titel, zeilen } = listeWaehlen(u, q);
    const pdf = await jubilaeenPdf(await vereinLesen(), { liste: q.liste, titel, jahr: u.jahr, zeilen, stufen: u.stufen, heute: h });
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${dateiname(titel)}.pdf"`).send(pdf);
  });

  /** aktive Mitglieder zur Auswahl für eine sonstige Ehrung */
  app.get('/jubilaeen/mitglieder', pflege, async () => mitgliederAuswahl(DB));

  // ---------------------------------------------------------------- Ehrungen
  app.post('/jubilaeen/ehrungen', pflege, async (req) => {
    const b = ehrung.parse(req.body);
    return change(req, (tx) => ehrungAnlegen(tx, b, wer(req), heute(), mitGeb(req)), { action: 'EHRUNG' });
  });
  app.put('/jubilaeen/ehrungen/:id', pflege, async (req) => {
    const { id: n } = id.parse(req.params);
    const b = aenderung.parse(req.body);
    return { text: await change(req, (tx) => ehrungAendern(tx, n, b, heute(), mitGeb(req)), { action: 'EHRUNG' }) };
  });
  app.delete('/jubilaeen/ehrungen/:id', pflege, async (req) => {
    const { id: n } = id.parse(req.params);
    return { text: await change(req, (tx) => ehrungLoeschen(tx, n, mitGeb(req)), { action: 'EHRUNG_ZURUECK' }) };
  });

  // ---------------------------------------------------------------- Einstellungen (Administration → Einstellungen → TC Oberthal)
  app.get('/jubilaeen/einstellungen', pflege, async () => ({ ...(await cfgLesen(DB)), vorgabe: VORGABE, max: MAX_STUFE }));
  app.put('/jubilaeen/einstellungen', pflege, async (req) => {
    const b = stufen.parse(req.body);
    return { text: await change(req, (tx) => cfgSichern(tx, b), { action: 'JUBILAEEN_CFG' }) };
  });
}
