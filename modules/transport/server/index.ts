import path from 'node:path';
import { z } from 'zod';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ServerModule } from '../../../server/src/module.js';
import { funktionAktiv } from '../../../server/src/funktionsschalter.js';
import { APP_ROOT } from '../../../server/src/config.js';
import { sql, withChange, type Tx } from '../../../server/src/db.js';
import { can, change, changeCtx, requireAuth } from '../../../server/src/auth.js';
import { BusinessError } from '../../../server/src/errors.js';
import {
  NR_AUFTRAG, NR_RECHNUNG, WERTE_TYPEN, adresseLesen, auftragLesen, fahrtenFuerVersand, firmaLesen, isoDate, leererStop, naechsteAdrnr,
  naechsteNummer, num, nummerVorschau, rechnungsbetrag, traegerVorschlag, werteLesen, type Adresse, type Stop,
} from './data.js';
import { fahrtenBereinigen, routenSchluessel, unternehmerText, zusammenfuehrenPruefen, type Kandidat } from './fahrten.js';
import { hakenNachziehen, hakenSchreiben } from './fahrtrechnung.js';
import { ERINNERUNG_JOBS, erinnerungRoutes, F_ERINNERUNG, rueckmeldungenAuftrag, rueckmeldungenListe, rueckmeldungenNachziehen, rueckmeldungenUmziehen } from './erinnerung.js';
import { erinnerungAntwortRoutes } from './erinnerung-antwort.js';
import { letzteEntladung } from './erinnerung-logik.js';
import { condense, heute, netto } from './format.js';
import { abrechnungsStatus, ladeTermine } from './abrechnung.js';
import { belegeJeAuftrag } from './belege.js';
import { auftraegeMitOffenerMail, bereitZurRechnung, papiereJeAuftrag } from './fakturabereit.js';
import { rechnungPdf } from './pdf/rechnung.js';
import { dokumentPdf } from './pdf/erzeugen.js';
import { xrechnungErzeugen } from './xrechnung.js';
import { FX_DATEI, pdfPruefen, zugferdXml } from './zugferd.js';
import { belegAblegen, belegeImHintergrund, versendeteBelege } from './archiv.js';
import { DATEITYPEN, dokumentAblegen, dubletteUebernehmen, endung, mimeTyp, paperlessFirma } from './dokumente.js';
import { neuesteDokumente, sicherSuchen, volltextSuchen, zuKurz } from '../../../server/src/lib/paperless-volltext.js';
import { adressenPruefen, ANWENDUNG, euroflexMailSenden, mailInfo, TRANSPORT_VERBINDUNGEN, versandBereit, type VersandDatei } from './mailversand.js';
import { TRANSPORT_FUNKTIONEN } from './funktionen.js';
import { mailworkflowRoutes, P_MW, versandRegeln, workflowEinstellungen } from './mailworkflows.js';
import { eingangRoutes } from './eingang/routes.js';
import { belegRoutes, P_BELEG } from './beleg/routes.js';
import { sammelversandRoutes } from './sammelversand.js';
import { kontaktNachPaperless, kontaktRoutes } from './kontakte.js';
import { kontaktErkennen } from './kontakterkennung.js';
import { bildText, pdfText } from '../../../server/src/lib/texterkennung.js';
import { AUFTRAG_FELD, K, TRANSPORT_KONTEXTE } from './paperless-kontexte.js';
import { auftragFeldSichern, dokumenteZumAuftrag, duplikatVon, feldErgaenzen, perFeldZugeordnet, zeilenZusammenfuehren, type PortalDok } from './paperless-auftrag.js';
import { kontextAblegen } from '../../../server/src/lib/paperless-mapping.js';
import { PaperlessError } from '../../../server/src/lib/paperless.js';
import { hinweisAufgaben } from '../../../server/src/lib/hinweise.js';
import { ausfuehren, dekodieren, parsen, pruefen, type Geparst, type OhneZiel } from './importer.js';
import { rechnungenPlanen } from './rechnung-korrektur.js';
import { empfaengerPruefen, type EmpfaengerZeile } from './sammelrechnung-empfaenger.js';

export const P = {
  display: 'transport.auftraege:display',
  edit: 'transport.auftraege:edit',
  rechnung: 'transport.rechnungen:create',
  /** Rechnungen entfernen (#170): Rechnungsnummer und Fakturadatum löschen, Aufträge wieder offen */
  rechnungEntfernen: 'transport.rechnungen:delete',
  versand: 'transport.versand:execute',
  /** Auftragsliste: Lade-/Entladezeiten in der Spalte Route */
  ladezeiten: 'transport.ladezeiten:display',
  /** Auftragsliste: Spalte „Abrechnung“ (angelegt · abgerechnet · bezahlt) */
  abrechnung: 'transport.abrechnung:display',
  /** Auftragsliste: Belege in Paperless je Auftrag (Posteingang / eigene Ablage) in der Spalte „Auftrag“ */
  belege: 'transport.belege:display',
  /** Zahlungseingang erfassen / zurücknehmen */
  zahlung: 'transport.zahlungen:edit',
  /** Tabellen anpassen: Spalten ein-/ausblenden, Spaltenfilter, Sortierung – mit der Variante gespeichert */
  tabellen: 'transport.tabellen:edit',
  /** Stops: Vorschläge aus früheren Aufträgen (Firma mit Anschrift, Straße, PLZ/Ort, Zeitvorgabe) */
  vorschlaege: 'transport.vorschlaege:display',
  /** Versand- und Druckdialoge nach dem Auslösen sofort schließen (Ergebnis als Meldung) */
  dialoge: 'transport.dialoge:execute',
  /** Auftrag aus Beleg: Frachtauftrag des Kunden (PDF/Bild) lesen lassen und die Erfassungsmaske vorfüllen */
  belegErfassung: P_BELEG.erfassung,
  /** Auftrag aus einem Dokument des Posteingangs vorbereiten */
  belegEingang: P_BELEG.eingang,
  /** Leseprofile für „Auftrag aus Beleg“ pflegen */
  leseprofile: P_BELEG.profile,
  /** App „Kontakte“ öffnen (#232, N7) – bisher mit „Aufträge anzeigen“ */
  kontakteDisplay: 'transport.kontakte:display',
  kontakte: 'transport.kontakte:edit',
  stammdaten: 'transport.stammdaten:edit',
  import: 'transport.import:execute',
  eingangDisplay: P_MW.eingangDisplay,
  eingangEdit: P_MW.eingangEdit,
  eingangMelden: P_MW.eingangMelden,
  versandSenden: P_MW.versandSenden,
};

// ---------------------------------------------------------------------------
// Eingabeprüfung
// ---------------------------------------------------------------------------
const txt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().or(z.literal('')).transform((v) => v || null);
const betragS = z.coerce.number().finite().default(0);

const stopSchema = z.object({
  firma: txt(60), strasse: txt(60), land: txt(3), plzort: txt(60), ladenummer: txt(60), datum, zeit: txt(30),
  firma_e: txt(60), strasse_e: txt(60), land_e: txt(3), plzort_e: txt(60), datum_e: datum, zeit_e: txt(30),
});

const auftragSchema = z.object({
  anlagedatum: datum,
  leistungsdatum: datum,
  kunde: z.coerce.number().int().positive().nullish(),
  unternehmer: z.coerce.number().int().positive().nullish(),
  rechnungsempfaenger: z.coerce.number().int().positive().nullish(),
  ordernummer: txt(40),
  frachtpreis_ek: betragS,
  frachtpreis_vk: betragS,
  steuerrelevant: z.boolean(),
  steuerbefreiung: z.enum(['RC', 'DRITTLAND']).nullish(),
  dok_fehlen: z.boolean(),
  nicht_erinnern: z.boolean().optional(),
  kennzeichen: txt(20),
  fahrzeugtyp: txt(10),
  ladegut: txt(10),
  gewicht: txt(10),
  lademeter: z.union([z.number(), z.string()]).nullish().transform((v) => {
    const s = String(v ?? '').trim().replace(',', '.');
    return s ? Number(s) : null;
  }).refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v < 10000), 'Lademeter bitte als Zahl angeben.'),
  ladeweise: txt(10),
  palettentausch: txt(10),
  ladenummer: txt(30),
  besonderheiten: z.string().max(20000).nullish().transform((v) => (v ?? '').replace(/\s+$/, '') || null),
  stops: z.array(stopSchema).max(2).default([]),
  // weitere Fahrten ab Position 2 (Fahrt 1 = Felder des Auftrags); fehlt das Feld, bleiben die gespeicherten Fahrten unverändert
  fahrten: z.array(z.object({
    unternehmer: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
    kennzeichen: txt(20), fahrzeugtyp: txt(10), frachtpreis_vk: betragS, ladedatum: datum,
    entladedatum: datum,
    /** bisherige Position der Fahrt (null = neu), damit der Haken „Rechnung da“ mitwandert; fehlt sie, gilt die Reihenfolge */
    posAlt: z.coerce.number().int().min(2).max(99).nullish(),
  })).max(30).optional(),
  traeger: z.array(z.object({
    produkt: txt(20), prod_txt: txt(40), menge: z.coerce.number().int().min(0).default(0), preis: betragS,
  })).default([]),
});
type AuftragInput = z.infer<typeof auftragSchema>;

const adresseSchema = z.object({
  kundenname: z.string().trim().min(1, 'Bitte einen Namen angeben.').max(60),
  kundenname2: txt(60), anrede: txt(20), name: txt(40), vorname: txt(40), strasse: txt(60), hausnummer: txt(10),
  land: txt(3).transform((v) => v?.toUpperCase() ?? null), plz: txt(10), ort: txt(40), telefon: txt(30), fax: txt(30),
  email: txt(128), gln: txt(20), markt: txt(10), ustid: txt(20),
  force: z.boolean().default(false),
});

// ---------------------------------------------------------------------------
// Speichern eines Auftrags (wie DETAIL_SAVE + ZCL_EU_AUFTRAG=>AUFTRAG_SPEICHERN)
// ---------------------------------------------------------------------------
async function auftragSchreiben(tx: Tx, nr: string, d: AuftragInput, typ: 'F' | 'H', neu: boolean) {
  const firma = await firmaLesen(tx);
  let stops = d.stops.map((s, i) => ({ ...leererStop(i + 1), ...s, pos: i + 1 })) as Stop[];

  if (typ === 'F') {
    // Empfangsort ist nur Pflicht, wenn beim jeweiligen Stop ein Empfänger (Firma) eingetragen ist
    const fehlt = stops.findIndex((s) => s.firma_e && !s.plzort_e);
    if (fehlt >= 0) {
      throw new BusinessError(`Beim ${fehlt === 0 ? 'ersten' : 'zweiten'} Stop ist ein Empfänger eingetragen - bitte auch Land / PLZ Ort angeben.`);
    }
  }
  if (typ === 'H') {
    if (!d.traeger.some((t) => t.menge > 0)) throw new BusinessError('Bitte bei den Holzträgern mindestens eine Menge erfassen.');
    stops = []; // Holzträgeraufträge haben keine Stops
  }
  const traeger = d.traeger.map((t, i) => ({ pos: i + 1, produkt: t.produkt, prod_txt: t.prod_txt, menge: t.menge, preis: t.preis }));
  const rgbetrag = rechnungsbetrag(d, traeger, firma.ust_satz);

  const werte = {
    anlagedatum: d.anlagedatum ?? heute(),
    leistungsdatum: d.leistungsdatum,
    kunde: d.kunde ?? null,
    unternehmer: d.unternehmer ?? null,
    rechnungsempfaenger: d.rechnungsempfaenger ?? null,
    ordernummer: d.ordernummer,
    frachtpreis_ek: d.frachtpreis_ek,
    frachtpreis_vk: d.frachtpreis_vk,
    steuerrelevant: d.steuerrelevant,
    steuerbefreiung: d.steuerrelevant ? null : d.steuerbefreiung ?? null,
    dok_fehlen: d.dok_fehlen,
    ...(d.nicht_erinnern === undefined ? {} : { nicht_erinnern: d.nicht_erinnern }),
    kennzeichen: d.kennzeichen,
    fahrzeugtyp: d.fahrzeugtyp,
    ladegut: d.ladegut,
    gewicht: d.gewicht,
    lademeter: d.lademeter,
    ladeweise: d.ladeweise,
    palettentausch: d.palettentausch,
    ladenummer: d.ladenummer,
    besonderheiten: d.besonderheiten,
    rgbetrag,
  };
  for (const f of ['kunde', 'unternehmer', 'rechnungsempfaenger'] as const) {
    if (werte[f] && !(await adresseLesen(werte[f], tx))) throw new BusinessError(`Adresse ${werte[f]} existiert nicht.`);
  }

  if (neu) {
    await tx`insert into transport.auftraege ${tx({ auftragsnr: nr, ...werte })}`;
  } else {
    const r = await tx`update transport.auftraege set ${tx(werte)} where auftragsnr = ${nr}`;
    if (!r.count) throw new BusinessError(`Auftrag ${nr} nicht gefunden.`, 404);
  }

  // Stops: nur Stops mit Daten speichern (zweiter Stop nur, wenn belegt)
  const behalten = stops.filter((s, i) => i === 0 ? (s.firma || s.firma_e || s.plzort || s.plzort_e || s.strasse || s.strasse_e) : (s.firma || s.firma_e));
  await tx`delete from transport.stops where auftragsnr = ${nr} and pos <> all(${behalten.map((s) => s.pos)}::smallint[])`;
  for (const s of behalten) {
    const { pos, ...rest } = s;
    await tx`insert into transport.stops ${tx({ auftragsnr: nr, pos, ...rest })}
             on conflict (auftragsnr, pos) do update set ${tx(rest)}`;
  }
  // Träger
  await tx`delete from transport.traeger where auftragsnr = ${nr} and pos > ${traeger.length}`;
  for (const t of traeger) {
    const { pos, ...rest } = t;
    await tx`insert into transport.traeger ${tx({ auftragsnr: nr, pos, ...rest })}
             on conflict (auftragsnr, pos) do update set ${tx(rest)}`;
  }
  // Weitere Fahrten (nur Frachtaufträge): als Ganzes ersetzen, Positionen ab 2 lückenlos
  if (typ === 'H' || d.fahrten !== undefined) {
    const eingabe = typ === 'H' ? [] : d.fahrten ?? [];
    const fahrten = fahrtenBereinigen(eingabe.map(({ posAlt: _posAlt, ...f }) => f));
    const herkunft = eingabe.map((f, i) => (f.posAlt === undefined ? i + 2 : f.posAlt));
    await hakenNachziehen(tx, nr, herkunft);
    await rueckmeldungenNachziehen(tx, nr, herkunft);
    for (const f of fahrten) {
      if (f.unternehmer && !(await adresseLesen(f.unternehmer, tx))) throw new BusinessError(`Adresse ${f.unternehmer} existiert nicht.`);
    }
    await tx`delete from transport.fahrten where auftragsnr = ${nr} and pos > ${fahrten.length + 1}`;
    for (const f of fahrten) {
      const { pos, ...rest } = f;
      await tx`insert into transport.fahrten ${tx({ auftragsnr: nr, pos, ...rest })}
               on conflict (auftragsnr, pos) do update set ${tx(rest)}`;
    }
  }
}

// ---------------------------------------------------------------------------
// Dublettenprüfung Kontakte: gleicher Name (ohne Groß-/Kleinschreibung) am gleichen Ort
// ---------------------------------------------------------------------------
async function dublette(name: string, ort: string | null, ohne: number | null) {
  const rows = await sql`select adrnr, kundenname, land, plz, ort from transport.adressen
                         where upper(kundenname) = upper(${name}) order by adrnr`;
  const o = condense(ort).toUpperCase();
  return rows.find((r) => r.adrnr !== ohne && (!o || condense(r.ort).toUpperCase() === o)) ?? null;
}

// ---------------------------------------------------------------------------
// Routen
// ---------------------------------------------------------------------------
async function routes(app: FastifyInstance) {
  // ---- Stammdaten für die Oberfläche ----
  app.get('/init', { preHandler: requireAuth(P.display) }, async () => {
    const jahre = await sql`select extract(year from anlagedatum)::int::text as jahr, count(*)::int as n
                              from transport.auftraege group by 1 order by 1 desc`;
    const firma = await firmaLesen();
    return {
      jahre: jahre.map((j) => ({ key: j.jahr, text: `${j.jahr} (${j.n})` })),
      werte: await werteLesen(),
      firmaUnvollstaendig: !firma.name || !firma.iban,
    };
  });

  // ---- Auftragsliste ----
  app.get('/auftraege', { preHandler: requireAuth(P.display) }, async (req) => {
    const q = z.object({ jahr: z.string().optional(), fakt: z.string().optional() }).parse(req.query);
    const jahr = q.jahr && q.jahr !== 'ALL' ? q.jahr : null;
    const tage = q.fakt && q.fakt !== 'ALL' ? Number(q.fakt) : null;
    const rows = await sql`
      select a.auftragsnr, a.kennzeichen, a.anlagedatum, a.frachtpreis_ek, a.frachtpreis_vk, a.rgbetrag, a.steuerrelevant,
             a.faktura, a.fakturadatum, a.dok_fehlen, a.abgeschlossen_am, a.abgeschlossen_grund, a.bezahlt_am,
             a.faktura_reserviert, a.rechnung_vermerk,
             k.kundenname as kunde_txt, u.kundenname as unternehmer_txt,
             s1.plzort as s1_plzort, s1.plzort_e as s1_plzort_e, s2.plzort_e as s2_plzort_e, s1.datum as ladedatum,
             s1.auftragsnr as s1_da, s1.datum as s1_datum, s1.zeit as s1_zeit, s1.datum_e as s1_datum_e, s1.zeit_e as s1_zeit_e,
             s2.auftragsnr as s2_da, s2.datum_e as s2_datum_e, s2.zeit_e as s2_zeit_e,
             (s1.auftragsnr is not null and (coalesce(s1.firma,'') <> '' or coalesce(s1.firma_e,'') <> '' or coalesce(s1.plzort,'') <> ''
                or coalesce(s1.plzort_e,'') <> '' or coalesce(s1.strasse,'') <> '' or coalesce(s1.strasse_e,'') <> ''))
               or (s2.auftragsnr is not null and (coalesce(s2.firma,'') <> '' or coalesce(s2.firma_e,'') <> '')) as hat_stops,
             exists (select 1 from transport.traeger t where t.auftragsnr = a.auftragsnr and t.menge > 0) as hat_menge
        from transport.auftraege a
        left join transport.adressen k on k.adrnr = a.kunde
        left join transport.adressen u on u.adrnr = a.unternehmer
        left join transport.stops s1 on s1.auftragsnr = a.auftragsnr and s1.pos = 1
        left join transport.stops s2 on s2.auftragsnr = a.auftragsnr and s2.pos = 2
       where true
         ${jahr ? sql`and a.anlagedatum between ${`${jahr}-01-01`} and ${`${jahr}-12-31`}` : sql``}
         ${tage !== null ? sql`and a.fakturadatum >= current_date - ${tage}::int` : sql``}
       order by a.auftragsnr desc`;
    // weitere Fahrten je Auftrag: Unternehmer und Frachtpreis VK zählen in der Liste mit
    interface FahrtZeile { pos: number; unternehmer: string; kennzeichen: string | null; ladedatum: string | null; vk: number }
    const weitere = new Map<string, { namen: string[]; vk: number; fahrten: FahrtZeile[] }>();
    for (const f of await sql`select f.auftragsnr, f.pos, f.kennzeichen, f.ladedatum, f.frachtpreis_vk, u.kundenname from transport.fahrten f
                               left join transport.adressen u on u.adrnr = f.unternehmer order by f.auftragsnr, f.pos`) {
      const w = weitere.get(f.auftragsnr) ?? { namen: [], vk: 0, fahrten: [] };
      w.namen.push(f.kundenname ?? '');
      w.fahrten.push({ pos: Number(f.pos), unternehmer: f.kundenname ?? '', kennzeichen: f.kennzeichen, ladedatum: isoDate(f.ladedatum), vk: num(f.frachtpreis_vk) });
      w.vk += num(f.frachtpreis_vk);
      weitere.set(f.auftragsnr, w);
    }
    // Rechnung des Unternehmers je Fahrt – nur für Aufträge mit mehreren Fahrten
    const rechnungDa = new Map<string, Set<number>>();
    if (weitere.size) {
      for (const r of await sql`select auftragsnr, pos from transport.fahrt_rechnungen where auftragsnr = any(${[...weitere.keys()]})`) {
        rechnungDa.set(r.auftragsnr, (rechnungDa.get(r.auftragsnr) ?? new Set<number>()).add(Number(r.pos)));
      }
    }
    // Lade-/Entladezeiten und Abrechnungsstatus nur mit Recht (und eingeschalteter Funktion, siehe funktionen.ts)
    const mitZeiten = can(req, P.ladezeiten);
    const mitAbrechnung = can(req, P.abrechnung);
    const firma = await firmaLesen();
    const ziel = mitAbrechnung ? firma.zahlungsziel_tage : 0;
    // Belege in Paperless je Auftrag: aus dem Posteingang (Dokument kam aus einer E-Mail) bzw. eigene Ablage (alles andere)
    const belege = can(req, P.belege) && rows.length ? belegeJeAuftrag(await sql`
      select ad.auftragsnr,
             count(*) filter (where e.doc_id is not null)::int as eingang,
             count(*) filter (where e.doc_id is null)::int as eigen
        from transport.auftrag_dokumente ad
        left join (select distinct paperless_id as doc_id from transport.eing_dokumente where paperless_id is not null) e on e.doc_id = ad.doc_id
       where ad.auftragsnr = any(${rows.map((r) => r.auftragsnr as string)})
       group by ad.auftragsnr` as unknown as { auftragsnr: string; eingang: number; eigen: number }[]) : null;
    // bereit zur Rechnung: Papiere aus dem Posteingang in Paperless und keine E-Mail mehr zu prüfen (Recht wie die Belege)
    const offeneNrs = belege ? rows.filter((r) => !r.faktura && !r.abgeschlossen_am).map((r) => r.auftragsnr as string) : [];
    const [papiere, mailOffen] = offeneNrs.length
      ? await Promise.all([papiereJeAuftrag(offeneNrs), workflowEinstellungen().then((e) => auftraegeMitOffenerMail(e.eingang.schwelle))])
      : [null, null];
    const rueckmeldungen = funktionAktiv(F_ERINNERUNG) ? await rueckmeldungenListe() : null;
    const tag = heute();
    return rows.map((r) => {
      const w = weitere.get(r.auftragsnr);
      const termine = mitZeiten ? ladeTermine(
        r.s1_da ? { datum: isoDate(r.s1_datum), zeit: r.s1_zeit, datum_e: isoDate(r.s1_datum_e), zeit_e: r.s1_zeit_e, plzort_e: r.s1_plzort_e } : null,
        r.s2_da ? { datum_e: isoDate(r.s2_datum_e), zeit_e: r.s2_zeit_e, plzort_e: r.s2_plzort_e } : null,
      ) : null;
      const namen = [r.unternehmer_txt ?? '', ...(w?.namen ?? [])];
      const fahrtenListe = w ? [{ pos: 1, unternehmer: r.unternehmer_txt ?? '', kennzeichen: r.kennzeichen, ladedatum: null, vk: num(r.frachtpreis_vk) }, ...w.fahrten]
        .map((f) => ({ ...f, ladedatum: f.ladedatum ?? isoDate(r.ladedatum), rechnungDa: !!rechnungDa.get(r.auftragsnr)?.has(f.pos) })) : undefined;
      let route = r.s1_plzort ?? '';
      if (r.s1_plzort_e) route = `${route} → ${r.s1_plzort_e}`;
      if (r.s2_plzort_e) route = `${route} → ${r.s2_plzort_e}`;
      return {
        auftragsnr: r.auftragsnr,
        kennzeichen: r.kennzeichen,
        art: !r.hat_stops && r.hat_menge ? 'Holzträger' : 'Fracht',
        anlagedatum: isoDate(r.anlagedatum),
        kunde: r.kunde_txt ?? '',
        unternehmer: unternehmerText(namen),
        // alle Unternehmer des Auftrags für die Suche (die Spalte zeigt bei mehreren nur die Anzahl)
        unternehmerNamen: [...new Set(namen.filter(Boolean))].join(', '),
        fahrten: 1 + (w?.namen.length ?? 0),
        ...(fahrtenListe ? { fahrtenListe } : {}),
        route: route.trim(),
        ladedatum: isoDate(r.ladedatum),
        ek: num(r.frachtpreis_ek),
        vk: num(r.frachtpreis_vk) + (w?.vk ?? 0),
        betrag: num(r.rgbetrag),
        // Einnahmen der Baumansicht: Rechnungsbetrag ohne Mehrwertsteuer
        netto: netto(num(r.rgbetrag), r.steuerrelevant ? 'S' : 'E', firma.ust_satz),
        faktura: r.faktura,
        fakturadatum: isoDate(r.fakturadatum),
        // zur Korrektur geöffnet: Rechnungsnummer vorgemerkt, Auftrag wieder offen und bearbeitbar
        fakturaReserviert: r.faktura_reserviert ?? null,
        rechnungVermerk: r.rechnung_vermerk ?? null,
        status: r.faktura ? 'Fakturiert' : r.abgeschlossen_am ? 'Ohne Rechnung' : 'Offen',
        abgeschlossenAm: isoDate(r.abgeschlossen_am),
        abgeschlossenGrund: r.abgeschlossen_grund ?? null,
        dokFehlen: r.dok_fehlen,
        ...(rueckmeldungen?.has(r.auftragsnr) ? { rueckmeldungen: rueckmeldungen.get(r.auftragsnr) } : {}),
        ...(termine ? { laden: termine.laden, entladen: termine.entladen } : {}),
        ...(belege ? { belege: belege.get(r.auftragsnr) ?? { eingang: 0, eigen: 0 } } : {}),
        ...(belege ? { bereit: bereitZurRechnung({ faktura: r.faktura, inKorrektur: !!r.faktura_reserviert, abgeschlossen: !!r.abgeschlossen_am, dokFehlen: !!r.dok_fehlen, alleRechnungenDa: fahrtenListe?.every((f) => f.rechnungDa) }, papiere?.get(r.auftragsnr), !!mailOffen?.has(r.auftragsnr)) } : {}),
        ...(mitAbrechnung ? {
          abrechnung: abrechnungsStatus({
            faktura: r.faktura, fakturadatum: isoDate(r.fakturadatum), abgeschlossenAm: isoDate(r.abgeschlossen_am), bezahltAm: isoDate(r.bezahlt_am),
          }, ziel, tag),
        } : {}),
      };
    });
  });

  // ---- Einzelner Auftrag ----
  app.get('/auftraege/:nr', { preHandler: requireAuth(P.display) }, async (req) => {
    const { nr } = z.object({ nr: z.string() }).parse(req.params);
    const a = await auftragLesen(nr);
    // Holzträger: Produktliste ergänzen, falls noch keine Träger erfasst sind
    if (a.typ === 'H' && !a.traeger.length) a.traeger = await traegerVorschlag();
    return { ...a, ...(funktionAktiv(F_ERINNERUNG) ? { rueckmeldungen: await rueckmeldungenAuftrag(nr) } : {}) };
  });

  /** Vorlage für einen neuen Auftrag (F = Fracht, H = Holzträger) – Nummer nur als Vorschau */
  app.get('/neu/:typ', { preHandler: requireAuth(P.edit) }, async (req) => {
    const { typ } = z.object({ typ: z.enum(['F', 'H']) }).parse(req.params);
    const jahr = new Date().getFullYear();
    return {
      nummerVorschau: await nummerVorschau(NR_AUFTRAG, jahr),
      typ,
      anlagedatum: heute(),
      palettentausch: '099',
      steuerrelevant: true,
      steuerbefreiung: null,
      dok_fehlen: false,
      nicht_erinnern: false,
      kennzeichen: 'Bitte angeben',
      ladeweise: '001',
      fahrzeugtyp: '001',
      ladegut: '002',
      frachtpreis_ek: 0,
      frachtpreis_vk: 0,
      stops: [leererStop(1), leererStop(2)],
      fahrten: [],
      traeger: typ === 'H' ? await traegerVorschlag() : [],
    };
  });

  app.post('/auftraege', { preHandler: requireAuth(P.edit) }, async (req) => {
    const body = auftragSchema.extend({ typ: z.enum(['F', 'H']) }).parse(req.body);
    const nr = await change(req, async (tx) => {
      const jahr = Number((body.anlagedatum ?? heute()).slice(0, 4));
      const n = await naechsteNummer(tx, NR_AUFTRAG, jahr);
      await auftragSchreiben(tx, n, body, body.typ, true);
      return n;
    });
    return { auftragsnr: nr };
  });

  app.put('/auftraege/:nr', { preHandler: requireAuth(P.edit) }, async (req) => {
    const { nr } = z.object({ nr: z.string() }).parse(req.params);
    const body = auftragSchema.extend({ typ: z.enum(['F', 'H']) }).parse(req.body);
    await change(req, async (tx) => {
      const [alt] = await tx`select faktura from transport.auftraege where auftragsnr = ${nr} for update`;
      if (!alt) throw new BusinessError(`Auftrag ${nr} nicht gefunden.`, 404);
      // Fakturierte Aufträge (#121): nur noch „Dokumente fehlen“ und Besonderheiten änderbar,
      // Dokumente werden über /auftraege/:nr/dokumente zugeordnet – alle übrigen Felder bleiben, wie sie sind.
      if (alt.faktura) {
        await tx`update transport.auftraege set dok_fehlen = ${body.dok_fehlen}, besonderheiten = ${body.besonderheiten} where auftragsnr = ${nr}`;
        // Grund ohne MwSt (#121) bleibt korrigierbar: ändert nur den Hinweistext der Rechnung, nicht die Beträge (0 % bleibt 0 %)
        if (body.steuerbefreiung) {
          await tx`update transport.auftraege set steuerbefreiung = ${body.steuerbefreiung} where auftragsnr = ${nr} and not steuerrelevant`;
        }
        return;
      }
      await auftragSchreiben(tx, nr, body, body.typ, false);
    });
    return { auftragsnr: nr };
  });

  /**
   * Rechnung des Unternehmers einer Fahrt abhaken bzw. den Haken zurücknehmen. Eigener Weg neben dem Speichern: die Rechnungen kommen
   * oft erst, wenn der Auftrag schon fakturiert oder abgeschlossen ist.
   */
  app.put('/auftraege/:nr/fahrten/:pos/rechnung', { preHandler: requireAuth(P.edit) }, async (req) => {
    const { nr, pos } = z.object({ nr: z.string(), pos: z.coerce.number().int().min(1).max(99) }).parse(req.params);
    const { da } = z.object({ da: z.boolean() }).parse(req.body);
    await change(req, async (tx) => {
      const [a] = await tx`select 1 from transport.auftraege where auftragsnr = ${nr} for update`;
      if (!a) throw new BusinessError(`Auftrag ${nr} nicht gefunden.`, 404);
      if (pos > 1 && !(await tx`select 1 from transport.fahrten where auftragsnr = ${nr} and pos = ${pos}`).length) throw new BusinessError(`Auftrag ${nr} hat keine Fahrt ${pos}.`, 404);
      if (da) await hakenSchreiben(tx, nr, pos, null);
      else await tx`delete from transport.fahrt_rechnungen where auftragsnr = ${nr} and pos = ${pos}`;
    }, { action: da ? 'UNTERNEHMERRECHNUNG_DA' : 'UNTERNEHMERRECHNUNG_OFFEN' });
    return { fahrtRechnungen: (await auftragLesen(nr)).fahrtRechnungen };
  });

  // ---- Ohne Rechnung abschließen / wieder öffnen (ersetzt das frühere Ausbuchen mit 0 Euro) ----
  app.post('/auftraege/abschliessen', { preHandler: requireAuth(P.edit) }, async (req) => {
    const b = z.object({ auftraege: z.array(z.string()).min(1).max(500), grund: z.string().trim().min(1, 'Bitte einen Grund angeben.').max(500) }).parse(req.body);
    return change(req, async (tx) => {
      const r = await tx`update transport.auftraege set abgeschlossen_am = current_date, abgeschlossen_grund = ${b.grund}
                          where auftragsnr = any(${b.auftraege}) and faktura is null and faktura_reserviert is null and abgeschlossen_am is null returning auftragsnr`;
      if (!r.count) throw new BusinessError('Unter der Auswahl ist kein offener Auftrag (zur Korrektur geöffnete Rechnungen bitte neu erzeugen oder entfernen).');
      return { abgeschlossen: r.map((x) => x.auftragsnr as string).sort(), ignoriert: b.auftraege.length - r.count };
    }, { action: 'OHNE_RECHNUNG_ABGESCHLOSSEN', reason: b.grund });
  });

  app.post('/auftraege/oeffnen', { preHandler: requireAuth(P.edit) }, async (req) => {
    const b = z.object({ auftraege: z.array(z.string()).min(1).max(500) }).parse(req.body);
    return change(req, async (tx) => {
      const r = await tx`update transport.auftraege set abgeschlossen_am = null, abgeschlossen_grund = null
                          where auftragsnr = any(${b.auftraege}) and abgeschlossen_am is not null returning auftragsnr`;
      if (!r.count) throw new BusinessError('Unter der Auswahl ist kein ohne Rechnung abgeschlossener Auftrag.');
      return { geoeffnet: r.map((x) => x.auftragsnr as string).sort() };
    }, { action: 'WIEDER_GEOEFFNET' });
  });

  /**
   * Zusammenführen: Mehrere offene Frachtaufträge desselben Kunden mit derselben Route werden EIN Auftrag mit mehreren Fahrten.
   * Ziel ist der Auftrag mit der kleinsten Nummer; die übrigen werden seine Fahrten (Unternehmer, Kennzeichen, Fahrzeugtyp,
   * Frachtpreis VK, Ladedatum), ihr Frachtpreis EK wird addiert, ihre Dokumente ziehen um – danach entfallen sie als Aufträge
   * (Nummern werden nicht neu vergeben, der Vorgang steht im Änderungsbeleg). pruefen = true liefert nur, was geschähe.
   */
  app.post('/auftraege/zusammenfuehren', { preHandler: requireAuth(P.edit) }, async (req) => {
    const b = z.object({ auftraege: z.array(z.string()).min(2, 'Bitte mindestens zwei Aufträge auswählen.').max(30), pruefen: z.boolean().default(false) }).parse(req.body);
    const nrs = [...new Set(b.auftraege)];
    const lesen = async (db: Tx) => {
      const auftraege = [];
      for (const nr of nrs.sort()) auftraege.push(await auftragLesen(nr, db));
      const kandidaten: Kandidat[] = auftraege.map((a) => ({
        auftragsnr: a.auftragsnr, typ: a.typ, kunde: a.kunde, rechnungsempfaenger: a.rechnungsempfaenger, faktura: a.faktura ?? a.faktura_reserviert,
        abgeschlossen_am: a.abgeschlossen_am, steuerrelevant: a.steuerrelevant, steuerbefreiung: a.steuerbefreiung,
        hatTraeger: a.traeger.some((t) => t.menge > 0), route: routenSchluessel(a.stops), ordernummer: a.ordernummer, ladenummer: a.ladenummer,
      }));
      return { auftraege, ...zusammenfuehrenPruefen(kandidaten) };
    };
    if (b.pruefen) {
      const { auftraege, ...r } = await lesen(sql as unknown as Tx);
      return { ...r, fahrten: auftraege.reduce((s, a) => s + 1 + a.fahrten.length, 0) };
    }
    return change(req, async (tx) => {
      await tx`select 1 from transport.auftraege where auftragsnr = any(${nrs}) order by auftragsnr for update`;
      const { auftraege, ziel, quellen, fehler, hinweise } = await lesen(tx);
      if (fehler.length) throw new BusinessError(fehler.join(' '));
      const z = auftraege.find((a) => a.auftragsnr === ziel)!;
      let pos = 1 + z.fahrten.length;
      // Haken „Rechnung da“: gemerkte; bei Aufträgen mit einer Fahrt genügt eine schon abgelegte Eingangsrechnung (Ablage vor Einführung der Haken)
      const papiere = await papiereJeAuftrag(nrs, tx);
      const haken = async (a: typeof z) => (a.fahrtRechnungen.length || a.fahrten.length || !papiere.get(a.auftragsnr)?.rechnungen
        ? await tx`select pos::int as pos, eingegangen_am, dokument from transport.fahrt_rechnungen where auftragsnr = ${a.auftragsnr}`
        : [{ pos: 1, eingegangen_am: null, dokument: null }]) as { pos: number; eingegangen_am: Date | null; dokument: string | null }[];
      for (const h of await haken(z)) await hakenSchreiben(tx, ziel, h.pos, h.dokument, h.eingegangen_am);
      let ek = z.frachtpreis_ek;
      let besonderheiten = z.besonderheiten ?? '';
      const werte = { ordernummer: z.ordernummer, ladenummer: z.ladenummer, leistungsdatum: z.leistungsdatum, dok_fehlen: z.dok_fehlen };
      for (const q of auftraege.filter((a) => quellen.includes(a.auftragsnr))) {
        // Fahrt 1 der Quelle (ihre Auftragsfelder, Ladedatum = Termin ihres ersten Stops) und ihre weiteren Fahrten
        const fahrten = [
          { unternehmer: q.unternehmer, kennzeichen: q.kennzeichen, fahrzeugtyp: q.fahrzeugtyp, frachtpreis_vk: q.frachtpreis_vk, ladedatum: q.stops[0]?.datum ?? null, entladedatum: q.stops[letzteEntladung(q.stops)]?.datum_e ?? null },
          ...q.fahrten.map((f) => ({ unternehmer: f.unternehmer, kennzeichen: f.kennzeichen, fahrzeugtyp: f.fahrzeugtyp, frachtpreis_vk: f.frachtpreis_vk, ladedatum: f.ladedatum, entladedatum: f.entladedatum })),
        ];
        await rueckmeldungenUmziehen(tx, q.auftragsnr, ziel, pos);
        for (const h of await haken(q)) await hakenSchreiben(tx, ziel, pos + h.pos, h.dokument, h.eingegangen_am);
        for (const f of fahrten) await tx`insert into transport.fahrten ${tx({ auftragsnr: ziel, pos: ++pos, ...f })}`;
        ek += q.frachtpreis_ek;
        if (q.besonderheiten && !besonderheiten.includes(q.besonderheiten)) besonderheiten = [besonderheiten, q.besonderheiten].filter(Boolean).join('\n\n');
        werte.ordernummer ??= q.ordernummer;
        werte.ladenummer ??= q.ladenummer;
        werte.leistungsdatum ??= q.leistungsdatum;
        werte.dok_fehlen ||= q.dok_fehlen;
        await tx`insert into transport.auftrag_dokumente (auftragsnr, doc_id, titel, datei, erstellt_am, erstellt_von)
                 select ${ziel}, doc_id, titel, datei, erstellt_am, erstellt_von from transport.auftrag_dokumente where auftragsnr = ${q.auftragsnr}
                 on conflict do nothing`;
        await tx`delete from transport.auftrag_dokumente where auftragsnr = ${q.auftragsnr}`;
        await tx`delete from transport.auftraege where auftragsnr = ${q.auftragsnr}`;
      }
      const firma = await firmaLesen(tx);
      await tx`update transport.auftraege set ${tx({
        ...werte, frachtpreis_ek: ek, besonderheiten: besonderheiten || null,
        rgbetrag: rechnungsbetrag({ frachtpreis_ek: ek, steuerrelevant: z.steuerrelevant }, z.traeger, firma.ust_satz),
      })} where auftragsnr = ${ziel}`;
      return { ziel, quellen, fahrten: pos, hinweise };
    }, { action: 'ZUSAMMENGEFUEHRT', reason: `Aufträge ${nrs.sort().join(', ')} zu einem Auftrag mit mehreren Fahrten` });
  });

  // ---- Rechnungen (Einzel/Sammel) ----
  /** Rechnungsempfänger je Auftrag (abweichender Empfänger vor Kunde) für die Prüfung der Sammelrechnung */
  const empfaengerZeilen = async (db: Tx, nrs: string[]): Promise<EmpfaengerZeile[]> => {
    if (!nrs.length) return [];
    const rows = await db`select a.auftragsnr, coalesce(a.rechnungsempfaenger, a.kunde) as adrnr, ad.kundenname,
                                 concat_ws(' ', ad.strasse, ad.hausnummer) as strasse, concat_ws(' ', ad.plz, ad.ort) as ort
                            from transport.auftraege a
                            left join transport.adressen ad on ad.adrnr = coalesce(a.rechnungsempfaenger, a.kunde)
                           where a.auftragsnr = any(${nrs})`;
    return rows.map((r) => ({
      auftragsnr: r.auftragsnr as string, adrnr: (r.adrnr as number | null) ?? null, name: (r.kundenname as string | null) ?? null,
      anschrift: [r.strasse, r.ort].map((x) => String(x ?? '').trim()).filter(Boolean).join(', ') || null,
    }));
  };

  /**
   * Sammelrechnung vorab prüfen (Konzept Rechnungen, Abschnitt 6): Haben die offenen Aufträge verschiedene Rechnungsempfänger,
   * zeigt die Oberfläche beim Erstellen eine Warnung, wer auf der Rechnung steht. Keine Sperre – erstellt wird nach Bestätigung.
   */
  app.post('/rechnungen/sammel-pruefen', { preHandler: requireAuth(P.rechnung) }, async (req) => {
    const { auftraege } = z.object({ auftraege: z.array(z.string()).min(1).max(500) }).parse(req.body);
    const offen = (await sql`select auftragsnr from transport.auftraege where auftragsnr = any(${auftraege})
                             and faktura is null and abgeschlossen_am is null and faktura_reserviert is null`).map((r) => r.auftragsnr as string);
    return empfaengerPruefen(await empfaengerZeilen(sql as unknown as Tx, offen));
  });

  app.post('/rechnungen', { preHandler: requireAuth(P.rechnung) }, async (req) => {
    const { auftraege, sammel, empfaengerBestaetigt } = z.object({
      auftraege: z.array(z.string()).min(1), sammel: z.boolean(),
      /** Sammelrechnung trotz verschiedener Rechnungsempfänger (Warnung bestätigt) */
      empfaengerBestaetigt: z.boolean().default(false),
    }).parse(req.body);
    const firma = await firmaLesen();
    return change(req, async (tx) => {
      // zur Korrektur geöffnete Rechnungen kommen immer vollständig zurück – bei einer Sammelrechnung mit allen ihren Aufträgen
      const rows = await tx`select auftragsnr, faktura, abgeschlossen_am, faktura_reserviert, fakturadatum_reserviert from transport.auftraege
                            where auftragsnr = any(${auftraege})
                               or faktura_reserviert in (select faktura_reserviert from transport.auftraege
                                                          where auftragsnr = any(${auftraege}) and faktura_reserviert is not null)
                            order by auftragsnr for update`;
      // ohne Rechnung abgeschlossene Aufträge bekommen keine Rechnung (erst wieder öffnen)
      const plan = rechnungenPlanen(rows.map((r) => ({
        auftragsnr: r.auftragsnr as string, faktura: r.faktura as string | null, abgeschlossen_am: r.abgeschlossen_am,
        faktura_reserviert: r.faktura_reserviert as string | null, fakturadatum_reserviert: isoDate(r.fakturadatum_reserviert),
      })), auftraege);
      if (!plan.neu.length && !plan.korrekturen.length) throw new BusinessError('Keine offenen Aufträge ausgewählt.');
      if (sammel && plan.neu.length === 1 && !plan.korrekturen.length) throw new BusinessError('Für eine Sammelrechnung bitte mindestens zwei offene Aufträge auswählen.');
      if (sammel && plan.neu.length > 1) {
        const pruefung = empfaengerPruefen(await empfaengerZeilen(tx, plan.neu));
        if (pruefung.verschieden && !empfaengerBestaetigt) throw new BusinessError(`${pruefung.text} Bitte die Sammelrechnung erneut auslösen und die Warnung bestätigen.`);
      }
      const fakturen: string[] = [];
      // Korrektur: dieselbe Nummer und dasselbe Rechnungsdatum wie vorher; der Vermerk bekommt das Datum der Korrektur
      for (const k of plan.korrekturen) {
        await tx`update transport.auftraege set faktura = ${k.faktura}, fakturadatum = coalesce(${k.datum}::date, current_date),
                        faktura_reserviert = null, fakturadatum_reserviert = null, rechnung_korrigiert_am = current_date
                  where auftragsnr = any(${k.auftraege})`;
        fakturen.push(k.faktura);
      }
      const jahr = new Date().getFullYear();
      let faktura = '';
      for (const nr of plan.neu) {
        if (!sammel || !faktura) {
          faktura = await naechsteNummer(tx, NR_RECHNUNG, jahr, firma.rechnung_startnr);
          fakturen.push(faktura);
        }
        await tx`update transport.auftraege set faktura = ${faktura}, fakturadatum = current_date where auftragsnr = ${nr}`;
      }
      return { fakturen, ignoriert: plan.ignoriert, korrigiert: plan.korrekturen.map((k) => ({ faktura: k.faktura, auftraege: k.auftraege })) };
    }, { action: sammel ? 'SAMMELRECHNUNG' : 'RECHNUNG',
         reason: sammel && empfaengerBestaetigt ? 'Warnung bestätigt: verschiedene Rechnungsempfänger in der Sammelrechnung' : null });
  });

  /**
   * Rechnung zur Korrektur öffnen: Die ganze Rechnung (Sammelrechnung: alle ihre Aufträge) wird wieder bearbeitbar.
   * Nummer und Rechnungsdatum bleiben vorgemerkt und werden beim erneuten Erzeugen wieder vergeben; der Vermerk erklärt die
   * Änderung, steht im Änderungsbeleg und auf der neu gedruckten Rechnung. Ein erfasster Zahlungseingang bleibt erhalten.
   * pruefen = true liefert nur, welche Rechnungen und Aufträge betroffen sind.
   */
  app.post('/rechnungen/korrigieren', { preHandler: requireAuth(P.rechnung) }, async (req) => {
    const b = z.object({ auftraege: z.array(z.string()).min(1).max(500), pruefen: z.boolean().default(false), vermerk: z.string().max(500).default('') }).parse(req.body);
    const lesen = async (db: Tx) => {
      const fakturen = (await db`select distinct faktura from transport.auftraege where auftragsnr = any(${b.auftraege}) and faktura is not null`).map((r) => r.faktura as string);
      const betroffen = fakturen.length
        ? await db`select auftragsnr, faktura from transport.auftraege where faktura = any(${fakturen}) order by faktura, auftragsnr`
        : [];
      return {
        rechnungen: fakturen.sort().map((f) => ({ faktura: f, auftraege: betroffen.filter((r) => r.faktura === f).map((r) => r.auftragsnr as string) })),
        zusaetzlich: betroffen.map((r) => r.auftragsnr as string).filter((n) => !b.auftraege.includes(n)),
      };
    };
    if (b.pruefen) return lesen(sql as unknown as Tx);
    const vermerk = b.vermerk.trim();
    if (!vermerk) throw new BusinessError('Bitte einen Vermerk angeben – er erklärt die Änderung und steht auf der neuen Rechnung.');
    return change(req, async (tx) => {
      await tx`select 1 from transport.auftraege where auftragsnr = any(${b.auftraege}) order by auftragsnr for update`;
      const r = await lesen(tx);
      if (!r.rechnungen.length) throw new BusinessError('Unter der Auswahl ist kein fakturierter Auftrag.');
      await tx`update transport.auftraege set faktura_reserviert = faktura, fakturadatum_reserviert = fakturadatum,
                      faktura = null, fakturadatum = null, rechnung_vermerk = ${vermerk}
                where faktura = any(${r.rechnungen.map((x) => x.faktura)})`;
      return r;
    }, { action: 'RECHNUNG_ZUR_KORREKTUR_GEOEFFNET', reason: vermerk });
  });

  /**
   * Rechnungen entfernen (#170): Die Rechnung wird als Ganzes entfernt – bei einer Sammelrechnung alle ihre Aufträge.
   * pruefen = true liefert nur, welche Rechnungen und Aufträge betroffen sind. Die Rechnungsnummer wird nicht neu vergeben;
   * der Vorgang steht im Änderungsbeleg (RECHNUNG_ENTFERNT, mit Grund).
   */
  app.post('/rechnungen/entfernen', { preHandler: requireAuth(P.rechnungEntfernen) }, async (req) => {
    const b = z.object({ auftraege: z.array(z.string()).min(1).max(500), pruefen: z.boolean().default(false), grund: z.string().max(500).default('') }).parse(req.body);
    const lesen = async (db: Tx) => {
      // auch zur Korrektur geöffnete Rechnungen (vorgemerkte Nummer) – sie werden dann nicht mehr neu erzeugt
      const fakturen = (await db`select distinct coalesce(faktura, faktura_reserviert) as f from transport.auftraege
                                  where auftragsnr = any(${b.auftraege}) and coalesce(faktura, faktura_reserviert) is not null`).map((r) => r.f as string);
      const betroffen = fakturen.length
        ? await db`select auftragsnr, coalesce(faktura, faktura_reserviert) as faktura from transport.auftraege
                    where faktura = any(${fakturen}) or faktura_reserviert = any(${fakturen}) order by 2, auftragsnr`
        : [];
      return {
        rechnungen: fakturen.sort().map((f) => ({ faktura: f, auftraege: betroffen.filter((r) => r.faktura === f).map((r) => r.auftragsnr as string) })),
        zusaetzlich: betroffen.map((r) => r.auftragsnr as string).filter((n) => !b.auftraege.includes(n)),
      };
    };
    if (b.pruefen) return lesen(sql as unknown as Tx);
    if (!b.grund.trim()) throw new BusinessError('Bitte einen Grund angeben – er steht im Änderungsbeleg.');
    return change(req, async (tx) => {
      const r = await lesen(tx);
      if (!r.rechnungen.length) throw new BusinessError('Unter der Auswahl ist kein fakturierter Auftrag.');
      const fs = r.rechnungen.map((x) => x.faktura);
      await tx`update transport.auftraege set faktura = null, fakturadatum = null, bezahlt_am = null, faktura_reserviert = null,
                      fakturadatum_reserviert = null, rechnung_vermerk = null, rechnung_korrigiert_am = null
                where faktura = any(${fs}) or faktura_reserviert = any(${fs})`;
      return r;
    }, { action: 'RECHNUNG_ENTFERNT', reason: b.grund.trim() });
  });

  /**
   * Zahlungseingang (Spalte „Abrechnung“): bezahltAm setzt das Datum, null nimmt die Zahlung zurück. Es zählt die Rechnung –
   * bei einer Sammelrechnung gilt das Datum für alle ihre Aufträge, auch nicht ausgewählte. Steht im Änderungsbeleg.
   */
  app.post('/zahlungen', { preHandler: requireAuth(P.zahlung) }, async (req) => {
    const b = z.object({ auftraege: z.array(z.string()).min(1).max(500), bezahltAm: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }).parse(req.body);
    if (b.bezahltAm && b.bezahltAm > heute()) throw new BusinessError('Das Zahlungsdatum darf nicht in der Zukunft liegen.');
    return change(req, async (tx) => {
      const fakturen = (await tx`select distinct faktura from transport.auftraege where auftragsnr = any(${b.auftraege}) and faktura is not null`).map((r) => r.faktura as string);
      if (!fakturen.length) throw new BusinessError('Unter der Auswahl ist kein fakturierter Auftrag.');
      if (b.bezahltAm) {
        const [frueh] = await tx`select faktura, fakturadatum from transport.auftraege where faktura = any(${fakturen}) and fakturadatum > ${b.bezahltAm} limit 1`;
        if (frueh) throw new BusinessError(`Rechnung ${frueh.faktura} ist vom ${String(isoDate(frueh.fakturadatum)).split('-').reverse().join('.')} – die Zahlung kann nicht davor liegen.`);
      }
      const r = await tx`update transport.auftraege set bezahlt_am = ${b.bezahltAm} where faktura = any(${fakturen}) returning auftragsnr`;
      return { rechnungen: fakturen.sort(), auftraege: r.map((x) => x.auftragsnr as string).sort() };
    }, { action: b.bezahltAm ? 'ZAHLUNG_ERFASST' : 'ZAHLUNG_ZURUECKGENOMMEN' });
  });

  // ---- Dokumente (PDF) ----
  app.get('/pdf/:art/:id', { preHandler: requireAuth(P.display) }, async (req, reply) => {
    const { art, id } = z.object({ art: z.enum(['T', 'L', 'R']), id: z.string() }).parse(req.params);
    const { pdf, name } = await dokumentPdf(art, id);
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${name}"`).send(pdf);
  });

  /**
   * Gedruckte Belege automatisch in Paperless ablegen (Funktion transport.paperless.automatisch). Die PDF-Vorschau „Drucken“
   * meldet ihre Belege hier; abgelegt wird im Hintergrund, nur wenn Paperless eingerichtet ist und sich der Auftrag geändert hat.
   */
  app.post('/archiv', { preHandler: requireAuth(P.display) }, async (req) => {
    const b = z.object({
      belege: z.array(z.object({ art: z.enum(['T', 'L', 'R']), kennung: z.string().trim().min(1).max(40) })).min(1).max(200),
      anlass: z.enum(['druck', 'versand']).default('druck'),
    }).parse(req.body);
    const geplant = await belegeImHintergrund(b.belege, { anlass: b.anlass, ctx: changeCtx(req), benutzer: benutzerName(req), log: req.log });
    return { geplant };
  });

  // ---- E-Rechnung ----
  app.get('/xrechnung/:faktura', { preHandler: requireAuth(P.display) }, async (req) => {
    const { faktura } = z.object({ faktura: z.string() }).parse(req.params);
    const res = await xrechnungErzeugen(faktura);
    // alle Aufträge der Rechnung: die Oberfläche speichert das PDF in jeden ihrer Ordner (Sammelrechnung)
    const auftraege = (await sql`select auftragsnr from transport.auftraege where faktura = ${faktura} order by auftragsnr`).map((r) => r.auftragsnr as string);
    return { ...res, anzahlAuftraege: auftraege.length, auftraege };
  });

  /** ZUGFeRD/Factur-X: eingebettetes CII-XML einzeln herunterladen */
  app.get('/zugferd/:faktura/datei', { preHandler: requireAuth(P.display) }, async (req, reply) => {
    const { faktura } = z.object({ faktura: z.string() }).parse(req.params);
    const r = await zugferdXml(faktura);
    if (!r) throw new BusinessError(`Rechnung ${faktura} nicht gefunden.`, 404);
    return reply.type('application/xml; charset=utf-8').header('content-disposition', `attachment; filename="${faktura}_${FX_DATEI}"`).send(r.xml);
  });

  /** Selbstprüfung der E-Rechnung: PDF/A-3-Struktur, Einbettung, Pflichtangaben */
  app.get('/zugferd/:faktura/pruefung', { preHandler: requireAuth(P.display) }, async (req) => {
    const { faktura } = z.object({ faktura: z.string() }).parse(req.params);
    const r = await rechnungPdf(faktura);
    if (!r) throw new BusinessError(`Rechnung ${faktura} nicht gefunden.`, 404);
    const pr = pdfPruefen(r.pdf, r.xml);
    return { faktura, profil: 'ZUGFeRD 2.3 / Factur-X 1.0 – EN 16931', datei: FX_DATEI, groesse: r.pdf.length, ...pr, hinweise: r.hinweise };
  });

  app.get('/xrechnung/:faktura/datei', { preHandler: requireAuth(P.display) }, async (req, reply) => {
    const { faktura } = z.object({ faktura: z.string() }).parse(req.params);
    const res = await xrechnungErzeugen(faktura);
    if (!res.xml) throw new BusinessError(res.hinweise.join(' '));
    return reply.type('application/xml; charset=utf-8').header('content-disposition', `attachment; filename="${res.filename}"`).send(res.xml);
  });

  // ---- Versenden: E-Mail-Entwürfe (mailto) ----
  app.post('/mails', { preHandler: requireAuth(P.versand) }, async (req) => {
    const { art, auftraege } = z.object({ art: z.enum(['T', 'L', 'R']), auftraege: z.array(z.string()).min(1) }).parse(req.body);
    const texte = await sql`select art, sprache, text from transport.mailtexte`;
    const res = [];
    // Transportauftrag: je Fahrt eine E-Mail an deren Unternehmer (Angabe „Auftrag-Fahrt“ = nur diese Fahrt)
    const ziele: { auftrag: Awaited<ReturnType<typeof auftragLesen>>; kennung: string }[] = [];
    for (const id of auftraege) {
      if (art === 'T') ziele.push(...await fahrtenFuerVersand(id));
      else ziele.push({ auftrag: await auftragLesen(id), kennung: id });
    }
    for (const { auftrag: a, kennung: nr } of ziele) {
      if (art === 'R' && !a.faktura) continue;
      // Empfänger: Transportauftrag → Unternehmer, Lieferschein/Rechnung → Kunde
      const adr: Adresse | null = art === 'T' ? a.unternehmerAdr : a.kundeAdr;
      const sprache = (adr?.land ?? 'DE') === 'DE' ? 'D' : 'E';
      const anrede = sprache === 'E' ? 'Dear Sir or Madam'
        : adr?.anrede === 'Herr' ? `Sehr geehrter Herr ${condense(`${adr.vorname ?? ''} ${adr.name ?? ''}`)}`
        : adr?.anrede === 'Frau' ? `Sehr geehrte Frau ${condense(`${adr.vorname ?? ''} ${adr.name ?? ''}`)}`
        : 'Sehr geehrte Damen und Herren';
      const vorlage = texte.find((t) => t.art === art && t.sprache === sprache)?.text ?? '';
      const body = vorlage.replace(/\{ANREDE\}/g, anrede).replace(/\{AUFTRAG\}/g, nr).replace(/\{RECHNUNG\}/g, a.faktura ?? '');
      const betreff = art === 'T' ? `Transportauftrag ${nr}` : art === 'L' ? `Lieferschein ${nr}` : `Rechnung ${a.faktura}`;
      const email = adr?.email ?? '';
      res.push({
 // bei mehreren Fahrten „Auftrag-Fahrt“ (so heißt auch das PDF); `auftrag` ist immer die Auftragsnummer
        auftragsnr: nr,
        auftrag: a.auftragsnr,
        faktura: a.faktura,
        art: art === 'T' ? 'Transportauftrag' : art === 'L' ? 'Lieferschein' : `Rechnung ${a.faktura}`,
        empfaenger: condense(`${adr?.kundenname ?? '(kein Empfänger)'} ${email ? `<${email}>` : ''}`),
        betreff,
        // für den E-Mail-Entwurf mit Anhängen im Auftrag (#121): Empfänger und Text einzeln
        an: email, text: body,
        mailto: `mailto:${email}?subject=${encodeURIComponent(betreff)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`,
        hasEmail: !!email,
      });
    }
    return res;
  });

  // ---- Dokumente zum Auftrag (Paperless) ----
  const benutzerName = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
  app.get('/auftraege/:nr/dokumente', { preHandler: requireAuth(P.display) }, async (req) => {
    const { nr } = z.object({ nr: z.string() }).parse(req.params);
    const rows = await sql`select doc_id, titel, datei, erstellt_am, erstellt_von from transport.auftrag_dokumente
                            where auftragsnr = ${nr} order by erstellt_am desc`;
    const f = await firmaLesen();
    const paperless = !!(f.paperless_url && f.paperless_token);
    // zusätzlich alle Paperless-Dokumente mit Custom Field „Auftrag“ = diese Nummer (Migration, Rechnungen); Paperless nicht
    // erreichbar → die Portal-Verknüpfungen trotzdem zeigen
    let docs: Record<string, any>[] = [];
    let feldId: number | null = null;
    let basis: string | null = null;
    let warnung: string | null = null;
    if (paperless) {
      try {
        const pl = paperlessFirma(f);
        basis = await pl.baseUrl();
        const t = await dokumenteZumAuftrag(pl, nr);
        feldId = t.feldId;
        const fehlt = rows.map((r) => r.doc_id as number).filter((id) => !t.docs.some((d) => d.id === id));
        docs = [...t.docs, ...(fehlt.length ? await pl.dokumenteSuchen({ id__in: fehlt.join(',') }) : [])];
      } catch (e) { warnung = `Paperless: ${(e as Error).message}`; }
    }
    const dokumente = zeilenZusammenfuehren(rows as unknown as PortalDok[], docs, { nr, feldId, basis });
    // Eingangsrechnung des Unternehmers (laut Posteingang): „Versenden…“ schlägt dafür DATEV als Ziel vor
    const rechnungen = new Set((dokumente.length ? await sql`select distinct paperless_id from transport.eing_dokumente
      where rolle = 'rechnung' and paperless_id = any(${dokumente.map((d) => d.doc_id)}::int[])` : []).map((r) => r.paperless_id as number));
    return { paperless, warnung, dokumente: dokumente.map((d) => ({ ...d, eingangsrechnung: rechnungen.has(d.doc_id) })) };
  });

  /** Dokument gehört zum Auftrag: im Portal verknüpft oder Custom Field „Auftrag“ nennt die Nummer */
  async function zumAuftrag(nr: string, id: number) {
    const [da] = await sql`select 1 from transport.auftrag_dokumente where auftragsnr = ${nr} and doc_id = ${id}`;
    const f = await firmaLesen();
    if (!da && !(f.paperless_url && f.paperless_token && await perFeldZugeordnet(paperlessFirma(f), nr, id))) throw new BusinessError('Dokument nicht gefunden.', 404);
    return paperlessFirma(f);
  }

  /** Notizen (Kommentare) des Paperless-Dokuments */
  app.get('/auftraege/:nr/dokumente/:id/notizen', { preHandler: requireAuth(P.display) }, async (req) => {
    const p = z.object({ nr: z.string(), id: z.coerce.number().int().positive() }).parse(req.params);
    const pl = await zumAuftrag(p.nr, p.id);
    const [d, n] = await Promise.all([pl.dokument(p.id), pl.notizen(p.id)]);
    return {
      titel: d.title ?? null, datei: d.original_file_name ?? null, datum: d.created ? String(d.created).slice(0, 10) : null,
      link: await pl.ansichtUrl(p.id),
      notizen: n.map((x) => ({ id: x.id, text: x.note, erstellt: x.created, von: typeof x.user === 'object' && x.user ? x.user.username ?? null : null }))
        .sort((a, b) => String(b.erstellt).localeCompare(String(a.erstellt))),
    };
  });

  app.post('/auftraege/:nr/dokumente/:id/notizen', { preHandler: requireAuth(P.edit) }, async (req) => {
    const p = z.object({ nr: z.string(), id: z.coerce.number().int().positive() }).parse(req.params);
    const b = z.object({ text: z.string().trim().min(1, 'Bitte einen Kommentar eingeben.').max(5000) }).parse(req.body);
    const pl = await zumAuftrag(p.nr, p.id);
    await pl.notizAnlegen(p.id, `${b.text} (${benutzerName(req)})`);
    return { text: 'Kommentar in Paperless gespeichert' };
  });

  app.post('/auftraege/:nr/dokumente', { preHandler: requireAuth(P.edit), bodyLimit: 50 * 1024 * 1024 }, async (req) => {
    const { nr } = z.object({ nr: z.string() }).parse(req.params);
    const b = z.object({ datei: z.string().min(1).max(200), inhalt: z.string().min(1, 'Die Datei ist leer.') }).parse(req.body);
    const a = await auftragLesen(nr);
    const k = a.kundeAdr;
    const kunde = k ? [k.kundenname, k.kundenname2].filter(Boolean).join(' ').trim() || null : null;
    const u = a.unternehmerAdr;
    const benutzer = benutzerName(req);
    const d = await dokumentAblegen(await firmaLesen(), {
      auftragsnr: nr, kunde, unternehmer: u ? [u.kundenname, u.kundenname2].filter(Boolean).join(' ').trim() : null, kennzeichen: a.kennzeichen, ordernummer: a.ordernummer,
      datum: heute(), benutzer,
    }, b.datei, b.inhalt, {
      // Paperless braucht länger: Feld „Auftrag“ wird im Hintergrund gesetzt, die Verknüpfung danach gespeichert
      fertig: async (x) => {
        await withChange(changeCtx(req, { sitzung: null, action: 'DOKUMENT_ABLEGEN' }), (tx) => tx`insert into transport.auftrag_dokumente (auftragsnr, doc_id, titel, datei, erstellt_von)
                                values (${nr}, ${x.id}, ${x.titel}, ${x.datei}, ${benutzer}) on conflict do nothing`);
        req.log.info({ auftrag: nr, doc: x.id }, 'Dokument zum Auftrag nachgetragen');
      },
      fehler: (e) => req.log.warn({ auftrag: nr, err: e }, `Dokument zum Auftrag: Nachlauf fehlgeschlagen – ${(e as Error).message}`),
    });
    if (!d.id) {
      return { id: null, text: `„${d.datei}“ ist an Paperless übergeben; Paperless verarbeitet es noch. Feld „Auftrag“ und Zuordnung zu ${nr} werden automatisch nachgetragen – Liste in ein bis zwei Minuten aktualisieren.` };
    }
    await change(req, (tx) => tx`insert into transport.auftrag_dokumente (auftragsnr, doc_id, titel, datei, erstellt_von)
                                values (${nr}, ${d.id}, ${d.titel}, ${d.datei}, ${benutzer}) on conflict do nothing`, { action: 'DOKUMENT_ABLEGEN' });
    return { id: d.id, text: `„${d.datei}“ in Paperless abgelegt (Dokument ${d.id}) und Auftrag ${nr} zugeordnet${d.warnungen.length ? ` – ${d.warnungen.join('; ')}` : ''}` };
  });

  /**
   * Paperless-Suche im Kontext (20.12.2026, Torsten: „Verwende in Abhängigkeit der Anwendung die voreingestellten Systeme“):
   * Livesuche nur im Paperless von Euroflex (Anbindung „Paperless-ngx Euroflex“), nie im Paperless des Vereins. Antwort
   * { treffer, hinweis } wie Dokumentensuche und Vermietung (Kern server/src/lib/paperless-volltext.ts). Ohne Begriff: neueste Dokumente.
   */
  app.get('/paperless/suche', { preHandler: requireAuth(P.edit) }, async (req) => {
    const { q } = z.object({ q: z.string().trim().max(100).default('') }).parse(req.query);
    const pl = paperlessFirma(await firmaLesen());
    if (!q) return sicherSuchen(() => neuesteDokumente(pl, [{}]), req.log);
    if (zuKurz(q)) return { treffer: [], hinweis: null };
    return sicherSuchen(() => volltextSuchen(pl, [{}], q, { key: 'transport', bereich: async () => '' }), req.log);
  });
  /** Vorschau eines Treffers der Suche (vor dem Verknüpfen ansehen) */
  app.get('/paperless/:id/vorschau', { preHandler: requireAuth(P.edit) }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive().max(99_999_999) }).parse(req.params);
    const d = await paperlessFirma(await firmaLesen()).vorschau(id);
    return reply.type(d.contentType).header('content-disposition', `inline; filename="${encodeURIComponent(d.filename)}"`).send(d.data);
  });
  /** vorhandenes Paperless-Dokument dem Auftrag zuordnen: Feld „Auftrag“ ergänzen (wie beim Ablegen) und im Portal verknüpfen */
  app.post('/auftraege/:nr/dokumente/verknuepfen', { preHandler: requireAuth(P.edit) }, async (req) => {
    const { nr } = z.object({ nr: z.string() }).parse(req.params);
    const { id } = z.object({ id: z.coerce.number().int().positive().max(99_999_999) }).parse(req.body);
    await auftragLesen(nr);
    const d = await dubletteUebernehmen(await firmaLesen(), id, nr, '');
    if (!d) throw new BusinessError(`Dokument ${id} gibt es im Paperless von Euroflex nicht.`, 404);
    const titel = d.titel || `Paperless-Dokument ${id}`;
    const [da] = await sql`select 1 from transport.auftrag_dokumente where auftragsnr = ${nr} and doc_id = ${id}`;
    if (!da) {
      await change(req, (tx) => tx`insert into transport.auftrag_dokumente (auftragsnr, doc_id, titel, datei, erstellt_von)
                                  values (${nr}, ${id}, ${titel}, ${null}, ${benutzerName(req)}) on conflict do nothing`, { action: 'DOKUMENT_VERKNUEPFEN' });
    }
    return { id, text: `„${titel}“ (Paperless ${id}) dem Auftrag ${nr} zugeordnet${d.warnungen.length ? ` – ${d.warnungen.join('; ')}` : ''}` };
  });

  /** nur die Verknüpfung lösen – das Dokument bleibt in Paperless */
  app.delete('/auftraege/:nr/dokumente/:id', { preHandler: requireAuth(P.edit) }, async (req) => {
    const p = z.object({ nr: z.string(), id: z.coerce.number().int().positive() }).parse(req.params);
    const r = await change(req, (tx) => tx`delete from transport.auftrag_dokumente where auftragsnr = ${p.nr} and doc_id = ${p.id}`, { action: 'DOKUMENT_LOESEN' });
    if (!r.count) throw new BusinessError('Dokument ist dem Auftrag nicht zugeordnet.');
    return { text: `Dokument ${p.id} vom Auftrag ${p.nr} gelöst (bleibt in Paperless)` };
  });

  /** Datei nur für Dokumente, die dem Auftrag zugeordnet sind (Portal oder Custom Field „Auftrag“); ?vorschau=1 = Vorschau */
  app.get('/auftraege/:nr/dokumente/:id/datei', { preHandler: requireAuth(P.display) }, async (req, reply) => {
    const p = z.object({ nr: z.string(), id: z.coerce.number().int().positive() }).parse(req.params);
    const { vorschau } = z.object({ vorschau: z.coerce.boolean().default(false) }).parse(req.query);
    const pl = await zumAuftrag(p.nr, p.id);
    // Vorschau: archivierte Fassung (PDF auch für Bilder und Office-Dateien) für das Popup im Auftrag
    const d = vorschau ? await pl.vorschau(p.id) : await pl.download(p.id);
    return reply.type(d.contentType).header('content-disposition', `inline; filename="${encodeURIComponent(d.filename)}"`).send(d.data);
  });

  // ---- E-Mail zum Auftrag über Outlook 365 (#235, n8n-Workflow „Euroflex Mailversand“) ----
  // absender: Absender und BCC je Dokumentart (Funktion transport.versand.rechnung) – zur Anzeige im Dialog; rechnung = R (älter)
  app.get('/mail/info', { preHandler: requireAuth(P.versand) }, async () => {
    const regeln = await versandRegeln();
    return { ...(await mailInfo()), absender: regeln, rechnung: regeln.R };
  });

  /**
   * Ausgewählte Dokumente des Auftrags senden: eine E-Mail an den Empfänger und parallel eine eigene E-Mail an die feste zweite
   * Adresse der Anbindung. `dateien` kommen aus dem Ablageordner des Benutzers (Browser), `dokumente` sind Paperless-Dokumente,
   * die dem Auftrag zugeordnet sind. `modus: 'entwurf'` legt die E-Mails nur als Entwürfe im Postfach ab.
   */
  app.post('/auftraege/:nr/mail', { preHandler: requireAuth(P.versand), bodyLimit: 40 * 1024 * 1024 }, async (req) => {
    const { nr } = z.object({ nr: z.string() }).parse(req.params);
    const b = z.object({
      modus: z.enum(['senden', 'entwurf']).default('senden'),
      an: z.string().trim().min(1, 'Bitte einen Empfänger angeben.').max(500),
      cc: z.string().trim().max(500).default(''),
      betreff: z.string().trim().min(1, 'Bitte einen Betreff angeben.').max(200),
      text: z.string().max(20_000).default(''),
      dateien: z.array(z.object({ name: z.string().trim().min(1).max(200), inhalt: z.string().min(1, 'Die Datei ist leer.') })).max(30).default([]),
      dokumente: z.array(z.coerce.number().int().positive()).max(30).default([]),
      nur: z.array(z.enum(['kunde', 'kopie'])).min(1).optional(),
      // Vorlage (Dokumentart): festes Absender-Postfach und BCC dieser Art aus den Einstellungen (Funktion transport.versand.rechnung);
      // rechnung = true ist die ältere Form für art 'R'
      art: z.enum(['T', 'L', 'R']).optional(),
      rechnung: z.boolean().default(false),
    }).parse(req.body);
    await auftragLesen(nr);
    const art = b.art ?? (b.rechnung ? 'R' : undefined);
    const rv = art ? (await versandRegeln())[art] : { absender: null, bcc: [] as string[] };
    // Einrichtung, Postfach und Adressen zuerst – erst danach Dateien entpacken und Dokumente aus Paperless holen
    await versandBereit(rv.absender);
    adressenPruefen(b.an, 'Empfänger');
    adressenPruefen(b.cc, 'CC');
    const erlaubt = [...DATEITYPEN, 'xml', 'zip'];
    const dateien: VersandDatei[] = b.dateien.map((d) => {
      const name = d.name.split(/[\\/]/).pop()!.trim();
      if (!erlaubt.includes(endung(name))) throw new BusinessError(`„${name}“: Dateityp wird als Anhang nicht unterstützt (erlaubt: ${erlaubt.join(', ')}).`);
      const daten = Buffer.from(d.inhalt.replace(/^data:[^,]*,/, ''), 'base64');
      if (!daten.length) throw new BusinessError(`„${name}“ ist leer.`);
      return { name, daten, mime: mimeTyp(name) };
    });
    const ids = [...new Set(b.dokumente)];
    if (ids.length) {
      // nur Dokumente, die diesem Auftrag zugeordnet sind (wie beim Herunterladen)
      const rows = await sql`select doc_id, titel, datei from transport.auftrag_dokumente where auftragsnr = ${nr} and doc_id = any(${ids}::int[])`;
      // über das Custom Field „Auftrag“ zugeordnete Dokumente (Migration, Rechnungen) zählen ebenfalls
      const fa = await firmaLesen();
      const fehlt: number[] = [];
      for (const id of ids.filter((x) => !rows.some((r) => r.doc_id === x))) {
        if (!(fa.paperless_url && fa.paperless_token && await perFeldZugeordnet(paperlessFirma(fa), nr, id))) fehlt.push(id);
      }
      if (fehlt.length) throw new BusinessError(`Dokument ${fehlt.join(', ')} ist dem Auftrag ${nr} nicht zugeordnet.`);
      const pl = paperlessFirma(fa);
      for (const id of ids) {
        const row = rows.find((r) => r.doc_id === id) ?? { datei: null };
        const d = await pl.download(id);
        // Paperless liefert die archivierte Fassung (meist PDF): passt die Endung des abgelegten Namens nicht dazu, gilt der Name von Paperless
        const pdf = /pdf/i.test(d.contentType);
        const name = row.datei && (!pdf || /\.pdf$/i.test(row.datei)) ? row.datei : d.filename;
        dateien.push({ name, daten: d.data, mime: pdf ? 'application/pdf' : d.contentType.split(';')[0].trim() || mimeTyp(name) });
      }
    }
    const ergebnis = await euroflexMailSenden({ nr, modus: b.modus, an: b.an, cc: b.cc, betreff: b.betreff, text: b.text, dateien, nur: b.nur, benutzer: benutzerName(req), absender: rv.absender, bcc: rv.bcc });
    // versendete Belege (Transportauftrag, Lieferschein, Rechnung) automatisch in Paperless – nur, wenn eine E-Mail hinausging
    if (ergebnis.mails.some((m) => m.status !== 'fehler')) {
      await belegeImHintergrund(versendeteBelege(dateien), { anlass: 'versand', ctx: changeCtx(req), benutzer: benutzerName(req), log: req.log });
    }
    return ergebnis;
  });

  // ---- Paperless ----
  app.post('/paperless', { preHandler: requireAuth(P.versand) }, async (req) => {
    const { fakturen } = z.object({ fakturen: z.array(z.string()).min(1) }).parse(req.body);
    const msgs: { faktura: string; ok: boolean; message: string; id?: number | null }[] = [];
    for (const f of [...new Set(fakturen)]) {
      // ausdrücklich gewünscht: auch ohne Änderung ablegen; merkt sich den Stand für die automatische Ablage
      const e = await belegAblegen({ art: 'R', kennung: f }, { anlass: 'versand', ctx: changeCtx(req), benutzer: benutzerName(req), erzwingen: true });
      msgs.push({ faktura: f, ok: e.ok, message: e.message, id: e.id });
    }
    return msgs;
  });

  // ---- Kontakte ----
  await kontaktRoutes(app, P);
  await mailworkflowRoutes(app, P.stammdaten);
  await eingangRoutes(app);
  await belegRoutes(app);
  await sammelversandRoutes(app);
  await erinnerungAntwortRoutes(app);
  await erinnerungRoutes(app, { display: P.display, edit: P.edit, versand: P.versand, versandSenden: P.versandSenden });
  /**
   * Vorschläge für die Stops (#Stop-Vorschläge): bekannte Lade- und Entladestellen aus allen Aufträgen, je Firma + Straße + PLZ/Ort
   * einmal (Schreibweise der jüngsten Verwendung), jüngste zuerst; dazu die häufigsten Zeitvorgaben. Gefiltert wird im Browser.
   * „laut LFS“ (Platzhalter beim Frachtauftrag) zählt nicht als Anschrift.
   */
  app.get('/stops/vorschlaege', { preHandler: requireAuth(P.vorschlaege) }, async () => {
    const orte = await sql`
      with alle as (
        select firma, strasse, land, plzort, coalesce(datum, datum_e) as d from transport.stops
        union all
        select firma_e, strasse_e, land_e, plzort_e, coalesce(datum_e, datum) from transport.stops
      ), sauber as (
        select btrim(firma) as firma,
               case when lower(btrim(coalesce(strasse, ''))) in ('', 'laut lfs') then null else btrim(strasse) end as strasse,
               nullif(upper(btrim(coalesce(land, ''))), '') as land,
               nullif(btrim(coalesce(plzort, '')), '') as plzort, d
          from alle
         where lower(btrim(coalesce(firma, ''))) not in ('', 'laut lfs')
      )
      select (array_agg(firma order by d desc nulls last))[1] as firma,
             (array_agg(strasse order by d desc nulls last))[1] as strasse,
             (array_agg(land order by (land is null), d desc nulls last))[1] as land,
             (array_agg(plzort order by d desc nulls last))[1] as plzort,
             count(*)::int as anzahl
        from sauber
       group by lower(firma), lower(coalesce(strasse, '')), lower(coalesce(plzort, ''))
       order by max(d) desc nulls last, count(*) desc
       limit 3000`;
    const zeiten = await sql`
      select z, count(*)::int as anzahl from (
        select btrim(zeit) as z from transport.stops union all select btrim(zeit_e) from transport.stops
      ) x where coalesce(z, '') <> '' group by z order by count(*) desc, z limit 60`;
    return {
      orte: orte.map((o) => ({ firma: o.firma as string, strasse: o.strasse as string | null, land: o.land as string | null, plzort: o.plzort as string | null, anzahl: o.anzahl as number })),
      zeiten: zeiten.map((z) => z.z as string),
    };
  });

  app.get('/adressen', { preHandler: requireAuth(P.display) }, async () => {
    const rows = await sql`select adrnr, kundenname, kundenname2, land, ort from transport.adressen
                           where coalesce(kundenname, '') <> '' or coalesce(kundenname2, '') <> ''
                           order by lower(kundenname), lower(coalesce(kundenname2, '')), ort`;
    return rows.map((a) => ({
      key: String(a.adrnr),
      text: condense(`${a.kundenname ?? ''} ${a.kundenname2 ?? ''}`),
      zusatz: a.land && a.ort ? `${a.land}, ${a.ort}` : condense(`${a.land ?? ''} ${a.ort ?? ''}`),
    }));
  });

  app.get('/adressen/:nr', { preHandler: requireAuth(P.display) }, async (req) => {
    const { nr } = z.object({ nr: z.coerce.number().int() }).parse(req.params);
    const a = await adresseLesen(nr);
    if (!a) throw new BusinessError('Kontakt nicht gefunden.', 404);
    return a;
  });

  /**
   * #158: eingefügte/abgelegte Informationen analysieren und Feldvorschläge liefern – speichert nichts.
   * text: kopierter Text · bild: Screenshot/Foto (PNG oder JPEG, Base64) → Texterkennung · pdf: PDF mit Textebene (Base64)
   */
  app.post('/adressen/erkennen', { preHandler: requireAuth(P.kontakte), bodyLimit: 16 * 1024 * 1024 }, async (req) => {
    const b = z.object({ text: z.string().max(100_000).nullish(), bild: z.string().max(15_000_000).nullish(), pdf: z.string().max(15_000_000).nullish() })
      .refine((x) => [x.text, x.bild, x.pdf].filter((v) => v && v.trim()).length === 1, 'Bitte Text, ein Bild oder ein PDF einfügen.').parse(req.body);
    const base64 = (s: string) => Buffer.from(s.replace(/^data:[^,]*,/, ''), 'base64');
    const quelle = b.bild ? 'bild' : b.pdf ? 'pdf' : 'text';
    const text = b.bild ? await bildText(base64(b.bild)) : b.pdf ? await pdfText(base64(b.pdf)) : b.text!;
    if (!text.trim()) {
      throw new BusinessError(quelle === 'bild' ? 'Im Bild wurde kein Text erkannt – bitte einen schärferen oder größeren Ausschnitt einfügen.'
        : quelle === 'pdf' ? 'Das PDF enthält keinen lesbaren Text (vermutlich ein Scan) – bitte einen Screenshot der Seite einfügen.' : 'Bitte Text einfügen.');
    }
    // gelesener Text zur Kontrolle (nur bei Bild/PDF)
    return { ...kontaktErkennen(text), quelle, gelesen: quelle === 'text' ? null : text.replace(/[ \t]{3,}/g, '   ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 3000) };
  });

  app.post('/adressen', { preHandler: requireAuth(P.kontakte) }, async (req, reply) => {
    const { force, ...d } = adresseSchema.parse(req.body);
    const dub = await dublette(d.kundenname, d.ort, null);
    if (dub && !force) {
      return reply.code(409).send({
        code: 'DUBLETTE',
        message: `Diesen Kontakt gibt es schon: ${dub.kundenname}, ${condense(`${dub.land ?? ''} ${dub.plz ?? ''} ${dub.ort ?? ''}`)}. ` +
          'Zum Verwenden "Abbrechen" und im Dropdown auswählen - oder erneut "Anlegen" klicken.',
      });
    }
    const adrnr = await change(req, async (tx) => {
      const n = await naechsteAdrnr(tx);
      await tx`insert into transport.adressen ${tx({ adrnr: n, ...d })}`;
      return n;
    });
    // neuer Kontakt: sofort als Korrespondent in Paperless prüfen und anlegen
    return { adrnr, paperless: await kontaktNachPaperless(adrnr) };
  });

  app.put('/adressen/:nr', { preHandler: requireAuth(P.kontakte) }, async (req, reply) => {
    const { nr } = z.object({ nr: z.coerce.number().int() }).parse(req.params);
    const { force, ...d } = adresseSchema.parse(req.body);
    const dub = await dublette(d.kundenname, d.ort, nr);
    if (dub && !force) {
      return reply.code(409).send({
        code: 'DUBLETTE',
        message: `Diesen Kontakt gibt es schon: ${dub.kundenname}, ${condense(`${dub.land ?? ''} ${dub.plz ?? ''} ${dub.ort ?? ''}`)}. ` +
          'Zum Speichern trotzdem erneut "Speichern" klicken.',
      });
    }
    await change(req, async (tx) => {
      const r = await tx`update transport.adressen set ${tx(d)} where adrnr = ${nr}`;
      if (!r.count) throw new BusinessError('Kontakt nicht gefunden.', 404);
    });
    // geänderter Name: Korrespondent in Paperless sofort prüfen und bei Bedarf anlegen
    return { adrnr: nr, paperless: await kontaktNachPaperless(nr) };
  });

  // ---- Wertelisten ----
  app.get('/werte', { preHandler: requireAuth(P.display) }, async () => werteLesen());

  /** Neuer Listenwert (wie HANDLE_DOMAIN_VALUES): Schlüssel = höchster + 1, dreistellig */
  app.post('/werte', { preHandler: requireAuth(P.edit) }, async (req) => {
    const { typ, text } = z.object({ typ: z.enum(WERTE_TYPEN as [string, ...string[]]), text: z.string().trim().min(1, 'Bitte einen Text eingeben.').max(60) }).parse(req.body);
    const key = await change(req, async (tx) => {
      await tx`select pg_advisory_xact_lock(4722)`;
      const rows = await tx`select schluessel, sort from transport.werte where typ = ${typ}`;
      const max = rows.reduce((m, r) => Math.max(m, /^\d+$/.test(r.schluessel) ? Number(r.schluessel) : 0), 0);
      const sort = rows.reduce((m, r) => Math.max(m, Number(r.sort)), 0) + 1;
      const k = String(max + 1).padStart(3, '0');
      await tx`insert into transport.werte (typ, schluessel, text, sort) values (${typ}, ${k}, ${text}, ${sort})`;
      return k;
    });
    return { key };
  });

  /**
   * Mehrere Listenwerte auf einmal (Copy & Paste in den Stammdaten, #121).
   * Schlüssel optional (sonst höchster + 1, dreistellig); vorhandene Texte oder Schlüssel werden übersprungen.
   */
  app.post('/werte/masse', { preHandler: requireAuth(P.stammdaten) }, async (req) => {
    const b = z.object({
      typ: z.enum(WERTE_TYPEN as [string, ...string[]]),
      zeilen: z.array(z.object({
        key: z.string().trim().max(10).optional(),
        text: z.string().trim().min(1).max(60, 'Ein Wert ist länger als 60 Zeichen.'),
      })).min(1, 'Keine Werte erkannt.').max(500),
    }).parse(req.body);
    return change(req, async (tx) => {
      await tx`select pg_advisory_xact_lock(4722)`;
      const rows = await tx`select schluessel, text, sort from transport.werte where typ = ${b.typ}`;
      const keys = new Set(rows.map((r) => r.schluessel as string));
      const texte = new Set(rows.map((r) => String(r.text).toLowerCase()));
      let max = rows.reduce((m, r) => Math.max(m, /^\d+$/.test(r.schluessel) ? Number(r.schluessel) : 0), 0);
      let sort = rows.reduce((m, r) => Math.max(m, Number(r.sort)), 0);
      let neu = 0;
      let uebersprungen = 0;
      for (const z of b.zeilen) {
        if (texte.has(z.text.toLowerCase()) || (z.key && keys.has(z.key))) { uebersprungen++; continue; }
        let k = z.key || '';
        while (!k || keys.has(k)) k = String(++max).padStart(3, '0');
        if (/^\d+$/.test(k)) max = Math.max(max, Number(k));
        await tx`insert into transport.werte (typ, schluessel, text, sort) values (${b.typ}, ${k}, ${z.text}, ${++sort})`;
        keys.add(k);
        texte.add(z.text.toLowerCase());
        neu++;
      }
      return { neu, uebersprungen };
    });
  });

  app.put('/werte/:typ/:key', { preHandler: requireAuth(P.stammdaten) }, async (req) => {
    const { typ, key } = z.object({ typ: z.string(), key: z.string() }).parse(req.params);
    const b = z.object({ text: z.string().trim().min(1).max(60), aktiv: z.boolean() }).parse(req.body);
    await change(req, (tx) => tx`update transport.werte set text = ${b.text}, aktiv = ${b.aktiv} where typ = ${typ} and schluessel = ${key}`);
    return { ok: true };
  });

  // ---- Firmendaten ----
  app.get('/firma', { preHandler: requireAuth(P.stammdaten) }, async () => {
    const f = await firmaLesen();
    // Paperless wird zentral gepflegt (Administration → Schnittstellen); hier nur der Stand
    return { ...f, paperless_token: f.paperless_token ? '********' : '', paperless: !!(f.paperless_url && f.paperless_token) };
  });

  app.put('/firma', { preHandler: requireAuth(P.stammdaten) }, async (req) => {
    const s = (max: number) => z.string().trim().max(max).default('');
    const b = z.object({
      name: s(100), strasse: s(100), plz: s(10), ort: s(60), land: s(3), ustid: s(20), steuernr: s(30), kontakt: s(100),
      telefon: s(40), fax: s(40), email: z.string().trim().email('Keine gültige E-Mail').or(z.literal('')).default(''),
      bank: s(100), iban: s(40), bic: s(15),
      zahlungsziel_tage: z.coerce.number().int().min(0).max(365), ust_satz: z.coerce.number().min(0).max(100),
      rechnung_startnr: z.coerce.number().int().min(1).max(9999),
      // fehlt das Feld (ältere Oberfläche/Import), bleiben die gespeicherten Bedingungen erhalten
      auftragsbedingungen: z.string().max(10_000).optional(),
      logo: z.string().max(600_000).regex(/^data:image\/(png|jpeg);base64,/, 'Logo muss PNG oder JPEG sein').nullish(),
    }).parse(req.body);
    await change(req, async (tx) => {
      const { auftragsbedingungen, ...rest } = b;
      await tx`update transport.firma set ${tx({ ...rest, logo: b.logo ?? null })} where id = 1`;
      if (auftragsbedingungen !== undefined) await tx`update transport.firma set auftragsbedingungen = ${auftragsbedingungen.replace(/\r\n/g, '\n').trim()} where id = 1`;
    });
    return { ok: true };
  });

  // ---- Produkte ----
  app.get('/produkte', { preHandler: requireAuth(P.display) }, async () => {
    const rows = await sql`select prod_key, text, preis, gueltig_bis, sort from transport.produkte order by sort, prod_key`;
    return rows.map((p) => ({ ...p, preis: num(p.preis), gueltig_bis: isoDate(p.gueltig_bis) }));
  });

  app.put('/produkte', { preHandler: requireAuth(P.stammdaten) }, async (req) => {
    const list = z.array(z.object({
      prod_key: z.string().trim().min(1).max(20), text: z.string().trim().min(1).max(40),
      preis: z.coerce.number().min(0), gueltig_bis: datum, sort: z.coerce.number().int().default(0),
    })).parse(req.body);
    const keys = list.map((p) => p.prod_key);
    if (new Set(keys).size !== keys.length) throw new BusinessError('Produktschlüssel doppelt.');
    await change(req, async (tx) => {
      await tx`delete from transport.produkte where prod_key <> all(${keys})`;
      for (const p of list) {
        const { prod_key, ...rest } = p;
        await tx`insert into transport.produkte ${tx(p)} on conflict (prod_key) do update set ${tx(rest)}`;
      }
    });
    return { ok: true };
  });

  // ---- E-Mail-Texte ----
  app.get('/mailtexte', { preHandler: requireAuth(P.stammdaten) }, async () =>
    sql`select art, sprache, text from transport.mailtexte order by art, sprache`);

  app.put('/mailtexte', { preHandler: requireAuth(P.stammdaten) }, async (req) => {
    const list = z.array(z.object({ art: z.enum(['T', 'L', 'R', 'U']), sprache: z.enum(['D', 'E']), text: z.string().max(10000) })).parse(req.body);
    await change(req, async (tx) => {
      for (const t of list) {
        await tx`insert into transport.mailtexte ${tx(t)} on conflict (art, sprache) do update set text = excluded.text`;
      }
    });
    return { ok: true };
  });

  // ---- CSV-Import ----
  // modus „neu“: nur neue Sätze anlegen; „ersetzen“: Tabellen leeren und komplett neu aufbauen (#121)
  const importBody = z.object({
    dateien: z.array(z.object({ name: z.string(), data: z.string() })).max(20),
    modus: z.enum(['neu', 'ersetzen']).default('neu'),
    reason: z.string().optional(),
  });
  const lesen = (body: unknown) => {
    const { dateien, modus, reason } = importBody.parse(body);
    const ok: Geparst[] = [];
    const ohneZiel: OhneZiel[] = [];
    const fehler: string[] = [];
    for (const d of dateien) {
      const r = parsen(d.name, dekodieren(Buffer.from(d.data.replace(/^data:[^,]*,/, ''), 'base64')));
      if ('fehler' in r) fehler.push(r.fehler);
      else if ('ohneZiel' in r) ohneZiel.push(r);
      else {
        // gleiche Tabelle mehrfach: letzte Datei gilt
        const i = ok.findIndex((x) => x.art === r.art);
        if (i >= 0) ok.splice(i, 1);
        ok.push(r);
      }
    }
    return { ok, ohneZiel, fehler, modus, reason };
  };

  app.post('/import/pruefen', { preHandler: requireAuth(P.import), bodyLimit: 30 * 1024 * 1024 }, async (req) => {
    const { ok, ohneZiel, fehler, modus } = lesen(req.body);
    return sql.begin((tx) => pruefen(tx as unknown as Tx, ok, fehler, ohneZiel, modus));
  });

  app.post('/import/ausfuehren', { preHandler: requireAuth(P.import), bodyLimit: 30 * 1024 * 1024 }, async (req) => {
    const { ok, fehler, modus, reason } = lesen(req.body);
    if (!ok.length) throw new BusinessError(fehler[0] ?? 'Bitte zuerst die CSV-Dateien einlesen.');
    if (modus === 'ersetzen' && !reason?.trim()) throw new BusinessError('Für den Neuaufbau ist eine Begründung nötig.');
    return change(req, (tx) => ausfuehren(tx, ok, modus), { action: modus === 'ersetzen' ? 'IMPORT_NEUAUFBAU' : 'IMPORT', reason: reason?.trim() || undefined });
  });

  // ---- Migration lokaler Auftragsordner nach Paperless (Schnittstellen → Paperless) ----
  // Der Browser durchsucht den gewählten Ordner; jede Datei unter einem Ordner mit Auftragsnummer kommt einzeln hierher.

  /** welche der gefundenen Ordnernamen sind Aufträge im Portal? */
  app.post('/migration/pruefen', { preHandler: requireAuth(P.import), bodyLimit: 5 * 1024 * 1024 }, async (req) => {
    const b = z.object({ nummern: z.array(z.string().max(60)).max(50_000) }).parse(req.body);
    const nrs = [...new Set(b.nummern.map((n) => n.trim()).filter(Boolean))];
    const rows = nrs.length ? await sql`select auftragsnr from transport.auftraege where auftragsnr = any(${nrs})` : [];
    const f = await firmaLesen();
    return { bekannt: rows.map((r) => r.auftragsnr as string), paperless: !!(f.paperless_url && f.paperless_token), feld: AUFTRAG_FELD };
  });

  /**
   * eine Datei übernehmen: Kontext „Migration lokaler Auftragsordner“ (Custom Field „Auftrag“, Dokumentdatum = Datum der Datei).
   * Ist die Datei schon in Paperless (Dublette), wird nur die Auftragsnummer am vorhandenen Dokument ergänzt – so kann die
   * Migration gefahrlos wiederholt werden. Bekannte Aufträge werden zusätzlich im Portal verknüpft.
   */
  app.post('/migration/datei', { preHandler: requireAuth(P.import), bodyLimit: 70 * 1024 * 1024 }, async (req) => {
    const b = z.object({
      auftragsnr: z.string().trim().min(1).max(60),
      datei: z.string().trim().min(1).max(250),
      pfad: z.string().max(1000).default(''),
      datum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum der Datei fehlt.'),
      inhalt: z.string().min(1, 'Die Datei ist leer.'),
    }).parse(req.body);
    const nr = b.auftragsnr;
    const name = b.datei.split(/[\\/]/).pop()!.slice(0, 150);
    const e = endung(name);
    if (!DATEITYPEN.includes(e)) throw new BusinessError(`Dateityp „${e || '?'}“ wird nicht unterstützt (erlaubt: ${DATEITYPEN.join(', ')}).`);
    const daten = Buffer.from(b.inhalt.replace(/^data:[^,]*,/, ''), 'base64');
    if (!daten.length) throw new BusinessError('Die Datei ist leer.');
    if (daten.length > 50 * 1024 * 1024) throw new BusinessError('Die Datei ist größer als 50 MB.');

    const [bekannt] = await sql`select 1 from transport.auftraege where auftragsnr = ${nr}`;
    const werte: Record<string, unknown> = { auftragsnr: nr, kunde: '', unternehmer: '', kennzeichen: '', ordernummer: '', datei: name, pfad: b.pfad, datum: b.datum,
      heute: heute(), benutzer: benutzerName(req) };
    if (bekannt) {
      const a = await auftragLesen(nr);
      const name2 = (x: { kundenname?: string | null; kundenname2?: string | null } | null | undefined) => (x ? [x.kundenname, x.kundenname2].filter(Boolean).join(' ').trim() : '');
      Object.assign(werte, { kunde: name2(a.kundeAdr), unternehmer: name2(a.unternehmerAdr), kennzeichen: a.kennzeichen ?? '', ordernummer: a.ordernummer ?? '' });
    }
    const pl = paperlessFirma(await firmaLesen());
    await auftragFeldSichern(pl);
    let id: number | null = null;
    let status: 'neu' | 'vorhanden' | 'laeuft';
    let warnungen: string[] = [];
    try {
      const r = await kontextAblegen(pl, K.migration, 'transport', werte, daten, name, { mime: mimeTyp(name), benutzer: benutzerName(req), warteSekunden: 120 });
      id = r.id; warnungen = r.warnungen; status = id ? 'neu' : 'laeuft';
    } catch (x) {
      const dup = x instanceof PaperlessError ? duplikatVon(x.message) : null;
      if (!dup) throw x instanceof PaperlessError ? new BusinessError(x.message) : x;
      id = dup; status = 'vorhanden';
      const wert = await pl.feldWert(await pl.dokument(dup), AUFTRAG_FELD);
      warnungen = await pl.metadatenSetzen(dup, { customFields: { [AUFTRAG_FELD]: feldErgaenzen(wert, nr) } });
    }
    if (id && bekannt) {
      const titel = `Auftrag ${nr} – ${name.replace(/\.[^.]+$/, '')}`;
      await change(req, (tx) => tx`insert into transport.auftrag_dokumente (auftragsnr, doc_id, titel, datei, erstellt_von)
                                  values (${nr}, ${id}, ${titel}, ${name}, ${benutzerName(req)}) on conflict do nothing`, { action: 'DOKUMENT_MIGRATION' });
    }
    const w = warnungen.length ? ` – ${warnungen.join('; ')}` : '';
    const text = status === 'neu' ? `in Paperless abgelegt (Dokument ${id})${w}`
      : status === 'vorhanden' ? `war schon in Paperless (Dokument ${id}) – Auftrag ${nr} im Feld „${AUFTRAG_FELD}“ ergänzt${w}`
        : 'Paperless verarbeitet die Datei noch – später erneut übertragen, dann wird das Feld „Auftrag“ nachgetragen';
    return { status, id, text };
  });
}

const mod: ServerModule = {
  id: 'transport',
  name: 'Transport',
  migrationsDir: path.join(APP_ROOT, 'modules', 'transport', 'server', 'migrations'),
  // Baum der Tabellenansicht (#641): Bereich und App wie in der Rollenpflege
  tabellenBereiche: [
    { bereich: 'Euroflex', app: 'Aufträge', tabellen: ['auftr*', 'fahrt*', 'rueckmeldungen', 'stops', 'traeger'] },
    { bereich: 'Euroflex', app: 'Kontakte', tabellen: ['adressen'] },
    { bereich: 'Euroflex', app: 'Posteingang', tabellen: ['eing_*', 'paperless_belege', 'beleg_profile'] },
    { bereich: 'Euroflex', app: 'Produkte und Wertelisten', tabellen: ['produkte', 'werte'] },
    { bereich: 'Euroflex', app: 'Einstellungen', tabellen: ['firma', 'mailtexte', 'workflow_einstellungen'] },
  ],
  paperlessKontexte: TRANSPORT_KONTEXTE,
  // Umzug in ein eigenes Portal: Nummernkreise TRANSPORT_AUFTRAG/_RECHNUNG und E-Mail-Protokoll „Euroflex“ gehören dazu
  umzug: { name: 'Euroflex', nummernkreise: ['TRANSPORT_'], mailAnwendungen: [ANWENDUNG] },
  verbindungen: TRANSPORT_VERBINDUNGEN,
  funktionen: TRANSPORT_FUNKTIONEN,
  // Arbeitsvorrat (#232, V1): Block „Euroflex“ auf der Startseite – zeigt die Hinweise, die mit modul 'transport' gemeldet werden
  arbeitsvorrat: async (req) => {
    const out = await hinweisAufgaben(req, 'transport');
    return out;
  },
  // E-Mail-Protokoll: Empfängeradressen den Kontakten zuordnen
  mailPersonen: async (db, emails) => {
    if (!emails.length) return [];
    const rows = await db`select lower(email) as email, kundenname, kundenname2 from transport.adressen where lower(email) = any(${emails}::text[])`;
    return rows.map((r) => ({ email: r.email, name: condense(`${r.kundenname ?? ''} ${r.kundenname2 ?? ''}`), art: 'Kontakt Euroflex' }));
  },
  // Claude-Verbrauch: Job „Claude-Verbrauch abrufen“ nur mit der Funktion „Täglicher Abruf“
  kiAbrufAktiv: () => funktionAktiv('transport.kiverbrauch.abruf'),
  permissions: [
    { area: 'Euroflex', app: 'Aufträge', id: P.display, text: 'Aufträge anzeigen und drucken' },
    { area: 'Euroflex', app: 'Aufträge', id: P.edit, text: 'Aufträge anlegen und ändern' },
    { area: 'Euroflex', app: 'Aufträge', id: P.rechnung, text: 'Rechnungen erstellen', requires: [P.display] },
    { area: 'Euroflex', app: 'Aufträge', id: P.rechnungEntfernen, text: 'Rechnungen entfernen (Aufträge wieder offen)', requires: [P.display] },
    { area: 'Euroflex', app: 'Aufträge', id: P.ladezeiten, text: 'Lade- und Entladezeiten in der Auftragsliste sehen', requires: [P.display] },
    { area: 'Euroflex', app: 'Aufträge', id: P.abrechnung, text: 'Abrechnungsstatus in der Auftragsliste sehen (angelegt, abgerechnet, bezahlt, überfällig)', requires: [P.display] },
    { area: 'Euroflex', app: 'Aufträge', id: P.belege, text: 'Belege in Paperless je Auftrag in der Auftragsliste sehen (Posteingang und eigene Ablage)', requires: [P.display] },
    { area: 'Euroflex', app: 'Aufträge', id: P.zahlung, text: 'Zahlungseingang erfassen und zurücknehmen', requires: [P.abrechnung] },
    { area: 'Euroflex', app: 'Aufträge', id: P.tabellen, text: 'Tabellen anpassen (Auftragsliste, Aufträge und Dokumente im Kontakt): Spalten ein-/ausblenden, Filter, Sortierung – in Varianten speichern' },
    { area: 'Euroflex', app: 'Aufträge', id: P.dialoge, text: 'Versand- und Druckdialoge schließen sich nach dem Auslösen sofort (ohne Recht bleiben sie offen)' },
    { area: 'Euroflex', app: 'Aufträge', id: P.vorschlaege, text: 'Vorschläge beim Erfassen der Stops (Firma, Straße, PLZ/Ort, Zeitvorgabe aus früheren Aufträgen)', requires: [P.display] },
    { area: 'Euroflex', app: 'Aufträge', id: P.belegErfassung, text: 'Auftrag aus Beleg: Frachtauftrag des Kunden (PDF oder Bild) per Drag & Drop lesen lassen – die Erfassungsmaske wird vorausgefüllt', requires: [P.edit] },
    { area: 'Euroflex', app: 'Aufträge', id: P.versand, text: 'Versenden (E-Mail, Paperless)', requires: [P.display] },
    { area: 'Euroflex', app: 'Aufträge', id: P.versandSenden, text: 'Sammelversand direkt senden statt als Entwurf in Outlook ablegen', requires: [P.versand] },
    { area: 'Euroflex', app: 'Posteingang', id: P.eingangDisplay, text: 'Posteingang anzeigen: eingegangene E-Mails mit Zuordnung zum Auftrag' },
    { area: 'Euroflex', app: 'Posteingang', id: P.eingangEdit, text: 'Posteingang bearbeiten: E-Mails und Anhänge am Auftrag ablegen, ignorieren, Auftrag zuordnen', requires: [P.eingangDisplay, P.display] },
    { area: 'Euroflex', app: 'Posteingang', id: P.eingangMelden, text: 'Schnittstelle für n8n (API-Schlüssel): E-Mails aus Outlook 365 samt Anhängen an das Portal liefern und deren Behandlung abholen' },
    { area: 'Euroflex', app: 'Posteingang', id: P.belegEingang, text: 'Auftrag aus Posteingang anlegen: aus einem eingegangenen Dokument einen Auftrag vorbereiten', requires: [P.eingangEdit, P.edit] },
    { area: 'Euroflex', app: 'Kontakte', id: P.kontakteDisplay, text: 'Kontakte anzeigen (Kunden, Unternehmer, Rechnungsempfänger)' },
    { area: 'Euroflex', app: 'Kontakte', id: P.kontakte, text: 'Kontakte anlegen und ändern', requires: [P.display] },
    { area: 'Euroflex', app: 'Produkte und Wertelisten', id: P.stammdaten, text: 'Stammdaten pflegen (Produkte, Wertelisten) und die Einstellungen von Euroflex: Firma und Bank, Auftragsbedingungen, E-Mail-Texte (Administration → Einstellungen → Euroflex)' },
    { area: 'Euroflex', app: 'Produkte und Wertelisten', id: P.leseprofile, text: 'Leseprofile für „Auftrag aus Beleg“ pflegen (Bezeichnung, aktiv, bevorzugter Kunde)', requires: [P.stammdaten] },
    { area: 'Euroflex', app: 'Produkte und Wertelisten', id: P.import, text: 'CSV-Import aus SAP', requires: [P.stammdaten] },
    { area: 'Einstellungen', app: 'Claude-Verbrauch', id: 'transport.kiverbrauch:display', text: 'Claude-Verbrauch von Euroflex ansehen: verbrauchte Tokens je API-Schlüssel, Modell und Tag (Administration → Einstellungen → Euroflex)' },
    { area: 'Einstellungen', app: 'Claude-Verbrauch', id: 'transport.kiverbrauch:edit', text: 'Claude-Verbrauch von Euroflex: Admin-Schlüssel von Anthropic und OpenAI und Auswahl der API-Schlüssel pflegen, Verbrauch jetzt abrufen' },
  ],
  jobs: ERINNERUNG_JOBS,
  auditObjects: [
    { type: 'AUFTRAG', text: 'Auftrag', permission: P.display },
    { type: 'ADRESSE', text: 'Kontakt', permission: P.display },
    { type: 'PRODUKT', text: 'Produkt', permission: P.display },
    { type: 'WERT', text: 'Listenwert', permission: P.display },
    { type: 'MAILTEXT', text: 'E-Mail-Text', permission: P.stammdaten },
    { type: 'FIRMA', text: 'Firmendaten', permission: P.stammdaten },
    { type: 'MAILWORKFLOW', text: 'Einstellungen Mail-Workflows', permission: P.stammdaten },
    { type: 'LESEPROFIL', text: 'Leseprofil (Auftrag aus Beleg)', permission: P.stammdaten },
  ],
  // Anwenderhandbuch (21.12.2026): Kapitel als Textdateien (modules/transport/anwenderhandbuch), Ausdruck mit dem Firmennamen
  anwenderhandbuch: {
    verzeichnis: path.join(APP_ROOT, 'modules', 'transport', 'anwenderhandbuch'),
    marke: async () => {
      const [f] = await sql<{ name: string | null }[]>`select name from transport.firma where id = 1`;
      return { name: f?.name?.trim() || 'Euroflex' };
    },
  },
  routes,
};

export default mod;
