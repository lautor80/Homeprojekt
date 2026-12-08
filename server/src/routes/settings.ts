import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { activeModules } from '../modules.js';
import { routeAbgeschaltet } from '../funktionsschalter.js';
import { sql } from '../db.js';
import { change, requireAuth } from '../auth.js';

/** Einstellungen, die jeder angemeldete Benutzer (und die Login-Seite) sehen darf. */
const PUBLIC_KEYS = ['org.name', 'org.logo', 'org.color', 'portal.saison'] as const;

export async function getSettings(keys?: readonly string[]): Promise<Record<string, unknown>> {
  const rows = keys
    ? await sql`select key, value from core.settings where key = any(${keys as string[]})`
    : await sql`select key, value from core.settings order by key`;
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

/**
 * Öffentliche Adresse des Portals (Einstellung „Portal-Adresse“, sonst PORTAL_URL) ohne abschließenden Schrägstrich –
 * die Oberfläche baut damit Links, die weitergegeben werden (Website, Aushang, QR-Code), statt mit der Adresse,
 * unter der gerade jemand angemeldet ist (z. B. intern im Heimnetz).
 */
async function oeffentlicheAdresse(): Promise<string | null> {
  const [r] = await sql`select value from core.settings where key = 'portal.url'`;
  const url = (typeof r?.value === 'string' && r.value.trim()) || process.env.PORTAL_URL || '';
  return url ? url.replace(/\/+$/, '') : null;
}

export async function getPublicSettings(): Promise<Record<string, unknown>> {
  const s = await getSettings(PUBLIC_KEYS);
  const angemeldet = activeModules().find((m) => m.registrierung)?.registrierung ?? null;
  // Funktionsschalter (#232, F1): ist die Registrierung abgeschaltet, bietet die Anmeldeseite sie nicht mehr an
  const reg = angemeldet && !routeAbgeschaltet('GET', angemeldet.pfad) ? angemeldet : null;
  return { ...s, 'portal.url': await oeffentlicheAdresse(), registrierung: reg, module: activeModules().map((m) => m.id) };
}

const tag = z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
const gruss = z.string().max(80);
const saisonSchema = z.object({
  an: z.boolean(),
  fest: z.string().max(40),
  bewegung: z.boolean(),
  wechsel: z.number().int().min(1).max(30).optional(),
  saisons: z.record(z.enum(['winter', 'fruehling', 'sommer', 'herbst']), z.object({ start: tag, gruss })),
  anlaesse: z.array(z.object({ id: z.string().max(40), an: z.boolean(), von: tag, bis: tag, gruss })).max(20),
});

const settingsSchema = z.object({
  'org.name': z.string().min(1).max(100).optional(),
  // Logo als Data-URL (PNG/JPEG/SVG), max. ca. 300 KB
  'org.logo': z.string().max(400_000).regex(/^data:image\/(png|jpeg|svg\+xml);base64,/).nullable().optional(),
  'org.color': z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  'org.address': z.string().max(500).optional(),
  /** öffentliche Adresse des Portals für Links in E-Mails (Kennwort festlegen, Registrierung bestätigen) */
  'portal.url': z.string().url().regex(/^https?:\/\//).or(z.literal('')).optional(),
  /** saisonale Gestaltung (web/src/saison.ts); null = zurück auf die Vorgaben */
  'portal.saison': saisonSchema.nullable().optional(),
});

export async function settingsRoutes(app: FastifyInstance) {
  app.get('/api/settings/public', async () => getPublicSettings());

  app.get('/api/settings', { preHandler: requireAuth('core.settings:edit') }, async () => getSettings());

  app.put('/api/settings', { preHandler: requireAuth('core.settings:edit') }, async (req) => {
    const body = settingsSchema.parse(req.body);
    await change(req, async (tx) => {
      for (const [key, value] of Object.entries(body)) {
        if (value === undefined) continue;
        if (value === null) {
          await tx`delete from core.settings where key = ${key}`;
          continue;
        }
        await tx`insert into core.settings (key, value) values (${key}, ${tx.json(value as never)})
                 on conflict (key) do update set value = excluded.value`;
      }
    });
    return getSettings();
  });
}
