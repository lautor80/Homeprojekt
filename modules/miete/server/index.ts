import path from 'node:path';
import type { FastifyRequest } from 'fastify';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { ServerModule } from '../../../server/src/module.js';
import { funktionAktiv } from '../../../server/src/funktionsschalter.js';
import { APP_ROOT } from '../../../server/src/config.js';
import { sql } from '../../../server/src/db.js';
import { can, change, requireAuth } from '../../../server/src/auth.js';
import { BusinessError } from '../../../server/src/errors.js';
import { htmlToPdf } from '../../../server/src/pdf.js';
import { getPublicSettings } from '../../../server/src/routes/settings.js';
import { kontextAblegen } from '../../../server/src/lib/paperless-mapping.js';
import { paperlessFuer } from '../../../server/src/lib/verbindungen.js';
import { neuesteDokumente, sicherSuchen, volltextSuchen, zuKurz } from '../../../server/src/lib/paperless-volltext.js';
import type { Aufgabe } from '../../../server/src/lib/arbeitsvorrat.js';
import { hinweisAufgaben } from '../../../server/src/lib/hinweise.js';
import { dauerkostenLesen, abrechnungJahr, einheitenLesen, haeuserLesen, kostenLesen, kostenartenLesen, uebersicht, vertraegeLesen, zaehlerLesen, zeitraeumeLesen, zeitraumLesen, fehlendeRechnungen } from './daten.js';
import { haeuserFuer, hausId, hausVon, imHaus, nurVermietet, vertragHaus, vertragImHaus } from './haus.js';
import { bereichVon, eingangZugriff, paperlessFreiPruefen, wohnungen, zaehlerSichtbar, zugriffPruefen, ganzeHaeuser } from './zugriff.js';
import { ABLESUNG_JOBS, ABLESUNG_PUSH } from './ablese-erinnerung.js';
import { zaehlerAusDateien } from './zaehler-import.js';
import { abrechnungsFrist, aufteilen, kalenderjahr, monatsErster, r2, sollMonat, standAm, zaehlerKreis, zeitraumPruefen } from './logik.js';
import { K, MIETE_KONTEXTE, MIETE_PAPERLESS, dokumentKurz, paperless } from './paperless.js';
import { dokumentZugriffPruefen, dokumenteJeHaus, hausTagName, hausTagSetzen, paperlessIdSetzenPruefen } from './dokumentzugriff.js';
import { abrechnungHtml, aufteilungHtml, type AbrechnungDruck, type AufteilungDruck } from './pdf.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { portalUrl } from '../../../server/src/kennwort.js';
import { pruefen, type PruefOptionen, type Stand, type StandArt } from '../../../server/src/zaehlerstand.js';
import { FOTO_LIMIT, fotoLesen, pruefungDurchsetzen, standSchema } from '../../../server/src/lib/zaehlerstand.js';
import { PV, versorgungAufgaben, versorgungRoutes } from './versorgung-routes.js';
import { pvRoutes } from './pv-routes.js';
import { PV_ANKER_JOBS, pvAnkerRoutes } from './pv-anker.js';
import { SHELLY_JOBS, shellyRoutes } from './shelly-routes.js';
import { MIETE_AUTO_JOBS, MIETE_AUTO_PUSH, annahmenAbgleichen, nichtMehrAnnehmen, offeneAnnahmen } from './mieten-automatik.js';
import { belegPruefen, dauerkostenAufgaben, dauerkostenRoutes } from './dauerkosten-routes.js';
import { ABLAGE_FREI, BODY_LIMIT, belegAblegen, eingangAblegen, eingangRoutes } from './eingang.js';
import { cockpitRoutes } from './cockpit.js';

/**
 * Vermietung: Mieteinnahmen je Monat in Kaltmiete und Nebenkosten-Abschlag aufteilen, mit den laufenden Kosten
 * vergleichen und die Nebenkosten jährlich abrechnen – für ein Haus mit mehreren Parteien, die sich Heizstrom und
 * Teile des Haushaltsstroms teilen (Haupt- und Unterzähler). Belege liegen in Paperless (eigener Zugang „Vermietung“).
 */
export const P = {
  uebersicht: 'miete.uebersicht:display',
  zahlungenDisplay: 'miete.zahlungen:display',
  zahlungenEdit: 'miete.zahlungen:edit',
  kostenDisplay: 'miete.kosten:display',
  kostenEdit: 'miete.kosten:edit',
  zaehlerDisplay: 'miete.zaehler:display',
  zaehlerEdit: 'miete.zaehler:edit',
  /** nur Zählerstände erfassen (Handy/QR-Code), z. B. Hausmeister – eigenes Objekt, damit es nicht „Zähler anzeigen“ voraussetzt */
  ablesungEdit: 'miete.ablesung:edit',
  abrechnungDisplay: 'miete.abrechnung:display',
  abrechnungEdit: 'miete.abrechnung:edit',
  stammDisplay: 'miete.stammdaten:display',
  stammEdit: 'miete.stammdaten:edit',
  versorgungDisplay: PV.display,
  versorgungEdit: PV.edit,
  pvDisplay: 'miete.pv:display',
  pvEdit: 'miete.pv:edit',
};

const A = 'Vermietung';
const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum JJJJ-MM-TT');
const datumOpt = datum.nullish().or(z.literal('')).transform((v) => v || null);
const betrag = z.coerce.number().finite().transform((v) => r2(v));
const idParam = z.object({ id: z.coerce.number().int().positive() });
const jahrQuery = z.object({ jahr: z.coerce.number().int().min(2000).max(2100).default(new Date().getFullYear()) });
const grund = z.object({ reason: z.string().trim().min(1, 'Begründung ist Pflicht') });
/** Vermietung: Ablesung oder Schätzung; ein Stand je Zähler und Tag; ein getauschter Zähler wird neu angelegt */
const ABLESUNG_ARTEN = ['ABLESUNG', 'SCHAETZUNG'] as const;
const PRUEF_OPTIONEN: PruefOptionen = { eineJeTag: true, wechselText: 'Wurde der Zähler getauscht? Dann einen neuen Zähler anlegen und den alten ausblenden.' };
/** Handy-Seite zum Erfassen (Inhalt der QR-Codes) */
export const ERFASSEN_SEITE = '/miete/zaehler/erfassen';
const benutzer = (req: { user: { displayName: string; username: string } | null }) => req.user?.displayName || req.user?.username || 'Portal';

async function nichtVerwendet(frage: Promise<{ n: number }[]>, text: string) {
  const [{ n }] = await frage;
  if (n > 0) throw new BusinessError(text);
}

/** offene Punkte der Vermietung über alle Häuser des Benutzers – für die Startseite und die Übersicht der Vermietung */
async function mieteAufgaben(req: FastifyRequest): Promise<Aufgabe[]> {
  const out: Aufgabe[] = await hinweisAufgaben(req, 'miete');
  const heute = tagHeute();
  const jahr = +heute.slice(0, 4);
  // je Haus; bei mehreren Häusern steht der Name im Titel, der Pfad wählt das Haus (?haus=)
  const haeuser = await haeuserFuer(req);
  const bereich = await bereichVon(req);
  for (const h of haeuser) {
  // auf Wohnungen beschränkt: nur die fehlenden Ablesungen der eigenen Zähler (Miete, Abrechnung, Verträge sind Sache des Vermieters)
  const w = bereich?.get(h.id) ?? null;
  const name = haeuser.length > 1 ? ` – ${h.bezeichnung}` : '';
  const q = haeuser.length > 1 ? `?haus=${h.id}` : '';
  const o = h.id;
  if (!w && h.nutzung === 'vermietet' && can(req, P.zahlungenDisplay)) {
    // Monat gilt nach dem 5. Werktag als fällig – vereinfacht: ab dem 6. des Monats
    const [{ offen }, vertraege] = await Promise.all([uebersicht(o, jahr), vertraegeLesen(o)]);
    for (const o of offen) {
      const s = sollMonat(vertraege.find((v) => v.id === o.vertrag_id)!, monatsErster(heute));
      // der laufende Monat zählt erst ab dem 6. als fällig
      const faellig = heute.slice(8) >= '06' ? o.offen : o.offen - Math.max(0, s.miete + s.nk - o.istMonat);
      if (faellig > 0.005) {
        out.push({ key: `MIETE_OFFEN:${o.vertrag_id}`, bereich: A, icon: 'lead', state: 'Critical', titel: `Miete offen: ${o.name} (${o.einheit})`,
          text: `Seit Jahresbeginn sind ${r2(faellig).toLocaleString('de-DE', { minimumFractionDigits: 2 })} € offen.`, datum: heute, pfad: `/miete/einnahmen${q}`, betrag: r2(faellig),
          // Datum ist „heute“ – neu ist der Eintrag erst, wenn sich der offene Betrag ändert (#646)
          stand: String(r2(faellig)) });
      }
    }
  }
  if (!w && h.nutzung === 'vermietet' && can(req, P.abrechnungDisplay)) {
    const vorjahr = jahr - 1;
    const zr = await zeitraumLesen(o, vorjahr);
    const [{ n }] = await sql`select count(*)::int as n from miete.vertraege v
                                where v.beginn <= ${zr.bis} and (v.ende is null or v.ende >= ${zr.von})
                                  and exists (select 1 from miete.einheiten e where e.id = v.einheit_id and e.objekt_id = ${o})
                                  and not exists (select 1 from miete.einheiten e where e.id = v.einheit_id and e.eigennutzung)
                                  and not exists (select 1 from miete.abrechnungen a where a.jahr = ${vorjahr} and a.vertrag_id = v.id)`;
    if (n > 0) {
      const frist = abrechnungsFrist(zr.bis);
      const knapp = heute >= `${jahr}-10-01`;
      out.push({ key: o === 1 ? `MIETE_ABRECHNUNG:${vorjahr}` : `MIETE_ABRECHNUNG:${o}:${vorjahr}`, bereich: A, icon: 'receipt', state: knapp ? 'Negative' : 'Information',
        titel: `Nebenkostenabrechnung ${vorjahr} erstellen${name}`, text: `${n} Mietverhältnis(se) noch nicht abgerechnet – Frist bis ${frist.slice(8)}.${frist.slice(5, 7)}.${frist.slice(0, 4)} (§ 556 Abs. 3 BGB).`,
        datum: `${jahr}-01-01`, pfad: `/miete/abrechnung${q}` });
    }
  }
  if (can(req, P.zaehlerDisplay) && heute <= `${jahr}-02-28`) {
    // Zum Jahreswechsel braucht die Abrechnung eine Ablesung je Zähler (bis zwei Wochen um den 31.12.)
    for (const z of (await zaehlerLesen(o)).filter((x) => x.aktiv && zaehlerSichtbar(w, x.einheit_id))) {
      const nah = z.ablesungen.some((a) => a.datum >= `${jahr - 1}-12-17` && a.datum <= `${jahr}-01-14`);
      if (!nah && standAm(z.ablesungen, `${jahr - 1}-12-31`) === null) {
        out.push({ key: `MIETE_ABLESUNG:${z.id}`, bereich: A, icon: 'measure', state: 'Information', titel: `Zählerstand zum Jahreswechsel: ${z.bezeichnung}${name}`,
          text: h.nutzung === 'vermietet' ? 'Für die Abrechnung fehlt eine Ablesung um den 31.12.' : 'Für den Jahresverbrauch fehlt eine Ablesung um den 31.12.',
          datum: `${jahr}-01-01`, pfad: `/miete/zaehler${q}` });
      }
    }
  }
  if (!w && h.nutzung === 'vermietet' && can(req, P.zahlungenEdit)) {
    // automatisch gebuchte Mieten des Vorjahres einmal bestätigen: Die Abrechnung zählt nur echte Vorauszahlungen
    const [{ n }] = await sql`select count(*)::int as n from miete.zahlungen z join miete.vertraege v on v.id = z.vertrag_id join miete.einheiten e on e.id = v.einheit_id
                               where e.objekt_id = ${o} and z.angenommen and z.monat < ${`${jahr}-01-01`}`;
    if (n > 0) {
      out.push({ key: `MIETE_ANGENOMMEN:${o}`, bereich: A, icon: 'accept', state: 'Information', titel: `Mieten ${jahr - 1} bestätigen${name}`,
        text: `${n} automatisch gebuchte Eingänge sind noch nicht bestätigt – nötig vor der Nebenkostenabrechnung.`, datum: `${jahr}-01-01`,
        pfad: `/miete/einnahmen?jahr=${jahr - 1}${haeuser.length > 1 ? `&haus=${o}` : ''}` });
    }
  }
  if (!w && can(req, P.kostenEdit)) {
    const [{ n, fehler }] = await sql`select count(*) filter (where kosten_id is null)::int as n, count(*) filter (where kosten_id is not null)::int as fehler
                                        from miete.eingang where objekt_id = ${o} and inhalt is not null and (kosten_id is null or ${sql.unsafe(ABLAGE_FREI)})`;
    if (n + fehler > 0) {
      out.push({ key: `MIETE_EINGANG:${o}`, bereich: A, icon: 'inbox', state: fehler ? 'Critical' : 'Information', titel: n ? `${n} ${n === 1 ? 'Beleg' : 'Belege'} bestätigen${name}` : `Ablage in Paperless prüfen${name}`,
        text: fehler ? `${fehler} gebuchte ${fehler === 1 ? 'Beleg ist' : 'Belege sind'} noch nicht in Paperless.` : 'Das Portal hat sie gelesen. Prüfe den Vorschlag und buche ihn.', datum: heute, pfad: '/miete/uebersicht' });
    }
  }
  if (!w) out.push(...await versorgungAufgaben(req, o, name, q), ...await dauerkostenAufgaben(req, h, name, haeuser.length > 1 ? `&haus=${o}` : ''));
  }
  return out;
}

const mod: ServerModule = {
  id: 'miete',
  name: 'Vermietung',
  migrationsDir: path.join(APP_ROOT, 'modules', 'miete', 'server', 'migrations'),
  // Baum der Tabellenansicht (#641): Bereich und App wie in der Rollenpflege
  tabellenBereiche: [
    { bereich: 'Vermietung', app: 'Haus und Mieter', tabellen: ['objekt', 'einheiten', 'vertraege', 'konditionen'] },
    { bereich: 'Vermietung', app: 'Laufende Kosten', tabellen: ['kosten*', 'dauerkosten*', 'eingang'] },
    { bereich: 'Vermietung', app: 'Mieteinnahmen', tabellen: ['zahlungen', 'zahlung_fehlt'] },
    { bereich: 'Vermietung', app: 'Nebenkostenabrechnung', tabellen: ['abrechnung*'] },
    { bereich: 'Vermietung', app: 'Zähler', tabellen: ['zaehler', 'ablesungen', 'shelly*'] },
    { bereich: 'Vermietung', app: 'Versorgungsverträge', tabellen: ['versorgung*'] },
  ],
  paperlessKontexte: MIETE_KONTEXTE,
  verbindungen: [MIETE_PAPERLESS],
  // Claude-Verbrauch: Job „Claude-Verbrauch abrufen“ nur mit der Funktion „Täglicher Abruf“
  kiAbrufAktiv: () => funktionAktiv('miete.kiverbrauch.abruf'),
  permissions: [
    { area: 'Vermietung', app: 'Übersicht', id: P.uebersicht, text: 'Monatsübersicht anzeigen: Mieteinnahmen (Kaltmiete und Abschläge) gegen laufende Kosten, offene Mieten' },
    { area: 'Vermietung', app: 'Mieteinnahmen', id: P.zahlungenDisplay, text: 'Mieteingänge anzeigen' },
    { area: 'Vermietung', app: 'Mieteinnahmen', id: P.zahlungenEdit, text: 'Mieteingänge erfassen, aufteilen (Kaltmiete/Nebenkosten) und löschen', requires: [P.zahlungenDisplay] },
    { area: 'Vermietung', app: 'Laufende Kosten', id: P.kostenDisplay, text: 'Laufende Kosten und Belege (Paperless) anzeigen' },
    { area: 'Vermietung', app: 'Laufende Kosten', id: P.kostenEdit, text: 'Kosten erfassen und ändern, Belege mit Paperless verknüpfen und hochladen', requires: [P.kostenDisplay] },
    { area: 'Vermietung', app: 'Zähler', id: P.zaehlerDisplay, text: 'Zähler und Ablesungen anzeigen' },
    { area: 'Vermietung', app: 'Zähler', id: P.zaehlerEdit, text: 'Zähler anlegen, ändern und löschen; Zählerstände erfassen, ändern, löschen und importieren; Shelly-Stromzähler einrichten', requires: [P.zaehlerDisplay, P.ablesungEdit] },
    { area: 'Vermietung', app: 'Zähler', id: P.ablesungEdit, text: 'Nur Zählerstände erfassen (am Handy per QR-Code oder über die Kachel „Zählerstand erfassen“), z. B. für einen Hausmeister: sieht je Zähler nur den letzten Stand, kann nichts ändern oder löschen und sieht keine Verträge oder Kosten' },
    { area: 'Vermietung', app: 'Versorgungsverträge', id: P.versorgungDisplay, text: 'Versorgungsverträge (Strom, Wärmepumpe) anzeigen: Fristen, Kosten je Jahr, Verbrauch der letzten zwölf Monate, Hochrechnung und Tarifvergleich' },
    { area: 'Vermietung', app: 'Versorgungsverträge', id: P.versorgungEdit, text: 'Versorgungsverträge und Preise pflegen, aus Auftragsbestätigungen vorbelegen, Anlagen in Paperless ablegen und verknüpfen', requires: [P.versorgungDisplay] },
    { area: 'Vermietung', app: 'Balkonkraftwerk', id: P.pvDisplay, text: 'Balkonkraftwerk anzeigen: Erzeugung, Eigenverbrauch, Deckung, Ersparnis je Jahr, Monat und Tag' },
    { area: 'Vermietung', app: 'Balkonkraftwerk', id: P.pvEdit, text: 'Tageswerte der Anker-App (Energiedetails, CSV/ZIP) importieren', requires: [P.pvDisplay] },
    { area: 'Vermietung', app: 'Nebenkostenabrechnung', id: P.abrechnungDisplay, text: 'Nebenkostenabrechnung berechnen und ansehen (Verteilung auf die Parteien)' },
    { area: 'Vermietung', app: 'Nebenkostenabrechnung', id: P.abrechnungEdit, text: 'Abrechnungszeitraum (Start- und Enddatum) festlegen, Abrechnung festschreiben, wieder öffnen, als PDF erzeugen und in Paperless ablegen', requires: [P.abrechnungDisplay] },
    { area: 'Vermietung', app: 'Haus und Mieter', id: P.stammDisplay, text: 'Haus, Wohnungen, Mietverhältnisse und Kostenarten anzeigen' },
    { area: 'Vermietung', app: 'Haus und Mieter', id: P.stammEdit, text: 'Haus, Wohnungen, Mietverhältnisse (Miete und Abschlag) und Kostenarten (Verteilerschlüssel) pflegen', requires: [P.stammDisplay] },
    { area: 'Einstellungen', app: 'Claude-Verbrauch', id: 'miete.kiverbrauch:display', text: 'Claude-Verbrauch der Vermietung ansehen: verbrauchte Tokens je API-Schlüssel, Modell und Tag (Administration → Einstellungen → Vermietung)' },
    { area: 'Einstellungen', app: 'Claude-Verbrauch', id: 'miete.kiverbrauch:edit', text: 'Claude-Verbrauch der Vermietung: Admin-Schlüssel von Anthropic und OpenAI und Auswahl der API-Schlüssel pflegen, Verbrauch jetzt abrufen' },
  ],
  // Einzelne abschaltbare Funktionen (Administration → Einstellungen → Funktionen)
  funktionen: [
    {
      id: 'miete.kiverbrauch.abruf', app: 'Claude-Verbrauch', text: 'Täglicher Abruf',
      beschreibung: 'Der Job „Claude-Verbrauch abrufen“ holt den Verbrauch der Vermietung jede Nacht von Anthropic und, wenn eingerichtet, die Kosten von OpenAI. Abgeschaltet nur noch von Hand („Jetzt abrufen“).',
      hinweis: 'Den ganzen Claude-Verbrauch der Vermietung schaltet die App „Claude-Verbrauch“ ab.',
    },
  ],
  auditObjects: [
    { type: 'MIETOBJEKT', text: 'Haus (Vermietung)', permission: P.stammDisplay },
    { type: 'MIETEINHEIT', text: 'Wohnung', permission: P.stammDisplay },
    { type: 'MIETVERTRAG', text: 'Mietverhältnis', permission: P.stammDisplay },
    { type: 'MIETZAHLUNG', text: 'Mieteingang', permission: P.zahlungenDisplay },
    { type: 'KOSTENART', text: 'Kostenart (Vermietung)', permission: P.stammDisplay },
    { type: 'MIETKOSTEN', text: 'Laufende Kosten (Vermietung)', permission: P.kostenDisplay },
    { type: 'ZAEHLER', text: 'Zähler', permission: P.zaehlerDisplay },
    { type: 'NKABRECHNUNG', text: 'Nebenkostenabrechnung', permission: P.abrechnungDisplay },
    { type: 'NKZEITRAUM', text: 'Abrechnungszeitraum (Nebenkosten)', permission: P.abrechnungDisplay },
    { type: 'DAUERKOSTEN', text: 'Wiederkehrende Kosten (Vermietung)', permission: P.kostenDisplay },
    { type: 'BELEGEINGANG', text: 'Beleg im Eingang (Vermietung)', permission: P.kostenDisplay },
    { type: 'VERSORGUNG', text: 'Versorgungsvertrag', permission: P.versorgungDisplay },
    { type: 'MIETZUGRIFF', text: 'Zugriff auf Haus bzw. Wohnung (Vermietung)', permission: P.stammEdit },
  ],
  jobs: [...MIETE_AUTO_JOBS, ...ABLESUNG_JOBS, ...PV_ANKER_JOBS, ...SHELLY_JOBS],
  pushArten: [...ABLESUNG_PUSH, ...MIETE_AUTO_PUSH],

  // Arbeitsvorrat: offene Mieten, fällige Abrechnung, fehlende Ablesung zum Jahreswechsel
  arbeitsvorrat: mieteAufgaben,

  routes(app) {
    // Zugriff je Haus bzw. Wohnung (miete.zugriff) – vor allen Routen, auch denen der Versorgungsverträge
    app.addHook('preHandler', zugriffPruefen(hausVon));
    versorgungRoutes(app);
    pvRoutes(app);
    pvAnkerRoutes(app);
    shellyRoutes(app);
    dauerkostenRoutes(app);
    cockpitRoutes(app, mieteAufgaben);
    // ------------------------------------------------------------------ Haus und Mieter
    // Häuser (20.12.2026): vermietet oder selbst bewohnt (nur Dokumentation von Verträgen und Verbräuchen)
    const hausBody = z.object({
      bezeichnung: z.string().trim().min(1).max(200), nutzung: z.enum(['vermietet', 'eigen']).default('vermietet'),
      strasse: opt(200), plz: opt(10), ort: opt(100), vermieter: opt(200),
      vermieter_anschrift: opt(500), iban: opt(40), paperless_tag: z.string().trim().max(100).default(''), sort: z.coerce.number().int().default(0),
    });
    app.get('/haeuser', { preHandler: requireAuth() }, async (req) => {
      if (!Object.values(P).some((p) => can(req, p))) throw new BusinessError('Keine Berechtigung.', 403);
      const hs = await haeuserFuer(req);
      // Bankverbindung und Anschrift des Vermieters nur für die Stammdaten
      return can(req, P.stammDisplay) ? hs : hs.map((h) => ({ id: h.id, bezeichnung: h.bezeichnung, nutzung: h.nutzung, sort: h.sort }));
    });
    app.post('/haeuser', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      const b = hausBody.parse(req.body);
      const vorlage = (await haeuserLesen())[0]?.id ?? null;
      return change(req, async (tx) => {
        const [h] = await tx`insert into miete.objekt ${tx({ ...b, paperless_tag: b.paperless_tag || b.bezeichnung })} returning id`;
        // Kostenarten des ersten Hauses als Vorlage (ohne Zähler, Anteile und Wohnungsbezug – die gehören zum Haus)
        if (vorlage) {
          await tx`insert into miete.kostenarten (objekt_id, bezeichnung, umlagefaehig, schluessel, grundanteil, gemeinsam_schluessel, p35a, sort, aktiv)
                   select ${h.id}, bezeichnung, umlagefaehig, case when schluessel in ('verbrauch', 'anteil', 'direkt') then 'flaeche' else schluessel end,
                          0, gemeinsam_schluessel, p35a, sort, aktiv
                     from miete.kostenarten where objekt_id = ${vorlage}`;
        }
        return { id: h.id as number };
      });
    });
    app.delete('/haeuser/:id', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const { reason } = grund.parse(req.body ?? {});
      if ((await haeuserLesen()).length <= 1) throw new BusinessError('Das letzte Haus bleibt stehen.');
      await nichtVerwendet(sql`select (select count(*) from miete.einheiten where objekt_id = ${id}) + (select count(*) from miete.zaehler where objekt_id = ${id})
                                      + (select count(*) from miete.kosten where objekt_id = ${id}) + (select count(*) from miete.zugriff where objekt_id = ${id})
                                      + (select count(*) from miete.dauerkosten where objekt_id = ${id})
                                      + (select count(*) from miete.eingang where objekt_id = ${id}) as n` as any,
      'Zum Haus gibt es Wohnungen, Zähler, Kosten oder Zugriffe von Benutzern – es kann nicht gelöscht werden.');
      await change(req, async (tx) => {
        await tx`delete from miete.kostenarten where objekt_id = ${id}`;
        await tx`delete from miete.abrechnungszeitraeume where objekt_id = ${id}`;
        await tx`delete from miete.objekt where id = ${id}`;
      }, { action: 'LOESCHEN', reason });
      return { ok: true };
    });
    app.get('/objekt', { preHandler: requireAuth(P.stammDisplay) }, async (req) => hausVon(req));
    app.put('/objekt', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      const o = await hausId(req);
      const b = hausBody.parse(req.body);
      if (b.nutzung === 'eigen') {
        await nichtVerwendet(sql`select count(*)::int as n from miete.vertraege v join miete.einheiten e on e.id = v.einheit_id where e.objekt_id = ${o}` as any,
          'Das Haus hat Mietverhältnisse – es kann nicht auf „selbst bewohnt“ gestellt werden.');
      }
      await change(req, (tx) => tx`update miete.objekt set ${tx(b)} where id = ${o}`);
      return { ok: true };
    });

    // Zugriff je Haus bzw. Wohnung (miete.zugriff, siehe zugriff.ts): eigener Stand für die Oberfläche, Pflege unter Haus und Mieter
    app.get('/zugriff/ich', { preHandler: requireAuth() }, async (req) => {
      const b = await bereichVon(req);
      const w = b ? await wohnungen(req, await hausId(req)) : null;
      return { eingeschraenkt: !!b, ganzesHaus: !w, einheiten: [...(w ?? [])] };
    });
    /** Rolle, deren Benutzer unter „Benutzer berechtigen“ zur Auswahl stehen */
    const ROLLE_MIETER = 'MIETER';
    /** pflegen darf nur, wer Haus und Mieter pflegt und selbst nicht beschränkt ist */
    const zugriffPflege = async (req: Parameters<typeof can>[0]) => {
      if (await bereichVon(req as never)) throw new BusinessError('Den Zugriff pflegen nur Benutzer ohne eigene Beschränkung auf Häuser oder Wohnungen.', 403);
    };
    app.get('/zugriff', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      await zugriffPflege(req);
      const o = await hausId(req);
      const [rows, benutzer, beschraenkt] = await Promise.all([
        sql`select z.user_id::text as user_id, z.einheit_id, u.display_name as name, u.username, u.active
              from miete.zugriff z join core.users u on u.id = z.user_id where z.objekt_id = ${o} order by u.display_name`,
        // zur Auswahl stehen nur Benutzer mit der Rolle Mieter (25.12.2026, Torsten); wer schon eingetragen ist, bleibt änderbar
        sql`select u.id::text as id, u.display_name as name, u.username from core.users u
              where (u.active and exists (select 1 from core.user_roles ur where ur.user_id = u.id and ur.role_id = ${ROLLE_MIETER}))
                 or exists (select 1 from miete.zugriff z where z.user_id = u.id and z.objekt_id = ${o})
              order by u.display_name`,
        sql`select distinct user_id::text as user_id from miete.zugriff`,
      ]);
      const je = new Map<string, { user_id: string; name: string; username: string; aktiv: boolean; ganzesHaus: boolean; einheiten: number[] }>();
      for (const r of rows) {
        const e = je.get(r.user_id) ?? je.set(r.user_id, { user_id: r.user_id, name: r.name, username: r.username, aktiv: r.active, ganzesHaus: false, einheiten: [] }).get(r.user_id)!;
        if (r.einheit_id == null) e.ganzesHaus = true; else e.einheiten.push(r.einheit_id);
      }
      const b = new Set(beschraenkt.map((x) => x.user_id as string));
      return { eintraege: [...je.values()], benutzer: benutzer.map((u) => ({ ...u, beschraenkt: b.has(u.id as string) })) };
    });
    app.put('/zugriff/:userId', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      await zugriffPflege(req);
      const { userId } = z.object({ userId: z.string().uuid('Benutzer ungültig') }).parse(req.params);
      const b = z.object({ ganzesHaus: z.boolean().default(false), einheiten: z.array(z.coerce.number().int().positive()).max(100).default([]) }).parse(req.body);
      if (userId === req.user?.id) throw new BusinessError('Den eigenen Zugriff kann man nicht beschränken – sonst sähe man die übrigen Häuser nicht mehr.');
      const o = await hausId(req);
      const [u] = await sql`select display_name from core.users where id = ${userId}`;
      if (!u) throw new BusinessError('Benutzer nicht gefunden.', 404);
      for (const e of b.einheiten) await imHaus('einheiten', e, o);
      await change(req, async (tx) => {
        await tx`delete from miete.zugriff where user_id = ${userId} and objekt_id = ${o}`;
        if (b.ganzesHaus) await tx`insert into miete.zugriff (user_id, objekt_id) values (${userId}, ${o})`;
        else for (const e of new Set(b.einheiten)) await tx`insert into miete.zugriff (user_id, objekt_id, einheit_id) values (${userId}, ${o}, ${e})`;
        // ohne jeden Eintrag wäre der Benutzer wieder unbeschränkt – das nie still, sondern über die Rolle
        const [{ n }] = await tx`select count(*)::int as n from miete.zugriff where user_id = ${userId}`;
        if (!n) throw new BusinessError(`Das ist der letzte Zugriff von ${u.display_name} – ohne Eintrag sähe er alle Häuser. Um ihm die Vermietung ganz zu nehmen, die Rolle entziehen.`);
      });
      const text = b.ganzesHaus ? `${u.display_name} darf auf das ganze Haus zugreifen.`
        : b.einheiten.length ? `${u.display_name} ist in diesem Haus auf ${b.einheiten.length === 1 ? 'eine Wohnung' : `${b.einheiten.length} Wohnungen`} beschränkt.`
          : `${u.display_name} hat keinen Zugriff mehr auf dieses Haus.`;
      return { text };
    });

    const einheitBody = z.object({
      kuerzel: z.string().trim().min(1).max(20), bezeichnung: z.string().trim().min(1).max(200),
      flaeche: z.coerce.number().min(0), personen: z.coerce.number().min(0), eigennutzung: z.boolean().default(false), sort: z.coerce.number().int().default(0),
    });
    app.get('/einheiten', { preHandler: requireAuth() }, async (req) => {
      if (![P.stammDisplay, P.zahlungenDisplay, P.kostenDisplay, P.zaehlerDisplay, P.abrechnungDisplay].some((p) => can(req, p))) throw new BusinessError('Keine Berechtigung.', 403);
      const o = await hausId(req);
      const w = await wohnungen(req, o);
      return (await einheitenLesen(o)).filter((e) => !w || w.has(e.id));
    });
    app.post('/einheiten', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      const b = einheitBody.parse(req.body);
      const o = await hausId(req);
      return change(req, async (tx) => (await tx`insert into miete.einheiten ${tx({ ...b, objekt_id: o })} returning id`)[0]);
    });
    app.put('/einheiten/:id', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const b = einheitBody.parse(req.body);
      await imHaus('einheiten', id, await hausId(req));
      await change(req, (tx) => tx`update miete.einheiten set ${tx(b)} where id = ${id}`);
      return { ok: true };
    });
    app.delete('/einheiten/:id', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const { reason } = grund.parse(req.body ?? {});
      await nichtVerwendet(sql`select (select count(*) from miete.vertraege where einheit_id = ${id}) + (select count(*) from miete.zaehler where einheit_id = ${id})
                                      + (select count(*) from miete.kosten where einheit_id = ${id}) + (select count(*) from miete.zugriff where einheit_id = ${id}) as n` as any,
      'Die Wohnung hat Mietverhältnisse, Zähler, Kosten oder Zugriffe von Benutzern (Haus und Mieter → Zugriff) – sie kann nicht gelöscht werden.');
      await change(req, (tx) => tx`delete from miete.einheiten where id = ${id}`, { action: 'LOESCHEN', reason });
      return { ok: true };
    });

    const vertragBody = z.object({
      einheit_id: z.coerce.number().int().positive(), name: z.string().trim().min(1).max(200), email: opt(200), telefon: opt(50), anschrift: opt(500),
      beginn: datum, ende: datumOpt, personen: z.coerce.number().min(0), notiz: opt(5000),
    }).refine((v) => !v.ende || v.ende >= v.beginn, { message: 'Das Ende liegt vor dem Beginn.', path: ['ende'] });
    const konditionBody = z.object({ gueltig_ab: datum, kaltmiete: betrag.pipe(z.number().min(0)), nk_abschlag: betrag.pipe(z.number().min(0)) });

    /** erster Monat der automatischen Buchung; fehlt die Angabe, bleibt sie beim Ändern unverändert */
    const autoAb = z.object({ auto_ab: datum.transform(monatsErster).nullish() });
    /** nach geänderter Miete oder geändertem Zeitraum: angenommene Eingänge folgen dem neuen Soll */
    const annahmenNachziehen = async (req: FastifyRequest, vertragId: number) => {
      const v = (await vertraegeLesen(await vertragHaus(vertragId))).filter((x) => x.id === vertragId);
      await change(req, (tx) => annahmenAbgleichen(tx, v));
    };
    app.get('/vertraege', { preHandler: requireAuth() }, async (req) => {
      if (![P.stammDisplay, P.zahlungenDisplay, P.abrechnungDisplay].some((p) => can(req, p))) throw new BusinessError('Keine Berechtigung.', 403);
      const o = await hausId(req);
      const w = await wohnungen(req, o);
      return (await vertraegeLesen(o)).filter((v) => !w || w.has(v.einheit_id));
    });
    app.post('/vertraege', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      const { kondition, ...rest } = z.object({ kondition: konditionBody.omit({ gueltig_ab: true }) }).passthrough().parse(req.body);
      const b = vertragBody.parse(rest);
      const { auto_ab } = autoAb.parse(req.body);
      // Vorgabe: automatisch ab dem laufenden Monat bzw. dem Mietbeginn – Vergangenes wird nie angenommen
      const ab = auto_ab === undefined ? [monatsErster(tagHeute()), monatsErster(b.beginn)].sort()[1] : auto_ab;
      const h = await hausVon(req);
      nurVermietet(h, 'Mietverhältnisse');
      await imHaus('einheiten', b.einheit_id, h.id);
      return change(req, async (tx) => {
        const [{ n }] = await tx`select core.next_number('MIETVERTRAG') as n`;
        const nummer = 'MV' + String(n).padStart(4, '0');
        const [v] = await tx`insert into miete.vertraege ${tx({ ...b, nummer, auto_ab: ab })} returning id, nummer`;
        await tx`insert into miete.konditionen (vertrag_id, gueltig_ab, kaltmiete, nk_abschlag) values (${v.id}, ${b.beginn}, ${kondition.kaltmiete}, ${kondition.nk_abschlag})`;
        return v;
      });
    });
    app.put('/vertraege/:id', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const b = vertragBody.parse(req.body);
      await imHaus('einheiten', b.einheit_id, await hausId(req));
      const { auto_ab } = autoAb.parse(req.body);
      await change(req, async (tx) => {
        const r = await tx`update miete.vertraege set ${tx(auto_ab === undefined ? b : { ...b, auto_ab })} where id = ${id}`;
        if (r.count === 0) throw new BusinessError('Mietverhältnis nicht gefunden.', 404);
      });
      await annahmenNachziehen(req, id);
      return { ok: true };
    });
    app.delete('/vertraege/:id', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const { reason } = grund.parse(req.body ?? {});
      await nichtVerwendet(sql`select (select count(*) from miete.zahlungen where vertrag_id = ${id} and not angenommen) + (select count(*) from miete.abrechnungen where vertrag_id = ${id}) as n` as any,
        'Zum Mietverhältnis gibt es Mieteingänge oder Abrechnungen – stattdessen ein Ende eintragen.');
      await change(req, async (tx) => {
        await tx`delete from miete.zahlungen where vertrag_id = ${id} and angenommen`; // nur angenommen, nie tatsächlich eingegangen
        await tx`delete from miete.vertraege where id = ${id}`;
      }, { action: 'LOESCHEN', reason });
      return { ok: true };
    });
    app.post('/vertraege/:id/konditionen', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const b = konditionBody.parse(req.body);
      await change(req, (tx) => tx`insert into miete.konditionen (vertrag_id, gueltig_ab, kaltmiete, nk_abschlag) values (${id}, ${b.gueltig_ab}, ${b.kaltmiete}, ${b.nk_abschlag})
                                   on conflict (vertrag_id, gueltig_ab) do update set kaltmiete = excluded.kaltmiete, nk_abschlag = excluded.nk_abschlag`);
      await annahmenNachziehen(req, id);
      return { ok: true };
    });
    app.delete('/konditionen/:id', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const vertragId = await change(req, async (tx) => {
        const [k] = await tx`select vertrag_id from miete.konditionen where id = ${id}`;
        if (!k) throw new BusinessError('Kondition nicht gefunden.', 404);
        const [{ n }] = await tx`select count(*)::int as n from miete.konditionen where vertrag_id = ${k.vertrag_id}`;
        if (n <= 1) throw new BusinessError('Die letzte Kondition eines Mietverhältnisses bleibt stehen – ändern statt löschen.');
        await tx`delete from miete.konditionen where id = ${id}`;
        return k.vertrag_id as number;
      });
      await annahmenNachziehen(req, vertragId);
      return { ok: true };
    });

    const kostenartBody = z.object({
      bezeichnung: z.string().trim().min(1).max(200), umlagefaehig: z.boolean(),
      schluessel: z.enum(['flaeche', 'personen', 'einheiten', 'anteil', 'verbrauch', 'direkt']),
      zaehler_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null), grundanteil: z.coerce.number().min(0).max(100).default(0),
      rest_einheit_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
      gemeinsam_schluessel: z.enum(['flaeche', 'personen', 'einheiten']).default('flaeche'),
      anteile: z.record(z.string(), z.coerce.number().min(0).max(100)).default({}), p35a: z.boolean().default(false), sort: z.coerce.number().int().default(0), aktiv: z.boolean().default(true),
    }).refine((k) => k.schluessel !== 'verbrauch' || k.zaehler_id, { message: 'Für „Verbrauch“ den Hauptzähler wählen.', path: ['zaehler_id'] });
    app.get('/kostenarten', { preHandler: requireAuth() }, async (req) => {
      if (![P.stammDisplay, P.kostenDisplay, P.abrechnungDisplay].some((p) => can(req, p))) throw new BusinessError('Keine Berechtigung.', 403);
      return kostenartenLesen(await hausId(req));
    });
    const kostenartPruefen = async (b: z.infer<typeof kostenartBody>, o: number) => {
      await imHaus('zaehler', b.zaehler_id, o);
      await imHaus('einheiten', b.rest_einheit_id, o);
    };
    app.post('/kostenarten', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      const b = kostenartBody.parse(req.body);
      const o = await hausId(req);
      await kostenartPruefen(b, o);
      return change(req, async (tx) => (await tx`insert into miete.kostenarten ${tx({ ...b, objekt_id: o, anteile: tx.json(b.anteile) } as any)} returning id`)[0]);
    });
    app.put('/kostenarten/:id', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const b = kostenartBody.parse(req.body);
      const o = await hausId(req);
      await imHaus('kostenarten', id, o);
      await kostenartPruefen(b, o);
      await change(req, (tx) => tx`update miete.kostenarten set ${tx({ ...b, anteile: tx.json(b.anteile) } as any)} where id = ${id}`);
      return { ok: true };
    });

    // ------------------------------------------------------------------ Mieteinnahmen
    app.get('/zahlungen', { preHandler: requireAuth(P.zahlungenDisplay) }, async (req) => {
      const { jahr } = jahrQuery.parse(req.query);
      const o = await hausId(req);
      const w = await wohnungen(req, o);
      return sql`select z.id, z.vertrag_id, v.nummer, v.name, e.kuerzel as einheit, z.datum::text as datum, z.monat::text as monat,
                        z.betrag::float8 as betrag, z.anteil_miete::float8 as anteil_miete, z.anteil_nk::float8 as anteil_nk, z.notiz, z.angenommen
                   from miete.zahlungen z join miete.vertraege v on v.id = z.vertrag_id join miete.einheiten e on e.id = v.einheit_id
                  where e.objekt_id = ${o} and extract(year from z.monat) = ${jahr}
                    and (${!w} or e.id = any(${[...(w ?? [])]}::int[])) order by z.monat desc, z.datum desc, z.id desc`;
    });
    /** Soll und bereits Gezahltes je Mietverhältnis für einen Monat – Vorbelegung der Erfassung */
    app.get('/soll', { preHandler: requireAuth(P.zahlungenDisplay) }, async (req) => {
      const { monat } = z.object({ monat: datum.transform(monatsErster) }).parse(req.query);
      const ist = await sql`select vertrag_id, coalesce(sum(betrag) filter (where not angenommen), 0)::float8 as betrag, bool_or(angenommen) as angenommen
                              from miete.zahlungen where monat = ${monat} group by vertrag_id`;
      const fehlt = new Set((await sql`select vertrag_id from miete.zahlung_fehlt where monat = ${monat}`).map((r) => r.vertrag_id as number));
      return (await vertraegeLesen(await hausId(req))).map((v) => ({ vertrag_id: v.id, nummer: v.nummer, name: v.name, einheit: v.einheit, ...sollMonat(v, monat), bezahlt: ist.find((x) => x.vertrag_id === v.id)?.betrag ?? 0,
        angenommen: !!ist.find((x) => x.vertrag_id === v.id)?.angenommen,
        /** als fehlend gemeldet – „Monat buchen“ wählt das Mietverhältnis nicht vor */
        fehlt: fehlt.has(v.id) }))
        .filter((x) => x.miete + x.nk > 0);
    });
    const zahlungBody = z.object({
      vertrag_id: z.coerce.number().int().positive(), datum, monat: datum.transform(monatsErster), betrag,
      anteil_miete: betrag.nullish(), anteil_nk: betrag.nullish(), notiz: opt(500),
    });
    /** Anteile: angegeben (Summe muss stimmen) oder nach Soll des Monats vorgeschlagen */
    async function anteile(b: z.infer<typeof zahlungBody>, o: number) {
      await vertragImHaus(b.vertrag_id, o);
      if (b.anteil_miete != null && b.anteil_nk != null) {
        if (Math.abs(b.anteil_miete + b.anteil_nk - b.betrag) > 0.001) throw new BusinessError('Kaltmiete und Nebenkosten ergeben zusammen nicht den Betrag.');
        return { anteil_miete: b.anteil_miete, anteil_nk: b.anteil_nk };
      }
      const v = (await vertraegeLesen(o)).find((x) => x.id === b.vertrag_id);
      if (!v) throw new BusinessError('Mietverhältnis nicht gefunden.', 404);
      const s = sollMonat(v, b.monat);
      const t = aufteilen(b.betrag, s.miete, s.nk);
      return { anteil_miete: t.miete, anteil_nk: t.nk };
    }
    app.post('/zahlungen', { preHandler: requireAuth(P.zahlungenEdit) }, async (req) => {
      const b = zahlungBody.parse(req.body);
      const a = await anteile(b, await hausId(req));
      return change(req, async (tx) => {
        await tx`select id from miete.vertraege where id = ${b.vertrag_id} for update`;
        // Der tatsächliche Eingang ersetzt den angenommenen – sonst zählte der Monat doppelt
        await tx`delete from miete.zahlungen where vertrag_id = ${b.vertrag_id} and monat = ${b.monat} and angenommen`;
        return (await tx`insert into miete.zahlungen (vertrag_id, datum, monat, betrag, anteil_miete, anteil_nk, notiz)
                         values (${b.vertrag_id}, ${b.datum}, ${b.monat}, ${b.betrag}, ${a.anteil_miete}, ${a.anteil_nk}, ${b.notiz}) returning id`)[0];
      });
    });
    /** Monatslauf: für alle gewählten Mietverhältnisse den Eingang in Höhe des Solls erfassen (bereits erfasste bleiben unberührt) */
    app.post('/zahlungen/monat', { preHandler: requireAuth(P.zahlungenEdit) }, async (req) => {
      const b = z.object({ monat: datum.transform(monatsErster), datum, vertrag_ids: z.array(z.coerce.number().int().positive()).min(1) }).parse(req.body);
      const vs = (await vertraegeLesen(await hausId(req))).filter((v) => b.vertrag_ids.includes(v.id));
      return change(req, async (tx) => {
        let n = 0;
        for (const v of vs) {
          await tx`select id from miete.vertraege where id = ${v.id} for update`;
          // automatisch gebucht: Der Monatslauf bestätigt den Eingang
          const best = await tx`update miete.zahlungen set angenommen = false, datum = ${b.datum} where vertrag_id = ${v.id} and monat = ${b.monat} and angenommen`;
          if (best.count) { n++; continue; }
          const [{ da }] = await tx`select count(*)::int as da from miete.zahlungen where vertrag_id = ${v.id} and monat = ${b.monat}`;
          const s = sollMonat(v, b.monat);
          if (da || s.miete + s.nk <= 0) continue;
          await tx`insert into miete.zahlungen (vertrag_id, datum, monat, betrag, anteil_miete, anteil_nk)
                   values (${v.id}, ${b.datum}, ${b.monat}, ${r2(s.miete + s.nk)}, ${s.miete}, ${s.nk})`;
          n++;
        }
        return { erfasst: n };
      });
    });
    app.put('/zahlungen/:id', { preHandler: requireAuth(P.zahlungenEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const b = zahlungBody.parse(req.body);
      const a = await anteile(b, await hausId(req));
      await change(req, async (tx) => {
        await tx`select id from miete.vertraege where id = ${b.vertrag_id} for update`; // nicht gleichzeitig mit dem Job
        const [alt] = await tx`select vertrag_id, monat::text as monat, angenommen from miete.zahlungen where id = ${id} for update`;
        // auf einen anderen Monat oder Mieter umgebucht: eine Annahme dort ersetzen, eine umgebuchte Annahme im bisherigen Monat nicht wiederholen
        if (alt?.angenommen && (alt.vertrag_id !== b.vertrag_id || alt.monat !== b.monat)) await nichtMehrAnnehmen(tx, alt.vertrag_id, alt.monat);
        await tx`delete from miete.zahlungen where vertrag_id = ${b.vertrag_id} and monat = ${b.monat} and angenommen and id <> ${id}`;
        // wer den Eingang ändert, hat ihn geprüft: gilt damit als bestätigt
        const r = await tx`update miete.zahlungen set angenommen = false, vertrag_id = ${b.vertrag_id}, datum = ${b.datum}, monat = ${b.monat}, betrag = ${b.betrag},
                             anteil_miete = ${a.anteil_miete}, anteil_nk = ${a.anteil_nk}, notiz = ${b.notiz} where id = ${id}`;
        if (r.count === 0) throw new BusinessError('Mieteingang nicht gefunden.', 404);
      });
      return { ok: true };
    });
    app.delete('/zahlungen/:id', { preHandler: requireAuth(P.zahlungenEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const { reason } = grund.parse(req.body ?? {});
      await change(req, async (tx) => {
        const [z] = await tx`delete from miete.zahlungen where id = ${id} returning vertrag_id, monat::text as monat`;
        if (z) await nichtMehrAnnehmen(tx, z.vertrag_id, z.monat);
      }, { action: 'LOESCHEN', reason });
      return { ok: true };
    });
    /** Automatisch gebuchte Eingänge bestätigen – auch über Häuser hinweg (Übersicht), nur in Häusern mit vollem Zugriff */
    app.post('/zahlungen/bestaetigen', { preHandler: requireAuth(P.zahlungenEdit) }, async (req) => {
      const { ids } = z.object({ ids: z.array(z.coerce.number().int().positive()).min(1).max(500) }).parse(req.body);
      const hs = (await ganzeHaeuser(req, await haeuserFuer(req))).map((h) => h.id);
      return change(req, async (tx) => {
        const r = await tx`update miete.zahlungen z set angenommen = false from miete.vertraege v join miete.einheiten e on e.id = v.einheit_id
                            where v.id = z.vertrag_id and e.objekt_id = any(${hs}::int[]) and z.angenommen and z.id = any(${ids}::int[])`;
        return { bestaetigt: r.count };
      });
    });
    /** „Zahlung fehlt“: Annahme zurücknehmen; kam nur ein Teil, bleibt dieser als bestätigter Eingang stehen */
    app.post('/zahlungen/:id/fehlt', { preHandler: requireAuth(P.zahlungenEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const b = z.object({ eingegangen: betrag.pipe(z.number().min(0)).default(0), datum: datumOpt }).parse(req.body ?? {});
      await change(req, async (tx) => {
        const [zl] = await tx`select vertrag_id, monat::text as monat, betrag::float8 as betrag, anteil_miete::float8 as miete, anteil_nk::float8 as nk
                                from miete.zahlungen where id = ${id} and angenommen for update`;
        if (!zl) throw new BusinessError('Dieser Eingang ist nicht (mehr) als angenommen gebucht.', 404);
        if (b.eingegangen >= zl.betrag) throw new BusinessError('Der eingegangene Betrag deckt die Miete – dann den Eingang bestätigen.');
        await nichtMehrAnnehmen(tx, zl.vertrag_id, zl.monat);
        if (!b.eingegangen) { await tx`delete from miete.zahlungen where id = ${id}`; return; }
        const t = aufteilen(b.eingegangen, zl.miete, zl.nk);
        await tx`update miete.zahlungen set angenommen = false, betrag = ${b.eingegangen}, anteil_miete = ${t.miete}, anteil_nk = ${t.nk}, datum = ${b.datum ?? tagHeute()} where id = ${id}`;
      });
      return { ok: true };
    });

    // ------------------------------------------------------------------ Laufende Kosten
    const kostenBody = z.object({
      kostenart_id: z.coerce.number().int().positive(), datum, von: datumOpt, bis: datumOpt, betrag,
      lieferant: opt(200), belegnr: opt(100), einheit_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
      paperless_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null), notiz: opt(2000),
      // zugeordnet: ersetzt den berechneten Betrag der wiederkehrenden Kosten; fehlt die Angabe, bleibt die Zuordnung beim Ändern
      dauerkosten_id: z.coerce.number().int().positive().nullish(),
    }).refine((k) => !k.dauerkosten_id || k.von, { message: 'Für die Zuordnung zu wiederkehrenden Kosten fehlt der Leistungszeitraum.', path: ['von'] })
      .refine((k) => !k.von === !k.bis, { message: 'Leistungszeitraum: Beginn und Ende angeben (oder beide leer lassen).', path: ['bis'] })
      .refine((k) => !k.von || !k.bis || k.bis >= k.von, { message: 'Das Ende des Leistungszeitraums liegt vor dem Beginn.', path: ['bis'] });
    app.get('/kosten', { preHandler: requireAuth(P.kostenDisplay) }, async (req) => {
      const { jahr } = jahrQuery.parse(req.query);
      return kostenLesen(await hausId(req), `${jahr}-01-01`, `${jahr}-12-31`);
    });
    const kostenPruefen = async (b: z.infer<typeof kostenBody>, o: number) => {
      await imHaus('kostenarten', b.kostenart_id, o);
      await imHaus('einheiten', b.einheit_id, o);
      await imHaus('dauerkosten', b.dauerkosten_id, o);
    };
    /** Zuordnung prüfen; „zusätzliche Kosten“ nur merken, wenn es zur Kostenart überhaupt wiederkehrende Kosten gibt */
    const zuordnung = async (b: z.infer<typeof kostenBody>, o: number, id: number | null) => {
      const passend = (await dauerkostenLesen(o)).filter((d) => d.kostenart_id === b.kostenart_id || d.id === b.dauerkosten_id);
      const d = passend.find((x) => x.id === b.dauerkosten_id);
      if (d) await belegPruefen(d, [{ id, kostenart_id: b.kostenart_id, von: b.von, bis: b.bis }]);
      return { dauerkosten_id: b.dauerkosten_id ?? null, ...(b.dauerkosten_id === undefined ? {} : { dauerkosten_zusatz: b.dauerkosten_id === null && passend.length > 0 }) };
    };
    /** Kostenposition anlegen; aus dem Belegeingang wird der Beleg in derselben Transaktion verbraucht (nie zweimal gebucht) */
    const kostenAnlegen = async (req: FastifyRequest, b: z.infer<typeof kostenBody>, o: number, eingangId: number | null) => {
      await kostenPruefen(b, o);
      await paperlessIdSetzenPruefen(req, b.paperless_id, null);
      const zu = await zuordnung(b, o, null);
      return change(req, async (tx) => {
        const [k] = await tx`insert into miete.kosten ${tx({ ...b, ...zu, objekt_id: o })} returning id`;
        if (eingangId) {
          const r = await tx`update miete.eingang set kosten_id = ${k.id}, objekt_id = ${o} where id = ${eingangId} and kosten_id is null and inhalt is not null`;
          if (!r.count) throw new BusinessError('Der Beleg ist schon gebucht oder verworfen.');
        }
        return { id: k.id as number };
      });
    };
    eingangRoutes(app, kostenAnlegen);
    app.post('/kosten', { preHandler: requireAuth(P.kostenEdit) }, async (req) => {
      const b = kostenBody.parse(req.body);
      const { eingang_id } = z.object({ eingang_id: z.coerce.number().int().positive().nullish() }).parse(req.body);
      if (eingang_id) await eingangZugriff(req, eingang_id);
      const k = await kostenAnlegen(req, b, await hausId(req), eingang_id ?? null);
      return eingang_id ? { ...k, text: await eingangAblegen(req, eingang_id) } : k;
    });
    app.put('/kosten/:id', { preHandler: requireAuth(P.kostenEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const b = kostenBody.parse(req.body);
      const o = await hausId(req);
      await kostenPruefen(b, o);
      const [bisher] = await sql`select paperless_id, dauerkosten_id, kostenart_id from miete.kosten where id = ${id}`;
      if (b.dauerkosten_id === undefined) b.dauerkosten_id = b.von && bisher?.kostenart_id === b.kostenart_id ? (bisher?.dauerkosten_id as number | null) ?? null : null;
      await paperlessIdSetzenPruefen(req, b.paperless_id, (bisher?.paperless_id as number | null) ?? null);
      const zu = await zuordnung(b, o, id);
      await change(req, async (tx) => {
        const r = await tx`update miete.kosten set ${tx({ ...b, ...zu })} where id = ${id} and objekt_id = ${o}`;
        if (r.count === 0) throw new BusinessError('Kostenposition nicht gefunden.', 404);
      });
      return { ok: true };
    });
    app.delete('/kosten/:id', { preHandler: requireAuth(P.kostenEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const { reason } = grund.parse(req.body ?? {});
      await change(req, async (tx) => {
        // Beleg noch nicht in Paperless: zurück in den Eingang statt mit der Position zu verschwinden
        await tx`update miete.eingang set kosten_id = null, ablage_fehler = null, ablage_seit = null where kosten_id = ${id} and inhalt is not null`;
        await tx`delete from miete.kosten where id = ${id}`;
      }, { action: 'LOESCHEN', reason });
      return { ok: true };
    });
    /** Beleg (Datei als data-URL) nach Paperless hochladen und mit der Kostenposition verknüpfen */
    app.post('/kosten/:id/beleg', { preHandler: requireAuth(P.kostenEdit), bodyLimit: BODY_LIMIT }, async (req) => {
      const { id } = idParam.parse(req.params);
      const b = z.object({ datei: z.string().trim().min(1).max(200), inhalt: z.string().regex(/^data:[^;]+;base64,/, 'Datei fehlt') }).parse(req.body);
      return belegAblegen(req, id, b.datei, b.inhalt.slice(5, b.inhalt.indexOf(';')), Buffer.from(b.inhalt.slice(b.inhalt.indexOf(',') + 1), 'base64'));
    });

    // ------------------------------------------------------------------ Paperless
    const plRecht = (req: Parameters<typeof can>[0]) => {
      if (![P.kostenDisplay, P.abrechnungDisplay, P.versorgungDisplay].some((p) => can(req, p))) throw new BusinessError('Keine Berechtigung.', 403);
    };
    app.get('/paperless/status', { preHandler: requireAuth() }, async (req) => {
      plRecht(req);
      const o = await hausVon(req);
      return { eingerichtet: !!(await paperlessFuer('miete')), tag: o?.paperless_tag ?? '' };
    });
    /**
     * Livesuche im Paperless der Vermietung (20.12.2026, Torsten: „Suche im Kontext“ – nie im TCO-Paperless). Gleiche Antwort
     * wie die Dokumentensuche ({ treffer, hinweis }) für @core/components/PaperlessSuche: in „Laufende Kosten“ und im
     * Anlagen-Rahmen der Versorgungsverträge („Paperless-Dokument verknüpfen“). Ohne Begriff die neuesten Dokumente.
     */
    app.get('/paperless/suche', { preHandler: requireAuth() }, async (req) => {
      plRecht(req);
      await paperlessFreiPruefen(req);
      const { q } = z.object({ q: z.string().trim().max(100).default('') }).parse(req.query);
      const pl = await paperless();
      if (!q) return sicherSuchen(() => neuesteDokumente(pl, [{}]), req.log);
      if (zuKurz(q)) return { treffer: [], hinweis: null };
      return sicherSuchen(() => volltextSuchen(pl, [{}], q, { key: 'miete', bereich: async () => '' }), req.log);
    });
    /** Belege in Paperless mit dem Schlagwort des Hauses, die noch keiner Kostenposition zugeordnet sind */
    app.get('/paperless/eingang', { preHandler: requireAuth(P.kostenDisplay) }, async (req) => {
      const o = await hausVon(req);
      if (!o?.paperless_tag) return { tag: '', dokumente: [] };
      const pl = await paperless();
      const tag = await pl.tag(o.paperless_tag, false);
      if (!tag) return { tag: o.paperless_tag, dokumente: [], hinweis: `Das Schlagwort „${o.paperless_tag}“ gibt es in Paperless nicht.` };
      const docs = await pl.dokumenteErsteSeite({ tags__id__all: String(tag), ordering: '-created' }, 100);
      const verknuepft = new Set((await dokumenteJeHaus()).flatMap((h) => h.dokumente));
      const frei = docs.filter((d) => !verknuepft.has(Number(d.id)));
      return { tag: o.paperless_tag, dokumente: await Promise.all(frei.map((d) => dokumentKurz(pl, d))) };
    });
    app.get('/paperless/:id/datei', { preHandler: requireAuth() }, async (req, reply) => {
      plRecht(req);
      const { id } = idParam.parse(req.params);
      // nur Dokumente, die in der Vermietung verknüpft sind (oder gesucht werden dürfen)
      const [{ n }] = await sql`select (select count(*) from miete.kosten where paperless_id = ${id}) + (select count(*) from miete.abrechnungen where paperless_id = ${id})
                                     + (select count(*) from miete.versorgung_anlagen where paperless_id = ${id}) + (select count(*) from miete.dauerkosten_anlagen where paperless_id = ${id}) as n`;
      // nicht verknüpft: nur, wer im Paperless der Vermietung suchen darf (Vorschau in der Suche)
      if (!Number(n)) {
        if (!can(req, P.kostenDisplay) && !can(req, P.versorgungDisplay)) throw new BusinessError('Dokument ist nicht verknüpft.', 404);
        await paperlessFreiPruefen(req);
      } else {
        // verknüpft: beschränkte Benutzer nur Dokumente ihrer Häuser bzw. Wohnungen (dokumentzugriff.ts)
        await dokumentZugriffPruefen(req, id);
      }
      const d = await (await paperless()).download(id);
      return reply.type(d.contentType).header('content-disposition', `inline; filename="${encodeURIComponent(d.filename)}"`).send(d.data);
    });

    /**
     * Haus-Tags in Paperless anlegen und für alle bisher verknüpften Dokumente nachziehen (Konzept Sicherheit, Abschnitt 4).
     * pruefen = true zeigt nur, was passieren würde. Wiederholbar: setzt nur fehlende Tags. Nur ohne Beschränkung auf Häuser.
     * Zum Schluss: Dokumente im Paperless der Vermietung ohne einen der Haus-Tags (höchstens 100) zur Nacharbeit.
     */
    app.post('/paperless/haus-tags', { preHandler: requireAuth(P.stammEdit) }, async (req) => {
      await paperlessFreiPruefen(req);
      const { pruefen } = z.object({ pruefen: z.boolean().default(true) }).parse(req.body ?? {});
      const pl = await paperless();
      const haeuser = (await dokumenteJeHaus()).filter((h) => hausTagName(h.bezeichnung));
      const vorhanden = new Map((await pl.tags()).map((t) => [t.name, t.id]));
      const ergebnis: { haus: string; tag: string; tagVorhanden: boolean; dokumente: number; ohneTag: number; gesetzt: number; fehler: string[] }[] = [];
      for (const h of haeuser) {
        const name = hausTagName(h.bezeichnung);
        const tagId = vorhanden.get(name) ?? null;
        const ohne: number[] = [];
        const fehler: string[] = [];
        for (const d of h.dokumente) {
          try {
            const doc = await pl.dokument(d);
            if (!tagId || !(doc.tags ?? []).map(Number).includes(tagId)) ohne.push(d);
          } catch (x) { fehler.push(`Dokument ${d}: ${(x as Error).message}`); }
        }
        let gesetzt = 0;
        if (!pruefen) {
          for (const d of ohne) {
            const w = await hausTagSetzen(pl, d, h.objekt_id);
            if (w) fehler.push(`Dokument ${d}: ${w}`); else gesetzt++;
          }
        }
        ergebnis.push({ haus: h.bezeichnung, tag: name, tagVorhanden: !!tagId, dokumente: h.dokumente.length, ohneTag: ohne.length, gesetzt, fehler });
      }
      // Dokumente ohne Haus-Tag (nach dem Lauf): Nacharbeit von Hand
      const ids = (await pl.tags()).filter((t) => haeuser.some((h) => hausTagName(h.bezeichnung) === t.name)).map((t) => t.id);
      const ohneHaus = ids.length
        ? await pl.dokumenteErsteSeite({ tags__id__none: ids.join(','), ordering: '-created' }, 100)
        : await pl.dokumenteErsteSeite({ ordering: '-created' }, 100);
      return {
        pruefen, haeuser: ergebnis,
        ohneHaus: await Promise.all(ohneHaus.map((d) => dokumentKurz(pl, d))),
        text: pruefen
          ? `${ergebnis.reduce((a, h) => a + h.ohneTag, 0)} verknüpfte Dokumente bekämen einen Haus-Tag; ${ergebnis.filter((h) => !h.tagVorhanden).length} Tags würden neu angelegt.`
          : `${ergebnis.reduce((a, h) => a + h.gesetzt, 0)} Haus-Tags gesetzt.`,
      };
    });

    // ------------------------------------------------------------------ Zähler
    const zaehlerBody = z.object({
      bezeichnung: z.string().trim().min(1).max(200), nummer: opt(100), art: z.enum(['strom', 'waerme', 'wasser', 'gas', 'sonstig']), masseinheit: z.string().trim().min(1).max(20).default('kWh'),
      einheit_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null), haupt_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
      aktiv: z.boolean().default(true),
      // Gas: kWh = m³ × Brennwert × Zustandszahl (beide von der Gasrechnung)
      brennwert: z.coerce.number().positive().max(20).nullish().transform((v) => v ?? null),
      zustandszahl: z.coerce.number().positive().max(2).nullish().transform((v) => v ?? null),
    });
    app.get('/zaehler', { preHandler: requireAuth() }, async (req) => {
      if (![P.zaehlerDisplay, P.stammDisplay, P.ablesungEdit].some((p) => can(req, p))) throw new BusinessError('Keine Berechtigung.', 403);
      const o = await hausId(req);
      const w = await wohnungen(req, o);
      const zs = (await zaehlerLesen(o)).filter((z) => zaehlerSichtbar(w, z.einheit_id));
      // Nur-Erfassen (Hausmeister): je Zähler nur der letzte Stand – genug für Rundgang und Prüfung, keine Verbrauchshistorie
      if (![P.zaehlerDisplay, P.stammDisplay].some((p) => can(req, p))) for (const z of zs) z.ablesungen = z.ablesungen.slice(-1);
      return zs;
    });
    const zaehlerPruefen = async (b: z.infer<typeof zaehlerBody>, o: number) => {
      await imHaus('einheiten', b.einheit_id, o);
      await imHaus('zaehler', b.haupt_id, o);
    };
    app.post('/zaehler', { preHandler: requireAuth(P.zaehlerEdit) }, async (req) => {
      const b = zaehlerBody.parse(req.body);
      const o = await hausId(req);
      await zaehlerPruefen(b, o);
      return change(req, async (tx) => (await tx`insert into miete.zaehler ${tx({ ...b, objekt_id: o })} returning id`)[0]);
    });
    app.put('/zaehler/:id', { preHandler: requireAuth(P.zaehlerEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const b = zaehlerBody.parse(req.body);
      const o = await hausId(req);
      await imHaus('zaehler', id, o);
      await zaehlerPruefen(b, o);
      if (b.haupt_id === id) throw new BusinessError('Ein Zähler kann nicht sein eigener Hauptzähler sein.');
      const baum = await sql`select id, haupt_id from miete.zaehler`;
      if (zaehlerKreis(baum as any, id, b.haupt_id)) throw new BusinessError('Ein Zähler kann nicht hinter einem seiner eigenen Unterzähler liegen.');
      await change(req, (tx) => tx`update miete.zaehler set ${tx(b)} where id = ${id}`);
      return { ok: true };
    });
    /**
     * Zähler löschen (20.12.2026): Ablesungen und Versorgungsverträge (mit Preisen und Verknüpfungen) gehen mit, Dokumente
     * bleiben in Paperless. Gesperrt, solange ein Unterzähler dahinter liegt oder eine Kostenart ihn als Hauptzähler nutzt.
     * Festgeschriebene Abrechnungen behalten ihren gespeicherten Stand. Für ausgetauschte Zähler besser „Aktiv“ ausschalten.
     */
    app.delete('/zaehler/:id', { preHandler: requireAuth(P.zaehlerEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const { reason } = grund.parse(req.body ?? {});
      await imHaus('zaehler', id, await hausId(req));
      const unter = await sql`select bezeichnung from miete.zaehler where haupt_id = ${id} order by bezeichnung`;
      if (unter.length) throw new BusinessError(`Hinter dem Zähler liegen ${unter.map((u) => `„${u.bezeichnung}“`).join(', ')} – diese zuerst löschen oder einem anderen Zähler zuordnen.`);
      const arten = await sql`select bezeichnung from miete.kostenarten where zaehler_id = ${id} order by bezeichnung`;
      if (arten.length) throw new BusinessError(`Die Kostenart ${arten.map((k) => `„${k.bezeichnung}“`).join(', ')} verteilt nach diesem Zähler – zuerst unter Haus und Mieter → Kostenarten einen anderen Hauptzähler oder Schlüssel wählen.`);
      return change(req, async (tx) => {
        const vs = await tx`delete from miete.versorgung where zaehler_id = ${id} returning id`;
        const as = await tx`delete from miete.ablesungen where zaehler_id = ${id} returning id`;
        await tx`delete from miete.zaehler where id = ${id}`;
        return { ablesungen: as.length, vertraege: vs.length };
      }, { action: 'LOESCHEN', reason });
    });
    /** Zähler aus- oder einblenden (aktiv): Ausgeblendete Zähler erscheinen nur auf Wunsch, Ablesungen und Verträge bleiben. */
    app.post('/zaehler/:id/aktiv', { preHandler: requireAuth(P.zaehlerEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const { aktiv } = z.object({ aktiv: z.boolean() }).parse(req.body);
      await imHaus('zaehler', id, await hausId(req));
      await change(req, (tx) => tx`update miete.zaehler set aktiv = ${aktiv} where id = ${id}`);
      return { ok: true };
    });
    // ------------------------------------------------------------------ Ablesungen (wie TCO Zählerstände, 20.12.2026)
    // Gemeinsame Bausteine: Prüfregeln server/src/zaehlerstand.ts, Eingabe/Foto server/src/lib/zaehlerstand.ts,
    // Oberfläche web/src/components/zaehler/StandErfassung.tsx. Ein Stand je Zähler und Tag; Zählerwechsel = neuer Zähler.
    const ablesungBody = standSchema(ABLESUNG_ARTEN);
    const sidParam = z.object({ sid: z.coerce.number().int().positive() });
    /** Prüfung gegen die übrigen Stände des Zählers (beim Ändern ohne den Satz selbst) */
    const ablesungPruefen = async (db: typeof sql, zaehlerId: number, e: { datum: string; stand: number; art: StandArt }, ohne: number | null = null) => {
      const st = (await db`select id, datum::text as datum, stand::float8 as stand, art from miete.ablesungen where zaehler_id = ${zaehlerId} and id <> ${ohne ?? 0}`) as unknown as Stand[];
      return pruefen({ faktor: 1, stellen: null }, st, { id: ohne ?? undefined, ...e }, tagHeute(), PRUEF_OPTIONEN);
    };
    /** Ablesung im gewählten Haus (über den Zähler) */
    const ablesungImHaus = async (sid: number, o: number) => {
      const [a] = await sql`select zaehler_id, datum::text as datum from miete.ablesungen where id = ${sid}`;
      if (!a) throw new BusinessError('Ablesung nicht gefunden.', 404);
      await imHaus('zaehler', a.zaehler_id as number, o);
      return a as unknown as { zaehler_id: number; datum: string };
    };
    /** Erfassen dürfen Pfleger (Zähler pflegen) und „Nur Zählerstände erfassen“ */
    const darfErfassen = (req: FastifyRequest) => {
      if (![P.zaehlerEdit, P.ablesungEdit].some((p) => can(req, p))) throw new BusinessError('Keine Berechtigung (Zählerstände erfassen).', 403);
    };
    const ich = (req: FastifyRequest) => (req.user?.apiKey ? null : req.user?.id ?? null);
    app.post('/zaehler/:id/ablesungen/pruefen', { preHandler: requireAuth() }, async (req) => {
      darfErfassen(req);
      const { id } = idParam.parse(req.params);
      const b = ablesungBody.omit({ foto: true }).parse(req.body);
      await imHaus('zaehler', id, await hausId(req));
      return ablesungPruefen(sql, id, b);
    });
    app.post('/zaehler/:id/ablesungen', { preHandler: requireAuth(), bodyLimit: FOTO_LIMIT }, async (req) => {
      darfErfassen(req);
      const { id } = idParam.parse(req.params);
      const b = ablesungBody.parse(req.body);
      await imHaus('zaehler', id, await hausId(req));
      const f = b.foto ? fotoLesen(b.foto) : null;
      return change(req, async (tx) => {
        await tx`select id from miete.zaehler where id = ${id} for update`; // gleichzeitige Erfassung am selben Zähler nacheinander
        const p = await ablesungPruefen(tx as unknown as typeof sql, id, b);
        pruefungDurchsetzen(p, b.bestaetigt);
        const [r] = await tx`insert into miete.ablesungen (zaehler_id, datum, stand, notiz, art, foto, foto_typ, erfasst_von)
                             values (${id}, ${b.datum}, ${b.stand}, ${b.notiz}, ${b.art}, ${f?.daten ?? null}, ${f?.typ ?? null}, ${ich(req)}) returning id`;
        return { id: r.id as number, pruefung: p };
      });
    });
    app.put('/ablesungen/:sid', { preHandler: requireAuth(P.zaehlerEdit), bodyLimit: FOTO_LIMIT }, async (req) => {
      const { sid } = sidParam.parse(req.params);
      const b = ablesungBody.parse(req.body);
      const a = await ablesungImHaus(sid, await hausId(req));
      const f = b.foto ? fotoLesen(b.foto) : null;
      return change(req, async (tx) => {
        await tx`select id from miete.zaehler where id = ${a.zaehler_id} for update`;
        const p = await ablesungPruefen(tx as unknown as typeof sql, a.zaehler_id, b, sid);
        pruefungDurchsetzen(p, b.bestaetigt);
        await tx`update miete.ablesungen set datum = ${b.datum}, stand = ${b.stand}, art = ${b.art}, notiz = ${b.notiz} where id = ${sid}`;
        if (b.foto === null) await tx`update miete.ablesungen set foto = null, foto_typ = null where id = ${sid}`;
        else if (f) await tx`update miete.ablesungen set foto = ${f.daten}, foto_typ = ${f.typ} where id = ${sid}`;
        return { id: sid, pruefung: p };
      });
    });
    app.get('/ablesungen/:sid/foto', { preHandler: requireAuth(P.zaehlerDisplay) }, async (req, reply) => {
      const { sid } = sidParam.parse(req.params);
      await ablesungImHaus(sid, await hausId(req));
      const [f] = await sql`select foto, foto_typ from miete.ablesungen where id = ${sid}`;
      if (!f?.foto) throw new BusinessError('Zu dieser Ablesung gibt es kein Foto.', 404);
      return reply.type(String(f.foto_typ ?? 'image/jpeg')).header('cache-control', 'private, max-age=86400').send(f.foto as Buffer);
    });
    /** QR-Code (SVG) zum Aufkleben am Zähler: öffnet die Handy-Erfassung mit Haus und Zähler */
    app.get('/zaehler/:id/qr', { preHandler: requireAuth(P.zaehlerDisplay) }, async (req, reply) => {
      const { id } = idParam.parse(req.params);
      const o = await hausId(req);
      await imHaus('zaehler', id, o);
      const url = await portalUrl();
      if (!url) throw new BusinessError('Die Portal-Adresse ist nicht eingerichtet (Administration → Einstellungen) – ohne sie funktionieren die QR-Codes nicht.');
      const svg = await QRCode.toString(`${url}${ERFASSEN_SEITE}?haus=${o}&zaehler=${id}`, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });
      return reply.type('image/svg+xml').header('cache-control', 'private, max-age=3600').send(svg);
    });
    // Import von Zählerständen (CSV einzeln oder in ZIPs, z. B. Energy-Tracker-App): erst Vorschau, dann Übernahme ins gewählte Haus
    const importDatei = z.object({ name: z.string().trim().min(1).max(300), data: z.string().regex(/^data:[^;]*;base64,/, 'Datei fehlt') });
    app.post('/zaehler/import/vorschau', { preHandler: requireAuth(P.zaehlerEdit) }, async (req) => {
      const { dateien } = z.object({ dateien: z.array(importDatei).min(1).max(50) }).parse(req.body);
      const o = await hausId(req);
      let gelesen;
      try {
        gelesen = zaehlerAusDateien(dateien.map((d) => ({ name: d.name, daten: Buffer.from(d.data.slice(d.data.indexOf(',') + 1), 'base64') })));
      } catch (e) { throw new BusinessError((e as Error).message); }
      if (!gelesen.length) throw new BusinessError('Keine CSV-Datei mit Zählerständen gefunden.');
      const vorhanden = await zaehlerLesen(o);
      const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9äöüß]/g, '');
      return {
        zaehler: vorhanden.map((x) => ({ id: x.id, bezeichnung: x.bezeichnung, art: x.art, masseinheit: x.masseinheit })),
        importe: gelesen.map((g) => {
          const treffer = vorhanden.find((x) => norm(x.bezeichnung) === norm(g.name) || (x.nummer && norm(x.nummer) === norm(g.name)));
          return { ...g, vorschlag: treffer?.id ?? null, vorhanden: Object.fromEntries(vorhanden.map((x) => [x.id, Object.fromEntries(x.ablesungen.map((a) => [a.datum, a.stand]))])) };
        }),
      };
    });
    app.post('/zaehler/import', { preHandler: requireAuth(P.zaehlerEdit) }, async (req) => {
      const b = z.object({ zaehler: z.array(z.object({
        zaehler_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
        bezeichnung: z.string().trim().min(1).max(200), art: z.enum(['strom', 'waerme', 'wasser', 'gas', 'sonstig']), masseinheit: z.string().trim().min(1).max(20),
        ablesungen: z.array(z.object({ datum, stand: z.coerce.number().finite(), notiz: opt(500) })).min(1).max(20000),
      })).min(1).max(50) }).parse(req.body);
      const o = await hausId(req);
      for (const x of b.zaehler) await imHaus('zaehler', x.zaehler_id, o);
      return change(req, async (tx) => {
        const ergebnis: { bezeichnung: string; zaehler_id: number; neu: boolean; uebernommen: number; vorhanden: number }[] = [];
        for (const x of b.zaehler) {
          const id = x.zaehler_id ?? (await tx`insert into miete.zaehler (objekt_id, bezeichnung, art, masseinheit) values (${o}, ${x.bezeichnung}, ${x.art}, ${x.masseinheit}) returning id`)[0].id as number;
          let n = 0;
          for (const a of x.ablesungen) {
            // vorhandene Ablesung am selben Tag bleibt (nichts wird überschrieben)
            const r = await tx`insert into miete.ablesungen (zaehler_id, datum, stand, notiz) values (${id}, ${a.datum}, ${a.stand}, ${a.notiz ?? 'Import'})
                               on conflict (zaehler_id, datum) do nothing`;
            n += r.count;
          }
          ergebnis.push({ bezeichnung: x.bezeichnung, zaehler_id: id, neu: !x.zaehler_id, uebernommen: n, vorhanden: x.ablesungen.length - n });
        }
        return { ergebnis };
      });
    });
    app.delete('/ablesungen/:id', { preHandler: requireAuth(P.zaehlerEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const { reason } = grund.parse(req.body ?? {});
      await ablesungImHaus(id, await hausId(req));
      await change(req, (tx) => tx`delete from miete.ablesungen where id = ${id}`, { action: 'LOESCHEN', reason });
      return { ok: true };
    });

    // ------------------------------------------------------------------ Übersicht
    app.get('/uebersicht', { preHandler: requireAuth(P.uebersicht) }, async (req) => {
      const { jahr } = jahrQuery.parse(req.query);
      const h = await hausVon(req);
      return { ...await uebersicht(h.id, jahr), nutzung: h.nutzung };
    });

    // ------------------------------------------------------------------ Nebenkostenabrechnung
    app.get('/abrechnung', { preHandler: requireAuth(P.abrechnungDisplay) }, async (req) => {
      const { jahr } = jahrQuery.parse(req.query);
      const h = await hausVon(req);
      nurVermietet(h, 'die Nebenkostenabrechnung');
      const o = h.id;
      const [{ zeitraum, verteilung, abrechnungen }, einheiten, fest] = await Promise.all([
        abrechnungJahr(o, jahr), einheitenLesen(o),
        sql`select a.id, a.vertrag_id, a.kosten::float8 as kosten, a.vorauszahlungen::float8 as vorauszahlungen, a.ergebnis::float8 as ergebnis,
                   a.erstellt_von, to_char(a.erstellt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as erstellt_am, a.versendet_am::text as versendet_am, a.paperless_id
              from miete.abrechnungen a join miete.vertraege v on v.id = a.vertrag_id join miete.einheiten e on e.id = v.einheit_id
             where a.jahr = ${jahr} and e.objekt_id = ${o}`,
      ]);
      const eigen = new Set(einheiten.filter((e) => e.eigennutzung).map((e) => e.id));
      const w = await wohnungen(req, o);
      if (w) {
        // auf Wohnungen beschränkt: Gesamtkosten je Kostenart (stehen auch in der eigenen Abrechnung), aber nur der eigene Anteil
        const vs = await vertraegeLesen(o);
        const eigene = new Set(vs.filter((v) => w.has(v.einheit_id)).map((v) => v.id));
        return {
          jahr, von: zeitraum.von, bis: zeitraum.bis, kalenderjahr: zeitraum.von === `${jahr}-01-01` && zeitraum.bis === `${jahr}-12-31`,
          einheiten: einheiten.filter((e) => w.has(e.id)), frist: abrechnungsFrist(zeitraum.bis), nurEigene: true,
          verteilung: {
            hinweise: [],
            positionen: verteilung.positionen.map((p) => ({ ...p, anteile: p.anteile.filter((a) => w.has(a.einheit_id)),
              einheiten: Object.fromEntries(Object.entries(p.einheiten).filter(([id]) => w.has(Number(id)))) })),
          },
          abrechnungen: abrechnungen.filter((a) => eigene.has(a.vertrag_id)).map((a) => ({ ...a, festgeschrieben: fest.find((f) => f.vertrag_id === a.vertrag_id) ?? null })),
          vermieter: null,
        };
      }
      return {
        jahr, von: zeitraum.von, bis: zeitraum.bis, kalenderjahr: zeitraum.von === `${jahr}-01-01` && zeitraum.bis === `${jahr}-12-31`,
        einheiten, verteilung, frist: abrechnungsFrist(zeitraum.bis),
        abrechnungen: abrechnungen.map((a) => ({ ...a, festgeschrieben: fest.find((f) => f.vertrag_id === a.vertrag_id) ?? null })),
        vermieter: r2(verteilung.positionen.filter((p) => p.umlagefaehig).flatMap((p) => p.anteile).filter((a) => a.art !== 'miete' || eigen.has(a.einheit_id)).reduce((s, a) => s + a.betrag, 0)),
      };
    });
    // Abrechnungszeitraum des Jahres (Start- und Enddatum); 01.01.–31.12. = Voreinstellung, dann ohne Eintrag
    app.put('/abrechnung/zeitraum', { preHandler: requireAuth(P.abrechnungEdit) }, async (req) => {
      const b = z.object({ jahr: z.coerce.number().int().min(2000).max(2100), von: datum, bis: datum }).parse(req.body);
      const h = await hausVon(req);
      nurVermietet(h, 'die Nebenkostenabrechnung');
      const o = h.id;
      const fehler = zeitraumPruefen(b, await zeitraeumeLesen(o));
      if (fehler) throw new BusinessError(fehler);
      await nichtVerwendet(sql`select count(*)::int as n from miete.abrechnungen a join miete.vertraege v on v.id = a.vertrag_id join miete.einheiten e on e.id = v.einheit_id
                                where a.jahr = ${b.jahr} and e.objekt_id = ${o}` as any,
        `Für ${b.jahr} ist bereits eine Abrechnung festgeschrieben – zum Ändern des Zeitraums erst wieder öffnen.`);
      const k = kalenderjahr(b.jahr);
      await change(req, (tx) => (b.von === k.von && b.bis === k.bis
        ? tx`delete from miete.abrechnungszeitraeume where objekt_id = ${o} and jahr = ${b.jahr}`
        : tx`insert into miete.abrechnungszeitraeume (objekt_id, jahr, von, bis) values (${o}, ${b.jahr}, ${b.von}, ${b.bis})
             on conflict (objekt_id, jahr) do update set von = excluded.von, bis = excluded.bis`));
      return { jahr: b.jahr, von: b.von, bis: b.bis };
    });
    app.post('/abrechnung/festschreiben', { preHandler: requireAuth(P.abrechnungEdit) }, async (req) => {
      const b = z.object({ jahr: z.coerce.number().int(), vertrag_id: z.coerce.number().int().positive() }).parse(req.body);
      const o = await hausId(req);
      await vertragImHaus(b.vertrag_id, o);
      const { zeitraum, verteilung, abrechnungen } = await abrechnungJahr(o, b.jahr);
      const a = abrechnungen.find((x) => x.vertrag_id === b.vertrag_id);
      if (!a) throw new BusinessError('Das Mietverhältnis liegt nicht im Abrechnungszeitraum.');
      if (zeitraum.bis >= tagHeute()) throw new BusinessError(`Der Abrechnungszeitraum ${b.jahr} ist noch nicht abgeschlossen.`);
      const annahmen = await offeneAnnahmen(b.vertrag_id, a.von, a.bis);
      if (annahmen) throw new BusinessError(`${annahmen} automatisch gebuchte Mieteingänge sind noch nicht bestätigt (Mieteinnahmen → „Angenommene bestätigen“). Die Abrechnung zählt nur tatsächliche Vorauszahlungen.`);
      const ohne = await fehlendeRechnungen(o, zeitraum.von, zeitraum.bis);
      if (ohne.length) throw new BusinessError(`Für ${ohne.join(', ')} fehlt noch die Rechnung (Laufende Kosten → Wiederkehrend). Erfasse sie, oder stelle den Betrag auf „steht fest“, wenn er stimmt.`);
      return change(req, async (tx) => {
        const [r] = await tx`insert into miete.abrechnungen (jahr, vertrag_id, von, bis, kosten, vorauszahlungen, ergebnis, daten, erstellt_von)
                             values (${b.jahr}, ${b.vertrag_id}, ${a.von}, ${a.bis}, ${a.kosten}, ${a.vorauszahlungen}, ${a.ergebnis},
                                     ${tx.json({ abrechnung: a, hinweise: verteilung.hinweise, zeitraum: { von: zeitraum.von, bis: zeitraum.bis } } as any)}, ${benutzer(req)})
                             on conflict (jahr, vertrag_id) do nothing returning id`;
        if (!r) throw new BusinessError('Die Abrechnung ist bereits festgeschrieben – zum Neuberechnen erst wieder öffnen.');
        return r;
      });
    });
    app.delete('/abrechnungen/:id', { preHandler: requireAuth(P.abrechnungEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const { reason } = grund.parse(req.body ?? {});
      await change(req, (tx) => tx`delete from miete.abrechnungen where id = ${id}`, { action: 'LOESCHEN', reason });
      return { ok: true };
    });
    app.post('/abrechnungen/:id/versendet', { preHandler: requireAuth(P.abrechnungEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const b = z.object({ datum: datumOpt }).parse(req.body);
      await change(req, (tx) => tx`update miete.abrechnungen set versendet_am = ${b.datum} where id = ${id}`);
      return { ok: true };
    });

    // Kostenaufteilung des Jahres auf alle Wohnungen als PDF im Querformat
    app.get('/abrechnung/aufteilung/pdf', { preHandler: requireAuth(P.abrechnungDisplay) }, async (req, reply) => {
      const { jahr } = jahrQuery.parse(req.query);
      const h = await hausVon(req);
      nurVermietet(h, 'die Nebenkostenabrechnung');
      const [{ zeitraum: { von, bis }, verteilung, abrechnungen }, einheiten, vertraege, arten, s] = await Promise.all([
        abrechnungJahr(h.id, jahr), einheitenLesen(h.id), vertraegeLesen(h.id), kostenartenLesen(h.id), getPublicSettings(),
      ]);
      const o = { bezeichnung: h.bezeichnung, strasse: h.strasse, plz: h.plz, ort: h.ort, vermieter: h.vermieter };
      const im = vertraege.filter((v) => v.beginn <= bis && (!v.ende || v.ende >= von)).sort((a, b) => a.beginn.localeCompare(b.beginn));
      const d: AufteilungDruck = {
        jahr, von, bis, objekt: (o ?? { bezeichnung: '', strasse: null, plz: null, ort: null, vermieter: null }) as any,
        erstellt: new Date().toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' }),
        einheiten: einheiten.map((e) => {
          const vs = im.filter((v) => v.einheit_id === e.id);
          return { id: e.id, kuerzel: e.kuerzel, bezeichnung: e.bezeichnung, flaeche: Number(e.flaeche), eigennutzung: e.eigennutzung,
            personen: vs.length ? Number(vs[vs.length - 1].personen) : e.eigennutzung ? Number(e.personen) : 0, nutzer: vs.map((v) => v.name) };
        }),
        arten: Object.fromEntries(arten.map((k) => [k.id, { gemeinsam: k.schluessel === 'verbrauch' ? (k.gemeinsam_schluessel ?? 'flaeche') : null, grundanteil: Number(k.grundanteil) || 0 }])),
        positionen: verteilung.positionen, hinweise: verteilung.hinweise,
        abrechnungen: abrechnungen.map((x) => ({ name: x.name, einheit: x.einheit, von: x.von, bis: x.bis, kosten: x.kosten, vorauszahlungen: x.vorauszahlungen, angenommenNk: x.angenommenNk, ergebnis: x.ergebnis, neuerAbschlag: x.neuerAbschlag })),
      };
      const pdf = await htmlToPdf(aufteilungHtml(d, (s['org.color'] as string) ?? undefined), { landscape: true, margin: 0.35 });
      return reply.type('application/pdf').header('content-disposition', `inline; filename="Kostenaufteilung_${jahr}.pdf"`).send(pdf);
    });

    async function druck(id: number): Promise<{ html: string; d: AbrechnungDruck; datei: string }> {
      const [r] = await sql`select a.jahr, a.daten, a.vertrag_id, to_char(a.erstellt_am at time zone 'Europe/Berlin', 'DD.MM.YYYY') as erstellt,
                                   v.name, v.anschrift, e.kuerzel as einheit, e.objekt_id
                              from miete.abrechnungen a join miete.vertraege v on v.id = a.vertrag_id join miete.einheiten e on e.id = v.einheit_id where a.id = ${id}`;
      if (!r) throw new BusinessError('Abrechnung nicht gefunden.', 404);
      const [o] = await sql`select bezeichnung, strasse, plz, ort, vermieter, vermieter_anschrift, iban from miete.objekt where id = ${r.objekt_id}`;
      const x = r.daten.abrechnung;
      const d: AbrechnungDruck = { ...x, jahr: r.jahr, zeitraum: r.daten.zeitraum ?? kalenderjahr(r.jahr), objekt: o as any, mieter: { name: r.name, anschrift: r.anschrift, einheit: r.einheit }, erstellt: `${o?.ort ?? ''}${o?.ort ? ', ' : ''}${r.erstellt}` };
      const s = await getPublicSettings();
      return { d, html: abrechnungHtml(d, (s['org.color'] as string) ?? undefined), datei: `Nebenkostenabrechnung_${r.jahr}_${r.einheit}.pdf` };
    }
    app.get('/abrechnungen/:id/pdf', { preHandler: requireAuth(P.abrechnungDisplay) }, async (req, reply) => {
      const { id } = idParam.parse(req.params);
      const { html, datei } = await druck(id);
      return reply.type('application/pdf').header('content-disposition', `inline; filename="${datei}"`).send(await htmlToPdf(html));
    });
    app.post('/abrechnungen/:id/paperless', { preHandler: requireAuth(P.abrechnungEdit) }, async (req) => {
      const { id } = idParam.parse(req.params);
      const { html, d, datei } = await druck(id);
      const pdf = await htmlToPdf(html);
      const e = await kontextAblegen(await paperless(), K.abrechnung, 'miete', {
        jahr: String(d.jahr), mieter: d.mieter.name, einheit: d.mieter.einheit, ergebnis: d.ergebnis, objekt: d.objekt.bezeichnung,
        heute: tagHeute(), benutzer: benutzer(req),
      }, pdf, datei, { mime: 'application/pdf', benutzer: benutzer(req) });
      if (e.id) {
        await change(req, (tx) => tx`update miete.abrechnungen set paperless_id = ${e.id} where id = ${id}`);
        const [ort] = await sql`select e.objekt_id from miete.abrechnungen a join miete.vertraege v on v.id = a.vertrag_id
                                  join miete.einheiten e on e.id = v.einheit_id where a.id = ${id}`;
        const w = ort ? await hausTagSetzen(await paperless(), e.id, ort.objekt_id as number) : null;
        if (w) e.warnungen.push(w);
      }
      return { id: e.id, warnungen: e.warnungen, text: e.id ? `In Paperless abgelegt (Dokument ${e.id}).` : 'An Paperless übergeben – die Verarbeitung läuft noch.' };
    });
  },
};

export default mod;
