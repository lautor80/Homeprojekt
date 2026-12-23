/**
 * Immich des Vereins (Administration → Schnittstellen → Immich): Ablage der Bilder, die in Folien der Vorstandssitzungen
 * hochgeladen werden, und der Bilder zu Veranstaltungen im Vereinskalender (kalender/bilder.ts, je Veranstaltung ein Album; Bilder einer Person finden und unkenntlich machen: kalender/bilder-person.ts). Zugang in core.verbindungen (Adresse, API-Schlüssel, Album). Ohne Zugang bleiben die Bilder im Portal.
 */
import { BusinessError } from '../../../server/src/errors.js';
import { Immich, immichKonfiguriert } from '../../../server/src/lib/immich.js';
import { verbindungLesen, type Verbindung, type VerbindungDef } from '../../../server/src/lib/verbindungen.js';

export const V_IMMICH = 'tco.immich';
export const IMMICH_NAME = 'Immich (Bilder)';
/** Album, in das neue Bilder kommen, wenn keins eingetragen ist */
export const IMMICH_ALBUM = 'Vereinsportal';

const zugang = (v: Verbindung) => ({ url: v.url, key: v.geheimnis });
export const immichAlbum = (v: Verbindung) => String(v.einstellungen.album ?? '').trim() || IMMICH_ALBUM;

/**
 * Kennung eines in Immich ausgewählten (nicht vom Portal hochgeladenen) Fotos: „vorschau:<Kennung>“. Das Portal holt dann
 * die verkleinerte Fassung (JPEG, ohne Kamera- und Ortsdaten) statt des Originals – Handyfotos (HEIC) passen so in eine
 * Folie, die Datei bleibt klein. Ohne Vorsatz: vom Portal abgelegtes Bild, es gilt das Original.
 */
export const IMMICH_VORSCHAU = 'vorschau:';
/** Bild zu einer gespeicherten Kennung (immich_id) laden */
export async function immichBild(immich: Immich, kennung: string): Promise<Buffer> {
  return kennung.startsWith(IMMICH_VORSCHAU) ? (await immich.vorschau(kennung.slice(IMMICH_VORSCHAU.length))).inhalt : immich.original(kennung);
}

/** Immich-Client des Vereins oder null, wenn nichts eingerichtet ist */
export async function immichLesen(): Promise<{ immich: Immich; album: string; gesichter: boolean } | null> {
  const v = await verbindungLesen(V_IMMICH);
  return immichKonfiguriert(zugang(v)) ? { immich: new Immich(zugang(v)), album: immichAlbum(v), gesichter: v.einstellungen.gesichter === 'ja' } : null;
}

export const IMMICH_VERBINDUNG: VerbindungDef = {
  id: V_IMMICH, text: 'Immich (Bilder)', reiter: 'Immich',
  beschreibung: 'Fotoverwaltung des Vereins. Bilder zu Veranstaltungen im Vereinskalender kommen hierher, je Veranstaltung in ein eigenes Album. Bilder, die in einer Folie der Vorstandssitzungen hochgeladen werden, legt das Portal hier ab und '
    + 'speichert selbst nur die Verknüpfung. Ohne Eintrag bleiben die Folienbilder im Portal und der Kalender nimmt keine Bilder an. Am besten legst du in Immich einen eigenen Benutzer „Vereinsportal“ an: er ist dort immer der Hochladende, wer das Bild im Portal eingespielt hat, steht in der Beschreibung des Bildes. Anmeldung mit einem API-Schlüssel aus Immich '
    + '(Kontoeinstellungen → API-Schlüssel; Rechte: asset.upload, asset.read, asset.view, asset.download, asset.update, album.read, album.create, albumAsset.create, albumAsset.delete, user.read; für „Bilder einer Person“ zusätzlich asset.delete, mit Gesichtserkennung person.read und face.read).',
  auth: ['header'],
  header_name: 'x-api-key',
  felder: { url: 'Adresse von Immich (z. B. http://immich-server:2283)', geheimnis: 'API-Schlüssel' },
  zusatz: [{ key: 'album', text: 'Album für Folienbilder (Veranstaltungen haben je ein eigenes)', platzhalter: IMMICH_ALBUM },
    { key: 'gesichter', text: 'Gesichtserkennung von Immich nutzen, um Bilder einer Person zu finden (ja/nein, leer = nein)', platzhalter: 'nein' }],
  einstellungen: (e) => {
    const album = String(e.album ?? '').trim();
    if (album.length > 100) throw new BusinessError('Album: höchstens 100 Zeichen.');
    const g = String(e.gesichter ?? '').trim().toLowerCase();
    if (g && !['ja', 'nein'].includes(g)) throw new BusinessError('Gesichtserkennung: bitte „ja“ oder „nein“ eintragen.');
    return { ...(album ? { album } : {}), ...(g ? { gesichter: g } : {}) };
  },
  pruefen: async (v) => {
    if (!immichKonfiguriert(zugang(v))) return { ok: false, text: 'Adresse und API-Schlüssel fehlen.' };
    const immich = new Immich(zugang(v), 20_000);
    const ich = await immich.ich();
    const album = immichAlbum(v);
    await immich.album(album);
    return { ok: true, text: `Verbunden als ${ich.name || ich.email || 'Benutzer des API-Schlüssels'}; Album „${album}“ ist vorhanden.` };
  },
};
