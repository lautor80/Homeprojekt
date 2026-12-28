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

// ------------------------------------------------------------------ OpenAI

export type Anbieter = 'anthropic' | 'openai';

/** Ausschnitt eines Eintrags der Costs-API von OpenAI (organization/costs, gruppiert nach project_id, api_key_id und line_item) */
export interface OpenaiEintrag {
  /** value kommt je nach Fassung der API als Zahl oder als Text */
  amount?: { value?: number | string | null; currency?: string | null } | null;
  line_item?: string | null;
  project_id?: string | null;
  api_key_id?: string | null;
  quantity?: number | null;
  quantity_unit?: string | null;
}
export interface OpenaiBucket { start_time: number; results: OpenaiEintrag[] }
export type OpenaiZeile = VerbrauchZeile & { kosten_usd: number };
/** Namen der API-Schlüssel und Projekte (Id → Name) */
export interface OpenaiNamen { schluessel: ReadonlyMap<string, string>; projekte: ReadonlyMap<string, string> }

/** Posten der Rechnung → Modell und Token-Art: „gpt-4o-2024-08-06, cached input“ → Modell gpt-4o-2024-08-06, Cache lesen */
export function openaiPosten(posten: string | null | undefined): { modell: string; art: 'input' | 'output' | 'cache_schreiben' | 'cache_lesen' } {
  const [modell, ...rest] = String(posten ?? '').split(',').map((s) => s.trim());
  const t = rest.join(' ').toLowerCase();
  const art = /cache/.test(t) && /writ|creat/.test(t) ? 'cache_schreiben' : /cache/.test(t) ? 'cache_lesen' : /output/.test(t) ? 'output' : 'input';
  return { modell: modell || 'unbekannt', art };
}

/**
 * Buckets der Costs-API → Zeilen je Tag (UTC), API-Schlüssel und Modell mit den von OpenAI berechneten Kosten. Die Auswahl
 * trifft API-Schlüssel oder Projekt (Name oder Id). Kosten ohne API-Schlüssel stehen unter dem Projekt. Tokens nur, wenn
 * OpenAI die Menge in Tokens angibt – sonst 0, die Kosten zählen trotzdem.
 */
export function zeilenAusKosten(buckets: OpenaiBucket[], namen: OpenaiNamen, auswahl: string[]): OpenaiZeile[] {
  const out = new Map<string, OpenaiZeile>();
  for (const b of buckets) {
    const tag = new Date(b.start_time * 1000).toISOString().slice(0, 10);
    for (const r of b.results ?? []) {
      const key = r.api_key_id ?? '', projekt = r.project_id ?? '';
      const keyName = key ? namen.schluessel.get(key) ?? null : null, projektName = projekt ? namen.projekte.get(projekt) ?? null : null;
      if (!passt(auswahl, key, keyName) && !passt(auswahl, projekt, projektName)) continue;
      const waehrung = r.amount?.currency;
      if (waehrung && waehrung.toLowerCase() !== 'usd') throw new Error(`OpenAI rechnet in ${waehrung.toUpperCase()} ab – das Portal kann nur US-Dollar auswerten.`);
      const kosten = Number(r.amount?.value ?? 0);
      const { modell, art } = openaiPosten(r.line_item);
      const id = key || projekt, name = key ? keyName : projektName;
      const schluessel = `${tag}|${id}|${modell}`;
      const z = out.get(schluessel) ?? { tag, api_key_id: id, api_key_name: name, modell, input: 0, output: 0, cache_schreiben: 0, cache_lesen: 0, kosten_usd: 0 };
      z[art] += Math.round(zahl(r.quantity) * (r.quantity_unit === 'tokens' ? 1 : r.quantity_unit === '1000_tokens' ? 1000 : 0));
      z.kosten_usd += Number.isFinite(kosten) ? kosten : 0;
      out.set(schluessel, z);
    }
  }
  return [...out.values()].filter((z) => z.kosten_usd || z.input || z.output || z.cache_lesen || z.cache_schreiben);
}

export interface OpenaiAusgelassen { id: string; name: string | null; kosten: number }

/**
 * Kosten, die OpenAI meldet, die aber wegen der Auswahl nicht zählen – je API-Schlüssel (ohne Schlüssel: je Projekt), größte zuerst.
 * Sonst fiele ein neuer, noch nicht eingetragener Schlüssel nicht auf: der Abruf gelingt, die Kosten stehen auf 0.
 */
export function kostenAusgelassen(buckets: OpenaiBucket[], namen: OpenaiNamen, auswahl: string[]): OpenaiAusgelassen[] {
  if (!auswahl.length) return [];
  const gezaehlt = new Set(zeilenAusKosten(buckets, namen, auswahl).map((z) => z.api_key_id));
  const out = new Map<string, OpenaiAusgelassen>();
  for (const z of zeilenAusKosten(buckets, namen, [])) {
    if (gezaehlt.has(z.api_key_id) || !z.kosten_usd) continue;
    const a = out.get(z.api_key_id) ?? { id: z.api_key_id, name: z.api_key_name, kosten: 0 };
    a.kosten += z.kosten_usd;
    out.set(z.api_key_id, a);
  }
  return [...out.values()].sort((a, b) => b.kosten - a.kosten);
}

/** Admin-Schlüssel von OpenAI plausibel? Liefert den Fehlertext oder null. */
export function openaiSchluesselFehler(s: string): string | null {
  const t = s.trim();
  if (!t) return null;
  if (/\s/.test(t)) return 'Der Admin-Schlüssel enthält Leerzeichen – bitte vollständig und ohne Leerzeichen einfügen.';
  if (t.startsWith('sk-ant-')) return 'Das ist ein Schlüssel von Anthropic. Hier gehört der Admin-Schlüssel von OpenAI hinein (beginnt mit „sk-admin-“).';
  if (!t.startsWith('sk-admin-')) return 'Das ist kein Admin-Schlüssel. Für die Kosten braucht es einen Admin-Schlüssel von OpenAI (beginnt mit „sk-admin-“), anzulegen auf platform.openai.com unter Settings → Organization → Admin keys.';
  return null;
}

/** Fehlertext für eine Antwort der Admin-API von OpenAI, die nicht ok ist */
export function openaiFehlerText(status: number, meldung?: string | null): string {
  if (status === 401) return 'OpenAI lehnt den Admin-Schlüssel ab (ungültig oder gelöscht).';
  if (status === 403) return `Kein Zugriff auf die Kosten bei OpenAI${meldung ? ` (${meldung})` : ''}. Der Admin-Schlüssel braucht Leserechte für Verbrauch und Kosten.`;
  if (status === 429) return 'OpenAI meldet zu viele Anfragen – bitte später erneut abrufen.';
  return `OpenAI antwortet mit Fehler ${status}${meldung ? `: ${meldung}` : ''}.`;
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
  'opus-5-6': p(4, 20, 0.2), 'opus-5-5': p(4, 20, 0.2),
  'opus-5': p(5, 25, 0.5), 'opus-4-8': p(5, 25, 0.5), 'opus-4-7': p(5, 25, 0.5), 'opus-4-6': p(5, 25, 0.5), 'opus-4-5': p(5, 25, 0.5),
  'opus-4-1': p(15, 75, 1.5), 'opus-4': p(15, 75, 1.5),
  'sonnet-5-6': p(2, 10, 0.1), 'sonnet-5-5': p(2, 10, 0.1), 'sonnet-5': p(2, 10, 0.2),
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
  /** Prognose: Zusatzkosten je Woche (USD) in der Saison, z. B. Spielberichte im Sommer – leer = kein Zuschlag */
  saisonZuschlag?: number | null;
  /** Prognose: Saison von Monat bis Monat (1–12, einschließlich; von > bis = über den Jahreswechsel) */
  saisonVon?: number | null;
  saisonBis?: number | null;
  /** Anzeige in Euro (Kachel auf der Startseite): 1 USD = … EUR – leer = EUR_JE_USD */
  eurKurs?: number | null;
}

/** Vorgabe für die Umrechnung in Euro, solange in den Einstellungen kein eigener Kurs steht (Stand Dezember 2026) */
export const EUR_JE_USD = 0.87;
/** Kurs für die Anzeige in Euro: eigener Wert aus den Einstellungen, sonst die Vorgabe */
export const eurKurs = (e: Pick<GuthabenEinstellung, 'eurKurs'>): number => (e.eurKurs != null && e.eurKurs > 0 ? e.eurKurs : EUR_JE_USD);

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
  const saison = [e.saisonZuschlag, e.saisonVon, e.saisonBis];
  if (saison.some((x) => x != null) && saison.some((x) => x == null)) return 'Für den Saisonzuschlag bitte Betrag je Woche sowie Monat von und bis angeben.';
  if (e.saisonZuschlag != null && e.saisonZuschlag < 0) return 'Der Saisonzuschlag darf nicht negativ sein.';
  if ([e.saisonVon, e.saisonBis].some((m) => m != null && (!Number.isInteger(m) || m < 1 || m > 12))) return 'Die Saison-Monate müssen zwischen 1 und 12 liegen.';
  if (e.eurKurs != null && !(e.eurKurs > 0 && e.eurKurs < 10)) return 'Der Euro-Kurs muss größer als 0 und kleiner als 10 sein (1 $ = … €).';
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

// ------------------------------------------------------------------ Prognose: wie lange reicht das Guthaben?

/** Unter so vielen Tagen Datenbasis gilt die Prognose als unsicher (Hinweis in der Oberfläche) */
export const PROGNOSE_MINDESTTAGE = 14;
/** Weiter als so viele Tage wird nicht gerechnet (Ergebnis dann „länger als …“) */
export const PROGNOSE_HORIZONT = 5 * 366;

export interface Prognose {
  /** Stand der Daten (letzter Abruf), ab dem gerechnet wird */
  stand: string;
  /** Tage seit dem Startdatum bis zum Abruf (Datenbasis, mit Nachkommastellen) */
  datenTage: number;
  /** Grundverbrauch in USD je Tag = Kosten seit dem Start ÷ Datenbasis (mindestens 1 Tag) */
  jeTag: number;
  /** Saisonzuschlag in USD je Woche und die Monate (null = ohne) */
  saison: { jeWoche: number; von: number; bis: number } | null;
  /** Ohne Aufladung: Tag (UTC), an dem das Guthaben aufgebraucht ist; null = nicht innerhalb des Horizonts */
  leerAm: string | null;
  /** Mit Aufladung: Tag der nächsten automatischen Aufladung und Betrag */
  aufladungAm: string | null;
  aufladungBetrag: number | null;
  /** Tage bis „leer“ bzw. bis zur Aufladung (ganze Tage ab dem Abruf) */
  tage: number | null;
  /** Datenbasis kürzer als PROGNOSE_MINDESTTAGE */
  unsicher: boolean;
}

/** Liegt der Monat (1–12) in der Saison von–bis (einschließlich, auch über den Jahreswechsel)? */
export const inSaison = (monat: number, von: number, bis: number): boolean => (von <= bis ? monat >= von && monat <= bis : monat >= von || monat <= bis);

/**
 * Hochrechnung des Guthabens aus dem bisherigen Verbrauch – wird bei jeder Auswertung aus den gespeicherten Werten neu
 * gerechnet, also mit jedem Abruf (täglicher Job oder „Jetzt abrufen“) aktuell. Grundverbrauch je Tag = Kosten seit dem
 * Startdatum ÷ Zeit vom Startdatum (00:00 UTC) bis zum Abruf. Dazu in der Saison der Zuschlag je Woche (÷ 7 je Tag).
 * Dann Tag für Tag ab dem Abruf abziehen: mit automatischer Aufladung bis die Schwelle erreicht ist, sonst bis 0.
 * Hinweis: Enthält die Datenbasis selbst schon eine Saison, ist der Zuschlag doppelt – dann leeren.
 */
export function prognoseBerechnen(e: GuthabenEinstellung, g: GuthabenStand | null, abgerufenAm: Date | string | null): Prognose | null {
  if (!g || !abgerufenAm) return null;
  const bis = new Date(abgerufenAm).getTime();
  const start = Date.parse(`${g.startDatum}T00:00:00Z`);
  if (!Number.isFinite(bis) || !(bis > start)) return null;
  const datenTage = (bis - start) / 86_400_000;
  const jeTag = g.verbraucht / Math.max(datenTage, 1);
  const saison = e.saisonZuschlag != null && e.saisonVon != null && e.saisonBis != null && e.saisonZuschlag > 0
    ? { jeWoche: e.saisonZuschlag, von: e.saisonVon, bis: e.saisonBis } : null;
  const auf = e.aufladungSchwelle != null && e.aufladungZiel != null && e.aufladungZiel > e.aufladungSchwelle ? { s: e.aufladungSchwelle, z: e.aufladungZiel } : null;
  const out: Prognose = {
    stand: new Date(bis).toISOString(), datenTage, jeTag, saison,
    leerAm: null, aufladungAm: null, aufladungBetrag: null, tage: null, unsicher: datenTage < PROGNOSE_MINDESTTAGE,
  };
  // schon jetzt an der Grenze: Aufladung bzw. leer sofort
  if (auf && g.stand <= auf.s) return { ...out, aufladungAm: out.stand.slice(0, 10), aufladungBetrag: auf.z - g.stand, tage: 0 };
  if (!auf && g.stand <= 0) return { ...out, leerAm: out.stand.slice(0, 10), tage: 0 };
  let stand = g.stand;
  for (let i = 1; i <= PROGNOSE_HORIZONT; i++) {
    const tag = new Date(bis + i * 86_400_000);
    stand -= jeTag + (saison && inSaison(tag.getUTCMonth() + 1, saison.von, saison.bis) ? saison.jeWoche / 7 : 0);
    const iso = tag.toISOString().slice(0, 10);
    if (auf && stand <= auf.s) return { ...out, aufladungAm: iso, aufladungBetrag: auf.z - stand, tage: i };
    if (!auf && stand <= 0) return { ...out, leerAm: iso, tage: i };
  }
  return out;
}
