import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { funktionAktiv, funktionAusText } from '../../../../server/src/funktionsschalter.js';
import { bankdatenErforderlich, bankSchutz } from '../bankdaten.js';
import { addTage, heute } from '../format.js';
import { P_SOLL } from '../soll/routes.js';
import { P_HALLE_LS } from '../halle/lastschrift-routes.js';
import { P_ZL } from '../zahlungslauf/routes.js';
import { DB, liste, plAktiv, vereinLesen } from '../verein.js';
import {
  abrufen, abrufKonten, auftraegeLesen, BANK_VERBINDUNGEN, eingangIban, eingangLesen, einrichten, sendeDatenLesen, senden, verfahrenSpeichern,
  vorgangAntworten, vorgangStarten, zugaengeLesen,
} from './bankabruf.js';
import { mitEntwurf } from './entwurf.js';
import { offeneBelege, type OffenerBeleg } from './belege.js';
import { abgleichMitAutomatik, P_FI, sapNachziehen } from './routes.js';

/**
 * Bankanbindung per FinTS (fi/bankabruf.ts): Bankzugang ansehen und einrichten, Umsätze abrufen, abgerufene Umsätze
 * in den Bankimport übernehmen, Sammelaufträge an die Bank senden. Jeder Kontakt zur Bank ist ein „Vorgang“, der mit
 * einer Frage (PIN, TAN/Freigabe, Bestätigung der Empfängerüberprüfung) zurückkommen kann – die Antwort geht an
 * POST /fi/bank/vorgang/:id.
 *
 * Mit API-Schlüssel (Claude) geht kein Kontakt zur Bank: PIN und TAN gehören nur in eine Anmeldung mit Kennwort.
 */
const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';

function ohneSchluessel(req: FastifyRequest) {
  if (req.user?.apiKey) throw new BusinessError('Bankabruf und Aufträge an die Bank gehen nur in einer Anmeldung mit Kennwort (PIN und TAN).', 403);
}

const verbindungP = z.enum(BANK_VERBINDUNGEN);
const antwortP = z.object({
  pin: z.string().max(100).nullish(), medium: z.string().max(100).nullish(), tan: z.string().max(100).nullish(), bestaetigt: z.boolean().optional(), abbrechen: z.boolean().optional(),
});

export async function bankabrufRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_FI.display) };
  const buchen = { preHandler: requireAuth(P_FI.buchen) };

  /** Bankzugänge mit Bank, TAN-Verfahren, Konten (IBAN ↔ FI-Konto), letztem Abruf */
  app.get('/fi/bank/zugaenge', lesen, async (req) => {
    const zs = await zugaengeLesen(DB);
    const sb = bankSchutz(req);
    return { zugaenge: sb.klar ? zs : zs.map((z) => ({ ...z, konten: z.konten.map((k) => ({ ...k, iban: sb.iban(k.iban) })) })) };
  });

  /** TAN-Verfahren und TAN-Medium wählen */
  app.put('/fi/bank/zugaenge/:id', buchen, async (req) => {
    const { id } = z.object({ id: verbindungP }).parse(req.params);
    const b = z.object({ tanVerfahren: z.string().max(10).nullish(), tanMedium: z.string().max(100).nullish() }).parse(req.body);
    await verfahrenSpeichern(DB, id, b.tanVerfahren ?? null, b.tanMedium ?? null, wer(req));
    return { text: 'Gespeichert.' };
  });

  /**
   * Vorgang starten: einrichten (synchronisieren, Verfahren, Konten), abrufen (Umsätze und PDF-Auszüge) oder senden
   * (Zahlungslauf bzw. Lastschriftlauf als Sammelauftrag). Liefert die erste Frage oder das Ergebnis.
   */
  app.post('/fi/bank/vorgang', lesen, async (req) => {
    ohneSchluessel(req);
    const b = z.discriminatedUnion('art', [
      z.object({ art: z.literal('einrichten'), verbindung: verbindungP }),
      z.object({ art: z.literal('abrufen'), verbindung: verbindungP }),
      z.object({ art: z.literal('senden'), quelle: z.enum(['ZAHLUNGSLAUF', 'SOLL']), ref: z.string().min(1).max(40) }),
    ]).parse(req.body);
    const c = { benutzer: wer(req) };
    if (b.art === 'einrichten' || b.art === 'abrufen') {
      if (!funktionAktiv('tco.fi.bankabruf')) throw new BusinessError(funktionAusText('Bankabruf per FinTS'), 403);
      if (!can(req, P_FI.buchen)) throw new BusinessError('Dafür fehlt das Recht „Bankimport“ (FI-Belege buchen).', 403);
      return vorgangStarten(c.benutzer, (k) => (b.art === 'einrichten' ? einrichten(k, DB, b.verbindung) : abrufen(k, DB, b.verbindung)));
    }
    if (!can(req, P_FI.bankSenden)) throw new BusinessError('Dafür fehlt das Recht „Aufträge an die Bank senden“ (FI-Belege).', 403);
    bankdatenErforderlich(bankSchutz(req), 'Das Senden an die Bank');
    const s = await sendeDatenLesen(DB, b.quelle, b.ref);
    const recht = b.quelle === 'ZAHLUNGSLAUF' ? can(req, P_ZL.edit) : s.titel.startsWith('Hallen') ? can(req, P_HALLE_LS) : can(req, P_SOLL.edit);
    if (!recht) throw new BusinessError(`Für ${s.titel} fehlt das Bearbeitungsrecht.`, 403);
    return vorgangStarten(c.benutzer, (k) => senden(k, DB, s));
  });

  /** Antwort auf die Frage eines Vorgangs */
  app.post('/fi/bank/vorgang/:id', lesen, async (req) => {
    ohneSchluessel(req);
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    return vorgangAntworten(id, wer(req), antwortP.parse(req.body ?? {}));
  });

  /** FI-Konten, für die abgerufene Umsätze bereitstehen können (Konto ↔ IBAN ↔ Zugang) */
  app.get('/fi/bank/abrufkonten', lesen, async (req) => {
    const sb = bankSchutz(req);
    return { konten: (await abrufKonten(DB)).map((k) => ({ ...k, iban: sb.klar ? k.iban : sb.iban(k.iban), ibanRoh: sb.klar ? k.iban : null })) };
  });

  /**
   * Abgerufene Umsätze in den Bankimport übernehmen – Ergebnis wie POST /fi/bank/lesen (Abgleich, Vorschläge).
   * `von`: ab diesem Tag (Standard: 30 Tage), `iban`: Bankkonto, wenn das FI-Konto noch keiner IBAN zugeordnet ist.
   */
  app.post('/fi/bank/eingang', buchen, async (req) => {
    const b = z.object({
      konto: z.string().min(1), iban: z.string().max(40).nullish(),
      von: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(), automatik: z.boolean().default(false),
    }).parse(req.body);
    const v = await vereinLesen();
    if (!liste(v.fi_bankkonten).includes(b.konto)) throw new BusinessError(`Für Konto ${b.konto} gibt es keine Bankdatei – bitte manuell buchen.`);
    const iban = await eingangIban(DB, b.konto, b.iban?.replace(/\s/g, '').toUpperCase() ?? null);
    const d = await eingangLesen(DB, iban, b.von ?? addTage(heute(), -30));
    let offen: OffenerBeleg[] = [];
    const hinweise: string[] = [];
    if (plAktiv(v)) {
      try { offen = await sapNachziehen(v, await offeneBelege(v)); } catch (e) { hinweise.push(`Belegvorschlag ohne Paperless: ${(e as Error).message}`); }
    }
    const { r, automatik } = await abgleichMitAutomatik(req, b.konto, d, offen, b.automatik);
    const sb = bankSchutz(req);
    const alle = await mitEntwurf(DB, b.konto, r.umsaetze);
    const umsaetze = sb.klar ? alle
      : alle.map((u) => ({ ...u, zweck: sb.freitext(u.zweck), buchungsText: sb.freitext(u.buchungsText), zahlerIban: u.zahlerIban ? sb.iban(u.zahlerIban) : null }));
    return { ...r, umsaetze, hinweise: [...r.hinweise, ...hinweise], automatik };
  });

  /** Sendeprotokoll eines Laufs (Zahlungslauf bzw. Lastschriftlauf) */
  app.get('/fi/bank/auftraege', lesen, async (req) => {
    const q = z.object({ quelle: z.enum(['ZAHLUNGSLAUF', 'SOLL']), ref: z.string().min(1).max(40) }).parse(req.query);
    return { auftraege: await auftraegeLesen(DB, q.quelle, q.ref) };
  });
}
