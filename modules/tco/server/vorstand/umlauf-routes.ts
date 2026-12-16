import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { addTage, heute } from '../format.js';
import { DB, vereinLesen } from '../verein.js';
import { P_VS } from './logik.js';
import { datei, dateienSchema, datum, linkSchema, meinMitglied, nr, person, pId, wer } from './routen-basis.js';
import { ablageAnstossen, anlageSenden, dateiAus, DATEI_SPALTEN } from './anlagen-ablage.js';
import { themaAnlageAnlegen, themaAnlageLoeschen } from './themen.js';
import { personenLesen } from './schritte.js';
import type { Ich } from './signatur.js';
import {
  berechtigteLesen, naechsteSitzung, umlaeufeLesen, gvUmlaufStand, umlaeufeFuerGv, umlaeufeUebertragen, umlaufAbstimmen, umlaufAnlegen, umlaufCfgLesen, umlaufLesen, umlaufZaehler,
  umlaufZurueckziehen,
} from './umlauf.js';
import { benachrichtigen, nachAbschluss, stimmlisteAblegen, stimmlistePdf } from './umlauf-versand.js';
import { FRIST_MAX, FRIST_MIN, UMLAUF_REGEL_TEXT, UMLAUF_STIMMEN, UMLAUF_STIMME_TEXT } from './umlauf-regeln.js';

/**
 * Routen der Umlaufbeschlüsse (umlauf.ts). Starten mit „Vorstandssitzungen ansehen“ (Vorstandsmitglieder), abstimmen braucht nur
 * die Anmeldung: Wer abstimmen darf (Berechtigter beim Start), prüft die Logik – immer für das Mitglied des angemeldeten Benutzers.
 * Ein Umlauf ist sichtbar für alle, die die Vorstandssitzungen lesen dürfen, und für seine Berechtigten (Handy-Seite).
 */
const stimme = z.enum(UMLAUF_STIMMEN as [string, ...string[]]).transform((s) => s as (typeof UMLAUF_STIMMEN)[number]);
const statusFilter = z.enum(['OFFEN', 'ANGENOMMEN', 'NICHT_ZUSTANDE', 'SITZUNG', 'ZURUECKGEZOGEN', 'ABGESCHLOSSEN']).nullish();

async function ich(req: FastifyRequest): Promise<Ich | null> {
  const m = await meinMitglied(DB, req.user?.id);
  return m ? { adrnr: m.adrnr, name: m.anzeige || wer(req), userId: req.user?.id ?? null } : null;
}

export async function umlaufRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_VS.display) };
  const pflege = { preHandler: requireAuth(P_VS.edit) };
  const angemeldet = { preHandler: requireAuth() };

  /** Reiter „Umlaufbeschlüsse“: Liste mit Filter, Zähler, Einstellungen (Regel, Grenze) */
  app.get('/vorstand/umlauf', lesen, async (req) => {
    const q = z.object({ status: statusFilter, jahr: z.coerce.number().int().min(2000).max(2999).nullish(), suche: z.string().max(200).nullish(), thema: nr.nullish() }).parse(req.query);
    const i = await ich(req);
    return {
      umlaeufe: await umlaeufeLesen(DB, { status: q.status ?? null, jahr: q.jahr ?? null, suche: q.suche ?? null, thema_id: q.thema ?? null }, { adrnr: i?.adrnr, userId: req.user?.id, heute: heute() }),
      zaehler: await umlaufZaehler(DB, i?.adrnr ?? null), cfg: await umlaufCfgLesen(DB), regel_text: UMLAUF_REGEL_TEXT, stimme_text: UMLAUF_STIMME_TEXT,
      pflege: can(req, P_VS.edit), ich: i ? { adrnr: i.adrnr, name: i.name } : null,
    };
  });

  /** Meine Aufgaben: laufende Umläufe, bei denen ich abstimmen darf (auch ohne Recht „Vorstandssitzungen ansehen“) */
  app.get('/vorstand/meine/umlauf', angemeldet, async (req) => {
    const i = await ich(req);
    if (!i) return { umlaeufe: [] };
    const l = await umlaeufeLesen(DB, { status: 'OFFEN' }, { adrnr: i.adrnr, userId: req.user?.id, heute: heute() });
    return { umlaeufe: l.filter((u) => u.darf_abstimmen) };
  });

  /** Vorgaben für „Umlaufbeschluss starten“: Regel, Frist, Grenze, wer abstimmt (mit Portalzugang), Personen für die Folgeaufgabe */
  app.get('/vorstand/umlauf/vorlage', lesen, async () => {
    const cfg = await umlaufCfgLesen(DB);
    const h = heute();
    const p = await personenLesen(DB);
    return {
      cfg, regel_text: UMLAUF_REGEL_TEXT[cfg.regel], regeln: UMLAUF_REGEL_TEXT, berechtigte: await berechtigteLesen(DB, cfg), frist: addTage(h, cfg.frist_tage),
      frist_min: addTage(h, FRIST_MIN), frist_max: addTage(h, FRIST_MAX), personen: [...p.vorstand, ...p.helfer.filter((x) => !p.vorstand.some((v) => v.adrnr === x.adrnr))],
    };
  });

  /** ein Umlauf (auch für die Handy-Seite): lesen dürfen Vorstandssitzungen-Leser und die Berechtigten selbst */
  app.get('/vorstand/umlauf/:id', angemeldet, async (req) => {
    const { id } = pId.parse(req.params);
    const i = await ich(req);
    const u = await umlaufLesen(DB, id, { adrnr: i?.adrnr, userId: req.user?.id, heute: heute() });
    const berechtigt = !!i && u.personen.some((p) => p.adrnr === i.adrnr);
    if (!berechtigt && !can(req, P_VS.display)) throw new BusinessError('Diesen Umlaufbeschluss sehen nur die Vorstandsmitglieder, die abstimmen.', 403);
    const anlagen = await DB`select id, dateiname, url, groesse, paperless_id, ablage_fehler, erstellt_von from tco.vs_themen_anlagen where thema_id = ${u.thema_id} and schritt_id is null order by id`;
    const name = wer(req);
    return {
      umlauf: u, berechtigt, pflege: can(req, P_VS.edit), lesen: can(req, P_VS.display), ich: i ? { adrnr: i.adrnr, name: i.name } : null, stimme_text: UMLAUF_STIMME_TEXT,
      // Anlagen = Anlagen des Themas (ohne die der Aufgaben); ablegen, solange der Umlauf läuft
      anlagen_rw: u.status === 'OFFEN',
      anlagen: anlagen.map((a) => ({
        id: Number(a.id), dateiname: a.dateiname as string, url: (a.url as string) ?? null, groesse: Number(a.groesse ?? 0),
        paperless_id: a.paperless_id == null ? null : Number(a.paperless_id), ablage_fehler: (a.ablage_fehler as string) ?? null, erstellt_von: (a.erstellt_von as string) ?? null,
        loeschbar: u.status === 'OFFEN' && (u.eigenes || can(req, P_VS.edit) || a.erstellt_von === name),
      })),
    };
  });

  /**
   * Anlagen zum Umlauf: technisch Anlagen des Themas (tco.vs_themen_anlagen) – Dateien gehen wie alle Anlagen der Vorstands-App nach
   * Paperless, das Portal behält die Verknüpfung; Links werden nur verknüpft. Ablegen dürfen alle, die den Umlauf sehen
   * (Vorstandssitzungen-Leser und die Abstimmenden), solange er läuft – danach steht fest, worüber abgestimmt wurde.
   */
  async function fuerAnlage(req: FastifyRequest, id: number, aendern: boolean) {
    const i = await ich(req);
    const u = await umlaufLesen(DB, id, { adrnr: i?.adrnr, userId: req.user?.id, heute: heute() });
    if (!(!!i && u.personen.some((p) => p.adrnr === i.adrnr)) && !can(req, P_VS.display)) throw new BusinessError('Diesen Umlaufbeschluss sehen nur die Vorstandsmitglieder, die abstimmen.', 403);
    if (aendern && u.status !== 'OFFEN') throw new BusinessError('Der Umlauf ist abgeschlossen – Anlagen lassen sich nur ändern, solange abgestimmt wird. Weitere Unterlagen gehören zum Thema.');
    return u;
  }

  app.post('/vorstand/umlauf/:id/anlagen', { ...angemeldet, bodyLimit: 25 * 1024 * 1024 }, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ dateien: dateienSchema.max(20) }).parse(req.body);
    const u = await fuerAnlage(req, id, true);
    const p = { ...person(req), alle: true };
    await change(req, async (tx) => { for (const d of b.dateien) await themaAnlageAnlegen(tx, u.thema_id, datei(d), p); }, { action: 'VS_THEMA' });
    ablageAnstossen();
    return { text: `${b.dateien.length} Anlage${b.dateien.length === 1 ? '' : 'n'} zum Umlauf abgelegt.` };
  });

  app.post('/vorstand/umlauf/:id/links', angemeldet, async (req) => {
    const { id } = pId.parse(req.params);
    const b = linkSchema.parse(req.body);
    const u = await fuerAnlage(req, id, true);
    await change(req, (tx) => themaAnlageAnlegen(tx, u.thema_id, { url: b.url, bezeichnung: b.bezeichnung ?? null }, { ...person(req), alle: true }), { action: 'VS_THEMA' });
    return { text: 'Verknüpfung hinzugefügt.' };
  });

  /** Anlage öffnen – auch für Abstimmende ohne „Vorstandssitzungen ansehen“ (Handy); das Original kommt aus Paperless */
  app.get('/vorstand/umlauf/:id/anlagen/:aid', angemeldet, async (req, reply) => {
    const p = z.object({ id: nr, aid: nr }).parse(req.params);
    const u = await fuerAnlage(req, p.id, false);
    const [a] = await DB.unsafe(`select ${DATEI_SPALTEN} from tco.vs_themen_anlagen where id = $1 and thema_id = $2 and schritt_id is null`, [p.aid, u.thema_id]);
    if (!a) throw new BusinessError('Die Anlage gibt es nicht (mehr).', 404);
    return anlageSenden(reply, dateiAus(a));
  });

  /** Anlage entfernen: Antragsteller, wer Vorstandssitzungen pflegt oder wer sie selbst abgelegt hat – solange der Umlauf läuft */
  app.delete('/vorstand/umlauf/:id/anlagen/:aid', angemeldet, async (req) => {
    const p = z.object({ id: nr, aid: nr }).parse(req.params);
    const u = await fuerAnlage(req, p.id, true);
    const [a] = await DB`select erstellt_von from tco.vs_themen_anlagen where id = ${p.aid} and thema_id = ${u.thema_id} and schritt_id is null`;
    if (!a) throw new BusinessError('Die Anlage gibt es nicht (mehr).', 404);
    if (!u.eigenes && !can(req, P_VS.edit) && a.erstellt_von !== wer(req)) throw new BusinessError('Entfernen kann die Anlage, wer sie abgelegt hat, der Antragsteller oder wer Vorstandssitzungen pflegt.', 403);
    await change(req, (tx) => themaAnlageLoeschen(tx, u.thema_id, p.aid, { ...person(req), alle: true }), { action: 'VS_THEMA' });
    return { text: 'Anlage entfernt.' };
  });

  /** Umlauf starten (aus einem Thema oder neu) – danach Push und E-Mail an alle, die abstimmen */
  app.post('/vorstand/umlauf', { ...lesen, bodyLimit: 25 * 1024 * 1024 }, async (req) => {
    const b = z.object({
      thema_id: nr.nullish(), titel: z.string().trim().min(1, 'Bitte den Umlaufbeschluss benennen.').max(200),
      text: z.string().trim().min(1, 'Bitte den Wortlaut angeben.').max(20_000), begruendung: z.string().max(20_000).nullish(),
      betrag: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().min(0).max(10_000_000).nullish()), frist: datum,
      regel: z.string().max(20).nullish(), grundlage: z.string().trim().max(500).nullish(),
      folge_titel: z.string().max(200).nullish(), folge_adrnr: z.string().max(20).nullish(), folge_faellig: datum.nullish().or(z.literal('').transform(() => null)),
      // Anlagen gleich beim Start (Angebot, Link): werden Anlagen des Themas
      dateien: z.array(z.object({ name: z.string().trim().min(1).max(250), data: z.string() })).max(20).default([]), links: z.array(linkSchema).max(20).default([]),
    }).parse(req.body);
    const p = person(req);
    const r = await change(req, async (tx) => {
      const neu = await umlaufAnlegen(tx, b, p, heute());
      for (const d of b.dateien) await themaAnlageAnlegen(tx, neu.thema_id, datei(d), { ...p, alle: true });
      for (const l of b.links) await themaAnlageAnlegen(tx, neu.thema_id, { url: l.url, bezeichnung: l.bezeichnung ?? null }, { ...p, alle: true });
      return neu;
    }, { action: 'VS_UMLAUF', reason: 'gestartet' });
    if (b.dateien.length) ablageAnstossen();
    const n = await benachrichtigen(r.id, 'START', p, req.log).catch((e) => ({ gesendet: 0, hinweise: [(e as Error).message] }));
    return {
      id: r.id, thema_id: r.thema_id, hinweise: [...r.hinweise, ...n.hinweise],
      text: `Umlauf gestartet${n.gesendet ? ` – ${n.gesendet} E-Mail${n.gesendet === 1 ? '' : 's'} gesendet` : ''}.`,
    };
  });

  /** eigene Stimme – Person aus der Anmeldung; entscheidet sie den Umlauf, folgen Ergebnis-Mail und Ablage */
  app.post('/vorstand/umlauf/:id/stimme', angemeldet, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ stimme, kommentar: z.string().max(2000).nullish(), weg: z.enum(['PORTAL', 'HANDY']).default('PORTAL') }).parse(req.body);
    const m = await ich(req);
    if (!m) throw new BusinessError('Dein Benutzer ist keinem Mitglied zugeordnet – abstimmen können nur Mitglieder mit eigener Anmeldung.', 403);
    const r = await change(req, (tx) => umlaufAbstimmen(tx, id, m, b.stimme, b.kommentar ?? null, b.weg, heute()), { action: 'VS_UMLAUF', reason: b.stimme });
    const hinweise = await nachAbschluss(r.abschluss, { name: m.name, userId: m.userId }, req.log);
    return { text: r.text, abgeschlossen: !!r.abschluss, hinweise };
  });

  app.post('/vorstand/umlauf/:id/zurueckziehen', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ grund: z.string().max(500).nullish() }).parse(req.body ?? {});
    return { text: await change(req, (tx) => umlaufZurueckziehen(tx, id, b.grund ?? null, person(req)), { action: 'VS_UMLAUF', reason: 'zurückgezogen' }) };
  });

  /** Erinnerung von Hand an alle ohne Stimme */
  app.post('/vorstand/umlauf/:id/erinnern', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const u = await umlaufLesen(DB, id, { heute: heute() });
    if (u.status !== 'OFFEN') throw new BusinessError('Der Umlauf ist schon abgeschlossen.');
    if (!u.zaehlung.fehlen.length) throw new BusinessError('Alle haben schon abgestimmt.');
    const r = await benachrichtigen(id, 'ERINNERUNG', person(req), req.log);
    return { text: `Erinnerung an ${u.zaehlung.fehlen.join(', ')}${r.gesendet ? ` (${r.gesendet} E-Mail${r.gesendet === 1 ? '' : 's'})` : ''}.`, hinweise: r.hinweise };
  });

  /** Stimmliste als PDF */
  app.get('/vorstand/umlauf/:id/pdf', lesen, async (req, reply) => {
    const { id } = pId.parse(req.params);
    const { pdf, datei } = await stimmlistePdf(DB, await vereinLesen(), id);
    return reply.type('application/pdf').header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(datei)}`).send(pdf);
  });

  /** Stimmliste (erneut) in Paperless ablegen */
  app.post('/vorstand/umlauf/:id/paperless', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await stimmlisteAblegen(id, wer(req));
    if (!r.ok) throw new BusinessError(r.text);
    return { text: r.text };
  });

  /** Sitzung: wie viele Umläufe warten auf den Übertrag – und ob diese Sitzung die nächste ist */
  app.get('/vorstand/sitzungen/:id/umlauf', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    // ordentliche GV: Liste der angenommenen Umlaufbeschlüsse seit der letzten GV
    const gv = await gvUmlaufStand(DB, id);
    if (gv) return { gv: { anzahl: gv.anzahl, aktuell: gv.aktuell, vorhanden: gv.top_id != null, von: gv.zeitraum.von, bis: gv.zeitraum.bis }, ausstehend: 0, naechste: false, uebertragen: [] };
    const z0 = await umlaufZaehler(DB, null);
    return { ausstehend: z0.uebertrag, naechste: (await naechsteSitzung(DB, heute())) === id,
      uebertragen: (await DB`select id, titel, status, nr_jahr, nr_lfd from tco.vs_umlauf where sitzung_id = ${id} order by id`).map((r) => ({ id: Number(r.id), titel: r.titel as string, status: r.status as string })) };
  });

  /** abgeschlossene Umläufe in das Protokoll dieser Sitzung übernehmen */
  app.post('/vorstand/sitzungen/:id/umlauf', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    if (await gvUmlaufStand(DB, id)) {
      const n = await change(req, (tx) => umlaeufeFuerGv(tx, id, wer(req)), { action: 'VS_SITZUNG', reason: 'Liste der Umlaufbeschlüsse erneuert' });
      return { text: `Liste im Punkt „Umlaufbeschlüsse des Vorstands seit der letzten Generalversammlung“ erneuert (${n === 1 ? 'ein Beschluss' : `${n} Beschlüsse`}).` };
    }
    const n = await change(req, (tx) => umlaeufeUebertragen(tx, id, wer(req)), { action: 'VS_SITZUNG', reason: 'Umlaufbeschlüsse übernommen' });
    return { text: n ? `${n} Umlaufbeschl${n === 1 ? 'uss' : 'üsse'} in den Tagesordnungspunkt „Umlaufbeschlüsse seit der letzten Sitzung“ übernommen.` : 'Es gibt keine Umlaufbeschlüsse zu übernehmen.' };
  });
}
