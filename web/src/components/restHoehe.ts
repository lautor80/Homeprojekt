import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Höhe vom oberen Rand eines Elements bis zum unteren Fensterrand (abzüglich `unten` für Hinweise/Abstände darunter).
 * Damit scrollt nur die Tabelle und ihre Kopfzeile bleibt stehen (#672) – rollt dagegen die ganze Seite, läuft die
 * Kopfzeile mit weg („sticky“ greift in der AnalyticalTable nicht gegen die Seite).
 * Neu gemessen wird bei Änderung der Fenstergröße, des Elternelements (Leisten brechen um) und der `deps`.
 */
export function useRestHoehe<T extends HTMLElement = HTMLDivElement>(deps: unknown[] = [], o: { unten?: number; min?: number } = {}) {
  const { unten = 24, min = 320 } = o;
  const ref = useRef<T>(null);
  const [hoehe, setHoehe] = useState(480);
  useLayoutEffect(() => {
    const messen = () => {
      if (!ref.current) return;
      setHoehe(Math.max(min, Math.floor(window.innerHeight - ref.current.getBoundingClientRect().top - unten)));
    };
    messen();
    window.addEventListener('resize', messen);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(messen);
    if (ref.current?.parentElement) ro?.observe(ref.current.parentElement);
    return () => { window.removeEventListener('resize', messen); ro?.disconnect(); };
  }, [unten, min, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ref, hoehe };
}

/**
 * Sichtbare Zeilen einer Tabelle mit fester Zeilenhöhe: alle, solange sie in die Resthöhe passen, sonst so viele wie
 * hineinpassen (die Tabelle scrollt dann in sich, die Kopfzeile bleibt stehen) – mindestens `mindestens` Zeilen.
 */
export const zeilenImRest = (anzahl: number, hoehe: number, zeilenHoehe: number, mindestens = 5) =>
  Math.max(1, Math.min(anzahl, Math.max(mindestens, Math.floor(hoehe / zeilenHoehe) - 1)));
