/**
 * Regel zum Nachladen von Seiten (nachladen.ts) – ohne React, damit sie allein testbar ist.
 *
 * Scheitert das Nachladen einer Seite, liegt das fast immer an einem Update: Die geöffnete Oberfläche kennt noch die Dateinamen
 * der alten Fassung, die es auf dem Server nicht mehr gibt. Dann hilft einmal „neu laden“. Damit daraus keine Schleife wird
 * (z. B. wenn der Server gerade gar nicht antwortet), höchstens ein Versuch je Minute.
 */
export const NEUVERSUCH_ABSTAND_MS = 60_000;

/** `zuletzt`: Zeitpunkt des letzten automatischen Neuladens (Millisekunden als Text) oder null */
export function neuLadenErlaubt(zuletzt: string | null | undefined, jetzt: number): boolean {
  const t = Number(zuletzt);
  return !zuletzt || !Number.isFinite(t) || jetzt - t > NEUVERSUCH_ABSTAND_MS;
}

/** Fehler beim Laden einer nachgeladenen Datei? (Meldungen von Chromium, Firefox, Safari und Vite) */
export function ladefehler(e: unknown): boolean {
  const m = String((e as { message?: unknown } | null)?.message ?? e ?? '');
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported|Unable to preload|Failed to load module script|is not a valid JavaScript MIME type/i.test(m);
}

/** Meldung, wenn das einmalige Neuladen nicht geholfen hat bzw. gerade erst versucht wurde */
export const UPDATE_HINWEIS = 'Das Portal wurde inzwischen aktualisiert – bitte die Seite neu laden (F5).';

/** Text für die Anzeige: bei einem Ladefehler der verständliche Hinweis statt „Failed to fetch dynamically imported module …“ */
export function ladefehlerText(e: unknown): string {
  return ladefehler(e) ? UPDATE_HINWEIS : String((e as { message?: unknown } | null)?.message ?? e ?? 'Unbekannter Fehler');
}
