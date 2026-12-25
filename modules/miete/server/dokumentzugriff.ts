import type { FastifyRequest } from 'fastify';
import { sql } from '../../../server/src/db.js';
import { BusinessError } from '../../../server/src/errors.js';
import type { Paperless } from '../../../server/src/lib/paperless.js';
import { beruehrtZeiten, bereichVon, sichtZeiten, vertragSichtbar, type Bereich } from './zugriff.js';

/**
 * Paperless-Dokumente der Vermietung je Haus absichern (22.12.2026, Konzept „Sicherheit und Claude-Zugriff“, Abschnitt 4).
 *
 * Lücke vorher: GET /paperless/:id/datei prüfte nur, ob das Dokument *irgendwo* in der Vermietung verknüpft ist. Ein Benutzer,
 * der auf ein Haus (oder eine Wohnung) beschränkt ist, konnte so über die Dokumentnummer Belege anderer Häuser öffnen.
 *
 * Jetzt:
 *  1. Orte eines Dokuments aus den Verknüpfungen im Portal: laufende Kosten (Haus), Nebenkostenabrechnung (Wohnung des
 *     Mietverhältnisses), Versorgungsvertrag (Zähler → Wohnung oder Haus).
 *  2. Beschränkte Benutzer sehen ein Dokument nur, wenn mindestens ein Ort in ihrem Bereich liegt – mit denselben Regeln wie
 *     die Apps (Kosten nur mit ganzem Haus, Abrechnung nur der eigenen Wohnung, Verträge an Zählern der Wohnung oder des Hauses).
 *     Kein Ort → gesperrt. Abgelehnte Zugriffe stehen im Server-Log.
 *  3. Eine Paperless-Nummer an einer Kostenposition setzen dürfen beschränkte Benutzer nur, wenn das Dokument ausschließlich
 *     in ihrem Bereich verknüpft ist (sonst holten sie sich fremde Belege über eine eigene Kostenposition).
 *  4. Haus-Tag: jede Ablage aus dem Portal setzt in Paperless den Tag mit dem Namen des Hauses (wie der Platzhalter {objekt}
 *     der Ablageregeln); ein Lauf legt fehlende Tags an und zieht sie für alle bisher verknüpften Dokumente nach.
 */

export type Art = 'kosten' | 'abrechnung' | 'versorgung' | 'dauerkosten';
export interface DokOrt { art: Art; objekt_id: number; einheit_id: number | null;
  /** Abrechnung: Mietverhältnis und ob sie schon verschickt ist; Versorgung: Laufzeit des Vertrags */
  vertrag_id?: number | null; versendet?: boolean; von?: string | null; bis?: string | null }

/** Alle Stellen, an denen ein Paperless-Dokument in der Vermietung verknüpft ist */
export async function dokumentOrte(id: number): Promise<DokOrt[]> {
  const rows = await sql`
    select 'kosten' as art, k.objekt_id, null::int as einheit_id, null::int as vertrag_id, true as versendet, null::text as von, null::text as bis from miete.kosten k where k.paperless_id = ${id}
    union all
    select 'abrechnung', e.objekt_id, e.id, v.id, a.versendet_am is not null, null, null from miete.abrechnungen a
      join miete.vertraege v on v.id = a.vertrag_id join miete.einheiten e on e.id = v.einheit_id where a.paperless_id = ${id}
    union all
    select 'versorgung', z.objekt_id, z.einheit_id, null, true, vg.beginn::text, vg.ende::text from miete.versorgung_anlagen va
      join miete.versorgung vg on vg.id = va.versorgung_id join miete.zaehler z on z.id = vg.zaehler_id where va.paperless_id = ${id}
    union all
    select 'dauerkosten', d.objekt_id, null::int, null, true, null, null from miete.dauerkosten_anlagen da join miete.dauerkosten d on d.id = da.dauerkosten_id where da.paperless_id = ${id}`;
  return rows.map((r) => ({ art: r.art as Art, objekt_id: Number(r.objekt_id), einheit_id: r.einheit_id == null ? null : Number(r.einheit_id),
    vertrag_id: r.vertrag_id == null ? null : Number(r.vertrag_id), versendet: !!r.versendet, von: r.von as string | null, bis: r.bis as string | null }));
}

/** Darf ein Benutzer mit diesem Bereich einen Ort sehen? (Regeln wie zugriff.ts) */
export function ortSichtbar(b: Bereich, o: DokOrt): boolean {
  if (!b) return true;
  if (!b.has(o.objekt_id)) return false;
  const w = b.get(o.objekt_id)!;
  if (!w) return true; // ganzes Haus
  if (o.art === 'kosten' || o.art === 'dauerkosten') return false; // laufende Kosten brauchen das ganze Haus
  // Abrechnung: nur das eigene Mietverhältnis und erst, wenn sie verschickt ist
  if (o.art === 'abrechnung') return o.einheit_id != null && o.versendet !== false && (o.vertrag_id == null ? w.has(o.einheit_id) : vertragSichtbar(w, { id: o.vertrag_id, einheit_id: o.einheit_id }));
  // Versorgung: Zähler des Hauses oder der eigenen Wohnung, Vertrag in der Mietzeit
  return (o.einheit_id == null || w.has(o.einheit_id)) && (!o.von || beruehrtZeiten(sichtZeiten(w, o.einheit_id), o.von, o.bis ?? null));
}

/** Sichtbar, wenn mindestens ein Ort im Bereich liegt; ohne Ort nur für unbeschränkte Benutzer */
export const dokumentSichtbar = (b: Bereich, orte: DokOrt[]) => !b || orte.some((o) => ortSichtbar(b, o));

/** Nur im eigenen Bereich verknüpft (für das Setzen einer Paperless-Nummer durch beschränkte Benutzer) */
export const nurImBereich = (b: Bereich, orte: DokOrt[]) => !b || (orte.length > 0 && orte.every((o) => ortSichtbar(b, o)));

/** Abruf prüfen – wirft 403 und schreibt den Versuch ins Log */
export async function dokumentZugriffPruefen(req: FastifyRequest, id: number, orte?: DokOrt[]): Promise<void> {
  const b = await bereichVon(req);
  if (!b) return;
  if (dokumentSichtbar(b, orte ?? await dokumentOrte(id))) return;
  req.log.warn({ miete: { dokument: id, benutzer: req.user?.username } }, 'Vermietung: Zugriff auf Paperless-Dokument eines anderen Hauses abgelehnt');
  throw new BusinessError('Kein Zugriff – das Dokument gehört zu einem anderen Haus oder einer anderen Wohnung.', 403);
}

/** Paperless-Nummer an einer Kostenposition setzen: beschränkte Benutzer nur mit Dokumenten aus dem eigenen Bereich */
export async function paperlessIdSetzenPruefen(req: FastifyRequest, id: number | null, bisher: number | null): Promise<void> {
  if (!id || id === bisher) return;
  const b = await bereichVon(req);
  if (!b) return;
  if (nurImBereich(b, await dokumentOrte(id))) return;
  req.log.warn({ miete: { dokument: id, benutzer: req.user?.username } }, 'Vermietung: Verknüpfen eines fremden Paperless-Dokuments abgelehnt');
  throw new BusinessError(`Paperless-Dokument ${id} kann nicht verknüpft werden – es ist nicht in deinen Häusern bzw. Wohnungen abgelegt.`, 403);
}

/** Name des Haus-Tags in Paperless: die Bezeichnung des Hauses (wie {objekt} in den Ablageregeln) */
export const hausTagName = (bezeichnung: string) => bezeichnung.trim();

/** Haus-Tag an ein Dokument hängen (legt den Tag bei Bedarf an); liefert eine Warnung statt zu scheitern */
export async function hausTagSetzen(pl: Paperless, dokId: number, objektId: number): Promise<string | null> {
  try {
    const [o] = await sql`select bezeichnung from miete.objekt where id = ${objektId}`;
    const name = hausTagName(String(o?.bezeichnung ?? ''));
    if (!name) return 'Haus ohne Bezeichnung – kein Haus-Tag gesetzt.';
    await pl.tagHinzufuegen(dokId, name);
    return null;
  } catch (e) {
    return `Haus-Tag nicht gesetzt: ${(e as Error).message}`;
  }
}

/** Verknüpfte Dokumente je Haus (für den Abgleich der Haus-Tags) */
export async function dokumenteJeHaus(): Promise<{ objekt_id: number; bezeichnung: string; dokumente: number[] }[]> {
  const rows = await sql`
    with d as (
      select objekt_id, paperless_id from miete.kosten where paperless_id is not null
      union select e.objekt_id, a.paperless_id from miete.abrechnungen a
        join miete.vertraege v on v.id = a.vertrag_id join miete.einheiten e on e.id = v.einheit_id where a.paperless_id is not null
      union select z.objekt_id, va.paperless_id from miete.versorgung_anlagen va
        join miete.versorgung vg on vg.id = va.versorgung_id join miete.zaehler z on z.id = vg.zaehler_id where va.paperless_id is not null
      union select dk.objekt_id, da.paperless_id from miete.dauerkosten_anlagen da join miete.dauerkosten dk on dk.id = da.dauerkosten_id where da.paperless_id is not null)
    select o.id as objekt_id, o.bezeichnung, coalesce(array_agg(distinct d.paperless_id) filter (where d.paperless_id is not null), '{}') as dokumente
      from miete.objekt o left join d on d.objekt_id = o.id group by o.id, o.bezeichnung order by o.id`;
  return rows.map((r) => ({ objekt_id: Number(r.objekt_id), bezeichnung: String(r.bezeichnung ?? ''), dokumente: (r.dokumente as number[]).map(Number) }));
}
