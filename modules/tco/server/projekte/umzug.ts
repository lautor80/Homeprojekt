/**
 * Aufgabe (= Vorgang, Issue 692) wechselt das Projekt: geplante Arbeit, Material und gemeldete Stunden ziehen mit, denn sie
 * gehören zur Aufgabe. Ein abgeschlossenes Projekt bleibt, wie es ist – weder kommt etwas dazu noch geht etwas weg. Bleibt
 * etwas beim bisherigen Projekt (Projekt gelöst oder abgeschlossen), steht es dort ohne Vorgang.
 */
import type { Db } from '../verein.js';

const TABELLEN = ['tco.hh_projekt_arbeit', 'tco.hh_projekt_material', 'tco.hh_projekt_zeit'];

/** Aufrufen, nachdem projekt_id der Aufgaben auf neu gesetzt ist */
export async function vorgaengeUmziehen(tx: Db, schritte: number[], neu: number | null): Promise<void> {
  if (!schritte.length) return;
  for (const t of TABELLEN) {
    const tab = tx.unsafe(t);
    if (neu !== null) {
      await tx`update ${tab} x set projekt_id = ${neu} from tco.hh_projekt alt, tco.hh_projekt ziel
                where x.vorgang_id = any(${schritte}) and x.projekt_id <> ${neu} and alt.id = x.projekt_id and ziel.id = ${neu}
                  and alt.status <> 'ABGESCHLOSSEN' and ziel.status <> 'ABGESCHLOSSEN'`;
    }
    await tx`update ${tab} set vorgang_id = null where vorgang_id = any(${schritte}) and projekt_id is distinct from ${neu}::int`;
  }
  // Abhängigkeiten nur innerhalb eines Projekts; ziehen beide Aufgaben um, bleiben sie erhalten
  await tx`delete from tco.vs_schritte_vor v using tco.vs_schritte s, tco.vs_schritte w
            where s.id = v.schritt_id and w.id = v.vorgaenger_id and (s.id = any(${schritte}) or w.id = any(${schritte}))
              and s.projekt_id is distinct from w.projekt_id`;
  await tx`update tco.vs_schritte set projekt_pos = null where id = any(${schritte})`;
}
