import type { FastifyInstance, FastifyRequest } from 'fastify';
import { belegLesen, belegVerwerfen, bildLesen, kandidaten, kundeAendern, namenAbgleichen, rechnungenZuPersonen, sammelRechnungen, sammelSpieltage, spieltagPersonen } from './sammel.js';
import { abgerechneteErkennen, winterKontrolle } from './winterkontrolle.js';
import { winterkontrollePdf } from './winterkontrolle-pdf.js';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { hallenAuswertung } from './auswertung.js';
import { saisonVon } from './auswertung-regeln.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB, paperless, plAktiv, vereinLesen } from '../verein.js';
import { halleDokumentPruefen } from '../dokumentfreigabe.js';
import { dat, heute } from '../format.js';
import { kontaktLesen } from '../kommunikation.js';
import {
  aboEinzeln, aboSerie, adrnrErmitteln, autoBuchen, autoVorschau, irrelevant, kanalSichern, manuellePosition,
  personDetail, personenLesen, positionEntfernen, positionenLesen, positionenNummerieren, positionAendern, rechnungAnlegen,
  rechnungenLesen, statusSetzen, zuordnen, type Selektion,
} from './daten.js';
import { ep3Abgleich, ep3Importieren, ep3UeberN8n, zeitraumDerBuchungen, type ImportDetail } from './ep3.js';
import { MAIL_PLATZHALTER, sammelMailVorlageLesen, sammelversand, versandSperreSetzen, versandSperren, versandVorschlag } from './sammelversand.js';
import { rechnungMailText } from './mailtext.js';
import {
  mailTexte, mailVersand, ohneZahlbetrag, paperlessNotiz, rechnungDrucken, rechnungPdfErzeugen, whatsappBestaetigen, whatsappText,
  whatsappVorbereiten, type Schreiber,
} from './versand.js';
import {
  fensterZusammenfassen, gueltigBis, preisePruefen, PREISGRUPPEN, type PflegeFenster, type PflegeProdukt,
} from './preis.js';
import { zahlLesen } from '../../../../server/src/zahlen.js';
import { vorkassePersonSetzen } from '../platz/vorkasse-person.js';
import { autoMitZahler, familienHinweis, hauptzahler, kandidaten as zfKandidaten, rechnungAnZahler, zahlerRechnungJeLauf, zuruecknehmen, zusammenfassen, type ZusammenfassenErgebnis } from './zusammenfassen.js';

export const P_HALLE = {
  display: 'tco.halle:display',
  edit: 'tco.halle:edit',
  versand: 'tco.halle:versand',
  preise: 'tco.halle:preise',
  /** Hallenauswertung (wer bucht wann, Vorhersage) – eigenes Recht seit 17.12.2026 */
  auswertung: 'tco.halle:auswertung',
};

/** Kunde der App „Rechnungen verwalten“ (Neuanlage im Dialog „Rechnung ohne Buchung“, Anschrift bearbeiten) – Nachname oder Firma Pflicht */
const kundeSchema = z.object({
  firma: z.string().max(80).nullish(), vorname: z.string().max(60).nullish(), nachname: z.string().max(60).nullish(),
  email: z.string().max(120).nullish(), telefon: z.string().max(40).nullish(),
  strasse: z.string().max(80).nullish(), plz: z.string().max(10).nullish(), ort: z.string().max(60).nullish(),
});
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const selSchema = z.object({
  status: z.string().optional().transform((s) => (s ? s.split(',').filter(Boolean) : [])),
  von: z.string().optional(),
  bis: z.string().optional(),
  buchungen: z.string().optional().transform((s) => s !== '0'),
  zahlweg: z.enum(['VORKASSE', 'ONLINE']).optional().or(z.literal('')),
});
const sel = (q: unknown): Selektion => {
  const s = selSchema.parse(q);
  return { status: s.status, druckVon: s.von || null, druckBis: s.bis || null, buchungen: s.buchungen, zahlweg: s.zahlweg || null };
};
/** „1,5“ → 1.5; leer → undefined */
const dezimal = (v: unknown) => (typeof v === 'string' ? (zahlLesen(v) ?? undefined) : v);
const w = (req: FastifyRequest): Schreiber => (fn) => change(req, fn);
const benutzer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';

export async function halleRoutes(app: FastifyInstance) {
  // Hallenauswertung (Konzept 17.12.2026): wer bucht wann – Namen nur mit „Einzelwerte sehen“, sonst „Bucher 1, 2 …“
  app.get('/halle/auswertung', { preHandler: requireAuth(P_HALLE.auswertung) }, async (req) => {
    const q = z.object({ saison: z.coerce.number().int().min(2000).max(2100).optional() }).parse(req.query);
    const h = heute();
    return hallenAuswertung(DB, { start: q.saison ?? saisonVon(h), heute: h, namen: can(req, 'tco.werte:einzeln') });
  });
  // ---------------------------------------------------------------- Lesen
  app.get('/halle/personen', { preHandler: requireAuth(P_HALLE.display) }, async (req) => {
    return personenLesen(DB, await vereinLesen(), sel(req.query));
  });

  app.get('/halle/person', { preHandler: requireAuth(P_HALLE.display) }, async (req) => {
    const { kunde } = z.object({ kunde: z.string().min(1) }).parse(req.query);
    const d = await personDetail(DB, await vereinLesen(), kunde, sel(req.query));
    // Hauptzahler und offene Rechnungen der Familie: „Rechnung an …“ in der Zuordnung und Hinweis „Zusammenfassen“
    return { ...d, ...(await familienHinweis(DB, kunde, d.adrnr, d.rechnungen)) };
  });

  app.get('/halle/rechnungen/:rgnr', { preHandler: requireAuth(P_HALLE.display) }, async (req) => {
    const { rgnr } = z.object({ rgnr: z.string() }).parse(req.params);
    const [k] = await rechnungenLesen(DB, null, undefined, rgnr);
    if (!k) throw new BusinessError(`Rechnung ${rgnr} nicht gefunden`);
    return { kopf: k, positionen: await positionenLesen(DB, rgnr) };
  });

  /** Freigabelink und Notizen der jüngsten Fassung (READ_PAPERLESS_DETAILS) */
  app.get('/halle/rechnungen/:rgnr/paperless', { preHandler: requireAuth(P_HALLE.display) }, async (req) => {
    const { rgnr } = z.object({ rgnr: z.string() }).parse(req.params);
    const v = await vereinLesen();
    const [k] = await DB`select doknr from tco.rgkopf where rgnr_txt = ${rgnr}`;
    if (!k?.doknr || !plAktiv(v)) return { doknr: k?.doknr ?? null, link: null, notizen: [], versionen: [], ansicht: null };
    const pl = paperless(v);
    const id = Number(k.doknr);
    try {
      const versionen = await pl.versionen(id);
      const neueste = versionen[versionen.length - 1]?.id ?? id;
      return {
        doknr: k.doknr,
        link: await pl.freigabelink(neueste, 30),
        notizen: await pl.notizen(id),
        versionen,
        ansicht: await pl.ansichtUrl(id),
      };
    } catch (e) {
      return { doknr: k.doknr, link: null, notizen: [], versionen: [], ansicht: null, fehler: `Paperless-Dokument ${id} nicht lesbar – ${(e as Error).message}` };
    }
  });

  /** PDF einer Paperless-Fassung durchreichen (`?root=<Stammdokument>` für Fassungen eines Neudrucks) */
  app.get('/halle/paperless/:id/pdf', { preHandler: requireAuth(P_HALLE.display) }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    // root = Stammdokument der Rechnung, wenn eine Fassung (Neudruck) geöffnet wird
    const { root } = z.object({ root: z.coerce.number().int().positive().optional() }).parse(req.query);
    const v = await vereinLesen();
    await halleDokumentPruefen(DB, v, id, root);
    const d = await paperless(v).download(id);
    return reply.type(d.contentType).header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(d.filename)}`).send(d.data);
  });

  app.get('/halle/rechnungen/:rgnr/zahlungen', { preHandler: requireAuth(P_HALLE.display) }, async (req) => {
    const { rgnr } = z.object({ rgnr: z.string() }).parse(req.params);
    return DB`select z.fibeleg, z.betrag::float8 as betrag,
                     (select min(f.datum)::text from tco.fibuchungen f where f.internenr = z.fibeleg) as datum,
                     (select f.text from tco.fibuchungen f where f.internenr = z.fibeleg order by f.posnr limit 1) as text
                from tco.rgtz z where z.rgnr_txt = ${rgnr} order by 3`;
  });

  app.get('/halle/rechnungen/:rgnr/pdf', { preHandler: requireAuth(P_HALLE.display) }, async (req, reply) => {
    const { rgnr } = z.object({ rgnr: z.string() }).parse(req.params);
    const { pdf } = await rechnungPdfErzeugen(DB, await vereinLesen(), rgnr);
    return reply.type('application/pdf').header('content-disposition', `inline; filename="Rechnung_${rgnr}.pdf"`).send(pdf);
  });

  app.get('/halle/rechnungen/:rgnr/mailtext', { preHandler: requireAuth(P_HALLE.display) }, async (req) => {
    const { rgnr } = z.object({ rgnr: z.string() }).parse(req.params);
    const q = z.object({ rgnrs: z.string().optional() }).parse(req.query);
    const v = await vereinLesen();
    const [k] = await DB`select kunde, adrnr, doknr from tco.rgkopf where rgnr_txt = ${rgnr}`;
    if (!k) throw new BusinessError(`Rechnung ${rgnr} nicht gefunden`);
    const kontakt = await kontaktLesen(DB, k.adrnr ?? await adrnrErmitteln(DB, k.kunde));
    let link: string | null = null;
    if (k.doknr && plAktiv(v)) {
      try {
        const pl = paperless(v);
        link = await pl.freigabelink(await pl.neuesteVersion(Number(k.doknr)), 30);
      } catch { link = null; }
    }
    const rgnrs = q.rgnrs ? q.rgnrs.split(',') : [rgnr];
    return {
      an: kontakt?.email ?? '',
      mobil: kontakt?.mobil ?? '',
      link,
      ...(await rechnungMailText(DB, v, kontakt?.vorname ?? '', rgnrs, rgnrs.length === 1 ? link : null)),
      whatsapp: whatsappText(v, kontakt?.vorname ?? '', await ohneZahlbetrag(DB, rgnrs)),
    };
  });

  // ---------------------------------------------------------------- Import
  app.post('/halle/import/datei', { preHandler: requireAuth(P_HALLE.edit), bodyLimit: 20 * 1024 * 1024 }, async (req) => {
    const { name, data } = z.object({ name: z.string(), data: z.string() }).parse(req.body);
    const buf = Buffer.from(data.replace(/^data:[^,]*,/, ''), 'base64');
    const r = await change(req, (tx) => ep3Importieren(tx, buf), { action: 'EP3_IMPORT', reason: name });
    return { ...r, datei: name };
  });

  /** Stichtag „Buchungen abrechnen ab“ für den Hinweis im Importdialog (#103) */
  app.get('/halle/import/info', { preHandler: requireAuth(P_HALLE.edit) }, async () => ({ stichtag: (await vereinLesen()).halle_stichtag }));

  /**
   * EP3-Abgleich (#20): simuliert den Import über n8n (nur Buchungen ab heute − 5 Tagen anfordern) und meldet Buchungen, die in den
   * letzten 5 Tagen in EP3 angelegt wurden und im Portal fehlen – schreibt nichts. Ohne Abweichung blendet die Oberfläche die
   * Import-Knöpfe aus; nicht eingerichtet/nicht erreichbar → `pruefbar: false` (Knöpfe bleiben).
   */
  app.get('/halle/import/abgleich', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const v = await vereinLesen();
    const h = heute();
    if (!v.n8n_ep3_url) return { pruefbar: false, text: 'EP3-Import über n8n ist nicht eingerichtet.', fehlend: [] };
    const ab = (() => { const d = new Date(`${h}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 5); return d.toISOString().slice(0, 10); })();
    try {
      const j = await ep3UeberN8n(v, benutzer(req), ab);
      const r = await ep3Abgleich(DB, j.bookings_csv, h, 5);
      return {
        pruefbar: true, ...r,
        text: r.fehlend.length
          ? `${r.fehlend.length} Buchung(en) seit ${dat(r.ab)} in EP3 angelegt, aber nicht im Portal – bitte EP3 importieren.`
          : `EP3 abgeglichen: keine neuen Buchungen seit ${dat(r.ab)} (${r.geprueft} geprüft).`,
      };
    } catch (e) {
      return { pruefbar: false, text: `EP3-Abgleich nicht möglich: ${(e as Error).message}`, fehlend: [] };
    }
  });

  app.post('/halle/import/n8n', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    // optional: Buchungen ab Datum anfordern (Zeitraum verlängern, #103)
    const { ab } = z.object({ ab: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT').nullish() }).parse(req.body ?? {});
    const v = await vereinLesen();
    const j = await ep3UeberN8n(v, benutzer(req), ab ?? null);
    const out: { datei: string; ok: boolean; text: string; details?: ImportDetail[]; personenNeu?: string[] }[] = [];
    for (const [datei, inhalt] of [['Kunden', j.kunden_csv], ['Texte', j.texte_csv], ['Buchungen', j.bookings_csv], ['Events', j.events_csv]] as const) {
      if (!inhalt) continue;
      try {
        const r = await change(req, (tx) => ep3Importieren(tx, inhalt), { action: 'EP3_IMPORT', reason: `n8n ${datei}` });
        out.push({ datei, ok: r.ok, text: r.text, details: r.details, personenNeu: r.personenNeu });
      } catch (e) {
        out.push({ datei, ok: false, text: (e as Error).message });
      }
    }
    // tatsächlich gelieferter Zeitraum der Buchungen – und ob der Workflow ein angefordertes „ab“ übernommen hat
    const zr = zeitraumDerBuchungen(j.bookings_csv);
    const geliefert = zr ? `Buchungen vom ${dat(zr.von)} bis ${dat(zr.bis)} geliefert` : 'keine Buchungen geliefert';
    if (ab && j.ab !== ab) {
      out.push({ datei: 'Zeitraum', ok: false, text: `Angefordert ab ${dat(ab)}, der n8n-Workflow übernimmt den Zeitraum aber nicht · ${geliefert} · Bitte den Workflow „TCO EP3 Import Portal“ aus docs/n8n/tco-ep3-import.json übernehmen` });
    } else {
      out.push({ datei: 'Zeitraum', ok: true, text: `${ab ? `Angefordert ab ${dat(ab)} · ` : 'Standardzeitraum des Workflows · '}${geliefert}` });
    }
    return out;
  });

  // ---------------------------------------------------------------- Rechnungen und Zuordnung
  app.post('/halle/rechnungen', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { kunde } = z.object({ kunde: z.string().min(1) }).parse(req.body);
    const rgnr = await change(req, (tx) => rechnungAnlegen(tx, kunde));
    return { rgnr_txt: rgnr };
  });

  // ---------------------------------------------------------------- Rechnungen ohne Hallenbuchung (Sammelrechnung)
  app.get('/halle/sammel/kandidaten', { preHandler: requireAuth(P_HALLE.edit) }, async () => kandidaten(DB));

  /** Namen (eine Person je Zeile) mit Mitgliedern und Kunden abgleichen */
  app.post('/halle/sammel/namen', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { text } = z.object({ text: z.string().max(20_000) }).parse(req.body);
    return namenAbgleichen(text, await kandidaten(DB));
  });

  /** bestehende Rechnungen der gewählten Personen (zum Anhängen der Position) */
  app.post('/halle/sammel/rechnungen', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { keys } = z.object({ keys: z.array(z.string().regex(/^[MK]:\w+$/)).max(300) }).parse(req.body);
    return rechnungenZuPersonen(DB, keys);
  });

  /** Bild aus der Zwischenablage → in Paperless ablegen (DOKID), Text (OCR) → Namensabgleich */
  app.post('/halle/sammel/bild', { preHandler: requireAuth(P_HALLE.edit), bodyLimit: 15 * 1024 * 1024 }, async (req) => {
    const { bild } = z.object({ bild: z.string().regex(/^data:image\/[\w+.-]+;base64,/, 'Bitte ein Bild einfügen.') }).parse(req.body);
    const mime = bild.slice(5, bild.indexOf(';'));
    const r = await bildLesen(await vereinLesen(), Buffer.from(bild.slice(bild.indexOf(',') + 1), 'base64'), mime);
    return { ...r, treffer: namenAbgleichen(r.text, await kandidaten(DB)) };
  });

  /** vorhandenen Paperless-Beleg per DOKID erneut lesen */
  app.post('/halle/sammel/dokid', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { dokid } = z.object({ dokid: z.coerce.number().int().positive('Bitte eine DOKID angeben.') }).parse(req.body);
    const r = await belegLesen(await vereinLesen(), dokid);
    return { ...r, treffer: namenAbgleichen(r.text, await kandidaten(DB)) };
  });

  /** Spieltage der Winterhallenrunde mit Spielbericht (eigene Mannschaft bzw. SG) – Kosten anteilig der Einsätze verteilen */
  app.get('/halle/sammel/spieltage', { preHandler: requireAuth(P_HALLE.edit) }, async () => {
    // schon anders in Rechnungen übernommene Spieltage zuerst als abgerechnet kennzeichnen – angeboten werden nur offene
    await abgerechneteErkennen(DB);
    return sammelSpieltage(DB);
  });

  /** Spieler eines Spieltags mit ihren Einsätzen (Einzel und Doppel) als Gewicht für die Aufteilung */
  app.post('/halle/sammel/spieltag', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive('Bitte einen Spieltag wählen.') }).parse(req.body);
    // Produkt der Winterhallenrunde aus den Einstellungen: der Dialog belegt es vor, solange noch keines gewählt ist
    return { ...(await spieltagPersonen(DB, id)), produkt: (await vereinLesen()).halle_spieltag_produkt || null };
  });

  /** Kontrolle Winterhallenrunde: alle eingesetzten Spieler je Spieltag mit Rechnung, Zahler und Stand */
  app.get('/halle/winterkontrolle', { preHandler: requireAuth(P_HALLE.display) }, async (req) => {
    const { saison } = z.object({ saison: z.string().max(20).optional() }).parse(req.query);
    return winterKontrolle(DB, saison || undefined);
  });

  /** Kontrolle Winterhallenrunde als PDF im TCO-Layout (DIN A4) – mit denselben Filtern wie die Anzeige */
  app.get('/halle/winterkontrolle/pdf', { preHandler: requireAuth(P_HALLE.display) }, async (req, reply) => {
    const q = z.object({
      saison: z.string().max(20).optional(), mannschaft: z.string().max(80).optional(),
      /** Mehrfachauswahl, getrennt mit „|“ */
      mannschaften: z.string().max(800).optional(),
      nurOffen: z.string().optional(), nurGaeste: z.string().optional(),
    }).parse(req.query);
    const mannschaften = (q.mannschaften ?? '').split('|').map((m) => m.trim()).filter(Boolean);
    const { pdf, titel } = await winterkontrollePdf(await vereinLesen(), await winterKontrolle(DB, q.saison || undefined),
      { mannschaften, mannschaft: q.mannschaft || undefined, nurOffen: q.nurOffen === '1', nurGaeste: q.nurGaeste === '1' });
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${titel.replace(/[^\wäöüÄÖÜß .()-]/g, '_')}.pdf"`).send(pdf);
  });

  /** Sammelrechnung verworfen: neu abgelegten, nicht verknüpften Beleg in Paperless als „verworfen“ kennzeichnen (nicht löschen) */
  app.post('/halle/sammel/verwerfen', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { dokid } = z.object({ dokid: z.coerce.number().int().positive() }).parse(req.body);
    await belegVerwerfen(DB, await vereinLesen(), dokid, benutzer(req)).catch(() => undefined);
    return { ok: true };
  });

  app.post('/halle/sammel', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const b = z.object({
      empfaenger: z.array(z.object({
        key: z.string().regex(/^[MK]:\w+$/).nullish(),
        rgnr: z.string().max(20).nullish(),
        // Hauptzahler: Position auf dessen Rechnung (Vorgabe: abweichender Zahler des Mitgliederstamms)
        zahler: z.string().regex(/^[MK]:\w+$/).nullish(),
        // aus Spielbericht: Schlüssel und Name des Spielers (Kontrolle Winterhallenrunde)
        spieler: z.string().max(120).nullish(), spielerName: z.string().max(120).nullish(),
        preis: z.preprocess(dezimal, z.number({ error: 'Bitte den Betrag je Person als Zahl erfassen' }).nullish()),
        neu: kundeSchema.nullish(),
      })).min(1, 'Bitte mindestens eine Person auswählen.').max(300),
      position: z.object({
        prod_key: z.string().min(1, 'Bitte ein Produkt auswählen'), beschreibung: z.string().max(80).nullish(),
        menge: z.preprocess(dezimal, z.number({ error: 'Bitte eine Menge als Zahl erfassen' })),
        preis: z.preprocess(dezimal, z.number({ error: 'Bitte einen Preis als Zahl erfassen' }).nullish()),
      }),
      anhaengen: z.boolean().default(true),
      belegDocId: z.coerce.number().int().positive().nullish(),
      spieltagId: z.coerce.number().int().positive().nullish(),
      ausgelassen: z.array(z.object({ spieler: z.string().max(120), spielerName: z.string().max(120), grund: z.string().max(120).nullish() })).max(100).optional(),
    }).parse(req.body);
    const r = await change(req, (tx) => sammelRechnungen(tx, { ...b, benutzer: benutzer(req) }), { action: 'SAMMELRECHNUNG' });
    // neue Rechnungen zählen je Rechnung (mehrere Kinder eines Hauptzahlers teilen sich eine)
    const neu = new Set(r.filter((x) => x.neu).map((x) => x.rgnr)).size;
    const angehaengt = r.filter((x) => !x.neu).length;
    const ueberZahler = r.filter((x) => x.zahler).length;
    const kunden = r.filter((x) => x.kundeNeu).length;
    // Beleg in Paperless: Notiz, für welche Rechnungen er die Grundlage ist
    if (b.belegDocId && r.length) {
      const v = await vereinLesen();
      await paperlessNotiz(v, b.belegDocId, `Grundlage für ${r.length} Rechnung(en) „${b.position.beschreibung || b.position.prod_key}“: ${r.map((x) => `${x.rgnr} (${x.name}${x.zahler ? `, Rechnung an ${x.zahler}` : ''})`).join(', ')} – Portal ${benutzer(req)}, ${heute()}`);
    }
    return {
      rechnungen: r,
      text: `${r.length} Person(en): ${neu} neue Rechnung(en)${angehaengt ? `, ${angehaengt}× an bestehende Rechnung angehängt` : ''}${ueberZahler ? `, ${ueberZahler}× über den Hauptzahler` : ''}${kunden ? `, ${kunden} Kunde(n) neu angelegt` : ''} – zusammen ${r.reduce((x, y) => x + y.betrag, 0).toLocaleString('de-DE', { minimumFractionDigits: 2 })} €.`,
    };
  });

  app.post('/halle/zuordnen', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const b = z.object({
      rgnr: z.string(), kunde: z.string().min(1),
      buchungen: z.array(z.object({ bid: z.string(), datum })).min(1),
    }).parse(req.body);
    const v = await vereinLesen();
    return change(req, async (tx) => {
      let rgnr = b.rgnr;
      if (rgnr === 'NEU') rgnr = await rechnungAnlegen(tx, b.kunde);
      // „Neue Rechnung an <Hauptzahler>“: abweichender Zahler laut Mitgliederstamm
      if (rgnr === 'ZAHLER') {
        const z = await hauptzahler(tx, b.kunde);
        if (!z) throw new BusinessError('Für diese Person ist im Mitgliederstamm kein abweichender Zahler hinterlegt.');
        rgnr = await rechnungAnZahler(tx, z);
      }
      const e = await zuordnen(tx, v, rgnr, b.buchungen);
      const teile: string[] = [];
      if (e.anzahl) teile.push(`${e.anzahl} Buchung(en) Rechnung ${rgnr} zugeordnet${e.preisfehler ? `, davon ${e.preisfehler} mit Preisfehler (0 €)` : ''}`);
      if (e.zukunft) teile.push(`${e.zukunft} noch nicht gespielte Buchung(en) nicht zugeordnet – erst nach dem Spieltermin möglich`);
      if (e.vorkasseOffen) teile.push(`${e.vorkasseOffen} Buchung(en) mit offener Vorkasse nicht zugeordnet – die Rechnung entsteht mit der Online-Zahlung`);
      if (!teile.length) teile.push('Keine Buchung zugeordnet');
      return { rgnr_txt: rgnr, ...e, text: teile.join('. ') };
    });
  });

  app.post('/halle/rechnungen/:rgnr/positionen', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { rgnr } = z.object({ rgnr: z.string() }).parse(req.params);
    const d = z.object({
      prod_key: z.string().min(1, 'Bitte ein Produkt auswählen'),
      beschreibung: z.string().max(80).nullish(),
      menge: z.preprocess(dezimal, z.number({ error: 'Bitte eine Menge als Zahl erfassen' })),
      preis: z.preprocess(dezimal, z.number({ error: 'Bitte einen Preis als Zahl erfassen' }).nullish()),
      erloeskonto: z.string().trim().max(10).nullish(),
    }).parse(req.body);
    const v = await vereinLesen();
    const r = await change(req, (tx) => manuellePosition(tx, rgnr, d));
    const [k] = await DB`select doknr, versendet from tco.rgkopf where rgnr_txt = ${rgnr}`;
    if (k?.versendet) await paperlessNotiz(v, k.doknr, `Position ${r.rgpos} hinzugefügt am ${heute()} durch ${benutzer(req)}: ${d.prod_key} ${d.beschreibung ?? ''} × ${d.menge}`);
    return { ...r, text: [`Position ${r.rgpos} hinzugefügt (${r.betrag.toFixed(2).replace('.', ',')} EUR)`, ...r.hinweise].join('. ') };
  });

  /** Manuelle Position ändern: Text, Menge, Einzelpreis, Konto (nur angegebene Felder) */
  app.put('/halle/rechnungen/:rgnr/positionen/:pos', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const p = z.object({ rgnr: z.string(), pos: z.coerce.number().int() }).parse(req.params);
    const d = z.object({
      beschreibung: z.string().max(80, 'Die Beschreibung darf höchstens 80 Zeichen lang sein').nullish(),
      menge: z.preprocess(dezimal, z.number({ error: 'Bitte eine Menge als Zahl erfassen' }).nullish()),
      preis: z.preprocess(dezimal, z.number({ error: 'Bitte einen Preis als Zahl erfassen' }).nullish()),
      erloeskonto: z.string().trim().max(10).nullish(),
    }).parse(req.body);
    const r = await change(req, (tx) => positionAendern(tx, p.rgnr, p.pos, d));
    if (!r.geaendert) return { text: `Position ${p.pos} unverändert` };
    if (r.kopf.versendet) {
      await paperlessNotiz(await vereinLesen(), r.kopf.doknr, `Position ${p.pos} geändert am ${heute()} durch ${benutzer(req)}: ${r.details.join(', ')}`);
    }
    return { text: `Position ${p.pos}: ${r.felder.join(', ')} geändert`, betrag: r.betrag };
  });

  app.delete('/halle/rechnungen/:rgnr/positionen/:pos', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const p = z.object({ rgnr: z.string(), pos: z.coerce.number().int() }).parse(req.params);
    const { begruendung } = z.object({ begruendung: z.string().optional() }).parse(req.body ?? {});
    const v = await vereinLesen();
    const r = await change(req, (tx) => positionEntfernen(tx, p.rgnr, p.pos, begruendung), { reason: begruendung || undefined });
    if (r.kopf.versendet) {
      await paperlessNotiz(v, r.kopf.doknr, `Position ${p.pos} entfernt am ${heute()} durch ${benutzer(req)}. Begründung: ${begruendung}`);
    }
    return { text: `Position ${p.pos} entfernt` };
  });

  app.post('/halle/rechnungen/:rgnr/nummerieren', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { rgnr } = z.object({ rgnr: z.string() }).parse(req.params);
    const n = await change(req, (tx) => positionenNummerieren(tx, rgnr));
    return { text: `${n} Positionen neu nummeriert` };
  });

  app.post('/halle/rechnungen/:rgnr/status', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { rgnr } = z.object({ rgnr: z.string() }).parse(req.params);
    const { aktion, begruendung } = z.object({
      aktion: z.enum(['versendet', 'bezahlt', 'entsperren']), begruendung: z.string().optional(),
    }).parse(req.body);
    if (aktion === 'entsperren' && !begruendung?.trim()) throw new BusinessError('Bitte eine Begründung angeben');
    const v = await vereinLesen();
    const k = await change(req, (tx) => statusSetzen(tx, rgnr, aktion), { action: aktion.toUpperCase(), reason: begruendung });
    if (aktion === 'entsperren') await paperlessNotiz(v, k.doknr, `Rechnung wieder eröffnet am ${heute()} durch ${benutzer(req)}. Begründung: ${begruendung}`);
    return {
      text: aktion === 'versendet' ? `Rechnung ${rgnr} als versendet markiert${k.ausgeglichen ? ' – 0 €, nichts zu zahlen und damit abgeschlossen' : ''}`
        : aktion === 'bezahlt' ? 'Rechnung als gezahlt markiert und abgeschlossen'
          : `Rechnung ${rgnr} wieder eröffnet`,
    };
  });

  // ---------------------------------------------------------------- Rechnungen zusammenfassen (Familie, Hauptzahler)
  const notizenSchreiben = async (r: ZusammenfassenErgebnis) => {
    const v = await vereinLesen();
    const fehler = (await Promise.all(r.notizen.map((n) => paperlessNotiz(v, n.doknr, n.text)))).filter((x): x is string => !!x);
    return { ...r, warnungen: [...r.warnungen, ...fehler] };
  };
  app.get('/halle/rechnungen/:rgnr/zusammenfassen', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { rgnr } = z.object({ rgnr: z.string().max(30) }).parse(req.params);
    return zfKandidaten(DB, rgnr);
  });
  app.post('/halle/rechnungen/:rgnr/zusammenfassen', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { rgnr } = z.object({ rgnr: z.string().max(30) }).parse(req.params);
    const { quellen } = z.object({ quellen: z.array(z.string().max(30)).min(1, 'Bitte mindestens eine Rechnung wählen.').max(20) }).parse(req.body);
    const r = await change(req, (tx) => zusammenfassen(tx, rgnr, quellen, benutzer(req)), { action: 'ZUSAMMENFASSEN', reason: `${quellen.join(', ')} → ${rgnr}` });
    return notizenSchreiben(r);
  });
  app.post('/halle/rechnungen/:rgnr/zuruecknehmen', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { rgnr } = z.object({ rgnr: z.string().max(30) }).parse(req.params);
    const r = await change(req, (tx) => zuruecknehmen(tx, rgnr, benutzer(req)), { action: 'ZUSAMMENFASSEN_ZURUECK', reason: rgnr });
    return notizenSchreiben(r);
  });

  app.post('/halle/buchungen/aktion', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const b = z.object({ bid: z.string(), datum, aktion: z.enum(['einzel', 'serie', 'irrelevant', 'relevant']) }).parse(req.body);
    await change(req, async (tx) => {
      if (b.aktion === 'einzel') await aboEinzeln(tx, b.bid);
      else if (b.aktion === 'serie') await aboSerie(tx, b.bid);
      else await irrelevant(tx, b.bid, b.datum, b.aktion === 'relevant');
    }, { action: `BUCHUNG_${b.aktion.toUpperCase()}` });
    const text = { einzel: `Buchung ${b.bid} auf Einzelabrechnung umgestellt`, serie: `Buchung ${b.bid} wieder als Abo-Serie abgerechnet`, irrelevant: `Buchung ${b.bid} als irrelevant markiert`, relevant: `Buchung ${b.bid} wieder offen` }[b.aktion];
    return { text };
  });

  app.get('/halle/irrelevant', { preHandler: requireAuth(P_HALLE.display) }, async (req) => {
    const { kunde } = z.object({ kunde: z.string() }).parse(req.query);
    return DB`select bid, min(datum)::text as datum, count(*)::int as termine, min(time_start)::text as time_start, min(time_ende)::text as time_ende,
                     max(status) as status
                from tco.bookings where kunde = ${kunde} and assigned = 'X' group by bid order by 2 desc limit 50`;
  });

  // Anschrift eines im Portal angelegten Kunden (Einmalkunde) ändern
  app.put('/halle/kunde/:adrnr', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { adrnr } = z.object({ adrnr: z.string().regex(/^\d{10}$/) }).parse(req.params);
    const d = kundeSchema.parse(req.body);
    await change(req, (tx) => kundeAendern(tx, adrnr, d));
    return { text: 'Anschrift gespeichert – sie gilt für alle Rechnungen, die ab jetzt gedruckt werden.' };
  });

  // Vorkasse bei eigenen Hallenbuchungen (platz/vorkasse.ts) – für Mitglieder und Hallenkunden
  app.post('/halle/vorkasse', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { adrnr, art } = z.object({ adrnr: z.string(), art: z.enum(['STANDARD', 'IMMER', 'NIE']) }).parse(req.body);
    return { text: await change(req, (tx) => vorkassePersonSetzen(tx, adrnr, art, benutzer(req))) };
  });

  app.post('/halle/kanal', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const { adrnr, kanal } = z.object({ adrnr: z.string(), kanal: z.enum(['E', 'W']) }).parse(req.body);
    const k = await kontaktLesen(DB, adrnr);
    await change(req, (tx) => kanalSichern(tx, k, kanal, benutzer(req)));
    return { text: `Bevorzugter Versand: ${kanal === 'E' ? 'E-Mail' : 'WhatsApp'}` };
  });

  // Automatisch zuordnen: Personen mit Hauptzahler (abweichender Zahler laut Mitgliederstamm) gehen auf dessen Rechnung
  app.get('/halle/auto', { preHandler: requireAuth(P_HALLE.edit) }, async () => autoMitZahler(DB, await autoVorschau(DB, await vereinLesen())));

  app.post('/halle/auto', { preHandler: requireAuth(P_HALLE.edit) }, async (req) => {
    const b = z.object({
      kunden: z.array(z.object({
        kunde: z.string(), ziel: z.string(),
        buchungen: z.array(z.object({ bid: z.string(), datum, ziel: z.string().optional() })),
      })),
    }).parse(req.body);
    const liste = b.kunden.filter((k) => k.buchungen.length);
    if (!liste.length) throw new BusinessError('Keine Buchung ausgewählt');
    const v = await vereinLesen();
    return change(req, (tx) => autoBuchen(tx, v, liste, zahlerRechnungJeLauf()), { action: 'AUTO_ZUORDNUNG' });
  });

  // ---------------------------------------------------------------- Druck und Versand
  app.post('/halle/rechnungen/:rgnr/drucken', { preHandler: requireAuth(P_HALLE.versand) }, async (req) => {
    const { rgnr } = z.object({ rgnr: z.string() }).parse(req.params);
    const r = await rechnungDrucken(DB, await vereinLesen(), rgnr, w(req));
    return { docId: r.docId, link: r.link, text: r.message, warnungen: r.warnungen };
  });

  app.post('/halle/mail', { preHandler: requireAuth(P_HALLE.versand) }, async (req) => {
    const d = z.object({
      rgnrs: z.array(z.string()).min(1, 'Bitte mindestens eine Rechnung auswählen'),
      an: z.string().min(3, 'Bitte eine E-Mail-Adresse angeben'), cc: z.string().optional(),
      betreff: z.string().min(1), text: z.string().min(1), neudruck: z.boolean(), entwurf: z.boolean(),
    }).parse(req.body);
    return mailVersand(DB, await vereinLesen(), w(req), { ...d, benutzer: benutzer(req) });
  });

  app.post('/halle/whatsapp', { preHandler: requireAuth(P_HALLE.versand) }, async (req) => {
    const d = z.object({ rgnrs: z.array(z.string()), nummer: z.string(), text: z.string(), neudruck: z.boolean() }).parse(req.body);
    return whatsappVorbereiten(DB, await vereinLesen(), w(req), d);
  });

  app.post('/halle/whatsapp/bestaetigen', { preHandler: requireAuth(P_HALLE.versand) }, async (req) => {
    const d = z.object({
      nummer: z.string(), links: z.array(z.object({ rgnr: z.string(), link: z.string(), docId: z.number() })).min(1),
    }).parse(req.body);
    return whatsappBestaetigen(DB, await vereinLesen(), w(req), { ...d, benutzer: benutzer(req) });
  });

  // ---------------------------------------------------------------- Sammelversand (nur E-Mail)
  /** Vorschlag: alle Rechnungen „In Bearbeitung“ mit Empfänger und E-Mail-Adresse */
  app.get('/halle/sammelversand', { preHandler: requireAuth(P_HALLE.versand) }, async () => versandVorschlag(DB));

  /** Text der Sammel-E-Mail als Vorlage mit Platzhaltern – im Dialog sichtbar und änderbar */
  app.get('/halle/sammelversand/mailtext', { preHandler: requireAuth(P_HALLE.versand) }, async () => (
    { ...(await sammelMailVorlageLesen(DB, await vereinLesen())), platzhalter: Object.values(MAIL_PLATZHALTER) }
  ));

  /** freigegebene Rechnungen drucken und per E-Mail versenden – Protokoll je Empfänger */
  app.post('/halle/sammelversand', { preHandler: requireAuth(P_HALLE.versand) }, async (req) => {
    const d = z.object({
      rgnrs: z.array(z.string().max(20)).min(1, 'Bitte mindestens eine Rechnung auswählen').max(200),
      // Text der Sammel-E-Mail (Vorlage mit Platzhaltern) – ohne Angabe gilt der Standardtext
      betreff: z.string().trim().min(1, 'Bitte einen Betreff erfassen').max(200).optional(),
      text: z.string().max(5000).refine((t) => t.trim() !== '', 'Bitte einen Text für die E-Mail erfassen').optional(),
    }).parse(req.body);
    const zeilen = await sammelversand(DB, await vereinLesen(), w(req), { ...d, benutzer: benutzer(req) });
    const ok = zeilen.filter((x) => x.ok);
    return {
      zeilen,
      text: `Sammelversand: ${ok.reduce((s, x) => s + x.rgnrs.length, 0)} Rechnung(en) an ${ok.length} Empfänger versendet${zeilen.length - ok.length ? `, ${zeilen.length - ok.length} Fehler` : ''}`,
    };
  });

  /** Sperre je Kunde („nie automatisch versenden“, Issue 680): Liste für die Einstellungen, Setzen/Aufheben auch im Dialog */
  app.get('/halle/sammelversand/sperren', { preHandler: requireAuth(P_HALLE.versand) }, async () => versandSperren(DB));
  app.put('/halle/sammelversand/sperren/:adrnr', { preHandler: requireAuth(P_HALLE.versand) }, async (req) => {
    const { adrnr } = z.object({ adrnr: z.string().regex(/^\d{1,10}$/) }).parse(req.params);
    const d = z.object({ gesperrt: z.boolean(), grund: z.string().max(200).optional() }).parse(req.body);
    return change(req, (tx) => versandSperreSetzen(tx, { adrnr, ...d, benutzer: benutzer(req) }), { action: 'VERSANDSPERRE' });
  });

  // ---------------------------------------------------------------- Hallenpreise
  app.get('/halle/preise', { preHandler: requireAuth(P_HALLE.display) }, async () => {
    const produkte = await DB`select prod_key, valid_from::text, valid_to::text, text, preis::float8 as preis, typ, erloeskonto
                                from tco.produkte where prod_key < '100' order by prod_key, valid_from`;
    // Erlöskonten zur Auswahl (ohne Bank-/Kassenkonten)
    const konten = await DB`select konto, coalesce(name, '') as name from tco.fikonten
                             where coalesce(kennzahl, '') not in ('BA', 'BK') order by konto`;
    const fenster = await DB`select prod_key, valid_from::text, tag, to_char(zeit_von, 'HH24:MI') as zeit_von, to_char(zeit_bis, 'HH24:MI') as zeit_bis
                               from tco.prmatrix where prod_key < '100' order by prod_key, valid_from, tag, zeit_von`;
    // Sonstige Produkte (400–999) für manuelle Positionen und „Rechnungen ohne Hallenbuchung“ – nicht Teil der Hallenpreispflege
    const sonstige = await DB`select prod_key, valid_from::text, valid_to::text, coalesce(text, '') as text, preis::float8 as preis, typ, erloeskonto
                                from tco.produkte where prod_key ~ '^[4-9][0-9][0-9]$' order by prod_key, valid_from`;
    return { produkte, fenster, gruppen: PREISGRUPPEN, konten, sonstige };
  });

  const pflegeSchema = z.object({
    produkte: z.array(z.object({
      prod_key: z.string(), valid_from: z.string(), text: z.string(), preis: z.coerce.number(), typ: z.string().nullish(),
      erloeskonto: z.string().trim().nullish(),
    })),
    fenster: z.array(z.object({ prod_key: z.string(), valid_from: z.string(), tag: z.string(), zeit_von: z.string(), zeit_bis: z.string() })),
  });

  app.post('/halle/preise/pruefen', { preHandler: requireAuth(P_HALLE.preise) }, async (req) => {
    const d = pflegeSchema.parse(req.body);
    return preisePruefen(d.produkte as PflegeProdukt[], d.fenster as PflegeFenster[]);
  });

  app.put('/halle/preise', { preHandler: requireAuth(P_HALLE.preise) }, async (req) => {
    const d = pflegeSchema.parse(req.body);
    const befunde = preisePruefen(d.produkte as PflegeProdukt[], d.fenster as PflegeFenster[]);
    const fehler = befunde.filter((b) => b.art === 'Fehler');
    if (fehler.length) throw new BusinessError(`Nicht gespeichert: ${fehler.length} Fehler – bitte zuerst „Prüfen“ ausführen.`);
    const bis = gueltigBis(d.produkte);
    const fenster = fensterZusammenfassen(d.fenster as PflegeFenster[]);
    const konten = [...new Set(d.produkte.map((p) => p.erloeskonto).filter((k): k is string => !!k))];
    if (konten.length) {
      const da = new Set((await DB`select konto from tco.fikonten where konto = any(${konten})`).map((r) => r.konto as string));
      const fehlt = konten.filter((k) => !da.has(k));
      if (fehlt.length) throw new BusinessError(`Erlöskonto nicht im Kontenstamm: ${fehlt.join(', ')}`);
    }
    await change(req, async (tx) => {
      const alt = new Map((await tx`select distinct on (prod_key) prod_key, typ from tco.produkte where prod_key < '100' order by prod_key, valid_from desc`)
        .map((r) => [r.prod_key as string, r.typ as string | null]));
      const altKonto = new Map((await tx`select prod_key, valid_from::text, erloeskonto from tco.produkte where prod_key < '100'`)
        .map((r) => [`${r.prod_key}|${r.valid_from}`, r.erloeskonto as string | null]));
      await tx`delete from tco.prmatrix where prod_key < '100'`;
      await tx`delete from tco.produkte where prod_key < '100'`;
      for (const p of d.produkte) {
        const konto = p.erloeskonto === undefined ? altKonto.get(`${p.prod_key}|${p.valid_from}`) ?? null : p.erloeskonto || null;
        await tx`insert into tco.produkte (prod_key, valid_from, valid_to, text, preis, typ, erloeskonto)
                 values (${p.prod_key}, ${p.valid_from}, ${bis.get(`${p.prod_key}|${p.valid_from}`)!}, ${p.text}, ${p.preis},
                         ${p.typ ?? alt.get(p.prod_key) ?? null}, ${konto})`;
      }
      for (const f of fenster) {
        await tx`insert into tco.prmatrix (prod_key, valid_from, valid_to, tag, zeit_von, zeit_bis)
                 values (${f.prod_key}, ${f.valid_from}, ${bis.get(`${f.prod_key}|${f.valid_from}`)!}, ${f.tag}, ${f.zeit_von}, ${f.zeit_bis})`;
      }
    }, { action: 'HALLENPREISE' });
    return { text: `Hallenpreise gespeichert: ${fenster.length} Zeitblöcke, ${d.produkte.length} Produktpreise`, befunde };
  });
}
