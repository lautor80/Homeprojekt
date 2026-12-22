/**
 * Kanal Homepage: WordPress-REST-Schnittstelle (seit WordPress 5.6 eingebaut, kein Plugin). Anmeldung mit Benutzer und
 * Anwendungspasswort (Basic Auth, nur über HTTPS) – eigener WordPress-Benutzer mit Rolle „Autor“ empfohlen.
 *
 *  - Bilder:   POST /wp/v2/media (Rohdaten, Content-Disposition) → id, source_url
 *  - Beitrag:  POST /wp/v2/posts bzw. /wp/v2/posts/<id> (ändern) mit title, content, status, featured_media, categories, tags
 *  - Jahr:     GET /wp/v2/tags?slug=<Jahr>, fehlt es: POST /wp/v2/tags (braucht manage_categories, also „Redakteur“ – ein „Autor“
 *              darf vorhandene Schlagwörter nur zuweisen). Die Jahresseiten der Homepage („Events 2026“ …) filtern auf dieses Schlagwort.
 *  - Ablauf:   Neue Beiträge entstehen immer als Entwurf; vor dem Veröffentlichen schaltet das Portal die Jetpack-Mail an die Abonnenten ab.
 *  - Zurücknehmen: DELETE /wp/v2/posts/<id> (in den Papierkorb, nicht endgültig)
 *  - Test:     GET /wp/v2/users/me?context=edit (Anmeldung, Recht publish_posts) und GET /wp/v2/categories
 */
import { authHeader, type Verbindung } from '../../../../server/src/lib/verbindungen.js';
import { wpApi, type WpKategorie } from './regeln.js';

export const V_WORDPRESS = 'tco.wordpress';

/** gross = Fassung „large“ für den Beitrag, alt = zuletzt übertragener Alternativtext (fehlen bei Bildern aus der Zeit davor) */
export interface WpMedium { id: number; url: string; gross?: string | null; alt?: string }
export interface WpBeitrag { id: number; link: string; status: string }

export class WpFehler extends Error {}

async function aufruf(v: Verbindung, pfad: string, init: RequestInit = {}, timeout = 30_000): Promise<unknown> {
  if (!v.url.trim()) throw new WpFehler('Die Homepage ist nicht eingerichtet (Administration → Schnittstellen → Homepage).');
  let res: Response;
  try {
    res = await fetch(`${wpApi(v.url)}${pfad}`, {
      ...init, headers: { Accept: 'application/json', ...authHeader(v), ...(init.headers as Record<string, string> ?? {}) }, signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    throw new WpFehler(`Homepage nicht erreichbar: ${(e as Error).message}`);
  }
  const text = await res.text();
  let j: unknown = null;
  try { j = text ? JSON.parse(text) : null; } catch { /* kein JSON */ }
  if (!res.ok) {
    const m = (j as { message?: string; code?: string } | null);
    if (res.status === 401) throw new WpFehler('Anmeldung an der Homepage abgelehnt – Benutzer oder Anwendungspasswort stimmen nicht (oder ein Sicherheits-Plugin sperrt Anwendungspasswörter).');
    if (res.status === 403) throw new WpFehler(`Der WordPress-Benutzer darf das nicht${m?.message ? `: ${strip(m.message)}` : ''} – Rolle „Autor“ oder höher nötig.`);
    if (res.status === 404 && !m?.code) throw new WpFehler('Die WordPress-Schnittstelle (/wp-json) wurde nicht gefunden – stimmt die Adresse der Homepage?');
    throw new WpFehler(`WordPress meldet ${res.status}${m?.message ? `: ${strip(m.message)}` : `: ${text.replace(/\s+/g, ' ').slice(0, 200)}`}`);
  }
  if (j === null && text) throw new WpFehler('Die Homepage antwortet nicht mit JSON – stimmt die Adresse?');
  return j;
}
const strip = (s: string) => s.replace(/<[^>]+>/g, '').trim();

export async function medienHochladen(v: Verbindung, dateiname: string, mime: string, inhalt: Buffer, alt: string): Promise<WpMedium> {
  const r = await aufruf(v, '/wp/v2/media', {
    method: 'POST',
    headers: { 'Content-Type': mime, 'Content-Disposition': `attachment; filename="${dateiname.replace(/[^\w.-]+/g, '_')}"` },
    body: new Uint8Array(inhalt),
  }, 120_000) as { id?: number; source_url?: string; media_details?: { sizes?: Record<string, { source_url?: string } | undefined> } };
  if (!r?.id) throw new WpFehler('WordPress hat das Bild nicht angenommen.');
  // Alternativtext nachtragen – Fehler dabei sind unerheblich
  await medienAlt(v, r.id, alt).catch(() => undefined);
  return { id: r.id, url: r.source_url ?? '', gross: r.media_details?.sizes?.large?.source_url ?? null, alt };
}

/** Alternativtext in der Mediathek setzen */
export async function medienAlt(v: Verbindung, id: number, alt: string): Promise<void> {
  await aufruf(v, `/wp/v2/media/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alt_text: alt }) });
}

/** ohne status bleibt der Status in WordPress, wie er ist */
export interface WpDaten { title: string; content: string; status?: string; featured_media: number; categories: number[]; tags?: number[] }

/** Schlagwort für das Jahr (Name und Titelform „2026“) suchen und bei Bedarf anlegen; darf der Benutzer das nicht, kommt ein Hinweis zurück */
export async function jahrSchlagwort(v: Verbindung, jahr: number): Promise<{ id: number | null; hinweis: string | null }> {
  const name = String(jahr);
  const r = await aufruf(v, `/wp/v2/tags?slug=${name}&_fields=id,name,slug`) as { id: number; slug: string }[];
  const da = (Array.isArray(r) ? r : []).find((t) => t.slug === name);
  if (da) return { id: da.id, hinweis: null };
  try {
    const neu = await aufruf(v, '/wp/v2/tags', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, slug: name }) }) as { id?: number };
    return { id: neu?.id ?? null, hinweis: null };
  } catch (e) {
    if (e instanceof WpFehler && /darf das nicht/.test(e.message)) {
      return { id: null, hinweis: `Das Schlagwort „${name}“ gibt es in WordPress noch nicht und der Benutzer darf keine Schlagwörter anlegen – bitte in WordPress unter Beiträge → Schlagwörter anlegen und den Beitrag erneut übertragen, sonst fehlt er auf der Jahresseite.` };
    }
    throw e;
  }
}

/** Stand eines Beitrags in WordPress: Status und Schlagwörter (dort von Hand Geändertes bleibt erhalten) */
export async function beitragStand(v: Verbindung, id: string): Promise<{ status: string | null; tags: number[] }> {
  const r = await aufruf(v, `/wp/v2/posts/${encodeURIComponent(id)}?context=edit&_fields=status,tags`) as { status?: string; tags?: number[] };
  return { status: r?.status ?? null, tags: Array.isArray(r?.tags) ? r.tags : [] };
}

/**
 * Keine Mail an die Abonnenten der Homepage, wenn der Beitrag veröffentlicht wird (Jetpack „Newsletter“). Ohne Jetpack
 * übergeht WordPress die Angabe. Eigener Aufruf nach dem Anlegen: Lehnt WordPress ihn ab, ist der Beitrag nicht verloren.
 */
export async function ohneAbonnentenMail(v: Verbindung, id: number): Promise<void> {
  await aufruf(v, `/wp/v2/posts/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ meta: { _jetpack_dont_email_post_to_subs: true } }) });
}

export async function beitragSenden(v: Verbindung, id: string | null, d: Partial<WpDaten>): Promise<WpBeitrag> {
  const r = await aufruf(v, id ? `/wp/v2/posts/${encodeURIComponent(id)}` : '/wp/v2/posts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d),
  }) as { id?: number; link?: string; status?: string };
  if (!r?.id) throw new WpFehler('WordPress hat den Beitrag nicht angenommen.');
  return { id: r.id, link: r.link ?? '', status: r.status ?? d.status ?? '' };
}

/** in den Papierkorb von WordPress (nicht endgültig) */
export async function beitragZuruecknehmen(v: Verbindung, id: string): Promise<void> {
  await aufruf(v, `/wp/v2/posts/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function kategorienLesen(v: Verbindung): Promise<WpKategorie[]> {
  const r = await aufruf(v, '/wp/v2/categories?per_page=100&orderby=name') as { id: number; name: string; count?: number }[];
  return (Array.isArray(r) ? r : []).map((k) => ({ id: k.id, name: strip(k.name), anzahl: k.count ?? 0 }));
}

/** Verbindungstest: Anmeldung, Recht zum Veröffentlichen, Kategorien – ändert nichts */
export async function wpPruefen(v: Verbindung): Promise<{ ok: boolean; text: string }> {
  if (!v.url.trim()) return { ok: false, text: 'Adresse der Homepage fehlt.' };
  if (v.auth_art !== 'basic' || !v.auth_user || !v.geheimnis) return { ok: false, text: 'Bitte WordPress-Benutzer und Anwendungspasswort eintragen.' };
  try {
    const me = await aufruf(v, '/wp/v2/users/me?context=edit') as { name?: string; capabilities?: Record<string, boolean> };
    const kat = await kategorienLesen(v);
    const darf = !!me?.capabilities?.publish_posts;
    const upload = !!me?.capabilities?.upload_files;
    const schlagwort = me?.capabilities?.manage_categories ? '' : ' Neue Jahres-Schlagwörter (z. B. „2027“) legt er nicht selbst an, die bitte in WordPress anlegen.';
    if (!darf || !upload) {
      return { ok: false, text: `Angemeldet als „${me?.name ?? v.auth_user}“, aber ohne Recht ${!darf ? 'Beiträge zu veröffentlichen' : 'Bilder hochzuladen'} – Rolle „Autor“ oder höher nötig.` };
    }
    return { ok: true, text: `Verbunden als „${me?.name ?? v.auth_user}“: darf Beiträge und Bilder veröffentlichen, ${kat.length} Kategorie(n) gefunden.${schlagwort}` };
  } catch (e) {
    return { ok: false, text: (e as Error).message };
  }
}
