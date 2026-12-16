import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { appAktiv } from '../../../../server/src/funktionsschalter.js';
import { mailVerfuegbar } from '../../../../server/src/lib/mail.js';
import { heute } from '../format.js';
import { gruppenLesen } from '../gruppen/logik.js';
import { ALTER, AUSWAHL_LEER, auswahlWerte, empfaengerLesen } from '../rundschreiben/empfaenger.js';
import { sql } from '../../../../server/src/db.js';
import { DB, vereinLesen } from '../verein.js';
import {
  antwortenLesen, antwortSpeichern, eigeneAntwort, listeLesen, meineTeilnahmen, P_UF, teilnahmenAnlegen, teilnahmeZumSchluessel, teilnehmerLesen,
  umfrageLesen, zaehlerLesen, ZAEHLER_LEER, type Umfrage,
} from './daten.js';
import {
  antwortGesperrt, antwortPruefen, auswerten, csv, ergebnisSicht, FRAGE_ART_TEXT, FRAGE_ARTEN, FRAGEN_MAX, fragenSaeubern, FREITEXT_MAX, OPTIONEN_MAX,
  startFehler, statusAm, STATUS_TEXT, type Frage,
} from './logik.js';
import { senden } from './versand.js';

/**
 * App „Umfragen“ (Issue 686, Stufe U1): Der Vorstand legt Umfragen an (Fragen, Empfänger wie im Rundschreiben, anonym oder
 * namentlich, Frist), startet sie mit Einladung per E-Mail und sieht das Ergebnis. Teilnehmer antworten über den
 * persönlichen Link (/umfrage?k=…, ohne Anmeldung) oder unter „Mein Bereich → Meine Umfragen“.
 *
 *  - Pflege:     GET/POST /umfragen, GET/PUT/DELETE /umfragen/:id, POST /umfragen/:id/(starten|erinnern|beenden|kopieren),
 *                GET /umfragen/:id/empfaenger, GET /umfragen/:id/export, GET /umfragen/auswahl
 *  - Mitglied:   GET /umfragen/meine
 *  - Antworten:  GET /umfragen/teilnahme?k=…, POST /umfragen/teilnahme (k = Link-Schlüssel oder m-<Teilnahme-Nr.>)
 */
const U = '/umfragen';
const pId = z.object({ id: z.coerce.number().int().positive() });
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const adrnr = z.string().trim().min(1).max(40);
const frageSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,20}$/),
  art: z.enum(FRAGE_ARTEN),
  text: z.string().max(500, 'Ein Fragetext darf höchstens 500 Zeichen haben.'),
  optionen: z.array(z.string().max(200, 'Eine Antwortmöglichkeit darf höchstens 200 Zeichen haben.')).max(OPTIONEN_MAX, `Höchstens ${OPTIONEN_MAX} Antwortmöglichkeiten je Frage.`).default([]),
  pflicht: z.boolean().default(false),
});
const entwurfSchema = z.object({
  titel: z.string().trim().max(200, 'Der Titel darf höchstens 200 Zeichen haben.'),
  einleitung: z.string().max(5000, 'Die Einleitung darf höchstens 5.000 Zeichen haben.'),
  fragen: z.array(frageSchema).max(FRAGEN_MAX, `Höchstens ${FRAGEN_MAX} Fragen.`),
  auswahl: z.object({
    alle: z.boolean(), gruppen: z.array(z.number().int().positive()).max(200), alter: z.enum(ALTER), arten: z.array(z.string().max(20)).max(50),
    dazu: z.array(adrnr).max(2000), ohne: z.array(adrnr).max(2000), rollen: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
  }),
  anonym: z.boolean(),
  frist: datum.nullish().transform((x) => x || null),
  mindestzahl: z.coerce.number().int().min(1).max(50),
  ergebnis_teilnehmer: z.boolean(),
  erinnerung: z.boolean(),
  aendern: z.boolean(),
});
const schluessel = z.string().trim().min(1).max(80);
const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';

function nurEntwurf(u: Umfrage) {
  if (u.status !== 'ENTWURF') throw new BusinessError('Eine gestartete Umfrage lässt sich nicht mehr ändern.', 409);
}

/** was Teilnehmer von der Umfrage sehen (ohne Empfänger und Einstellungen des Vorstands) */
function fuerTeilnehmer(u: Umfrage, h: string) {
  return {
    id: u.id, titel: u.titel, einleitung: u.einleitung, fragen: u.fragen, anonym: u.anonym, frist: u.frist, status: statusAm(u, h), aendern: u.aendern && !u.anonym,
  };
}

async function ergebnis(u: Umfrage, o: { pflege: boolean; h: string }) {
  const antworten = await antwortenLesen(DB, u.id);
  const sicht = ergebnisSicht(u, antworten.length, { pflege: o.pflege, heute: o.h });
  return {
    anzahl: antworten.length, sicht,
    fragen: sicht.sichtbar ? auswerten(u.fragen, antworten.map((a) => a.werte), { mitFreitext: sicht.freitext, mischen: u.anonym }) : [],
    // namentlich und Vorstand: jede Antwort mit Namen
    einzeln: sicht.sichtbar && o.pflege && !u.anonym ? antworten.map((a) => ({ name: a.name ?? '', werte: a.werte })) : [],
  };
}

export async function umfragenRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_UF.display) };
  const pflege = { preHandler: requireAuth(P_UF.edit) };
  const mein = { preHandler: requireAuth(P_UF.mein) };

  app.get(U, lesen, async (req) => ({
    liste: await listeLesen(DB, heute()), mail: await mailVerfuegbar(), pflege: can(req, P_UF.edit), status_text: STATUS_TEXT, art_text: FRAGE_ART_TEXT,
  }));

  /** Werte für die Empfängerauswahl (wie im Rundschreiben) */
  app.get(`${U}/auswahl`, pflege, async () => {
    const gruppen = (await gruppenLesen(DB)).filter((g) => g.aktiv).map((g) => ({ id: g.id, name: g.name, pfad: g.pfad, ebene: g.ebene, gesamt: g.gesamt }));
    return { gruppen, ...(await auswahlWerte(DB)) };
  });

  app.post(U, pflege, async (req) => {
    const id = await change(req, async (tx) => {
      const [r] = await tx`insert into tco.umfragen (titel, auswahl, frist, erstellt_von)
                           values ('', ${tx.json({ ...AUSWAHL_LEER, alle: true } as never)}, (current_date + 14), ${wer(req)}) returning id`;
      return r.id as number;
    }, { action: 'UMFRAGE', reason: 'angelegt' });
    return { id };
  });

  /** als Vorlage verwenden: Fragen, Empfänger und Einstellungen in einen neuen Entwurf */
  app.post(`${U}/:id/kopieren`, pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const u = await umfrageLesen(DB, id);
    const neu = await change(req, async (tx) => {
      const [r] = await tx`insert into tco.umfragen (titel, einleitung, fragen, auswahl, anonym, frist, mindestzahl, ergebnis_teilnehmer, erinnerung, aendern, erstellt_von, kopie_von)
                           values (${`${u.titel} (Kopie)`.slice(0, 200)}, ${u.einleitung}, ${tx.json(u.fragen as never)}, ${tx.json(u.auswahl as never)}, ${u.anonym},
                                   (current_date + 14), ${u.mindestzahl}, ${u.ergebnis_teilnehmer}, ${u.erinnerung}, ${u.aendern}, ${wer(req)}, ${u.id}) returning id`;
      return r.id as number;
    }, { action: 'UMFRAGE', reason: `Kopie von ${id}` });
    return { id: neu };
  });

  app.get(`${U}/:id`, lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const h = heute();
    const u = await umfrageLesen(DB, id);
    const z = (await zaehlerLesen(DB, [id])).get(id) ?? ZAEHLER_LEER;
    return {
      umfrage: { ...u, status: statusAm(u, h) }, zaehler: z, pflege: can(req, P_UF.edit),
      start_fehler: u.status === 'ENTWURF' ? startFehler({ ...u, fragen: fragenSaeubern(u.fragen) }, h) : [],
      teilnehmer: u.status === 'ENTWURF' ? [] : await teilnehmerLesen(DB, id, u.anonym),
      ergebnis: u.status === 'ENTWURF' ? null : await ergebnis(u, { pflege: true, h }),
    };
  });

  app.put(`${U}/:id`, pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = entwurfSchema.parse(req.body);
    await change(req, async (tx) => {
      nurEntwurf(await umfrageLesen(tx, id, { sperren: true }));
      await tx`update tco.umfragen set titel = ${b.titel}, einleitung = ${b.einleitung}, fragen = ${tx.json(b.fragen as never)}, auswahl = ${tx.json(b.auswahl as never)},
                      anonym = ${b.anonym}, frist = ${b.frist}, mindestzahl = ${b.mindestzahl}, ergebnis_teilnehmer = ${b.ergebnis_teilnehmer},
                      erinnerung = ${b.erinnerung}, aendern = ${b.anonym ? false : b.aendern}, geaendert_am = now() where id = ${id}`;
    }, { action: 'UMFRAGE', reason: 'Entwurf geändert' });
    return { ok: true };
  });

  app.delete(`${U}/:id`, pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, async (tx) => {
      nurEntwurf(await umfrageLesen(tx, id, { sperren: true }));
      await tx`delete from tco.umfragen where id = ${id}`;
    }, { action: 'UMFRAGE', reason: 'Entwurf gelöscht' });
    return { ok: true };
  });

  /** Empfänger prüfen: wie viele Personen, wie viele E-Mails, wer ohne Adresse */
  app.get(`${U}/:id/empfaenger`, pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const u = await umfrageLesen(DB, id);
    const e = await empfaengerLesen(DB, u.auswahl);
    return {
      personen: e.personen, mails: e.empfaenger.length, ohne_mail: e.ohneMail.map((o) => ({ name: o.name, grund: o.grund })),
      empfaenger: e.empfaenger.map((x) => ({ email: x.email, namen: x.namen, personen: x.adrnrs.length + x.benutzer.length })),
    };
  });

  /** Starten: Fragen festschreiben, Teilnahmen anlegen, Einladungen im Hintergrund senden */
  app.post(`${U}/:id/starten`, pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const h = heute();
    const n = await change(req, async (tx) => {
      const u = await umfrageLesen(tx, id, { sperren: true });
      nurEntwurf(u);
      const fragen = fragenSaeubern(u.fragen);
      const f = startFehler({ ...u, fragen }, h);
      if (f.length) throw new BusinessError(f.join(' '), 400);
      const e = await empfaengerLesen(tx, u.auswahl);
      if (!e.empfaenger.length && !e.ohneMail.length) throw new BusinessError('Die Auswahl ergibt keine Empfänger.', 400);
      await tx`update tco.umfragen set status = 'LAEUFT', fragen = ${tx.json(fragen as never)}, gestartet_am = now(), gestartet_von = ${wer(req)}, geaendert_am = now() where id = ${id}`;
      return teilnahmenAnlegen(tx, id, e);
    }, { action: 'UMFRAGE', reason: 'gestartet' });
    void senden(id, 'EINLADUNG', wer(req), req.log).catch((e) => req.log.warn({ umfrage: id, err: (e as Error).message }, 'Umfrage: Einladung abgebrochen'));
    return { text: `Umfrage gestartet – ${n} Personen eingeladen. Die E-Mails gehen jetzt nach und nach hinaus.`, eingeladen: n };
  });

  app.post(`${U}/:id/erinnern`, pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const u = await umfrageLesen(DB, id);
    if (statusAm(u, heute()) !== 'LAEUFT') throw new BusinessError('Erinnern geht nur, solange die Umfrage läuft.', 409);
    const r = await senden(id, 'ERINNERUNG', wer(req), req.log);
    await DB`update tco.umfragen set erinnert_am = now() where id = ${id}`;
    return { text: r.gesendet ? `Erinnerung an ${r.gesendet} E-Mail-Adressen gesendet.` : 'Keine E-Mail gesendet – alle haben geantwortet oder es gibt keine Adresse.', hinweise: r.hinweise };
  });

  app.post(`${U}/:id/beenden`, pflege, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, async (tx) => {
      const u = await umfrageLesen(tx, id, { sperren: true });
      if (u.status !== 'LAEUFT') throw new BusinessError('Die Umfrage läuft nicht.', 409);
      // Frist auf gestern, falls später: so gilt überall dieselbe Regel „nach der Frist beendet“
      await tx`update tco.umfragen set status = 'BEENDET', beendet_am = now(), frist = least(frist, current_date - 1) where id = ${id}`;
    }, { action: 'UMFRAGE', reason: 'vorzeitig beendet' });
    return { text: 'Umfrage beendet.' };
  });

  /** Ergebnis als CSV für Excel – nur, wenn das Ergebnis sichtbar ist; anonym ohne Namen und gemischt */
  app.get(`${U}/:id/export`, lesen, async (req, reply) => {
    const { id } = pId.parse(req.params);
    const u = await umfrageLesen(DB, id);
    const antworten = await antwortenLesen(DB, id);
    const sicht = ergebnisSicht(u, antworten.length, { pflege: true, heute: heute() });
    if (!sicht.sichtbar) throw new BusinessError(sicht.grund ?? 'Das Ergebnis ist noch nicht sichtbar.', 409);
    const zeilen = antworten.map((a) => ({ name: a.name ?? '', werte: a.werte }));
    if (u.anonym) zeilen.sort(() => Math.random() - 0.5);
    const name = `Umfrage-${id}-${(u.titel || 'Ergebnis').replace(/[^A-Za-z0-9ÄÖÜäöüß_-]+/g, '-').slice(0, 60)}.csv`;
    reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${encodeURIComponent(name)}"`);
    return csv(u.fragen, zeilen, !u.anonym);
  });

  // ---------------------------------------------------------------- Teilnehmer

  /** Mein Bereich → Meine Umfragen: eigene und die der Kinder (für die ich zahle) */
  app.get(`${U}/meine`, mein, async (req) => {
    const h = heute();
    const zugeordnet = !!(await DB`select 1 from tco.mitglied_benutzer where benutzer_id = ${req.user!.id}`).length;
    const t = await meineTeilnahmen(DB, req.user!.id);
    const umfragen = new Map<number, Umfrage>();
    for (const id of new Set(t.map((x) => x.umfrage_id))) umfragen.set(id, await umfrageLesen(DB, id));
    return {
      zugeordnet, praefix: 'm-',
      liste: t.map((x) => {
        const u = umfragen.get(x.umfrage_id)!;
        return {
          teilnahme_id: x.id, fuer: x.fuer_mich ? null : x.name, beantwortet: x.beantwortet, titel: u.titel, anonym: u.anonym, frist: u.frist,
          status: statusAm(u, h), fragen: u.fragen.length, offen: !antwortGesperrt(u, x.beantwortet, h),
        };
      }),
    };
  });

  /** eine Umfrage zum Ausfüllen (Link-Schlüssel oder m-<Nr.>) */
  app.get('/umfragen/teilnahme', async (req) => {
    if (!appAktiv('tco', 'Umfragen')) throw new BusinessError('Umfragen sind derzeit abgeschaltet.', 403);
    const { k } = z.object({ k: schluessel }).parse(req.query);
    const h = heute();
    const t = await teilnahmeZumSchluessel(DB, k, req.user?.id, !!req.user && can(req, P_UF.mein));
    const u = await umfrageLesen(DB, t.umfrage_id);
    if (u.status === 'ENTWURF') throw new BusinessError('Der Link ist ungültig.', 404);
    const v = await vereinLesen();
    const e = await ergebnis(u, { pflege: false, h });
    return {
      verein: v.name, umfrage: fuerTeilnehmer(u, h), name: t.name, beantwortet: t.beantwortet, im_portal: !!req.user,
      gesperrt: antwortGesperrt(u, t.beantwortet, h),
      eigene: !u.anonym && t.beantwortet ? await eigeneAntwort(DB, t.id) : null,
      ergebnis: e.sicht.sichtbar ? { anzahl: e.anzahl, fragen: e.fragen } : null, ergebnis_hinweis: e.sicht.grund,
      freitext_max: FREITEXT_MAX,
    };
  });

  app.post('/umfragen/teilnahme', async (req) => {
    if (!appAktiv('tco', 'Umfragen')) throw new BusinessError('Umfragen sind derzeit abgeschaltet.', 403);
    const b = z.object({ k: schluessel, werte: z.record(z.string(), z.unknown()) }).parse(req.body);
    const h = heute();
    const t = await teilnahmeZumSchluessel(DB, b.k, req.user?.id, !!req.user && can(req, P_UF.mein));
    const u = await umfrageLesen(DB, t.umfrage_id);
    let werte;
    try { werte = antwortPruefen(u.fragen as Frage[], b.werte); } catch (e) { throw new BusinessError((e as Error).message, 400); }
    // bewusst ohne Änderungsbeleg (withChange/change): der Beleg würde Person und Antwort verbinden
    const r = await sql.begin((tx) => antwortSpeichern(tx as never, t.id, werte, h));
    return {
      text: r.anonym ? 'Danke, deine Antwort ist gezählt. Anonyme Antworten lassen sich danach nicht mehr ändern.'
        : r.geaendert ? 'Deine Antwort ist geändert.' : 'Danke, deine Antwort ist gespeichert.',
    };
  });
}
