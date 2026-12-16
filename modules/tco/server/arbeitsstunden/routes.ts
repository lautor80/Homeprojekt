import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { betragOpt } from '../haushalt/routes.js';
import { DB } from '../verein.js';
import {
  aktuellesJahr, befreiungLoeschen, befreiungSichern, csvBilden, einsaetzeLesen, einstellungLesen, einstellungSichern, einzugLesen, einzugStellen,
  forderungBezahlt, forderungZuruecknehmen, meinMitglied, mitgliedLesen, stundenEntscheiden, stundenErfassen, stundenLoeschen, stundenMelden, stundenZurueckziehen, uebersicht, zeilenLesen,
} from './logik.js';
import { summenBilden } from './regeln.js';

/**
 * Pflicht-Arbeitsstunden der Mitglieder.
 *
 *  - Mitglieder → Arbeitsstunden (tco.arbeitsstunden:display): Jahresübersicht je Mitglied mit Soll, Ist (eigene Stunden und
 *    angerechnete Projektstunden getrennt), Fehlstunden und Betrag; Filter, Summen, CSV.
 *    Mit tco.arbeitsstunden:edit: Einstellungen je Jahr, Befreiungen, Stunden erfassen, Meldungen bestätigen oder ablehnen.
 *  - Mein Bereich → Meine Arbeitsstunden (tco.arbeitsstunden:melden): eigener Stand, eigene Stunden melden und zurückziehen.
 *    Die Person kommt allein aus der Anmeldung (tco.mitglied_benutzer), nie aus der Anfrage.
 *
 *  - Fehlbeträge einziehen (tco.arbeitsstunden:abrechnen, Kassenwart): die Beträge eines Jahres als Forderungen stellen,
 *    zurücknehmen oder als anders bezahlt vermerken. Eingezogen und gebucht wird erst mit dem Lauf der Sollstellung.
 *
 * Die Jahresübersicht selbst bucht nichts: Ohne „Fehlbeträge einziehen“ entsteht keine Sollstellung und kein FI-Beleg.
 */
export const P_AS = { display: 'tco.arbeitsstunden:display', edit: 'tco.arbeitsstunden:edit', abrechnen: 'tco.arbeitsstunden:abrechnen', melden: 'tco.arbeitsstunden:melden' };

const KEIN_MITGLIED = 'Dein Benutzer ist keinem Mitglied zugeordnet – Arbeitsstunden melden nur Mitglieder.';
const benutzer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const pId = z.object({ id: z.coerce.number().int().positive() });
const jahr = z.coerce.number().int().min(2000).max(2200);
const jahrWahl = z.object({ jahr: jahr.optional() });
const adrnr = z.string().trim().min(1).max(20);
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Bitte ein Datum angeben.');
/** Zahl oder deutsche Schreibweise („2,5“) */
const zahl = (text: string) => betragOpt.refine((v): v is number => typeof v === 'number' && v >= 0, text);
const stunden = z.object({
  datum, stunden: betragOpt.refine((v): v is number => typeof v === 'number' && v > 0, 'Bitte die Stunden angeben.'),
  taetigkeit: z.string().max(300).default(''), event_id: z.coerce.number().int().positive().nullish(),
});
const einstellung = z.object({
  soll: zahl('Bitte die Soll-Stunden angeben (0 = keine Pflicht).'), betrag: zahl('Bitte den Betrag je Stunde angeben (0 = kein Betrag).'),
  alter_von: z.coerce.number().int().min(0).max(120), alter_bis: z.coerce.number().int().min(0).max(120), projektzeiten: z.boolean().default(true),
  konto: z.string().trim().max(20).nullish(),
});

export async function arbeitsstundenRoutes(app: FastifyInstance) {
  const ansehen = { preHandler: requireAuth(P_AS.display) };
  const pflege = { preHandler: requireAuth(P_AS.edit) };
  const melden = { preHandler: requireAuth(P_AS.melden) };
  const abrechnen = { preHandler: requireAuth(P_AS.abrechnen) };
  const gewaehlt = (req: FastifyRequest) => jahrWahl.parse(req.query).jahr ?? aktuellesJahr();

  // ---------------------------------------------------------------- Mein Bereich (Person nur aus der Anmeldung)
  const meine = async (req: FastifyRequest, j: number) => {
    const m = await meinMitglied(DB, req.user?.id);
    if (!m) return { mitglied: null, hinweis: KEIN_MITGLIED, jahr: j, jahre: [j], einstellung: await einstellungLesen(DB, j), zeile: null, stunden: [], projektzeiten: [], einsaetze: [] };
    const aktuell = aktuellesJahr();
    return { mitglied: m, hinweis: null, jahre: [aktuell, aktuell - 1], ...(await mitgliedLesen(DB, j, m.adrnr)), einsaetze: await einsaetzeLesen(DB, j, true) };
  };
  app.get('/arbeitsstunden/meine', melden, async (req) => meine(req, gewaehlt(req)));

  app.post('/arbeitsstunden/meine', melden, async (req) => {
    const b = stunden.parse(req.body);
    const m = await meinMitglied(DB, req.user?.id);
    if (!m) throw new BusinessError(KEIN_MITGLIED, 403);
    await change(req, (tx) => stundenMelden(tx, m.adrnr, b, benutzer(req)), { action: 'AS_MELDEN' });
    return { ...(await meine(req, Number(b.datum.slice(0, 4)))), text: 'Gemeldet – die Stunden zählen, sobald die Verwaltung sie bestätigt hat.' };
  });

  app.post('/arbeitsstunden/meine/:id/loeschen', melden, async (req) => {
    const { id } = pId.parse(req.params);
    const m = await meinMitglied(DB, req.user?.id);
    if (!m) throw new BusinessError('Meldung nicht gefunden.', 404);
    await change(req, (tx) => stundenZurueckziehen(tx, m.adrnr, id), { action: 'AS_ZURUECK' });
    return { ...(await meine(req, gewaehlt(req))), text: 'Meldung zurückgezogen.' };
  });

  // ---------------------------------------------------------------- Verwaltung: Jahresübersicht
  app.get('/arbeitsstunden', ansehen, async (req) => ({ ...(await uebersicht(DB, gewaehlt(req))), pflege: can(req, P_AS.edit), abrechnen: can(req, P_AS.abrechnen) }));

  // ---------------------------------------------------------------- Fehlbeträge einziehen (Forderungen für die Sollstellung)
  app.get('/arbeitsstunden/einzug', ansehen, async (req) => ({ ...(await einzugLesen(DB, gewaehlt(req))), abrechnen: can(req, P_AS.abrechnen) }));

  /** Fehlbeträge des Jahres stellen; `laufend`: ausdrückliche Bestätigung für das noch laufende Jahr */
  app.post('/arbeitsstunden/einzug', abrechnen, async (req) => {
    const b = z.object({ jahr, ohne: z.array(adrnr).max(5000).default([]), laufend: z.boolean().default(false) }).parse(req.body);
    return change(req, (tx) => einzugStellen(tx, b, benutzer(req)), { action: 'AS_EINZUG' });
  });
  app.post('/arbeitsstunden/einzug/:id/zuruecknehmen', abrechnen, async (req) => {
    const { id } = pId.parse(req.params);
    return { text: await change(req, (tx) => forderungZuruecknehmen(tx, id), { action: 'AS_EINZUG_ZURUECK' }) };
  });
  /** Zahlung außerhalb der Lastschrift vermerken; `datum: null` nimmt den Vermerk zurück */
  app.post('/arbeitsstunden/einzug/:id/bezahlt', abrechnen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ datum: datum.nullable() }).parse(req.body);
    return { text: await change(req, (tx) => forderungBezahlt(tx, id, b.datum), { action: 'AS_EINZUG_BEZAHLT' }) };
  });

  /** Jahresübersicht als CSV – reine Auswertung, es wird nichts gebucht */
  app.get('/arbeitsstunden/csv', ansehen, async (req, reply) => {
    const j = gewaehlt(req);
    const e = await einstellungLesen(DB, j);
    const zeilen = await zeilenLesen(DB, j, e);
    const { name, csv } = csvBilden(j, e, zeilen, summenBilden(zeilen));
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${name}.csv"`).send(csv);
  });

  /** Stunden, Projektstunden und Befreiung eines Mitglieds im Jahr */
  app.get('/arbeitsstunden/mitglied/:adrnr', ansehen, async (req) => {
    const p = z.object({ adrnr }).parse(req.params);
    const r = await mitgliedLesen(DB, gewaehlt(req), p.adrnr);
    if (!r.zeile) throw new BusinessError('Diese Person war in dem Jahr kein Mitglied.', 404);
    return r;
  });

  // ---------------------------------------------------------------- Verwaltung: Pflege
  app.put('/arbeitsstunden/einstellungen/:jahr', pflege, async (req) => {
    const p = z.object({ jahr }).parse(req.params);
    const b = einstellung.parse(req.body);
    return { text: await change(req, (tx) => einstellungSichern(tx, p.jahr, b), { action: 'AS_EINSTELLUNG' }) };
  });

  app.put('/arbeitsstunden/befreiung', pflege, async (req) => {
    const b = z.object({ jahr, adrnr, grund: z.string().trim().min(1, 'Bitte einen Grund angeben.').max(200) }).parse(req.body);
    return { text: await change(req, (tx) => befreiungSichern(tx, b, benutzer(req)), { action: 'AS_BEFREIUNG' }) };
  });
  app.delete('/arbeitsstunden/befreiung/:jahr/:adrnr', pflege, async (req) => {
    const p = z.object({ jahr, adrnr }).parse(req.params);
    return { text: await change(req, (tx) => befreiungLoeschen(tx, p.jahr, p.adrnr), { action: 'AS_BEFREIUNG' }) };
  });

  /** Stunden für ein Mitglied erfassen – gleich bestätigt */
  app.post('/arbeitsstunden/stunden', pflege, async (req) => {
    const b = stunden.extend({ adrnr }).parse(req.body);
    const id = await change(req, (tx) => stundenErfassen(tx, b, benutzer(req)), { action: 'AS_ERFASSEN' });
    return { id, text: 'Stunden erfasst und bestätigt.' };
  });
  app.post('/arbeitsstunden/stunden/:id/entscheiden', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ status: z.enum(['GEMELDET', 'BESTAETIGT', 'ABGELEHNT']), grund: z.string().max(300).nullish() }).parse(req.body);
    return { text: await change(req, (tx) => stundenEntscheiden(tx, id, b.status, b.grund ?? null, benutzer(req)), { action: 'AS_ENTSCHEIDEN', reason: b.grund ?? undefined }) };
  });
  app.delete('/arbeitsstunden/stunden/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => stundenLoeschen(tx, id), { action: 'AS_LOESCHEN' });
    return { text: 'Eintrag gelöscht.' };
  });
}
