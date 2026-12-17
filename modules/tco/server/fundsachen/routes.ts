import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { pushAnBenutzer, pushAnRecht, pushStill } from '../../../../server/src/lib/push.js';
import { DB } from '../verein.js';
import { PUSH } from '../push.js';
import {
  abschliessen, aendern, anspruchEntscheiden, anspruchZurueck, cfgLesen, cfgSichern, fotoLesenDb, fundLesen, fundMelden, fundorte, gehoertMir,
  listeLesen, uebernehmen, umlagern, zurueckgeben, type Ich,
} from './logik.js';
import { ABSCHLUSS, P_FUND } from './regeln.js';

/**
 * App „Fundsachen“ (Issue #808).
 *  - Mitglied (melden): GET /fundsachen/liste, GET /fundsachen/:id, POST /fundsachen (Fund melden), POST /fundsachen/:id/meins,
 *                       DELETE /fundsachen/:id/meins, POST /fundsachen/:id/abgeholt, GET /fundsachen/foto/:id, GET /fundsachen/stamm
 *  - Verwalten (edit):  GET /fundsachen?alle=1, PUT /fundsachen/:id, POST /fundsachen/:id/(uebernehmen|entscheiden|umlagern|zurueck|abschliessen),
 *                       GET/PUT /fundsachen/cfg
 */
const ich = (req: FastifyRequest): Ich => ({ id: req.user!.apiKey ? null : req.user!.id, name: req.user!.displayName || req.user!.username });
const pId = z.object({ id: z.coerce.number().int().positive() });
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const ablage = { ablage_id: z.number().int().positive().nullish(), ablage_person: z.string().trim().max(120).nullish() };
const pfad = (id: number) => `/tco/fundsachen?id=${id}`;

export async function fundsachenRoutes(app: FastifyInstance) {
  const melden = { preHandler: requireAuth(P_FUND.melden) };
  const verwalten = { preHandler: requireAuth(P_FUND.edit) };
  const sicht = (req: FastifyRequest) => ({ verwalten: can(req, P_FUND.edit), benutzer: req.user?.apiKey ? null : req.user?.id ?? null });

  app.get('/fundsachen/stamm', melden, async () => {
    const c = await cfgLesen(DB);
    return { fundorte: await fundorte(DB), ablageorte: c.ablageorte.filter((o) => o.aktiv), frist_tage: c.frist_tage };
  });
  app.get('/fundsachen/liste', melden, async (req) => ({ funde: await listeLesen(DB, sicht(req)), verwalten: can(req, P_FUND.edit) }));
  app.get('/fundsachen', verwalten, async (req) => {
    const q = z.object({ alle: z.coerce.boolean().default(false) }).parse(req.query);
    return { funde: await listeLesen(DB, { ...sicht(req), alle: q.alle }) };
  });
  app.get('/fundsachen/cfg', verwalten, async () => cfgLesen(DB));
  app.put('/fundsachen/cfg', verwalten, async (req) => {
    const b = z.object({
      frist_tage: z.coerce.number().int().min(7, 'Frist mindestens 7 Tage.').max(365),
      foto_frist_tage: z.coerce.number().int().min(0).max(730),
      ablageorte: z.array(z.object({ id: z.number().int().positive().nullish(), name: z.string().max(80), aktiv: z.boolean() })).max(50),
    }).parse(req.body);
    return { text: await change(req, (tx) => cfgSichern(tx, b), { action: 'FUND_CFG' }) };
  });
  app.get('/fundsachen/foto/:id', melden, async (req, reply) => {
    const f = await fotoLesenDb(DB, pId.parse(req.params).id, can(req, P_FUND.edit));
    return reply.type(f.mime).header('cache-control', 'private, max-age=86400').send(f.daten);
  });
  app.get('/fundsachen/:id', melden, async (req) => fundLesen(DB, pId.parse(req.params).id, sicht(req)));

  app.post('/fundsachen', { ...melden, bodyLimit: 12 * 1024 * 1024 }, async (req) => {
    const b = z.object({
      beschreibung: z.string().max(500), fundort: z.string().max(120), fund_datum: datum, wertsache: z.boolean().default(false), ...ablage,
      fotos: z.array(z.object({ name: z.string().max(200), data: z.string() })).max(3, 'Höchstens 3 Fotos.').default([]),
    }).parse(req.body);
    const r = await change(req, (tx) => fundMelden(tx, b, ich(req)), { action: 'FUND_MELDEN' });
    pushStill(() => pushAnRecht(P_FUND.edit, PUSH.fundsachen, { titel: `Neuer Fund ${r.nummer}`, text: `${b.beschreibung.slice(0, 120)} (${b.fundort})`, pfad: pfad(r.id) }, req.user?.id));
    return r;
  });
  app.post('/fundsachen/:id/meins', melden, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await change(req, (tx) => gehoertMir(tx, id, ich(req)), { action: 'FUND_ANSPRUCH' });
    pushStill(() => pushAnRecht(P_FUND.edit, PUSH.fundsachen, { titel: `„Gehört mir“: ${r.nummer}`, text: `${ich(req).name}: ${r.beschreibung.slice(0, 120)} – bitte bestätigen`, pfad: pfad(id) }));
    return { text: r.text };
  });
  app.delete('/fundsachen/:id/meins', melden, async (req) => {
    const { id } = pId.parse(req.params);
    return { text: await change(req, (tx) => anspruchZurueck(tx, id, ich(req)), { action: 'FUND_ANSPRUCH' }) };
  });
  /** Besitzer: selbst abgeholt (nur nach Bestätigung, keine Wertsache, nicht bei Person) */
  app.post('/fundsachen/:id/abgeholt', melden, async (req) => {
    const { id } = pId.parse(req.params);
    return { text: await change(req, (tx) => zurueckgeben(tx, id, ich(req), { verwalten: false, empfaenger: null }), { action: 'FUND_ZURUECK' }) };
  });

  // ---------------------------------------------------------------- Verwalten
  app.put('/fundsachen/:id', verwalten, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ beschreibung: z.string().max(500), fundort: z.string().max(120), wertsache: z.boolean(), notiz: z.string().max(500).nullish() }).parse(req.body);
    return { text: await change(req, (tx) => aendern(tx, id, ich(req), { ...b, notiz: b.notiz ?? null }), { action: 'FUND_AENDERN' }) };
  });
  app.post('/fundsachen/:id/uebernehmen', verwalten, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ an: z.boolean().default(true) }).parse(req.body ?? {});
    return { text: await change(req, (tx) => uebernehmen(tx, id, ich(req), b.an), { action: 'FUND_FALL' }) };
  });
  app.post('/fundsachen/:id/entscheiden', verwalten, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ ok: z.boolean(), grund: z.string().trim().max(300).nullish() }).parse(req.body);
    const r = await change(req, (tx) => anspruchEntscheiden(tx, id, ich(req), b.ok, b.grund || null), { action: 'FUND_ANSPRUCH' });
    if (r.an) pushStill(() => pushAnBenutzer([r.an!], PUSH.fundMein, { titel: b.ok ? `Fundsache ${r.nummer} bestätigt` : `Fundsache ${r.nummer}`, text: r.nachricht, pfad: pfad(id) }));
    return { text: r.text };
  });
  app.post('/fundsachen/:id/umlagern', verwalten, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object(ablage).parse(req.body);
    return { text: await change(req, (tx) => umlagern(tx, id, ich(req), b), { action: 'FUND_UMLAGERN' }) };
  });
  app.post('/fundsachen/:id/zurueck', verwalten, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ empfaenger: z.string().trim().max(120).nullish() }).parse(req.body ?? {});
    return { text: await change(req, (tx) => zurueckgeben(tx, id, ich(req), { verwalten: true, empfaenger: b.empfaenger ?? null }), { action: 'FUND_ZURUECK' }) };
  });
  app.post('/fundsachen/:id/abschliessen', verwalten, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ art: z.enum(Object.keys(ABSCHLUSS) as [keyof typeof ABSCHLUSS]), notiz: z.string().max(300).nullish() }).parse(req.body);
    if (!b.art) throw new BusinessError('Bitte wählen, was mit der Sache geschieht.');
    return { text: await change(req, (tx) => abschliessen(tx, id, ich(req), b.art, b.notiz ?? null), { action: 'FUND_ABSCHLUSS' }) };
  });
}
