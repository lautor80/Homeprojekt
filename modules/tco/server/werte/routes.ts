/**
 * App „Eigene Werte“ (Vorstand → Eigene Werte) und Kapitel „Eigene Werte: Datenquellen“ der Einstellungen.
 *
 *   GET    /werte/quellen                  freigegebene Quellen, die der Benutzer lesen darf, mit Feldern und Verknüpfungen
 *   GET    /werte/quellen/:tabelle         Felder einer Quelle
 *   GET    /werte/definitionen             gesicherte Definitionen (nur mit Leserecht der Quelle)
 *   GET    /werte/definitionen/:id         eine Definition
 *   GET    /werte/definitionen/:id/ergebnis?jahr=   berechnen (Kachel, Diagramm, Tabelle)
 *   POST   /werte/vorschau                 ungesicherte Definition berechnen
 *   POST/PUT/DELETE /werte/definitionen    anlegen, ändern, löschen (tco.werte:edit)
 *   GET    /werte/datenquellen             alle Tabellen mit Status, Leserecht, Feldern (tco.werte:admin)
 *   PUT    /werte/datenquellen/:tabelle    freigeben/sperren, Leserecht, gesperrte Felder, Feldtexte (tco.werte:admin)
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB } from '../verein.js';
import { heute } from '../format.js';
import { stilVorgabe } from '../praesentation/stil.js';
import { AbfrageFehler } from './abfrage.js';
import { diagramm, kacheln, tabelle, type Ergebnis } from './ergebnis.js';
import { ewAktiv, gruppeText, P_WERTE } from './katalog.js';
import type { Definition, Quelle } from './modell.js';
import { berechnen, KeinRecht, pruefen, type Darf } from './rechnen.js';
import { definitionKopf, definitionSchema, freigabeSchema } from './schema.js';
import { ohneRecht, verzeichnisLaden, verzeichnisVergessen } from './verzeichnis.js';

export { P_WERTE } from './katalog.js';

const darfVon = (req: FastifyRequest): Darf => (r) => can(req, r);
const lesbar = (q: Quelle | undefined, darf: Darf) => !!q && q.freigegeben && !!q.leserecht && darf(q.leserecht);
const jahrQ = z.object({ jahr: z.coerce.number().int().min(2000).max(2100).default(() => Number(heute().slice(0, 4))) });
const pId = z.object({ id: z.coerce.number().int().positive() });

/** fachliche Fehler der Berechnung → Meldung an die Oberfläche */
async function fachlich<T>(f: () => Promise<T> | T): Promise<T> {
  try { return await f(); } catch (e) {
    if (e instanceof KeinRecht) throw new BusinessError(e.message, 403);
    if (e instanceof AbfrageFehler) throw new BusinessError(e.message);
    throw e;
  }
}

/** Quelle für den Designer: nur verwendbare Felder, nur lesbare Verknüpfungen */
function quelleAusgabe(quellen: Map<string, Quelle>, q: Quelle, darf: Darf) {
  const felder = (x: Quelle) => x.spalten.filter((s) => !s.gesperrt).map((s) => ({ name: s.name, typ: s.typ, text: s.text }));
  return {
    tabelle: q.tabelle, name: q.name, beschreibung: q.beschreibung, personenbezogen: !!q.person, zeitfeld: q.zeitfeld, bisfeld: q.bisfeld,
    felder: felder(q),
    verknuepfungen: q.verknuepfungen.filter((v) => lesbar(quellen.get(v.tabelle), darf)).map((v) => {
      const z = quellen.get(v.tabelle)!;
      return { feld: v.feld, tabelle: v.tabelle, name: z.name, personenbezogen: !!z.person, felder: felder(z) };
    }),
    // Tabellen „hat viele“ (#656): nur lesbare; ihre Felder für Werte und Bedingungen
    kinder: (q.kinder ?? []).filter((k) => lesbar(quellen.get(k.tabelle), darf)).map((k) => {
      const z = quellen.get(k.tabelle)!;
      return { tabelle: k.tabelle, feld: k.feld, name: z.name, personenbezogen: !!z.person, zeitfeld: z.zeitfeld, felder: felder(z) };
    }),
  };
}

/** Ausgabe einer Berechnung: Ergebnis, Kacheln, Diagramm (mit Farben wie die Folien-Voransicht), Tabelle */
function ausgabe(quellen: Map<string, Quelle>, d: Definition, e: Ergebnis, titel: string) {
  const dia = diagramm(d, e);
  const typen = dia.serien.map((s) => s.typ ?? (d.ausgabe.diagramm === 'LINIE' ? 'linie' as const : 'saeulen' as const));
  return {
    ergebnis: e,
    kacheln: kacheln(d, e),
    diagramm: {
      titel, art: d.ausgabe.diagramm, kategorien: dia.kategorien,
      serien: dia.serien.map((s, i) => { const st = stilVorgabe(d.ausgabe.diagramm, i, typen); return { name: s.name, werte: s.werte, farbe: st.farbe, gestrichelt: !!st.gestrichelt, typ: typen[i] }; }),
    },
    tabelle: tabelle(d, e, gruppeText(quellen, d)),
  };
}

export async function werteRoutes(app: FastifyInstance) {
  const sehen = { preHandler: requireAuth(P_WERTE.display) };
  const pflegen = { preHandler: requireAuth(P_WERTE.edit) };
  const verwalten = { preHandler: requireAuth(P_WERTE.admin) };

  // ---------------------------------------------------------------- Datenquellen für den Designer
  app.get('/werte/quellen', sehen, async (req) => {
    const quellen = await verzeichnisLaden();
    const darf = darfVon(req);
    return [...quellen.values()].filter((q) => lesbar(q, darf)).sort((a, b) => a.name.localeCompare(b.name, 'de')).map((q) => quelleAusgabe(quellen, q, darf));
  });
  app.get('/werte/quellen/:tabelle', sehen, async (req) => {
    const { tabelle: t } = z.object({ tabelle: z.string().max(63) }).parse(req.params);
    const quellen = await verzeichnisLaden();
    const q = quellen.get(t);
    if (!q || !q.freigegeben) throw new BusinessError('Diese Datenquelle gibt es nicht oder sie ist nicht freigegeben.', 404);
    if (!lesbar(q, darfVon(req))) throw new BusinessError(`Keine Berechtigung für die Datenquelle „${q.name}“.`, 403);
    return quelleAusgabe(quellen, q, darfVon(req));
  });

  // ---------------------------------------------------------------- Definitionen
  const zeileLesen = async (id: number) => {
    const [r] = await DB`select id, name, beschreibung, quelle, definition, angelegt_am, angelegt_von, geaendert_am, geaendert_von from tco.werte_definitionen where id = ${id}`;
    if (!r) throw new BusinessError('Diesen Eigenen Wert gibt es nicht (mehr).', 404);
    return r;
  };
  const lesbarDef = (quellen: Map<string, Quelle>, d: Definition, darf: Darf) => {
    try { return !ohneRecht(quellen, pruefen(quellen, d, () => true).tabellen, darf); } catch { return lesbar(quellen.get(d.quelle), darf); }
  };

  app.get('/werte/definitionen', sehen, async (req) => {
    const quellen = await verzeichnisLaden();
    const darf = darfVon(req);
    const l = await DB`select id, name, beschreibung, quelle, definition, angelegt_am, angelegt_von, geaendert_am, geaendert_von from tco.werte_definitionen order by name, id`;
    return {
      praesentation: ewAktiv(),
      definitionen: l.filter((r) => lesbarDef(quellen, r.definition as Definition, darf)).map((r) => ({
        id: Number(r.id), name: r.name, beschreibung: r.beschreibung, quelle: r.quelle, quelleName: quellen.get(r.quelle as string)?.name ?? r.quelle,
        ausgabe: (r.definition as Definition).ausgabe?.art, gruppiert: (r.definition as Definition).gruppierung?.art !== 'KEINE',
        kennzahlen: (r.definition as Definition).kennzahlen.length + ((r.definition as Definition).berechnet?.length ?? 0),
        angelegt_am: r.angelegt_am, angelegt_von: r.angelegt_von, geaendert_am: r.geaendert_am, geaendert_von: r.geaendert_von,
      })),
    };
  });

  app.get('/werte/definitionen/:id', sehen, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await zeileLesen(id);
    const quellen = await verzeichnisLaden();
    if (!lesbarDef(quellen, r.definition as Definition, darfVon(req))) throw new BusinessError('Keine Berechtigung für die Datenquelle dieses Eigenen Werts.', 403);
    return { id: Number(r.id), name: r.name, beschreibung: r.beschreibung, definition: r.definition, angelegt_am: r.angelegt_am, angelegt_von: r.angelegt_von, geaendert_am: r.geaendert_am, geaendert_von: r.geaendert_von };
  });

  app.get('/werte/definitionen/:id/ergebnis', sehen, async (req) => {
    const { id } = pId.parse(req.params);
    const { jahr } = jahrQ.parse(req.query);
    const r = await zeileLesen(id);
    const d = definitionSchema.parse(r.definition);
    return fachlich(async () => ausgabe(await verzeichnisLaden(), d, await berechnen(d, { jahr, darf: darfVon(req) }), r.name as string));
  });

  app.post('/werte/vorschau', sehen, async (req) => {
    const b = z.object({ definition: definitionSchema, jahr: z.coerce.number().int().min(2000).max(2100).optional(), name: z.string().max(120).optional() }).parse(req.body);
    const jahr = b.jahr ?? Number(heute().slice(0, 4));
    return fachlich(async () => ausgabe(await verzeichnisLaden(), b.definition, await berechnen(b.definition, { jahr, darf: darfVon(req) }), b.name || 'Vorschau'));
  });

  const sichernPruefen = async (req: FastifyRequest, d: Definition) => fachlich(async () => pruefen(await verzeichnisLaden(), d, darfVon(req)));

  app.post('/werte/definitionen', pflegen, async (req) => {
    const b = definitionKopf.parse(req.body);
    await sichernPruefen(req, b.definition);
    const [r] = await change(req, (tx) => tx`
      insert into tco.werte_definitionen (name, beschreibung, quelle, definition, angelegt_von)
      values (${b.name}, ${b.beschreibung}, ${b.definition.quelle}, ${tx.json(b.definition as never)}, ${req.user!.username}) returning id`, { action: 'WERTE_DEF' });
    return { id: Number(r.id), text: `„${b.name}“ gesichert.` };
  });

  app.put('/werte/definitionen/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = definitionKopf.parse(req.body);
    await zeileLesen(id);
    await sichernPruefen(req, b.definition);
    await change(req, (tx) => tx`
      update tco.werte_definitionen set name = ${b.name}, beschreibung = ${b.beschreibung}, quelle = ${b.definition.quelle},
             definition = ${tx.json(b.definition as never)}, geaendert_am = now(), geaendert_von = ${req.user!.username}
       where id = ${id}`, { action: 'WERTE_DEF' });
    return { id, text: `„${b.name}“ gesichert.` };
  });

  app.delete('/werte/definitionen/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await zeileLesen(id);
    // Verwendung in Folien der Vorstandssitzungen und in Sammelkörben (Schlüssel EW_<id> bzw. EW_<id>_<n>)
    const muster = `"EW_${id}(_[0-9]+)?"`;
    const [f] = await DB`select count(*)::int as n from tco.vs_eintraege where folie is not null and folie::text ~ ${muster}`;
    await change(req, (tx) => tx`delete from tco.werte_definitionen where id = ${id}`, { action: 'WERTE_DEF', reason: r.name as string });
    return { text: `„${r.name}“ gelöscht.${f.n ? ` In ${f.n} Folie${f.n === 1 ? '' : 'n'} steht jetzt ein Hinweis statt der Werte.` : ''}` };
  });

  // ---------------------------------------------------------------- Administration: Datenquellen
  app.get('/werte/datenquellen', verwalten, async () => {
    verzeichnisVergessen();
    const quellen = await verzeichnisLaden();
    const frei = new Map((await DB`select tabelle, gesperrt, geaendert_am, geaendert_von from tco.werte_quellen`).map((r) => [r.tabelle as string, r]));
    const zeilen = new Map((await DB`select c.relname::text as tabelle, greatest(c.reltuples, 0)::bigint as n from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'tco' and c.relkind in ('r', 'p')`)
      .map((r) => [r.tabelle as string, Number(r.n)]));
    const { permissionCatalog } = await import('../../../../server/src/modules.js');
    const rechte = permissionCatalog().flatMap((g) => g.areas.flatMap((a) => a.apps.flatMap((x) => x.permissions.map((p) => ({ id: p.id, text: `${g.name} › ${x.name}: ${p.text}` })))));
    return {
      rechte,
      quellen: [...quellen.values()].sort((a, b) => Number(b.bekannt) - Number(a.bekannt) || a.name.localeCompare(b.name, 'de')).map((q) => ({
        tabelle: q.tabelle, name: q.name, beschreibung: q.beschreibung, bekannt: q.bekannt, freigegeben: q.freigegeben, leserecht: q.leserecht,
        personenbezogen: !!q.person, zeilen: zeilen.get(q.tabelle) ?? null, vorgabe: !frei.get(q.tabelle)?.gesperrt,
        geaendert_am: frei.get(q.tabelle)?.geaendert_am ?? null, geaendert_von: frei.get(q.tabelle)?.geaendert_von ?? null,
        verknuepfungen: q.verknuepfungen.map((v) => ({ feld: v.feld, tabelle: v.tabelle, name: quellen.get(v.tabelle)?.name ?? v.tabelle, herkunft: v.herkunft })),
        felder: q.spalten.map((s) => ({ name: s.name, typ: s.typ, text: s.text, gesperrt: s.gesperrt, immer: s.immerGesperrt, berechnet: !!s.sql })),
      })),
    };
  });

  app.put('/werte/datenquellen/:tabelle', verwalten, async (req) => {
    const { tabelle: t } = z.object({ tabelle: z.string().max(63) }).parse(req.params);
    const b = freigabeSchema.parse(req.body);
    verzeichnisVergessen();
    const q = (await verzeichnisLaden()).get(t);
    if (!q) throw new BusinessError('Diese Tabelle gibt es nicht im Schema des Vereins.', 404);
    const leserecht = b.leserecht ?? q.leserecht;
    if (b.freigegeben) {
      if (!leserecht) throw new BusinessError('Zum Freigeben bitte ein Leserecht wählen – wer es hat, darf die Werte sehen.');
      const { permissionCatalog } = await import('../../../../server/src/modules.js');
      if (!permissionCatalog().some((g) => g.permissions.some((p) => p.id === leserecht))) throw new BusinessError(`Das Leserecht „${leserecht}“ gibt es nicht.`);
    }
    const namen = new Set(q.spalten.map((s) => s.name));
    const fremd = [...(b.gesperrt ?? []), ...Object.keys(b.feldtexte)].filter((s) => !namen.has(s));
    if (fremd.length) throw new BusinessError(`Felder gibt es nicht: ${fremd.slice(0, 5).join(', ')}`);
    const texte = Object.fromEntries(Object.entries(b.feldtexte).filter(([, v]) => v));
    await change(req, (tx) => tx`
      insert into tco.werte_quellen (tabelle, name, freigegeben, leserecht, gesperrt, feldtexte, geaendert_am, geaendert_von)
      values (${t}, ${b.name}, ${b.freigegeben}, ${b.leserecht ?? null}, ${b.gesperrt}, ${tx.json(texte as never)}, now(), ${req.user!.username})
      on conflict (tabelle) do update set name = excluded.name, freigegeben = excluded.freigegeben, leserecht = excluded.leserecht,
             gesperrt = excluded.gesperrt, feldtexte = excluded.feldtexte, geaendert_am = now(), geaendert_von = excluded.geaendert_von`,
    { action: 'WERTE_QUELLE', reason: `${t}: ${b.freigegeben ? 'freigegeben' : 'gesperrt'}` });
    verzeichnisVergessen();
    return { text: `${q.name}: ${b.freigegeben ? 'freigegeben' : 'gesperrt'}.` };
  });
}
