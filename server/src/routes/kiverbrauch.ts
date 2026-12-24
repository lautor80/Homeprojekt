import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../auth.js';
import { BusinessError } from '../errors.js';
import { funktionAusText, rechtAbgeschaltet } from '../funktionsschalter.js';
import { abrufen, auswerten, guthabenSpeichern, kiModulPruefen, MASKE, openaiGuthabenSpeichern, openaiZugangSpeichern, zugangLesen, zugangSpeichern } from '../lib/kiverbrauch.js';
import { auswahlLesen, eurKurs, kiRecht } from '../lib/kiverbrauch-logik.js';

/**
 * Claude-Verbrauch je Anwendung (Administration → Einstellungen → <Anwendung> → Claude-Verbrauch), siehe lib/kiverbrauch.ts.
 * Jede Route prüft das Recht der Anwendung: <modul>.kiverbrauch:display bzw. :edit.
 */
const modulParam = z.object({ modul: z.string().regex(/^[a-z][a-z0-9]*$/) });
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum JJJJ-MM-TT');

/** Betrag in USD, leer = null */
const betrag = z.coerce.number().min(0).max(1_000_000).nullish().transform((v) => v ?? null);
const startFelder = { startDatum: datum.nullish().transform((v) => v || null), startBetrag: betrag, aufladungSchwelle: betrag, aufladungZiel: betrag };
/** leere Texte aus dem Formular als null */
const leerAlsNull = (body: unknown) => Object.fromEntries(Object.entries((body ?? {}) as Record<string, unknown>).map(([k, v]) => [k, v === '' ? null : v]));

function pruefen(req: FastifyRequest, art: 'display' | 'edit'): string {
  const { modul } = modulParam.parse(req.params);
  kiModulPruefen(modul);
  const recht = kiRecht(modul, art);
  if (rechtAbgeschaltet(recht)) throw new BusinessError(funktionAusText('Claude-Verbrauch'), 403);
  if (!can(req, recht)) throw new BusinessError(`Keine Berechtigung (${recht}).`, 403);
  return modul;
}

export async function kiVerbrauchRoutes(app: FastifyInstance) {
  /** Zugang (Admin-Schlüssel maskiert) und Verbrauch im Zeitraum */
  app.get('/api/kiverbrauch/:modul', { preHandler: requireAuth() }, async (req) => {
    const modul = pruefen(req, 'display');
    const heute = new Date().toISOString().slice(0, 10);
    const q = z.object({ von: datum.default(`${heute.slice(0, 8)}01`), bis: datum.default(heute) }).parse(req.query);
    if (q.von > q.bis) throw new BusinessError('Das Ende des Zeitraums liegt vor dem Anfang.');
    const zg = await zugangLesen(modul);
    return {
      zugang: {
        adminKey: zg.admin_secret ? MASKE : '', apiKeys: zg.api_keys ?? [],
        abgerufenAm: zg.abgerufen_am, fehler: zg.abruf_fehler, guthaben: zg.guthaben,
        openai: {
          adminKey: zg.openai.admin_secret ? MASKE : '', auswahl: zg.openai.auswahl,
          abgerufenAm: zg.openai.abgerufen_am, fehler: zg.openai.fehler,
          ausgelassen: zg.openai.ausgelassen, guthaben: zg.openai.guthaben,
        },
      },
      darfPflegen: can(req, kiRecht(modul, 'edit')) && !rechtAbgeschaltet(kiRecht(modul, 'edit')),
      von: q.von, bis: q.bis,
      /** wirksamer Kurs für die Anzeige in Euro (eigener Wert oder Vorgabe) */
      eurKurs: eurKurs(zg.guthaben),
      ...(await auswerten(modul, q.von, q.bis)),
    };
  });

  /** Admin-Schlüssel (MASKE = unverändert, leer = entfernen) und Auswahl der API-Schlüssel sichern */
  app.put('/api/kiverbrauch/:modul/zugang', { preHandler: requireAuth() }, async (req) => {
    const modul = pruefen(req, 'edit');
    const b = z.object({ adminKey: z.string().max(500).nullish(), apiKeys: z.union([z.string().max(5000), z.array(z.string().max(200)).max(100)]).nullish() }).parse(req.body);
    await change(req, (tx) => zugangSpeichern(tx, modul, { adminKey: b.adminKey, apiKeys: auswahlLesen(b.apiKeys) }, req.user?.username ?? 'system'),
      { reason: `Claude-Verbrauch ${modul}` });
    return { ok: true };
  });

  /** Zugang zu OpenAI: Admin-Schlüssel (MASKE = unverändert, leer = entfernen) und Auswahl der API-Schlüssel oder Projekte */
  app.put('/api/kiverbrauch/:modul/zugang-openai', { preHandler: requireAuth() }, async (req) => {
    const modul = pruefen(req, 'edit');
    const b = z.object({ adminKey: z.string().max(500).nullish(), auswahl: z.string().max(5000).nullish() }).parse(req.body);
    await change(req, (tx) => openaiZugangSpeichern(tx, modul, { adminKey: b.adminKey, auswahl: auswahlLesen(b.auswahl) }, req.user?.username ?? 'system'),
      { reason: `Claude-Verbrauch ${modul}: OpenAI` });
    return { ok: true };
  });

  /** Startguthaben, automatische Aufladung, Saisonzuschlag der Prognose und Euro-Kurs sichern (Beträge in USD; alles leer = kein Guthaben führen) */
  app.put('/api/kiverbrauch/:modul/guthaben', { preHandler: requireAuth() }, async (req) => {
    const modul = pruefen(req, 'edit');
    const monat = z.coerce.number().int().min(1, 'Monat 1–12').max(12, 'Monat 1–12').nullish().transform((v) => v ?? null);
    const b = z.object({
      ...startFelder,
      saisonZuschlag: betrag, saisonVon: monat, saisonBis: monat,
      eurKurs: z.coerce.number().min(0).max(100).nullish().transform((v) => v ?? null),
    }).parse(leerAlsNull(req.body));
    await change(req, (tx) => guthabenSpeichern(tx, modul, b, req.user?.username ?? 'system'), { reason: `Claude-Guthaben ${modul}` });
    return { ok: true };
  });

  /** Startguthaben und automatische Aufladung bei OpenAI sichern */
  app.put('/api/kiverbrauch/:modul/guthaben-openai', { preHandler: requireAuth() }, async (req) => {
    const modul = pruefen(req, 'edit');
    const b = z.object(startFelder).parse(leerAlsNull(req.body));
    await change(req, (tx) => openaiGuthabenSpeichern(tx, modul, b, req.user?.username ?? 'system'), { reason: `OpenAI-Guthaben ${modul}` });
    return { ok: true };
  });

  /** Verbrauch jetzt von Anthropic und OpenAI holen, soweit eingerichtet (Vorgabe: letzte 31 Tage, höchstens ein Jahr) */
  app.post('/api/kiverbrauch/:modul/abrufen', { preHandler: requireAuth() }, async (req) => {
    const modul = pruefen(req, 'edit');
    const b = z.object({ tage: z.coerce.number().int().min(1).max(366).default(31) }).parse(req.body ?? {});
    return abrufen(modul, b.tage);
  });
}
