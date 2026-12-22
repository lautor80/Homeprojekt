import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sql, type Tx } from '../db.js';
import { can, change, hashPassword, requireAuth, validatePassword } from '../auth.js';
import { activeModules, permissionCatalog } from '../modules.js';
import { GUELTIG_STUNDEN, kennwortLinkSenden, mailVerfuegbar, portalUrl, unbekanntesKennwort } from '../kennwort.js';
import { BusinessError } from '../errors.js';
import { befundArtText, coreKonflikte, rollenPruefen, verproben } from '../rollenpruefung.js';


/** Es muss immer mindestens ein aktiver Administrator übrig bleiben. */
async function assertAdminRemains(tx: Tx) {
  const [{ n }] = await tx`
    select count(*)::int as n
      from core.users u join core.user_roles ur on ur.user_id = u.id
     where u.active and ur.role_id = 'ADMIN'`;
  if (n === 0) throw new BusinessError('Es muss mindestens ein aktiver Administrator bestehen bleiben.');
}

/**
 * Hauptadministrator (core.users.hauptadmin, Migration 031): wird nie ersetzt. Löschen, Sperren und das Entziehen der
 * Rolle ADMIN verhindert die Datenbank; hier zusätzlich: Seinen Zugang (Name, E-Mail, Kennwort, Einmal-Link, zweiter Faktor,
 * Rollen) ändert nur er selbst – sonst könnte ein anderer Administrator über E-Mail oder Kennwort den Zugang übernehmen.
 */
export async function hauptadminSchutz(tx: Tx, req: FastifyRequest, userId: string) {
  const [u] = await tx`select hauptadmin from core.users where id = ${userId}`;
  if (u?.hauptadmin && req.user?.id !== userId) {
    throw new BusinessError('Den Zugang des Hauptadministrators kann nur der Hauptadministrator selbst ändern.', 403);
  }
}

async function setUserRoles(tx: Tx, userId: string, roles: string[], req?: FastifyRequest) {
  const current = (await tx`select role_id from core.user_roles where user_id = ${userId}`).map((r) => r.role_id as string);
  const remove = current.filter((r) => !roles.includes(r));
  const add = roles.filter((r) => !current.includes(r));
  // Die Rolle Administrator vergeben oder entziehen nur Administratoren (sonst könnte sich ein Benutzerpfleger selbst dazu machen)
  if (req && (remove.includes('ADMIN') || add.includes('ADMIN')) && !req.user?.roles.includes('ADMIN')) {
    throw new BusinessError('Die Rolle Administrator kann nur ein Administrator vergeben oder entziehen.', 403);
  }
  if (remove.length) await tx`delete from core.user_roles where user_id = ${userId} and role_id = any(${remove})`;
  for (const r of add) await tx`insert into core.user_roles (user_id, role_id) values (${userId}, ${r})`;
}

async function setRolePermissions(tx: Tx, roleId: string, perms: string[]) {
  const current = (await tx`select permission from core.role_permissions where role_id = ${roleId}`).map((r) => r.permission as string);
  const remove = current.filter((p) => !perms.includes(p));
  const add = perms.filter((p) => !current.includes(p));
  if (remove.length) await tx`delete from core.role_permissions where role_id = ${roleId} and permission = any(${remove})`;
  for (const p of add) await tx`insert into core.role_permissions (role_id, permission) values (${roleId}, ${p})`;
}

const userBase = z.object({
  displayName: z.string().min(1).max(100),
  email: z.string().email().or(z.literal('')).nullable().optional(),
  roles: z.array(z.string()).default([]),
});

export async function adminRoutes(app: FastifyInstance) {
  // ------------------------------------------------------------------ Benutzer
  app.get('/api/admin/users', { preHandler: requireAuth('core.users:display') }, async () => {
    return sql`
      select u.id, u.username, u.display_name as "displayName", u.email, u.active,
             u.must_change_password as "mustChangePassword", u.last_login_at as "lastLoginAt",
             u.created_at as "createdAt", u.hauptadmin,
             exists(select 1 from core.zwei_faktor z where z.user_id = u.id and z.aktiv_seit is not null) as "zweiFaktor",
             coalesce(array_agg(ur.role_id order by ur.role_id) filter (where ur.role_id is not null), '{}') as roles
        from core.users u left join core.user_roles ur on ur.user_id = u.id
       group by u.id
       order by lower(u.username)`;
  });

  app.post('/api/admin/users', { preHandler: requireAuth('core.users:edit') }, async (req, reply) => {
    const body = userBase.extend({
      username: z.string().min(3).max(50).regex(/^[a-zA-Z0-9._@+-]+$/, 'Nur Buchstaben, Ziffern, . _ - @'),
      password: z.string().default(''),
      /** statt Startkennwort: Einmal-Link „Kennwort festlegen“ per E-Mail */
      einmalLink: z.boolean().default(false),
    }).parse(req.body);
    if (body.einmalLink) {
      if (!body.email) return reply.code(400).send({ message: 'Für den Einmal-Link wird eine E-Mail-Adresse benötigt.' });
      if (!(await portalUrl())) return reply.code(400).send({ message: 'Für Einmal-Links fehlt die Portal-Adresse (Administration → Einstellungen).' });
      if (!(await mailVerfuegbar())) return reply.code(400).send({ message: 'Der E-Mail-Versand ist nicht eingerichtet.' });
    } else {
      const err = validatePassword(body.password);
      if (err) return reply.code(400).send({ message: err });
    }
    const [exists] = await sql`select 1 from core.users where lower(username) = lower(${body.username})`;
    if (exists) return reply.code(409).send({ message: 'Benutzername ist bereits vergeben.' });

    const h = body.einmalLink ? await unbekanntesKennwort() : await hashPassword(body.password);
    const id = await change(req, async (tx) => {
      const [u] = await tx`
        insert into core.users (username, display_name, email, password_hash, must_change_password)
        values (${body.username}, ${body.displayName}, ${body.email || null}, ${h}, ${!body.einmalLink})
        returning id`;
      await setUserRoles(tx, u.id, body.roles, req);
      // Versand in der Transaktion: schlägt er fehl, wird der Benutzer nicht angelegt
      if (body.einmalLink) await kennwortLinkSenden(tx, u.id, 'SETZEN', req.ip);
      return u.id as string;
    });
    return { id, text: body.einmalLink ? `Benutzer angelegt – Link zum Festlegen des Kennworts an ${body.email} gesendet.` : 'Benutzer angelegt.' };
  });

  /** Einmal-Link „Kennwort festlegen“ an einen bestehenden Benutzer senden (statt neuem Startkennwort) */
  app.post('/api/admin/users/:id/kennwort-link', { preHandler: requireAuth('core.users:edit') }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const an = await change(req, async (tx) => {
      await hauptadminSchutz(tx, req, id);
      return kennwortLinkSenden(tx, id, 'SETZEN', req.ip);
    }, { action: 'KENNWORT_LINK' });
    return { text: `Link zum Festlegen des Kennworts an ${an} gesendet (${GUELTIG_STUNDEN.SETZEN} Stunden gültig).` };
  });

  app.put('/api/admin/users/:id', { preHandler: requireAuth('core.users:edit') }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const body = userBase.extend({ active: z.boolean() }).parse(req.body);
    await change(req, async (tx) => {
      await hauptadminSchutz(tx, req, id);
      const [h] = await tx`select hauptadmin from core.users where id = ${id}`;
      if (h?.hauptadmin && (!body.active || !body.roles.includes('ADMIN'))) {
        throw new BusinessError('Der Hauptadministrator bleibt aktiv und behält die Rolle Administrator.');
      }
      await tx`update core.users
                  set display_name = ${body.displayName}, email = ${body.email || null}, active = ${body.active}
                where id = ${id}`;
      await setUserRoles(tx, id, body.roles, req);
      await assertAdminRemains(tx);
      if (!body.active) await tx`delete from core.sessions where user_id = ${id}`;
    });
    return { ok: true };
  });

  /** Benutzer direkt aus der Tabelle sperren/entsperren */
  app.post('/api/admin/users/:id/aktiv', { preHandler: requireAuth('core.users:edit') }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { aktiv } = z.object({ aktiv: z.boolean() }).parse(req.body);
    if (!aktiv && id === req.user!.id) throw new BusinessError('Der eigene Benutzer kann nicht gesperrt werden.');
    const [u] = await change(req, async (tx) => {
      await hauptadminSchutz(tx, req, id);
      const r = await tx`update core.users set active = ${aktiv} where id = ${id} returning username, display_name`;
      if (!r.length) throw new BusinessError('Benutzer nicht gefunden.', 404);
      await assertAdminRemains(tx);
      if (!aktiv) await tx`delete from core.sessions where user_id = ${id}`;
      return r;
    }, { action: aktiv ? 'ENTSPERREN' : 'SPERREN' });
    return { text: `${u.display_name || u.username} ${aktiv ? 'entsperrt' : 'gesperrt – alle Sitzungen beendet'}.` };
  });

  /**
   * Benutzer löschen – nur solange noch keine Buchungen erfolgt sind (Prüfung durch die Fachmodule),
   * nie den eigenen Benutzer und nie den letzten aktiven Administrator. Zuordnungen (Mitglied, EP3-Kunde,
   * Registrierung) werden per Fremdschlüssel gelöst, Sitzungen und Rollen mitgelöscht; der Änderungsbeleg bleibt.
   */
  app.delete('/api/admin/users/:id', { preHandler: requireAuth('core.users:edit') }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    if (id === req.user!.id) throw new BusinessError('Der eigene Benutzer kann nicht gelöscht werden.');
    const u = await change(req, async (tx) => {
      const [u] = await tx`select username, display_name, hauptadmin from core.users where id = ${id} for update`;
      if (!u) throw new BusinessError('Benutzer nicht gefunden.', 404);
      if (u.hauptadmin) throw new BusinessError('Der Hauptadministrator kann nicht gelöscht werden.');
      const gruende: string[] = [];
      for (const m of activeModules()) {
        const g = await m.benutzerLoeschenSperre?.(tx, id);
        if (g) gruende.push(g);
      }
      if (gruende.length) {
        throw new BusinessError(`${u.display_name || u.username} kann nicht gelöscht werden: ${gruende.join('; ')}. Bitte stattdessen sperren.`);
      }
      await tx`delete from core.users where id = ${id}`;
      await assertAdminRemains(tx);
      return u;
    }, { action: 'LOESCHEN' });
    return { text: `Benutzer ${u.display_name || u.username} gelöscht.` };
  });

  app.post('/api/admin/users/:id/password',{ preHandler: requireAuth('core.users:edit') }, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { password } = z.object({ password: z.string() }).parse(req.body);
    const err = validatePassword(password);
    if (err) return reply.code(400).send({ message: err });
    const h = await hashPassword(password);
    await change(req, async (tx) => {
      await hauptadminSchutz(tx, req, id);
      await tx`update core.users set password_hash = ${h}, must_change_password = true where id = ${id}`;
      await tx`delete from core.sessions where user_id = ${id}`;
    }, { action: 'PASSWORT_RESET' });
    return { ok: true };
  });

  // ------------------------------------------------------------------ Rollen
  app.get('/api/admin/permissions', { preHandler: requireAuth('core.roles:display') }, async () => permissionCatalog());

  app.get('/api/admin/roles', { preHandler: requireAuth('core.roles:display') }, async () => {
    return sql`
      select r.id, r.name, r.description, r.system, r.nur_admin as "nurAdmin",
             to_char(r.inaktiv_von, 'YYYY-MM-DD') as "inaktivVon", to_char(r.inaktiv_bis, 'YYYY-MM-DD') as "inaktivBis",
             r.inaktiv_grund as "inaktivGrund", core.rolle_inaktiv(r.inaktiv_von, r.inaktiv_bis) as inaktiv,
             r.zwei_faktor_pflicht as "zweiFaktorPflicht",
             coalesce((select array_agg(permission order by permission) from core.role_permissions p where p.role_id = r.id), '{}') as permissions,
             (select count(*)::int from core.user_roles ur where ur.role_id = r.id) as "userCount"
        from core.roles r
       order by r.system desc, r.id`;
  });

  const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT').or(z.literal('')).nullable().optional()
    .transform((v) => v || null);
  const roleBody = z.object({
    name: z.string().min(1).max(100),
    description: z.string().max(500).nullable().optional(),
    permissions: z.array(z.string()).default([]),
    /** Deaktivierungszeitraum: von = erster, bis = letzter Tag ohne Wirkung; bis leer = unbefristet */
    inaktivVon: datum,
    inaktivBis: datum,
    inaktivGrund: z.string().max(200).nullable().optional().transform((v) => v?.trim() || null),
    /** Zwei-Faktor-Pflicht für alle Benutzer dieser Rolle (Standard aus); nicht mitgeschickt = unverändert */
    zweiFaktorPflicht: z.boolean().optional(),
  }).superRefine((b, ctx) => {
    if (b.inaktivBis && !b.inaktivVon) ctx.addIssue({ code: 'custom', path: ['inaktivVon'], message: 'Für den Deaktivierungszeitraum bitte ein Von-Datum angeben.' });
    if (b.inaktivVon && b.inaktivBis && b.inaktivBis < b.inaktivVon) ctx.addIssue({ code: 'custom', path: ['inaktivBis'], message: 'Das Bis-Datum der Deaktivierung liegt vor dem Von-Datum.' });
  });

  app.post('/api/admin/roles', { preHandler: requireAuth('core.roles:edit') }, async (req, reply) => {
    const { id } = z.object({
      id: z.string().min(2).max(40).regex(/^[A-Z0-9_]+$/, 'Nur Großbuchstaben, Ziffern und _'),
    }).parse(req.body);
    const body = roleBody.parse(req.body);
    const [exists] = await sql`select 1 from core.roles where id = ${id}`;
    if (exists) return reply.code(409).send({ message: 'Rolle existiert bereits.' });
    await change(req, async (tx) => {
      await tx`insert into core.roles (id, name, description, inaktiv_von, inaktiv_bis, inaktiv_grund, zwei_faktor_pflicht)
               values (${id}, ${body.name}, ${body.description ?? null}, ${body.inaktivVon}, ${body.inaktivBis}, ${body.inaktivVon ? body.inaktivGrund : null}, ${body.zweiFaktorPflicht ?? false})`;
      await setRolePermissions(tx, id, body.permissions.filter((p) => p !== '*'));
    });
    return { id };
  });

  app.put('/api/admin/roles/:id', { preHandler: requireAuth('core.roles:edit') }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const body = roleBody.parse(req.body);
    const zeitraumMitgeschickt = typeof req.body === 'object' && req.body !== null && 'inaktivVon' in req.body;
    await change(req, async (tx) => {
      const [r] = await tx`select system, nur_admin from core.roles where id = ${id}`;
      if (!r) throw new BusinessError('Rolle nicht gefunden.');
      if (id === 'ADMIN' && body.inaktivVon) throw new BusinessError('Die Administratorrolle kann nicht deaktiviert werden.');
      // vom Portal automatisch vergebene Rollen (z. B. Mitglied, Hallennutzer): nur Administratoren, keine Administrationsrechte
      if (r.nur_admin) {
        if (!req.user?.roles.includes('ADMIN')) throw new BusinessError('Diese Rolle kann nur ein Administrator ändern.', 403);
        const admin = body.permissions.filter((p) => p === '*' || p.startsWith('core.'));
        if (admin.length) {
          throw new BusinessError(`Diese Rolle erhalten Benutzer automatisch (z. B. bei der Selbstregistrierung) – Administrationsrechte sind nicht erlaubt: ${admin.join(', ')}.`);
        }
      }
      await tx`update core.roles set name = ${body.name}, description = ${body.description ?? null} where id = ${id}`;
      if (body.zweiFaktorPflicht !== undefined) await tx`update core.roles set zwei_faktor_pflicht = ${body.zweiFaktorPflicht} where id = ${id}`;
      // Deaktivierungszeitraum nur ändern, wenn er mitgeschickt wird (ältere Aufrufer lassen ihn unverändert)
      if (zeitraumMitgeschickt) {
        await tx`update core.roles set inaktiv_von = ${body.inaktivVon}, inaktiv_bis = ${body.inaktivBis},
                        inaktiv_grund = ${body.inaktivVon ? body.inaktivGrund : null}
                  where id = ${id}`;
      }
      // Berechtigungen von Systemrollen (ADMIN) sind fest
      if (!r.system) await setRolePermissions(tx, id, body.permissions.filter((p) => p !== '*'));
    });
    return { ok: true };
  });

  // ------------------------------------------------------------------ Rollenmatrix und Prüfung (#46)
  const matrixRolle = z.object({ id: z.string(), permissions: z.array(z.string()).max(1000) });

  /** Prüfungen über alle Rollen; `rollen` = noch nicht gesicherter Stand einzelner Rollen aus der Matrix */
  app.post('/api/admin/roles/pruefung', { preHandler: requireAuth('core.roles:display') }, async (req) => {
    const b = z.object({ rollen: z.array(matrixRolle).max(500).default([]) }).parse(req.body ?? {});
    const entwurf = new Map(b.rollen.map((r) => [r.id, r.permissions]));
    const rollen = (await sql`
      select r.id, r.name, r.system,
             coalesce((select array_agg(permission order by permission) from core.role_permissions p where p.role_id = r.id), '{}') as permissions,
             (select count(*)::int from core.user_roles ur where ur.role_id = r.id) as "userCount"
        from core.roles r order by r.id`).map((r) => ({
      id: r.id as string, name: r.name as string, system: r.system as boolean, userCount: r.userCount as number,
      permissions: r.system ? (r.permissions as string[]) : entwurf.get(r.id) ?? (r.permissions as string[]),
    }));
    const benutzer = (await sql`
      select coalesce(nullif(u.display_name, ''), u.username) as name, array_agg(ur.role_id order by ur.role_id) as rollen
        from core.users u join core.user_roles ur on ur.user_id = u.id
       where u.active group by u.id having count(*) > 1`).map((u) => ({ name: u.name as string, rollen: u.rollen as string[] }));
    const konflikte = [...coreKonflikte, ...activeModules().flatMap((m) => m.rechteKonflikte ?? [])];
    const befunde = rollenPruefen(rollen, permissionCatalog(), konflikte, benutzer).map((x) => ({ ...x, artText: befundArtText(x.art) }));
    const zahl = (s: string) => befunde.filter((x) => x.stufe === s).length;
    return { befunde, fehler: zahl('FEHLER'), warnungen: zahl('WARNUNG'), hinweise: zahl('HINWEIS') };
  });

  /**
   * Verprobung: wirksame Rechte ausgewählter Benutzer mit dem Stand der Matrix (`rollen` = ungesicherte Änderungen) und
   * optional probeweise zugeordneten Rollen, verglichen mit heute. Liest nur – gespeichert wird nichts.
   */
  app.post('/api/admin/roles/verprobung', { preHandler: requireAuth('core.roles:display') }, async (req) => {
    if (!can(req, 'core.users:display')) throw new BusinessError('Für die Verprobung wird zusätzlich „Benutzer anzeigen“ benötigt.', 403);
    const b = z.object({
      benutzer: z.array(z.string().uuid()).min(1, 'Bitte mindestens einen Benutzer wählen.').max(200, 'Höchstens 200 Benutzer auf einmal.'),
      rollen: z.array(matrixRolle).max(500).default([]),
      zuordnung: z.object({ rollen: z.array(z.string()).max(50), modus: z.enum(['ZUSAETZLICH', 'ERSETZEN']) }).nullish(),
    }).parse(req.body);
    const entwurf = new Map(b.rollen.map((r) => [r.id, r.permissions]));
    const jetzt = (await sql`
      select r.id, r.name, r.system, core.rolle_inaktiv(r.inaktiv_von, r.inaktiv_bis) as inaktiv,
             coalesce((select array_agg(permission order by permission) from core.role_permissions p where p.role_id = r.id), '{}') as permissions
        from core.roles r`).map((r) => ({ id: r.id as string, name: r.name as string, system: r.system as boolean, inaktiv: r.inaktiv as boolean, permissions: r.permissions as string[] }));
    const probe = jetzt.map((r) => ({ ...r, permissions: r.system ? r.permissions : entwurf.get(r.id) ?? r.permissions }));
    const benutzer = (await sql`
      select u.id::text, coalesce(nullif(u.display_name, ''), u.username) as name, u.username, u.active,
             coalesce(array_agg(ur.role_id order by ur.role_id) filter (where ur.role_id is not null), '{}') as rollen
        from core.users u left join core.user_roles ur on ur.user_id = u.id
       where u.id = any(${b.benutzer}::uuid[]) group by u.id order by lower(coalesce(nullif(u.display_name, ''), u.username))`)
      .map((u) => ({ id: u.id as string, name: u.name as string, username: u.username as string, aktiv: u.active as boolean, rollen: u.rollen as string[] }));
    const konflikte = [...coreKonflikte, ...activeModules().flatMap((m) => m.rechteKonflikte ?? [])];
    const zuordnung = b.zuordnung && (b.zuordnung.rollen.length || b.zuordnung.modus === 'ERSETZEN') ? b.zuordnung : null;
    return verproben(jetzt, probe, permissionCatalog(), konflikte, benutzer, zuordnung);
  });

  /** Matrix sichern: Rechte mehrerer Rollen in einer Transaktion; `vorher` = Stand beim Laden (gegen stilles Überschreiben) */
  app.put('/api/admin/roles/matrix', { preHandler: requireAuth('core.roles:edit') }, async (req) => {
    const b = z.object({
      rollen: z.array(matrixRolle.extend({ vorher: z.array(z.string()).max(1000) })).min(1, 'Keine Änderung.').max(500),
    }).parse(req.body);
    const katalog = new Set(permissionCatalog().flatMap((g) => g.permissions.map((p) => p.id)));
    const gleich = (x: string[], y: string[]) => [...x].sort().join('|') === [...y].sort().join('|');
    await change(req, async (tx) => {
      for (const m of b.rollen) {
        const [r] = await tx`select name, system, nur_admin from core.roles where id = ${m.id} for update`;
        if (!r) throw new BusinessError(`Rolle ${m.id} gibt es nicht mehr.`);
        if (r.system) throw new BusinessError(`Die Rechte der Systemrolle ${m.id} sind fest.`);
        const jetzt = (await tx`select permission from core.role_permissions where role_id = ${m.id}`).map((x) => x.permission as string);
        if (!gleich(jetzt, m.vorher)) {
          throw new BusinessError(`Die Rolle ${m.id} wurde inzwischen von jemand anderem geändert. Bitte die Matrix neu laden – es wurde nichts gesichert.`, 409);
        }
        const neu = [...new Set(m.permissions)].filter((p) => p !== '*');
        const dazu = neu.filter((p) => !jetzt.includes(p));
        const unbekannt = dazu.filter((p) => !katalog.has(p));
        if (unbekannt.length) throw new BusinessError(`Unbekannte Berechtigung in ${m.id}: ${unbekannt.join(', ')}.`);
        if (r.nur_admin) {
          if (!req.user?.roles.includes('ADMIN')) throw new BusinessError(`Die Rolle ${m.id} kann nur ein Administrator ändern.`, 403);
          const admin = neu.filter((p) => p.startsWith('core.'));
          if (admin.length) throw new BusinessError(`${m.id} erhalten Benutzer automatisch (z. B. bei der Selbstregistrierung) – Administrationsrechte sind nicht erlaubt: ${admin.join(', ')}.`);
        }
        await setRolePermissions(tx, m.id, neu);
      }
    }, { action: 'ROLLENMATRIX', reason: b.rollen.map((r) => r.id).join(', ') });
    return { ok: true, text: `${b.rollen.length} Rolle${b.rollen.length === 1 ? '' : 'n'} gesichert.` };
  });

  /** Benutzer einer Rolle */
  app.get('/api/admin/roles/:id/users', { preHandler: requireAuth('core.roles:display') }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    return sql`select u.id, u.username, u.display_name as "displayName", u.email, u.active, u.last_login_at as "lastLoginAt",
                      (select count(*)::int from core.user_roles x where x.user_id = u.id) as "rollen"
                 from core.user_roles ur join core.users u on u.id = ur.user_id
                where ur.role_id = ${id} order by lower(u.display_name), lower(u.username)`;
  });

  /** Rolle einzelnen Benutzern entziehen */
  app.post('/api/admin/roles/:id/entziehen', { preHandler: requireAuth('core.users:edit') }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { benutzer } = z.object({ benutzer: z.array(z.string().uuid()).min(1, 'Bitte mindestens einen Benutzer wählen.') }).parse(req.body);
    if (id === 'ADMIN') {
      if (!req.user?.roles.includes('ADMIN')) throw new BusinessError('Die Rolle Administrator kann nur ein Administrator entziehen.', 403);
      const [h] = await sql`select 1 from core.users where hauptadmin and id = any(${benutzer}::uuid[])`;
      if (h) throw new BusinessError('Dem Hauptadministrator kann die Rolle Administrator nicht entzogen werden.');
      if (benutzer.includes(req.user!.id)) throw new BusinessError('Die eigene Administratorrolle kann nicht entzogen werden.');
      const [{ n }] = await sql`select count(*)::int as n from core.user_roles ur join core.users u on u.id = ur.user_id
                                 where ur.role_id = 'ADMIN' and u.active and not (u.id = any(${benutzer}::uuid[]))`;
      if (!n) throw new BusinessError('Mindestens ein aktiver Administrator muss bleiben.');
    }
    const n = await change(req, async (tx) => (await tx`delete from core.user_roles where role_id = ${id} and user_id = any(${benutzer}::uuid[])`).count,
      { action: 'ROLLE_ENTZIEHEN', reason: id });
    return { text: `Rolle ${id} ${n} Benutzer(n) entzogen.` };
  });

  app.delete('/api/admin/roles/:id', { preHandler: requireAuth('core.roles:edit') }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    return change(req, async (tx) => {
      const [r] = await tx`select system, nur_admin from core.roles where id = ${id}`;
      if (!r) throw new BusinessError('Rolle nicht gefunden.');
      if (r.system) throw new BusinessError('Systemrollen können nicht gelöscht werden.');
      if (r.nur_admin) throw new BusinessError('Diese Rolle vergibt das Portal automatisch (z. B. bei Registrierung oder Benutzeranlage) – sie kann nicht gelöscht werden.');
      await tx`delete from core.role_permissions where role_id = ${id}`;
      const n = (await tx`delete from core.user_roles where role_id = ${id}`).count;
      await tx`delete from core.roles where id = ${id}`;
      return n;
    }, { action: 'ROLLE_LOESCHEN', reason: id }).then((n) => ({ ok: true, text: `Rolle ${id} gelöscht${n ? ` und ${n} Benutzer(n) entzogen` : ''}.` }));
  });
}

