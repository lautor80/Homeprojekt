import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { Bremse } from '../../../../server/src/bremse.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { verbindungLesen } from '../../../../server/src/lib/verbindungen.js';
import { DB } from '../verein.js';
import { ichLesen } from '../platz/logik.js';
import { P_PLATZ } from '../platz/routes.js';
import { P_KAL } from '../kalender/routes.js';
import { P_GS } from '../gutschein/routes.js';
import { addTage, heute } from '../format.js';
import { ANBIETER_TEXT, PAYPAL_LIVE, VERBINDUNG, adapter, type Anbieter } from './anbieter.js';
import {
  ANBIETER, angebot, ausgabe, buchungenNachholen, cfgLesen, cfgSichern, erneutVerbuchen, klaerenVermerken, liste, meineLesen, pruefen, starten, zeileLesen, zugangDa, type Cfg,
} from './logik.js';
import { VORKASSE_TEXT, ZIEL_TEXT, type Ziel } from './regeln.js';
import { vorkasseBestaetigen, vorkassenListe } from '../platz/vorkasse.js';
import { csvSchreiben, sumupAbholen, uebersichtLesen } from './uebersicht.js';
import { istKunde, personKontakt } from './kontakt.js';
import { P_HALLE } from '../halle/routes.js';
import { P_GESPERRT, gesperrtPruefen } from '../mitglieder/logik.js';
import { klaerungErledigen, klaerungZuordnen, klaerungZuruecknehmen, vorgaengeLesen } from './vorgaenge.js';
import { MAX_JAHRE, auswertungLesen, bestandLesen } from './auswertung.js';

/**
 * Online-Zahlung (Echtzeit) über SumUp und PayPal.
 *
 *  - Mein Bereich: GET /zahlung/angebot (welche Anbieter je Ziel), POST /zahlung/start → Adresse der Bezahlseite,
 *    GET /zahlung/meine. Bezahlen darf nur, wer die App des Ziels nutzt: Hallenrechnung (Platz buchen), Teilnahmegebühr
 *    (Vereinskalender), Gutschein-Kauf (Meine Gutscheine). Die Person kommt allein aus der Anmeldung.
 *  - Öffentlich: GET /zahlung/zurueck/:token (Rücksprung vom Anbieter → Stand abfragen → Ergebnisseite /zahlung-ergebnis),
 *    GET /zahlung/ergebnis/:token (Stand für die Ergebnisseite, ohne persönliche Daten), POST /zahlung/webhook/sumup|paypal
 *    (nur Anstoß zur Abfrage beim Anbieter – der Inhalt zählt nicht).
 *  - Verwaltung (tco.onlinezahlung:display/admin): Übersicht, Stand jetzt prüfen, Klärung vermerken, Einstellungen.
 *  - App „Onlinezahlungen“ (seit 29.12.2026 eine App, Reiter Zahlungen und Auswertung): GET /zahlung/vorgaenge, POST /zahlung/klaerung/…
 *    (zahlung/vorgaenge.ts), GET /zahlung/kontakt/:adrnr (zahlung/kontakt.ts). Die beiden folgenden sind die bisherige Ansicht; /zahlung/auswertung nutzen beide.
 *  - App „Onlinezahlungen“ (tco.onlinezahlung:display): GET /zahlung/alle und /zahlung/alle.csv – gespeicherte SumUp-Transaktionen,
 *    Online-Zahlungen und Thekenbelege mit Karte/PayPal in einer Tabelle, abgeglichen; POST /zahlung/alle/abholen holt den
 *    Zeitraum jetzt von SumUp (zahlung/uebersicht.ts).
 *  - Reiter „Auswertung“ (tco.onlinezahlung:auswertung): GET /zahlung/auswertung?von&bis&quelle – dieselben Daten über mehrere
 *    Jahre (nur Gespeichertes, kein Abruf bei SumUp; zahlung/auswertung.ts).
 */
export const P_OZ = { display: 'tco.onlinezahlung:display', admin: 'tco.onlinezahlung:admin', auswertung: 'tco.onlinezahlung:auswertung' };
const RECHT_ZIEL: Record<Ziel, string> = { RECHNUNG: P_PLATZ.buchen, VERANSTALTUNG: P_KAL.anmelden, GUTSCHEIN: P_GS.einloesen, BUCHUNG: P_PLATZ.buchen };

const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const anbieterZ = z.enum(['SUMUP', 'PAYPAL']);
const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';

/** einfache Bremse je Verbindung für die öffentlichen Eingänge */
const bremse = new Bremse({ fensterMs: 10 * 60_000 });

/** Pfad der Seite, auf die die Ergebnisseite zurückführt */
const zurueckZu = (ziel: Ziel) => (ziel === 'RECHNUNG' ? '/tco/platz-buchen?ansicht=meine&art=rechnung' : ziel === 'BUCHUNG' ? '/tco/platz-buchen?ansicht=meine' : ziel === 'VERANSTALTUNG' ? '/tco/kalender' : '/tco/meine-gutscheine');

export async function zahlungRoutes(app: FastifyInstance) {
  const angemeldet = { preHandler: requireAuth() };
  const lesen = { preHandler: requireAuth(P_OZ.display) };
  const admin = { preHandler: requireAuth(P_OZ.admin) };
  const auswertung = { preHandler: requireAuth(P_OZ.auswertung) };

  // ---------------------------------------------------------------- Mein Bereich
  app.get('/zahlung/angebot', angemeldet, async () => angebot(DB));

  app.post('/zahlung/start', angemeldet, async (req) => {
    const b = z.object({
      ziel: z.enum(['RECHNUNG', 'VERANSTALTUNG', 'GUTSCHEIN', 'BUCHUNG']), bezug: z.string().trim().max(40).nullish(), anbieter: anbieterZ,
      gutschein: z.object({
        art: z.enum(['WERT', 'STUNDEN']), wert: z.coerce.number().nullish(), fuer: z.string().max(120).nullish(), von: z.string().max(120).nullish(),
        widmung: z.string().max(400).nullish(), fuer_mich: z.boolean().default(false),
      }).nullish(),
    }).parse(req.body);
    if (!can(req, RECHT_ZIEL[b.ziel])) throw new BusinessError('Keine Berechtigung.', 403);
    if (b.ziel !== 'GUTSCHEIN' && !b.bezug) throw new BusinessError('Bitte angeben, was bezahlt werden soll.');
    const ich = req.user?.id && !req.user.apiKey ? await ichLesen(DB, req.user.id) : null;
    if (!ich) throw new BusinessError('Dein Benutzer ist weder einem Mitglied noch einem Hallennutzer zugeordnet – online bezahlen geht nur für die eigene Person.', 403);
    const r = await starten({ ziel: b.ziel, bezug: b.bezug ?? null, anbieter: b.anbieter, gutschein: b.gutschein ?? null }, ich);
    return { url: r.url };
  });

  app.get('/zahlung/meine', angemeldet, async (req) => ({ zahlungen: req.user?.id ? await meineLesen(DB, req.user.id) : [] }));

  // ---------------------------------------------------------------- öffentlich: Rücksprung, Ergebnis, Webhooks
  app.get('/zahlung/zurueck/:token', async (req, reply) => {
    bremse.pruefen(req, 60, 'zurueck');
    const { token } = z.object({ token: z.string().min(20).max(80) }).parse(req.params);
    const q = z.object({ abbruch: z.string().optional() }).parse(req.query);
    const zeile = await zeileLesen(DB, { token });
    if (zeile) {
      try { await pruefen(zeile.id, { abbruch: q.abbruch === '1', erneut: true }); } catch (e) { req.log.warn({ err: e }, 'Online-Zahlung: Prüfung beim Rücksprung'); }
    }
    return reply.redirect(`${(await portalUrl()) ?? ''}/zahlung-ergebnis?t=${encodeURIComponent(token)}`);
  });

  app.get('/zahlung/ergebnis/:token', async (req) => {
    bremse.pruefen(req, 120, 'ergebnis');
    const { token } = z.object({ token: z.string().min(20).max(80) }).parse(req.params);
    const zeile = await zeileLesen(DB, { token });
    if (!zeile) throw new BusinessError('Zahlung nicht gefunden.', 404);
    const a = ausgabe(zeile);
    // ohne Anmeldung nur der Stand – keine Namen, keine Codes
    return {
      status: a.status, status_text: a.status_text, betrag: a.betrag, anbieter: a.anbieter_text, ziel: a.ziel, ziel_text: a.ziel_text, text: a.text,
      ergebnis: a.status === 'BEZAHLT' ? (a.klaerung ? 'Die Zahlung ist eingegangen; der Verein ordnet sie noch zu.' : a.ergebnis) : null,
      zurueck: zurueckZu(a.ziel),
    };
  });

  const anstoss = async (anbieter: Anbieter, extern: string | null, req: FastifyRequest) => {
    if (!extern || extern.length > 80) return;
    const zeile = await zeileLesen(DB, { extern, anbieter });
    if (!zeile) return;
    try { await pruefen(zeile.id, { erneut: true }); } catch (e) { req.log.warn({ err: e }, `Online-Zahlung: Webhook ${anbieter}`); }
  };
  // SumUp sendet {event_type: "CHECKOUT_STATUS_CHANGED", id: <checkout-id>}
  app.post('/zahlung/webhook/sumup', async (req) => {
    bremse.pruefen(req, 300, 'webhook');
    const b = (req.body ?? {}) as { id?: unknown };
    await anstoss('SUMUP', typeof b.id === 'string' ? b.id : null, req);
    return { ok: true };
  });
  // PayPal: Ereignisse zur Bestellung (CHECKOUT.ORDER.APPROVED: resource.id) bzw. zur Einziehung (PAYMENT.CAPTURE.*: related_ids.order_id)
  app.post('/zahlung/webhook/paypal', async (req) => {
    bremse.pruefen(req, 300, 'webhook');
    const r = ((req.body ?? {}) as { resource?: any }).resource ?? {};
    const order = r?.supplementary_data?.related_ids?.order_id ?? (typeof r?.id === 'string' ? r.id : null);
    await anstoss('PAYPAL', typeof order === 'string' ? order : null, req);
    return { ok: true };
  });

  // ---------------------------------------------------------------- Verwaltung
  app.get('/zahlung/liste', lesen, async (req) => {
    const q = z.object({ von: datum.optional(), bis: datum.optional(), status: z.string().max(20).optional() }).parse(req.query);
    const bis = q.bis ?? heute(), von = q.von ?? addTage(bis, -90);
    return { zahlungen: await liste(DB, { von, bis, status: q.status || null }), von, bis, admin: can(req, P_OZ.admin) };
  });
  app.post('/zahlung/:id/pruefen', lesen, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const a = ausgabe(await pruefen(id, { erneut: true }));
    return { zahlung: a, text: `${a.referenz}: ${a.status_text}${a.ergebnis ? ` – ${a.ergebnis}` : ''}${a.klaerung ? ` – zu klären: ${a.klaerung}` : ''}` };
  });
  /** App „Onlinezahlungen“: alle Karten- und Online-Zahlungen im Zeitraum mit Abgleich gegen die Belege im Portal */
  const zeitraum = (query: unknown) => {
    const q = z.object({ von: datum.optional(), bis: datum.optional() }).parse(query);
    const bis = q.bis ?? heute(), von = q.von ?? addTage(bis, -30);
    if (von > bis) throw new BusinessError('„Von“ liegt nach „Bis“.');
    if (addTage(von, 366) < bis) throw new BusinessError('Bitte höchstens ein Jahr auf einmal abrufen.');
    return { von, bis };
  };
  app.get('/zahlung/alle', lesen, async (req) => uebersichtLesen(DB, zeitraum(req.query)));
  app.get('/zahlung/alle.csv', lesen, async (req, reply) => {
    const r = await uebersichtLesen(DB, zeitraum(req.query));
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="zahlungen_${r.von}_${r.bis}.csv"`).send(csvSchreiben(r.zeilen));
  });
  /** Reiter „Auswertung“: Jahre von–bis (höchstens MAX_JAHRE), wahlweise nur eine Quelle; Vorgabe die letzten fünf Jahre mit Daten */
  app.get('/zahlung/auswertung', auswertung, async (req) => {
    const akt = Number(heute().slice(0, 4));
    const jahr = z.coerce.number().int().min(2000).max(akt);
    const q = z.object({ von: jahr.optional(), bis: jahr.optional(), quelle: z.enum(['SUMUP', 'PAYPAL', 'THEKE']).optional().or(z.literal('')),
      gruppe: z.enum(['halle', 'theke', 'sonstige']).optional().or(z.literal('')) }).parse(req.query);
    const bis = q.bis ?? akt, von = q.von ?? Math.max(bis - 4, Math.min(bis, ...(await bestandLesen(DB)).jahre));
    if (von > bis) throw new BusinessError('„Von“ liegt nach „Bis“.');
    if (bis - von + 1 > MAX_JAHRE) throw new BusinessError(`Bitte höchstens ${MAX_JAHRE} Jahre auf einmal auswerten.`);
    return auswertungLesen(DB, { von, bis, quelle: q.quelle || null, gruppe: q.gruppe || null });
  });
  /** App „Onlinezahlungen“, Reiter Zahlungen: eine Liste aus Abgleich, Zahlversuchen und Vorkassen – offene Vorgänge immer alle, sonst der Zeitraum */
  app.get('/zahlung/vorgaenge', lesen, async (req) => ({ ...(await vorgaengeLesen(DB, zeitraum(req.query))), admin: can(req, P_OZ.admin) }));
  /** Kontakt der Person hinter einer Zahlung – nur mit dem Recht der App, die diese Person pflegt (Mitglieder bzw. Rechnungen verwalten) */
  app.get('/zahlung/kontakt/:adrnr', lesen, async (req) => {
    const { adrnr } = z.object({ adrnr: z.string().regex(/^\d{10}$/) }).parse(req.params);
    const recht = istKunde(adrnr) ? P_HALLE.display : 'tco.mitglieder:display';
    if (!can(req, recht)) throw new BusinessError('Dir fehlt das Recht, die Kontaktdaten dieser Person zu sehen.', 403);
    if (!istKunde(adrnr)) await gesperrtPruefen(DB, adrnr, can(req, P_GESPERRT));
    return personKontakt(DB, adrnr);
  });
  const kennung = z.string().regex(/^(su|vz|oz)-.{1,100}$/);
  app.post('/zahlung/klaerung/zuordnen', admin, async (req) => {
    const b = z.object({ zeile: kennung, beleg: z.string().min(1).max(40) }).parse(req.body);
    return { text: await change(req, (tx) => klaerungZuordnen(tx, b.zeile, b.beleg, wer(req)), { action: 'ZAHLUNG_ZUGEORDNET', reason: b.beleg }) };
  });
  app.post('/zahlung/klaerung/erledigen', admin, async (req) => {
    const b = z.object({ zeile: kennung, grund: z.string().trim().min(3, 'Bitte kurz begründen.').max(300) }).parse(req.body);
    return { text: await change(req, (tx) => klaerungErledigen(tx, b.zeile, b.grund, wer(req)), { action: 'ZAHLUNG_ERLEDIGT', reason: b.grund }) };
  });
  app.post('/zahlung/klaerung/zuruecknehmen', admin, async (req) => {
    const b = z.object({ zeile: kennung }).parse(req.body);
    return { text: await change(req, (tx) => klaerungZuruecknehmen(tx, b.zeile), { action: 'ZAHLUNG_KLAERUNG_ZURUECK' }) };
  });
  /** Transaktionen des SumUp-Kontos im Zeitraum jetzt abholen und speichern (sonst stündlich der Job tco.sumup.abholen) */
  app.post('/zahlung/alle/abholen', lesen, async (req) => {
    const { von, bis } = zeitraum(req.body ?? {});
    const r = await sumupAbholen(DB, { von: `${addTage(von, -1)}T00:00:00Z`, bis: `${addTage(bis, 1)}T23:59:59Z` }, wer(req));
    return { ...(await uebersichtLesen(DB, { von, bis })), text: r.text };
  });
  // Vorkasse für Hallenbuchungen (platz/vorkasse.ts): Übersicht und Zahlungseingang von Hand bestätigen (z. B. bar bezahlt)
  app.get('/zahlung/vorkasse', lesen, async (req) => ({ liste: await vorkassenListe(DB), admin: can(req, P_OZ.admin) }));
  app.post('/zahlung/vorkasse/:bid/bestaetigen', admin, async (req) => {
    const { bid } = z.object({ bid: z.string().min(1).max(20) }).parse(req.params);
    const { bemerkung } = z.object({ bemerkung: z.string().max(200).nullish() }).parse(req.body ?? {});
    return { text: await change(req, (tx) => vorkasseBestaetigen(tx, bid, wer(req), bemerkung ?? null), { action: 'PLATZ_VORKASSE_BESTAETIGT', reason: bid }) };
  });
  app.post('/zahlung/:id/geklaert', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    return { text: await change(req, (tx) => klaerenVermerken(tx, id, wer(req)), { action: 'OZ_GEKLAERT' }) };
  });

  /** Klärungsfall erneut verbuchen (z. B. nach berichtigter Einstellung): Rechnung, FI-Buchung bzw. Vormerkung wie beim Zahlungseingang */
  app.post('/zahlung/:id/verbuchen', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const r = await erneutVerbuchen(id, wer(req));
    return { zahlung: ausgabe(r.zeile), verbucht: r.verbucht, text: r.verbucht ? `${r.zeile.referenz}: ${r.zeile.ergebnis}` : `${r.zeile.referenz} ließ sich nicht verbuchen: ${r.zeile.klaerung}` };
  });

  const stand = async () => {
    const c = await cfgLesen(DB);
    const basis = await portalUrl();
    const anbieter = [];
    for (const a of ANBIETER) {
      const v = await verbindungLesen(VERBINDUNG[a]);
      anbieter.push({
        anbieter: a, text: ANBIETER_TEXT[a], zugang: zugangDa(a, v),
        modus: a === 'PAYPAL' ? ((v.url || '').replace(/\/+$/, '') === PAYPAL_LIVE ? 'Live' : 'Sandbox (Test)') : 'je nach API-Schlüssel (Test- oder Live-Konto)',
        webhook: basis ? `${basis}/api/m/tco/zahlung/webhook/${a.toLowerCase()}` : null,
      });
    }
    return { cfg: c, anbieter, portal_url: basis, ziele: ZIEL_TEXT, vorkasse_arten: VORKASSE_TEXT };
  };
  app.get('/zahlung/einstellungen', admin, async () => stand());
  app.put('/zahlung/einstellungen', admin, async (req) => {
    const ja = z.boolean();
    // Tag als JJJJ-MM-TT; leer = nicht gesetzt
    const tagOderLeer = z.preprocess((v) => (v === '' ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Bitte ein Datum angeben.').nullish());
    const c = z.object({
      sumup_aktiv: ja, paypal_aktiv: ja, konto_sumup: z.string().trim().max(20).nullish(), konto_paypal: z.string().trim().max(20).nullish(),
      rechnung: ja, gutschein: ja, veranstaltung: ja, gutschein_ueberweisung: ja.default(true), gutschein_mail: ja.default(false), gutschein_min: z.coerce.number().positive().max(5000), gutschein_max: z.coerce.number().positive().max(5000),
      hinweis: z.string().max(500).nullish(),
      vorkasse: z.enum(['AUS', 'ERSTKUNDEN', 'EXTERN']).default('AUS'), vorkasse_minuten: z.coerce.number().int().min(10).max(1440).default(30),
      vorkasse_alle_von: tagOderLeer, vorkasse_alle_bis: tagOderLeer, vorkasse_wahl: ja.default(false),
    }).parse(req.body);
    await change(req, (tx) => cfgSichern(tx, { ...c, konto_sumup: c.konto_sumup ?? null, konto_paypal: c.konto_paypal ?? null, hinweis: c.hinweis ?? null,
      vorkasse_alle_von: c.vorkasse_alle_von ?? null, vorkasse_alle_bis: c.vorkasse_alle_bis ?? null } as Cfg), { action: 'OZ_EINSTELLUNG' });
    // mit den neuen Einstellungen sofort nachholen, was bisher nur an der Buchung scheiterte (z. B. Verrechnungskonto)
    const n = await buchungenNachholen();
    const nach = n.versucht ? ` ${n.verbucht} von ${n.versucht} wartenden Zahlung${n.versucht === 1 ? '' : 'en'} nachträglich verbucht.` : '';
    return { ...(await stand()), text: `Einstellungen der Online-Zahlung gesichert.${nach}` };
  });
  /** Zugang zum Anbieter prüfen (mit den gespeicherten Zugangsdaten) */
  app.post('/zahlung/einstellungen/test/:anbieter', admin, async (req) => {
    const { anbieter } = z.object({ anbieter: anbieterZ }).parse(req.params);
    return { text: `${ANBIETER_TEXT[anbieter]}: ${await adapter(anbieter, await verbindungLesen(VERBINDUNG[anbieter])).pruefen()}` };
  });
}
