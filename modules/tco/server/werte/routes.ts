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
 *   POST   /werte/datenquellen/bereich     alle Tabellen eines Bereichs (oder einer App) freigeben (tco.werte:admin)
 *   GET    /werte/modelle                  gesicherte Datenmodelle mit lesbarer Start-Tabelle (tco.werte:display)
 *   POST   /werte/modelle                  Datenmodell sichern bzw. gleichnamiges ersetzen (tco.werte:edit)
 *   DELETE /werte/modelle/:id              Datenmodell löschen (tco.werte:edit)
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB } from '../verein.js';
import { heute } from '../format.js';
import { stilVorgabe } from '../praesentation/stil.js';
import { AbfrageFehler } from './abfrage.js';
import { diagramm, heatmap, kacheln, tabelle, type Ergebnis } from './ergebnis.js';
import { ewAktiv, gruppeText, P_WERTE } from './katalog.js';
import { ergebnisSicht, MAX_EBENEN, type Definition, type Quelle } from './modell.js';
import { KeinRecht, pruefen, rechner, type Darf } from './rechnen.js';
import { definitionKopf, definitionSchema, freigabeSchema } from './schema.js';
import { ohneRecht, verzeichnisLaden, verzeichnisVergessen } from './verzeichnis.js';
import { appLeserecht, bereichVon, sammelFreigabe } from './bereiche.js';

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

const modellSchema = z.object({
  name: z.string().trim().min(1, 'Bitte einen Namen angeben').max(80),
  beschreibung: z.string().trim().max(500).nullish().transform((x) => x || null),
  quelle: z.string().trim().max(63).regex(/^[a-z_][a-z0-9_]*$/),
  pfade: z.array(z.string().max(200).regex(/^(\*[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*|[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*){0,2})$/, 'Ungültiger Weg')).max(50),
});

/** Gibt es den Weg ab der Start-Tabelle? „a.b“ = Verknüpfungen „gehört zu“ (höchstens MAX_EBENEN), „*tabelle.feld“ = „hat viele“ */
function pfadGueltig(quellen: Map<string, Quelle>, start: string, pfad: string): boolean {
  if (pfad.startsWith('*')) {
    const [t, f] = pfad.slice(1).split('.');
    return !!quellen.get(start)?.kinder?.some((k) => k.tabelle === t && k.feld === f);
  }
  let q = quellen.get(start);
  const teile = pfad.split('.');
  if (teile.length > MAX_EBENEN) return false;
  for (const f of teile) {
    const v = q?.verknuepfungen.find((x) => x.feld === f);
    if (!v) return false;
    q = quellen.get(v.tabelle);
  }
  return !!q;
}

/** Warum eine Tabelle für den Benutzer nicht lesbar ist (Text für den Datenbaum) */
function sperrGrund(q: Quelle | undefined, darf: Darf): string {
  const { bereich, app } = q ? bereichVon(q.tabelle) : { bereich: '', app: '' };
  const wo = bereich ? ` (${bereich} › ${app})` : '';
  if (!q || !q.freigegeben || !q.leserecht) return `Für Auswertungen nicht freigegeben${wo} – Freigabe in „Datenquellen“.`;
  return darf(q.leserecht) ? '' : `Dir fehlt das Leserecht ${q.leserecht}${wo}.`;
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
    // Stufe 3 (#656): Wege, die es gibt, aber nicht für diesen Benutzer – im Datenbaum ausgegraut mit Grund
    gesperrt: [
      ...q.verknuepfungen.map((v) => ({ ...v, art: 'EINS' as const })),
      ...(q.kinder ?? []).map((k) => ({ ...k, art: 'VIELE' as const })),
    ].filter((v) => !lesbar(quellen.get(v.tabelle), darf)).map((v) => {
      const z = quellen.get(v.tabelle);
      return { tabelle: v.tabelle, feld: v.feld, art: v.art, name: z?.name ?? v.tabelle, grund: sperrGrund(z, darf) };
    }),
  };
}

/** Darstellung eines Ergebnisses: Kacheln, Diagramm (mit Farben wie die Folien-Voransicht), Tabelle */
function darstellung(quellen: Map<string, Quelle>, d: Definition, e: Ergebnis, titel: string) {
  const dia = diagramm(d, e);
  const typen = dia.serien.map((s) => s.typ ?? (d.ausgabe.diagramm === 'LINIE' ? 'linie' as const : 'saeulen' as const));
  return {
    kacheln: kacheln(d, e, '', true),
    diagramm: {
      titel, art: d.ausgabe.diagramm, kategorien: dia.kategorien,
      serien: dia.serien.map((s, i) => { const st = stilVorgabe(d.ausgabe.diagramm, i, typen); return { name: s.name, werte: s.werte, farbe: st.farbe, gestrichelt: !!st.gestrichelt, typ: typen[i] }; }),
    },
    tabelle: tabelle(d, e, gruppeText(quellen, d)),
    heatmap: heatmap(d, e),
  };
}

/**
 * Ausgabe einer Berechnung: Ergebnis, Darstellung von Ergebnis 1 und der weiteren Ergebnisse (#704, E1 – gerechnet wird einmal;
 * mit Zweigen bekommt jedes Ergebnis die Werte seiner Zweige zusammengeführt)
 */
function ausgabe(quellen: Map<string, Quelle>, d: Definition, je: (sicht: Definition) => Ergebnis, titel: string) {
  const e = je(d);
  return {
    ergebnis: e,
    ...darstellung(quellen, d, e, titel),
    weitere: (d.ergebnisse ?? []).map((x) => {
      const s = ergebnisSicht(d, x.id);
      return { id: x.id, name: x.name, ...darstellung(quellen, s, je(s), `${titel}: ${x.name}`) };
    }),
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
    return fachlich(async () => ausgabe(await verzeichnisLaden(), d, await rechner(d, { jahr, darf: darfVon(req) }), r.name as string));
  });

  app.post('/werte/vorschau', sehen, async (req) => {
    const b = z.object({ definition: definitionSchema, jahr: z.coerce.number().int().min(2000).max(2100).optional(), name: z.string().max(120).optional() }).parse(req.body);
    const jahr = b.jahr ?? Number(heute().slice(0, 4));
    return fachlich(async () => ausgabe(await verzeichnisLaden(), b.definition, await rechner(b.definition, { jahr, darf: darfVon(req) }), b.name || 'Vorschau'));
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

  // ---------------------------------------------------------------- Datenmodelle (#656, Stufe 4)
  // Start-Tabelle + Pfade; keine Werte, keine Rechte – Pfade zu Tabellen ohne Leserecht blendet der Datenbaum ohnehin aus.
  app.get('/werte/modelle', sehen, async (req) => {
    const quellen = await verzeichnisLaden();
    const darf = darfVon(req);
    const rows = await DB`select id, name, beschreibung, quelle, pfade, angelegt_von, coalesce(geaendert_am, angelegt_am) as geaendert_am
                          from tco.werte_modelle order by name`;
    return rows.filter((r) => lesbar(quellen.get(r.quelle as string), darf))
      .map((r) => ({ ...r, quelleName: quellen.get(r.quelle as string)!.name, pfade: (r.pfade as string[]).filter((p) => pfadGueltig(quellen, r.quelle as string, p)) }));
  });
  app.post('/werte/modelle', pflegen, async (req) => {
    const b = modellSchema.parse(req.body);
    const quellen = await verzeichnisLaden();
    if (!lesbar(quellen.get(b.quelle), darfVon(req))) throw new BusinessError('Diese Datenquelle gibt es nicht oder du darfst sie nicht lesen.');
    const falsch = b.pfade.filter((p) => !pfadGueltig(quellen, b.quelle, p));
    if (falsch.length) throw new BusinessError(`Diese Wege gibt es nicht: ${falsch.join(', ')}`);
    // Elternpfade mitsichern (a.b braucht a), doppelte entfernen
    const pfade = [...new Set(b.pfade.flatMap((p) => p.startsWith('*') ? [p] : p.split('.').map((_, i, a) => a.slice(0, i + 1).join('.'))))].sort();
    const [r] = await change(req, (tx) => tx`
      insert into tco.werte_modelle (name, beschreibung, quelle, pfade, angelegt_von) values (${b.name}, ${b.beschreibung}, ${b.quelle}, ${pfade}, ${req.user!.username})
      on conflict (name) do update set beschreibung = excluded.beschreibung, quelle = excluded.quelle, pfade = excluded.pfade,
             geaendert_am = now(), geaendert_von = excluded.angelegt_von
      returning id`, { action: 'WERTE_MODELL', reason: b.name });
    return { id: r.id as number, text: `Datenmodell „${b.name}“ gesichert.` };
  });
  app.delete('/werte/modelle/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const [r] = await DB`select name from tco.werte_modelle where id = ${id}`;
    if (!r) throw new BusinessError('Dieses Datenmodell gibt es nicht.', 404);
    await change(req, (tx) => tx`delete from tco.werte_modelle where id = ${id}`, { action: 'WERTE_MODELL', reason: r.name as string });
    return { text: `Datenmodell „${r.name}“ gelöscht.` };
  });

  // ---------------------------------------------------------------- Administration: Datenquellen
  app.get('/werte/datenquellen', verwalten, async () => {
    verzeichnisVergessen();
    const quellen = await verzeichnisLaden();
    const frei = new Map((await DB`select tabelle, gesperrt, geaendert_am, geaendert_von from tco.werte_quellen`).map((r) => [r.tabelle as string, r]));
    const zeilen = new Map((await DB`select c.relname::text as tabelle, greatest(c.reltuples, 0)::bigint as n from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'tco' and c.relkind in ('r', 'p')`)
      .map((r) => [r.tabelle as string, Number(r.n)]));
    const { permissionCatalog } = await import('../../../../server/src/modules.js');
    const katalog = permissionCatalog();
    const rechte = katalog.flatMap((g) => g.areas.flatMap((a) => a.apps.flatMap((x) => x.permissions.map((p) => ({ id: p.id, text: `${g.name} › ${x.name}: ${p.text}` })))));
    return {
      rechte,
      quellen: [...quellen.values()].sort((a, b) => Number(b.bekannt) - Number(a.bekannt) || a.name.localeCompare(b.name, 'de')).map((q) => ({
        tabelle: q.tabelle, name: q.name, beschreibung: q.beschreibung, bekannt: q.bekannt, freigegeben: q.freigegeben, leserecht: q.leserecht,
        ...bereichVon(q.tabelle), vorschlag: appLeserecht(katalog, bereichVon(q.tabelle).bereich, bereichVon(q.tabelle).app),
        sammel: sammelFreigabe(bereichVon(q.tabelle)),
        personenbezogen: !!q.person, zeilen: zeilen.get(q.tabelle) ?? null, vorgabe: !frei.get(q.tabelle)?.gesperrt,
        geaendert_am: frei.get(q.tabelle)?.geaendert_am ?? null, geaendert_von: frei.get(q.tabelle)?.geaendert_von ?? null,
        verknuepfungen: q.verknuepfungen.map((v) => ({ feld: v.feld, tabelle: v.tabelle, name: quellen.get(v.tabelle)?.name ?? v.tabelle, herkunft: v.herkunft })),
        felder: q.spalten.map((s) => ({ name: s.name, typ: s.typ, text: s.text, gesperrt: s.gesperrt, immer: s.immerGesperrt, berechnet: !!s.sql })),
      })),
    };
  });

  // Freigabe je Bereich (#656, Stufe 3): alle noch gesperrten Tabellen eines Bereichs (oder nur einer App) mit einem Klick.
  // Leserecht = bisheriges Leserecht der Tabelle, sonst Anzeigerecht der App; Tabellen ohne beides bleiben gesperrt.
  // Feldsperren bleiben bei der Vorgabe (Bankdaten, Kennwörter, Schlüssel immer; Kontaktdaten, Namen, Freitexte vorgabemäßig).
  app.post('/werte/datenquellen/bereich', verwalten, async (req) => {
    const b = z.object({ bereich: z.string().trim().min(1).max(80), app: z.string().trim().max(80).nullish() }).parse(req.body);
    verzeichnisVergessen();
    const quellen = await verzeichnisLaden();
    const { permissionCatalog } = await import('../../../../server/src/modules.js');
    const katalog = permissionCatalog();
    const treffer = [...quellen.values()].filter((q) => { const x = bereichVon(q.tabelle); return x.bereich === b.bereich && (!b.app || x.app === b.app); });
    if (!treffer.length) throw new BusinessError(`Im Bereich „${b.bereich}“${b.app ? ` › ${b.app}` : ''} gibt es keine Tabellen.`, 404);
    const neu = treffer.filter((q) => !q.freigegeben && sammelFreigabe(bereichVon(q.tabelle))).map((q) => {
      const x = bereichVon(q.tabelle);
      return { tabelle: q.tabelle, leserecht: q.leserecht ?? appLeserecht(katalog, x.bereich, x.app) };
    });
    const frei = neu.filter((x) => x.leserecht);
    const ohne = neu.filter((x) => !x.leserecht).map((x) => quellen.get(x.tabelle)!.name);
    if (frei.length) {
      await change(req, async (tx) => {
        for (const x of frei) {
          await tx`
            insert into tco.werte_quellen (tabelle, freigegeben, leserecht, geaendert_am, geaendert_von)
            values (${x.tabelle}, true, ${x.leserecht}, now(), ${req.user!.username})
            on conflict (tabelle) do update set freigegeben = true, leserecht = coalesce(tco.werte_quellen.leserecht, excluded.leserecht),
                   geaendert_am = now(), geaendert_von = excluded.geaendert_von`;
        }
      }, { action: 'WERTE_QUELLE', reason: `${b.bereich}${b.app ? ` › ${b.app}` : ''}: ${frei.length} freigegeben` });
    }
    verzeichnisVergessen();
    const wo = `${b.bereich}${b.app ? ` › ${b.app}` : ''}`;
    return {
      freigegeben: frei.map((x) => x.tabelle), ohneLeserecht: ohne,
      text: frei.length ? `${wo}: ${frei.length} Tabelle${frei.length === 1 ? '' : 'n'} freigegeben.${ohne.length ? ` Ohne Leserecht gesperrt geblieben: ${ohne.join(', ')}.` : ''}`
        : ohne.length ? `${wo}: keine freigegeben – ohne Leserecht: ${ohne.join(', ')}.` : `${wo}: alles war schon freigegeben.`,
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
