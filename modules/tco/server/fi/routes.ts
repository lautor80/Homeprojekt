import type { FastifyInstance, FastifyRequest } from 'fastify';
import { rechnungAufteilung } from '../halle/daten.js';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { hasPermission } from '../../../../server/src/permissions.js';
import { funktionAktiv, funktionAusText } from '../../../../server/src/funktionsschalter.js';
import { F_BANKIMPORT, F_MANUELL, TCO_FUNKTIONEN } from '../funktionen.js';
import { DB, liste, paperless, plAktiv, vereinLesen, type Verein } from '../verein.js';
import { fiDokumentPruefen } from '../dokumentfreigabe.js';
import { addTage, dat, heute } from '../format.js';
import { buchungRechnungen,
  buchungenLesen, gegenkontoHistorie, kontenLesen, kontostand, offeneRechnungen, rechnungsStand, RG_STATUS, salden, zahlungen,
} from './daten.js';
import { onlineOffen } from './onlineposten.js';
import {
  belegEntfernen, belegeZuordnen, eigeneFrischeZuordnung, notizAnlegen, rechnungVerknuepfen, rechnungZurBuchung, stornieren, umsaetzeBuchen, type Umsatz,
} from './buchen.js';
import { bankAbgleich } from './bank.js';
import { auszuegeZurBuchung, auszugAusPdf, nachziehen } from './auszug.js';
import { autoLesen, autoPruefen, autoText, sichereBuchen, type Aendern } from './automatik.js';
import { belegePruefen, belegListe, belegOeffnen, vorschlagUebernehmen } from './belegauto.js';
import { entwuerfeLoeschen, mitEntwurf } from './entwurf.js';
import { trefferDetails, trefferLesen, trefferSpeichern } from './treffer.js';
import { buchungssatzBilden, tkontenLesen } from './tkonten.js';
import { abgeschlossenBis, abschliessen, oeffnen, periodenLesen } from './perioden.js';
import { P_BANK, bankSchutz } from '../bankdaten.js';
import { belegLesen, offeneBelege, ohneBuchungErledigt, zuordnungLoesen, zuordnungMelden, type OffenerBeleg } from './belege.js';
import { geldkontoTauschen, tauschKandidaten } from './geldkonto.js';
import { gebuehrText, gebuehrZuHoch } from './sumup-gebuehr.js';
import { kontierungAendern, kontierungLesen } from './kontierung.js';
import { projekteZuBelegen, projektWahl, projektZuordnen } from './projekt.js';
import { ueberweisungBestaetigen, ueberweisungDokument, ueberweisungZahlung, ueberweisungsBelege } from './ueberweisung.js';
import { dateiPruefen, dekodieren, ueberweisungMelden } from '../upload/logik.js';
import { PaperlessError } from '../../../../server/src/lib/paperless.js';
import { kontextAblegen } from '../../../../server/src/lib/paperless-mapping.js';
import { K } from '../paperless-kontexte.js';
import { zahlLesen } from '../../../../server/src/zahlen.js';
import { kassenSoll, kassenstuerze, kassenstuerzeZeitraum, kassensturzKorrigieren, kassensturzLesen, kassensturzSpeichern } from './kassensturz.js';
import { kontoblattRoutes } from './kontoblatt-routes.js';
import { zettelRoutes } from './zettel.js';
import { zettelAufstellungAblegen } from './zettel-aufstellung.js';
import { kassensturzAblegen, kassensturzDatei, kassensturzNeueVersion, kassensturzPdf } from './kassensturz-pdf.js';

/**
 * Belege, die im Portal schon einer Buchung zugeordnet sind, in Paperless aber noch „SAP“ leer haben
 * (z. B. Rechnungs-PDF einer im Bankimport zugeordneten Hallenrechnung vor der Korrektur): Kennzeichen nachziehen
 * und nicht mehr als offen anbieten.
 */
export async function sapNachziehen(v: Verein, offen: OffenerBeleg[]): Promise<OffenerBeleg[]> {
  if (!offen.length) return offen;
  const ids = offen.map((b) => String(b.id));
  const zu = await DB`select ltrim(doknr, '0') as dok, min(internenr) as internenr from tco.fipapermap
                       where ltrim(doknr, '0') in ${DB(ids)} group by 1`;
  if (!zu.length) return offen;
  const fertig = new Set<number>();
  for (const z of zu) {
    const w = await zuordnungMelden(v, [Number(z.dok)], String(z.internenr), true);
    if (!w.length) fertig.add(Number(z.dok));
  }
  return offen.filter((b) => !fertig.has(b.id));
}

/**
 * Abgleich für den Bankimport, auf Wunsch mit Automatik (fi/automatik.ts): sichere Treffer werden gleich gebucht, danach
 * wird neu abgeglichen – sie stehen dann als „bereits gebucht“ in der Liste, übrig bleibt, was jemand ansehen muss.
 * Mit API-Schlüssel nie: gebucht wird dann nur ausdrücklich über POST /fi/buchen.
 */
export async function abgleichMitAutomatik(req: FastifyRequest, konto: string, quelle: Parameters<typeof bankAbgleich>[2], offen: OffenerBeleg[], automatik: boolean) {
  const r = await bankAbgleich(DB, konto, quelle, offen);
  if (!automatik || req.user?.apiKey) return { r, automatik: null };
  const aendern: Aendern = (fn) => change(req, (tx) => fn(tx), { action: 'FI_AUTOMATIK' });
  const e = await sichereBuchen(konto, r, aendern, benutzer(req));
  return { r: e.gebucht ? await bankAbgleich(DB, konto, quelle, offen) : r, automatik: { ...e, text: autoText(e) } };
}

export const P_FI = {
  display: 'tco.fi:display',
  buchen: 'tco.fi:buchen',
  storno: 'tco.fi:storno',
  /** #3: Perioden abschließen und wieder öffnen */
  periode: 'tco.fi:periode',
  /** Geldkonto gebuchter Belege austauschen (Ausnahme vom Änderungsschutz, ohne Änderungsbeleg) */
  geldkonto: 'tco.fi:geldkonto',
  /** Gegenkonten einer gebuchten Buchung ändern (fi/kontierung.ts) – mit Änderungsbeleg und Grund, nur bei Soll = Haben */
  kontieren: 'tco.fi:kontieren',
  /** #644: Verknüpfung FI-Buchung ↔ Paperless-Beleg lösen (Kassenwart); eigene Ablage kurz danach rückgängig machen darf jeder Bucher */
  belegLoesen: 'tco.fi:beleg_loesen',
  /** Sammelaufträge (Zahlungslauf, Sollstellung, Hallen-Lastschrift) per FinTS an die Bank senden – jeder Auftrag mit TAN */
  bankSenden: 'tco.fi:bank_senden',
};

const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const nr = z.string().regex(/^\d{1,10}$/, 'Interne Belegnummer');
const benutzer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';

const positionSchema = z.object({
  gkonto: z.string().trim().default(''),
  betrag: z.coerce.number(),
  text: z.string().max(60).nullish(),
  rgnr: z.string().nullish(),
  /** Online-Zahlung, die diese Position auf dem Verrechnungskonto ausgleicht */
  oz: z.coerce.number().int().positive().nullish(),
});
const umsatzSchema = z.object({
  datum, text: z.string().trim().min(1, 'Buchungstext fehlt').max(60), betrag: z.coerce.number(),
  positionen: z.array(positionSchema).min(1, 'Gegenkonto fehlt'),
  belege: z.array(z.coerce.number().int().positive()).default([]),
  notiz: z.string().max(255).nullish(),
  laufid: z.string().regex(/^\d+$/).nullish(),
  rueck: z.object({ laufid: z.string().regex(/^\d+$/), e2e: z.string().max(35) }).nullish(),
  /** IBAN des Zahlungsbeteiligten aus der Bankdatei (#813); maskierte (ohne Bankdaten-Recht) werden nicht gespeichert */
  zahlerIban: z.string().max(40).nullish(),
  /** Bankimport: Schlüssel des Umsatzes – wird nur einmal gebucht, seine angefangene Kontierung (fi/entwurf.ts) ist damit erledigt */
  schluessel: z.string().max(64).nullish(),
  /** auffällig hohe SumUp-Gebühr geprüft und bestätigt (fi/sumup-gebuehr.ts) */
  gebuehrGeprueft: z.boolean().default(false),
  /** manuelle Buchung aus „Aus Zetteln übernehmen“: nach dem Buchen entsteht die Kassenaufstellung (fi/zettel-aufstellung.ts) */
  zettel: z.object({ gruppe: z.string().trim().max(60).default('') }).nullish(),
  /** Bankimport: ursprünglicher Kontierungsvorschlag (Quelle, Gegenkonten, Rechnungen) für die Trefferqualität (#815) */
  vorschlag: z.object({
    quelle: z.string().max(40).nullable(), konten: z.array(z.string().max(20)).max(50), rechnungen: z.array(z.string().max(20)).max(50),
  }).nullish(),
});

export async function fiRoutes(app: FastifyInstance) {
  kontoblattRoutes(app, '/fi', P_FI.display);
  zettelRoutes(app, P_FI.buchen);
  // ---------------------------------------------------------------- Lesen
  app.get('/fi/init', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const { jahr } = z.object({ jahr: z.coerce.number().int().default(new Date().getFullYear()) }).parse(req.query);
    const v = await vereinLesen();
    return {
      konten: await kontenLesen(DB, jahr),
      bankkonten: liste(v.fi_bankkonten),
      manuellKonten: liste(v.fi_manuell_konten),
      paperless: plAktiv(v),
      /** Adresse der Paperless-Oberfläche für den Sprung vom Beleg ins Dokument */
      paperlessUrl: plAktiv(v) ? await paperless(v).freigabeBasis().catch(() => null) : null,
      /** #3: letzter abgeschlossener Monat (JJJJ-MM) – Buchungen bis dahin sind gesperrt */
      abgeschlossenBis: await abgeschlossenBis(DB),
      /** Projekte des Haushaltsplans, mit denen sich ein Beleg verknüpfen lässt */
      projekte: await projektWahl(DB),
    };
  });

  // ---------------------------------------------------------------- Perioden (#3)
  app.get('/fi/perioden', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const { jahr } = z.object({ jahr: z.coerce.number().int().min(2000).max(2100).default(new Date().getFullYear()) }).parse(req.query);
    return periodenLesen(DB, jahr);
  });
  const periode = z.object({ jahr: z.coerce.number().int().min(2000).max(2100), monat: z.coerce.number().int().min(1).max(12) });
  app.post('/fi/perioden/abschliessen', { preHandler: requireAuth(P_FI.periode) }, async (req) => {
    const p = periode.parse(req.body);
    return { text: await change(req, (tx) => abschliessen(tx, p.jahr, p.monat), { action: 'PERIODE_ABSCHLUSS', reason: `${p.monat}/${p.jahr}` }) };
  });
  app.post('/fi/perioden/oeffnen', { preHandler: requireAuth(P_FI.periode) }, async (req) => {
    const p = periode.extend({ grund: z.string().trim().min(1, 'Bitte einen Grund angeben').max(200) }).parse(req.body);
    return { text: await change(req, (tx) => oeffnen(tx, p.jahr, p.monat), { action: 'PERIODE_OEFFNEN', reason: p.grund }) };
  });

  // ---------------------------------------------------------------- Trefferqualität der Kontierungsvorschläge (#815)
  const zeitraum = z.object({ von: datum, bis: datum });
  app.get('/fi/treffer', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const q = zeitraum.parse(req.query);
    return trefferLesen(DB, q.von, q.bis);
  });
  app.get('/fi/treffer/details', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const q = zeitraum.extend({ quelle: z.string().max(40) }).parse(req.query);
    return { zeilen: await trefferDetails(DB, q.quelle, q.von, q.bis) };
  });
  app.put('/fi/treffer/cfg', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const c = z.object({ schwelle: z.coerce.number().int().min(1).max(100), mindest: z.coerce.number().int().min(1).max(1000) }).parse(req.body);
    await change(req, (tx) => tx`update tco.fi_treffer_cfg set schwelle = ${c.schwelle}, mindest = ${c.mindest},
                                  geaendert_am = now(), geaendert_von = ${benutzer(req)} where id = 1`, { action: 'FI_TREFFER_CFG' });
    return { text: `Gespeichert: auffällig ab ${c.schwelle} % Änderungen bei mindestens ${c.mindest} Vorschlägen.` };
  });

  // ---------------------------------------------------------------- Automatik: sichere Treffer (22.12.2026)
  app.get('/fi/automatik', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const q = z.object({ alle: z.enum(['0', '1']).default('0') }).parse(req.query);
    return autoLesen(DB, q.alle === '1');
  });
  app.put('/fi/automatik/cfg', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    if (req.user?.apiKey) throw new BusinessError('Das automatische Buchen schaltet nur ein Mensch um (Anmeldung mit Kennwort).', 403);
    const c = z.object({ modus: z.enum(['AUS', 'PROBE', 'AN']) }).parse(req.body);
    await change(req, (tx) => tx`update tco.fi_auto_cfg set modus = ${c.modus}, geaendert_am = now(), geaendert_von = ${benutzer(req)} where id = 1`, { action: 'FI_AUTOMATIK_CFG' });
    return { text: { AUS: 'Automatik ausgeschaltet.', PROBE: 'Probelauf: sichere Treffer werden nur festgehalten, nicht gebucht.', AN: 'Eingeschaltet: sichere Treffer werden ab jetzt automatisch gebucht.' }[c.modus] };
  });
  app.post('/fi/automatik/geprueft', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const b = z.object({ ids: z.array(z.coerce.number().int().positive()).min(1).max(300) }).parse(req.body);
    const n = await change(req, (tx) => autoPruefen(tx, b.ids, benutzer(req)), { action: 'FI_AUTOMATIK_GEPRUEFT' });
    return { text: `${n} ${n === 1 ? 'Eintrag' : 'Einträge'} als geprüft abgehakt.` };
  });

  // Neue Belege zu schon gebuchten Zahlungen (23.12.2026, fi/belegauto.ts)
  app.get('/fi/automatik/belege', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const q = z.object({ alle: z.enum(['0', '1']).default('0') }).parse(req.query);
    return belegListe(DB, q.alle === '1');
  });
  app.put('/fi/automatik/belege/cfg', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    if (req.user?.apiKey) throw new BusinessError('Die automatische Zuordnung schaltet nur ein Mensch um (Anmeldung mit Kennwort).', 403);
    const c = z.object({ modus: z.enum(['AUS', 'PROBE', 'AN']) }).parse(req.body);
    await change(req, (tx) => tx`update tco.fi_auto_cfg set belege_modus = ${c.modus}, geaendert_am = now(), geaendert_von = ${benutzer(req)} where id = 1`, { action: 'FI_AUTOMATIK_CFG' });
    return { text: { AUS: 'Belegzuordnung ausgeschaltet.', PROBE: 'Probelauf: sichere Treffer werden nur festgehalten, nicht zugeordnet.', AN: 'Eingeschaltet: sichere Belege werden ab jetzt automatisch zugeordnet.' }[c.modus] };
  });
  app.post('/fi/automatik/belege/geprueft', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const b = z.object({ doks: z.array(z.coerce.number().int().positive()).min(1).max(300) }).parse(req.body);
    const n = await change(req, (tx) => belegePruefen(tx, b.doks, benutzer(req)), { action: 'FI_AUTOMATIK_GEPRUEFT' });
    return { text: `${n} ${n === 1 ? 'Eintrag' : 'Einträge'} als geprüft abgehakt.` };
  });
  // „Passt nicht“ zurücknehmen – der Vorschlag steht wieder zur Entscheidung
  app.post('/fi/automatik/belege/:dok/offen', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const { dok } = z.object({ dok: z.coerce.number().int().positive() }).parse(req.params);
    await change(req, (tx) => belegOeffnen(tx, dok), { action: 'FI_AUTOMATIK_GEPRUEFT', reason: `Beleg ${dok} wieder offen` });
    return { text: `Vorschlag zu Beleg ${dok} ist wieder offen.` };
  });
  app.post('/fi/automatik/belege/:dok/zuordnen', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const { dok } = z.object({ dok: z.coerce.number().int().positive() }).parse(req.params);
    const v = await vereinLesen();
    const internenr = await change(req, (tx) => vorschlagUebernehmen(tx, dok, benutzer(req)), { action: 'BELEG_ZUORDNEN' });
    const warnungen = plAktiv(v) ? await zuordnungMelden(v, [dok], internenr) : [];
    return { text: `Beleg ${dok} der Buchung ${Number(internenr)} zugeordnet.${warnungen.length ? ` ${warnungen.join(' ')}` : ''}` };
  });

  app.get('/fi/buchungen', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const q = z.object({ von: datum, bis: datum, konto: z.string().optional() }).parse(req.query);
    if (q.von > q.bis) throw new BusinessError('Der Zeitraum ist vertauscht (Von nach Bis)');
    const konto = q.konto || null;
    const zeilen = await buchungenLesen(DB, q.von, q.bis, konto);
    return {
      zeilen,
      salden: konto ? await salden(DB, konto, q.von, q.bis) : null,
      rechnungen: await offeneRechnungen(DB),
      /** offene Online-Zahlungen des Kontos insgesamt (Verrechnungskonto 1360), sonst null */
      onlineOffen: konto ? await onlineOffen(DB, konto) : null,
      rgStand: await rechnungsStand(DB, zeilen.flatMap((x) => [x.rgnr_txt ?? '', ...x.rechnungen])),
    };
  });

  /** T-Konten-Sicht: zu Zeitraum und Konto (wie die Liste) oder zu einer Buchung (Absprung aus der Zeile, zusätzlich als Buchungssatz) */
  app.get('/fi/tkonten', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const q = z.object({ von: datum.optional(), bis: datum.optional(), konto: z.string().optional(), internenr: nr.optional() }).parse(req.query);
    if (q.internenr) {
      const konten = await tkontenLesen(DB, { internenr: q.internenr });
      if (!konten.length) throw new BusinessError(`Buchung ${q.internenr} nicht gefunden`);
      return { konten, satz: buchungssatzBilden(konten) };
    }
    if (!q.von || !q.bis) throw new BusinessError('Bitte einen vollständigen Zeitraum angeben');
    if (q.von > q.bis) throw new BusinessError('Der Zeitraum ist vertauscht (Von nach Bis)');
    return { konten: await tkontenLesen(DB, { von: q.von, bis: q.bis, konto: q.konto || null }) };
  });

  app.get('/fi/buchung/:nr', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const p = z.object({ nr }).parse(req.params);
    const zeilen = await DB`
      select b.konto, b.posnr, b.datum::text as datum, b.text, (coalesce(b.soll, 0) - coalesce(b.haben, 0))::float8 as betrag,
             b.gkonto, b.belnr, b.rgnr_txt, b.storno_zu, b.erfasst_von, coalesce(k.name, '') as konto_name
        from tco.fibuchungen b left join tco.fikonten k on k.konto = b.konto
       where b.internenr = ${p.nr} order by b.posnr = 0 desc, b.konto, b.posnr`;
    if (!zeilen.length) throw new BusinessError(`Buchung ${p.nr} nicht gefunden`);
    const belege = await DB`select ltrim(doknr, '0') as doknr from tco.fipapermap where internenr = ${p.nr} order by 1`;
    const notizen = await DB`select notiz_id as id, notiz, erstellt_von, erstellt_am from tco.finotiz where internenr = ${p.nr} order by erstellt_am desc`;
    const [keinBeleg] = await DB`select grund, erstellt_von as von, erstellt_am as am from tco.fi_kein_beleg where internenr = ${p.nr}`;
    const [storno] = await DB`select internenr from tco.fibuchungen where storno_zu = ${p.nr} limit 1`;
    // verknüpfte Objekte über dieselben Paperless-Dokumente (z. B. Rechnung einer Schadensmeldung, #205)
    const ids = belege.map((b) => Number(b.doknr)).filter(Boolean);
    const objekte = ids.length ? (await DB`
      select distinct m.id, m.nummer, a.bezeichnung as anlage, k.bezeichnung as kategorie, d.doc_id
        from tco.ih_dokument d join tco.ih_meldung m on m.id = d.meldung_id
        join tco.ih_anlage a on a.id = m.anlage_id join tco.ih_kategorie k on k.id = m.kategorie_id
       where d.doc_id = any(${ids}) order by m.nummer`).map((o) => ({
      art: 'Schadensmeldung', nummer: o.nummer as string, text: `${o.anlage} – ${o.kategorie}`, doc_id: o.doc_id as number, pfad: `/tco/instandhaltung?id=${o.id}`,
    })) : [];
    return { internenr: p.nr, zeilen, rechnungen: await buchungRechnungen(DB, p.nr), belege: ids, notizen, storniertDurch: storno?.internenr ?? null, keinBeleg: keinBeleg ?? null, auszuege: await auszuegeZurBuchung(DB, p.nr), objekte, projekt: (await projekteZuBelegen(DB, [p.nr])).get(p.nr) ?? null };
  });

  app.get('/fi/zahlungen', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const { rgnr } = z.object({ rgnr: z.string().optional() }).parse(req.query);
    return zahlungen(DB, rgnr || null);
  });

  app.get('/fi/kontostand', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const q = z.object({ konto: z.string().min(1), stichtag: datum.optional() }).parse(req.query);
    const stichtag = q.stichtag ?? heute();
    const [l] = await DB`select max(datum)::text as d from tco.fibuchungen where konto = ${q.konto} and datum <= ${stichtag}`;
    return { konto: q.konto, stichtag, betrag: await kontostand(DB, q.konto, stichtag), letzteBuchung: l?.d ?? null };
  });

  app.get('/fi/gegenkonto', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const q = z.object({ gkonto: z.string().min(1), internenr: nr }).parse(req.query);
    return gegenkontoHistorie(DB, q.gkonto, q.internenr, addTage(heute(), -366));
  });

  // ---------------------------------------------------------------- Geldkonto gebuchter Belege austauschen
  /** Belege auf einem Konto (optional mit Gegenkonto und Zeitraum) zum Markieren */
  app.get('/fi/geldkonto/kandidaten', { preHandler: requireAuth(P_FI.geldkonto) }, async (req) => {
    const leer = (s: string | undefined) => s || null;
    const q = z.object({ konto: z.string().trim().min(1, 'Bitte das bisherige Konto angeben.').max(10), gkonto: z.string().trim().max(10).optional(), von: datum.or(z.literal('')).optional(), bis: datum.or(z.literal('')).optional() }).parse(req.query);
    return tauschKandidaten(DB, { konto: q.konto, gkonto: leer(q.gkonto), von: leer(q.von), bis: leer(q.bis) });
  });
  /** markierte Belege umkontieren: Geldkonto `von` → `nach`; ohne Änderungsbeleg, Periodenschutz bleibt */
  app.post('/fi/geldkonto/tauschen', { preHandler: requireAuth(P_FI.geldkonto) }, async (req) => {
    const b = z.object({
      internenrn: z.array(nr).min(1, 'Bitte mindestens einen Beleg markieren.').max(5000), von: z.string().trim().min(1).max(10), nach: z.string().trim().min(1, 'Bitte das neue Konto angeben.').max(10),
    }).parse(req.body);
    const r = await change(req, (tx) => geldkontoTauschen(tx, b), { action: 'FI_GELDKONTO', reason: `${b.von} → ${b.nach}` });
    req.log.info({ von: b.von, nach: b.nach, belege: r.belege, benutzer: req.user?.username }, 'FI-Belege: Geldkonto getauscht (ohne Änderungsbeleg)');
    return r;
  });

  // ---------------------------------------------------------------- Paperless-Belege
  app.get('/fi/belege/offen', { preHandler: requireAuth(P_FI.display) }, async () => {
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (TC Oberthal → Stammdaten).');
    return sapNachziehen(v, await offeneBelege(v));
  });

  /**
   * Belege mit Folgeaktion „Überweisung an Einreicher“ und leerem Feld „SAP“ – Liste, Vorschau und QR-Code zur Überweisung.
   * Die Zahlungsdaten (IBAN des Einreichers aus dem Mitgliederstamm) verlangen zusätzlich „Bankdaten anzeigen“.
   */
  app.get('/fi/ueberweisungen', { preHandler: requireAuth(P_FI.display) }, async () => {
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (TC Oberthal → Stammdaten).');
    return ueberweisungsBelege(v, DB);
  });
  app.get('/fi/ueberweisungen/:id/pdf', { preHandler: requireAuth(P_FI.display) }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const v = await vereinLesen();
    await ueberweisungDokument(v, id);
    const d = await paperless(v).download(id);
    return reply.type(d.contentType).header('content-disposition', `inline; filename="${encodeURIComponent(d.filename)}"`).send(d.data);
  });
  app.get('/fi/ueberweisungen/:id/zahlung', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const q = z.object({
      betrag: z.string().trim().max(20).optional().transform((s) => (s ? zahlLesen(s) ?? NaN : null))
        .refine((n) => n === null || (Number.isFinite(n) && n >= 0.01 && n <= 999_999_999.99), 'Bitte einen gültigen Betrag angeben.'),
      zweck: z.string().trim().max(140).optional(),
      // von Hand gewähltes Mitglied, wenn sich der Einreicher nicht zuordnen lässt
      adrnr: z.string().trim().max(20).optional(),
    }).parse(req.query);
    if (!can(req, P_BANK.display)) throw new BusinessError('Für die Zahlungsdaten ist die Berechtigung „Bankdaten anzeigen“ nötig (tco.bankdaten:display).', 403);
    return ueberweisungZahlung(await vereinLesen(), DB, id, q.betrag === null ? null : Math.round(q.betrag * 100) / 100, q.zweck ?? null, q.adrnr || null);
  });
  /** Überweisung bestätigen: Custom Field „Status“ des Belegs in Paperless auf „gezahlt“ setzen */
  app.post('/fi/ueberweisungen/:id/gezahlt', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const v = await vereinLesen();
    const { erledigt, ...r } = await change(req, (tx) => ueberweisungBestaetigen(v, tx, id, req.user!.displayName), { action: 'UPLOAD_ERLEDIGT', reason: String(id) });
    ueberweisungMelden(erledigt); // Push an den Einreicher erst nach dem Speichern
    return r;
  });
  /** Live-Suche für die Auswahl des Empfängers: Mitglieder nach Name oder Mitgliedsnummer */
  app.get('/fi/ueberweisungen/mitglieder', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const { q } = z.object({ q: z.string().trim().max(80).default('') }).parse(req.query);
    const { mitgliederSuchen } = await import('../upload/zahlung.js');
    return mitgliederSuchen(DB, q);
  });

  app.get('/fi/belege/:id', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive().max(999999) }).parse(req.params);
    const v = await vereinLesen();
    let b: OffenerBeleg;
    try {
      b = await belegLesen(v, id);
    } catch (e) {
      const status = (e as { status?: number }).status;
      throw new BusinessError(status === 404 ? `Dokument ${id} wurde in Paperless nicht gefunden.` : (e as Error).message);
    }
    const zu = await DB`select distinct internenr from tco.fipapermap where ltrim(doknr, '0') = ${String(id)} order by 1`;
    return { ...b, zugeordnet: zu.map((r) => r.internenr) };
  });

  app.get('/fi/belege/:id/pdf', { preHandler: requireAuth(P_FI.display) }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const v = await vereinLesen();
    await fiDokumentPruefen(DB, v, id);
    const d = await paperless(v).download(id);
    return reply.type(d.contentType).header('content-disposition', `inline; filename="${encodeURIComponent(d.filename)}"`).send(d.data);
  });

  app.get('/fi/belege/:id/notizen', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const v = await vereinLesen();
    const pl = paperless(v);
    return { notizen: await pl.notizen(id), url: await pl.ansichtUrl(id) };
  });

  // ---------------------------------------------------------------- Buchen
  app.post('/fi/bank/lesen', { preHandler: requireAuth(P_FI.buchen), bodyLimit: 20 * 1024 * 1024 }, async (req) => {
    const b = z.object({ konto: z.string().min(1), data: z.string().min(1), automatik: z.boolean().default(false) }).parse(req.body);
    const v = await vereinLesen();
    if (!liste(v.fi_bankkonten).includes(b.konto)) throw new BusinessError(`Für Konto ${b.konto} gibt es keine Bankdatei – bitte manuell buchen.`);
    let offen: OffenerBeleg[] = [];
    const hinweise: string[] = [];
    if (plAktiv(v)) {
      try { offen = await sapNachziehen(v, await offeneBelege(v)); } catch (e) { hinweise.push(`Belegvorschlag ohne Paperless: ${(e as Error).message}`); }
    }
    const buf = Buffer.from(b.data.replace(/^data:[^,]*,/, ''), 'base64');
    const { r, automatik } = await abgleichMitAutomatik(req, b.konto, buf, offen, b.automatik);
    // IBANs Dritter im Verwendungszweck nur mit Bankdaten-Berechtigung im Klartext (eigene Konto-IBAN bleibt)
    const sb = bankSchutz(req);
    const alle = await mitEntwurf(DB, b.konto, r.umsaetze);
    const umsaetze = sb.klar ? alle
      : alle.map((u) => ({ ...u, zweck: sb.freitext(u.zweck), buchungsText: sb.freitext(u.buchungsText), zahlerIban: u.zahlerIban ? sb.iban(u.zahlerIban) : null }));
    return { ...r, umsaetze, hinweise: [...r.hinweise, ...hinweise], automatik };
  });

  app.post('/fi/buchen', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const b = z.object({
      konto: z.string().min(1), iban: z.string().nullish(), umsaetze: z.array(umsatzSchema).min(1, 'Keine Umsätze ausgewählt'),
      /** bank = Umsätze aus der Bankdatei, manuell = Kasse und Konten ohne Bankdatei; ohne Angabe aus den Stammdaten abgeleitet */
      modus: z.enum(['bank', 'manuell']).optional(),
    }).parse(req.body);
    const v = await vereinLesen();
    const bank = liste(v.fi_bankkonten);
    const manuellKonten = liste(v.fi_manuell_konten);
    const modus = b.modus ?? (bank.includes(b.konto) ? 'bank' : 'manuell');
    // Funktionsschalter (#232, F1): Bankimport und manuelle Buchung teilen sich diesen Endpunkt und das Recht „buchen“
    const funktion = TCO_FUNKTIONEN.find((f) => f.id === (modus === 'bank' ? F_BANKIMPORT : F_MANUELL))!;
    if (!funktionAktiv(funktion.id)) throw new BusinessError(funktionAusText(funktion.text), 403);
    if (modus === 'bank' && !bank.includes(b.konto)) {
      throw new BusinessError(`Konto ${b.konto} ist nicht als Konto mit Bankdatei hinterlegt (Administration → Einstellungen → TC Oberthal → Finanzen → Konten und Bank).`);
    }
    if (modus === 'manuell' && !manuellKonten.includes(b.konto)) {
      throw new BusinessError(`Konto ${b.konto} ist nicht für manuelle Buchungen hinterlegt (Administration → Einstellungen → TC Oberthal → Finanzen → Konten und Bank).`);
    }
    const umsaetze: Umsatz[] = b.umsaetze.map((u) => ({
      konto: b.konto, ...u,
      // leere Zusatzpositionen (z. B. SumUp-Gebühr 0) entfallen
      positionen: u.positionen.length > 1 ? u.positionen.filter((p) => p.betrag !== 0) : u.positionen,
      // Sollstellungs-Läufe gibt es nur aus der Bankdatei
      laufid: modus === 'bank' ? u.laufid : null,
      rueck: modus === 'bank' ? u.rueck : null,
      zahlerIban: modus === 'bank' ? u.zahlerIban ?? null : null,
      schluessel: modus === 'bank' ? u.schluessel ?? null : null,
    }));
    const gebuehren = umsaetze.flatMap((u, i) => {
      const g = u.laufid || u.rueck || b.umsaetze[i].gebuehrGeprueft ? null : gebuehrZuHoch(u.betrag, u.text, u.positionen);
      return g ? [`${dat(u.datum)} ${u.text.slice(0, 30)}: ${gebuehrText(g)}`] : [];
    });
    if (gebuehren.length) throw new BusinessError(`Bitte korrigiere die Gebühr oder bestätige sie beim Umsatz:\n${gebuehren.join('\n')}`);
    // Reihenfolge der Ergebnisse wie in umsaetzeBuchen (stabil nach Datum sortiert) – für die Trefferqualität
    // Vergleich mit den erfassten Positionen (vor der Aufteilung durch das Buchen bzw. die Positionen eines Laufs)
    const reihenfolge = [...umsaetze].map((u, i) => ({
      u, v: b.umsaetze[i].vorschlag ?? null, zettel: modus === 'manuell' ? b.umsaetze[i].zettel ?? null : null,
      gebucht: { konten: u.positionen.map((p) => p.gkonto), rechnungen: u.positionen.map((p) => p.rgnr ?? '').filter(Boolean) },
    })).sort((a, c) => a.u.datum.localeCompare(c.u.datum));
    const erg = await change(req, async (tx) => {
      const r = await umsaetzeBuchen(tx, umsaetze, benutzer(req));
      if (modus === 'bank') {
        await trefferSpeichern(tx, r.map((g, i) => {
          const { u, v, gebucht } = reihenfolge[i];
          return { internenr: g.internenr, konto: b.konto, datum: u.datum, quelle: v?.quelle ?? null, vorschlag: v, gebucht };
        }), benutzer(req));
      }
      if (modus === 'bank') await entwuerfeLoeschen(tx, b.konto, b.umsaetze.map((u) => u.schluessel ?? '').filter(Boolean));
      if (b.iban) {
        await tx`insert into tco.fibankiban (konto, iban) values (${b.konto}, ${b.iban.replace(/\s/g, '').toUpperCase()})
                 on conflict (konto) do nothing`;
      }
      return r;
    }, { action: 'BUCHEN' });
    const warn: string[] = erg.flatMap((g) => g.hinweise);
    // schon abgelegter Kontoauszug: neue Buchungen gleich seinen offenen Zeilen zuordnen – gebucht ist auch, wenn das nicht klappt
    if (modus === 'bank') await change(req, (tx) => nachziehen(tx, benutzer(req), b.konto), { action: 'FI_AUSZUG' }).catch((e) => { warn.push(`Kontoauszug nicht abgeglichen: ${(e as Error).message}`); });
    if (plAktiv(v)) {
      // ein Dokument an mehreren Buchungen dieses Laufs (Auslagenzettel): in Paperless bleibt die erste Belegnummer stehen
      const gemeldet = new Set<number>();
      for (const g of erg) {
        for (const schon of [false, true]) {
          const doks = g.belege.filter((d) => gemeldet.has(d) === schon);
          if (doks.length) warn.push(...(await zuordnungMelden(v, doks, g.internenr, schon)));
        }
        g.belege.forEach((d) => gemeldet.add(d));
      }
    }
    // Zeilen aus der Zettel-Übernahme: Kassenaufstellung als Seite 1 an das Dokument (neue Version in Paperless)
    const ausZetteln = reihenfolge.flatMap(({ u, zettel }, i) => (zettel ? [{ text: u.text, datum: u.datum, betrag: u.betrag, gruppe: zettel.gruppe,
      positionen: u.positionen.map((p) => ({ gkonto: p.gkonto, betrag: p.betrag })), internenr: erg[i].internenr, belege: erg[i].belege }] : []));
    const aufstellung = ausZetteln.length ? await zettelAufstellungAblegen(DB, v, { konto: b.konto, benutzer: benutzer(req), eintraege: ausZetteln }) : { text: '', warnungen: [] };
    warn.push(...aufstellung.warnungen);
    const nrn = erg.map((g) => g.internenr);
    const rg = erg.reduce((s, g) => s + g.rechnungen.length, 0);
    const bl = erg.reduce((s, g) => s + g.belege.length, 0);
    return {
      gebucht: erg, warnungen: warn,
      text: `${erg.length} Buchung(en) erstellt (intern ${nrn[0]}${nrn.length > 1 ? ` bis ${nrn[nrn.length - 1]}` : ''})`
        + (rg ? `, ${rg} Rechnung(en) verknüpft` : '') + (bl ? `, ${bl} Beleg(e) zugeordnet` : '') + (aufstellung.text ? `, ${aufstellung.text}` : '')
        + (erg.some((g) => g.rueck.length) ? `, Rücklastschrift: Hallenrechnung ${erg.flatMap((g) => g.rueck).join(', ')} wieder offen – bitte neu versenden` : ''),
    };
  });

  /** Beleg mit einem Projekt verknüpfen bzw. lösen (projekt_id null) – die Zahlung erscheint damit im Projekt und im Soll-Ist */
  app.post('/fi/projekt', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const b = z.object({ internenr: nr, projekt_id: z.coerce.number().int().positive().nullable() }).parse(req.body);
    return change(req, (tx) => projektZuordnen(tx, b.internenr, b.projekt_id), { action: 'FI_PROJEKT' });
  });

  // ---------------------------------------------------------------- Kontierung einer gebuchten Buchung ändern
  app.get('/fi/kontierung/:nr', { preHandler: requireAuth(P_FI.kontieren) }, async (req) => kontierungLesen(DB, z.object({ nr }).parse(req.params).nr));
  app.post('/fi/kontierung', { preHandler: requireAuth(P_FI.kontieren) }, async (req) => {
    const b = z.object({
      internenr: nr, stand: z.string().min(1).max(40), grund: z.string().trim().min(1, 'Bitte einen Grund angeben').max(200),
      positionen: z.array(z.object({
        zeile: z.object({ konto: z.string().min(1).max(20), posnr: z.number().int().min(0) }).nullable().default(null),
        gkonto: z.string().trim().max(20).default(''), betrag: z.coerce.number(), text: z.string().max(60).nullish(),
      })).max(50),
    }).parse(req.body);
    return change(req, (tx) => kontierungAendern(tx, b, benutzer(req)), { action: 'FI_KONTIERUNG', reason: b.grund });
  });

  app.post('/fi/storno', { preHandler: requireAuth(P_FI.storno) }, async (req) => {
    const b = z.object({ internenr: nr, grund: z.string().trim().min(1, 'Bitte einen Stornogrund angeben').max(200) }).parse(req.body);
    return change(req, (tx) => stornieren(tx, b.internenr, b.grund, benutzer(req)), { action: 'STORNO', reason: b.grund });
  });

  app.post('/fi/rechnung', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    // Mit Konto/Position: genau diese Zeile (Liste von Konto 8003 bzw. 8009). Ohne: die ganze Buchung mit ihren Zeilen
    // auf 8003/8009 (Liste eines Geldkontos).
    const b = z.object({ internenr: nr, konto: z.string().min(1).optional(), posnr: z.coerce.number().int().default(0), rgnr: z.string().min(1) }).parse(req.body);
    const v = await vereinLesen();
    const r = await change(req, (tx) => (b.konto
      ? rechnungVerknuepfen(tx, { internenr: b.internenr, konto: b.konto, posnr: b.posnr, rgnr: b.rgnr })
      : rechnungZurBuchung(tx, b.internenr, b.rgnr)), { action: 'RECHNUNG_ZAHLUNG' });
    const warnungen: string[] = r.beleg && plAktiv(v) ? await zuordnungMelden(v, [r.beleg], b.internenr) : [];
    // Nachträgliche Zuordnung bucht nicht um: bei mehreren Erlöskonten auf die Splitbuchung hinweisen
    const teile = await rechnungAufteilung(DB, b.rgnr);
    if (teile.length > 1) {
      warnungen.push(`Rechnung ${b.rgnr} enthält Positionen auf mehreren Erlöskonten (${teile.map((t) => `${t.konto}: ${t.betrag.toFixed(2).replace('.', ',')} €`).join(', ')}). `
        + 'Die bestehende Buchung bleibt unverändert – für die Aufteilung die Buchung stornieren und im Bankimport mit Hallenrechnung neu buchen.');
    }
    return { ...r, statusText: RG_STATUS[r.status], warnungen };
  });

  app.post('/fi/belege/zuordnen', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const b = z.object({
      internenr: z.array(nr).min(1), doks: z.array(z.coerce.number().int().positive()).min(1, 'Bitte mindestens ein Dokument auswählen'),
      /** Dauerbeleg (Vertrag): in Paperless bleibt die Belegnummer der ersten Buchung stehen */
      dauer: z.boolean().default(false),
    }).parse(req.body);
    const v = await vereinLesen();
    const neu = await change(req, async (tx) => {
      const out: { internenr: string; doks: number[] }[] = [];
      for (const n of b.internenr) {
        const [da] = await tx`select 1 from tco.fibuchungen where internenr = ${n} limit 1`;
        if (!da) throw new BusinessError(`Buchung ${n} nicht gefunden`);
        out.push({ internenr: n, doks: await belegeZuordnen(tx, n, b.doks) });
      }
      return out;
    }, { action: 'BELEG_ZUORDNEN' });
    const warnungen: string[] = [];
    // Belegnummer in Paperless je Ziel korrekt (E2); Mehrfachzuordnung: erste Buchung bleibt eingetragen
    if (plAktiv(v)) {
      for (const [i, z] of neu.entries()) if (z.doks.length) warnungen.push(...(await zuordnungMelden(v, z.doks, z.internenr, b.dauer || i > 0)));
    }
    const n = neu.reduce((s, z) => s + z.doks.length, 0);
    return { text: `${n} Zuordnung(en) gespeichert`, warnungen };
  });

  /**
   * Datei per Ablagefeld/Drag & Drop/Screenshot als FI-Beleg nach Paperless (Dokumenttyp und Speicherpfad
   * aus den Stammdaten). Mit Buchung(en): sofort zuordnen; ohne: offener Beleg (Vorschlag im Bankimport).
   */
  app.post('/fi/belege/hochladen', { preHandler: requireAuth(P_FI.buchen), bodyLimit: 50 * 1024 * 1024 }, async (req) => {
    const b = z.object({
      datei: z.string().min(1).max(200), inhalt: z.string().min(1, 'Die Datei ist leer.'),
      internenr: z.array(nr).default([]), titel: z.string().max(200).nullish(),
      /** Kontoauszug erkennen und dann nicht als Beleg ablegen (die Oberfläche öffnet „Kontoauszüge“) */
      auszugErkennen: z.boolean().default(false),
    }).parse(req.body);
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (TC Oberthal → Stammdaten).');
    for (const n of b.internenr) {
      const [da] = await DB`select 1 from tco.fibuchungen where internenr = ${n} limit 1`;
      if (!da) throw new BusinessError(`Buchung ${n} nicht gefunden`);
    }
    const pl = paperless(v);
    const name = b.datei.split(/[\\/]/).pop()!.trim();
    const { daten, mime } = dekodieren(name, b.inhalt);
    dateiPruefen(name, daten.length);
    if (b.auszugErkennen && await auszugAusPdf(daten)) return { id: null, auszug: true, text: 'Kontoauszug erkannt', warnungen: [], zugeordnet: [] };
    // Felder laut zentraler Paperless-Zuordnung (Kontext „FI-Beleg“)
    let r: { id: number | null; warnungen: string[] };
    try {
      r = await kontextAblegen(pl, K.fiBeleg, 'tco', {
        datei: name, buchungen: b.internenr.join(', '), fi_belegtyp: liste(v.fi_beleg_typen)[0] ?? '', fi_belegpfad: liste(v.fi_beleg_pfad)[0] ?? '',
        heute: heute(), benutzer: benutzer(req), verein: v.name,
      }, daten, name, { mime, benutzer: benutzer(req), ueberschreiben: b.titel ? { title: b.titel } : undefined });
    } catch (e) {
      if (e instanceof PaperlessError) return { id: null, text: e.message, warnungen: [], zugeordnet: [] };
      throw e;
    }
    if (!r.id) return { id: null, text: 'Übertragen – Paperless verarbeitet die Datei noch', warnungen: r.warnungen, zugeordnet: [] };
    const id = r.id;
    if (!b.internenr.length) return { id, text: `Beleg ${id} in Paperless abgelegt – offen, wird beim Bankimport vorgeschlagen`, warnungen: r.warnungen, zugeordnet: [] };
    await change(req, async (tx) => { for (const n of b.internenr) await belegeZuordnen(tx, n, [id]); }, { action: 'BELEG_ZUORDNEN' });
    const warnungen: string[] = [...r.warnungen];
    for (const [i, n] of b.internenr.entries()) warnungen.push(...(await zuordnungMelden(v, [id], n, i > 0)));
    return { id, text: `Beleg ${id} abgelegt und Buchung ${b.internenr.join(', ')} zugeordnet`, warnungen, zugeordnet: b.internenr };
  });

  app.post('/fi/belege/entfernen', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const b = z.object({ internenr: nr, dok: z.coerce.number().int().positive(), grund: z.string().trim().min(1, 'Bitte eine Begründung angeben') }).parse(req.body);
    const v = await vereinLesen();
    const rest = await change(req, async (tx) => {
      if (!hasPermission(req.user!.permissions, P_FI.belegLoesen) && !(await eigeneFrischeZuordnung(tx, b.internenr, b.dok, req.user!.id))) {
        throw new BusinessError('Belegverknüpfungen darf nur lösen, wer das Recht „FI-Belege: Belegverknüpfung lösen“ hat (Kassenwart). Ausnahme: die eigene Ablage in den ersten 15 Minuten rückgängig machen.', 403);
      }
      const r = await belegEntfernen(tx, b.internenr, b.dok);
      await notizAnlegen(tx, b.internenr, `Beleg ${b.dok} entfernt: ${b.grund}`, benutzer(req));
      return r;
    }, { action: 'BELEG_ENTFERNEN', reason: b.grund });
    const warnungen = rest === 0 && plAktiv(v) ? await zuordnungLoesen(v, b.dok, await ohneBuchungErledigt(DB, b.dok)) : [];
    return { text: `Beleg ${b.dok} von Buchung ${b.internenr} entfernt`, warnungen };
  });

  /** Belege einer früheren Buchung übernehmen (Gegenkonto-Historie, wiederkehrende Zahlung) */
  app.post('/fi/belege/uebernehmen', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const b = z.object({ internenr: nr, von: nr }).parse(req.body);
    const v = await vereinLesen();
    const neu = await change(req, async (tx) => {
      const doks = (await tx`select ltrim(doknr, '0') as d from tco.fipapermap where internenr = ${b.von}`)
        .map((r) => Number(r.d)).filter(Boolean);
      if (!doks.length) throw new BusinessError(`Buchung ${b.von} hat keine Belege`);
      return belegeZuordnen(tx, b.internenr, doks);
    }, { action: 'BELEG_ZUORDNEN' });
    // Feld „Belegnummer“ bleibt bei der ursprünglichen Buchung (E5)
    const warnungen = neu.length && plAktiv(v) ? await zuordnungMelden(v, neu, b.internenr, true) : [];
    return { text: `${neu.length} Beleg(e) von Buchung ${b.von} verknüpft`, warnungen };
  });

  // ---------------------------------------------------------------- Kassensturz (Vereinskasse, Konto 1000)
  app.get('/fi/kassensturz', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const q = z.object({ konto: z.string().min(1).max(20), stichtag: datum.optional() }).parse(req.query);
    const stichtag = q.stichtag ?? heute();
    const [l] = await DB`select max(datum)::text as d from tco.fibuchungen where konto = ${q.konto} and datum <= ${stichtag}`;
    return { konto: q.konto, stichtag, soll: await kassenSoll(DB, q.konto, stichtag), letzteBuchung: l?.d ?? null, protokolle: await kassenstuerze(DB, q.konto), ich: benutzer(req) };
  });

  // Übersicht: Kassenstürze im angezeigten Zeitraum – Hinweis „Gezählt“ in der Tageszeile (auch für reine Anzeige)
  app.get('/fi/kassensturz/zeitraum', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const q = z.object({ konto: z.string().min(1).max(20), von: datum, bis: datum }).parse(req.query);
    return kassenstuerzeZeitraum(DB, q.konto, q.von, q.bis);
  });

  app.post('/fi/kassensturz', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const b = z.object({
      konto: z.string().min(1).max(20), stichtag: datum, gezaehlt: z.coerce.number().min(0).max(1_000_000),
      stueckelung: z.record(z.string(), z.number().int().min(0).max(100_000)).nullish(),
      bemerkung: z.string().max(500).nullish(), gezaehlt_von: z.string().trim().min(1, 'Bitte angeben, wer gezählt hat').max(80),
      zeuge: z.string().max(80).nullish(),
    }).parse(req.body);
    const k = await change(req, (tx) => kassensturzSpeichern(tx, b, heute(), benutzer(req)));
    // Protokoll-PDF in Paperless ablegen – ein Fehler dort macht den gespeicherten Kassensturz nicht ungültig
    let ablage: { docId: number | null; warnungen: string[] };
    try {
      ablage = await kassensturzAblegen(DB, await vereinLesen(), k.id, benutzer(req));
    } catch (e) {
      ablage = { docId: null, warnungen: [`Protokoll-PDF nicht in Paperless abgelegt: ${(e as Error).message} – später mit „In Paperless ablegen“ nachholen.`] };
    }
    return { ...k, doc_id: ablage.docId, warnungen: ablage.warnungen };
  });

  /** Korrektur nur mit Kommentar: neue Fassung, vorige bleibt erhalten, in Paperless neue Version desselben Dokuments */
  app.post('/fi/kassensturz/:id/korrigieren', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const b = z.object({
      grund: z.string().trim().min(1, 'Bitte kurz begründen, warum der Kassensturz korrigiert wird').max(500),
      gezaehlt: z.coerce.number().min(0).max(1_000_000),
      stueckelung: z.record(z.string(), z.number().int().min(0).max(100_000)).nullish(),
      bemerkung: z.string().max(500).nullish(), gezaehlt_von: z.string().trim().min(1, 'Bitte angeben, wer gezählt hat').max(80),
      zeuge: z.string().max(80).nullish(),
    }).parse(req.body);
    const k = await change(req, async (tx) => kassensturzKorrigieren(tx, id, b, benutzer(req), await abgeschlossenBis(tx)), { reason: b.grund });
    let ablage: { docId: number | null; warnungen: string[] };
    try {
      ablage = await kassensturzNeueVersion(DB, await vereinLesen(), id, benutzer(req));
    } catch (e) {
      ablage = { docId: k.doc_id, warnungen: [`Neue Fassung nicht in Paperless abgelegt: ${(e as Error).message}`] };
    }
    return { ...(await kassensturzLesen(DB, id)), warnungen: ablage.warnungen };
  });

  app.post('/fi/kassensturz/:id/ablegen', { preHandler: requireAuth(P_FI.buchen) }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const r = await kassensturzAblegen(DB, await vereinLesen(), id, benutzer(req));
    return { ...(await kassensturzLesen(DB, id)), warnungen: r.warnungen };
  });

  /** Protokoll als PDF – für Kassenwart (FI) und Kassenprüfer (die FI-Belege ansehen dürfen) */
  app.get('/fi/kassensturz/:id/pdf', { preHandler: requireAuth(P_FI.display) }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const k = await kassensturzLesen(DB, id);
    const [n] = await DB`select coalesce(name, '') as name from tco.fikonten where konto = ${k.konto}`;
    const pdf = await kassensturzPdf(await vereinLesen(), k, (n?.name as string) ?? '');
    return reply.type('application/pdf').header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(kassensturzDatei(k))}`).send(pdf);
  });

  // ---------------------------------------------------------------- Notizen
  app.post('/fi/notiz', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const b = z.object({ internenr: nr, text: z.string().trim().min(1, 'Leere Notiz').max(255) }).parse(req.body);
    await change(req, (tx) => notizAnlegen(tx, b.internenr, b.text, benutzer(req)));
    return { ok: true };
  });

  app.delete('/fi/notiz', { preHandler: requireAuth(P_FI.display) }, async (req) => {
    const b = z.object({ internenr: nr, id: z.string().min(1) }).parse(req.body);
    const n = await change(req, (tx) => tx`
      delete from tco.finotiz where internenr = ${b.internenr} and notiz_id = ${b.id} and erstellt_von = ${benutzer(req)}`);
    if (!n.count) throw new BusinessError('Nur eigene Notizen können gelöscht werden');
    return { ok: true };
  });
}
