import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { betragOpt } from '../haushalt/routes.js';
import { still } from '../platz/benachrichtigung.js';
import { ichLesen } from '../platz/logik.js';
import { DB, vereinLesen } from '../verein.js';
import {
  ZAHLARTEN, ausstellen, einloesen, einstellungLesen, einstellungSichern, gekaufteLesen, gutscheineLesen, gutscheinLesen, meineLesen, personenLesen, stornieren, versandVermerken, zahlungVermerken,
  zehnerkarteProdukt, zuordnen,
} from './logik.js';
import { bestellen, rechnungAblegen, stornoMelden, ueberweisung } from './bestellung.js';
import { cfgLesen as ozCfg } from '../zahlung/logik.js';
import { bestellmailSenden, bestellmailStand, bestelltMelden } from './mail.js';
import { gutscheinPdf, gutscheinTitel } from './pdf.js';
import { gueltigBisVorschlag } from './regeln.js';
import { heute } from '../format.js';

/**
 * Gutscheine und Zehnerkarten für die Hallennutzung.
 *
 *  - Tennishalle → Gutscheine (tco.gutschein:display): alle Gutscheine mit Rest, Inhaber und Verbrauch, Gutschein als PDF.
 *    Mit tco.gutschein:edit: ausstellen, einer Person zuordnen, Zahlung vermerken, stornieren, Erlöskonto festlegen.
 *  - Mein Bereich → Meine Gutscheine (tco.gutschein:einloesen): eigenes Guthaben sehen, Code einlösen.
 *    Die Person kommt allein aus der Anmeldung (Mitglied bzw. Hallennutzer), nie aus der Anfrage.
 *
 * Verrechnet wird automatisch in der App „Rechnungen verwalten“ (halle/daten.ts, gutscheineVerrechnen).
 */
export const P_GS = { display: 'tco.gutschein:display', edit: 'tco.gutschein:edit', einloesen: 'tco.gutschein:einloesen' };

const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const pId = z.object({ id: z.coerce.number().int().positive() });
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Bitte ein Datum angeben.');
const adrnr = z.string().trim().min(1).max(20);
const KEINE_PERSON = 'Dein Benutzer ist weder einem Mitglied noch einem Hallennutzer zugeordnet – Gutscheine lösen nur Personen ein, die Plätze buchen.';

export async function gutscheinRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_GS.display) };
  const pflege = { preHandler: requireAuth(P_GS.edit) };
  const eigene = { preHandler: requireAuth(P_GS.einloesen) };

  // ---------------------------------------------------------------- Mein Bereich
  const meine = async (req: FastifyRequest) => {
    const ich = req.user?.id ? await ichLesen(DB, req.user.id) : null;
    const z = await zehnerkarteProdukt(DB);
    return {
      person: ich?.name ?? null, hinweis: ich ? null : KEINE_PERSON, gutscheine: ich ? await meineLesen(DB, ich.adrnr) : [],
      // online gekauft (zum Verschenken: Code und PDF), Preis der Zehnerkarte für den Kauf
      gekauft: req.user?.id ? await gekaufteLesen(DB, req.user.id) : [], zehnerkarte_preis: z.konto ? z.preis : null,
    };
  };
  app.get('/gutscheine/meine', eigene, async (req) => meine(req));
  app.post('/gutscheine/meine/einloesen', eigene, async (req) => {
    const b = z.object({ code: z.string().trim().min(1, 'Bitte den Code eingeben.').max(40) }).parse(req.body);
    const ich = req.user?.id ? await ichLesen(DB, req.user.id) : null;
    if (!ich) throw new BusinessError(KEINE_PERSON, 403);
    const text = await change(req, (tx) => einloesen(tx, b.code, ich.adrnr, ich.name || wer(req)), { action: 'GS_EINLOESEN' });
    return { ...(await meine(req)), text };
  });

  /** Gutschein bestellen und überweisen (Weg „Überweisung“ der Einstellungen): Gutschein BESTELLT + Rechnung im Hintergrund + GiroCode */
  app.post('/gutscheine/meine/bestellen', eigene, async (req) => {
    const b = z.object({
      art: z.enum(['WERT', 'STUNDEN']), wert: z.coerce.number().nullish(), fuer: z.string().max(120).nullish(), von: z.string().max(120).nullish(),
      widmung: z.string().max(400).nullish(), fuer_mich: z.boolean().default(false),
    }).parse(req.body);
    const c = await ozCfg(DB);
    if (!c.gutschein_ueberweisung) throw new BusinessError('Gutscheine können gerade nicht per Überweisung bestellt werden.');
    const ich = req.user?.id && !req.user.apiKey ? await ichLesen(DB, req.user.id) : null;
    if (!ich) throw new BusinessError(KEINE_PERSON, 403);
    const r = await change(req, (tx) => bestellen(tx, b, ich, { min: c.gutschein_min, max: c.gutschein_max }), { action: 'GS_BESTELLEN' });
    // Rechnung wie eine Hallenrechnung drucken und in Paperless ablegen (Fehler halten die Bestellung nicht auf)
    const [g] = await DB`select rgnr_txt from tco.gs_gutscheine where id = ${r.id}`;
    const warn = await rechnungAblegen(DB, g.rgnr_txt as string, (fn) => change(req, fn, { action: 'RECHNUNG_DRUCKEN' }));
    if (warn.length) req.log.warn({ gutschein: r.id, warnungen: warn }, 'Gutschein-Bestellung: Ablage der Rechnung');
    // Zahlungsdaten und Rechnung per E-Mail (Einstellung) – die Antwort wartet nicht darauf
    still(() => bestelltMelden(DB, r.id));
    return { ...(await meine(req)), text: r.text, ueberweisung: r.ueberweisung };
  });
  /** Überweisungsdaten (GiroCode) einer noch offenen Bestellung – nur für den Käufer */
  app.get('/gutscheine/meine/:id/ueberweisung', eigene, async (req) => {
    const { id } = pId.parse(req.params);
    const [g] = await DB`select g.nummer, g.rgnr_txt, k.betrag::float8 as betrag from tco.gs_gutscheine g join tco.rgkopf k on k.rgnr_txt = g.rgnr_txt
                          where g.id = ${id} and g.kaeufer_id = ${req.user?.id ?? null} and g.status = 'BESTELLT'`;
    if (!g) throw new BusinessError('Keine offene Bestellung gefunden.', 404);
    return ueberweisung(DB, { nummer: g.nummer, rgnr: g.rgnr_txt, betrag: Number(g.betrag) });
  });

  /** PDF eines online gekauften Gutscheins – nur für den Käufer */
  app.get('/gutscheine/meine/:id/pdf', eigene, async (req, reply) => {
    const { id } = pId.parse(req.params);
    const [k] = await DB`select 1 from tco.gs_gutscheine where id = ${id} and kaeufer_id = ${req.user?.id ?? null}`;
    if (!k) throw new BusinessError('Gutschein nicht gefunden.', 404);
    const g = await gutscheinLesen(DB, id);
    if (g.status === 'STORNIERT') throw new BusinessError('Der Gutschein ist storniert – er wird nicht mehr gedruckt.');
    if (g.status === 'BESTELLT') throw new BusinessError('Der Gutschein ist bestellt, aber noch nicht bezahlt – gedruckt wird er nach dem Zahlungseingang.');
    const pdf = await gutscheinPdf(await vereinLesen(), g, await portalUrl());
    return reply.type('application/pdf').header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(`${gutscheinTitel(g)}.pdf`)}`).send(pdf);
  });

  // ---------------------------------------------------------------- Verwaltung
  app.get('/gutscheine', lesen, async (req) => {
    const pflegt = can(req, P_GS.edit);
    return {
      gutscheine: await gutscheineLesen(DB), einstellung: await einstellungLesen(DB), pflege: pflegt, zahlarten: ZAHLARTEN,
      gueltig_bis: gueltigBisVorschlag(heute()), personen: pflegt ? await personenLesen(DB) : [],
    };
  });
  /** Erlöskonten (Kontenfindung): Wertgutscheine und das Produkt der Zehnerkarte */
  app.get('/gutscheine/einstellung', lesen, async () => einstellungLesen(DB));
  app.put('/gutscheine/einstellung', pflege, async (req) => {
    const b = z.object({ konto: z.string().trim().min(1, 'Bitte das Erlöskonto angeben.').max(20), theke: z.boolean().optional() }).parse(req.body);
    await change(req, (tx) => einstellungSichern(tx, b.konto, b.theke), { action: 'GS_EINSTELLUNG' });
    return { text: `Einstellungen für Gutscheine gesichert (Erlöskonto ${b.konto}${b.theke === undefined ? '' : b.theke ? ', an der Theke einlösbar' : ', nicht an der Theke'}).` };
  });
  app.post('/gutscheine', pflege, async (req) => {
    // Zehnerkarte: Stunden (10), Preis und Erlöskonto setzt der Server aus dem Produkt – die Angaben hier zählen nur für Gutscheine
    const b = z.object({
      art: z.enum(['WERT', 'STUNDEN']), wert: betragOpt, preis: betragOpt,
      fuer: z.string().max(120).nullish(), von: z.string().max(120).nullish(), widmung: z.string().max(400).nullish(), gueltig_bis: datum.nullish(),
      konto: z.string().trim().max(20).nullish(), bezahlt_am: datum.nullish(), zahlart: z.enum(ZAHLARTEN).nullish(), adrnr: adrnr.nullish(),
    }).parse(req.body);
    if (b.art === 'WERT' && !(typeof b.wert === 'number' && b.wert > 0)) throw new BusinessError('Bitte den Wert angeben.');
    if (b.art === 'WERT' && b.preis != null && b.preis < 0) throw new BusinessError('Bitte den Verkaufspreis angeben (0 = verschenkt).');
    const id = await change(req, (tx) => ausstellen(tx, { ...b, wert: b.wert ?? 0, preis: b.preis ?? 0 }, wer(req)), { action: 'GS_AUSSTELLEN' });
    const g = await gutscheinLesen(DB, id);
    return { id, nummer: g.nummer, text: `${g.art_text} ${g.nummer} ausgestellt.` };
  });
  app.get('/gutscheine/:id', lesen, async (req) => {
    const g = await gutscheinLesen(DB, pId.parse(req.params).id);
    // der Einlösecode ist wie Bargeld: nur wer ausstellen darf, sieht ihn – und erst, wenn der Gutschein bezahlt ist (wie das PDF)
    if (!can(req, P_GS.edit)) return { ...g, code: null };
    if (g.status === 'BESTELLT') return { ...g, code: null, bestellmail: await bestellmailStand(DB, g.id) };
    return g.status === 'STORNIERT' ? { ...g, code: null } : g;
  });
  /** Gutschein als PDF – enthält den Einlösecode, darum nur mit dem Recht zum Ausstellen */
  app.get('/gutscheine/:id/pdf', pflege, async (req, reply) => {
    const g = await gutscheinLesen(DB, pId.parse(req.params).id);
    if (g.status === 'STORNIERT') throw new BusinessError('Der Gutschein ist storniert – er wird nicht mehr gedruckt.');
    if (g.status === 'BESTELLT') throw new BusinessError('Der Gutschein ist bestellt, aber noch nicht bezahlt – gedruckt wird er nach dem Zahlungseingang.');
    const pdf = await gutscheinPdf(await vereinLesen(), g, await portalUrl());
    return reply.type('application/pdf').header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(`${gutscheinTitel(g)}.pdf`)}`).send(pdf);
  });
  app.post('/gutscheine/:id/zuordnen', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ adrnr }).parse(req.body);
    return { text: await change(req, (tx) => zuordnen(tx, id, b.adrnr, wer(req)), { action: 'GS_ZUORDNEN' }) };
  });
  app.post('/gutscheine/:id/zahlung', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ bezahlt_am: datum.nullable(), zahlart: z.enum(ZAHLARTEN).nullable() }).parse(req.body);
    await change(req, (tx) => zahlungVermerken(tx, id, b), { action: 'GS_ZAHLUNG' });
    return { text: b.bezahlt_am ? 'Zahlung vermerkt.' : 'Vermerk zurückgenommen.' };
  });
  /** Zahlungsdaten und Rechnung einer unbezahlten Bestellung von Hand an den Käufer – auch wenn die automatischen E-Mails aus sind */
  app.post('/gutscheine/:id/bestellmail', pflege, async (req) => {
    const an = await bestellmailSenden(DB, pId.parse(req.params).id, wer(req));
    return { text: `Zahlungsdaten an ${an} gesendet.` };
  });
  app.post('/gutscheine/:id/versand', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ versendet_am: datum.nullable() }).parse(req.body);
    await change(req, (tx) => versandVermerken(tx, id, b.versendet_am), { action: 'GS_VERSAND' });
    return { text: b.versendet_am ? 'Als versendet vermerkt.' : 'Versandvermerk zurückgenommen.' };
  });
  app.post('/gutscheine/:id/storno', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ grund: z.string().trim().min(1, 'Bitte einen Grund angeben.').max(300) }).parse(req.body);
    const text = await change(req, (tx) => stornieren(tx, id, b.grund), { action: 'GS_STORNO', reason: b.grund });
    // Rechnung im Hintergrund: Begründung als Notiz am Paperless-Dokument, Feld „SAP“ = true (kein offener Beleg mehr)
    const warnungen = await stornoMelden(DB, id, b.grund, wer(req));
    return { text: warnungen.length ? `${text} Hinweis: ${warnungen.join(' ')}` : text, warnungen };
  });
}
