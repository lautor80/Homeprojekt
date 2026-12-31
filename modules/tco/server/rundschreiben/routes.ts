import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB, plAktiv, vereinLesen, type Db } from '../verein.js';
import { mailSenden } from '../kommunikation.js';
import { rundschreibenSperreAufheben } from '../emailsperre.js';
import { gruppenLesen } from '../gruppen/logik.js';
import { ALTER, AUSWAHL_LEER, auswahlAus, auswahlWerte, einsetzen, empfaengerOhneGesperrte, PLATZHALTER, WEG_TEXT, type Auswahl } from './empfaenger.js';
import {
  ANWENDUNG, erneutVormerken, versandPlanen, nichtErreichtLesen, rundschreibenKopieren, terminEntfernen, terminHinzufuegen, termineLesen, versandAnhalten,
  versandAusloesen, versandFortsetzen, versandStarten, ZAEHLER_LEER, zaehlerLesen,
} from './versand.js';
import { rundschreibenAblegen, rundschreibenPdf } from './pdf.js';
import { aushangPdf } from './aushang.js';
import { mailInhalt, mailTeileLesen } from './versand.js';
import { HTML_MAX, htmlBereinigen, htmlEinsetzen, htmlText } from './eigenes-html.js';
import { rundschreibenHtml, veranstaltungenAnhaengen } from './html.js';
import { idsAus, kartenLesen, VERANSTALTUNGEN_MAX, waehlbarLesen } from './veranstaltungen.js';
import { portalUrl } from '../../../../server/src/kennwort.js';

/**
 * App „Rundschreiben“: E-Mails an alle Mitglieder, an Mitgliedergruppen und/oder an die Benutzer gewählter Rollen
 * (z. B. externe Hallennutzer) – Vereins- und Hallenbetriebsinformation, keine Werbung an Dritte. Entwurf (Betreff, Text mit Platzhaltern, Anhänge, Empfängerauswahl), prüfbare Empfängerliste,
 * Testmail an sich selbst, Versand im Hintergrund mit Status je Empfänger, Protokoll.
 *
 * Berechtigungsobjekte:
 *  - tco.rundschreiben:display  Rundschreiben und Versandprotokoll ansehen (Namen und E-Mail-Adressen der Empfänger)
 *  - tco.rundschreiben:edit     Entwürfe anlegen, ändern, kopieren, löschen, Empfänger prüfen, Testmail an sich selbst
 *  - tco.rundschreiben:execute  senden, anhalten, fortsetzen, Fehlgeschlagene erneut senden, in Paperless ablegen
 */
export const P_RS = { display: 'tco.rundschreiben:display', edit: 'tco.rundschreiben:edit', execute: 'tco.rundschreiben:execute' };

/** Anhänge: PDF und Bilder, zusammen höchstens so groß (der zentrale Versand lässt 10 MB je E-Mail zu) */
export const ANHANG_MAX = 5 * 1024 * 1024;
export const ANHANG_ANZAHL = 10;

const benutzer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const pId = z.object({ id: z.coerce.number().int().positive() });
const pAnhang = pId.extend({ aid: z.coerce.number().int().positive() });
const pTermin = pId.extend({ tid: z.coerce.number().int().positive() });
const wer = (req: FastifyRequest) => ({ name: benutzer(req), email: (req.user?.email ?? '').trim() || null });
const wann = (iso: string) => new Date(iso).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });
/** Mitgliedsnummer oder „B:<Benutzer-Id>“ */
const adrnr = z.string().trim().min(1).max(40);
const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

const entwurfSchema = z.object({
  betreff: z.string().trim().max(200, 'Der Betreff darf höchstens 200 Zeichen haben.'),
  text: z.string().max(20_000, 'Der Text darf höchstens 20.000 Zeichen haben.'),
  antwort_an: z.string().trim().max(200).nullish().transform((x) => x || null)
    .refine((x) => !x || EMAIL.test(x), 'Die Antwortadresse ist keine gültige E-Mail-Adresse.'),
  auswahl: z.object({
    alle: z.boolean(), gruppen: z.array(z.number().int().positive()).max(200), alter: z.enum(ALTER), arten: z.array(z.string().max(20)).max(50),
    dazu: z.array(adrnr).max(2000), ohne: z.array(adrnr).max(2000), rollen: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
  }),
  /** verlinkte Veranstaltungen aus dem Vereinskalender (Reihenfolge wie in der Mail); fehlt das Feld, bleibt die Auswahl */
  veranstaltungen: z.array(z.number().int().positive()).max(VERANSTALTUNGEN_MAX, `Höchstens ${VERANSTALTUNGEN_MAX} Veranstaltungen je Rundschreiben.`).optional(),
  /** nach dem Versand zusätzlich Push-Nachricht an die Empfänger mit Portal-Zugang; fehlt das Feld, bleibt die Einstellung */
  push: z.boolean().optional(),
});

/** angemeldet und mindestens eine der Berechtigungen */
function eine(...perms: string[]) {
  return [requireAuth(), async (req: FastifyRequest, reply: FastifyReply) => {
    if (!perms.some((p) => can(req, p))) return reply.code(403).send({ message: `Keine Berechtigung (${perms.join(' oder ')}).` });
  }];
}

function dateiart(b: Buffer): string | null {
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return null;
}

async function kopfLesen(db: Db, id: number) {
  const [k] = await db`
    select id, betreff, text, html, antwort_an, auswahl, status, hinweis, kopie_von, erstellt_am::text as erstellt_am, erstellt_von,
           geaendert_am::text as geaendert_am, geaendert_von, gesendet_am::text as gesendet_am, gesendet_von, absender,
           fertig_am::text as fertig_am, paperless_id, paperless_am::text as paperless_am, geplant_am::text as geplant_am, geplant_von, termin_aus,
           veranstaltungen, push
      from tco.rundschreiben where id = ${id}`;
  if (!k) throw new BusinessError('Das Rundschreiben gibt es nicht (mehr).', 404);
  return { ...k, id: Number(k.id), auswahl: auswahlAus(k.auswahl), veranstaltungen: idsAus(k.veranstaltungen) } as Record<string, unknown> & { id: number; status: string; betreff: string; text: string; html: string | null; antwort_an: string | null; auswahl: Auswahl; veranstaltungen: number[] };
}
async function entwurfLesen(db: Db, id: number) {
  const k = await kopfLesen(db, id);
  if (k.status !== 'ENTWURF') throw new BusinessError('Das Rundschreiben wurde bereits gesendet und lässt sich nicht mehr ändern – als Vorlage kopieren geht.', 409);
  return k;
}
/** schluessel: öffentlicher Pfad eines Bildes im Text (nur Bilder) */
const anhaengeLesen = (db: Db, id: number) =>
  db`select id, dateiname, mime, groesse, case when mime like 'image/%' then schluessel end as schluessel
       from tco.rundschreiben_anhaenge where rundschreiben_id = ${id} order by id`;

export async function rundschreibenRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_RS.display) };
  const pflegen = { preHandler: requireAuth(P_RS.edit) };
  const senden = { preHandler: requireAuth(P_RS.execute) };
  const pruefen = { preHandler: eine(P_RS.edit, P_RS.execute) };

  // Nach einem Neustart bzw. Absturz einer Instanz: Rundschreiben im Versand weiterführen – Job „tco.rundschreiben.wiederaufnahme“ (../jobs.ts)

  app.get('/rundschreiben', lesen, async () => {
    const liste = await DB`select id, betreff, status, hinweis, erstellt_am::text as erstellt_am, erstellt_von, geaendert_am::text as geaendert_am,
                                  gesendet_am::text as gesendet_am, gesendet_von, paperless_id, geplant_am::text as geplant_am, geplant_von,
                                  (select count(*)::int from tco.rundschreiben_termine t where t.rundschreiben_id = r.id) as termine
                             from tco.rundschreiben r order by (status = 'ENTWURF') desc, coalesce(gesendet_am, geaendert_am) desc, id desc`;
    const zaehler = await zaehlerLesen(DB, liste.map((r) => Number(r.id)));
    const v = await vereinLesen();
    return {
      liste: liste.map((r) => ({ ...r, zaehler: zaehler.get(Number(r.id)) ?? ZAEHLER_LEER })),
      mail: !!v.n8n_mail_url, paperless: plAktiv(v),
    };
  });

  /** Was sich im Entwurf wählen lässt: Gruppenbaum, Beitragsarten, Personen zum Hinzufügen/Ausschließen, Platzhalter */
  app.get('/rundschreiben/auswahl', pflegen, async () => {
    const gruppen = (await gruppenLesen(DB)).filter((g) => g.aktiv).map((g) => ({ id: g.id, name: g.name, pfad: g.pfad, ebene: g.ebene, gesamt: g.gesamt }));
    return {
      gruppen, ...(await auswahlWerte(DB)), platzhalter: PLATZHALTER, anhang_max: ANHANG_MAX, anhang_anzahl: ANHANG_ANZAHL,
      // Veranstaltungen zum Verlinken; ohne Portal-Adresse gibt es keinen Link (nur die Angaben)
      veranstaltungen: await waehlbarLesen(DB), veranstaltungen_max: VERANSTALTUNGEN_MAX, portal: !!(await portalUrl()),
    };
  });

  app.post('/rundschreiben', pflegen, async (req) => {
    const v = await vereinLesen();
    // Antwortadresse wie beim letzten Rundschreiben vorbelegen
    const [letzte] = await DB`select antwort_an from tco.rundschreiben where antwort_an is not null order by id desc limit 1`;
    const text = `{Anrede},\n\n\n\nViele Grüße\n${v.ansprechpartner || v.name}`;
    const [r] = await change(req, (tx) => tx`
      insert into tco.rundschreiben (betreff, text, antwort_an, auswahl, erstellt_von, geaendert_von)
      values ('', ${text}, ${(letzte?.antwort_an as string | null) ?? null}, ${tx.json({ ...AUSWAHL_LEER, alle: true } as never)}, ${benutzer(req)}, ${benutzer(req)}) returning id`);
    return { id: Number(r.id) };
  });

  app.get('/rundschreiben/:id', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    const k = await kopfLesen(DB, id);
    // von Terminen dieses Entwurfs gesendete Kopien
    const gesendet = await DB`select id, status, gesendet_am::text as gesendet_am, gesendet_von from tco.rundschreiben where termin_aus = ${id} order by gesendet_am, id`;
    return {
      ...k, anhaenge: await anhaengeLesen(DB, id), zaehler: (await zaehlerLesen(DB, [id])).get(id) ?? ZAEHLER_LEER,
      termine: await termineLesen(DB, id), termin_kopien: gesendet.map((g) => ({ ...g, id: Number(g.id) })),
      veranstaltung_karten: await kartenLesen(DB, k.veranstaltungen, await portalUrl()),
    };
  });

  app.put('/rundschreiben/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const d = entwurfSchema.parse(req.body);
    await change(req, async (tx) => {
      await tx`select id from tco.rundschreiben where id = ${id} for update`;
      await entwurfLesen(tx, id);
      await tx`update tco.rundschreiben set betreff = ${d.betreff}, text = ${d.text}, antwort_an = ${d.antwort_an}, auswahl = ${tx.json(auswahlAus(d.auswahl) as never)},
                      veranstaltungen = ${d.veranstaltungen ? idsAus(d.veranstaltungen) : tx`veranstaltungen`}::int[],
                      push = ${d.push ?? tx`push`},
                      geaendert_am = now(), geaendert_von = ${benutzer(req)} where id = ${id}`;
    });
    return { ok: true };
  });

  app.delete('/rundschreiben/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, async (tx) => {
      await tx`select id from tco.rundschreiben where id = ${id} for update`;
      await entwurfLesen(tx, id);
      await tx`delete from tco.rundschreiben where id = ${id}`;
    });
    return { ok: true };
  });

  /** Ein Rundschreiben (auch ein gesendetes) als Vorlage kopieren: Betreff, Text, Antwortadresse, Empfängerauswahl und Anhänge */
  app.post('/rundschreiben/:id/kopieren', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    await kopfLesen(DB, id);
    const neu = await change(req, (tx) => rundschreibenKopieren(tx, id, benutzer(req)));
    return { id: neu };
  });

  /**
   * Eigenes HTML hochladen (ersetzt den Editor-Text als Inhalt der Mail) bzw. mit html = null wieder entfernen.
   * Gespeichert wird das bereinigte HTML; die Antwort nennt, was entfernt wurde.
   */
  app.put('/rundschreiben/:id/html', { ...pflegen, bodyLimit: 2 * 1024 * 1024 }, async (req) => {
    const { id } = pId.parse(req.params);
    const d = z.object({ html: z.string().max(HTML_MAX, `Das HTML darf höchstens ${HTML_MAX / 1000} KB groß sein.`).nullable() }).parse(req.body);
    const b = d.html == null ? null : htmlBereinigen(d.html);
    if (b && !htmlText(b.html) && !/<img/i.test(b.html)) throw new BusinessError('Im HTML steht nichts, was sich anzeigen ließe.');
    await change(req, async (tx) => {
      await tx`select id from tco.rundschreiben where id = ${id} for update`;
      await entwurfLesen(tx, id);
      await tx`update tco.rundschreiben set html = ${b?.html ?? null}, geaendert_am = now(), geaendert_von = ${benutzer(req)} where id = ${id}`;
    });
    return { html: b?.html ?? null, entfernt: b?.entfernt ?? [] };
  });

  // ---------------------------------------------------------------- Anhänge
  app.post('/rundschreiben/:id/anhaenge', { ...pflegen, bodyLimit: 12 * 1024 * 1024 }, async (req) => {
    const { id } = pId.parse(req.params);
    const d = z.object({ dateiname: z.string().trim().min(1).max(150), data: z.string().min(1) }).parse(req.body);
    const inhalt = Buffer.from(d.data.replace(/^data:[^,]*,/, ''), 'base64');
    const mime = dateiart(inhalt);
    if (!mime) throw new BusinessError('Als Anhang gehen nur PDF-Dateien und Bilder (JPG, PNG).');
    const dateiname = d.dateiname.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
    await change(req, async (tx) => {
      await tx`select id from tco.rundschreiben where id = ${id} for update`;
      await entwurfLesen(tx, id);
      const [s] = await tx`select count(*)::int as n, coalesce(sum(groesse), 0)::int as groesse from tco.rundschreiben_anhaenge where rundschreiben_id = ${id}`;
      if (s.n >= ANHANG_ANZAHL) throw new BusinessError(`Höchstens ${ANHANG_ANZAHL} Anhänge je Rundschreiben.`);
      if (s.groesse + inhalt.length > ANHANG_MAX) {
        throw new BusinessError(`Die Anhänge sind zusammen zu groß (${((s.groesse + inhalt.length) / 1024 / 1024).toFixed(1)} MB, höchstens ${ANHANG_MAX / 1024 / 1024} MB) – große Dateien besser verlinken.`);
      }
      await tx`insert into tco.rundschreiben_anhaenge (rundschreiben_id, dateiname, mime, groesse, inhalt) values (${id}, ${dateiname}, ${mime}, ${inhalt.length}, ${inhalt})`;
      await tx`update tco.rundschreiben set geaendert_am = now(), geaendert_von = ${benutzer(req)} where id = ${id}`;
    });
    return { anhaenge: await anhaengeLesen(DB, id) };
  });

  app.delete('/rundschreiben/:id/anhaenge/:aid', pflegen, async (req) => {
    const { id, aid } = pAnhang.parse(req.params);
    await change(req, async (tx) => {
      await tx`select id from tco.rundschreiben where id = ${id} for update`;
      await entwurfLesen(tx, id);
      await tx`delete from tco.rundschreiben_anhaenge where id = ${aid} and rundschreiben_id = ${id}`;
    });
    return { anhaenge: await anhaengeLesen(DB, id) };
  });

  /**
   * Bild im Text einer Rundschreiben-Mail – öffentlich, damit der Mailclient des Empfängers es laden kann. Nur Bilder
   * (keine PDF-Anhänge) und nur über den nicht erratbaren Schlüssel; wer die Mail hat, sieht das Bild ohnehin.
   */
  app.get('/rundschreiben/bild/:schluessel', async (req, reply) => {
    const { schluessel } = z.object({ schluessel: z.string().regex(/^[0-9a-f]{32}$/) }).parse(req.params);
    const [a] = await DB`select mime, inhalt from tco.rundschreiben_anhaenge where schluessel = ${schluessel} and mime like 'image/%'`;
    if (!a) return reply.code(404).send({ message: 'Dieses Bild gibt es nicht (mehr).' });
    return reply.type(a.mime as string).header('cache-control', 'public, max-age=604800').send(Buffer.from(a.inhalt as Uint8Array));
  });

  app.get('/rundschreiben/:id/anhaenge/:aid', lesen, async (req, reply) => {
    const { id, aid } = pAnhang.parse(req.params);
    const [a] = await DB`select dateiname, mime, inhalt from tco.rundschreiben_anhaenge where id = ${aid} and rundschreiben_id = ${id}`;
    if (!a) throw new BusinessError('Den Anhang gibt es nicht (mehr).', 404);
    return reply.type(a.mime as string).header('content-disposition', `inline; filename="${encodeURIComponent(a.dateiname as string)}"`).send(Buffer.from(a.inhalt as Uint8Array));
  });

  // ---------------------------------------------------------------- Empfänger prüfen, Vorschau, Testmail
  /**
   * Empfängerliste eines Entwurfs aus dem aktuellen Bestand: je E-Mail-Adresse eine Zeile, Personen ohne Adresse,
   * Dubletten – dazu die Vorschau von Betreff und Text mit den Werten eines Empfängers (fuer = seine Adresse, sonst der erste).
   */
  app.get('/rundschreiben/:id/empfaenger', pruefen, async (req) => {
    const { id } = pId.parse(req.params);
    const { fuer } = z.object({ fuer: z.string().optional() }).parse(req.query);
    const k = await kopfLesen(DB, id);
    const v = await vereinLesen();
    const erg = await empfaengerOhneGesperrte(DB, k.auswahl);
    const bsp = erg.empfaenger.find((e) => e.email.toLowerCase() === (fuer ?? '').toLowerCase()) ?? erg.empfaenger[0] ?? null;
    // Vorschau der fertigen Mail: Bilder über den relativen Pfad, damit sie auch ohne eingerichtete Portal-Adresse erscheinen
    const teile = await mailTeileLesen(DB, id, k.html ? '' : k.text);
    const vorschau = (betreff: string, text: string) => (k.html ? veranstaltungenAnhaengen(htmlEinsetzen(k.html, bsp!, v.name), teile.veranstaltungen) : vorschauLayout(betreff, text));
    const vorschauLayout = (betreff: string, text: string) => rundschreibenHtml(betreff, text, { verein: v.name, portal: teile.portal, bilder: teile.bilder, relativ: true, veranstaltungen: teile.veranstaltungen });
    const ohnePortal = !teile.portal && teile.bilder.size > 0;
    return {
      empfaenger: erg.empfaenger.map((e) => ({ email: e.email, namen: e.namen, anrede: e.anrede, personen: e.adrnrs.length + e.benutzer.length, rolle: e.adrnrs.length === 0, weg: e.weg, weg_text: WEG_TEXT[e.weg] })),
      /** als unzustellbar vermerkt – werden übersprungen; aufhebbar = Sperre lässt sich hier aufheben, sonst beim Mitglied */
      unzustellbar: erg.gesperrt.map((e) => ({ email: e.email, namen: e.namen, grund: e.grund, aufhebbar: e.aufhebbar })),
      ohne_mail: erg.ohneMail,
      anzahl: { personen: erg.personen, mails: erg.empfaenger.length, ohne_mail: erg.ohneMail.length, dubletten: erg.dubletten, ausgeschlossen: erg.ausgeschlossen,
        unzustellbar: erg.gesperrt.length },
      beispiel: bsp ? { an: bsp.email, namen: bsp.namen, betreff: einsetzen(k.betreff, bsp, v.name), text: k.html ? htmlText(htmlEinsetzen(k.html, bsp, v.name)) : einsetzen(k.text, bsp, v.name),
        html: vorschau(einsetzen(k.betreff, bsp, v.name), einsetzen(k.text, bsp, v.name)) } : null,
      /** Bilder im Text, aber keine Portal-Adresse: sie gehen als Anhang mit */
      bilder_als_anhang: ohnePortal,
      mail: !!v.n8n_mail_url,
    };
  });

  /** Sperre einer unzustellbaren Adresse aufheben, die zu keinem Mitglied gehört (Hallennutzer, Benutzerkonto, Kontoinhaber) */
  app.post('/rundschreiben/sperre-aufheben', senden, async (req) => {
    const d = z.object({ adresse: z.string().trim().min(3).max(320), grund: z.string().trim().min(1, 'Bitte einen Grund angeben.').max(500) }).parse(req.body);
    return { text: await change(req, (tx) => rundschreibenSperreAufheben(tx, d.adresse), { action: 'EMAIL_ERREICHBAR', reason: d.grund }) };
  });

  /** Testmail an die eigene Adresse – mit den Platzhalterwerten des ersten Empfängers und allen Anhängen */
  app.post('/rundschreiben/:id/test', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const an = (req.user?.email ?? '').trim();
    if (!an) throw new BusinessError('Für die Testmail fehlt deine E-Mail-Adresse (Benutzerverwaltung bzw. Benutzermenü → Mein Profil).');
    const k = await kopfLesen(DB, id);
    if (!k.betreff.trim() || !(k.html || k.text.trim())) throw new BusinessError('Bitte zuerst Betreff und Text eingeben und sichern.');
    const v = await vereinLesen();
    if (!v.n8n_mail_url) throw new BusinessError('Der Mailversand ist nicht eingerichtet (Administration → Schnittstellen → E-Mail).');
    const erster = (await empfaengerOhneGesperrte(DB, k.auswahl)).empfaenger[0];
    const werte = erster ?? { anrede: `Hallo ${benutzer(req)}`, vorname: benutzer(req), nachname: '' };
    const teile = await mailTeileLesen(DB, id, k.html ? '' : k.text);
    const betreff = `[Test] ${einsetzen(k.betreff, werte, v.name)}`;
    const r = await mailSenden(v, {
      modus: 'senden', anwendung: ANWENDUNG, objekt: `RS-${id}-TEST`, an, benutzer: benutzer(req), anhaenge: teile.anhaenge,
      betreff, text: mailInhalt(k, werte, teile, v.name, betreff), html: true, antwort_an: k.antwort_an || undefined,
      wiederholung: { art: 'NEU_AUSLOESEN', hinweis: 'Testmail eines Rundschreibens – in der App „Rundschreiben“ erneut auslösen.' },
    });
    if (r.status !== 'gesendet') throw new BusinessError(`Die Testmail wurde nicht gesendet: ${r.fehler || r.hinweis || r.status}`);
    return { text: `Testmail an ${an} gesendet${erster ? ` (Platzhalter wie für ${erster.namen})` : ''}.` };
  });

  // ---------------------------------------------------------------- Versand
  /** Senden: schreibt die Empfängerliste fest und startet den Versand im Hintergrund; mails = bestätigte Zahl der E-Mails */
  app.post('/rundschreiben/:id/senden', senden, async (req) => {
    const { id } = pId.parse(req.params);
    const d = z.object({ mails: z.number().int().positive('Bitte zuerst die Empfänger prüfen.') }).parse(req.body);
    const r = await change(req, (tx) => versandAusloesen(tx, id, wer(req), d.mails), { action: 'RUNDSCHREIBEN_SENDEN' });
    void versandStarten(id, app.log);
    return { ...r, text: `Der Versand an ${r.mails} E-Mail-Adresse${r.mails === 1 ? '' : 'n'} läuft im Hintergrund.` };
  });

  /** Voraussetzungen, damit ein terminierter Versand später gelingt */
  async function planbarPruefen(id: number, zeitpunkt: string) {
    const k = await kopfLesen(DB, id);
    if (!k.betreff.trim() || !(k.html || k.text.trim())) throw new BusinessError('Bitte zuerst Betreff und Text eingeben und sichern.');
    if (!(await vereinLesen()).n8n_mail_url) throw new BusinessError('Der Mailversand ist nicht eingerichtet (Administration → Schnittstellen → E-Mail).');
    if (Date.parse(zeitpunkt) > Date.now() + 366 * 86_400_000) throw new BusinessError('Das Sendedatum liegt mehr als ein Jahr in der Zukunft.');
  }
  const zeitpunktSchema = z.string().datetime({ offset: true });

  /**
   * Sendedatum: Versand zu genau einem Zeitpunkt planen (ersetzt alle Sendetermine; zeitpunkt = ISO mit Zeitzone) bzw.
   * mit null alle Termine aufheben. Der Job „tco.rundschreiben.wiederaufnahme“ (alle 5 Minuten) löst ihn aus – mit der
   * Empfängerliste dieses Augenblicks und dem, der geplant hat, als Absender. Bis dahin bleibt das Rundschreiben ein änderbarer Entwurf.
   */
  app.post('/rundschreiben/:id/planen', senden, async (req) => {
    const { id } = pId.parse(req.params);
    const d = z.object({ zeitpunkt: zeitpunktSchema.nullable() }).parse(req.body);
    if (d.zeitpunkt) await planbarPruefen(id, d.zeitpunkt);
    await change(req, (tx) => versandPlanen(tx, id, d.zeitpunkt, wer(req)), { action: 'RUNDSCHREIBEN_GEPLANT' });
    return { text: d.zeitpunkt ? `Das Rundschreiben wird am ${wann(d.zeitpunkt)} Uhr gesendet (spätestens 5 Minuten danach).` : 'Terminierung aufgehoben – das Rundschreiben bleibt Entwurf.' };
  });

  /**
   * Weiteren Sendetermin hinzufügen: Dasselbe Rundschreiben geht zu jedem Termin hinaus (z. B. Einladung und Erinnerung).
   * Solange danach noch ein Termin offen ist, sendet der Job eine Kopie mit dem Stand dieses Augenblicks; der letzte Termin
   * sendet das Rundschreiben selbst.
   */
  app.post('/rundschreiben/:id/termine', senden, async (req) => {
    const { id } = pId.parse(req.params);
    const d = z.object({ zeitpunkt: zeitpunktSchema }).parse(req.body);
    await planbarPruefen(id, d.zeitpunkt);
    await change(req, (tx) => terminHinzufuegen(tx, id, d.zeitpunkt, wer(req)), { action: 'RUNDSCHREIBEN_GEPLANT' });
    return { text: `Sendetermin ${wann(d.zeitpunkt)} Uhr hinzugefügt.`, termine: await termineLesen(DB, id) };
  });

  app.delete('/rundschreiben/:id/termine/:tid', senden, async (req) => {
    const { id, tid } = pTermin.parse(req.params);
    await change(req, (tx) => terminEntfernen(tx, id, tid, wer(req)), { action: 'RUNDSCHREIBEN_GEPLANT' });
    const termine = await termineLesen(DB, id);
    return { text: termine.length ? 'Sendetermin entfernt.' : 'Letzter Sendetermin entfernt – das Rundschreiben bleibt Entwurf.', termine };
  });

  app.post('/rundschreiben/:id/anhalten', senden, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => versandAnhalten(tx, id, benutzer(req)));
    return { text: 'Der Versand wird angehalten.' };
  });

  app.post('/rundschreiben/:id/fortsetzen', senden, async (req) => {
    const { id } = pId.parse(req.params);
    await change(req, (tx) => versandFortsetzen(tx, id));
    void versandStarten(id, app.log);
    return { text: 'Der Versand läuft weiter.' };
  });

  /** Fehlgeschlagene (alle oder die genannten Zeilen) erneut senden – mit der inzwischen berichtigten Adresse aus dem Stamm */
  app.post('/rundschreiben/:id/erneut', senden, async (req) => {
    const { id } = pId.parse(req.params);
    const d = z.object({ ids: z.array(z.number().int().positive()).max(5000).optional() }).parse(req.body ?? {});
    const r = await change(req, (tx) => erneutVormerken(tx, id, d.ids), { action: 'RUNDSCHREIBEN_ERNEUT' });
    void versandStarten(id, app.log);
    return { ...r, text: `${r.vorgemerkt} Empfänger werden erneut angeschrieben${r.nachgetragen ? ` (davon ${r.nachgetragen} mit nachgetragener Adresse)` : ''}.` };
  });

  // ---------------------------------------------------------------- Protokoll
  app.get('/rundschreiben/:id/protokoll', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    await kopfLesen(DB, id);
    const zeilen = await DB`select id::int as id, email, namen, cardinality(adrnrs) + cardinality(benutzer_ids) as personen, weg, status, fehler, versuche, gesendet_am::text as gesendet_am
                              from tco.rundschreiben_empfaenger where rundschreiben_id = ${id}
                             order by case status when 'FEHLER' then 0 when 'UNZUSTELLBAR' then 1 when 'OHNE_MAIL' then 2 when 'SENDET' then 3 when 'OFFEN' then 4 else 5 end, lower(namen), id`;
    return { zeilen, zaehler: (await zaehlerLesen(DB, [id])).get(id) ?? ZAEHLER_LEER };
  });

  /** Nicht per E-Mail Erreichte mit Anschrift – für Brief oder Aushang */
  app.get('/rundschreiben/:id/nicht-erreicht.csv', lesen, async (req, reply) => {
    const { id } = pId.parse(req.params);
    const k = await kopfLesen(DB, id);
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const zeilen = [['Name', 'Straße', 'PLZ', 'Ort', 'E-Mail-Adresse', 'Grund'].map(q).join(';'),
      ...(await nichtErreichtLesen(DB, id)).map((n) => [n.name, n.strasse, n.plz, n.ort, n.email, n.grund].map(q).join(';'))];
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="Rundschreiben_${id}_nicht_erreicht.csv"`)
      .send(`﻿Rundschreiben ${id}: ${k.betreff} – nicht per E-Mail erreicht\n${zeilen.join('\n')}\n`);
  });

  /** Ausdruck: Text, nicht Erreichte mit Anschrift, Versandprotokoll */
  app.get('/rundschreiben/:id/pdf', lesen, async (req, reply) => {
    const { id } = pId.parse(req.params);
    const { pdf, titel } = await rundschreibenPdf(DB, id);
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${encodeURIComponent(titel)}.pdf"`).send(pdf);
  });

  /** Aushang: Inhalt der E-Mail im Vereinslayout + Anmeldeliste(n) zum Ausdrucken; angemeldete=1 druckt Online-Zusagen vor */
  app.get('/rundschreiben/:id/aushang', lesen, async (req, reply) => {
    const { id } = pId.parse(req.params);
    const { angemeldete } = z.object({ angemeldete: z.enum(['0', '1']).optional() }).parse(req.query);
    const { pdf, titel } = await aushangPdf(DB, id, { angemeldete: angemeldete === '1' });
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${encodeURIComponent(titel)}.pdf"`).send(pdf);
  });

  /** Gesendetes Rundschreiben (erneut) in Paperless ablegen */
  app.post('/rundschreiben/:id/paperless', senden, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await rundschreibenAblegen(id, benutzer(req));
    if (!r.id) throw new BusinessError('Hochgeladen, die DOKID ist aber noch nicht verfügbar – bitte später erneut ablegen.');
    return { text: `„${r.titel}“ in Paperless abgelegt (DOKID ${String(r.id).padStart(6, '0')}).`, warnungen: r.warnungen };
  });
}
