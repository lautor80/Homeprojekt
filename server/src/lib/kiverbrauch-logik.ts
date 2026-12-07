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
 * Cache-Schreiben = Summe aller Cache-Arten (5 Minuten, 1 Stunde); Tag = Beginn des Buckets (UTC) – Stunden- und
 * Minutenbuckets desselben Tages (siehe abrufPlan) werden zum Tag summiert.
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

export type BucketBreite = '1d' | '1h' | '1m';
export interface AbrufTeil { von: Date; bis: Date; breite: BucketBreite; limit: number }

/**
 * Teilabrufe für die letzten `tage` Tage einschließlich heute. Die Usage-API liefert einen Bucket erst, wenn er zu Ende
 * ist – Tagesbuckets reichen also nur bis gestern, der laufende UTC-Tag fehlte sonst ganz (Console und Guthaben bei
 * Anthropic zählen ihn schon). Darum: abgeschlossene Tage als Tagesbuckets, der heutige Tag bis zur letzten vollen Stunde
 * als Stundenbuckets, die laufende Stunde bis zur letzten vollen Minute als Minutenbuckets. Leere Abschnitte entfallen.
 * zeilenAusBericht summiert alle drei Arten je Tag. `limit` = Höchstwert der API je Seite für die Breite.
 */
export function abrufPlan(tage: number, jetzt: Date = new Date()): AbrufTeil[] {
  const { von } = abrufZeitraum(tage, jetzt);
  const t = jetzt.getTime();
  const heute = new Date(Date.UTC(jetzt.getUTCFullYear(), jetzt.getUTCMonth(), jetzt.getUTCDate()));
  const stunde = new Date(Math.floor(t / 3_600_000) * 3_600_000);
  const minute = new Date(Math.floor(t / 60_000) * 60_000);
  const teile: AbrufTeil[] = [
    { von, bis: heute, breite: '1d', limit: 31 },
    { von: heute, bis: stunde, breite: '1h', limit: 168 },
    { von: stunde, bis: minute, breite: '1m', limit: 1440 },
  ];
  return teile.filter((x) => x.bis.getTime() > x.von.getTime());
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

// ------------------------------------------------------------------ Kosten und Guthaben

/** Listenpreis in USD je Million Tokens: Input, Output, Cache schreiben (5 Minuten), Cache lesen */
export interface Preis { input: number; output: number; cache_schreiben: number; cache_lesen: number }
const p = (input: number, output: number, cache_lesen: number, cache_schreiben = input * 1.25): Preis => ({ input, output, cache_schreiben, cache_lesen });

/**
 * Listenpreise der Claude API (platform.claude.com/docs/en/about-claude/pricing, Stand Dezember 2026), Schlüssel = Modell-Id
 * ohne „claude-“ und ohne Datumsendung. Vereinfachungen: Cache-Schreiben immer zum 5-Minuten-Preis (die Usage-API trennt
 * 5 Minuten/1 Stunde, gespeichert wird die Summe), Haiku 5.5 zur Stufe bis 100.000 Tokens, keine Batch-/Datenresidenz-Zuschläge.
 * Neues Modell: hier ergänzen – ohne Eintrag zeigt die Oberfläche „ohne Preis“ und zählt es nicht mit.
 */
export const PREISE: Readonly<Record<string, Preis>> = {
  'fable-5-2': p(8, 40, 0.2), 'mythos-5-2': p(8, 40, 0.2),
  'fable-5-1': p(10, 50, 0.25), 'mythos-5-1': p(10, 50, 0.25),
  'fable-5': p(10, 50, 1), 'mythos-5': p(10, 50, 1),
  'opus-5-5': p(4, 20, 0.2),
  'opus-5': p(5, 25, 0.5), 'opus-4-8': p(5, 25, 0.5), 'opus-4-7': p(5, 25, 0.5), 'opus-4-6': p(5, 25, 0.5), 'opus-4-5': p(5, 25, 0.5),
  'opus-4-1': p(15, 75, 1.5), 'opus-4': p(15, 75, 1.5),
  'sonnet-5-5': p(2, 10, 0.1), 'sonnet-5': p(2, 10, 0.2),
  'sonnet-4-6': p(3, 15, 0.3), 'sonnet-4-5': p(3, 15, 0.3), 'sonnet-4': p(3, 15, 0.3),
  'haiku-5-5': p(0.1, 0.5, 0.01), 'haiku-4-5': p(1, 5, 0.1),
};

/** Preis eines Modells (claude-sonnet-5-5, claude-opus-4-20250514, claude-haiku-4-5-latest …) oder null, wenn unbekannt */
export function preisFuer(modell: string): Preis | null {
  const k = String(modell ?? '').toLowerCase().trim().replace(/^claude-/, '').replace(/-(\d{8}|latest)$/, '');
  return PREISE[k] ?? null;
}

/** Kosten in USD für Tokens eines Modells; null = Modell ohne Preis */
export function kostenUsd(modell: string, t: { input: number; output: number; cache_schreiben: number; cache_lesen: number }): number | null {
  const pr = preisFuer(modell);
  if (!pr) return null;
  return (t.input * pr.input + t.output * pr.output + t.cache_schreiben * pr.cache_schreiben + t.cache_lesen * pr.cache_lesen) / 1e6;
}

/** Startguthaben und automatische Aufladung („Wenn das Guthaben … erreicht, auffüllen auf …“) – Beträge in USD */
export interface GuthabenEinstellung {
  startDatum: string | null;
  startBetrag: number | null;
  aufladungSchwelle: number | null;
  aufladungZiel: number | null;
}

export interface GuthabenStand {
  startDatum: string;
  startBetrag: number;
  verbraucht: number;
  aufgeladen: number;
  stand: number;
  aufladungen: { tag: string; betrag: number }[];
}

/** Einstellung plausibel? Liefert den Fehlertext oder null (alles leer = kein Guthaben geführt) */
export function guthabenFehler(e: GuthabenEinstellung): string | null {
  const start = e.startDatum != null || e.startBetrag != null;
  if (start && (!e.startDatum || e.startBetrag == null)) return 'Für das Guthaben bitte Startdatum und Startbetrag angeben.';
  if (e.startBetrag != null && e.startBetrag < 0) return 'Der Startbetrag darf nicht negativ sein.';
  const auf = e.aufladungSchwelle != null || e.aufladungZiel != null;
  if (auf && (e.aufladungSchwelle == null || e.aufladungZiel == null)) return 'Für die automatische Aufladung bitte Schwelle und Zielbetrag angeben.';
  if (auf && !start) return 'Die automatische Aufladung braucht ein Startguthaben.';
  if (auf && (e.aufladungSchwelle! < 0 || e.aufladungZiel! <= e.aufladungSchwelle!)) return 'Der Zielbetrag der Aufladung muss über der Schwelle liegen.';
  return null;
}

/**
 * Geschätztes Guthaben: Startbetrag am Startdatum, dann Tag für Tag (UTC, ab dem Startdatum einschließlich) die Kosten
 * abziehen. Mit automatischer Aufladung wird – wie bei Anthropic – aufgefüllt, sobald das Guthaben die Schwelle erreicht
 * (Betrag = Ziel − Stand). Rundung erst bei der Anzeige.
 */
export function guthabenBerechnen(e: GuthabenEinstellung, tage: { tag: string; kosten: number }[]): GuthabenStand | null {
  if (!e.startDatum || e.startBetrag == null) return null;
  const auf = e.aufladungSchwelle != null && e.aufladungZiel != null && e.aufladungZiel > e.aufladungSchwelle ? { s: e.aufladungSchwelle, z: e.aufladungZiel } : null;
  let stand = e.startBetrag, verbraucht = 0, aufgeladen = 0;
  const aufladungen: GuthabenStand['aufladungen'] = [];
  for (const t of [...tage].filter((x) => x.tag >= e.startDatum!).sort((a, b) => a.tag.localeCompare(b.tag))) {
    stand -= t.kosten;
    verbraucht += t.kosten;
    if (auf && stand <= auf.s) {
      const betrag = auf.z - stand;
      stand = auf.z;
      aufgeladen += betrag;
      aufladungen.push({ tag: t.tag, betrag });
    }
  }
  return { startDatum: e.startDatum, startBetrag: e.startBetrag, verbraucht, aufgeladen, stand, aufladungen };
}

/** USD lesbar: 0,0792 $ (unter 1 $ vier Nachkommastellen, sonst zwei) */
export const usd = (n: number): string =>
  `${n.toLocaleString('de-DE', { minimumFractionDigits: Math.abs(n) < 1 && n !== 0 ? 4 : 2, maximumFractionDigits: Math.abs(n) < 1 && n !== 0 ? 4 : 2 })} $`;
