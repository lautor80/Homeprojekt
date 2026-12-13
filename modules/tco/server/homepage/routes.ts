import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { Bremse } from '../../../../server/src/bremse.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { packen } from '../../../../server/src/lib/zip.js';
import { P_SPO } from '../sponsoren/logik.js';
import { P_PUB } from '../veroeffentlichen/regeln.js';
import { DB } from '../verein.js';
import { linkPruefen } from '../vorstand/format.js';
import {
  BAUSTEINE, ergebnisse, hpCfgLesen, hpCfgSetzen, LOGO_MAX_BYTES, logoLesen, logoLoeschen, logoSetzen, sponsoren, sponsorHomepageSetzen, stand, termine, type Baustein,
} from './logik.js';
import { PLUGIN_VERSION, pluginPhp } from './plugin.js';

/**
 * Vereinshomepage (Issue 640).
 *
 * Öffentlich (ohne Anmeldung, nur lesen, gebremst, kurz zwischengespeichert) – das holt das WordPress-Plugin „TCO Portal“:
 *   GET /homepage/termine?anzahl=5      Termine mit „Auf der Homepage zeigen“
 *   GET /homepage/mitmachen             Knöpfe zu Schnuppertraining und Mitgliedsantrag
 *   GET /homepage/ergebnisse?anzahl=10&mannschaft=…   Mannschaftsergebnisse ohne Spielernamen
 *   GET /homepage/sponsoren             Sponsoren mit „Auf der Homepage zeigen“, Logo unter /homepage/sponsoren/:id/logo
 * Ein ausgeschalteter Baustein antwortet mit { aktiv: false } und ohne Daten.
 *
 * Mit Anmeldung:
 *   GET/PUT /homepage/einstellungen     Bausteine schalten (tco.veroeffentlichen:freigeben)
 *   GET /homepage/plugin.zip            das Plugin zum Hochladen in WordPress
 *   PUT /sponsoren/:id/homepage, PUT/DELETE/GET /sponsoren/:id/logo   (tco.sponsoren:edit bzw. :display)
 */
const bremse = new Bremse({ fensterMs: 10 * 60_000 });
const MAX_JE_FENSTER = 300;

/** kleiner Zwischenspeicher im Server: viele Besucher der Homepage lösen nicht jedes Mal Abfragen aus */
const speicher = new Map<string, { bis: number; wert: unknown }>();
const HALTEN_MS = 60_000;
export function homepageSpeicherLeeren() { speicher.clear(); }
async function gemerkt<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const da = speicher.get(key);
  if (da && da.bis > Date.now()) return da.wert as T;
  const wert = await fn();
  if (speicher.size > 200) speicher.clear();
  speicher.set(key, { bis: Date.now() + HALTEN_MS, wert });
  return wert;
}

const anzahlZ = (vorgabe: number) => z.coerce.number().int().min(1).max(50).catch(vorgabe);
const pId = z.object({ id: z.coerce.number().int().positive() });
const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';

export async function homepageRoutes(app: FastifyInstance) {
  const basis = async (req: FastifyRequest) => (await portalUrl()) ?? `${req.protocol}://${req.host}`;

  /** öffentliche Antwort: zählt für die Bremse, darf von Browser und Zwischenspeichern 5 Minuten gehalten werden */
  async function oeffentlich<T extends object>(req: FastifyRequest, reply: FastifyReply, baustein: Baustein, key: string, fn: () => Promise<T>) {
    bremse.pruefen(req, MAX_JE_FENSTER, 'homepage');
    reply.header('cache-control', 'public, max-age=300').header('access-control-allow-origin', '*');
    return gemerkt(`${baustein}|${key}`, async () => {
      const cfg = await hpCfgLesen(DB);
      return cfg[baustein] ? { aktiv: true, ...(await fn()) } : { aktiv: false };
    });
  }

  app.get('/homepage/termine', async (req, reply) => {
    const { anzahl } = z.object({ anzahl: anzahlZ(5) }).parse(req.query);
    return oeffentlich(req, reply, 'termine', String(anzahl), async () => ({ termine: await termine(DB, anzahl) }));
  });

  app.get('/homepage/mitmachen', async (req, reply) => {
    const b = await basis(req);
    return oeffentlich(req, reply, 'mitmachen', b, async () => ({
      knoepfe: [{ text: 'Schnuppertraining', url: `${b}/schnuppertraining` }, { text: 'Mitglied werden', url: `${b}/beitritt` }],
    }));
  });

  app.get('/homepage/ergebnisse', async (req, reply) => {
    const q = z.object({ anzahl: anzahlZ(10), mannschaft: z.string().trim().max(60).optional().catch(undefined) }).parse(req.query);
    return oeffentlich(req, reply, 'ergebnisse', `${q.anzahl}|${(q.mannschaft ?? '').toLowerCase()}`, async () => ({ ergebnisse: await ergebnisse(DB, q.anzahl, q.mannschaft) }));
  });

  app.get('/homepage/sponsoren', async (req, reply) => {
    const b = await basis(req);
    return oeffentlich(req, reply, 'sponsoren', b, async () => ({
      sponsoren: (await sponsoren(DB)).map((s) => ({
        name: s.name, link: s.link,
        logo: s.logo ? `${b}/api/m/tco/homepage/sponsoren/${s.id}/logo?v=${s.stand ? Date.parse(s.stand) : 0}` : null,
      })),
    }));
  });

  app.get('/homepage/sponsoren/:id/logo', async (req, reply) => {
    bremse.pruefen(req, MAX_JE_FENSTER * 4, 'homepage-logo');
    const { id } = pId.parse(req.params);
    const logo = (await hpCfgLesen(DB)).sponsoren ? await logoLesen(DB, id, true) : null;
    if (!logo) return reply.code(404).send({ message: 'Nicht gefunden' });
    return reply.type(logo.mime).header('cache-control', 'public, max-age=86400').header('x-content-type-options', 'nosniff').send(logo.inhalt);
  });

  // ---------------------------------------------------------------- Einstellungen und Plugin
  const frei = { preHandler: requireAuth(P_PUB.freigeben) };

  app.get('/homepage/einstellungen', frei, async (req) => ({
    cfg: await hpCfgLesen(DB), stand: await stand(DB), portal: await portalUrl(), basis: await basis(req), plugin_version: PLUGIN_VERSION,
  }));

  app.put('/homepage/einstellungen', frei, async (req) => {
    const d = z.object(Object.fromEntries(BAUSTEINE.map((b) => [b, z.boolean()])) as Record<Baustein, z.ZodBoolean>).parse(req.body);
    await change(req, (tx) => hpCfgSetzen(tx, d, wer(req)), { action: 'PUB_CFG' });
    homepageSpeicherLeeren();
    return { text: 'Homepage-Bausteine gesichert.' };
  });

  app.get('/homepage/plugin.zip', frei, async (req, reply) => {
    const zip = packen([{ name: 'tco-portal/tco-portal.php', inhalt: Buffer.from(pluginPhp(await basis(req)), 'utf8') }]);
    return reply.type('application/zip').header('content-disposition', 'attachment; filename="tco-portal.zip"').send(zip);
  });

  // ---------------------------------------------------------------- Sponsor: Homepage-Angaben und Logo
  const spoLesen = { preHandler: requireAuth(P_SPO.display) };
  const spoPflege = { preHandler: requireAuth(P_SPO.edit) };

  app.put('/sponsoren/:id/homepage', spoPflege, async (req) => {
    const { id } = pId.parse(req.params);
    const d = z.object({ homepage: z.boolean(), link: z.string().trim().max(500).nullish() }).parse(req.body);
    let link: string | null = null;
    if (d.link) {
      // „firma.de“ ohne Vorspann meint https://firma.de; andere Schemata (javascript:, mailto:) lehnt linkPruefen ab
      link = linkPruefen(/^[a-z][a-z0-9+.-]*:/i.test(d.link) ? d.link : `https://${d.link}`);
      if (!link) throw new BusinessError('Bitte die Adresse des Sponsors vollständig angeben (https://…).');
    }
    await change(req, (tx) => sponsorHomepageSetzen(tx, id, { homepage: d.homepage, link }, wer(req)), { action: 'SPO_SPONSOR' });
    homepageSpeicherLeeren();
    return { text: 'Gesichert.' };
  });

  app.put('/sponsoren/:id/logo', { ...spoPflege, bodyLimit: 2 * 1024 * 1024 }, async (req) => {
    const { id } = pId.parse(req.params);
    const { data } = z.object({ data: z.string().min(1) }).parse(req.body);
    const inhalt = Buffer.from(data.replace(/^data:[^,]*,/, ''), 'base64');
    if (inhalt.length > LOGO_MAX_BYTES) throw new BusinessError('Das Logo ist zu groß (höchstens 1 MB).');
    await change(req, (tx) => logoSetzen(tx, id, inhalt, wer(req)), { action: 'SPO_SPONSOR' });
    homepageSpeicherLeeren();
    return { text: 'Logo gesichert.' };
  });

  app.delete('/sponsoren/:id/logo', spoPflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => logoLoeschen(tx, id, wer(req)), { action: 'SPO_SPONSOR' });
    homepageSpeicherLeeren();
    return { text: 'Logo entfernt.' };
  });

  app.get('/sponsoren/:id/logo', spoLesen, async (req, reply) => {
    const { id } = pId.parse(req.params);
    const logo = await logoLesen(DB, id, false);
    if (!logo) return reply.code(404).send({ message: 'Kein Logo' });
    return reply.type(logo.mime).header('cache-control', 'private, no-cache').header('x-content-type-options', 'nosniff').send(logo.inhalt);
  });
}
