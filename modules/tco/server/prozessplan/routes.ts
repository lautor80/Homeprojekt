import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB, type Db } from '../verein.js';
import { FARBEN, konflikte, LABEL_LAGEN, MAX_KNOTEN, MAX_LINIEN, MAX_SCHRITTE, normalisieren, planFehler, SPALTEN, ZEILEN, type LabelLage, type Prozessplan } from './plan.js';
import { AKTEURE, STANDARDPLAN, SYSTEME } from './standard.js';

/**
 * Berechtigungsobjekte Prozesslandschaft (U-Bahnplan):
 *  - tco.prozessplan:display  Plan ansehen
 *  - tco.prozessplan:edit     Knoten, Bahnhöfe, Linien und Verbindungen einfügen, ändern, löschen; Erklärung und Checkliste je Knoten
 *                             pflegen; auf den Standardplan zurücksetzen
 */
export const P_PP = { display: 'tco.prozessplan:display', edit: 'tco.prozessplan:edit' };

const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const kennung = z.string().regex(/^[A-Za-z0-9_-]{1,24}$/, 'Ungültige Kennung');
const lagen = Object.keys(LABEL_LAGEN) as [LabelLage, ...LabelLage[]];
const planSchema = z.object({
  knoten: z.array(z.object({
    id: kennung, name: z.string().trim().min(1, 'Bitte jeden Knoten benennen.').max(60),
    x: z.number().min(0).max(SPALTEN - 1).multipleOf(0.5), y: z.number().min(0).max(ZEILEN - 1).multipleOf(0.5),
    akteur: z.string().max(12), system: z.string().max(20), app: z.string().trim().max(120), route: z.string().trim().max(160),
    label: z.enum(lagen),
    bahnhof: z.boolean().default(false), erklaerung: z.string().trim().max(4000).default(''),
    schritte: z.array(z.string().trim().min(1, 'Leere Schritte der Checkliste bitte entfernen.').max(300)).max(MAX_SCHRITTE).default([]),
  })).max(MAX_KNOTEN),
  linien: z.array(z.object({
    id: kennung, name: z.string().trim().min(1, 'Bitte jede Linie benennen.').max(80), farbe: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Farbe als #rrggbb'),
    ausloeser: z.string().trim().max(200), ergebnis: z.string().trim().max(200),
    halte: z.array(kennung).max(60), senkrecht: z.array(kennung).max(60),
  })).max(MAX_LINIEN),
  verbindungen: z.array(z.object({ von: kennung, nach: kennung, text: z.string().trim().max(80) })).max(100),
});

interface Zeile { plan: Prozessplan; geaendert_am: string; geaendert_von: string | null }

/** Gespeicherter Plan oder – solange nichts gespeichert ist – der Standardplan */
export async function planLesen(db: Db): Promise<{ plan: Prozessplan; standard: boolean; geaendert_am: string | null; geaendert_von: string | null }> {
  const [z0] = await db<Zeile[]>`select plan, geaendert_am, geaendert_von from tco.prozessplan where id = 1`;
  return z0 ? { plan: normalisieren(z0.plan), standard: false, geaendert_am: z0.geaendert_am, geaendert_von: z0.geaendert_von }
    : { plan: STANDARDPLAN, standard: true, geaendert_am: null, geaendert_von: null };
}

export async function planSpeichern(tx: Db, plan: Prozessplan, von: string): Promise<void> {
  const fehler = planFehler(plan);
  if (fehler.length) throw new BusinessError(fehler.slice(0, 5).join(' '));
  await tx`insert into tco.prozessplan (id, plan, geaendert_am, geaendert_von) values (1, ${tx.json(plan as never)}, now(), ${von})
           on conflict (id) do update set plan = excluded.plan, geaendert_am = now(), geaendert_von = excluded.geaendert_von`;
}

export async function prozessplanRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_PP.display) };
  const pflege = { preHandler: requireAuth(P_PP.edit) };

  app.get('/prozessplan', lesen, async (req) => {
    const d = await planLesen(DB);
    return { ...d, konflikte: konflikte(d.plan), akteure: AKTEURE, systeme: SYSTEME, farben: FARBEN, pflege: can(req, P_PP.edit) };
  });

  app.put('/prozessplan', pflege, async (req) => {
    const plan = planSchema.parse(req.body) as Prozessplan;
    await change(req, (tx) => planSpeichern(tx, plan, wer(req)), { action: 'PP_SPEICHERN' });
    const offen = konflikte(plan).length;
    return { text: offen ? `Plan gespeichert – ${offen} ${offen === 1 ? 'Stelle' : 'Stellen'}, an denen sich Linien ohne gemeinsamen Knoten treffen.` : 'Plan gespeichert.' };
  });

  // Auf den Standardplan zurücksetzen: die gespeicherte Fassung entfällt
  app.delete('/prozessplan', pflege, async (req) => {
    await change(req, async (tx) => { await tx`delete from tco.prozessplan where id = 1`; }, { action: 'PP_STANDARD' });
    return { text: 'Standardplan wiederhergestellt.' };
  });
}
