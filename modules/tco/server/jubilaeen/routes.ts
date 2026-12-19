import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { BusinessError } from '../../../../server/src/errors.js';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { heute } from '../format.js';
import { asset, DB, vereinLesen } from '../verein.js';
import { grussHeute, grussPushMoeglich, grussPushSenden, grussPushText, grussSenden, grussVorbereiten } from './gruss.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { MOTIVE } from './grusskarte.js';
import { cfgLesen, cfgSichern, jobCfgLesen, ehrungAendern, ehrungAnlegen, gruesseLesen, grussWunschSetzen, ehrungLoeschen, LISTEN, listeCsv, listeWaehlen, mitgliederAuswahl, uebersicht } from './logik.js';
import { jubilaeenPdf } from './pdf.js';
import { MAX_STUFE, VORGABE } from './regeln.js';

/**
 * Mitglieder → Geburtstage und Jubiläen: runde Geburtstage und Vereinsjubiläen eines Jahres, alle Geburtstage der nächsten
 * 30 Tage, Ehrungen je Mitglied und Anlass („geehrt am“, durch wen, Notiz), CSV und Druckliste.
 *
 *  - tco.jubilaeen:display  Listen, CSV und Druckliste ansehen
 *  - tco.jubilaeen:edit     Ehrungen festhalten, ändern und zurücknehmen; Stufen pflegen (Einstellungen → TC Oberthal)
 *  - tco.jubilaeen:gratulieren  Glückwunsch per E-Mail zu Geburtstag und Vereinsjubiläum (gruss.ts) – nur zusammen mit „Mitglieder anzeigen“;
 *                               auch je Mitglied festlegen, ob es zum Geburtstag gratuliert werden möchte (PUT /jubilaeen/wunsch)
 *
 * Öffentlich (ohne Anmeldung, für die E-Mail): GET /jubilaeen/bild/<logo|sandplatz|konfetti|netz>.png – Vereinslogo und Motive, ohne persönliche Daten.
 *
 * Geburtsdaten sind Daten der Mitgliederverwaltung: Die Listen „Runde Geburtstage“ und „Demnächst“ sowie Ehrungen zu
 * Geburtstagen (das Alter verrät das Geburtsjahr) verlassen den Server nur mit dem Recht „Mitglieder anzeigen“
 * (tco.mitglieder:display) – auch in CSV und Druckliste. Ohne dieses Recht bleiben die Vereinsjubiläen.
 * Die App bucht nichts und ändert keine Mitgliederdaten.
 */
export const P_JUB = { display: 'tco.jubilaeen:display', edit: 'tco.jubilaeen:edit', gruss: 'tco.jubilaeen:gratulieren' };
const P_MITGLIEDER = 'tco.mitglieder:display';

const id = z.object({ id: z.coerce.number().int().positive() });
const tag = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Bitte ein Datum angeben.');
const jahrFeld = z.coerce.number().int().min(1950, 'Bitte ein Jahr ab 1950 angeben.').max(2200);
const stufe = z.number().int().min(1).max(MAX_STUFE);
const wahr = z.enum(['0', '1', 'true', 'false']).optional().transform((v) => v === '1' || v === 'true');
const auswahl = z.object({ jahr: jahrFeld.optional(), liste: z.enum(LISTEN), suche: z.string().max(80).optional(), offen: wahr, ungratuliert: wahr, monat: z.coerce.number().int().min(1).max(12).optional() });
const motiv = z.enum(MOTIVE.map((m) => m.id) as [string, ...string[]]);
const grussArt = z.enum(['GEBURTSTAG', 'JUBILAEUM']);
const gruss = z.object({
  adrnr: z.string().trim().min(1).max(20), art: grussArt, zahl: stufe, an: z.string().max(300).default(''),
  betreff: z.string().max(200), text: z.string().max(5000), motiv, test: z.boolean().default(false), ehrung: z.boolean().default(false),
});
const BILDER: Record<string, string> = { logo: 'logo_weiss.png', sandplatz: 'gruss_sandplatz.png', konfetti: 'gruss_konfetti.png', netz: 'gruss_netz.png' };
const ehrung = z.object({
  adrnr: z.string().trim().min(1).max(20),
  art: z.enum(['GEBURTSTAG', 'JUBILAEUM', 'SONSTIGES']),
  zahl: stufe.nullable().default(null),
  anlass: z.string().max(120).default(''),
  geehrt_am: tag,
  geehrt_von: z.string().max(120).default(''),
  notiz: z.string().max(1000).default(''),
});
const aenderung = ehrung.pick({ anlass: true, geehrt_am: true, geehrt_von: true, notiz: true });
const stufen = z.object({
  geburtstage: z.array(stufe).max(60), ab_jaehrlich: stufe.nullable(), jubilaeen: z.array(stufe).max(60),
  // Job „Geburtstagsglückwünsche per E-Mail und Push“ (fehlt = unverändert)
  job_absender: z.string().max(200).optional(), job_motiv: motiv.optional(),
});

export async function jubilaeenRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_JUB.display) };
  const pflege = { preHandler: requireAuth(P_JUB.edit) };
  const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
  const mitGeb = (req: FastifyRequest) => can(req, P_MITGLIEDER);
  const dateiname = (t: string) => t.replace(/[^\wäöüÄÖÜß .()-]/g, '_');
  const darfGratulieren = (req: FastifyRequest) => can(req, P_JUB.gruss) && mitGeb(req);
  const gratulieren = { preHandler: [requireAuth(P_JUB.gruss), async (req: FastifyRequest) => {
    if (!mitGeb(req)) throw new BusinessError('Gratulieren können nur Benutzer, die auch das Recht „Mitglieder anzeigen“ haben.', 403);
  }] };
  const absender = (req: FastifyRequest) => ({ name: wer(req), email: req.user?.email ?? null });

  app.get('/jubilaeen', lesen, async (req) => {
    const q = z.object({ jahr: jahrFeld.optional() }).parse(req.query);
    const h = heute();
    return { ...(await uebersicht(DB, q.jahr ?? Number(h.slice(0, 4)), h, mitGeb(req))), pflege: can(req, P_JUB.edit), gratulieren: darfGratulieren(req) };
  });

  app.get('/jubilaeen/csv', lesen, async (req, reply) => {
    const q = auswahl.parse(req.query);
    const h = heute();
    const { name, csv } = listeCsv(await uebersicht(DB, q.jahr ?? Number(h.slice(0, 4)), h, mitGeb(req)), q);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${dateiname(name)}.csv"`).send(csv);
  });

  app.get('/jubilaeen/pdf', lesen, async (req, reply) => {
    const q = auswahl.parse(req.query);
    const h = heute();
    const u = await uebersicht(DB, q.jahr ?? Number(h.slice(0, 4)), h, mitGeb(req));
    const { titel, zeilen } = listeWaehlen(u, q);
    const pdf = await jubilaeenPdf(await vereinLesen(), { liste: q.liste, titel, jahr: u.jahr, zeilen, stufen: u.stufen, heute: h });
    return reply.type('application/pdf').header('content-disposition', `inline; filename="${dateiname(titel)}.pdf"`).send(pdf);
  });

  /** aktive Mitglieder zur Auswahl für eine sonstige Ehrung */
  app.get('/jubilaeen/mitglieder', pflege, async () => mitgliederAuswahl(DB));

  // ---------------------------------------------------------------- Ehrungen
  app.post('/jubilaeen/ehrungen', pflege, async (req) => {
    const b = ehrung.parse(req.body);
    return change(req, (tx) => ehrungAnlegen(tx, b, wer(req), heute(), mitGeb(req)), { action: 'EHRUNG' });
  });
  app.put('/jubilaeen/ehrungen/:id', pflege, async (req) => {
    const { id: n } = id.parse(req.params);
    const b = aenderung.parse(req.body);
    return { text: await change(req, (tx) => ehrungAendern(tx, n, b, heute(), mitGeb(req)), { action: 'EHRUNG' }) };
  });
  app.delete('/jubilaeen/ehrungen/:id', pflege, async (req) => {
    const { id: n } = id.parse(req.params);
    return { text: await change(req, (tx) => ehrungLoeschen(tx, n, mitGeb(req)), { action: 'EHRUNG_ZURUECK' }) };
  });

  // ---------------------------------------------------------------- Glückwünsche per E-Mail
  /** Logo und Motive für die E-Mail – öffentlich, damit der Mailclient des Empfängers sie laden kann (keine persönlichen Daten) */
  app.get('/jubilaeen/bild/:name', async (req, reply) => {
    const { name } = z.object({ name: z.string().regex(/^[a-z]+\.png$/) }).parse(req.params);
    const datei = BILDER[name.slice(0, -4)];
    if (!datei) return reply.code(404).send({ message: 'Dieses Bild gibt es nicht.' });
    return reply.type('image/png').header('cache-control', 'public, max-age=604800').send(asset(datei));
  });

  /** Vorbelegung für den Dialog „Gratulieren“: Adresse, Betreff und Text mit den Werten des Mitglieds */
  app.get('/jubilaeen/gruss', gratulieren, async (req) => {
    const q = z.object({ adrnr: z.string().trim().min(1).max(20), art: grussArt, zahl: z.coerce.number().int().min(1).max(MAX_STUFE) }).parse(req.query);
    const v = await vereinLesen();
    const a = await grussVorbereiten(DB, v, q.adrnr, q.art, q.zahl, wer(req), heute());
    const g = (await gruesseLesen(DB)).get(`${q.adrnr}|${q.art}|${q.zahl}`) ?? null;
    const [e] = await DB`select id from tco.ehrungen where adrnr = ${q.adrnr} and art = ${q.art} and zahl = ${q.zahl}`;
    // portal: ohne Portal-Adresse gehen keine Bilder mit (der Mailclient braucht eine öffentliche Adresse)
    // push: kann den Glückwunsch per Push empfangen; pushTitel/pushText: Vorbelegung für „Nur Push“
    const p = grussPushText(v.name, a.art, a.zahl, a.vorname, false);
    return { ...a, gruss: g, motive: MOTIVE, ich: req.user?.email ?? null, verein: v.name, portal: await portalUrl(), ehrungMoeglich: can(req, P_JUB.edit) && a.rund && !e,
      push: await grussPushMoeglich(DB, q.adrnr), pushTitel: p.titel, pushText: p.text };
  });

  /** von Hand nur per Push gratulieren; auf Wunsch zugleich die Ehrung festhalten */
  app.post('/jubilaeen/gruss/push', gratulieren, async (req) => {
    const b = z.object({
      adrnr: z.string().trim().min(1).max(20), art: grussArt, zahl: stufe, titel: z.string().max(120), text: z.string().max(300).default(''), ehrung: z.boolean().default(false),
    }).parse(req.body);
    if (b.ehrung && !can(req, P_JUB.edit)) throw new BusinessError('Ehrungen festhalten dürfen nur Benutzer mit dem Recht „Ehrungen pflegen“.', 403);
    const h = heute();
    const r = await grussPushSenden(DB, await vereinLesen(), b, absender(req), h);
    let text = r.text;
    if (b.ehrung) {
      const [da] = await DB`select id from tco.ehrungen where adrnr = ${b.adrnr} and art = ${b.art} and zahl = ${b.zahl}`;
      if (!da) {
        const e = await change(req, (tx) => ehrungAnlegen(tx, { adrnr: b.adrnr, art: b.art, zahl: b.zahl, anlass: '', geehrt_am: h, geehrt_von: wer(req), notiz: 'Glückwunsch per Push-Nachricht' }, wer(req), h, true), { action: 'EHRUNG' });
        text = `${text} ${e.text}`;
      }
    }
    return { text };
  });

  /** senden (bzw. Testmail an sich selbst); auf Wunsch zugleich die Ehrung festhalten (Recht „Ehrungen pflegen“) */
  app.post('/jubilaeen/gruss', gratulieren, async (req) => {
    const b = gruss.parse(req.body);
    const h = heute();
    const r = await grussSenden(DB, await vereinLesen(), b, absender(req), h);
    let text = r.text;
    if (b.ehrung && !b.test) {
      if (!can(req, P_JUB.edit)) throw new BusinessError('Ehrungen festhalten dürfen nur Benutzer mit dem Recht „Ehrungen pflegen“.', 403);
      const [da] = await DB`select id from tco.ehrungen where adrnr = ${b.adrnr} and art = ${b.art} and zahl = ${b.zahl}`;
      if (!da) {
        const e = await change(req, (tx) => ehrungAnlegen(tx, { adrnr: b.adrnr, art: b.art, zahl: b.zahl, anlass: '', geehrt_am: h, geehrt_von: wer(req), notiz: 'Glückwunsch per E-Mail' }, wer(req), h, true), { action: 'EHRUNG' });
        text = `${text} ${e.text}`;
      }
    }
    return { text, protokoll: r.protokoll };
  });

  /** je Mitglied: Geburtstagsglückwunsch erwünscht oder nicht (in der Liste umschaltbar) */
  app.put('/jubilaeen/wunsch', gratulieren, async (req) => {
    const b = z.object({ adrnr: z.string().trim().min(1).max(20), gratulieren: z.boolean() }).parse(req.body);
    return { text: await change(req, (tx) => grussWunschSetzen(tx, b.adrnr, b.gratulieren, wer(req)), { action: 'KEIN_GLUECKWUNSCH' }) };
  });

  /** „Allen heute gratulieren“: Geburtstage von heute ohne Glückwunsch, jeweils mit der Vorbelegung */
  app.post('/jubilaeen/gruss/heute', gratulieren, async (req) => {
    const b = z.object({ motiv }).parse(req.body);
    return grussHeute(DB, await vereinLesen(), absender(req), heute(), b.motiv);
  });

  // ---------------------------------------------------------------- Einstellungen (Administration → Einstellungen → TC Oberthal)
  app.get('/jubilaeen/einstellungen', pflege, async () => ({ ...(await cfgLesen(DB)), ...(await jobCfgLesen(DB)), vorgabe: VORGABE, max: MAX_STUFE, motive: MOTIVE }));
  app.put('/jubilaeen/einstellungen', pflege, async (req) => {
    const b = stufen.parse(req.body);
    return { text: await change(req, (tx) => cfgSichern(tx, b), { action: 'JUBILAEEN_CFG' }) };
  });
}
