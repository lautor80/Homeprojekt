/**
 * Weltenwandler: Benutzer mit der Rolle WELTENWANDLER wechseln ohne neue Anmeldung zu anderen Benutzern mit dieser Rolle –
 * die Sitzung bleibt, nur der Benutzer der Sitzung wechselt. Schranke: zu einem Administrator (Rolle ADMIN) nur, wenn die
 * Sitzung von einem Administrator begonnen wurde oder es der ursprüngliche Benutzer ist (Rückweg). Zu Konten mit Zwei-Faktor-
 * Anmeldung nur, wenn die Sitzung selbst mit dem zweiten Faktor begann. Änderungsbelege nennen den Benutzer der Sitzung mit
 * („anna (über torsten)“, auth.ts changeCtx), das Anmeldeprotokoll jeden Wechsel.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sql } from '../db.js';
import { requireAuth } from '../auth.js';
import { BusinessError } from '../errors.js';
import { protokollieren } from '../anmeldeschutz.js';

export const WELTENWANDLER = 'WELTENWANDLER';

async function sitzung(req: FastifyRequest) {
  if (!req.sitzung || !req.user?.roles.includes(WELTENWANDLER)) return null;
  const [s] = await sql`select coalesce(ursprung_user_id, user_id)::text as ursprung, zweifaktor from core.sessions where token_hash = ${req.sitzung}`;
  if (!s) return null;
  const [a] = await sql`select exists(select 1 from core.user_roles where user_id = ${s.ursprung} and role_id = 'ADMIN') as admin`;
  return { ursprung: s.ursprung as string, ursprungAdmin: !!a?.admin, zweifaktor: !!s.zweifaktor };
}

/** Benutzer, zu denen gewechselt werden darf (aktiv, Rolle WELTENWANDLER, kein Pflicht-Kennwortwechsel) */
async function ziele(req: FastifyRequest) {
  const s = await sitzung(req);
  if (!s) return [];
  const rows = await sql`
    select u.id::text as id, u.username, u.display_name as name,
           exists(select 1 from core.user_roles a where a.user_id = u.id and a.role_id = 'ADMIN') as admin, u.hauptadmin,
           (select string_agg(r.name, ', ' order by r.name) from core.user_roles x join core.roles r on r.id = x.role_id
             where x.user_id = u.id and x.role_id <> ${WELTENWANDLER}) as rollen,
           (exists(select 1 from core.zwei_faktor z where z.user_id = u.id and z.aktiv_seit is not null)
            or exists(select 1 from core.user_roles x join core.roles r on r.id = x.role_id where x.user_id = u.id and r.zwei_faktor_pflicht)) as zweifaktor
      from core.users u join core.user_roles ur on ur.user_id = u.id and ur.role_id = ${WELTENWANDLER}
     where u.active and not u.must_change_password
     order by u.display_name, u.username`;
  return rows
    // zum Hauptadministrator nie – nur er selbst kehrt zu sich zurück
    .filter((r) => r.id === s.ursprung || (!r.hauptadmin && (s.ursprungAdmin || !r.admin)))
    // zu einem Konto mit Zwei-Faktor-Anmeldung (eingerichtet oder Pflicht der Rolle) nur aus einer Sitzung, die selbst mit dem
    // zweiten Faktor begonnen hat – sonst ließe sich deren Schutz mit einem Kennwort allein umgehen (Sicherheitsprüfung 21.12.2026)
    .filter((r) => r.id === s.ursprung || !r.zweifaktor || s.zweifaktor)
    .map((r) => ({ id: r.id as string, username: r.username as string, name: r.name as string, rollen: (r.rollen as string | null) ?? '', ursprung: r.id === s.ursprung }));
}

export async function weltenwandlerRoutes(app: FastifyInstance) {
  app.get('/api/auth/weltenwandler', { preHandler: requireAuth() }, async (req) => ({
    aktiv: !!(await sitzung(req)), benutzer: await ziele(req),
  }));

  app.post('/api/auth/weltenwandler', { preHandler: requireAuth() }, async (req) => {
    const { userId } = z.object({ userId: z.string().uuid() }).parse(req.body);
    const s = await sitzung(req);
    if (!s) throw new BusinessError('Benutzer wechseln dürfen nur Benutzer mit der Rolle Weltenwandler.', 403);
    const ziel = (await ziele(req)).find((u) => u.id === userId);
    if (!ziel) throw new BusinessError('Zu diesem Benutzer kann nicht gewechselt werden (inaktiv, ohne Rolle Weltenwandler, Kennwortwechsel offen, Administrator oder mit Zwei-Faktor-Anmeldung, während du ohne angemeldet bist).');
    await sql`update core.sessions set ursprung_user_id = coalesce(ursprung_user_id, user_id), user_id = ${userId} where token_hash = ${req.sitzung}`;
    const [o] = await sql`select username from core.users where id = ${s.ursprung}`;
    await protokollieren(req, { konto: ziel.username, userId, ergebnis: 'WECHSEL', info: `von ${req.user!.username}${o && o.username !== req.user!.username ? ` (Sitzung von ${o.username})` : ''}` });
    req.log.info({ von: req.user!.username, nach: ziel.username }, 'Weltenwandler: Benutzer gewechselt');
    return { ok: true, name: ziel.name };
  });
}
