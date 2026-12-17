/**
 * Dokumentensuche: Volltextsuche über Paperless aus dem Portal, mit Rechteprüfung je Suchbereich.
 *
 * Paperless kennt nur das Dienstkonto des Portals. Welche Dokumente ein Benutzer finden und öffnen darf, legen die
 * Suchbereiche (tco.ds_bereich) fest: Dokumenttyp und/oder Speicherpfad → Portalrecht. Wer das Recht „alle“ hat, sucht ohne
 * Einschränkung. Die Suche fragt Paperless je Benutzer höchstens ein paar Mal (Typen gesammelt, Pfade gesammelt, Bereiche mit
 * Typ und Pfad einzeln), mit kurzem Zeitlimit und einem Zwischenspeicher von einer Minute.
 */
import { Paperless, type PaperlessConfig } from '../../../../server/src/lib/paperless.js';
import type { Db, Verein } from '../verein.js';

export const P_DS = { display: 'tco.dokumentsuche:display', alle: 'tco.dokumentsuche:alle', admin: 'tco.dokumentsuche:admin' };

/** kürzere Suchbegriffe finden zu viel und belasten Paperless nur */
export const MIN_ZEICHEN = 3;
/** höchstens so viele Treffer je Anfrage an Paperless und je Antwort */
export const TREFFER_MAX = 30;
/** Zeitlimit der Suche – danach meldet das Portal „Paperless antwortet gerade nicht“, statt zu warten */
export const ZEITLIMIT_MS = 4000;

export interface Bereich { id: number; bezeichnung: string; dokumenttyp: string | null; speicherpfad: string | null; recht: string; sort: number }
export interface Auszug { text: string; treffer: boolean }
export interface Treffer {
  id: number; titel: string; korrespondent: string; typ: string; pfad: string; datum: string | null;
  /** Fundstelle im Text, Suchwort markiert */
  auszug: Auszug[];
  /** Suchbereich, über den der Benutzer das Dokument sieht (leer bei „alle“) */
  bereich: string;
}

export async function bereicheLesen(db: Db): Promise<Bereich[]> {
  return db<Bereich[]>`select id, bezeichnung, dokumenttyp, speicherpfad, recht, sort from tco.ds_bereich order by sort, bezeichnung, id`;
}

// ---------------------------------------------------------------- Paperless-Zugang (Stammdaten nicht bei jedem Tastendruck neu laden)

let zugang: { key: string; pl: Paperless; bis: number } | null = null;
/** ein Paperless-Zugang für fünf Minuten – sein Zwischenspeicher hält Dokumenttypen, Speicherpfade und Korrespondenten */
export function suchZugang(v: Verein): Paperless {
  const key = `${v.paperless_url}|${v.paperless_token}`;
  if (!zugang || zugang.key !== key || zugang.bis < Date.now()) {
    const cfg: PaperlessConfig = { url: v.paperless_url, token: v.paperless_token, freigabeUrl: v.paperless_freigabe_url, timeoutMs: 15_000 };
    zugang = { key, pl: new Paperless(cfg), bis: Date.now() + 5 * 60_000 };
  }
  return zugang.pl;
}
/** nach dem Ändern der Bereiche oder für Tests: Stammdaten und Treffer neu holen */
export function suchZwischenspeicherLeeren() { zugang = null; treffer.clear(); }

// ---------------------------------------------------------------- Rechte

/** Bereiche, die der Benutzer sieht (über sein Recht); `null` = alle Dokumente */
export function sichtbareBereiche(bereiche: Bereich[], darf: (recht: string) => boolean): Bereich[] | null {
  if (darf(P_DS.alle)) return null;
  return bereiche.filter((b) => darf(b.recht));
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/** Bereich, über den ein Dokument (Typ- und Pfadname) sichtbar ist – undefined = nicht sichtbar */
export function passenderBereich(bereiche: Bereich[] | null, typ: string, pfad: string): Bereich | null | undefined {
  if (bereiche === null) return null;
  return bereiche.find((b) => (!norm(b.dokumenttyp) || norm(b.dokumenttyp) === norm(typ)) && (!norm(b.speicherpfad) || norm(b.speicherpfad) === norm(pfad)));
}

/**
 * Filter für Paperless: so wenige Anfragen wie möglich. Bereiche nur mit Typ → eine Anfrage document_type__id__in,
 * nur mit Pfad → eine Anfrage storage_path__id__in, mit beidem → je Bereich eine. Namen, die Paperless nicht kennt, entfallen.
 */
export async function filterFuer(pl: Paperless, bereiche: Bereich[] | null): Promise<Record<string, string>[]> {
  if (bereiche === null) return [{}];
  const typId = async (n: string | null) => (n?.trim() ? (await pl.ids('document_types', [n]))[0] ?? null : null);
  const pfadId = async (n: string | null) => (n?.trim() ? (await pl.ids('storage_paths', [n]))[0] ?? null : null);
  const typen = new Set<number>(), pfade = new Set<number>();
  const beide: Record<string, string>[] = [];
  for (const b of bereiche) {
    const t = await typId(b.dokumenttyp), p = await pfadId(b.speicherpfad);
    if (b.dokumenttyp?.trim() && b.speicherpfad?.trim()) { if (t && p) beide.push({ document_type__id: String(t), storage_path__id: String(p) }); }
    else if (b.dokumenttyp?.trim()) { if (t) typen.add(t); }
    else if (p) pfade.add(p);
  }
  return [
    ...(typen.size ? [{ document_type__id__in: [...typen].join(',') }] : []),
    ...(pfade.size ? [{ storage_path__id__in: [...pfade].join(',') }] : []),
    ...beide,
  ];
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

/** Bereich des Dokuments (über die Namen von Typ und Pfad) */
async function bereichVon(pl: Paperless, d: Record<string, any>, sichtbar: Bereich[] | null) {
  const name = async (art: 'document_types' | 'storage_paths', id: unknown) => (id ? (await pl.liste(art)).find((x) => x.id === Number(id))?.name ?? '' : '');
  return passenderBereich(sichtbar, await name('document_types', d.document_type), await name('storage_paths', d.storage_path));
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

/** Volltextsuche für einen Benutzer – nur in seinen Suchbereichen (`null` = alle) */
export async function suchen(pl: Paperless, sichtbar: Bereich[] | null, begriff: string): Promise<Treffer[]> {
  return volltextSuchen(pl, await filterFuer(pl, sichtbar), begriff, {
    key: sichtbar === null ? '*' : sichtbar.map((b) => b.id).join(','),
    bereich: async (d) => { const b = await bereichVon(pl, d, sichtbar); return b === undefined ? undefined : b?.bezeichnung ?? ''; },
  });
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

/** darf der Benutzer dieses Dokument öffnen? Rückgabe: Titel; wirft, wenn nicht */
export async function dokumentPruefen(pl: Paperless, sichtbar: Bereich[] | null, id: number): Promise<{ titel: string } | null> {
  let d: Record<string, any>;
  try { d = await pl.dokument(id); } catch { return null; }
  if ((await bereichVon(pl, d, sichtbar)) === undefined) return null;
  return { titel: String(d.title ?? '') };
}
