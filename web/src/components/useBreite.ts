import { useLayoutEffect, useState } from 'react';

/**
 * Breite eines Elements in CSS-Pixeln, laufend gemessen (ResizeObserver). Für SVG-Diagramme: wird das Diagramm genau in
 * dieser Breite gezeichnet (viewBox = Breite), bleibt die Schrift auf jedem Gerät so groß wie angegeben – statt ein
 * 800 px breites Bild auf dem Handy auf 4 px Schrift zu verkleinern. 0, solange noch nicht gemessen.
 *
 * Callback-Ref statt useRef: wird das Element zwischendurch entfernt und neu eingehängt (z. B. Diagramm rendert null,
 * solange Daten nachladen), misst der Observer das neue Element. Mit useRef + Effekt nur beim ersten Rendern blieb die
 * Breite danach auf 0 stehen und das Diagramm verschwand dauerhaft (Claude-Verbrauch, Umschalten Tag → Monat).
 */
export function useBreite<T extends HTMLElement = HTMLDivElement>() {
  const [el, setEl] = useState<T | null>(null);
  const [breite, setBreite] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const messen = () => { if (el.isConnected) setBreite(Math.round(el.getBoundingClientRect().width)); };
    messen();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(messen);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, breite] as const;
}

/**
 * `wert < grenze` mit Hysterese (± spanne/2): erst deutlich unter der Grenze auf „schmal“, erst deutlich darüber zurück.
 * Für Diagramme, deren Höhe an einer Breitengrenze springt (z. B. 220 ↔ 260 px). Ohne Hysterese flackerte die Seite, wenn die
 * Breite genau an der Grenze lag: höher → Rollbalken erscheint → ~15 px schmaler → niedriger → Rollbalken weg → breiter → …
 * (Hallenauswertung „Wann wird gebucht?“, Buchungsvorlauf im Vollbild, 17.12.2026). Die Spanne muss breiter als ein Rollbalken sein.
 */
export function useUnterGrenze(wert: number, grenze: number, spanne = 48): boolean {
  const [unten, setUnten] = useState(() => wert < grenze);
  const neu = unten ? wert < grenze + spanne / 2 : wert < grenze - spanne / 2;
  if (neu !== unten) setUnten(neu);
  return neu;
}
