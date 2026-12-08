import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { dateityp } from '../../../../server/src/lib/dateityp.js';
import { entpacken, istZip } from '../../../../server/src/lib/zip.js';
import { DB, vereinLesen } from '../verein.js';
import {
  anlageAnlegen, anlageLoeschen, linkAnlegen, aufgabeErledigt, aufgabenLesen, beschluesseLesen, cfgLesen, cfgSpeichern, eintragAendern, eintragAnlegen,
  eintragLoeschen, eventSetzen, eventsZurAuswahl, gastAnlegen, importAusfuehren, P_VS, rueckmeldungenUebernehmen, sitzungAendern, sitzungAnlegen,
  sitzungenLesen, sitzungLesen, sitzungLoeschen, statusSetzen, teilnahmeAlle, teilnahmeSetzen, teilnehmerLoeschen, topAendern, topAnlegen,
  topLoeschen, topsOrdnen, vorstandEintragen, vorstandLesen, folienAusVorjahr, folieVerschieben, folienZiele,
} from './logik.js';
import { markdownLesen } from './markdown.js';
import { protokollPdf } from './pdf.js';
import { anwesenheitLesen, anwesenheitSetzen, einchecken, erfassungSetzen, sitzungZumCode } from './anwesenheit.js';
import { ARTEN, istGv, kennzahlenUebersicht, STATUS_TEXT, TEILNAHME_TEXT } from './regeln.js';
import {
  themaAbschliessen, themaAendern, themaAnlageAnlegen, themaAnlageLoeschen, themaAnlegen, themaLesen, themaLoeschen, themaParken, themenFuerSitzung,
  themenLesen, themenZaehlen, themenZuordnen, themenZusammenfuehren, themaTrennen, topParken,
} from './themen.js';
import { heute } from '../format.js';
import { P_JUB } from '../jubilaeen/routes.js';
import { P_RS } from '../rundschreiben/routes.js';
import { versandStarten } from '../rundschreiben/versand.js';
import {
  ehrungenInTop, ehrungenLesen, ehrungenVermerken, einladungLesen, einladungPlanAufheben, einladungSpeichern, sitzungChecklisteLesen,
  sitzungChecklisteZuordnen, sitzungSchrittAbhaken,
} from './gv.js';
import { ketteVonTop, punkteZurAuswahl, themaVerketten, topLoesen, topVerketten } from './verlauf.js';
import { anmerkungenLesen, verlaufPruefen } from './anmerkungen.js';
import { darfSchritte, mitLinks, offeneZaehlen, schritteLesen } from './schritte.js';
import { schritteRoutes } from './schritte-routes.js';
import { appAktiv } from '../../../../server/src/funktionsschalter.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { DIAGRAMME, katalog, TABELLEN } from '../praesentation/bausteine.js';
import { ausKorb, folienplan } from '../praesentation/erzeugen.js';
import { folienAusTop } from '../praesentation/folie.js';
import { folieAufloesen, folienKontext, folienPptx, sitzungKontext, type FolienKontext } from '../praesentation/folien.js';
import { deckblattFolie, deckblattGewuenscht, deckblattNoetig } from '../praesentation/deckblatt.js';
import { FESTWERTE_MAX, LAYOUTS, type FolieDaten } from '../praesentation/layouts.js';

/**
 * Berechtigungsobjekte Vorstandssitzungen:
 *  - tco.vorstand:display  Sitzungen, Protokolle, Beschlüsse, Aufgaben und Anlagen ansehen, PDF
 *  - tco.vorstand:edit     Sitzungen anlegen und protokollieren, Veranstaltung verknüpfen, Anlagen, Aufgaben abhaken, Import
 *  - tco.vorstand:approve  Protokolle freigeben und die Freigabe zurücknehmen
 *  - tco.vorstand:folie    „Folie generieren“: PowerPoint-Folien aus einem Tagesordnungspunkt (praesentation/folie.ts)
 * Themenparkplatz: Themen einreichen und eigene ändern mit display; fremde ändern, zuordnen und wieder parken mit edit.
 * Anmerkungen (unveränderlich) schreibt jeder mit display; Checklistenschritte verwaltet der Einreicher oder wer edit hat.
 *  - tco.vorstand:helfer   „Meine Aufgaben“: nur die zugewiesenen Schritte, Status, Anmerkungen, Anlagen (schritte-routes.ts)
 */
export { P_VS };

/** Folien anlegen und ändern: zusätzlich das Recht „Folien“ (abschaltbar als Funktion „Folien in Sitzungen“) */
function folieRecht(req: FastifyRequest, art: string) {
  if (art === 'FOLIE' && !can(req, P_VS.folie)) throw new BusinessError('Für Folien fehlt die Berechtigung (tco.vorstand:folie).', 403);
}
const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const nr = z.coerce.number().int().positive();
const pId = z.object({ id: nr });
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const uhr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Uhrzeit im Format HH:MM').nullish().or(z.literal('').transform(() => null));
const text = (max: number) => z.string().max(max).nullish();
const teilnahme = z.enum(['OFFEN', 'ANWESEND', 'ENTSCHULDIGT', 'FEHLT']);
const anzahl = z.coerce.number().int().min(0).max(999).nullish();

const kopfSchema = z.object({
  titel: z.string().trim().min(1, 'Bitte einen Titel angeben.').max(160), art: z.enum(ARTEN).default('VORSTAND'),
  datum, beginn: uhr, ende: uhr, ort: text(120), leitung: text(120), protokoll_von: text(120), bemerkung: text(20_000),
});
const topSchema = z.object({
  titel: z.string().trim().min(1, 'Bitte den Tagesordnungspunkt benennen.').max(200), verantwortlich: text(120), text: text(100_000),
  status: z.enum(['OFFEN', 'ERLEDIGT', 'VERTAGT']).default('OFFEN'),
});
/** Festwerte eines Diagramms, das nicht im Katalog steht (praesentation/layouts.ts FolieDiagrammDaten, Grenzen FESTWERTE_MAX) */
const festwerteSchema = z.object({
  titel: z.string().max(FESTWERTE_MAX.titel).default(''), art: z.enum(['LINIE', 'SAEULEN', 'KOMBI']).default('LINIE'),
  kategorien: z.array(z.coerce.string().max(FESTWERTE_MAX.kategorie)).max(FESTWERTE_MAX.kategorien, `Höchstens ${FESTWERTE_MAX.kategorien} Kategorien.`),
  serien: z.array(z.object({
    name: z.string().max(FESTWERTE_MAX.name).default(''), werte: z.array(z.number().finite()).max(FESTWERTE_MAX.kategorien),
    typ: z.enum(['linie', 'saeulen']).nullish().transform((x) => x ?? undefined),
    farbe: z.string().regex(/^#?[0-9a-fA-F]{6}$/, 'Farbe als #RRGGBB').nullish().transform((x) => x ?? undefined),
    gestrichelt: z.boolean().nullish().transform((x) => x ?? undefined),
  })).max(FESTWERTE_MAX.serien, `Höchstens ${FESTWERTE_MAX.serien} Reihen.`),
  stand: z.string().max(FESTWERTE_MAX.stand).nullish(), quelle: z.string().max(FESTWERTE_MAX.quelle).nullish(),
  gestapelt: z.boolean().nullish().transform((x) => x ?? undefined),
});
/** Folie (Eintragsart FOLIE): Layout und Inhalt je Bereich (praesentation/layouts.ts) */
const folieSchema = z.object({
  layout: z.string().max(10), titel: z.string().max(200).default(''), kopf: z.string().max(200).nullish(),
  jahr: z.coerce.number().int().min(2000).max(2100).nullish(), notizen: z.string().max(10_000).nullish(),
  bereiche: z.array(z.object({
    z: z.string().max(2), typ: z.enum(['KENNZAHL', 'DIAGRAMM', 'TABELLE', 'TEXT', 'BILD', 'ZAHL', 'AGENDA', 'AUFGABEN', 'BESCHLUSS', 'PERSONEN', 'ZEITSTRAHL']),
    schluessel: z.string().max(60).nullish(), daten: festwerteSchema.nullish(),
    text: z.string().max(10_000).nullish(), anlage_id: z.coerce.number().int().positive().nullish(),
    // Vorjahr (Katalog-Typen), Beschluss-Eintrag des TOP, Quelle automatischer Inhalte (praesentation/layouts.ts QUELLEN)
    versatz: z.union([z.literal(0), z.literal(-1)]).nullish().transform((x) => x ?? undefined),
    eintrag_id: z.coerce.number().int().positive().nullish(),
    quelle: z.enum(['JUBILARE', 'VORSTAND', 'TEXT', 'KALENDER', 'TOP', 'SITZUNG']).nullish(),
  })).max(10).default([]),
});
const eintragSchema = z.object({
  art: z.enum(['BESCHLUSS', 'AUFGABE', 'INFO', 'FOLIE']), folie: folieSchema.nullish(), text: z.string().trim().min(1, 'Bitte einen Text angeben.').max(20_000),
  ja: anzahl, nein: anzahl, enthaltung: anzahl, ergebnis: z.enum(['ANGENOMMEN', 'ABGELEHNT']).nullish(),
  verantwortlich: text(120), faellig: datum.nullish().or(z.literal('').transform(() => null)), erledigt: z.boolean().optional(),
});
const themaSchema = z.object({
  titel: z.string().trim().min(1, 'Bitte das Thema benennen.').max(200), beschreibung: text(100_000),
  prioritaet: z.coerce.number().int().min(1).max(3).default(2).transform((p) => p as 1 | 2 | 3), einreicher: text(120),
  von: datum, bis: datum, helfer_info: text(2000),
});
const linkSchema = z.object({ url: z.string().trim().min(1, 'Bitte die Adresse angeben.').max(2000), bezeichnung: z.string().max(200).nullish() });
const dateienSchema = z.array(z.object({ name: z.string().trim().min(1).max(250), data: z.string() })).min(1, 'Bitte mindestens eine Datei wählen.').max(500);

/** base64 (auch als data:-URL) dekodieren; ZIP-Archive werden entpackt */
function dekodiert(d: { name: string; data: string }[]) {
  return d.flatMap((x) => {
    const inhalt = Buffer.from(x.data.replace(/^data:[^,]*,/, ''), 'base64');
    if (!istZip(inhalt)) return [{ name: x.name, inhalt }];
    try {
      return entpacken(inhalt).filter((e) => !/(^|\/)(__MACOSX|\.)/.test(e.name));
    } catch (e) {
      throw new BusinessError(`${x.name}: ${(e as Error).message}`);
    }
  });
}

export async function vorstandRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_VS.display) };
  const pflege = { preHandler: requireAuth(P_VS.edit) };
  const rechte = (req: FastifyRequest) => ({ pflege: can(req, P_VS.edit), freigabe: can(req, P_VS.approve) });

  app.get('/vorstand', lesen, async (req) => {
    const q = z.object({ jahr: z.coerce.number().int().min(1900).max(2999).optional(), suche: z.string().max(200).optional() }).parse(req.query);
    const cfg = await cfgLesen(DB);
    const jahre = (await DB`select distinct jahr from tco.vs_sitzungen order by jahr desc`).map((r) => Number(r.jahr));
    const gefiltert = q.jahr != null || !!q.suche?.trim();
    const alle = await sitzungenLesen(DB);
    return {
      sitzungen: gefiltert ? await sitzungenLesen(DB, { jahr: q.jahr ?? null, suche: q.suche ?? null }) : alle, jahre, cfg,
      // Kacheln: unabhängig von Suche und Jahr (nur „Beschlüsse“ im gewählten Jahr)
      kennzahlen: kennzahlenUebersicht(alle, { heute: heute(), jahr: q.jahr ?? null }),
      vorstand: await vorstandLesen(DB, cfg.gruppe_id), events: await eventsZurAuswahl(DB),
      gruppen: (await DB`select id, name, parent_id from tco.kal_gruppen where aktiv order by lower(name), id`).map((g) => ({ id: Number(g.id), name: g.name as string, parent_id: g.parent_id == null ? null : Number(g.parent_id) })),
      status_text: STATUS_TEXT, teilnahme_text: TEILNAHME_TEXT, ...rechte(req),
      // Themenparkplatz: Anzahl geparkter Themen, davon verspätet (Zeitraum begonnen) und bald fällig (Beginn in 7 Tagen)
      themen: themenZaehlen(await themenLesen(DB, { offen: true, stichtag: heute() })),
      // Checklistenschritte der Themen (Aufgaben): offen, davon überfällig – zählen zu „Offene Aufgaben“
      schritte: await offeneZaehlen(DB, heute()),
    };
  });

  /** nur die Liste der Sitzungen (Suche, Jahr) – die Übersicht samt Kennzahlen lädt GET /vorstand */
  app.get('/vorstand/sitzungen', lesen, async (req) => {
    const q = z.object({ jahr: z.coerce.number().int().min(1900).max(2999).optional(), suche: z.string().max(200).optional() }).parse(req.query);
    return { sitzungen: await sitzungenLesen(DB, { jahr: q.jahr ?? null, suche: q.suche ?? null }) };
  });

  app.get('/vorstand/beschluesse', lesen, async (req) => {
    const q = z.object({ jahr: z.coerce.number().int().optional(), suche: z.string().max(200).optional() }).parse(req.query);
    return { beschluesse: await beschluesseLesen(DB, { jahr: q.jahr ?? null, suche: q.suche ?? null }) };
  });

  app.get('/vorstand/aufgaben', lesen, async (req) => {
    const q = z.object({ offen: z.enum(['0', '1']).optional() }).parse(req.query);
    // dazu die Checklistenschritte der Themen – sie sind die Aufgaben aus dem Themenparkplatz
    const schritte = await schritteLesen(DB, { offen: q.offen === '1', stichtag: heute() });
    return { aufgaben: await aufgabenLesen(DB, { offen: q.offen === '1' }), schritte: can(req, P_VS.edit) ? await mitLinks(DB, schritte, (await portalUrl()) ?? '', heute()) : schritte };
  });

  /** Einstellungen (Kapitel „Vorstandssitzungen“ unter Administration → Einstellungen): Vorstandsgruppe und Generalversammlung */
  app.get('/vorstand/einstellungen', pflege, async () => {
    const cfg = await cfgLesen(DB);
    return {
      cfg, vorstand: await vorstandLesen(DB, cfg.gruppe_id),
      gruppen: (await DB`select id, name, parent_id from tco.kal_gruppen where aktiv order by lower(name), id`).map((g) => ({ id: Number(g.id), name: g.name as string, parent_id: g.parent_id == null ? null : Number(g.parent_id) })),
    };
  });

  app.put('/vorstand/einstellungen', pflege, async (req) => {
    const b = z.object({
      gruppe_id: nr.nullable(),
      // Generalversammlung: Jahr der letzten Wahl, Wahlturnus, Einladungsfrist, Checkliste
      wahl_letzte: z.coerce.number().int().min(1900).max(2999).optional(), wahl_turnus: z.coerce.number().int().min(1).max(10).optional(),
      gv_frist_tage: z.coerce.number().int().min(0).max(120).optional(), gv_checkliste_id: nr.nullable().optional(),
    }).parse(req.body);
    const { gruppe_id, ...gv } = b;
    await change(req, (tx) => cfgSpeichern(tx, gruppe_id, gv), { action: 'VS_CFG' });
    return { text: 'Gesichert.' };
  });

  // ---------------------------------------------------------------- Sitzung
  app.post('/vorstand/sitzungen', pflege, async (req) => {
    const b = kopfSchema.extend({ event_id: nr.nullish(), event_anlegen: z.boolean().default(false), vorlage: z.boolean().default(true) }).parse(req.body);
    const id = await change(req, (tx) => sitzungAnlegen(tx, b, wer(req)), { action: 'VS_ANLEGEN' });
    return { id, text: `Sitzung „${b.titel}“ angelegt.` };
  });

  app.get('/vorstand/sitzungen/:id', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    return { ...(await sitzungLesen(DB, id)), ...rechte(req) };
  });

  app.put('/vorstand/sitzungen/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = kopfSchema.parse(req.body);
    await change(req, (tx) => sitzungAendern(tx, id, b, wer(req)), { action: 'VS_AENDERN' });
    return { text: 'Gesichert.' };
  });

  app.delete('/vorstand/sitzungen/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => sitzungLoeschen(tx, id), { action: 'VS_LOESCHEN' });
    return { text: 'Sitzung gelöscht.' };
  });

  app.post('/vorstand/sitzungen/:id/status', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ status: z.enum(['GEPLANT', 'LAEUFT', 'ENTWURF', 'FREIGEGEBEN']), grund: text(500) }).parse(req.body);
    await change(req, (tx) => statusSetzen(tx, id, b.status, wer(req), can(req, P_VS.approve)), { action: 'VS_STATUS', reason: b.grund ?? null });
    return { text: `Status: ${STATUS_TEXT[b.status]}.` };
  });

  app.post('/vorstand/sitzungen/:id/veranstaltung', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ event_id: nr.nullish(), anlegen: z.boolean().default(false) }).parse(req.body);
    const ev = await change(req, (tx) => eventSetzen(tx, id, b, wer(req)), { action: 'VS_VERANSTALTUNG' });
    return { event_id: ev, text: ev ? (b.anlegen ? 'Veranstaltung im Vereinskalender angelegt und verknüpft.' : 'Veranstaltung verknüpft.') : 'Verknüpfung gelöst.' };
  });

  // ---------------------------------------------------------------- Generalversammlung und Einladung
  const absender = (req: FastifyRequest) => ({ name: wer(req), email: (req.user?.email ?? '').trim() || null });

  /** Ehrungsvorschläge (nur Generalversammlung), Checkliste und Einladung der Sitzung samt Rechten für die Knöpfe */
  app.get('/vorstand/sitzungen/:id/gv', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const [s] = await DB`select art from tco.vs_sitzungen where id = ${id}`;
    if (!s) throw new BusinessError('Die Sitzung gibt es nicht (mehr).', 404);
    const h = heute();
    return {
      gv: istGv(s.art as string),
      ehrungen: istGv(s.art as string) ? await ehrungenLesen(DB, id, h) : null,
      checkliste: await sitzungChecklisteLesen(DB, id),
      einladung: await einladungLesen(DB, id),
      darf: { ehren: can(req, P_JUB.edit), einladen: can(req, P_RS.edit), senden: can(req, P_RS.execute), rundschreiben: can(req, P_RS.display) },
    };
  });

  app.post('/vorstand/sitzungen/:id/ehrungen/top', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await change(req, (tx) => ehrungenInTop(tx, id, heute(), wer(req)), { action: 'VS_EHRUNGEN' });
    return { ...r, text: `${r.anzahl} zu ehrende Person${r.anzahl === 1 ? '' : 'en'} in den Tagesordnungspunkt übernommen.` };
  });

  app.post('/vorstand/sitzungen/:id/ehrungen/vermerken', pflege, async (req) => {
    if (!can(req, P_JUB.edit)) throw new BusinessError('Ehrungen festhalten dürfen nur Benutzer mit dem Recht „Ehrungen pflegen“ (Geburtstage und Jubiläen).', 403);
    const { id } = pId.parse(req.params);
    const b = z.object({ adrnrs: z.array(z.string().min(1).max(20)).min(1, 'Bitte mindestens eine Person wählen.').max(500) }).parse(req.body);
    const n = await change(req, (tx) => ehrungenVermerken(tx, id, b.adrnrs, heute(), wer(req)), { action: 'VS_EHRUNGEN' });
    return { text: `${n} Ehrung${n === 1 ? '' : 'en'} festgehalten.` };
  });

  app.post('/vorstand/sitzungen/:id/checkliste', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => sitzungChecklisteZuordnen(tx, id, wer(req)), { action: 'VS_CHECKLISTE' });
    return { text: 'Checkliste zugeordnet.' };
  });

  app.post('/vorstand/sitzungen/:id/checkliste/:schritt', pflege, async (req) => {
    const p = z.object({ id: nr, schritt: nr }).parse(req.params);
    const b = z.object({ erledigt: z.boolean() }).parse(req.body);
    await change(req, (tx) => sitzungSchrittAbhaken(tx, p.id, p.schritt, b.erledigt, wer(req)), { action: 'CL_ABHAKEN' });
    return { text: b.erledigt ? 'Erledigt.' : 'Wieder offen.' };
  });

  app.post('/vorstand/sitzungen/:id/einladung', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({
      an: z.enum(['MITGLIEDER', 'TEILNEHMER']), betreff: z.string().max(300), text: z.string().max(100_000),
      versand: z.enum(['ENTWURF', 'SOFORT', 'GEPLANT']), zeitpunkt: z.string().datetime({ offset: true }).nullish(),
    }).parse(req.body);
    if (!can(req, P_RS.edit)) throw new BusinessError('Einladungen entstehen als Rundschreiben – dazu fehlt das Recht „Rundschreiben verfassen“.', 403);
    if (b.versand !== 'ENTWURF' && !can(req, P_RS.execute)) throw new BusinessError('Zum Senden bzw. Terminieren fehlt das Recht „Rundschreiben senden“.', 403);
    const r = await change(req, (tx) => einladungSpeichern(tx, id, b, absender(req), heute()), { action: 'VS_EINLADUNG' });
    if (b.versand === 'SOFORT') void versandStarten(r.rs_id, app.log);
    return r;
  });

  app.delete('/vorstand/sitzungen/:id/einladung/plan', pflege, async (req) => {
    if (!can(req, P_RS.execute)) throw new BusinessError('Dazu fehlt das Recht „Rundschreiben senden“.', 403);
    const { id } = pId.parse(req.params);
    await change(req, (tx) => einladungPlanAufheben(tx, id, absender(req)), { action: 'VS_EINLADUNG' });
    return { text: 'Terminierung aufgehoben – die Einladung bleibt als Entwurf.' };
  });

  // ---------------------------------------------------------------- Teilnehmer
  app.post('/vorstand/sitzungen/:id/vorstand', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await change(req, async (tx) => {
      const [s] = await tx`select status from tco.vs_sitzungen where id = ${id}`;
      if (!s) throw new BusinessError('Die Sitzung gibt es nicht (mehr).', 404);
      if (s.status === 'FREIGEGEBEN') throw new BusinessError('Das Protokoll ist freigegeben.');
      return { neu: await vorstandEintragen(tx, id), absagen: await rueckmeldungenUebernehmen(tx, id) };
    }, { action: 'VS_TEILNEHMER' });
    return { ...r, text: `${r.neu} Vorstandsmitglied${r.neu === 1 ? '' : 'er'} ergänzt${r.absagen ? `, ${r.absagen} Absage${r.absagen === 1 ? '' : 'n'} als entschuldigt übernommen` : ''}.` };
  });

  app.post('/vorstand/sitzungen/:id/teilnahme', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ status: teilnahme }).parse(req.body);
    await change(req, (tx) => teilnahmeAlle(tx, id, b.status, wer(req)), { action: 'VS_TEILNEHMER' });
    return { text: 'Gesichert.' };
  });

  app.put('/vorstand/teilnehmer/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ status: teilnahme }).parse(req.body);
    await change(req, (tx) => teilnahmeSetzen(tx, id, b.status, wer(req)), { action: 'VS_TEILNEHMER' });
    return { text: 'Gesichert.' };
  });

  app.post('/vorstand/sitzungen/:id/gaeste', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ name: z.string().trim().min(1, 'Bitte einen Namen angeben.').max(120), rolle: text(120), status: teilnahme.optional() }).parse(req.body);
    return { id: await change(req, (tx) => gastAnlegen(tx, id, b, wer(req)), { action: 'VS_TEILNEHMER' }), text: 'Gast eingetragen.' };
  });

  app.delete('/vorstand/teilnehmer/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => teilnehmerLoeschen(tx, id, wer(req)), { action: 'VS_TEILNEHMER' });
    return { text: 'Teilnehmer entfernt.' };
  });

  // ---------------------------------------------------------------- Tagesordnung
  app.post('/vorstand/sitzungen/:id/tops', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = topSchema.parse(req.body);
    return { id: await change(req, (tx) => topAnlegen(tx, id, b, wer(req)), { action: 'VS_TOP' }) };
  });

  app.put('/vorstand/tops/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = topSchema.parse(req.body);
    await change(req, (tx) => topAendern(tx, id, b, wer(req)), { action: 'VS_TOP' });
    return { text: 'Gesichert.' };
  });

  /**
   * „Folie generieren“: Folien aus dem TOP – Beschreibung aus den Aufgaben mit Verantwortlich „Präsentation“, sonst aus dem
   * Protokolltext (Regeln in praesentation/folie.ts). Nur die Inhaltsfolien in der TCO-Standardvorlage, ohne Titel- und Schlussfolie.
   */
  app.post('/vorstand/tops/:id/folie', { preHandler: requireAuth(P_VS.folie) }, async (req) => {
    const { id } = pId.parse(req.params);
    const [t] = await DB`select t.id, t.titel, t.text, s.jahr, coalesce(s.datum, current_date)::text as datum
                           from tco.vs_tops t join tco.vs_sitzungen s on s.id = t.sitzung_id where t.id = ${id}`;
    if (!t) throw new BusinessError('Den Tagesordnungspunkt gibt es nicht (mehr).', 404);
    const aufgaben = await DB`select text, verantwortlich from tco.vs_eintraege where top_id = ${id} and art = 'AUFGABE' order by pos, id`;
    const jahr = Number(t.jahr) || Number(heute().slice(0, 4));
    const kpis = new Set((await katalog(DB, jahr)).kpis.map((k) => k.key));
    const adresse = (await portalUrl())?.replace(/^https?:\/\//, '') ?? '';
    const r = folienAusTop({ titel: t.titel as string, text: (t.text as string) ?? null, aufgaben: aufgaben.map((a) => ({ text: a.text as string, verantwortlich: (a.verantwortlich as string) ?? null })) },
      { kpi: (k) => kpis.has(k), diagramm: (k) => !!DIAGRAMME[k], tabelle: (k) => !!TABELLEN[k] },
      { aktiv: (app) => appAktiv('tco', app), adresse });
    const datei = await ausKorb(DB, r.eintraege, { jahr, titel: t.titel as string }, { rahmen: false });
    const name = `${(t.titel as string).replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Folie'}.pptx`;
    return { name, datei: datei.toString('base64'), folien: folienplan(r.eintraege).length, thema: r.thema, quelle: r.quelle, hinweise: r.hinweise };
  });

  // ---------------------------------------------------------------- Folien (Eintragsart FOLIE, praesentation/folien.ts)
  const folieRechte = { preHandler: requireAuth(P_VS.folie) };
  const folieAntwort = (name: string, r: { datei: Buffer; hinweise: string[]; anzahl: number }) =>
    ({ name: `${name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Folien'}.pptx`, datei: r.datei.toString('base64'), folien: r.anzahl, hinweise: r.hinweise });
  const kontext = async (topId: number) => {
    const k = await folienKontext(DB, topId);
    if (!k) throw new BusinessError('Den Tagesordnungspunkt gibt es nicht (mehr).', 404);
    return k;
  };
  /** gesicherte Folien (Einträge) mit Kontext, Reihenfolge TOP, dann Eintrag */
  const gesicherte = async (wo: { eintrag?: number; top?: number; sitzung?: number }) => {
    const rows = await DB`
      select x.id, x.top_id, x.text, x.folie from tco.vs_eintraege x join tco.vs_tops t on t.id = x.top_id
       where x.art = 'FOLIE'
         and (${wo.eintrag ?? null}::int is null or x.id = ${wo.eintrag ?? null}::int)
         and (${wo.top ?? null}::int is null or x.top_id = ${wo.top ?? null}::int)
         and (${wo.sitzung ?? null}::int is null or t.sitzung_id = ${wo.sitzung ?? null}::int)
       order by t.pos, t.id, x.pos, x.id`;
    const k = new Map<number, FolienKontext>();
    const out: { folie: Partial<FolieDaten>; kontext: FolienKontext }[] = [];
    for (const r of rows) {
      const tid = Number(r.top_id);
      if (!k.has(tid)) k.set(tid, await kontext(tid));
      out.push({ folie: { ...(r.folie as FolieDaten), titel: r.text as string }, kontext: k.get(tid)! });
    }
    return out;
  };

  /** Folie im TOP nach oben/unten schieben */
  app.post('/vorstand/eintraege/:id/verschieben', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ richtung: z.union([z.literal(-1), z.literal(1)]) }).parse(req.body);
    const ok = await change(req, (tx) => folieVerschieben(tx, id, b.richtung, wer(req)), { action: 'VS_EINTRAG' });
    return { verschoben: ok };
  });
  /** „Zur Folie“ (aus jedem Diagramm): Sitzungen mit offenem Protokoll und ihre Tagesordnungspunkte */
  app.get('/vorstand/folien/ziele', { preHandler: requireAuth(P_VS.folie) }, async (req) => {
    if (!can(req, P_VS.edit)) return { sitzungen: [] };
    return { sitzungen: await folienZiele(DB) };
  });

  /** Layouts und Inhalte zur Auswahl (Katalog der Präsentationen) */
  app.get('/vorstand/folien/katalog', folieRechte, async (req) => {
    const q = z.object({ jahr: z.coerce.number().int().min(2000).max(2100).default(() => Number(heute().slice(0, 4))) }).parse(req.query);
    return { layouts: LAYOUTS, ...(await katalog(DB, q.jahr)) };
  });
  /** Voransicht einer (auch ungesicherten) Folie: Inhalte je Bereich mit den Daten von heute */
  app.post('/vorstand/folien/voransicht', folieRechte, async (req) => {
    const b = z.object({ top_id: nr, folie: folieSchema }).parse(req.body);
    return (await folieAufloesen(DB, b.folie, await kontext(b.top_id))).vorschau;
  });
  /** ungesicherte Folie aus der Pflegemaske herunterladen */
  app.post('/vorstand/folien/pptx', folieRechte, async (req) => {
    const b = z.object({ top_id: nr, folie: folieSchema }).parse(req.body);
    return folieAntwort(b.folie.titel || 'Folie', await folienPptx(DB, [{ folie: b.folie, kontext: await kontext(b.top_id) }]));
  });
  app.post('/vorstand/eintraege/:id/pptx', folieRechte, async (req) => {
    const { id } = pId.parse(req.params);
    const l = await gesicherte({ eintrag: id });
    if (!l.length) throw new BusinessError('Die Folie gibt es nicht (mehr).', 404);
    return folieAntwort(l[0].folie.titel || 'Folie', await folienPptx(DB, l));
  });
  app.post('/vorstand/tops/:id/folien/pptx', folieRechte, async (req) => {
    const { id } = pId.parse(req.params);
    const l = await gesicherte({ top: id });
    if (!l.length) throw new BusinessError('Dieser Tagesordnungspunkt hat keine Folien.');
    return folieAntwort(`Folien TOP ${l[0].kontext.top_nr} ${l[0].kontext.top_titel}`, await folienPptx(DB, l));
  });
  /**
   * Alle Folien der Sitzung; vorn ein Deckblatt (L25), wenn die erste Folie keine Titelfolie (L11/L25) ist.
   * `deckblatt: false` (Body oder Query) schaltet es ab. Ohne Folien: nur das Deckblatt (sonst Fehler).
   */
  app.post('/vorstand/sitzungen/:id/folien/pptx', folieRechte, async (req) => {
    const { id } = pId.parse(req.params);
    const l = await gesicherte({ sitzung: id });
    const deck = deckblattNoetig(deckblattGewuenscht(req.body, req.query), l);
    if (!l.length && !deck) throw new BusinessError('Diese Sitzung hat keine Folien.');
    const sk = await sitzungKontext(DB, id);
    if (!sk) throw new BusinessError('Die Sitzung gibt es nicht (mehr).', 404);
    const liste = deck ? [{ folie: deckblattFolie(), kontext: sk }, ...l] : l;
    return folieAntwort(`Folien ${sk.sitzung_nr} ${sk.sitzung_titel}`, await folienPptx(DB, liste));
  });
  /** Folien des gleichnamigen bzw. verketteten TOP der letzten früheren Sitzung derselben Art übernehmen */
  app.post('/vorstand/tops/:id/folien/vorjahr', { preHandler: requireAuth(P_VS.edit) }, async (req) => {
    const { id } = pId.parse(req.params);
    folieRecht(req, 'FOLIE');
    const n = await change(req, (tx) => folienAusVorjahr(tx, id, wer(req)), { action: 'VS_EINTRAG' });
    return { anzahl: n, text: n ? `${n} ${n === 1 ? 'Folie' : 'Folien'} aus der letzten Sitzung übernommen.` : 'In der letzten Sitzung dieser Art gab es zu diesem Punkt keine Folien.' };
  });

  app.delete('/vorstand/tops/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => topLoeschen(tx, id, wer(req)), { action: 'VS_TOP' });
    return { text: 'Tagesordnungspunkt gelöscht.' };
  });

  app.post('/vorstand/sitzungen/:id/reihenfolge', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ tops: z.array(nr).max(200) }).parse(req.body);
    await change(req, (tx) => topsOrdnen(tx, id, b.tops, wer(req)), { action: 'VS_TOP' });
    return { text: 'Reihenfolge gesichert.' };
  });

  // ---------------------------------------------------------------- Beschlüsse, Aufgaben, Infos
  app.post('/vorstand/tops/:id/eintraege', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = eintragSchema.parse(req.body);
    folieRecht(req, b.art);
    return { id: await change(req, (tx) => eintragAnlegen(tx, id, b, wer(req)), { action: 'VS_EINTRAG' }) };
  });

  app.put('/vorstand/eintraege/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = eintragSchema.parse(req.body);
    folieRecht(req, b.art);
    await change(req, (tx) => eintragAendern(tx, id, b, wer(req)), { action: 'VS_EINTRAG' });
    return { text: 'Gesichert.' };
  });

  app.delete('/vorstand/eintraege/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => eintragLoeschen(tx, id, wer(req)), { action: 'VS_EINTRAG' });
    return { text: 'Eintrag gelöscht.' };
  });

  /** Aufgabe abhaken – auch nach der Freigabe und aus dem Arbeitsvorrat */
  app.post('/vorstand/aufgaben/:id/erledigt', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ erledigt: z.boolean() }).parse(req.body);
    await change(req, (tx) => aufgabeErledigt(tx, id, b.erledigt, wer(req)), { action: 'VS_AUFGABE' });
    return { text: b.erledigt ? 'Erledigt.' : 'Wieder offen.' };
  });

  // ---------------------------------------------------------------- Anlagen
  app.post('/vorstand/sitzungen/:id/anlagen', { ...pflege, bodyLimit: 25 * 1024 * 1024 }, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ top_id: nr.nullish(), dateien: dateienSchema.max(20) }).parse(req.body);
    const dateien = b.dateien.map((d) => ({ name: d.name, inhalt: Buffer.from(d.data.replace(/^data:[^,]*,/, ''), 'base64') }));
    await change(req, async (tx) => {
      for (const d of dateien) await anlageAnlegen(tx, id, { top_id: b.top_id ?? null, dateiname: d.name, mime: dateityp(d.name, null, d.inhalt), inhalt: d.inhalt }, wer(req));
    }, { action: 'VS_ANLAGE' });
    return { text: `${dateien.length} Anlage${dateien.length === 1 ? '' : 'n'} gesichert.` };
  });

  /** Verknüpfung (URL) als Anlage zur Sitzung oder zum Tagesordnungspunkt */
  app.post('/vorstand/sitzungen/:id/links', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ top_id: nr.nullish(), url: z.string().trim().min(1, 'Bitte die Adresse angeben.').max(2000), bezeichnung: z.string().max(200).nullish() }).parse(req.body);
    await change(req, (tx) => linkAnlegen(tx, id, { top_id: b.top_id ?? null, url: b.url, bezeichnung: b.bezeichnung ?? null }, wer(req)), { action: 'VS_ANLAGE' });
    return { text: 'Verknüpfung hinzugefügt.' };
  });

  app.get('/vorstand/sitzungen/:id/anlagen/:aid', lesen, async (req, reply) => {
    const p = z.object({ id: nr, aid: nr }).parse(req.params);
    const [a] = await DB`select dateiname, mime, inhalt, url from tco.vs_anlagen where id = ${p.aid} and sitzung_id = ${p.id}`;
    if (!a) throw new BusinessError('Die Anlage gibt es nicht (mehr).', 404);
    if (a.url) return reply.redirect(a.url as string);
    const mime = a.mime === 'text/markdown' ? 'text/plain; charset=utf-8' : (a.mime as string);
    return reply.type(mime).header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(a.dateiname as string)}`).send(Buffer.from(a.inhalt as Uint8Array));
  });

  app.delete('/vorstand/sitzungen/:id/anlagen/:aid', pflege, async (req) => {
    const p = z.object({ id: nr, aid: nr }).parse(req.params);
    await change(req, (tx) => anlageLoeschen(tx, p.id, p.aid, wer(req)), { action: 'VS_ANLAGE' });
    return { text: 'Anlage gelöscht.' };
  });

  // ---------------------------------------------------------------- Themenparkplatz
  const person = (req: FastifyRequest) => ({ name: wer(req), userId: req.user?.id ?? null, alle: can(req, P_VS.edit) });
  const datei = (d: { name: string; data: string }) => {
    const inhalt = Buffer.from(d.data.replace(/^data:[^,]*,/, ''), 'base64');
    return { dateiname: d.name, mime: dateityp(d.name, null, inhalt), inhalt };
  };

  app.get('/vorstand/themen', lesen, async (req) => {
    const q = z.object({ offen: z.enum(['0', '1']).optional() }).parse(req.query);
    const cfg = await cfgLesen(DB);
    return {
      themen: await themenLesen(DB, { offen: q.offen !== '0', userId: req.user?.id ?? null, stichtag: heute() }),
      // Vorschläge für den Einreicher
      vorstand: (await vorstandLesen(DB, cfg.gruppe_id)).map((m) => (m.name.includes(',') ? m.name.split(',').map((x) => x.trim()).reverse().join(' ') : m.name)),
      ich: wer(req), ...rechte(req),
    };
  });

  /** Thema mit Checklistenschritten, Anmerkungen (Verlauf) und Prüfung der Hash-Kette */
  app.get('/vorstand/themen/:id', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const t = await themaLesen(DB, id, req.user?.id ?? null, heute());
    const darf = await darfSchritte(DB, id, person(req));
    const schritte = await schritteLesen(DB, { themaIds: [id], stichtag: heute() });
    return {
      ...t, schritte: darf ? await mitLinks(DB, schritte, (await portalUrl()) ?? '', heute()) : schritte, schritte_pflege: darf,
      anmerkungen: await anmerkungenLesen(DB, id, { userId: req.user?.id ?? null }), pruefung: await verlaufPruefen(DB, id),
    };
  });

  /** Thema einreichen – samt Anlagen (Dateien und Links) */
  app.post('/vorstand/themen', { ...lesen, bodyLimit: 40 * 1024 * 1024 }, async (req) => {
    const b = themaSchema.extend({ dateien: z.array(z.object({ name: z.string().trim().min(1).max(250), data: z.string() })).max(20).default([]), links: z.array(linkSchema).max(20).default([]) }).parse(req.body);
    const p = person(req);
    const id = await change(req, async (tx) => {
      const id = await themaAnlegen(tx, b, p);
      // der Einreicher darf seine Anlagen immer anhängen
      for (const d of b.dateien) await themaAnlageAnlegen(tx, id, datei(d), { ...p, alle: true });
      for (const l of b.links) await themaAnlageAnlegen(tx, id, l, { ...p, alle: true });
      return id;
    }, { action: 'VS_THEMA' });
    return { id, text: `Thema „${b.titel}“ geparkt.` };
  });

  app.put('/vorstand/themen/:id', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = themaSchema.parse(req.body);
    await change(req, (tx) => themaAendern(tx, id, b, person(req)), { action: 'VS_THEMA' });
    return { text: 'Gesichert.' };
  });

  app.post('/vorstand/themen/:id/abschliessen', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ abgeschlossen: z.boolean(), grund: text(500), offene_entfallen: z.boolean().default(false) }).parse(req.body);
    await change(req, (tx) => themaAbschliessen(tx, id, b.abgeschlossen, b.grund ?? null, person(req), { offeneEntfallen: b.offene_entfallen }), { action: 'VS_THEMA', reason: b.grund ?? null });
    return { text: b.abgeschlossen ? 'Thema abgeschlossen.' : 'Thema wieder geparkt.' };
  });

  app.delete('/vorstand/themen/:id', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => themaLoeschen(tx, id, person(req)), { action: 'VS_THEMA' });
    return { text: 'Thema gelöscht.' };
  });

  app.post('/vorstand/themen/:id/anlagen', { ...lesen, bodyLimit: 25 * 1024 * 1024 }, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ dateien: dateienSchema.max(20) }).parse(req.body);
    await change(req, async (tx) => { for (const d of b.dateien) await themaAnlageAnlegen(tx, id, datei(d), person(req)); }, { action: 'VS_THEMA' });
    return { text: `${b.dateien.length} Anlage${b.dateien.length === 1 ? '' : 'n'} gesichert.` };
  });

  app.post('/vorstand/themen/:id/links', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = linkSchema.parse(req.body);
    await change(req, (tx) => themaAnlageAnlegen(tx, id, b, person(req)), { action: 'VS_THEMA' });
    return { text: 'Verknüpfung hinzugefügt.' };
  });

  app.get('/vorstand/themen/:id/anlagen/:aid', lesen, async (req, reply) => {
    const p = z.object({ id: nr, aid: nr }).parse(req.params);
    const [a] = await DB`select dateiname, mime, inhalt, url from tco.vs_themen_anlagen where id = ${p.aid} and thema_id = ${p.id}`;
    if (!a) throw new BusinessError('Die Anlage gibt es nicht (mehr).', 404);
    if (a.url) return reply.redirect(a.url as string);
    const mime = a.mime === 'text/markdown' ? 'text/plain; charset=utf-8' : (a.mime as string);
    return reply.type(mime).header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(a.dateiname as string)}`).send(Buffer.from(a.inhalt as Uint8Array));
  });

  app.delete('/vorstand/themen/:id/anlagen/:aid', lesen, async (req) => {
    const p = z.object({ id: nr, aid: nr }).parse(req.params);
    await change(req, (tx) => themaAnlageLoeschen(tx, p.id, p.aid, person(req)), { action: 'VS_THEMA' });
    return { text: 'Anlage gelöscht.' };
  });

  /** Themen für eine Sitzung: vorgeschlagen (Sitzung im Zeitraum) und weitere geparkte */
  app.get('/vorstand/sitzungen/:id/themen', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    return themenFuerSitzung(DB, id, req.user?.id ?? null, heute());
  });

  /** Themen als Tagesordnungspunkte übernehmen */
  app.post('/vorstand/sitzungen/:id/themen', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ ids: z.array(nr).min(1, 'Bitte mindestens ein Thema wählen.').max(100) }).parse(req.body);
    const n = await change(req, (tx) => themenZuordnen(tx, id, b.ids, wer(req)), { action: 'VS_THEMA' });
    return { zugeordnet: n, text: n ? `${n} Thema${n === 1 ? '' : 'en'} in die Tagesordnung übernommen.` : 'Keines der Themen ist noch geparkt.' };
  });

  /** geparkte Themen in dieses (geparkte) Thema zusammenführen – lässt sich je Thema wieder trennen */
  app.post('/vorstand/themen/:id/zusammenfuehren', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ ids: z.array(nr).min(1, 'Bitte mindestens ein Thema wählen.').max(50) }).parse(req.body);
    const n = await change(req, (tx) => themenZusammenfuehren(tx, id, b.ids, person(req)), { action: 'VS_THEMA' });
    return { zusammengefuehrt: n, text: `${n} Thema${n === 1 ? '' : 'en'} zusammengeführt.` };
  });

  /** zusammengeführtes Thema wieder trennen (steht danach wieder für sich im Parkplatz) */
  app.post('/vorstand/themen/:id/trennen', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await change(req, (tx) => themaTrennen(tx, id, person(req)), { action: 'VS_THEMA' });
    return { text: `Von „${r.haupt}“ getrennt – das Thema ist wieder geparkt.` };
  });

  /** zugeordnetes Thema wieder parken (nicht dazu gekommen) */
  app.post('/vorstand/themen/:id/parken', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await change(req, (tx) => themaParken(tx, id, wer(req)), { action: 'VS_THEMA' });
    return { ergebnis: r, text: r === 'ENTFERNT' ? 'Thema wieder geparkt – aus der Tagesordnung entfernt.' : 'Thema wieder geparkt – der Punkt ist als vertagt markiert.' };
  });

  /** beliebigen Tagesordnungspunkt in den Themenparkplatz verschieben (neues Thema mit Priorität und Zeitraum bzw. Thema wieder parken) */
  app.post('/vorstand/tops/:id/parken', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ prioritaet: z.coerce.number().int().min(1).max(3).default(2).transform((p) => p as 1 | 2 | 3), von: datum, bis: datum }).partial({ von: true, bis: true }).parse(req.body ?? {});
    const r = await change(req, (tx) => topParken(tx, id, { prioritaet: b.prioritaet ?? 2, von: b.von ?? '', bis: b.bis ?? '' }, { name: wer(req), userId: req.user?.id ?? null }), { action: 'VS_THEMA' });
    return { ...r, text: `In den Themenparkplatz verschoben – ${r.ergebnis === 'ENTFERNT' ? 'aus der Tagesordnung entfernt' : 'der Punkt ist als vertagt markiert'}.` };
  });

  // ---------------------------------------------------------------- Checklistenschritte, Anmerkungen, Helfer, Link
  await schritteRoutes(app);

  // ---------------------------------------------------------------- Verlauf über mehrere Sitzungen (Kette)
  /** Punkte anderer Sitzungen zum Verketten (gleichnamige zuerst); top = Punkt bzw. thema = Thema, für das gewählt wird */
  app.get('/vorstand/punkte', lesen, async (req) => {
    const q = z.object({ top: nr.optional(), thema: nr.optional(), suche: z.string().max(200).optional() }).parse(req.query);
    let titel: string | null = null, ohneSitzung: number | null = null, ohneKette: number | null = null;
    if (q.top) {
      const [t] = await DB`select titel from tco.vs_tops where id = ${q.top}`;
      if (!t) throw new BusinessError('Den Tagesordnungspunkt gibt es nicht (mehr).', 404);
      const k = await ketteVonTop(DB, q.top);
      titel = t.titel as string; ohneSitzung = k.sitzung_id; ohneKette = k.kette;
    } else if (q.thema) {
      const t = await themaLesen(DB, q.thema, req.user?.id ?? null, heute());
      titel = t.titel; ohneKette = t.kette;
    }
    return { punkte: await punkteZurAuswahl(DB, { titel, suche: q.suche ?? null, ohneSitzung, ohneKette }) };
  });

  /** Punkt mit einem Punkt einer anderen Sitzung verketten bzw. die Verkettung lösen */
  app.post('/vorstand/tops/:id/verketten', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ mit: nr }).parse(req.body);
    await change(req, (tx) => topVerketten(tx, id, b.mit), { action: 'VS_TOP' });
    return { text: 'Verkettet – der Verlauf steht jetzt bei beiden Punkten.' };
  });
  app.delete('/vorstand/tops/:id/verketten', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => topLoesen(tx, id), { action: 'VS_TOP' });
    return { text: 'Verkettung gelöst.' };
  });
  /** Thema mit einem Punkt einer Sitzung verketten (z. B. ein neu geparktes Thema mit seiner Vorgeschichte) */
  app.post('/vorstand/themen/:id/verketten', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ mit: nr }).parse(req.body);
    await change(req, (tx) => themaVerketten(tx, id, b.mit), { action: 'VS_THEMA' });
    return { text: 'Verkettet – der Verlauf steht jetzt beim Thema.' };
  });

  // ---------------------------------------------------------------- PDF
  // ---------------------------------------------------------------- Anwesenheit der Mitglieder per QR-Code (anwesenheit.ts)
  app.get('/vorstand/sitzungen/:id/anwesenheit', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    await sitzungLesen(DB, id);
    const pflegt = can(req, P_VS.edit);
    // Mitglieder zur Auswahl für den Eintrag von Hand – nur mit Pflegerecht
    const mitglieder = pflegt
      ? (await DB`select adrnr, vorname, nachname from tco.mitglieder where austritt is null or austritt >= current_date order by lower(nachname), lower(vorname)`)
        .map((m) => ({ adrnr: m.adrnr as string, name: `${m.nachname ?? ''}, ${m.vorname ?? ''}`.replace(/^, |, $/g, '') }))
      : [];
    return { ...(await anwesenheitLesen(DB, id, { mitCode: pflegt, portal: await portalUrl() })), pflege: pflegt, mitglieder };
  });
  /** Erfassung öffnen/schließen, neuen Code vergeben */
  app.post('/vorstand/sitzungen/:id/anwesenheit/erfassung', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ offen: z.boolean(), neu: z.boolean().default(false) }).parse(req.body);
    return { text: await change(req, (tx) => erfassungSetzen(tx, id, b.offen, b.neu, wer(req)), { action: 'VS_ANWESENHEIT', reason: b.offen ? 'geöffnet' : 'geschlossen' }) };
  });
  /** von Hand eintragen oder Eintrag entfernen */
  app.post('/vorstand/sitzungen/:id/anwesenheit', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ adrnr: z.string().trim().min(1).max(20), dabei: z.boolean() }).parse(req.body);
    return { text: await change(req, (tx) => anwesenheitSetzen(tx, id, b.adrnr, b.dabei, wer(req)), { action: 'VS_ANWESENHEIT', reason: 'von Hand' }) };
  });
  /**
   * Seite nach dem Scannen (jedes angemeldete Mitglied, kein Vorstandsrecht): Sitzung zum Code anzeigen und die eigene
   * Anwesenheit bestätigen. Die Person kommt allein aus der Anmeldung (tco.mitglied_benutzer).
   */
  const scan = z.object({ s: z.coerce.number().int().positive(), c: z.string().min(12).max(64) });
  const eigenesMitglied = async (req: FastifyRequest) => {
    const [m] = req.user?.id ? await DB`select m.adrnr, m.vorname, m.nachname from tco.mitglied_benutzer a join tco.mitglieder m on m.adrnr = a.adrnr where a.benutzer_id = ${req.user.id}` : [];
    return m ? { adrnr: m.adrnr as string, name: `${m.vorname ?? ''} ${m.nachname ?? ''}`.trim() } : null;
  };
  app.get('/vorstand/anwesenheit/scan', { preHandler: requireAuth() }, async (req) => {
    const q = scan.parse(req.query);
    const s = await sitzungZumCode(DB, q.s, q.c);
    const m = await eigenesMitglied(req);
    const [da] = m ? await DB`select 1 from tco.vs_anwesenheit where sitzung_id = ${q.s} and adrnr = ${m.adrnr}` : [];
    return { sitzung: s, mitglied: m?.name ?? null, eingetragen: !!da };
  });
  app.post('/vorstand/anwesenheit/scan', { preHandler: requireAuth() }, async (req) => {
    const b = scan.parse(req.body);
    const m = await eigenesMitglied(req);
    if (!m) throw new BusinessError('Ihr Benutzer ist keinem Mitglied zugeordnet – die Anwesenheit bestätigen nur Mitglieder. Bitte bei der Sitzungsleitung melden.', 403);
    const r = await change(req, (tx) => einchecken(tx, b.s, b.c, m.adrnr, m.name || wer(req)), { action: 'VS_ANWESENHEIT', reason: 'QR-Code' });
    return { eingetragen: true, text: r.neu ? `Danke, ${m.name} – Ihre Anwesenheit bei „${r.titel}“ ist eingetragen.` : `Sie stehen bereits auf der Anwesenheitsliste von „${r.titel}“.` };
  });

  app.get('/vorstand/sitzungen/:id/pdf', lesen, async (req, reply) => {
    const { id } = pId.parse(req.params);
    const { pdf, titel } = await protokollPdf(DB, await vereinLesen(), id);
    return reply.type('application/pdf').header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(`${titel}.pdf`)}`).send(pdf);
  });

  // ---------------------------------------------------------------- Import alter Protokolle (Markdown, auch als ZIP mit Anlagen)
  app.post('/vorstand/import', { ...pflege, bodyLimit: 200 * 1024 * 1024 }, async (req) => {
    const b = z.object({
      dateien: dateienSchema, uebernehmen: z.boolean().default(false), veranstaltung: z.boolean().default(true), freigeben: z.boolean().default(true),
    }).parse(req.body);
    const dateien = dekodiert(b.dateien);
    const zeilen = await change(req, (tx) => importAusfuehren(tx, dateien, { schreiben: b.uebernehmen, veranstaltung: b.veranstaltung, freigeben: b.freigeben }, wer(req), markdownLesen),
      { action: 'VS_IMPORT', reason: b.dateien.map((d) => d.name).join(', ').slice(0, 500) });
    const n = zeilen.filter((z) => z.sitzung_id).length;
    return { zeilen, uebernommen: n, text: b.uebernehmen ? `${n} Protokoll${n === 1 ? '' : 'e'} übernommen.` : undefined };
  });
}
