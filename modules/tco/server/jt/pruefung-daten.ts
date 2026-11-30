import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { belegungLesen, jetzt, plaetzeLesen } from '../platz/logik.js';
import { ferienLesen, grenzen, monatsname, namenLesen, zeitenLesen } from './logik.js';
import { istJugendtraining, pruefungText, stundenPruefen, type KalenderEintrag } from './pruefung.js';

/**
 * Kalenderprüfung eines Trainers für einen Monat: Trainingszeiten (tco.jrueckm) gegen die Jugendtraining-Belegungen des
 * Buchungskalenders (Buchungen, Abos und feste Belegungen mit „Jugend…“ im Namen). Nur lesend.
 */
export async function pruefungLesen(db: Db, monat: string, adrnr: string) {
  const { von, bis } = grenzen(monat);
  const trainer = (await namenLesen(db, [adrnr])).get(adrnr);
  if (!trainer) throw new BusinessError('Trainer nicht gefunden.');
  // alle Plätze, auch außerhalb ihres Gültigkeitszeitraums: ältere (übernommene) Buchungen sollen mitzählen
  const plaetze = await plaetzeLesen(db);
  const kalender: KalenderEintrag[] = (await belegungLesen(db, plaetze, von, bis))
    .filter((b) => !b.reserviert && istJugendtraining(b.fest ? b.fest.bezeichnung : b.kunde))
    .map((b) => ({ datum: b.datum, platz: b.platz, von: b.von, bis: b.bis, bezeichnung: b.fest?.bezeichnung ?? b.kunde, hinweis: b.text }));
  const aktiv = plaetze.filter((p) => p.aktiv).map((p) => p.gueltig_von).sort();
  const p = stundenPruefen({
    von, bis, adrnr, kalender, heute: jetzt().datum, kalenderAb: aktiv[0] ?? null,
    zeiten: await zeitenLesen(db, monat),
    ferien: (await ferienLesen(db, Number(monat.slice(0, 4)))).filter((f) => f.datum >= von && f.datum <= bis),
  });
  return { monat, titel: monatsname(monat), adrnr, trainer, ...p, ergebnis: pruefungText(p) };
}
