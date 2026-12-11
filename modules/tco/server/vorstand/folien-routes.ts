import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB } from '../verein.js';
import { P_VS, folienAusVorjahr, folieVerschieben, folienZiele } from './logik.js';
import { heute } from '../format.js';
import { appAktiv } from '../../../../server/src/funktionsschalter.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { DIAGRAMME, katalog, TABELLEN } from '../praesentation/bausteine.js';
import { ausKorb, folienplan } from '../praesentation/erzeugen.js';
import { folienAusTop } from '../praesentation/folie.js';
import { folieAufloesen, folienKontext, folienPptx, sitzungKontext, type FolienKontext } from '../praesentation/folien.js';
import { deckblattFolie, deckblattGewuenscht, deckblattNoetig } from '../praesentation/deckblatt.js';
import { LAYOUTS, eigeneNormalisieren, type FolieDaten, zahlenJahr } from '../praesentation/layouts.js';
import { aufteilungSchema, folieRecht, wer, nr, pId, folieSchema } from './routen-basis.js';

/** Routen der Folien der Vorstandssitzungen: „Folie generieren“ und Eintragsart FOLIE (praesentation/folien.ts) */
export async function folienRoutes(app: FastifyInstance) {
  const pflege = { preHandler: requireAuth(P_VS.edit) };
  /**
   * „Folie generieren“: Folien aus dem TOP – Beschreibung aus den Aufgaben mit Verantwortlich „Präsentation“, sonst aus dem
   * Protokolltext (Regeln in praesentation/folie.ts). Nur die Inhaltsfolien in der TCO-Standardvorlage, ohne Titel- und Schlussfolie.
   */
  app.post('/vorstand/tops/:id/folie', { preHandler: requireAuth(P_VS.folie) }, async (req) => {
    const { id } = pId.parse(req.params);
    const [t] = await DB`select t.id, t.titel, t.text, s.jahr, s.art, coalesce(s.datum, current_date)::text as datum
                           from tco.vs_tops t join tco.vs_sitzungen s on s.id = t.sitzung_id where t.id = ${id}`;
    if (!t) throw new BusinessError('Den Tagesordnungspunkt gibt es nicht (mehr).', 404);
    const aufgaben = await DB`select text, verantwortlich from tco.vs_eintraege where top_id = ${id} and art = 'AUFGABE' order by pos, id`;
    const jahr = Number(t.jahr) ? zahlenJahr(t.art as string, Number(t.jahr)) : Number(heute().slice(0, 4));
    const kpis = new Set((await katalog(DB, jahr)).kpis.map((k) => k.key));
    const adresse = (await portalUrl())?.replace(/^https?:\/\//, '') ?? '';
    const r = folienAusTop({ titel: t.titel as string, text: (t.text as string) ?? null, aufgaben: aufgaben.map((a) => ({ text: a.text as string, verantwortlich: (a.verantwortlich as string) ?? null })) },
      { kpi: (k) => kpis.has(k), diagramm: (k) => !!DIAGRAMME[k], tabelle: (k) => !!TABELLEN[k] },
      { aktiv: (app) => appAktiv('tco', app), adresse });
    const datei = await ausKorb(DB, r.eintraege, { jahr, titel: t.titel as string }, { rahmen: false });
    const name = `${(t.titel as string).replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Folie'}.pptx`;
    return { name, datei: datei.toString('base64'), folien: folienplan(r.eintraege).length, thema: r.thema, quelle: r.quelle, hinweise: r.hinweise };
  });

  // ---------------------------------------------------------------- Folien (Eintragsart FOLIE, praesentation/folien.ts)
  const folieRechte = { preHandler: requireAuth(P_VS.folie) };
  const folieAntwort = (name: string, r: { datei: Buffer; hinweise: string[]; anzahl: number }) =>
    ({ name: `${name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Folien'}.pptx`, datei: r.datei.toString('base64'), folien: r.anzahl, hinweise: r.hinweise });
  const kontext = async (topId: number) => {
    const k = await folienKontext(DB, topId);
    if (!k) throw new BusinessError('Den Tagesordnungspunkt gibt es nicht (mehr).', 404);
    return k;
  };
  /** gesicherte Folien (Einträge) mit Kontext, Reihenfolge TOP, dann Eintrag */
  const gesicherte = async (wo: { eintrag?: number; top?: number; sitzung?: number }) => {
    const rows = await DB`
      select x.id, x.top_id, x.text, x.folie from tco.vs_eintraege x join tco.vs_tops t on t.id = x.top_id
       where x.art = 'FOLIE'
         and (${wo.eintrag ?? null}::int is null or x.id = ${wo.eintrag ?? null}::int)
         and (${wo.top ?? null}::int is null or x.top_id = ${wo.top ?? null}::int)
         and (${wo.sitzung ?? null}::int is null or t.sitzung_id = ${wo.sitzung ?? null}::int)
       order by t.pos, t.id, x.pos, x.id`;
    const k = new Map<number, FolienKontext>();
    const out: { folie: Partial<FolieDaten>; kontext: FolienKontext }[] = [];
    for (const r of rows) {
      const tid = Number(r.top_id);
      if (!k.has(tid)) k.set(tid, await kontext(tid));
      out.push({ folie: { ...(r.folie as FolieDaten), titel: r.text as string }, kontext: k.get(tid)! });
    }
    return out;
  };

  /** Folie im TOP nach oben/unten schieben */
  app.post('/vorstand/eintraege/:id/verschieben', pflege, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ richtung: z.union([z.literal(-1), z.literal(1)]) }).parse(req.body);
    const ok = await change(req, (tx) => folieVerschieben(tx, id, b.richtung, wer(req)), { action: 'VS_EINTRAG' });
    return { verschoben: ok };
  });
  /** „Zur Folie“ (aus jedem Diagramm): Sitzungen mit offenem Protokoll und ihre Tagesordnungspunkte */
  app.get('/vorstand/folien/ziele', { preHandler: requireAuth(P_VS.folie) }, async (req) => {
    if (!can(req, P_VS.edit)) return { sitzungen: [] };
    return { sitzungen: await folienZiele(DB) };
  });

  /** Layouts und Inhalte zur Auswahl (Katalog der Präsentationen) */
  app.get('/vorstand/folien/katalog', folieRechte, async (req) => {
    const q = z.object({ jahr: z.coerce.number().int().min(2000).max(2100).default(() => Number(heute().slice(0, 4))) }).parse(req.query);
    return { layouts: LAYOUTS, eigene: await eigeneLayouts(), ...(await katalog(DB, q.jahr)) };
  });

  // ---------------------------------------------------------------- eigene Layouts (#655)
  /** gesicherte eigene Layouts (frei angeordnete Bereiche), nach Name */
  const eigeneLayouts = async () => (await DB`
      select id, name, bereiche, coalesce(geaendert_von, angelegt_von) as von, coalesce(geaendert_am, angelegt_am) as am
        from tco.vs_folien_layouts order by name`)
    .map((r) => ({ id: Number(r.id), name: r.name as string, bereiche: eigeneNormalisieren({ bereiche: r.bereiche }).bereiche, von: (r.von as string) ?? null, am: r.am as Date }));
  app.get('/vorstand/folien/layouts', folieRechte, async () => ({ eigene: await eigeneLayouts() }));
  /** eigenes Layout sichern; gleicher Name = überschreiben (gesicherte Folien behalten ihre Kopie der Aufteilung) */
  app.post('/vorstand/folien/layouts', { preHandler: requireAuth(P_VS.edit) }, async (req) => {
    folieRecht(req, 'FOLIE');
    const b = aufteilungSchema.extend({ name: z.string().trim().min(1, 'Bitte einen Namen angeben.').max(80) }).parse(req.body);
    const bereiche = eigeneNormalisieren(b).bereiche;
    const [r] = await change(req, (tx) => tx`
      insert into tco.vs_folien_layouts (name, bereiche, angelegt_von) values (${b.name}, ${tx.json(bereiche as never)}, ${wer(req)})
      on conflict (name) do update set bereiche = excluded.bereiche, geaendert_am = now(), geaendert_von = excluded.angelegt_von
      returning id, (xmax <> 0) as geaendert`, { action: 'VS_FOLIEN_LAYOUT', reason: b.name });
    return { id: Number(r.id), text: `Layout „${b.name}“ ${r.geaendert ? 'aktualisiert' : 'gesichert'}.` };
  });
  app.delete('/vorstand/folien/layouts/:id', { preHandler: requireAuth(P_VS.edit) }, async (req) => {
    folieRecht(req, 'FOLIE');
    const { id } = pId.parse(req.params);
    const [r] = await DB`select name from tco.vs_folien_layouts where id = ${id}`;
    if (!r) throw new BusinessError('Dieses Layout gibt es nicht (mehr).', 404);
    await change(req, (tx) => tx`delete from tco.vs_folien_layouts where id = ${id}`, { action: 'VS_FOLIEN_LAYOUT', reason: r.name as string });
    return { text: `Layout „${r.name}“ gelöscht. Folien, die es nutzen, bleiben unverändert.` };
  });
  /** Voransicht einer (auch ungesicherten) Folie: Inhalte je Bereich mit den Daten von heute */
  app.post('/vorstand/folien/voransicht', folieRechte, async (req) => {
    const b = z.object({ top_id: nr, folie: folieSchema }).parse(req.body);
    return (await folieAufloesen(DB, b.folie, await kontext(b.top_id))).vorschau;
  });
  /** ungesicherte Folie aus der Pflegemaske herunterladen */
  app.post('/vorstand/folien/pptx', folieRechte, async (req) => {
    const b = z.object({ top_id: nr, folie: folieSchema }).parse(req.body);
    return folieAntwort(b.folie.titel || 'Folie', await folienPptx(DB, [{ folie: b.folie, kontext: await kontext(b.top_id) }]));
  });
  app.post('/vorstand/eintraege/:id/pptx', folieRechte, async (req) => {
    const { id } = pId.parse(req.params);
    const l = await gesicherte({ eintrag: id });
    if (!l.length) throw new BusinessError('Die Folie gibt es nicht (mehr).', 404);
    return folieAntwort(l[0].folie.titel || 'Folie', await folienPptx(DB, l));
  });
  app.post('/vorstand/tops/:id/folien/pptx', folieRechte, async (req) => {
    const { id } = pId.parse(req.params);
    const l = await gesicherte({ top: id });
    if (!l.length) throw new BusinessError('Dieser Tagesordnungspunkt hat keine Folien.');
    return folieAntwort(`Folien TOP ${l[0].kontext.top_nr} ${l[0].kontext.top_titel}`, await folienPptx(DB, l));
  });
  /**
   * Alle Folien der Sitzung; vorn ein Deckblatt (L25), wenn die erste Folie keine Titelfolie (L11/L25) ist.
   * `deckblatt: false` (Body oder Query) schaltet es ab. Ohne Folien: nur das Deckblatt (sonst Fehler).
   */
  app.post('/vorstand/sitzungen/:id/folien/pptx', folieRechte, async (req) => {
    const { id } = pId.parse(req.params);
    const l = await gesicherte({ sitzung: id });
    const deck = deckblattNoetig(deckblattGewuenscht(req.body, req.query), l);
    if (!l.length && !deck) throw new BusinessError('Diese Sitzung hat keine Folien.');
    const sk = await sitzungKontext(DB, id);
    if (!sk) throw new BusinessError('Die Sitzung gibt es nicht (mehr).', 404);
    const liste = deck ? [{ folie: deckblattFolie(), kontext: sk }, ...l] : l;
    return folieAntwort(`Folien ${sk.sitzung_nr} ${sk.sitzung_titel}`, await folienPptx(DB, liste));
  });
  /** Folien des gleichnamigen bzw. verketteten TOP der letzten früheren Sitzung derselben Art übernehmen */
  app.post('/vorstand/tops/:id/folien/vorjahr', { preHandler: requireAuth(P_VS.edit) }, async (req) => {
    const { id } = pId.parse(req.params);
    folieRecht(req, 'FOLIE');
    const n = await change(req, (tx) => folienAusVorjahr(tx, id, wer(req)), { action: 'VS_EINTRAG' });
    return { anzahl: n, text: n ? `${n} ${n === 1 ? 'Folie' : 'Folien'} aus der letzten Sitzung übernommen.` : 'In der letzten Sitzung dieser Art gab es zu diesem Punkt keine Folien.' };
  });
}
