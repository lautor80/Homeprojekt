/**
 * Sicherheit (Sicherheitsprüfung 21.12.2026):
 *  - Benutzermenü „Meine Sitzungen“: eigene Anmeldungen auf allen Geräten sehen, einzelne oder alle anderen beenden,
 *    die letzten Anmeldungen und Fehlversuche am eigenen Konto
 *  - Administration → System → Sicherheit: Zwei-Faktor-Pflicht je Rolle, Abmeldung bei Inaktivität, Sicherheits-Check,
 *    Anmeldeprotokoll aller Benutzer
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sql } from '../db.js';
import { change, inaktivCacheLeeren, inaktivMinuten, requireAuth } from '../auth.js';
import { BusinessError } from '../errors.js';
import { config } from '../config.js';
import { ERGEBNIS_TEXT, protokollieren, type Ergebnis } from '../anmeldeschutz.js';
import { funktionAktiv } from '../funktionsschalter.js';
import { F_CSP, perHttps } from '../sicherheit.js';
import { verschluesselungStand } from '../geheimnis.js';

/** Kurzkennung einer Sitzung für die Oberfläche: Anfang des Hashes (der Hash selbst bleibt auf dem Server) */
const kennung = (hash: string) => hash.slice(0, 16);

/** Browser und Gerät aus dem User-Agent – grob, nur zum Wiedererkennen */
export function geraetText(ua: string | null | undefined): string {
  const u = ua ?? '';
  if (!u) return 'Unbekanntes Gerät';
  const browser = /Edg\//.test(u) ? 'Edge' : /OPR\//.test(u) ? 'Opera' : /Firefox\//.test(u) ? 'Firefox'
    : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : 'Browser';
  const system = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android'
    : /Windows/.test(u) ? 'Windows' : /Mac OS X|Macintosh/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : '';
  return system ? `${browser} auf ${system}` : browser;
}

function selbst(req: FastifyRequest): string {
  if (!req.user || req.user.apiKey || !req.sitzung) throw new BusinessError('Nur mit einer Anmeldung im Browser möglich.', 403);
  return req.user.id;
}

async function sitzungenVon(userId: string, eigene: string | null) {
  const rows = await sql`
    select token_hash, created_at, zuletzt_aktiv, expires_at, ip, user_agent, zweifaktor, ursprung_user_id is not null as gewechselt
      from core.sessions where user_id = ${userId} and expires_at > now() order by coalesce(zuletzt_aktiv, created_at) desc`;
  return rows.map((r) => ({
    id: kennung(r.token_hash as string), angemeldet: r.created_at, zuletztAktiv: r.zuletzt_aktiv ?? r.created_at, ablauf: r.expires_at,
    ip: r.ip as string | null, geraet: geraetText(r.user_agent as string | null), zweifaktor: !!r.zweifaktor,
    gewechselt: !!r.gewechselt, diese: r.token_hash === eigene,
  }));
}

async function sitzungenBeenden(userId: string, hashes: string[]) {
  if (!hashes.length) return 0;
  await sql`delete from core.sperren where sitzung = any(${hashes})`;
  const r = await sql`delete from core.sessions where user_id = ${userId} and token_hash = any(${hashes}) returning 1`;
  return r.length;
}

const anzahl = (n: number) => (n === 1 ? 'Ein Eintrag' : `${n} Einträge`);

/** Punkte des Sicherheits-Checks: ok, Hinweis oder Warnung, mit Text und was zu tun ist */
export interface Pruefpunkt { id: string; stufe: 'ok' | 'hinweis' | 'warnung'; titel: string; text: string; tun?: string }

export async function sicherheitsCheck(req: FastifyRequest): Promise<Pruefpunkt[]> {
  const p: Pruefpunkt[] = [];
  const https = perHttps(req);
  const ueberProxy = !!req.headers['x-forwarded-for'];

  // Cookie und Proxy
  if (config.secureCookies === false && https) {
    p.push({ id: 'cookie', stufe: 'warnung', titel: 'Sitzungs-Cookie ohne „nur über HTTPS“', text: 'Das Portal wird per HTTPS aufgerufen, das Sitzungs-Cookie ist aber nicht als „nur über HTTPS“ markiert (SECURE_COOKIES=false).', tun: 'Im Stack SECURE_COOKIES=true setzen (Vorgabe der aktuellen Stack-Dateien; Heimnetz per http bleibt über HEIMNETZ möglich) und den Stack neu bereitstellen.' });
  } else {
    p.push({ id: 'cookie', stufe: 'ok', titel: 'Sitzungs-Cookie', text: config.secureCookies ? `Nur über HTTPS (SECURE_COOKIES=true)${config.heimnetz.length ? '; direkt per http aus dem HEIMNETZ weiterhin möglich' : ''}.` : 'Aufruf ohne HTTPS – im Heimnetz in Ordnung.' });
  }
  if (config.trustProxy === false && ueberProxy) {
    p.push({ id: 'proxy', stufe: 'warnung', titel: 'Reverse Proxy ohne Vertrauen', text: 'Anfragen kommen über einen Proxy, das Portal vertraut ihm aber nicht (TRUST_PROXY=false). Alle Besucher haben dann dieselbe Adresse – die Sperre je Adresse wirkt nicht, das Anmeldeprotokoll zeigt die Adresse des Proxys.', tun: 'Im Stack TRUST_PROXY=true setzen (Vorgabe der aktuellen Stack-Dateien) und den Stack neu bereitstellen.' });
  } else {
    p.push({ id: 'proxy', stufe: 'ok', titel: 'Adresse der Besucher', text: ueberProxy ? `Über den Proxy erkannt – deine Adresse: ${req.ip}.` : `Direkter Aufruf – deine Adresse: ${req.ip}.` });
  }

  // Zwei-Faktor
  const admins = await sql`
    select u.username from core.users u
     where u.active and exists(select 1 from core.user_roles ur where ur.user_id = u.id and ur.role_id = 'ADMIN')
       and not exists(select 1 from core.zwei_faktor z where z.user_id = u.id and z.aktiv_seit is not null) order by u.username`;
  p.push(admins.length
    ? { id: 'admin2fa', stufe: 'warnung', titel: 'Administratoren ohne Zwei-Faktor-Anmeldung', text: `Ohne zweiten Faktor: ${admins.map((a) => a.username).join(', ')}. Wer deren Kennwort kennt, kann alles im Portal.`, tun: 'Unten bei der Rolle „Administrator“ die Zwei-Faktor-Pflicht einschalten – oder die Benutzer richten sie im Benutzermenü selbst ein.' }
    : { id: 'admin2fa', stufe: 'ok', titel: 'Administratoren', text: 'Alle aktiven Administratoren nutzen die Zwei-Faktor-Anmeldung.' });
  const [{ n: pflicht }] = await sql`select count(*)::int as n from core.roles where zwei_faktor_pflicht`;
  if (!pflicht) p.push({ id: 'pflicht', stufe: 'hinweis', titel: 'Keine Zwei-Faktor-Pflicht', text: 'Keine Rolle verlangt die Zwei-Faktor-Anmeldung – sie ist für alle freiwillig.', tun: 'Für Rollen mit weitreichenden Rechten (Administrator, Vorstand, Kassenwart) die Pflicht einschalten.' });

  // Sitzungen
  const inaktiv = await inaktivMinuten();
  p.push(inaktiv
    ? { id: 'inaktiv', stufe: 'ok', titel: 'Abmeldung bei Inaktivität', text: `Nach ${inaktiv} Minuten ohne Bedienung endet die Sitzung.` }
    : { id: 'inaktiv', stufe: 'hinweis', titel: 'Keine Abmeldung bei Inaktivität', text: `Eine Sitzung läuft fest ${config.sessionHours} Stunden, auch wenn niemand mehr am Gerät sitzt.`, tun: 'Unten eine Zeit eintragen, z. B. 60 Minuten. Für ein Tablet an der Theke ggf. ein eigenes Konto ohne weitere Rechte nutzen.' });
  if (config.sessionHours > 24) p.push({ id: 'dauer', stufe: 'hinweis', titel: 'Lange Sitzungen', text: `Eine Anmeldung gilt ${config.sessionHours} Stunden (SESSION_HOURS).`, tun: 'SESSION_HOURS auf 12 oder weniger setzen.' });

  // Zugangsdaten zu Fremdsystemen
  const v = await verschluesselungStand();
  p.push(!v.schluessel
    ? { id: 'geheimnisse', stufe: 'warnung', titel: 'Zugangsdaten unverschlüsselt', text: `${anzahl(v.klartext)} mit Zugangsdaten (Tokens, Passwörter, Schlüssel) ${v.klartext === 1 ? 'liegt' : 'liegen'} im Klartext in der Datenbank – und damit auch in jeder Sicherung.`, tun: 'Im Stack PORTAL_SCHLUESSEL setzen (32 zufällige Zeichen, z. B. „openssl rand -base64 32“), Stack neu bereitstellen und den Schlüssel getrennt von den Sicherungen aufbewahren. Das Portal verschlüsselt dann beim Start alles.' }
    : v.klartext
      ? { id: 'geheimnisse', stufe: 'warnung', titel: 'Zugangsdaten teilweise unverschlüsselt', text: `${anzahl(v.klartext)} mit Zugangsdaten ${v.klartext === 1 ? 'steht' : 'stehen'} noch im Klartext.`, tun: 'Portal neu starten – beim Start verschlüsselt es den Rest.' }
      : { id: 'geheimnisse', stufe: 'ok', titel: 'Zugangsdaten verschlüsselt', text: `${anzahl(v.verschluesselt)} mit Zugangsdaten ${v.verschluesselt === 1 ? 'liegt' : 'liegen'} verschlüsselt in der Datenbank (Schlüssel aus PORTAL_SCHLUESSEL).` });

  // Schutz der Oberfläche
  if (!config.csp || !funktionAktiv(F_CSP)) p.push({ id: 'csp', stufe: 'warnung', titel: 'Content-Security-Policy aus', text: 'Eingeschleuste Skripte würden im Browser ausgeführt.', tun: 'Administration → Einstellungen → Funktionen: „Content-Security-Policy“ einschalten.' });

  // API-Schlüssel ohne Ablauf
  const [{ n: offen }] = await sql`select count(*)::int as n from core.api_keys where active and expires_on is null`;
  if (offen) p.push({ id: 'apikeys', stufe: 'hinweis', titel: 'API-Schlüssel ohne Ablaufdatum', text: `${offen} aktive API-Schlüssel gelten unbegrenzt.`, tun: 'Administration → Schnittstellen → API-Schlüssel: Ablaufdatum setzen oder nicht mehr genutzte sperren.' });

  // Fehlversuche der letzten 24 Stunden
  const [{ n: fehl, adressen }] = await sql`select count(*)::int as n, count(distinct ip)::int as adressen from core.anmeldungen
                                            where ergebnis in ('FALSCH', 'UNBEKANNT', 'CODE_FALSCH', 'GESPERRT') and zeit > now() - interval '24 hours'`;
  p.push(fehl > 50
    ? { id: 'fehlversuche', stufe: 'warnung', titel: 'Viele Fehlversuche', text: `${fehl} fehlgeschlagene Anmeldungen von ${adressen} Adressen in den letzten 24 Stunden.`, tun: 'Im Anmeldeprotokoll unten nach Ergebnis „Kennwort falsch“ bzw. „Konto unbekannt“ filtern.' }
    : { id: 'fehlversuche', stufe: 'ok', titel: 'Fehlversuche', text: `${fehl} fehlgeschlagene Anmeldungen in den letzten 24 Stunden.` });

  return p;
}

const einstellungSchema = z.object({
  inaktivMinuten: z.number().int().min(0).max(24 * 60),
  pflichtRollen: z.array(z.string().max(100)).max(200),
});

export async function sicherheitRoutes(app: FastifyInstance) {
  // ---------------------------------------------------------------- eigene Sitzungen (Benutzermenü)
  app.get('/api/auth/sitzungen', { preHandler: requireAuth() }, async (req) => {
    const id = selbst(req);
    const anmeldungen = await sql`select zeit, ip, user_agent, ergebnis, info from core.anmeldungen
                                   where user_id = ${id} order by zeit desc limit 20`;
    return {
      sitzungen: await sitzungenVon(id, req.sitzung),
      anmeldungen: anmeldungen.map((a) => ({ zeit: a.zeit, ip: a.ip, geraet: geraetText(a.user_agent as string | null), ergebnis: a.ergebnis,
        text: ERGEBNIS_TEXT[a.ergebnis as Ergebnis] ?? a.ergebnis, info: a.info })),
      inaktivMinuten: await inaktivMinuten(),
    };
  });

  /** eine andere eigene Sitzung beenden */
  app.delete('/api/auth/sitzungen/:id', { preHandler: requireAuth() }, async (req) => {
    const userId = selbst(req);
    const { id } = z.object({ id: z.string().regex(/^[0-9a-f]{16}$/) }).parse(req.params);
    const treffer = (await sql`select token_hash from core.sessions where user_id = ${userId} and left(token_hash, 16) = ${id}`).map((r) => r.token_hash as string);
    if (!treffer.length) throw new BusinessError('Diese Sitzung gibt es nicht mehr.', 404);
    if (treffer.includes(req.sitzung!)) throw new BusinessError('Die eigene Sitzung beendest du mit „Abmelden“.');
    await sitzungenBeenden(userId, treffer);
    return { text: 'Die Sitzung ist beendet – das Gerät muss sich neu anmelden.' };
  });

  /** überall abmelden: alle anderen eigenen Sitzungen beenden */
  app.post('/api/auth/sitzungen/abmelden', { preHandler: requireAuth() }, async (req) => {
    const userId = selbst(req);
    const andere = (await sql`select token_hash from core.sessions where user_id = ${userId} and token_hash <> ${req.sitzung}`).map((r) => r.token_hash as string);
    const n = await sitzungenBeenden(userId, andere);
    await protokollieren(req, { konto: req.user!.username, userId, ergebnis: 'UEBERALL_ABGEMELDET', info: `${n} Sitzungen beendet` });
    return { text: n ? `${n === 1 ? 'Eine Sitzung' : `${n} Sitzungen`} auf anderen Geräten beendet.` : 'Es gab keine Sitzung auf anderen Geräten.' };
  });

  // ---------------------------------------------------------------- Administration → System → Sicherheit
  app.get('/api/admin/sicherheit', { preHandler: requireAuth('core.sicherheit:display') }, async (req) => {
    const rollen = await sql`
      select r.id, r.name, r.zwei_faktor_pflicht as pflicht,
             count(distinct u.id) filter (where u.active)::int as benutzer,
             count(distinct u.id) filter (where u.active and z.user_id is null)::int as ohne
        from core.roles r
        left join core.user_roles ur on ur.role_id = r.id
        left join core.users u on u.id = ur.user_id
        left join core.zwei_faktor z on z.user_id = u.id and z.aktiv_seit is not null
       where r.id <> 'WELTENWANDLER'
       group by r.id, r.name, r.zwei_faktor_pflicht order by r.name`;
    return {
      check: await sicherheitsCheck(req),
      inaktivMinuten: await inaktivMinuten(),
      sitzungStunden: config.sessionHours,
      rollen: rollen.map((r) => ({ id: r.id, name: r.name, pflicht: !!r.pflicht, benutzer: r.benutzer, ohne: r.ohne })),
    };
  });

  app.put('/api/admin/sicherheit', { preHandler: requireAuth('core.sicherheit:edit') }, async (req) => {
    const b = einstellungSchema.parse(req.body);
    await change(req, async (tx) => {
      await tx`insert into core.settings (key, value) values ('sicherheit.inaktiv_minuten', ${tx.json(b.inaktivMinuten)})
               on conflict (key) do update set value = excluded.value`;
      await tx`update core.roles set zwei_faktor_pflicht = (id = any(${b.pflichtRollen})) where zwei_faktor_pflicht <> (id = any(${b.pflichtRollen}))`;
    }, { action: 'SICHERHEIT_EINSTELLEN' });
    inaktivCacheLeeren();
    return { text: 'Gespeichert.' };
  });

  /** Anmeldeprotokoll aller Benutzer (neueste zuerst, höchstens 1000 Einträge) */
  app.get('/api/admin/anmeldungen', { preHandler: requireAuth('core.sicherheit:display') }, async (req) => {
    const q = z.object({
      tage: z.coerce.number().int().min(1).max(365).default(30),
      ergebnis: z.string().max(40).optional(),
      suche: z.string().trim().max(100).optional(),
    }).parse(req.query);
    const muster = q.suche ? `%${q.suche.toLowerCase()}%` : null;
    const rows = await sql`
      select a.id::text, a.zeit, a.konto, u.display_name as name, a.ip, a.user_agent, a.ergebnis, a.info
        from core.anmeldungen a left join core.users u on u.id = a.user_id
       where a.zeit > now() - make_interval(days => ${q.tage})
         and (${q.ergebnis ?? null}::text is null or a.ergebnis = ${q.ergebnis ?? null})
         and (${muster}::text is null or a.konto like ${muster} or lower(coalesce(u.display_name, '')) like ${muster} or a.ip like ${muster})
       order by a.zeit desc limit 1000`;
    return rows.map((r) => ({ id: r.id, zeit: r.zeit, konto: r.konto, name: r.name ?? null, ip: r.ip, geraet: geraetText(r.user_agent as string | null),
      ergebnis: r.ergebnis, text: ERGEBNIS_TEXT[r.ergebnis as Ergebnis] ?? r.ergebnis, info: r.info }));
  });

  /** Sitzungen eines Benutzers (Administration) ansehen und beenden */
  app.get('/api/admin/users/:id/sitzungen', { preHandler: requireAuth('core.sicherheit:display') }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    return sitzungenVon(id, req.sitzung);
  });
  app.post('/api/admin/users/:id/sitzungen/beenden', { preHandler: requireAuth('core.sicherheit:edit') }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const alle = (await sql`select token_hash from core.sessions where user_id = ${id} and token_hash <> ${req.sitzung ?? ''}`).map((r) => r.token_hash as string);
    const n = await sitzungenBeenden(id, alle);
    const [u] = await sql`select username from core.users where id = ${id}`;
    if (u) await protokollieren(req, { konto: u.username as string, userId: id, ergebnis: 'UEBERALL_ABGEMELDET', info: `durch ${req.user!.username}: ${n} Sitzungen beendet` });
    return { text: n ? `${n === 1 ? 'Eine Sitzung' : `${n} Sitzungen`} beendet.` : 'Der Benutzer war nirgends angemeldet.' };
  });
}
