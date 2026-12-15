/** Anlagen der Vorstandssitzungen: Dateien und Verknüpfungen (URL) zur Sitzung oder zu einem Tagesordnungspunkt */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { linkPruefen } from './format.js';
import { ANLAGE_MAX, ANLAGEN_SITZUNG_MAX, beruehren, sitzungFuerAenderung } from './logik.js';

/**
 * Datei als Anlage: neuer Inhalt (wird danach nach Paperless gegeben, siehe anlagen-ablage.ts) oder eine schon abgelegte
 * Datei (paperless_id, z. B. beim Einplanen eines Themas) – dann wird nur die Verknüpfung übernommen.
 */
export type AnlageQuelle = { inhalt: Buffer } | { paperless_id: number; groesse: number } | { immich_id: string; groesse: number };
export async function anlageAnlegen(tx: Db, id: number, a: { top_id?: number | null; dateiname: string; mime: string; art?: 'BILD' | null } & AnlageQuelle, wer: string, o: { auchFreigegeben?: boolean } = {}) {
  await sitzungFuerAenderung(tx, id, o);
  if (a.top_id) {
    const [t] = await tx`select 1 from tco.vs_tops where id = ${a.top_id} and sitzung_id = ${id}`;
    if (!t) throw new BusinessError('Der Tagesordnungspunkt gehört nicht zu dieser Sitzung.');
  }
  const groesse = 'inhalt' in a ? a.inhalt.length : a.groesse;
  if (groesse > ANLAGE_MAX) throw new BusinessError(`„${a.dateiname}“ ist zu groß (höchstens ${ANLAGE_MAX / 1024 / 1024} MB je Datei).`);
  const [s] = await tx`select coalesce(sum(groesse), 0)::bigint as g from tco.vs_anlagen where sitzung_id = ${id} and art is distinct from 'PROTOKOLL'`;
  if (Number(s.g) + groesse > ANLAGEN_SITZUNG_MAX) throw new BusinessError(`Die Anlagen dieser Sitzung wären zusammen größer als ${ANLAGEN_SITZUNG_MAX / 1024 / 1024} MB.`);
  const name = a.dateiname.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 200);
  // art BILD: in einer Folie hochgeladenes Bild – Ablage in Immich statt Paperless (anlagen-ablage.ts)
  const [r] = await tx`insert into tco.vs_anlagen (sitzung_id, top_id, dateiname, mime, groesse, inhalt, paperless_id, immich_id, art, erstellt_von)
                       values (${id}, ${a.top_id ?? null}, ${name}, ${a.mime}, ${groesse}, ${'inhalt' in a ? a.inhalt : null},
                               ${'paperless_id' in a ? a.paperless_id : null}, ${'immich_id' in a ? a.immich_id : null}, ${a.art ?? null}, ${wer}) returning id`;
  await beruehren(tx, id, wer);
  return Number(r.id);
}

/** Verknüpfung (URL) als Anlage – zur Sitzung oder zu einem Tagesordnungspunkt; Bezeichnung leer = Rechnername der Adresse */
export async function linkAnlegen(tx: Db, id: number, a: { top_id?: number | null; url: string; bezeichnung?: string | null }, wer: string) {
  await sitzungFuerAenderung(tx, id);
  if (a.top_id) {
    const [t] = await tx`select 1 from tco.vs_tops where id = ${a.top_id} and sitzung_id = ${id}`;
    if (!t) throw new BusinessError('Der Tagesordnungspunkt gehört nicht zu dieser Sitzung.');
  }
  const url = linkPruefen(a.url);
  if (!url) throw new BusinessError('Bitte eine vollständige Web-Adresse angeben, z. B. https://www.tc-oberthal.de/…');
  const name = (a.bezeichnung ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || new URL(url).hostname.replace(/^www\./, '');
  const [r] = await tx`insert into tco.vs_anlagen (sitzung_id, top_id, dateiname, mime, groesse, url, erstellt_von)
                       values (${id}, ${a.top_id ?? null}, ${name}, 'text/uri-list', 0, ${url}, ${wer}) returning id`;
  await beruehren(tx, id, wer);
  return Number(r.id);
}

export async function anlageLoeschen(tx: Db, id: number, aid: number, wer: string) {
  await sitzungFuerAenderung(tx, id);
  const [a] = await tx`select art from tco.vs_anlagen where id = ${aid} and sitzung_id = ${id}`;
  if (!a) throw new BusinessError('Die Anlage gibt es nicht (mehr).', 404);
  if (a.art === 'PROTOKOLL') throw new BusinessError('Die Verknüpfung zum abgelegten Protokoll pflegt die Paperless-Ablage – sie lässt sich nicht löschen.', 409);
  await tx`delete from tco.vs_anlagen where id = ${aid} and sitzung_id = ${id}`;
  await beruehren(tx, id, wer);
}

/**
 * Anlagen von Themen als Anlagen eines Tagesordnungspunkts übernehmen – beim Einplanen eines Themas und beim Übertragen eines
 * Umlaufbeschlusses (TOP „Umlaufbeschlüsse seit der letzten Sitzung“): Dateien in Paperless nur als Verknüpfung (Issue 639),
 * noch nicht abgelegte mit Inhalt (dieselbe Prüfsumme führt zum selben Paperless-Dokument), Links als Link.
 * `nurThema`: ohne die Anlagen der Aufgaben (Schritte) – beim Umlauf gehören nur die Anlagen des Themas zum Beschluss.
 * Ergebnis: Anzahl übernommener Anlagen.
 */
export async function themenAnlagenInTop(tx: Db, sitzungId: number, topId: number, themen: number[], wer: string, o: { nurThema?: boolean } = {}): Promise<number> {
  let n = 0;
  const rows = o.nurThema
    ? await tx`select dateiname, mime, inhalt, url, paperless_id, immich_id, art, groesse from tco.vs_themen_anlagen
                where thema_id = any(${themen}) and schritt_id is null order by array_position(${themen}::int[], thema_id), id`
    : await tx`select dateiname, mime, inhalt, url, paperless_id, immich_id, art, groesse from tco.vs_themen_anlagen
                where thema_id = any(${themen}) order by array_position(${themen}::int[], thema_id), id`;
  for (const a of rows) {
    if (a.url) await linkAnlegen(tx, sitzungId, { top_id: topId, url: a.url as string, bezeichnung: a.dateiname as string }, wer);
    else await anlageAnlegen(tx, sitzungId, { top_id: topId, dateiname: a.dateiname as string, mime: a.mime as string, art: a.art === 'BILD' ? 'BILD' : null,
      ...(a.inhalt ? { inhalt: Buffer.from(a.inhalt as Uint8Array) } : a.immich_id ? { immich_id: a.immich_id as string, groesse: Number(a.groesse) }
        : { paperless_id: Number(a.paperless_id), groesse: Number(a.groesse) }) }, wer);
    n++;
  }
  return n;
}
