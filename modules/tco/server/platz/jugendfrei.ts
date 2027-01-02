import { istJugendtraining } from '../jt/pruefung.js';
import { ART_JUGEND } from '../teilnehmer/logik.js';
import type { Db } from '../verein.js';
import { festeLesen, festeTermine } from './belegungen.js';

/**
 * Kostenfreie Ferienstunde (Torsten, 02.01.2027): Fällt das Jugendtraining wegen der Ferien aus und ist die Halle dafür freigegeben
 * (ferien_frei), kann jeder die Stunde buchen. Alle zahlen den normalen Preis – nur Kinder im Jugendtraining nicht.
 *
 * Kostenfrei ist eine Einzelbuchung, wenn
 *  - sie für ein Kind mit an diesem Tag laufendem Vertrag Jugendtraining (Vertragsart 90) ist und
 *  - sie ganz in den freigegebenen Trainingszeiten des Tages liegt (aneinandergrenzende Trainings zählen zusammen).
 * Sie bekommen dafür eine Rechnung über 0 € mit dem Hinweis auf den Trainingstermin (halle/daten.ts, tco.rgpos.jugendfrei).
 * Sonst gilt der normale Preis, auch für die Stunde, die nur zum Teil hineinreicht.
 */

/** Preisangabe im Buchungsdialog und in der Bestätigung */
export const JUGENDFREI_TEXT = 'Buchung eines Trainingstermins: für Kinder im Jugendtraining 0 € Stundenbeitrag';
/** Hinweis unter der Rechnungsposition */
export const JUGENDFREI_RECHNUNG = 'Buchung eines Trainingstermins (Jugendtraining) in den Ferien – 0 € Stundenbeitrag';

interface Zeit { von: number; bis: number }

/** Nimmt die Person an diesem Tag am Jugendtraining teil? (laufender Vertrag, nicht ausgetreten) */
export async function imJugendtraining(db: Db, adrnr: string, datum: string): Promise<boolean> {
  const [r] = await db`
    select 1 from tco.vertraege v join tco.mitglieder m on m.adrnr = v.adrnr
     where v.adrnr = ${adrnr} and ltrim(trim(v.art), '0') = ${String(ART_JUGEND)}
       and (v.vertragbegin is null or v.vertragbegin <= ${datum}::date) and (v.vertragende is null or v.vertragende >= ${datum}::date)
       and (m.austritt is null or m.austritt >= ${datum}::date)
     limit 1`;
  return !!r;
}

/** Zeiten, die das Jugendtraining auf dem Platz an diesem Tag wegen der Ferien frei lässt – aneinandergrenzende zusammengefasst */
export async function freigegebeneZeiten(db: Db, platzId: number, datum: string): Promise<Zeit[]> {
  const feste = (await festeLesen(db, datum, datum, true))
    .filter((f) => f.art === 'TRAINING' && istJugendtraining(f.bezeichnung) && f.frei?.has(datum))
    .map((f) => ({ ...f, frei: undefined, ausfall: [] }));
  const out: Zeit[] = [];
  for (const t of festeTermine(feste, [platzId], datum, datum).sort((a, b) => a.von - b.von)) {
    const l = out[out.length - 1];
    if (l && t.von <= l.bis) l.bis = Math.max(l.bis, t.bis);
    else out.push({ von: t.von, bis: t.bis });
  }
  return out;
}

/**
 * Ist die Stunde für diese Person kostenfrei? `teil` nennt die freigegebene Zeit, wenn die Buchung nur zum Teil hineinreicht
 * (Hinweis im Buchungsdialog).
 */
export async function jugendfreiPruefen(
  db: Db, p: { id: number; art: string; abrechnen: boolean } | undefined, datum: string, von: number, bis: number, adrnr: string | null | undefined,
): Promise<{ frei: boolean; teil: Zeit | null }> {
  const nein = { frei: false, teil: null };
  if (!p || p.art !== 'HALLE' || !p.abrechnen || !adrnr || !(await imJugendtraining(db, adrnr, datum))) return nein;
  const z = (await freigegebeneZeiten(db, p.id, datum)).find((x) => x.von < bis && x.bis > von);
  if (!z) return nein;
  return z.von <= von && z.bis >= bis ? { frei: true, teil: null } : { frei: false, teil: z };
}
