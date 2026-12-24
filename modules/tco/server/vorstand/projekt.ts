/**
 * Projekt im Vorstand (Issue 692): Ein Projekt aus der App Projekte (tco.hh_projekt) hängt am Thema des Themenparkplatzes
 * und gilt damit auch für den Tagesordnungspunkt dieses Themas. Ein Projekt kann mehrere Themen bedienen (z. B. dieselbe
 * Sanierung in zwei Jahren). Aufgaben erben beim Anlegen das Projekt ihres Themas und können es ändern; ändert sich das
 * Projekt des Themas, ziehen die Aufgaben mit, die noch das alte (geerbte) Projekt hatten.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { vorgaengeUmziehen } from '../projekte/umzug.js';
import type { Db } from '../verein.js';
import { systemEintrag, type Wer } from './anmerkungen.js';
import { themaFuerTop } from './schritte.js';
import { PJ_KOSTEN_SQL, projektAus, projektText, type ProjektKurz } from './projekt-typ.js';

export { projektAus, projektText, type ProjektKurz };


/** Projekte zur Auswahl: alle außer abgelehnten und abgeschlossenen – ein schon gewähltes bleibt dabei */
export async function projekteZurWahl(db: Db, auchId: number | null = null): Promise<ProjektKurz[]> {
  const r = await db`
    select pj.id as pj_id, pj.projektnr as pj_nr, pj.bezeichnung as pj_bez, pj.status as pj_status, ${db.unsafe(PJ_KOSTEN_SQL('pj'))} as pj_kosten from tco.hh_projekt pj
     where status not in ('ABGELEHNT', 'ABGESCHLOSSEN') or id = ${auchId}
     order by beginn desc, bezeichnung`;
  return r.map((x) => projektAus(x)!);
}

export async function projektPruefen(tx: Db, id: number | null | undefined): Promise<ProjektKurz | null> {
  if (id == null) return null;
  const [r] = await tx`select id as pj_id, projektnr as pj_nr, bezeichnung as pj_bez, status as pj_status from tco.hh_projekt where id = ${id}`;
  if (!r) throw new BusinessError('Das Projekt gibt es nicht (mehr).', 404);
  return projektAus(r);
}

/**
 * Projekt eines Themas setzen (null = lösen). Aufgaben des Themas mit dem bisherigen Projekt (oder ohne) ziehen mit, eigens
 * anders gesetzte bleiben. Steht im Verlauf des Themas. Rückgabe: geändert ja/nein.
 */
export async function themaProjektSetzen(tx: Db, themaId: number, projektId: number | null, wer: Wer): Promise<boolean> {
  const [t] = await tx`select projekt_id from tco.vs_themen where id = ${themaId} for update`;
  if (!t) throw new BusinessError('Das Thema gibt es nicht (mehr).', 404);
  const alt = t.projekt_id == null ? null : Number(t.projekt_id);
  if (alt === projektId) return false;
  const neu = await projektPruefen(tx, projektId);
  await tx`update tco.vs_themen set projekt_id = ${projektId}, geaendert_am = now(), geaendert_von = ${wer.name} where id = ${themaId}`;
  const mit = await tx`update tco.vs_schritte set projekt_id = ${projektId} where thema_id = ${themaId} and projekt_id is not distinct from ${alt} returning id`;
  await vorgaengeUmziehen(tx, mit.map((s) => Number(s.id)), projektId);
  await systemEintrag(tx, themaId, neu ? `Projekt „${projektText(neu)}“ zugeordnet` : 'Projekt gelöst', wer);
  return true;
}

/** Projekt am Tagesordnungspunkt = am Thema des Punkts (fehlt es, wird es wie bei der ersten Aufgabe angelegt) */
export async function topProjektSetzen(tx: Db, topId: number, projektId: number | null, wer: Wer): Promise<{ thema_id: number }> {
  if (projektId == null) {
    const [t] = await tx`select id from tco.vs_themen where top_id = ${topId}`;
    if (!t) return { thema_id: 0 };
    await themaProjektSetzen(tx, Number(t.id), null, wer);
    return { thema_id: Number(t.id) };
  }
  const { thema_id } = await themaFuerTop(tx, topId, wer);
  await themaProjektSetzen(tx, thema_id, projektId, wer);
  return { thema_id };
}
