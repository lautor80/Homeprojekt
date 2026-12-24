/**
 * Claude-Zugriff über OAuth 2.1 (Konzept docs/portal/konzept-sicherheit-und-claude-zugriff.md, Abschnitt 2 und 3; Entscheidung 21.12.2026).
 *
 * Ablauf wie von MCP vorgesehen (Autorisierung nach der Spezifikation 2025-06-18):
 *  1. Claude ruft /api/mcp ohne Anmeldung auf → 401 mit „WWW-Authenticate: Bearer resource_metadata=…“.
 *  2. Claude liest /.well-known/oauth-protected-resource und /.well-known/oauth-authorization-server,
 *     registriert sich dynamisch (POST /api/oauth/register) und öffnet /api/oauth/authorize (PKCE S256 Pflicht).
 *  3. Das Portal merkt sich die Anfrage und leitet auf die Freigabeseite /oauth/freigabe der Oberfläche. Dort meldet sich der
 *     Benutzer normal an (Kennwort, ggf. Zwei-Faktor) und hakt je Funktion Anzeigen / Anlegen / Ändern / Löschen an.
 *  4. Code → POST /api/oauth/token → Zugriffstoken (1 Stunde) und Erneuerungstoken (90 Tage, wird bei jeder Erneuerung getauscht).
 *
 * Sicherheit:
 *  - Tokens, Codes nur als SHA-256-Hash in der Datenbank. Code 5 Minuten, einmalig.
 *  - Verbinden darf nur, wer das Recht core.claude:verbinden hat (Torsten 23.12.2026: Mitglieder vorerst nicht; anfangs nur Rollen mit „*“).
 *    Geprüft bei der Freigabe, beim Ausstellen der Tokens und bei jedem Aufruf – Recht weg heißt Verbindung sofort wirkungslos.
 *  - Ein Token kann nie mehr als der Benutzer: dessen Rollen (bei jedem Aufruf frisch geladen), eingeschränkt auf die Freigabe.
 *  - Freigabe je Funktion (Berechtigungsobjekt, z. B. tco.zahlungslauf) und Art: GET = Anzeigen, POST = Anlegen, PUT/PATCH = Ändern,
 *    DELETE = Löschen. Geprüft in requireAuth() (auth.ts). Routen ohne Recht nur lesend. Nur Modul-Schnittstellen (/api/m/…).
 *  - Der Zugriff gilt als Maschine (req.user.apiKey gesetzt): Vier-Augen-Prinzip im Zahlungslauf immer, Freigeben nie.
 *  - Entziehen unter Administration → Schnittstellen → Claude-Zugriff wirkt sofort.
 *  - Rechte nachträglich ändern (22.12.2026): dieselbe Auswahl wie bei der Freigabe, erweitern und einschränken – nie über das hinaus,
 *    was der Besitzer selbst hat. Eigene Zugriffe jeder, fremde mit core.apikeys:edit. Wirkt sofort auch für schon
 *    ausgestellte Tokens (die Freigabe wird bei jedem Aufruf frisch gelesen). Änderungsbeleg OAUTH_RECHTE.
 */
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { change, loadUser, requireAuth, sha256, type AuthUser } from './auth.js';
import { sql } from './db.js';
import { modulAktiv } from './config.js';
// modules.js erst bei Bedarf laden: auth.ts importiert diese Datei, die Module importieren auth.ts (sonst Zyklus beim Start)
const modulListe = () => import('./modules.js');
import { hasPermission } from './permissions.js';
import { Zaehler } from './sicherheit.js';

export type Art = 'anzeigen' | 'anlegen' | 'aendern' | 'loeschen';
export const ARTEN: Art[] = ['anzeigen', 'anlegen', 'aendern', 'loeschen'];
export type Rechte = Record<string, Art[]>;

export const ACCESS_PRAEFIX = 'po_';
const REFRESH_PRAEFIX = 'pr_';
const ACCESS_SEKUNDEN = 3600;
const REFRESH_TAGE = 90;
const CODE_SEKUNDEN = 300;
const ANFRAGE_MINUTEN = 15;
/** Pfad der Freigabeseite in der Oberfläche (App.tsx) */
export const FREIGABE_SEITE = '/oauth/freigabe';
/** Pfade ohne Sitzung und ohne CSRF-Header (Aufrufer ist Claude, nicht der Browser) */
export const OAUTH_OHNE_SITZUNG = /^\/api\/oauth\/(token|register)$/;

const zufall = (n = 32) => crypto.randomBytes(n).toString('base64url');
const fehlschlaege = new Zaehler(15 * 60_000);

/** HTTP-Methode → Art der Freigabe */
export function artDerMethode(methode: string): Art {
  switch (methode.toUpperCase()) {
    case 'GET': case 'HEAD': return 'anzeigen';
    case 'POST': return 'anlegen';
    case 'PUT': case 'PATCH': return 'aendern';
    case 'DELETE': return 'loeschen';
    default: return 'aendern';
  }
}

/** Recht, Claude mit dem eigenen Benutzer zu verbinden (permissions.ts) */
export const RECHT_VERBINDEN = 'core.claude:verbinden';
const OHNE_RECHT = 'Dein Benutzer darf Claude nicht mit dem Portal verbinden. Dafür braucht eine deiner Rollen das Recht „Claude verbinden“ – bitte wende dich an die Administration.';

export const objektVon = (recht: string) => recht.split(':')[0];

/**
 * Wirksame Rechte eines OAuth-Zugriffs: nur Rechte der freigegebenen Objekte, und nur so weit der Benutzer sie selbst hat.
 * „*“ (Administrator) bzw. „objekt:*“ des Benutzers wird zu „objekt:*“ der freigegebenen Objekte.
 */
export function wirksameRechte(benutzer: Set<string>, rechte: Rechte): Set<string> {
  const out = new Set<string>();
  for (const [objekt, arten] of Object.entries(rechte)) {
    if (!arten.length) continue;
    if (benutzer.has('*') || benutzer.has(`${objekt}:*`)) { out.add(`${objekt}:*`); continue; }
    for (const p of benutzer) if (objektVon(p) === objekt) out.add(p);
  }
  return out;
}

/** Prüfung in requireAuth(): darf der OAuth-Zugriff diese Methode für dieses Recht? (null = ja, sonst Meldung) */
export function oauthErlaubt(rechte: Rechte, methode: string, recht: string | undefined): string | null {
  const art = artDerMethode(methode);
  if (!recht) return art === 'anzeigen' ? null : 'Über den Claude-Zugriff sind hier nur lesende Aufrufe erlaubt.';
  const arten = rechte[objektVon(recht)] ?? [];
  if (arten.includes(art)) return null;
  const text = { anzeigen: 'Anzeigen', anlegen: 'Anlegen', aendern: 'Ändern', loeschen: 'Löschen' }[art];
  return `Für diese Funktion (${objektVon(recht)}) ist „${text}“ im Claude-Zugriff nicht freigegeben.`;
}

/** Benutzer zu einem Zugriffstoken (oder null) – Aufruf aus auth.ts */
export async function oauthBenutzer(token: string, ip: string): Promise<AuthUser | null> {
  if (!token.startsWith(ACCESS_PRAEFIX)) return null;
  const [t] = await sql`
    select z.id, z.user_id, z.rechte, c.name as client
      from core.oauth_tokens t join core.oauth_zugriffe z on z.id = t.zugriff_id join core.oauth_clients c on c.client_id = z.client_id
     where t.token_hash = ${sha256(token)} and t.art = 'access' and t.ablauf > now() and z.widerrufen_am is null`;
  if (!t) return null;
  const u = await loadUser(t.user_id as string);
  if (!u || !hasPermission(u.permissions, RECHT_VERBINDEN)) return null;
  const rechte = t.rechte as Rechte;
  await sql`update core.oauth_zugriffe set zuletzt_am = now(), zuletzt_ip = ${ip}
             where id = ${t.id} and (zuletzt_am is null or zuletzt_am < now() - interval '1 minute')`;
  return {
    ...u,
    permissions: wirksameRechte(u.permissions, rechte),
    apiKey: { id: `oauth:${t.id}`, module: '*', name: String(t.client) },
    oauth: { zugriffId: Number(t.id), rechte, client: String(t.client) },
    // Änderungsbeleg: „über Claude im Auftrag von kim“ (Spalte echter_benutzer, Migration 038)
    echterBenutzer: `über ${String(t.client)}`,
  };
}

/** öffentliche Adresse des Portals aus der Anfrage (hinter dem Reverse Proxy über X-Forwarded-*, siehe trustProxy) */
export function basisUrl(req: FastifyRequest): string {
  return `${req.protocol}://${req.host}`;
}

export function metadatenRessource(req: FastifyRequest) {
  const b = basisUrl(req);
  return { resource: `${b}/api/mcp`, authorization_servers: [b], bearer_methods_supported: ['header'], resource_name: 'Portal (Claude-Zugriff)' };
}

export function metadatenServer(req: FastifyRequest) {
  const b = basisUrl(req);
  return {
    issuer: b,
    authorization_endpoint: `${b}/api/oauth/authorize`,
    token_endpoint: `${b}/api/oauth/token`,
    registration_endpoint: `${b}/api/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['portal'],
  };
}

/** erlaubte Rücksprungadressen: https, oder http nur auf dem eigenen Rechner (Claude Code, MCP-Inspector) */
export function rueckspungErlaubt(uri: string): boolean {
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  } catch { return false; }
}

/** Funktionen, die der Benutzer freigeben kann: je Modul → Bereich → App die Objekte und welche Arten es dort gibt */
export async function funktionenFuer(benutzer: Set<string>) {
  const { permissionCatalog } = await modulListe();
  const out: { modul: string; modulName: string; bereich: string; app: string; objekte: string[]; arten: Art[] }[] = [];
  for (const g of permissionCatalog()) {
    if (g.module === 'core' || !modulAktiv(g.module)) continue;
    for (const a of g.areas) {
      for (const app of a.apps) {
        const eigene = app.permissions.filter((p) => hasPermission(benutzer, p.id));
        if (!eigene.length) continue;
        out.push({ modul: g.module, modulName: g.name, bereich: a.name, app: app.name, objekte: [...new Set(eigene.map((p) => objektVon(p.id)))], arten: ARTEN });
      }
    }
  }
  return out;
}

/**
 * Eingabe der Rechteauswahl bereinigen: nur Objekte aus „erlaubt“, leere Einträge weg, Anzeigen ist Voraussetzung jeder anderen Art.
 */
export function rechteBereinigen(eingabe: Record<string, string[]>, erlaubt: Set<string>): Rechte {
  const rechte: Rechte = {};
  for (const [objekt, arten] of Object.entries(eingabe)) {
    if (!erlaubt.has(objekt) || !arten.length) continue;
    rechte[objekt] = ARTEN.filter((x) => x === 'anzeigen' || arten.includes(x));
  }
  return rechte;
}

/** gleiche Freigabe? (Reihenfolge egal) */
export function gleicheRechte(a: Rechte, b: Rechte): boolean {
  const norm = (r: Rechte) => JSON.stringify(Object.keys(r).sort().map((o) => [o, ARTEN.filter((x) => r[o].includes(x))]));
  return norm(a) === norm(b);
}

const rechteSchema = z.record(z.string(), z.array(z.enum(['anzeigen', 'anlegen', 'aendern', 'loeschen'])));

const oauthFehler = (reply: FastifyReply, code: number, error: string, beschreibung: string) =>
  reply.code(code).header('cache-control', 'no-store').send({ error, error_description: beschreibung });

export function oauthRoutes(app: FastifyInstance, aktiv: boolean) {
  // Formular-Daten für den Token-Endpunkt (application/x-www-form-urlencoded, so schickt es jeder OAuth-Client)
  if (!app.hasContentTypeParser('application/x-www-form-urlencoded')) {
    app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 64 * 1024 }, (_req, body, done) => {
      done(null, Object.fromEntries(new URLSearchParams(String(body))));
    });
  }
  const aus = (reply: FastifyReply) => reply.code(404).send({ message: 'Claude-Zugriff ist abgeschaltet (MCP=false).' });

  // ---------------------------------------------------------------- Metadaten (RFC 9728, RFC 8414)
  for (const p of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/api/mcp']) {
    app.get(p, async (req, reply) => (aktiv ? metadatenRessource(req) : aus(reply)));
  }
  for (const p of ['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration']) {
    app.get(p, async (req, reply) => (aktiv ? metadatenServer(req) : aus(reply)));
  }

  // ---------------------------------------------------------------- dynamische Registrierung (RFC 7591)
  app.post('/api/oauth/register', async (req, reply) => {
    if (!aktiv) return aus(reply);
    if (fehlschlaege.voll(req.ip, 30)) return oauthFehler(reply, 429, 'slow_down', 'Zu viele Anfragen.');
    const b = (req.body ?? {}) as { client_name?: unknown; redirect_uris?: unknown };
    const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.map(String).slice(0, 10) : [];
    if (!uris.length || !uris.every(rueckspungErlaubt)) {
      fehlschlaege.zaehlen(req.ip);
      return oauthFehler(reply, 400, 'invalid_redirect_uri', 'Rücksprungadressen müssen https sein (http nur für localhost).');
    }
    const name = String(b.client_name ?? 'Claude').replace(/[\u0000-\u001f]/g, '').slice(0, 100) || 'Claude';
    const clientId = `pc_${zufall(18)}`;
    await sql`insert into core.oauth_clients (client_id, name, redirect_uris, erstellt_ip) values (${clientId}, ${name}, ${uris}, ${req.ip})`;
    await sql`delete from core.oauth_clients c where c.erstellt_am < now() - interval '30 days'
                and not exists (select 1 from core.oauth_zugriffe z where z.client_id = c.client_id)`;
    return reply.code(201).send({
      client_id: clientId, client_name: name, redirect_uris: uris, token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
    });
  });

  // ---------------------------------------------------------------- Anmeldung anstoßen → Freigabeseite
  app.get('/api/oauth/authorize', async (req, reply) => {
    if (!aktiv) return aus(reply);
    const q = req.query as Record<string, string | undefined>;
    const [c] = q.client_id ? await sql`select client_id, redirect_uris from core.oauth_clients where client_id = ${q.client_id}` : [];
    // ohne gültigen Client bzw. Rücksprung NICHT umleiten (offene Weiterleitung) – Meldung im Browser
    if (!c) return reply.code(400).type('text/plain; charset=utf-8').send('Unbekannter Client. Bitte den Konnektor in Claude neu verbinden.');
    const ruecksprung = q.redirect_uri ?? ((c.redirect_uris as string[]).length === 1 ? (c.redirect_uris as string[])[0] : '');
    if (!(c.redirect_uris as string[]).includes(ruecksprung)) {
      return reply.code(400).type('text/plain; charset=utf-8').send('Die Rücksprungadresse ist für diesen Client nicht registriert.');
    }
    const zurueck = (error: string, text: string) => {
      const u = new URL(ruecksprung);
      u.searchParams.set('error', error);
      u.searchParams.set('error_description', text);
      if (q.state) u.searchParams.set('state', q.state);
      return reply.redirect(u.toString());
    };
    if (q.response_type !== 'code') return zurueck('unsupported_response_type', 'Nur response_type=code.');
    if (!q.code_challenge || q.code_challenge_method !== 'S256') return zurueck('invalid_request', 'PKCE mit S256 ist Pflicht.');
    const id = zufall(24);
    await sql`delete from core.oauth_anfragen where erstellt_am < now() - make_interval(mins => ${ANFRAGE_MINUTEN})`;
    await sql`insert into core.oauth_anfragen (id, client_id, redirect_uri, state, code_challenge, resource)
              values (${id}, ${c.client_id}, ${ruecksprung}, ${q.state ?? null}, ${q.code_challenge.slice(0, 200)}, ${q.resource?.slice(0, 500) ?? null})`;
    return reply.redirect(`${FREIGABE_SEITE}?anfrage=${encodeURIComponent(id)}`);
  });

  async function anfrageLesen(id: string) {
    const [a] = await sql`select a.*, c.name as client from core.oauth_anfragen a join core.oauth_clients c on c.client_id = a.client_id
                           where a.id = ${id} and a.erstellt_am > now() - make_interval(mins => ${ANFRAGE_MINUTEN})`;
    return a ?? null;
  }

  /** Freigabeseite: was möchte wer, welche Funktionen kann ich freigeben, was hatte ich beim letzten Mal freigegeben */
  app.get('/api/oauth/anfrage/:id', { preHandler: requireAuth() }, async (req, reply) => {
    if (!aktiv) return aus(reply);
    if (req.user!.apiKey) return reply.code(403).send({ message: 'Nur in einer Anmeldung mit Kennwort.' });
    const a = await anfrageLesen((req.params as { id: string }).id);
    if (!a) return reply.code(404).send({ message: 'Die Anfrage ist abgelaufen. Bitte in Claude erneut verbinden.' });
    if (!hasPermission(req.user!.permissions, RECHT_VERBINDEN)) return reply.code(403).send({ message: OHNE_RECHT });
    const [vorher] = await sql`select z.rechte from core.oauth_zugriffe z join core.oauth_clients c on c.client_id = z.client_id
                                where z.user_id = ${req.user!.id} and c.name = ${a.client} order by z.id desc limit 1`;
    let host = '';
    try { host = new URL(a.redirect_uri as string).host; } catch { /* bleibt leer */ }
    return { client: a.client, ruecksprung: host, funktionen: await funktionenFuer(req.user!.permissions), vorher: (vorher?.rechte ?? null) as Rechte | null };
  });

  /** Freigeben (oder ablehnen) → Rücksprungadresse mit Code */
  app.post('/api/oauth/anfrage/:id', { preHandler: requireAuth() }, async (req, reply) => {
    if (!aktiv) return aus(reply);
    if (req.user!.apiKey) return reply.code(403).send({ message: 'Nur in einer Anmeldung mit Kennwort.' });
    const b = z.object({ erlauben: z.boolean(), rechte: rechteSchema.default({}) }).parse(req.body);
    if (b.erlauben && !hasPermission(req.user!.permissions, RECHT_VERBINDEN)) return reply.code(403).send({ message: OHNE_RECHT });
    const id = (req.params as { id: string }).id;
    const a = await anfrageLesen(id);
    if (!a) return reply.code(404).send({ message: 'Die Anfrage ist abgelaufen. Bitte in Claude erneut verbinden.' });
    await sql`delete from core.oauth_anfragen where id = ${id}`;
    const u = new URL(a.redirect_uri as string);
    if (a.state) u.searchParams.set('state', a.state as string);
    if (!b.erlauben) {
      u.searchParams.set('error', 'access_denied');
      u.searchParams.set('error_description', 'Der Benutzer hat den Zugriff abgelehnt.');
      return { ruecksprung: u.toString() };
    }
    // nur Objekte, die der Benutzer selbst hat; leere Einträge weg; Anzeigen ist Voraussetzung jeder anderen Art
    const erlaubt = new Set((await funktionenFuer(req.user!.permissions)).flatMap((f) => f.objekte));
    const rechte = rechteBereinigen(b.rechte, erlaubt);
    if (!Object.keys(rechte).length) return reply.code(400).send({ message: 'Bitte mindestens eine Funktion freigeben – oder „Ablehnen“.' });
    const code = zufall();
    const [zg] = await sql`insert into core.oauth_zugriffe (client_id, user_id, rechte) values (${a.client_id}, ${req.user!.id}, ${sql.json(rechte as never)}) returning id`;
    await sql`insert into core.oauth_codes (code_hash, zugriff_id, redirect_uri, code_challenge, ablauf)
              values (${sha256(code)}, ${zg.id}, ${a.redirect_uri}, ${a.code_challenge}, now() + make_interval(secs => ${CODE_SEKUNDEN}))`;
    req.log.info({ oauth: { zugriff: zg.id, client: a.client, benutzer: req.user!.username, funktionen: Object.keys(rechte).length } }, 'Claude-Zugriff erteilt');
    u.searchParams.set('code', code);
    return { ruecksprung: u.toString() };
  });

  // ---------------------------------------------------------------- Token
  app.post('/api/oauth/token', async (req, reply) => {
    if (!aktiv) return aus(reply);
    if (fehlschlaege.voll(req.ip, 20)) return oauthFehler(reply, 429, 'slow_down', 'Zu viele ungültige Anfragen. Bitte später erneut versuchen.');
    const b = (req.body ?? {}) as Record<string, string | undefined>;
    const ungueltig = (text: string) => { fehlschlaege.zaehlen(req.ip); return oauthFehler(reply, 400, 'invalid_grant', text); };
    let zugriffId: number;
    if (b.grant_type === 'authorization_code') {
      if (!b.code || !b.code_verifier) return oauthFehler(reply, 400, 'invalid_request', 'code und code_verifier fehlen.');
      const [c] = await sql`delete from core.oauth_codes where code_hash = ${sha256(b.code)} returning zugriff_id, redirect_uri, code_challenge, ablauf > now() as gueltig`;
      if (!c || !c.gueltig) return ungueltig('Code ungültig oder abgelaufen.');
      const challenge = crypto.createHash('sha256').update(b.code_verifier).digest('base64url');
      if (challenge !== c.code_challenge) {
        await sql`update core.oauth_zugriffe set widerrufen_am = now(), widerrufen_von = 'PKCE-Prüfung' where id = ${c.zugriff_id}`;
        return ungueltig('code_verifier passt nicht.');
      }
      if (b.redirect_uri && b.redirect_uri !== c.redirect_uri) return ungueltig('redirect_uri passt nicht.');
      zugriffId = Number(c.zugriff_id);
    } else if (b.grant_type === 'refresh_token') {
      if (!b.refresh_token) return oauthFehler(reply, 400, 'invalid_request', 'refresh_token fehlt.');
      const [t] = await sql`delete from core.oauth_tokens where token_hash = ${sha256(b.refresh_token)} and art = 'refresh' returning zugriff_id, ablauf > now() as gueltig`;
      if (!t || !t.gueltig) return ungueltig('Erneuerungstoken ungültig oder abgelaufen.');
      zugriffId = Number(t.zugriff_id);
    } else {
      return oauthFehler(reply, 400, 'unsupported_grant_type', 'Nur authorization_code und refresh_token.');
    }
    const [zg] = await sql`select id, user_id from core.oauth_zugriffe where id = ${zugriffId} and widerrufen_am is null`;
    if (!zg) return ungueltig('Der Zugriff wurde entzogen.');
    // kein Fehlversuch im Sinne von Raten: nicht mitzählen (Claude ruft für alle Benutzer von denselben Adressen aus auf)
    const besitzer = await loadUser(zg.user_id as string);
    if (!besitzer || !hasPermission(besitzer.permissions, RECHT_VERBINDEN)) return oauthFehler(reply, 400, 'invalid_grant', 'Der Benutzer hat das Recht „Claude verbinden“ nicht.');
    const access = `${ACCESS_PRAEFIX}${zufall()}`;
    const refresh = `${REFRESH_PRAEFIX}${zufall()}`;
    await sql`delete from core.oauth_tokens where ablauf < now()`;
    await sql`insert into core.oauth_tokens (token_hash, zugriff_id, art, ablauf) values
              (${sha256(access)}, ${zugriffId}, 'access', now() + make_interval(secs => ${ACCESS_SEKUNDEN})),
              (${sha256(refresh)}, ${zugriffId}, 'refresh', now() + make_interval(days => ${REFRESH_TAGE}))`;
    return reply.header('cache-control', 'no-store').send({
      access_token: access, token_type: 'Bearer', expires_in: ACCESS_SEKUNDEN, refresh_token: refresh, scope: 'portal',
    });
  });

  // ---------------------------------------------------------------- Verwaltung: erteilte Zugriffe
  /** eigene Zugriffe für jeden; mit core.apikeys:display alle */
  app.get('/api/oauth/zugriffe', { preHandler: requireAuth() }, async (req) => {
    const alle = hasPermission(req.user!.permissions, 'core.apikeys:display') && !req.user!.apiKey;
    const zeilen = await sql`
      select z.id, z.user_id, c.name as client, (z.user_id = ${req.user!.id || null}) as eigen, u.username, u.display_name, z.rechte, z.erstellt_am, z.zuletzt_am, z.zuletzt_ip, z.widerrufen_am, z.widerrufen_von
        from core.oauth_zugriffe z join core.oauth_clients c on c.client_id = z.client_id join core.users u on u.id = z.user_id
       where (${alle} or z.user_id = ${req.user!.id || null})
       order by (z.widerrufen_am is null) desc, coalesce(z.zuletzt_am, z.erstellt_am) desc limit 200`;
    const namen = new Map<string, string>();
    const { permissionCatalog } = await modulListe();
    const gruppen = permissionCatalog().filter((g) => g.module !== 'core' && modulAktiv(g.module));
    // Modulname nur, wenn mehrere Module aktiv sind (sonst steht in jeder Zeile „TC Oberthal · …“)
    for (const f of gruppen) {
      for (const a of f.areas) for (const app2 of a.apps) for (const p of app2.permissions) namen.set(objektVon(p.id), gruppen.length > 1 ? `${f.name} · ${app2.name}` : app2.name);
    }
    // aktive Zugriffe, deren Besitzer das Recht „Claude verbinden“ (nicht mehr) hat, sind wirkungslos – das soll man sehen
    const darf = new Map<string, boolean>();
    for (const id of new Set(zeilen.filter((x) => !x.widerrufen_am).map((x) => x.user_id as string))) {
      const u = await loadUser(id);
      darf.set(id, !!u && hasPermission(u.permissions, RECHT_VERBINDEN));
    }
    return { zeilen: zeilen.map(({ user_id, ...x }) => ({ ...x, ohne_recht: !x.widerrufen_am && !darf.get(user_id as string) })), namen: Object.fromEntries(namen), alle };
  });

  /**
   * Rechte eines erteilten Zugriffs nachträglich ändern: Auswahl wie auf der Freigabeseite, alles, was der Besitzer selbst hat.
   * Fremde Zugriffe mit core.apikeys:edit.
   */
  async function zugriffZumAendern(req: FastifyRequest, reply: FastifyReply) {
    if (req.user!.apiKey) { reply.code(403).send({ message: 'Nur in einer Anmeldung mit Kennwort.' }); return null; }
    const id = Number((req.params as { id: string }).id);
    const [zg] = await sql`select z.id, z.user_id, z.rechte, c.name as client, u.username, u.display_name
                             from core.oauth_zugriffe z join core.oauth_clients c on c.client_id = z.client_id join core.users u on u.id = z.user_id
                            where z.id = ${Number.isFinite(id) ? id : 0} and z.widerrufen_am is null`;
    const eigen = !!zg && zg.user_id === req.user!.id;
    if (!zg || (!eigen && !hasPermission(req.user!.permissions, 'core.apikeys:edit'))) {
      reply.code(404).send({ message: 'Zugriff nicht gefunden oder schon entzogen.' });
      return null;
    }
    // Auswahl: immer alles, was der Besitzer selbst darf (eigener Zugriff → meine Rechte, fremder → Rechte des Besitzers).
    // Torsten 22.12.2026: Administratoren (core.apikeys:edit) sollen fremde Zugriffe auch erweitern können – nie über den Besitzer hinaus.
    const besitzer = eigen ? req.user!.permissions : (await loadUser(zg.user_id as string))?.permissions ?? new Set<string>();
    const bisher = zg.rechte as Rechte;
    const funktionen = await funktionenFuer(besitzer);
    return { id: Number(zg.id), eigen, bisher, funktionen, client: String(zg.client), username: String(zg.username), anzeigename: String(zg.display_name) };
  }

  app.get('/api/oauth/zugriffe/:id/rechte', { preHandler: requireAuth() }, async (req, reply) => {
    const zg = await zugriffZumAendern(req, reply);
    if (!zg) return reply;
    return { client: zg.client, benutzer: `${zg.anzeigename} (${zg.username})`, eigen: zg.eigen, funktionen: zg.funktionen, rechte: zg.bisher };
  });

  app.put('/api/oauth/zugriffe/:id/rechte', { preHandler: requireAuth() }, async (req, reply) => {
    const b = z.object({ rechte: rechteSchema }).parse(req.body);
    const zg = await zugriffZumAendern(req, reply);
    if (!zg) return reply;
    const erlaubt = new Set(zg.funktionen.flatMap((f) => f.objekte));
    const rechte = rechteBereinigen(b.rechte, erlaubt);
    if (!Object.keys(rechte).length) {
      return reply.code(400).send({ message: 'Bitte mindestens eine Funktion freigeben – oder den Zugriff entziehen.' });
    }
    if (gleicheRechte(rechte, zg.bisher)) return { text: 'Keine Änderung.', rechte };
    await change(req, (tx) => tx`update core.oauth_zugriffe set rechte = ${tx.json(rechte as never)} where id = ${zg.id} and widerrufen_am is null`,
      { action: 'OAUTH_RECHTE' });
    req.log.info({ oauth: { zugriff: zg.id, client: zg.client, benutzer: zg.username, geaendert_von: req.user!.username, funktionen: Object.keys(rechte).length } }, 'Claude-Zugriff: Rechte geändert');
    return { text: 'Rechte geändert. Das gilt sofort, Claude muss sich nicht neu verbinden.', rechte };
  });

  app.post('/api/oauth/zugriffe/:id/entziehen', { preHandler: requireAuth() }, async (req, reply) => {
    if (req.user!.apiKey) return reply.code(403).send({ message: 'Nur in einer Anmeldung mit Kennwort.' });
    const id = Number((req.params as { id: string }).id);
    const alle = hasPermission(req.user!.permissions, 'core.apikeys:edit');
    const [z2] = await sql`update core.oauth_zugriffe set widerrufen_am = now(), widerrufen_von = ${req.user!.username}
                            where id = ${id} and widerrufen_am is null and (${alle} or user_id = ${req.user!.id})
                            returning id`;
    if (!z2) return reply.code(404).send({ message: 'Zugriff nicht gefunden oder schon entzogen.' });
    await sql`delete from core.oauth_tokens where zugriff_id = ${id}`;
    return { text: 'Zugriff entzogen. Claude muss sich neu verbinden.' };
  });
}

/** Module, auf die ein OAuth-Benutzer zugreift (für den MCP-Server): alle aktiven, für die er mindestens ein Recht freigegeben hat */
export async function oauthModule(u: AuthUser) {
  const { activeModules } = await modulListe();
  return activeModules().filter((m) => [...u.permissions].some((p) => p.startsWith(`${m.id}.`)));
}
