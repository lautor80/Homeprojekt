import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { DB } from '../verein.js';
import { abgleich, irrelevantSetzen, standLesen, uebernehmen } from './nuliga.js';
import { kandidatenLesen, laufAnlegen, markieren, protokollLesen, rueckmeldungVerarbeiten, vorschau } from './nuliga-austritt.js';
import { imLoeschzeitraum } from './nuliga-austritt-logik.js';
import { austrittslaufSkript } from './nuliga-austrittslauf.js';
import { abrufAnlegen, abrufLesen, eingangSpeichern } from './nuliga-listenabruf.js';
import { heute } from '../format.js';

/** Sport (#162): Spielerdaten aus nuLiga – ID-Nr. und LK mit den Mitgliedern abgleichen */
export const P_SPORT = { display: 'tco.sport:display', edit: 'tco.sport:edit' };
/** nuLiga-Austritte (Sportwart, einmal im Jahr): ansehen bzw. prüfen, freigeben, Browser-Skript, erledigt markieren */
export const P_NA = { display: 'tco.nuligaaustritt:display', execute: 'tco.nuligaaustritt:execute' };
const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';

export async function sportRoutes(app: FastifyInstance) {
  const datei = z.string().min(1, 'Bitte die Datei aus nuLiga ablegen.').max(7_000_000).transform((s) => Buffer.from(s, 'base64'));
  app.get('/sport/spielerdaten', { preHandler: requireAuth(P_SPORT.display) }, async () => standLesen(DB));
  /** Vorschau: liest die Datei und gleicht ab – schreibt nichts */
  app.post('/sport/spielerdaten/abgleich', { preHandler: requireAuth(P_SPORT.edit), bodyLimit: 8 * 1024 * 1024 }, async (req) => {
    const b = z.object({ datei }).parse(req.body);
    return abgleich(DB, b.datei);
  });
  app.post('/sport/spielerdaten/uebernehmen', { preHandler: requireAuth(P_SPORT.edit), bodyLimit: 8 * 1024 * 1024 }, async (req) => {
    const b = z.object({ datei, name: z.string().max(200).default(''), auswahl: z.array(z.object({ adrnr: z.string().min(1), zeile: z.number().int().min(2), manuell: z.boolean().optional() })).max(5000) }).parse(req.body);
    // ohne Auswahl wird nur die Liste als Stand gespeichert (für die Austritte); ID-Nr. und LK ändern sich nur für ausgewählte Treffer
    return { text: await change(req, (tx) => uebernehmen(tx, b.datei, b.auswahl, { datei: b.name, von: wer(req) }), { action: 'NULIGA_ABGLEICH', reason: b.name || 'nuLiga-Mitgliederdaten' }) };
  });
  /** Mitgliederliste über das Browser-Skript holen: Abruf mit Einmal-Schlüssel (2 h) für die Zwischenablage */
  app.post('/sport/spielerdaten/abruf', { preHandler: requireAuth(P_SPORT.edit) }, async (req) => {
    const url = await portalUrl();
    if (!url) throw new BusinessError('Für den Abruf fehlt die Portal-Adresse (Administration → Einstellungen) – dorthin schickt das Skript die Liste.');
    return abrufAnlegen(DB, wer(req), url);
  });
  /** wartendes Portal-Fenster: ist die Liste angekommen? (Datei als Base64 wie beim Ablegen) */
  app.get('/sport/spielerdaten/abruf/:id', { preHandler: requireAuth(P_SPORT.edit) }, async (req) => abrufLesen((req.params as { id: string }).id));
  /** Eingang vom Browser-Skript – ohne Anmeldung, nur mit dem Einmal-Schlüssel; schreibt keine Mitglieder (Übernahme erst nach Prüfung) */
  app.post('/sport/spielerdaten/eingang', { bodyLimit: 8 * 1024 * 1024 }, async (req) => {
    const b = z.object({ token: z.string().min(20).max(100), name: z.string().max(200).default(''), datei }).parse(req.body);
    return { text: await eingangSpeichern(b.token, b.datei, b.name) };
  });
  /** Kennzeichen „Für Meldung irrelevant“ gesammelt setzen/zurücknehmen */
  app.post('/sport/spielerdaten/irrelevant', { preHandler: requireAuth(P_SPORT.edit) }, async (req) => {
    const b = z.object({ adrnrs: z.array(z.string().min(1).max(20)).min(1, 'Bitte mindestens ein Mitglied auswählen.').max(5000), irrelevant: z.boolean() }).parse(req.body);
    return { text: await change(req, (tx) => irrelevantSetzen(tx, b.adrnrs, b.irrelevant), { action: 'MELDUNG_IRRELEVANT' }) };
  });

  // ---------------------------------------------------------------- nuLiga-Austritte (einmal im Jahr, Januar)
  const adrnrs = z.array(z.string().min(1).max(20)).min(1, 'Bitte mindestens ein Mitglied auswählen.').max(500);
  /** Kandidaten und Protokoll aus dem Portal – ohne Abruf von nuLiga */
  app.get('/sport/nuliga-austritte', { preHandler: requireAuth(P_NA.display) }, async () => {
    const h = heute();
    return { heute: h, zeitraum: imLoeschzeitraum(h), kandidaten: await kandidatenLesen(DB), protokoll: await protokollLesen(DB) };
  });
  /** Prüfen: Meldelisten aus nuLiga lesen und je Kandidat bewerten – schreibt nichts */
  app.post('/sport/nuliga-austritte/pruefen', { preHandler: requireAuth(P_NA.execute) }, async () => vorschau(DB));
  /** Freigabe: Lauf für das Browser-Skript (Einmal-Schlüssel, zwei Tage gültig); prüft die Meldelisten erneut */
  app.post('/sport/nuliga-austritte/lauf', { preHandler: requireAuth(P_NA.execute) }, async (req) => {
    const b = z.object({ adrnrs }).parse(req.body);
    const url = await portalUrl();
    if (!url) throw new BusinessError('Für den Austrittslauf fehlt die Portal-Adresse (Administration → Einstellungen) – dorthin meldet das Skript die Ergebnisse.');
    const v = await vorschau(DB);
    return change(req, (tx) => laufAnlegen(tx, v, b.adrnrs, { id: req.user?.id || null, name: wer(req) }, url), { action: 'NULIGA_AUSTRITT_LAUF', reason: `${b.adrnrs.length} Personen` });
  });
  /** von Hand als erledigt markieren bzw. zurücksetzen */
  app.post('/sport/nuliga-austritte/markieren', { preHandler: requireAuth(P_NA.execute) }, async (req) => {
    const b = z.object({ adrnrs, erledigt: z.boolean() }).parse(req.body);
    return { text: await change(req, (tx) => markieren(tx, b.adrnrs, b.erledigt, wer(req)), { action: 'NULIGA_AUSTRITT' }) };
  });
  /** Browser-Skript (Tampermonkey) für den Austrittslauf in nuLiga */
  // ein Skript für beide Sichten: Austrittslauf (tco.nuligaaustritt:execute) und Mitgliederliste senden (tco.sport:edit)
  app.get('/sport/nuliga-austritte/austrittslauf.user.js', { preHandler: requireAuth() }, async (req, reply) => {
    if (!can(req, P_NA.execute) && !can(req, P_SPORT.edit)) return reply.code(403).send({ message: `Keine Berechtigung (${P_NA.execute} oder ${P_SPORT.edit}).` });
    const url = await portalUrl();
    return reply.type('text/javascript; charset=utf-8').header('cache-control', 'no-store').send(austrittslaufSkript(url));
  });
  /** Rückmeldung des Skripts – ohne Anmeldung, nur mit dem Einmal-Schlüssel des Laufs */
  app.post('/sport/nuliga-austritte/rueckmeldung', { bodyLimit: 16 * 1024 }, async (req) => {
    const b = z.object({
      token: z.string().min(20).max(100), adrnr: z.string().min(1).max(20),
      ergebnis: z.enum(['geloescht', 'vorgemerkt', 'gemeldet', 'nicht_gefunden', 'uebersprungen', 'fehler']),
      lizenz: z.enum(['geloescht', 'keine', 'offen']).nullable().default(null), text: z.string().max(500).default(''),
    }).parse(req.body);
    return { ergebnis: await rueckmeldungVerarbeiten(b.token, b.adrnr, b.ergebnis, b.lizenz, b.text) };
  });
}
