import type { zaehlerLesen } from './daten.js';
import { plusTage, tage } from './logik.js';
import { shellyFortschreiben, type ShellyTag } from './shelly.js';
import { monateAusAblesungen, profilArt, STANDARD, trendRechnen, trendSchaetzer } from '../../../server/src/versorgung/trend.js';
import { preisStaende, verbrauchLetzte12 } from './versorgung.js';

/** Zähler mit Shelly: letzte Ablesung mit dessen Tageswerten weiterrechnen – für Trend und Hochrechnung und den Stand auf der Zählerkarte */
type Zaehler = Awaited<ReturnType<typeof zaehlerLesen>>[number];

/** Verbrauch nach der letzten Ablesung schätzen: je Kalenderjahr nach dem Trend, sonst mit dem Tagesverbrauch der letzten zwölf Monate */
function saisonSchaetzer(st: ReturnType<typeof preisStaende>, art: ReturnType<typeof profilArt>): (von: string, bis: string) => number | null {
  return (von, bis) => {
    const m = monateAusAblesungen(st, STANDARD[art]), v12 = verbrauchLetzte12(st, '9999-12-31');
    let s = 0;
    for (let j = +von.slice(0, 4); j <= +bis.slice(0, 4); j++) {
      const a = von > `${j}-01-01` ? von : `${j}-01-01`, b = bis < `${j}-12-31` ? bis : `${j}-12-31`;
      const w = (m && trendSchaetzer(trendRechnen(m, art, j))?.(a, b)) ?? (v12 ? v12.rate * tage(a, b) : null);
      if (w === null) return null;
      s += w;
    }
    return s;
  };
}

/** berechnete Stände nach der letzten Ablesung, ohne die Tage ab `ende`; leer beim Einspeisezähler (der Shelly rechnet den Bezug) */
export function shellyStaende(z: Zaehler, shelly: ShellyTag[], ende: string, geschaetzt?: (tage: number) => void): { datum: string; stand: number }[] {
  if (z.art !== 'strom' || /einspeis/i.test(z.bezeichnung)) return [];
  const st = preisStaende(z), schaetzen = saisonSchaetzer(st, profilArt(z.art, z.bezeichnung));
  return shellyFortschreiben([...st].sort((a, b) => a.datum.localeCompare(b.datum)).at(-1) ?? null, shelly, ende,
    (von, bis) => { const v = schaetzen(von, bis); if (v !== null) geschaetzt?.(tage(von, bis)); return v; });
}

export interface ShellyStandJetzt { stand: number; datum: string; ablesung: string; /** Tage ohne Messung, nach Saison geschätzt */ luecke: number }
/** Geschätzter Zählerstand jetzt, einschließlich des laufenden Tages. null ohne Ablesung oder ohne Shelly-Wert danach */
export function shellyStandJetzt(z: Zaehler, shelly: ShellyTag[], heute: string): ShellyStandJetzt | null {
  let luecke = 0;
  const l = shellyStaende(z, shelly, plusTage(heute, 1), (n) => { luecke += n; }).at(-1);
  const ablesung = z.ablesungen.map((a) => a.datum).sort().at(-1);
  return l && ablesung ? { ...l, ablesung, luecke } : null;
}
