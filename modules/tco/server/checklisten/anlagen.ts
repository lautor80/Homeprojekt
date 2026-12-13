/**
 * Dokumente und Links an Checklisten und Checklistenpunkten (Issue 713).
 *
 * Wie überall im Portal: Die Datei liegt in Paperless, das Portal speichert nur die Verknüpfung. Ablage, Wiederholung und
 * Öffnen übernimmt die gemeinsame Ablage der Vorstands-App (vorstand/anlagen-ablage.ts, Tabelle cl_anlagen).
 * Beim Übernehmen eines Punkts als Aufgabe gehen die Verknüpfungen mit (anlagenZurAufgabe) – die Datei wird nicht kopiert.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { linkPruefen } from '../vorstand/format.js';

/** je Datei */
export const CL_ANLAGE_MAX = 15 * 1024 * 1024;
/** Anlagen je Checkliste (alle Punkte zusammen) */
export const CL_ANLAGEN_ANZAHL = 200;

export type AnlageEingabe = { dateiname: string; mime: string; inhalt: Buffer } | { url: string; bezeichnung?: string | null };

async function ziel(tx: Db, checkliste: number, schritt: number | null) {
  const [c] = await tx`select id, (select count(*) from tco.cl_anlagen a where a.checkliste_id = c.id)::int as n from tco.cl_checklisten c where id = ${checkliste} for update`;
  if (!c) throw new BusinessError('Checkliste nicht gefunden.', 404);
  if (schritt !== null) {
    const [s] = await tx`select 1 from tco.cl_schritte where id = ${schritt} and checkliste_id = ${checkliste}`;
    if (!s) throw new BusinessError('Der Punkt gehört nicht zu dieser Checkliste.');
  }
  if (Number(c.n) >= CL_ANLAGEN_ANZAHL) throw new BusinessError(`Höchstens ${CL_ANLAGEN_ANZAHL} Dokumente und Links je Checkliste.`);
}

/** Dokument oder Link an die Checkliste (schritt = null) oder an einen Punkt hängen; Rückgabe: Bezeichnung */
export async function anlageAnlegen(tx: Db, checkliste: number, schritt: number | null, a: AnlageEingabe, wer: string): Promise<string> {
  await ziel(tx, checkliste, schritt);
  let name: string;
  if ('url' in a) {
    const url = linkPruefen(a.url);
    if (!url) throw new BusinessError('Bitte eine vollständige Web-Adresse angeben, z. B. https://www.tc-oberthal.de/…');
    name = (a.bezeichnung ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || new URL(url).hostname.replace(/^www\./, '');
    await tx`insert into tco.cl_anlagen (checkliste_id, schritt_id, dateiname, mime, groesse, url, erstellt_von) values (${checkliste}, ${schritt}, ${name}, 'text/uri-list', 0, ${url}, ${wer})`;
  } else {
    if (!a.inhalt.length) throw new BusinessError(`„${a.dateiname}“ ist leer.`);
    if (a.inhalt.length > CL_ANLAGE_MAX) throw new BusinessError(`„${a.dateiname}“ ist zu groß (höchstens ${CL_ANLAGE_MAX / 1024 / 1024} MB je Datei).`);
    name = a.dateiname.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 200);
    await tx`insert into tco.cl_anlagen (checkliste_id, schritt_id, dateiname, mime, groesse, inhalt, erstellt_von) values (${checkliste}, ${schritt}, ${name}, ${a.mime}, ${a.inhalt.length}, ${a.inhalt}, ${wer})`;
  }
  await tx`update tco.cl_checklisten set geaendert_am = now(), geaendert_von = ${wer} where id = ${checkliste}`;
  return name;
}

/** Löschen löst nur die Verknüpfung – das Dokument bleibt in Paperless */
export async function anlageLoeschen(tx: Db, id: number, wer: string) {
  const [a] = await tx`delete from tco.cl_anlagen where id = ${id} returning checkliste_id`;
  if (!a) throw new BusinessError('Das Dokument gibt es nicht (mehr).', 404);
  await tx`update tco.cl_checklisten set geaendert_am = now(), geaendert_von = ${wer} where id = ${a.checkliste_id}`;
}

/**
 * Verknüpfungen eines Punkts (schritt) bzw. der ganzen Checkliste (schritt = null) an eine Aufgabe (vsSchritt) bzw. ein
 * Thema (vsSchritt = null) übernehmen: Link, Paperless-Dokument oder – solange die Ablage noch läuft – die Datei selbst
 * (die Ablage findet sie über die Prüfsumme wieder und legt sie nicht doppelt ab). Rückgabe: Anzahl.
 */
export async function anlagenZurAufgabe(tx: Db, checkliste: number, schritt: number | null, themaId: number, vsSchritt: number | null, wer: string): Promise<number> {
  const r = await tx`
    insert into tco.vs_themen_anlagen (thema_id, schritt_id, dateiname, mime, groesse, inhalt, url, paperless_id, erstellt_von)
    select ${themaId}, ${vsSchritt}, a.dateiname, a.mime, a.groesse, a.inhalt, a.url, a.paperless_id, ${wer}
      from tco.cl_anlagen a
     where a.checkliste_id = ${checkliste} and a.schritt_id is not distinct from ${schritt}
     order by a.id
    returning id`;
  return r.length;
}
