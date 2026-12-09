import { useEffect, useState } from 'react';

/**
 * Auswahl der Vereinsübersicht im Browser merken: Ansichten (Konten, Jugend-Ansicht, Zeitraum, zugeklappte Bereiche) dauerhaft,
 * Jahre nur für die Sitzung – beim nächsten Tag soll wieder das laufende Geschäftsjahr vorbelegt sein.
 */
export function useGemerkt<T extends object>(schluessel: string, start: T, dauerhaft = true): [T, (w: T) => void] {
  const speicher = () => { try { return dauerhaft ? window.localStorage : window.sessionStorage; } catch { return null; } };
  const [wert, setWert] = useState<T>(() => {
    try {
      const s = speicher()?.getItem(schluessel);
      return s ? { ...start, ...JSON.parse(s) } as T : start;
    } catch { return start; }
  });
  useEffect(() => {
    try { speicher()?.setItem(schluessel, JSON.stringify(wert)); } catch { /* privater Modus – nur nicht merken */ }
  }, [schluessel, wert]); // eslint-disable-line react-hooks/exhaustive-deps
  return [wert, setWert];
}
