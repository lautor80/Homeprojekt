import type { FastifyRequest } from 'fastify';
import { sql } from '../../../server/src/db.js';
import { BusinessError } from '../../../server/src/errors.js';
import { haeuserLesen, type Haus } from './daten.js';
import { bereichVon } from './zugriff.js';

/**
 * Gewähltes Haus einer Anfrage (20.12.2026): Die Oberfläche schickt es je Browser-Tab im Kopf `x-miete-haus` mit
 * (Links zum Öffnen in neuem Tab als `?haus=`; steht es in der Adresse, gilt es vor dem Kopf – so sichert die Übersicht
 * Zählerstände mehrerer Häuser auf einmal). Ohne Angabe gilt das erste Haus – so bleibt alles wie bisher, solange es
 * nur ein Haus gibt. Ein angegebenes, nicht (mehr) vorhandenes Haus ist ein Fehler statt eines stillen Wechsels, damit nichts
 * im falschen Haus landet.
 */
export const HAUS_KOPF = 'x-miete-haus';

export async function hausVon(req: FastifyRequest): Promise<Haus> {
  const kopf = req.headers[HAUS_KOPF];
  const roh = (req.query as Record<string, unknown> | undefined)?.haus || (Array.isArray(kopf) ? kopf[0] : kopf);
  const hs = await haeuserFuer(req);
  if (!hs.length) throw await bereichVon(req) ? new BusinessError('Du siehst hier nichts: Dein Zugang ist beendet, oder du bist noch keinem Mietverhältnis zugeordnet. Bei Fragen wende dich an deinen Vermieter.', 403) : new BusinessError('Es ist noch kein Haus angelegt.');
  if (roh === undefined || roh === null || roh === '') return hs[0];
  const h = hs.find((x) => x.id === Number(roh));
  if (!h) throw new BusinessError('Das gewählte Haus gibt es nicht mehr – bitte die Seite neu laden.', 404);
  return h;
}

/** Häuser, auf die der Benutzer zugreifen darf (miete.zugriff; ohne Eintrag alle) */
export async function haeuserFuer(req: FastifyRequest): Promise<Haus[]> {
  const [hs, b] = await Promise.all([haeuserLesen(), bereichVon(req)]);
  return b ? hs.filter((h) => b.has(h.id)) : hs;
}

/** id des gewählten Hauses */
export const hausId = async (req: FastifyRequest) => (await hausVon(req)).id;

type Tabelle = 'einheiten' | 'zaehler' | 'kostenarten' | 'dauerkosten';
const TEXT: Record<Tabelle, string> = { einheiten: 'Die Wohnung', zaehler: 'Der Zähler', kostenarten: 'Die Kostenart', dauerkosten: 'Der Eintrag „Wiederkehrende Kosten“' };

/** Verweise (Wohnung, Zähler, Kostenart) müssen zum selben Haus gehören – nie über Hausgrenzen verknüpfen */
export async function imHaus(tabelle: Tabelle, id: number | null | undefined, o: number): Promise<void> {
  if (id == null) return;
  const [r] = await sql`select objekt_id from ${sql('miete.' + tabelle)} where id = ${id}`;
  if (!r) throw new BusinessError(`${TEXT[tabelle]} wurde nicht gefunden.`, 404);
  if (r.objekt_id !== o) throw new BusinessError(`${TEXT[tabelle]} gehört zu einem anderen Haus.`);
}

/** Haus eines Mietverhältnisses */
export async function vertragHaus(id: number): Promise<number> {
  const [r] = await sql`select e.objekt_id from miete.vertraege v join miete.einheiten e on e.id = v.einheit_id where v.id = ${id}`;
  if (!r) throw new BusinessError('Mietverhältnis nicht gefunden.', 404);
  return r.objekt_id as number;
}

/** Mietverhältnis im gewählten Haus (über die Wohnung) */
export async function vertragImHaus(id: number, o: number): Promise<void> {
  if (await vertragHaus(id) !== o) throw new BusinessError('Das Mietverhältnis gehört zu einem anderen Haus.');
}

/** Ein selbst bewohntes Haus hat keine Mieter, Mieteingänge und Nebenkostenabrechnung */
export function nurVermietet(h: Haus, was: string): void {
  if (h.nutzung !== 'vermietet') throw new BusinessError(`„${h.bezeichnung}“ ist selbst bewohnt – ${was} gibt es nur für vermietete Häuser.`);
}
