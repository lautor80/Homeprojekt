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
import { trefferZwischenspeicherLeeren, volltextSuchen, type Treffer } from '../../../../server/src/lib/paperless-volltext.js';

// gemeinsamer Kern (auch für Instandhaltung und Vermietung): server/src/lib/paperless-volltext.ts
export { MIN_ZEICHEN, TREFFER_MAX, ZEITLIMIT_MS, auszugAus, neuesteDokumente, sicherSuchen, volltextSuchen, zuKurz, type Auszug, type Treffer } from '../../../../server/src/lib/paperless-volltext.js';

export const P_DS = { display: 'tco.dokumentsuche:display', alle: 'tco.dokumentsuche:alle', admin: 'tco.dokumentsuche:admin' };

export interface Bereich { id: number; bezeichnung: string; dokumenttyp: string | null; speicherpfad: string | null; recht: string; sort: number }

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
export function suchZwischenspeicherLeeren() { zugang = null; trefferZwischenspeicherLeeren(); }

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

/** Bereich des Dokuments (über die Namen von Typ und Pfad) */
async function bereichVon(pl: Paperless, d: Record<string, any>, sichtbar: Bereich[] | null) {
  const name = async (art: 'document_types' | 'storage_paths', id: unknown) => (id ? (await pl.liste(art)).find((x) => x.id === Number(id))?.name ?? '' : '');
  return passenderBereich(sichtbar, await name('document_types', d.document_type), await name('storage_paths', d.storage_path));
}


/** Volltextsuche für einen Benutzer – nur in seinen Suchbereichen (`null` = alle) */
export async function suchen(pl: Paperless, sichtbar: Bereich[] | null, begriff: string): Promise<Treffer[]> {
  return volltextSuchen(pl, await filterFuer(pl, sichtbar), begriff, {
    key: sichtbar === null ? '*' : sichtbar.map((b) => b.id).join(','),
    bereich: async (d) => { const b = await bereichVon(pl, d, sichtbar); return b === undefined ? undefined : b?.bezeichnung ?? ''; },
  });
}

/** darf der Benutzer dieses Dokument öffnen? Rückgabe: Titel; wirft, wenn nicht */
export async function dokumentPruefen(pl: Paperless, sichtbar: Bereich[] | null, id: number): Promise<{ titel: string } | null> {
  let d: Record<string, any>;
  try { d = await pl.dokument(id); } catch { return null; }
  if ((await bereichVon(pl, d, sichtbar)) === undefined) return null;
  return { titel: String(d.title ?? '') };
}
