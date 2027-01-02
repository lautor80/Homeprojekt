import path from 'node:path';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { ServerModule } from '../../../server/src/module.js';
import { funktionAktiv } from '../../../server/src/funktionsschalter.js';
import { APP_ROOT } from '../../../server/src/config.js';
import { can, change, requireAuth } from '../../../server/src/auth.js';
import { asset, DB, logoWeiss, vereinLesen, type Db, type Verein } from './verein.js';
import { suche } from './suche.js';
import { ausfuehren, pruefen, TABELLEN } from './importer.js';
import { entpacken, istZip } from '../../../server/src/lib/zip.js';
import { BusinessError } from '../../../server/src/errors.js';
import { halleRoutes, P_HALLE } from './halle/routes.js';
import { halleLastschriftRoutes, P_HALLE_LS } from './halle/lastschrift-routes.js';
import { fiRoutes, P_FI } from './fi/routes.js';
import { fiAnsichtRoutes } from './fi/ansicht-routes.js';
import { fiAuszugRoutes } from './fi/auszug-routes.js';
import { kontenfindungRoutes } from './fi/kontenfindung.js';
import { bankabrufRoutes } from './fi/bankabruf-routes.js';
import { P_SOLL, sollRoutes } from './soll/routes.js';
import { jtRoutes, P_JT } from './jt/routes.js';
import { TCO_VERBINDUNGEN } from './verbindung.js';
import { TCO_FUNKTIONEN, TCO_ZEITRAEUME } from './funktionen.js';
import { TCO_JOBS } from './jobs.js';
import { arbeitsvorrat } from './dashboard/arbeitsvorrat.js';
import { clubhausNeuRoutes, clubhausRoutes, P_CH } from './clubhaus/routes.js';
import { mitgliederRoutes, P_MG } from './mitglieder/routes.js';
import { gruppenRoutes, P_GR } from './gruppen/routes.js';
import { folgejahrRoutes, P_AK } from './gruppen/folgejahr.js';
import { P_RS, rundschreibenRoutes } from './rundschreiben/routes.js';
import { umfragenRoutes } from './umfragen/routes.js';
import { ideenRoutes } from './ideen/routes.js';
import { tennisRoutes } from './tennis/routes.js';
import { P_TOUR, tourRoutes } from './tour/routes.js';
import { einarbeitungRoutes } from './einarbeitung/routes.js';
import { P_EA } from './einarbeitung/regeln.js';
import { P_IDEE } from './ideen/regeln.js';
import { P_UF } from './umfragen/daten.js';
import { P_PUB, veroeffentlichenRoutes } from './veroeffentlichen/routes.js';
import { homepageRoutes } from './homepage/routes.js';
import { handbuchRoutes } from './handbuch/routes.js';
import { immichRoutes } from './immich-routes.js';
import { P_HB } from './handbuch/logik.js';
import { kontenRoutes, P_KONTEN } from './konten/routes.js';
import { finanzRoutes, P_FINANZ } from './finanz/routes.js';
import { beitraegeRoutes, P_BEITRAEGE } from './beitraege/routes.js';
import { forecastRoutes, P_FORECAST } from './forecast/routes.js';
import { abschlussRoutes, P_ABSCHLUSS } from './abschluss/routes.js';
import { kassenpruefungRoutes, P_KP } from './kassenpruefung/routes.js';
import { BEREICH_RECHT, BEREICHE, dashboardRoutes, P_DASH } from './dashboard/routes.js';
import { praesentationRoutes, P_PRAES } from './praesentation/routes.js';
import { sportRoutes, P_SPORT, P_NA } from './sport/routes.js';
import { analyseRoutes, P_AN } from './analyse/routes.js';
import { P_TN, teilnehmerRoutes } from './teilnehmer/routes.js';
import { P_UP, uploadRoutes } from './upload/routes.js';
import { dokumentsucheRoutes, P_DS } from './dokumentsuche/routes.js';
import { BANK_FELDER, P_BANK } from './bankdaten.js';
import { meineZeitenRoutes, P_JTM } from './jt/meine.js';
import { platzRoutes, P_MEINKONTO, P_PLATZ, P_REG } from './platz/routes.js';
import { aushangRoutes, P_AUSHANG } from './platz/aushang-routes.js';
import { antragRoutes, P_ANTRAG } from './antrag/routes.js';
import { P_SCHNUPPER, schnupperRoutes } from './schnupper/routes.js';
import { rolleSicherstellen } from './platz/registrierung.js';
import { ichLesen, QUELLE } from './platz/logik.js';
import { TCO_KONTEXTE } from './paperless-kontexte.js';
import { P_VZ, verzehrRoutes } from './verzehr/routes.js';
import { kalenderRoutes, P_KAL } from './kalender/routes.js';
import { checklistenRoutes, P_CL } from './checklisten/routes.js';
import { trainingsplanRoutes, P_TP } from './trainingsplan/routes.js';
import { P_VS, vorstandRoutes } from './vorstand/routes.js';
import { P_PP, prozessplanRoutes } from './prozessplan/routes.js';
import { mailFolge, mailWiederholen } from './mailwiederholen.js';
import { mailPersonen } from './mailpersonen.js';
import { mailGesperrt, mailUnzustellbar } from './emailsperre.js';
import { P_PROD, produkteRoutes } from './produkte/routes.js';
import { eingangRoutes, P_EING } from './eingang/routes.js';
import { instandhaltungRoutes, P_IH } from './instandhaltung/routes.js';
import { verleihRoutes } from './verleih/routes.js';
import { P_VERLEIH } from './verleih/regeln.js';
import { fundsachenRoutes } from './fundsachen/routes.js';
import { P_FUND } from './fundsachen/regeln.js';
import { P_VERTRAG, P_ZAEHLER, zaehlerRoutes } from './zaehler/routes.js';
import { inventarRoutes, P_INV } from './inventar/routes.js';
import { schluesselRoutes, P_SCHL } from './schluessel/routes.js';
import { gutscheinRoutes, P_GS } from './gutschein/routes.js';
import { benutzerAktivitaetRoutes } from './benutzer/aktivitaet.js';
import { P_OZ, zahlungRoutes } from './zahlung/routes.js';
import { P_RM, rueckmeldungenRoutes } from './rueckmeldungen/routes.js';
import { P_DC, doppelCheckRoutes } from './doppel/routes.js';
import { lsvsRoutes, P_LSVS } from './lsvs/routes.js';
import { P_TURNIER, turnierRoutes } from './turnier/routes.js';
import { P_SB, spielberichtRoutes } from './sport/spielbericht-routes.js';
import { mannschaftsmeldungRoutes, P_MM } from './mannschaftsmeldung/routes.js';
import { P_SP, spielpartnerRoutes } from './spielpartner/routes.js';
import { jubilaeenRoutes, P_JUB } from './jubilaeen/routes.js';
import { arbeitsstundenRoutes, P_AS } from './arbeitsstunden/routes.js';
import { haushaltRoutes, P_HH } from './haushalt/routes.js';
import { P_PROJ, P_PZ, projekteRoutes } from './projekte/routes.js';
import { foerderungRoutes } from './foerderung/routes.js';
import { unterlagenRoutes } from './unterlagen/routes.js';
import { P_UL } from './unterlagen/logik.js';
import { zuwendungRoutes } from './zuwendung/routes.js';
import { P_ZUW } from './zuwendung/logik.js';
import { mahnungRoutes, P_MAHN } from './mahnung/routes.js';
import { P_SPO, sponsorenRoutes } from './sponsoren/routes.js';
import { datenauskunftRoutes, P_DA } from './datenauskunft/routes.js';
import { P_WERTE, werteRoutes } from './werte/routes.js';
import { baukastenRoutes, P_BK } from './baukasten/routes.js';
import { cockpitRoutes, P_COCKPIT } from './cockpit/routes.js';
import { P_ZL, zahlungslaufRoutes } from './zahlungslauf/routes.js';

const P = {
  stammdaten: 'tco.stammdaten:edit',
  import: 'tco.import:execute',
};

const MASKE = '********';

const vereinSchema = z.object({
  name: z.string().trim().min(1, 'Bitte den Vereinsnamen angeben').max(70),
  strasse: z.string().nullish(), plz_ort: z.string().nullish(),
  iban: z.string().nullish().transform((v) => v?.replace(/\s/g, '').toUpperCase() || null),
  bic: z.string().nullish(), bank: z.string().nullish(), steuernr: z.string().nullish(),
  ansprechpartner: z.string().nullish(), email: z.string().nullish(),
  zahlungsziel_tage: z.coerce.number().int().min(0).max(90),
  logo: z.string().nullish(),
  halle_stichtag: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  halle_ausschluss: z.string().default(''),
  halle_plaetze: z.string().optional(),
  fi_bankkonten: z.string().optional(),
  fi_manuell_konten: z.string().optional(),
  fi_beleg_typen: z.string().optional(),
  fi_beleg_pfad: z.string().optional(),
  fi_feld_beleg: z.string().trim().min(1).optional(),
  fi_feld_betrag: z.string().trim().min(1).optional(),
  fi_feld_sap: z.string().trim().min(1).optional(),
  mg_ansprechpartner: z.string().optional(),
  // Sammelversand der Hallenrechnungen als Job (Einstellungen → Tennishalle → Rechnungsversand)
  halle_versand_mindestbetrag: z.coerce.number().min(0, 'Der Mindestbetrag darf nicht negativ sein').max(100000).optional(),
  halle_versand_pruefen: z.boolean().optional(),
  halle_versand_absender: z.string().trim().max(200).optional(),
  halle_versand_wochen: z.coerce.number().int('Bitte ganze Wochen angeben').min(0).max(104).optional(),
  halle_spieltag_produkt: z.string().trim().max(20).optional(),
  // Förderanträge (Projekte → Förderung)
  telefon: z.string().max(60).nullish(), vereinszweck: z.string().max(300).nullish(), gruendungsjahr: z.string().max(20).nullish(),
  vereinsregister: z.string().max(200).nullish(), sportanlage: z.string().max(4000).nullish(),
});

async function routes(app: FastifyInstance) {
  app.get('/verein', { preHandler: requireAuth(P.stammdaten) }, async () => {
    const v = await vereinLesen();
    const out: Record<string, unknown> = { ...v };
    // Anbindungen werden zentral gepflegt (Administration → Schnittstellen); hier nur der Stand, Geheimnisse maskiert
    for (const g of ['paperless_token', 'n8n_mail_key', 'n8n_ep3_auth', 'n8n_stunden_auth', 'n8n_ferien_auth'] as const) out[g] = v[g] ? MASKE : '';
    return out;
  });

  app.put('/verein', { preHandler: requireAuth(P.stammdaten) }, async (req) => {
    const d = vereinSchema.parse(req.body);
    const alt = await vereinLesen();
    const FI = ['fi_bankkonten', 'fi_manuell_konten', 'fi_beleg_typen', 'fi_beleg_pfad', 'fi_feld_beleg', 'fi_feld_betrag', 'fi_feld_sap'] as const;
    for (const k of FI) if (d[k] === undefined) d[k] = alt[k];
    const fa = alt as unknown as Record<string, string | null>;
    await change(req, (tx) => tx`
      update tco.verein set name = ${d.name}, strasse = ${d.strasse ?? null}, plz_ort = ${d.plz_ort ?? null}, iban = ${d.iban},
             bic = ${d.bic ?? null}, bank = ${d.bank ?? null}, steuernr = ${d.steuernr ?? null}, ansprechpartner = ${d.ansprechpartner ?? null},
             email = ${d.email ?? null}, zahlungsziel_tage = ${d.zahlungsziel_tage}, logo = ${d.logo || null},
             halle_stichtag = ${d.halle_stichtag}, halle_ausschluss = ${d.halle_ausschluss}, halle_plaetze = ${d.halle_plaetze ?? alt.halle_plaetze},
             fi_bankkonten = ${d.fi_bankkonten}, fi_manuell_konten = ${d.fi_manuell_konten}, fi_beleg_typen = ${d.fi_beleg_typen},
             fi_beleg_pfad = ${d.fi_beleg_pfad}, fi_feld_beleg = ${d.fi_feld_beleg}, fi_feld_betrag = ${d.fi_feld_betrag},
             fi_feld_sap = ${d.fi_feld_sap},
             halle_versand_mindestbetrag = ${d.halle_versand_mindestbetrag ?? alt.halle_versand_mindestbetrag},
             halle_versand_pruefen = ${d.halle_versand_pruefen ?? alt.halle_versand_pruefen},
             halle_versand_absender = ${d.halle_versand_absender ?? alt.halle_versand_absender},
             halle_versand_wochen = ${d.halle_versand_wochen ?? alt.halle_versand_wochen},
             halle_spieltag_produkt = ${d.halle_spieltag_produkt ?? alt.halle_spieltag_produkt}, mg_ansprechpartner = ${d.mg_ansprechpartner ?? alt.mg_ansprechpartner ?? ''},
             telefon = ${d.telefon === undefined ? fa.telefon : d.telefon || null}, vereinszweck = ${d.vereinszweck === undefined ? fa.vereinszweck : d.vereinszweck || null},
             gruendungsjahr = ${d.gruendungsjahr === undefined ? fa.gruendungsjahr : d.gruendungsjahr || null},
             vereinsregister = ${d.vereinsregister === undefined ? fa.vereinsregister : d.vereinsregister || null},
             sportanlage = ${d.sportanlage === undefined ? fa.sportanlage : d.sportanlage || null}, updated_at = now()
       where id = 1`);
    return { ok: true };
  });

  /** Vereinslogo (weiß, für das orange Kopfband) */
  app.get('/logo', { preHandler: requireAuth() }, async (_req, reply) =>
    reply.type('image/png').header('cache-control', 'max-age=86400').send(asset('logo_weiss.png')));

  // ---------------------------------------------------------------- Übernahme aus SAP
  const importSchema = z.object({
    dateien: z.array(z.object({ name: z.string(), data: z.string() })).min(1),
    modus: z.enum(['neu', 'aktualisieren']).default('neu'),
  });
  /** Dateien dekodieren; ZIP-Archive (Report ZTCO_PORTAL_EXPORT) werden entpackt */
  const dekodiert = (d: { name: string; data: string }[]) => d.flatMap((x) => {
    const inhalt = Buffer.from(x.data.replace(/^data:[^,]*,/, ''), 'base64');
    if (!istZip(inhalt)) return [{ name: x.name, inhalt }];
    try {
      return entpacken(inhalt).filter((e) => /\.(csv|txt)$/i.test(e.name));
    } catch (e) {
      throw new BusinessError(`${x.name}: ${(e as Error).message}`);
    }
  });

  app.get('/import/tabellen', { preHandler: requireAuth(P.import) }, async () => {
    const out: { tabelle: string; saetze: number }[] = [];
    for (const t of TABELLEN) {
      const [{ n }] = await DB.unsafe(`select count(*)::int as n from tco.${t}`);
      out.push({ tabelle: t, saetze: n });
    }
    return out;
  });

  app.post('/import/pruefen', { preHandler: requireAuth(P.import), bodyLimit: 200 * 1024 * 1024 }, async (req) => {
    const d = importSchema.parse(req.body);
    return pruefen(DB, dekodiert(d.dateien));
  });

  app.post('/import/ausfuehren', { preHandler: requireAuth(P.import), bodyLimit: 200 * 1024 * 1024 }, async (req) => {
    const d = importSchema.parse(req.body);
    return change(req, (tx) => ausfuehren(tx, dekodiert(d.dateien), d.modus), {
      action: 'SAP_IMPORT', reason: d.dateien.map((x) => x.name).join(', ').slice(0, 500),
    });
  });

  await halleRoutes(app);
  await halleLastschriftRoutes(app);
  await platzRoutes(app);
  await aushangRoutes(app);
  await fiRoutes(app);
  await fiAnsichtRoutes(app);
  await fiAuszugRoutes(app);
  await kontenfindungRoutes(app);
  await bankabrufRoutes(app);
  await sollRoutes(app);
  await jtRoutes(app);
  await zahlungslaufRoutes(app);
  await meineZeitenRoutes(app);
  await clubhausRoutes(app);
  await clubhausNeuRoutes(app);
  await verzehrRoutes(app);
  await kalenderRoutes(app);
  await checklistenRoutes(app);
  await trainingsplanRoutes(app);
  await vorstandRoutes(app);
  await prozessplanRoutes(app);
  await mitgliederRoutes(app);
  // vor den Routen mit /gruppen/:id
  await folgejahrRoutes(app);
  await gruppenRoutes(app);
  await rundschreibenRoutes(app);
  await umfragenRoutes(app);
  await ideenRoutes(app);
  await tennisRoutes(app);
  await tourRoutes(app);
  await einarbeitungRoutes(app);
  await veroeffentlichenRoutes(app);
  await homepageRoutes(app);
  await handbuchRoutes(app);
  await immichRoutes(app);
  await kontenRoutes(app);
  await produkteRoutes(app);
  await antragRoutes(app);
  await schnupperRoutes(app);
  await finanzRoutes(app);
  await beitraegeRoutes(app);
  await forecastRoutes(app);
  await abschlussRoutes(app);
  await kassenpruefungRoutes(app);
  await dashboardRoutes(app);
  await praesentationRoutes(app);
  await sportRoutes(app);
  await spielberichtRoutes(app);
  await mannschaftsmeldungRoutes(app);
  await rueckmeldungenRoutes(app);
  await doppelCheckRoutes(app);
  await spielpartnerRoutes(app);
  await arbeitsstundenRoutes(app);
  await analyseRoutes(app);
  await jubilaeenRoutes(app);
  await lsvsRoutes(app);
  await turnierRoutes(app);
  await zuwendungRoutes(app);
  await teilnehmerRoutes(app);
  await uploadRoutes(app);
  await dokumentsucheRoutes(app);
  await eingangRoutes(app);
  await instandhaltungRoutes(app);
  await verleihRoutes(app);
  await fundsachenRoutes(app);
  await zaehlerRoutes(app);
  await inventarRoutes(app);
  await schluesselRoutes(app);
  await gutscheinRoutes(app);
  await benutzerAktivitaetRoutes(app);
  await zahlungRoutes(app);
  await haushaltRoutes(app);
  await projekteRoutes(app);
  await foerderungRoutes(app);
  await unterlagenRoutes(app);
  await mahnungRoutes(app);
  await sponsorenRoutes(app);
  await datenauskunftRoutes(app);
  await werteRoutes(app);
  await baukastenRoutes(app);
  await cockpitRoutes(app);
}

import { TCO_PUSH_ARTEN } from './push.js';
import { TCO_SCHLUESSEL, TCO_TABELLEN } from './tabellen-bereiche.js';

const tco: ServerModule = {
  id: 'tco',
  name: 'TC Oberthal',
  // Claude-Verbrauch: Job „Claude-Verbrauch abrufen“ nur mit der Funktion „Täglicher Abruf“
  kiAbrufAktiv: () => funktionAktiv('tco.kiverbrauch.abruf'),
  // Reihenfolge und Gliederung wie die Navigation (modules/tco/web/index.ts): Bereich (Stufe 2) → App (Stufe 3) → Aktivität
  permissions: [
    // Bereiche und Apps in der Reihenfolge des Menüs (modules/tco/web/index.ts) – geprüft in server/test/menue_rollenpflege.test.ts (#232, N6)
    { area: 'Allgemein', app: 'Vereinsübersicht', id: P_DASH.display, text: 'Vereinsübersicht (Dashboard) anzeigen' },
    { area: 'Allgemein', app: 'Vereinsübersicht', id: P_DASH.edit, text: 'Beitragsstufenwechsel Jugendliche → Erwachsene ausführen', requires: [P_DASH.display, BEREICH_RECHT.MITGLIEDER] },
    // Bereiche der Vereinsübersicht einzeln (Migration 166: alle Rollen mit „Vereinsübersicht anzeigen“ bekommen alle Bereiche)
    ...BEREICHE.map((b) => ({ area: 'Allgemein', app: 'Vereinsübersicht', id: BEREICH_RECHT[b.key], text: `Vereinsübersicht, Bereich ${b.text}`, requires: [P_DASH.display] })),
    // Cockpits (BI B1): Bausteine zeigen nur, was die Bereichsrechte der Vereinsübersicht bzw. die Quellen der Eigenen Werte erlauben
    { area: 'Allgemein', app: 'Cockpits', id: P_COCKPIT.display, text: 'Cockpits ansehen: eigene und geteilte Übersichten aus Kennzahlen, Diagrammen und Tabellen – jeder Baustein nur mit dem Leserecht seines Bereichs (z. B. „Vereinsübersicht, Bereich Finanzen“) bzw. seiner Datenquelle' },
    { area: 'Allgemein', app: 'Cockpits', id: P_COCKPIT.edit, text: 'Cockpits anlegen, ändern, kopieren, löschen und für alle freigeben; geteilte Cockpits ändern', requires: [P_COCKPIT.display] },
    { area: 'Allgemein', app: 'Vereinskalender', id: P_KAL.anmelden, text: 'Vereinskalender anzeigen und sich selbst zu Veranstaltungen an- bzw. abmelden (nur das dem Benutzer zugeordnete Mitglied)' },
    { area: 'Allgemein', app: 'Vereinskalender', id: P_KAL.edit, text: 'Veranstaltungen anlegen, ändern, absagen und löschen, Teilnehmerlisten (CSV), Rückmeldungen für Mitglieder setzen, Einladungen per E-Mail versenden, Gruppen/Mannschaften pflegen' },
    // Vereinshandbuch (Issue 715): Organisation, Abläufe, Notfallplan – Kapitel „nur Vorstand“ zusätzlich mit tco.vorstand:display
    { area: 'Allgemein', app: 'Vereinshandbuch', id: P_HB.display, text: 'Vereinshandbuch lesen und drucken: Kapitel für Mitglieder und öffentliche Kapitel (Notfallplan); Kapitel „nur Vorstand“ zusätzlich mit „Vorstandssitzungen ansehen“. Namen und Telefonnummern kommen aus den Zuständigkeiten' },
    { area: 'Allgemein', app: 'Vereinshandbuch', id: P_HB.edit, text: 'Vereinshandbuch pflegen: Kapitel anlegen, ändern und löschen, Sichtbarkeit (öffentlich, Mitglieder, Vorstand), Platzhalter, als geprüft vermerken, Aushang „Notfall“ mit QR-Code drucken', requires: [P_HB.display] },
    { area: 'Allgemein', app: 'Fanshop', id: 'tco.fanshop:display', text: 'Fanshop: Kachel und Menüpunkt zum Onlineshop des Vereins (externe Seite, öffnet in neuem Tab)' },
    // Vorstand: eigener Ordner im Menü (Sitzungen, Prozesslandschaft, Präsentationen, Checklisten)
    { area: 'Vorstand', app: 'Vorstandssitzungen', id: P_VS.display, text: 'Vorstandssitzungen ansehen: Protokolle mit Teilnehmern, Tagesordnung, Beschlüssen, Aufgaben und Anlagen, Beschlussregister, PDF' },
    { area: 'Vorstand', app: 'Vorstandssitzungen', id: P_VS.edit, text: 'Vorstandssitzungen und Generalversammlungen anlegen und protokollieren (Ehrungsvorschläge übernehmen, Checkliste abhaken, Einladung – Versand mit den Rechten der Rundschreiben): Teilnahme, Tagesordnung, Beschlüsse, Aufgaben (auch abhaken), Anlagen, Veranstaltung verknüpfen oder anlegen, alte Protokolle aus Markdown importieren, Vorstandsgruppe einstellen', requires: [P_VS.display] },
    { area: 'Vorstand', app: 'Vorstandssitzungen', id: P_VS.approve, text: 'Protokolle von Vorstandssitzungen freigeben (danach schreibgeschützt) und die Freigabe für Korrekturen zurücknehmen', requires: [P_VS.display] },
    { area: 'Vorstand', app: 'Vorstandssitzungen', id: P_VS.folie, text: 'Folien in Sitzungen: Einträge „Folie“ im Tagesordnungspunkt mit 26 Layouts (L25 Deckblatt, L26 5 Kennzahlen + Kommentare) oder eigener Aufteilung (Bereiche frei auf einem Raster, eigene Layouts sichern) und Inhalten aus dem Katalog der Präsentationen (anlegen und ändern zusammen mit tco.vorstand:edit), Voransicht und PowerPoint je Folie, TOP oder Sitzung; „Folie generieren“ aus Aufgaben mit Verantwortlich „Präsentation“', requires: [P_VS.display, P_PRAES.display] },
    { area: 'Vorstand', app: 'Prozesslandschaft', id: P_PP.display, text: 'Prozesslandschaft als U-Bahnplan ansehen: Prozesse als Linien, Schritte als Knoten mit Erklärung und Checkliste, Umsteigebahnhöfe und Übergaben' },
    { area: 'Vorstand', app: 'Prozesslandschaft', id: P_PP.edit, text: 'Prozesslandschaft bearbeiten: Knoten, Umsteigebahnhöfe, Linien und Verbindungen einfügen, ändern, verschieben und löschen, Erklärung und Checkliste je Knoten pflegen, auf den Standardplan zurücksetzen', requires: [P_PP.display] },
    { area: 'Vorstand', app: 'Präsentationen', id: P_PRAES.display, text: 'Präsentationen erstellen: Sammelkorb aus Kennzahlen, Diagrammen und Tabellen, PowerPoint aus den hinterlegten Vorlagen', requires: [P_DASH.display] },
    { area: 'Vorstand', app: 'Präsentationen', id: P_PRAES.edit, text: 'PowerPoint-Vorlagen für Präsentationen hochladen und löschen', requires: [P_PRAES.display] },
    // Eigene Werte: Ansehen/Berechnen zusätzlich nur mit dem Leserecht der Datenquelle (z. B. tco.mitglieder:display)
    { area: 'Vorstand', app: 'Auswertungen', id: P_WERTE.display, text: 'Auswertungen (Eigene Werte) ansehen und berechnen (Kachel, Diagramm, Tabelle) – nur Werte aus Datenquellen, deren Leserecht man hat (z. B. Mitglieder nur mit „Mitglieder anzeigen“); in Präsentationen und Folien genügt das Leserecht der Quelle' },
    { area: 'Vorstand', app: 'Auswertungen', id: P_WERTE.edit, text: 'Eigene Werte definieren: Datenquelle, Kennzahlen, Filter, Zeitraum, Gruppierung, berechnete Felder und Ausgabe anlegen, ändern und löschen – erscheinen im Katalog der Präsentationen (Bereich „Eigene Werte“)', requires: [P_WERTE.display] },
    { area: 'Vorstand', app: 'Auswertungen', id: P_WERTE.admin, text: 'Datenquellen der Eigenen Werte verwalten: Tabellen freigeben und sperren, Leserecht festlegen, Felder sperren, Feldtexte pflegen – Administration → Einstellungen → Eigene Werte: Datenquellen', requires: [P_WERTE.display] },
    { area: 'Vorstand', app: 'Auswertungen', id: P_WERTE.einzeln, text: 'Einzelwerte personenbezogener Datenquellen sehen: Auswertungen je Person (z. B. Hallenstunden je Mitglied) ohne Mindestgruppe von 3 Personen – nur für Ämter, die diese Daten ohnehin einzeln sehen (Kassenwart, Hallenwart); weiterhin nur Quellen mit Leserecht', requires: [P_WERTE.display] },
    // Diagramm-Baukasten: Reihen nur aus Quellen, deren Leserecht man hat (Eigene Werte: Leserecht der Datenquelle)
    { area: 'Vorstand', app: 'Auswertungen', id: P_BK.display, text: 'Eigene Diagramme in „Auswertungen“ öffnen: gesicherte Diagramme ansehen und mit Live-Voransicht berechnen – nur Reihen aus Quellen, deren Leserecht man hat (z. B. Mitglieder nur mit „Mitglieder anzeigen“); in Präsentationen und Folien genügt das Leserecht der Reihen' },
    { area: 'Vorstand', app: 'Auswertungen', id: P_BK.edit, text: 'Eigene Diagramme anlegen, ändern und löschen: Reihen aus Eigenen Werten und dem Katalog, Linie/Säule, Achse, Farbe, Zeitraum, Raster, Vorjahr, Ziellinie – erscheinen im Katalog der Präsentationen (Bereich „Eigene Diagramme“, ED_<id>)', requires: [P_BK.display] },
    { area: 'Vorstand', app: 'Auswertungen', id: P_BK.excel, text: 'Aus Excel einfügen: kopierte Tabelle als Diagramm mit festen Werten auf eine Folie bringen (Folie anlegen zusätzlich mit „Folien in Sitzungen“ und „Vorstandssitzungen protokollieren“)', requires: [P_BK.display] },
    { area: 'Vorstand', app: 'Checklisten', id: P_CL.display, text: 'Checklisten für Veranstaltungen ansehen und als PDF drucken: Schritte, Verantwortliche, Fälligkeiten und Stand je Veranstaltung' },
    { area: 'Vorstand', app: 'Checklisten', id: P_CL.edit, text: 'Checklisten pflegen: anlegen, ändern, kopieren und löschen, Schritte und Kategorien pflegen, Veranstaltungen und Termine zuordnen, Schritte abhaken', requires: [P_CL.display] },

    // Mein Bereich (#232, N1): was ein Mitglied, Hallennutzer oder Trainer für sich selbst tut – im Menü an einer Stelle
    { area: 'Mein Bereich', app: 'Meine Daten', id: 'tco.meinedaten:edit', text: 'Eigene Mitgliedsdaten sehen, Kontaktdaten und Bankverbindung ändern, Mitgliedschaft/Verträge kündigen (nur das dem Benutzer zugeordnete Mitglied)' },
    { area: 'Mein Bereich', app: 'Meine Daten', id: P_MEINKONTO, text: 'Eigene Kontaktdaten als externer Hallennutzer ansehen und ändern (Anrede, Name, Anschrift, E-Mail, Telefon – nur der dem Benutzer zugeordnete Kundenstammsatz)' },
    { area: 'Mein Bereich', app: 'Meine Daten', id: P_DA.selbst, text: 'Selbstauskunft: die über die eigene Person gespeicherten Daten als PDF oder JSON abrufen (nur das dem Benutzer zugeordnete Mitglied; Bankdaten maskiert, sofern nicht „Bankdaten im Klartext“ vergeben ist)' },
    { area: 'Mein Bereich', app: 'Platz buchen', id: P_PLATZ.buchen,
      text: 'Freiplätze und Halle buchen: eigene Buchungen mit Preisen anzeigen, anlegen, ändern und stornieren – fremde Buchungen nur als „belegt“' },
    { area: 'Mein Bereich', app: 'Platz buchen', id: P_PLATZ.verwalten, requires: [P_PLATZ.buchen],
      text: 'Admin/Hallenwart in „Platz buchen“: Namen der Buchenden sehen, für andere Mitglieder oder vereinsintern buchen, Training, Schnuppertraining, Sperrzeiten und Veranstaltungen im Kalender eintragen' },
    { area: 'Mein Bereich', app: 'Mein Verzehr', id: P_VZ.edit, eigeneDaten: true, text: 'Eigenen Verzehr auf das eigene Mitgliedskonto anschreiben, eigene Positionen und Abrechnungen sehen, eigene Einträge in der Frist stornieren (nur das dem Benutzer zugeordnete Mitglied)' },
    { area: 'Mein Bereich', app: 'Meine Zeiten', id: P_JTM.edit,
      text: 'Training: eigene Trainingszeiten zurückmelden und eigene Zeitnachweise ansehen – nur für den Trainer, dem der eigene Benutzer zugeordnet ist' },
    { area: 'Mein Bereich', app: 'Meine Zeiten', id: P_PZ.edit,
      text: 'Projekt: eigene, unbezahlte Arbeitsstunden auf Projekte melden, in denen das eigene Mitglied eingeplant ist (oder die für alle offen sind); eigene Meldungen ansehen und zurückziehen' },
    { area: 'Mein Bereich', app: 'Meine Turniere', id: 'tco.turniermeine:edit',
      text: 'Eigene Turniermeldungen: Spiele sehen, Ergebnisse eintragen, Ergebnisse des Gegners bestätigen oder widersprechen, sich abmelden (nur Meldungen des dem Benutzer zugeordneten Mitglieds)' },
    { area: 'Mein Bereich', app: 'Meine Umfragen', id: P_UF.mein,
      text: 'Umfragen des Vereins beantworten, zu denen man eingeladen ist (auch für die eigenen Kinder), und nach dem Ende das Ergebnis sehen (nur das dem Benutzer zugeordnete Mitglied bzw. der eigene Benutzer)' },
    { area: 'Mein Bereich', app: 'Ideenbox', id: P_IDEE.edit,
      text: 'Ideen, Wünsche und Kritik einreichen (auf Wunsch anonym – dann sieht niemand, auch nicht der Vorstand, von wem), eigene Ideen ändern und löschen, bis der Vorstand reagiert, alle Ideen mit Stand und Antworten sehen und mit „Daumen hoch“ zustimmen. Gesichtet werden sie in den Vorstandssitzungen (Reiter „Ideen“)' },
    { area: 'Mein Bereich', app: 'Meine Arbeitsstunden', id: P_AS.melden, eigeneDaten: true,
      text: 'Eigene Pflicht-Arbeitsstunden: Stand des Jahres sehen (Soll, geleistet, Fehlstunden, voraussichtlicher Betrag), eigene Stunden melden und unbestätigte Meldungen zurückziehen (nur das dem Benutzer zugeordnete Mitglied)' },
    { area: 'Mein Bereich', app: 'Meine Aufgaben', id: P_VS.helfer, eigeneDaten: true,
      text: 'Helfer für Vorstandsaufgaben: in „Meine Aufgaben“ nur die eigenen Aufgaben sehen (Titel und freigegebene Kurzinfo des Themas, mit Helfern geteilte Anmerkungen), Status setzen (in Arbeit, erledigt), Anmerkungen schreiben und Dateien anhängen – nur das dem Benutzer zugeordnete Mitglied. Vorstandsmitglieder mit „Vorstandssitzungen ansehen“ nutzen die App ohne dieses Recht' },
    { area: 'Mein Bereich', app: 'Schaden melden', id: P_IH.melden, text: 'Schäden an der Anlage melden (mit Fotos, auch per QR-Code an der Anlage) und den Stand der eigenen Meldungen sehen' },
    { area: 'Mein Bereich', app: 'Fundsachen', id: P_FUND.melden, text: 'Fundsachen des Vereins ansehen (ohne Ablageort), einen Fund mit Foto melden und „Gehört mir“ melden; nach der Bestätigung den Ablageort sehen und die Abholung vermerken' },
    { area: 'Mein Bereich', app: 'Mannschaftsmeldung', id: P_MM.melden, text: 'An der Mannschaftsmeldung teilnehmen: je Mannschaft (Altersklasse) fest, Ersatz oder nicht angeben – für sich und die eigene Familie, solange die Abfrage offen ist' },
    { area: 'Mein Bereich', app: 'Trainingsplan', id: P_TP.display, text: 'Freigegebene Trainingspläne des Jugendtrainings ansehen und als PDF herunterladen: Jahreskalender mit Schulferien, Feiertagen und Sonderterminen' },
    { area: 'Mein Bereich', app: 'Ausleihe', id: P_VERLEIH.edit, text: 'Vereinsgegenstände wie Ballmaschine und Leihschläger reservieren, per QR-Code ausleihen und zurückgeben (nur Benutzer, die einem aktiven Mitglied zugeordnet sind); eine Gebühr kommt nach der Rückgabe auf die Hallenrechnung' },
    { area: 'Mein Bereich', app: 'Meine Gutscheine', id: P_GS.einloesen, eigeneDaten: true, text: 'Eigene Gutscheine und Zehnerkarten: Guthaben und Verbrauch sehen, einen Gutschein mit dem Code einlösen – verrechnet wird automatisch mit den Hallenbuchungen' },
    { area: 'Mein Bereich', app: 'Spielpartner finden', id: P_SP.nutzen, text: 'Spielpartner finden: Gesuche aufgeben und darauf zusagen, eigenes Spielerprofil mit Wochenzeiten, Spieler anfragen – Halle für Mitglieder und Hallennutzer, Freiplatz nur Mitglieder untereinander' },
    { area: 'Mein Bereich', app: 'Spielpartner finden', id: P_SP.verwalten, requires: [P_SP.nutzen], text: 'Verwaltung in „Spielpartner finden“: unpassende Gesuche anderer entfernen' },
    { area: 'Mein Bereich', app: 'Club-Tour', id: P_TOUR.edit,
      text: 'Club-Tour spielen: eigene Spielerin oder eigenen Spieler anlegen (eine Figur je Mitglied, Name frei wählbar), Werte steigern und Skills freischalten, sich zum Turnier der Woche anmelden und den Matchplan festlegen, Tableaus, Spiele und Rangliste ansehen (nur die Figur des dem Benutzer zugeordneten Mitglieds); Reiter „Training“ (Tennissimulator): Taktik im Training, im Coaching und im Match üben, eigenes Spielerprofil, eigener Gegner, Übungsstände und letzte Spiele (nur der eigene Stand, auch ohne zugeordnetes Mitglied)' },
    { area: 'Mein Bereich', app: 'Club-Tour', id: P_TOUR.pflege, requires: [P_TOUR.edit],
      text: 'Pflege der Club-Tour: Namen von Tour-Spielern ändern (z. B. bei unpassenden Namen), Aushang mit dem QR-Code für die Halle drucken und den Code neu vergeben; Ausführungsrecht für den Job „Club-Tour: Turniere auslosen und Spiele rechnen“' },
    { area: 'Einstellungen', app: 'Stammdaten', id: P.stammdaten, text: 'Vereinsdaten und Einstellungen des Vereins pflegen (Rechnungssteller, Bank, Logo, Rechnungen verwalten, FI-Belege) – Administration → Einstellungen → TC Oberthal' },
    { area: 'Einstellungen', app: 'Stammdaten', id: P.import, text: 'Übernahme der SAP-Tabellen (CSV)', requires: [P.stammdaten] },
    { area: 'Einstellungen', app: 'Vereinsunterlagen', id: P_UL.display, text: 'Vereinsunterlagen ansehen: Register der wichtigen Dokumente des Vereins (Freistellungsbescheid, Satzung, Registerauszug …) mit Gültigkeit, Datei aus Paperless öffnen – gedacht für den Vorstand' },
    { area: 'Einstellungen', app: 'Vereinsunterlagen', id: P_UL.edit, text: 'Vereinsunterlagen pflegen: anlegen, ändern, Datei nach Paperless ablegen oder verknüpfen, aus dem Register entfernen', requires: [P_UL.display] },
    { area: 'Einstellungen', app: 'Online-Zahlung', id: P_OZ.admin, requires: [P_OZ.display], text: 'Online-Zahlung einrichten: Anbieter ein- und ausschalten, Verrechnungskonten, wofür online bezahlt werden kann (Hallenrechnung, Teilnahmegebühr, Gutschein-Kauf), Klärungsfälle als erledigt vermerken' },
    { area: 'Einstellungen', app: 'Claude-Verbrauch', id: 'tco.kiverbrauch:display', text: 'Claude-Verbrauch von TC Oberthal ansehen: verbrauchte Tokens je API-Schlüssel, Modell und Tag (Administration → Einstellungen → TC Oberthal)' },
    { area: 'Einstellungen', app: 'Claude-Verbrauch', id: 'tco.kiverbrauch:edit', text: 'Claude-Verbrauch von TC Oberthal: Admin-Schlüssel von Anthropic und OpenAI und Auswahl der API-Schlüssel pflegen, Verbrauch jetzt abrufen' },

    { area: 'Mitglieder', app: 'Mitglieder', id: P_MG.display, text: 'Mitglieder anzeigen (Stammdaten, Verträge, SEPA, Dokumente)' },
    { area: 'Mitglieder', app: 'Mitglieder', id: P_MG.edit, text: 'Mitglieder pflegen: Neuanlage, Stammdaten, Verträge, Austritt, Gruppen zuordnen, Unterlagen ablegen und versenden (Bankverbindung ändern: siehe Datenschutz)' },
    { area: 'Mitglieder', app: 'Mitgliedergruppen', id: P_GR.display, text: 'Mitgliedergruppen anzeigen: Baum der Kategorien, Gruppen und Mannschaften mit den zugeordneten Mitgliedern' },
    { area: 'Mitglieder', app: 'Mitgliedergruppen', id: P_GR.edit, text: 'Mitgliedergruppen pflegen: Gruppen anlegen, ändern, verschieben und löschen, Mitglieder zuordnen und Rollen vergeben', requires: [P_GR.display] },
    { area: 'Mitglieder', app: 'Rundschreiben', id: P_RS.display, text: 'Rundschreiben ansehen: Entwürfe, gesendete Rundschreiben und das Versandprotokoll je Empfänger (Namen und E-Mail-Adressen der Mitglieder)' },
    { area: 'Mitglieder', app: 'Rundschreiben', id: P_RS.edit, text: 'Rundschreiben verfassen: Entwürfe anlegen, ändern, kopieren und löschen, Anhänge, Empfänger wählen und prüfen, Testmail an sich selbst', requires: [P_RS.display] },
    { area: 'Mitglieder', app: 'Rundschreiben', id: P_RS.execute, text: 'Rundschreiben senden: Versand an die Mitglieder auslösen, anhalten und fortsetzen, Fehlgeschlagene erneut senden, in Paperless ablegen', requires: [P_RS.display] },
    { area: 'Mitglieder', app: 'Umfragen', id: P_UF.display, text: 'Umfragen ansehen: Liste, Stand der Teilnahme, Ergebnis (bei namentlichen Umfragen mit Namen und Antworten der Mitglieder, bei anonymen nur nach dem Ende und ab der Mindestzahl), Export für Excel' },
    { area: 'Mitglieder', app: 'Umfragen', id: P_UF.edit, text: 'Umfragen anlegen und ändern (Fragen, Empfänger wie im Rundschreiben, anonym oder namentlich, Frist), starten mit Einladung per E-Mail, erinnern, vorzeitig beenden, Entwürfe löschen', requires: [P_UF.display] },
    { area: 'Mitglieder', app: 'Veröffentlichen', id: P_PUB.display, text: 'Beiträge für Homepage und Social Media ansehen: Entwürfe, Beiträge zur Freigabe, geplante und veröffentlichte Beiträge mit Bildern, markierten Personen und dem Stand je Kanal' },
    { area: 'Mitglieder', app: 'Veröffentlichen', id: P_PUB.edit, text: 'Beiträge schreiben: anlegen (auch aus Termin oder Spielbericht), Text, Bilder, erkennbare Personen markieren (Einwilligung Bild/Name aus dem Mitgliedsstamm), Kanäle wählen, zur Freigabe einreichen, überarbeiten, Entwürfe löschen', requires: [P_PUB.display] },
    { area: 'Mitglieder', app: 'Veröffentlichen', id: P_PUB.freigeben, text: 'Beiträge freigeben und veröffentlichen (Vier-Augen-Prinzip: nie den selbst geschriebenen oder zuletzt bearbeiteten Beitrag), zurückgeben, erneut übertragen, von der Homepage zurücknehmen, Einstellungen', requires: [P_PUB.display] },
    { area: 'Mitglieder', app: 'Mitgliedsanträge', id: P_ANTRAG.display, text: 'Online-Mitgliedsanträge ansehen (Bankdaten nur mit der Bankdaten-Berechtigung im Klartext)' },
    { area: 'Mitglieder', app: 'Mitgliedsanträge', id: P_ANTRAG.edit, text: 'Online-Mitgliedsanträge prüfen, ablehnen und übernehmen (legt Mitglieder, Verträge, SEPA-Mandat und Benutzer an)', requires: [P_ANTRAG.display, 'tco.mitglieder:edit'] },
    { area: 'Mitglieder', app: 'Ankommen im Verein', id: P_EA.display, text: 'Startpläne der Neumitglieder ansehen: Fortschritt je Neumitglied, Hinweise (nach Wochen nichts erledigt, nie gebucht), Schritte mit Historie und Ansprechpartnern, Vorlage und Regeln' },
    { area: 'Mitglieder', app: 'Ankommen im Verein', id: P_EA.edit, text: 'Startpläne pflegen: Plan für ein Mitglied anlegen oder löschen, Schritte für das Neumitglied abhaken, Vorlage, Ansprechpartner-Regeln, automatisches Abhaken und Erinnerungen einstellen', requires: [P_EA.display] },
    { area: 'Mitglieder', app: 'Zugänge', id: P_REG, text: 'Registrierungen von Mitgliedern prüfen (Abgleich Geburtsdatum/Mitgliedsnummer), freigeben (Rolle Mitglied) oder ablehnen – Aufgabe des Kassenwarts' },
    { area: 'Mitglieder', app: 'Mitgliedsbeiträge', id: P_BEITRAEGE.display, text: 'Mitgliedsbeiträge (Beitragsstamm) anzeigen' },
    { area: 'Mitglieder', app: 'Mitgliedsbeiträge', id: P_BEITRAEGE.edit, text: 'Mitgliedsbeiträge pflegen: Beitragsarten, Beträge je Zeitraum, aktiv/inaktiv, Erstbefüllung aus Verträgen' },
    { area: 'Mitglieder', app: 'Arbeitsstunden', id: P_AS.display, text: 'Pflicht-Arbeitsstunden ansehen: Jahresübersicht je Mitglied mit Soll, Ist (eigene Stunden und angerechnete Projektstunden), Fehlstunden und Betrag, Befreiungen mit Grund, CSV – reine Auswertung, keine Buchung' },
    { area: 'Mitglieder', app: 'Arbeitsstunden', id: P_AS.edit, text: 'Pflicht-Arbeitsstunden pflegen: Einstellungen je Jahr (Soll, Betrag je Fehlstunde, Altersgrenzen, Anrechnung der Projektstunden), Befreiungen, Stunden für Mitglieder erfassen, Meldungen bestätigen oder ablehnen', requires: [P_AS.display] },
    { area: 'Mitglieder', app: 'Arbeitsstunden', id: P_AS.abrechnen, text: 'Fehlbeträge einziehen (Kassenwart): die Beträge für nicht geleistete Stunden eines Jahres als Forderungen stellen, zurücknehmen oder als anders bezahlt vermerken – eingezogen wird mit dem Lauf der Sollstellung', requires: [P_AS.display] },
    { area: 'Mitglieder', app: 'Mitglieder-Analyse', id: P_AN.display, text: 'Mitglieder-Analyse anzeigen (Auswertungen, Diagramme, CSV, Anzeigevarianten)' },
    { area: 'Mitglieder', app: 'Geburtstage und Jubiläen', id: P_JUB.display, text: 'Geburtstage und Jubiläen ansehen: Vereinsjubiläen nach Eintrittsdatum, Ehrungen, CSV und Druckliste – alle und runde Geburtstage, die Geburtstage der nächsten 30 Tage, Ehrungen zu Geburtstagen und gesendete Glückwünsche nur zusammen mit „Mitglieder anzeigen“', requires: [P_MG.display] },
    { area: 'Mitglieder', app: 'Geburtstage und Jubiläen', id: P_JUB.edit, text: 'Ehrungen festhalten, ändern und zurücknehmen (geehrt am, durch wen, Notiz), sonstige Ehrungen erfassen; Stufen der runden Geburtstage und der Vereinsjubiläen pflegen – Administration → Einstellungen → TC Oberthal', requires: [P_JUB.display] },
    { area: 'Mitglieder', app: 'Geburtstage und Jubiläen', id: P_JUB.gruss, text: 'Mitgliedern per E-Mail gratulieren (Geburtstag, Vereinsjubiläum): HTML-E-Mail mit Vereinslogo und änderbarem Text, Testmail, „Allen heute gratulieren“ – nur zusammen mit „Mitglieder anzeigen“', requires: [P_JUB.display, P_MG.display] },
    { area: 'Mitglieder', app: 'Datenauskunft', id: P_DA.display, text: 'Datenauskunft (Art. 15 DSGVO) zu einem Mitglied erzeugen: alle zur Person gespeicherten Daten als Ansicht, PDF und JSON (Bankdaten nur mit der Bankdaten-Berechtigung im Klartext), Protokoll der Auskünfte; Übersicht der Löschfristen ausgetretener Mitglieder mit CSV' },
    { area: 'Mitglieder', app: 'Datenauskunft', id: P_DA.bereinigen, text: 'Daten ausgetretener Mitglieder endgültig entfernen: Kontakt- und Bankdaten, sobald nichts mehr offen ist, und nach Ablauf der Aufbewahrungsfrist auch Name und Nummer – lässt sich nicht rückgängig machen', requires: [P_DA.display] },
    { area: 'Mitglieder', app: 'Datenauskunft', id: P_DA.admin, text: 'Einstellungen der Datenauskunft pflegen: Aufbewahrungsfrist in Jahren, Texte des Deckblatts (Zwecke, Empfänger, Speicherdauer, Hinweis) – Administration → Einstellungen → TC Oberthal', requires: [P_DA.display] },

    { area: 'Sport', app: 'Spielerdaten (nuLiga)', id: P_SPORT.display, text: 'Spielerdaten anzeigen: ID-Nr. und LK der Mitglieder' },
    { area: 'Sport', app: 'Spielerdaten (nuLiga)', id: P_SPORT.edit, text: 'nuLiga-Mitgliederdaten ablegen und ID-Nr./LK in die Mitglieder übernehmen', requires: [P_SPORT.display] },
    { area: 'Sport', app: 'Spielerdaten (nuLiga)', id: P_NA.display, text: 'Sicht „Austritte“ ansehen: ausgetretene Mitglieder, die noch in nuLiga stehen, und Protokoll der Austrittsläufe' },
    { area: 'Sport', app: 'Spielerdaten (nuLiga)', id: P_NA.execute, text: 'Austritte ausführen (Sportwart, einmal im Jahr): Meldelisten prüfen, Ausgetretene freigeben und mit dem Browser-Skript in nuLiga entfernen (Spiellizenz löschen, Mitgliedschaft beenden), von Hand als erledigt markieren', requires: [P_NA.display] },
    { area: 'Sport', app: 'LSVS-Bestandsmeldung', id: P_LSVS.display, text: 'LSVS-Bestandsmeldung ansehen: Übersicht zum Stichtag, Voransicht, Läufe mit Austauschdatei (XML) und Ausdruck herunterladen' },
    { area: 'Sport', app: 'LSVS-Bestandsmeldung', id: P_LSVS.execute, text: 'LSVS-Bestandsmeldung erzeugen: Übersicht bestätigen, Lauf mit Austauschdatei für das LSVSnet anlegen, Ausdruck in Paperless ablegen', requires: [P_LSVS.display] },
    { area: 'Sport', app: 'LSVS-Bestandsmeldung', id: P_LSVS.admin, text: 'Einstellungen der LSVS-Bestandsmeldung pflegen (Vereinsnummer, Ansprechpartner, Fachverbandscode, Software-Schlüssel) – Administration → Einstellungen → TC Oberthal', requires: [P_LSVS.display] },
    { area: 'Sport', app: 'Turniere', id: P_TURNIER.display, text: 'Turniere ansehen: Teilnehmende, Tableaus, Gruppen, Ranglisten und Ergebnisse' },
    { area: 'Sport', app: 'Turniere', id: P_TURNIER.edit, text: 'Turniere anlegen und leiten: Teilnehmende pflegen, Setzung und Auslosung, Gruppen und Runden, Ergebnisse eintragen, persönliche Links senden', requires: [P_TURNIER.display] },
    { area: 'Sport', app: 'Spielberichte', id: P_SB.display, text: 'Spielberichte ansehen: Mannschaftsspieltage, Meldelisten, Spielberichte mit Ergebnissen und Freigaben, PDF' },
    { area: 'Sport', app: 'Spielberichte', id: P_SB.edit, text: 'Spielberichte aller Mannschaften erfassen: Aufstellung und Ergebnisse eintragen (auch aus Foto), Freigabe der Mannschaftsführer und des OSR erteilen, einreichen und Einreichung zurücknehmen', requires: [P_SB.display] },
    { area: 'Sport', app: 'Spielberichte', id: P_SB.eigene, text: 'Spielberichte der eigenen Mannschaft erfassen (Mannschaftsführer): wie „erfassen“, aber nur für Mannschaften, deren Mitgliedergruppe das eigene Mitglied mit der Rolle „Mannschaftsführer“ enthält (Spielberichte → Mannschaften)', requires: [P_SB.display] },
    { area: 'Sport', app: 'Spielberichte', id: P_SB.pruefen, text: 'Spielberichte prüfen (Sportwart): eingereichte Berichte prüfen oder mit Kommentar zurückgeben, Mannschaften den Mitgliedergruppen zuordnen, geprüfte Berichte im nuLiga-Sammellauf übertragen oder als übertragen markieren', requires: [P_SB.display] },
    { area: 'Sport', app: 'Spielberichte', id: P_SB.import, text: 'Mannschaftsspieltage und Meldelisten aus STB.LIGA.NU importieren (eingefügte Tabelle), Spieltage ohne Bericht und Meldelisten löschen', requires: [P_SB.display] },
    { area: 'Sport', app: 'Anmeldematrix', id: P_MM.display, text: 'Anmeldematrix ansehen: Angaben aller Mitglieder je Mannschaft (fest, Ersatz, nicht), Summen, CSV' },
    { area: 'Sport', app: 'Anmeldematrix', id: P_MM.edit, text: 'Abfragen der Mannschaftsmeldung anlegen, Mannschaften wählen, öffnen und schließen, löschen; Angaben für Mitglieder eintragen', requires: [P_MM.display] },
    { area: 'Sport', app: 'Rückmeldungen', id: P_RM.display, text: 'Rückmeldungen ansehen: wer zu Medenspielen und Mannschaftsterminen zu- oder abgesagt hat – Mannschaftsführer sehen ihre eigenen Mannschaften (Rolle „Mannschaftsführer“ in der Mitgliedergruppe); offene erinnern, Ersatz anfragen' },
    { area: 'Sport', app: 'Rückmeldungen', id: P_RM.mannschaften, text: 'Rückmeldungen aller Mannschaften (Sportwart, Jugendwart): Medenspiele und Mannschaftstermine der Erwachsenen und der Jugend, Ansicht je Person, automatische Erinnerung einstellen', requires: [P_RM.display] },
    { area: 'Sport', app: 'Rückmeldungen', id: P_RM.jugend, text: 'Rückmeldungen zu Jugendtraining und Jugend-Events (Jugendwart)', requires: [P_RM.display] },
    { area: 'Sport', app: 'Rückmeldungen', id: P_RM.alle, text: 'Rückmeldungen zu allen Terminen des Vereinskalenders (Vorstand): auch Veranstaltungen, Arbeitseinsätze und Sitzungen, automatische Erinnerung einstellen', requires: [P_RM.display] },
    { area: 'Sport', app: 'Doppel-Check', id: P_DC.display, text: 'Doppel-Check öffnen: bisherige Doppel des Gegners mit Bilanz und wahrscheinlicher Aufstellung – Mannschaftsführer sehen die Gegner ihrer eigenen Mannschaften (Rolle „Mannschaftsführer“ in der Mitgliedergruppe); neue Spielberichte aus nuLiga laden' },
    { area: 'Sport', app: 'Doppel-Check', id: P_DC.alle, text: 'Doppel-Check für die Gegner aller Mannschaften der Aktiven und Senioren (Sportwart), geladene Doppel eines Gegners oder alle löschen', requires: [P_DC.display] },

    { area: 'Jugend', app: 'Teilnehmer Jugendtraining', id: P_TN.display, text: 'Teilnehmer Jugendtraining anzeigen' },
    { area: 'Jugend', app: 'Teilnehmer Jugendtraining', id: P_TN.edit, text: 'Trainingszeiten der Teilnehmer je Saison (Sommer/Winter) pflegen: Wochentage Mo–So mit Uhrzeit, Zeiten aus einer anderen Saison übernehmen', requires: [P_TN.display] },
    { area: 'Jugend', app: 'Schnuppertraining', id: P_SCHNUPPER.display, text: 'Anmeldungen zum Schnuppertraining ansehen (Name, Alter, Spielstärke, Kontakt, Wunschtermine) – ohne Zugriff auf den übrigen Mitgliederstamm; in „Meine Trainingszeiten“ die Übersicht der Kinder im Schnuppertraining' },
    { area: 'Jugend', app: 'Schnuppertraining', id: P_SCHNUPPER.edit, text: 'Schnuppertraining betreuen: Status, Termine der Einheiten, Trainer und Notiz pflegen, Beitrittslink (vorbelegter Mitgliedsantrag) senden; in „Meine Trainingszeiten“ die Teilnehmer einer Schnuppertraining-Einheit eintragen', requires: [P_SCHNUPPER.display] },
    { area: 'Jugend', app: 'Trainingsplan erstellen', id: P_TP.edit, text: 'Trainingsplan je Jahr erstellen: Wochenenden vor und nach den Ferien, Sondertermine und Hinweis pflegen, Schulferien laden, Plan für Mitglieder freigeben', requires: [P_TP.display] },
    { area: 'Jugend', app: 'Abrechnung Jugendtraining', id: P_JT.display, text: 'Abrechnung Jugendtraining anzeigen' },
    { area: 'Jugend', app: 'Abrechnung Jugendtraining', id: P_JT.edit, text: 'Zeiten erfassen und importieren, Zeitnachweise ablegen, als bezahlt kennzeichnen' },
    { area: 'Jugend', app: 'Abrechnung Jugendtraining', id: P_JT.entgelte, text: 'Trainer und Trainerentgelte pflegen' },
    { area: 'Jugend', app: 'Altersklassen Folgejahr', id: P_AK.display, text: 'Altersklassen im Folgejahr ansehen: Baum der Mitgliedergruppen nach dem Regelwerk, gerechnet mit dem Alter im gewählten Jahr – je Person Geburtsjahr und Alter' },
    { area: 'Jugend', app: 'Altersklassen Folgejahr', id: P_AK.edit, text: 'In den Altersklassen Folgejahr Mitglieder ausnehmen und wieder berücksichtigen: Kennzeichen „Für Meldung irrelevant“ bzw. – bei gemeldeten Mitgliedern – „von der Planung ausgenommen“', requires: [P_AK.display] },

    { area: 'Tennishalle', app: 'Hallenpreise', id: P_HALLE.preise, text: 'Hallenpreise pflegen', requires: [P_HALLE.display] },
    { area: 'Tennishalle', app: 'Rechnungen verwalten', id: P_HALLE.display, text: 'Rechnungen verwalten anzeigen' },
    { area: 'Tennishalle', app: 'Rechnungen verwalten', id: P_HALLE.edit, text: 'Buchungen zuordnen, Rechnungen anlegen und bearbeiten' },
    { area: 'Tennishalle', app: 'Rechnungen verwalten', id: P_HALLE.versand, text: 'Hallenrechnungen drucken und versenden (Paperless, E-Mail, WhatsApp)' },
    { area: 'Tennishalle', app: 'Hallen-Lastschrift', id: P_HALLE_LS, requires: [P_HALLE.display],
      text: 'Hallenrechnungen per SEPA-Lastschrift: Lastschriftlauf erzeugen und stornieren, Mandate der Hallenbucher erfassen und widerrufen, Einstellungen (Einschalten, Vorabankündigung, Rücklastschriftgebühr)' },
    { area: 'Tennishalle', app: 'Hallenauswertung', id: P_HALLE.auswertung,
      text: 'Hallenauswertung ansehen: Auslastung, Heatmap, Bucher (Namen nur zusätzlich mit „Einzelwerte sehen“), Verlauf und Vorhersage der Hallenbuchungen' },
    { area: 'Tennishalle', app: 'Hallenschlüssel', id: P_SCHL.display, text: 'Hallenschlüssel: Ausgaben und Rückgaben mit Quittung, Beleg und Protokoll ansehen; offene Quittungen im Arbeitsvorrat' },
    { area: 'Tennishalle', app: 'Hallenschlüssel', id: P_SCHL.edit, requires: [P_SCHL.display],
      text: 'Hallenschlüssel ausgeben und zurücknehmen (Rechnungsposition bzw. Gutschrift in der App „Rechnungen verwalten“), Empfang bestätigen, Quittungslink senden, Beleg in Paperless ablegen, stornieren' },
    { area: 'Tennishalle', app: 'Hallenschlüssel', id: P_SCHL.admin, requires: [P_SCHL.display],
      text: 'Hallenschlüssel verwalten: Altdaten einfügen (mit Buchung auf das Kassenkonto), Spielregeln, Fristen und Kassenkonto pflegen' },
    { area: 'Tennishalle', app: 'Gutscheine', id: P_GS.display, text: 'Gutscheine und Zehnerkarten ansehen: Nummer, Wert, Rest, Inhaber, Gültigkeit und Verbrauch je Rechnung' },
    { area: 'Tennishalle', app: 'Gutscheine', id: P_GS.edit, requires: [P_GS.display], text: 'Gutscheine und Zehnerkarten ausstellen (mit Einlösecode und PDF), einer Person zuordnen, Zahlung vermerken, stornieren, Erlöskonto festlegen' },
    { area: 'Tennishalle', app: 'Platzverwaltung', id: P_PLATZ.serie,
      text: 'Serie buchen (Platzverwaltung → Feste Zeit anlegen → Mannschaft, Mitglied): mehrere Plätze über mehrere Stunden buchen, einmalig oder als Abo (wöchentlich auch an mehreren Wochentagen, zweiwöchentlich, monatlich) – mit Verfügbarkeit und Platzvorschlägen; Abos verlängern' },
    { area: 'Tennishalle', app: 'Platzverwaltung', id: P_PLATZ.admin,
      text: 'Plätze, Gültigkeit, Buchungsdauern, Vorlauf und Stornofristen pflegen; Belegung mit Namen sehen; Abos anlegen; Benutzer den Mitgliedern zuordnen' },
    { area: 'Tennishalle', app: 'Platzverwaltung', id: P_PLATZ.abotermine, requires: [P_PLATZ.admin],
      text: 'Abos: einzelne Termine einer Serie stornieren, ohne das Abo zu beenden (Reiter „Abos“ → „Termine“ und aus dem Termin in der Belegung) – abgerechnete Termine nur mit Kommentar' },
    { area: 'Tennishalle', app: 'Platzverwaltung', id: P_AUSHANG, requires: [P_PLATZ.admin],
      text: 'Aushang in der Hallenbuchung pflegen: Hinweise mit Bildern (z. B. Hallenverschmutzung), die beim Aufruf von „Platz buchen“ erscheinen – Zeitraum, Zielrollen, Bestätigungspflicht, wer hat gesehen/bestätigt, als Rundschreiben übernehmen' },
    { area: 'Tennishalle', app: 'Produkte und Preise', id: P_PROD.display, text: 'Produkte anzeigen (Halle, Getränke, Speisen, Sonstiges – Preise je Zeitraum, Gästepreis, Erlöskonto)' },
    { area: 'Tennishalle', app: 'Produkte und Preise', id: P_PROD.edit, text: 'Produkte pflegen: anlegen, Bezeichnung/Preise/Erlöskonto ändern, neuer Preis ab Stichtag, Produkt beenden', requires: [P_PROD.display] },

    { area: 'Clubhaus', app: 'Clubhausabrechnung', id: P_CH.display, text: 'Clubhausabrechnung anzeigen' },
    { area: 'Clubhaus', app: 'Clubhausabrechnung', id: P_CH.edit, text: 'Getränkerechnungen erfassen, Belege zuordnen, Forderungsliste berechnen und ablegen, Getränkepreise pflegen' },
    { area: 'Clubhaus', app: 'Theke', id: P_VZ.theke, text: 'Thekendienst: Gastbelege erfassen und kassieren, Verzehr für Mitglieder anschreiben, Belege drucken und per E-Mail/WhatsApp senden, heutige Positionen stornieren' },
    { area: 'Clubhaus', app: 'Verzehrbuch', id: P_VZ.display, text: 'Verzehrbuch anzeigen: alle Positionen, Belege, Kennzahlen, Monatsabschluss-Vorschau' },
    { area: 'Clubhaus', app: 'Verzehrbuch', id: P_VZ.admin, text: 'Verzehr verwalten: Preisliste Speisen/Sonstiges und Gästepreise, Stornos, Monatsabschluss (Sammelabrechnungen), Belege bezahlen/stornieren, Einstellungen', requires: [P_VZ.display] },

    { area: 'Clubhaus', app: 'Fundsachen verwalten', id: P_FUND.edit, text: 'Fundsachen verwalten: Ablageort und Melder sehen, Fall übernehmen, „Gehört mir“ bestätigen oder ablehnen, umlagern, Übergabe vermerken, nach der Frist spenden, entsorgen oder in den Vereinsbestand übernehmen, Ablageorte und Fristen pflegen; Push bei neuen Funden und „Gehört mir“', requires: [P_FUND.melden] },
    { area: 'Instandhaltung', app: 'Schadensmeldungen', id: P_IH.display, text: 'Alle Schadensmeldungen ansehen (mit Melder und Fotos); offene Meldungen im Arbeitsvorrat (Startseite)' },
    { area: 'Instandhaltung', app: 'Schadensmeldungen', id: P_IH.edit, text: 'Schadensmeldungen bearbeiten: Status, Zuständiger, Kommentare, Fotos, Kosten, Platz in der Platzbuchung sperren und freigeben, Formular in Paperless ablegen – wer dieses Recht über eine Rolle hat, kann als Zuständiger eingetragen werden', requires: [P_IH.display] },
    { area: 'Instandhaltung', app: 'Schadensmeldungen', id: P_IH.admin, text: 'Stammdaten der Instandhaltung pflegen: Orte („Wo?“), Kategorien, Matrix Kategorie × Ort, Zuständigkeiten je Benutzer, E-Mail Vorstand, Löschfrist der Fotos, QR-Codes drucken', requires: [P_IH.display] },
    { area: 'Instandhaltung', app: 'Zählerstände', id: P_ZAEHLER.display, text: 'Zählerstände ansehen: Zähler (Strom, Gas, Wasser, Wärme, PV …) mit Ablesungen, Verbrauch, Hochrechnung und Kosten, Auswertung je Monat/Jahr, Jahresvergleich, CSV-Export, Ablesebogen und QR-Codes; überschrittene Jahresziele im Arbeitsvorrat' },
    { area: 'Instandhaltung', app: 'Zählerstände', id: P_ZAEHLER.edit, text: 'Zählerstände erfassen (mit Foto und Plausibilitätsprüfung, auch per QR-Code am Zähler), ändern, löschen und per CSV importieren; fällige Ablesungen im Arbeitsvorrat', requires: [P_ZAEHLER.display] },
    { area: 'Instandhaltung', app: 'Zählerstände', id: P_ZAEHLER.admin, text: 'Zähler pflegen: anlegen, Bezeichnung/Standort/Zählernummer, Faktor, Stellen, Ableseintervall, Preise und Jahresziel ändern, deaktivieren, Zähler ohne Ablesungen löschen', requires: [P_ZAEHLER.display] },
    { area: 'Instandhaltung', app: 'Zählerstände', id: P_VERTRAG.display, text: 'Versorgungsverträge der Zähler ansehen (Reiter „Verträge“): Anbieter, Preise, Fristen, Kosten, Hochrechnung und Tarifvergleich; Kündigungsfristen und Preiserhöhungen im Arbeitsvorrat', requires: [P_ZAEHLER.display] },
    { area: 'Instandhaltung', app: 'Zählerstände', id: P_VERTRAG.edit, text: 'Versorgungsverträge der Zähler pflegen: Vertrag, Angebot und Folgevertrag anlegen und ändern, Preise ab Stichtag, Dokumente in Paperless ablegen, Online-Zugang mit Passwort', requires: [P_VERTRAG.display] },
    { area: 'Instandhaltung', app: 'Inventar', id: P_INV.display, text: 'Inventar ansehen: Gegenstände des Vereins mit Inventarnummer, Kategorie, Standort, Anzahl, Zustand, Anschaffungswert, nächster Prüfung/Wartung und Verlauf der Ausleihen, CSV-Export; überfällige Rückgaben und fällige Prüfungen im Arbeitsvorrat' },
    { area: 'Instandhaltung', app: 'Inventar', id: P_INV.edit, text: 'Inventar pflegen: Gegenstände anlegen und ändern, aussondern (mit Datum und Grund) und wieder aufnehmen, an Mitglieder oder Dritte ausgeben (auch Teilmengen) und die Rückgabe mit Zustand erfassen', requires: [P_INV.display] },

    { area: 'Finanzen', app: 'Sollstellungen', id: P_SOLL.display, text: 'Sollstellungen anzeigen' },
    { area: 'Finanzen', app: 'Sollstellungen', id: P_SOLL.edit, text: 'Lastschriftlauf erzeugen, herunterladen, stornieren' },
    { area: 'Finanzen', app: 'Sollstellungen', id: P_SOLL.glaeubiger, text: 'Gläubigerdaten (Vereinskonto, Gläubiger-ID) pflegen' },
    { area: 'Finanzen', app: 'FI-Belege', id: P_FI.display, text: 'FI-Belege anzeigen, Notizen erfassen' },
    { area: 'Finanzen', app: 'FI-Belege', id: P_FI.buchen, text: 'Bankimport und manuelle Buchungen, Belege und Rechnungen zuordnen' },
    { area: 'Finanzen', app: 'FI-Belege', id: P_FI.storno, text: 'FI-Belege stornieren' },
    { area: 'Finanzen', app: 'FI-Belege', id: P_FI.geldkonto, text: 'Geldkonto bereits gebuchter FI-Belege austauschen (Umkontierung ohne Storno und ohne Änderungsbeleg; nicht in abgeschlossenen Perioden)', requires: [P_FI.display] },
    { area: 'Finanzen', app: 'FI-Belege', id: P_FI.kontieren, text: 'Kontierung gebuchter FI-Belege ändern: Gegenkonten, Teilbeträge und Texte (Kassenwart; mit Grund und Änderungsbeleg, nur wenn Soll und Haben danach gleich sind, nicht in abgeschlossenen Perioden)', requires: [P_FI.display] },
    { area: 'Finanzen', app: 'FI-Belege', id: P_FI.belegLoesen, text: 'Belegverknüpfung lösen: die Zuordnung eines Paperless-Belegs zu einer FI-Buchung aufheben (Kassenwart; gilt überall, wo Belege angezeigt werden, z. B. Kassenprüfung). Ohne dieses Recht kann nur die eigene Ablage in den ersten 15 Minuten rückgängig gemacht werden', requires: [P_FI.buchen] },
    { area: 'Finanzen', app: 'FI-Belege', id: P_FI.bankSenden, text: 'Aufträge an die Bank senden: Zahlungslauf (Sammelüberweisung), Sollstellung und Hallen-Lastschrift (Sammellastschrift) per FinTS – jeder Auftrag mit TAN bzw. Freigabe in der App der Bank, nie mit API-Schlüssel; zusätzlich muss am Bankzugang „Aufträge an die Bank senden“ eingeschaltet sein', requires: [P_FI.display] },
    { area: 'Finanzen', app: 'FI-Belege', id: P_FI.periode, text: 'FI-Perioden (Monate) abschließen und wieder öffnen – danach keine Buchungen, Stornos oder Änderungen darin', requires: [P_FI.display] },
    { area: 'Finanzen', app: 'Zahlungslauf', id: P_ZL.display, text: 'Zahlungsläufe ansehen: offene Auszahlungen (Trainerentgelte Jugendtraining, Erstattungen an Einreicher, Rechnungen an den Verein), Läufe mit Status und Positionen, Stand der Übungsleiter- und Ehrenamtspauschale je Person' },
    { area: 'Finanzen', app: 'Zahlungslauf', id: P_ZL.edit, text: 'Neue Überweisung (von Hand, aus Paperless, Foto, QR-Code; „Mit KI neu lesen“), Rechnungen prüfen, Zahlungslauf zusammenstellen, SEPA-Überweisungsdatei erzeugen (zusätzlich „Bankdaten im Klartext“), als ausgeführt kennzeichnen (Quellen werden als bezahlt vermerkt), stornieren', requires: [P_ZL.display] },
    { area: 'Finanzen', app: 'Zahlungslauf', id: P_ZL.freigeben, text: 'Zahlungsläufe freigeben (Vier-Augen-Prinzip): nur Läufe, die jemand anderes angelegt hat; Läufe von Claude immer – nie über einen API-Schlüssel', requires: [P_ZL.display] },
    { area: 'Finanzen', app: 'Zahlungslauf', id: P_ZL.admin, text: 'Einstellungen des Zahlungslaufs: Freigabe einschalten, Betragsgrenzen je Position und Lauf, freigabefreie Bereiche, Jahresgrenzen der Pauschalen', requires: [P_ZL.display] },
    { area: 'Finanzen', app: 'Onlinezahlungen', id: P_OZ.display, text: 'Online-Zahlungen ansehen: App Finanzen → Onlinezahlungen, Reiter Zahlungen (alle SumUp-Transaktionen, PayPal, Kartenzahlungen der Theke mit Abgleich, von SumUp abholen, CSV), dort auch die Reiter Vorkasse Halle und Online-Zahlungen (Zahlversuche mit Stand, FI-Buchung und Klärungsfällen, Stand beim Anbieter jetzt abfragen)' },
    { area: 'Finanzen', app: 'Onlinezahlungen', id: P_OZ.auswertung, text: 'Zahlungsauswertung ansehen: App Finanzen → Onlinezahlungen, Reiter Auswertung: Karten- und Online-Zahlungen über mehrere Jahre – Kacheln, je Jahr und Monat nach Quelle, wofür und wie bezahlt, Zuordnungsquote und Klärfälle (nur gespeicherte Daten; ins Detail nur mit „Online-Zahlungen ansehen“)' },
    { area: 'Finanzen', app: 'Mahnwesen', id: P_MAHN.display, text: 'Mahnwesen ansehen: offene Posten mit Mahnstufe und nächstem Schritt, Vorschau des nächsten Laufs, Läufe mit Ergebnis je Posten, Mahnsperren; Vorschläge und nicht erreichbare Schuldner im Arbeitsvorrat' },
    { area: 'Finanzen', app: 'Mahnwesen', id: P_MAHN.execute, text: 'Mahnlauf von Hand starten, Vorschläge freigeben oder verwerfen (versendet Zahlungserinnerungen und Mahnungen per E-Mail), Zustellung per Brief/Anruf vermerken, Mahnsperren setzen und aufheben', requires: [P_MAHN.display] },
    { area: 'Finanzen', app: 'Mahnwesen', id: P_MAHN.admin, text: 'Einstellungen des Mahnwesens pflegen: Automatik ein/aus, Modus, Zeitplan, Zahlungsziel, Stufen mit Tagen und Gebühr, Mindestbetrag, Absender – Administration → Einstellungen → TC Oberthal', requires: [P_MAHN.display] },
    { area: 'Finanzen', app: 'Beitragsforecast', id: P_FORECAST.display, text: 'Beitragsforecast anzeigen' },
    { area: 'Finanzen', app: 'Einnahmen und Ausgaben', id: P_FINANZ.display, text: 'Einnahmen und Ausgaben anzeigen' },
    { area: 'Finanzen', app: 'Jahresabschluss', id: P_ABSCHLUSS.display, text: 'Jahresabschluss anzeigen (EAR, Vermögensübersicht, Anlagenspiegel, PDF)' },
    { area: 'Finanzen', app: 'Jahresabschluss', id: P_ABSCHLUSS.edit, text: 'Anlagevermögen pflegen, Abschluss in Paperless ablegen' },
    { area: 'Finanzen', app: 'Kassenprüfung', id: P_KP.display, text: 'Kassenprüfungen ansehen: Bestände der Geldkonten, Stichprobe der Belege, Feststellungen mit Stellungnahme, Prüfbericht als PDF' },
    { area: 'Finanzen', app: 'Kassenprüfung', id: P_KP.pruefen, text: 'Kasse prüfen (Kassenprüfer): Prüfung je Geschäftsjahr anlegen, Bestände mit Kontoauszug bzw. Zählung abgleichen, Stichprobe ziehen und prüfen, Feststellungen erfassen, abschließen und wieder öffnen – nicht zusammen mit dem Buchen vergeben', requires: [P_KP.display] },
    { area: 'Finanzen', app: 'Kassenprüfung', id: P_KP.stellung, text: 'Stellung nehmen zu Feststellungen der Kassenprüfer (Kassenwart)', requires: [P_KP.display] },
    { area: 'Finanzen', app: 'Haushaltsplan', id: P_HH.display, text: 'Haushaltsplan ansehen: Planwerte je Konto, Soll-Ist-Vergleich, Liquiditätsvorschau, Vorhaben, PDF; überschrittene Budgets im Arbeitsvorrat' },
    { area: 'Finanzen', app: 'Haushaltsplan', id: P_HH.edit, text: 'Haushaltsplan planen: Plan anlegen, Methode und Planwerte ändern, Sondereffekte, Monatsverlauf, einmalige Vorhaben, Ablage in Paperless', requires: [P_HH.display] },
    { area: 'Finanzen', app: 'Haushaltsplan', id: P_HH.admin, text: 'Haushaltsplan beschließen und genehmigen, Nachtrag anlegen, Entwurf löschen, Einstellungen pflegen (Toleranzen, Mindestreserve, Grundlage) – Administration → Einstellungen → TC Oberthal', requires: [P_HH.display] },
    { area: 'Finanzen', app: 'Haushaltsplan', id: 'tco.projekte:approve', text: 'Projekte genehmigen: über Projektanträge entscheiden (genehmigen, ablehnen, zurückstellen) und Projekte nach dem Antrag noch ändern; Anträge erscheinen im Arbeitsvorrat', requires: [P_HH.display] },
    { area: 'Finanzen', app: 'Projekte', id: P_PROJ.display, text: 'Projekte ansehen: Stammdaten, Kosten und Finanzierung, Terminplan (Gantt), Arbeitseinsatz der Mitglieder, Material, Projektantrag als PDF' },
    { area: 'Finanzen', app: 'Projekte', id: P_PROJ.edit, text: 'Projekte planen: anlegen und ändern, Kosten und Finanzierung, Vorgänge mit Abhängigkeiten, Arbeitseinsatz mit externem Verrechnungssatz, Material, beantragen, Antrag in Paperless ablegen (über Anträge entscheidet „Projekte genehmigen“ beim Haushaltsplan)', requires: [P_PROJ.display] },
    { area: 'Finanzen', app: 'Zuwendungsbestätigungen', id: P_ZUW.display, text: 'Zuwendungsbestätigungen ansehen: Vorschlagsliste der Spenden je Jahr und Spender (mit Name und Anschrift), Vorschau, ausgestellte Bestätigungen und ihr PDF' },
    { area: 'Finanzen', app: 'Zuwendungsbestätigungen', id: P_ZUW.execute, text: 'Zuwendungsbestätigungen ausstellen (einzeln, Sammelbestätigung, Jahreslauf), Spender zuordnen und erfassen, in Paperless ablegen, per E-Mail senden bzw. als gedruckt vermerken, stornieren', requires: [P_ZUW.display] },
    { area: 'Finanzen', app: 'Zuwendungsbestätigungen', id: P_ZUW.admin, text: 'Einstellungen der Zuwendungsbestätigungen pflegen (Bescheid des Finanzamts, Unterzeichner, Spendenkonten und -Beitragsarten, Textbausteine) – Administration → Einstellungen → TC Oberthal', requires: [P_ZUW.display] },
    { area: 'Finanzen', app: 'Sponsoren', id: P_SPO.display, text: 'Sponsoren ansehen: Sponsoren mit ihren Verträgen (Bandenwerbung, Trikot, Anzeige, Sachleistung), Laufzeit, Kündigungstermin, Jahressummen, Abrechnung mit Rechnungsstatus, CSV; auslaufende Verträge, fällige Rechnungen und erwartete Spenden im Arbeitsvorrat' },
    { area: 'Finanzen', app: 'Sponsoren', id: P_SPO.edit, text: 'Sponsoren und Verträge pflegen: anlegen, ändern, löschen, Status setzen; Abrechnungsplan (jährlich fest, Betrag je Jahr, einmalig) und Abwicklung (Rechnung oder Spende); „abgerechnet am“ und „bezahlt am“ von Hand vermerken', requires: [P_SPO.display] },
    { area: 'Finanzen', app: 'Sponsoren', id: P_SPO.abrechnen, text: 'Rechnungen aus den Sponsorenverträgen erstellen: fällige Verträge eines Jahres je Sponsor in einer Hallenrechnung (Produkt „Sponsoring“, normaler Rechnungsnummernkreis); Druck und Versand danach in der App „Rechnungen verwalten“', requires: [P_SPO.display] },
    { area: 'Finanzen', app: 'Kontenstamm', id: P_KONTEN.display, text: 'Kontenstamm anzeigen (Konten, Kontenverwendung, Anfangsbestände)' },
    { area: 'Finanzen', app: 'Kontenstamm', id: P_KONTEN.edit, text: 'Konten anlegen und ändern, Kontenverwendung je Jahr, Anfangsbestände der Geldkonten' },

    { area: 'Dokumente', app: 'Dokumenteneingang', id: P_EING.display, text: 'Dokumenteneingang anzeigen: Regelwerk, Korrespondenten und Protokoll der eingegangenen E-Mails mit Ablageort (ohne Inhalte)' },
    { area: 'Dokumente', app: 'Dokumenteneingang', id: P_EING.edit, text: 'Regelwerk und Korrespondenten des Dokumenteneingangs pflegen, Prüfliste bearbeiten: Mailtext und Anhänge offener Vorgänge ansehen, ablegen oder ignorieren', requires: [P_EING.display] },
    { area: 'Dokumente', app: 'Dokumenteneingang', id: P_EING.melden, text: 'Schnittstelle für n8n (API-Schlüssel): eingegangene E-Mails samt Anhängen an das Portal liefern und deren Behandlung abholen' },
    { area: 'Dokumente', app: 'Dokumenten-Upload', id: P_UP.execute, text: 'Belege gesammelt nach Paperless übertragen' },
    { area: 'Dokumente', app: 'Dokumentensuche', id: P_DS.display, text: 'In Paperless suchen (Volltext, auch im Linkdialog der Anlagen) und gefundene Dokumente im Portal öffnen – nur in den Suchbereichen, deren Portalrecht man hat' },
    { area: 'Dokumente', app: 'Dokumentensuche', id: P_DS.alle, text: 'Alle Paperless-Dokumente finden und öffnen, ohne Einschränkung durch Suchbereiche (auch Mitgliederakten und Belege)', requires: [P_DS.display] },
    { area: 'Dokumente', app: 'Dokumentensuche', id: P_DS.admin, text: 'Suchbereiche pflegen: welche Dokumenttypen und Speicherpfade aus Paperless mit welchem Portalrecht gefunden werden', requires: [P_DS.display] },

    { area: 'Datenschutz', app: 'Bankdaten von Personen', id: P_BANK.display,
      text: 'IBAN, BIC und abweichenden Kontoinhaber im Klartext sehen (sonst maskiert) – auch in Unterlagen, Änderungsbelegen und der SEPA-Datei' },
    { area: 'Datenschutz', app: 'Bankdaten von Personen', id: P_BANK.edit,
      text: 'Bankverbindung von Mitgliedern und Zahlern ändern', requires: [P_MG.edit] },
  ],
  sensitiveFields: BANK_FELDER,
  tabellenBereiche: TCO_TABELLEN,
  tabellenSchluessel: TCO_SCHLUESSEL,
  paperlessKontexte: TCO_KONTEXTE,
  verbindungen: TCO_VERBINDUNGEN,
  funktionen: TCO_FUNKTIONEN,
  zeitraeume: TCO_ZEITRAEUME,
  // Hintergrundläufe und Stapelfunktionen als Jobs (Administration → System → Jobs)
  jobs: TCO_JOBS,
  // Arbeitsvorrat der Startseite (#232, V2) – dieselben Einträge wie in der Vereinsübersicht
  arbeitsvorrat: (req) => arbeitsvorrat(DB, req),
  // Suche auf der Startseite (#646): Mitglieder, Vorstand, Schäden, Inventar, Sponsoren – je nach Leserecht
  suche: (req, begriff) => suche(DB, req, begriff),
  mailWiederholen, mailFolge, mailPersonen,
  // E-Mail-Adresse im Mitgliederstamm als unzustellbar vermerkt: Versand unterdrücken, Empfängerfehler und Rückläufer vermerken
  mailGesperrt, mailUnzustellbar,
  // Funktionstrennung (docs/berechtigungskonzept.md, 4.8) – die Rollenpflege meldet diese Kombinationen
  rechteKonflikte: [
    { a: 'tco.jtmeine:edit', b: 'tco.jt:edit', text: 'eigene Trainingszeiten melden und die eigene Abrechnung freigeben bzw. als bezahlt kennzeichnen' },
    { a: 'tco.jtmeine:edit', b: 'tco.jt:entgelte', text: 'eigene Trainingszeiten melden und das eigene Entgelt festlegen' },
    { a: 'tco.bankdaten:edit', b: 'tco.soll:edit', text: 'Bankverbindung ändern und Lastschriften einziehen' },
    { a: 'tco.verzehr:theke', b: 'tco.verzehr:admin', text: 'an der Theke kassieren und Verzehr stornieren bzw. abschließen' },
    // Kassenprüfung: wer die Kasse führt, prüft sie nicht selbst
    { a: P_KP.pruefen, b: 'tco.fi:buchen', text: 'in FI buchen und die Kasse selbst prüfen' },
    { a: P_KP.pruefen, b: 'tco.vorstand:approve', text: 'im Vorstand mitentscheiden und dessen Kasse prüfen' },
    { a: P_KP.pruefen, b: 'tco.soll:edit', text: 'Lastschriften einziehen und die Kasse selbst prüfen' },
    { a: P_KP.pruefen, b: P_KP.stellung, text: 'Feststellungen der Kassenprüfung treffen und selbst dazu Stellung nehmen' },
  ],
  // Rollen „Mitglied“/„Hallennutzer“ nach einer Rücksicherung (ältere Sicherung) wieder herstellen
  nachRuecksicherung: async () => { await rolleSicherstellen(DB); },
  // Benutzer nur löschbar, solange er nichts gebucht hat: Platzbuchungen (eigene Portalbuchungen und – wie in
  // „Meine Buchungen“ – die EP3-Buchungen des zugeordneten Mitglieds/Kunden, auch stornierte) und Verzehr
  // Begrüßung „Hallo <Vorname>“: Vorname des zugeordneten Mitglieds, sonst des Hallenkunden
  vorname: async (benutzerId) => {
    const [r] = await DB`select coalesce(
        (select nullif(trim(m.vorname), '') from tco.mitglied_benutzer a join tco.mitglieder m on m.adrnr = a.adrnr where a.benutzer_id = ${benutzerId} limit 1),
        (select nullif(trim(k.vorname), '') from tco.kunden k where k.benutzer_id = ${benutzerId} limit 1)) as vorname`;
    return (r?.vorname as string | null) ?? null;
  },
  benutzerLoeschenSperre: async (tx, benutzerId) => {
    const ich = await ichLesen(tx, benutzerId);
    const [p] = await tx`
      select count(distinct bid)::int as n from tco.bookings
       where benutzer_id = ${benutzerId}
          or (${ich?.kunde ?? null}::text is not null and quelle is distinct from ${QUELLE} and upper(trim(kunde)) = ${ich?.kunde ?? null}::text)`;
    const [v] = await tx`select count(*)::int as n from tco.vz_posten where erfasst_benutzer = ${benutzerId}`;
    const g: string[] = [];
    if (p.n) g.push(`${p.n} Platzbuchung${p.n === 1 ? '' : 'en'} vorhanden`);
    if (v.n) g.push(`${v.n} Verzehrposition${v.n === 1 ? '' : 'en'} erfasst`);
    return g.length ? g.join(', ') : null;
  },
  // „Meine Mitgliedschaft“: das eigene Mitglied darf gesperrt werden (gegen gleichzeitige Pflege durch den Vorstand)
  sperreErlaubt: async (req, objekt, schluessel) => {
    if (objekt !== 'MITGLIED' || !req.user?.id || !can(req, 'tco.meinedaten:edit')) return false;
    const [a] = await DB`select adrnr from tco.mitglied_benutzer where benutzer_id = ${req.user.id}`;
    return a?.adrnr === schluessel;
  },
  // ausgewählte, noch nicht gesicherte Platzzeit (Sperre mit Zeitraum, Schlüssel = Platz-ID)
  sperrObjekte: [{ type: 'PLATZZEIT', text: 'Platzzeit', permission: `${P_PLATZ.buchen}|${P_PLATZ.admin}|${P_PLATZ.serie}` }],
  registrierung: { pfad: '/api/m/tco/platz/registrierung', titel: 'Zum Vereinsportal registrieren', text: 'Zugang für Mitglieder und Hallennutzer – Mitglieder nach Prüfung durch den Verein, Hallennutzer nach Bestätigung der E-Mail-Adresse.' },
  pushArten: TCO_PUSH_ARTEN,
  // Vereinswappen weiß auf Vereinsorange (assets/app-*.png, aus logo_weiss.png)
  appSymbol: (groesse) => asset(`app-${groesse}.png`),
  auditObjects: [
    { type: 'TURNIER', text: 'Turnier', permission: P_TURNIER.display },
    { type: 'SPIELBERICHT', text: 'Spielbericht / Spieltag', permission: P_SB.display },
    { type: 'MELDELISTE', text: 'Meldeliste', permission: P_SB.display },
    { type: 'MANNSCHAFTSMELDUNG', text: 'Mannschaftsmeldung', permission: P_MM.display },
    { type: 'SPIELPARTNER', text: 'Spielpartner finden', permission: P_SP.verwalten },
    { type: 'DATENAUSKUNFT', text: 'Datenauskunft (Protokoll der erzeugten Auskünfte)', permission: P_DA.display },
    { type: 'DA_CFG', text: 'Einstellungen Datenauskunft', permission: P_DA.display },
    { type: 'REGISTRIERUNG', text: 'Registrierung Hallennutzer', permission: P_PLATZ.admin },
    { type: 'RECHNUNG', text: 'Hallenrechnung', permission: P_HALLE.display },
    { type: 'BUCHUNG', text: 'Hallenbuchung', permission: P_HALLE.display },
    { type: 'HALLENPREIS', text: 'Hallenpreis', permission: P_HALLE.display },
    { type: 'KOMMPREF', text: 'Bevorzugter Versandweg', permission: P_HALLE.display },
    { type: 'SCHLUESSEL', text: 'Hallenschlüssel', permission: P_HALLE.display },
    { type: 'GUTSCHEIN', text: 'Gutschein bzw. Zehnerkarte', permission: P_GS.display },
    { type: 'ONLINE_ZAHLUNG', text: 'Online-Zahlung (SumUp, PayPal)', permission: P_OZ.display },
    { type: 'ONLINE_ZAHLUNG_CFG', text: 'Einstellungen Online-Zahlung', permission: P_OZ.display },
    { type: 'SCHLUESSELVORGANG', text: 'Hallenschlüssel: Ausgabe/Rückgabe', permission: P_SCHL.display },
    { type: 'SCHLUESSELCFG', text: 'Einstellungen Hallenschlüssel', permission: P_SCHL.display },
    { type: 'FIBELEG', text: 'FI-Beleg', permission: P_FI.display },
    { type: 'FIPERIODE', text: 'FI-Periode', permission: P_FI.display },
    { type: 'FIKONTO', text: 'FI-Konto', permission: P_FI.display },
    { type: 'FIBANKAB', text: 'Anfangs-/Endbestand Geldkonto', permission: P_KONTEN.display },
    { type: 'BEITRAG', text: 'Beitragsart', permission: P_BEITRAEGE.display },
    { type: 'ANLAGE', text: 'Anlageobjekt', permission: P_ABSCHLUSS.display },
    { type: 'HH_PLAN', text: 'Haushaltsplan (Fassung, Positionen, Monatswerte, Vorhaben)', permission: P_HH.display },
    { type: 'HH_PROJEKT', text: 'Haushaltsplan: Projekt (Stammdaten, Positionen, Status)', permission: P_HH.display },
    { type: 'HH_SONDEREFFEKT', text: 'Haushaltsplan: Sondereffekt / Vorgängerkonto eines Kontos', permission: P_HH.display },
    { type: 'HH_CFG', text: 'Einstellungen Haushaltsplan', permission: P_HH.display },
    { type: 'SOLLSTELLUNG', text: 'Sollstellung', permission: P_SOLL.display },
    { type: 'KASSENPRUEFUNG', text: 'Kassenprüfung (Prüfung, Bestände, Stichprobe, Feststellungen)', permission: P_KP.display },
    { type: 'MAHNUNG', text: 'Mahnung (Posten eines Mahnlaufs)', permission: P_MAHN.display },
    { type: 'MAHN_SPERRE', text: 'Mahnsperre', permission: P_MAHN.display },
    { type: 'MAHN_CFG', text: 'Einstellungen Mahnwesen', permission: P_MAHN.display },
    { type: 'SOLL_CFG', text: 'Gläubigerdaten', permission: P_SOLL.display },
    { type: 'ZUWENDUNG', text: 'Zuwendungsbestätigung', permission: P_ZUW.display },
    { type: 'ZUW_QUELLE', text: 'Zuwendungsbestätigung: Merkmale einer Spende (Spender, Verzicht, Ausschluss)', permission: P_ZUW.display },
    { type: 'ZUW_SPENDER', text: 'Spender ohne Mitgliedschaft', permission: P_ZUW.display },
    { type: 'ZUW_CFG', text: 'Einstellungen Zuwendungsbestätigungen', permission: P_ZUW.display },
    { type: 'TRAININGSPLAN', text: 'Trainingsplan (Vorgaben, Sondertermine, Freigabe)', permission: P_TP.display },
    { type: 'JT_ZEIT', text: 'Trainingszeit Jugendtraining', permission: P_JT.display },
    { type: 'JT_NACHWEIS', text: 'Zeitnachweis Jugendtraining', permission: P_JT.display },
    { type: 'TRAINERENTGELT', text: 'Trainerentgelt', permission: P_JT.display },
    { type: 'GETRAENKERECHNUNG', text: 'Getränkerechnung', permission: P_CH.display },
    { type: 'CLUBHAUS', text: 'Clubhaus-Forderungsliste', permission: P_CH.display },
    { type: 'VZ_POSTEN', text: 'Verzehrposition Clubhaus', permission: P_VZ.display },
    { type: 'VZ_BELEG', text: 'Verzehrbeleg / Sammelabrechnung Clubhaus', permission: P_VZ.display },
    { type: 'VZ_CFG', text: 'Einstellungen Verzehr', permission: P_VZ.display },
    { type: 'TCO_VEREIN', text: 'Vereinsdaten', permission: P.stammdaten },
    { type: 'VEREINSUNTERLAGE', text: 'Vereinsunterlage (Register)', permission: P_UL.display },
    { type: 'FOE_TEXT', text: 'Förderschreiben: Textbaustein', permission: 'tco.projekte:edit' },
    { type: 'PLATZ', text: 'Platz', permission: P_PLATZ.admin },
    { type: 'PLATZBELEGUNG', text: 'Feste Platzbelegung (Training, Sperrzeit)', permission: P_PLATZ.admin },
    { type: 'PLATZ_AUSFALL', text: 'Abgesagter Termin einer festen Platzbelegung', permission: P_PLATZ.admin },
    { type: 'AUSHANG', text: 'Aushang in der Hallenbuchung (Hinweis mit Bildern)', permission: P_AUSHANG },
    { type: 'KAL_EVENT', text: 'Veranstaltung (Vereinskalender)', permission: P_KAL.edit },
    { type: 'KAL_ANMELDUNG', text: 'An-/Abmeldung Veranstaltung', permission: P_KAL.edit },
    { type: 'KAL_GRUPPE', text: 'Mitgliedergruppe / Mannschaft', permission: P_KAL.edit },
    { type: 'KAL_ERSATZ', text: 'Als Ersatz angefragt (Rückmeldungen)', permission: P_RM.display },
    { type: 'KAL_RM_CFG', text: 'Einstellung automatische Erinnerung (Rückmeldungen)', permission: P_RM.display },
    { type: 'HB_KAPITEL', text: 'Vereinshandbuch (Kapitel)', permission: P_HB.edit },
    { type: 'CL_CHECKLISTE', text: 'Checkliste (Kopf, Schritte, Veranstaltungen, Stand)', permission: P_CL.display },
    { type: 'LSVS_LAUF', text: 'LSVS-Bestandsmeldung (Dokumente und Links am Lauf)', permission: P_LSVS.display },
    { type: 'VS_SITZUNG', text: 'Vorstandssitzung (Kopf, Teilnehmer, Tagesordnung, Beschlüsse, Aufgaben)', permission: P_VS.display },
    { type: 'VS_CFG', text: 'Einstellung Vorstandssitzungen (Vorstandsgruppe)', permission: P_VS.display },
    { type: 'VS_THEMA', text: 'Thema im Themenparkplatz der Vorstandssitzungen', permission: P_VS.display },
    { type: 'PROZESSPLAN', text: 'Prozesslandschaft (U-Bahnplan: Knoten, Linien, Verbindungen)', permission: P_PP.display },
    { type: 'CL_KATEGORIE', text: 'Kategorie einer Checkliste', permission: P_CL.display },
    { type: 'SPONSOR', text: 'Sponsor (Stammdaten)', permission: P_SPO.display },
    { type: 'SPO_VERTRAG', text: 'Sponsorenvertrag', permission: P_SPO.display },
    { type: 'SPO_ABRECHNUNG', text: 'Sponsorenvertrag: Abrechnung je Jahr (Rechnung, abgerechnet am, bezahlt am)', permission: P_SPO.display },
    { type: 'SPO_JAHRESBETRAG', text: 'Sponsorenvertrag: Betrag je Jahr (variabler Abrechnungsplan)', permission: P_SPO.display },
    { type: 'KAL_EINLADUNG', text: 'Einladung zu einer Veranstaltung (Versand)', permission: P_KAL.edit },
    { type: 'ARBEITSSTUNDEN', text: 'Arbeitsstunden eines Mitglieds (Stunden, Befreiungen, Forderungen für Fehlstunden)', permission: P_AS.display },
    { type: 'AS_CFG', text: 'Einstellungen Arbeitsstunden (je Jahr)', permission: P_AS.display },
    { type: 'TOUR_SPIELER', text: 'Club-Tour: Tour-Spieler eines Mitglieds (Anlage, Name)', permission: P_TOUR.pflege },
    { type: 'MITGLIED', text: 'Mitglied', permission: P_MG.display, sperrtAuch: ['SCHLUESSEL', 'KOMMPREF'] },
    { type: 'MG_FAMILIE', text: 'Familienverknüpfung zwischen zwei Personen', permission: P_MG.display },
    { type: 'RUNDSCHREIBEN', text: 'Rundschreiben an Mitglieder', permission: P_RS.display },
    { type: 'PUB_BEITRAG', text: 'Beitrag für Homepage und Social Media (Text, Bilder, Personen, Kanäle, Freigabe)', permission: P_PUB.display },
    { type: 'PUB_CFG', text: 'Einstellungen Veröffentlichen', permission: P_PUB.display },
    { type: 'KUENDIGUNG', text: 'Kündigung durch das Mitglied (Freigabe)', permission: P_MG.display },
    { type: 'MG_AENDERUNG', text: 'Beitragswechsel/Jugendtraining durch das Mitglied (Freigabe)', permission: P_MG.display },
    { type: 'EHRUNG', text: 'Ehrung eines Mitglieds (Geburtstag, Vereinsjubiläum, Sonstiges)', permission: P_MG.display },
    { type: 'JUBILAEEN_CFG', text: 'Einstellungen Geburtstage und Jubiläen (Stufen)', permission: P_JUB.display },
    { type: 'KEIN_GLUECKWUNSCH', text: 'Mitglied möchte keinen Geburtstagsglückwunsch', permission: P_MG.display },
    { type: 'TCO_MAILTEXT', text: 'E-Mail-Text des Vereins', permission: P.stammdaten },
    { type: 'SCHADEN', text: 'Schadensmeldung', permission: P_IH.display },
    { type: 'IDEE', text: 'Idee (Ideenbox)', permission: 'tco.vorstand:display' },
    { type: 'EINARBEITUNG', text: 'Startplan (Vorlage, Regeln, Einstellungen)', permission: 'tco.einarbeitung:display' },
    { type: 'VERLEIH', text: 'Verleih an Mitglieder (Reservierung, Ausleihe, Rückgabe)', permission: 'tco.inventar:display' },
    { type: 'FUND', text: 'Fundsache', permission: P_FUND.edit },
    { type: 'FUND_ABLAGEORT', text: 'Ablageort (Fundsachen)', permission: P_FUND.edit },
    { type: 'FUND_CFG', text: 'Einstellungen Fundsachen', permission: P_FUND.edit },
    { type: 'IH_ANLAGE', text: 'Anlage (Instandhaltung)', permission: P_IH.display },
    { type: 'IH_KATEGORIE', text: 'Kategorie (Instandhaltung)', permission: P_IH.display },
    { type: 'IH_CFG', text: 'Einstellungen Instandhaltung', permission: P_IH.display },
    { type: 'IH_MATRIX', text: 'Matrix Kategorie × Ort (Instandhaltung)', permission: P_IH.display },
    { type: 'IH_ZUSTAENDIG', text: 'Zuständigkeit (Instandhaltung)', permission: P_IH.display },
    { type: 'ZAEHLER', text: 'Zähler (Stammdaten)', permission: P_ZAEHLER.display },
    { type: 'ZAEHLERSTAND', text: 'Zählerstand (Ablesung)', permission: P_ZAEHLER.display },
    { type: 'ZAEHLERVERTRAG', text: 'Versorgungsvertrag (Zähler)', permission: P_VERTRAG.display },
    { type: 'INVENTAR', text: 'Inventar: Gegenstand', permission: P_INV.display },
    { type: 'INVENTAR_AUSLEIHE', text: 'Inventar: Ausleihe/Rückgabe', permission: P_INV.display },
    { type: 'EING_REGEL', text: 'Regel Dokumenteneingang', permission: P_EING.display },
    { type: 'EING_KORRESPONDENT', text: 'Korrespondent Dokumenteneingang', permission: P_EING.display },
    { type: 'WERTE_DEF', text: 'Eigener Wert (Definition)', permission: P_WERTE.display },
    { type: 'WERTE_QUELLE', text: 'Eigene Werte: Freigabe einer Datenquelle', permission: P_WERTE.admin },
    { type: 'WERTE_MODELL', text: 'Auswertungen: Datenmodell', permission: P_WERTE.display },
    { type: 'BAUKASTEN_DIA', text: 'Diagramm-Baukasten: eigenes Diagramm', permission: P_BK.display },
    { type: 'COCKPIT', text: 'Cockpit (Aufbau)', permission: P_COCKPIT.display },
  ],
  migrationsDir: path.join(APP_ROOT, 'modules', 'tco', 'server', 'migrations'),
  // Anwenderhandbuch: Kapitel als Textdateien (modules/tco/anwenderhandbuch), Ausdruck im Vereinslayout (Orange, weißes Logo)
  anwenderhandbuch: {
    verzeichnis: path.join(APP_ROOT, 'modules', 'tco', 'anwenderhandbuch'),
    marke: async () => { const v = await vereinLesen(); return { name: v.name, farbe: 'E2701F', logo: logoWeiss(v) }; },
  },
  routes,
};

export default tco;
