import { buchungssperreLesen } from '../mahnung/lauf.js';
import { sperrText, sperrTextZahler } from '../mahnung/logik.js';
import type { Db } from '../verein.js';
import { zahlerVon, type Ich } from './logik.js';

/**
 * Buchungssperre aus dem Mahnwesen: Wer (bzw. für wen gebucht wird) angemahnte Rechnungen ab der Stufe mit dem Kennzeichen
 * „Buchungssperre“ offen hat, bucht keine neuen Hallenstunden – Freiplätze, Ändern und Stornieren bleiben möglich.
 * Dasselbe gilt, wenn der abweichende Zahler (Rechnungsempfänger) der Person gesperrt ist, für die gebucht wird.
 * platzId = null: Hallenbuchung ohne bestimmten Platz (Abo-Bewerbung). Ergebnis: Meldung bzw. null = darf buchen.
 */
export async function hallenSperre(db: Db, i: Ich, platzId: number | null, fuer?: string | null): Promise<string | null> {
  if (platzId !== null) {
    const [pl] = await db`select art from tco.plaetze where id = ${platzId}`;
    if (pl?.art !== 'HALLE') return null;
  }
  const eigen = sperrText(await buchungssperreLesen(db, [i.adrnr, fuer ?? '']));
  if (eigen) return eigen;
  // Die Rechnung geht an den abweichenden Zahler der Person, für die gebucht wird: Ist er gesperrt, wird auch auf seine
  // Rechnung nicht mehr gebucht (sonst buchen Partner und Kinder eines gesperrten Zahlers weiter)
  const zahler = await zahlerVon(db, fuer || i.adrnr);
  if (zahler && (await buchungssperreLesen(db, [zahler.adrnr])).length) return sperrTextZahler(zahler.name);
  return null;
}
