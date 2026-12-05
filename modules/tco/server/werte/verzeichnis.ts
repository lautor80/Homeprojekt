/**
 * Eigene Werte: Verzeichnis der Datenquellen – alle Tabellen des Schemas tco (automatisch aus information_schema und
 * pg_constraint), ergänzt um die bekannten Namen, Feldtexte und Leserechte (quellen.ts) und die Freigaben der
 * Administration (tco.werte_quellen). Nur was hier steht und freigegeben ist, kann der Abfragebau verwenden.
 */
import type { Db } from '../verein.js';
import { DB } from '../verein.js';
import { BEKANNT, feldTyp, NIE_QUELLE, spalteGesperrt } from './quellen.js';
import type { Quelle, Spalte, Verknuepfung } from './modell.js';

let cache: { zeit: number; daten: Promise<Map<string, Quelle>> } | null = null;
/** nach einer Änderung der Freigaben neu lesen */
export const verzeichnisVergessen = () => { cache = null; };

export function verzeichnisLaden(db: Db = DB): Promise<Map<string, Quelle>> {
  if (cache && Date.now() - cache.zeit < 30_000) return cache.daten;
  const daten = lesen(db);
  cache = { zeit: Date.now(), daten };
  daten.catch(() => { cache = null; });
  return daten;
}

interface FreigabeZeile { tabelle: string; name: string | null; freigegeben: boolean; leserecht: string | null; gesperrt: string[] | null; feldtexte: Record<string, string> | null }

async function lesen(db: Db): Promise<Map<string, Quelle>> {
  const spalten = await db`
    select c.table_name::text as tabelle, c.column_name::text as spalte, c.data_type::text as typ
      from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
     where c.table_schema = 'tco' and t.table_type = 'BASE TABLE'
     order by c.table_name, c.ordinal_position`;
  const fks = await db`
    select cc.relname::text as tabelle, a.attname::text as feld, c.relname::text as ziel_tabelle, af.attname::text as ziel
      from pg_constraint k
      join pg_class cc on cc.oid = k.conrelid join pg_namespace n on n.oid = cc.relnamespace
      join pg_class c on c.oid = k.confrelid join pg_namespace cn on cn.oid = c.relnamespace
      join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
      join pg_attribute af on af.attrelid = k.confrelid and af.attnum = k.confkey[1]
     where k.contype = 'f' and array_length(k.conkey, 1) = 1 and n.nspname = 'tco' and cn.nspname = 'tco'`;
  const frei = new Map((await db`select tabelle, name, freigegeben, leserecht, gesperrt, feldtexte from tco.werte_quellen`)
    .map((r) => [r.tabelle as string, r as unknown as FreigabeZeile]));

  const jeTabelle = new Map<string, { name: string; typ: string }[]>();
  for (const s of spalten) {
    const t = s.tabelle as string;
    if (NIE_QUELLE.test(t)) continue;
    if (!jeTabelle.has(t)) jeTabelle.set(t, []);
    jeTabelle.get(t)!.push({ name: s.spalte as string, typ: s.typ as string });
  }
  const out = new Map<string, Quelle>();
  for (const [t, cols] of jeTabelle) {
    const b = BEKANNT[t];
    const f = frei.get(t);
    const gesperrt = f?.gesperrt ?? null;
    const texte = { ...(b?.feldtexte ?? {}), ...(f?.feldtexte ?? {}) };
    const sp: Spalte[] = [];
    for (const c of cols) {
      const ft = feldTyp(c.typ);
      if (!ft) continue;
      const g = spalteGesperrt(t, c.name, gesperrt);
      sp.push({ name: c.name, typ: ft.typ, zeitstempel: ft.zeitstempel, text: texte[c.name] || c.name, gesperrt: g.gesperrt, immerGesperrt: g.immer });
    }
    for (const v of b?.virtuell ?? []) {
      if (sp.some((s) => s.name === v.name)) continue;
      sp.push({ name: v.name, typ: v.typ, text: texte[v.name] || v.text, sql: v.sql, gesperrt: !!gesperrt?.includes(v.name), immerGesperrt: false });
    }
    const vk: Verknuepfung[] = [];
    for (const k of fks) if (k.tabelle === t && !vk.some((x) => x.feld === k.feld)) vk.push({ feld: k.feld as string, tabelle: k.ziel_tabelle as string, ziel: k.ziel as string, herkunft: 'FK' });
    for (const k of b?.verknuepfungen ?? []) if (!vk.some((x) => x.feld === k.feld)) vk.push({ ...k, herkunft: 'BEKANNT' });
    const leserecht = f?.leserecht || b?.leserecht || null;
    out.set(t, {
      tabelle: t, name: f?.name || b?.name || t, beschreibung: b?.beschreibung ?? '',
      // ohne Leserecht lässt sich nicht prüfen, wer die Werte sehen darf – dann gilt die Quelle als gesperrt
      freigegeben: !!f?.freigegeben && !!leserecht, leserecht,
      // unbekannte Tabellen mit Adressnummer gelten als personenbezogen
      person: b?.person ?? (cols.some((c) => c.name === 'adrnr') ? 'adrnr' : null), zeitfeld: b?.zeitfeld ?? null, bisfeld: b?.bisfeld ?? null,
      spalten: sp, verknuepfungen: vk.filter((x) => jeTabelle.has(x.tabelle)), bekannt: !!b,
    });
  }
  return out;
}

/** Fehlt dem Betrachter das Leserecht einer der Tabellen? → Name der ersten Quelle ohne Recht */
export function ohneRecht(quellen: Map<string, Quelle>, tabellen: string[], darf: (recht: string) => boolean): string | null {
  for (const t of tabellen) {
    const q = quellen.get(t);
    if (!q || !q.leserecht || !darf(q.leserecht)) return q?.name ?? t;
  }
  return null;
}
