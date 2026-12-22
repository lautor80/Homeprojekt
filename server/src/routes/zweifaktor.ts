import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import QRCode from 'qrcode';
import { z } from 'zod';
import { sql, type Tx } from '../db.js';
import { change, requireAuth, verifyPassword } from '../auth.js';
import { BusinessError } from '../errors.js';
import { entschluesseln, verschluesseln } from '../geheimnis.js';
import { getPublicSettings } from './settings.js';
import { hauptadminSchutz } from './admin.js';
import {
  codePruefen, istNotfallcode, neuesGeheimnis, notfallcodeHash, notfallcodes, otpauthLink,
} from '../zweifaktor.js';

/**
 * Zwei-Faktor-Anmeldung (Entscheidung 08.12.2026: freiwillig für alle Benutzer). Jeder richtet sie im Benutzermenü selbst
 * ein: QR-Code mit der Authenticator-App scannen, mit einem Code bestätigen, Notfallcodes notieren. Danach fragt die
 * Anmeldung nach dem Kennwort zusätzlich nach dem Code (routes/auth.ts). Wer Telefon und Notfallcodes verloren hat,
 * dem setzt ein Administrator die Zwei-Faktor-Anmeldung zurück (Benutzer → Zwei-Faktor zurücksetzen).
 */

/** verlangt eine aktive Rolle des Benutzers die Zwei-Faktor-Anmeldung? (Administration → System → Sicherheit) */
export async function rollePflicht(userId: string): Promise<boolean> {
  const [r] = await sql`select exists(select 1 from core.user_roles ur join core.roles r on r.id = ur.role_id
                         where ur.user_id = ${userId} and r.zweifaktor_pflicht and not core.rolle_inaktiv(r.inaktiv_von, r.inaktiv_bis)) as p`;
  return !!r?.p;
}

/** ist für den Benutzer eingerichtet und bestätigt? */
export async function zweiFaktorAktiv(userId: string): Promise<boolean> {
  const [r] = await sql`select 1 from core.zwei_faktor where user_id = ${userId} and aktiv_seit is not null`;
  return !!r;
}

/**
 * Code bei der Anmeldung prüfen: 6 Ziffern aus der App oder ein Notfallcode (xxxx-xxxx, einmal verwendbar).
 * Der Zeitschritt eines App-Codes wird gemerkt – derselbe Code gilt nur einmal.
 */
export async function anmeldecodePruefen(userId: string, eingabe: string, jetztMs = Date.now()): Promise<'app' | 'notfall' | null> {
  if (istNotfallcode(eingabe)) {
    const r = await sql`update core.zwei_faktor_codes set verwendet_am = now()
                         where user_id = ${userId} and code_hash = ${notfallcodeHash(eingabe)} and verwendet_am is null returning 1`;
    return r.length ? 'notfall' : null;
  }
  const [z] = await sql`select totp_secret, letzter_schritt::text from core.zwei_faktor where user_id = ${userId} and aktiv_seit is not null`;
  if (!z) return null;
  const geheimnis = entschluesseln(z.totp_secret as string);
  if (!geheimnis) return null;
  const s = codePruefen(geheimnis, eingabe, jetztMs, Number(z.letzter_schritt));
  if (s === null) return null;
  const r = await sql`update core.zwei_faktor set letzter_schritt = ${s} where user_id = ${userId} and letzter_schritt < ${s} returning 1`;
  return r.length ? 'app' : null;
}

async function codesNeu(tx: Tx, userId: string): Promise<string[]> {
  const codes = notfallcodes();
  await tx`delete from core.zwei_faktor_codes where user_id = ${userId}`;
  for (const c of codes) await tx`insert into core.zwei_faktor_codes (user_id, code_hash) values (${userId}, ${notfallcodeHash(c)})`;
  return codes;
}

function selbst(req: FastifyRequest): string {
  const u = req.user!;
  if (u.apiKey) throw new BusinessError('Mit einem API-Schlüssel nicht möglich.', 403);
  return u.id;
}

async function kennwortPruefen(userId: string, passwort: string) {
  const [u] = await sql`select password_hash from core.users where id = ${userId}`;
  if (!u || !(await verifyPassword(u.password_hash as string, passwort))) throw new BusinessError('Das Kennwort ist falsch.');
}

export async function zweiFaktorRoutes(app: FastifyInstance) {
  const angemeldet = { preHandler: requireAuth() };

  /** Stand für den eigenen Benutzer */
  app.get('/api/auth/zwei-faktor', angemeldet, async (req) => {
    const id = selbst(req);
    const [z] = await sql`select aktiv_seit from core.zwei_faktor where user_id = ${id}`;
    const [{ n }] = await sql`select count(*)::int as n from core.zwei_faktor_codes where user_id = ${id} and verwendet_am is null`;
    return { aktiv: !!z?.aktiv_seit, seit: z?.aktiv_seit ?? null, notfallcodes: z?.aktiv_seit ? n : 0 };
  });

  /** Einrichten, Schritt 1: neues Geheimnis (noch nicht aktiv) mit QR-Code für die App */
  app.post('/api/auth/zwei-faktor/einrichten', angemeldet, async (req) => {
    const id = selbst(req);
    const [z] = await sql`select aktiv_seit from core.zwei_faktor where user_id = ${id}`;
    if (z?.aktiv_seit) throw new BusinessError('Die Zwei-Faktor-Anmeldung ist bereits eingerichtet.');
    const geheimnis = neuesGeheimnis();
    await change(req, (tx) => tx`insert into core.zwei_faktor (user_id, totp_secret) values (${id}, ${verschluesseln(geheimnis)})
                                    on conflict (user_id) do update set totp_secret = excluded.totp_secret, letzter_schritt = 0`,
      { action: 'ZWEI_FAKTOR_EINRICHTEN' });
    const verein = String((await getPublicSettings())['org.name'] ?? '') || 'Portal';
    const link = otpauthLink(geheimnis, verein, req.user!.username);
    return { geheimnis, link, qr: await QRCode.toDataURL(link, { margin: 1, width: 220 }) };
  });

  /** Einrichten, Schritt 2: mit einem Code aus der App bestätigen – erst dann gilt sie; Antwort mit den Notfallcodes */
  app.post('/api/auth/zwei-faktor/aktivieren', angemeldet, async (req) => {
    const id = selbst(req);
    const { code } = z.object({ code: z.string().trim().max(20) }).parse(req.body);
    const [zf] = await sql`select totp_secret, aktiv_seit from core.zwei_faktor where user_id = ${id}`;
    if (!zf) throw new BusinessError('Bitte zuerst „Einrichten“ wählen.');
    if (zf.aktiv_seit) throw new BusinessError('Die Zwei-Faktor-Anmeldung ist bereits eingerichtet.');
    const geheimnis = entschluesseln(zf.totp_secret as string);
    if (!geheimnis) throw new BusinessError('Die Einrichtung lässt sich nicht lesen (Schlüssel geändert?). Bitte „Abbrechen“ und neu einrichten.');
    const s = codePruefen(geheimnis, code, Date.now());
    if (s === null) throw new BusinessError('Der Code stimmt nicht. Bitte den aktuellen Code aus der App eingeben (die Uhr des Telefons muss stimmen).');
    const codes = await change(req, async (tx) => {
      await tx`update core.zwei_faktor set aktiv_seit = now(), letzter_schritt = ${s} where user_id = ${id}`;
      // diese Sitzung hat den zweiten Faktor gerade bewiesen (Zwei-Faktor-Pflicht der Rolle ist damit erfüllt)
      if (req.sitzung) await tx`update core.sessions set zweifaktor = true where token_hash = ${req.sitzung}`;
      return codesNeu(tx, id);
    }, { action: 'ZWEI_FAKTOR_EIN' });
    return { text: 'Die Zwei-Faktor-Anmeldung ist eingerichtet.', notfallcodes: codes };
  });

  /** neue Notfallcodes (die alten verfallen) – mit Kennwort */
  app.post('/api/auth/zwei-faktor/notfallcodes', angemeldet, async (req) => {
    const id = selbst(req);
    const { passwort } = z.object({ passwort: z.string().max(1000) }).parse(req.body);
    await kennwortPruefen(id, passwort);
    if (!(await zweiFaktorAktiv(id))) throw new BusinessError('Die Zwei-Faktor-Anmeldung ist nicht eingerichtet.');
    const codes = await change(req, (tx) => codesNeu(tx, id), { action: 'ZWEI_FAKTOR_NOTFALLCODES' });
    return { text: 'Neue Notfallcodes erstellt – die bisherigen gelten nicht mehr.', notfallcodes: codes };
  });

  /** abschalten – mit Kennwort */
  app.post('/api/auth/zwei-faktor/abschalten', angemeldet, async (req) => {
    const id = selbst(req);
    const { passwort } = z.object({ passwort: z.string().max(1000) }).parse(req.body);
    await kennwortPruefen(id, passwort);
    if (await rollePflicht(id)) throw new BusinessError('Deine Rolle verlangt die Zwei-Faktor-Anmeldung – abschalten geht nicht. Neue Notfallcodes oder ein neues Telefon: „Neue Notfallcodes“ bzw. Administrator fragen.');
    await change(req, async (tx) => {
      await tx`delete from core.zwei_faktor_codes where user_id = ${id}`;
      await tx`delete from core.zwei_faktor where user_id = ${id}`;
    }, { action: 'ZWEI_FAKTOR_AUS' });
    return { text: 'Die Zwei-Faktor-Anmeldung ist abgeschaltet.' };
  });

  /** Administrator: zurücksetzen (Telefon und Notfallcodes verloren); der Benutzer kann sie danach neu einrichten */
  app.post('/api/admin/users/:id/zwei-faktor/zuruecksetzen', { preHandler: requireAuth('core.users:edit') }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const r = await change(req, async (tx) => {
      await hauptadminSchutz(tx, req, id);
      await tx`delete from core.zwei_faktor_codes where user_id = ${id}`;
      return tx`delete from core.zwei_faktor where user_id = ${id} returning 1`;
    }, { action: 'ZWEI_FAKTOR_ZURUECKSETZEN', reason: 'durch Administrator' });
    if (!r.length) throw new BusinessError('Für diesen Benutzer ist keine Zwei-Faktor-Anmeldung eingerichtet.');
    // laufende Sitzungen des Benutzers bleiben – er hat sich mit dem zweiten Faktor angemeldet
    return { text: 'Zwei-Faktor-Anmeldung zurückgesetzt. Der Benutzer meldet sich jetzt nur mit dem Kennwort an.' };
  });
}

/** Anmeldevorgang zwischen Kennwort und Code (im Speicher, 5 Minuten, höchstens 5 Versuche) */
const VORGANG_MS = 5 * 60_000;
const vorgaenge = new Map<string, { userId: string; bis: number; versuche: number }>();
export function vorgangAnlegen(userId: string, jetzt = Date.now()): string {
  for (const [k, v] of vorgaenge) if (v.bis < jetzt) vorgaenge.delete(k);
  if (vorgaenge.size > 10_000) vorgaenge.delete(vorgaenge.keys().next().value!);
  const token = crypto.randomBytes(24).toString('base64url');
  vorgaenge.set(token, { userId, bis: jetzt + VORGANG_MS, versuche: 0 });
  return token;
}
/** Vorgang zum Token: null = unbekannt oder abgelaufen; zählt einen Versuch, nach 5 Versuchen verfällt er */
export function vorgangLesen(token: string, jetzt = Date.now()): string | null {
  const v = vorgaenge.get(token);
  if (!v || v.bis < jetzt || v.versuche >= 5) { vorgaenge.delete(token); return null; }
  v.versuche++;
  return v.userId;
}
export const vorgangBeenden = (token: string) => { vorgaenge.delete(token); };
