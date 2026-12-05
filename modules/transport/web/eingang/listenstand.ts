/**
 * Posteingang Euroflex – Listenstand nach einer Aktion (reine Funktionen, ohne React).
 *
 * Verarbeitete E-Mails (abgelegt, ignoriert, an einen anderen Auftrag gehängt …) sollen sofort aus der gewählten Ansicht verschwinden,
 * nicht erst nach dem nächsten Laden. Dazu nimmt die App die Zeile anhand des Status aus der Antwort des Servers gleich heraus, wählt
 * die nächste E-Mail und lädt die Liste direkt danach neu. Ein Zähler verwirft Antworten älterer Ladevorgänge, damit eine langsame,
 * frühere Antwort die bereinigte Liste nicht wieder überschreibt.
 */
import type { VorgangStatus } from './typen';

/** gehört eine E-Mail mit diesem Status in die Ansicht? („neu“ zählt wie „Zu prüfen“) */
export function passtZuAnsicht(status: string | null | undefined, ansicht: VorgangStatus): boolean {
  if (!status) return true;
  const s = status === 'neu' ? 'pruefen' : status;
  return s === ansicht;
}

/**
 * Liste nach einer Aktion: Zeile `id` entfällt, wenn ihr neuer Status nicht mehr zur Ansicht passt.
 * Ohne Status (Antwort ohne Statusangabe) bleibt die Liste unverändert – dann entscheidet das Neuladen.
 */
export function nachAktion<T extends { id: number }>(zeilen: T[] | null, id: number, status: string | null | undefined, ansicht: VorgangStatus): T[] | null {
  if (!zeilen || !status || passtZuAnsicht(status, ansicht)) return zeilen;
  return zeilen.filter((z) => z.id !== id);
}

/**
 * Nächste Auswahl, wenn die gewählte E-Mail aus der Liste fällt: die folgende, am Ende die vorherige; auf dem Handy (ohne
 * Detail daneben) keine. Bleibt die gewählte E-Mail in der Liste, bleibt sie gewählt.
 */
export function naechsteAuswahl(vorher: { id: number }[] | null, nachher: { id: number }[] | null, gewaehlt: number | null, klein: boolean): number | null {
  if (!nachher || !nachher.length) return null;
  if (gewaehlt != null && nachher.some((z) => z.id === gewaehlt)) return gewaehlt;
  if (klein) return null;
  const i = gewaehlt != null && vorher ? vorher.findIndex((z) => z.id === gewaehlt) : -1;
  if (i < 0) return nachher[0].id;
  for (const z of vorher!.slice(i + 1)) if (nachher.some((n) => n.id === z.id)) return z.id;
  for (const z of vorher!.slice(0, i).reverse()) if (nachher.some((n) => n.id === z.id)) return z.id;
  return nachher[0].id;
}

/** Status aus einer Server-Antwort (z. B. `{ status: 'abgelegt', text }`), sonst null */
export function statusAus(antwort: unknown): string | null {
  if (antwort && typeof antwort === 'object' && 'status' in antwort) {
    const s = (antwort as { status?: unknown }).status;
    return typeof s === 'string' && s ? s : null;
  }
  return null;
}

/** Zähler für Ladevorgänge: nur die Antwort des zuletzt gestarteten Ladens wird übernommen */
export function ladeZaehler() {
  let n = 0;
  return {
    start: () => ++n,
    aktuell: (nr: number) => nr === n,
  };
}
