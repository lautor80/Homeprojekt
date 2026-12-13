import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { BusinessError } from '../../../../server/src/errors.js';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { DB, vereinLesen } from '../verein.js';
import {
  anGegnerSenden, berichtLesen, berichtSpeichern, einreichen, erfassenPruefen, gegnerMailSetzen, freigeben, laufAnlegen, listeLesen, listeLoeschen, listenLesen, listeSpeichern,
  listeVorschau, mannschaftenLesen, mannschaftSetzen, pruefen, rechteKontext, rueckmeldungVerarbeiten, spieltageImportieren, spieltageLesen,
  spieltageVorschau, spieltagLoeschen, uebertragenSetzen, zurueckgeben, zuruecknehmen,
} from './spielbericht.js';
import { sammellaufSkript } from './nuliga-sammellauf.js';
import { mailSenden } from '../kommunikation.js';
import { mailtextFuellen } from '../mailtexte.js';
import type { SbDaten } from './spielbericht-logik.js';
import { berichtPdf, berichtTitel } from './spielbericht-pdf.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { bogenBild, fotoKi, fotoTexterkennung, kiVerfuegbar } from './bogen-lesen.js';
import type { ListenSpieler } from './bogen-erkennung.js';
import { bogenTitel, erfassungsbogenPdf } from './erfassungsbogen-pdf.js';
import { lesezeichen, nuligaDaten } from './nuliga-uebertragung.js';
import { auswaertsImportieren, importText, jetztLaden } from './nuliga-bericht-abruf.js';
import { nuligaVereine } from '../kalender/nuliga-spielplan.js';
import { nuligaAbrufen, staendeZusammen } from '../kalender/nuliga-abgleich.js';
import { heute } from '../format.js';

/** nuLiga-Vereine aus der Einstellung (Vereinskalender → „nuLiga-Vereine“) */
const clubs = async () => { const [v] = await DB`select nuliga_vereine from tco.verein where id = 1`; return nuligaVereine(v?.nuliga_vereine as string | null); };
/** Beginn der laufenden Runde: Winter ab 1. Oktober, Sommer ab 1. April */
export function saisonBeginn(h: string): string {
  const j = Number(h.slice(0, 4)), m = Number(h.slice(5, 7));
  if (m >= 4 && m <= 9) return `${j}-04-01`;
  return `${m >= 10 ? j : j - 1}-10-01`;
}

/**
 * Spielberichte (Sport → Spielberichte): Mannschaftsspieltage, Meldelisten (Import aus STB.LIGA.NU) und Spielbericht je
 * Spieltag nach dem DTB-Formular. Ansehen · Erfassen/Freigeben/Einreichen · Spieltage und Meldelisten importieren.
 */
export const P_SB = {
  display: 'tco.spielbericht:display', edit: 'tco.spielbericht:edit', eigene: 'tco.spielbericht:eigene',
  pruefen: 'tco.spielbericht:pruefen', import: 'tco.spielbericht:import',
};
/** Rechte-Kontext der Anfrage: alle Berichte (erfassen) oder nur die der eigenen Mannschaft (Mannschaftsführer) */
const kontext = (req: FastifyRequest) => rechteKontext(DB, req.user?.id || null, can(req, P_SB.edit), can(req, P_SB.eigene));
/** Bearbeiten nur mit Recht „erfassen“ oder als Mannschaftsführer dieser Mannschaft */
/** Bericht als PDF an den Gegner (eingetragene E-Mail-Adresse) – null, wenn keine Adresse eingetragen ist */
async function gegnerSenden(req: FastifyRequest, id: number): Promise<string | null> {
  const v = await vereinLesen(DB);
  const name = req.user?.displayName || req.user?.username || 'unbekannt';
  return anGegnerSenden(DB, id, name,
    (m) => mailSenden(v, {
      modus: 'senden', anwendung: 'Spielbericht', objekt: m.objekt, an: m.an, benutzer: name, betreff: m.betreff, text: m.text,
      anhaenge: [{ dateiname: m.dateiname, inhalt: m.pdf, mime: 'application/pdf' }],
    }),
    (werte) => mailtextFuellen(DB, v, 'spielbericht.gegner', werte),
    (b) => berichtPdf(b, v),
    (fn) => change(req, fn, { action: 'SB_GEGNER_VERSAND' }));
}
async function erfassenErlaubt(req: FastifyRequest, spieltagId: number) {
  if (!can(req, P_SB.edit) && !can(req, P_SB.eigene)) throw new BusinessError(`Keine Berechtigung (${P_SB.edit}).`, 403);
  await erfassenPruefen(DB, spieltagId, await kontext(req));
}

const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const id = z.object({ id: z.coerce.number().int().positive() });
const text = z.string().max(200_000);
const kurz = (max: number, leer = 'Bitte ausfüllen.') => z.string().trim().min(1, leer).max(max);

const zahl = z.number().int().min(0).max(99).nullable();
const spieler = z.object({
  rang: z.number().int().min(1).max(999).nullable(), name: z.string().trim().min(1).max(120),
  id_nr: z.string().trim().max(20).nullable(), mannschaft: z.number().int().min(1).max(99).nullable().optional(),
}).nullable();
const match = (n: number) => z.object({
  a: z.array(spieler).length(n), b: z.array(spieler).length(n),
  saetze: z.array(z.tuple([zahl, zahl])).length(3),
  wertung: z.enum(['gespielt', 'aufgabe', 'wo']), sieger: z.enum(['a', 'b']).nullable(),
});
const zeit = z.string().regex(/^(\d{2}:\d{2})?$/, 'Uhrzeit im Format HH:MM');
const datenSchema = z.object({
  format: z.enum(['6er', '4er']),
  osr: z.string().trim().max(120), zuschauer: z.number().int().min(0).max(99_999).nullable(),
  beginn: zeit, ende: zeit, bemerkungen: z.string().max(2000),
  einzel: z.array(match(1)).min(4).max(6), doppel: z.array(match(2)).min(2).max(3),
}).refine((d) => (d.format === '6er' ? d.einzel.length === 6 && d.doppel.length === 3 : d.einzel.length === 4 && d.doppel.length === 2),
  'Anzahl der Einzel und Doppel passt nicht zum Format.');

const spieltagZeile = z.object({
  datum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), uhrzeit: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  nr: z.string().max(20), halle: z.string().max(120), platz: z.string().max(60),
  liga: kurz(120, 'Liga fehlt'), heim: kurz(120, 'Heimmannschaft fehlt'), gast: kurz(120, 'Gastmannschaft fehlt'),
});

export async function spielberichtRoutes(app: FastifyInstance) {
  const ansehen = { preHandler: requireAuth(P_SB.display) };
  const pflege = { preHandler: requireAuth(P_SB.display) };   // erfassen oder eigene Mannschaft – geprüft in erfassenErlaubt
  const pruef = { preHandler: requireAuth(P_SB.pruefen) };
  const imp = { preHandler: requireAuth(P_SB.import) };

  // ---------------------------------------------------------------- Spieltage
  app.get('/sport/spielberichte/spieltage', ansehen, async (req) => {
    const [r, k] = await Promise.all([spieltageLesen(DB), kontext(req)]);
    return { ...r, mannschaftsfuehrer: k.istMannschaftsfuehrer, zeilen: r.zeilen.map((z) => ({ ...z, darf: k.darf(z) })) };
  });
  /** eingefügten Spielplan aus STB.LIGA.NU lesen – schreibt nichts */
  app.post('/sport/spielberichte/spieltage/vorschau', imp, async (req) => spieltageVorschau(DB, z.object({ text }).parse(req.body).text));
  app.post('/sport/spielberichte/spieltage', imp, async (req) => {
    const b = z.object({ zeilen: z.array(spieltagZeile).min(1, 'Bitte mindestens einen Spieltag auswählen.').max(300) }).parse(req.body);
    return { text: await change(req, (tx) => spieltageImportieren(tx, b.zeilen), { action: 'SB_SPIELTAGE', reason: 'Import STB.LIGA.NU' }) };
  });
  app.delete('/sport/spielberichte/spieltage/:id', imp, async (req) => {
    const { id: n } = id.parse(req.params);
    return { text: await change(req, (tx) => spieltagLoeschen(tx, n), { action: 'SB_SPIELTAG_LOESCHEN' }) };
  });

  // ---------------------------------------------------------------- Meldelisten
  app.get('/sport/spielberichte/meldelisten', ansehen, async () => listenLesen(DB));
  app.get('/sport/spielberichte/meldelisten/:id', ansehen, async (req) => listeLesen(DB, id.parse(req.params).id));
  /** eingefügte Meldeliste lesen – schreibt nichts */
  app.post('/sport/spielberichte/meldelisten/vorschau', imp, async (req) => listeVorschau(z.object({ text }).parse(req.body).text));
  app.post('/sport/spielberichte/meldelisten', imp, async (req) => {
    const b = z.object({ saison: kurz(40, 'Bitte die Saison angeben.'), verein: kurz(120, 'Bitte den Verein angeben.'), konkurrenz: kurz(60, 'Bitte die Konkurrenz angeben (z. B. Herren 40).'), text }).parse(req.body);
    return change(req, (tx) => listeSpeichern(tx, b), { action: 'SB_MELDELISTE', reason: `${b.verein} ${b.konkurrenz}` });
  });
  app.delete('/sport/spielberichte/meldelisten/:id', imp, async (req) => {
    const { id: n } = id.parse(req.params);
    return { text: await change(req, (tx) => listeLoeschen(tx, n), { action: 'SB_MELDELISTE_LOESCHEN' }) };
  });

  // ---------------------------------------------------------------- Spielbericht
  app.get('/sport/spielberichte/:id', ansehen, async (req) => {
    const b = await berichtLesen(DB, id.parse(req.params).id);
    const k = await kontext(req);
    return { ...b, ki: kiVerfuegbar(), darf: k.darf(b.spieltag), pruefen: can(req, P_SB.pruefen) };
  });
  app.put('/sport/spielberichte/:id', pflege, async (req) => {
    const { id: n } = id.parse(req.params);
    await erfassenErlaubt(req, n);
    const { daten } = z.object({ daten: datenSchema }).parse(req.body);
    return { text: await change(req, (tx) => berichtSpeichern(tx, n, daten), { action: 'SB_BERICHT' }) };
  });
  /** Freigabe statt Unterschrift: name = null nimmt sie zurück */
  app.post('/sport/spielberichte/:id/freigabe', pflege, async (req) => {
    const { id: n } = id.parse(req.params);
    await erfassenErlaubt(req, n);
    const b = z.object({ rolle: z.enum(['heim', 'gast', 'osr']), name: z.string().trim().min(2, 'Bitte den Namen angeben.').max(120).nullable() }).parse(req.body);
    return { text: await change(req, (tx) => freigeben(tx, n, b.rolle, b.name, wer(req)), { action: 'SB_FREIGABE', reason: b.rolle }) };
  });
  app.post('/sport/spielberichte/:id/einreichen', pflege, async (req) => {
    const { id: n } = id.parse(req.params);
    await erfassenErlaubt(req, n);
    const text = await change(req, (tx) => einreichen(tx, n, wer(req)), { action: 'SB_EINREICHEN' });
    // danach (außerhalb der Transaktion): PDF an den Gegner, falls eine Adresse eingetragen ist
    const versand = await gegnerSenden(req, n);
    return { text: versand ? `${text} ${versand}` : text };
  });
  app.post('/sport/spielberichte/:id/zuruecknehmen', pflege, async (req) => {
    const { id: n } = id.parse(req.params);
    await erfassenErlaubt(req, n);
    return { text: await change(req, (tx) => zuruecknehmen(tx, n), { action: 'SB_ZURUECKNEHMEN' }) };
  });
  // ---------------------------------------------------------------- Spielbericht an den Gegner (E-Mail mit PDF)
  /** wer den Bericht bearbeiten darf oder der Sportwart */
  const gegnerRecht = async (req: FastifyRequest, n: number) => { if (!can(req, P_SB.pruefen)) await erfassenErlaubt(req, n); };
  app.post('/sport/spielberichte/:id/gegner-email', pflege, async (req) => {
    const { id: n } = id.parse(req.params);
    await gegnerRecht(req, n);
    const b = z.object({ email: z.string().trim().max(200).nullable() }).parse(req.body);
    return { text: await change(req, (tx) => gegnerMailSetzen(tx, n, b.email), { action: 'SB_GEGNER_EMAIL' }) };
  });
  app.post('/sport/spielberichte/:id/gegner-senden', pflege, async (req) => {
    const { id: n } = id.parse(req.params);
    await gegnerRecht(req, n);
    const t = await gegnerSenden(req, n);
    if (!t) throw new BusinessError('Bitte zuerst die E-Mail-Adresse des Gegners eintragen.');
    return { text: t };
  });

  // ---------------------------------------------------------------- Prüfung durch den Sportwart
  app.post('/sport/spielberichte/:id/pruefen', pruef, async (req) => {
    const { id: n } = id.parse(req.params);
    return { text: await change(req, (tx) => pruefen(tx, n, wer(req)), { action: 'SB_PRUEFEN' }) };
  });
  app.post('/sport/spielberichte/:id/zurueckgeben', pruef, async (req) => {
    const { id: n } = id.parse(req.params);
    const b = z.object({ text: z.string().trim().min(3, 'Bitte kurz schreiben, was zu korrigieren ist.').max(1000) }).parse(req.body);
    return { text: await change(req, (tx) => zurueckgeben(tx, n, b.text, wer(req)), { action: 'SB_ZURUECKGEBEN', reason: b.text.slice(0, 200) }) };
  });
  app.post('/sport/spielberichte/:id/uebertragen', pruef, async (req) => {
    const { id: n } = id.parse(req.params);
    const b = z.object({ uebertragen: z.boolean() }).parse(req.body);
    return { text: await change(req, (tx) => uebertragenSetzen(tx, n, b.uebertragen, wer(req)), { action: 'SB_NULIGA' }) };
  });

  // ---------------------------------------------------------------- Mannschaften (Mannschaftsführer über Mitgliedergruppen)
  app.get('/sport/spielberichte/mannschaften', ansehen, async () => mannschaftenLesen(DB));
  app.put('/sport/spielberichte/mannschaften', pruef, async (req) => {
    const b = z.object({ konkurrenz: kurz(120, 'Konkurrenz fehlt'), nr: z.number().int().min(1).max(99), gruppe_id: z.number().int().positive().nullable() }).parse(req.body);
    return { text: await change(req, (tx) => mannschaftSetzen(tx, b, b.gruppe_id), { action: 'SB_MANNSCHAFT', reason: `${b.konkurrenz} ${b.nr}` }) };
  });

  // ---------------------------------------------------------------- nuLiga-Sammellauf
  /** geprüfte Berichte (alle oder gewählte) für das Browser-Skript; der Einmal-Schlüssel gilt zwei Tage */
  app.post('/sport/spielberichte/nuliga/lauf', pruef, async (req) => {
    const b = z.object({ ids: z.array(z.number().int().positive()).max(200).optional() }).parse(req.body ?? {});
    const url = await portalUrl();
    if (!url) throw new BusinessError('Für den Sammellauf fehlt die Portal-Adresse (Administration → Einstellungen) – dorthin meldet das Skript gespeicherte Berichte.');
    return change(req, (tx) => laufAnlegen(tx, b.ids ?? null, { id: req.user?.id || null, name: wer(req) }, url), { action: 'SB_NULIGA_LAUF' });
  });
  /** Browser-Skript (Tampermonkey) für den Sammellauf in nuLiga */
  app.get('/sport/spielberichte/nuliga/sammellauf.user.js', pruef, async (_req, reply) => {
    const url = await portalUrl();
    return reply.type('text/javascript; charset=utf-8').header('cache-control', 'no-store').send(sammellaufSkript(url));
  });
  /** Rückmeldung des Skripts – ohne Anmeldung, nur mit dem Einmal-Schlüssel des Laufs */
  app.post('/sport/spielberichte/nuliga/rueckmeldung', { bodyLimit: 16 * 1024 }, async (req) => {
    const b = z.object({
      token: z.string().min(20).max(100), id: z.number().int().positive(),
      ergebnis: z.enum(['gespeichert', 'nicht_gefunden', 'uebersprungen']), text: z.string().max(500).default(''),
    }).parse(req.body);
    return { ergebnis: await rueckmeldungVerarbeiten(b.token, b.id, b.ergebnis, b.text) };
  });

  // ---------------------------------------------------------------- nuLiga, Erfassungsbogen, Foto
  /** gesicherter Bericht als JSON für das nuLiga-Lesezeichen (Zwischenablage) */
  app.get('/sport/spielberichte/:id/nuliga', ansehen, async (req) => {
    const b = await berichtLesen(DB, id.parse(req.params).id);
    if (!b.gespeichert) throw new BusinessError('Bitte den Spielbericht zuerst sichern.');
    return nuligaDaten(b.spieltag, b.daten);
  });
  app.get('/sport/spielberichte/nuliga/lesezeichen', ansehen, async () => ({ url: lesezeichen() }));
  /** Erfassungsbogen zum Ausdrucken (nur Zahlen, Meldelisten, QR-Code zum Spielbericht) */
  app.get('/sport/spielberichte/:id/bogen', ansehen, async (req, reply) => {
    const { id: n } = id.parse(req.params);
    const { format } = z.object({ format: z.enum(['6er', '4er']).optional() }).parse(req.query);
    const b = await berichtLesen(DB, n);
    const url = await portalUrl();
    const pdf = await erfassungsbogenPdf(b, await vereinLesen(DB), format ?? b.daten.format, url ? `${url}/tco/spielberichte/${n}` : null);
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${bogenTitel(b).replace(/[^\wäöüÄÖÜß .()-]/g, '_')}.pdf"`).send(pdf);
  });
  /**
   * Foto oder PDF eines Spielberichts lesen (Texterkennung oder – falls eingerichtet – KI) und einen Vorschlag zurückgeben.
   * Schreibt nichts: `daten` ist der aktuelle Stand der Maske, der Vorschlag wird dort geprüft und gesichert.
   */
  app.post('/sport/spielberichte/:id/foto', { ...pflege, bodyLimit: 25 * 1024 * 1024 }, async (req) => {
    const { id: n } = id.parse(req.params);
    await erfassenErlaubt(req, n);
    const body = z.object({ bild: z.string().min(100).max(24 * 1024 * 1024), ki: z.boolean().default(false), daten: datenSchema }).parse(req.body);
    const b = await berichtLesen(DB, n);
    if (b.status !== 'entwurf') throw new BusinessError('Ein Foto lässt sich nur in einen Entwurf übernehmen – der Spielbericht ist schon eingereicht.');
    const liste = (s: typeof b.heim): ListenSpieler[] => s.spieler.filter((p) => p.rang != null)
      .map((p) => ({ rang: p.rang!, vorname: p.vorname, nachname: p.nachname, id_nr: p.id_nr, mannschaft: p.mannschaft ?? null }));
    if (!b.heim.spieler.length && !b.gast.spieler.length) throw new BusinessError('Für diese Begegnung gibt es keine Meldelisten – ohne sie können die Namen nicht zugeordnet werden. Bitte zuerst die Meldelisten importieren.');
    const bild = await bogenBild(body.bild);   // Foto oder PDF (erste Seite)
    const daten = body.daten as SbDaten;
    return body.ki
      ? fotoKi(bild, { heim: b.spieltag.heim, gast: b.spieltag.gast }, liste(b.heim), liste(b.gast), daten)
      : fotoTexterkennung(bild, liste(b.heim), liste(b.gast), daten);
  });

  /**
   * Auswärtsspiel: Spielbericht jetzt aus nuLiga laden und schreibgeschützt speichern (öffentliche Seite, ohne Anmeldung).
   * Darf, wer den Bericht bearbeiten dürfte (Mannschaftsführer der Mannschaft, erfassen), der Sportwart und wer importiert.
   */
  app.post('/sport/spielberichte/:id/nuliga-laden', pflege, async (req) => {
    const { id: n } = id.parse(req.params);
    if (!can(req, P_SB.pruefen) && !can(req, P_SB.import)) await erfassenErlaubt(req, n);
    return { text: await jetztLaden(DB, n, await clubs(), wer(req), (fn) => change(req, fn, { action: 'SB_NULIGA_IMPORT' })) };
  });
  /** alle Auswärtsspiele der laufenden Runde (bis heute) aus nuLiga übernehmen – zum Nachholen */
  app.post('/sport/spielberichte/nuliga/auswaerts', imp, async (req) => {
    const h = heute();
    const von = saisonBeginn(h);
    const [v] = await DB`select name from tco.verein where id = 1`;
    const protokoll: string[] = [];
    const staende = [];
    for (const c of await clubs()) {
      try { staende.push(await nuligaAbrufen(von, h, () => {}, c)); } catch (e) { protokoll.push(`nuLiga-Verein ${c}: ${(e as Error).message}`); }
    }
    if (!staende.length) throw new BusinessError(`nuLiga ist gerade nicht erreichbar – ${protokoll.join(' ')}`);
    const e = await auswaertsImportieren(DB, staendeZusammen(staende), h, (fn) => change(req, fn, { action: 'SB_NULIGA_IMPORT' }),
      (t, stufe) => { if (stufe === 'warnung') protokoll.push(t.replace(/^Spielberichte: /, '')); },
      { stammName: (v?.name as string | null) ?? null, wer: wer(req), wartenMs: 250 });
    return { text: importText(e), hinweise: protokoll.slice(0, 20) };
  });

  app.get('/sport/spielberichte/:id/pdf', ansehen, async (req, reply) => {
    const b = await berichtLesen(DB, id.parse(req.params).id);
    const pdf = await berichtPdf(b, await vereinLesen(DB));
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${berichtTitel(b).replace(/[^\wäöüÄÖÜß .()-]/g, '_')}.pdf"`).send(pdf);
  });
}
