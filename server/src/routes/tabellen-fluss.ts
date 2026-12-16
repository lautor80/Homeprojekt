import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sql } from '../db.js';
import { requireAuth } from '../auth.js';
import { BusinessError } from '../errors.js';
import { activeModules } from '../modules.js';
import { KERN_SCHLUESSEL } from '../tabellen-bereiche.js';
import { ausdruck, ident, P_TABELLEN, pkSpalten, schemas, spaltenLesen, type Spalte } from './tabellen.js';

/**
 * Beziehungsgrafik der Tabellenansicht (#641, Teil 2) – nur lesend, Berechtigung wie die Tabellenansicht.
 *
 *   GET  /api/admin/tabellen/:schema/:tabelle/beziehungen   Tabellen, auf die diese verweist (Eltern), und die auf sie verweisen (Kinder)
 *   POST /api/admin/tabellen/fluss                          Datensatz-Fluss: Start über Tabelle, Spalte, Wert – oder Knoten erweitern
 *
 * Beziehungen = echte Fremdschlüssel der Datenbank + fachliche Schlüssel (ServerModule.tabellenSchluessel, KERN_SCHLUESSEL),
 * weil viele alte Tabellen nur über gleichnamige Spalten zusammenhängen (adrnr, konto, rgnr_txt …).
 * Angezeigt werden nur maskierte Ausdrücke (wie in der Tabellenansicht); Tabellen, deren Schlüssel geschützt ist, werden über
 * die Zeilenadresse (ctid) angesprochen, damit z. B. Sitzungstokens nie den Server verlassen.
 */

interface Ref { schema: string; tabelle: string }
export interface Beziehung {
  id: string;
  art: 'FK' | 'SCHLUESSEL';
  kind: Ref; spalten: string[];
  eltern: Ref; elternSpalten: string[];
}

const gleich = (a: Ref, b: Ref) => a.schema === b.schema && a.tabelle === b.tabelle;
const name = (r: Ref) => `${r.schema}.${r.tabelle}`;

/** alle Beziehungen zwischen Tabellen von Kern und aktiven Modulen */
export async function beziehungen(): Promise<Beziehung[]> {
  const sch = schemas();
  const fks = await sql`
    select c.conname, cn.nspname as ks, cc.relname as kt, pn.nspname as es, pc.relname as et,
           array(select a.attname::text from unnest(c.conkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n order by k.o) as ksp,
           array(select a.attname::text from unnest(c.confkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n order by k.o) as esp
      from pg_constraint c
      join pg_class cc on cc.oid = c.conrelid join pg_namespace cn on cn.oid = cc.relnamespace
      join pg_class pc on pc.oid = c.confrelid join pg_namespace pn on pn.oid = pc.relnamespace
     where c.contype = 'f' and cn.nspname = any(${sch}) and pn.nspname = any(${sch})
     order by cn.nspname, cc.relname, c.conname`;
  const liste: Beziehung[] = fks.map((f) => ({
    id: `fk:${f.ks}.${f.kt}.${f.conname}`, art: 'FK',
    kind: { schema: f.ks, tabelle: f.kt }, spalten: f.ksp as string[],
    eltern: { schema: f.es, tabelle: f.et }, elternSpalten: f.esp as string[],
  }));

  // fachliche Schlüssel: Kern gilt für alle Schemas, ein Modul nur für sein eigenes
  const quellen = [
    ...KERN_SCHLUESSEL.map((k) => ({ ...k, schema: 'core', bereich: sch })),
    ...activeModules().flatMap((m) => (m.tabellenSchluessel ?? []).map((k) => ({ ...k, schema: m.id, bereich: [m.id] }))),
  ];
  if (!quellen.length) return liste;
  const namen = [...new Set(quellen.flatMap((q) => q.auch ?? [q.spalte]))];
  const spalten = await sql`
    select n.nspname as schema, c.relname as tabelle, a.attname::text as spalte
      from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = any(${sch}) and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped and a.attname = any(${namen})
     order by 1, 2`;
  for (const q of quellen) {
    const eltern = { schema: q.schema, tabelle: q.tabelle };
    for (const s of spalten) {
      const kind = { schema: s.schema as string, tabelle: s.tabelle as string };
      if (!q.bereich.includes(kind.schema) || gleich(kind, eltern) || !(q.auch ?? [q.spalte]).includes(s.spalte)) continue;
      // schon als Fremdschlüssel über dieselbe Spalte vorhanden?
      if (liste.some((b) => gleich(b.kind, kind) && gleich(b.eltern, eltern) && b.spalten.length === 1 && b.spalten[0] === s.spalte)) continue;
      liste.push({ id: `sk:${name(kind)}.${s.spalte}>${name(eltern)}`, art: 'SCHLUESSEL', kind, spalten: [s.spalte], eltern, elternSpalten: [q.spalte] });
    }
  }
  return liste;
}

// ------------------------------------------------------------------ Datensatz-Fluss

/** je Beziehung und Knoten höchstens so viele Nachbarn, Rest als „+ n weitere“ */
const JE_BEZIEHUNG = 8;
const MAX_START = 10;
const STATUS = ['status', 'zustand', 'stat', 'phase'];
const TITEL = ['titel', 'bezeichnung', 'name', 'nachname', 'name1', 'betreff', 'thema', 'text', 'beschreibung', 'art', 'datum', 'username'];

export type StatusArt = 'Positive' | 'Critical' | 'Negative' | 'Information' | 'None';
export function statusArt(wert: string | null): StatusArt {
  if (!wert) return 'None';
  const w = wert.toLowerCase();
  if (/(storn|abgelehnt|gelöscht|geloescht|gesperrt|fehler|gekündigt|gekuendigt|ausgetreten|überfällig|ueberfaellig|abgebrochen)/.test(w)) return 'Negative';
  if (/(offen|neu|entwurf|in arbeit|in_arbeit|wartet|angelegt|geplant|vorgemerkt|beantragt|eingereicht)/.test(w)) return 'Critical';
  if (/(erledigt|bezahlt|gezahlt|abgeschlossen|freigegeben|aktiv|bestätigt|bestaetigt|gebucht|fertig|angenommen|genehmigt|ok|gesendet|verschickt)/.test(w)) return 'Positive';
  return 'Information';
}

export interface FlussKnoten {
  id: string; schema: string; tabelle: string;
  /** Schlüssel des Satzes (Spalte → Wert als Text); bei geschütztem oder fehlendem Primärschlüssel die Zeilenadresse ctid */
  schluessel: Record<string, string>;
  schluesselText: string; titel: string | null; status: string | null; statusArt: StatusArt;
  /** Platzhalter „+ n weitere“ (nicht erweiterbar) */
  weitere?: number;
}
export interface FlussKante { von: string; nach: string; text: string; art: Beziehung['art'] }

interface TabInfo { spalten: Spalte[]; key: Spalte[] | null; titel: string | null; status: string | null }

/** je Tabelle: Schlüssel (oder ctid), Ausdrücke für Titel und Status – maskiert */
async function tabInfo(req: FastifyRequest, cache: Map<string, TabInfo>, r: Ref): Promise<TabInfo> {
  const k = name(r);
  const da = cache.get(k);
  if (da) return da;
  const spalten = await spaltenLesen(r.schema, r.tabelle);
  const pk = pkSpalten(spalten);
  const key = pk.length && pk.every((s) => !s.schutz && s.basistyp !== 'bytea') ? pk : null;
  const finde = (liste: string[]) => liste.map((n) => spalten.find((s) => s.name === n && s.schutz !== 'GEHEIM' && s.basistyp !== 'bytea')).find(Boolean);
  const st = finde(STATUS);
  const ti = finde(TITEL);
  const vn = spalten.find((s) => s.name === 'vorname' && !s.schutz);
  let titel = ti ? ausdruck(req, r.schema, r.tabelle, ti) : null;
  if (ti?.name === 'nachname' && vn) titel = `concat_ws(', ', ${titel}, ${ausdruck(req, r.schema, r.tabelle, vn)})`;
  const info: TabInfo = {
    spalten, key,
    titel: titel ? `left((${titel})::text, 80)` : null,
    status: st ? `left((${ausdruck(req, r.schema, r.tabelle, st)})::text, 40)` : null,
  };
  cache.set(k, info);
  return info;
}

type Tx = Parameters<Parameters<typeof sql.begin>[1]>[0];

/** Sätze einer Tabelle zu einer Bedingung (Spalten als Text verglichen) – höchstens limit, dazu die Gesamtzahl */
async function saetze(tx: Tx, req: FastifyRequest, cache: Map<string, TabInfo>, r: Ref, bedingung: { spalte: string; wert: string }[], limit: number)
  : Promise<{ knoten: FlussKnoten[]; gesamt: number }> {
  const info = await tabInfo(req, cache, r);
  const params: string[] = [];
  const where = bedingung.map((b) => {
    params.push(b.wert);
    return b.spalte === 'ctid' ? `t.ctid = $${params.length}::tid` : `t.${ident(b.spalte)}::text = $${params.length}`;
  }).join(' and ');
  const keySel = info.key ? info.key.map((s, i) => `t.${ident(s.name)}::text as ${ident(`k${i}`)}`) : ['t.ctid::text as "k0"'];
  const rows = await tx.unsafe(
    `select ${keySel.join(', ')}, ${info.titel ?? 'null'} as titel, ${info.status ?? 'null'} as status, count(*) over () as gesamt
       from ${ident(r.schema)}.${ident(r.tabelle)} t where ${where || 'true'} limit ${limit}`, params);
  const knoten = rows.map((z) => {
    const schluessel: Record<string, string> = info.key
      ? Object.fromEntries(info.key.map((s, i) => [s.name, z[`k${i}`] as string]))
      : { ctid: z.k0 as string };
    const text = info.key ? info.key.map((s) => schluessel[s.name]).join(' / ') : '•••';
    return {
      id: `${name(r)}|${JSON.stringify(schluessel)}`, schema: r.schema, tabelle: r.tabelle, schluessel,
      schluesselText: text, titel: z.titel as string | null, status: z.status as string | null, statusArt: statusArt(z.status as string | null),
    };
  });
  return { knoten, gesamt: rows.length ? Number(rows[0].gesamt) : 0 };
}

const refBody = { schema: z.string(), tabelle: z.string() };
const flussBody = z.object({
  start: z.object({ ...refBody, spalte: z.string(), wert: z.string().trim().min(1, 'Bitte einen Wert eingeben.').max(500) }).optional(),
  erweitern: z.array(z.object({ ...refBody, schluessel: z.record(z.string(), z.string()) })).max(30).optional(),
});

export async function tabellenFlussRoutes(app: FastifyInstance) {
  const darf = { preHandler: requireAuth(P_TABELLEN) };

  app.get('/api/admin/tabellen/:schema/:tabelle/beziehungen', darf, async (req) => {
    const r = z.object(refBody).parse(req.params);
    if (!schemas().includes(r.schema)) throw new BusinessError('Tabelle nicht gefunden.', 404);
    const alle = await beziehungen();
    return { eltern: alle.filter((b) => gleich(b.kind, r)), kinder: alle.filter((b) => gleich(b.eltern, r)) };
  });

  app.post('/api/admin/tabellen/fluss', darf, async (req) => {
    const b = flussBody.parse(req.body ?? {});
    const cache = new Map<string, TabInfo>();
    const knoten = new Map<string, FlussKnoten>();
    const kanten: FlussKante[] = [];
    const sch = schemas();
    const pruefen = (r: Ref) => { if (!sch.includes(r.schema)) throw new BusinessError('Tabelle nicht gefunden.', 404); };
    try {
      return await sql.begin('read only', async (tx) => {
        await tx.unsafe(`set local statement_timeout = '20s'`);
        const start: string[] = [];
        if (b.start) {
          pruefen(b.start);
          const info = await tabInfo(req, cache, b.start);
          const sp = info.spalten.find((s) => s.name === b.start!.spalte);
          if (!sp) throw new BusinessError(`Spalte „${b.start.spalte}“ gibt es in ${name(b.start)} nicht.`);
          // geschützte Spalten nicht als Suchkriterium – sonst ließen sich Bankdaten oder Geheimnisse erraten
          if (sp.schutz) throw new BusinessError(`„${sp.name}“ ist geschützt und kann nicht als Startwert dienen – bitte ein anderes Feld wählen.`);
          const { knoten: k, gesamt } = await saetze(tx, req, cache, b.start, [{ spalte: sp.name, wert: b.start.wert }], MAX_START);
          if (!k.length) throw new BusinessError(`Kein Eintrag in ${name(b.start)} mit ${sp.name} = „${b.start.wert}“.`);
          for (const x of k) { knoten.set(x.id, x); start.push(x.id); }
          if (gesamt > k.length) knoten.set(`${name(b.start)}|weitere`, { id: `${name(b.start)}|weitere`, schema: b.start.schema, tabelle: b.start.tabelle, schluessel: {}, schluesselText: '', titel: null, status: null, statusArt: 'None', weitere: gesamt - k.length });
        }

        const alle = b.erweitern?.length ? await beziehungen() : [];
        for (const e of b.erweitern ?? []) {
          pruefen(e);
          const info = await tabInfo(req, cache, e);
          const keyNamen = info.key ? info.key.map((s) => s.name) : ['ctid'];
          if (keyNamen.some((n) => typeof e.schluessel[n] !== 'string')) throw new BusinessError(`Schlüssel für ${name(e)} unvollständig.`);
          const eigeneId = `${name(e)}|${JSON.stringify(Object.fromEntries(keyNamen.map((n) => [n, e.schluessel[n]])))}`;
          const keyBed = keyNamen.map((n) => ({ spalte: n, wert: e.schluessel[n] }));
          const alsKind = alle.filter((x) => gleich(x.kind, e));
          const alsEltern = alle.filter((x) => gleich(x.eltern, e));
          // Werte der Beziehungsspalten dieses Satzes (ungekürzt, nur serverseitig für die Suche der Nachbarn)
          const noetig = [...new Set([...alsKind.flatMap((x) => x.spalten), ...alsEltern.flatMap((x) => x.elternSpalten)])];
          if (!noetig.length) continue;
          const params: string[] = [];
          const where = keyBed.map((k) => { params.push(k.wert); return k.spalte === 'ctid' ? `t.ctid = $${params.length}::tid` : `t.${ident(k.spalte)}::text = $${params.length}`; }).join(' and ');
          const [zeile] = await tx.unsafe(`select ${noetig.map((n, i) => `t.${ident(n)}::text as ${ident(`v${i}`)}`).join(', ')} from ${ident(e.schema)}.${ident(e.tabelle)} t where ${where} limit 1`, params);
          if (!zeile) continue;
          const wert = (n: string) => zeile[`v${noetig.indexOf(n)}`] as string | null;

          const verbinden = async (andere: Ref, bed: { spalte: string; wert: string }[], bez: Beziehung, ichBinKind: boolean) => {
            const { knoten: k, gesamt } = await saetze(tx, req, cache, andere, bed, JE_BEZIEHUNG);
            const text = bez.spalten.join(', ');
            for (const x of k) {
              if (x.id === eigeneId) continue;
              if (!knoten.has(x.id)) knoten.set(x.id, x);
              kanten.push(ichBinKind ? { von: x.id, nach: eigeneId, text, art: bez.art } : { von: eigeneId, nach: x.id, text, art: bez.art });
            }
            if (gesamt > k.length) {
              const id = `${eigeneId}|${bez.id}|weitere`;
              knoten.set(id, { id, schema: andere.schema, tabelle: andere.tabelle, schluessel: {}, schluesselText: '', titel: null, status: null, statusArt: 'None', weitere: gesamt - k.length });
              kanten.push(ichBinKind ? { von: id, nach: eigeneId, text, art: bez.art } : { von: eigeneId, nach: id, text, art: bez.art });
            }
          };
          for (const bez of alsKind) {
            const werte = bez.spalten.map(wert);
            if (werte.some((w) => w === null || w === '')) continue;
            await verbinden(bez.eltern, bez.elternSpalten.map((s, i) => ({ spalte: s, wert: werte[i]! })), bez, true);
          }
          for (const bez of alsEltern) {
            const werte = bez.elternSpalten.map(wert);
            if (werte.some((w) => w === null || w === '')) continue;
            await verbinden(bez.kind, bez.spalten.map((s, i) => ({ spalte: s, wert: werte[i]! })), bez, false);
          }
        }
        return { start, knoten: [...knoten.values()], kanten };
      });
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      if (code === '57014') throw new BusinessError('Die Abfrage hat das Zeitlimit von 20 Sekunden überschritten.');
      if (/^(22|42)/.test(code)) throw new BusinessError(`Abfrage ungültig: ${(e as Error).message}`);
      throw e;
    }
  });
}
