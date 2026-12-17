import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { dateityp } from '../../../../server/src/lib/dateityp.js';
import { ImmichError } from '../../../../server/src/lib/immich.js';
import { IMMICH_VORSCHAU, immichLesen } from '../immich.js';
import { DB, paperless, plAktiv, vereinLesen } from '../verein.js';
import {
  aufgabenLesen, beschluesseLesen, cfgLesen, cfgSpeichern, eintragAendern, eintragAnlegen,
  eintragLoeschen, eventSetzen, eventsZurAuswahl, gastAnlegen, P_VS, rueckmeldungenUebernehmen, sitzungAendern, sitzungAnlegen,
  sitzungenLesen, sitzungLesen, sitzungLoeschen, statusSetzen, teilnahmeAlle, teilnahmeSetzen, teilnehmerLoeschen, topAendern, topAnlegen, topLoeschen,
  topsOrdnen, vorstandEintragen, vorstandLesen,
} from './logik.js';
import { markdownLesen } from './markdown.js';
import { ablageAnstossen, anlageSenden, dateiAus, DATEI_SPALTEN } from './anlagen-ablage.js';
import { protokollPdf } from './pdf.js';
import { anwesenheitLesen, anwesenheitSetzen, einchecken, erfassungSetzen, sitzungZumCode } from './anwesenheit.js';
import { istGv, kennzahlenUebersicht, STATUS_TEXT, TEILNAHME_TEXT } from './regeln.js';
import { themaLesen, themenLesen, themenZaehlen } from './themen.js';
import { heute } from '../format.js';
import { P_JUB } from '../jubilaeen/routes.js';
import { P_RS } from '../rundschreiben/routes.js';
import { versandStarten } from '../rundschreiben/versand.js';
import {
  ehrungenInTop, ehrungenLesen, ehrungenVermerken, einladungLesen, einladungPlanAufheben, einladungSpeichern, sitzungChecklisteLesen,
  sitzungChecklisteZuordnen, sitzungSchrittAbhaken,
} from './gv.js';
import { ketteVonTop, punkteZurAuswahl, themaVerketten, topLoesen, topVerketten } from './verlauf.js';
import { mitLinks, mitZaehlern, offeneZaehlen, schritteLesen, type Zugriff } from './schritte.js';
import { aufgabeZurZeile, aufgabeZurZeileEntfernen, zeileErledigt, zeilenUebernehmen } from './protokoll-aufgabe.js';
import { schritteRoutes } from './schritte-routes.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { meinMitglied, person, rechte, folieRecht, wer, nr, pId, text, teilnahme, kopfSchema, topSchema, eintragSchema, dateienSchema, dekodiert } from './routen-basis.js';
import { anlageAnlegen, anlageLoeschen, linkAnlegen } from './anlagen.js';
import { importAusfuehren } from './protokoll-import.js';
import { folienRoutes } from './folien-routes.js';
import { projekteZurWahl, topProjektSetzen } from './projekt.js';
import { themenRoutes } from './themen-routes.js';
import { signaturRoutes } from './signatur-routes.js';
import { beschlussQrRoutes } from './beschluss-qr-routes.js';
import { abschliessen } from './beschluss-qr.js';
import { umlaufRoutes } from './umlauf-routes.js';
import { wahlRoutes } from './wahl-routes.js';
import { ressortRoutes } from './ressort-routes.js';
import { kapazitaetRoutes } from './kapazitaet-routes.js';
import { umlaufCfgLesen, umlaufCfgSpeichern, umlaufZaehler } from './umlauf.js';
import { korrespondentVon, protokollAblegen } from './protokoll-ablage.js';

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

const zugriff = (req: FastifyRequest): Zugriff => ({ name: wer(req), userId: req.user?.id ?? null, alle: can(req, P_VS.edit) });

export async function vorstandRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_VS.display) };
  const pflege = { preHandler: requireAuth(P_VS.edit) };

  app.get('/vorstand', lesen, async (req) => {
    const q = z.object({ jahr: z.coerce.number().int().min(1900).max(2999).optional(), suche: z.string().max(200).optional() }).parse(req.query);
    const cfg = await cfgLesen(DB);
    // Jahresauswahl: nur Jahre mit mindestens einem Beschluss (Sitzung oder angenommener Umlauf), dazu ein gewähltes Jahr
    const jahre = (await DB`
      select jahr from (
        select s.jahr from tco.vs_sitzungen s join tco.vs_tops t on t.sitzung_id = s.id join tco.vs_eintraege x on x.top_id = t.id and x.art = 'BESCHLUSS'
        union select nr_jahr from tco.vs_umlauf where status = 'ANGENOMMEN' and nr_jahr is not null
        union select ${q.jahr ?? null}::int
      ) j where jahr is not null order by jahr desc`).map((r) => Number(r.jahr));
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
      // Umlaufbeschlüsse: laufend, davon ohne eigene Stimme, noch nicht im Protokoll
      umlauf: await umlaufZaehler(DB, (await meinMitglied(DB, req.user?.id))?.adrnr ?? null),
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
    const schritte = await mitZaehlern(DB, await schritteLesen(DB, { offen: q.offen === '1', stichtag: heute() }), { userId: req.user?.id ?? null, nurGeteilt: false });
    return {
      aufgaben: await aufgabenLesen(DB, { offen: q.offen === '1', ohneAufgabe: true }), schritte: can(req, P_VS.edit) ? await mitLinks(DB, schritte, (await portalUrl()) ?? '', heute()) : schritte,
      /** für den Filter „nur meine“ */
      ich: await meinMitglied(DB, req.user?.id),
    };
  });

  /** Einstellungen (Kapitel „Vorstandssitzungen“ unter Administration → Einstellungen): Vorstandsgruppe und Generalversammlung */
  app.get('/vorstand/einstellungen', pflege, async () => {
    const cfg = await cfgLesen(DB);
    return {
      cfg, vorstand: await vorstandLesen(DB, cfg.gruppe_id), umlauf: await umlaufCfgLesen(DB),
      gruppen: (await DB`select id, name, parent_id from tco.kal_gruppen where aktiv order by lower(name), id`).map((g) => ({ id: Number(g.id), name: g.name as string, parent_id: g.parent_id == null ? null : Number(g.parent_id) })),
    };
  });

  app.put('/vorstand/einstellungen', pflege, async (req) => {
    const b = z.object({
      gruppe_id: nr.nullable(),
      // Generalversammlung: Jahr der letzten Wahl, Wahlturnus, Einladungsfrist, Checkliste
      wahl_letzte: z.coerce.number().int().min(1900).max(2999).optional(), wahl_turnus: z.coerce.number().int().min(1).max(10).optional(),
      gv_frist_tage: z.coerce.number().int().min(0).max(120).optional(), gv_checkliste_id: nr.nullable().optional(),
      // Umlaufbeschluss: Grundlage (freie Angabe), Betragsgrenze (leer = keine), Standardfrist, eigene Gruppe. Die Regel ist immer die
      // Zweidrittelmehrheit – ein mitgeschicktes „regel“ wird angenommen und nicht ausgewertet
      umlauf: z.object({
        regel: z.string().max(20).optional(), grundlage: z.string().max(300).nullish(),
        betrag_max: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().min(0).max(10_000_000).nullable()),
        // Zuständigkeiten (Issue 687): bis zu diesem Betrag entscheidet ein Ressort allein (leer = wie die Umlaufgrenze, fehlt = unverändert)
        ressort_betrag_max: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().min(0).max(10_000_000).nullish()),
        frist_tage: z.coerce.number().int().min(2).max(60), gruppe_id: nr.nullable(),
      }).optional(),
    }).parse(req.body);
    const { gruppe_id, umlauf, ...gv } = b;
    await change(req, async (tx) => {
      await cfgSpeichern(tx, gruppe_id, gv);
      if (umlauf) await umlaufCfgSpeichern(tx, { ...umlauf, grundlage: umlauf.grundlage ?? null });
    }, { action: 'VS_CFG' });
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
    const korrespondent = b.status === 'FREIGEGEBEN' ? await korrespondentVon(DB, req.user?.id, wer(req)) : null;
    await change(req, async (tx) => {
      await statusSetzen(tx, id, b.status, wer(req), can(req, P_VS.approve));
      // Korrespondent der Paperless-Ablage: wer den Status „freigegeben“ setzt (bleibt für „erneut ablegen“ stehen)
      if (korrespondent) await tx`update tco.vs_sitzungen set paperless_korrespondent = ${korrespondent} where id = ${id}`;
    }, { action: 'VS_STATUS', reason: b.grund ?? null });
    if (b.status !== 'FREIGEGEBEN') return { text: `Status: ${STATUS_TEXT[b.status]}.` };
    // Freigabe: Protokoll in Paperless ablegen – ein Fehler dort nimmt die Freigabe nicht zurück (protokoll-ablage.ts)
    const r = await protokollAblegen(id, wer(req));
    return { text: `Status: ${STATUS_TEXT[b.status]}. ${r.text}`, warnungen: r.warnungen, paperless: r.ok };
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

  // ---------------------------------------------------------------- Projekt (Issue 692)
  /** Projekte zur Auswahl an Thema, Tagesordnungspunkt und Aufgabe – ohne eigenes Recht auf die App Projekte */
  app.get('/vorstand/projekte', lesen, async (req) => {
    const q = z.object({ auch: nr.optional() }).parse(req.query);
    return { projekte: await projekteZurWahl(DB, q.auch ?? null) };
  });
  /** Projekt am Tagesordnungspunkt = am Thema des Punkts (null löst es) */
  app.put('/vorstand/tops/:id/projekt', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ projekt_id: nr.nullable() }).parse(req.body);
    await change(req, (tx) => topProjektSetzen(tx, id, b.projekt_id, person(req)), { action: 'VS_TOP' });
    return { text: b.projekt_id ? 'Projekt zugeordnet.' : 'Projekt gelöst.' };
  });

  // ---------------------------------------------------------------- Folien (folien-routes.ts)
  await folienRoutes(app);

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
    return change(req, async (tx) => {
      const eid = await eintragAnlegen(tx, id, b, wer(req));
      // Abstimmung per QR-Code aus dem Dialog: schließen, Stimmen übernehmen, Zahlen setzen
      if (b.art === 'BESCHLUSS' && b.abstimmung) await abschliessen(tx, b.abstimmung, eid, b.ergebnis, wer(req));
      // „+ Aufgabe“ legt immer auch die vollwertige Aufgabe am Thema des Punkts an (protokoll-aufgabe.ts)
      return { id: eid, schritt_id: b.art === 'AUFGABE' ? await aufgabeZurZeile(tx, eid, zugriff(req), heute()) : null };
    }, { action: 'VS_EINTRAG' });
  });

  app.put('/vorstand/eintraege/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = eintragSchema.parse(req.body);
    folieRecht(req, b.art);
    await change(req, async (tx) => {
      await eintragAendern(tx, id, b, wer(req));
      if (b.art === 'AUFGABE') await aufgabeZurZeile(tx, id, zugriff(req), heute());
      if (b.art === 'BESCHLUSS' && b.abstimmung) await abschliessen(tx, b.abstimmung, id, b.ergebnis, wer(req));
    }, { action: 'VS_EINTRAG' });
    return { text: 'Gesichert.' };
  });

  app.delete('/vorstand/eintraege/:id', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, async (tx) => { await aufgabeZurZeileEntfernen(tx, id, zugriff(req)); await eintragLoeschen(tx, id, wer(req)); }, { action: 'VS_EINTRAG' });
    return { text: 'Eintrag gelöscht.' };
  });

  /** Aufgabe abhaken – auch nach der Freigabe und aus dem Arbeitsvorrat */
  app.post('/vorstand/aufgaben/:id/erledigt', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ erledigt: z.boolean() }).parse(req.body);
    await change(req, (tx) => zeileErledigt(tx, id, b.erledigt, zugriff(req)), { action: 'VS_AUFGABE' });
    return { text: b.erledigt ? 'Erledigt.' : 'Wieder offen.' };
  });

  /** Protokollzeile(n) ohne Aufgabe als vollwertige Aufgabe übernehmen: eine (id) oder alle offenen – das Protokoll bleibt, wie es ist */
  app.post('/vorstand/aufgaben/uebernehmen', pflege, async (req) => {
    const b = z.object({ id: nr.nullish() }).parse(req.body ?? {});
    const r = await change(req, (tx) => zeilenUebernehmen(tx, b.id ?? null, zugriff(req), heute()), { action: 'VS_SCHRITT' });
    return { ...r, text: r.angelegt ? `${r.angelegt === 1 ? 'Aufgabe' : `${r.angelegt} Aufgaben`} übernommen.${r.ohne ? ` ${r.ohne} bleiben nur im Protokoll (Folie oder abgeschlossenes Thema).` : ''}`
      : 'Nichts zu übernehmen – die Zeilen bleiben nur im Protokoll (Folie oder abgeschlossenes Thema).' };
  });

  // ---------------------------------------------------------------- Anlagen
  app.post('/vorstand/sitzungen/:id/anlagen', { ...pflege, bodyLimit: 25 * 1024 * 1024 }, async (req) => {
    const { id } = pId.parse(req.params);
    // bild: in einer Folie hochgeladene Bilder – nur Bilddateien, Ablage in Immich bzw. im Portal statt in Paperless
    const b = z.object({ top_id: nr.nullish(), dateien: dateienSchema.max(20), bild: z.boolean().default(false) }).parse(req.body);
    const dateien = b.dateien.map((d) => ({ name: d.name, inhalt: Buffer.from(d.data.replace(/^data:[^,]*,/, ''), 'base64') }));
    const ids: number[] = [];
    await change(req, async (tx) => {
      for (const d of dateien) {
        const mime = dateityp(d.name, null, d.inhalt);
        if (b.bild && !/^image\/(png|jpeg|gif)$/.test(mime)) throw new BusinessError(`„${d.name}“ ist kein Bild für eine Folie (PNG, JPEG oder GIF).`);
        ids.push(await anlageAnlegen(tx, id, { top_id: b.top_id ?? null, dateiname: d.name, mime, inhalt: d.inhalt, art: b.bild ? 'BILD' : null }, wer(req)));
      }
    }, { action: 'VS_ANLAGE' });
    ablageAnstossen();
    // ids: Kennungen der neuen Anlagen in der Reihenfolge der Dateien (z. B. Bild direkt in der Folie hochladen)
    return { text: `${dateien.length} Anlage${dateien.length === 1 ? '' : 'n'} gesichert.`, ids };
  });

  /**
   * Vorhandenes Foto aus Immich als Bild für eine Folie übernehmen: Das Portal speichert nur die Verknüpfung
   * („vorschau:<Kennung>“) und holt für Voransicht und PowerPoint die verkleinerte Fassung (JPEG) – nichts wird kopiert
   * oder erneut nach Immich hochgeladen.
   */
  app.post('/vorstand/sitzungen/:id/anlagen/immich', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ top_id: nr.nullish(), foto: z.string().uuid('Das ist keine Kennung eines Immich-Fotos.') }).parse(req.body);
    const i = await immichLesen();
    if (!i) throw new BusinessError('Immich ist nicht eingerichtet (Administration → Schnittstellen → Immich).');
    let info: { dateiname: string; art: string }, bild: { inhalt: Buffer; mime: string };
    try {
      info = await i.immich.info(b.foto);
      if (info.art && info.art !== 'IMAGE') throw new BusinessError('Das ist in Immich kein Foto (z. B. ein Video).');
      bild = await i.immich.vorschau(b.foto);
    } catch (e) {
      if (e instanceof ImmichError) throw new BusinessError(e.status === 404 || e.status === 400 ? 'Dieses Foto findet der Immich-Zugang des Portals nicht (mehr).' : e.message, e.status === 404 ? 404 : 502);
      throw e;
    }
    const mime = dateityp('bild', null, bild.inhalt);
    if (!/^image\/(png|jpeg|gif)$/.test(mime)) {
      throw new BusinessError('Immich liefert die verkleinerte Fassung nicht als JPEG – so passt sie nicht in PowerPoint. Bitte in Immich unter Administration → Einstellungen → Bild das Vorschauformat auf JPEG stellen.');
    }
    const endung = mime === 'image/png' ? 'png' : mime === 'image/gif' ? 'gif' : 'jpg';
    const dateiname = `${(info.dateiname || 'immich').replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 140) || 'immich'}.${endung}`;
    let neu = 0;
    await change(req, async (tx) => {
      neu = await anlageAnlegen(tx, id, { top_id: b.top_id ?? null, dateiname, mime, immich_id: `${IMMICH_VORSCHAU}${b.foto}`, groesse: bild.inhalt.length, art: 'BILD' }, wer(req));
    }, { action: 'VS_ANLAGE' });
    return { text: `„${dateiname}“ aus Immich übernommen.`, ids: [neu] };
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
    const [a] = await DB.unsafe(`select ${DATEI_SPALTEN}, art from tco.vs_anlagen where id = $1 and sitzung_id = $2`, [p.aid, p.id]);
    if (!a) throw new BusinessError('Die Anlage gibt es nicht (mehr).', 404);
    // abgelegtes Protokoll: immer die jüngste Version
    return anlageSenden(reply, { ...dateiAus(a), ...(a.art === 'PROTOKOLL' ? { version: 'NEUESTE' as const } : {}) });
  });

  /** Versionen des abgelegten Protokolls (Issue 666) – jüngste zuerst; nur für die Verknüpfung „Protokoll“ */
  app.get('/vorstand/sitzungen/:id/anlagen/:aid/versionen', lesen, async (req) => {
    const p = z.object({ id: nr, aid: nr }).parse(req.params);
    const [a] = await DB`select paperless_id, art from tco.vs_anlagen where id = ${p.aid} and sitzung_id = ${p.id}`;
    if (!a) throw new BusinessError('Die Anlage gibt es nicht (mehr).', 404);
    if (a.art !== 'PROTOKOLL' || !a.paperless_id) return { versionen: [] };
    const v = await vereinLesen();
    if (!plAktiv(v)) return { versionen: [], fehler: 'Paperless ist nicht eingerichtet.' };
    try {
      const liste = await paperless(v).versionen(Number(a.paperless_id));
      return { versionen: liste.map((x, i) => ({ id: x.id, label: x.label, added: x.added, nr: i + 1 })).reverse() };
    } catch (e) {
      return { versionen: [], fehler: `Die Versionen konnten nicht aus Paperless gelesen werden: ${(e as Error).message}` };
    }
  });

  /** eine bestimmte Version des abgelegten Protokolls öffnen – nur Versionen dieses Dokuments */
  app.get('/vorstand/sitzungen/:id/anlagen/:aid/versionen/:vid', lesen, async (req, reply) => {
    const p = z.object({ id: nr, aid: nr, vid: nr }).parse(req.params);
    const [a] = await DB.unsafe(`select ${DATEI_SPALTEN}, art from tco.vs_anlagen where id = $1 and sitzung_id = $2`, [p.aid, p.id]);
    if (!a || a.art !== 'PROTOKOLL' || !a.paperless_id) throw new BusinessError('Die Anlage gibt es nicht (mehr).', 404);
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (Administration → Schnittstellen).');
    const ids = (await paperless(v).versionen(Number(a.paperless_id))).map((x) => x.id);
    if (!ids.includes(p.vid)) throw new BusinessError('Diese Version gehört nicht zum Protokoll.', 404);
    return anlageSenden(reply, { ...dateiAus(a), version: p.vid });
  });

  app.delete('/vorstand/sitzungen/:id/anlagen/:aid', pflege, async (req) => {
    const p = z.object({ id: nr, aid: nr }).parse(req.params);
    await change(req, (tx) => anlageLoeschen(tx, p.id, p.aid, wer(req)), { action: 'VS_ANLAGE' });
    return { text: 'Anlage gelöscht.' };
  });

  // ---------------------------------------------------------------- Themenparkplatz (themen-routes.ts)
  await themenRoutes(app);

  // ---------------------------------------------------------------- Checklistenschritte, Anmerkungen, Helfer, Link
  await schritteRoutes(app);
  await signaturRoutes(app);
  await beschlussQrRoutes(app);
  await umlaufRoutes(app);
  await wahlRoutes(app);
  await ressortRoutes(app);
  await kapazitaetRoutes(app);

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
    if (!m) throw new BusinessError('Dein Benutzer ist keinem Mitglied zugeordnet – die Anwesenheit bestätigen nur Mitglieder. Bitte bei der Sitzungsleitung melden.', 403);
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
