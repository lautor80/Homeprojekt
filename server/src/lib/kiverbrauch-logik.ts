/**
 * Claude-Verbrauch: reine Logik ohne Importe (lokal und in der CI ohne Datenbank testbar).
 * Abruf, Speicherung und Routen stehen in kiverbrauch.ts bzw. routes/kiverbrauch.ts.
 */

/** Name der App im Rechtekatalog jeder Anwendung (Bereich „Einstellungen“) – so heißt auch das Kapitel */
export const KI_APP = 'Claude-Verbrauch';

/** Rechte je Anwendung: „<modul>.kiverbrauch:display“ (ansehen) und „<modul>.kiverbrauch:edit“ (Zugang pflegen, abrufen) */
export const kiRecht = (modul: string, art: 'display' | 'edit'): string => `${modul}.kiverbrauch:${art}`;

/** Ausschnitt eines Eintrags der Usage-API (usage_report/messages, gruppiert nach api_key_id und model) */
export interface BerichtEintrag {
  api_key_id?: string | null;
  model?: string | null;
  uncached_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation?: Record<string, number | null> | null;
  output_tokens?: number | null;
}
export interface BerichtBucket { starting_at: string; ending_at?: string; results: BerichtEintrag[] }

export interface VerbrauchZeile {
  tag: string;
  api_key_id: string;
  api_key_name: string | null;
  modell: string;
  input: number;
  output: number;
  cache_schreiben: number;
  cache_lesen: number;
}

/** Eingabe der Auswahl: Namen oder Ids, getrennt durch Komma, Semikolon oder Zeilenumbruch – ohne Leere und Doppelte */
export function auswahlLesen(text: string | string[] | null | undefined): string[] {
  const teile = (Array.isArray(text) ? text : String(text ?? '').split(/[,;\n]/)).map((s) => s.trim()).filter(Boolean);
  return teile.filter((s, i) => teile.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i);
}

/** Zählt der Schlüssel zur Anwendung? Leere Auswahl = alle; sonst Id oder Name (ohne Groß-/Kleinschreibung) */
export function passt(auswahl: string[], id: string, name: string | null): boolean {
  if (!auswahl.length) return true;
  if (!id) return false;
  const a = auswahl.map((s) => s.toLowerCase());
  return a.includes(id.toLowerCase()) || (!!name && a.includes(name.toLowerCase()));
}

const zahl = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/**
 * Buckets der Usage-API → Zeilen je Tag, API-Schlüssel und Modell (nur die ausgewählten Schlüssel).
 * Cache-Schreiben = Summe aller Cache-Arten (5 Minuten, 1 Stunde); Tag = Beginn des Buckets (UTC).
 */
export function zeilenAusBericht(buckets: BerichtBucket[], namen: ReadonlyMap<string, string>, auswahl: string[]): VerbrauchZeile[] {
  const out = new Map<string, VerbrauchZeile>();
  for (const b of buckets) {
    const tag = String(b.starting_at).slice(0, 10);
    for (const r of b.results ?? []) {
      const id = r.api_key_id ?? '';
      const name = id ? namen.get(id) ?? null : null;
      if (!passt(auswahl, id, name)) continue;
      const modell = r.model || 'unbekannt';
      const schluessel = `${tag}|${id}|${modell}`;
      const z = out.get(schluessel) ?? { tag, api_key_id: id, api_key_name: name, modell, input: 0, output: 0, cache_schreiben: 0, cache_lesen: 0 };
      z.input += zahl(r.uncached_input_tokens);
      z.output += zahl(r.output_tokens);
      z.cache_lesen += zahl(r.cache_read_input_tokens);
      z.cache_schreiben += Object.values(r.cache_creation ?? {}).reduce<number>((s, v) => s + zahl(v), 0);
      out.set(schluessel, z);
    }
  }
  return [...out.values()].filter((z) => z.input || z.output || z.cache_lesen || z.cache_schreiben)
    .sort((a, b) => a.tag.localeCompare(b.tag) || a.api_key_id.localeCompare(b.api_key_id) || a.modell.localeCompare(b.modell));
}

/** Zeitraum für den Abruf: die letzten `tage` Tage einschließlich heute, als ganze UTC-Tage [von, bis) */
export function abrufZeitraum(tage: number, jetzt: Date = new Date()): { von: Date; bis: Date } {
  const n = Math.min(Math.max(Math.trunc(tage) || 1, 1), 366);
  const heute = Date.UTC(jetzt.getUTCFullYear(), jetzt.getUTCMonth(), jetzt.getUTCDate());
  return { von: new Date(heute - (n - 1) * 86_400_000), bis: new Date(heute + 86_400_000) };
}

/** Admin-Schlüssel plausibel? (Ein normaler API-Schlüssel reicht für die Usage-API nicht.) Liefert den Fehlertext oder null. */
export function adminSchluesselFehler(s: string): string | null {
  const t = s.trim();
  if (!t) return null;
  if (/\s/.test(t)) return 'Der Admin-Schlüssel enthält Leerzeichen – bitte vollständig und ohne Leerzeichen einfügen.';
  if (t.startsWith('sk-ant-api')) return 'Das ist ein normaler API-Schlüssel. Für den Verbrauch braucht es einen Admin-Schlüssel (beginnt mit „sk-ant-admin“), anzulegen in der Claude Console unter Settings → Admin Keys.';
  if (!t.startsWith('sk-ant-admin')) return 'Ein Admin-Schlüssel beginnt mit „sk-ant-admin“.';
  return null;
}

/** Fehlertext für eine Antwort der Admin-API, die nicht ok ist */
export function apiFehlerText(status: number, meldung?: string | null): string {
  if (status === 401) return 'Anthropic lehnt den Admin-Schlüssel ab (ungültig oder gelöscht).';
  if (status === 403) return `Kein Zugriff auf die Verbrauchsdaten${meldung ? ` (${meldung})` : ''}. Die Admin-API gibt es nur für Organisationen, nicht für Einzelkonten.`;
  if (status === 429) return 'Anthropic meldet zu viele Anfragen – bitte später erneut abrufen.';
  return `Anthropic antwortet mit Fehler ${status}${meldung ? `: ${meldung}` : ''}.`;
}

/** Tokens lesbar: 1.234.567 */
export const tokens = (n: number): string => Math.round(n).toLocaleString('de-DE');
