import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { corePermissions } from '../../../../server/src/permissions.js';
import { activeModules } from '../../../../server/src/modules.js';
import { DB, plAktiv, vereinLesen } from '../verein.js';
import {
  bereicheLesen, dokumentPruefen, MIN_ZEICHEN, P_DS, sichtbareBereiche, suchen, suchZugang, suchZwischenspeicherLeeren, ZEITLIMIT_MS,
} from './logik.js';

export { P_DS } from './logik.js';

const sichtbarFuer = async (req: FastifyRequest) => sichtbareBereiche(await bereicheLesen(DB), (r) => can(req, r));

/**
 * Dokumentensuche (Dokumente → Dokumentensuche): Livesuche im Volltext von Paperless, Dokument im Portal öffnen,
 * Suchbereiche pflegen. Die Suche nutzt auch der Linkdialog der Anlagen („In Paperless suchen“).
 */
export async function dokumentsucheRoutes(app: FastifyInstance) {
  const suchen_ = { preHandler: requireAuth(P_DS.display) };
  const admin = { preHandler: requireAuth(P_DS.admin) };
  const angemeldet = { preHandler: requireAuth() };

  /** Livesuche: ab MIN_ZEICHEN Zeichen (Dokumentnummer schon ab einer Ziffer), nur in den Bereichen des Benutzers */
  app.get('/dokumentsuche', suchen_, async (req) => {
    const { q } = z.object({ q: z.string().max(200).default('') }).parse(req.query);
    const v = await vereinLesen();
    if (!plAktiv(v)) return { treffer: [], hinweis: 'Paperless ist nicht eingerichtet (Administration → Schnittstellen).' };
    const sichtbar = await sichtbarFuer(req);
    if (sichtbar && !sichtbar.length) return { treffer: [], hinweis: 'Für dich ist noch kein Suchbereich freigegeben. Der Administrator legt die Bereiche in der Dokumentensuche fest.' };
    if (q.trim().length < MIN_ZEICHEN && !/^\d{1,8}$/.test(q.trim())) return { treffer: [], hinweis: null };
    try {
      return { treffer: await suchen(suchZugang(v), sichtbar, q), hinweis: null };
    } catch (e) {
      req.log.warn({ err: e }, 'Dokumentensuche: Paperless antwortet nicht');
      const zeit = /timeout|abort/i.test((e as Error).message);
      return { treffer: [], hinweis: zeit ? `Paperless hat nicht innerhalb von ${ZEITLIMIT_MS / 1000} Sekunden geantwortet. Bitte gleich noch einmal versuchen.` : (e as Error).message };
    }
  });

  /**
   * Dokument öffnen (Vorschau, meist PDF). Nur angemeldet – das Recht prüft der Suchbereich: Links aus Anlagen öffnet so jeder,
   * der den Bereich des Dokuments sehen darf, auch ohne die App Dokumentensuche.
   */
  app.get('/dokumentsuche/dokument/:id', angemeldet, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive().max(99_999_999) }).parse(req.params);
    const v = await vereinLesen();
    const pl = suchZugang(v);
    const ok = await dokumentPruefen(pl, await sichtbarFuer(req), id);
    if (!ok) throw new BusinessError(`Dokument ${id} gibt es in Paperless nicht, oder es liegt in keinem Suchbereich, den du sehen darfst.`, 404);
    const d = await pl.vorschau(id);
    return reply.type(d.contentType).header('content-disposition', `inline; filename="${encodeURIComponent(d.filename)}"`)
      .header('cache-control', 'private, no-store').send(d.data);
  });

  // ---------------------------------------------------------------- Suchbereiche
  app.get('/dokumentsuche/bereiche', suchen_, async (req) => {
    const bereiche = await bereicheLesen(DB);
    const darfPflegen = can(req, P_DS.admin);
    // Namen aus Paperless zur Auswahl und zur Prüfung, ob der Bereich greift
    let typen: string[] = [], pfade: string[] = [], fehler: string | null = null;
    if (darfPflegen) {
      try {
        const pl = suchZugang(await vereinLesen());
        typen = (await pl.liste('document_types')).map((x) => x.name).sort((a, b) => a.localeCompare(b, 'de'));
        pfade = (await pl.liste('storage_paths')).map((x) => x.name).sort((a, b) => a.localeCompare(b, 'de'));
      } catch (e) { fehler = (e as Error).message; }
    }
    const rechte = darfPflegen ? [...corePermissions.map((p) => ({ ...p, modul: 'Basis' })), ...activeModules().flatMap((m) => m.permissions.map((p) => ({ ...p, modul: m.name })))]
      .map((p) => ({ id: p.id, text: `${p.area ?? p.modul} → ${p.app ?? ''}: ${p.text}` })) : [];
    return {
      bereiche: bereiche.map((b) => ({ ...b, meins: can(req, P_DS.alle) || can(req, b.recht) })),
      alle: can(req, P_DS.alle), pflege: darfPflegen, typen, pfade, rechte, fehler,
    };
  });

  const bereichSchema = z.object({
    bezeichnung: z.string().trim().min(1, 'Bitte den Bereich benennen.').max(120),
    dokumenttyp: z.string().trim().max(200).nullish().transform((x) => x || null),
    speicherpfad: z.string().trim().max(200).nullish().transform((x) => x || null),
    recht: z.string().trim().min(1, 'Bitte das Portalrecht wählen.').max(120),
    sort: z.coerce.number().int().default(0),
  }).refine((b) => b.dokumenttyp || b.speicherpfad, 'Bitte Dokumenttyp oder Speicherpfad angeben.');

  app.post('/dokumentsuche/bereiche', admin, async (req) => {
    const b = bereichSchema.parse(req.body);
    const r = await change(req, async (tx) => (await tx`insert into tco.ds_bereich ${tx(b)} returning id`)[0].id as number, { action: 'DS_BEREICH', reason: b.bezeichnung });
    suchZwischenspeicherLeeren();
    return { id: r, text: `Suchbereich „${b.bezeichnung}“ angelegt.` };
  });
  app.put('/dokumentsuche/bereiche/:id', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const b = bereichSchema.parse(req.body);
    const n = await change(req, async (tx) => (await tx`update tco.ds_bereich set ${tx(b)} where id = ${id}`).count, { action: 'DS_BEREICH', reason: b.bezeichnung });
    if (!n) throw new BusinessError('Diesen Suchbereich gibt es nicht mehr.', 404);
    suchZwischenspeicherLeeren();
    return { text: `Suchbereich „${b.bezeichnung}“ gespeichert.` };
  });
  app.delete('/dokumentsuche/bereiche/:id', admin, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    await change(req, (tx) => tx`delete from tco.ds_bereich where id = ${id}`, { action: 'DS_BEREICH', reason: String(id) });
    suchZwischenspeicherLeeren();
    return { text: 'Suchbereich gelöscht.' };
  });
}
