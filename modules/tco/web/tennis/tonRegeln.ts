/**
 * Tennissimulator – welche Aufnahmen es gibt und wie laut, hell und schnell sie je Schlag und Belag abgespielt werden.
 * Ohne Browser prüfbar (server/test/tco_tennis.test.ts); abgespielt wird in `ton.ts`.
 *
 * Die Dateien liegen in `web/public/tennis/ton/` (Quelle und Lizenz: `LIZENZ.txt` dort). Bessere Aufnahmen einfach unter
 * denselben Namen ablegen – oder weitere Aufnahmen hier in die Liste schreiben, sie wechseln sich dann ab.
 */
import type { BelagId } from './logik/platz';

export const TON_ORT = '/tennis/ton/';
export type TonGruppe = 'schlag' | BelagId;
const AUFSPRUNG = ['aufsprung-1.wav', 'aufsprung-2.wav', 'aufsprung-3.wav', 'aufsprung-4.wav'];
/** Alle Beläge nutzen dieselben Aufnahmen vom Aufsprung; den Unterschied macht `aufsprungKlang` */
export const TON_DATEIEN: Record<TonGruppe, string[]> = {
  schlag: ['schlag-1.wav', 'schlag-2.wav', 'schlag-3.wav', 'schlag-4.wav'],
  sand: AUFSPRUNG, halle: AUFSPRUNG, hart: AUFSPRUNG,
};

/** So wird eine Aufnahme abgespielt: Lautstärke 0–1, Abspieltempo (1 = wie aufgenommen), Tiefpass in Hz (0 = keiner) */
export interface Klang { laut: number; rate: number; tiefpass: number }
/** Was über einen Schlag bekannt ist (aus dem Ereignis `schlag` des Ablaufs) */
export interface SchlagWie { art?: string; aufschlag?: boolean; volley?: boolean; /** mit dem Rahmen getroffen */ rahmen?: boolean }

/** `hart`: Abfluggeschwindigkeit in m/s. Harte Schläge sind lauter und heller, Slice und Stopp leiser und dumpfer. */
export function schlagKlang(hart: number, wie: SchlagWie = {}): Klang {
  const k = Math.min(1, Math.max(0, hart / 38));
  let laut = 0.35 + 0.65 * k, rate = 0.94 + 0.12 * k, tiefpass = 0;
  if (wie.aufschlag) { laut *= 1.15; rate *= 1.03; }
  else if (wie.art === 'slice') { laut *= 0.7; rate *= 0.96; tiefpass = 2600; }
  else if (wie.art === 'stopp') { laut *= 0.5; rate *= 0.96; tiefpass = 2200; }
  else if (wie.art === 'lob') laut *= 0.8;
  else if (wie.art === 'druck') { laut *= 1.1; rate *= 1.02; }
  if (wie.volley && !wie.aufschlag) { laut *= 0.9; rate *= 1.05; }
  if (wie.rahmen) { laut *= 0.8; rate *= 0.8; tiefpass = 1800; }
  return { laut: Math.min(1, laut), rate, tiefpass };
}

/** Aufsprung je Belag: Sand dumpf, Halle und Hartplatz hell und kurz – immer leiser als der Schlag */
export function aufsprungKlang(belag: BelagId): Klang {
  return belag === 'sand' ? { laut: 0.5, rate: 0.94, tiefpass: 2400 } : belag === 'halle' ? { laut: 0.55, rate: 1, tiefpass: 0 } : { laut: 0.55, rate: 1.05, tiefpass: 0 };
}
