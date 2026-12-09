/**
 * App „Cockpits“ (BI-Stufe B1): eigene Übersichten aus Bausteinen des Katalogs der Präsentationen.
 *
 *   GET    /cockpits                 sichtbare Cockpits: Standard-Cockpit „Verein“ (Id 0, B4), eigene und geteilte
 *   GET    /cockpits/katalog?jahr=   Bausteine zur Auswahl – nur, was der Benutzer sehen darf
 *   GET    /cockpits/:id             ein Cockpit (Aufbau)
 *   POST   /cockpits/inhalt          Bausteine berechnen ({ jahr, bausteine: [{ id, typ, schluessel }] }) – einzeln oder in Gruppen
 *   POST   /cockpits/aufschluesseln  Drilldown (B2): Zeitraum eines Diagramms aus einem Eigenen Wert nach Merkmal ({ schluessel, jahr, kategorie, feld? })
 *   GET/POST/PUT/DELETE /cockpits/abos  eigene Abos und Alarme (B3) – Meldung nur unter der Glocke (Job tco.cockpit.abos)
 *   POST/PUT/DELETE /cockpits        anlegen, ändern, löschen (tco.cockpit:edit; geteilte darf jeder mit Pflegerecht ändern)
 * Gespeichert wird nur der Aufbau (tco.cockpits); Werte rechnet der Server immer frisch und mit den Rechten des Betrachters.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DB } from '../verein.js';
import { heute } from '../format.js';
import { datenLaden, diagrammDef, katalog, tabelleDef, tabelleLaden, type Daten } from '../praesentation/bausteine.js';
import { katalogDiagramm } from '../praesentation/folien.js';
import type { DiagrammDaten, KachelDaten } from '../praesentation/folien-bau.js';
import { AbfrageFehler } from '../werte/abfrage.js';
import { aufschluesselnDefinition, merkmale } from '../werte/aufschluesseln.js';
import { tabelle as ewTabelleAus } from '../werte/ergebnis.js';
import { gruppeText } from '../werte/katalog.js';
import type { Definition } from '../werte/modell.js';
import { berechnen, KeinRecht } from '../werte/rechnen.js';
import { verzeichnisLaden } from '../werte/verzeichnis.js';
import { BEDINGUNG_TEXT, MAX_JE_BENUTZER, RHYTHMUS_TEXT, zahlText, type AboArt, type Bedingung, type Rhythmus } from './abos.js';
import { bereichErlaubt, bereichHinweis, cockpitSchema, darfAendern, darfSehen, P_COCKPIT, standardBausteine, STANDARD_ID, type Baustein, type Freigabe } from './modell.js';

export { P_COCKPIT } from './modell.js';

const pId = z.object({ id: z.coerce.number().int().positive() });
const jahr = z.coerce.number().int().min(2000).max(2100);
const uid = (req: FastifyRequest) => req.user!.id;
const darfVon = (req: FastifyRequest) => (r: string) => can(req, r);

export interface BausteinInhalt {
  id: string;
  kpi?: KachelDaten;
  diagramm?: DiagrammDaten;
  tabelle?: { titel: string; kopf: string[]; zeilen: string[][] };
  hinweis?: string;
}

/** Bausteine berechnen – Kennzahlen eines Jahres nur einmal (teuer), Rechte je Baustein */
export async function inhaltBerechnen(req: FastifyRequest, j: number, l: Pick<Baustein, 'id' | 'typ' | 'schluessel'>[]): Promise<BausteinInhalt[]> {
  const darf = darfVon(req);
  let daten: Promise<Daten> | null = null;
  const out: BausteinInhalt[] = [];
  for (const b of l) {
    try {
      if (b.typ === 'KPI') {
        daten ??= datenLaden(DB, j, {});
        const k = (await daten).kpis.get(b.schluessel);
        if (!k) out.push({ id: b.id, hinweis: `Die Kennzahl ${b.schluessel} gibt es nicht (mehr).` });
        else if (!bereichErlaubt(k.bereich, darf)) out.push({ id: b.id, hinweis: bereichHinweis(k.bereich) });
        else {
          out.push({
            id: b.id, kpi: {
              key: k.key, title: k.title, subtitle: k.subtitle, value: k.value, unit: k.unit === 'EUR' ? '€' : k.unit,
              delta: k.delta, state: k.state, trend: k.trend, details: k.details,
            },
          });
        }
      } else if (b.typ === 'DIAGRAMM') {
        const def = await diagrammDef(DB, b.schluessel);
        if (!def) out.push({ id: b.id, hinweis: `Das Diagramm ${b.schluessel} gibt es nicht (mehr).` });
        else if (!bereichErlaubt(def.bereich, darf)) out.push({ id: b.id, hinweis: bereichHinweis(def.bereich) });
        else {
          const d = await katalogDiagramm(DB, b.schluessel, j);
          out.push(d ? { id: b.id, diagramm: d.vorschau } : { id: b.id, hinweis: `Das Diagramm ${b.schluessel} hat keine Daten.` });
        }
      } else {
        const def = await tabelleDef(DB, b.schluessel);
        if (!def) out.push({ id: b.id, hinweis: `Die Tabelle ${b.schluessel} gibt es nicht (mehr).` });
        else if (!bereichErlaubt(def.bereich, darf)) out.push({ id: b.id, hinweis: bereichHinweis(def.bereich) });
        else {
          const t = await tabelleLaden(DB, b.schluessel, j);
          out.push({ id: b.id, tabelle: { titel: def.titel, kopf: t?.kopf ?? ['Hinweis'], zeilen: t?.zeilen ?? [['Keine Daten']] } });
        }
      }
    } catch (e) {
      // ein Baustein darf das Cockpit nicht umwerfen (z. B. Eigener Wert mit gesperrter Quelle)
      out.push({ id: b.id, hinweis: e instanceof Error ? e.message : 'Der Baustein ließ sich nicht berechnen.' });
    }
  }
  return out;
}

export async function cockpitRoutes(app: FastifyInstance) {
  const sehen = { preHandler: requireAuth(P_COCKPIT.display) };
  const pflegen = { preHandler: requireAuth(P_COCKPIT.edit) };

  const zeile = async (id: number) => {
    const [r] = await DB`select c.*, u.display_name as besitzer_name from tco.cockpits c left join core.users u on u.id = c.besitzer where c.id = ${id}`;
    if (!r) throw new BusinessError('Dieses Cockpit gibt es nicht (mehr).', 404);
    return r;
  };
  const aus = (r: Record<string, unknown>, req: FastifyRequest) => ({
    id: Number(r.id), name: r.name as string, beschreibung: r.beschreibung as string, freigabe: r.freigabe as Freigabe,
    bausteine: r.bausteine as Baustein[], eigen: r.besitzer === uid(req), besitzer: (r.besitzer_name as string) ?? '',
    darf_aendern: darfAendern({ besitzer: r.besitzer as string, freigabe: r.freigabe as Freigabe }, uid(req), can(req, P_COCKPIT.edit)),
    geaendert_am: (r.geaendert_am ?? r.angelegt_am) as string, geaendert_von: (r.geaendert_von ?? r.angelegt_von) as string | null,
  });

  /** Standard-Cockpit „Verein“ (B4): die Vereinsübersicht, nur Bereiche mit Recht; nicht änderbar, kopierbar */
  const standard = (req: FastifyRequest) => {
    const bausteine = standardBausteine(darfVon(req));
    return bausteine.length ? {
      id: STANDARD_ID, name: 'Verein', beschreibung: 'Standard-Cockpit: die Kennzahlen und Diagramme der Vereinsübersicht – zum Anpassen kopieren',
      freigabe: 'ALLE' as Freigabe, bausteine, eigen: false, besitzer: 'Portal', darf_aendern: false, standard: true, geaendert_am: null, geaendert_von: null,
    } : null;
  };

  app.get('/cockpits', sehen, async (req) => {
    const std = standard(req);
    const l = await DB`select c.*, u.display_name as besitzer_name from tco.cockpits c left join core.users u on u.id = c.besitzer
                        where c.besitzer = ${uid(req)} or c.freigabe = 'ALLE' order by lower(c.name), c.id`;
    return { cockpits: [...(std ? [std] : []), ...l.map((r) => aus(r, req))], darf_pflegen: can(req, P_COCKPIT.edit) };
  });

  app.get('/cockpits/katalog', sehen, async (req) => {
    const q = z.object({ jahr: jahr.default(() => Number(heute().slice(0, 4))) }).parse(req.query);
    const k = await katalog(DB, q.jahr);
    const ok = (x: { bereich: string }) => bereichErlaubt(x.bereich, darfVon(req));
    return { kpis: k.kpis.filter(ok), diagramme: k.diagramme.filter(ok), tabellen: k.tabellen.filter(ok) };
  });

  app.get('/cockpits/:id', sehen, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().min(0) }).parse(req.params);
    if (id === STANDARD_ID) {
      const std = standard(req);
      if (!std) throw new BusinessError('Für die Bereiche der Vereinsübersicht fehlt die Berechtigung.', 403);
      return std;
    }
    const r = await zeile(id);
    if (!darfSehen({ besitzer: r.besitzer as string, freigabe: r.freigabe as Freigabe }, uid(req))) throw new BusinessError('Dieses Cockpit ist privat.', 403);
    return aus(r, req);
  });

  app.post('/cockpits/inhalt', sehen, async (req) => {
    const b = z.object({
      jahr: jahr.default(() => Number(heute().slice(0, 4))),
      bausteine: z.array(z.object({ id: z.string().max(40), typ: z.enum(['KPI', 'DIAGRAMM', 'TABELLE']), schluessel: z.string().max(60) })).max(40),
    }).parse(req.body);
    return { bausteine: await inhaltBerechnen(req, b.jahr, b.bausteine) };
  });

  /**
   * Drilldown (B2): Klick auf eine Säule/einen Punkt eines Diagramms aus einem Eigenen Wert (EW_<id>, bzw. ED_<id> mit
   * Basis) – derselbe Zeitraum aufgeschlüsselt nach einem Merkmal der Quelle. Rechte und Mindestgruppe wie immer.
   */
  app.post('/cockpits/aufschluesseln', sehen, async (req) => {
    const b = z.object({
      schluessel: z.string().regex(/^E[WD]_\d{1,9}$/, 'Aufschlüsseln geht nur bei Auswertungen (EW_/ED_).'),
      jahr: jahr.default(() => Number(heute().slice(0, 4))),
      kategorie: z.string().min(1).max(40),
      feld: z.string().regex(/^[a-z_][a-z0-9_]*$/).max(60).optional(),
    }).parse(req.body);
    const nr = Number(b.schluessel.slice(3));
    let ewId = nr;
    if (b.schluessel.startsWith('ED_')) {
      const [ed] = await DB`select definition->>'basis' as basis from tco.baukasten_diagramme where id = ${nr}`;
      if (!ed?.basis) throw new BusinessError('Dieses Diagramm hat keine Auswertung als Grundlage – aufschlüsseln geht nur bei Auswertungen.');
      ewId = Number(ed.basis);
    }
    const [w] = await DB`select name, definition from tco.werte_definitionen where id = ${ewId}`;
    if (!w) throw new BusinessError('Diese Auswertung gibt es nicht (mehr).', 404);
    const d = w.definition as Definition;
    if (d.gruppierung.art !== 'ZEIT') throw new BusinessError('Aufschlüsseln geht nur bei Werten je Monat, Quartal oder Jahr.');
    try {
      const quellen = await verzeichnisLaden();
      const q = quellen.get(d.quelle);
      if (!q) throw new BusinessError(`Die Datenquelle ${d.quelle} gibt es nicht.`);
      const felder = merkmale(q);
      const feld = b.feld && felder.some((f) => f.ref === b.feld) ? b.feld : felder[0]?.ref;
      if (!feld) throw new BusinessError(`„${q.name}“ hat kein Merkmal (Text- oder Ja/Nein-Feld) zum Aufschlüsseln.`);
      const darf = darfVon(req);
      const e = await berechnen(d, { jahr: b.jahr, darf });
      const g = e.gruppen.find((x) => x.label === b.kategorie);
      if (!g) throw new BusinessError(`Den Zeitraum „${b.kategorie}“ gibt es in ${b.jahr} nicht.`);
      const nd = aufschluesselnDefinition(d, q, { key: g.key }, feld);
      const e2 = await berechnen(nd, { jahr: b.jahr, darf });
      return {
        titel: `${w.name as string} · ${g.label}${/^\d{4}$/.test(g.label) ? '' : ` ${b.jahr}`}`, felder, feld,
        tabelle: ewTabelleAus(nd, e2, gruppeText(quellen, nd)), hinweise: e2.hinweise, personenbezogen: e2.personenbezogen,
      };
    } catch (e) {
      if (e instanceof KeinRecht) throw new BusinessError(e.message, 403);
      if (e instanceof AbfrageFehler) throw new BusinessError(e.message);
      throw e;
    }
  });

  app.post('/cockpits', pflegen, async (req) => {
    const b = cockpitSchema.parse(req.body);
    const [r] = await change(req, (tx) => tx`
      insert into tco.cockpits (name, beschreibung, freigabe, bausteine, besitzer, angelegt_von)
      values (${b.name}, ${b.beschreibung}, ${b.freigabe}, ${tx.json(b.bausteine as never)}, ${uid(req)}, ${req.user!.username}) returning id`, { action: 'COCKPIT' });
    return { id: Number(r.id), text: `„${b.name}“ gesichert.` };
  });

  const aendernPruefen = async (req: FastifyRequest, id: number) => {
    const r = await zeile(id);
    if (!darfAendern({ besitzer: r.besitzer as string, freigabe: r.freigabe as Freigabe }, uid(req), true)) {
      throw new BusinessError('Dieses Cockpit gehört jemand anderem und ist nicht geteilt.', 403);
    }
    return r;
  };

  app.put('/cockpits/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = cockpitSchema.parse(req.body);
    const r = await aendernPruefen(req, id);
    // nur der Besitzer kann ein geteiltes Cockpit wieder privat machen
    const freigabe = r.besitzer === uid(req) ? b.freigabe : 'ALLE';
    await change(req, (tx) => tx`
      update tco.cockpits set name = ${b.name}, beschreibung = ${b.beschreibung}, freigabe = ${freigabe}, bausteine = ${tx.json(b.bausteine as never)},
             geaendert_am = now(), geaendert_von = ${req.user!.username}
       where id = ${id}`, { action: 'COCKPIT' });
    return { id, text: `„${b.name}“ gesichert.` };
  });

  app.delete('/cockpits/:id', pflegen, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await aendernPruefen(req, id);
    await change(req, async (tx) => {
      await tx`delete from tco.cockpit_abos where cockpit_id = ${id}`;
      await tx`delete from tco.cockpits where id = ${id}`;
    }, { action: 'COCKPIT', reason: r.name as string });
    return { text: `„${r.name}“ gelöscht.` };
  });

  // ---- Abos und Alarme (B3): persönliche Meldungen unter der Glocke, nur die eigenen ------------------------------------

  /** Cockpit, das der Benutzer sehen darf – Name für Liste und Meldung */
  const sichtbar = async (req: FastifyRequest, id: number): Promise<string> => {
    if (id === STANDARD_ID) {
      if (!standard(req)) throw new BusinessError('Für die Bereiche der Vereinsübersicht fehlt die Berechtigung.', 403);
      return 'Verein';
    }
    const r = await zeile(id);
    if (!darfSehen({ besitzer: r.besitzer as string, freigabe: r.freigabe as Freigabe }, uid(req))) throw new BusinessError('Dieses Cockpit ist privat.', 403);
    return r.name as string;
  };

  app.get('/cockpits/abos', sehen, async (req) => {
    const l = await DB`select a.*, coalesce(c.name, case when a.cockpit_id = 0 then 'Verein' end) as cockpit
                         from tco.cockpit_abos a left join tco.cockpits c on c.id = a.cockpit_id
                        where a.user_id = ${uid(req)} order by a.art, lower(coalesce(c.name, 'Verein')), a.id`;
    return {
      abos: l.map((a) => ({
        id: Number(a.id), art: a.art as AboArt, cockpit_id: Number(a.cockpit_id), cockpit: (a.cockpit as string | null) ?? '(gelöscht)',
        rhythmus: a.rhythmus as Rhythmus | null, schluessel: a.schluessel as string | null, titel: a.titel as string,
        bedingung: a.bedingung as Bedingung | null, schwelle: a.schwelle == null ? null : Number(a.schwelle),
        aktiv: a.aktiv as boolean, letzte_meldung: a.letzte_meldung as string | null, letzter_wert: a.letzter_wert as string | null,
      })),
    };
  });

  app.post('/cockpits/abos', sehen, async (req) => {
    const b = z.discriminatedUnion('art', [
      z.object({ art: z.literal('ABO'), cockpit_id: z.number().int().min(0), rhythmus: z.enum(['WOCHE', 'MONAT']) }),
      z.object({
        art: z.literal('ALARM'), cockpit_id: z.number().int().min(0), schluessel: z.string().min(1).max(60), titel: z.string().max(120).default(''),
        bedingung: z.enum(['UEBER', 'UNTER']), schwelle: z.number().finite(),
      }),
    ]).parse(req.body);
    const name = await sichtbar(req, b.cockpit_id);
    const [{ n }] = await DB`select count(*)::int as n from tco.cockpit_abos where user_id = ${uid(req)}`;
    if (b.art === 'ABO') {
      const [vorhanden] = await DB`select 1 from tco.cockpit_abos where user_id = ${uid(req)} and cockpit_id = ${b.cockpit_id} and art = 'ABO'`;
      if (!vorhanden && n >= MAX_JE_BENUTZER) throw new BusinessError(`Höchstens ${MAX_JE_BENUTZER} Abos und Alarme je Benutzer.`);
      await DB`insert into tco.cockpit_abos (user_id, art, cockpit_id, rhythmus) values (${uid(req)}, 'ABO', ${b.cockpit_id}, ${b.rhythmus})
               on conflict (user_id, cockpit_id) where art = 'ABO' do update set rhythmus = excluded.rhythmus, aktiv = true`;
      return { text: `„${name}“ abonniert – ${RHYTHMUS_TEXT[b.rhythmus]} unter der Glocke.` };
    }
    if (n >= MAX_JE_BENUTZER) throw new BusinessError(`Höchstens ${MAX_JE_BENUTZER} Abos und Alarme je Benutzer.`);
    await DB`insert into tco.cockpit_abos (user_id, art, cockpit_id, schluessel, titel, bedingung, schwelle)
             values (${uid(req)}, 'ALARM', ${b.cockpit_id}, ${b.schluessel}, ${b.titel}, ${b.bedingung}, ${b.schwelle})`;
    return { text: `Alarm gesetzt: ${b.titel || b.schluessel} ${BEDINGUNG_TEXT[b.bedingung]} ${zahlText(b.schwelle)}. Geprüft wird täglich morgens.` };
  });

  app.put('/cockpits/abos/:id', sehen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ aktiv: z.boolean() }).parse(req.body);
    // wieder eingeschaltet: Alarm neu scharf (meldet, wenn die Bedingung schon erfüllt ist)
    const r = await DB`update tco.cockpit_abos set aktiv = ${b.aktiv}, letzter_zustand = case when ${b.aktiv} then null else letzter_zustand end
                        where id = ${id} and user_id = ${uid(req)} returning id`;
    if (!r.length) throw new BusinessError('Dieses Abo gibt es nicht (mehr).', 404);
    return { text: b.aktiv ? 'Eingeschaltet.' : 'Pausiert.' };
  });

  app.delete('/cockpits/abos/:id', sehen, async (req) => {
    const { id } = pId.parse(req.params);
    const r = await DB`delete from tco.cockpit_abos where id = ${id} and user_id = ${uid(req)} returning art`;
    if (!r.length) throw new BusinessError('Dieses Abo gibt es nicht (mehr).', 404);
    return { text: r[0].art === 'ABO' ? 'Abo beendet.' : 'Alarm gelöscht.' };
  });
}
