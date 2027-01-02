import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth, sha256 } from '../../../../server/src/auth.js';
import { Bremse } from '../../../../server/src/bremse.js';
import { teilweise } from '../../../../server/src/teilweise.js';
import { withChange } from '../../../../server/src/db.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { schnellwegPruefen } from '../mitglieder/einladung.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { randomBytes } from 'node:crypto';
import { DB, type Db, type Verein } from '../verein.js';
import { addTage } from '../format.js';
import {
  aboAnlegen, aboBeenden, aboTermineLesen, aboTerminVerwaltungStornieren, massenAendern, abosLesen, aboVorschau, belegungLesen, benutzerListe, benutzerZuordnen, buchungsPersonen, einzelAendern, einzelAnlegen,
  einzelStornieren, aboTerminStornieren, hhmm, ichLesen, jetzt, meineLesen, platzLesen, platzLoeschen, plaetzeLesen, platzSpeichern, preisVon, regelnPruefen, spielerAdrnr, JUGENDFREI,
  tagLesen, verwaltungAendern, verwaltungKopieren, verwaltungStornieren, ARTEN, type Ich,
} from './logik.js';
import { jugendfreiPruefen } from './jugendfrei.js';
import { minuten, preiseLesen, preiswoche, preiszonen } from '../halle/preis.js';
import { RHYTHMEN, serieBuchen, serienGruppen, verfuegbarkeit } from './serie.js';
import {
  ablehnen, benutzernameFrei, bestaetigen, bestandFinden, emailBestaetigen, EMAIL_STUNDEN, geschlechtVon, ROLLE, ROLLE_MITGLIED, ep3Abgleich, ep3Anlegen, ep3BenutzerAnlegen, ep3Mitglied, ep3Verknuepfen, registrieren, registrierungenLesen, rolleSicherstellen,
} from './registrierung.js';
import { vereinLesen } from '../verein.js';
import { trainerLesen } from '../jt/logik.js';
import { entwuerfeVeroeffentlichen, ferienfreigabeEinrichten, freiePlaetzeSuchen, planerLesen, planerStamm, planerWoche, trainingLoeschen, trainingPruefen, trainingSpeichern } from './planer.js';
import { weiterrollen, weiterrollenVorschau } from './weiterrollen.js';
import { BELEGUNG_ARTEN, festeAbsagen, festeLesen, festeLoeschen, festeSpeichern } from './belegungen.js';
import { mailProtokoll, mailSenden } from '../kommunikation.js';
import { mailtextFuellen } from '../mailtexte.js';
import { tcoHinweis } from '../hinweise.js';
import { aboAbrechnungSetzen, aboStaende, abrechnungGesperrt } from './aboabrechnung.js';
import { mailFehlerErledigen, abweisen, abrechnungAendern, aboLauf, aktion, anbieten, bestaetigungStarten, bewerben, folgeSicherstellen, freigabeZuruecknehmen, freigeben, planLesen, reservierungEntscheiden, verlaufLesen, rasterLesen, saisonAendern, saisonenLesen, saisonEroeffnen, uebernahmeAbschliessen, uebernahmeZuruecknehmen, vereinReservieren, verwaltungLesen } from './abowunsch.js';

/**
 * Platzbuchung (Freiplätze und Halle).
 *
 * „Platz buchen“ (tco.platzbuchung:edit): Das Mitglied wird AUSSCHLIESSLICH aus dem angemeldeten Benutzer
 * ermittelt (tco.mitglied_benutzer). Eigene Buchungen mit Preis anzeigen, anlegen, ändern, stornieren;
 * fremde Buchungen erscheinen nur als „belegt“ (ohne Name, Nummer, Text). Abos sind nur lesbar.
 *
 * „Platzverwaltung“ (tco.platz:admin): Plätze und Buchungsregeln, Belegung mit Namen, Abos, Benutzerzuordnung.
 *
 * „Platz buchen“ für Admin/Hallenwart (tco.platzbuchung:verwalten, #11): Namen der Buchenden sehen, für ein anderes
 * Mitglied bzw. vereinsintern buchen und Training, Schnuppertraining, Sperrzeiten, Veranstaltungen direkt im Kalender eintragen.
 */
import { aufsperrenNachricht, hatSchluessel, HALLE_HINWEIS } from './schluessel.js';
import { pushAnRecht, pushStill } from '../../../../server/src/lib/push.js';
import { PUSH } from '../push.js';
import { paperless, plAktiv } from '../verein.js';
import { positionenLesen } from '../halle/daten.js';
import { rechnungsBaum } from './rechnungsbaum.js';
import { buchungDetails } from './details.js';
import { absageMelden, benachrichtigungSchema, bestaetigen as buchungBestaetigen, cfgLesen as benachrichtigungLesen, cfgSichern as benachrichtigungSichern, KANAELE, meineIcs, still } from './benachrichtigung.js';
import { sperren as platzSperren, sperreVorschau } from './sperre.js';
import { angebotAus, angebotLesen, angebotSichern, FELD, MAX_JE_WOCHE, TAGESZEITEN } from './angebot.js';
import { erreichbar, freieZeiten, freiPruefen, nachruecken, vormerken, vormerkungenLesen, vormerkungLoeschen, wartelisteStand } from './frei.js';
import { buchungssperreLesen, mahnVorkasseLesen } from '../mahnung/lauf.js';
import { buchungZahlungAbbrechen } from '../zahlung/logik.js';
import { rechnungPdfErzeugen } from '../halle/versand.js';
import { hallenSperre } from './hallensperre.js';
import { sperrText } from '../mahnung/logik.js';
import { meineHallensaison, platzHinweise } from '../halle/auswertung.js';
import { wtIndex } from '../halle/auswertung-regeln.js';
import { mailTippfehler } from '../../../../server/src/lib/mailtippfehler.js';
import { aendernPruefen, vorkasseAnlegen, vorkasseFreigeben, vorkassePflicht, vorkasseWahl } from './vorkasse.js';
import { reserviertMelden, verfallenMelden } from './vorkasse-mail.js';

/**
 * Vorkasse (#558): abgelaufene Reservierungen ohne laufende Zahlung sofort freigeben (ohne Nachfrage beim Anbieter) – damit
 * der Kalender sie nicht bis zum nächsten Job als belegt zeigt. Mit laufender Zahlung entscheidet der Job „Online-Zahlungen prüfen“.
 */
async function vorkasseAufraeumen(): Promise<void> {
  const [f] = await DB`select 1 from tco.platz_vorkasse where status = 'OFFEN' and frist <= now() limit 1`;
  if (!f) return;
  const frei = await withChange({ userId: null, username: 'Vorkasse', action: 'PLATZ_VORKASSE_FREI' }, (tx) => vorkasseFreigeben(tx, { nurOhneZahlung: true }));
  if (frei.length) still(() => verfallenMelden(DB, frei));
  if (frei.length) still(() => freiPruefen(DB));
}

export const P_PLATZ = { buchen: 'tco.platzbuchung:edit', admin: 'tco.platz:admin', abotermine: 'tco.platz:abotermine', serie: 'tco.platz:serie', verwalten: 'tco.platzbuchung:verwalten' };

const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const uhr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, 'Uhrzeit im Format HH:MM');
const buchung = z.object({ platz_id: z.coerce.number().int().positive(), datum, von: uhr, bis: uhr, text: z.string().max(200).nullish() });
const platz = z.object({
  name: z.string().trim().min(1, 'Bitte eine Bezeichnung angeben.').max(60),
  art: z.enum(['HALLE', 'FREI']),
  aliase: z.string().max(300).default(''),
  sort: z.coerce.number().int().default(0),
  gueltig_von: datum,
  gueltig_bis: datum.default('9999-12-31'),
  wochentage: z.string().regex(/^[1-7]{1,7}$/, 'Bitte mindestens einen Wochentag wählen.'),
  zeit_von: uhr, zeit_bis: uhr,
  raster: z.coerce.number().refine((x) => [15, 30, 60].includes(x), 'Zeitraster 15, 30 oder 60 Minuten'),
  dauer_min: z.coerce.number().int().min(15).max(1440),
  dauer_max: z.coerce.number().int().min(15).max(1440),
  vorlauf_min: z.coerce.number().int().min(0).max(24 * 14),
  vorlauf_max: z.coerce.number().int().min(0).max(400),
  storno_frist: z.coerce.number().int().min(0).max(24 * 14),
  max_offen: z.coerce.number().int().min(0).max(100),
  abrechnen: z.boolean(),
  aktiv: z.boolean(),
  hinweis: z.string().max(500).nullish().transform((x) => x ?? null),
});
const abo = z.object({
  platz_id: z.coerce.number().int().positive(), adrnr: z.string().min(1, 'Bitte ein Mitglied wählen.'),
  ab: datum, bis_datum: datum, von: uhr, bis: uhr, text: z.string().max(200).nullish(),
});

/** Mitglied des angemeldeten Benutzers – sonst 403 */
async function ich(req: FastifyRequest): Promise<Ich> {
  const id = req.user?.id;
  if (!id) throw new BusinessError('Bitte mit einem persönlichen Benutzer anmelden.', 403);
  const i = await ichLesen(DB, id);
  if (!i) throw new BusinessError('Dein Benutzer ist keinem Mitglied zugeordnet. Bitte beim Vorstand melden (Zuordnung unter Mitglieder → Zugänge → Zuordnung).', 403);
  return i;
}

/** Buchungssperre aus dem Mahnwesen (hallensperre.ts) als Fehler */
async function hallenSperrePruefen(i: Ich, platzId: number | null, fuer?: string | null): Promise<void> {
  const t = await hallenSperre(DB, i, platzId, fuer);
  if (t) throw new BusinessError(t, 403);
}

const serieAnfrage = z.object({
  ab: datum, bis_datum: datum.nullish(), von: uhr, bis: uhr,
  rhythmus: z.enum(['EINMALIG', 'WOECHENTLICH', 'ZWEIWOECHENTLICH', 'MONATLICH']),
  anzahl: z.coerce.number().int().min(1).max(20),
  art: z.enum(['HALLE', 'FREI']).nullish(),
  plaetze: z.array(z.coerce.number().int().positive()).default([]),
  ferien_auslassen: z.boolean().default(false),
  wochentage: z.string().regex(/^[1-7]{0,7}$/).nullish(),
});

/** Registrierung: Schutz gegen Massenanmeldungen und Kennwort-Raten je IP */
const bremse = new Bremse({ text: 'Zu viele Versuche. Bitte später erneut versuchen.' });

const registrierung = z.object({
  benutzername: z.string().trim().min(3, 'Benutzername: mindestens 3 Zeichen').max(50).regex(/^[a-zA-Z0-9._@+-]+$/, 'Benutzername: nur Buchstaben, Ziffern, . _ - @'),
  vorname: z.string().trim().min(1, 'Bitte den Vornamen angeben.').max(60),
  nachname: z.string().trim().min(1, 'Bitte den Nachnamen angeben.').max(60),
  email: z.string().trim().email('Bitte eine gültige E-Mail-Adresse angeben.').max(120)
    .superRefine((x, ctx) => { const r = mailTippfehler(x); if (r) ctx.addIssue({ code: 'custom', message: `Die E-Mail-Adresse „${x}“ enthält vermutlich einen Tippfehler – gemeint ist wohl „${r}“. Bitte korrigieren.` }); }),
  telefon: z.string().trim().max(40).nullish(),
  nachricht: z.string().trim().max(500).nullish(),
  passwort: z.string().max(200).nullish(),
  ep3_konto: z.string().trim().max(120).nullish(),
  ep3_passwort: z.string().max(200).nullish(),
  datenschutz: z.literal(true, { error: 'Bitte der Verarbeitung der Daten zustimmen.' }),
  art: z.enum(['EXTERN', 'MITGLIED']).default('EXTERN'),
  anrede: z.enum(['Herr', 'Frau', 'Divers'], { error: 'Bitte die Anrede (Geschlecht) wählen.' }),
  strasse: z.string().trim().min(3, 'Bitte Straße und Hausnummer angeben.').max(80).regex(/\d/, 'Bitte die Hausnummer angeben.'),
  plz: z.string().trim().regex(/^\d{4,5}$/, 'Bitte eine gültige Postleitzahl angeben.'),
  ort: z.string().trim().min(2, 'Bitte den Ort angeben.').max(60),
  geburtsdatum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Geburtsdatum im Format JJJJ-MM-TT').nullish(),
  mitgliedsnr: z.string().trim().max(20).nullish(),
});

/** Mitglieds-Registrierungen prüfen und freigeben (Kassenwart) */
export const P_REG = 'tco.registrierung:mitglied';
/** eigene Kontaktdaten externer Hallennutzer (Systemrolle HALLENNUTZER) */
export const P_MEINKONTO = 'tco.meinkonto:edit';

/** Benachrichtigung nach der Freischaltung (nicht kritisch) – Rückgabe: Zusatz für die Meldung */
async function freigabeMail(r: { email: string; anzeigename: string; ep3: boolean; rolle: string }, wer: string): Promise<string> {
  try {
    const v = await vereinLesen();
    if (!v.n8n_mail_url || !r.email) return '';
    const url = await portalUrl();
    const mitglied = r.rolle === ROLLE_MITGLIED;
    // Texte: Einstellungen → E-Mail-Texte, sonst der Standardtext aus dem Verzeichnis (mailtexte.ts, #232)
    const t = await mailtextFuellen(DB, v, 'registrierung.freigeschaltet', {
      Name: r.anzeigename, Adresse: url ? ` unter ${url}` : '',
      Kennwort: r.ep3 ? 'mit deinem gewählten Benutzernamen und deinem bisherigen EP3-Kennwort (sofern du kein neues gewählt hast).' : 'mit deinem Benutzernamen und dem bei der Registrierung gewählten Kennwort.',
      Hinweis: mitglied ? 'Als Mitglied siehst du unter „Meine Mitgliedschaft“ deine Daten, buchst Plätze und erfasst deinen Clubhaus-Verzehr.' : 'Unter „Platz buchen“ reservierst du Hallen- und Freiplätze.',
    });
    await mailSenden(v, { modus: 'senden', anwendung: 'Registrierung', objekt: 'REG', an: r.email, benutzer: wer, anhaenge: [], betreff: t.betreff, text: t.text });
    return ' Benachrichtigung per E-Mail gesendet.';
  } catch (e) { return ` (E-Mail nicht gesendet: ${(e as Error).message})`; }
}

async function ablehnungMail(r: { email: string; anzeigename: string }, grund: string | null, wer: string): Promise<string> {
  try {
    const v = await vereinLesen();
    if (!v.n8n_mail_url || !r.email) return '';
    const t = await mailtextFuellen(DB, v, 'registrierung.abgelehnt', { Name: r.anzeigename, Begruendung: grund ? `Begründung: ${grund}` : '' });
    await mailSenden(v, { modus: 'senden', anwendung: 'Registrierung', objekt: 'REG', an: r.email, benutzer: wer, anhaenge: [], betreff: t.betreff, text: t.text });
    return ' Benachrichtigung per E-Mail gesendet.';
  } catch (e) { return ` (E-Mail nicht gesendet: ${(e as Error).message})`; }
}

/** Bestätigungslink an externe Hallennutzer (Registrierung und „Erneut senden“ im Mailprotokoll) */
async function bestaetigungsMail(v: Verein, url: string, r: { id: number; email: string; vorname: string; nachname: string; benutzername: string }, token: string, cc?: string) {
  const t = await mailtextFuellen(DB, v, 'registrierung.bestaetigen', {
    Name: `${r.vorname} ${r.nachname}`, Benutzername: r.benutzername, Stunden: String(EMAIL_STUNDEN), Link: `${url}/registrierung-bestaetigen?token=${token}`,
  });
  await mailSenden(v, {
    modus: 'senden', anwendung: 'Registrierung', objekt: `REG-${r.id}`, an: r.email, cc: cc ?? '', benutzer: 'Portal', anhaenge: [],
    // der Link wird nie gespeichert: „Erneut senden“ erzeugt einen neuen
    wiederholung: { art: 'REG_BESTAETIGUNG', id: r.id },
    betreff: t.betreff, text: t.text,
  });
}

/** Mailprotokoll → „Erneut senden“: neuer Bestätigungslink (der alte wird ungültig), solange die Registrierung auf die Bestätigung wartet */
export async function bestaetigungErneut(tx: Db, v: Verein, id: number, cc?: string): Promise<string> {
  const url = await portalUrl();
  if (!url) throw new BusinessError('Die Portal-Adresse fehlt (Administration → Einstellungen).');
  const [r] = await tx`select id, status, art, email_bestaetigt_am, email, vorname, nachname, benutzername from tco.registrierungen where id = ${id} for update`;
  if (!r) throw new BusinessError('Die Registrierung gibt es nicht mehr (unbestätigte werden nach 30 Tagen gelöscht).');
  // war der Link nicht zustellbar, wartet die Registrierung auf manuelle Freigabe (OFFEN) – sie geht zurück in die E-Mail-Bestätigung
  const wartet = r.status === 'EMAIL' || (r.status === 'OFFEN' && r.art === 'EXTERN' && !r.email_bestaetigt_am);
  if (!wartet) throw new BusinessError('Die Registrierung ist bereits bestätigt, freigegeben oder abgelehnt – ein Bestätigungslink ist nicht mehr nötig.');
  const token = randomBytes(32).toString('base64url');
  await tx`update tco.registrierungen set status = 'EMAIL', email_token_hash = ${sha256(token)}, email_bis = ${new Date(Date.now() + EMAIL_STUNDEN * 3600_000)} where id = ${id}`;
  await bestaetigungsMail(v, url, { id, email: r.email, vorname: r.vorname, nachname: r.nachname, benutzername: r.benutzername }, token, cc);
  return `Neuer Bestätigungslink an ${r.email} gesendet (${EMAIL_STUNDEN} Stunden gültig).`;
}

export async function platzRoutes(app: FastifyInstance) {
  const buchen = { preHandler: requireAuth(P_PLATZ.buchen) };
  const admin = { preHandler: requireAuth(P_PLATZ.admin) };
  const aboTermine = { preHandler: requireAuth(P_PLATZ.abotermine) };
  // Rolle „Hallennutzer“ bei jedem Start auf den vorgesehenen Stand bringen (nur Einzelbuchung)
  await rolleSicherstellen(DB).catch((e) => app.log.error(e, 'Rolle HALLENNUTZER konnte nicht geprüft werden'));

  // ------------------------------------------------------------------ Registrierung (öffentlich, ohne Anmeldung)
  app.get('/platz/registrierung', async () => {
    const v = await vereinLesen();
    const [ep3] = await DB`select exists (select 1 from tco.kunden where pw_hash is not null) as ja`;
    return {
      verein: v.name, ep3: !!ep3?.ja, mitglied: true,
      hinweis: 'Vereinsmitglieder erhalten nach Prüfung durch den Verein Zugang zu Platzbuchung, Mitgliedsdaten und Verzehr. '
        + 'Externe Hallennutzer bestätigen ihre E-Mail-Adresse und können danach sofort Plätze buchen (Einzelbuchungen).',
    };
  });
  app.get('/platz/registrierung/frei', async (req) => {
    bremse.pruefen(req, 120, 'frei');   // Tippen im Formular fragt mehrfach – aber kein Durchprobieren von Benutzernamen
    const { benutzername } = z.object({ benutzername: z.string().trim().min(3).max(50) }).parse(req.query);
    return { frei: await benutzernameFrei(DB, benutzername) };
  });
  /**
   * Registrierung in Schritten (#10), Schritt 2: Sind E-Mail (+ Geburtsdatum bei Mitgliedern) im Bestand bekannt? Bei einem Treffer
   * entfällt die Eingabe von Name und Anschrift. Zurück kommen nur Vorname und Anfangsbuchstabe des Nachnamens.
   */
  const bestandBody = z.object({
    art: z.enum(['EXTERN', 'MITGLIED']),
    email: z.string().trim().email('Bitte eine gültige E-Mail-Adresse angeben.').max(120),
    geburtsdatum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Bitte das Geburtsdatum angeben.').nullish(),
  });
  app.post('/platz/registrierung/pruefen', async (req) => {
    bremse.pruefen(req, 20, 'pruefen');   // eigenes Kontingent, damit die Suche die Registrierung nicht blockiert
    const b = bestandBody.parse(req.body);
    if (b.art === 'MITGLIED' && !b.geburtsdatum) throw new BusinessError('Bitte das Geburtsdatum angeben.');
    const t = await bestandFinden(DB, b.art, b.email, b.geburtsdatum);
    // kein Vorschlag für den Benutzernamen: er wird frei gewählt (und verriete sonst, ob die E-Mail schon als Anmeldename vergeben ist)
    // Name nur bei Mitgliedern (E-Mail UND Geburtsdatum bekannt). Bei Hallenkunden genügt die E-Mail-Adresse für den
    // Treffer – wem sie gehört, verrät die Antwort nicht.
    if (!t) return { treffer: false };
    return b.art === 'MITGLIED' ? { treffer: true, name: `${t.vorname} ${t.nachname.slice(0, 1)}.`.trim() } : { treffer: true };
  });
  app.post('/platz/registrierung', async (req) => {
    bremse.pruefen(req, 15, 'registrieren');
    // „ausBestand“: Name und Anschrift kommen aus dem Mitglieder- bzw. Kundenstamm (Treffer aus /pruefen, hier erneut geprüft)
    let zuidPerMail: string | null = null;
    let e: z.infer<typeof registrierung>;
    if ((req.body as { ausBestand?: unknown } | null)?.ausBestand === true) {
      const b = bestandBody.extend({
        benutzername: registrierung.shape.benutzername, passwort: z.string().min(1, 'Bitte ein Kennwort wählen.').max(200),
        datenschutz: registrierung.shape.datenschutz,
      }).parse(req.body);
      const t = await bestandFinden(DB, b.art, b.email, b.geburtsdatum);
      if (!t) throw new BusinessError('Die Angaben passen nicht mehr zu einem Eintrag im Verzeichnis. Bitte die Registrierung neu beginnen.');
      if (t.art === 'EXTERN') zuidPerMail = t.schluessel;
      e = {
        art: b.art, benutzername: b.benutzername, passwort: b.passwort, datenschutz: true, email: t.email, geburtsdatum: b.geburtsdatum ?? null,
        anrede: t.anrede as 'Herr', vorname: t.vorname, nachname: t.nachname, strasse: t.strasse, plz: t.plz, ort: t.ort, telefon: t.telefon,
      };
    } else {
      e = registrierung.parse(req.body);
    }
    if (!e.ep3_konto && !e.passwort) throw new BusinessError('Bitte ein Kennwort wählen oder das bestehende EP3-Konto angeben.');
    const v = await vereinLesen();
    const url = await portalUrl();
    const mail = !!v.n8n_mail_url && !!url;
    const r = await registrieren(DB, e, req.ip, { mail, zuidPerMail });
    req.log.info({ registrierung: r.id, art: r.art, benutzername: e.benutzername, ip: req.ip }, 'Registrierung eingegangen');
    if (!v.n8n_mail_url || !url) {
      // sichtbar im Mailprotokoll (Administration → Schnittstellen): warum keine Bestätigungsmail kam
      await mailProtokoll({ anwendung: 'Registrierung', objekt: `REG-${r.id}`, an: e.email, betreff: 'Registrierung', status: 'nicht_gesendet',
        fehler: !v.n8n_mail_url ? 'n8n-Mailversand nicht eingerichtet (Webhook-URL fehlt)'
          : 'Portal-Adresse fehlt (Administration → Einstellungen) – keine E-Mail-Bestätigung möglich, Registrierung wartet auf manuelle Freigabe',
        benutzer: 'Registrierung' });
    }
    let text = r.text;
    try {
      if (r.token) {
        await bestaetigungsMail(v, url!, { id: r.id, email: e.email, vorname: e.vorname, nachname: e.nachname, benutzername: e.benutzername }, r.token);
      } else if (v.n8n_mail_url) {
        const t = await mailtextFuellen(DB, v, 'registrierung.eingegangen', {
          Name: `${e.vorname} ${e.nachname}`, Benutzername: e.benutzername, Pruefung: r.art === 'MITGLIED' ? 'Wir prüfen deine Mitgliedschaft' : 'Wir prüfen deine Angaben',
        });
        await mailSenden(v, { modus: 'senden', anwendung: 'Registrierung', objekt: `REG-${r.id}`, an: e.email, benutzer: 'Portal', anhaenge: [], betreff: t.betreff, text: t.text });
      }
    } catch (err) {
      req.log.warn({ registrierung: r.id, err: (err as Error).message }, 'Registrierung: E-Mail nicht gesendet');
      if (r.token) {
        // Bestätigungslink nicht zustellbar: manuelle Freigabe wie bisher
        await DB`update tco.registrierungen set status = 'OFFEN', email_token_hash = null, email_bis = null where id = ${r.id}`;
        text = 'Vielen Dank! Deine Registrierung wird vom Verein geprüft. Nach der Freigabe kannst du dich anmelden.';
      }
    }
    return { id: r.id, ep3: r.ep3, art: r.art, text };
  });
  /**
   * Schnellweg für Mitglieder: E-Mail + Geburtsdatum passen zu genau einem aktiven Mitglied ohne Benutzer → Einladungslink an die
   * beim Verein hinterlegte E-Mail (24 Std.). Der Besitz des Postfachs ersetzt die Prüfung durch den Kassenwart.
   */
  app.post('/platz/registrierung/schnell', async (req) => {
    bremse.pruefen(req, 15, 'registrieren');
    const b = z.object({ email: z.string().trim().email('Bitte eine gültige E-Mail-Adresse angeben.').max(120), geburtsdatum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Bitte das Geburtsdatum angeben.') }).parse(req.body);
    const v = await vereinLesen();
    const treffer = await withChange({ userId: null, username: 'Registrierung', action: 'EINLADUNG' }, (tx) => schnellwegPruefen(tx, v, b.email, b.geburtsdatum));
    return treffer
      ? { treffer: true, text: `Wir haben dich im Mitgliederverzeichnis gefunden und einen Link an ${b.email} gesendet (24 Stunden gültig). Darüber wählst du Benutzername und Kennwort – eine Freigabe durch den Verein ist nicht nötig.` }
      : { treffer: false, text: 'Zu dieser Kombination aus E-Mail und Geburtsdatum haben wir kein Mitglied ohne Zugang gefunden. Bitte registriere dich mit den vollständigen Angaben – der Verein prüft dann deine Mitgliedschaft.' };
  });
  /** Bestätigungslink aus der E-Mail: externe Registrierung freischalten (Rolle Hallennutzer) */
  app.post('/platz/registrierung/bestaetigen', async (req) => {
    bremse.pruefen(req, 30, 'bestaetigen');
    const { token } = z.object({ token: z.string().min(20).max(100) }).parse(req.body);
    const r = await withChange({ userId: null, username: 'Selbstregistrierung', action: 'REGISTRIERUNG_BESTAETIGT' }, async (tx) => {
      const x = await emailBestaetigen(tx, token);
      // Arbeitsvorrat (#232, V1): Der Zugang ist ohne Zutun des Vereins freigeschaltet – der Vorstand erfährt es hier
      await tcoHinweis(tx, {
        quelle: 'HN_NEU', objekt: x.benutzerId, bereich: 'Vorstand', recht: 'tco.platz:admin', art: 'Neuer Hallennutzer', icon: 'add-employee',
        titel: x.anzeigename, text: 'Hat sich selbst registriert und die E-Mail-Adresse bestätigt – der Zugang ist freigeschaltet.', pfad: '/tco/platzverwaltung',
      });
      return x;
    });
    await freigabeMail(r, 'Selbstregistrierung').catch(() => '');
    return { text: `Vielen Dank, deine E-Mail-Adresse ist bestätigt und dein Zugang freigeschaltet. Du kannst dich jetzt mit deinem Benutzernamen anmelden.` };
  });

  // ------------------------------------------------------------------ Freigabe externer Registrierungen (Platzverwaltung)
  app.get('/platz/admin/registrierungen', admin, async (req) => {
    const q = z.object({ status: z.enum(['OFFEN', 'ALLE']).default('OFFEN') }).parse(req.query);
    return registrierungenLesen(DB, q.status, 'EXTERN');
  });
  app.post('/platz/admin/registrierungen/:id/bestaetigen', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const b = z.object({
      zuordnung: z.discriminatedUnion('art', [
        z.object({ art: z.literal('MITGLIED'), adrnr: z.string().min(1) }),
        z.object({ art: z.literal('EP3'), zuid: z.string().min(1) }),
        z.object({ art: z.literal('NEU') }),
      ]),
      bemerkung: z.string().max(500).nullish(),
    }).parse(req.body);
    const wer = req.user!.displayName || req.user!.username;
    const r = await change(req, (tx) => bestaetigen(tx, id, b, wer, { art: 'EXTERN' }), { action: 'REGISTRIERUNG_FREIGABE', reason: String(id) });
    return { text: r.text + await freigabeMail(r, wer) };
  });
  app.post('/platz/admin/registrierungen/:id/ablehnen', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const b = z.object({ bemerkung: z.string().max(500).nullish() }).parse(req.body ?? {});
    const wer = req.user!.displayName || req.user!.username;
    const r = await change(req, (tx) => ablehnen(tx, id, b.bemerkung ?? null, wer, 'EXTERN'), { action: 'REGISTRIERUNG_ABLEHNUNG', reason: String(id) });
    return { text: r.text + await ablehnungMail(r, b.bemerkung ?? null, wer) };
  });

  // ------------------------------------------------------------------ Meine Daten (externe Hallennutzer, nur der eigene Kundenstammsatz)
  const meinkonto = { preHandler: requireAuth(P_MEINKONTO) };
  const eigenerKunde = async (uid: string) => (await DB`select zuid, zalias, vorname, nachname, strasse, plz, wohnort, email, telefonnummer, geschlecht
                                                          from tco.kunden where benutzer_id = ${uid} order by zalias limit 1`)[0] ?? null;
  /** eigene Stammdaten: Kundenstammsatz (externe) bzw. zugeordnetes Mitglied (Hallennutzer mit Mitgliedszuordnung) */
  const eigenesMitglied = async (uid: string) => (await DB`select m.adrnr, m.mitglnrn, m.anrede, m.geschlecht, m.vorname, m.nachname, m.strasse, m.plz, m.ort, m.email, m.telefon
                                                            from tco.mitglied_benutzer a join tco.mitglieder m on m.adrnr = a.adrnr where a.benutzer_id = ${uid}`)[0] ?? null;
  const anredeAus = (g: unknown, anrede?: unknown) => {
    if (['Herr', 'Frau', 'Divers'].includes(String(anrede ?? ''))) return String(anrede);
    const x = String(g ?? '').toUpperCase();
    return ['M', '1'].includes(x) ? 'Herr' : ['W', 'F', '2'].includes(x) ? 'Frau' : x === 'D' ? 'Divers' : '';
  };
  app.get('/meinkonto', meinkonto, async (req) => {
    const uid = req.user!.id;
    const k = await eigenerKunde(uid);
    if (k) {
      return {
        quelle: 'KUNDE', benutzername: req.user!.username, kundennummer: k.zuid, anrede: anredeAus(k.geschlecht),
        vorname: k.vorname ?? '', nachname: k.nachname ?? '', strasse: k.strasse ?? '', plz: k.plz ?? '', ort: k.wohnort ?? '',
        email: (k.email ?? req.user!.email ?? '').trim(), telefon: k.telefonnummer ?? '',
      };
    }
    const m = await eigenesMitglied(uid);
    if (!m) throw new BusinessError('Deinem Benutzer ist kein Kunden- oder Mitgliedsstammsatz zugeordnet. Bitte beim Verein melden.', 404);
    return {
      quelle: 'MITGLIED', benutzername: req.user!.username, kundennummer: m.mitglnrn || m.adrnr, anrede: anredeAus(m.geschlecht, m.anrede),
      vorname: m.vorname ?? '', nachname: m.nachname ?? '', strasse: m.strasse ?? '', plz: m.plz ?? '', ort: m.ort ?? '',
      email: (m.email ?? '').trim(), telefon: m.telefon ?? '',
    };
  });
  app.put('/meinkonto', meinkonto, async (req) => {
    const uid = req.user!.id;
    const d = z.object({
      anrede: registrierung.shape.anrede, vorname: registrierung.shape.vorname, nachname: registrierung.shape.nachname,
      strasse: registrierung.shape.strasse, plz: registrierung.shape.plz, ort: registrierung.shape.ort,
      email: registrierung.shape.email, telefon: z.string().trim().max(40).nullish(),
    }).parse(req.body);
    const k = await eigenerKunde(uid);
    const m = k ? null : await eigenesMitglied(uid);
    if (!k && !m) throw new BusinessError('Deinem Benutzer ist kein Kunden- oder Mitgliedsstammsatz zugeordnet.', 404);
    await change(req, async (tx) => {
      if (k) {
        // nur der eigene Kunde (alle EP3-Aliasse derselben Kundennummer)
        await tx`update tco.kunden set vorname = ${d.vorname}, nachname = ${d.nachname}, strasse = ${d.strasse}, plz = ${d.plz}, wohnort = ${d.ort},
                                       email = ${d.email}, telefonnummer = ${d.telefon || null}, geschlecht = ${geschlechtVon(d.anrede)}
                  where zuid = ${k.zuid}`;
      } else {
        // nur das zugeordnete Mitglied – Kontaktdaten (Bank, Verträge, Kündigung: Meine Mitgliedschaft bzw. Verein)
        await tx`update tco.mitglieder set anrede = ${d.anrede}, geschlecht = ${d.anrede === 'Herr' ? '1' : d.anrede === 'Frau' ? '2' : null},
                                           vorname = ${d.vorname}, nachname = ${d.nachname}, strasse = ${d.strasse}, plz = ${d.plz}, ort = ${d.ort},
                                           email = ${d.email}, telefon = ${d.telefon || null}
                  where adrnr = ${m!.adrnr}`;
      }
      await tx`update core.users set email = ${d.email}, display_name = ${`${d.vorname} ${d.nachname}`} where id = ${uid}`;
      // Arbeitsvorrat (#232, V1): Kunde → Vorstand (Platzverwaltung), Mitglied → Kassenwart (Mitglieder)
      if (k) {
        await tcoHinweis(tx, {
          quelle: 'HN_KONTAKT', objekt: uid, bereich: 'Vorstand', recht: 'tco.platz:admin', art: 'Hallennutzer: Kontaktdaten geändert', icon: 'customer',
          titel: `${d.vorname} ${d.nachname}`, text: 'Name, Anschrift, E-Mail oder Telefon unter „Mein Konto“ geändert.', pfad: '/tco/platzverwaltung',
        });
      } else {
        await tcoHinweis(tx, {
          quelle: 'MG_KONTAKT', objekt: m!.adrnr, bereich: 'Kassenwart', recht: 'tco.mitglieder:display', art: 'Kontaktdaten geändert', icon: 'employee',
          titel: `${d.vorname} ${d.nachname} (Mitglied ${m!.adrnr})`, text: 'Name, Anschrift, E-Mail oder Telefon unter „Mein Konto“ geändert.', pfad: `/tco/mitglieder?adrnr=${m!.adrnr}`,
        });
      }
    }, { action: 'MEINE_DATEN' });
    return { text: 'Deine Daten sind gespeichert.' };
  });

  // ------------------------------------------------------------------ Mitglieds-Registrierungen (Kassenwart)
  const kassenwart = { preHandler: requireAuth(P_REG) };
  app.get('/registrierungen/mitglieder', kassenwart, async (req) => {
    const q = z.object({ status: z.enum(['OFFEN', 'ALLE']).default('OFFEN') }).parse(req.query);
    return registrierungenLesen(DB, q.status, 'MITGLIED');
  });
  /** Auswahl: aktive Mitglieder ohne Benutzer */
  app.get('/registrierungen/mitglieder/kandidaten', kassenwart, async () => DB`
    select m.adrnr, trim(coalesce(m.nachname, '') || ', ' || coalesce(m.vorname, '')) as name, m.mitglnrn
      from tco.mitglieder m
     where m.eintritt is not null and (m.austritt is null or m.austritt >= current_date)
       and not exists (select 1 from tco.mitglied_benutzer a where a.adrnr = m.adrnr)
     order by m.nachname, m.vorname`);
  app.post('/registrierungen/mitglieder/:id/freigeben', kassenwart, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const b = z.object({
      adrnr: z.string().min(1).nullish(),
      /** ohne Mitglied: als externer Hallennutzer freischalten */
      hallennutzer: z.boolean().default(false),
      bemerkung: z.string().max(500).nullish(),
    }).parse(req.body ?? {});
    if (!b.hallennutzer && !b.adrnr) throw new BusinessError('Bitte das Mitglied auswählen.');
    const wer = req.user!.displayName || req.user!.username;
    const r = await change(req, (tx) => bestaetigen(tx, id,
      { zuordnung: b.hallennutzer ? { art: 'NEU' } : { art: 'MITGLIED', adrnr: b.adrnr! }, bemerkung: b.bemerkung ?? null }, wer,
      { art: 'MITGLIED', rolle: b.hallennutzer ? ROLLE : ROLLE_MITGLIED }), { action: 'REGISTRIERUNG_FREIGABE', reason: String(id) });
    return { text: r.text + await freigabeMail(r, wer) };
  });
  app.post('/registrierungen/mitglieder/:id/ablehnen', kassenwart, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const b = z.object({ bemerkung: z.string().max(500).nullish() }).parse(req.body ?? {});
    const wer = req.user!.displayName || req.user!.username;
    const r = await change(req, (tx) => ablehnen(tx, id, b.bemerkung ?? null, wer, 'MITGLIED'), { action: 'REGISTRIERUNG_ABLEHNUNG', reason: String(id) });
    return { text: r.text + await ablehnungMail(r, b.bemerkung ?? null, wer) };
  });

  // ------------------------------------------------------------------ EP3-Abgleich (Platzverwaltung)
  app.get('/platz/admin/ep3', admin, async () => ep3Abgleich(DB));
  app.post('/platz/admin/ep3/:zuid/verknuepfen', admin, async (req) => {
    const { zuid } = z.object({ zuid: z.string().min(1) }).parse(req.params);
    const b = z.object({ benutzer_id: z.string().uuid().nullish(), adrnr: z.string().min(1).nullish() }).parse(req.body ?? {});
    if (b.benutzer_id) return { text: await change(req, (tx) => ep3Verknuepfen(tx, zuid, b.benutzer_id!), { action: 'EP3_ZUORDNUNG', reason: zuid }) };
    if (b.adrnr) return { text: await change(req, (tx) => ep3Mitglied(tx, zuid, b.adrnr!), { action: 'EP3_ZUORDNUNG', reason: zuid }) };
    throw new BusinessError('Bitte einen Benutzer oder ein Mitglied wählen.');
  });
  app.post('/platz/admin/ep3/anlegen-alle', admin, async (req) => {
    const r = await change(req, (tx) => ep3BenutzerAnlegen(tx), { action: 'EP3_BENUTZER' });
    return { ...r, text: `${r.angelegt} Benutzer angelegt (${r.mitglieder} Mitgliedern zugeordnet${r.ohneKennwort ? `, ${r.ohneKennwort} ohne Kennwort` : ''}${r.uebersprungen ? `, ${r.uebersprungen} übersprungen` : ''}).${r.ohneBuchung ? ` ${r.ohneBuchung} Kunden ohne Buchung in den letzten 12 Monaten nicht übernommen.` : ''}` };
  });
  app.post('/platz/admin/ep3/:zuid/anlegen', admin, async (req) => {
    const { zuid } = z.object({ zuid: z.string().min(1) }).parse(req.params);
    return change(req, (tx) => ep3Anlegen(tx, zuid), { action: 'EP3_BENUTZER', reason: zuid });
  });

  // ------------------------------------------------------------------ Platz buchen (eigene Buchungen)
  /**
   * Warteliste (frei.ts): Nach allem, was eine Zeit frei machen kann – Storno, Verlegung, Abo-Ende, abgesagtes
   * oder gelöschtes Training –, die Zeit gleich dem Ersten der Warteliste anbieten (sonst spätestens der Job tco.platz.frei). Eine Stelle für alle Wege.
   */
  app.addHook('onResponse', async (req, reply) => {
    if (reply.statusCode >= 300 || !/\/platz\/(buchungen|admin\/(storno|abos\/|buchung\/|feste))/.test(req.routeOptions?.url ?? '')) return;
    // neue Buchungen machen nichts frei: nur Ändern, Löschen und die Storno-/Absage-Aktionen
    if (req.method === 'PUT' || req.method === 'DELETE' || (req.method === 'POST' && /(storno|beenden|ausfall)$/.test(req.routeOptions?.url ?? ''))) still(() => freiPruefen(DB, { sitzung: req.sitzung }));
  });

  app.get('/platz/tag', buchen, async (req) => {
    const i = await ich(req);
    const q = z.object({ datum }).parse(req.query);
    await vorkasseAufraeumen().catch((e) => req.log.warn({ err: e }, 'Vorkasse: Freigabe'));
    await nachruecken({ nurAbgelaufene: true }).catch((e) => req.log.warn({ err: e }, 'Warteliste: Nachrücken'));
    const j = jetzt();
    const verwalten = can(req, P_PLATZ.verwalten);
    return {
      datum: q.datum, heute: j.datum, jetzt: hhmm(j.min), ich: { name: i.name }, plaetze: await tagLesen(DB, q.datum, i, req.sitzung, verwalten),
      // für wen sich buchen lässt: ich und meine Familie – mit dem Namen, an den die Rechnung geht (Person oder ihr abweichender Zahler)
      personen: await buchungsPersonen(DB, i),
      rechte: { verwalten },
      // belegte Zeit: auf die Warteliste („Sag mir, wenn frei wird“) – aus, wenn der Verein die Nachricht abgeschaltet hat
      vormerken: (await benachrichtigungLesen(DB)).frei !== 'aus',
      angebote: (await benachrichtigungLesen(DB)).angebot !== 'aus',
      // Buchungssperre aus dem Mahnwesen (nur Hallenplätze)
      buchungssperre: await hallenSperre(DB, i, null),
      // Halle verschlossen (#11): Hinweis, wenn am Tag kein Hallenschlüssel ausgegeben ist
      hallenhinweis: (await hatSchluessel(DB, i.adrnr, q.datum)) ? null : HALLE_HINWEIS,
      // Preisklassen einer Einzelbuchung im Tagesverlauf (farbiger Strich neben der Uhrzeit)
      preiszonen: preiszonen(q.datum, await preiseLesen(DB)),
      // Hallenauswertung: Stunden dieses Wochentags, die meist schon Tage vorher voll sind (nur für kommende Tage)
      volltipps: q.datum >= j.datum ? (await platzHinweise(DB, j.datum).catch(() => [])).filter((h) => h.wochentag === wtIndex(q.datum)) : [],
    };
  });

  // „Meine Hallensaison“: nur die eigenen Zahlen der laufenden Hallensaison
  app.get('/platz/hallensaison', buchen, async (req) => {
    const i = await ich(req);
    return meineHallensaison(DB, jetzt().datum, i);
  });

  /**
   * Buchungssperre nach der Anmeldung (Wächter „Buchungssperre“ der Oberfläche): gesperrt mit den angemahnten Posten und ob der
   * Hinweis in dieser Sitzung schon bestätigt wurde. Ohne zugeordnetes Mitglied: nicht gesperrt.
   */
  app.get('/platz/buchungssperre', buchen, async (req) => {
    const id = req.user?.id;
    const i = id ? await ichLesen(DB, id) : null;
    if (!i) return { gesperrt: false, posten: [], text: null, bestaetigt: true };
    const posten = await buchungssperreLesen(DB, [i.adrnr]);
    const [g] = req.sitzung ? await DB`select 1 from tco.buchungssperre_gesehen where sitzung = ${req.sitzung}` : [];
    return { gesperrt: posten.length > 0, posten, text: sperrText(posten), bestaetigt: !!g || !req.sitzung };
  });
  app.post('/platz/buchungssperre/bestaetigen', buchen, async (req) => {
    const i = await ich(req);
    const posten = await buchungssperreLesen(DB, [i.adrnr]);
    if (req.sitzung) {
      await DB`delete from tco.buchungssperre_gesehen where bestaetigt_am < now() - interval '90 days'`;
      await DB`insert into tco.buchungssperre_gesehen (sitzung, user_id, posten) values (${req.sitzung}, ${i.benutzerId}, ${posten.map((p) => p.nr).join(', ')})
               on conflict (sitzung) do update set bestaetigt_am = now(), posten = excluded.posten`;
    }
    return { ok: true };
  });

  /** Preisliste (Einzelbuchung) der Woche des Datums – zum Nachsehen aus „Platz buchen“, nur lesend */
  app.get('/platz/preisliste', buchen, async (req) => {
    const q = z.object({ datum }).parse(req.query);
    return { woche: preiswoche(q.datum, await preiseLesen(DB)) };
  });

  app.get('/platz/meine', buchen, async (req) => {
    const i = await ich(req);
    const q = z.object({ zeitraum: z.enum(['kommend', 'vergangen']).default('kommend') }).parse(req.query);
    return { ich: { name: i.name }, ...(await meineLesen(DB, i, q.zeitraum)) };
  });

  /**
   * Meine Hallenrechnungen (Platz buchen → Meine Buchungen → Rechnungen): Rechnungen des Mitglieds bzw. EP3-Kunden, jüngste zuerst.
   * Zuordnung wie bei den Buchungen: Adressnummer oder gleicher Kundenname. „Aktuell“ ist, was noch läuft: die noch nicht versendete
   * Rechnung („In Bearbeitung“) und offene – sie kommen mit allen Positionen als Baum (rechnungsbaum.ts); bezahlte und ausgebuchte sind „frühere“. Das PDF gibt es erst für gestellte Rechnungen.
   */
  const RG_STATUS: Record<string, string> = { '1': 'noch nicht versendet', '2': 'offen', '3': 'offen', '4': 'bezahlt', '5': 'teilbezahlt', '6': 'ausgebucht' };
  const meineRechnungen = async (i: { adrnr: string; kunde: string }, rgnr?: string, entwurf = false) => DB`
    select rgnr_txt as rgnr, jahr, betrag::float8 as betrag, status, coalesce(versendet, gedruckt, angelegt_am)::text as datum,
           bezahlt::text as bezahlt, doknr, laufid,
           (betrag - case when status = '5' then coalesce((select sum(t.betrag) from tco.rgtz t where t.rgnr_txt = tco.rgkopf.rgnr_txt), 0) else 0 end)::float8 as offen
      from tco.rgkopf
     where (${entwurf} or status <> '1') and status <> '7' and (adrnr = ${i.adrnr} or (${i.kunde} <> '' and upper(trim(kunde)) = ${i.kunde}))
       ${rgnr ? DB`and rgnr_txt = ${rgnr}` : DB``}
     order by jahr desc, rgnr desc`;
  // ------------------------------------------------------------------ Warteliste und freie Zeit suchen (frei.ts)
  const zeit = z.string().regex(/^\d{2}:\d{2}$/);
  const wunschzeit = z.object({ platz_id: z.coerce.number().int().positive(), datum, von: zeit, bis: zeit });
  app.get('/platz/vormerkungen', buchen, async (req) => {
    const i = await ich(req);
    await nachruecken({ nurAbgelaufene: true }).catch((e) => req.log.warn({ err: e }, 'Warteliste: Nachrücken'));
    return { liste: await vormerkungenLesen(DB, i.benutzerId) };
  });
  /** vor dem Eintragen: wie viele zu dieser Zeit schon warten, nach welchen Regeln angeboten wird und ob mich die Nachricht erreicht */
  app.get('/platz/vormerkungen/stand', buchen, async (req) => {
    const i = await ich(req);
    const e = wunschzeit.parse(req.query);
    const c = await benachrichtigungLesen(DB);
    return {
      wartende: await wartelisteStand(DB, i.benutzerId, e), erreichbar: await erreichbar(DB, i.benutzerId, c),
      frist: c.warteliste_frist, kurz: Math.min(c.warteliste_kurz, c.warteliste_frist), alle_stunden: c.warteliste_alle_stunden,
    };
  });
  app.post('/platz/vormerkungen', buchen, async (req) => {
    const i = await ich(req);
    const e = wunschzeit.extend({ jeder_platz: z.boolean().default(false) }).parse(req.body);
    await hallenSperrePruefen(i, e.platz_id);
    return { text: await change(req, (tx) => vormerken(tx, i, e), { action: 'PLATZ_VORMERKEN', reason: `${e.datum} ${e.von}–${e.bis}` }) };
  });
  app.delete('/platz/vormerkungen/:id', buchen, async (req) => {
    const i = await ich(req);
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const text = await change(req, (tx) => vormerkungLoeschen(tx, i.benutzerId, id), { action: 'PLATZ_VORMERKEN', reason: `löschen ${id}` });
    // war es ein laufendes Angebot, ist jetzt der Nächste dran
    still(() => freiPruefen(DB));
    return { text };
  });
  // Freie Stunden anbieten lassen (angebot.ts): nur für die eigene Person, nur nach eigenem Einschalten
  app.get('/platz/angebot', buchen, async (req) => ({ ...(await angebotLesen(DB, (await ich(req)).benutzerId)), tageszeiten: TAGESZEITEN, kanal: (await benachrichtigungLesen(DB)).angebot }));
  app.put('/platz/angebot', buchen, async (req) => {
    const i = await ich(req);
    const e = z.object({ felder: z.array(z.string().regex(FELD)).max(28), je_woche: z.coerce.number().int().min(1).max(MAX_JE_WOCHE) }).parse(req.body);
    return { text: await change(req, (tx) => angebotSichern(tx, i.benutzerId, e), { action: 'PLATZ_ANGEBOT', reason: 'einschalten' }) };
  });
  app.delete('/platz/angebot', buchen, async (req) => {
    const i = await ich(req);
    return { text: await change(req, (tx) => angebotAus(tx, i.benutzerId), { action: 'PLATZ_ANGEBOT', reason: 'ausschalten' }) };
  });
  app.post('/platz/suche', buchen, async (req) => {
    const { benutzerId } = await ich(req);
    const e = z.object({
      ab: datum, tage: z.coerce.number().int().min(1).max(31).default(7), wochentage: z.string().regex(/^[1-7]{0,7}$/).default(''),
      zeit_von: zeit, zeit_bis: zeit, dauer: z.coerce.number().int().min(15).max(480), art: z.enum(['ALLE', 'HALLE', 'FREI']).default('ALLE'),
    }).parse(req.body);
    return freieZeiten(DB, e, jetzt(), benutzerId);
  });

  /** alle kommenden eigenen Termine als Kalenderdatei („In Kalender übernehmen“) */
  app.get('/platz/kalender.ics', buchen, async (req, reply) => {
    const i = await ich(req);
    return reply.type('text/calendar; charset=utf-8').header('content-disposition', 'attachment; filename="Platzbuchungen.ics"').send(await meineIcs(DB, i));
  });

  app.get('/platz/rechnungen', buchen, async (req) => {
    const i = await ich(req);
    const v = await vereinLesen();
    // angemahnt mit Folge „Vorkasse“: Hinweis und immer online bezahlbar
    const gemahnt = new Set((await mahnVorkasseLesen(DB, [i.adrnr])).map((p) => p.nr));
    const liste = (await meineRechnungen(i, undefined, true)).map((r) => ({
      gemahnt: gemahnt.has(r.rgnr as string),
      rgnr: r.rgnr as string, jahr: Number(r.jahr), betrag: Number(r.betrag), datum: r.datum as string | null, bezahlt: r.bezahlt as string | null,
      status: RG_STATUS[r.status as string] ?? 'offen', dokument: r.status !== '1' && !!r.doknr && plAktiv(v),
      aktuell: !['4', '6'].includes(r.status as string), entwurf: r.status === '1',
      // online bezahlbar (Online-Zahlung): gestellt, offen, nicht im Lastschrifteinzug
      online_offen: ['2', '3', '5'].includes(r.status as string) && !r.laufid && Number(r.offen) > 0 ? Math.round(Number(r.offen) * 100) / 100 : null,
    }));
    // die aktuelle(n) Rechnung(en) mit allen Positionen als Baum – auch die noch nicht versendete, zu der es noch kein Dokument gibt
    return {
      rechnungen: await Promise.all(liste.map(async (r) => (r.aktuell ? { ...r, baum: rechnungsBaum(await positionenLesen(DB, r.rgnr)) } : r))),
    };
  });
  /** Rechnung als PDF aus Paperless (jüngste Fassung) – nur eigene Rechnungen */
  app.get('/platz/rechnungen/:rgnr/pdf', buchen, async (req, reply) => {
    const { rgnr } = z.object({ rgnr: z.string().max(30) }).parse(req.params);
    const [r] = await meineRechnungen(await ich(req), rgnr);
    if (!r) throw new BusinessError('Rechnung nicht gefunden.', 404);
    const v = await vereinLesen();
    if (!r.doknr || !plAktiv(v)) {
      // ohne abgelegtes Dokument (z. B. Hinweis „überfällige Rechnung“ bei der Vorkasse): gestellte Rechnung frisch erzeugen
      if (r.status === '1') throw new BusinessError('Die Rechnung ist noch nicht gestellt – das Dokument folgt mit dem Versand.', 404);
      const { pdf } = await rechnungPdfErzeugen(DB, v, rgnr);
      return reply.type('application/pdf').header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(`Rechnung_${rgnr}.pdf`)}`).send(pdf);
    }
    const pl = paperless(v);
    const d = await pl.download(await pl.neuesteVersion(Number(r.doknr)));
    return reply.type(d.contentType).header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(`Rechnung_${rgnr}.pdf`)}`).send(d.data);
  });

  // ---- Abo-Bewerbung (#11): Bestätigung, Warteliste, Angebot – ändert nie eine Buchung; das Abo entsteht erst mit der Freigabe.
  // Seit 20.12.2026: laufende Saison und Folgesaison parallel; die Folgesaison legt das Portal selbst an (einmal, mit Änderungsprotokoll).
  const folgeAnlegen = async (req: FastifyRequest) => {
    const { laufende, folge } = await saisonenLesen(DB);
    if (laufende && !folge) await change(req, (tx) => folgeSicherstellen(tx), { action: 'ABO_FOLGESAISON' });
  };
  const saisonQuery = z.object({ saison: z.coerce.number().int().positive().nullish() });
  app.get('/platz/abowunsch', buchen, async (req) => {
    await folgeAnlegen(req);
    return rasterLesen(DB, await ich(req), saisonQuery.parse(req.query ?? {}).saison);
  });
  app.post('/platz/abowunsch', buchen, async (req) => {
    const i = await ich(req);
    const e = z.object({ platz_id: z.coerce.number().int().positive(), wochentag: z.coerce.number().int().min(1).max(7), von: uhr, bis: uhr, saison_id: z.coerce.number().int().positive().nullish() }).parse(req.body);
    await hallenSperrePruefen(i, e.platz_id);
    return { text: await change(req, (tx) => bewerben(tx, i, e), { action: 'ABO_BEWERBUNG', reason: `${e.wochentag} ${e.von}–${e.bis}` }) };
  });
  app.post('/platz/abowunsch/:id/:aktion', buchen, async (req) => {
    const i = await ich(req);
    const p = z.object({ id: z.coerce.number().int().positive(), aktion: z.enum(['bestaetigen', 'abgeben', 'zurueckziehen', 'annehmen', 'ablehnen', 'teilen']) }).parse(req.params);
    const teil = p.aktion === 'teilen' ? z.object({ von: uhr, bis: uhr }).parse(req.body) : undefined;
    // Abo bestätigen bzw. ein Angebot annehmen bucht Hallenstunden für die Saison – Abgeben und Zurückziehen bleiben möglich
    if (p.aktion === 'bestaetigen' || p.aktion === 'annehmen' || p.aktion === 'teilen') await hallenSperrePruefen(i, null);
    return { text: await change(req, (tx) => aktion(tx, i, p.id, p.aktion, teil), { action: `ABO_${p.aktion.toUpperCase()}`, reason: String(p.id) }) };
  });
  const saison = z.object({
    name: z.string().trim().min(1, 'Bitte einen Namen für die Saison angeben.').max(60), von: datum, bis: datum, bestaetigen_bis: datum, nachruecken_ab: datum,
    annahme_tage: z.coerce.number().int().min(1).max(60).default(7),
    mail_pause_bis: datum.nullish().or(z.literal('').transform(() => null)),
    start_am: datum.nullish().or(z.literal('').transform(() => null)),
  });
  app.get('/platz/admin/abosaison', admin, async (req) => {
    await folgeAnlegen(req);
    return verwaltungLesen(DB, saisonQuery.parse(req.query ?? {}).saison);
  });
  /** Saisonplan: Wochenraster mit Namen, Stand und Warteliste je Stunde */
  app.get('/platz/admin/aboplan', admin, async (req) => {
    await folgeAnlegen(req);
    return planLesen(DB, saisonQuery.parse(req.query ?? {}).saison);
  });
  /** Saisonplan: Verlauf einer Stunde (Einträge und Abrechnung des Abos) */
  app.get('/platz/admin/aboplan/verlauf', admin, async (req) => {
    const q = z.object({ ids: z.string().max(400).default(''), bids: z.string().max(400).default('') }).parse(req.query ?? {});
    const ids = q.ids.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
    const bids = q.bids.split(',').map((x) => x.trim()).filter(Boolean);
    return { verlauf: await verlaufLesen(DB, ids, bids) };
  });
  /** Feld „Abrechnung“ (als Serie / je Termin) – am Eintrag, am gebuchten Abo oder für die Verlängerung des laufenden Abos */
  app.put('/platz/admin/aboplan/abrechnung', admin, async (req) => {
    const e = z.object({
      ziel: z.discriminatedUnion('art', [z.object({ art: z.literal('wunsch'), id: z.coerce.number().int().positive() }),
        z.object({ art: z.enum(['abo', 'folge']), bid: z.string().min(1).max(40) })]),
      einzel: z.boolean(),
    }).parse(req.body);
    return { text: await change(req, (tx) => abrechnungAendern(tx, e.ziel, e.einzel), { action: 'ABO_ABRECHNUNG', reason: e.einzel ? 'je Termin' : 'als Serie' }) };
  });
  /** stille Reservierung bestätigen (Abo anlegen) oder ablehnen – jeweils mit E-Mail an das Mitglied */
  app.post('/platz/admin/abowunsch/:id/reservierung', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const e = z.object({ ja: z.boolean(), mail: z.boolean().default(true) }).parse(req.body);
    return { text: await change(req, (tx) => reservierungEntscheiden(tx, id, e.ja, e.mail), { action: e.ja ? 'ABO_RESERVIERUNG_JA' : 'ABO_RESERVIERUNG_NEIN', reason: String(id) }) };
  });
  app.post('/platz/admin/abosaison', admin, async (req) => {
    const e = saison.extend({ vorjahr_von: datum.nullish(), vorjahr_bis: datum.nullish(), mail: z.boolean().default(false) }).parse(req.body);
    return { text: await change(req, (tx) => saisonEroeffnen(tx, e), { action: 'ABO_SAISON', reason: e.name }) };
  });
  app.put('/platz/admin/abosaison/:id', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const e = saison.parse(req.body);
    return { text: await change(req, (tx) => saisonAendern(tx, id, e), { action: 'ABO_SAISON', reason: e.name }) };
  });
  /** Bestätigungsphase der Folgesaison sofort starten (sonst automatisch am eingestellten Tag) */
  app.post('/platz/admin/abosaison/:id/starten', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const { mail } = z.object({ mail: z.boolean().default(false) }).parse(req.body ?? {});
    return { text: await change(req, (tx) => bestaetigungStarten(tx, id, mail), { action: 'ABO_SAISON_START', reason: String(id) }) };
  });
  /** fällige Schritte sofort ausführen (läuft sonst stündlich als Job „tco.platz.abolauf“, ../jobs.ts) */
  app.post('/platz/admin/abosaison/lauf', admin, async (req) => {
    const o = z.object({ mail: z.boolean().default(false) }).parse(req.body ?? {});
    const r = await change(req, (tx) => aboLauf(tx, undefined, { mail: o.mail, manuell: true }), { action: 'ABO_LAUF' });
    return { ...r, text: `${r.gestartet ? `Bestätigungsphase gestartet, ` : ''}${r.erinnert} erinnert, ${r.verfallen} verfallen, ${r.angeboten} angeboten${o.mail ? '' : ' – ohne E-Mail'}.` };
  });
  /** Übernahme der Vorjahres-Abos abschließen bzw. zurücknehmen – nur Stände, keine Buchung, kein Storno, keine E-Mail */
  app.post('/platz/admin/abosaison/uebernahme', admin, async (req) => {
    const { aktion, saison_id } = z.object({ aktion: z.enum(['abschliessen', 'zuruecknehmen']), saison_id: z.coerce.number().int().positive().nullish() }).parse(req.body ?? {});
    return { text: await change(req, (tx) => (aktion === 'abschliessen' ? uebernahmeAbschliessen(tx, saison_id) : uebernahmeZuruecknehmen(tx, saison_id)),
      { action: aktion === 'abschliessen' ? 'ABO_UEBERNAHME_ABSCHLUSS' : 'ABO_UEBERNAHME_ZURUECK' }) };
  });
  app.post('/platz/admin/abowunsch/freigeben', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.body);
    return { text: await change(req, (tx) => freigeben(tx, id), { action: 'PLATZ_ABO', reason: `Abo-Wunsch ${id}` }) };
  });
  /** Freigabe zurücknehmen: Abo stornieren, Eintrag wieder reservieren oder löschen (nur vor Beginn, nichts abgerechnet) */
  app.post('/platz/admin/abowunsch/:id/zuruecknehmen', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const e = z.object({ ziel: z.enum(['RESERVIERT', 'LOESCHEN']), mail: z.boolean().default(false), grund: z.string().trim().max(300).nullish() }).parse(req.body);
    return { text: await change(req, (tx) => freigabeZuruecknehmen(tx, id, e.ziel, e.mail, e.grund), { action: e.ziel === 'RESERVIERT' ? 'ABO_FREIGABE_RESERVIERT' : 'ABO_FREIGABE_GELOESCHT', reason: e.grund ? `${id}: ${e.grund}` : String(id) }) };
  });
  app.post('/platz/admin/abowunsch/abweisen', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.body);
    return { text: await change(req, (tx) => abweisen(tx, id), { action: 'ABO_ABGELEHNT', reason: String(id) }) };
  });
  /** aus der Warteliste anbieten – auch an einen Späteren (Verein überspringt die Reihenfolge, Grund Pflicht) */
  app.post('/platz/admin/abowunsch/anbieten', admin, async (req) => {
    const e = z.object({ id: z.coerce.number().int().positive(), grund: z.string().trim().max(300).nullish(), mail: z.boolean().default(true) }).parse(req.body);
    const wer = req.user!.displayName || req.user!.username;
    return { text: await change(req, (tx) => anbieten(tx, wer, e.id, e.grund ?? null, e.mail), { action: 'ABO_ANGEBOT_VEREIN', reason: e.grund ?? String(e.id) }) };
  });
  /** für ein Mitglied reservieren bzw. vereinsintern vormerken */
  app.post('/platz/admin/abowunsch/reservieren', admin, async (req) => {
    const e = z.object({
      saison_id: z.coerce.number().int().positive(), platz_id: z.coerce.number().int().positive(), wochentag: z.coerce.number().int().min(1).max(7), von: uhr, bis: uhr,
      art: z.enum(['ANGEBOT', 'ZUSAGE', 'VORMERKEN', 'RESERVIEREN']), adrnr: z.string().trim().max(20).nullish(), bezeichnung: z.string().trim().max(60).nullish(),
      grund: z.string().trim().max(300).nullish(), mail: z.boolean().default(true), einzel: z.boolean().default(false),
    }).parse(req.body);
    const wer = req.user!.displayName || req.user!.username;
    return { text: await change(req, (tx) => vereinReservieren(tx, wer, e), { action: 'ABO_RESERVIERUNG', reason: `${e.art} ${e.wochentag} ${e.von}–${e.bis}${e.grund ? ` · ${e.grund}` : ''}` }) };
  });
  app.post('/platz/admin/abowunsch/mail-erledigt', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive().nullish() }).parse(req.body ?? {});
    return { text: await change(req, (tx) => mailFehlerErledigen(tx, id ?? null), { action: 'ABO_MAIL_ERLEDIGT', reason: id ? String(id) : 'alle' }) };
  });
  // Erinnerung, Verfall, Angebote laufen stündlich als Job „tco.platz.abolauf“ (../jobs.ts, Administration → System → Jobs)

  /** Preis und Regeln vorab prüfen (Buchungsdialog) */
  app.post('/platz/pruefen', buchen, async (req) => {
    const i = await ich(req);
    const e = buchung.extend({ bid: z.string().nullish(), fuer: z.string().max(20).nullish() }).parse(req.body);
    const p = await platzLesen(DB, e.platz_id);
    if (!p.aktiv) throw new BusinessError('Platz nicht gefunden.', 404);
    const von = minuten(e.von);
    const bis = e.bis === '24:00' ? 1440 : minuten(e.bis);
    let fehler = regelnPruefen({ platz: p, datum: e.datum, von, bis }, false);
    // neue Buchung (nicht Ändern einer bestehenden): Buchungssperre aus dem Mahnwesen
    if (!fehler && !e.bid) fehler = await hallenSperre(DB, i, p.id, e.fuer);
    if (!fehler) {
      const b = (await belegungLesen(DB, [p], e.datum, e.datum, req.sitzung, i.benutzerId)).find((x) => (x.reserviert || x.bid !== e.bid) && x.von < bis && x.bis > von);
      if (b) fehler = b.fest ? `Von ${hhmm(b.von)} bis ${hhmm(b.bis)} Uhr: ${b.fest.bezeichnung}.` : b.abo ? `Von ${hhmm(b.von)} bis ${hhmm(b.bis)} Uhr für ein Abo reserviert.` : b.warteliste ? `Von ${hhmm(b.von)} bis ${hhmm(b.bis)} Uhr der Warteliste angeboten.` : b.reserviert ? `Von ${hhmm(b.von)} bis ${hhmm(b.bis)} Uhr wird gerade von jemand anderem gebucht.` : `Von ${hhmm(b.von)} bis ${hhmm(b.bis)} Uhr bereits belegt.`;
    }
    // Trainingskind in einer wegen der Ferien freigegebenen Trainingszeit: 0 €; beim Ändern zählt der Spieler der Buchung
    const [alt] = e.bid ? await DB`select spieler from tco.bookings where bid = ${e.bid} and benutzer_id = ${i.benutzerId}` : [];
    const person = e.bid ? await spielerAdrnr(DB, i, alt?.spieler) : (await buchungsPersonen(DB, i)).find((x) => x.adrnr === (e.fuer || i.adrnr))?.adrnr;
    const jugend = await jugendfreiPruefen(DB, p, e.datum, von, bis, person);
    const preis = jugend.frei ? JUGENDFREI : preisVon(p, e.datum, von, bis, '1', await preiseLesen(DB));
    const hinweis = jugend.teil ? `Für Kinder im Jugendtraining ist an diesem Tag nur ${hhmm(jugend.teil.von)}–${hhmm(jugend.teil.bis)} Uhr frei. Liegt die Buchung ganz in dieser Zeit, kostet sie 0 €.` : null;
    // Vorkasse (#558): nur für eine neue Buchung – maßgeblich ist der Buchende, auch wenn er für jemanden aus der Familie bucht
    // (so legt /platz/buchungen sie auch an). Ohne Pflicht ggf. die Wahl „gleich online bezahlen“ (Einstellung, 27.12.2026).
    const vorkasse = !e.bid ? await vorkassePflicht(DB, i, p, preis.betrag) : null;
    const vorkasse_wahl = !e.bid && !vorkasse ? await vorkasseWahl(DB, p, preis.betrag) : null;
    return { fehler, preis, hinweis, vorkasse, vorkasse_wahl };
  });

  app.post('/platz/buchungen', buchen, async (req) => {
    const i = await ich(req);
    // fuer: Adressnummer eines Familienmitglieds – die Rechnung geht an diese Person bzw. ihren abweichenden Zahler
    // online_zahlen: der Buchende will die Stunde gleich online bezahlen statt auf Rechnung (nur, wenn die Einstellung das anbietet)
    const e = buchung.extend({ fuer: z.string().min(1).max(20).nullish(), online_zahlen: z.boolean().optional() }).parse(req.body);
    await hallenSperrePruefen(i, e.platz_id, e.fuer);
    await vorkasseAufraeumen().catch((x) => req.log.warn({ err: x }, 'Vorkasse: Freigabe'));
    // gerade frei geworden und jemand wartet: die Warteliste geht vor
    await nachruecken({ datum: e.datum, sitzung: req.sitzung }).catch((x) => req.log.warn({ err: x }, 'Warteliste: Nachrücken'));
    const r = await change(req, async (tx) => {
      const b = await einzelAnlegen(tx, i, e);
      // Vorkasse (#558): Erstkunden – die Stunde ist vorläufig reserviert, verbindlich erst mit der Zahlung
      const vorkasse = await vorkasseAnlegen(tx, i, b.bid, !!e.online_zahlen);
      return vorkasse
        ? { ...b, vorkasse, text: `${b.text.replace(/ gebucht/, ' vorläufig reserviert')} Bitte bis ${vorkasse.bis} Uhr bezahlen – sonst wird die Stunde wieder frei.` }
        : { ...b, vorkasse: null };
    }, { action: 'PLATZ_BUCHEN', reason: `${e.datum} ${e.von}–${e.bis}${e.fuer && e.fuer !== i.adrnr ? ` für ${e.fuer}` : ''}` });
    // von einem Angebot der Warteliste nur einen Teil gebucht: der Rest geht an den Nächsten
    still(() => freiPruefen(DB, { datum: e.datum, sitzung: req.sitzung }));
    // erst nach der Zahlung verbindlich: Bestätigung, Hallenwart-Nachricht und Schlüssel-Hinweis folgen nicht jetzt
    if (r.vorkasse) {
      // Nachricht „vorläufig reserviert – bitte bis … bezahlen“ (falls die Bezahlseite geschlossen wird)
      still(() => reserviertMelden(DB, r.bid));
      return r;
    }
    // Halle verschlossen (#11): ohne Hallenschlüssel am Tag den Hinweis an die Bestätigung hängen
    const [pl] = await DB`select art from tco.plaetze where id = ${e.platz_id}`;
    if (pl?.art === 'HALLE' && !(await hatSchluessel(DB, i.adrnr, e.datum))) {
      // … und der Hallenwart erfährt es sofort aufs Handy (nicht der Buchende selbst, falls er das Recht hat)
      pushStill(() => pushAnRecht(P_PLATZ.verwalten, PUSH.aufsperren, aufsperrenNachricht(i.name, e.datum, e.von, e.bis), req.user?.id));
      still(() => buchungBestaetigen(DB, { bid: r.bid, datum: e.datum }, 'neu'));
      return { ...r, hinweis: HALLE_HINWEIS };
    }
    still(() => buchungBestaetigen(DB, { bid: r.bid, datum: e.datum }, 'neu'));
    return r;
  });

  app.put('/platz/buchungen/:bid', buchen, async (req) => {
    const i = await ich(req);
    const { bid } = z.object({ bid: z.string().min(1) }).parse(req.params);
    const e = buchung.parse(req.body);
    await aendernPruefen(DB, bid);
    await nachruecken({ datum: e.datum, sitzung: req.sitzung }).catch((x) => req.log.warn({ err: x }, 'Warteliste: Nachrücken'));
    const text = await change(req, (tx) => einzelAendern(tx, i, bid, e), { action: 'PLATZ_AENDERN', reason: bid });
    still(() => buchungBestaetigen(DB, { bid, datum: e.datum }, 'geaendert'));
    return { text };
  });

  app.delete('/platz/buchungen/:bid', buchen, async (req) => {
    const i = await ich(req);
    const { bid } = z.object({ bid: z.string().min(1) }).parse(req.params);
    const text = await change(req, (tx) => einzelStornieren(tx, i, bid), { action: 'PLATZ_STORNO', reason: bid });
    // offene Vorkasse: laufende Bezahlseite sofort ungültig machen (sonst zahlt jemand für eine stornierte Stunde)
    await buchungZahlungAbbrechen(bid).catch((e) => req.log.warn({ err: e }, 'Vorkasse: Bezahlseite beenden'));
    still(() => buchungBestaetigen(DB, { bid }, 'storniert'));
    return { text };
  });

  /** #83: einzelnen Termin eines eigenen Abos mit Einzelabrechnung stornieren (Abo bleibt) */
  app.delete('/platz/buchungen/:bid/termine/:datum', buchen, async (req) => {
    const i = await ich(req);
    const { bid, datum } = z.object({ bid: z.string().min(1), datum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.params);
    const text = await change(req, (tx) => aboTerminStornieren(tx, i, bid, datum), { action: 'PLATZ_STORNO', reason: `Abo ${bid} ${datum}` });
    still(() => buchungBestaetigen(DB, { bid, datum }, 'storniert'));
    return { text };
  });

  // ------------------------------------------------------------------ Platz buchen für Admin/Hallenwart (#11)
  const verwalten = { preHandler: requireAuth(P_PLATZ.verwalten) };
  /** Mitglieder zur Auswahl „Buchung für …“ */
  app.get('/platz/verwalten/mitglieder', verwalten, async () => (await benutzerListe(DB)).mitglieder);
  /**
   * Einzelbuchung für ein Mitglied oder vereinsintern (ohne Rechnung) – wie die Serienbuchung „einmalig“; dazu Training,
   * Schnuppertraining, Sperrzeit oder Veranstaltung für einen Termin. Aus „Platz buchen“ (tco.platzbuchung:verwalten) und
   * aus der Belegung der Platzverwaltung (tco.platz:admin).
   */
  const fuerBuchen = (req: FastifyRequest) => {
    const e = buchung.extend({ adrnr: z.string().min(1).nullish(), intern: z.string().trim().max(60).nullish() }).parse(req.body);
    if (!e.adrnr && !e.intern) throw new BusinessError('Bitte ein Mitglied wählen oder einen Namen (vereinsintern) angeben.');
    return change(req, (tx) => serieBuchen(tx, {
      ab: e.datum, von: e.von, bis: e.bis, rhythmus: 'EINMALIG', anzahl: 1, plaetze: [e.platz_id],
      adrnr: e.adrnr ?? null, intern: e.adrnr ? null : e.intern ?? null, text: e.text ?? null, ueberspringen: false,
    }), { action: 'PLATZ_BUCHEN', reason: `${e.datum} ${e.von}–${e.bis} für ${e.adrnr ?? e.intern}` });
  };
  const festEintragen = (req: FastifyRequest) => {
    const e = buchung.extend({
      art: z.enum(['TRAINING', 'SCHNUPPER', 'SPERRE', 'VERANSTALTUNG']),
      bezeichnung: z.string().trim().min(1, 'Bitte eine Bezeichnung angeben.').max(80),
    }).parse(req.body);
    return change(req, async (tx) => {
      const p = await platzLesen(tx, e.platz_id);
      const von = minuten(e.von);
      const bis = e.bis === '24:00' ? 1440 : minuten(e.bis);
      if (bis <= von) throw new BusinessError('Die Endzeit liegt vor der Startzeit.');
      const b = (await belegungLesen(tx, [p], e.datum, e.datum)).find((x) => x.von < bis && x.bis > von);
      if (b) {
        throw new BusinessError(`${p.name} ist am ${e.datum.split('-').reverse().join('.')} von ${hhmm(b.von)} bis ${hhmm(b.bis)} Uhr bereits belegt`
          + `${b.fest ? ` („${b.fest.bezeichnung}“)` : b.reserviert ? ' (wird gerade gebucht)' : ` (${b.kunde || 'Buchung'})`}.`);
      }
      const wt = String(((new Date(`${e.datum}T12:00:00Z`).getUTCDay() + 6) % 7) + 1);
      return festeSpeichern(tx, null, {
        bezeichnung: e.bezeichnung, art: e.art, plaetze: [p.id], wochentage: wt, datum_von: e.datum, datum_bis: e.datum,
        zeit_von: e.von, zeit_bis: e.bis, hinweis: e.text?.trim() || null, aktiv: true,
      });
    }, { action: 'PLATZBELEGUNG' });
  };
  app.post('/platz/verwalten/buchung', verwalten, async (req) => fuerBuchen(req));
  app.post('/platz/verwalten/belegung', verwalten, async (req) => festEintragen(req));
  // Plätze sperren (Regen, Platzpflege): Sperrzeit eintragen, Buchungen stornieren, Buchende benachrichtigen (sperre.ts)
  const sperreEingabe = z.object({
    plaetze: z.array(z.coerce.number().int().positive()).min(1).max(50), datum_von: datum, datum_bis: datum,
    von: z.string().regex(/^\d{2}:\d{2}$/), bis: z.string().regex(/^\d{2}:\d{2}$/), grund: z.string().trim().max(200),
  });
  const sperreAusfuehren = async (req: FastifyRequest) => {
    const e = sperreEingabe.parse(req.body);
    const r = await change(req, (tx) => platzSperren(tx, e), { action: 'PLATZ_SPERRE', reason: `${e.datum_von}–${e.datum_bis} ${e.von}–${e.bis}: ${e.grund}` });
    still(() => absageMelden(DB, r.storniert, { grund: e.grund }));
    return { text: r.text, storniert: r.storniert.length };
  };
  app.post('/platz/verwalten/sperre/vorschau', verwalten, async (req) => sperreVorschau(DB, sperreEingabe.parse(req.body)));
  app.post('/platz/verwalten/sperre', verwalten, async (req) => sperreAusfuehren(req));
  app.post('/platz/admin/sperre/vorschau', admin, async (req) => sperreVorschau(DB, sperreEingabe.parse(req.body)));
  app.post('/platz/admin/sperre', admin, async (req) => sperreAusfuehren(req));
  // Platzverwaltung → Belegung: freie Zeit anklicken und direkt eintragen (#11)
  app.post('/platz/admin/buchung', admin, async (req) => fuerBuchen(req));
  app.post('/platz/admin/belegung', admin, async (req) => festEintragen(req));
  // Platzverwaltung → Belegung: Termin ändern bzw. kopieren (#11)
  const zielTermin = buchung.extend({ alt_datum: datum });
  app.put('/platz/admin/buchung/:bid', admin, async (req) => {
    const { bid } = z.object({ bid: z.string().min(1) }).parse(req.params);
    const e = zielTermin.parse(req.body);
    const text = await change(req, (tx) => verwaltungAendern(tx, bid, e.alt_datum, e), { action: 'PLATZ_AENDERN', reason: `${bid} ${e.alt_datum} → ${e.datum} ${e.von}–${e.bis}` });
    still(() => absageMelden(DB, [{ bid, datum: e.datum }], { verlegt: true }));
    return { text };
  });
  app.post('/platz/admin/buchung/:bid/kopie', admin, async (req) => {
    const { bid } = z.object({ bid: z.string().min(1) }).parse(req.params);
    const e = zielTermin.parse(req.body);
    return change(req, (tx) => verwaltungKopieren(tx, bid, e.alt_datum, e), { action: 'PLATZ_BUCHEN', reason: `Kopie ${bid} ${e.alt_datum} → ${e.datum} ${e.von}–${e.bis}` });
  });
  /** feste Belegung eines einzelnen Tages ändern (wiederkehrende unter „Feste Zeiten“) */
  app.put('/platz/admin/belegung/:id', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const e = buchung.extend({
      art: z.enum(['TRAINING', 'SCHNUPPER', 'SPERRE', 'VERANSTALTUNG']),
      bezeichnung: z.string().trim().min(1, 'Bitte eine Bezeichnung angeben.').max(80),
    }).parse(req.body);
    return change(req, async (tx) => {
      const [alt] = (await festeLesen(tx)).filter((f) => f.id === id);
      if (!alt) throw new BusinessError('Belegung nicht gefunden.', 404);
      if (alt.datum_von !== alt.datum_bis || alt.plaetze.length !== 1) {
        throw new BusinessError(`„${alt.bezeichnung}“ ist wiederkehrend bzw. für mehrere Plätze – bitte unter „Feste Zeiten“ ändern (kopieren geht).`);
      }
      const p = await platzLesen(tx, e.platz_id);
      const von = minuten(e.von);
      const bis = e.bis === '24:00' ? 1440 : minuten(e.bis);
      if (bis <= von) throw new BusinessError('Die Endzeit liegt vor der Startzeit.');
      const b = (await belegungLesen(tx, [p], e.datum, e.datum)).find((x) => x.fest?.id !== id && x.von < bis && x.bis > von);
      if (b) {
        throw new BusinessError(`${p.name} ist am ${e.datum.split('-').reverse().join('.')} von ${hhmm(b.von)} bis ${hhmm(b.bis)} Uhr bereits belegt`
          + `${b.fest ? ` („${b.fest.bezeichnung}“)` : b.reserviert ? ' (wird gerade gebucht)' : ` (${b.kunde || 'Buchung'})`}.`);
      }
      const wt = String(((new Date(`${e.datum}T12:00:00Z`).getUTCDay() + 6) % 7) + 1);
      const r = await festeSpeichern(tx, id, {
        bezeichnung: e.bezeichnung, art: e.art, plaetze: [p.id], wochentage: wt, datum_von: e.datum, datum_bis: e.datum,
        zeit_von: e.von, zeit_bis: e.bis, hinweis: e.text?.trim() || null, aktiv: alt.aktiv,
      });
      return { ...r, text: `„${e.bezeichnung}“ geändert: ${p.name} am ${e.datum.split('-').reverse().join('.')} von ${e.von} bis ${e.bis} Uhr.` };
    }, { action: 'PLATZBELEGUNG', reason: String(id) });
  });

  // ------------------------------------------------------------------ Platzverwaltung
  app.get('/platz/admin/plaetze', admin, async () => ({ plaetze: await plaetzeLesen(DB), arten: ARTEN }));

  app.post('/platz/admin/plaetze', admin, async (req) => {
    const p = platz.parse(req.body);
    const id = await change(req, (tx) => platzSpeichern(tx, null, p), { action: 'PLATZ_ANLEGEN', reason: p.name });
    return { id, text: `Platz „${p.name}“ angelegt.` };
  });

  app.put('/platz/admin/plaetze/:id', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const p = platz.parse(req.body);
    await change(req, (tx) => platzSpeichern(tx, id, p), { action: 'PLATZ_AENDERN', reason: p.name });
    return { id, text: `Platz „${p.name}“ gespeichert.` };
  });

  /** Massenänderung (auch Einzelfeld direkt aus der Tabelle, z. B. Raster) */
  app.put('/platz/admin/plaetze-massen', admin, async (req) => {
    const e = z.object({
      ids: z.array(z.coerce.number().int().positive()).min(1, 'Bitte mindestens einen Platz wählen.'),
      felder: teilweise(platz.omit({ name: true, aliase: true, sort: true })),
    }).parse(req.body);
    return { text: await change(req, (tx) => massenAendern(tx, e.ids, e.felder), { action: 'PLATZ_MASSEN', reason: Object.keys(e.felder).join(',') }) };
  });

  app.delete('/platz/admin/plaetze/:id', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    await change(req, (tx) => platzLoeschen(tx, id), { action: 'PLATZ_LOESCHEN' });
    return { text: 'Platz gelöscht.' };
  });

  // ------------------------------------------------------------------ Feste Belegungen (Jugendtraining, Sperrzeiten)
  const fest = z.object({
    bezeichnung: z.string().max(80), art: z.enum(['TRAINING', 'SCHNUPPER', 'SPERRE', 'VERANSTALTUNG']),
    plaetze: z.array(z.coerce.number().int().positive()).default([]),
    wochentage: z.string().regex(/^[1-7]{1,7}$/, 'Bitte mindestens einen Wochentag wählen.'),
    datum_von: datum, datum_bis: datum, zeit_von: uhr, zeit_bis: uhr, hinweis: z.string().max(300).nullish().transform((x) => x ?? null),
    aktiv: z.boolean().default(true),
  });
  app.get('/platz/admin/feste', admin, async () => ({ liste: await festeLesen(DB), arten: BELEGUNG_ARTEN, trainer: (await trainerLesen(DB)).map((t) => ({ adrnr: t.adrnr, name: t.name })) }));
  app.post('/platz/admin/feste', admin, async (req) => change(req, (tx) => festeSpeichern(tx, null, fest.parse(req.body)), { action: 'PLATZBELEGUNG' }));
  app.put('/platz/admin/feste/:id', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    return change(req, (tx) => festeSpeichern(tx, id, fest.parse(req.body)), { action: 'PLATZBELEGUNG' });
  });
  /** einen Termin einer festen Belegung absagen bzw. wieder gelten lassen – auch nachträglich */
  app.post('/platz/admin/feste/:id/ausfall', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const b = z.object({ platz_id: z.coerce.number().int(), datum, grund: z.string().trim().max(200).nullish(), zuruecknehmen: z.boolean().default(false) }).parse(req.body);
    return { text: await change(req, (tx) => festeAbsagen(tx, id, b.platz_id, b.datum, { grund: b.grund, wer: req.user?.username ?? 'Portal', zuruecknehmen: b.zuruecknehmen }), { action: 'PLATZ_AUSFALL', reason: `${id} ${b.datum}` }) };
  });

  // ------------------------------------------------------------------ Trainingsplaner (planer.ts): Wochenplan je Saison, Training mit Zeiträumen und Trainern
  app.get('/platz/admin/planer', admin, async (req) => {
    const q = z.object({ saison: z.string().regex(/^[WS]\d{4}$/).optional(), art: z.enum(['HALLE', 'FREI']).default('HALLE') }).parse(req.query);
    return planerLesen(DB, q.saison ?? null, q.art);
  });
  const uhrLeer = uhr.nullish().transform((x) => x || null);
  const datumLeer = datum.nullish().transform((x) => x || null);
  const training = z.object({
    ids: z.array(z.coerce.number().int().positive()).max(60).default([]),
    bezeichnung: z.string().trim().min(1, 'Bitte eine Bezeichnung angeben.').max(80), art: z.enum(['TRAINING', 'SCHNUPPER', 'SPERRE', 'VERANSTALTUNG']),
    gruppe: z.string().trim().max(80).nullish().transform((x) => x || null), hinweis: z.string().trim().max(300).nullish().transform((x) => x || null),
    ferien_frei: z.boolean(), status: z.enum(['AKTIV', 'ENTWURF', 'INAKTIV']),
    zeitraeume: z.array(z.object({
      id: z.coerce.number().int().positive().nullish(), datum_von: datum, datum_bis: datum,
      wochentage: z.string().regex(/^[1-7]{1,7}$/, 'Bitte mindestens einen Wochentag wählen.'), zeit_von: uhr, zeit_bis: uhr,
      plaetze: z.array(z.coerce.number().int().positive()).default([]),
      trainer: z.array(z.object({ adrnr: z.string().min(1, 'Bitte einen Trainer wählen.').max(20), datum_von: datumLeer, datum_bis: datumLeer, zeit_von: uhrLeer, zeit_bis: uhrLeer })).max(20).default([]),
    })).min(1, 'Bitte mindestens einen Zeitraum angeben.').max(60),
  });
  /** Vorschau zum Dialog: frei werdende Termine und Überschneidungen – sichert nichts */
  app.post('/platz/admin/planer/pruefen', admin, async (req) => trainingPruefen(DB, training.parse(req.body)));
  /** „Feste Zeit anlegen“: Plätze, Trainer und laufende Saison für den Dialog außerhalb des Wochenplans */
  app.get('/platz/admin/planer/stamm', admin, async () => planerStamm(DB));
  /** „Freie Plätze suchen“: Vorschläge für n Plätze, die im Zeitraum frei sind – sichert nichts */
  app.post('/platz/admin/planer/freie-plaetze', admin, async (req) => freiePlaetzeSuchen(DB, z.object({
    ids: z.array(z.coerce.number().int().positive()).max(60).default([]),
    zeitraum: z.object({ datum_von: datum, datum_bis: datum, wochentage: z.string().regex(/^[1-7]{1,7}$/, 'Bitte mindestens einen Wochentag wählen.'), zeit_von: uhr, zeit_bis: uhr }),
    ferien_frei: z.boolean().default(false), art: z.enum(['HALLE', 'FREI']).nullish().transform((x) => x ?? null), anzahl: z.coerce.number().int().min(1).max(20),
    nur: z.array(datum).max(60).nullish(),
  }).parse(req.body)));
  app.post('/platz/admin/planer/training', admin, async (req) => {
    const e = training.parse(req.body);
    return change(req, (tx) => trainingSpeichern(tx, e), { action: 'PLATZBELEGUNG', reason: e.bezeichnung });
  });
  app.post('/platz/admin/planer/training/loeschen', admin, async (req) => {
    const { ids } = z.object({ ids: z.array(z.coerce.number().int().positive()).min(1).max(60) }).parse(req.body);
    return { text: await change(req, (tx) => trainingLoeschen(tx, ids), { action: 'PLATZBELEGUNG' }) };
  });
  const saisonArt = z.object({ saison: z.string().regex(/^[WS]\d{4}$/), art: z.enum(['HALLE', 'FREI']) });
  /** „Einzelbuchungen zeigen“: die Termine einer Woche zusätzlich zum Plan */
  app.get('/platz/admin/planer/woche', admin, async (req) => {
    const q = saisonArt.extend({ montag: datum }).parse(req.query);
    return planerWoche(DB, q.saison, q.art, q.montag);
  });
  /** Ins Folgejahr weiterrollen: `saison` ist die neue Saison, Vorlage die gleiche ein Jahr davor. Serien nur mit dem Recht „Serie buchen“ */
  const ohneFerien = z.enum(['0', '1']).default('0').transform((x) => x === '1');
  app.get('/platz/admin/planer/weiterrollen', admin, async (req) => {
    const q = saisonArt.extend({ ferien_auslassen: ohneFerien }).parse(req.query);
    return weiterrollenVorschau(DB, q.saison, q.art, { ferienAuslassen: q.ferien_auslassen, mitSerien: can(req, P_PLATZ.serie) });
  });
  app.post('/platz/admin/planer/weiterrollen', admin, async (req) => {
    const e = saisonArt.extend({
      trainings: z.array(z.string().regex(/^[tb]\d+$/)).max(200).default([]), serien: z.array(z.string().min(1).max(40)).max(200).default([]), ferien_auslassen: z.boolean().default(false),
    }).parse(req.body);
    if (e.serien.length && !can(req, P_PLATZ.serie)) throw new BusinessError('Für Serien fehlt dir das Recht „Serie buchen“.', 403);
    return { text: await change(req, (tx) => weiterrollen(tx, e.saison, e.art, e), { action: 'PLATZBELEGUNG', reason: `Weiterrollen → ${e.saison}` }) };
  });
  app.post('/platz/admin/planer/veroeffentlichen', admin, async (req) => {
    const e = saisonArt.parse(req.body);
    return { text: await change(req, (tx) => entwuerfeVeroeffentlichen(tx, e.saison, e.art), { action: 'PLATZBELEGUNG', reason: `Entwürfe ${e.saison}` }) };
  });
  /** Ferienfreigabe einrichten: Schalter setzen und doppelte alte Abos „Jugendtraining“ beenden (ohne Nachrichten – vereinsintern) */
  app.post('/platz/admin/planer/ferienfreigabe', admin, async (req) => {
    const e = z.object({ belegungen: z.array(z.coerce.number().int().positive()).max(200).default([]), abos: z.array(z.string().min(1).max(40)).max(100).default([]) }).parse(req.body);
    return { text: await change(req, (tx) => ferienfreigabeEinrichten(tx, e), { action: 'PLATZBELEGUNG', reason: 'Ferienfreigabe' }) };
  });

  app.delete('/platz/admin/feste/:id', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    return { text: await change(req, (tx) => festeLoeschen(tx, id), { action: 'PLATZBELEGUNG' }) };
  });

  app.get('/platz/admin/tag', admin, async (req) => {
    const q = z.object({ datum }).parse(req.query);
    return { datum: q.datum, plaetze: await tagLesen(DB, q.datum, 'admin', req.sitzung) };
  });

  /** Details eines Termins (Doppelklick in der Belegung) */
  app.get('/platz/admin/buchung/:bid', admin, async (req) => {
    const { bid } = z.object({ bid: z.string().min(1).max(40) }).parse(req.params);
    const q = z.object({ datum }).parse(req.query);
    return buchungDetails(DB, bid, q.datum);
  });

  app.post('/platz/admin/storno', admin, async (req) => {
    const e = z.object({ bid: z.string().min(1), datum, grund: z.string().trim().max(500).nullish() }).parse(req.body);
    const text = await change(req, (tx) => verwaltungStornieren(tx, e.bid, e.datum, e.grund), { action: 'PLATZ_STORNO', reason: e.grund ? `${e.bid}: ${e.grund}` : e.bid });
    still(() => absageMelden(DB, [{ bid: e.bid, datum: e.datum }], { grund: e.grund }));
    return { text };
  });

  app.get('/platz/admin/abos', admin, async () => abosLesen(DB));

  app.post('/platz/admin/abos/vorschau', admin, async (req) => aboVorschau(DB, abo.parse(req.body)));

  app.post('/platz/admin/abos', admin, async (req) => {
    const e = abo.extend({ ueberspringen: z.boolean().default(false) }).parse(req.body);
    return change(req, (tx) => aboAnlegen(tx, e, e.ueberspringen), { action: 'PLATZ_ABO', reason: `${e.adrnr} ${e.ab}–${e.bis_datum}` });
  });

  app.post('/platz/admin/abos/:bid/beenden', admin, async (req) => {
    const { bid } = z.object({ bid: z.string().min(1) }).parse(req.params);
    const { ab, grund } = z.object({ ab: datum.default(() => addTage(jetzt().datum, 1)), grund: z.string().trim().max(500).nullish() }).parse(req.body ?? {});
    const keys = (await DB`select bid, datum::text as datum from tco.bookings where bid = ${bid} and status = '3' and datum >= ${ab}`) as unknown as { bid: string; datum: string }[];
    const text = await change(req, (tx) => aboBeenden(tx, bid, ab, grund), { action: 'PLATZ_ABO_ENDE', reason: grund ? `${bid}: ${grund}` : bid });
    still(() => absageMelden(DB, keys, { grund }));
    return { text };
  });

  /** Abos → „Termine“: Termine einer Serie und einzelnen Termin stornieren (Recht tco.platz:abotermine, Funktion tco.platz.abotermine) */
  app.get('/platz/admin/abos/:bid/termine', aboTermine, async (req) => {
    const { bid } = z.object({ bid: z.string().min(1).max(40) }).parse(req.params);
    const d = await aboTermineLesen(DB, bid);
    // Feld „Abrechnung“: nur für die Folgesaison, solange nichts abgerechnet ist (sonst der Grund der Sperre)
    const a = (await aboStaende(DB, [bid])).get(bid);
    const abrechnung_sperre = a ? abrechnungGesperrt(a, (await saisonenLesen(DB, jetzt().datum)).laufende?.bis ?? null) : 'Kein aktiver Abo-Termin.';
    return { ...d, abrechnung_sperre };
  });
  app.put('/platz/admin/abos/:bid/abrechnung', admin, async (req) => {
    const { bid } = z.object({ bid: z.string().min(1).max(40) }).parse(req.params);
    const { einzel } = z.object({ einzel: z.boolean() }).parse(req.body);
    const laufendeBis = (await saisonenLesen(DB, jetzt().datum)).laufende?.bis ?? null;
    return { text: await change(req, (tx) => aboAbrechnungSetzen(tx, bid, einzel, laufendeBis), { action: 'ABO_ABRECHNUNG', reason: bid }) };
  });

  app.post('/platz/admin/abos/:bid/termine/storno', aboTermine, async (req) => {
    const { bid } = z.object({ bid: z.string().min(1).max(40) }).parse(req.params);
    const e = z.object({ datum, grund: z.string().trim().max(500).nullish() }).parse(req.body);
    const text = await change(req, (tx) => aboTerminVerwaltungStornieren(tx, bid, e.datum, e.grund),
      { action: 'PLATZ_STORNO', reason: `Abo ${bid} ${e.datum}${e.grund ? `: ${e.grund}` : ''}` });
    still(() => absageMelden(DB, [{ bid, datum: e.datum }], { grund: e.grund }));
    return { text };
  });

  app.get('/platz/admin/benutzer', admin, async () => benutzerListe(DB));

  // ------------------------------------------------------------------ Benachrichtigungen (Einstellungen → TC Oberthal)
  app.get('/platz/admin/benachrichtigung', admin, async () => ({ cfg: await benachrichtigungLesen(DB), kanaele: KANAELE }));
  app.put('/platz/admin/benachrichtigung', admin, async (req) => {
    const c = benachrichtigungSchema.parse(req.body);
    return { text: await change(req, (tx) => benachrichtigungSichern(tx, c), { action: 'PLATZ_CFG' }) };
  });

  // ------------------------------------------------------------------ Serienbuchung (Hallenwart)
  const serie = { preHandler: requireAuth(P_PLATZ.serie) };
  app.get('/platz/serie/stamm', serie, async () => {
    const plaetze = (await plaetzeLesen(DB, true)).map((p) => ({ id: p.id, name: p.name, art: p.art, raster: p.raster, zeit_von: p.zeit_von, zeit_bis: p.zeit_bis, abrechnen: p.abrechnen }));
    const { mitglieder } = await benutzerListe(DB);
    return { plaetze, mitglieder, gruppen: await serienGruppen(DB), rhythmen: RHYTHMEN, heute: jetzt().datum };
  });
  app.post('/platz/serie/pruefen', serie, async (req) => verfuegbarkeit(DB, serieAnfrage.parse(req.body)));
  app.post('/platz/serie', serie, async (req) => {
    const e = serieAnfrage.extend({
      plaetze: z.array(z.coerce.number().int().positive()).min(1, 'Bitte mindestens einen Platz wählen.'),
      adrnr: z.string().nullish(), intern: z.string().max(60).nullish(), gruppe_id: z.coerce.number().int().positive().nullish(),
      text: z.string().max(200).nullish(),
      ueberspringen: z.boolean().default(false),
      einzel: z.boolean().default(false),
    }).parse(req.body);
    const laufendeBis = e.einzel ? (await saisonenLesen(DB, jetzt().datum)).laufende?.bis ?? null : null;
    return change(req, (tx) => serieBuchen(tx, { ...e, laufendeBis }), { action: 'PLATZ_SERIE', reason: `${e.rhythmus} ${e.ab} ${e.von}–${e.bis}` });
  });

  app.put('/platz/admin/benutzer', admin, async (req) => {
    const e = z.object({ benutzer_id: z.string().uuid(), adrnr: z.string().min(1).nullable() }).parse(req.body);
    await change(req, (tx) => benutzerZuordnen(tx, e.benutzer_id, e.adrnr), { action: 'PLATZ_BENUTZER' });
    return { text: e.adrnr ? 'Zuordnung gespeichert.' : 'Zuordnung entfernt.' };
  });
}
