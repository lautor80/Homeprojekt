import { Suspense, useEffect, useState } from 'react';
import { dateiAnsichtAnmelden, type DateiWunsch } from '../dateiAnsicht';
import { nachSeite } from '../nachladen';

const DateiDialog = nachSeite(() => import('./DateiDialog'), 'DateiDialog');

/** Einmal in main.tsx: zeigt an, was `dateiAnsehen` (web/src/dateiAnsicht.ts) verlangt; der Dialog lädt erst bei Bedarf */
export function DateiAnsicht() {
  const [datei, setDatei] = useState<(DateiWunsch & { nr: number }) | null>(null);
  useEffect(() => {
    let nr = 0;
    dateiAnsichtAnmelden((w) => setDatei({ ...w, nr: ++nr }));
    return () => dateiAnsichtAnmelden(null);
  }, []);
  return datei && <Suspense fallback={null}><DateiDialog key={datei.nr} {...datei} onClose={() => setDatei(null)} /></Suspense>;
}
