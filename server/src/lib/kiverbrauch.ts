import { entschluesseln, verschluesseln } from '../geheimnis.js';
import { sql, type Tx } from '../db.js';
import { BusinessError } from '../errors.js';
import { activeModules } from '../modules.js';
import { rechtAbgeschaltet } from '../funktionsschalter.js';
import {
  abrufPlan, abrufZeitraum, adminSchluesselFehler, apiFehlerText, guthabenBerechnen, guthabenFehler, kiRecht, kostenAusgelassen, kostenUsd, openaiFehlerText, openaiSchluesselFehler, prognoseBerechnen,
  tokens, usd, zeilenAusBericht, zeilenAusKosten,
  type Anbieter, type BerichtBucket, type BucketBreite, type GuthabenEinstellung, type GuthabenStand, type OpenaiAusgelassen, type OpenaiBucket, type OpenaiNamen, type OpenaiZeile, type Prognose, type VerbrauchZeile,
} from './kiverbrauch-logik.js';

/**
 * Claude-Verbrauch (Administration → Einstellungen → <Anwendung> → Claude-Verbrauch): verbrauchte Tokens je API-Schlüssel
 * aus der Usage-API von Anthropic. Jede Anwendung (TC Oberthal, Euroflex, Vermietung) hat ihren eigenen Admin-Schlüssel,
 * ihre eigene Auswahl der API-Schlüssel und ihre eigenen Daten (core.ki_zugang, core.ki_verbrauch).
 *
 * Eine Anwendung macht mit, indem sie die Rechte „<modul>.kiverbrauch:display/edit“ (App „Claude-Verbrauch“, Bereich
 * „Einstellungen“), die Funktion „<modul>.kiverbrauch.abruf“ (ServerModule.kiAbrufAktiv) und das Kapitel in den Einstellungen anmeldet.
 * Der Admin-Schlüssel verlässt den Server nie (Oberfläche: maskiert).
 *
 * Dazu die Kosten von OpenAI (Costs-API, eigener Admin-Schlüssel): Das Portal ruft OpenAI selbst nicht auf, wohl aber n8n
 * beim Auslesen der Belege in Paperless (docs/n8n/QUALIFIZIERUNG.md). Das Guthaben wird je Anbieter getrennt geführt.
 */

export const ANTHROPIC_API = 'https://api.anthropic.com';
export const OPENAI_API = 'https://api.openai.com';
export const MASKE = '********';
const VERSION = '2023-06-01';

/** Anwendungen mit Claude-Verbrauch: aktiv und mit dem Recht im Katalog */
export const kiModule = () => activeModules().filter((m) => m.permissions.some((p) => p.id === kiRecht(m.id, 'display')));

export function kiModulPruefen(modul: string) {
  const m = kiModule().find((x) => x.id === modul);
  if (!m) throw new BusinessError(`Die Anwendung „${modul}“ hat keinen Claude-Verbrauch.`, 404);
  return m;
}

export interface Zugang {
  modul: string; admin_secret: string | null; api_keys: string[]; abgerufen_am: Date | null; abruf_fehler: string | null;
  openai: { admin_secret: string | null; auswahl: string[]; abgerufen_am: Date | null; fehler: string | null;
    /** Kosten des letzten Abrufs außerhalb der Auswahl */
    ausgelassen: OpenaiAusgelassen[]; guthaben: GuthabenEinstellung };
  guthaben: GuthabenEinstellung;
}

export async function zugangLesen(modul: string, db: Tx = sql as unknown as Tx): Promise<Zugang> {
  const [zeile] = await db`select modul, admin_secret, api_keys, abgerufen_am, abruf_fehler,
                              to_char(guthaben_start_datum, 'YYYY-MM-DD') as start_datum, guthaben_start_usd::float8 as start_betrag,
                              aufladung_schwelle_usd::float8 as schwelle, aufladung_ziel_usd::float8 as ziel,
                              saison_zuschlag_usd::float8 as saison_zuschlag, saison_von, saison_bis, eur_je_usd::float8 as eur_kurs,
                              openai_admin_secret, openai_auswahl, openai_abgerufen_am, openai_fehler, openai_ausgelassen,
                              to_char(openai_start_datum, 'YYYY-MM-DD') as openai_start_datum, openai_start_usd::float8 as openai_start,
                              openai_schwelle_usd::float8 as openai_schwelle, openai_ziel_usd::float8 as openai_ziel
                       from core.ki_zugang where modul = ${modul}`;
  const r = zeile as Record<string, any> | undefined;  
  if (!r) {
    return { modul, admin_secret: null, api_keys: [], abgerufen_am: null, abruf_fehler: null,
      openai: { admin_secret: null, auswahl: [], abgerufen_am: null, fehler: null, ausgelassen: [],
        guthaben: { startDatum: null, startBetrag: null, aufladungSchwelle: null, aufladungZiel: null } },
      guthaben: { startDatum: null, startBetrag: null, aufladungSchwelle: null, aufladungZiel: null, saisonZuschlag: null, saisonVon: null, saisonBis: null, eurKurs: null } };
  }
  return {
    modul, admin_secret: entschluesseln(r.admin_secret), api_keys: r.api_keys, abgerufen_am: r.abgerufen_am, abruf_fehler: r.abruf_fehler,
    openai: { admin_secret: entschluesseln(r.openai_admin_secret), auswahl: r.openai_auswahl, abgerufen_am: r.openai_abgerufen_am, fehler: r.openai_fehler,
      ausgelassen: r.openai_ausgelassen ?? [],
      guthaben: { startDatum: r.openai_start_datum ?? null, startBetrag: r.openai_start ?? null, aufladungSchwelle: r.openai_schwelle ?? null, aufladungZiel: r.openai_ziel ?? null } },
    guthaben: {
      startDatum: r.start_datum ?? null, startBetrag: r.start_betrag ?? null, aufladungSchwelle: r.schwelle ?? null, aufladungZiel: r.ziel ?? null,
      saisonZuschlag: r.saison_zuschlag ?? null, saisonVon: r.saison_von ?? null, saisonBis: r.saison_bis ?? null,
      eurKurs: r.eur_kurs ?? null,
    },
  };
}

/** Startguthaben, automatische Aufladung, Saisonzuschlag der Prognose und Euro-Kurs sichern (alles leer = kein Guthaben führen) */
export async function guthabenSpeichern(tx: Tx, modul: string, g: GuthabenEinstellung, wer: string): Promise<void> {
  const f = guthabenFehler(g);
  if (f) throw new BusinessError(f);
  await tx`insert into core.ki_zugang (modul, guthaben_start_datum, guthaben_start_usd, aufladung_schwelle_usd, aufladung_ziel_usd,
                                       saison_zuschlag_usd, saison_von, saison_bis, eur_je_usd, geaendert_am, geaendert_von)
           values (${modul}, ${g.startDatum}::date, ${g.startBetrag}, ${g.aufladungSchwelle}, ${g.aufladungZiel},
                   ${g.saisonZuschlag ?? null}, ${g.saisonVon ?? null}, ${g.saisonBis ?? null}, ${g.eurKurs ?? null}, now(), ${wer})
           on conflict (modul) do update set guthaben_start_datum = excluded.guthaben_start_datum, guthaben_start_usd = excluded.guthaben_start_usd,
             aufladung_schwelle_usd = excluded.aufladung_schwelle_usd, aufladung_ziel_usd = excluded.aufladung_ziel_usd,
             saison_zuschlag_usd = excluded.saison_zuschlag_usd, saison_von = excluded.saison_von, saison_bis = excluded.saison_bis,
             eur_je_usd = excluded.eur_je_usd,
             geaendert_am = now(), geaendert_von = excluded.geaendert_von`;
}

/** Startguthaben und automatische Aufladung bei OpenAI sichern (alles leer = kein Guthaben führen) */
export async function openaiGuthabenSpeichern(tx: Tx, modul: string, g: GuthabenEinstellung, wer: string): Promise<void> {
  const f = guthabenFehler(g);
  if (f) throw new BusinessError(f);
  await tx`insert into core.ki_zugang (modul, openai_start_datum, openai_start_usd, openai_schwelle_usd, openai_ziel_usd, geaendert_am, geaendert_von)
           values (${modul}, ${g.startDatum}::date, ${g.startBetrag}, ${g.aufladungSchwelle}, ${g.aufladungZiel}, now(), ${wer})
           on conflict (modul) do update set openai_start_datum = excluded.openai_start_datum, openai_start_usd = excluded.openai_start_usd,
             openai_schwelle_usd = excluded.openai_schwelle_usd, openai_ziel_usd = excluded.openai_ziel_usd,
             geaendert_am = now(), geaendert_von = excluded.geaendert_von`;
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
           values (${modul}, ${verschluesseln(key)}, ${e.apiKeys}::text[], now(), ${wer})
           on conflict (modul) do update set admin_secret = excluded.admin_secret, api_keys = excluded.api_keys,
             geaendert_am = now(), geaendert_von = excluded.geaendert_von`;
}

/** Zugang zu OpenAI sichern: Admin-Schlüssel (MASKE oder nicht angegeben = unverändert, leer = entfernen) und Auswahl der API-Schlüssel/Projekte */
export async function openaiZugangSpeichern(tx: Tx, modul: string, e: { adminKey?: string | null; auswahl: string[] }, wer: string): Promise<void> {
  const alt = await zugangLesen(modul, tx);
  const key = e.adminKey === undefined || e.adminKey === MASKE ? alt.openai.admin_secret : (e.adminKey ?? '').trim() || null;
  const f = key ? openaiSchluesselFehler(key) : null;
  if (f) throw new BusinessError(f);
  await tx`insert into core.ki_zugang (modul, openai_admin_secret, openai_auswahl, geaendert_am, geaendert_von)
           values (${modul}, ${verschluesseln(key)}, ${e.auswahl}::text[], now(), ${wer})
           on conflict (modul) do update set openai_admin_secret = excluded.openai_admin_secret, openai_auswahl = excluded.openai_auswahl,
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

/** Buckets des Verbrauchs in der Breite `breite` (Tag, Stunde, Minute), gruppiert nach API-Schlüssel und Modell */
export async function bericht(key: string, von: Date, bis: Date, breite: BucketBreite = '1d', limit = 31): Promise<BerichtBucket[]> {
  const out: BerichtBucket[] = [];
  let seite: string | null = null;
  for (let i = 0; i < 50; i++) {
    const p: [string, string][] = [
      ['starting_at', von.toISOString()], ['ending_at', bis.toISOString()], ['bucket_width', breite],
      ['group_by[]', 'api_key_id'], ['group_by[]', 'model'], ['limit', String(limit)],
    ];
    if (seite) p.push(['page', seite]);
    const r = await adminGet<{ data: BerichtBucket[]; has_more: boolean; next_page: string | null }>(key, '/v1/organizations/usage_report/messages', p);
    out.push(...(r.data ?? []));
    if (!r.has_more || !r.next_page) break;
    seite = r.next_page;
  }
  return out;
}

/** GET an die Admin-API von OpenAI; wirft BusinessError mit verständlichem Text */
async function openaiGet<T>(key: string, pfad: string, params: [string, string][]): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${OPENAI_API}${pfad}?${new URLSearchParams(params).toString()}`, {
      headers: { authorization: `Bearer ${key}`, 'user-agent': 'Vereinsportal/1.0 (KI-Kosten)' },
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    throw new BusinessError(`OpenAI ist nicht erreichbar (${(e as Error).message}).`, 502);
  }
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* kein JSON */ }
  if (!res.ok) throw new BusinessError(openaiFehlerText(res.status, (data as { error?: { message?: string } } | null)?.error?.message ?? null), 502);
  return data as T;
}

/** Id → Name aus einer Liste der Admin-API von OpenAI (seitenweise über `after`) */
async function openaiListe(key: string, pfad: string, extra: [string, string][] = []): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  let nach: string | null = null;
  for (let seite = 0; seite < 50; seite++) {
    const p: [string, string][] = [['limit', '100'], ...extra];
    if (nach) p.push(['after', nach]);
    const r = await openaiGet<{ data: { id: string; name: string | null }[]; has_more: boolean; last_id: string | null }>(key, pfad, p);
    for (const k of r.data ?? []) if (k.name) out.set(k.id, k.name);
    if (!r.has_more || !r.last_id) break;
    nach = r.last_id;
  }
  return out;
}

/** Kosten je Tag (UTC) seit `von`, gruppiert nach Projekt, API-Schlüssel und Posten – einschließlich des laufenden Tages, soweit OpenAI ihn schon meldet */
async function openaiKosten(key: string, von: Date): Promise<OpenaiBucket[]> {
  const out: OpenaiBucket[] = [];
  let seite: string | null = null;
  for (let i = 0; i < 50; i++) {
    const p: [string, string][] = [
      ['start_time', String(von.getTime() / 1000)], ['bucket_width', '1d'], ['limit', '180'],
      ['group_by[]', 'project_id'], ['group_by[]', 'api_key_id'], ['group_by[]', 'line_item'],
    ];
    if (seite) p.push(['page', seite]);
    const r = await openaiGet<{ data: OpenaiBucket[]; has_more: boolean; next_page: string | null }>(key, '/v1/organization/costs', p);
    out.push(...(r.data ?? []));
    if (!r.has_more || !r.next_page) break;
    seite = r.next_page;
  }
  return out;
}

/**
 * Namen der Projekte und API-Schlüssel, die in den Kosten vorkommen. Ein eingeschränkter Admin-Schlüssel darf sie evtl. nicht
 * lesen: ohne Auswahl stehen dann die Ids in der Tabelle, mit Auswahl ist es ein Fehler (Namen ließen sich nicht zuordnen).
 */
async function openaiNamen(key: string, buckets: OpenaiBucket[], auswahl: string[]): Promise<OpenaiNamen> {
  const ids = [...new Set(buckets.flatMap((b) => (b.results ?? []).map((r) => r.project_id)).filter((x): x is string => !!x))];
  try {
    const projekte = await openaiListe(key, '/v1/organization/projects', [['include_archived', 'true']]);
    const schluessel = new Map<string, string>();
    for (const id of ids) for (const [k, n] of await openaiListe(key, `/v1/organization/projects/${encodeURIComponent(id)}/api_keys`)) schluessel.set(k, n);
    return { projekte, schluessel };
  } catch (e) {
    if (auswahl.length) throw e;
    return { projekte: new Map(), schluessel: new Map() };
  }
}

/** Zeilen eines Anbieters ab `von` ersetzen */
async function zeilenErsetzen(tx: Tx, modul: string, anbieter: Anbieter, von: Date, zeilen: (VerbrauchZeile & { kosten_usd?: number })[]): Promise<void> {
  await tx`delete from core.ki_verbrauch where modul = ${modul} and anbieter = ${anbieter} and tag >= ${von.toISOString().slice(0, 10)}::date`;
  if (!zeilen.length) return;
  await tx`insert into core.ki_verbrauch (modul, anbieter, tag, api_key_id, api_key_name, modell, input, output, cache_schreiben, cache_lesen, kosten_usd)
           select ${modul}, ${anbieter}, * from unnest(
             ${zeilen.map((x) => x.tag)}::date[], ${zeilen.map((x) => x.api_key_id)}::text[], ${zeilen.map((x) => x.api_key_name)}::text[],
             ${zeilen.map((x) => x.modell)}::text[], ${zeilen.map((x) => x.input)}::bigint[], ${zeilen.map((x) => x.output)}::bigint[],
             ${zeilen.map((x) => x.cache_schreiben)}::bigint[], ${zeilen.map((x) => x.cache_lesen)}::bigint[],
             ${zeilen.map((x) => x.kosten_usd ?? null)}::numeric[])`;
}

export interface AbrufErgebnis { zeilen: number; summe: number; text: string }

/** Kosten der letzten `tage` Tage von OpenAI holen und speichern (ersetzt den Zeitraum); Fehler stehen danach am Zugang */
async function abrufenOpenai(modul: string, tage: number, z: Zugang): Promise<AbrufErgebnis> {
  const { von } = abrufZeitraum(tage);
  const key = z.openai.admin_secret!;
  let zeilen: OpenaiZeile[], ausgelassen: OpenaiAusgelassen[];
  try {
    const buckets = await openaiKosten(key, von);
    const namen = await openaiNamen(key, buckets, z.openai.auswahl);
    zeilen = zeilenAusKosten(buckets, namen, z.openai.auswahl);
    ausgelassen = kostenAusgelassen(buckets, namen, z.openai.auswahl);
  } catch (e) {
    await sql`update core.ki_zugang set openai_fehler = ${(e as Error).message} where modul = ${modul}`;
    throw e;
  }
  await sql.begin(async (tx) => {
    await zeilenErsetzen(tx as unknown as Tx, modul, 'openai', von, zeilen);
    await tx`update core.ki_zugang set openai_abgerufen_am = now(), openai_fehler = null,
               openai_ausgelassen = ${tx.json(ausgelassen as never)} where modul = ${modul}`;
  });
  const summe = zeilen.reduce((s, x) => s + x.input + x.output + x.cache_schreiben + x.cache_lesen, 0);
  const fehlt = ausgelassen.reduce((s, a) => s + a.kosten, 0);
  return { zeilen: zeilen.length, summe, text: `OpenAI ${usd(zeilen.reduce((s, x) => s + x.kosten_usd, 0))} seit ${von.toISOString().slice(0, 10)}`
    + (fehlt ? ` (${usd(fehlt)} außerhalb der Auswahl)` : '') };
}

/**
 * Verbrauch der letzten `tage` Tage von allen eingerichteten Anbietern holen. Scheitert einer, werden die Daten des anderen
 * trotzdem gespeichert; der Fehler wird danach gemeldet.
 */
export async function abrufen(modul: string, tage: number): Promise<AbrufErgebnis> {
  const z = await zugangLesen(modul);
  const laeufe = [
    ...(z.admin_secret ? [abrufenAnthropic(modul, tage, z)] : []),
    ...(z.openai.admin_secret ? [abrufenOpenai(modul, tage, z)] : []),
  ];
  if (!laeufe.length) throw new BusinessError('Bitte zuerst einen Admin-Schlüssel (Anthropic oder OpenAI) eintragen und sichern.');
  const ergebnisse = await Promise.allSettled(laeufe);
  const gut = ergebnisse.flatMap((e) => (e.status === 'fulfilled' ? [e.value] : []));
  const fehler = ergebnisse.flatMap((e) => (e.status === 'rejected' ? [e.reason as Error] : []));
  if (fehler.length === 1 && !gut.length) throw fehler[0];
  if (fehler.length) throw new BusinessError([...fehler.map((f) => f.message), ...gut.map((g) => `Abgerufen: ${g.text}`)].join(' · '), 502);
  return { zeilen: gut.reduce((s, g) => s + g.zeilen, 0), summe: gut.reduce((s, g) => s + g.summe, 0), text: gut.map((g) => g.text).join(' · ') };
}

/**
 * Verbrauch der letzten `tage` Tage von Anthropic holen und für die Anwendung speichern (ersetzt den Zeitraum ganz –
 * so wirkt auch eine geänderte Auswahl der API-Schlüssel). Fehler stehen danach am Zugang (Anzeige im Kapitel).
 * Der laufende UTC-Tag kommt aus Stunden- und Minutenbuckets (abrufPlan) – Tagesbuckets liefert Anthropic erst am Folgetag.
 */
async function abrufenAnthropic(modul: string, tage: number, z: Zugang): Promise<AbrufErgebnis> {
  const jetzt = new Date();
  const { von } = abrufZeitraum(tage, jetzt);
  const key = z.admin_secret!;
  let zeilen: VerbrauchZeile[];
  try {
    const [namen, ...teile] = await Promise.all([
      schluesselNamen(key),
      ...abrufPlan(tage, jetzt).map((t) => bericht(key, t.von, t.bis, t.breite, t.limit)),
    ]);
    zeilen = zeilenAusBericht(teile.flat(), namen, z.api_keys ?? []);
  } catch (e) {
    await sql`update core.ki_zugang set abruf_fehler = ${(e as Error).message} where modul = ${modul}`;
    throw e;
  }
  await sql.begin(async (tx) => {
    await zeilenErsetzen(tx as unknown as Tx, modul, 'anthropic', von, zeilen);
    await tx`update core.ki_zugang set abgerufen_am = now(), abruf_fehler = null where modul = ${modul}`;
  });
  const summe = zeilen.reduce((s, x) => s + x.input + x.output + x.cache_schreiben + x.cache_lesen, 0);
  return { zeilen: zeilen.length, summe, text: `${tokens(summe)} Tokens in ${zeilen.length} Zeile(n) seit ${von.toISOString().slice(0, 10)}` };
}

/** Darf der tägliche Abruf für die Anwendung laufen? (App und Funktion an, Admin-Schlüssel eingetragen) */
export async function automatischAbrufbar(): Promise<string[]> {
  const rows = await sql`select modul from core.ki_zugang where coalesce(admin_secret, '') <> '' or coalesce(openai_admin_secret, '') <> ''`;
  const mit = new Set(rows.map((r) => r.modul as string));
  return kiModule().filter((m) => mit.has(m.id) && (m.kiAbrufAktiv?.() ?? true) && !rechtAbgeschaltet(kiRecht(m.id, 'edit'))).map((m) => m.id);
}

type Summen = { input: number; output: number; cache_schreiben: number; cache_lesen: number; summe: number };
/** kosten: USD zu Listenpreisen (null = kein Modell mit Preis); ohnePreis: Tokens von Modellen ohne Preis (nicht in den Kosten) */
type MitKosten = { kosten: number | null; ohnePreis: number };

export interface Auswertung {
  schluessel: (Summen & MitKosten & { anbieter: Anbieter; api_key_id: string; api_key_name: string | null })[];
  modelle: (Summen & MitKosten & { anbieter: Anbieter; modell: string })[];
  /** je Tag die Summe und je Anbieter der Anteil (gestapeltes Diagramm) */
  tage: { tag: string; summe: number; kosten: number; je: Record<Anbieter, { summe: number; kosten: number }> }[];
  kosten: number;
  /** davon Claude (Listenpreise) und OpenAI (von OpenAI berechnet) */
  kostenJe: Record<Anbieter, number>;
  ohnePreis: string[];
  guthaben: GuthabenStand | null;
  /** Hochrechnung: wie lange reicht das Guthaben beim bisherigen Verbrauch (aus dem Stand des letzten Abrufs) */
  prognose: Prognose | null;
  /** dasselbe für OpenAI */
  openaiGuthaben: GuthabenStand | null;
  openaiPrognose: Prognose | null;
}

interface Roh { anbieter: Anbieter; kosten_usd: number | null; tag: string; api_key_id: string; api_key_name: string | null; modell: string; input: number; output: number; cache_schreiben: number; cache_lesen: number }

/** Summen und Kosten je Gruppe aus Rohzeilen (Tag × Schlüssel × Modell) */
function gruppieren<K extends string>(zeilen: Roh[], schluessel: (z: Roh) => K) {
  const out = new Map<K, Summen & MitKosten & { erste: Roh }>();
  for (const z of zeilen) {
    const k = schluessel(z);
    const g = out.get(k) ?? { input: 0, output: 0, cache_schreiben: 0, cache_lesen: 0, summe: 0, kosten: null, ohnePreis: 0, erste: z };
    const summe = z.input + z.output + z.cache_schreiben + z.cache_lesen;
    g.input += z.input; g.output += z.output; g.cache_schreiben += z.cache_schreiben; g.cache_lesen += z.cache_lesen; g.summe += summe;
    if (!g.erste.api_key_name && z.api_key_name) g.erste = z;
    const k$ = z.kosten_usd ?? kostenUsd(z.modell, z);
    if (k$ == null) g.ohnePreis += summe; else g.kosten = (g.kosten ?? 0) + k$;
    out.set(k, g);
  }
  return [...out.values()];
}

const rohLesen = (modul: string, von: string, bis: string) => sql`
  select anbieter, kosten_usd::float8 as kosten_usd, to_char(tag, 'YYYY-MM-DD') as tag, api_key_id, api_key_name, modell, input::float8 as input, output::float8 as output,
         cache_schreiben::float8 as cache_schreiben, cache_lesen::float8 as cache_lesen
  from core.ki_verbrauch where modul = ${modul} and tag between ${von}::date and ${bis}::date order by tag` as unknown as Promise<Roh[]>;

/**
 * Verbrauch der Anwendung im Zeitraum [von, bis] (Tage einschließlich) – je Schlüssel, je Modell und je Tag, jeweils mit
 * Kosten in USD (Claude zu Listenpreisen, OpenAI wie berechnet). Dazu das geschätzte Guthaben je Anbieter (unabhängig vom Zeitraum: vom Startdatum bis heute) und die
 * Prognose, wie lange es reicht – gerechnet aus dem Stand des letzten Abrufs, also mit jedem Abruf neu.
 */
export async function auswerten(modul: string, von: string, bis: string, heute = new Date().toISOString().slice(0, 10)): Promise<Auswertung> {
  const z = await zugangLesen(modul);
  const seit = (start: string | null) => start ? rohLesen(modul, start, heute > start ? heute : start) : Promise.resolve([] as Roh[]);
  const [roh, seitStart, seitStartOpenai] = await Promise.all([rohLesen(modul, von, bis), seit(z.guthaben.startDatum), seit(z.openai.guthaben.startDatum)]);
  const ohne = ({ erste: _e, ...r }: Summen & MitKosten & { erste: Roh }) => r;
  const schluessel = gruppieren(roh, (x) => `${x.anbieter}|${x.api_key_id}`)
    .map((g) => ({ anbieter: g.erste.anbieter, api_key_id: g.erste.api_key_id, api_key_name: g.erste.api_key_name, ...ohne(g) }))
    .sort((a, b) => b.summe - a.summe);
  const modelle = gruppieren(roh, (x) => `${x.anbieter}|${x.modell}`).map((g) => ({ anbieter: g.erste.anbieter, modell: g.erste.modell, ...ohne(g) })).sort((a, b) => b.summe - a.summe);
  const jeTag = (a: Anbieter) => new Map(gruppieren(roh.filter((x) => x.anbieter === a), (x) => x.tag).map((g) => [g.erste.tag, { summe: g.summe, kosten: g.kosten ?? 0 }]));
  const tageJe = { anthropic: jeTag('anthropic'), openai: jeTag('openai') }, nichts = { summe: 0, kosten: 0 };
  const tage = gruppieren(roh, (x) => x.tag).map((g) => ({ tag: g.erste.tag, summe: g.summe, kosten: g.kosten ?? 0,
    je: { anthropic: tageJe.anthropic.get(g.erste.tag) ?? nichts, openai: tageJe.openai.get(g.erste.tag) ?? nichts } }));
  const kostenJeTag = (zeilen: Roh[], a: Anbieter) => gruppieren(zeilen.filter((x) => x.anbieter === a), (x) => x.tag).map((g) => ({ tag: g.erste.tag, kosten: g.kosten ?? 0 }));
  const guthaben = guthabenBerechnen(z.guthaben, kostenJeTag(seitStart, 'anthropic'));
  const openaiGuthaben = guthabenBerechnen(z.openai.guthaben, kostenJeTag(seitStartOpenai, 'openai'));
  const summeKosten = (a: Anbieter) => modelle.reduce((s, m) => s + (m.anbieter === a ? m.kosten ?? 0 : 0), 0);
  const kostenJe = { anthropic: summeKosten('anthropic'), openai: summeKosten('openai') };
  return {
    schluessel, modelle, tage,
    kosten: kostenJe.anthropic + kostenJe.openai, kostenJe,
    ohnePreis: modelle.filter((m) => m.ohnePreis > 0).map((m) => m.modell),
    guthaben,
    prognose: prognoseBerechnen(z.guthaben, guthaben, z.abgerufen_am),
    openaiGuthaben,
    openaiPrognose: prognoseBerechnen(z.openai.guthaben, openaiGuthaben, z.openai.abgerufen_am),
  };
}
