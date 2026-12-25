import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sql } from '../db.js';
import { can, requireAuth } from '../auth.js';
import { activeModules, auditModule, sensitiveFields } from '../modules.js';
import { moduleFreieSuche, moduleFuerObjekt, sichtbareTypen } from '../audit-sicht.js';
import { maskieren } from '../schutz.js';

/**
 * Maskierung geschützter Spalten: je Tabelle die Felder, deren Klartext der Benutzer nicht sehen darf.
 * Die Belege selbst bleiben unverändert gespeichert (Revisionssicherheit).
 */
function maskenFuer(req: FastifyRequest) {
  const m = new Map<string, Map<string, 'iban' | 'bic' | 'text'>>();
  for (const d of sensitiveFields()) {
    if (can(req, d.permission)) continue;
    const t = m.get(d.table) ?? new Map();
    for (const [f, art] of Object.entries(d.fields)) t.set(f, art);
    m.set(d.table, t);
  }
  return m;
}

/**
 * Liest Belege – immer nur aus den übergebenen Modulen (Schema der geänderten Tabelle). Die Liste kommt aus
 * audit-sicht.ts; ohne sie gäbe es keine Trennung zwischen den Anwendungen einer Installation.
 */
async function loadDocs(req: FastifyRequest, where: { module: string[]; type?: string; key?: string; username?: string; from?: string; to?: string; limit: number }) {
  if (!where.module.length) return [];
  const masken = maskenFuer(req);
  const headers = await sql`
    select h.id, h.object_type as "objectType", h.object_key as "objectKey", h.table_name as "tableName",
           h.change_ind as "changeInd", h.action, h.reason,
           -- Weltenwandler: „admin im Auftrag von nils“ (echter_benutzer, Migration 038)
           case when h.echter_benutzer is not null then h.echter_benutzer || ' im Auftrag von ' || h.username else h.username end as username,
           h.username as "imNamenVon", h.echter_benutzer as "echterBenutzer", h.changed_at as "changedAt"
      from core.change_header h
     where split_part(h.table_name, '.', 1) = any(${where.module}::text[])
       ${where.type ? sql`and h.object_type = ${where.type}` : sql``}
       ${where.key ? sql`and h.object_key = ${where.key}` : sql``}
       ${where.username ? sql`and (lower(h.username) = lower(${where.username}) or lower(h.echter_benutzer) = lower(${where.username}))` : sql``}
       ${where.from ? sql`and h.changed_at >= ${where.from}::date` : sql``}
       ${where.to ? sql`and h.changed_at < (${where.to}::date + 1)` : sql``}
     order by h.changed_at desc, h.id desc
     limit ${where.limit}`;
  if (!headers.length) return [];
  const items = await sql`
    select header_id as "headerId", field, old_value as "oldValue", new_value as "newValue"
      from core.change_item where header_id = any(${headers.map((h) => h.id)})
     order by id`;
  const tabelle = new Map(headers.map((h) => [String(h.id), String(h.tableName)]));
  const byHeader = new Map<string, unknown[]>();
  for (const i of items) {
    const k = String(i.headerId);
    if (!byHeader.has(k)) byHeader.set(k, []);
    const art = masken.get(tabelle.get(k) ?? '')?.get(String(i.field));
    byHeader.get(k)!.push(art
      ? { field: i.field, oldValue: maskieren(i.oldValue, art), newValue: maskieren(i.newValue, art), masked: true }
      : { field: i.field, oldValue: i.oldValue, newValue: i.newValue });
  }
  return headers.map((h) => ({ ...h, id: String(h.id), items: byHeader.get(String(h.id)) ?? [] }));
}

/** Module, die ihre Belege enger schützen als über das Recht (auditErlaubt, z. B. Vermietung je Haus) */
async function eingegrenzt(req: FastifyRequest, module: string[], objekt?: { type: string; key: string }) {
  const erlaubt = await Promise.all(module.map((id) => activeModules().find((m) => m.id === id)?.auditErlaubt?.(req, objekt) ?? true));
  return module.filter((_, i) => erlaubt[i]);
}

const rechte = (req: FastifyRequest) => req.user?.permissions ?? new Set<string>();

export async function auditRoutes(app: FastifyInstance) {
  /** Objekttypen für die Auswahl – nur die, deren Belege der Benutzer sehen darf, mit ihrer Anwendung */
  app.get('/api/audit/object-types', { preHandler: requireAuth() }, async (req) => sichtbareTypen(rechte(req), auditModule()));

  /** Freie Suche über die Änderungsbelege der Anwendungen, für die der Benutzer berechtigt ist (z. B. für Kassenprüfer). */
  app.get('/api/audit', { preHandler: requireAuth('core.audit:display') }, async (req) => {
    const q = z.object({
      modul: z.string().optional(),
      objectType: z.string().optional(),
      objectKey: z.string().optional(),
      username: z.string().optional(),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      limit: z.coerce.number().int().min(1).max(2000).default(500),
    }).parse(req.query);
    const erlaubt = await eingegrenzt(req, moduleFreieSuche(rechte(req), auditModule()));
    // Eingrenzung auf eine Anwendung: nie über die eigene Sicht hinaus
    const module = q.modul ? erlaubt.filter((m) => m === q.modul) : erlaubt;
    return loadDocs(req, { module, type: q.objectType, key: q.objectKey, username: q.username, from: q.from, to: q.to, limit: q.limit });
  });

  /** Historie eines einzelnen Objekts – Button "Änderungshistorie" in den Fachanwendungen. */
  app.get('/api/audit/object/:type/:key', { preHandler: requireAuth() }, async (req, reply) => {
    const { type, key } = z.object({ type: z.string(), key: z.string() }).parse(req.params);
    const module = await eingegrenzt(req, moduleFuerObjekt(rechte(req), auditModule(), type), { type, key });
    if (!module.length) return reply.code(403).send({ message: 'Keine Berechtigung für diese Historie.' });
    return loadDocs(req, { module, type, key, limit: 1000 });
  });
}
