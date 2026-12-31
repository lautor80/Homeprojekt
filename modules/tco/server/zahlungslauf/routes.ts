import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { heute } from '../../../../server/src/datum.js';
import { istTarget2Tag, plusTage } from '../../../../server/src/lib/sepa.js';
import { bankdatenErforderlich, bankSchutz } from '../bankdaten.js';
import { DB, plAktiv, vereinLesen } from '../verein.js';
import { konfigLesen as sollKonfig } from '../soll/logik.js';
import { ueberweisungBestaetigen, ueberweisungZahlung, ueberweisungsBelege } from '../fi/ueberweisung.js';
import { jtNachweisAblegen } from '../jt/routes.js';
import {
  eRechnungStatus, freigabePruefen, jahressummen, konfigLesen, konfigSpeichern, laeufeLesen, laufAnlegen, laufAusgefuehrt, laufDatei, laufFreigeben, laufLesen,
  laufStornieren, offeneLesen, pauschalenHinweis, QUELLEN, VERGUETUNG, type NeuPosition, type Offen, type Wer,
} from './logik.js';
import { alsOffen, vereinsRechnungBezahlt, vereinsRechnungen } from './vereinsrechnung.js';
import { ueberweisungRoutes } from './ueberweisung-routes.js';
import { giroDaten } from '../upload/zahlung.js';

export const P_ZL = {
  display: 'tco.zahlungslauf:display',
  edit: 'tco.zahlungslauf:edit',
  freigeben: 'tco.zahlungslauf:freigeben',
  admin: 'tco.zahlungslauf:admin',
};

const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const idP = z.object({ id: z.coerce.number().int().positive() });
const quelle = z.enum(['JT', 'BELEG', 'RECHNUNG', 'VEREIN', 'FREI']);

/** Claude bzw. jede andere Maschine kommt über einen API-Schlüssel – dann gilt das Vier-Augen-Prinzip immer */
export const werAus = (req: FastifyRequest): Wer => ({
  name: req.user?.apiKey ? `Claude (${req.user.apiKey.name}) im Auftrag von ${req.user.displayName}` : req.user?.displayName || req.user?.username || 'unbekannt',
  id: req.user?.apiKey ? null : req.user?.id ?? null,
  claude: !!req.user?.apiKey,
});

const maske = (iban: string | null, klar: boolean) => (!iban || klar ? iban : `${iban.slice(0, 4)} •••• ${iban.slice(-4)}`);

/** Erstattungen an Einreicher aus den FI-Belegen (Paperless) mit Bankverbindung aus dem Mitgliederstamm */
async function belegeLesen(): Promise<{ belege: Offen[]; fehler: string | null }> {
  const v = await vereinLesen();
  if (!plAktiv(v)) return { belege: [], fehler: null };
  try {
    const out: Offen[] = [];
    for (const b of await ueberweisungsBelege(v, DB)) {
      if (b.erledigt) continue;
      const z = await ueberweisungZahlung(v, DB, b.id, null, null).catch(() => null);
      out.push({
        quelle: 'BELEG', ref: String(b.id), adrnr: z?.adrnr ?? null, empfaenger: z?.empfaenger || b.einreicher || `Beleg ${b.id}`,
        iban: z?.iban ?? null, bic: z?.bic ?? null, betrag: z?.betrag ?? b.betrag ?? 0, zweck: z?.zweck || `Erstattung ${b.titel || `Beleg ${b.id}`}`,
        verguetungsart: null, datum: b.hochgeladen ?? b.datum, hinweis: z?.hinweis ?? (z ? null : 'Zahlungsdaten konnten nicht ermittelt werden.'),
      });
    }
    return { belege: out, fehler: null };
  } catch (e) {
    return { belege: [], fehler: `Erstattungen aus Paperless konnten nicht gelesen werden: ${(e as Error).message}` };
  }
}

/** Zahlungen durch den Verein: Lieferantenrechnungen aus Paperless und Überweisungen ohne Beleg */
async function vereinLesenOffen(): Promise<{ belege: Offen[]; fehler: string | null }> {
  try {
    return { belege: alsOffen(await vereinsRechnungen(await vereinLesen(), DB)), fehler: null };
  } catch (e) {
    return { belege: [], fehler: `Rechnungen „Zahlung durch Verein“ aus Paperless konnten nicht gelesen werden: ${(e as Error).message}` };
  }
}

/** Vorschlag Ausführung: nächster Bankarbeitstag ab morgen */
function ausfuehrungVorschlag(): string {
  let d = plusTage(heute(), 1);
  while (!istTarget2Tag(d)) d = plusTage(d, 1);
  return d;
}

export async function zahlungslaufRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_ZL.display) };
  const bearbeiten = { preHandler: requireAuth(P_ZL.edit) };

  app.get('/zahlungslauf/init', lesen, async (req) => {
    const k = await konfigLesen(DB);
    const sb = bankSchutz(req);
    const [einreicher, rechnungen] = await Promise.all([belegeLesen(), vereinLesenOffen()]);
    const fehler = [einreicher.fehler, rechnungen.fehler].filter(Boolean).join(' ') || null;
    const offen = await offeneLesen(DB, [...einreicher.belege, ...rechnungen.belege]);
    const jahr = Number(heute().slice(0, 4));
    const summen = await jahressummen(DB, k, [...new Set(offen.map((o) => o.adrnr).filter(Boolean) as string[])], jahr);
    const verein = await sollKonfig(DB, await vereinLesen());
    return {
      konfig: k, quellen: QUELLEN, verguetung: VERGUETUNG, ausfuehrung: ausfuehrungVorschlag(), bankKlar: sb.klar, belegeFehler: fehler,
      auftraggeber: { name: verein.gl_name, iban: maske(verein.iban || null, sb.klar) },
      offen: offen.map((o) => ({ ...o, iban: maske(o.iban, sb.klar), pauschale: pauschalenHinweis(summen.get(o.adrnr ?? ''), o.betrag, k.warnung_prozent) })),
      laeufe: await laeufeLesen(DB),
      jahressummen: [...summen.values()],
    };
  });

  /** Freigabe-Vorschau für eine Auswahl (ohne Speichern) */
  app.post('/zahlungslauf/pruefen', lesen, async (req) => {
    const b = z.object({ positionen: z.array(z.object({ quelle, betrag: z.number() })) }).parse(req.body);
    return freigabePruefen(await konfigLesen(DB), b.positionen, !!req.user?.apiKey);
  });

  app.post('/zahlungslauf/laeufe', bearbeiten, async (req) => {
    const b = z.object({
      ausfuehrung: datum,
      bezeichnung: z.string().trim().max(100).nullish(),
      auswahl: z.array(z.object({ quelle: z.enum(['JT', 'BELEG', 'RECHNUNG', 'VEREIN']), ref: z.string().max(40) })).default([]),
      frei: z.array(z.object({
        adrnr: z.string().max(10).nullish(), empfaenger: z.string().trim().min(1, 'Bitte den Empfänger angeben').max(70),
        iban: z.string().max(42), bic: z.string().max(11).nullish(), betrag: z.number().positive().max(100000), zweck: z.string().trim().min(1, 'Bitte einen Verwendungszweck angeben').max(140),
      })).default([]),
    }).parse(req.body);
    if (b.ausfuehrung < heute()) throw new BusinessError('Das Ausführungsdatum liegt in der Vergangenheit.');
    const wer = werAus(req);
    const k = await konfigLesen(DB);
    // offene Auszahlungen frisch lesen: Betrag, IBAN und Name kommen aus der Quelle, nicht vom Aufrufer
    const brauchtBelege = b.auswahl.some((a) => a.quelle === 'BELEG');
    const nichts = { belege: [], fehler: null };
    const teile = [brauchtBelege ? await belegeLesen() : nichts, b.auswahl.some((a) => a.quelle === 'VEREIN') ? await vereinLesenOffen() : nichts];
    for (const t of teile) if (t.fehler) throw new BusinessError(t.fehler);
    const offen = await offeneLesen(DB, teile.flatMap((t) => t.belege));
    const pos: NeuPosition[] = [];
    for (const a of b.auswahl) {
      const o = offen.find((x) => x.quelle === a.quelle && x.ref === a.ref);
      if (!o) throw new BusinessError(`Die Auszahlung ${a.ref} ist nicht mehr offen oder steht schon in einem Lauf.`);
      if (!o.iban) throw new BusinessError(`${o.empfaenger}: ${o.hinweis ?? 'keine IBAN'}`);
      pos.push({ quelle: o.quelle, ref: o.ref, adrnr: o.adrnr, empfaenger: o.empfaenger, iban: o.iban, bic: o.bic, betrag: o.betrag, zweck: o.zweck, verguetungsart: o.verguetungsart, hinweis: null });
    }
    for (const f of b.frei) pos.push({ quelle: 'FREI', ref: '', adrnr: f.adrnr ? f.adrnr.padStart(10, '0') : null, empfaenger: f.empfaenger, iban: f.iban, bic: f.bic ?? null, betrag: f.betrag, zweck: f.zweck, verguetungsart: null, hinweis: null });
    // Pauschalen-Hinweis je Position festhalten (Jahr der Ausführung)
    const summen = await jahressummen(DB, k, [...new Set(pos.map((p) => p.adrnr).filter(Boolean) as string[])], Number(b.ausfuehrung.slice(0, 4)));
    const lauf = new Map<string, number>();
    for (const p of pos) {
      if (!p.adrnr) continue;
      const s = summen.get(p.adrnr);
      if (!s) continue;
      const h = pauschalenHinweis({ ...s, geplant: s.geplant + (lauf.get(p.adrnr) ?? 0) }, p.betrag, k.warnung_prozent);
      lauf.set(p.adrnr, (lauf.get(p.adrnr) ?? 0) + p.betrag);
      p.hinweis = h?.text ?? null;
    }
    return change(req, (tx) => laufAnlegen(tx, k, { ausfuehrung: b.ausfuehrung, bezeichnung: b.bezeichnung ?? null, positionen: pos }, wer), { action: 'ZAHLUNGSLAUF_ANLEGEN' });
  });

  app.get('/zahlungslauf/laeufe/:id', lesen, async (req) => {
    const l = await laufLesen(DB, idP.parse(req.params).id);
    const klar = bankSchutz(req).klar;
    return { ...l, positionen: l.positionen.map((p) => ({ ...p, iban: maske(p.iban as string, klar) })) };
  });

  app.post('/zahlungslauf/laeufe/:id/freigeben', { preHandler: requireAuth(P_ZL.freigeben) }, async (req) => {
    const { id } = idP.parse(req.params);
    return { text: await change(req, (tx) => laufFreigeben(tx, id, werAus(req)), { action: 'ZAHLUNGSLAUF_FREIGABE' }) };
  });

  /** SEPA-Überweisungsdatei erzeugen (Status „Datei erzeugt“); bei Fehlern kommen die Prüfmeldungen zurück */
  app.post('/zahlungslauf/laeufe/:id/datei', bearbeiten, async (req) => {
    bankdatenErforderlich(bankSchutz(req), 'Die SEPA-Überweisungsdatei');
    const { id } = idP.parse(req.params);
    const verein = await sollKonfig(DB, await vereinLesen());
    const jetzt = new Date();
    const zeit = jetzt.toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour12: false });
    const r = await change(req, (tx) => laufDatei(tx, id, { name: verein.gl_name, iban: verein.iban, bic: verein.bic || null }, { heute: heute(jetzt), zeit }, werAus(req)), { action: 'ZAHLUNGSLAUF_DATEI' });
    if (!r.xml) return { ok: false, meldungen: r.meldungen, text: 'Die Datei wurde nicht erzeugt – bitte die Prüfmeldungen ansehen.' };
    return { ok: true, meldungen: r.meldungen, text: `Überweisungsdatei zu Lauf ${id} erzeugt – sie wird heruntergeladen. Bitte im Online-Banking hochladen und mit TAN bestätigen.` };
  });

  /** gespeicherte Datei herunterladen – enthält alle IBANs im Klartext */
  app.get('/zahlungslauf/laeufe/:id/datei', bearbeiten, async (req, reply) => {
    bankdatenErforderlich(bankSchutz(req), 'Die SEPA-Überweisungsdatei');
    if (req.user?.apiKey) throw new BusinessError('Die Überweisungsdatei gibt es nur in einer Anmeldung mit Kennwort.', 403);
    const { id } = idP.parse(req.params);
    const [l] = await DB`select xml, status from tco.zahlungslaeufe where id = ${id}`;
    if (!l?.xml) throw new BusinessError('Zu diesem Lauf ist keine Datei gespeichert.');
    if (l.status === 'STORNIERT') throw new BusinessError('Der Zahlungslauf ist storniert.');
    return reply.type('application/xml; charset=utf-8').header('content-disposition', `attachment; filename="TCO_Zahlungslauf_${id}.xml"`).send(l.xml);
  });

  /**
   * QR-Code für die Banking-App – nur bei einer einzigen Position: Die App überweist einzeln, bei mehreren wäre leicht eine
   * vergessen. Freigegeben sein muss der Lauf wie für die Datei.
   */
  app.get('/zahlungslauf/laeufe/:id/girocode', bearbeiten, async (req) => {
    bankdatenErforderlich(bankSchutz(req), 'Der QR-Code');
    if (req.user?.apiKey) throw new BusinessError('Den QR-Code gibt es nur in einer Anmeldung mit Kennwort.', 403);
    const l = await laufLesen(DB, idP.parse(req.params).id) as unknown as { status: string; positionen: Record<string, any>[] };
    if (l.status !== 'FREIGEGEBEN' && l.status !== 'EXPORTIERT') throw new BusinessError('Der Zahlungslauf ist nicht zum Überweisen freigegeben.');
    if (l.positionen.length !== 1) throw new BusinessError('Den QR-Code gibt es nur für Läufe mit einer Position. Bitte die Überweisungsdatei verwenden.');
    const [p] = l.positionen;
    return giroDaten({ empfaenger: p.empfaenger, iban: p.iban, bic: p.bic, betrag: p.betrag, zweck: p.zweck });
  });

  app.post('/zahlungslauf/laeufe/:id/storno', bearbeiten, async (req) => {
    const { id } = idP.parse(req.params);
    const { grund } = z.object({ grund: z.string().trim().min(1, 'Bitte einen Grund angeben').max(200) }).parse(req.body);
    return { text: await change(req, (tx) => laufStornieren(tx, id, grund, werAus(req)), { action: 'ZAHLUNGSLAUF_STORNO', reason: grund }) };
  });

  /**
   * Ausgeführt: Lauf abschließen und je Quelle als bezahlt kennzeichnen – Zeitnachweis Jugendtraining neu ablegen mit
   * Zahldatum, Beleg in Paperless auf „gezahlt“. Scheitert eine Quelle, bleibt der Lauf ausgeführt; der Hinweis nennt sie.
   */
  app.post('/zahlungslauf/laeufe/:id/ausgefuehrt', bearbeiten, async (req) => {
    const { id } = idP.parse(req.params);
    const wer = werAus(req);
    const r = await change(req, (tx) => laufAusgefuehrt(tx, id, wer), { action: 'ZAHLUNGSLAUF_AUSGEFUEHRT' });
    const v = await vereinLesen();
    const hinweise: string[] = [];
    let ok = 0;
    for (const p of r.positionen) {
      try {
        if (p.quelle === 'JT') {
          const [adr, monat] = p.quelle_ref.split('|');
          await jtNachweisAblegen(req, adr, monat, r.ausfuehrung);
          ok++;
        } else if (p.quelle === 'BELEG') {
          await change(req, (tx) => ueberweisungBestaetigen(v, tx, Number(p.quelle_ref), wer.name), { action: 'UPLOAD_ERLEDIGT', reason: p.quelle_ref });
          ok++;
        } else if (p.quelle === 'VEREIN') {
          hinweise.push(...await change(req, (tx) => vereinsRechnungBezahlt(v, tx, Number(p.quelle_ref), id, wer), { action: 'VEREINSRECHNUNG_STATUS', reason: p.quelle_ref }));
          ok++;
        } else if (p.quelle === 'RECHNUNG') {
          await change(req, (tx) => eRechnungStatus(tx, Number(p.quelle_ref), 'BEZAHLT', `Zahlungslauf ${id}`, wer.name), { action: 'ERECHNUNG_STATUS', reason: p.quelle_ref });
          ok++;
        }
      } catch (e) {
        hinweise.push(`${QUELLEN[p.quelle]} ${p.quelle_ref}: ${(e as Error).message} – bitte von Hand als bezahlt kennzeichnen.`);
      }
    }
    return { text: `Zahlungslauf ${id} als ausgeführt gekennzeichnet${ok ? `, ${ok} Quelle${ok === 1 ? '' : 'n'} als bezahlt vermerkt` : ''}.`, hinweise };
  });

  // ---------------------------------------------------------------- Neue Überweisung und Rechnungen „Zahlung durch Verein“
  ueberweisungRoutes(app, P_ZL, werAus);

  // ---------------------------------------------------------------- E-Rechnungen aus dem Dokumenteneingang
  app.get('/zahlungslauf/erechnungen', lesen, async () => ({
    erechnungen: await DB`select id, datei, format, quelle, art, nummer, to_char(rechnungsdatum, 'YYYY-MM-DD') as rechnungsdatum,
                                 to_char(faellig_am, 'YYYY-MM-DD') as faellig_am, lieferant, zahlbetrag::float8 as zahlbetrag, waehrung, iban is not null as mit_bank,
                                 status, status_grund, status_von, eingegangen_am, vorgang_id
                            from tco.erechnungen order by (status = 'OFFEN') desc, coalesce(faellig_am, rechnungsdatum) desc nulls last, id desc limit 500`,
  }));

  /** XML (maßgebliche Rechnung) herunterladen */
  app.get('/zahlungslauf/erechnungen/:id/xml', lesen, async (req, reply) => {
    const [r] = await DB`select nummer, xml from tco.erechnungen where id = ${idP.parse(req.params).id}`;
    if (!r) throw new BusinessError('E-Rechnung nicht gefunden.', 404);
    return reply.header('Content-Type', 'application/xml; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="E-Rechnung-${String(r.nummer).replace(/[^\w.-]+/g, '_')}.xml"`).send(r.xml);
  });

  app.post('/zahlungslauf/erechnungen/:id/status', bearbeiten, async (req) => {
    const { id } = idP.parse(req.params);
    const b = z.object({ status: z.enum(['OFFEN', 'BEZAHLT', 'IGNORIERT']), grund: z.string().trim().max(500).nullish() }).parse(req.body);
    if (b.status !== 'OFFEN' && !b.grund) throw new BusinessError('Bitte einen Grund angeben (z. B. „per Lastschrift bezahlt“).');
    return { text: await change(req, (tx) => eRechnungStatus(tx, id, b.status, b.grund ?? null, werAus(req).name), { action: 'ERECHNUNG_STATUS', reason: String(id) }) };
  });

  // ---------------------------------------------------------------- Einstellungen
  app.get('/zahlungslauf/konfig', { preHandler: requireAuth(P_ZL.admin) }, async () => ({ konfig: await konfigLesen(DB), quellen: QUELLEN }));

  app.put('/zahlungslauf/konfig', { preHandler: requireAuth(P_ZL.admin) }, async (req) => {
    const k = z.object({
      freigabe_aktiv: z.boolean(),
      grenze_position: z.number().min(0).max(100000).nullable(),
      grenze_lauf: z.number().min(0).max(1000000).nullable(),
      freigabefrei: z.array(quelle).default([]),
      ul_grenze: z.number().min(0).max(100000),
      ea_grenze: z.number().min(0).max(100000),
      warnung_prozent: z.number().int().min(1).max(100),
    }).parse(req.body);
    await change(req, (tx) => konfigSpeichern(tx, k, werAus(req).name), { action: 'ZAHLUNGSLAUF_CFG' });
    return { text: 'Einstellungen des Zahlungslaufs gespeichert.' };
  });
}
