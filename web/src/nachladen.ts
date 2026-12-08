import { lazy, type ComponentType } from 'react';
import { ladefehler, ladefehlerText, neuLadenErlaubt } from './nachladen-regel';

/**
 * Seiten der Apps erst beim Öffnen laden (Prüfung 07.12.2026): Bisher steckte jede App in der einen Startdatei der Oberfläche
 * (über 5 MB), auch wenn ein Mitglied nur „Platz buchen“ öffnet. `nachSeite` macht aus einer Seite ein eigenes Stück, das der
 * Browser beim ersten Öffnen holt; die Shell zeigt so lange eine Ladeanzeige (SeitenRahmen in shell/Shell.tsx).
 *
 *   const Kalender = nachSeite(() => import('./kalender/Kalender'), 'Kalender');
 *
 * Nach einem Update kennt eine noch geöffnete Oberfläche Dateinamen, die es nicht mehr gibt: Dann wird die Seite einmal neu
 * geladen (nachladen-regel.ts); hilft das nicht, zeigt der SeitenRahmen die Meldung mit „Neu laden“.
 */
const MERKER = 'portal.nachladen.neuversuch';

function neuLaden(): boolean {
  try {
    if (!neuLadenErlaubt(sessionStorage.getItem(MERKER), Date.now())) return false;
    sessionStorage.setItem(MERKER, String(Date.now()));
  } catch { return false; }
  window.location.reload();
  return true;
}

/*
 * Die Komponente behält ihre Props (z. B. Kapitel, Abschnitte, öffentliche Seiten). Wer sie zeichnet, braucht eine
 * Ladeanzeige darüber: um Seiten der Shell der SeitenRahmen, um Teile einer Seite `Nachladen` (shell/SeitenRahmen.tsx).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function nachSeite<M extends Record<K, ComponentType<any>>, K extends string>(laden: () => Promise<M>, name: K): M[K] {
  return lazy(async () => {
    try {
      const m = await laden();
      return { default: m[name] as ComponentType };
    } catch (e) {
      // die Seite lädt gleich neu – bis dahin nichts anzeigen (kein Fehlerbild für einen Augenblick)
      if (ladefehler(e) && neuLaden()) return new Promise<never>(() => {});
      throw e;
    }
  }) as unknown as M[K];
}

/**
 * Dasselbe für alles andere, das erst bei Bedarf geholt wird (z. B. die Daten des Dialogs „Versionen“): Fehlt die Datei nach
 * einem Update, lädt die Seite einmal neu; sonst kommt ein Fehler mit verständlichem Text (nachladen-regel.ts).
 */
export async function nachgeladen<T>(laden: () => Promise<T>): Promise<T> {
  try {
    return await laden();
  } catch (e) {
    if (ladefehler(e) && neuLaden()) return new Promise<never>(() => {});
    throw new Error(ladefehlerText(e));
  }
}
