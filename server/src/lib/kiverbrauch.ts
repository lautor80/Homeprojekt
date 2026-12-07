import { sql, type Tx } from '../db.js';
import { BusinessError } from '../errors.js';
import { activeModules } from '../modules.js';
import { rechtAbgeschaltet } from '../funktionsschalter.js';
import {
  abrufZeitraum, adminSchluesselFehler, apiFehlerText, kiRecht, tokens, zeilenAusBericht,
  type BerichtBucket, type VerbrauchZeile,
} from './kiverbrauch-logik.js';

/**
 * Claude-Verbrauch (Administration → Einstellungen → <Anwendung> → Claude-Verbrauch): verbrauchte Tokens je API-Schlüssel
 * aus der Usage-API von Anthropic. Jede Anwendung (TC Oberthal, Euroflex, Vermietung) hat ihren eigenen Admin-Schlüssel,
 * ihre eigene Auswahl der API-Schlüssel und ihre eigenen Daten (core.ki_zugang, core.ki_verbrauch).
 *
 * Eine Anwendung macht mit, indem sie die Rechte „<modul>.kiverbrauch:display/edit“ (App „Claude-Verbrauch“, Bereich
 * „Einstellungen“), die Funktion „<modul>.kiverbrauch.abruf“ (ServerModule.kiAbrufAktiv) und das Kapitel in den Einstellungen anmeldet.
 * Der Admin-Schlüssel verlässt den Server nie (Oberfläche: maskiert).
 */

export const ANTHROPIC_API = 'https://api.anthropic.com';
export const MASKE = '********';
const VERSION = '2023-06-01';

/** Anwendungen mit Claude-Verbrauch: aktiv und mit dem Recht im Katalog */
export const kiModule = () => activeModules().filter((m) => m.permissions.some((p) => p.id === kiRecht(m.id, 'display')));

export function kiModulPruefen(modul: string) {
  const m = kiModule().find((x) => x.id === modul);
  if (!m) throw new BusinessError(`Die Anwendung „${modul}“ hat keinen Claude-Verbrauch.`, 404);
  return m;
}

export interface Zugang { modul: string; admin_secret: string | null; api_keys: string[]; abgerufen_am: Date | null; abruf_fehler: string | null }

export async function zugangLesen(modul: string, db: Tx = sql as unknown as Tx): Promise<Zugang> {
  const [r] = await db`select modul, admin_secret, api_keys, abgerufen_am, abruf_fehler from core.ki_zugang where modul = ${modul}`;
  return r ? (r as unknown as Zugang) : { modul, admin_secret: null, api_keys: [], abgerufen_am: null, abruf_fehler: null };
}

export async function zugangSpeichern(tx: Tx, modul: string, e: { adminKey?: string | null; apiKeys: string[] }, wer: string): Promise<void> {
  const alt = await zugangLesen(modul, tx);
  let key = e.adminKey === undefined || e.adminKey === MASKE ? alt.admin_secret : (e.adminKey ?? '').trim() || null;
  if (key) {
    const f = adminSchluesselFehler(key);
    if (f) throw new BusinessError(f);
  }
  key = key || null;
  await tx`insert into core.ki_zugang (modul, admin_secret, api_keys, geaendert_am, geaendert_von)
           values (${modul}, ${key}, ${e.apiKeys}::text[], now(), ${wer})
           on conflict (modul) do update set admin_secret = excluded.admin_secret, api_keys = excluded.api_keys,
             geaendert_am = now(), geaendert_von = excluded.geaendert_von`;
}

/** GET an die Admin-API; wirft BusinessError mit verständlichem Text */
async function adminGet<T>(key: string, pfad: string, params: [string, string][]): Promise<T> {
  const url = `${ANTHROPIC_API}${pfad}?${new URLSearchParams(params).toString()}`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { 'x-api-key': key, 'anthropic-version': VERSION, 'user-agent': 'Vereinsportal/1.0 (Claude-Verbrauch)' },
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    throw new BusinessError(`Anthropic ist nicht erreichbar (${(e as Error).message}).`, 502);
  }
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* kein JSON */ }
  if (!res.ok) throw new BusinessError(apiFehlerText(res.status, (data as { error?: { message?: string } } | null)?.error?.message ?? null), 502);
  return data as T;
}

/** Namen aller API-Schlüssel der Organisation (Id → Name) */
export async function schluesselNamen(key: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  let nach: string | null = null;
  for (let seite = 0; seite < 50; seite++) {
    const p: [string, string][] = [['limit', '100']];
    if (nach) p.push(['after_id', nach]);
    const r = await adminGet<{ data: { id: string; name: string }[]; has_more: boolean; last_id: string | null }>(key, '/v1/organizations/api_keys', p);
    for (const k of r.data ?? []) out.set(k.id, k.name);
    if (!r.has_more || !r.last_id) break;
    nach = r.last_id;
  }
  return out;
}

/** Tagesbuckets des Verbrauchs, gruppiert nach API-Schlüssel und Modell */
export async function bericht(key: string, von: Date, bis: Date): Promise<BerichtBucket[]> {
  const out: BerichtBucket[] = [];
  let seite: string | null = null;
  for (let i = 0; i < 50; i++) {
    const p: [string, string][] = [
      ['starting_at', von.toISOString()], ['ending_at', bis.toISOString()], ['bucket_width', '1d'],
      ['group_by[]', 'api_key_id'], ['group_by[]', 'model'], ['limit', '31'],
    ];
    if (seite) p.push(['page', seite]);
    const r = await adminGet<{ data: BerichtBucket[]; has_more: boolean; next_page: string | null }>(key, '/v1/organizations/usage_report/messages', p);
    out.push(...(r.data ?? []));
    if (!r.has_more || !r.next_page) break;
    seite = r.next_page;
  }
  return out;
}

/**
 * Verbrauch der letzten `tage` Tage von Anthropic holen und für die Anwendung speichern (ersetzt den Zeitraum ganz –
 * so wirkt auch eine geänderte Auswahl der API-Schlüssel). Fehler stehen danach am Zugang (Anzeige im Kapitel).
 */
export async function abrufen(modul: string, tage: number): Promise<{ zeilen: number; summe: number; text: string }> {
  const z = await zugangLesen(modul);
  if (!z.admin_secret) throw new BusinessError('Bitte zuerst den Admin-Schlüssel eintragen und sichern.');
  const { von, bis } = abrufZeitraum(tage);
  let zeilen: VerbrauchZeile[];
  try {
    const [namen, buckets] = await Promise.all([schluesselNamen(z.admin_secret), bericht(z.admin_secret, von, bis)]);
    zeilen = zeilenAusBericht(buckets, namen, z.api_keys ?? []);
  } catch (e) {
    await sql`update core.ki_zugang set abruf_fehler = ${(e as Error).message} where modul = ${modul}`;
    throw e;
  }
  await sql.begin(async (tx) => {
    await tx`delete from core.ki_verbrauch where modul = ${modul} and tag >= ${von.toISOString().slice(0, 10)}::date`;
    if (zeilen.length) {
      await tx`insert into core.ki_verbrauch (modul, tag, api_key_id, api_key_name, modell, input, output, cache_schreiben, cache_lesen)
               select ${modul}, * from unnest(
                 ${zeilen.map((x) => x.tag)}::date[], ${zeilen.map((x) => x.api_key_id)}::text[], ${zeilen.map((x) => x.api_key_name)}::text[],
                 ${zeilen.map((x) => x.modell)}::text[], ${zeilen.map((x) => x.input)}::bigint[], ${zeilen.map((x) => x.output)}::bigint[],
                 ${zeilen.map((x) => x.cache_schreiben)}::bigint[], ${zeilen.map((x) => x.cache_lesen)}::bigint[])`;
    }
    await tx`update core.ki_zugang set abgerufen_am = now(), abruf_fehler = null where modul = ${modul}`;
  });
  const summe = zeilen.reduce((s, x) => s + x.input + x.output + x.cache_schreiben + x.cache_lesen, 0);
  return { zeilen: zeilen.length, summe, text: `${tokens(summe)} Tokens in ${zeilen.length} Zeile(n) seit ${von.toISOString().slice(0, 10)}` };
}

/** Darf der tägliche Abruf für die Anwendung laufen? (App und Funktion an, Admin-Schlüssel eingetragen) */
export async function automatischAbrufbar(): Promise<string[]> {
  const rows = await sql`select modul from core.ki_zugang where admin_secret is not null and admin_secret <> ''`;
  const mit = new Set(rows.map((r) => r.modul as string));
  return kiModule().filter((m) => mit.has(m.id) && (m.kiAbrufAktiv?.() ?? true) && !rechtAbgeschaltet(kiRecht(m.id, 'edit'))).map((m) => m.id);
}

export interface Auswertung {
  schluessel: { api_key_id: string; api_key_name: string | null; input: number; output: number; cache_schreiben: number; cache_lesen: number; summe: number }[];
  modelle: { modell: string; input: number; output: number; cache_schreiben: number; cache_lesen: number; summe: number }[];
  tage: { tag: string; summe: number }[];
}

/** Verbrauch der Anwendung im Zeitraum [von, bis] (Tage einschließlich) – je Schlüssel, je Modell und je Tag */
export async function auswerten(modul: string, von: string, bis: string): Promise<Auswertung> {
  const summe = sql`sum(input + output + cache_schreiben + cache_lesen)::float8`;
  const basis = sql`from core.ki_verbrauch where modul = ${modul} and tag between ${von}::date and ${bis}::date`;
  const [schluessel, modelle, tage] = await Promise.all([
    sql`select api_key_id, max(api_key_name) as api_key_name, sum(input)::float8 as input, sum(output)::float8 as output,
               sum(cache_schreiben)::float8 as cache_schreiben, sum(cache_lesen)::float8 as cache_lesen, ${summe} as summe
        ${basis} group by api_key_id order by summe desc`,
    sql`select modell, sum(input)::float8 as input, sum(output)::float8 as output,
               sum(cache_schreiben)::float8 as cache_schreiben, sum(cache_lesen)::float8 as cache_lesen, ${summe} as summe
        ${basis} group by modell order by summe desc`,
    sql`select to_char(tag, 'YYYY-MM-DD') as tag, ${summe} as summe ${basis} group by tag order by tag`,
  ]);
  return { schluessel, modelle, tage } as unknown as Auswertung;
}
