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
