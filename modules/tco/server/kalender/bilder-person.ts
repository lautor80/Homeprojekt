/**
 * Bilder einer Person finden (24.12.2026, docs/tco/vereinskalender.md): Wer austritt oder seine Einwilligung zurückzieht, will auf
 * Bildern nicht mehr zu sehen sein. Die Organisatoren suchen die Bilder zusammen und machen die Person unkenntlich oder löschen das Bild.
 *
 * Drei Wege, die ohne biometrische Daten auskommen: Veranstaltungen, zu denen die Person zugesagt hat; Bilder, die sie selbst
 * hochgeladen hat; veröffentlichte Beiträge, auf deren Bildern sie markiert ist.
 *
 * Vierter Weg, ab Werk aus (Schnittstelle Immich, Feld „Gesichtserkennung“): Immich erkennt Gesichter, das Portal liest nur das
 * Ergebnis. Die Organisatoren wählen das passende Gesicht von Hand; das Portal speichert keine Verbindung zwischen Gesicht und
 * Mitglied. Immich wertet dabei immer ALLE Gesichter aus, auch von Personen, die nicht zugestimmt haben – deshalb der Schalter.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Immich } from '../../../../server/src/lib/immich.js';
import { tcoSchnittstelle } from '../hinweise.js';
import { IMMICH_NAME, immichLesen, V_IMMICH } from '../immich.js';
import { type Db } from '../verein.js';
import { BILD_MAX, bildTyp, mitImmich, zugang } from './bilder.js';

export interface FundBild { immich_id: string; dateiname: string; datum: string | null; termin: { id: number; titel: string } | null }

/** alle Mitglieder, auch ausgetretene */
export async function personenAuswahl(db: Db) {
  return (await db`select adrnr, trim(concat_ws(' ', vorname, nachname)) as name, austritt::text as austritt, trim(checkbox2) = 'J' as erlaubt
                     from tco.mitglieder where eintritt is not null order by nachname, vorname`)
    .map((r) => ({ adrnr: r.adrnr as string, name: r.name as string, austritt: (r.austritt as string | null) ?? null, erlaubt: !!r.erlaubt }));
}

const bildAus = (r: Record<string, unknown>): FundBild => ({
  immich_id: r.immich_id as string, dateiname: r.dateiname as string, datum: r.beginn ? new Date(r.beginn as string).toISOString() : null, termin: { id: Number(r.event_id), titel: r.titel as string },
});
export async function personLesen(db: Db, adrnr: string) {
  const [p] = await db`select trim(concat_ws(' ', vorname, nachname)) as name from tco.mitglieder where adrnr = ${adrnr}`;
  if (!p) throw new BusinessError('Mitglied nicht gefunden.', 404);
  const dabei = await db`select b.immich_id, b.dateiname, b.event_id, e.titel, e.beginn from tco.kal_bilder b join tco.kal_events e on e.id = b.event_id
                          where exists (select 1 from tco.kal_anmeldungen a where a.event_id = e.id and a.adrnr = ${adrnr} and a.status in ('ZUSAGE', 'ERSATZ'))
                          order by e.beginn desc, b.id`;
  const eigene = await db`select b.immich_id, b.dateiname, b.event_id, e.titel, e.beginn from tco.kal_bilder b join tco.kal_events e on e.id = b.event_id
                           where b.adrnr = ${adrnr} order by e.beginn desc, b.id`;
  const beitraege = await db`select b.id, b.titel, b.status, b.veroeffentlicht_am, count(*)::int as bilder
                               from tco.pub_bild_personen p join tco.pub_bilder i on i.id = p.bild_id join tco.pub_beitraege b on b.id = i.beitrag_id
                              where p.adrnr = ${adrnr} group by b.id order by b.id desc`;
  return {
    name: p.name as string, dabei: dabei.map(bildAus), eigene: eigene.map(bildAus),
    beitraege: beitraege.map((b) => ({ id: Number(b.id), titel: b.titel as string, bilder: Number(b.bilder), veroeffentlicht: !!b.veroeffentlicht_am })),
  };
}

/** nur wenn der Verein die Gesichtserkennung in der Schnittstelle eingeschaltet hat */
export async function nurMitGesichtern<T>(tun: (i: Immich) => Promise<T>): Promise<T> {
  const i = await immichLesen();
  if (!i?.gesichter) throw new BusinessError('Die Suche über Gesichter ist nicht eingeschaltet (Administration → Schnittstellen → Immich).', 403);
  return mitImmich(() => tun(i.immich));
}
export const gesichterLesen = () => nurMitGesichtern((i) => i.gesichter());
export async function gesichtsBilder(db: Db, personId: string): Promise<FundBild[]> {
  const l = await nurMitGesichtern((i) => i.bilderMitGesicht(personId));
  const zu = new Map((await db`select b.immich_id, b.event_id, e.titel from tco.kal_bilder b join tco.kal_events e on e.id = b.event_id where b.immich_id = any(${l.map((x) => x.id)})`)
    .map((r) => [r.immich_id as string, { id: Number(r.event_id), titel: r.titel as string }]));
  return l.map((x) => ({ immich_id: x.id, dateiname: x.dateiname, datum: x.datum, termin: zu.get(x.id) ?? null }));
}

/** zum Bearbeiten das Original, wenn der Browser es zeigen kann (JPEG, PNG, WebP), sonst die Vorschau (HEIC) */
export async function bearbeitungsbild(id: string, art: 'miniatur' | 'bearbeiten'): Promise<{ inhalt: Buffer; mime: string }> {
  const immich = await zugang();
  return mitImmich(async () => {
    if (art === 'miniatur') return immich.miniatur(id);
    const o = await immich.original(id);
    const typ = bildTyp(o);
    return typ && /^image\/(jpeg|png|webp)$/.test(typ) ? { inhalt: o, mime: typ } : immich.vorschau(id);
  });
}

/**
 * Bild durch die bearbeitete Fassung ersetzen: gleiche Alben, gleiches Aufnahmedatum, Beschreibung bleibt mit Zusatz. Erst wenn die
 * neue Fassung in allen Alben liegt und im Portal eingetragen ist, kommt das bisherige Bild in den Papierkorb.
 */
export async function bildErsetzen(id: string, inhalt: Buffer, von: string, eintragen: (neu: string) => Promise<unknown>) {
  const mime = bildTyp(inhalt);
  if (mime !== 'image/jpeg') throw new BusinessError('Die bearbeitete Fassung muss ein JPEG sein.');
  if (inhalt.length > BILD_MAX) throw new BusinessError(`Das Bild ist zu groß (höchstens ${BILD_MAX / 1024 / 1024} MB).`);
  const immich = await zugang();
  return mitImmich(() => tcoSchnittstelle(V_IMMICH, IMMICH_NAME, async () => {
    const alt = await immich.info(id);
    const beschreibung = `${alt.beschreibung ? `${alt.beschreibung} · ` : ''}Person unkenntlich gemacht`;
    const neu = await immich.hochladen(inhalt, `${alt.dateiname.replace(/\.[^.]*$/, '') || 'Bild'}.jpg`, mime, alt.datum ? new Date(alt.datum) : new Date(), { beschreibung, urheber: von });
    if (neu.id === id) throw new BusinessError('Das Bild ist unverändert.');
    for (const a of await immich.albenMit(id)) await immich.insAlbum(a, [neu.id]);
    await eintragen(neu.id);
    await immich.inPapierkorb([id]);
    return { immich_id: neu.id, text: 'Gespeichert. Die bisherige Fassung liegt im Papierkorb von Immich.' };
  }));
}

export async function bildLoeschen(id: string, austragen: () => Promise<unknown>) {
  const immich = await zugang();
  await mitImmich(() => tcoSchnittstelle(V_IMMICH, IMMICH_NAME, () => immich.inPapierkorb([id])));
  await austragen();
  return { text: 'Gelöscht. Das Bild liegt noch im Papierkorb von Immich, bis dieser geleert wird (üblich nach 30 Tagen).' };
}
