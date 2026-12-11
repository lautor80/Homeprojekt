import { setNavHinweis } from './navhinweis';
import { einstellung, einstellungSetzen } from './benutzerEinstellungen';

/**
 * Arbeitsvorrat (#232, V2): was der Benutzer schon gesehen hat – für den Hinweis „n neu“ am Menüeintrag „Start“.
 * Gemerkt je Benutzer auf dem Server (#646, persönliche Einstellung „arbeitsvorrat.gesehen“) – gilt auf allen Geräten.
 * Eigene Datei ohne Abhängigkeit zu den Modulen, damit auch deren Seiten sie einbinden können.
 */
interface Knoten { key: string; kinder?: Knoten[] }

export const START = '/';
export const EREIGNIS = 'portal-arbeitsvorrat-gesehen';
export const schluessel = (l: Knoten[]): string[] => l.flatMap((a) => [a.key, ...schluessel(a.kinder ?? [])]);
export const gesehen = (): string[] | null => einstellung('arbeitsvorrat.gesehen');
/** nur speichern, wenn sich etwas ändert – der Wächter fragt alle zwei Minuten */
export function gesehenMerken(keys: string[]) {
  const alt = gesehen();
  const neu = [...new Set(keys)].sort();
  if (alt && alt.length === neu.length && [...alt].sort().every((k, i) => k === neu[i])) return;
  // offline: gilt bis zum Neuladen – kein Hinweis an den Benutzer, der Stand wird beim nächsten Blick erneut gespeichert
  einstellungSetzen('arbeitsvorrat.gesehen', neu.slice(-5000)).catch((e) => console.warn('Arbeitsvorrat: „gesehen“ nicht gespeichert', e));
}

/**
 * Was angezeigt wird, gilt als gesehen – der Hinweis „n neu“ am Menüeintrag „Start“ verschwindet.
 * alles = true: die Liste ist der ganze Arbeitsvorrat (Startseite). Sonst ein Ausschnitt (z. B. Vereinsübersicht): kommt hinzu.
 */
export function aufgabenGesehen(liste: Knoten[], alles = false) {
  const keys = schluessel(liste);
  gesehenMerken(alles ? keys : [...new Set([...(gesehen() ?? []), ...keys])]);
  if (alles) setNavHinweis(START, 0); // alles gesehen – nichts neu zu zählen
  else window.dispatchEvent(new Event(EREIGNIS)); // Ausschnitt gesehen – der Wächter zählt den Rest neu
}
