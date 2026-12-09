/**
 * App „Diagramm-Baukasten“ (Vorstand → Diagramm-Baukasten): eigene Diagramme aus Reihen der Eigenen Werte und des Katalogs.
 *
 *   GET    /baukasten/reihen               verfügbare Reihen (nur lesbare Quellen) mit Bereich, Einheit, Bestand/Fluss
 *   GET    /baukasten/diagramme            gesicherte Diagramme (nur mit Leserecht aller eingeschalteten Reihen)
 *   GET    /baukasten/diagramme/:id        eine Definition
 *   POST   /baukasten/vorschau             Definition berechnen ({ titel, definition, jahr, basis? }) – Diagramm und Tabelle;
 *                                          basis = ungesicherte Auswertung des Designers für die Reihen BASIS:<spalte>
 *   POST/PUT/DELETE /baukasten/diagramme   anlegen, ändern, löschen (tco.baukasten:edit)
 * Gespeichert wird nur die Definition (tco.baukasten_diagramme); Werte werden immer frisch berechnet.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB } from '../verein.js';
import { heute } from '../format.js';
import type { Darf } from '../werte/rechnen.js';
import { artVon, edAktiv, P_BK } from './katalog.js';
import { basisReihe, ewReihe, katalogReihe, type BkDefinition } from './modell.js';
import { definitionSchema as ewDefinitionSchema } from '../werte/schema.js';
import { AbfrageFehler } from '../werte/abfrage.js';
import { KeinRecht } from '../werte/rechnen.js';
import { diagrammBerechnen, fehlendesRecht, verfuegbareReihen } from './quellen.js';
import { alsTabelle } from './raster.js';
import { definitionSchema, diagrammKopf } from './schema.js';

export { P_BK } from './katalog.js';

const darfVon = (req: FastifyRequest): Darf => (r) => can(req, r);
const pId = z.object({ id: z.coerce.number().int().positive() });
const jahr = z.coerce.number().int().min(2000).max(2100);

export async function baukastenRoutes(app: FastifyInstance) {
  const sehen = { preHandler: requireAuth(P_BK.display) };
  const pflegen = { preHandler: requireAuth(P_BK.edit) };

  app.get('/baukasten/reihen', sehen, async (req) => verfuegbareReihen(DB, darfVon(req)));

  const zeileLesen = async (id: number) => {
    const [r] = await DB`select id, titel, definition, angelegt_am, angelegt_von, geaendert_am, geaendert_von from tco.baukasten_diagramme where id = ${id}`;
    if (!r) throw new BusinessError('Dieses Diagramm gibt es nicht (mehr).', 404);
    return r;
  };

  app.get('/baukasten/diagramme', sehen, async (req) => {
    const darf = darfVon(req);
    const l = await DB`select id, titel, definition, angelegt_am, angelegt_von, geaendert_am, geaendert_von from tco.baukasten_diagramme order by titel, id`;
    const out = [];
    for (const r of l) {
      const d = r.definition as BkDefinition;
      if (await fehlendesRecht(DB, d, darf)) continue;
      out.push({
        id: Number(r.id), titel: r.titel, art: artVon(d), reihen: d.reihen.filter((x) => x.an).length, zeitraum: d.zeitraum, raster: d.raster, basis: d.basis ?? null,
        angelegt_am: r.angelegt_am, angelegt_von: r.angelegt_von, geaendert_am: r.geaendert_am, geaendert_von: r.geaendert_von,
      });
    }
    return { praesentation: edAktiv(), diagramme: out };
  });

  app.get('/baukasten/diagramme/:id', sehen, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await zeileLesen(id);
    const fehlt = await fehlendesRecht(DB, r.definition as BkDefinition, darfVon(req));
    if (fehlt) throw new BusinessError(fehlt, 403);
    return { id: Number(r.id), titel: r.titel, definition: r.definition, angelegt_am: r.angelegt_am, angelegt_von: r.angelegt_von, geaendert_am: r.geaendert_am, geaendert_von: r.geaendert_von };
  });

  app.post('/baukasten/vorschau', sehen, async (req) => {
    const b = z.object({ titel: z.string().max(200).optional(), definition: definitionSchema, jahr: jahr.optional(), basis: ewDefinitionSchema.optional() }).parse(req.body);
    const titel = b.titel?.trim() || 'Diagramm';
    const basis = b.basis ? { name: titel, definition: b.basis } : null;
    const fehlt = await fehlendesRecht(DB, b.definition, darfVon(req), basis);
    if (fehlt) throw new BusinessError(fehlt, 403);
    try {
      const d = await diagrammBerechnen(DB, titel, b.definition, b.jahr ?? Number(heute().slice(0, 4)), darfVon(req), undefined, basis);
      return { diagramm: d, tabelle: alsTabelle(d) };
    } catch (e) {
      if (e instanceof KeinRecht) throw new BusinessError(e.message, 403);
      if (e instanceof AbfrageFehler) throw new BusinessError(e.message);
      throw e;
    }
  });

  /** Beim Sichern: jede Reihe muss es geben und der Benutzer muss sie lesen dürfen */
  const pruefen = async (req: FastifyRequest, d: BkDefinition) => {
    const ew = d.reihen.map((r) => ewReihe(r.id)?.def).filter((x): x is number => !!x);
    for (const r of d.reihen) {
      if (basisReihe(r.id)) throw new BusinessError('Die Auswertung zuerst sichern – Reihen BASIS:… gibt es nur in der Vorschau.');
      if (!katalogReihe(r.id) && !ewReihe(r.id)) throw new BusinessError(`Die Reihe ${r.id} gibt es nicht.`);
    }
    if (d.basis && !(await DB`select 1 from tco.werte_definitionen where id = ${d.basis}`).length) throw new BusinessError(`Den Eigenen Wert ${d.basis} gibt es nicht.`);
    if (ew.length) {
      const da = new Set((await DB`select id from tco.werte_definitionen where id = any(${[...new Set(ew)]}) and definition->'gruppierung'->>'art' = 'ZEIT'`).map((x) => Number(x.id)));
      const fehlt = ew.find((x) => !da.has(x));
      if (fehlt) throw new BusinessError(`Den Eigenen Wert ${fehlt} gibt es nicht oder er ist nicht nach Zeit gruppiert.`);
    }
    const ohne = await fehlendesRecht(DB, { ...d, reihen: d.reihen.map((r) => ({ ...r, an: true })) }, darfVon(req));
    if (ohne) throw new BusinessError(ohne, 403);
  };

  app.post('/baukasten/diagramme', pflegen, async (req) => {
    const b = diagrammKopf.parse(req.body);
    await pruefen(req, b.definition);
    const [r] = await change(req, (tx) => tx`
      insert into tco.baukasten_diagramme (titel, definition, angelegt_von)
      values (${b.titel}, ${tx.json(b.definition as never)}, ${req.user!.username}) returning id`, { action: 'BAUKASTEN_DIA' });
    return { id: Number(r.id), schluessel: `ED_${r.id}`, text: `„${b.titel}“ gesichert.` };
  });

  app.put('/baukasten/diagramme/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = diagrammKopf.parse(req.body);
    await zeileLesen(id);
    await pruefen(req, b.definition);
    await change(req, (tx) => tx`
      update tco.baukasten_diagramme set titel = ${b.titel}, definition = ${tx.json(b.definition as never)}, geaendert_am = now(), geaendert_von = ${req.user!.username}
       where id = ${id}`, { action: 'BAUKASTEN_DIA' });
    return { id, schluessel: `ED_${id}`, text: `„${b.titel}“ gesichert.` };
  });

  app.delete('/baukasten/diagramme/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await zeileLesen(id);
    // Verwendung in Folien der Vorstandssitzungen (Schlüssel ED_<id>)
    const [f] = await DB`select count(*)::int as n from tco.vs_eintraege where folie is not null and folie::text ~ ${`"ED_${id}"`}`;
    await change(req, (tx) => tx`delete from tco.baukasten_diagramme where id = ${id}`, { action: 'BAUKASTEN_DIA', reason: r.titel as string });
    return { text: `„${r.titel}“ gelöscht.${f.n ? ` In ${f.n} Folie${f.n === 1 ? '' : 'n'} steht jetzt „gibt es nicht“ statt des Diagramms.` : ''}` };
  });
}
