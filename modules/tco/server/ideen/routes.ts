import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { sql } from '../../../../server/src/db.js';
import { pushAnBenutzer, pushAnRecht, pushStill } from '../../../../server/src/lib/push.js';
import { DB } from '../verein.js';
import { PUSH } from '../push.js';
import { P_VS } from '../vorstand/logik.js';
import { aendern, antworten, ausblenden, einreichen, einreicherBenutzer, fotoLesenDb, inThema, istAnonym, listeLesen, loeschen, standSetzen, stimmen, type Wer } from './logik.js';
import { KATEGORIEN, P_IDEE, SORTIERUNG, STATUS } from './regeln.js';

/**
 * App „Ideenbox“ (Issue #809).
 *  - Mitglieder (tco.ideen:edit): GET /ideen, POST /ideen, PUT und DELETE /ideen/:id (nur die eigene, bis der Vorstand reagiert), POST /ideen/:id/stimme, GET /ideen/:id/foto
 *  - Vorstand: GET /ideen/vorstand (ansehen), POST /ideen/:id/(thema|antwort|stand|ausblenden) (Vorstandssitzungen pflegen)
 * Der Einreicher steht in keiner Antwort – nur „mein“ für ihn selbst. Anonyme Ideen entstehen, ändern sich und
 * verschwinden ohne Änderungsbeleg der Person.
 */
const wer = (req: FastifyRequest): Wer => ({ id: req.user!.apiKey ? null : req.user!.id, name: req.user!.displayName || req.user!.username });
const pId = z.object({ id: z.coerce.number().int().positive() });
const KAT = Object.keys(KATEGORIEN) as [keyof typeof KATEGORIEN];
const INHALT = {
  titel: z.string().max(120, 'Der Titel darf höchstens 120 Zeichen haben.'), text: z.string().max(4000, 'Höchstens 4000 Zeichen.'),
  kategorie: z.enum(KAT, { message: 'Bitte eine Kategorie wählen.' }), foto: z.object({ name: z.string().max(200), data: z.string() }).nullish(),
};
const ST = Object.keys(STATUS) as [keyof typeof STATUS];

export async function ideenRoutes(app: FastifyInstance) {
  const mitglied = { preHandler: requireAuth(P_IDEE.edit) };
  const vorstand = { preHandler: requireAuth(P_VS.display) };
  const pflege = { preHandler: requireAuth(P_VS.edit) };
  /** Nachricht an den Einreicher – auch bei anonymen Ideen (der Benutzer verlässt den Server nicht) */
  const anEinreicher = (id: number, titel: string, text: string) => pushStill(async () => {
    const u = await einreicherBenutzer(DB, id);
    if (u) await pushAnBenutzer([u], PUSH.ideeMein, { titel, text, pfad: '/tco/ideen?reiter=meine' });
  });

  app.get('/ideen', mitglied, async (req) => {
    const q = z.object({ sortierung: z.enum(SORTIERUNG).default('zustimmung') }).parse(req.query);
    return { ideen: await listeLesen(DB, { benutzer: wer(req).id, vorstand: false, sortierung: q.sortierung }), kategorien: KATEGORIEN, vorstand: can(req, P_VS.display) };
  });
  app.get('/ideen/vorstand', vorstand, async (req) => ({
    ideen: await listeLesen(DB, { benutzer: wer(req).id, vorstand: true, sortierung: 'stand' }), kategorien: KATEGORIEN, pflege: can(req, P_VS.edit),
  }));
  app.get('/ideen/:id/foto', mitglied, async (req, reply) => {
    const f = await fotoLesenDb(DB, pId.parse(req.params).id, can(req, P_VS.display));
    return reply.type(f.mime).header('cache-control', 'private, max-age=86400').send(f.daten);
  });
  app.post('/ideen', { ...mitglied, bodyLimit: 6 * 1024 * 1024 }, async (req) => {
    const b = z.object({ ...INHALT, anonym: z.boolean().default(false) }).parse(req.body);
    const w = wer(req);
    // anonym: bewusst ohne Änderungsbeleg (withChange/change) – der Beleg würde Person und Idee verbinden
    const r = b.anonym ? await sql.begin((tx) => einreichen(tx as never, b, w)) : await change(req, (tx) => einreichen(tx, b, w), { action: 'IDEE_EINREICHEN' });
    pushStill(() => pushAnRecht(P_VS.display, PUSH.ideeNeu, { titel: `Neue Idee: ${b.titel.slice(0, 80)}`, text: `${KATEGORIEN[b.kategorie]} – ${b.text.slice(0, 120)}`, pfad: '/tco/vorstand?tab=ideen' }, w.id));
    return r;
  });
  /** Eigene Idee: anonyme bewusst ohne Änderungsbeleg der Person (wie beim Einreichen) */
  const eigene = async (req: FastifyRequest, id: number, action: string, fn: (tx: typeof DB) => Promise<string>) => ({
    text: await istAnonym(DB, id) ? await sql.begin((tx) => fn(tx as never)) : await change(req, (tx) => fn(tx as never), { action }),
  });
  app.put('/ideen/:id', { ...mitglied, bodyLimit: 6 * 1024 * 1024 }, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object(INHALT).parse(req.body);
    return eigene(req, id, 'IDEE_AENDERN', (tx) => aendern(tx, id, b, wer(req)));
  });
  app.delete('/ideen/:id', mitglied, async (req) => {
    const { id } = pId.parse(req.params);
    return eigene(req, id, 'IDEE_LOESCHEN', (tx) => loeschen(tx, id, wer(req)));
  });
  app.post('/ideen/:id/stimme', mitglied, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ an: z.boolean() }).parse(req.body);
    // ohne Änderungsbeleg: wer wofür stimmt, steht nirgends sonst
    const n = await sql.begin((tx) => stimmen(tx as never, id, wer(req).id, b.an));
    return { stimmen: n };
  });

  // ---------------------------------------------------------------- Vorstand
  app.post('/ideen/:id/thema', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await change(req, (tx) => inThema(tx, id, wer(req)), { action: 'IDEE_THEMA' });
    anEinreicher(id, 'Deine Idee ist im Vorstand', r.nachricht);
    return { text: r.text, thema_id: r.thema_id };
  });
  app.post('/ideen/:id/antwort', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ text: z.string().max(2000) }).parse(req.body);
    const r = await change(req, (tx) => antworten(tx, id, b.text, wer(req)), { action: 'IDEE_ANTWORT' });
    anEinreicher(id, 'Antwort auf deine Idee', r.nachricht);
    return { text: r.text };
  });
  app.post('/ideen/:id/stand', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ status: z.enum(ST), begruendung: z.string().max(1000).nullish() }).parse(req.body);
    const r = await change(req, (tx) => standSetzen(tx, id, b.status, b.begruendung ?? null, wer(req)), { action: 'IDEE_STAND' });
    if (r.nachricht) anEinreicher(id, 'Neuer Stand deiner Idee', r.nachricht);
    return { text: r.text };
  });
  app.post('/ideen/:id/ausblenden', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ aus: z.boolean(), grund: z.string().max(500).nullish() }).parse(req.body);
    if (b.aus && !b.grund?.trim()) throw new BusinessError('Bitte begründen, warum der Beitrag ausgeblendet wird.');
    return { text: await change(req, (tx) => ausblenden(tx, id, b.aus, b.grund ?? null, wer(req)), { action: 'IDEE_MODERATION', reason: b.grund ?? undefined }) };
  });
}
