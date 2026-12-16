import type { FastifyInstance, FastifyRequest } from 'fastify';
import { beschlussGrund, beschlussZumProjekt, entscheidungVerbinden } from '../vorstand/projekt-beschluss.js';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB, paperless, plAktiv, vereinLesen } from '../verein.js';
import { kontenStamm } from '../abschluss/logik.js';
import { kontoart } from '../finanz/logik.js';
import { cfgLesen } from '../haushalt/logik.js';
import { ENTSCHEIDUNG, POSITION_TEXT, STATUS, STATUS_TEXT } from '../haushalt/projekt.js';
import { P_PROJEKT, verantwortlicheLesen, projekteLesen, projektLoeschen, projektnummernVorschlag, projektSichern, projektStatus } from '../haushalt/projekte.js';
import { betragOpt, projektSchema } from '../haushalt/routes.js';
import { materialUebernehmen, mitgliederLesen, planungKennzahlen, planungSichern, projektSicht } from './logik.js';
import { meinMitglied, meldbareProjekte, zeitEntscheiden, zeitErfassen, zeitLoeschen, zeitMelden, zeitenLesen, zeitZurueckziehen } from './zeiten.js';
import { antragAblegen, antragPdf, berichtPdf } from './pdf.js';
import { projektLesen } from '../haushalt/projekte.js';
import { P_VS } from '../vorstand/logik.js';
import { kapazitaetLesen } from '../vorstand/kapazitaet.js';
import { kapVon, kapZeitraum } from '../vorstand/kapazitaet-routes.js';
import { themaAnlegen } from '../vorstand/themen.js';
import { vorlagenLesen, vorlageUebernehmen } from '../vorstand/schritte.js';
import { checklisteLesen } from '../checklisten/logik.js';
import { projektThema } from './vorgaenge.js';
import { projektAusThema } from './aus-thema.js';
import { addTage, heute } from '../format.js';
import { ablageAnstossen, anlageSenden, dateiAus, DATEI_SPALTEN } from '../vorstand/anlagen-ablage.js';
import { themaAnlageAnlegen, themaAnlageLoeschen } from '../vorstand/themen.js';
import { datei, dateienSchema } from '../vorstand/routen-basis.js';

/**
 * Berechtigungsobjekte der App „Projekte“ (Projekte des Haushaltsplans mit Termin- und Ressourcenplanung):
 *  - tco.projekte:display  Projekte ansehen, Projektantrag als PDF
 *  - tco.projekte:edit     Projekte anlegen und planen: Stammdaten, Kosten und Finanzierung, Termine, Arbeitseinsatz,
 *                          Material, beantragen, Ablage in Paperless
 *  - tco.projekte:approve  über Anträge entscheiden (besteht schon, siehe Haushaltsplan)
 */
export const P_PROJ = { display: 'tco.projekte:display', edit: 'tco.projekte:edit', approve: P_PROJEKT.approve };
/** Eigene Projektstunden melden (Mein Bereich → Meine Zeiten) – nur für das dem Benutzer zugeordnete Mitglied */
export const P_PZ = { edit: 'tco.projektzeiten:edit' };

const benutzer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const pId = z.object({ id: z.coerce.number().int().positive() });
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const text = (max: number) => z.string().max(max).nullish();
const key = z.string().min(1).max(40);
/** Zahl oder deutsche Schreibweise („1.234,56“); leer = 0 */
const zahl = betragOpt.transform((v) => v ?? 0).refine((v) => v >= 0, 'Bitte keine negativen Werte');

const zeitSchema = z.object({
  projekt_id: z.coerce.number().int().positive(), vorgang_id: z.coerce.number().int().positive().nullish(), datum,
  stunden: betragOpt.refine((v): v is number => typeof v === 'number' && v > 0, 'Bitte die Stunden angeben'), taetigkeit: text(300),
});

const planungSchema = z.object({
  stundensatz: zahl, offen_fuer_alle: z.boolean().default(false),
  vorgaenge: z.array(z.object({
    key, bezeichnung: z.string().trim().min(1, 'Bitte den Vorgang benennen').max(160), beginn: datum.nullish().or(z.literal('').transform(() => null)),
    dauer: z.coerce.number().int('Die Dauer in ganzen Tagen angeben').min(0).max(3660), fertig: z.coerce.number().int().min(0).max(100).default(0),
    verantwortlich: text(120), notiz: text(10_000), adrnr: z.string().trim().max(20).nullish(),
    faellig: datum.nullish().or(z.literal('').transform(() => null)),
    vorgaenger: z.array(z.object({ key, abstand: z.coerce.number().int().min(-366).max(3660).default(0) })).max(50).default([]),
  })).max(300),
  loesen: z.array(z.coerce.number().int().positive()).max(300).default([]),
  arbeit: z.array(z.object({
    vorgang: key.nullish(), adrnr: z.string().trim().max(20).nullish(), name: z.string().trim().min(1, 'Bitte angeben, wer arbeitet').max(120), taetigkeit: text(200),
    personen: z.coerce.number().int().min(1).max(500).default(1), stunden: zahl, satz: betragOpt.transform((v) => v ?? null).refine((v) => v === null || v >= 0, 'Bitte keinen negativen Satz'),
  })).max(500),
  material: z.array(z.object({
    vorgang: key.nullish(), bezeichnung: z.string().trim().min(1, 'Bitte das Material benennen').max(160), menge: zahl, einheit: text(20), preis: zahl,
    lieferant: text(120), beschafft: z.boolean().default(false),
  })).max(500),
});

export async function projekteRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_PROJ.display) };
  const planen = { preHandler: requireAuth(P_PROJ.edit) };

  /** Übersicht: alle Projekte mit Budget, Ist, Terminen und Ressourcen */
  app.get('/projekte', lesen, async (req) => {
    const projekte = await projekteLesen(DB, await cfgLesen(DB));
    const kz = await planungKennzahlen(DB, projekte);
    const stamm = await kontenStamm(DB);
    const pflege = can(req, P_PROJ.edit);
    return {
      projekte: projekte.map((p) => ({ ...p, ...kz.get(p.id)! })),
      darfGenehmigen: can(req, P_PROJ.approve), pflege, arten: POSITION_TEXT, status: STATUS_TEXT,
      projektnummern: pflege ? await projektnummernVorschlag(DB) : [],
      konten: [...stamm.values()].filter((k) => !k.verrechnung).map((k) => ({ konto: k.konto, name: k.name, art: kontoart(String(k.konto).trim(), k.kennzahl) }))
        .filter((k) => k.art === 'E' || k.art === 'A').sort((a, b) => Number(a.konto) - Number(b.konto)),
      mitglieder: pflege ? await mitgliederLesen(DB) : [], verantwortliche: pflege ? await verantwortlicheLesen(DB) : [],
      paperless: plAktiv(await vereinLesen()), jahr: new Date().getFullYear(),
    };
  });

  app.get('/projekte/:id', lesen, async (req) => projektSicht(DB, pId.parse(req.params).id));

  /**
   * Kapazität der im Projekt eingeplanten Personen über die Laufzeit (vorstand/kapazitaet.ts): ihre gesamte Belastung und
   * der Anteil dieses Projekts. Was außerhalb des Projekts dahintersteckt, sieht im Einzelnen nur, wer die Vorstandssitzungen ansehen darf.
   */
  app.get('/projekte/:id/kapazitaet', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const q = kapZeitraum.parse(req.query);
    const alles = can(req, P_VS.display);
    const k = await kapazitaetLesen(DB, { heute: heute(), von: kapVon(q.von), monate: q.monate, projektId: id, alles });
    return { ...k, alles, pflege: can(req, P_VS.edit), mein: alles ? (await meinMitglied(DB, req.user?.id))?.adrnr ?? null : null };
  });

  /** Datei einer Aufgabe bzw. eines Themas, das das Projekt bedient (Issue 692, Stufe 3) – ohne Recht auf die Vorstandssitzungen */
  app.get('/projekte/:id/dokumente/:aid', lesen, async (req, reply) => {
    const p = z.object({ id: z.coerce.number().int().positive(), aid: z.coerce.number().int().positive() }).parse(req.params);
    const [a] = await DB.unsafe(`select ${DATEI_SPALTEN.split(',').map((x) => `a.${x.trim()}`).join(', ')}
                                   from tco.vs_themen_anlagen a join tco.vs_themen th on th.id = a.thema_id left join tco.vs_schritte sc on sc.id = a.schritt_id
                                  where a.id = $1 and (sc.projekt_id = $2 or (a.schritt_id is null and th.projekt_id = $2))`, [p.aid, p.id]);
    if (!a) throw new BusinessError('Die Datei gehört nicht (mehr) zu diesem Projekt.', 404);
    return anlageSenden(reply, dateiAus(a));
  });

  /**
   * Beleg (Rechnung, Quittung) einer Zahlung des Projekts aus Paperless – ohne Recht auf die FI-Belege und ohne Paperless-Zugang:
   * nur Dokumente, die an einem mit dem Projekt verknüpften FI-Beleg hängen.
   */
  app.get('/projekte/:id/belege/:dok', lesen, async (req, reply) => {
    const p = z.object({ id: z.coerce.number().int().positive(), dok: z.coerce.number().int().positive() }).parse(req.params);
    const [a] = await DB`
      select 1 from tco.hh_projekt pj join tco.fibuchungen b on trim(b.projekt) = trim(pj.projektnr) join tco.fipapermap m on m.internenr = b.internenr
       where pj.id = ${p.id} and coalesce(trim(pj.projektnr), '') <> '' and ltrim(m.doknr, '0') = ${String(p.dok)} limit 1`;
    if (!a) throw new BusinessError('Der Beleg gehört nicht (mehr) zu diesem Projekt.', 404);
    const d = await paperless(await vereinLesen()).download(p.dok);
    return reply.type(d.contentType).header('content-disposition', `inline; filename="${encodeURIComponent(d.filename)}"`).send(d.data);
  });

  /**
   * Dateien direkt zum Projekt ablegen (Drag & Drop, Auswahl, Strg+V): dieselbe Ablage wie Anlagen an Themen im Vorstand –
   * die Dateien liegen am Projektthema (nur_projekt, wird bei Bedarf angelegt) und gehen von dort wie alle Anlagen nach Paperless.
   */
  app.post('/projekte/:id/dokumente', { ...planen, bodyLimit: 25 * 1024 * 1024 }, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ dateien: dateienSchema.max(20) }).parse(req.body);
    const wer = { name: benutzer(req), userId: req.user?.id ?? null };
    await change(req, async (tx) => {
      const p = await projektLesen(tx, id);
      if (p.status === 'ABGESCHLOSSEN') throw new BusinessError('An ein abgeschlossenes Projekt lassen sich keine Dokumente mehr anhängen.');
      const thema = await projektThema(tx, id, wer);
      for (const d of b.dateien) await themaAnlageAnlegen(tx, thema, datei(d), { ...wer, alle: true });
    }, { action: 'VS_THEMA' });
    ablageAnstossen();
    return { text: `${b.dateien.length} Dokument${b.dateien.length === 1 ? '' : 'e'} zum Projekt abgelegt.`, sicht: await projektSicht(DB, id) };
  });

  /** Link zum Projekt verknüpfen – wie Dateien am Projektthema (Anlagen-Rahmen, docs/portal/anlagen.md) */
  app.post('/projekte/:id/links', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ url: z.string().trim().min(1).max(2000), bezeichnung: z.string().trim().max(200).nullish() }).parse(req.body);
    const wer = { name: benutzer(req), userId: req.user?.id ?? null };
    await change(req, async (tx) => {
      const p = await projektLesen(tx, id);
      if (p.status === 'ABGESCHLOSSEN') throw new BusinessError('An ein abgeschlossenes Projekt lassen sich keine Dokumente mehr anhängen.');
      await themaAnlageAnlegen(tx, await projektThema(tx, id, wer), { url: b.url, bezeichnung: b.bezeichnung ?? null }, { ...wer, alle: true });
    }, { action: 'VS_THEMA' });
    return { text: 'Verknüpfung hinzugefügt.', sicht: await projektSicht(DB, id) };
  });

  /**
   * Dokument aus dem Projekt entfernen – nur, was direkt am Projekt liegt (Projektthema, ohne Vorgang). Anlagen eines Themas
   * oder einer Aufgabe gehören dorthin und werden dort entfernt; das Projekt zeigt sie nur an.
   */
  app.delete('/projekte/:id/dokumente/:aid', planen, async (req) => {
    const p = z.object({ id: z.coerce.number().int().positive(), aid: z.coerce.number().int().positive() }).parse(req.params);
    await change(req, async (tx) => {
      const [a] = await tx`select a.thema_id from tco.vs_themen_anlagen a join tco.vs_themen th on th.id = a.thema_id
                            where a.id = ${p.aid} and th.projekt_id = ${p.id} and th.nur_projekt and a.schritt_id is null`;
      if (!a) throw new BusinessError('Das Dokument gehört zu einem Thema oder Vorgang – dort entfernen.', 404);
      await themaAnlageLoeschen(tx, Number(a.thema_id), p.aid, { name: benutzer(req), userId: req.user?.id ?? null, alle: true });
    }, { action: 'VS_THEMA' });
    return { text: 'Dokument entfernt.', sicht: await projektSicht(DB, p.id) };
  });

  /**
   * „Im Vorstand besprechen“ (Issue 692): legt ein Thema im Themenparkplatz mit diesem Projekt an (Besprechung in den
   * nächsten 30 Tagen, Einreicher = wer klickt). Braucht zusätzlich das Recht, Vorstandssitzungen anzusehen.
   */
  app.post('/projekte/:id/vorstand', lesen, async (req) => {
    if (!can(req, P_VS.display)) throw new BusinessError('Für den Themenparkplatz fehlt die Berechtigung (Vorstandssitzungen ansehen).', 403);
    const { id } = pId.parse(req.params);
    const b = z.object({ titel: z.string().trim().max(200).nullish() }).parse(req.body ?? {});
    const p = await projektLesen(DB, id);
    const h = heute();
    const themaId = await change(req, (tx) => themaAnlegen(tx, {
      titel: b?.titel || p.bezeichnung, beschreibung: p.beschreibung ?? null, prioritaet: 2, von: h, bis: addTage(h, 30), projekt_id: id,
    }, { name: benutzer(req), userId: req.user?.id ?? null }), { action: 'VS_THEMA' });
    return { thema_id: themaId, text: 'Thema im Themenparkplatz angelegt.' };
  });

  /**
   * Projekt aus einem Thema im Vorstand anlegen (aus-thema.ts): die Aufgaben werden Vorgänge, die Anlagen bleiben am Thema und
   * erscheinen im Projekt. Braucht das Recht, Projekte zu planen, und das Recht, das Thema zu ändern (Einreicher oder Pflege).
   */
  app.post('/projekte/aus-thema/:id', planen, async (req) => {
    if (!can(req, P_VS.display)) throw new BusinessError('Für Themen im Vorstand fehlt die Berechtigung (Vorstandssitzungen ansehen).', 403);
    const { id } = pId.parse(req.params);
    const b = z.object({ bezeichnung: z.string().trim().max(120).nullish() }).parse(req.body ?? {});
    const r = await change(req, (tx) => projektAusThema(tx, id, {
      heute: heute(), darfGenehmigen: can(req, P_PROJ.approve), bezeichnung: b.bezeichnung,
      wer: { name: benutzer(req), userId: req.user?.id ?? null, alle: can(req, P_VS.edit) },
    }), { action: 'VS_THEMA' });
    const teile = [r.vorgaenge ? `${r.vorgaenge} Aufgabe${r.vorgaenge === 1 ? '' : 'n'} als Vorgänge übernommen` : null,
      r.anlagen ? `${r.anlagen} Anlage${r.anlagen === 1 ? '' : 'n'} im Projekt verknüpft` : null].filter(Boolean);
    return { ...r, text: `Projekt angelegt${teile.length ? ` – ${teile.join(', ')}` : ''}.` };
  });

  // ---------------------------------------------------------------- Stammdaten, Kosten, Genehmigung (Funktionen des Haushaltsplans)
  app.post('/projekte', planen, async (req) => {
    const b = projektSchema.parse(req.body);
    const id = await change(req, (tx) => projektSichern(tx, b, benutzer(req), can(req, P_PROJ.approve)));
    return { id, text: `Projekt „${b.bezeichnung}“ gesichert.` };
  });

  app.post('/projekte/:id/status', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    // eintrag_id / umlauf_id: die Entscheidung beruht auf diesem Beschluss (Sitzung bzw. Umlauf) – er steht dann als Grund im Projekt
    const b = z.object({ status: z.enum(STATUS), grund: z.string().trim().max(1000).nullish(), eintrag_id: z.number().int().positive().nullish(), umlauf_id: z.number().int().positive().nullish() }).parse(req.body);
    // entscheiden darf, wer genehmigen darf (auch ohne Planungsrecht) – alles andere braucht das Planungsrecht
    if (!ENTSCHEIDUNG.includes(b.status) && !can(req, P_PROJ.edit)) throw new BusinessError('Dafür fehlt das Recht „Projekte planen“.', 403);
    const mitBeschluss = !!(b.eintrag_id || b.umlauf_id);
    if (mitBeschluss && !ENTSCHEIDUNG.includes(b.status)) throw new BusinessError('Ein Beschluss gehört nur zu genehmigen, ablehnen oder zurückstellen.');
    const p = await change(req, async (tx) => {
      const beschluss = mitBeschluss ? await beschlussZumProjekt(tx, id, b) : null;
      const r = await projektStatus(tx, id, b.status, beschluss ? beschlussGrund(beschluss, b.grund) : b.grund ?? null, benutzer(req), can(req, P_PROJ.approve));
      if (beschluss) await entscheidungVerbinden(tx, id, beschluss);
      return r;
    }, { action: `HH_PROJEKT_${b.status}`, reason: b.grund ?? undefined });
    return { text: `Projekt „${p.bezeichnung}“: ${p.status_text}.` };
  });

  app.post('/projekte/:id/loeschen', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ grund: z.string().trim().min(1, 'Bitte eine Begründung angeben') }).parse(req.body);
    const name = await change(req, (tx) => projektLoeschen(tx, id), { action: 'LOESCHEN', reason: b.grund });
    return { text: `Projekt „${name}“ gelöscht.` };
  });

  // ---------------------------------------------------------------- Termine und Ressourcen
  /**
   * Checkliste im Projekt (Zusammenspiel, Punkt 5): dieselbe Übernahme wie am Thema („Aufgaben aus einer Checkliste übernehmen“) –
   * die Punkte werden Aufgaben am Projektthema und stehen damit als Vorgänge im Reiter Termine. Auswahl ohne Recht auf den Vorstand.
   */
  app.get('/projekte/vorlagen', planen, async () => ({ vorlagen: await vorlagenLesen(DB) }));
  app.get('/projekte/vorlagen/:id/punkte', planen, async (req) => {
    const c = await checklisteLesen(DB, pId.parse(req.params).id);
    return { id: c.id, titel: c.titel, punkte: c.schritte.map((s) => ({ id: s.id, titel: s.titel, nr: s.nr, ebene: s.ebene, blatt: s.blatt, termin_text: s.termin_text, anlagen: s.anlagen.length })) };
  });
  app.post('/projekte/:id/checkliste', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ checkliste_id: z.number().int().positive(), punkt_id: z.number().int().positive().nullish(), ziel: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish() }).parse(req.body);
    const wer = { name: benutzer(req), userId: req.user?.id ?? null };
    const neu = await change(req, async (tx) => {
      const p = await projektLesen(tx, id);
      if (p.status === 'ABGESCHLOSSEN' || p.status === 'ABGELEHNT') throw new BusinessError('In ein abgeschlossenes oder abgelehntes Projekt lassen sich keine Aufgaben mehr übernehmen.');
      return vorlageUebernehmen(tx, await projektThema(tx, id, wer), b.checkliste_id, b.ziel ?? null, { ...wer, alle: true }, heute(), { punkt_id: b.punkt_id ?? null });
    }, { action: 'VS_SCHRITT' });
    return { anzahl: neu.length, text: `${neu.length} Aufgabe${neu.length === 1 ? '' : 'n'} aus der Checkliste übernommen – sie stehen als Vorgänge im Reiter Termine.`, sicht: await projektSicht(DB, id) };
  });

  app.put('/projekte/:id/planung', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = planungSchema.parse(req.body);
    await change(req, (tx) => planungSichern(tx, id, b, { name: benutzer(req), userId: req.user?.id ?? null }), { action: 'HH_PROJEKT_PLANUNG' });
    return projektSicht(DB, id);
  });

  /** Summe des Materials als Kostenposition übernehmen (Regeln der Kostenplanung) */
  app.post('/projekte/:id/material-uebernehmen', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const summe = await change(req, (tx) => materialUebernehmen(tx, id, can(req, P_PROJ.approve)), { action: 'HH_PROJEKT_MATERIAL' });
    return { ...(await projektSicht(DB, id)), text: `Material mit ${summe.toLocaleString('de-DE', { minimumFractionDigits: 2 })} € als Kostenposition übernommen.` };
  });

  // ---------------------------------------------------------------- Zeiten: der Planer erfasst für andere, bestätigt, weist zurück
  app.post('/projekte/:id/zeiten', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = zeitSchema.omit({ projekt_id: true }).extend({ adrnr: z.string().trim().max(20).nullish(), name: text(120) }).parse(req.body);
    await change(req, (tx) => zeitErfassen(tx, { ...b, projekt_id: id }, benutzer(req)), { action: 'HH_PROJEKT_ZEIT' });
    return projektSicht(DB, id);
  });

  app.post('/projekte/zeiten/:id/status', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ status: z.enum(['GEMELDET', 'BESTAETIGT', 'ABGELEHNT']), grund: z.string().trim().max(500).nullish() }).parse(req.body);
    const projekt = await change(req, (tx) => zeitEntscheiden(tx, id, b.status, b.grund ?? null, benutzer(req)), { action: `HH_PROJEKT_ZEIT_${b.status}`, reason: b.grund ?? undefined });
    return projektSicht(DB, projekt);
  });

  app.post('/projekte/zeiten/:id/loeschen', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const projekt = await change(req, (tx) => zeitLoeschen(tx, id), { action: 'HH_PROJEKT_ZEIT' });
    return projektSicht(DB, projekt);
  });

  // ---------------------------------------------------------------- Meine Zeiten: eigene Projektstunden (Person nur aus der Anmeldung)
  const melden = { preHandler: requireAuth(P_PZ.edit) };
  const meine = async (req: FastifyRequest) => {
    const m = await meinMitglied(DB, req.user?.id);
    return {
      mitglied: m, projekte: m ? await meldbareProjekte(DB, m.adrnr) : [], zeiten: m ? await zeitenLesen(DB, { adrnr: m.adrnr }) : [],
      hinweis: m ? null : 'Dein Benutzer ist keinem Mitglied zugeordnet – Projektstunden melden nur Mitglieder.',
    };
  };
  app.get('/projekte/meine-zeiten', melden, meine);

  app.post('/projekte/meine-zeiten', melden, async (req) => {
    const b = zeitSchema.parse(req.body);
    const m = await meinMitglied(DB, req.user?.id);
    if (!m) throw new BusinessError('Dein Benutzer ist keinem Mitglied zugeordnet – Projektstunden melden nur Mitglieder.', 403);
    await change(req, (tx) => zeitMelden(tx, m, b, benutzer(req)), { action: 'HH_PROJEKT_ZEIT' });
    return { ...(await meine(req)), text: 'Gemeldet – der Projektverantwortliche bestätigt die Stunden.' };
  });

  app.post('/projekte/meine-zeiten/:id/loeschen', melden, async (req) => {
    const { id } = pId.parse(req.params);
    const m = await meinMitglied(DB, req.user?.id);
    if (!m) throw new BusinessError('Meldung nicht gefunden.', 404);
    await change(req, (tx) => zeitZurueckziehen(tx, m.adrnr, id), { action: 'HH_PROJEKT_ZEIT' });
    return { ...(await meine(req)), text: 'Meldung zurückgezogen.' };
  });

  // ---------------------------------------------------------------- Projektantrag: PDF und Paperless
  /** Projektbericht (Issue 692, Stufe 4): Fortschritt, Plan/Ist je Vorgang, Stunden je Person, Vorstand, Dokumente */
  app.get('/projekte/:id/bericht.pdf', lesen, async (req, reply) => {
    const { pdf, titel } = await berichtPdf(DB, await vereinLesen(), pId.parse(req.params).id);
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${titel.replace(/[^\wäöüÄÖÜß .()-]/g, '_')}.pdf"`).send(pdf);
  });

  app.get('/projekte/:id/pdf', lesen, async (req, reply) => {
    const { pdf, titel } = await antragPdf(DB, await vereinLesen(), pId.parse(req.params).id);
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${titel.replace(/[^\wäöüÄÖÜß .()-]/g, '_')}.pdf"`).send(pdf);
  });

  app.post('/projekte/:id/paperless', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const v = await vereinLesen();
    const { pdf, titel, sicht } = await antragPdf(DB, v, id);
    return antragAblegen(DB, v, sicht, titel, pdf, benutzer(req));
  });
}
