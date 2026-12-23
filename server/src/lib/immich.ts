/**
 * Immich (selbst gehostete Fotoverwaltung): Bilder ablegen und wieder abrufen – ohne Zusatzpaket, über die REST-API.
 *
 *   Anmeldung   Header `x-api-key` (Immich → Kontoeinstellungen → API-Schlüssel; Rechte: asset.upload, asset.read,
 *               asset.download, asset.view, asset.update, album.read, album.create, albumAsset.create, albumAsset.delete – oder „alle“)
 *   Hochladen   POST /api/assets (multipart: assetData, deviceAssetId, deviceId, fileCreatedAt, fileModifiedAt) →
 *               { id, status: created | duplicate } – ein Duplikat liefert die Kennung des vorhandenen Bildes; optional
 *               sidecarData (XMP-Begleitdatei): daraus liest Immich Beschreibung und Urheber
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

/** Angaben, die am Bild selbst stehen sollen */
export interface BildAngaben { beschreibung: string; urheber: string }
const xmlText = (s: string) => s.replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/**
 * XMP-Begleitdatei zum Bild: Immich übernimmt sie mit dem Hochladen, die Bilddatei bleibt unverändert. ImageDescription geht in
 * Immich vor Description und ersetzt auch einen Text, den die Kamera dort einträgt – deshalb stehen beide drin.
 */
export function xmpBegleitdatei(a: BildAngaben): string {
  const b = xmlText(a.beschreibung);
  return `<?xpacket begin='\ufeff' id='W5M0MpCehiHzreSzNTczkc9d'?>
<x:xmpmeta xmlns:x='adobe:ns:meta/'><rdf:RDF xmlns:rdf='http://www.w3.org/1999/02/22-rdf-syntax-ns#'>
<rdf:Description rdf:about='' xmlns:dc='http://purl.org/dc/elements/1.1/' xmlns:tiff='http://ns.adobe.com/tiff/1.0/'>
<dc:creator><rdf:Seq><rdf:li>${xmlText(a.urheber)}</rdf:li></rdf:Seq></dc:creator>
<dc:description><rdf:Alt><rdf:li xml:lang='x-default'>${b}</rdf:li></rdf:Alt></dc:description>
<tiff:ImageDescription><rdf:Alt><rdf:li xml:lang='x-default'>${b}</rdf:li></rdf:Alt></tiff:ImageDescription>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end='w'?>`;
}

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
  async hochladen(inhalt: Buffer, dateiname: string, mime: string, datum: Date = new Date(), angaben?: BildAngaben): Promise<{ id: string; duplikat: boolean }> {
    const sha1 = crypto.createHash('sha1').update(inhalt).digest('hex');
    const f = new FormData();
    f.set('assetData', new Blob([new Uint8Array(inhalt)], { type: mime || 'application/octet-stream' }), dateiname);
    f.set('deviceAssetId', `${GERAET}-${sha1}`);
    f.set('deviceId', GERAET);
    f.set('fileCreatedAt', datum.toISOString());
    f.set('fileModifiedAt', datum.toISOString());
    if (angaben) f.set('sidecarData', new Blob([xmpBegleitdatei(angaben)], { type: 'application/xml' }), `${dateiname}.xmp`);
    const r = await this.json<{ id?: string; status?: string }>('/assets', { method: 'POST', headers: { 'x-immich-checksum': sha1 }, body: f });
    if (!r.id) throw new ImmichError('Immich hat keine Kennung für das Bild geliefert.', 502);
    return { id: r.id, duplikat: r.status === 'duplicate' };
  }

  /** Album mit diesem Namen suchen, sonst anlegen */
  async album(name: string): Promise<string> {
    const alle = await this.json<{ id: string; albumName: string }[]>('/albums');
    const a = alle.find((x) => x.albumName === name);
    if (a) return a.id;
    return this.albumAnlegen(name);
  }
  /** neues Album anlegen – auch wenn es den Namen schon gibt */
  async albumAnlegen(name: string): Promise<string> {
    return (await this.post<{ id: string }>('/albums', { albumName: name })).id;
  }
  /** Bilder aus dem Album nehmen, die Bilder selbst bleiben in Immich */
  async ausAlbum(albumId: string, ids: string[]): Promise<void> {
    const r = await this.post<{ id: string; success: boolean; error?: string }[]>(`/albums/${encodeURIComponent(albumId)}/assets`, { ids }, 'DELETE');
    // Immich meldet je Bild; „nicht im Album“ ist kein Fehler, alles andere hieße: das Bild ist noch zu sehen
    const f = r.find((x) => !x.success && x.error !== 'not_found');
    if (f) throw new ImmichError(`Immich hat das Bild nicht aus dem Album genommen (${f.error ?? 'unbekannter Grund'}).`, 502);
  }
  /** Alben, in denen ein Bild liegt */
  async albenMit(assetId: string): Promise<string[]> {
    return (await this.json<{ id: string }[]>(`/albums?assetId=${encodeURIComponent(assetId)}`)).map((a) => a.id);
  }
  /** Bilder in den Papierkorb legen; Immich leert ihn selbst (Standard nach 30 Tagen) */
  async inPapierkorb(ids: string[]): Promise<void> {
    await this.ruf('/assets', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, force: false }) });
  }

  // Schlagwörter (Rechte tag.create, tag.asset); „Oberbegriff/Unterbegriff“ legt Immich als Baum an
  async schlagwort(name: string): Promise<string> {
    const l = await this.post<{ id: string; value?: string }[]>('/tags', { tags: [name] }, 'PUT');
    const t = l.find((x) => x.value === name) ?? l[l.length - 1];
    if (!t) throw new ImmichError('Immich hat das Schlagwort nicht angelegt.', 502);
    return t.id;
  }
  /** Schlagwort an Bilder setzen bzw. von Bildern nehmen; fehlende Bilder meldet Immich je Bild (kein Fehler) */
  async schlagwortBilder(tagId: string, ids: string[], setzen: boolean): Promise<void> {
    for (let i = 0; i < ids.length; i += 500) await this.post(`/tags/${encodeURIComponent(tagId)}/assets`, { ids: ids.slice(i, i + 500) }, setzen ? 'PUT' : 'DELETE');
  }

  /** Beschreibung eintragen, wenn das Bild noch keine hat */
  async beschreibungErgaenzen(id: string, text: string): Promise<void> {
    const a = await this.json<{ exifInfo?: { description?: string | null } }>(`/assets/${encodeURIComponent(id)}`);
    if (!a.exifInfo?.description?.trim()) await this.post(`/assets/${encodeURIComponent(id)}`, { description: text }, 'PUT');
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
  async info(id: string): Promise<{ dateiname: string; art: string; datum: string | null; beschreibung: string }> {
    const a = await this.json<{ originalFileName?: string; type?: string; fileCreatedAt?: string; exifInfo?: { description?: string | null } }>(`/assets/${encodeURIComponent(id)}`);
    return { dateiname: a.originalFileName ?? '', art: a.type ?? '', datum: a.fileCreatedAt ?? null, beschreibung: a.exifInfo?.description?.trim() ?? '' };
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
