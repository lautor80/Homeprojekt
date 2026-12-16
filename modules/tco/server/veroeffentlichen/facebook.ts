/**
 * Kanal Facebook: Beiträge auf der Facebook-Seite des Vereins über die Graph-Schnittstelle von Meta (#698).
 * Anmeldung mit dem Seiten-Token (Page Access Token) einer eigenen Meta-App; Rechte pages_manage_posts,
 * pages_read_engagement, pages_show_list. Der Token steht als Geheimnis in core.verbindungen und geht nur an Meta –
 * als Kopfzeile „Authorization: Bearer …“, nie in der Adresse (damit er in keinem Protokoll landet).
 *
 *  - Bild:     POST /<seite>/photos (multipart: source, published=false) → id; hängt danach am Beitrag
 *  - Beitrag:  POST /<seite>/feed (message, link bzw. attached_media[n]={"media_fbid":…}) → id
 *  - Ändern:   POST /<beitrag> (message) – nur der Text; bei anderen Bildern oder anderem Link wird neu angelegt
 *  - Zurück:   DELETE /<beitrag> (endgültig – Facebook kennt für Seitenbeiträge keinen Papierkorb über die Schnittstelle)
 *  - Test:     GET /me?fields=id,name (mit Seiten-Token ist „me“ die Seite) – ändert nichts
 *
 * Facebook kennt über die Schnittstelle keinen Entwurf: Ein übertragener Beitrag ist sofort öffentlich.
 */
import { createHash } from 'node:crypto';
import { BusinessError } from '../../../../server/src/errors.js';
import type { Verbindung } from '../../../../server/src/lib/verbindungen.js';

export const V_FACEBOOK = 'tco.facebook';
export const FB_ADRESSE = 'https://graph.facebook.com';
export const FB_VERSION = 'v27.0';
const WO = 'Administration → Schnittstellen → Facebook';

export class FbFehler extends Error {
  /** Fehlernummer von Meta (190 = Token ungültig oder abgelaufen) */
  constructor(text: string, readonly code: number | null = null) { super(text); }
  get token(): boolean { return this.code === 190 || this.code === 102; }
}

export const fbSeite = (v: Verbindung) => String(v.einstellungen.seite ?? '').trim();
export const fbVersion = (v: Verbindung) => String(v.einstellungen.version ?? '').trim() || FB_VERSION;
/** eingerichtet = Adresse, Seiten-Token und Kennung der Seite sind eingetragen */
export const fbEingerichtet = (v: Verbindung) => !!v.url.trim() && !!v.geheimnis?.trim() && !!fbSeite(v);
/** Kurzzeichen des Tokens (kein Rückschluss auf den Token) – damit ein Hinweis nach dem Erneuern von selbst verschwindet */
export const fbTokenStand = (v: Verbindung) => createHash('sha256').update(v.geheimnis?.trim() ?? '').digest('hex').slice(0, 16);

/** Einstellungen der Anbindung prüfen: Kennung der Seite (nur Ziffern), Version (v27.0), Kennung des Instagram-Kontos (optional) */
export function fbEinstellungen(e: Record<string, unknown>): Record<string, unknown> {
  const seite = String(e.seite ?? '').trim();
  const version = String(e.version ?? '').trim();
  const instagram = String(e.instagram ?? '').trim();
  if (instagram && !/^\d{5,25}$/.test(instagram)) throw new BusinessError('Kennung des Instagram-Kontos: nur Ziffern – oder leer lassen, dann ermittelt das Portal das mit der Seite verknüpfte Konto.');
  if (seite && !/^\d{5,25}$/.test(seite)) throw new BusinessError('Kennung der Seite: bitte die Zahl aus „Seitentransparenz“ bzw. „Info“ der Facebook-Seite eintragen (nur Ziffern).');
  if (version && !/^v\d{1,3}\.\d$/.test(version)) throw new BusinessError('Version der Schnittstelle: bitte in der Form v27.0 angeben oder leer lassen.');
  return { ...(seite ? { seite } : {}), ...(version ? { version } : {}), ...(instagram ? { instagram } : {}) };
}

export type GraphFehler = { message?: string; error_user_msg?: string; code?: number; error_subcode?: number };
/** Übersetzt Fehler eines anderen Dienstes über dieselbe Graph-Schnittstelle (Instagram) – null = allgemeine Übersetzung */
export type FehlerUebersetzer = (status: number, e: GraphFehler | undefined, meta: string) => FbFehler | null;

function fehlerText(status: number, e: GraphFehler | undefined, roh: string, eigen?: FehlerUebersetzer): FbFehler {
  const code = typeof e?.code === 'number' ? e.code : null;
  const meta = e?.message ? e.message.replace(/\s+/g, ' ').slice(0, 300) : roh.replace(/\s+/g, ' ').slice(0, 200);
  const x = eigen?.(status, e, meta);
  if (x) return x;
  if (code === 190 || code === 102) return new FbFehler(`Der Zugang zu Facebook ist abgelaufen oder ungültig – bitte den Seiten-Token erneuern (${WO}).`, code);
  if (code === 200 || code === 10 || code === 3 || (code !== null && code >= 200 && code <= 299)) {
    return new FbFehler(`Facebook verweigert das: Dem Token fehlt ein Recht (nötig: pages_manage_posts, pages_read_engagement) oder er gehört nicht zur Seite. Meldung: ${meta}`, code);
  }
  if (code === 4 || code === 17 || code === 32 || code === 613) return new FbFehler('Facebook nimmt gerade keine weiteren Aufrufe an (Mengengrenze) – bitte später erneut übertragen.', code);
  if (code === 368) return new FbFehler(`Facebook hat den Beitrag abgelehnt (Richtlinien oder vorübergehende Sperre): ${meta}`, code);
  return new FbFehler(`Facebook meldet ${status}${code !== null ? ` (Fehler ${code})` : ''}: ${meta}`, code);
}

export interface AufrufOptionen {
  method?: 'GET' | 'POST' | 'DELETE'; felder?: Record<string, string>; datei?: { name: string; mime: string; inhalt: Buffer };
  /** eigene Übersetzung der Fehler (Instagram) */
  fehler?: FehlerUebersetzer;
}

/** Aufruf der Graph-Schnittstelle mit dem Seiten-Token – auch für Instagram (gleiche Meta-App, gleicher Token) */
export async function aufruf(v: Verbindung, pfad: string, init: AufrufOptionen = {}, timeout = 30_000): Promise<Record<string, unknown>> {
  if (!fbEingerichtet(v)) throw new FbFehler(`Facebook ist nicht eingerichtet (${WO}).`);
  const method = init.method ?? 'GET';
  const url = new URL(`${v.url.trim().replace(/\/+$/, '')}/${fbVersion(v)}${pfad}`);
  const token = v.geheimnis!.trim();
  let body: FormData | URLSearchParams | undefined;
  if (method === 'GET' || method === 'DELETE') {
    for (const [k, w] of Object.entries(init.felder ?? {})) url.searchParams.set(k, w);
  } else if (init.datei) {
    const f = new FormData();
    for (const [k, w] of Object.entries(init.felder ?? {})) f.set(k, w);
    f.set('source', new Blob([new Uint8Array(init.datei.inhalt)], { type: init.datei.mime }), init.datei.name.replace(/[^\w.-]+/g, '_'));
    body = f;
  } else {
    body = new URLSearchParams(init.felder ?? {});
  }
  let res: Response;
  try {
    res = await fetch(url, { method, body, headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(timeout) });
  } catch (e) {
    throw new FbFehler(`Facebook nicht erreichbar: ${(e as Error).message.replace(token, '***')}`);
  }
  const text = await res.text();
  let j: unknown = null;
  try { j = text ? JSON.parse(text) : null; } catch { /* kein JSON */ }
  const fehler = (j as { error?: GraphFehler } | null)?.error;
  if (!res.ok || fehler) throw fehlerText(res.status, fehler, text.replace(token, '***'), init.fehler);
  if (j === null || typeof j !== 'object') throw new FbFehler('Facebook antwortet nicht mit JSON – stimmt die Adresse der Schnittstelle?');
  return j as Record<string, unknown>;
}

/** Bild hochladen, ohne es zu veröffentlichen – es erscheint erst mit dem Beitrag */
export async function fbBildHochladen(v: Verbindung, dateiname: string, mime: string, inhalt: Buffer): Promise<string> {
  const r = await aufruf(v, `/${fbSeite(v)}/photos`, { method: 'POST', felder: { published: 'false' }, datei: { name: dateiname, mime, inhalt } }, 120_000);
  if (!r.id) throw new FbFehler('Facebook hat das Bild nicht angenommen.');
  return String(r.id);
}

export interface FbBeitrag { id: string; link: string }

/** Adresse des Beitrags; scheitert die Abfrage, die allgemeine Form (leitet bei Facebook weiter) */
async function fbLink(v: Verbindung, id: string): Promise<string> {
  try {
    const r = await aufruf(v, `/${encodeURIComponent(id)}`, { felder: { fields: 'permalink_url' } });
    if (typeof r.permalink_url === 'string' && /^https:\/\//.test(r.permalink_url)) return r.permalink_url;
  } catch { /* der Beitrag steht – nur die Adresse fehlt */ }
  return `https://www.facebook.com/${encodeURIComponent(id)}`;
}

/** Neuer Beitrag auf der Seite: Text, dazu entweder Bilder oder (ohne Bilder) die Verknüpfung mit Vorschau */
export async function fbBeitragAnlegen(v: Verbindung, d: { text: string; link: string | null; bilder: string[] }): Promise<FbBeitrag> {
  const felder: Record<string, string> = { message: d.text };
  d.bilder.forEach((b, i) => { felder[`attached_media[${i}]`] = JSON.stringify({ media_fbid: b }); });
  if (!d.bilder.length && d.link) felder.link = d.link;
  const r = await aufruf(v, `/${fbSeite(v)}/feed`, { method: 'POST', felder }, 60_000);
  if (!r.id) throw new FbFehler('Facebook hat den Beitrag nicht angenommen.');
  return { id: String(r.id), link: await fbLink(v, String(r.id)) };
}

/** Text eines bestehenden Beitrags ändern (Bilder und Verknüpfung lassen sich bei Facebook nicht nachträglich tauschen) */
export async function fbBeitragAendern(v: Verbindung, id: string, text: string): Promise<FbBeitrag> {
  await aufruf(v, `/${encodeURIComponent(id)}`, { method: 'POST', felder: { message: text } });
  return { id, link: await fbLink(v, id) };
}

/** Beitrag bei Facebook löschen (endgültig). Gibt es ihn dort nicht mehr, gilt er als zurückgenommen. */
export async function fbBeitragLoeschen(v: Verbindung, id: string): Promise<void> {
  try {
    await aufruf(v, `/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (e) {
    // 100 mit „does not exist“: schon bei Facebook gelöscht
    if (e instanceof FbFehler && e.code === 100 && /does not exist|nicht vorhanden|cannot be loaded/i.test(e.message)) return;
    throw e;
  }
}

/** Verbindungstest: der Token meldet sich an und gehört zur eingetragenen Seite – ändert nichts */
export async function fbPruefen(v: Verbindung): Promise<{ ok: boolean; text: string }> {
  if (!v.url.trim()) return { ok: false, text: `Adresse der Schnittstelle fehlt (üblich: ${FB_ADRESSE}).` };
  if (!v.geheimnis?.trim()) return { ok: false, text: 'Bitte den Seiten-Token eintragen.' };
  if (!fbSeite(v)) return { ok: false, text: 'Bitte die Kennung der Facebook-Seite eintragen.' };
  try {
    const ich = await aufruf(v, '/me', { felder: { fields: 'id,name' } });
    if (String(ich.id ?? '') !== fbSeite(v)) {
      return {
        ok: false,
        text: `Der Token gehört zu „${String(ich.name ?? ich.id ?? '?')}“ (${String(ich.id ?? '?')}), nicht zur eingetragenen Seite ${fbSeite(v)}. `
          + 'Bitte den Seiten-Token eintragen (nicht den Token des eigenen Benutzers) und die Kennung der Seite prüfen.',
      };
    }
    return { ok: true, text: `Verbunden mit der Seite „${String(ich.name ?? fbSeite(v))}“. Ob das Recht zum Veröffentlichen vorliegt, zeigt der erste Beitrag – der Test legt nichts an.` };
  } catch (e) {
    return { ok: false, text: (e as Error).message };
  }
}
