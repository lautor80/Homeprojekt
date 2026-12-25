import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { belegungLesen, jetzt, plaetzeLesen } from '../platz/logik.js';
import { grenzen, monatsname, namenLesen, zeitenLesen } from './logik.js';
import { trainingsfreiLesen } from '../trainingsplan/logik.js';
import { planLesen } from './plan.js';
import { istJugendtraining, pruefungText, stundenPruefen, type KalenderEintrag } from './pruefung.js';

/**
 * Kalenderprüfung eines Trainers für einen Monat: Trainingszeiten (tco.jrueckm) gegen die Jugendtraining-Belegungen des
 * Buchungskalenders (Buchungen, Abos und feste Belegungen mit „Jugend…“ im Namen); sind im Trainingsplaner Trainer eingeteilt,
 * gelten deren geplante Stunden als Vorgabe (plan.ts). Nur lesend.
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
    von, bis, adrnr, kalender, heute: jetzt().datum, kalenderAb: aktiv[0] ?? null, plan: await planLesen(db, von, bis, plaetze.map((p) => p.id)),
    zeiten: await zeitenLesen(db, monat),
    // trainingsfreie Tage wie in „Meine Trainingszeiten“ aus dem Trainingsplan
    ferien: (await trainingsfreiLesen(db, von, bis)).map((f) => ({ datum: f.datum, ferien: f.art === 'FEIERTAG' ? null : f.text, feiertag: f.art === 'FEIERTAG' ? f.text : null })),
  });
  return { monat, titel: monatsname(monat), adrnr, trainer, ...p, ergebnis: pruefungText(p) };
}
