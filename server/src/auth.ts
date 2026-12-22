import { MCP_PORTAL_PFAD, MCP_SCHLUESSEL_PFAD, RECHT_MARKE } from './mcp.js';
import { ACCESS_PRAEFIX, OAUTH_OHNE_SITZUNG, oauthBenutzer, oauthErlaubt, type Rechte } from './oauth.js';
import crypto from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { sql, withChange, type ChangeContext, type Tx } from './db.js';
import { config, modulAktiv } from './config.js';
import { hasPermission } from './permissions.js';
import { FUNKTION_AUS, funktionAusText, rechtAbgeschaltet } from './funktionsschalter.js';
import { compareSync as bcryptVergleich } from './vendor/bcryptjs/index.js';
import { cookieSicher, Zaehler } from './sicherheit.js';

export const SESSION_COOKIE = 'portal_sid';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  mustChangePassword: boolean;
  /** Zwei-Faktor-Pflicht über eine Rolle (core.roles.zwei_faktor_pflicht), aber noch nicht eingerichtet */
  zweiFaktorFehlt?: boolean;
  roles: string[];
  permissions: Set<string>;
  /** gesetzt, wenn die Anfrage mit einem API-Schlüssel kommt */
  apiKey?: { id: string; module: string; name: string };
  /** gesetzt beim Claude-Zugriff über OAuth (oauth.ts): Freigabe je Funktion und Art */
  oauth?: { zugriffId: number; rechte: Rechte; client: string };
  /** Weltenwandler: Benutzername dessen, der tatsächlich angemeldet ist (nur wenn er gerade als ein anderer arbeitet) */
  echterBenutzer?: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
    /** Hash des Sitzungs-Tokens (nur Anmeldung per Oberfläche) – Inhaber von Sperren */
    sitzung: string | null;
    /** Recht, mit dem requireAuth() die Anfrage zugelassen hat – für die Nutzungsstatistik je Funktion (statistik.ts) */
    funktion?: string;
  }
}

export const hashPassword = (pw: string) => hash(pw, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
/** übernommene Kennwörter (bcrypt $2y$ aus EP3) werden ebenfalls geprüft und beim nächsten Anmelden auf argon2 umgestellt */
export const istAltesHashformat = (h: string) => /^\$2[abxy]?\$\d\d\$/.test(h);
export const verifyPassword = async (h: string, pw: string): Promise<boolean> => {
  if (istAltesHashformat(h)) { try { return bcryptVergleich(pw, h); } catch { return false; } }
  return verify(h, pw).catch(() => false);
};

export function validatePassword(pw: string): string | null {
  if (pw.length < 10) return 'Das Passwort muss mindestens 10 Zeichen lang sein.';
  return null;
}

export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export async function createSession(req: FastifyRequest, reply: FastifyReply, userId: string, o: { zweifaktor?: boolean } = {}): Promise<void> {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + config.sessionHours * 3600_000);
  await sql`insert into core.sessions (token_hash, user_id, expires_at, ip, user_agent, zweifaktor)
            values (${sha256(token)}, ${userId}, ${expires}, ${req.ip}, ${req.headers['user-agent'] ?? null}, ${o.zweifaktor ?? false})`;
  await sql`delete from core.sessions where expires_at < now()`;
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    // SECURE_COOKIES mit Ausnahme fürs Heimnetz (direkt per http, ohne Proxy) – sicherheit.ts
    secure: cookieSicher({
      secureCookies: config.secureCookies, https: req.protocol === 'https', weitergeleitet: !!req.headers['x-forwarded-for'],
      verbindung: req.socket?.remoteAddress, heimnetz: config.heimnetz,
    }),
    expires,
  });
}

export async function destroySession(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const token = req.cookies[SESSION_COOKIE];
  if (token) {
    await sql`delete from core.sessions where token_hash = ${sha256(token)}`;
    await sql`delete from core.sperren where sitzung = ${sha256(token)}`;
  }
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}

export async function loadUser(userId: string): Promise<AuthUser | null> {
  const [u] = await sql`
    select id, username, display_name, email, must_change_password
      from core.users where id = ${userId} and active`;
  if (!u) return null;
  // Rollen, die heute in ihrem Deaktivierungszeitraum liegen, gewähren nichts (Zuordnung bleibt bestehen)
  const roles = await sql`
    select ur.role_id
      from core.user_roles ur join core.roles r on r.id = ur.role_id
     where ur.user_id = ${userId} and not core.rolle_inaktiv(r.inaktiv_von, r.inaktiv_bis)
     order by ur.role_id`;
  const perms = await sql`
    select distinct rp.permission
      from core.user_roles ur
      join core.roles r on r.id = ur.role_id
      join core.role_permissions rp on rp.role_id = ur.role_id
     where ur.user_id = ${userId} and not core.rolle_inaktiv(r.inaktiv_von, r.inaktiv_bis)`;
  // Zwei-Faktor-Pflicht je Rolle (optional, Standard aus – 22.12.2026): Rolle mit Pflicht, aber keine aktive Zwei-Faktor-Anmeldung
  const [zf] = await sql`
    select exists(select 1 from core.user_roles ur join core.roles r on r.id = ur.role_id
                   where ur.user_id = ${userId} and r.zwei_faktor_pflicht and not core.rolle_inaktiv(r.inaktiv_von, r.inaktiv_bis))
       and not exists(select 1 from core.zwei_faktor z where z.user_id = ${userId} and z.aktiv_seit is not null) as fehlt`;
  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    email: u.email,
    mustChangePassword: u.must_change_password,
    zweiFaktorFehlt: !!zf?.fehlt,
    roles: roles.map((r) => r.role_id as string),
    permissions: new Set(perms.map((p) => p.permission as string)),
  };
}

/**
 * Eingänge von außen ohne Sitzung und ohne CSRF-Header: POST auf /api/m/<modul>/…/webhook/<name>. Solche Routen dürfen keinem
 * mitgeschickten Inhalt trauen (der Absender ist nicht angemeldet) – sie nehmen ihn nur als Anstoß, z. B. den Stand einer
 * Zahlung beim Anbieter selbst abzufragen.
 */
export const WEBHOOK_PFAD = /^\/api\/m\/[a-z0-9_]+\/(?:[a-z0-9_-]+\/)*webhook\/[a-z0-9_-]+$/i;

/** Plugin: Sitzung auflösen, CSRF-Schutz, Hilfsfunktionen. */
export function registerAuth(app: FastifyInstance): void {
  app.decorateRequest('user', null);
  app.decorateRequest('sitzung', null);

  app.addHook('onRequest', async (req, reply) => {
    req.user = null;
    req.sitzung = null;
    if (!req.url.startsWith('/api/')) return;
    // Webhooks von Zahlungsanbietern (z. B. /api/m/tco/zahlung/webhook/sumup): ohne Sitzung und ohne CSRF-Header – sie lösen
    // nur eine Abfrage beim Anbieter aus und tragen selbst nichts ein (siehe WEBHOOK_PFAD)
    if (req.method === 'POST' && WEBHOOK_PFAD.test(req.url.split('?')[0])) return;

    // gemeinsamer MCP-Endpunkt (mcp.ts): prüft seine – ggf. mehreren – Schlüssel selbst über GET /api/key; ohne Cookie, kein CSRF-Risiko
    if (req.method === 'POST' && MCP_PORTAL_PFAD.test(req.url.split('?')[0])) return;

    // OAuth-Token und Registrierung (oauth.ts): Aufrufer ist Claude, nicht der Browser – ohne Sitzung, kein CSRF-Risiko
    if (req.method === 'POST' && OAUTH_OHNE_SITZUNG.test(req.url.split('?')[0])) return;

    // API-Schlüssel: kein Cookie, daher kein CSRF-Risiko; nur Modul-Schnittstellen
    const authz = req.headers.authorization;
    const bearer = authz ? /^bearer\s+(\S.*)$/i.exec(authz.trim()) : null;
    if (bearer && bearer[1].trim().startsWith(ACCESS_PRAEFIX)) return oauthAuth(req, reply, bearer[1].trim());
    if (bearer) return apiKeyAuth(req, reply, bearer[1].trim());
    // MCP-Endpunkt mit Schlüssel im Pfad (für Clients ohne eigene Kopfzeilen, server/src/mcp.ts)
    const mcp = !authz && req.method === 'POST' ? MCP_SCHLUESSEL_PFAD.exec(req.url.split('?')[0]) : null;
    if (mcp) return apiKeyAuth(req, reply, mcp[2]);
    // Schlüssel im falschen Header oder ohne „Bearer “ (z. B. falsch eingerichtete n8n-Zugangsdatei):
    // klar benennen statt als CSRF-Fehler abzuweisen
    if (authz || Object.values(req.headers).some((v) => typeof v === 'string' && /\bpk_[a-z0-9_]+_[A-Za-z0-9_-]{32,}/.test(v))) {
      return reply.code(401).send({
        message: 'API-Schlüssel bitte im Header „Authorization“ mit dem Wert „Bearer pk_…“ senden.',
      });
    }

    // CSRF: schreibende Aufrufe nur mit eigenem Header (kann eine fremde Seite nicht setzen)
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-portal-request'] !== '1') {
      return reply.code(403).send({ message: 'Ungültige Anfrage (CSRF-Schutz).' });
    }

    const token = req.cookies[SESSION_COOKIE];
    if (!token) return;
    const hash = sha256(token);
    const [s] = await sql`select s.user_id, o.username as ursprung,
                                 (s.zuletzt_aktiv < now() - make_interval(mins => ${await inaktivMinuten()})) as abgelaufen,
                                 (s.zuletzt_aktiv < now() - interval '1 minute') as auffrischen
                            from core.sessions s left join core.users o on o.id = s.ursprung_user_id and s.ursprung_user_id <> s.user_id
                           where s.token_hash = ${hash} and s.expires_at > now()`;
    if (!s) return;
    // Abmeldung bei Inaktivität (Administration → System → Sicherheit): Nur Bedienung zählt – die Oberfläche schickt
    // „x-portal-aktiv: 1“, wenn in den letzten zwei Minuten jemand geklickt oder getippt hat; Abfragen im Hintergrund nicht.
    if ((await inaktivMinuten()) > 0 && s.abgelaufen) {
      await sql`delete from core.sessions where token_hash = ${hash}`;
      await sql`delete from core.sperren where sitzung = ${hash}`;
      const [u] = await sql`select username from core.users where id = ${s.user_id}`;
      await sql`insert into core.anmeldungen (konto, user_id, ip, user_agent, ergebnis)
                values (${String(u?.username ?? '').toLowerCase()}, ${s.user_id}, ${req.ip}, ${String(req.headers['user-agent'] ?? '').slice(0, 300) || null}, 'INAKTIV')`.catch(() => undefined);
      return;
    }
    if (s.auffrischen && req.headers['x-portal-aktiv'] === '1') await sql`update core.sessions set zuletzt_aktiv = now() where token_hash = ${hash}`;
    req.user = await loadUser(s.user_id);
    if (req.user) {
      req.sitzung = hash;
      if (s.ursprung) req.user.echterBenutzer = s.ursprung as string;
    }
  });
}

/** Abmeldung nach so vielen Minuten ohne Bedienung; 0 = aus (Einstellung „sicherheit.inaktiv_minuten“, 30 s zwischengespeichert) */
let inaktivCache: { wert: number; bis: number } | null = null;
export async function inaktivMinuten(): Promise<number> {
  if (inaktivCache && inaktivCache.bis > Date.now()) return inaktivCache.wert;
  const [r] = await sql`select value from core.settings where key = 'sicherheit.inaktiv_minuten'`;
  const n = Number(r?.value ?? 0);
  inaktivCache = { wert: Number.isFinite(n) && n > 0 ? Math.round(n) : 0, bis: Date.now() + 30_000 };
  return inaktivCache.wert;
}
export const inaktivCacheLeeren = () => { inaktivCache = null; };

/**
 * API-Schlüssel für die Basis (Modul „core“, 09.12.2026): Nur wenige Kernschnittstellen sind per Schlüssel erreichbar – zurzeit der
 * Massenupload für Hilfe und Neuigkeiten (Skript auf dem eigenen Rechner). Welche Rechte vergeben werden dürfen, steht an der
 * Berechtigung selbst (permissions.ts, api: true); hier, unter welchen Pfaden sie wirken.
 */
export const KERN_API_PFADE = ['/api/hilfe/'];

const API_KEY_RE = /^pk_([a-z0-9_]+?)_[A-Za-z0-9_-]{32,}$/;
const keyFailures = new Zaehler(15 * 60_000);

async function apiKeyAuth(req: FastifyRequest, reply: FastifyReply, key: string) {
  if (keyFailures.voll(req.ip, 20)) {
    return reply.code(429).send({ message: 'Zu viele ungültige API-Schlüssel. Bitte später erneut versuchen.' });
  }
  const [k] = API_KEY_RE.test(key)
    ? await sql`select id, module, name, permissions from core.api_keys
                 where key_hash = ${sha256(key)} and active
                   and (expires_on is null or expires_on >= current_date)`
    : [];
  if (!k || (k.module !== 'core' && !modulAktiv(k.module))) {
    keyFailures.zaehlen(req.ip);
    return reply.code(401).send({ message: 'Ungültiger, gesperrter oder abgelaufener API-Schlüssel.' });
  }
  const path = req.url.split('?')[0];
  const erlaubt = k.module === 'core' ? KERN_API_PFADE.some((p) => path.startsWith(p)) : path.startsWith(`/api/m/${k.module}/`);
  if (path !== '/api/key' && !erlaubt) {
    return reply.code(403).send({ message: k.module === 'core' ? `Dieser API-Schlüssel gilt nur für ${KERN_API_PFADE.join(', ')}.`
      : `Dieser API-Schlüssel gilt nur für das Modul „${k.module}“.` });
  }
  // nur Berechtigungen des eigenen Moduls zählen
  const perms = (k.permissions as string[]).filter((p) => p.startsWith(`${k.module}.`));
  req.user = {
    id: '',
    username: `api:${k.name}`,
    displayName: `API-Schlüssel ${k.name}`,
    email: null,
    mustChangePassword: false,
    roles: [],
    permissions: new Set(perms),
    apiKey: { id: k.id, module: k.module, name: k.name },
  };
  await sql`update core.api_keys set last_used_at = now(), last_used_ip = ${req.ip}
             where id = ${k.id} and (last_used_at is null or last_used_at < now() - interval '1 minute')`;
}

/** Claude-Zugriff über OAuth (oauth.ts): Benutzer mit eingeschränkten Rechten, nur Modul-Schnittstellen */
async function oauthAuth(req: FastifyRequest, reply: FastifyReply, token: string) {
  if (keyFailures.voll(req.ip, 20)) return reply.code(429).send({ message: 'Zu viele ungültige Anmeldungen. Bitte später erneut versuchen.' });
  const u = await oauthBenutzer(token, req.ip);
  if (!u) {
    keyFailures.zaehlen(req.ip);
    return reply.code(401).header('www-authenticate', 'Bearer error="invalid_token"').send({ message: 'Zugriffstoken ungültig, abgelaufen oder entzogen.' });
  }
  const m = /^\/api\/m\/([a-z0-9_]+)\//.exec(req.url.split('?')[0]);
  if (!m || !modulAktiv(m[1])) return reply.code(403).send({ message: 'Der Claude-Zugriff gilt nur für die Schnittstellen der Module.' });
  req.user = u;
}

/** preHandler: angemeldet sein (und ggf. Berechtigung besitzen). */
export function requireAuth(permission?: string) {
  const pruefen = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user) return reply.code(401).send({ message: 'Nicht angemeldet.' });
    if (req.user.mustChangePassword && !req.url.startsWith('/api/auth/')) {
      return reply.code(403).send({ message: 'Bitte zuerst das Passwort ändern.', code: 'MUST_CHANGE_PASSWORD' });
    }
    // Zwei-Faktor-Pflicht über die Rolle: bis zur Einrichtung nur Anmeldung/Abmeldung und die Einrichtung selbst
    if (req.user.zweiFaktorFehlt && !req.user.apiKey && !req.url.startsWith('/api/auth/')) {
      return reply.code(403).send({ message: 'Für eine deiner Rollen ist die Zwei-Faktor-Anmeldung Pflicht – bitte zuerst einrichten.', code: 'ZWEI_FAKTOR_PFLICHT' });
    }
    // Funktionsschalter (#232, F1): abgeschaltet gilt für alle – eigene Meldung, damit die Oberfläche ihren Stand erneuert
    if (permission && rechtAbgeschaltet(permission)) return reply.code(403).send({ message: funktionAusText(), code: FUNKTION_AUS });
    if (permission && !hasPermission(req.user.permissions, permission)) {
      return reply.code(403).send({ message: `Keine Berechtigung (${permission}).` });
    }
    // Claude-Zugriff: zusätzlich die Freigabe je Funktion und Art (Anzeigen/Anlegen/Ändern/Löschen)
    if (req.user.oauth) {
      const nein = oauthErlaubt(req.user.oauth.rechte, req.method, permission);
      if (nein) return reply.code(403).send({ message: nein });
    }
    if (permission) req.funktion = permission;
  };
  // Recht an der Funktion merken – für die Liste der lesbaren Abfragen im MCP-Server (mcp.ts)
  return Object.assign(pruefen, { [RECHT_MARKE]: permission ?? '' });
}

/** Prüfung innerhalb eines Handlers, z. B. für Feldberechtigungen. */
export function can(req: FastifyRequest, permission: string): boolean {
  return !!req.user && hasPermission(req.user.permissions, permission);
}

/** Änderungskontext aus der Anfrage – für withChange(). */
export function changeCtx(req: FastifyRequest, extra: Partial<ChangeContext> = {}): ChangeContext {
  return {
    userId: req.user?.id || null, username: req.user?.username ?? 'anonym', sitzung: req.sitzung ?? null,
    echterBenutzer: req.user?.echterBenutzer ?? null, ...extra,
  };
}

/** Kurzform: Transaktion mit Änderungsbeleg im Namen des angemeldeten Benutzers. */
export function change<T>(req: FastifyRequest, fn: (tx: Tx) => Promise<T>, extra: Partial<ChangeContext> = {}) {
  return withChange(changeCtx(req, extra), fn);
}
