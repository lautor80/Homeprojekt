/**
 * Tennissimulator – Kamera im Hochformat (Handy). Der Platz soll genau in den freien Streifen zwischen den Einblendungen
 * oben (Spielstand, Knöpfe, Ampel des Coachs) und unten (Empfehlung, Treffen, Schlagwahl) passen, damit nichts die Sicht
 * versperrt. Die Kamera steht fest über der eigenen Grundlinie; gesucht sind Neigung und Blickwinkel.
 */

/** Höhe der Einblendungen im Hochformat in Pixeln – passend zu tennis.css (kleine Bildschirme): oben Spielstand, Knöpfe, Ampel und
 * Rückmeldung, unten Empfehlung oder Treffen-Knopf und die Schlagwahl */
export const HOCH_OBEN = 108, HOCH_UNTEN = 128;

/** Kamerastandort (Höhe, Abstand hinter dem Netz) */
export const HOCH_KAMERA = { y: 30, z: 20 };
/** Was im Streifen liegen muss: von hinter der gegnerischen Grundlinie bis kurz hinter die eigene (m, z vom Netz aus) */
const FERN = -12.5, NAH = 13.4;
/** halbe Breite, die an der eigenen Grundlinie sichtbar bleiben muss (Doppelfeld, Schwenk der Kamera, etwas Rand) */
const HALB = 7.2;

export interface HochSicht { /** senkrechter Blickwinkel in Grad */ fov: number; /** Punkt am Boden, auf den die Kamera schaut (z) */ blickZ: number }

/**
 * @param b Breite, @param h Höhe der Fläche in Pixeln, @param oben, @param unten Höhe der Einblendungen in Pixeln.
 * Liefert Blickwinkel und Blickpunkt so, dass der Platz den freien Streifen füllt, höchstens aber so groß, dass er in der
 * Breite noch ganz zu sehen ist.
 */
export function hochSicht(b: number, h: number, oben: number, unten: number): HochSicht {
  const { y, z } = HOCH_KAMERA;
  // Der Streifen braucht eine Mindesthöhe, sonst rutscht der Platz unter die Einblendungen
  const frei = Math.max(h * 0.3, h - oben - unten), mitte = Math.min(h - frei / 2, oben + frei / 2);
  const yf = 1 - (2 * (mitte - frei / 2)) / h, yn = 1 - (2 * (mitte + frei / 2)) / h;
  const ef = Math.atan2(y, z - FERN), en = Math.atan2(y, z - NAH);
  // Neigung so, dass fern und nah im gewünschten Verhältnis über und unter der Bildmitte liegen (steigend in der Neigung)
  let lo = ef, hi = en;
  if (yf > 0 && yn < 0) {
    const r = yf / yn;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (Math.tan(m - ef) - r * Math.tan(m - en) < 0) lo = m; else hi = m; }
  }
  const neigung = (lo + hi) / 2;
  let t = yf > 0 ? Math.tan(neigung - ef) / yf : Math.tan(28 * Math.PI / 180);
  // Breite: die eigene Grundlinie ist der Kamera am nächsten und damit am breitesten
  const tief = Math.hypot(y, z - 11.9) * Math.cos(neigung - Math.atan2(y, z - 11.9));
  t = Math.max(t, HALB / tief / (b / Math.max(1, h)));
  return { fov: Math.min(92, Math.max(30, (2 * Math.atan(t) * 180) / Math.PI)), blickZ: z - y / Math.tan(neigung) };
}
