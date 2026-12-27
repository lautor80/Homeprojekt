import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { betragOpt } from '../haushalt/routes.js';
import { DB, vereinLesen } from '../verein.js';
import {
  abschliessen, belegEntfernen, belegHinzufuegen, belegPruefen, bestaendeAktualisieren, bestandSetzen, bestandUebernehmen, feststellungAendern, feststellungAnlegen, feststellungLoeschen,
  bestaetigen, kopfAendern, prueferMitMail, pruefungAnlegen, versandVermerken, pruefungLesen, pruefungLoeschen, stellungnahmeSetzen, stichprobeZiehen, uebersicht, wiederOeffnen,
} from './logik.js';
import { berichtPdf, berichtTitel } from './pdf.js';
import { mitgliederSuchen } from '../upload/zahlung.js';
import QRCode from 'qrcode';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { meinMitglied } from '../vorstand/routen-basis.js';
import { mailSenden } from '../kommunikation.js';
import { bestaetigungLink, dankMail } from './regeln.js';

/**
 * Finanzen → Kassenprüfung: je Geschäftsjahr eine Prüfung.
 *
 *  - tco.kassenpruefung:display  Prüfungen und Bericht ansehen (Vorstand, Kassenwart)
 *  - tco.kassenpruefung:pruefen  Prüfung anlegen, Bestände abgleichen, Stichprobe ziehen und prüfen, Feststellungen, abschließen
 *                                (Kassenprüfer) – unverträglich mit dem Buchen (Funktionstrennung, rechteKonflikte)
 *  - tco.kassenpruefung:stellung Stellung nehmen zu Feststellungen (Kassenwart)
 *
 * Die Prüfung liest die Buchhaltung nur; sie bucht und ändert dort nichts.
 */
import { kontoblattRoutes } from '../fi/kontoblatt-routes.js';
import { kassensturzLesen } from '../fi/kassensturz.js';
import { kassensturzDatei, kassensturzPdf } from '../fi/kassensturz-pdf.js';

export const P_KP = { display: 'tco.kassenpruefung:display', pruefen: 'tco.kassenpruefung:pruefen', stellung: 'tco.kassenpruefung:stellung' };

const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const pId = z.object({ id: z.coerce.number().int().positive() });
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Bitte ein Datum angeben.');
const schwere = z.enum(['HINWEIS', 'MANGEL']);
/** Kassenprüfer: Mitgliedsnummern aus dem Mitgliederstamm */
const prueferListe = z.array(z.string().trim().min(1).max(20)).max(6).default([]);

export async function kassenpruefungRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_KP.display) };
  const pruefen = { preHandler: requireAuth(P_KP.pruefen) };
  const rechte = (req: FastifyRequest) => ({ darf_pruefen: can(req, P_KP.pruefen), darf_stellung: can(req, P_KP.stellung) });

  kontoblattRoutes(app, '/kassenpruefung', P_KP.display);

  app.get('/kassenpruefung', lesen, async (req) => ({ ...(await uebersicht(DB)), ...rechte(req) }));
  app.post('/kassenpruefung', pruefen, async (req) => {
    const b = z.object({ jahr: z.coerce.number().int().min(2000).max(2200), pruefer_adrnr: prueferListe }).parse(req.body);
    const id = await change(req, (tx) => pruefungAnlegen(tx, b, wer(req)), { action: 'KP_ANLEGEN' });
    return { id, text: `Kassenprüfung ${b.jahr} angelegt – die Salden der Geldkonten zum 31.12. sind festgehalten.` };
  });
  /** Auswahlliste der Kassenprüfer: Suche im Mitgliederstamm (Name oder Mitgliedsnummer) */
  app.get('/kassenpruefung/mitglieder', pruefen, async (req) => {
    const { q } = z.object({ q: z.string().trim().max(80).default('') }).parse(req.query);
    return mitgliederSuchen(DB, q, { iban: false });
  });
  app.get('/kassenpruefung/:id', lesen, async (req) => {
    const id = pId.parse(req.params).id;
    const d = await pruefungLesen(DB, id);
    const ich = await meinMitglied(DB, req.user?.id);
    // QR-Code zum Bestätigen am Handy: öffnet diese Prüfung im Portal (Anmeldung nötig) mit dem Bestätigen-Dialog
    const portal = d.status === 'OFFEN' && d.pruefer_adrnr.length ? await portalUrl() : null;
    const link = portal ? bestaetigungLink(portal, id) : null;
    return { ...d, ...rechte(req), ich_adrnr: ich?.adrnr ?? null, link, qr: link ? await QRCode.toDataURL(link, { errorCorrectionLevel: 'M', margin: 2, width: 560 }) : null };
  });
  /** Bestätigung des angemeldeten Kassenprüfers (im Portal oder nach dem Scannen des QR-Codes) */
  app.post('/kassenpruefung/:id/bestaetigen', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ weg: z.enum(['PORTAL', 'QR']).default('PORTAL') }).parse(req.body ?? {});
    const m = await meinMitglied(DB, req.user?.id);
    const ich = m ? { adrnr: m.adrnr, name: m.anzeige || m.name } : null;
    return { text: await change(req, (tx) => bestaetigen(tx, id, ich, b.weg, wer(req)), { action: 'KP_BESTAETIGUNG', reason: b.weg }) };
  });
  app.put('/kassenpruefung/:id', pruefen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ pruefer_adrnr: prueferListe, datum: datum.nullable(), bericht: z.string().max(20_000).nullable() }).parse(req.body);
    await change(req, (tx) => kopfAendern(tx, id, b), { action: 'KP_KOPF' });
    return { text: 'Gesichert.' };
  });
  app.delete('/kassenpruefung/:id', pruefen, async (req) => {
    const { id } = pId.parse(req.params);
    return { text: await change(req, (tx) => pruefungLoeschen(tx, id), { action: 'KP_LOESCHEN' }) };
  });

  // ---------------------------------------------------------------- Bestände
  app.post('/kassenpruefung/:id/bestaende/aktualisieren', pruefen, async (req) => {
    const { id } = pId.parse(req.params);
    return { text: await change(req, (tx) => bestaendeAktualisieren(tx, id), { action: 'KP_BESTAND' }) };
  });
  /** Haken am Endbestand: Auszug bzw. Zählung stimmt – Endbestand laut Portal übernehmen und sichern */
  app.post('/kassenpruefung/:id/bestaende/:konto/uebernehmen', pruefen, async (req) => {
    const p = z.object({ id: z.coerce.number().int().positive(), konto: z.string().min(1).max(20) }).parse(req.params);
    return { text: await change(req, (tx) => bestandUebernehmen(tx, p.id, p.konto), { action: 'KP_BESTAND' }) };
  });
  app.put('/kassenpruefung/:id/bestaende/:konto', pruefen, async (req) => {
    const p = z.object({ id: z.coerce.number().int().positive(), konto: z.string().min(1).max(20) }).parse(req.params);
    // Zahl oder deutsche Schreibweise („1.234,56“); leer = noch nicht abgeglichen
    const b = z.object({ saldo_beleg: betragOpt, bemerkung: z.string().max(500).nullish() }).parse(req.body);
    await change(req, (tx) => bestandSetzen(tx, p.id, p.konto, { saldo_beleg: typeof b.saldo_beleg === 'number' ? b.saldo_beleg : null, bemerkung: b.bemerkung }), { action: 'KP_BESTAND' });
    return { text: 'Bestand gesichert.' };
  });

  // ---------------------------------------------------------------- Stichprobe
  app.post('/kassenpruefung/:id/stichprobe', pruefen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ groesste: z.coerce.number().int().min(0).max(200).default(5), zufall: z.coerce.number().int().min(0).max(500).default(15) })
      .refine((x) => x.groesste + x.zufall > 0, 'Bitte angeben, wie viele Belege gezogen werden sollen.').parse(req.body);
    return { text: await change(req, (tx) => stichprobeZiehen(tx, id, b), { action: 'KP_STICHPROBE' }) };
  });
  app.post('/kassenpruefung/:id/belege', pruefen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ internenr: z.string().trim().min(1, 'Bitte die Belegnummer angeben.').max(40) }).parse(req.body);
    return { text: await change(req, (tx) => belegHinzufuegen(tx, id, b.internenr), { action: 'KP_STICHPROBE', reason: 'von Hand' }) };
  });
  app.put('/kassenpruefung/belege/:id', pruefen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ ergebnis: z.enum(['OFFEN', 'OK', 'BEANSTANDET']), bemerkung: z.string().max(1000).nullish() }).parse(req.body);
    await change(req, (tx) => belegPruefen(tx, id, b, wer(req)), { action: 'KP_BELEG' });
    return { text: b.ergebnis === 'OK' ? 'Beleg in Ordnung.' : b.ergebnis === 'BEANSTANDET' ? 'Beleg beanstandet.' : 'Beleg wieder offen.' };
  });
  app.delete('/kassenpruefung/belege/:id', pruefen, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => belegEntfernen(tx, id), { action: 'KP_BELEG', reason: 'entfernt' });
    return { text: 'Beleg aus der Stichprobe genommen.' };
  });

  // ---------------------------------------------------------------- Feststellungen
  app.post('/kassenpruefung/:id/feststellungen', pruefen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ text: z.string().trim().min(1, 'Bitte die Feststellung beschreiben.').max(4000), schwere: schwere.default('HINWEIS') }).parse(req.body);
    return { id: await change(req, (tx) => feststellungAnlegen(tx, id, b, wer(req)), { action: 'KP_FESTSTELLUNG' }), text: 'Feststellung erfasst.' };
  });
  app.put('/kassenpruefung/feststellungen/:id', pruefen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ text: z.string().trim().min(1).max(4000).optional(), schwere: schwere.optional(), erledigt: z.boolean().optional() }).parse(req.body);
    await change(req, (tx) => feststellungAendern(tx, id, b), { action: 'KP_FESTSTELLUNG' });
    return { text: 'Feststellung gesichert.' };
  });
  app.delete('/kassenpruefung/feststellungen/:id', pruefen, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => feststellungLoeschen(tx, id), { action: 'KP_FESTSTELLUNG', reason: 'gelöscht' });
    return { text: 'Feststellung gelöscht.' };
  });
  /** Stellungnahme des Kassenwarts */
  app.put('/kassenpruefung/feststellungen/:id/stellungnahme', { preHandler: requireAuth(P_KP.stellung) }, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ stellungnahme: z.string().max(4000).nullable() }).parse(req.body);
    await change(req, (tx) => stellungnahmeSetzen(tx, id, b.stellungnahme), { action: 'KP_STELLUNGNAHME' });
    return { text: 'Stellungnahme gesichert.' };
  });

  // ---------------------------------------------------------------- Abschluss und Bericht
  app.post('/kassenpruefung/:id/abschliessen', pruefen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ ergebnis: z.enum(['OHNE', 'MIT']), entlastung: z.boolean() }).parse(req.body);
    const text = await change(req, (tx) => abschliessen(tx, id, b, wer(req)), { action: 'KP_ABSCHLUSS' });
    return { text: `${text} ${await dankVersenden(id, wer(req))}` };
  });
  app.post('/kassenpruefung/:id/oeffnen', pruefen, async (req) => {
    const { id } = pId.parse(req.params);
    return { text: await change(req, (tx) => wiederOeffnen(tx, id), { action: 'KP_ABSCHLUSS', reason: 'wieder geöffnet' }) };
  });
  // Protokoll eines Kassensturzes (FI) – für alle, die die Kassenprüfung sehen dürfen
  app.get('/kassenpruefung/kassensturz/:id/pdf', lesen, async (req, reply) => {
    const k = await kassensturzLesen(DB, pId.parse(req.params).id);
    const [n] = await DB`select coalesce(name, '') as name from tco.fikonten where konto = ${k.konto}`;
    const pdf = await kassensturzPdf(await vereinLesen(), k, (n?.name as string) ?? '');
    return reply.type('application/pdf').header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(kassensturzDatei(k))}`).send(pdf);
  });
  app.get('/kassenpruefung/:id/pdf', lesen, async (req, reply) => {
    const d = await pruefungLesen(DB, pId.parse(req.params).id);
    const pdf = await berichtPdf(await vereinLesen(), d);
    return reply.type('application/pdf').header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(`${berichtTitel(d)}.pdf`)}`).send(pdf);
  });
}

/**
 * Nach dem Abschluss: jeder Kassenprüfer bekommt den Prüfbericht als PDF mit einem Dank per E-Mail. Ein Fehler beim Versand macht
 * den Abschluss nicht rückgängig – das Ergebnis steht an der Prüfung (versand_text) und im E-Mail-Protokoll.
 */
async function dankVersenden(id: number, benutzer: string): Promise<string> {
  const d = await pruefungLesen(DB, id);
  const empfaenger = await prueferMitMail(DB, d.pruefer_adrnr);
  if (!empfaenger.length) return '';
  const v = await vereinLesen();
  let pdf: Buffer;
  try { pdf = Buffer.from(await berichtPdf(v, d)); } catch (e) {
    const t = `Prüfbericht für die E-Mail an die Prüfer nicht erstellt: ${(e as Error).message}`;
    await versandVermerken(DB, id, t); return t;
  }
  const ok: string[] = []; const fehler: string[] = [];
  for (const p of empfaenger) {
    if (!p.email) { fehler.push(`${p.name} (keine E-Mail-Adresse)`); continue; }
    const m = dankMail({ verein: v.name, jahr: d.jahr, name: p.name, ergebnis: d.ergebnis ?? 'OHNE', entlastung: !!d.entlastung });
    try {
      const r = await mailSenden(v, { modus: 'senden', anwendung: 'Kassenprüfung', objekt: String(d.jahr), an: p.email, benutzer, betreff: m.betreff, text: m.text,
        anhaenge: [{ dateiname: `${berichtTitel(d)}.pdf`, inhalt: pdf, mime: 'application/pdf' }] });
      if (r.status === 'fehler') fehler.push(`${p.name} (${r.fehler ?? 'Fehler'})`); else ok.push(p.name);
    } catch (e) { fehler.push(`${p.name} (${(e as Error).message})`); }
  }
  const t = [ok.length ? `Prüfbericht mit Dank per E-Mail an ${ok.join(', ')} gesendet.` : '', fehler.length ? `Nicht gesendet: ${fehler.join('; ')}.` : ''].filter(Boolean).join(' ');
  await versandVermerken(DB, id, t);
  return t;
}
