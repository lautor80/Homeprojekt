/**
 * Volltextsuche in Paperless – gemeinsamer Kern für jede Anwendung mit eigenem Paperless (20.12.2026): TCO-Dokumentensuche,
 * Instandhaltung, Vermietung (privates Paperless). Die Anwendung gibt ihren Paperless-Zugang und ihre Filter mit; Rechte
 * und Bereiche bleiben bei ihr. Antwortform der Such-Routen: { treffer, hinweis } – passt zur Oberfläche @core/components/PaperlessSuche.
 */
import type { Paperless } from './paperless.js';

/** kürzere Suchbegriffe finden zu viel und belasten Paperless nur */
export const MIN_ZEICHEN = 3;
/** höchstens so viele Treffer je Anfrage an Paperless und je Antwort */
export const TREFFER_MAX = 30;
/** Zeitlimit der Suche – danach meldet das Portal „Paperless antwortet gerade nicht“, statt zu warten */
export const ZEITLIMIT_MS = 4000;

export interface Auszug { text: string; treffer: boolean }
export interface Treffer {
  id: number; titel: string; korrespondent: string; typ: string; pfad: string; datum: string | null;
  /** Fundstelle im Text, Suchwort markiert */
  auszug: Auszug[];
  /** Suchbereich, über den der Benutzer das Dokument sieht (leer bei „alle“) */
  bereich: string;
}

// ---------------------------------------------------------------- Fundstelle

const ENTITAETEN: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'", nbsp: ' ' };
const entschluesseln = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|#x27|nbsp);/g, (_, e: string) => ENTITAETEN[e]);

/** Fundstelle aus Paperless (HTML mit <span class="match">) als Textstücke – kein HTML gelangt in die Oberfläche */
export function auszugAus(html: unknown): Auszug[] {
  if (typeof html !== 'string' || !html.trim()) return [];
  const out: Auszug[] = [];
  const re = /<span class="match">([\s\S]*?)<\/span>/g;
  let pos = 0, m: RegExpExecArray | null;
  const dazu = (t: string, treffer: boolean) => {
    const text = entschluesseln(t.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ');
    if (text) out.push({ text, treffer });
  };
  while ((m = re.exec(html))) { dazu(html.slice(pos, m.index), false); dazu(m[1], true); pos = m.index + m[0].length; }
  dazu(html.slice(pos), false);
  return out.slice(0, 40);
}

// ---------------------------------------------------------------- Suche

const treffer = new Map<string, { bis: number; daten: Treffer[] }>();
const ZWISCHENSPEICHER_MS = 60_000;

async function inTreffer(pl: Paperless, d: Record<string, any>, bereich: string): Promise<Treffer> {
  const name = async (art: 'document_types' | 'storage_paths', id: unknown) => (id ? (await pl.liste(art)).find((x) => x.id === Number(id))?.name ?? '' : '');
  return {
    id: Number(d.id), titel: String(d.title ?? ''), korrespondent: await pl.korrespondentName(d.correspondent),
    typ: await name('document_types', d.document_type), pfad: await name('storage_paths', d.storage_path),
    datum: String(d.created_date ?? d.created ?? '').slice(0, 10) || null,
    auszug: auszugAus(d.__search_hit__?.highlights), bereich,
  };
}

/**
 * Volltextsuche mit festen Paperless-Filtern (eine Anfrage je Filter, parallel), Ergebnis nach Rang, höchstens TREFFER_MAX.
 * Eine Nummer sucht zusätzlich das Dokument mit dieser Paperless-ID, wenn `nummerErlaubt` es zulässt.
 * Gemeinsamer Kern der Dokumentensuche und anderer Auswahldialoge (z. B. Schadensmeldung → Paperless-Dokumente).
 */
export async function volltextSuchen(pl: Paperless, filter: Record<string, string>[], begriff: string, opt: {
  /** Schlüssel für den Zwischenspeicher (z. B. Bereiche des Benutzers) */
  key: string;
  /** Bereichsname am Treffer; undefined = Dokument nicht zeigen (nur für die Suche per Nummer genutzt) */
  bereich?: (d: Record<string, any>) => Promise<string | undefined>;
}): Promise<Treffer[]> {
  const q = begriff.trim();
  const key = `${opt.key}|${q.toLowerCase()}`;
  const c = treffer.get(key);
  if (c && c.bis > Date.now()) return c.daten;

  const listen = await Promise.all(filter.map((f) => pl.volltext(q, f, TREFFER_MAX, ZEITLIMIT_MS)));
  const gesehen = new Map<number, { d: Record<string, any>; rang: number }>();
  for (const l of listen) {
    l.forEach((d, i) => {
      const rang = Number(d.__search_hit__?.score ?? 0) || 1 / (i + 1);
      const alt = gesehen.get(Number(d.id));
      if (!alt || alt.rang < rang) gesehen.set(Number(d.id), { d, rang });
    });
  }
  // Paperless-ID eingegeben: dieses Dokument zuerst (wenn sichtbar)
  if (/^\d{1,8}$/.test(q) && !gesehen.has(Number(q)) && opt.bereich) {
    const d = await pl.dokument(Number(q)).catch(() => null);
    if (d && (await opt.bereich(d)) !== undefined) gesehen.set(Number(q), { d, rang: Number.MAX_SAFE_INTEGER });
  }
  const sortiert = [...gesehen.values()].sort((a, b) => b.rang - a.rang).slice(0, TREFFER_MAX);
  const daten: Treffer[] = [];
  for (const { d } of sortiert) daten.push(await inTreffer(pl, d, (await opt.bereich?.(d)) ?? ''));

  if (treffer.size > 300) treffer.clear();
  treffer.set(key, { bis: Date.now() + ZWISCHENSPEICHER_MS, daten });
  return daten;
}

/** Zwischenspeicher der Treffer leeren (nach dem Ändern von Bereichen, für Tests) */
export function trefferZwischenspeicherLeeren() { treffer.clear(); }

/** ohne Suchbegriff: die neuesten Dokumente zu den Filtern (eine Anfrage je Filter), höchstens TREFFER_MAX */
export async function neuesteDokumente(pl: Paperless, filter: Record<string, string>[]): Promise<Treffer[]> {
  const gesehen = new Map<number, Record<string, any>>();
  for (const f of filter) for (const d of await pl.dokumenteErsteSeite({ ...f, ordering: '-created' }, TREFFER_MAX)) gesehen.set(Number(d.id), d);
  const out: Treffer[] = [];
  for (const d of gesehen.values()) {
    out.push({ id: Number(d.id), titel: String(d.title ?? ''), korrespondent: await pl.korrespondentName(d.correspondent), typ: '', pfad: '',
      datum: String(d.created_date ?? d.created ?? '').slice(0, 10) || null, auszug: [], bereich: '' });
  }
  return out.sort((a, b) => (b.datum ?? '').localeCompare(a.datum ?? '') || b.id - a.id).slice(0, TREFFER_MAX);
}

/** zu kurzer Begriff? (Dokumentnummer schon ab einer Ziffer) */
export const zuKurz = (q: string) => q.trim().length < MIN_ZEICHEN && !/^\d{1,8}$/.test(q.trim());

/** Suche ausführen; ein langsames oder gestörtes Paperless wird zum Hinweis statt zum Fehler */
export async function sicherSuchen(lauf: () => Promise<Treffer[]>, log: { warn: (o: object, m: string) => void }): Promise<{ treffer: Treffer[]; hinweis: string | null }> {
  try {
    return { treffer: await lauf(), hinweis: null };
  } catch (e) {
    log.warn({ err: e }, 'Paperless-Suche: keine Antwort');
    const zeit = /timeout|abort/i.test((e as Error).message);
    return { treffer: [], hinweis: zeit ? `Paperless hat nicht innerhalb von ${ZEITLIMIT_MS / 1000} Sekunden geantwortet. Bitte gleich noch einmal versuchen.` : (e as Error).message };
  }
}
