import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { gruppePflegePruefen } from '../gruppen/routes.js';
import { zuordnenPruefen } from '../gruppen/logik.js';
import { hasPermission } from '../../../../server/src/permissions.js';
import { DB, vereinLesen, type Db } from '../verein.js';
import { addTage, heute } from '../format.js';
import { immichLesen } from '../immich.js';
import {
  eventLesen, eventSpeichern, eventsLesen, familieLesen, familieRueckmelden, gruppeLoeschen, gruppenLesen, gruppenMitgliedEntfernen, gruppenMitgliedSetzen, gruppeSpeichern,
  KATEGORIEN, ersatzAngefragt, meineGruppen, medenSpieler, naechsteTermine, mitgliederAuswahl, nachruecken, rueckmelden, rueckmeldungLoeschen, teilnehmer, teilnehmerCsv, type Event, type Kategorie,
} from './logik.js';
import { BILD_BODY, bildAnsicht, bildAusAlbum, bilderLesen, bildHochladen, mitBildzahl } from './bilder.js';
import { bearbeitungsbild, bildErsetzen, bildLoeschen, gesichterLesen, gesichtsBilder, nurMitGesichtern, personenAuswahl, personLesen } from './bilder-person.js';
import { gebuehrenLesen, gebuehrenStellen, gebuehrSichern, gebuehrZuruecknehmen, helferAufgabenSichern, helferLesen, helferSetzen } from './extras.js';
import { P_SOLL } from '../soll/routes.js';
import { einladungSenden, einladungVermerken, einladungVorschau, terminText } from './einladung.js';
import { PUSH, pushAnMitglieder } from '../push.js';
import { fahrerSichern, fahrerZurueck, fahrtCfgLesen, fahrtCfgSichern, fahrtenLesen, fahrtSchalter, istMannschaftsfuehrer, mitfahren, selbstAnreise } from './fahrt.js';
import { kachel, routeLesen } from './route.js';
import { gruppeZurLiga, spielplanEvent, spielplanLesen } from './spielplan.js';
import { nuligaVereine } from './nuliga-spielplan.js';
import { abweichungBestaetigen, geokodieren, offeneLesen, spielortLoeschen, spielorteLesen, spielortSpeichern, textZuordnen } from './spielorte-db.js';
import { berichtLesen } from '../sport/spielbericht.js';
import { meldelistenPdf, meldelistenTitel } from '../sport/meldelisten-pdf.js';
import { listenDrucken, listenLesen } from '../rundschreiben/aushang.js';
import { kartenLesen } from '../rundschreiben/veranstaltungen.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { eventRegelnAnwenden, eventRegelnLesen, eventRegelnSpeichern, eventsMasseAendern, gruppeNachRegeln, REGEL_FELDER, type RegelFeld } from './zuordnung.js';

/**
 * Berechtigungsobjekte Vereinskalender:
 *  - tco.kalender:anmelden  Kalender anzeigen und sich selbst an-/abmelden (Mitglied, Systemrolle MITGLIED)
 *  - tco.kalender:edit      Veranstaltungen anlegen/ändern/absagen, Teilnehmerlisten, Rückmeldungen für Mitglieder, Gruppen pflegen,
 *                           Helferplan und Teilnahmegebühr festlegen
 *  - tco.soll:edit          (Sollstellung, Kassenwart) Teilnahmegebühren als Forderungen stellen und zurücknehmen
 */
export const P_KAL = { anmelden: 'tco.kalender:anmelden', edit: 'tco.kalender:edit' };

const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const zeitpunkt = z.string().datetime({ offset: true, message: 'Ungültiger Zeitpunkt.' });
const id = z.object({ id: z.coerce.number().int().positive() });

/** Adressnummer des angemeldeten Benutzers (oder null, wenn keinem Mitglied zugeordnet) */
async function eigeneAdrnr(req: FastifyRequest): Promise<string | null> {
  if (!req.user?.id) return null;
  const [a] = await DB`select adrnr from tco.mitglied_benutzer where benutzer_id = ${req.user.id}`;
  return (a?.adrnr as string) ?? null;
}

function eine(...perms: string[]) {
  return async (req: FastifyRequest, reply: import('fastify').FastifyReply) => {
    if (!req.user) return reply.code(401).send({ message: 'Nicht angemeldet' });
    if (!perms.some((p) => hasPermission(req.user!.permissions, p))) return reply.code(403).send({ message: 'Keine Berechtigung' });
  };
}

const eventSchema = z.object({
  titel: z.string().trim().min(1, 'Bitte einen Titel angeben.').max(120), beschreibung: z.string().max(5000).nullish(), ort: z.string().max(120).nullish(),
  kategorie: z.enum(Object.keys(KATEGORIEN) as [Kategorie, ...Kategorie[]]).default('VERANSTALTUNG'),
  beginn: zeitpunkt, ende: zeitpunkt.nullish(), ganztags: z.boolean().default(false),
  anmeldung: z.boolean().default(true), anmeldeschluss: zeitpunkt.nullish(), max_teilnehmer: z.coerce.number().int().positive().nullish(),
  /** Ziel Teilnehmer (App Rückmeldungen); fehlt das Feld, bleibt es unverändert */
  ziel_teilnehmer: z.coerce.number().int().positive().max(9999).nullable().optional(),
  begleitung: z.boolean().default(false), teilnehmer_sichtbar: z.boolean().default(true), gruppen: z.array(z.number().int()).default([]), abgesagt: z.boolean().default(false),
  /** Teilnahmegebühr je Person und ihr Erlöskonto; fehlt das Feld ganz (Massenanlage, ältere Aufrufe), bleibt die Gebühr unverändert */
  gebuehr: z.coerce.number().positive('Bitte die Teilnahmegebühr als Betrag angeben.').max(10000).nullish(), gebuehr_konto: z.string().trim().max(20).nullish(),
  /** Link zur Online-Teilnahme (z. B. Teams); fehlt das Feld, bleibt er unverändert */
  online_link: z.string().max(2000).nullish(),
  /** „Auf der Homepage zeigen“; fehlt das Feld, bleibt es unverändert */
  homepage: z.boolean().optional(),
  /** Spielort aus Vereinskalender → Spielorte; fehlt das Feld, bleibt er unverändert */
  spielort_id: z.coerce.number().int().positive().nullable().optional(),
});

/** Nachgerückte per Push aufs Handy benachrichtigen (sie und ihre Familien) */
function nachgeruecktMelden(e: Pick<Event, 'id' | 'titel' | 'beginn' | 'ende' | 'ganztags'>, adrnrs: string[]) {
  if (!adrnrs.length) return;
  pushAnMitglieder(DB, adrnrs, PUSH.nachgerueckt, { titel: `Nachgerückt: ${e.titel}`, text: `Ein Platz ist frei geworden – du bist jetzt angemeldet. ${terminText(e)}`, pfad: `/tco/kalender?veranstaltung=${e.id}` });
}

/** Spieltag (Spielberichte) zu einem nuLiga-Termin: gleicher Tag und Spiel-Nr.; bei mehreren der, dessen Heimmannschaft im Titel steht */
export async function spieltagZumTermin(db: Db, eventId: number): Promise<number | null> {
  const [e] = await db`select titel, nuliga_id, (beginn at time zone 'Europe/Berlin')::date::text as datum from tco.kal_events where id = ${eventId}`;
  if (!e?.nuliga_id) return null;
  const nr = String(e.nuliga_id).split('#').pop() ?? '';
  const st = await db`select id, heim from tco.sb_spieltage where datum = ${e.datum}::date and nr = ${nr} order by id`;
  const t = String(e.titel).toLowerCase();
  return Number((st.find((x) => t.includes(String(x.heim).toLowerCase())) ?? st[0])?.id ?? 0) || null;
}

export async function kalenderRoutes(app: FastifyInstance) {
  const lesen = { preHandler: eine(P_KAL.anmelden, P_KAL.edit) };
  const pflege = { preHandler: requireAuth(P_KAL.edit) };

  // nuLiga-Vereine, deren Spielpläne der Job „Medenspiele aus nuLiga übernehmen“ liest (TC Oberthal, SG …)
  app.get('/kalender/nuliga-vereine', pflege, async () => {
    const [v] = await DB`select nuliga_vereine from tco.verein where id = 1`;
    return { text: String(v?.nuliga_vereine ?? ''), vereine: nuligaVereine(v?.nuliga_vereine as string | null) };
  });
  app.put('/kalender/nuliga-vereine', pflege, async (req) => {
    const d = z.object({ text: z.string().max(2000) }).parse(req.body);
    if (!d.text.trim()) throw new BusinessError('Bitte mindestens eine nuLiga-Vereinsnummer eintragen (TC Oberthal: 223).');
    const vereine = nuligaVereine(d.text);
    const text = vereine.join(', ');
    await change(req, (tx) => tx`update tco.verein set nuliga_vereine = ${text}, updated_at = now() where id = 1`);
    return { text, vereine };
  });

  // Spielorte: Hallen und Anlagen mit Adresse und Koordinaten (Google Maps), Klärungsliste ungeklärter nuLiga-Spielorte
  const spielortSchema = z.object({
    name: z.string().trim().min(1, 'Bitte einen Namen angeben.').max(120), art: z.enum(['HALLE', 'ANLAGE', 'SONSTIGES']),
    strasse: z.string().max(120).nullish(), plz: z.string().max(10).nullish(), ort: z.string().max(80).nullish(),
    lat: z.coerce.number().min(-90).max(90).nullish(), lng: z.coerce.number().min(-180).max(180).nullish(),
    verein: z.string().max(120).nullish(), aliase: z.array(z.string().max(120)).max(50).default([]), eigen: z.boolean().default(false),
    hinweis: z.string().max(1000).nullish(), geprueft: z.boolean().default(false), aktiv: z.boolean().default(true),
  });
  app.get('/kalender/spielorte', pflege, async () => ({ spielorte: await spielorteLesen(DB), offen: await offeneLesen(DB) }));
  app.post('/kalender/spielorte', pflege, async (req) => {
    const d = spielortSchema.parse(req.body);
    const neu = await change(req, (tx) => spielortSpeichern(tx, null, d, wer(req)));
    return { id: neu, text: `Spielort „${d.name}“ angelegt.` };
  });
  app.put('/kalender/spielorte/:id', pflege, async (req) => {
    const { id: sid } = id.parse(req.params);
    const d = spielortSchema.parse(req.body);
    await change(req, (tx) => spielortSpeichern(tx, sid, d, wer(req)));
    return { id: sid, text: `Spielort „${d.name}“ gespeichert.` };
  });
  app.delete('/kalender/spielorte/:id', pflege, async (req) => {
    const { id: sid } = id.parse(req.params);
    await change(req, (tx) => spielortLoeschen(tx, sid));
    return { text: 'Spielort gelöscht.' };
  });
  app.post('/kalender/spielorte/:id/zuordnen', pflege, async (req) => {
    const { id: sid } = id.parse(req.params);
    const d = z.object({ text: z.string().trim().min(1).max(200) }).parse(req.body);
    const r = await change(req, (tx) => textZuordnen(tx, d.text, sid));
    return { ...r, text: `„${d.text}“ → ${r.spielort}: ${r.termine} Termin(e) zugeordnet, künftig automatisch erkannt.` };
  });
  app.post('/kalender/:id/spielort-bestaetigen', pflege, async (req) => {
    const { id: eid } = id.parse(req.params);
    await change(req, (tx) => abweichungBestaetigen(tx, eid));
    return { text: 'Spielort bestätigt.' };
  });
  app.get('/kalender/spielorte/geokodieren', pflege, async (req) => {
    const q = z.object({ q: z.string().max(200) }).parse(req.query);
    return { treffer: await geokodieren(q.q) };
  });

  app.get('/kalender', lesen, async (req) => {
    // `familie` wird noch angenommen (alte Lesezeichen), wirkt aber nicht mehr: die Familie ist immer dabei
    const q = z.object({ von: datum, bis: datum, familie: z.enum(['0', '1']).optional() }).parse(req.query);
    const adrnr = await eigeneAdrnr(req);
    const alles = can(req, P_KAL.edit);
    // Familiensicht – immer: Veranstaltungen der ganzen Familie (gleicher Zahler oder Familienverknüpfung), nicht nur die eigenen
    const familie = await familieLesen(DB, adrnr);
    const fam = familie.length > 1 ? familie : undefined;
    const gruppenFam = fam ? [...new Set((await Promise.all(fam.map((f) => meineGruppen(DB, f.adrnr)))).flat())] : null;
    return {
      events: await eventsLesen(DB, q, { adrnr, alles, familie: fam }), kategorien: KATEGORIEN, mitglied: !!adrnr, pflege: alles,
      familie, familiensicht: !!fam,
      // eigene Gruppen einschließlich der Gruppen darüber – für den Filter „Nur meine Gruppen“ (Familiensicht: die der ganzen Familie)
      meineGruppen: gruppenFam ?? await meineGruppen(DB, adrnr),
      gruppen: (await gruppenLesen(DB)).map((g) => ({ id: g.id, name: g.pfad, aktiv: g.aktiv })),
    };
  });

  /** Startseite der Mitglieder (statt des Arbeitsvorrats): die nächsten 5 Termine der eigenen Gruppen */
  app.get('/kalender/naechste', lesen, async (req) => ({ termine: await naechsteTermine(DB, await eigeneAdrnr(req)) }));

  app.get('/kalender/:id', lesen, async (req) => {
    const { id: eid } = id.parse(req.params);
    const adrnr = await eigeneAdrnr(req);
    const alles = can(req, P_KAL.edit);
    const e = await eventLesen(DB, eid);
    // Familie (gleicher Zahler oder Familienverknüpfung): Eltern öffnen den Einladungslink auch für Veranstaltungen, die nur
    // für ihre Kinder gelten, und melden sie im Detail an oder ab
    const familie = await familieLesen(DB, adrnr);
    const fam = familie.length > 1 ? familie : undefined;
    const sichtbar = (await eventsLesen(DB, { von: addTage(e.beginn.slice(0, 10), -1), bis: addTage((e.ende ?? e.beginn).slice(0, 10), 1) }, { adrnr, alles, familie: fam })).find((x) => x.id === eid);
    if (!sichtbar) throw new BusinessError('Veranstaltung nicht gefunden.', 404);
    return { event: sichtbar, teilnehmer: await teilnehmer(DB, e, { alles }), ich: adrnr };
  });

  /**
   * Medenspiel (aus nuLiga): Meldelisten von Heim- und Gastmannschaft als PDF – für alle, die den Termin sehen
   * (die Meldelisten sind in nuLiga öffentlich). Zuordnung Termin → Spieltag über Datum und Spiel-Nr.
   */
  app.get('/kalender/:id/meldelisten', lesen, async (req, reply) => {
    const { id: eid } = id.parse(req.params);
    const adrnr = await eigeneAdrnr(req);
    const e = await eventLesen(DB, eid);
    const familie = await familieLesen(DB, adrnr);
    const fam = familie.length > 1 ? familie : undefined;
    const sichtbar = (await eventsLesen(DB, { von: addTage(e.beginn.slice(0, 10), -1), bis: addTage((e.ende ?? e.beginn).slice(0, 10), 1) }, { adrnr, alles: can(req, P_KAL.edit), familie: fam })).find((x) => x.id === eid);
    if (!sichtbar) throw new BusinessError('Veranstaltung nicht gefunden.', 404);
    const st = await spieltagZumTermin(DB, eid);
    if (st == null) throw new BusinessError('Zu diesem Termin gibt es (noch) keine Meldelisten – sie kommen mit dem nächtlichen nuLiga-Abgleich.', 404);
    const b = await berichtLesen(DB, st);
    const pdf = await meldelistenPdf(b, await vereinLesen(DB));
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${meldelistenTitel(b).replace(/[^\wäöüÄÖÜß .()-]/g, '_')}.pdf"`).send(pdf);
  });

  /** eigene Rückmeldung (nur für das dem Benutzer zugeordnete Mitglied) */
  app.post('/kalender/:id/rueckmeldung', lesen, async (req) => {
    const { id: eid } = id.parse(req.params);
    const b = z.object({ status: z.enum(['ZUSAGE', 'ABSAGE', 'VIELLEICHT', 'ERSATZ']), begleitung: z.coerce.number().int().min(0).max(20).default(0), kommentar: z.string().max(300).nullish() }).parse(req.body);
    const adrnr = await eigeneAdrnr(req);
    if (!adrnr) throw new BusinessError('Dein Benutzer ist keinem Mitglied zugeordnet – An- und Abmelden ist nur für Mitglieder möglich.', 403);
    const e = await eventLesen(DB, eid);
    const r = await change(req, (tx) => rueckmelden(tx, e, adrnr, b, wer(req), false), { action: 'KAL_RUECKMELDUNG' });
    nachgeruecktMelden(e, r.nachgerueckt);
    if (r.status === 'WARTELISTE') return { status: r.status, text: `„${e.titel}“ ist ausgebucht – du stehst auf der Warteliste und rückst nach, sobald ein Platz frei wird.` };
    return { status: r.status, text: b.status === 'ZUSAGE' ? `Du bist für „${e.titel}“ angemeldet.` : b.status === 'ABSAGE' ? `Du hast für „${e.titel}“ abgesagt.` : `Rückmeldung „vielleicht“ für „${e.titel}“ gespeichert.` };
  });

  /** Familiensicht: Rückmeldung für mehrere Personen der Familie – `dabei` sagt zu, die übrigen sagen ab (leer = keiner) */
  app.post('/kalender/:id/rueckmeldung-familie', lesen, async (req) => {
    const { id: eid } = id.parse(req.params);
    const b = z.object({ dabei: z.array(z.string().min(1).max(20)).max(30) }).parse(req.body);
    const familie = await familieLesen(DB, await eigeneAdrnr(req));
    if (!familie.length) throw new BusinessError('Dein Benutzer ist keinem Mitglied zugeordnet – An- und Abmelden ist nur für Mitglieder möglich.', 403);
    const e = await eventLesen(DB, eid);
    return { text: await change(req, (tx) => familieRueckmelden(tx, e, familie, b.dabei, wer(req)), { action: 'KAL_RUECKMELDUNG', reason: 'Familie' }) };
  });

  // ---------------------------------------------------------------- Pflege
  app.post('/kalender', pflege, async (req) => {
    const b = eventSchema.parse(req.body);
    const n = await change(req, async (tx) => {
      const neu = await eventSpeichern(tx, null, { ...b, beschreibung: b.beschreibung ?? null, ort: b.ort ?? null, ende: b.ende ?? null, anmeldeschluss: b.anmeldeschluss ?? null, max_teilnehmer: b.max_teilnehmer ?? null }, wer(req));
      if (b.gebuehr != null) await gebuehrSichern(tx, neu, b.gebuehr, b.gebuehr_konto ?? null);
      return neu;
    }, { action: 'KAL_EVENT' });
    return { id: n, text: `„${b.titel}“ angelegt.` };
  });

  // ---------------------------------------------------------------- Massenanlage aus eingefügtem Text (#16)
  /** Eingefügten Spielplan lesen und auf Veranstaltungen abbilden – legt noch nichts an */
  app.post('/kalender/masse/vorschau', pflege, async (req) => {
    const b = z.object({ text: z.string().max(200_000), praefix: z.string().trim().max(60).default('Winterhallenrunde') }).parse(req.body);
    const { zeilen, ignoriert } = spielplanLesen(b.text);
    if (zeilen.length > 200) throw new BusinessError(`Der Text enthält ${zeilen.length} Termine – höchstens 200 je Lauf.`);
    const gruppen = (await gruppenLesen(DB)).filter((g) => g.aktiv);
    // Gruppe: zuerst das Regelwerk („Text in Spalte => Gruppe“), sonst die Gruppe, deren Name in der Liga vorkommt
    const regeln = await eventRegelnLesen(DB);
    return {
      ignoriert,
      zeilen: zeilen.map((x) => {
        const e = spielplanEvent(x, b.praefix);
        return { ...x, ...e, gruppe: gruppeNachRegeln(e, regeln) ?? gruppeZurLiga(x.liga, gruppen)?.id ?? null };
      }),
    };
  });

  /** Freigegebene Veranstaltungen anlegen – gleiche Veranstaltung (Titel und Beginn) wird nicht doppelt angelegt; Protokoll je Zeile */
  app.post('/kalender/masse', pflege, async (req) => {
    const { events } = z.object({ events: z.array(eventSchema).min(1, 'Bitte mindestens eine Veranstaltung auswählen.').max(200) }).parse(req.body);
    const zeilen = await change(req, async (tx) => {
      const out: { quelle: string; ok: boolean; text: string }[] = [];
      for (const b of events) {
        const quelle = `${new Date(b.beginn).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Berlin' })} · ${b.titel}`;
        const [da] = await tx`select id from tco.kal_events where titel = ${b.titel} and beginn = ${b.beginn} limit 1`;
        if (da) { out.push({ quelle, ok: false, text: 'bereits vorhanden – nicht noch einmal angelegt' }); continue; }
        await eventSpeichern(tx, null, { ...b, beschreibung: b.beschreibung ?? null, ort: b.ort ?? null, ende: b.ende ?? null, anmeldeschluss: b.anmeldeschluss ?? null, max_teilnehmer: b.max_teilnehmer ?? null }, wer(req));
        out.push({ quelle, ok: true, text: 'angelegt' });
      }
      return out;
    }, { action: 'KAL_EVENT', reason: 'Massenanlage' });
    const n = zeilen.filter((x) => x.ok).length;
    return { zeilen, angelegt: n, text: `${n} Veranstaltung(en) angelegt${zeilen.length - n ? `, ${zeilen.length - n} bereits vorhanden` : ''}.` };
  });

  // ---------------------------------------------------------------- Tabelle: Massenbearbeitung und Regelwerk (#16)
  /** Massenbearbeitung: nur die angegebenen Felder bei allen gewählten Veranstaltungen setzen */
  app.post('/kalender/masse/aendern', pflege, async (req) => {
    const { ids, ...d } = z.object({
      ids: z.array(z.number().int().positive()).min(1, 'Bitte mindestens eine Veranstaltung auswählen.').max(2000),
      titel: z.string().trim().min(1).max(120).optional(), ort: z.string().max(120).nullable().optional(),
      kategorie: z.enum(Object.keys(KATEGORIEN) as [Kategorie, ...Kategorie[]]).optional(),
      gruppen: z.array(z.number().int().positive()).optional(), anmeldung: z.boolean().optional(),
    }).parse(req.body);
    const n = await change(req, (tx) => eventsMasseAendern(tx, ids, d), { action: 'KAL_EVENT', reason: 'Massenbearbeitung' });
    return { geaendert: n, text: `${n} Veranstaltung(en) geändert.` };
  });

  /** Massenlöschung: alle gewählten Veranstaltungen samt Rückmeldungen löschen */
  /** angemeldet = Zusage oder „vielleicht“; Absagen zählen nicht */
  const ANGEMELDET = (tx: Db) => tx`exists (select 1 from tco.kal_anmeldungen a where a.event_id = e.id and a.status in ('ZUSAGE', 'VIELLEICHT', 'WARTELISTE', 'ERSATZ'))`;
  app.post('/kalender/masse/loeschen', pflege, async (req) => {
    const { ids } = z.object({
      ids: z.array(z.number().int().positive()).min(1, 'Bitte mindestens eine Veranstaltung auswählen.').max(2000),
    }).parse(req.body);
    // gelöscht wird nur, wozu niemand angemeldet ist (Zusage oder „vielleicht“) – die übrigen bleiben stehen und werden genannt
    const r = await change(req, async (tx) => {
      const belegt = await tx`select e.id, e.titel from tco.kal_events e where e.id = any(${ids}) and ${ANGEMELDET(tx)} order by e.beginn`;
      const n = (await tx`delete from tco.kal_events e where e.id = any(${ids}) and not ${ANGEMELDET(tx)}`).count;
      return { n, belegt: belegt.map((x) => x.titel as string) };
    }, { action: 'KAL_EVENT', reason: 'Massenlöschung' });
    return { geloescht: r.n, nicht_geloescht: r.belegt.length,
      text: `${r.n} Veranstaltung(en) gelöscht.${r.belegt.length ? ` ${r.belegt.length} nicht gelöscht, weil Anmeldungen vorliegen: ${r.belegt.slice(0, 5).map((t) => `„${t}“`).join(', ')}${r.belegt.length > 5 ? ' …' : ''}.` : ''}` };
  });

  /** Regelwerk „Text in Spalte => Gruppe“ */
  app.get('/kalender/regeln', pflege, async () => ({ regeln: await eventRegelnLesen(DB), felder: REGEL_FELDER }));
  app.put('/kalender/regeln', pflege, async (req) => {
    const { regeln } = z.object({
      regeln: z.array(z.object({
        feld: z.enum(Object.keys(REGEL_FELDER) as [RegelFeld, ...RegelFeld[]]), text: z.string().trim().min(1, 'Bitte einen Text angeben.').max(120),
        gruppe_id: z.number().int().positive(), aktiv: z.boolean().default(true),
      })).max(200),
    }).parse(req.body);
    const n = await change(req, (tx) => eventRegelnSpeichern(tx, regeln), { action: 'KAL_EVENT', reason: 'Regelwerk' });
    return { regeln: await eventRegelnLesen(DB), text: n === 1 ? '1 Regel gesichert.' : `${n} Regeln gesichert.` };
  });
  /** Regelwerk anwenden: Standardzuordnung für Veranstaltungen ohne Gruppe (ueberschreiben = auch bereits zugeordnete) */
  app.post('/kalender/regeln/anwenden', pflege, async (req) => {
    const b = z.object({
      ids: z.array(z.number().int().positive()).max(2000).optional(), ueberschreiben: z.boolean().default(false), simulation: z.boolean().default(false),
    }).parse(req.body ?? {});
    const zeilen = b.simulation ? await eventRegelnAnwenden(DB, b)
      : await change(req, (tx) => eventRegelnAnwenden(tx, b), { action: 'KAL_EVENT', reason: 'Regelwerk angewendet' });
    return { zeilen, text: `${zeilen.length} Veranstaltung(en) ${b.simulation ? 'würden zugeordnet' : 'einer Gruppe zugeordnet'}.` };
  });

  app.put('/kalender/:id', pflege, async (req) => {
    const { id: eid } = id.parse(req.params);
    const b = eventSchema.parse(req.body);
    const vorher = await eventLesen(DB, eid);
    const rein = await change(req, async (tx) => {
      await eventSpeichern(tx, eid, { ...b, beschreibung: b.beschreibung ?? null, ort: b.ort ?? null, ende: b.ende ?? null, anmeldeschluss: b.anmeldeschluss ?? null, max_teilnehmer: b.max_teilnehmer ?? null }, wer(req));
      // Gebühr nur anfassen, wenn die Anfrage sie nennt (null = Gebühr entfernen)
      if (b.gebuehr !== undefined) await gebuehrSichern(tx, eid, b.gebuehr ?? null, b.gebuehr_konto ?? null);
      // mehr Plätze (oder keine Begrenzung mehr): Wartende rücken nach
      return nachruecken(tx, await eventLesen(tx, eid));
    }, { action: 'KAL_EVENT' });
    nachgeruecktMelden({ ...vorher, titel: b.titel }, rein);
    // gerade abgesagt: Push aufs Handy an alle, die zugesagt haben (oder „vielleicht“), und ihre Familien
    if (b.abgesagt && !vorher.abgesagt) {
      const dabei = await DB`select adrnr from tco.kal_anmeldungen where event_id = ${eid} and status in ('ZUSAGE', 'VIELLEICHT', 'WARTELISTE', 'ERSATZ')`;
      pushAnMitglieder(DB, dabei.map((a) => a.adrnr as string), PUSH.absage, { titel: `Abgesagt: ${b.titel}`, text: terminText(vorher), pfad: `/tco/kalender?veranstaltung=${eid}` });
    }
    return { id: eid, text: b.abgesagt ? `„${b.titel}“ ist abgesagt.` : `„${b.titel}“ gespeichert.` };
  });

  app.delete('/kalender/:id', pflege, async (req) => {
    const { id: eid } = id.parse(req.params);
    const e = await eventLesen(DB, eid);
    await change(req, async (tx) => {
      const [a] = await tx`select count(*)::int as n from tco.kal_anmeldungen where event_id = ${eid} and status in ('ZUSAGE', 'VIELLEICHT', 'WARTELISTE', 'ERSATZ')`;
      if (a.n) throw new BusinessError(`„${e.titel}“ kann nicht gelöscht werden: ${a.n} Anmeldung${a.n === 1 ? '' : 'en'} (Zusage oder „vielleicht“). Bitte die Veranstaltung absagen oder die Anmeldungen zuerst entfernen.`);
      await tx`delete from tco.kal_events where id = ${eid}`;
    }, { action: 'KAL_EVENT', reason: 'gelöscht' });
    return { text: `„${e.titel}“ gelöscht.` };
  });

  /** Rückmeldung für ein Mitglied setzen oder entfernen (Pflege, z. B. Mannschaftsführer) */
  app.post('/kalender/:id/teilnehmer', pflege, async (req) => {
    const { id: eid } = id.parse(req.params);
    const b = z.object({
      adrnr: z.string().min(1), status: z.enum(['ZUSAGE', 'ABSAGE', 'VIELLEICHT', 'WARTELISTE', 'ERSATZ']).nullable(),
      begleitung: z.coerce.number().int().min(0).max(20).default(0), kommentar: z.string().max(300).nullish(),
    }).parse(req.body);
    const e = await eventLesen(DB, eid);
    const st = b.status;
    const rein = await change(req, async (tx) => (st ? (await rueckmelden(tx, e, b.adrnr, { status: st, begleitung: b.begleitung, kommentar: b.kommentar }, wer(req), true)).nachgerueckt : rueckmeldungLoeschen(tx, eid, b.adrnr)),
      { action: 'KAL_RUECKMELDUNG', reason: 'Pflege' });
    nachgeruecktMelden(e, rein);
    return { text: rein.length ? `Rückmeldung gespeichert – ${rein.length} Person${rein.length === 1 ? ' ist' : 'en sind'} von der Warteliste nachgerückt.` : 'Rückmeldung gespeichert.' };
  });

  /**
   * Papierliste übertragen: Wer sich auf der ausgehängten Anmeldeliste eingetragen hat, auf einmal als Zusage
   * eintragen (Personen = 1 + Begleitung). Alles oder nichts: Passt eine Zeile nicht, nennt der Fehler sie.
   */
  app.post('/kalender/:id/teilnehmer/liste', pflege, async (req) => {
    const { id: eid } = id.parse(req.params);
    const b = z.object({
      eintraege: z.array(z.object({
        adrnr: z.string().min(1), personen: z.coerce.number().int().min(1).max(21).default(1), kommentar: z.string().max(300).nullish(),
      })).min(1, 'Keine Einträge.').max(150),
    }).parse(req.body);
    if (new Set(b.eintraege.map((x) => x.adrnr)).size !== b.eintraege.length) throw new BusinessError('Ein Mitglied steht mehrfach in der Liste.');
    const e = await eventLesen(DB, eid);
    if (e.abgesagt) throw new BusinessError('Die Veranstaltung ist abgesagt.');
    const namen = new Map((await DB`select adrnr, trim(concat_ws(' ', vorname, nachname)) as name from tco.mitglieder where adrnr = any(${b.eintraege.map((x) => x.adrnr)})`)
      .map((r) => [r.adrnr as string, r.name as string]));
    const ergebnis = await change(req, async (tx) => {
      let warteliste = 0;
      const rein: string[] = [];
      for (const [i, x] of b.eintraege.entries()) {
        try {
          const r = await rueckmelden(tx, e, x.adrnr, { status: 'ZUSAGE', begleitung: x.personen - 1, kommentar: x.kommentar?.trim() || null }, wer(req), true);
          if (r.status === 'WARTELISTE') warteliste++;
          rein.push(...r.nachgerueckt);
        } catch (f) {
          throw new BusinessError(`Zeile ${i + 1} (${namen.get(x.adrnr) ?? x.adrnr}): ${(f as Error).message}`);
        }
      }
      return { warteliste, rein };
    }, { action: 'KAL_RUECKMELDUNG', reason: 'Papierliste übertragen' });
    nachgeruecktMelden(e, ergebnis.rein);
    const n = b.eintraege.length;
    return { text: `${n} ${n === 1 ? 'Anmeldung' : 'Anmeldungen'} von der Papierliste eingetragen${ergebnis.warteliste ? `, davon ${ergebnis.warteliste} auf der Warteliste` : ''}.` };
  });

  /** Anmeldeliste zum Aushängen (wie im Rundschreiben-Aushang); angemeldete=1 druckt die Online-Zusagen vor */
  app.get('/kalender/:id/anmeldeliste', pflege, async (req, reply) => {
    const { id: eid } = id.parse(req.params);
    const { angemeldete } = z.object({ angemeldete: z.enum(['0', '1']).optional() }).parse(req.query);
    const karten = await kartenLesen(DB, [eid], await portalUrl());
    if (!karten.length) throw new BusinessError('Veranstaltung nicht gefunden.', 404);
    const listen = await listenLesen(DB, karten, karten[0].titel, angemeldete === '1');
    const pdf = await listenDrucken(await vereinLesen(), karten[0].titel, listen);
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${encodeURIComponent(`Anmeldeliste ${karten[0].titel}`)}.pdf"`).send(pdf);
  });

  // ---------------------------------------------------------------- Helferplan
  /** sichtbar für alle, die die Veranstaltung sehen dürfen */
  const sichtbaresEvent = async (req: FastifyRequest, eid: number) => {
    const adrnr = await eigeneAdrnr(req);
    const alles = can(req, P_KAL.edit);
    const e = await eventLesen(DB, eid);
    if (!alles && e.gruppen.length) {
      const familie = await familieLesen(DB, adrnr);
      const gruppen = new Set((await Promise.all((familie.length ? familie.map((f) => f.adrnr) : [adrnr]).map((a) => meineGruppen(DB, a)))).flat());
      const ersatz = await Promise.all((familie.length ? familie.map((f) => f.adrnr) : [adrnr]).filter((a): a is string => !!a).map((a) => ersatzAngefragt(DB, eid, a)));
      if (!e.gruppen.some((g) => gruppen.has(g)) && !ersatz.some(Boolean)) throw new BusinessError('Veranstaltung nicht gefunden.', 404);
    }
    return { e, adrnr, alles };
  };
  app.get('/kalender/:id/helfer', lesen, async (req) => {
    const { e, adrnr, alles } = await sichtbaresEvent(req, id.parse(req.params).id);
    return { aufgaben: await helferLesen(DB, e, { adrnr, alles }), pflege: alles, mitglied: !!adrnr };
  });
  app.put('/kalender/:id/helfer', pflege, async (req) => {
    const { id: eid } = id.parse(req.params);
    const b = z.object({ aufgaben: z.array(z.object({
      id: z.number().int().positive().nullish(), titel: z.string().trim().min(1, 'Bitte jeder Aufgabe einen Titel geben.').max(120), zeit: z.string().max(60).nullish(),
      anzahl: z.coerce.number().int().min(1).max(200),
    })).max(60) }).parse(req.body);
    await eventLesen(DB, eid);
    return { text: await change(req, (tx) => helferAufgabenSichern(tx, eid, b.aufgaben), { action: 'KAL_HELFER' }) };
  });
  /** sich selbst ein- oder austragen; mit Pflegerecht auch ein anderes Mitglied (`adrnr`) */
  app.post('/kalender/:id/helfer/:aid', lesen, async (req) => {
    const p = z.object({ id: z.coerce.number().int().positive(), aid: z.coerce.number().int().positive() }).parse(req.params);
    const b = z.object({ dabei: z.boolean(), adrnr: z.string().min(1).max(20).nullish() }).parse(req.body);
    const { e, adrnr, alles } = await sichtbaresEvent(req, p.id);
    if (b.adrnr && b.adrnr !== adrnr && !alles) throw new BusinessError('Andere Mitglieder trägt nur die Pflege ein.', 403);
    const fuer = b.adrnr ?? adrnr;
    if (!fuer) throw new BusinessError('Dein Benutzer ist keinem Mitglied zugeordnet – eintragen können sich nur Mitglieder.', 403);
    const fremd = fuer !== adrnr;
    return { text: await change(req, (tx) => helferSetzen(tx, e, p.aid, fuer, b.dabei, wer(req), fremd), { action: 'KAL_HELFER', reason: fremd ? 'Pflege' : undefined }) };
  });

  // ---------------------------------------------------------------- Bilder (Immich, je Veranstaltung ein Album – bilder.ts)
  /** sehen und hochladen darf, wer die Veranstaltung sieht; entfernen, wer hochgeladen hat, und die Pflege */
  /** App „Bilder hochladen“: Veranstaltungen der letzten 12 Monate bis in 14 Tagen, die der Benutzer sieht – die neueste zuerst */
  app.get('/kalender/bilder/termine', lesen, async (req) => {
    const adrnr = await eigeneAdrnr(req);
    const familie = await familieLesen(DB, adrnr);
    const tag = heute();
    const events = await eventsLesen(DB, { von: addTage(tag, -365), bis: addTage(tag, 14) }, { adrnr, alles: can(req, P_KAL.edit), familie: familie.length > 1 ? familie : undefined });
    return { eingerichtet: !!(await immichLesen()), termine: (await mitBildzahl(DB, events)).reverse() };
  });
  // Bilder einer Person finden, unkenntlich machen oder löschen (Widerruf, Austritt) – nur Pflege, siehe bilder-person.ts
  const immichId = z.string().uuid('Das ist keine Kennung aus Immich.');
  const pImmich = z.object({ iid: immichId });
  const bildSenden = (reply: import('fastify').FastifyReply, b: { inhalt: Buffer; mime: string }) =>
    reply.type(b.mime).header('cache-control', 'private, no-store').header('x-content-type-options', 'nosniff').send(b.inhalt);
  app.get('/kalender/bilder/personen', pflege, async () => {
    const i = await immichLesen();
    return { eingerichtet: !!i, gesichter: !!i?.gesichter, personen: await personenAuswahl(DB) };
  });
  app.get('/kalender/bilder/person/:adrnr', pflege, async (req) => personLesen(DB, z.object({ adrnr: z.string().min(1).max(20) }).parse(req.params).adrnr));
  app.get('/kalender/bilder/gesichter', pflege, async () => ({ gesichter: await gesichterLesen() }));
  app.get('/kalender/bilder/gesichter/:iid/bild', pflege, async (req, reply) => {
    const { iid } = pImmich.parse(req.params);
    return bildSenden(reply, await nurMitGesichtern((i) => i.gesichtBild(iid)));
  });
  app.get('/kalender/bilder/gesichter/:iid/bilder', pflege, async (req) => ({ bilder: await gesichtsBilder(DB, pImmich.parse(req.params).iid) }));
  app.get('/kalender/bilder/immich/:iid/:art', pflege, async (req, reply) => {
    const { iid, art } = pImmich.extend({ art: z.enum(['miniatur', 'bearbeiten']) }).parse(req.params);
    return bildSenden(reply, await bearbeitungsbild(iid, art));
  });
  app.get('/kalender/bilder/immich/:iid/gesichter', pflege, async (req) => {
    const { iid } = pImmich.parse(req.params);
    return { gesichter: (await immichLesen())?.gesichter ? await nurMitGesichtern((i) => i.gesichterAuf(iid)) : [] };
  });
  /** bearbeitetes Bild (unkenntlich gemachte Stellen) ablegen; das bisherige kommt in den Papierkorb von Immich */
  app.post('/kalender/bilder/immich/:iid/ersetzen', { ...pflege, bodyLimit: BILD_BODY }, async (req) => {
    const { iid } = pImmich.parse(req.params);
    const { data } = z.object({ data: z.string().min(1) }).parse(req.body);
    return bildErsetzen(iid, Buffer.from(data.replace(/^data:[^,]*;base64,/, ''), 'base64'), wer(req), (neu) =>
      change(req, (tx) => tx`update tco.kal_bilder set immich_id = ${neu} where immich_id = ${iid}`, { action: 'KAL_BILD', reason: 'unkenntlich gemacht' }));
  });
  app.delete('/kalender/bilder/immich/:iid', pflege, async (req) => {
    const { iid } = pImmich.parse(req.params);
    return bildLoeschen(iid, () => change(req, (tx) => tx`delete from tco.kal_bilder where immich_id = ${iid}`, { action: 'KAL_BILD', reason: 'gelöscht' }));
  });
  const bildParam = z.object({ id: z.coerce.number().int().positive(), bid: z.coerce.number().int().positive() });
  app.get('/kalender/:id/bilder', lesen, async (req) => {
    const { e, alles } = await sichtbaresEvent(req, id.parse(req.params).id);
    return bilderLesen(DB, e.id, { id: req.user?.id ?? null, pflege: alles });
  });
  /** ein Bild je Aufruf – die Oberfläche schickt mehrere nacheinander */
  app.post('/kalender/:id/bilder', { ...lesen, bodyLimit: BILD_BODY }, async (req) => {
    const b = z.object({ name: z.string().trim().min(1).max(200), data: z.string().min(1) }).parse(req.body);
    const { e, adrnr } = await sichtbaresEvent(req, id.parse(req.params).id);
    const von = { id: req.user?.id ?? null, name: wer(req), adrnr };
    const r = await bildHochladen(e, { name: b.name, inhalt: Buffer.from(b.data.replace(/^data:[^,]*;base64,/, ''), 'base64') }, von, {
      merken: (album) => change(req, (tx) => tx`update tco.kal_events set immich_album = ${album} where id = ${e.id}`, { action: 'KAL_BILD' }),
      sichern: (x) => change(req, async (tx) => (await tx`insert into tco.kal_bilder (event_id, immich_id, dateiname, groesse, benutzer_id, adrnr, von)
        values (${e.id}, ${x.immich_id}, ${x.dateiname}, ${x.groesse}, ${von.id}, ${von.adrnr}, ${von.name}) on conflict (event_id, immich_id) do nothing`).count > 0, { action: 'KAL_BILD' }),
    });
    return { ...r, text: r.neu ? `„${b.name}“ hochgeladen.` : `„${b.name}“ gibt es bei dieser Veranstaltung schon.` };
  });
  app.get('/kalender/:id/bilder/:bid/:art', lesen, async (req, reply) => {
    const p = bildParam.extend({ art: z.enum(['miniatur', 'vorschau']) }).parse(req.params);
    await sichtbaresEvent(req, p.id);
    const b = await bildAnsicht(DB, p.id, p.bid, p.art);
    return reply.type(b.mime).header('cache-control', 'private, max-age=3600').header('x-content-type-options', 'nosniff').send(b.inhalt);
  });
  app.delete('/kalender/:id/bilder/:bid', lesen, async (req) => {
    const p = bildParam.parse(req.params);
    const { alles } = await sichtbaresEvent(req, p.id);
    const name = await bildAusAlbum(DB, p.id, p.bid, { id: req.user?.id ?? null, pflege: alles });
    await change(req, (tx) => tx`delete from tco.kal_bilder where id = ${p.bid} and event_id = ${p.id}`, { action: 'KAL_BILD', reason: 'entfernt' });
    return { text: `„${name}“ aus der Veranstaltung und ihrem Album entfernt.` };
  });

  // ---------------------------------------------------------------- Fahrgemeinschaften (Issue #807)
  app.get('/kalender/:id/fahrten', lesen, async (req) => {
    const { e, adrnr, alles } = await sichtbaresEvent(req, id.parse(req.params).id);
    return fahrtenLesen(DB, e, { adrnr, alles });
  });
  /** Anfahrt: Route vom Clubhaus zum Spielort mit Fahrzeit, „Da sein“ und „Losfahren“ (null = kein fremder Spielort) */
  app.get('/kalender/:id/route', lesen, async (req) => {
    const { e } = await sichtbaresEvent(req, id.parse(req.params).id);
    return { route: await routeLesen(DB, e) };
  });
  /** Kartenkachel (OpenStreetMap) über das Portal – der Browser lädt nichts von Dritten */
  app.get('/kalender/karte/:z/:x/:y', lesen, async (req, reply) => {
    const p = z.object({ z: z.coerce.number().int(), x: z.coerce.number().int(), y: z.coerce.number().int() }).parse(req.params);
    const bild = await kachel(DB, p.z, p.x, p.y);
    return reply.type('image/png').header('cache-control', 'private, max-age=604800').send(bild);
  });
  const fahrerSchema = z.object({
    plaetze: z.coerce.number().int().min(1, 'Bitte mindestens einen freien Platz angeben.').max(8),
    abfahrt: z.string().trim().max(5).nullish().transform((x) => x || null),
    treffpunkt: z.string().trim().max(120).default('Clubhaus'),
    notiz: z.string().trim().max(300).nullish().transform((x) => x || null),
  });
  /** selbst als Fahrer anbieten bzw. die eigene Fahrt ändern */
  app.put('/kalender/:id/fahrten/ich', lesen, async (req) => {
    const b = fahrerSchema.parse(req.body);
    const { e, adrnr } = await sichtbaresEvent(req, id.parse(req.params).id);
    if (!adrnr) throw new BusinessError('Dein Benutzer ist keinem Mitglied zugeordnet – fahren können nur Mitglieder.', 403);
    return { text: await change(req, (tx) => fahrerSichern(tx, e, adrnr, b, wer(req)), { action: 'KAL_FAHRT' }) };
  });
  app.delete('/kalender/:id/fahrten/:fid', lesen, async (req) => {
    const p = z.object({ id: z.coerce.number().int().positive(), fid: z.coerce.number().int().positive() }).parse(req.params);
    const { e, adrnr, alles } = await sichtbaresEvent(req, p.id);
    const verwalten = alles || await istMannschaftsfuehrer(DB, adrnr, e.gruppen);
    const r = await change(req, (tx) => fahrerZurueck(tx, e, p.fid, adrnr, verwalten), { action: 'KAL_FAHRT' });
    pushAnMitglieder(DB, r.mitfahrer, PUSH.fahrt, { titel: `Fahrt abgesagt: ${e.titel}`, text: 'Deine Mitfahrt ist entfallen – bitte trag dich bei einem anderen Fahrer ein.', pfad: `/tco/kalender?veranstaltung=${e.id}` });
    return { text: r.text };
  });
  /** „Komme selbst“ an/aus; Mannschaftsführer und Pflege auch für andere (`adrnr`) – vor `/:fid`, damit „selbst“ keine Fahrt-Nr. ist */
  app.post('/kalender/:id/fahrten/selbst', lesen, async (req) => {
    const p = id.parse(req.params);
    const b = z.object({ an: z.boolean(), adrnr: z.string().min(1).max(20).nullish() }).parse(req.body);
    const { e, adrnr, alles } = await sichtbaresEvent(req, p.id);
    const fremd = !!b.adrnr && b.adrnr !== adrnr;
    if (fremd && !alles && !(await istMannschaftsfuehrer(DB, adrnr, e.gruppen))) throw new BusinessError('Andere trägt nur der Mannschaftsführer bzw. die Pflege ein.', 403);
    const fuer = b.adrnr ?? adrnr;
    if (!fuer) throw new BusinessError('Dein Benutzer ist keinem Mitglied zugeordnet.', 403);
    return { text: await change(req, (tx) => selbstAnreise(tx, e, fuer, b.an, wer(req), fremd), { action: 'KAL_FAHRT', reason: fremd ? 'Zuordnung' : undefined }) };
  });
  /** mitfahren bzw. austragen; Mannschaftsführer und Pflege auch für andere (`adrnr`) */
  app.post('/kalender/:id/fahrten/:fid', lesen, async (req) => {
    const p = z.object({ id: z.coerce.number().int().positive(), fid: z.coerce.number().int().positive() }).parse(req.params);
    const b = z.object({ dabei: z.boolean(), adrnr: z.string().min(1).max(20).nullish() }).parse(req.body);
    const { e, adrnr, alles } = await sichtbaresEvent(req, p.id);
    const fremd = !!b.adrnr && b.adrnr !== adrnr;
    if (fremd && !alles && !(await istMannschaftsfuehrer(DB, adrnr, e.gruppen))) throw new BusinessError('Andere ordnen nur der Mannschaftsführer und die Pflege zu.', 403);
    const fuer = b.adrnr ?? adrnr;
    if (!fuer) throw new BusinessError('Dein Benutzer ist keinem Mitglied zugeordnet – mitfahren können nur Mitglieder.', 403);
    return { text: await change(req, (tx) => mitfahren(tx, e, p.fid, fuer, b.dabei, wer(req), fremd), { action: 'KAL_FAHRT', reason: fremd ? 'Zuordnung' : undefined }) };
  });
  /** Schalter je Veranstaltung: true/false oder null = automatisch bei Auswärtsspielen */
  app.put('/kalender/:id/fahrgemeinschaft', pflege, async (req) => {
    const { id: eid } = id.parse(req.params);
    const b = z.object({ an: z.boolean().nullable() }).parse(req.body);
    await eventLesen(DB, eid);
    return { text: await change(req, (tx) => fahrtSchalter(tx, eid, b.an), { action: 'KAL_FAHRT' }) };
  });
  app.get('/kalender/fahrgemeinschaft/cfg', pflege, async () => fahrtCfgLesen(DB));
  app.put('/kalender/fahrgemeinschaft/cfg', pflege, async (req) => {
    const b = z.object({ hinweis_stunden: z.coerce.number().int().min(1).max(336), erinnerung_minuten: z.coerce.number().int().min(15).max(1440),
      vorlauf_minuten: z.coerce.number().int().min(0).max(180).optional() }).parse(req.body);
    return { text: await change(req, (tx) => fahrtCfgSichern(tx, b), { action: 'KAL_FAHRT' }) };
  });

  // ---------------------------------------------------------------- Teilnahmegebühr
  const abrechnen = { preHandler: requireAuth(P_SOLL.edit) };
  app.get('/kalender/:id/gebuehren', pflege, async (req) => {
    const e = await eventLesen(DB, id.parse(req.params).id);
    return { ...(await gebuehrenLesen(DB, e)), abrechnen: can(req, P_SOLL.edit) };
  });
  /** Teilnahmegebühren als Forderungen stellen; `bestaetigt`: trotz noch laufender Anmeldung */
  app.post('/kalender/:id/gebuehren', abrechnen, async (req) => {
    const e = await eventLesen(DB, id.parse(req.params).id);
    const b = z.object({ bestaetigt: z.boolean().default(false) }).parse(req.body ?? {});
    return change(req, (tx) => gebuehrenStellen(tx, e, b.bestaetigt, wer(req)), { action: 'KAL_GEBUEHR' });
  });
  app.post('/kalender/:id/gebuehren/:fid/zuruecknehmen', abrechnen, async (req) => {
    const p = z.object({ id: z.coerce.number().int().positive(), fid: z.coerce.number().int().positive() }).parse(req.params);
    return { text: await change(req, (tx) => gebuehrZuruecknehmen(tx, p.id, p.fid), { action: 'KAL_GEBUEHR', reason: 'zurückgenommen' }) };
  });

  app.get('/kalender/:id/csv', pflege, async (req, reply) => {
    const { id: eid } = id.parse(req.params);
    const e = await eventLesen(DB, eid);
    const t = await teilnehmer(DB, e, { alles: true });
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="Teilnehmer_${eid}.csv"`).send(teilnehmerCsv(e, t.liste, t.offen));
  });

  // ---------------------------------------------------------------- Einladungslink (siehe einladung.ts)
  /** Link, vorbelegter Text und Empfänger – noch nichts gesendet */
  app.get('/kalender/:id/einladung', pflege, async (req) => {
    const { id: eid } = id.parse(req.params);
    return einladungVorschau(DB, await vereinLesen(), await eventLesen(DB, eid));
  });

  /** Einladung per E-Mail an die Mitglieder, für die die Veranstaltung gilt – alle oder nur die ohne Rückmeldung */
  app.post('/kalender/:id/einladung', pflege, async (req) => {
    const { id: eid } = id.parse(req.params);
    const b = z.object({ an: z.enum(['OFFEN', 'ALLE']).default('OFFEN'), betreff: z.string().trim().min(1, 'Bitte einen Betreff angeben.').max(200), text: z.string().trim().min(1, 'Bitte einen Text angeben.').max(10_000) }).parse(req.body);
    const e = await eventLesen(DB, eid);
    const { adrnrs, ...r } = await einladungSenden(DB, await vereinLesen(), e, { ...b, wer: wer(req) });
    await change(req, (tx) => einladungVermerken(tx, e, b.an, r, wer(req)), { action: 'KAL_EINLADUNG' });
    // zusätzlich Push aufs Handy – an die Eingeladenen und ihre Familien (je Benutzer abschaltbar)
    pushAnMitglieder(DB, adrnrs, PUSH.einladung, { titel: `Einladung: ${e.titel}`, text: terminText(e), pfad: `/tco/kalender?veranstaltung=${eid}` });
    const teile = [`${r.gesendet} ${r.gesendet === 1 ? 'Einladung' : 'Einladungen'} gesendet`];
    if (r.ohneMail.length) teile.push(`${r.ohneMail.length} ohne E-Mail-Adresse`);
    if (r.fehler.length) teile.push(`${r.fehler.length} nicht zugestellt`);
    return { ...r, text: `${teile.join(', ')}.` };
  });

  /** Auswahl zum Eintragen einer Rückmeldung; mit ?event=<id> nur die Mitglieder der Gruppen dieser Veranstaltung */
  app.get('/kalender/pflege/mitglieder', pflege, async (req) => {
    const { event } = z.object({ event: z.coerce.number().int().positive().optional() }).parse(req.query);
    // Medenspiel: nur die in nuLiga namentlich gemeldeten Spieler
    return mitgliederAuswahl(DB, event ? (await eventLesen(DB, event)).gruppen : [], event ? await medenSpieler(DB, event) : null);
  });
  app.get('/kalender/pflege/gruppen', pflege, async () => gruppenLesen(DB));

  app.post('/kalender/pflege/gruppen', pflege, async (req) => {
    const b = z.object({ id: z.number().int().nullish(), name: z.string().max(80), beschreibung: z.string().max(500).nullish(), aktiv: z.boolean().default(true), parent_id: z.number().int().positive().nullish() }).parse(req.body);
    await gruppePflegePruefen(req, [b.id, b.parent_id]);
    const n = await change(req, (tx) => gruppeSpeichern(tx, b.id ?? null, b), { action: 'KAL_GRUPPE' });
    return { id: n, text: `Gruppe „${b.name}“ gespeichert.` };
  });
  app.delete('/kalender/pflege/gruppen/:id', pflege, async (req) => {
    const { id: gid } = id.parse(req.params);
    await gruppePflegePruefen(req, [gid]);
    await change(req, (tx) => gruppeLoeschen(tx, gid), { action: 'KAL_GRUPPE' });
    return { text: 'Gruppe gelöscht.' };
  });
  app.post('/kalender/pflege/gruppen/:id/mitglieder', pflege, async (req) => {
    const { id: gid } = id.parse(req.params);
    const b = z.object({ adrnr: z.string().min(1), rolle: z.string().max(60).nullish(), entfernen: z.boolean().default(false) }).parse(req.body);
    await zuordnenPruefen(DB, [gid], req.user?.roles ?? []);
    await change(req, async (tx) => { if (b.entfernen) await gruppenMitgliedEntfernen(tx, gid, b.adrnr); else await gruppenMitgliedSetzen(tx, gid, b.adrnr, b.rolle ?? null); }, { action: 'KAL_GRUPPE' });
    return { text: b.entfernen ? 'Aus der Gruppe entfernt.' : 'Gespeichert.' };
  });
}
