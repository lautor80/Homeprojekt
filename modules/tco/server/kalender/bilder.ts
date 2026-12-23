/**
 * Vereinskalender: Bilder zu einer Veranstaltung (23.12.2026, docs/tco/vereinskalender.md).
 *
 *  - Die Bilder liegen in der Immich-Instanz des Vereins (Administration → Schnittstellen → Immich), je Veranstaltung in einem
 *    eigenen Album („2026-07-04 Sommerfest“). Das Portal speichert nur die Kennungen, nie das Bild.
 *  - In Immich lädt immer das Portal hoch (Benutzer des API-Schlüssels). Wer das Bild im Portal eingespielt hat, steht im Bild
 *    selbst: als Beschreibung und Urheber (XMP-Begleitdatei, die Immich mit dem Bild übernimmt) und in tco.kal_bilder.
 *  - Angezeigt werden Miniatur und Vorschau über das Portal (ohne Kamera- und Ortsdaten); niemand braucht einen Immich-Zugang.
 *  - Entfernen nimmt das Bild aus dem Album und aus dem Portal; die Datei bleibt in Immich.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { ImmichError, type Immich } from '../../../../server/src/lib/immich.js';
import { typAusInhalt } from '../../../../server/src/lib/dateityp.js';
import { tcoSchnittstelle } from '../hinweise.js';
import { IMMICH_NAME, immichLesen, V_IMMICH } from '../immich.js';
import { DB, type Db } from '../verein.js';
import type { Event } from './logik.js';

/** größtes Bild; als Base64 im Aufruf ein Drittel größer (BILD_BODY) */
export const BILD_MAX = 50 * 1024 * 1024;
export const BILD_BODY = 70 * 1024 * 1024;

type Termin = Pick<Event, 'id' | 'titel' | 'beginn'>;
export interface Bild { id: number; dateiname: string; groesse: number | null; von: string; am: string; entfernen: boolean }
export interface Hochlader { id: string | null; name: string; adrnr: string | null }

const HEIC = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);
/** Bildtyp am Inhalt erkennen (JPEG, PNG, WebP, GIF, HEIC vom iPhone, AVIF); null = kein Bild */
export function bildTyp(b: Buffer): string | null {
  const t = typAusInhalt(b);
  if (t) return /^image\/(jpeg|png|webp|gif)$/.test(t) ? t : null;
  if (b.length < 12 || b.toString('latin1', 4, 8) !== 'ftyp') return null;
  const marke = b.toString('latin1', 8, 12);
  return HEIC.has(marke) ? 'image/heic' : marke === 'avif' ? 'image/avif' : null;
}

const tagIso = (beginn: string) => new Date(beginn).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
/** Name des Albums: Datum voran, damit die Alben in Immich nach Datum stehen */
export const albumName = (e: Pick<Termin, 'titel' | 'beginn'>) => `${tagIso(e.beginn)} ${e.titel}`;
/** Beschreibung, die Immich am Bild zeigt */
export const bildBeschreibung = (e: Pick<Termin, 'titel' | 'beginn'>, von: string) =>
  `Hochgeladen von ${von} über das Vereinsportal – ${e.titel}, ${tagIso(e.beginn).split('-').reverse().join('.')}`;

export async function zugang(): Promise<Immich> {
  const i = await immichLesen();
  if (!i) throw new BusinessError('Immich ist nicht eingerichtet (Administration → Schnittstellen → Immich).');
  return i.immich;
}
/** Fehler von Immich als verständliche Meldung (kein 500) */
export async function mitImmich<T>(tun: () => Promise<T>): Promise<T> {
  try { return await tun(); } catch (e) {
    if (e instanceof ImmichError) throw new BusinessError(e.message, e.status === 404 ? 404 : 502);
    throw e;
  }
}

export async function bilderLesen(db: Db, eventId: number, ich: { id: string | null; pflege: boolean }) {
  const rows = await db`select id, dateiname, groesse, von, am, benutzer_id from tco.kal_bilder where event_id = ${eventId} order by id`;
  return {
    eingerichtet: !!(await immichLesen()),
    bilder: rows.map((r): Bild => ({
      id: Number(r.id), dateiname: r.dateiname as string, groesse: r.groesse == null ? null : Number(r.groesse), von: r.von as string,
      am: new Date(r.am as string).toISOString(), entfernen: ich.pflege || (!!ich.id && r.benutzer_id === ich.id),
    })),
  };
}

/** je Veranstaltung nacheinander: zwei gleichzeitige erste Bilder legen sonst zwei Alben an */
const ketten = new Map<number, Promise<unknown>>();
function nacheinander<T>(eventId: number, tun: () => Promise<T>): Promise<T> {
  const p = (ketten.get(eventId) ?? Promise.resolve()).then(tun, tun);
  const ende = p.catch(() => undefined).then(() => { if (ketten.get(eventId) === ende) ketten.delete(eventId); });
  ketten.set(eventId, ende);
  return p;
}

/** Bild ins Album der Veranstaltung legen; das Album entsteht mit dem ersten Bild und neu, wenn es in Immich gelöscht wurde */
async function insEventAlbum(immich: Immich, e: Termin, bildId: string, merken: (album: string) => Promise<unknown>) {
  const [r] = await DB`select immich_album from tco.kal_events where id = ${e.id}`;
  const da = (r?.immich_album as string | null) ?? null;
  if (da) {
    try { return await immich.insAlbum(da, [bildId]); } catch (f) {
      if (!(f instanceof ImmichError) || ![400, 403, 404].includes(f.status)) throw f;
      if ((await immich.alben()).some((a) => a.id === da)) throw f;
    }
  }
  const neu = await immich.albumAnlegen(albumName(e));
  await merken(neu);
  await immich.insAlbum(neu, [bildId]);
}

/**
 * Ein Bild nach Immich geben. `merken` und `sichern` schreiben in die Datenbank (mit Änderungsbeleg des Benutzers).
 * Rückgabe neu = false: genau dieses Bild gibt es bei der Veranstaltung schon.
 */
export async function bildHochladen(e: Termin, datei: { name: string; inhalt: Buffer }, von: Hochlader, db: {
  merken: (album: string) => Promise<unknown>;
  sichern: (b: { immich_id: string; dateiname: string; groesse: number }) => Promise<boolean>;
}): Promise<{ neu: boolean }> {
  const { name, inhalt } = datei;
  const mime = bildTyp(inhalt);
  if (!mime) throw new BusinessError(`„${name}“ ist kein Bild (erlaubt: JPEG, PNG, WebP, GIF, HEIC, AVIF).`);
  if (inhalt.length > BILD_MAX) throw new BusinessError(`„${name}“ ist zu groß (höchstens ${BILD_MAX / 1024 / 1024} MB).`);
  const immich = await zugang();
  const beschreibung = bildBeschreibung(e, von.name);
  // Aufnahmedatum liest Immich aus dem Bild; fehlt es dort (z. B. WhatsApp), zählt der Tag der Veranstaltung
  const datum = new Date(Math.min(Date.now(), new Date(e.beginn).getTime()));
  return mitImmich(() => nacheinander(e.id, () => tcoSchnittstelle(V_IMMICH, IMMICH_NAME, async () => {
    const b = await immich.hochladen(inhalt, name, mime, datum, { beschreibung, urheber: von.name });
    // schon in Immich vorhanden: die Begleitdatei gilt dann nicht – Beschreibung nachtragen, eine vorhandene bleibt stehen
    if (b.duplikat) await immich.beschreibungErgaenzen(b.id, beschreibung).catch((f) => { if (!(f instanceof ImmichError)) throw f; });
    await insEventAlbum(immich, e, b.id, db.merken);
    return { neu: await db.sichern({ immich_id: b.id, dateiname: name, groesse: inhalt.length }) };
  })));
}

export interface BilderTermin { id: number; titel: string; beginn: string; abgesagt: boolean; bilder: number }
/** Anzahl der Bilder zu den Veranstaltungen (App „Bilder hochladen“) */
export async function mitBildzahl(db: Db, events: Pick<Event, 'id' | 'titel' | 'beginn' | 'abgesagt'>[]): Promise<BilderTermin[]> {
  const n = new Map((await db`select event_id, count(*)::int as n from tco.kal_bilder where event_id = any(${events.map((e) => e.id)}::int[]) group by event_id`)
    .map((r) => [Number(r.event_id), Number(r.n)]));
  return events.map((e) => ({ id: e.id, titel: e.titel, beginn: e.beginn, abgesagt: e.abgesagt, bilder: n.get(e.id) ?? 0 }));
}

async function bildZeile(db: Db, eventId: number, bildId: number) {
  const [r] = await db`select b.immich_id, b.dateiname, b.benutzer_id, e.immich_album from tco.kal_bilder b join tco.kal_events e on e.id = b.event_id
                        where b.id = ${bildId} and b.event_id = ${eventId}`;
  if (!r) throw new BusinessError('Bild nicht gefunden.', 404);
  return { immich_id: r.immich_id as string, dateiname: r.dateiname as string, benutzer_id: (r.benutzer_id as string | null) ?? null, album: (r.immich_album as string | null) ?? null };
}

/** Miniatur bzw. verkleinerte Vorschau; direkt nach dem Hochladen rechnet Immich sie noch */
export async function bildAnsicht(db: Db, eventId: number, bildId: number, art: 'miniatur' | 'vorschau') {
  const z = await bildZeile(db, eventId, bildId);
  const immich = await zugang();
  let b: { inhalt: Buffer; mime: string };
  try { b = await immich[art](z.immich_id); } catch (e) {
    if (e instanceof ImmichError && [400, 404].includes(e.status)) throw new BusinessError('Immich bereitet das Bild noch auf oder hat es nicht mehr. Bitte versuch es gleich noch einmal.', 404);
    if (e instanceof ImmichError) throw new BusinessError(e.message, 502);
    throw e;
  }
  if (!/^image\/(jpeg|webp|png)$/.test(b.mime)) throw new BusinessError('Immich hat kein Bild geliefert.', 502);
  return b;
}

/** Bild aus dem Album der Veranstaltung nehmen (die Datei bleibt in Immich); löschen der Zeile macht der Aufrufer */
export async function bildAusAlbum(db: Db, eventId: number, bildId: number, ich: { id: string | null; pflege: boolean }): Promise<string> {
  const z = await bildZeile(db, eventId, bildId);
  if (!ich.pflege && !(ich.id && z.benutzer_id === ich.id)) throw new BusinessError('Entfernen kann das Bild nur, wer es hochgeladen hat, oder die Organisatoren.', 403);
  if (z.album) {
    const immich = await zugang();
    const album = z.album;
    await mitImmich(async () => {
      try { await immich.ausAlbum(album, [z.immich_id]); } catch (e) {
        // Album in Immich gelöscht: dann ist nichts herauszunehmen
        if (!(e instanceof ImmichError) || ![400, 403, 404].includes(e.status) || (await immich.alben()).some((a) => a.id === album)) throw e;
      }
    });
  }
  return z.dateiname;
}
