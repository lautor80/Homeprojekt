/**
 * Schnittstellen zu „Neue Überweisung“ und zum Reiter „Rechnungen“ im Zahlungslauf: Beleg lesen (Paperless, Foto, Datei, QR-Code,
 * auf Knopfdruck KI), prüfen, vormerken oder gleich einen Lauf mit einer Position anlegen. Logik: vereinsrechnung.ts.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { heute } from '../../../../server/src/datum.js';
import { bankdatenErforderlich, bankSchutz } from '../bankdaten.js';
import { dokumentPruefen, suchZugang } from '../dokumentsuche/logik.js';
import { sichtbarFuer } from '../dokumentsuche/routes.js';
import { kiVerfuegbar } from '../ki.js';
import { DB, liste, paperless, plAktiv, vereinLesen, type Verein } from '../verein.js';
import { dateiPruefen, dekodieren, FOLGEAKTION_VEREIN, hochladen, uploadDokument, uploadMerken } from '../upload/logik.js';
import { qualifizierungStarten } from '../upload/qualifizierung.js';
import { belegdateiPruefen, belegVorschlag } from './beleg-lesen.js';
import { konfigLesen, laufAnlegen, type Wer } from './logik.js';
import { entscheiden, rechnungDetail, inListe, offeneRechnungenLesen, auffrischenWennMoeglich } from './offene-rechnungen.js';
import { rechnungMitKi } from './rechnung-ki.js';
import {
  belegNachtragen, hinweiseLesen, neueUeberweisungPruefen, ohneBelegSpeichern, vereinsDokument, vereinsRechnungen, vereinsRechnungLesen, vereinsRechnungPruefen,
  vereinsRechnungStatus, type Sichtbar, type VrDaten, type VrErgebnis,
} from './vereinsrechnung.js';

const BELEG_MAX = 50 * 1024 * 1024;
/** Paperless-Nummer, negativ = Überweisung ohne Beleg */
const nr = z.coerce.number().int().refine((n) => n !== 0 && Math.abs(n) <= 99_999_999, 'Ungültige Nummer');
const idP = z.object({ id: nr });
const daten = z.object({
  empfaenger: z.string().trim().min(1, 'Bitte den Empfänger angeben').max(70, 'Der Empfänger darf höchstens 70 Zeichen haben'), iban: z.string().trim().min(1, 'Bitte die IBAN angeben').max(42),
  bic: z.string().trim().max(11).nullish().transform((x) => x || null), betrag: z.number().min(0.01, 'Bitte einen Betrag größer 0 angeben').max(100_000, 'Höchstens 100.000 € je Überweisung'),
  zweck: z.string().trim().min(1, 'Bitte einen Verwendungszweck angeben').max(140, 'Der Verwendungszweck darf höchstens 140 Zeichen haben'), rechnungsnr: z.string().trim().max(40).nullish().transform((x) => x || null),
});
const bestaetigt = z.array(z.string().max(500)).max(20).default([]);
/** Ausführungsdatum = sofort einen Lauf mit dieser einen Position anlegen; leer = vormerken */
const ausfuehrung = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT').nullish().transform((x) => x || null);

/** Konten des Vereins: nie Empfänger einer Lieferantenrechnung */
export async function eigeneKonten(v: Verein): Promise<string[]> {
  return [v.iban as string | null, ...(await DB`select iban from tco.fibankiban`).map((r) => r.iban as string)].filter((x): x is string => !!x);
}

const sichtbarAus = (req: FastifyRequest, v: Verein): Sichtbar => async (id) => await inListe(DB, id) || !!await dokumentPruefen(suchZugang(v), await sichtbarFuer(req), id);

export function ueberweisungRoutes(app: FastifyInstance, p: { display: string; edit: string }, werAus: (req: FastifyRequest) => Wer) {
  const lesen = { preHandler: requireAuth(p.display) };
  const bearbeiten = { preHandler: requireAuth(p.edit) };
  const paperlessNoetig = async (): Promise<Verein> => {
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (Administration → Schnittstellen).');
    return v;
  };
  const mitBank = (req: FastifyRequest) => bankdatenErforderlich(bankSchutz(req), 'Die Überweisung');

  /** Lauf mit genau einer Position („Jetzt überweisen“); die Freigaberegeln gelten wie sonst */
  const sofortLauf = async (req: FastifyRequest, id: number, d: VrDaten, am: string) => {
    if (am < heute()) throw new BusinessError('Das Ausführungsdatum liegt in der Vergangenheit.');
    const k = await konfigLesen(DB);
    return change(req, (tx) => laufAnlegen(tx, k, { ausfuehrung: am, bezeichnung: d.empfaenger, positionen: [{
      quelle: 'VEREIN', ref: String(id), adrnr: null, empfaenger: d.empfaenger, iban: d.iban, bic: d.bic, betrag: d.betrag, zweck: d.zweck, verguetungsart: null, hinweis: null,
    }] }, werAus(req)), { action: 'ZAHLUNGSLAUF_ANLEGEN' });
  };
  const abschliessen = async (req: FastifyRequest, r: VrErgebnis, d: VrDaten, am: string | null) => {
    if (!r.ok || !am) return { ...r, lauf: null };
    const l = await sofortLauf(req, r.id!, d, am);
    return { ...r, lauf: l.id, text: l.text };
  };
  const vergangenheit = (am: string | null) => { if (am && am < heute()) throw new BusinessError('Das Ausführungsdatum liegt in der Vergangenheit.'); };

  app.get('/zahlungslauf/rechnungen', lesen, async (req) => {
    const klar = bankSchutz(req).klar;
    const l = await vereinsRechnungen(await vereinLesen(), DB);
    return { rechnungen: l.map((r) => ({ ...r, daten: klar ? r.daten : null })) };
  });

  // ---------------------------------------------------------------- Offene Rechnungen
  /** alle Eingangsrechnungen mit Zahlungsart; frischt vorher den Lesestand aus Paperless auf */
  app.get('/zahlungslauf/offene-rechnungen', lesen, async (req) => {
    const v = await vereinLesen();
    let hinweis: string | null = null;
    const stand = await auffrischenWennMoeglich(v, DB, await eigeneKonten(v)).catch((e) => {
      req.log.warn({ err: e }, 'Offene Rechnungen nicht aufgefrischt');
      hinweis = `Paperless antwortet nicht, die Liste zeigt den letzten Stand: ${(e as Error).message}`;
      return null;
    });
    const { rechnungen, fehler } = await offeneRechnungenLesen(v, DB);
    return { rechnungen, ausgeblendet: stand?.ausgeblendet ?? null, hinweis: hinweis ?? fehler };
  });

  app.get('/zahlungslauf/offene-rechnungen/:id', lesen, async (req) => rechnungDetail(DB, idP.parse(req.params).id));

  app.post('/zahlungslauf/offene-rechnungen/:id', bearbeiten, async (req) => {
    const { id } = idP.parse(req.params);
    const b = z.object({
      weg: z.enum(['LASTSCHRIFT', 'UEBERWEISUNG', 'NICHTS', 'BEZAHLT', 'OFFEN']), betrag: z.number().min(0.01, 'Bitte einen Betrag größer 0 angeben').max(1_000_000).nullish().transform((x) => x ?? null),
      termin: ausfuehrung, grund: z.string().trim().max(500).nullish().transform((x) => x || null), merken: z.boolean().default(false),
    }).parse(req.body);
    const v = await paperlessNoetig();
    return { text: await change(req, (tx) => entscheiden(v, tx, id, b, werAus(req)), { action: 'RECHNUNG_ZAHLWEG', reason: String(id) }) };
  });

  /** Zahlungsdaten zu einem Beleg: geprüft gespeichert oder als Vorschlag aus dem Beleg */
  app.get('/zahlungslauf/rechnungen/:id', bearbeiten, async (req) => {
    mitBank(req);
    const v = await vereinLesen();
    const { id } = idP.parse(req.params);
    if (id > 0) await paperlessNoetig();
    return vereinsRechnungLesen(v, DB, id, await eigeneKonten(v), sichtbarAus(req, v));
  });

  app.get('/zahlungslauf/rechnungen/:id/pdf', bearbeiten, async (req, reply) => {
    const { id } = idP.parse(req.params);
    const v = await paperlessNoetig();
    if (id < 0) throw new BusinessError('Zu dieser Überweisung gibt es keinen Beleg.', 404);
    await vereinsDokument(v, id, sichtbarAus(req, v));
    const d = await paperless(v).vorschau(id);
    return reply.type(d.contentType).header('content-disposition', `inline; filename="${encodeURIComponent(d.filename)}"`).header('cache-control', 'private, no-store').send(d.data);
  });

  /** „Mit KI neu lesen“ – nur auf Knopfdruck, der Beleg geht an die Anthropic-API */
  app.post('/zahlungslauf/rechnungen/:id/ki', bearbeiten, async (req) => {
    mitBank(req);
    const { id } = idP.parse(req.params);
    const v = await paperlessNoetig();
    if (id < 0) throw new BusinessError('Zu dieser Überweisung gibt es keinen Beleg.', 404);
    const eigene = await eigeneKonten(v);
    return vereinsRechnungLesen(v, DB, id, eigene, sichtbarAus(req, v), (d) => rechnungMitKi(d, { verein: v.name, eigene, heute: heute() }));
  });

  app.post('/zahlungslauf/rechnungen/:id/pruefen', bearbeiten, async (req) => {
    mitBank(req);
    const { id } = idP.parse(req.params);
    const b = z.object({ daten, bestaetigt, ausfuehrung }).parse(req.body);
    vergangenheit(b.ausfuehrung);
    const v = id > 0 ? await paperlessNoetig() : await vereinLesen();
    const r = await change(req, (tx) => vereinsRechnungPruefen(v, tx, id, b.daten, b.bestaetigt, werAus(req), sichtbarAus(req, v)), { action: 'VEREINSRECHNUNG_PRUEFEN', reason: String(id) });
    return abschliessen(req, r, b.daten, b.ausfuehrung);
  });

  app.post('/zahlungslauf/rechnungen/:id/status', bearbeiten, async (req) => {
    const { id } = idP.parse(req.params);
    const b = z.object({ status: z.enum(['OFFEN', 'BEZAHLT', 'IGNORIERT']), grund: z.string().trim().max(500).nullish() }).parse(req.body);
    if (b.status !== 'OFFEN' && !b.grund) throw new BusinessError('Bitte einen Grund angeben (z. B. „per Lastschrift bezahlt“).');
    const v = id > 0 ? await paperlessNoetig() : await vereinLesen();
    return { text: await change(req, (tx) => vereinsRechnungStatus(v, tx, id, b.status, b.grund ?? null, werAus(req)), { action: 'VEREINSRECHNUNG_STATUS', reason: String(id) }) };
  });

  /** Foto, Scan, PDF oder QR-Code lesen, ohne etwas abzulegen; `ki` = auf Knopfdruck über die KI */
  app.post('/zahlungslauf/ueberweisung/lesen', { ...bearbeiten, bodyLimit: BELEG_MAX }, async (req) => {
    const b = z.object({ datei: z.string().min(1).max(200), inhalt: z.string().min(1, 'Die Datei ist leer.'), ki: z.boolean().default(false) }).parse(req.body);
    const { daten: inhalt } = dekodieren(b.datei, b.inhalt);
    const mime = belegdateiPruefen(inhalt);
    const v = await vereinLesen();
    const eigene = await eigeneKonten(v);
    const g = b.ki ? await rechnungMitKi(inhalt, { verein: v.name, eigene, heute: heute() }) : await belegVorschlag({ name: b.datei, mime, daten: inhalt }, eigene);
    return { ...g, hinweise: [...g.hinweise, ...await hinweiseLesen(DB, 0, g.daten.empfaenger ?? '', g.daten)] };
  });

  /**
   * Neue Überweisung speichern: mit Datei zuerst nach Paperless (Folgeaktion „Zahlung durch Verein“, Status „Offen“), ohne Datei als
   * Überweisung ohne Beleg. Braucht Paperless länger, folgt der Eintrag im Hintergrund; überwiesen wird dann erst aus der Liste.
   */
  app.post('/zahlungslauf/ueberweisung', { ...bearbeiten, bodyLimit: BELEG_MAX }, async (req) => {
    const b = z.object({ daten, bestaetigt, ausfuehrung, datei: z.string().min(1).max(200).nullish(), inhalt: z.string().nullish() }).parse(req.body);
    vergangenheit(b.ausfuehrung);
    const wer = werAus(req);
    if (!b.datei || !b.inhalt) {
      const r = await change(req, (tx) => ohneBelegSpeichern(tx, null, b.daten, b.bestaetigt, wer), { action: 'VEREINSRECHNUNG_PRUEFEN', reason: 'ohne Beleg' });
      return abschliessen(req, r, b.daten, b.ausfuehrung);
    }
    const v = await paperlessNoetig();
    const name = b.datei.split(/[\\/]/).pop()!.trim();
    const roh = dekodieren(name, b.inhalt).daten;
    dateiPruefen(name, roh.length);
    belegdateiPruefen(roh);
    // erst prüfen, dann ablegen: sonst läge der Beleg bei jeder Rückfrage noch einmal in Paperless
    const vorab = await neueUeberweisungPruefen(DB, b.daten, b.bestaetigt, wer);
    if (!vorab.ok) return { ok: false, id: null, text: 'Bitte zuerst die Auffälligkeiten prüfen.', hinweise: vorab.hinweise, lauf: null };
    const d = vorab.daten;
    const pl = paperless(v);
    const [typ] = await pl.ids('document_types', liste(v.fi_beleg_typen).slice(0, 1));
    const [pfad] = await pl.ids('storage_paths', liste(v.fi_beleg_pfad).slice(0, 1));
    const titel = `${d.empfaenger} ${d.zweck}`.slice(0, 120);
    let folge: number | null = null;
    const r = await hochladen(v, name, b.inhalt, {
      titel, datum: heute(), doktyp: typ ?? null, korrespondent: null, korrespondentNeu: d.empfaenger, tags: [], tagsNeu: [], speicherpfad: pfad ?? null, notiz: '', folgeaktion: FOLGEAKTION_VEREIN,
    }, wer.name, async (dok) => {
      if (folge) await uploadDokument(DB, folge, dok);
      await change(req, (tx) => belegNachtragen(tx, dok, d, wer), { action: 'VEREINSRECHNUNG_PRUEFEN', reason: String(dok) });
    });
    if (r.state === 'Negative') throw new BusinessError(r.text);
    folge = await change(req, (tx) => uploadMerken(tx, { dok_id: r.id, titel, datei: name, folgeaktion: FOLGEAKTION_VEREIN, einreicher: wer.name, benutzer_id: req.user?.id || null }), { action: 'UPLOAD', reason: FOLGEAKTION_VEREIN });
    if (!r.id) {
      return { ok: true, id: null, lauf: null, hinweise: [], text: 'Paperless verarbeitet den Beleg noch. Die Überweisung steht gleich geprüft unter „Offene Auszahlungen“; überwiesen wird von dort. Bitte nicht noch einmal hochladen.' };
    }
    void qualifizierungStarten(r.id, false, `Neue Überweisung (${wer.name})`).catch((e) => req.log.warn({ err: e, dok: r.id }, 'Paperless-Qualifizierung nicht gestartet'));
    const id = r.id;
    const s = await change(req, (tx) => vereinsRechnungPruefen(v, tx, id, d, [...b.bestaetigt, ...vorab.hinweise.map((h) => h.text)], wer), { action: 'VEREINSRECHNUNG_PRUEFEN', reason: String(id) });
    return abschliessen(req, { ...s, text: s.ok ? `Beleg ${id} abgelegt. ${s.text}` : s.text }, d, b.ausfuehrung);
  });

  /** steht der Knopf „Mit KI neu lesen“ zur Verfügung? */
  app.get('/zahlungslauf/ueberweisung/vorgaben', bearbeiten, async () => {
    const v = await vereinLesen();
    return { ki: kiVerfuegbar(), paperless: plAktiv(v) };
  });
}
