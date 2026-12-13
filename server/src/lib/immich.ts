/**
 * Immich (selbst gehostete Fotoverwaltung): Bilder ablegen und wieder abrufen – ohne Zusatzpaket, über die REST-API.
 *
 *   Anmeldung   Header `x-api-key` (Immich → Kontoeinstellungen → API-Schlüssel; Rechte: asset.upload, asset.read,
 *               asset.download, album.read, album.create, albumAsset.create – oder „alle“)
 *   Hochladen   POST /api/assets (multipart: assetData, deviceAssetId, deviceId, fileCreatedAt, fileModifiedAt) →
 *               { id, status: created | duplicate } – ein Duplikat liefert die Kennung des vorhandenen Bildes
 *   Album       GET /api/albums, POST /api/albums { albumName }, PUT /api/albums/:id/assets { ids }
 *   Original    GET /api/assets/:id/original
 *   Vorschau    GET /api/assets/:id/thumbnail?size=preview (verkleinert), Angaben GET /api/assets/:id
 *   Auswahl     GET /api/albums (Alben), POST /api/search/metadata { albumIds, type: 'IMAGE', size } (Fotos, neueste zuerst –
 *               die Album-Antwort selbst enthält in neueren Immich-Versionen keine Fotos mehr), Miniatur
 *               GET /api/assets/:id/thumbnail?size=thumbnail (Rechte: asset.read, asset.view)
 *
 * Die Adresse ist die der Immich-Oberfläche (z. B. http://immich-server:2283 oder https://fotos.example.org), ohne /api.
 */
import crypto from 'node:crypto';

export class ImmichError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export interface ImmichZugang { url: string | null | undefined; key: string | null | undefined }
export const immichKonfiguriert = (z: ImmichZugang) => !!z.url?.trim() && !!z.key?.trim();

/** Kennung des Portals als „Gerät“ in Immich */
const GERAET = 'tco-portal';

export class Immich {
  private readonly basis: string;
  private readonly key: string;
  constructor(z: ImmichZugang, private readonly timeout = 60_000) {
    this.basis = (z.url ?? '').trim().replace(/\/+$/, '').replace(/\/api$/, '');
    this.key = (z.key ?? '').trim();
  }

  private async ruf(pfad: string, init: RequestInit = {}): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(`${this.basis}/api${pfad}`, { ...init, headers: { 'x-api-key': this.key, Accept: 'application/json', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(this.timeout) });
    } catch (e) {
      const grund = (e as { cause?: { code?: string; message?: string } }).cause;
      throw new ImmichError(`Immich ist nicht erreichbar (${grund?.code ?? grund?.message ?? (e as Error).message}).`, 0);
    }
    if (res.ok) return res;
    const text = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
    if (res.status === 401) throw new ImmichError('Immich lehnt den API-Schlüssel ab.', 401);
    if (res.status === 403) throw new ImmichError(`Dem API-Schlüssel fehlt in Immich ein Recht (${text || 'Zugriff verweigert'}).`, 403);
    if (res.status === 404) throw new ImmichError('In Immich nicht gefunden.', 404);
    throw new ImmichError(`Immich antwortet mit HTTP ${res.status}${text ? `: ${text}` : ''}`, res.status);
  }
  private async json<T>(pfad: string, init: RequestInit = {}): Promise<T> {
    return (await this.ruf(pfad, init)).json() as Promise<T>;
  }
  private post<T>(pfad: string, body: unknown, method = 'POST'): Promise<T> {
    return this.json<T>(pfad, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }

  /** angemeldeter Benutzer des API-Schlüssels (Verbindungstest) */
  async ich(): Promise<{ name: string; email: string }> {
    const u = await this.json<{ name?: string; email?: string }>('/users/me');
    return { name: u.name ?? '', email: u.email ?? '' };
  }

  /** Bild hochladen; ein schon vorhandenes Bild (gleicher Inhalt) liefert dessen Kennung mit duplikat = true */
  async hochladen(inhalt: Buffer, dateiname: string, mime: string, datum: Date = new Date()): Promise<{ id: string; duplikat: boolean }> {
    const sha1 = crypto.createHash('sha1').update(inhalt).digest('hex');
    const f = new FormData();
    f.set('assetData', new Blob([new Uint8Array(inhalt)], { type: mime || 'application/octet-stream' }), dateiname);
    f.set('deviceAssetId', `${GERAET}-${sha1}`);
    f.set('deviceId', GERAET);
    f.set('fileCreatedAt', datum.toISOString());
    f.set('fileModifiedAt', datum.toISOString());
    const r = await this.json<{ id?: string; status?: string }>('/assets', { method: 'POST', headers: { 'x-immich-checksum': sha1 }, body: f });
    if (!r.id) throw new ImmichError('Immich hat keine Kennung für das Bild geliefert.', 502);
    return { id: r.id, duplikat: r.status === 'duplicate' };
  }

  /** Album mit diesem Namen suchen, sonst anlegen */
  async album(name: string): Promise<string> {
    const alle = await this.json<{ id: string; albumName: string }[]>('/albums');
    const a = alle.find((x) => x.albumName === name);
    if (a) return a.id;
    return (await this.post<{ id: string }>('/albums', { albumName: name })).id;
  }
  /** Bilder ins Album legen (schon enthaltene meldet Immich je Bild, das ist kein Fehler) */
  async insAlbum(albumId: string, ids: string[]): Promise<void> {
    await this.post(`/albums/${encodeURIComponent(albumId)}/assets`, { ids }, 'PUT');
  }

  /** Alben des Zugangs (eigene und geteilte), nach Name */
  async alben(): Promise<{ id: string; name: string; anzahl: number }[]> {
    const alle = await this.json<{ id: string; albumName?: string; assetCount?: number }[]>('/albums');
    return alle.map((a) => ({ id: a.id, name: a.albumName ?? '', anzahl: Number(a.assetCount ?? 0) })).sort((x, y) => x.name.localeCompare(y.name, 'de'));
  }
  /** Fotos (ohne Videos), neueste zuerst: eines Albums oder – ohne Album – alle des Zugangs; höchstens `max` */
  async bilder(albumId: string | null, max = 200): Promise<{ id: string; dateiname: string; datum: string | null }[]> {
    const r = await this.post<{ assets?: { items?: { id: string; originalFileName?: string; localDateTime?: string; fileCreatedAt?: string; type?: string }[] } }>(
      '/search/metadata', { type: 'IMAGE', size: Math.min(Math.max(max, 1), 1000), ...(albumId ? { albumIds: [albumId] } : {}) });
    return (r.assets?.items ?? []).filter((x) => !x.type || x.type === 'IMAGE')
      .map((x) => ({ id: x.id, dateiname: x.originalFileName ?? '', datum: x.localDateTime ?? x.fileCreatedAt ?? null }));
  }
  /** Miniatur eines Fotos für die Auswahl (klein, WebP oder JPEG) */
  async miniatur(id: string): Promise<{ inhalt: Buffer; mime: string }> {
    const res = await this.ruf(`/assets/${encodeURIComponent(id)}/thumbnail?size=thumbnail`, { headers: { Accept: 'image/*' } });
    return { inhalt: Buffer.from(await res.arrayBuffer()), mime: (res.headers.get('content-type') ?? '').split(';')[0].trim() };
  }

  /** Angaben zu einem Bild: Dateiname und Art (IMAGE, VIDEO …) */
  async info(id: string): Promise<{ dateiname: string; art: string }> {
    const a = await this.json<{ originalFileName?: string; type?: string }>(`/assets/${encodeURIComponent(id)}`);
    return { dateiname: a.originalFileName ?? '', art: a.type ?? '' };
  }

  /** verkleinerte Fassung eines Bildes (Immich-Vorschau, JPEG oder WebP, ohne Kamera- und Ortsdaten) */
  async vorschau(id: string): Promise<{ inhalt: Buffer; mime: string }> {
    const res = await this.ruf(`/assets/${encodeURIComponent(id)}/thumbnail?size=preview`, { headers: { Accept: 'image/*' } });
    return { inhalt: Buffer.from(await res.arrayBuffer()), mime: (res.headers.get('content-type') ?? '').split(';')[0].trim() };
  }

  /** Originaldatei eines Bildes */
  async original(id: string): Promise<Buffer> {
    const res = await this.ruf(`/assets/${encodeURIComponent(id)}/original`, { headers: { Accept: '*/*' } });
    return Buffer.from(await res.arrayBuffer());
  }
}
