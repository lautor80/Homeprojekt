import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { Bremse } from '../../../../server/src/bremse.js';
import { withChange } from '../../../../server/src/db.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { dateityp } from '../../../../server/src/lib/dateityp.js';
import { mailVerfuegbar } from '../../../../server/src/lib/mail.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { heute } from '../format.js';
import { betragOpt } from '../haushalt/routes.js';
import { mailSenden } from '../kommunikation.js';
import { mailtextFuellen } from '../mailtexte.js';
import { DB, vereinLesen, type Db } from '../verein.js';
import { anmerkungAnlegen, anmerkungenLesen, verlaufPruefen, type Wer } from './anmerkungen.js';
import { P_VS } from './logik.js';
import { P_CL } from '../checklisten/routes.js';
import { checklisteLesen, kategorienLesen } from '../checklisten/logik.js';
import { linkSchema, meinMitglied } from './routen-basis.js';
import {
  darfSchritte, erinnerungFaellig, gelesenBis, gelesenSetzen, linkErneuern, mailDaten, meinSchritt, mitLinks, mitZaehlern, mitgliederSuchen, personenLesen, schrittAendern, schrittAnlegen, schritteLesen, schrittLoeschen,
  schrittZumToken, statusSetzen, themaFuerHelfer, themaFuerSchritte, themaFuerTop, vorlagenLesen, vorlageUebernehmen, alsChecklisteSpeichern, type Anlass, type Zugriff,
} from './schritte.js';
import { linkZustand, STATUS_TEXT, type SchrittStatus } from './schritte-regeln.js';
import { themaAnlageAnlegen, themaLesen } from './themen.js';
import { ablageAnstossen, anlageSenden, dateiAus, DATEI_SPALTEN } from './anlagen-ablage.js';
import { aufgabenAusPunkt, freieAufgabe, themaEinblenden } from './checklisten-aufgaben.js';

/**
 * Themenparkplatz – Routen für Checklistenschritte, Anmerkungen, „Meine Aufgaben“ (Helfer) und den persönlichen Link.
 *
 *  - /vorstand/themen/:id/anmerkungen, /vorstand/personen…, /vorstand/schritte…, /vorstand/vorlagen   Vorstand (display;
 *    Schritte verwalten: Einreicher oder edit – geprüft in schritte.ts)
 *  - /vorstand/meine/schritte…   angemeldet mit „Helfer“ oder „Vorstandssitzungen ansehen“: nur die eigenen Schritte
 *  - /vorstand/aufgabe           öffentlich mit dem persönlichen Link (Token aus E-Mail/WhatsApp): ansehen, Status, Anmerkung
 *
 * Anmerkungen lassen sich nur anlegen – es gibt bewusst keine Route zum Ändern oder Löschen (die Datenbank verweigert es auch).
 */
const nr = z.coerce.number().int().positive();
const pId = z.object({ id: nr });
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const schrittSchema = z.object({
  titel: z.string().trim().min(1, 'Bitte die Aufgabe benennen.').max(200), beschreibung: z.string().max(10_000).nullish(),
  faellig: datum.nullish().or(z.literal('').transform(() => null)), adrnr: z.string().max(20).nullish(), extern: z.string().max(120).nullish(),
  benachrichtigen: z.boolean().default(true),
  /** Projekt (Issue 692): fehlt = vom Thema erben bzw. unverändert, null = ohne */
  projekt_id: nr.nullish(),
  /** geschätzter Aufwand in Stunden (Kapazitätsplanung): fehlt = unverändert, leer = keine Schätzung; auch „1,5“ */
  aufwand_std: betragOpt.refine((v) => v == null || (v >= 0 && v <= 999), 'Der Aufwand liegt zwischen 0 und 999 Stunden.'),
});
const anmerkungSchema = z.object({
  text: z.string().max(10_000), sichtbarkeit: z.enum(['INTERN', 'GETEILT']).default('INTERN'), schritt_id: nr.nullish(),
  art: z.enum(['NOTIZ', 'KORREKTUR', 'RUECKNAHME']).default('NOTIZ'), bezug_id: nr.nullish(),
});
const dateienSchema = z.array(z.object({ name: z.string().trim().min(1).max(250), data: z.string() })).min(1, 'Bitte mindestens eine Datei wählen.').max(10);

const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const zugriff = (req: FastifyRequest): Zugriff => ({ name: wer(req), userId: req.user?.id ?? null, alle: can(req, P_VS.edit) });


// ---------------------------------------------------------------- Missbrauch des öffentlichen Links bremsen
const bremse = new Bremse();

// ---------------------------------------------------------------- E-Mails (nicht kritisch: ein Fehler bricht den Vorgang nicht ab)

/** Protokoll für Warnungen (Anfrage-Log oder Laufprotokoll eines Jobs) */
type Warner = { warn: (o: Record<string, unknown>, t?: string) => void };

const MAILTEXT: Record<Anlass, string> = { ZUGEWIESEN: 'vorstand.aufgabe.zugewiesen', ERINNERUNG: 'vorstand.aufgabe.erinnerung', ERLEDIGT: 'vorstand.aufgabe.erledigt' };

/**
 * E-Mail zu Schritten senden und vermerken (benachrichtigt_am bzw. erinnert_am, Systemeintrag im Verlauf).
 * Ergebnis: gesendet und – je Schritt – warum nicht (keine E-Mail-Adresse, kein Versand eingerichtet …).
 */
export async function schrittMails(ids: number[], anlass: Anlass, von: Wer, log: Warner): Promise<{ gesendet: number; hinweise: string[] }> {
  const hinweise: string[] = [];
  let gesendet = 0;
  if (!ids.length) return { gesendet, hinweise };
  if (!(await mailVerfuegbar())) return { gesendet, hinweise: ['Der E-Mail-Versand ist nicht eingerichtet – bitte den Link per WhatsApp oder persönlich weitergeben.'] };
  const v = await vereinLesen();
  const portal = (await portalUrl()) ?? '';
  if (!portal) return { gesendet, hinweise: ['Die Adresse des Portals ist nicht eingestellt (Administration → Einstellungen) – ohne sie gibt es keinen Link.'] };
  for (const id of ids) {
    const d = await mailDaten(DB, id, anlass, portal);
    if (!d) {
      if (anlass !== 'ERLEDIGT') hinweise.push(`Aufgabe ${id}: keine E-Mail-Adresse oder extern – bitte den Link anders weitergeben.`);
      continue;
    }
    try {
      const t = await mailtextFuellen(DB, v, MAILTEXT[anlass], d.werte);
      const r = await mailSenden(v, {
        modus: 'senden', anwendung: 'Vorstandssitzungen', objekt: `VS_SCHRITT:${id}`, an: d.an, cc: d.cc ?? undefined, betreff: t.betreff, text: t.text,
        benutzer: von.name, anhaenge: [], persoenlich: false,
        // Mails mit persönlichem Link werden nie gespeichert – neu auslösen statt wiederholen
        wiederholung: d.mitLink ? { art: 'NEU_AUSLOESEN', hinweis: 'Im Thema an der Aufgabe „Benachrichtigen“ erneut senden (Vorstandssitzungen → Themenparkplatz).' } : undefined,
      });
      if (r.status === 'fehler') { hinweise.push(`${d.werte.Verantwortlich}: ${r.fehler}`); continue; }
      gesendet++;
      await withChange({ userId: von.userId, username: von.name, action: 'VS_SCHRITT_MAIL' }, async (tx) => {
        if (anlass === 'ZUGEWIESEN') await tx`update tco.vs_schritte set benachrichtigt_am = now() where id = ${id}`;
        if (anlass === 'ERINNERUNG') await tx`update tco.vs_schritte set erinnert_am = current_date where id = ${id}`;
        const [s] = await tx`select thema_id, titel from tco.vs_schritte where id = ${id}`;
        const was = anlass === 'ZUGEWIESEN' ? 'Benachrichtigung' : anlass === 'ERINNERUNG' ? `Erinnerung${d.cc ? ' (Kopie an den Betreuer)' : ''}` : 'Meldung „erledigt“';
        // Mit Schrittbezug zeigt der Verlauf den Schritt schon in der Kopfzeile – dann den Titel nicht im Text wiederholen
        const zumSchritt = anlass === 'ERLEDIGT';
        await anmerkungAnlegen(tx, { thema_id: Number(s.thema_id), schritt_id: zumSchritt ? null : id, art: 'SYSTEM', sichtbarkeit: zumSchritt ? 'INTERN' : 'GETEILT',
          text: `${was}${zumSchritt ? ` zur Aufgabe „${s.titel}“` : ''} per E-Mail an ${d.an}`, weg: 'SYSTEM' }, von);
      });
    } catch (e) {
      log.warn({ schritt: id, err: (e as Error).message }, 'Vorstandssitzungen: E-Mail zur Aufgabe nicht gesendet');
      hinweise.push(`${d.werte.Verantwortlich}: ${(e as Error).message}`);
    }
  }
  return { gesendet, hinweise };
}

/** Erinnerungen des Tages (Job tco.vorstand.erinnerung) */
export async function erinnerungenSenden(von: Wer, log: Warner) {
  const ids = await erinnerungFaellig(DB, heute());
  const r = await schrittMails(ids, 'ERINNERUNG', von, log);
  return { faellig: ids.length, ...r };
}

/** Text für die Antwort nach dem Sichern mit Benachrichtigung */
const mailText = (r: { gesendet: number; hinweise: string[] }) => [r.gesendet ? 'Benachrichtigung per E-Mail gesendet.' : '', ...r.hinweise].filter(Boolean).join(' ');

export async function schritteRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_VS.display) };
  const angemeldet = { preHandler: requireAuth() };
  /** „Meine Aufgaben“: Helfer und Vorstand */
  const meine = (req: FastifyRequest) => {
    if (!can(req, P_VS.helfer) && !can(req, P_VS.display)) throw new BusinessError('Für „Meine Aufgaben“ fehlt die Berechtigung (Helfer).', 403);
  };

  // ------------------------------------------------------------ Anmerkungen (Vorstand)
  app.post('/vorstand/themen/:id/anmerkungen', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = anmerkungSchema.parse(req.body);
    const [t] = await DB`select 1 from tco.vs_themen where id = ${id}`;
    if (!t) throw new BusinessError('Das Thema gibt es nicht (mehr).', 404);
    const mitglied = await meinMitglied(DB, req.user?.id);
    await change(req, (tx) => anmerkungAnlegen(tx, { thema_id: id, schritt_id: b.schritt_id ?? null, art: b.art, sichtbarkeit: b.sichtbarkeit, text: b.text, bezug_id: b.bezug_id ?? null },
      { name: wer(req), userId: req.user?.id ?? null, adrnr: mitglied?.adrnr ?? null }), { action: 'VS_ANMERKUNG' });
    return { text: b.art === 'RUECKNAHME' ? 'Anmerkung zurückgenommen – sie bleibt durchgestrichen im Verlauf.' : 'Anmerkung gesichert.' };
  });

  // ------------------------------------------------------------ Personen und Vorlagen
  app.get('/vorstand/personen', lesen, async () => personenLesen(DB));
  app.get('/vorstand/personen/suche', lesen, async (req) => {
    const q = z.object({ q: z.string().max(100).default('') }).parse(req.query);
    return { personen: await mitgliederSuchen(DB, q.q) };
  });
  app.get('/vorstand/vorlagen', lesen, async (req) => ({
    vorlagen: await vorlagenLesen(DB), kategorien: (await kategorienLesen(DB)).filter((k) => k.aktiv !== false).map((k) => ({ id: k.id, name: k.name })),
    /** Schritte eines Themas als Checkliste speichern */ checkliste_anlegen: can(req, P_CL.edit),
  }));

  /** Punkte einer Checkliste zur Auswahl (Issue 713): einzelner Punkt oder Knoten statt der ganzen Checkliste; dazu ihre Termine */
  app.get('/vorstand/vorlagen/:id/punkte', lesen, async (req) => {
    const c = await checklisteLesen(DB, pId.parse(req.params).id);
    return {
      id: c.id, titel: c.titel, jaehrlich: c.jaehrlich,
      punkte: c.schritte.map((s) => ({ id: s.id, titel: s.titel, nr: s.nr, ebene: s.ebene, blatt: s.blatt, termin_text: s.termin_text, relativ: s.tage_vor != null, anlagen: s.anlagen.length })),
      bezuege: c.bezuege.filter((b) => !b.abgesagt).map((b) => ({ id: b.id, titel: b.titel, termin: b.termin })),
    };
  });

  // ------------------------------------------------------------ Schritte verwalten (Einreicher oder Pflege)
  app.post('/vorstand/themen/:id/schritte', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const { benachrichtigen, ...b } = schrittSchema.parse(req.body);
    const sid = await change(req, (tx) => schrittAnlegen(tx, id, b, zugriff(req), heute()), { action: 'VS_SCHRITT' });
    const m = benachrichtigen && b.adrnr ? await schrittMails([sid], 'ZUGEWIESEN', zugriff(req), req.log) : { gesendet: 0, hinweise: [] };
    return { id: sid, text: ['Aufgabe angelegt.', mailText(m)].filter(Boolean).join(' ') };
  });

  /** Schritt aus der Sitzung (z. B. zu einem Beschluss): Thema des Punkts, sonst wird eines angelegt */
  app.post('/vorstand/tops/:id/schritte', { preHandler: requireAuth(P_VS.edit) }, async (req) => {
    const { id } = pId.parse(req.params);
    const { benachrichtigen, eintrag_id, ...b } = schrittSchema.extend({ eintrag_id: nr.nullish() }).parse(req.body);
    const r = await change(req, async (tx) => {
      if (eintrag_id) {
        const [e] = await tx`select 1 from tco.vs_eintraege where id = ${eintrag_id} and top_id = ${id}`;
        if (!e) throw new BusinessError('Der Eintrag gehört nicht zu diesem Tagesordnungspunkt.');
      }
      const t = await themaFuerTop(tx, id, zugriff(req));
      return { thema_id: t.thema_id, id: await schrittAnlegen(tx, t.thema_id, b, zugriff(req), heute(), { sitzung_id: t.sitzung_id, eintrag_id: eintrag_id ?? null }) };
    }, { action: 'VS_SCHRITT' });
    const m = benachrichtigen && b.adrnr ? await schrittMails([r.id], 'ZUGEWIESEN', zugriff(req), req.log) : { gesendet: 0, hinweise: [] };
    return { ...r, text: ['Aufgabe angelegt – sie steht beim Thema und unter Aufgaben.', mailText(m)].filter(Boolean).join(' ') };
  });

  app.put('/vorstand/schritte/:id', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const { benachrichtigen, ...b } = schrittSchema.parse(req.body);
    const r = await change(req, (tx) => schrittAendern(tx, id, b, zugriff(req), heute()), { action: 'VS_SCHRITT' });
    const m = benachrichtigen && r.neuerVerantwortlicher && b.adrnr ? await schrittMails([id], 'ZUGEWIESEN', zugriff(req), req.log) : { gesendet: 0, hinweise: [] };
    return { text: ['Gesichert.', mailText(m)].filter(Boolean).join(' ') };
  });

  app.delete('/vorstand/schritte/:id', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => schrittLoeschen(tx, id, zugriff(req)), { action: 'VS_SCHRITT' });
    return { text: 'Aufgabe gelöscht.' };
  });

  /**
   * Aufgaben-Ansicht für den Vorstand (Issue 643): der Schritt mit seinem ganzen Thema – Schritte (mit Link, WhatsApp, E-Mail
   * für die Pflege), Anlagen, alle Anmerkungen und die Prüfung der Hash-Kette. „gelesen“ setzt erst POST …/gelesen.
   */
  app.get('/vorstand/schritte/:id/detail', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const [s] = await DB`select thema_id from tco.vs_schritte where id = ${id}`;
    if (!s) throw new BusinessError('Die Aufgabe gibt es nicht (mehr).', 404);
    const themaId = Number(s.thema_id);
    const userId = req.user?.id ?? null;
    const t = await themaLesen(DB, themaId, userId, heute());
    const pflege = (await darfSchritte(DB, themaId, zugriff(req))) && t.stand !== 'ABGESCHLOSSEN' && t.stand !== 'ZUSAMMENGEFUEHRT';
    let schritte = await mitZaehlern(DB, await schritteLesen(DB, { themaIds: [themaId], stichtag: heute() }), { userId, nurGeteilt: false });
    if (pflege) schritte = await mitLinks(DB, schritte, (await portalUrl()) ?? '', heute());
    const antwort = { schritt_id: id, pflege, thema: t, schritte, anmerkungen: await anmerkungenLesen(DB, themaId, { userId }), pruefung: await verlaufPruefen(DB, themaId) };
    return { ...antwort, neu_seit: await gelesenBis(DB, id, userId) };
  });

  app.post('/vorstand/schritte/:id/gelesen', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    await gelesenSetzen(DB, id, req.user?.id);
    return { ok: true };
  });

  app.post('/vorstand/schritte/:id/status', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ status: z.enum(['OFFEN', 'IN_ARBEIT', 'ERLEDIGT', 'ENTFAELLT']) }).parse(req.body);
    await change(req, async (tx) => {
      const [s] = await tx`select thema_id, exists (select 1 from tco.vs_umlauf u where u.folge_schritt_id = ${id}) as umlauf_folge from tco.vs_schritte where id = ${id}`;
      if (!s) throw new BusinessError('Die Aufgabe gibt es nicht (mehr).', 404);
      // Folgeaufgabe eines Umlaufbeschlusses: Thema ist mit der Annahme abgeschlossen, die Aufgabe bleibt abzuhaken
      await themaFuerSchritte(tx, Number(s.thema_id), zugriff(req), { auchAbgeschlossen: !!s.umlauf_folge });
      await statusSetzen(tx, id, b.status, zugriff(req), 'PFLEGE');
    }, { action: 'VS_SCHRITT' });
    return { text: `Status: ${STATUS_TEXT[b.status]}.` };
  });

  app.post('/vorstand/schritte/:id/link', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => linkErneuern(tx, id, zugriff(req), heute()), { action: 'VS_SCHRITT' });
    return { text: 'Neuer Link erzeugt – der bisherige gilt nicht mehr.' };
  });

  /** Verantwortlichen (erneut) per E-Mail benachrichtigen */
  app.post('/vorstand/schritte/:id/benachrichtigen', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const [s] = await DB`select thema_id from tco.vs_schritte where id = ${id}`;
    if (!s) throw new BusinessError('Die Aufgabe gibt es nicht (mehr).', 404);
    await change(req, (tx) => themaFuerSchritte(tx, Number(s.thema_id), zugriff(req)));
    const m = await schrittMails([id], 'ZUGEWIESEN', zugriff(req), req.log);
    if (!m.gesendet) throw new BusinessError(m.hinweise.join(' ') || 'Die E-Mail konnte nicht gesendet werden.');
    return { text: mailText(m) };
  });

  /** Schritte aus einer Checkliste übernehmen */
  app.post('/vorstand/themen/:id/vorlage', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    // punkt_id: nur dieser Punkt (ohne Unterpunkte ein Schritt) bzw. die Unterpunkte dieses Knotens (Issue 713)
    const b = z.object({ checkliste_id: nr, punkt_id: nr.nullish(), ziel: datum.nullish(), benachrichtigen: z.boolean().default(false) }).parse(req.body);
    const neu = await change(req, (tx) => vorlageUebernehmen(tx, id, b.checkliste_id, b.ziel ?? null, zugriff(req), heute(), { punkt_id: b.punkt_id ?? null }), { action: 'VS_SCHRITT' });
    const n = neu.length;
    let m = { gesendet: 0, hinweise: [] as string[] };
    if (b.benachrichtigen) {
      const ids = (await DB`select id from tco.vs_schritte where id = any(${neu}) and benachrichtigt_am is null and adrnr is not null`).map((r) => Number(r.id));
      m = await schrittMails(ids, 'ZUGEWIESEN', zugriff(req), req.log);
    }
    return { anzahl: n, text: [`${n} Aufgabe${n === 1 ? '' : 'n'} übernommen.`, mailText(m)].filter(Boolean).join(' ') };
  });

  /**
   * Aufgaben aus einem Checklistenpunkt, die zu keinem Thema und keinem Tagesordnungspunkt gehören (Issue 713): ein Punkt
   * ohne Unterpunkte wird eine Aufgabe, bei einem Knoten seine Unterpunkte. Sie stehen unter Aufgaben → „Aus Checklisten“.
   */
  app.post('/vorstand/aufgaben/aus-checkliste', lesen, async (req) => {
    const b = z.object({ punkt_id: nr, bezug_id: nr.nullish(), ziel: datum.nullish().or(z.literal('')), benachrichtigen: z.boolean().default(false) }).parse(req.body);
    const r = await change(req, (tx) => aufgabenAusPunkt(tx, { punkt_id: b.punkt_id, bezug_id: b.bezug_id ?? null, ziel: b.ziel || null }, zugriff(req), heute()), { action: 'VS_SCHRITT' });
    let m = { gesendet: 0, hinweise: [] as string[] };
    if (b.benachrichtigen) {
      const ids = (await DB`select id from tco.vs_schritte where id = any(${r.ids}) and benachrichtigt_am is null and adrnr is not null`).map((x) => Number(x.id));
      m = await schrittMails(ids, 'ZUGEWIESEN', zugriff(req), req.log);
    }
    const n = r.ids.length;
    return { thema_id: r.thema_id, ids: r.ids, anzahl: n, text: [`${n} Aufgabe${n === 1 ? '' : 'n'} angelegt – zu finden unter Vorstandssitzungen → Aufgaben → „Aus Checklisten“.`, mailText(m)].filter(Boolean).join(' ') };
  });

  /** Aufgabe ohne Thema anlegen – steht unter Aufgaben → „Ohne Thema“ */
  app.post('/vorstand/aufgaben', lesen, async (req) => {
    const { benachrichtigen, checkliste_id, punkt_id, ...b } = schrittSchema.extend({ checkliste_id: nr.nullish(), punkt_id: nr.nullish() }).parse(req.body);
    if (checkliste_id || punkt_id) {
      // mit Checkliste bzw. Punkt: dieselbe Übernahme wie „Als Aufgabe anlegen“ in der App Checklisten – die Punkte werden die Schritte
      const r = await change(req, (tx) => aufgabenAusPunkt(tx, { checkliste_id: checkliste_id ?? null, punkt_id: punkt_id ?? null, ziel: b.faellig || null,
        titel: b.titel, beschreibung: b.beschreibung ?? null, ersatz_adrnr: b.adrnr ?? null }, zugriff(req), heute()), { action: 'VS_SCHRITT' });
      let m = { gesendet: 0, hinweise: [] as string[] };
      if (benachrichtigen) {
        const ids = (await DB`select id from tco.vs_schritte where id = any(${r.ids}) and benachrichtigt_am is null and adrnr is not null`).map((x) => Number(x.id));
        m = await schrittMails(ids, 'ZUGEWIESEN', zugriff(req), req.log);
      }
      const n = r.ids.length;
      return { id: r.ids[0], ids: r.ids, thema_id: r.thema_id, text: [`„${r.titel}“ mit ${n} Aufgabe${n === 1 ? '' : 'n'} aus der Checkliste angelegt – zu finden unter Aufgaben.`, mailText(m)].filter(Boolean).join(' ') };
    }
    const r = await change(req, (tx) => freieAufgabe(tx, b, zugriff(req), heute()), { action: 'VS_SCHRITT' });
    const m = benachrichtigen && b.adrnr ? await schrittMails([r.id], 'ZUGEWIESEN', zugriff(req), req.log) : { gesendet: 0, hinweise: [] };
    return { id: r.id, thema_id: r.thema_id, text: ['Aufgabe angelegt – zu finden unter Aufgaben → „Ohne Thema“.', mailText(m)].filter(Boolean).join(' ') };
  });

  /** Checklistenthema in den Themenparkplatz aufnehmen – danach kann es Tagesordnungspunkt einer Sitzung werden */
  app.post('/vorstand/themen/:id/in-parkplatz', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => themaEinblenden(tx, id, zugriff(req)), { action: 'VS_THEMA' });
    return { text: 'In den Themenparkplatz aufgenommen – das Thema kann jetzt in eine Sitzung übernommen werden.' };
  });

  /** Gegenrichtung: Schritte des Themas als neue Checkliste speichern (zusätzlich Recht „Checklisten pflegen“) */
  app.post('/vorstand/themen/:id/als-checkliste', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    if (!can(req, P_CL.edit)) throw new BusinessError('Zum Anlegen einer Checkliste fehlt das Recht „Checklisten pflegen“.', 403);
    const b = z.object({ titel: z.string().trim().max(200).nullish(), kategorie_id: nr.nullish(), verantwortliche: z.boolean().default(true) }).parse(req.body);
    const r = await change(req, (tx) => alsChecklisteSpeichern(tx, id, b, zugriff(req)), { action: 'VS_SCHRITT' });
    return { ...r, text: `Checkliste „${r.titel}“ mit ${r.schritte} Schritt${r.schritte === 1 ? '' : 'en'} angelegt.` };
  });

  // ------------------------------------------------------------ Meine Aufgaben (Helfer und Vorstand, nur eigene Schritte)
  app.get('/vorstand/meine/schritte', angemeldet, async (req) => {
    meine(req);
    const ich = await meinMitglied(DB, req.user?.id);
    if (!ich) return { ich: null, schritte: [], themen: [] };
    const schritte = await mitZaehlern(DB, await schritteLesen(DB, { adrnr: ich.adrnr, stichtag: heute() }), { userId: req.user?.id ?? null, nurGeteilt: !can(req, P_VS.display) });
    const themen = await themaFuerHelfer(DB, [...new Set(schritte.map((s) => s.thema_id))]);
    const eigene = schritte.map((s) => s.id);
    return {
      ich, schritte,
      themen: await Promise.all([...themen.values()].map(async (t) => ({ ...t, anmerkungen: await anmerkungenLesen(DB, t.id, { helfer: { schritte: eigene }, userId: req.user?.id ?? null }) }))),
    };
  });

  /**
   * Aufgaben-Ansicht (Issue 643): eigene Aufgabe mit allem, was dem Thema zugeordnet ist – Beschreibung, alle Schritte, alle
   * Dateien und die geteilten Anmerkungen aller Schritte (interne nur für den Vorstand). „gelesen“ setzt erst POST …/gelesen.
   */
  app.get('/vorstand/meine/schritte/:id/detail', angemeldet, async (req) => {
    meine(req);
    const { id } = pId.parse(req.params);
    const ich = await meinMitglied(DB, req.user?.id);
    const s = await meinSchritt(DB, id, ich?.adrnr ?? null);
    const userId = req.user?.id ?? null;
    // Torsten 2026-12-11: Helfer sehen alles zum Thema, interne Anmerkungen bleiben aber dem Vorstand vorbehalten
    const nurGeteilt = !can(req, P_VS.display);
    const t = await themaLesen(DB, s.thema_id, userId, heute());
    const schritte = await mitZaehlern(DB, await schritteLesen(DB, { themaIds: [s.thema_id], stichtag: heute() }), { userId, nurGeteilt });
    const antwort = {
      schritt_id: id, pflege: false,
      thema: { id: t.id, titel: t.titel, beschreibung: t.beschreibung, helfer_info: t.helfer_info, von: t.von, bis: t.bis, stand: t.stand, stand_text: t.stand_text, einreicher: t.einreicher, anlagen: t.anlagen },
      schritte, anmerkungen: await anmerkungenLesen(DB, s.thema_id, { userId, nurGeteilt }),
    };
    return { ...antwort, neu_seit: await gelesenBis(DB, id, userId) };
  });

  app.post('/vorstand/meine/schritte/:id/gelesen', angemeldet, async (req) => {
    meine(req);
    const { id } = pId.parse(req.params);
    await meinSchritt(DB, id, (await meinMitglied(DB, req.user?.id))?.adrnr ?? null);
    await gelesenSetzen(DB, id, req.user?.id);
    return { ok: true };
  });

  app.post('/vorstand/meine/schritte/:id/status', angemeldet, async (req) => {
    meine(req);
    const { id } = pId.parse(req.params);
    const b = z.object({ status: z.enum(['OFFEN', 'IN_ARBEIT', 'ERLEDIGT']) }).parse(req.body);
    const ich = await meinMitglied(DB, req.user?.id);
    await meinSchritt(DB, id, ich?.adrnr ?? null);
    const r = await change(req, (tx) => statusSetzen(tx, id, b.status, { name: wer(req), userId: req.user?.id ?? null, adrnr: ich!.adrnr }, 'VERANTWORTLICH'), { action: 'VS_SCHRITT' });
    if (b.status === 'ERLEDIGT' && r.betreuer_user && r.betreuer_user !== req.user?.id) await schrittMails([id], 'ERLEDIGT', zugriff(req), req.log);
    return { text: `Status: ${STATUS_TEXT[b.status]}.` };
  });

  app.post('/vorstand/meine/schritte/:id/anmerkungen', angemeldet, async (req) => {
    meine(req);
    const { id } = pId.parse(req.params);
    const b = z.object({ text: z.string().max(10_000) }).parse(req.body);
    const ich = await meinMitglied(DB, req.user?.id);
    const s = await meinSchritt(DB, id, ich?.adrnr ?? null);
    // Anmerkungen des Verantwortlichen sind immer mit dem Vorstand und den Helfern des Schritts geteilt
    await change(req, (tx) => anmerkungAnlegen(tx, { thema_id: s.thema_id, schritt_id: id, sichtbarkeit: 'GETEILT', text: b.text },
      { name: wer(req), userId: req.user?.id ?? null, adrnr: ich!.adrnr }), { action: 'VS_ANMERKUNG' });
    return { text: 'Anmerkung gesichert.' };
  });

  app.post('/vorstand/meine/schritte/:id/anlagen', { ...angemeldet, bodyLimit: 25 * 1024 * 1024 }, async (req) => {
    meine(req);
    const { id } = pId.parse(req.params);
    const b = z.object({ dateien: dateienSchema }).parse(req.body);
    const ich = await meinMitglied(DB, req.user?.id);
    const s = await meinSchritt(DB, id, ich?.adrnr ?? null);
    if (s.status === 'ERLEDIGT' || s.status === 'ENTFAELLT') throw new BusinessError('Die Aufgabe ist abgeschlossen.');
    await change(req, async (tx) => {
      for (const d of b.dateien) {
        const inhalt = Buffer.from(d.data.replace(/^data:[^,]*,/, ''), 'base64');
        await themaAnlageAnlegen(tx, s.thema_id, { dateiname: d.name, mime: dateityp(d.name, null, inhalt), inhalt },
          { name: wer(req), userId: req.user?.id ?? null, alle: false }, { schritt_id: id, ohnePruefung: true });
      }
    }, { action: 'VS_SCHRITT' });
    ablageAnstossen();
    return { text: `${b.dateien.length} Datei${b.dateien.length === 1 ? '' : 'en'} angehängt.` };
  });

  app.post('/vorstand/meine/schritte/:id/links', angemeldet, async (req) => {
    meine(req);
    const { id } = pId.parse(req.params);
    const b = linkSchema.parse(req.body);
    const ich = await meinMitglied(DB, req.user?.id);
    const s = await meinSchritt(DB, id, ich?.adrnr ?? null);
    if (s.status === 'ERLEDIGT' || s.status === 'ENTFAELLT') throw new BusinessError('Die Aufgabe ist abgeschlossen.');
    await change(req, (tx) => themaAnlageAnlegen(tx, s.thema_id, { url: b.url, bezeichnung: b.bezeichnung ?? null },
      { name: wer(req), userId: req.user?.id ?? null, alle: false }, { schritt_id: id, ohnePruefung: true }), { action: 'VS_SCHRITT' });
    return { text: 'Link hinzugefügt.' };
  });

  app.get('/vorstand/meine/schritte/:id/anlagen/:aid', angemeldet, async (req, reply) => {
    meine(req);
    const p = z.object({ id: nr, aid: nr }).parse(req.params);
    const ich = await meinMitglied(DB, req.user?.id);
    const s = await meinSchritt(DB, p.id, ich?.adrnr ?? null);
    // alle Dateien des Themas der eigenen Aufgabe (Issue 643: Helfer sehen alles, was dem Thema zugeordnet ist)
    const [a] = await DB.unsafe(`select ${DATEI_SPALTEN} from tco.vs_themen_anlagen where id = $1 and thema_id = $2`, [p.aid, s.thema_id]);
    if (!a) throw new BusinessError('Die Anlage gibt es nicht (mehr).', 404);
    return anlageSenden(reply, dateiAus(a));
  });

  // ------------------------------------------------------------ öffentlich: persönlicher Link
  /** Aufgabe zum Link: Schritt, Thema (nur Titel und Kurzinfo), geteilte Anmerkungen zum Schritt, was der Link noch erlaubt */
  app.get('/vorstand/aufgabe', async (req) => {
    bremse.pruefen(req, 120, 'lesen');
    const { t } = z.object({ t: z.string().min(32).max(100) }).parse(req.query);
    const s = await schrittZumToken(DB, t);
    const [th] = await DB`select titel, helfer_info from tco.vs_themen where id = ${s.thema_id}`;
    const ich = req.user && !req.user.apiKey ? await meinMitglied(DB, req.user.id) : null;
    const anmerkungen = (await anmerkungenLesen(DB, Number(s.thema_id), { helfer: { schritte: [Number(s.id)] } })).filter((a) => a.schritt_id === Number(s.id));
    return {
      verein: (await vereinLesen()).name, zustand: linkZustand({ status: s.status as SchrittStatus, token_bis: s.bis as string | null }, heute()),
      schritt: {
        id: Number(s.id), titel: s.titel as string, beschreibung: (s.beschreibung as string) ?? null, faellig: (s.faellig as string) ?? null,
        status: s.status as SchrittStatus, status_text: STATUS_TEXT[s.status as SchrittStatus], verantwortlich: s.verantwortlich as string, betreuer: (s.betreuer as string) ?? null,
      },
      thema: { titel: th.titel as string, info: (th.helfer_info as string) ?? null },
      anmerkungen: anmerkungen.map(({ eigene: _e, ...a }) => a),
      // angemeldet als der Verantwortliche: der offizielle Weg ist „Meine Aufgaben“
      im_portal: !!ich && ich.adrnr === s.adrnr,
    };
  });

  /** mit dem Link: Status setzen (in Arbeit, erledigt) und/oder eine Anmerkung schreiben – im Namen des Verantwortlichen */
  app.post('/vorstand/aufgabe', async (req) => {
    bremse.pruefen(req, 30, 'senden');
    const b = z.object({ t: z.string().min(32).max(100), status: z.enum(['IN_ARBEIT', 'ERLEDIGT']).nullish(), text: z.string().max(10_000).nullish() }).parse(req.body);
    if (!b.status && !b.text?.trim()) throw new BusinessError('Bitte den Stand wählen oder eine Anmerkung schreiben.');
    const s = await schrittZumToken(DB, b.t);
    if (linkZustand({ status: s.status as SchrittStatus, token_bis: s.bis as string | null }, heute()) !== 'AKTIV') {
      throw new BusinessError('Die Aufgabe ist abgeschlossen oder der Link ist abgelaufen – Änderungen sind darüber nicht mehr möglich.');
    }
    const angemeldet = req.user && !req.user.apiKey ? await meinMitglied(DB, req.user.id) : null;
    const von: Wer = { name: s.verantwortlich as string, userId: angemeldet?.adrnr === s.adrnr ? req.user!.id : null, adrnr: s.adrnr as string };
    let betreuer: string | null = null;
    await withChange({ userId: von.userId, username: `${von.name} (Link)`, action: 'VS_SCHRITT_LINK' }, async (tx) => {
      if (b.text?.trim()) await anmerkungAnlegen(tx, { thema_id: Number(s.thema_id), schritt_id: Number(s.id), sichtbarkeit: 'GETEILT', text: b.text, weg: 'LINK' }, von);
      if (b.status && b.status !== s.status) betreuer = (await statusSetzen(tx, Number(s.id), b.status, von, 'VERANTWORTLICH', 'LINK')).betreuer_user;
    });
    if (b.status === 'ERLEDIGT' && betreuer) await schrittMails([Number(s.id)], 'ERLEDIGT', von, req.log);
    return { text: b.status === 'ERLEDIGT' ? 'Danke! Die Aufgabe ist als erledigt gemeldet.' : 'Gesichert – danke für die Rückmeldung.' };
  });
}
