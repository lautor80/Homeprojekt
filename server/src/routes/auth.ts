import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sql, withChange, type Tx } from '../db.js';
import {
  createSession, destroySession, hashPassword, istAltesHashformat, requireAuth, validatePassword, verifyPassword, changeCtx,
} from '../auth.js';
import { getPublicSettings } from './settings.js';
import { vornameAusAnzeigename } from '../lib/name.js';
import { einstellungSchreiben, einstellungenLesen } from '../lib/benutzerEinstellungen.js';
import { loginErfassen } from './statistik.js';
import { activeModuleIds, activeModules } from '../modules.js';
import { schalterZustand } from '../funktionsschalter.js';
import { kennwortLinkSenden, tokenLesen } from '../kennwort.js';
import { proxyOhneVertrauen, Zaehler } from '../sicherheit.js';
import { fehlversucheAdresse, fehlversucheKonto, protokollAufraeumen, protokollieren } from '../anmeldeschutz.js';
import { config } from '../config.js';
import { anmeldecodePruefen, vorgangAnlegen, vorgangBeenden, vorgangLesen, zweiFaktorAktiv } from './zweifaktor.js';

// Schutz gegen Passwort-Raten: max. 10 Fehlversuche je Benutzer/IP und 30 je IP (über alle Benutzernamen – Durchprobieren
// vieler Konten mit einem Kennwort) in 15 Minuten. Bewusst keine Sperre je Konto über alle IPs: damit ließe sich jedes
// Konto von außen aussperren. Gezählt wird seit 22.12.2026 im Anmeldeprotokoll (anmeldeschutz.ts) – die Sperre übersteht
// einen Neustart, und jeder Versuch ist nachvollziehbar.
export const MAX_JE_KONTO = 10;
export const MAX_JE_IP = 30;
// „Passwort vergessen“: höchstens 10 Anfragen je IP und 3 je Konto in der Stunde
const vergessen = new Zaehler(60 * 60_000);
const vergessenZaehlen = (key: string, max: number): boolean => vergessen.zaehlen(key) <= max;

// Gibt es den Benutzer nicht, wird trotzdem ein Kennwort geprüft – sonst verriete die Antwortzeit, welche Konten es gibt
let proxyGemeldet = false;
let leerHash: Promise<string> | null = null;
const scheinPruefung = async (pw: string) => { await verifyPassword(await (leerHash ??= hashPassword('kein-konto-' + Math.random())), pw); return false; };

async function anmeldungAbschliessen(req: FastifyRequest, reply: FastifyReply, userId: string, konto: string, art: 'OK' | 'NOTFALLCODE', zweifaktor: boolean) {
  await sql`update core.users set last_login_at = now() where id = ${userId}`;
  await createSession(req, reply, userId, { zweifaktor });
  await protokollieren(req, { konto, userId, ergebnis: art, info: zweifaktor ? 'mit zweitem Faktor' : null });
  await protokollAufraeumen().catch((e) => req.log.warn(e, 'Anmeldeprotokoll aufräumen'));
  await loginErfassen(userId).catch((e) => req.log.warn(e, 'Nutzungsstatistik'));
}

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/login', async (req, reply) => {
    const body = z.object({ username: z.string().min(1).max(200), password: z.string().min(1).max(1000) }).parse(req.body);
    const konto = body.username.trim().toLowerCase();
    // hinter einem Proxy ohne TRUST_PROXY haben alle Besucher dieselbe Adresse: dann keine Sperre je IP (träfe alle)
    const ipZaehlt = !proxyOhneVertrauen(config.trustProxy, req.headers);
    if (!ipZaehlt && !proxyGemeldet) {
      proxyGemeldet = true;
      req.log.warn('Anfragen kommen über einen Reverse Proxy, aber TRUST_PROXY ist nicht gesetzt – Sperren gelten für alle Besucher gemeinsam. Bitte TRUST_PROXY=auto setzen.');
    }
    if ((await fehlversucheKonto(konto, req.ip)) >= MAX_JE_KONTO || (ipZaehlt && (await fehlversucheAdresse(req.ip, 'kennwort')) >= MAX_JE_IP)) {
      await protokollieren(req, { konto, ergebnis: 'GESPERRT' });
      return reply.code(429).send({ message: 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.' });
    }

    // Benutzername oder (eindeutige) E-Mail-Adresse
    let [u] = await sql`select id, username, password_hash, active from core.users where lower(username) = lower(${body.username})`;
    if (!u && body.username.includes('@')) {
      const treffer = await sql`select id, username, password_hash, active from core.users where lower(email) = lower(${body.username.trim()}) and active`;
      if (treffer.length === 1) u = treffer[0];
    }
    const ok = u && u.active ? await verifyPassword(u.password_hash, body.password) : await scheinPruefung(body.password);
    if (!ok) {
      await protokollieren(req, { konto, userId: u?.id ?? null, ergebnis: u ? 'FALSCH' : 'UNBEKANNT', info: u && !u.active ? 'Konto inaktiv' : null });
      if (ipZaehlt && (await fehlversucheAdresse(req.ip, 'kennwort')) === MAX_JE_IP) req.log.warn({ ip: req.ip }, 'Anmeldung: viele Fehlversuche von einer Adresse – gesperrt für 15 Minuten');
      return reply.code(401).send({ message: 'Benutzername oder Passwort falsch.' });
    }
    // übernommenes EP3-Kennwort: jetzt im aktuellen Verfahren speichern
    if (istAltesHashformat(u.password_hash)) await sql`update core.users set password_hash = ${await hashPassword(body.password)} where id = ${u.id}`;
    // Zwei-Faktor-Anmeldung eingerichtet: erst nach dem Code aus der App (bzw. einem Notfallcode) gibt es eine Sitzung
    if (await zweiFaktorAktiv(u.id)) return { zweiterFaktor: true, vorgang: vorgangAnlegen(u.id) };
    await anmeldungAbschliessen(req, reply, u.id, konto, 'OK', false);
    return { ok: true };
  });

  /** Anmeldung, Schritt 2 (nur mit Zwei-Faktor-Anmeldung): Code aus der App oder Notfallcode */
  app.post('/api/auth/login/code', async (req, reply) => {
    const b = z.object({ vorgang: z.string().min(10).max(100), code: z.string().trim().min(1).max(20) }).parse(req.body);
    const ipZaehlt = !proxyOhneVertrauen(config.trustProxy, req.headers);
    if (ipZaehlt && (await fehlversucheAdresse(req.ip, 'code')) >= MAX_JE_IP) {
      return reply.code(429).send({ message: 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.' });
    }
    const userId = vorgangLesen(b.vorgang);
    if (!userId) return reply.code(401).send({ message: 'Die Anmeldung ist abgelaufen oder es gab zu viele Fehlversuche. Bitte erneut mit Kennwort anmelden.', code: 'NEU_ANMELDEN' });
    const [u] = await sql`select username from core.users where id = ${userId}`;
    const konto = String(u?.username ?? '').toLowerCase();
    const art = await anmeldecodePruefen(userId, b.code);
    if (!art) {
      await protokollieren(req, { konto, userId, ergebnis: 'CODE_FALSCH' });
      return reply.code(401).send({ message: 'Der Code stimmt nicht.' });
    }
    vorgangBeenden(b.vorgang);
    await anmeldungAbschliessen(req, reply, userId, konto, art === 'notfall' ? 'NOTFALLCODE' : 'OK', true);
    if (art === 'notfall') req.log.info({ user: userId }, 'Anmeldung mit Notfallcode');
    return { ok: true, notfallcode: art === 'notfall' };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    if (req.user && !req.user.apiKey) await protokollieren(req, { konto: req.user.username, userId: req.user.id, ergebnis: 'ABMELDUNG' });
    await destroySession(req, reply);
    return { ok: true };
  });

  /** Alles, was die Oberfläche nach dem Login braucht. */
  app.get('/api/auth/me', { preHandler: requireAuth() }, async (req) => {
    const u = req.user!;
    // Vorname für die Begrüßung: aus einem Modul (Mitglied, Hallenkunde), sonst aus dem Anzeigenamen („Laub, Torsten“ → Torsten)
    let vorname: string | null = null;
    for (const m of activeModules()) {
      if (vorname || !m.vorname) continue;
      vorname = await m.vorname(u.id).catch(() => null);
    }
    return {
      user: {
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        vorname: vorname || vornameAusAnzeigename(u.displayName),
        email: u.email,
        mustChangePassword: u.mustChangePassword,
        roles: u.roles,
        // Zwei-Faktor-Pflicht der Rolle noch offen: Die Oberfläche zeigt nur die Einrichtung (wie beim Pflicht-Kennwortwechsel)
        zweiFaktorPflicht: !!u.zweiFaktorFehlt,
      },
      // persönliche Einstellungen (#646) – gelten auf allen Geräten
      einstellungen: u.apiKey ? null : await einstellungenLesen(u.id),
      permissions: [...u.permissions],
      // Funktionsschalter (#232, F1): was für alle abgeschaltet ist – Rechte und Knoten (Apps, Funktionen)
      // dazu Apps, die nur außerhalb ihres Zeitraums aus sind – die Seite nennt dann, ab wann es sie wieder gibt
      aus: { rechte: [...schalterZustand().rechte], ids: [...schalterZustand().ids], zeitraum: Object.fromEntries(schalterZustand().ausserhalb ?? []) },
      modules: activeModuleIds(),
      settings: await getPublicSettings(),
      // aktive Version: Uhrzeit und Kennung des Commits, aus dem das laufende Image gebaut wurde (leer bei lokalem Start)
      version: { zeit: process.env.PORTAL_VERSION_ZEIT || null, sha: (process.env.PORTAL_VERSION_SHA || '').slice(0, 7) || null },
    };
  });

  /** persönliche Einstellung speichern (#646) – Schlüssel und Werte prüft lib/benutzerEinstellungen.ts */
  app.put('/api/auth/einstellungen/:schluessel', { preHandler: requireAuth() }, async (req, reply) => {
    if (req.user!.apiKey) return reply.code(403).send({ message: 'Persönliche Einstellungen gibt es nur für angemeldete Benutzer.' });
    const { schluessel } = req.params as { schluessel: string };
    const b = z.object({ wert: z.unknown() }).parse(req.body);
    return { wert: await einstellungSchreiben(req.user!.id, schluessel, b.wert) };
  });

  /**
   * Passwort vergessen: Link zum Zurücksetzen an die hinterlegte E-Mail. Die Antwort ist immer gleich – ob es das
   * Konto gibt, verrät sie nicht.
   */
  app.post('/api/auth/passwort-vergessen', async (req, reply) => {
    const { konto } = z.object({ konto: z.string().trim().min(1).max(120) }).parse(req.body);
    const antwort = { text: 'Falls zu diesen Angaben ein Zugang mit E-Mail-Adresse besteht, erhalten Sie in Kürze eine E-Mail mit einem Link zum Zurücksetzen des Kennworts. Bitte prüfen Sie auch den Spam-Ordner.' };
    if (!vergessenZaehlen(`ip|${req.ip}`, 10)) return reply.code(429).send({ message: 'Zu viele Anfragen. Bitte später erneut versuchen.' });
    if (!vergessenZaehlen(`konto|${konto.toLowerCase()}`, 3)) return antwort;
    let [u] = await sql`select id from core.users where lower(username) = lower(${konto}) and active`;
    if (!u && konto.includes('@')) {
      const t = await sql`select id from core.users where lower(email) = lower(${konto}) and active`;
      if (t.length === 1) u = t[0];
    }
    if (u) {
      try {
        await kennwortLinkSenden(sql as unknown as Tx, u.id, 'RESET', req.ip);
        req.log.info({ user: u.id }, 'Link zum Zurücksetzen des Kennworts gesendet');
      } catch (e) { req.log.warn({ user: u.id, err: (e as Error).message }, 'Passwort vergessen: kein Link gesendet'); }
    }
    return antwort;
  });

  /** Einmal-Link prüfen (Anzeige der Seite „Kennwort festlegen“) */
  app.get('/api/auth/kennwort-link', async (req) => {
    const { token } = z.object({ token: z.string().max(100) }).parse(req.query);
    const t = await tokenLesen(sql as unknown as Tx, token);
    return t ? { gueltig: true, zweck: t.zweck, username: t.username } : { gueltig: false };
  });

  /** Kennwort über den Einmal-Link setzen: Link wird verbraucht, alle Sitzungen des Benutzers enden */
  app.post('/api/auth/kennwort-setzen', async (req, reply) => {
    const b = z.object({ token: z.string().max(100), passwort: z.string().max(200) }).parse(req.body);
    if (!vergessenZaehlen(`setzen|${req.ip}`, 20)) return reply.code(429).send({ message: 'Zu viele Versuche. Bitte später erneut versuchen.' });
    const t = await tokenLesen(sql as unknown as Tx, b.token);
    if (!t) return reply.code(400).send({ message: 'Der Link ist ungültig oder abgelaufen. Bitte fordern Sie über „Passwort vergessen“ einen neuen an.' });
    const err = validatePassword(b.passwort);
    if (err) return reply.code(400).send({ message: err });
    const h = await hashPassword(b.passwort);
    await withChange({ userId: t.user_id, username: t.username, action: t.zweck === 'RESET' ? 'PASSWORT_VERGESSEN' : 'PASSWORT_FESTLEGEN' }, async (tx) => {
      const r = await tx`update core.password_tokens set verwendet_am = now() where id = ${t.id} and verwendet_am is null returning id`;
      if (!r.length) throw new Error('Link bereits verwendet');
      await tx`update core.users set password_hash = ${h}, must_change_password = false where id = ${t.user_id}`;
      await tx`delete from core.password_tokens where user_id = ${t.user_id} and verwendet_am is null`;
      await tx`delete from core.sessions where user_id = ${t.user_id}`;
    });
    return { text: 'Ihr Kennwort ist gespeichert. Sie können sich jetzt anmelden.', username: t.username };
  });

  app.post('/api/auth/password', { preHandler: requireAuth() }, async (req, reply) => {
    const body = z.object({ current: z.string(), next: z.string() }).parse(req.body);
    const [u] = await sql`select password_hash from core.users where id = ${req.user!.id}`;
    if (!(await verifyPassword(u.password_hash, body.current))) {
      return reply.code(400).send({ message: 'Das aktuelle Passwort ist falsch.' });
    }
    const err = validatePassword(body.next);
    if (err) return reply.code(400).send({ message: err });
    const h = await hashPassword(body.next);
    // alle anderen Sitzungen des Benutzers enden (anderes Gerät, evtl. fremder Zugriff) – diese bleibt angemeldet
    await withChange(changeCtx(req, { action: 'PASSWORT_AENDERN' }), async (tx) => {
      await tx`update core.users set password_hash = ${h}, must_change_password = false where id = ${req.user!.id}`;
      const weg = await tx`delete from core.sessions where user_id = ${req.user!.id} and token_hash <> ${req.sitzung ?? ''} returning token_hash`;
      if (weg.length) await tx`delete from core.sperren where sitzung = any(${weg.map((s) => s.token_hash as string)})`;
    });
    return { ok: true };
  });
}
