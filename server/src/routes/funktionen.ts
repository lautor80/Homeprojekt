import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../auth.js';
import { BusinessError } from '../errors.js';
import { alleKnoten, schalterAktuell, schalterLaden, schalterSpeichern, stand, zeitraumSpeichern } from '../lib/funktionen.js';
import { FUNKTION_AUS, funktionAusText, routeAbgeschaltet, tagImJahrGueltig, zeitraumText } from '../funktionsschalter.js';

/** Funktionsschalter (#232, F1): Pflege unter Administration → Einstellungen → Funktionen und die Durchsetzung an den Routen */
const P = 'core.funktionen:edit';

/** Vor jeder Anfrage: Zustand aktuell halten und Routen abgeschalteter Funktionen abweisen – auch ohne Anmeldung (öffentliche Formulare) */
export function registerFunktionen(app: FastifyInstance): void {
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/')) return;
    try { await schalterAktuell(); } catch (e) { req.log.warn(e, 'Funktionsschalter nicht ladbar – letzter Stand gilt weiter'); }
    const muster = req.routeOptions?.url;
    if (!muster) return;
    const funktion = routeAbgeschaltet(req.method, muster);
    if (funktion) return reply.code(403).send({ message: funktionAusText(funktion, !!req.user), code: FUNKTION_AUS });
  });
}

export async function funktionenRoutes(app: FastifyInstance) {
  /** das ganze Verzeichnis mit Stand je Knoten */
  app.get('/api/funktionen', { preHandler: requireAuth(P) }, async () => {
    await schalterLaden();
    return stand();
  });

  /** einen Schalter setzen – wirkt sofort für alle Benutzer */
  app.put('/api/funktionen', { preHandler: requireAuth(P) }, async (req) => {
    const b = z.object({ id: z.string().min(1).max(300), aktiv: z.boolean() }).parse(req.body);
    const k = alleKnoten().find((x) => x.id === b.id);
    // Unbekannte Ids (umbenannte oder entfallene Funktionen) lassen sich nur noch einschalten, also aufräumen
    if (!k && !b.aktiv) throw new BusinessError('Diese Funktion gibt es nicht.', 404);
    if (k?.fest && !b.aktiv) throw new BusinessError(`„${k.text}“ lässt sich nicht abschalten: ${k.fest}`);
    await change(req, (tx) => schalterSpeichern(tx, b.id, b.aktiv, req.user?.username ?? 'system'),
      { action: b.aktiv ? 'FUNKTION_AN' : 'FUNKTION_AUS', reason: k?.text ?? b.id });
    await schalterLaden();
    return stand();
  });

  /**
   * Zeitraum einer App: nur vom … bis … eines jeden Jahres verfügbar, ganzjährig (null) oder wieder der Standard des Moduls.
   * Außerhalb des Zeitraums wirkt das wie „Aus“ – sofort für alle Benutzer.
   */
  app.put('/api/funktionen/zeitraum', { preHandler: requireAuth(P) }, async (req) => {
    const tag = z.string().refine(tagImJahrGueltig, 'Bitte einen gültigen Tag angeben (TT.MM.).');
    const b = z.object({
      id: z.string().min(1).max(300),
      zeitraum: z.union([z.object({ von: tag, bis: tag }), z.null(), z.literal('standard')]),
    }).parse(req.body);
    const k = alleKnoten().find((x) => x.id === b.id);
    if (!k || k.art !== 'app') throw new BusinessError('Einen Zeitraum gibt es nur für Apps.', 404);
    if (k.fest) throw new BusinessError(`„${k.text}“ lässt sich nicht auf einen Zeitraum beschränken: ${k.fest}`);
    if (b.zeitraum && typeof b.zeitraum === 'object' && b.zeitraum.von === b.zeitraum.bis) {
      throw new BusinessError('Von und bis sind derselbe Tag – für ganzjährig bitte „Ganzjährig“ wählen.');
    }
    const text = b.zeitraum === 'standard' ? 'Standard' : b.zeitraum ? zeitraumText(b.zeitraum) : 'ganzjährig';
    await change(req, (tx) => zeitraumSpeichern(tx, b.id, b.zeitraum, req.user?.username ?? 'system'),
      { action: 'FUNKTION_ZEITRAUM', reason: `${k.text}: ${text}` });
    await schalterLaden();
    return stand();
  });
}
