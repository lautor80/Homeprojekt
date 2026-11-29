import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { withChange } from '../../../../server/src/db.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB, plAktiv, vereinLesen } from '../verein.js';
import { druckdatenLesen, unterlagePdf } from '../mitglieder/pdf.js';
import { unterlageAblegen } from '../mitglieder/dokumente.js';
import { mailSenden } from '../kommunikation.js';
import { ANGEBOT_MAIL_VORLAGE, mailtextFuellen, mailtextVorlage } from '../mailtexte.js';
import { bankSchutz } from '../bankdaten.js';
import { antragAblehnen, antragAnlegen, antraegeLesen, antragInfo, MAX_PERSONEN, uebernehmen } from './logik.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import type { Verein } from '../verein.js';
import { ANGEBOT_TAGE, angebotAendern, angebotAnlegen, angebotBankAnzeige, angebotDetail, angebotErneuern, angeboteLesen, angebotKandidaten, angebotOeffnen, angebotZurueckziehen } from './angebot.js';

/**
 * Mitgliedsantrag online (#12): öffentlich /api/m/tco/antrag (Formular /beitritt), Verwaltung unter
 * /api/m/tco/mitgliedsantraege (Prüfen, Ablehnen, Übernehmen). Benachrichtigung des Kassenwarts über den Arbeitsvorrat.
 */
import { pushAnRecht, pushStill } from '../../../../server/src/lib/push.js';
import { PUSH } from '../push.js';
export const P_ANTRAG = { display: 'tco.antraege:display', edit: 'tco.antraege:edit' };

const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const txt = (max: number) => z.string().trim().max(max);
const antragSchema = z.object({
  personen: z.array(z.object({
    anrede: z.enum(['Herr', 'Frau', 'Divers'], { errorMap: () => ({ message: 'Bitte die Anrede wählen.' }) }),
    vorname: txt(60).min(1, 'Bitte den Vornamen angeben.'), nachname: txt(60).min(1, 'Bitte den Nachnamen angeben.'),
    geburtsdatum: datum, email: txt(120).nullish(), telefon: txt(40).nullish(), mobil: txt(40).nullish(),
    art: txt(10).nullish().transform((x) => x || null),
    training: z.array(txt(10).min(1)).max(2, 'Höchstens 2 Trainingseinheiten je Person.').default([]),
  })).min(1).max(MAX_PERSONEN),
  strasse: txt(80), plz: txt(10), ort: txt(60),
  email: txt(120), telefon: txt(40).nullish(),
  erziehungsberechtigt: txt(120).nullish(),
  eintritt: datum,
  satzung: z.boolean(), datenschutz: z.boolean(), bildrechte: z.boolean().default(false),
  kuendigung: z.boolean().default(false),
  bemerkung: txt(1000).nullish(),
  /** Beitrittslink aus dem Schnuppertraining (#86) */
  schnupper: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/).nullish(),
  /** Vertragsangebot (#12): Link-Schlüssel */
  angebot: z.string().regex(/^[A-Za-z0-9_-]{30,64}$/).nullish(),
  bank: z.object({
    kontoinhaber: txt(120).default(''), iban: txt(40).default(''), bic: txt(15).nullish(), bank: txt(80).nullish(), sepa: z.boolean(),
    /** Vertragsangebot: hinterlegte Bankverbindung verwenden */
    ausAngebot: z.boolean().default(false),
  }),
  /** Honigtopf gegen Bots – muss leer bleiben */
  website: z.string().max(200).optional(),
});

const versuche = new Map<string, { n: number; bis: number }>();
function limit(ip: string, max: number) {
  const jetzt = Date.now();
  const v = versuche.get(ip);
  const cur = v && v.bis > jetzt ? v : { n: 0, bis: jetzt + 60 * 60_000 };
  cur.n++;
  versuche.set(ip, cur);
  if (cur.n > max) throw new BusinessError('Zu viele Anträge von dieser Verbindung. Bitte später erneut versuchen.', 429);
}

const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{30,64}$/, 'Der Link ist ungültig.');
const datumD = (iso: string) => iso.split('-').reverse().join('.');

/**
 * E-Mail zum Vertragsangebot (#12): Vorlage mit Platzhaltern {Name}, {Link}, {GueltigBis}, {Verein} – im Dialog anpassbar.
 * Die Vorlage enthält keine persönlichen Daten außer der Anrede; fehlt {Link} im angepassten Text, wird der Link angehängt.
 */
export { ANGEBOT_MAIL_VORLAGE };
export function angebotMailText(vorlage: { betreff?: string | null; text?: string | null }, w: { name: string; link: string; gueltigBis: string; verein: string }) {
  const ersetzen = (t: string) => t.replace(/\{(Name|Link|GueltigBis|Verein)\}/g, (_x, k: string) =>
    k === 'Name' ? w.name : k === 'Link' ? w.link : k === 'GueltigBis' ? datumD(w.gueltigBis) : w.verein);
  const roh = vorlage.text?.trim() || ANGEBOT_MAIL_VORLAGE.text;
  return {
    betreff: ersetzen(vorlage.betreff?.trim() || ANGEBOT_MAIL_VORLAGE.betreff),
    text: ersetzen(roh.includes('{Link}') ? roh : `${roh}\n\n{Link}`),
  };
}

/** Link zum Vertragsangebot per E-Mail – ohne persönliche Daten, nur Anrede und Link */
async function angebotMail(v: Verein, a: { nummer: string; token: string; email: string; name: string; gueltigBis: string }, wer: string, mail: boolean,
  vorlage: { betreff?: string | null; text?: string | null } = {}, korrigiert = false) {
  const getan = korrigiert ? 'korrigiert' : 'erstellt';
  const url = await portalUrl();
  if (!url) throw new BusinessError('Die Portal-Adresse ist nicht eingerichtet (Administration → Einstellungen) – der Link kann nicht erzeugt werden.');
  const link = `${url}/beitritt?angebot=${a.token}`;
  if (!mail) return { link, text: `Vertragsangebot ${a.nummer} ${getan} – Link bitte selbst weitergeben (gültig bis ${datumD(a.gueltigBis)}).` };
  if (!v.n8n_mail_url) return { link, text: `Vertragsangebot ${a.nummer} ${getan}. Der Mailversand ist nicht eingerichtet – bitte den Link anders weitergeben.` };
  // ohne Angabe aus dem Dialog: der Text des Vereins (Einstellungen → E-Mail-Texte), sonst der Standardtext
  const basis = await mailtextVorlage(DB, v, 'antrag.angebot');
  const m = angebotMailText({ betreff: vorlage.betreff?.trim() || basis.betreff, text: vorlage.text?.trim() || basis.text },
    { name: a.name, link, gueltigBis: a.gueltigBis, verein: v.name });
  await mailSenden(v, { modus: 'senden', anwendung: 'Mitgliedsantrag', objekt: a.nummer, an: a.email, benutzer: wer, anhaenge: [], betreff: m.betreff, text: m.text });
  return { link, text: `Vertragsangebot ${a.nummer}${korrigiert ? ' korrigiert und' : ''} an ${a.email} gesendet (gültig bis ${datumD(a.gueltigBis)}).` };
}

export async function antragRoutes(app: FastifyInstance) {
  // ------------------------------------------------------------------ öffentlich (ohne Anmeldung)
  app.get('/antrag', async () => antragInfo(DB, await vereinLesen()));

  app.post('/antrag', async (req) => {
    limit(req.ip, 20);
    const b = antragSchema.parse(req.body);
    if (b.website) return { nummer: 'MA', text: 'Vielen Dank für Ihren Antrag.' };   // Bot: still verwerfen
    const { bank, website: _w, ...d } = b;
    const r = await withChange({ userId: null, username: 'Online-Antrag', action: 'MITGLIEDSANTRAG' },
      (tx) => antragAnlegen(tx, { ...d, bildrechte: d.bildrechte ?? false }, { ...bank, bic: bank.bic ?? null, bank: bank.bank ?? null }, req.ip));
    req.log.info({ antrag: r.nummer, ip: req.ip }, 'Mitgliedsantrag eingegangen');
    // Push aufs Handy an alle, die Anträge bearbeiten (je Benutzer abschaltbar)
    pushStill(() => pushAnRecht(P_ANTRAG.display, PUSH.antrag, { titel: 'Neuer Mitgliedsantrag', text: `${d.personen[0].vorname} ${d.personen[0].nachname}${d.personen.length > 1 ? ` und ${d.personen.length - 1} weitere` : ''}`, pfad: '/tco/mitgliedsantraege' }));
    // Eingangsbestätigung (nicht kritisch)
    try {
      const v = await vereinLesen();
      if (v.n8n_mail_url) {
        const p = d.personen[0];
        // Texte: Einstellungen → E-Mail-Texte, sonst der Standardtext aus dem Verzeichnis (mailtexte.ts, #232)
        const m = await mailtextFuellen(DB, v, 'antrag.eingang', {
          Name: d.erziehungsberechtigt || `${p.vorname} ${p.nachname}`, Personen: d.personen.map((x) => `${x.vorname} ${x.nachname}`).join(', '), Nummer: r.nummer,
        });
        await mailSenden(v, { modus: 'senden', anwendung: 'Mitgliedsantrag', objekt: r.nummer, an: d.email, benutzer: 'Online-Antrag', anhaenge: [], betreff: m.betreff, text: m.text });
      }
    } catch (e) { req.log.warn({ antrag: r.nummer, err: (e as Error).message }, 'Mitgliedsantrag: Eingangsbestätigung nicht gesendet'); }
    return { nummer: r.nummer, text: `Vielen Dank! Ihr Antrag ${r.nummer} ist eingegangen. Sie erhalten eine Bestätigung per E-Mail; nach der Prüfung durch den Vorstand folgen Aufnahme und Zugangsdaten.` };
  });

  /** Vertragsangebot öffnen (öffentlich): Link-Schlüssel + Geburtsdatum → vorbelegte Angaben */
  app.post('/antrag/angebot', async (req) => {
    limit(`${req.ip}|angebot`, 30);
    const b = z.object({ token: tokenSchema, geburtsdatum: datum.nullish() }).parse(req.body);
    const r = await withChange({ userId: null, username: 'Vertragsangebot', action: 'VERTRAGSANGEBOT_OEFFNEN' }, (tx) => angebotOeffnen(tx, b.token, b.geburtsdatum ?? null));
    if ('fehler' in r) throw new BusinessError(r.fehler);
    return r;
  });

  // ------------------------------------------------------------------ Vertragsangebote (#12)
  const edit = { preHandler: requireAuth(P_ANTRAG.edit) };
  app.get('/mitgliedsantraege/angebote', { preHandler: requireAuth(P_ANTRAG.display) }, async (req) => {
    const q = z.object({ alle: z.string().optional().transform((x) => x === '1' || x === 'true') }).parse(req.query);
    return { tage: ANGEBOT_TAGE, liste: await angeboteLesen(DB, q.alle) };
  });
  /** Inhalt eines Angebots (auch nach dem Versand): vorbelegte Angaben, Bankverbindung (Klartext nur mit Bankdaten-Recht), Versand */
  app.get('/mitgliedsantraege/angebote/:id', { preHandler: requireAuth(P_ANTRAG.display) }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const a = await angebotDetail(DB, id);
    const sb = bankSchutz(req);
    return { ...a, bank: a.bank ? { ...a.bank, kontoinhaber: sb.text(a.bank.kontoinhaber), iban: sb.iban(a.bank.iban), bic: sb.bic(a.bank.bic) || null } : null };
  });
  app.get('/mitgliedsantraege/angebote/personen', edit, async (req) => {
    const q = z.object({ suche: z.string().max(100).default('') }).parse(req.query);
    return angebotKandidaten(DB, q.suche);
  });
  /** Bankverbindung aus dem Stamm (bei abweichendem Zahler dessen) – nur gekürzt; Kontoinhaber nur mit Recht auf Bankdaten */
  app.get('/mitgliedsantraege/angebote/personen/:adrnr/bank', edit, async (req) => {
    const { adrnr } = z.object({ adrnr: z.string().min(1).max(20) }).parse(req.params);
    const b = await angebotBankAnzeige(DB, adrnr);
    const sb = bankSchutz(req);
    return { bank: b ? { ...b, kontoinhaber: sb.text(b.kontoinhaber) } : null };
  });
  /** E-Mail-Vorlage für das Angebot (Platzhalter {Name}, {Link}, {GueltigBis}, {Verein}) */
  app.get('/mitgliedsantraege/angebote/mailvorlage', edit, async () => mailtextVorlage(DB, await vereinLesen(), 'antrag.angebot'));
  const angebotSchema = z.object({
    personen: z.array(z.object({
      adrnr: txt(20).nullish(), anrede: txt(10).nullish(), vorname: txt(60).nullish(), nachname: txt(60).nullish(), geburtsdatum: datum.nullish(),
      email: txt(120).nullish(), art: txt(10).nullish(), training: z.array(txt(10)).max(2).default([]),
    })).min(1).max(MAX_PERSONEN),
    eintritt: datum, email: txt(120).nullish(), erziehungsberechtigt: txt(120).nullish(), bemerkung: txt(1000).nullish(),
    kontoinhaber: txt(120).nullish(), iban: txt(40).nullish(),
    mail: z.boolean().default(true), mailBetreff: txt(200).nullish(), mailText: txt(5000).nullish(),
  });
  app.post('/mitgliedsantraege/angebote', edit, async (req) => {
    const b = angebotSchema.parse(req.body);
    const wer = req.user!.displayName || req.user!.username;
    const v = await vereinLesen();
    if (!(await portalUrl())) throw new BusinessError('Die Portal-Adresse ist nicht eingerichtet (Administration → Einstellungen) – der Link kann nicht erzeugt werden.');
    const a = await change(req, (tx) => angebotAnlegen(tx, b, wer), { action: 'VERTRAGSANGEBOT' });
    return { nummer: a.nummer, ...(await angebotMail(v, a, wer, b.mail, { betreff: b.mailBetreff, text: b.mailText })) };
  });
  /**
   * Angebot korrigieren (nur offen/abgelaufen): gleiche Eingabe und Prüfung wie beim Erstellen, dieselbe Nummer. Der bisherige
   * Link wird ungültig, die Person bekommt den berichtigten Stand mit neuem Link (per E-Mail oder zum Weitergeben).
   */
  app.put('/mitgliedsantraege/angebote/:id', edit, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const b = angebotSchema.extend({ bankBehalten: z.boolean().default(false) }).parse(req.body);
    const wer = req.user!.displayName || req.user!.username;
    const v = await vereinLesen();
    if (!(await portalUrl())) throw new BusinessError('Die Portal-Adresse ist nicht eingerichtet (Administration → Einstellungen) – der Link kann nicht erzeugt werden.');
    const a = await change(req, (tx) => angebotAendern(tx, id, b), { action: 'VERTRAGSANGEBOT_GEAENDERT', reason: String(id) });
    return { nummer: a.nummer, ...(await angebotMail(v, a, wer, b.mail, { betreff: b.mailBetreff, text: b.mailText }, true)) };
  });
  app.post('/mitgliedsantraege/angebote/:id/erneuern', edit, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const { mail, mailBetreff, mailText } = z.object({ mail: z.boolean().default(true), mailBetreff: txt(200).nullish(), mailText: txt(5000).nullish() }).parse(req.body ?? {});
    const wer = req.user!.displayName || req.user!.username;
    const v = await vereinLesen();
    if (!(await portalUrl())) throw new BusinessError('Die Portal-Adresse ist nicht eingerichtet (Administration → Einstellungen) – der Link kann nicht erzeugt werden.');
    const a = await change(req, (tx) => angebotErneuern(tx, id), { action: 'VERTRAGSANGEBOT_ERNEUERT', reason: String(id) });
    return { nummer: a.nummer, ...(await angebotMail(v, a, wer, mail, { betreff: mailBetreff, text: mailText })) };
  });
  app.post('/mitgliedsantraege/angebote/:id/zurueckziehen', edit, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    return { text: await change(req, (tx) => angebotZurueckziehen(tx, id), { action: 'VERTRAGSANGEBOT_ZURUECK', reason: String(id) }) };
  });

  // ------------------------------------------------------------------ Verwaltung
  app.get('/mitgliedsantraege', { preHandler: requireAuth(P_ANTRAG.display) }, async (req) => {
    const q = z.object({ status: z.enum(['EINGANG', 'ALLE']).default('EINGANG') }).parse(req.query);
    const sb = bankSchutz(req);
    return (await antraegeLesen(DB, q.status)).map((a) => ({ ...a, iban: sb.iban(a.iban), bic: sb.bic(a.bic), kontoinhaber: sb.text(a.kontoinhaber) }));
  });

  app.post('/mitgliedsantraege/:id/uebernehmen', { preHandler: requireAuth(P_ANTRAG.edit) }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const b = z.object({ eintritt: datum.nullish(), mail: z.boolean().default(true), unterlagen: z.boolean().default(true),
      /** bisherige Mitgliedschaften bestehender Mitglieder, die trotz neuer Mitgliedschaft weiterlaufen sollen (Schlüssel aus der Antragsliste) */
      belassen: z.array(z.string().max(60)).max(40).default([]) }).parse(req.body ?? {});
    const v = await vereinLesen();
    const wer = req.user!.displayName || req.user!.username;
    const r = await change(req, (tx) => uebernehmen(tx, v, id, wer, { eintritt: b.eintritt ?? null, mail: b.mail, belassen: b.belassen }), { action: 'MITGLIEDSANTRAG_UEBERNAHME', reason: String(id) });
    // Aufnahmebestätigung an den Antragsteller (Zugangslinks kommen je Person separat)
    const nurBestand = r.mitglieder.every((m) => m.bestand);
    if (b.mail && v.n8n_mail_url && nurBestand) {
      // Vertragsänderung eines bestehenden Mitglieds: Bestätigung statt Willkommen
      const t = await mailtextFuellen(DB, v, 'antrag.aenderung', {
        Name: r.name, Nummer: r.nummer, Mitglieder: r.mitglieder.map((m) => `${m.name}: Mitgliedsnummer ${m.mitglnrn}`).join('\n'),
        Mandat: r.mandat ? `Der Beitrag wird weiterhin per SEPA-Lastschrift eingezogen (Mandatsreferenz ${r.mandat}).` : '',
      });
      await mailSenden(v, {
        modus: 'senden', anwendung: 'Mitgliedsantrag', objekt: r.nummer, an: r.email, benutzer: wer, anhaenge: [], betreff: t.betreff, text: t.text,
      }).catch((e) => req.log.warn({ antrag: r.nummer, err: (e as Error).message }, 'Bestätigung Vertragsänderung nicht gesendet'));
    } else if (b.mail && v.n8n_mail_url) {
      const t = await mailtextFuellen(DB, v, 'antrag.willkommen', {
        Name: r.name, Nummer: r.nummer, Mitglieder: r.mitglieder.map((m) => `${m.name}: Mitgliedsnummer ${m.mitglnrn}`).join('\n'),
        Mandat: r.mandat ? `Der Beitrag wird per SEPA-Lastschrift eingezogen (Mandatsreferenz ${r.mandat}).` : '',
      });
      await mailSenden(v, {
        modus: 'senden', anwendung: 'Mitgliedsantrag', objekt: r.nummer, an: r.email, benutzer: wer, anhaenge: [], betreff: t.betreff, text: t.text,
      }).catch((e) => req.log.warn({ antrag: r.nummer, err: (e as Error).message }, 'Aufnahmebestätigung nicht gesendet'));
    }
    // Vertrag festgeschrieben → Mitgliederinformation je neuem Mitglied: in Paperless ablegen (wenn eingerichtet) und zum Druck anbieten
    const unterlagen: { adrnr: string; name: string; url: string; ablage: string }[] = [];
    if (b.unterlagen) {
      for (const m of r.mitglieder) {
        let ablage = '';
        if (plAktiv(v)) {
          try {
            const dd = await druckdatenLesen(DB, m.adrnr, { familienbeitrag: true });
            ablage = (await unterlageAblegen(v, '2', dd.m, await unterlagePdf(v, '2', dd), wer)).text;
          } catch (e) { ablage = `Paperless: ${(e as Error).message}`; }
        }
        unterlagen.push({ adrnr: m.adrnr, name: m.name, url: `/api/m/tco/mitglieder/m/${m.adrnr}/unterlage/2`, ablage });
      }
    }
    return {
      ...r,
      unterlagen,
      text: `Antrag ${r.nummer} übernommen: ${r.mitglieder.map((m) => `${m.name} (Nr. ${m.mitglnrn})`).join(', ')}`
        + `${r.mandat ? `, SEPA-Mandat ${r.mandat}` : ''}; ${r.benutzer.filter((x) => x.username).length} Benutzer angelegt.`
        + `${r.schnupper.length ? ` Aus dem Schnuppertraining übernommen: ${r.schnupper.join(', ')}.` : ''}`
        + `${r.hinweise.length ? ` ${r.hinweise.join(' ')}` : ''}`,
    };
  });

  app.post('/mitgliedsantraege/:id/ablehnen', { preHandler: requireAuth(P_ANTRAG.edit) }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const b = z.object({ grund: z.string().trim().max(1000).nullish(), mail: z.boolean().default(true) }).parse(req.body ?? {});
    const wer = req.user!.displayName || req.user!.username;
    const r = await change(req, (tx) => antragAblehnen(tx, id, wer, b.grund || null), { action: 'MITGLIEDSANTRAG_ABLEHNUNG', reason: String(id) });
    let zusatz = '';
    if (b.mail) {
      try {
        const v = await vereinLesen();
        if (v.n8n_mail_url) {
          const t = await mailtextFuellen(DB, v, 'antrag.abgelehnt', { Name: r.name, Nummer: r.nummer, Begruendung: b.grund ? `Begründung: ${b.grund}` : '' });
          await mailSenden(v, { modus: 'senden', anwendung: 'Mitgliedsantrag', objekt: r.nummer, an: r.email, benutzer: wer, anhaenge: [], betreff: t.betreff, text: t.text });
          zusatz = ' Antragsteller per E-Mail benachrichtigt.';
        }
      } catch (e) { zusatz = ` (E-Mail nicht gesendet: ${(e as Error).message})`; }
    }
    return { text: `Antrag ${r.nummer} abgelehnt.${zusatz}` };
  });
}
