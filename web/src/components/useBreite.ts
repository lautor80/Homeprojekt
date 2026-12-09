import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Breite eines Elements in CSS-Pixeln, laufend gemessen (ResizeObserver). Für SVG-Diagramme: wird das Diagramm genau in
 * dieser Breite gezeichnet (viewBox = Breite), bleibt die Schrift auf jedem Gerät so groß wie angegeben – statt ein
 * 800 px breites Bild auf dem Handy auf 4 px Schrift zu verkleinern. 0, solange noch nicht gemessen.
 */
export function useBreite<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null);
  const [breite, setBreite] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const messen = () => setBreite(Math.round(el.getBoundingClientRect().width));
    messen();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(messen);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, breite] as const;
}
