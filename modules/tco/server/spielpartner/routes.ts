import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { funktionAktiv } from '../../../../server/src/funktionsschalter.js';
import { mailVerfuegbar } from '../../../../server/src/lib/mail.js';
import { pushAnBenutzer, pushStill } from '../../../../server/src/lib/push.js';
import { F_SP_EXTERN, F_SP_PRUEFUNG } from '../funktionen.js';
import { kontaktLesen, mailSenden } from '../kommunikation.js';
import { jetzt } from '../platz/logik.js';
import { PUSH } from '../push.js';
import { DB, vereinLesen } from '../verein.js';
import {
  anfrage, gesuchAendern, gesuchAnlegen, gesuchZurueck, tagFuerGesuch, profilLesen, profilSichern, spielerLesen, uebersicht, verfuegbarLesen, werLesen, zusageAnlegen,
  zusageBeantworten, zusageZurueck, type Nachricht, type Schalter, type Wer,
} from './logik.js';
import { darfOrt, minuten, terminFehler } from './regeln.js';

/**
 * Mein Bereich → Spielpartner finden: Gesuche aufgeben und darauf zusagen, Spielerprofile mit Wochenzeiten.
 *
 *  - Halle: Mitglieder und externe Hallennutzer (Funktion „Hallennutzer ohne Mitgliedschaft“, abschaltbar);
 *    Freiplatz und „Ort egal“: nur Mitglieder untereinander. Jugendliche und Erwachsene ohne Einschränkung.
 *  - Beim Aufgeben eines Gesuchs mit festem Termin wird geprüft, ob noch ein Platz frei ist und ob der Zeitraum zu den
 *    Einstellungen der Plätze passt – Buchungszeiten, Raster, Dauer, Vorlauf (Funktion „Platzprüfung“, abschaltbar). Es entsteht KEINE Reservierung – gebucht wird nach der Zusage in „Platz buchen“.
 *  - Eigene Gesuche lassen sich ändern (abschaltbar): Ändern sich Termin, Ort oder Spielform, sind die Zusagen zurückgesetzt.
 *  - Benachrichtigung bei Zusage, Annahme, Ablehnung, Absage und Anfrage: Push aufs Handy (abwählbar unter
 *    „Benachrichtigungen“) und E-Mail.
 */
export const P_SP = { nutzen: 'tco.spielpartner:edit', verwalten: 'tco.spielpartner:verwalten' };

const id = z.object({ id: z.coerce.number().int().positive() });
const zeit = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Bitte eine Uhrzeit angeben.');
const tag = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Bitte ein Datum angeben.');
const ort = z.enum(['HALLE', 'FREI', 'EGAL']);
const lk = z.number().min(1).max(25).nullable().default(null);
const gesuch = z.object({
  spielform: z.enum(['EINZEL', 'DOPPEL', 'MIXED']),
  gesucht: z.number().int().min(1).max(3).optional(),
  datum: tag.nullable().default(null), von: zeit.nullable().default(null), bis: zeit.nullable().default(null),
  zeit_text: z.string().max(120).default(''),
  gueltig_bis: tag.nullable().default(null),
  ort, lk_von: lk, lk_bis: lk,
  nachricht: z.string().max(500).default(''),
  kontakt_zeigen: z.boolean().default(false),
}).refine((g) => !g.datum || (g.von && g.bis), 'Bitte Beginn und Ende angeben.');
const zusage = z.object({ nachricht: z.string().max(500).default(''), kontakt_zeigen: z.boolean().default(false) });
const profil = z.object({
  aktiv: z.boolean(), zeiten: z.array(z.string().regex(/^[1-7][VNA]$/)).max(21),
  einzel: z.boolean(), doppel: z.boolean(), halle: z.boolean(), frei: z.boolean(),
});

const schalter = (): Schalter => ({ extern: funktionAktiv(F_SP_EXTERN), pruefung: funktionAktiv(F_SP_PRUEFUNG) });

/** angemeldete Person; externe Hallennutzer nur, solange ihre Teilnahme eingeschaltet ist */
async function wer(req: FastifyRequest): Promise<Wer> {
  const w = await werLesen(DB, req.user?.id);
  if (!w.mitglied && !funktionAktiv(F_SP_EXTERN)) throw new BusinessError('„Spielpartner finden“ ist zurzeit den Vereinsmitgliedern vorbehalten.', 403);
  return w;
}

/** Push aufs Handy und E-Mail – nach der Transaktion; scheitert still (die Aktion selbst ist gesichert) */
async function benachrichtigen(liste: Nachricht[], von: string): Promise<void> {
  if (!liste.length) return;
  for (const n of liste) {
    pushStill(() => pushAnBenutzer([n.benutzerId], PUSH.spielpartner, { titel: n.betreff, text: n.text.split('\n')[0], pfad: '/tco/spielpartner' }));
  }
  try {
    if (!(await mailVerfuegbar())) return;
    const v = await vereinLesen(DB);
    for (const n of liste) {
      const k = await kontaktLesen(DB, n.adrnr);
      if (!k?.email) continue;
      await mailSenden(v, {
        modus: 'senden', anwendung: 'Spielpartner', objekt: n.adrnr, an: k.email, benutzer: von, anhaenge: [], persoenlich: false, betreff: n.betreff,
        text: `Hallo ${k.vorname || ''},\n\n${n.text}\n\nIm Vereinsportal: Mein Bereich → Spielpartner finden.\n\n${v.name}`,
      }).catch(() => null);
    }
  } catch { /* Benachrichtigung ist Beiwerk */ }
}

export async function spielpartnerRoutes(app: FastifyInstance) {
  const selbst = { preHandler: requireAuth(P_SP.nutzen) };
  const name = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';

  app.get('/spielpartner', selbst, async (req) => uebersicht(DB, await wer(req), schalter()));

  /** Tageskalender zum Aussuchen von Datum und Zeit: nur an diesem Tag buchbare Plätze, mit ihren Buchungszeiten und Einheiten */
  app.get('/spielpartner/tag', selbst, async (req) => {
    const q = z.object({ datum: tag }).parse(req.query);
    return tagFuerGesuch(DB, await wer(req), q.datum, schalter());
  });

  /** Ist zur gewünschten Zeit noch ein Platz frei? Reine Auskunft – reserviert nichts. */
  app.get('/spielpartner/verfuegbar', selbst, async (req) => {
    const q = z.object({ datum: tag, von: zeit, bis: zeit, ort }).parse(req.query);
    const w = await wer(req);
    if (!darfOrt(q.ort, w.mitglied, funktionAktiv(F_SP_EXTERN))) throw new BusinessError('Die Freiplätze sind den Mitgliedern vorbehalten.', 403);
    const j = jetzt();
    const fehler = terminFehler(q.datum, minuten(q.von), minuten(q.bis), j.datum, j.min);
    if (fehler) throw new BusinessError(fehler);
    if (!funktionAktiv(F_SP_PRUEFUNG)) return { frei: [], eigen: [], grund: null, text: '', geprueft: false };
    return { ...(await verfuegbarLesen(DB, w, q.datum, minuten(q.von), minuten(q.bis), q.ort)), geprueft: true };
  });

  app.post('/spielpartner/gesuche', selbst, async (req) => {
    const b = gesuch.parse(req.body);
    const w = await wer(req);
    return change(req, (tx) => gesuchAnlegen(tx, w, b, schalter()), { action: 'SP_GESUCH' });
  });

  /** eigenes Gesuch ändern (Funktion tco.spielpartner.aendern): Termin/Ort/Spielform neu → Zusagen zurückgesetzt */
  app.put('/spielpartner/gesuche/:id', selbst, async (req) => {
    const { id: n } = id.parse(req.params);
    const b = gesuch.parse(req.body);
    const w = await wer(req);
    const r = await change(req, (tx) => gesuchAendern(tx, w, n, b, schalter()), { action: 'SP_GESUCH_AENDERN' });
    await benachrichtigen(r.nachrichten, name(req));
    return { text: r.text };
  });

  /** zurückziehen (eigenes Gesuch) bzw. entfernen (Verwaltung) */
  app.delete('/spielpartner/gesuche/:id', selbst, async (req) => {
    const { id: n } = id.parse(req.params);
    const verwaltung = can(req, P_SP.verwalten);
    const w = verwaltung ? await werLesen(DB, req.user?.id).catch(() => null) : await wer(req);
    const r = await change(req, (tx) => gesuchZurueck(tx, w, n, verwaltung), { action: 'SP_GESUCH_ZURUECK' });
    await benachrichtigen(r.nachrichten, name(req));
    return { text: r.text };
  });

  app.post('/spielpartner/gesuche/:id/zusage', selbst, async (req) => {
    const { id: n } = id.parse(req.params);
    const b = zusage.parse(req.body ?? {});
    const w = await wer(req);
    const r = await change(req, (tx) => zusageAnlegen(tx, w, n, b, schalter()), { action: 'SP_ZUSAGE' });
    await benachrichtigen(r.nachrichten, name(req));
    return { text: r.text };
  });

  /** der Inserent nimmt an oder lehnt ab */
  app.post('/spielpartner/zusagen/:id/antwort', selbst, async (req) => {
    const { id: n } = id.parse(req.params);
    const b = z.object({ annehmen: z.boolean() }).parse(req.body);
    const w = await wer(req);
    const r = await change(req, (tx) => zusageBeantworten(tx, w, n, b.annehmen), { action: 'SP_ANTWORT' });
    await benachrichtigen(r.nachrichten, name(req));
    return { text: r.text };
  });

  /** eigene Zusage zurückziehen */
  app.delete('/spielpartner/zusagen/:id', selbst, async (req) => {
    const { id: n } = id.parse(req.params);
    const w = await wer(req);
    const r = await change(req, (tx) => zusageZurueck(tx, w, n), { action: 'SP_ZUSAGE_ZURUECK' });
    await benachrichtigen(r.nachrichten, name(req));
    return { text: r.text };
  });

  // ---------------------------------------------------------------- Spielerprofile (Funktion tco.spielpartner.profile)
  app.get('/spielpartner/profil', selbst, async (req) => {
    const w = await wer(req);
    const p = await profilLesen(DB, w);
    return { profil: p, spieler: await spielerLesen(DB, w, p, schalter()) };
  });
  app.put('/spielpartner/profil', selbst, async (req) => {
    const b = profil.parse(req.body);
    const w = await wer(req);
    return { text: await change(req, (tx) => profilSichern(tx, w, b), { action: 'SP_PROFIL' }) };
  });
  app.post('/spielpartner/spieler/:benutzer/anfrage', selbst, async (req) => {
    const { benutzer } = z.object({ benutzer: z.string().uuid() }).parse(req.params);
    const b = z.object({ nachricht: z.string().max(500).default('') }).parse(req.body ?? {});
    const w = await wer(req);
    const r = await change(req, (tx) => anfrage(tx, w, benutzer, b.nachricht, schalter()), { action: 'SP_ANFRAGE' });
    await benachrichtigen(r.nachrichten, name(req));
    return { text: r.text };
  });
}
