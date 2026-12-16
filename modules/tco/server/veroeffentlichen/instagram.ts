/**
 * Kanal Instagram (#699): Beiträge auf dem Instagram-Konto des Vereins über die Graph-Schnittstelle von Meta – mit dem
 * Zugang der Facebook-Seite (gleiche Meta-App, gleicher Seiten-Token; Weg „Instagram mit Facebook-Login“). Das Konto muss
 * ein Professional-Konto (Business oder Creator) sein und mit der Facebook-Seite verknüpft. Zusätzlich nötige Rechte des
 * Tokens: instagram_basic, instagram_content_publish.
 *
 *  - Konto:     GET /<seite>?fields=instagram_business_account{id,username} (oder fest eingetragen)
 *  - Bild:      POST /<konto>/media (image_url, caption bzw. is_carousel_item=true) → Container; Instagram lädt das Bild
 *               selbst über eine öffentliche, nicht erratbare Adresse des Portals
 *  - Karussell: POST /<konto>/media (media_type=CAROUSEL, children, caption) → Container
 *  - Warten:    GET /<container>?fields=status_code bis FINISHED
 *  - Senden:    POST /<konto>/media_publish (creation_id) → Beitrag; GET /<beitrag>?fields=permalink
 *  - Zurück:    DELETE /<beitrag> (seit Dezember 2025 über die Schnittstelle möglich)
 *
 * Instagram kennt kein Ändern über die Schnittstelle: Ein geänderter Beitrag wird neu angelegt und der alte gelöscht.
 */
import { aufruf, fbSeite, FbFehler, type FehlerUebersetzer } from './facebook.js';
import type { Verbindung } from '../../../../server/src/lib/verbindungen.js';


/** fest eingetragene Kennung des Instagram-Kontos (leer = über die Facebook-Seite ermitteln) */
export const igKontoEingetragen = (v: Verbindung) => String(v.einstellungen.instagram ?? '').trim();

/** Fehler der Instagram-Schnittstelle in Klartext; unbekannte gehen an die allgemeine Übersetzung */
const igFehlerText: FehlerUebersetzer = (_status, e, meta) => {
  const code = e?.code ?? null, sub = e?.error_subcode ?? null;
  const text = e?.error_user_msg ? `${meta} – ${e.error_user_msg}` : meta;
  if (code === 9004 || sub === 2207052 || sub === 2207003 || sub === 2207020) {
    return new FbFehler('Instagram konnte das Bild nicht vom Portal laden. Das Portal muss aus dem Internet erreichbar sein (Portal-Adresse unter '
      + `Administration → Einstellungen). Meldung: ${text}`, code);
  }
  if (code === 36003 || sub === 2207009) return new FbFehler(`Instagram lehnt das Seitenverhältnis eines Bildes ab: ${text}`, code);
  if (code === 9 || sub === 2207042) return new FbFehler('Instagram nimmt heute keine weiteren Beiträge an (höchstens 100 je 24 Stunden) – bitte später erneut übertragen.', code);
  if (code === 10 || code === 200 || (code !== null && code >= 200 && code <= 299)) {
    return new FbFehler('Instagram verweigert das: Dem Seiten-Token fehlt ein Recht (nötig zusätzlich: instagram_basic, instagram_content_publish) '
      + `oder das Konto ist kein Business-Konto. Meldung: ${text}`, code);
  }
  if (sub === 2207050) return new FbFehler('Das Instagram-Konto ist eingeschränkt oder gesperrt – bitte in der Instagram-App prüfen.', code);
  return null;
};

const ig = (v: Verbindung, pfad: string, init: Parameters<typeof aufruf>[2] = {}, timeout?: number) => aufruf(v, pfad, { ...init, fehler: igFehlerText }, timeout);

export interface IgKonto { id: string; name: string | null }

/** Instagram-Konto des Vereins: eingetragen oder das mit der Facebook-Seite verknüpfte Business-Konto */
export async function igKonto(v: Verbindung): Promise<IgKonto> {
  const fest = igKontoEingetragen(v);
  if (fest) return { id: fest, name: null };
  const r = await ig(v, `/${fbSeite(v)}`, { felder: { fields: 'instagram_business_account{id,username}' } });
  const k = r.instagram_business_account as { id?: string; username?: string } | undefined;
  if (!k?.id) {
    throw new FbFehler('Mit der Facebook-Seite ist kein Instagram-Business-Konto verknüpft. In der Instagram-App unter Einstellungen → Kontotyp auf '
      + '„Professional“ (Business) umstellen und in den Einstellungen der Facebook-Seite unter „Verknüpfte Konten“ Instagram verbinden.');
  }
  return { id: String(k.id), name: k.username ? String(k.username) : null };
}

export interface IgWarten { versuche: number; pauseMs: number }
/** Instagram verarbeitet Bilder meist in wenigen Sekunden; nach etwa 90 Sekunden gilt der Versuch als gescheitert */
export const IG_WARTEN: IgWarten = { versuche: 30, pauseMs: 3000 };

async function warten(v: Verbindung, container: string, w: IgWarten): Promise<void> {
  for (let i = 0; i < w.versuche; i++) {
    const r = await ig(v, `/${encodeURIComponent(container)}`, { felder: { fields: 'status_code,status' } });
    const s = String(r.status_code ?? '');
    if (s === 'FINISHED' || s === 'PUBLISHED') return;
    if (s === 'ERROR' || s === 'EXPIRED') throw new FbFehler(`Instagram hat das Bild nicht verarbeitet (${s}${r.status ? `: ${String(r.status)}` : ''}).`);
    await new Promise((ok) => setTimeout(ok, w.pauseMs));
  }
  throw new FbFehler('Instagram ist mit dem Verarbeiten der Bilder nicht fertig geworden – bitte später erneut übertragen.');
}

export interface IgBeitrag { id: string; link: string }

/**
 * Neuer Beitrag: ein Bild oder ein Karussell (2–10 Bilder) mit Bildunterschrift. Die Bilder holt Instagram über die
 * angegebenen Adressen; sie müssen bis zum Ende dieses Aufrufs erreichbar bleiben.
 */
export async function igBeitragAnlegen(v: Verbindung, d: { text: string; bilder: string[] }, w: IgWarten = IG_WARTEN): Promise<IgBeitrag> {
  if (!d.bilder.length) throw new FbFehler('Instagram braucht mindestens ein Bild.');
  const konto = (await igKonto(v)).id;
  let container: string;
  if (d.bilder.length === 1) {
    const r = await ig(v, `/${konto}/media`, { method: 'POST', felder: { image_url: d.bilder[0], caption: d.text } }, 120_000);
    container = String(r.id ?? '');
  } else {
    const kinder: string[] = [];
    for (const url of d.bilder) {
      const r = await ig(v, `/${konto}/media`, { method: 'POST', felder: { image_url: url, is_carousel_item: 'true' } }, 120_000);
      if (!r.id) throw new FbFehler('Instagram hat ein Bild nicht angenommen.');
      kinder.push(String(r.id));
    }
    for (const k of kinder) await warten(v, k, w);
    const r = await ig(v, `/${konto}/media`, { method: 'POST', felder: { media_type: 'CAROUSEL', children: kinder.join(','), caption: d.text } }, 60_000);
    container = String(r.id ?? '');
  }
  if (!container) throw new FbFehler('Instagram hat den Beitrag nicht angenommen.');
  await warten(v, container, w);
  const p = await ig(v, `/${konto}/media_publish`, { method: 'POST', felder: { creation_id: container } }, 60_000);
  if (!p.id) throw new FbFehler('Instagram hat den Beitrag nicht veröffentlicht.');
  const id = String(p.id);
  let link = '';
  try {
    const r = await ig(v, `/${encodeURIComponent(id)}`, { felder: { fields: 'permalink' } });
    if (typeof r.permalink === 'string' && /^https:\/\//.test(r.permalink)) link = r.permalink;
  } catch { /* der Beitrag steht – nur die Adresse fehlt */ }
  return { id, link: link || 'https://www.instagram.com/' };
}

/** Beitrag bei Instagram löschen (endgültig). Gibt es ihn dort nicht mehr, gilt er als zurückgenommen. */
export async function igBeitragLoeschen(v: Verbindung, id: string): Promise<void> {
  try {
    await ig(v, `/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (e) {
    if (e instanceof FbFehler && e.code === 100 && /does not exist|nicht vorhanden|cannot be loaded/i.test(e.message)) return;
    throw e;
  }
}

/** Teil des Verbindungstests: ist ein Instagram-Konto erreichbar? Ändert nichts. */
export async function igPruefen(v: Verbindung): Promise<{ ok: boolean; text: string }> {
  try {
    const k = await igKonto(v);
    const r = await ig(v, `/${k.id}`, { felder: { fields: 'id,username' } });
    return { ok: true, text: `Instagram: Konto „${String(r.username ?? k.name ?? k.id)}“ erreichbar.` };
  } catch (e) {
    return { ok: false, text: `Instagram: ${(e as Error).message}` };
  }
}

