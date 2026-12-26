import type { WebModule } from './platform';
import { bausteinImKontext, modulAusPfad } from './modul-pfad';

// ---------------------------------------------------------------------------
// Verfügbare Fachmodule (Oberfläche). Neues Modul: hier importieren und eintragen.
// Angezeigt werden nur Module, die der Server als aktiv meldet (PORTAL_MODULES).
// ---------------------------------------------------------------------------
import beispiel from '@modules/beispiel/web';
import transport from '@modules/transport/web';
import tco from '@modules/tco/web';
import miete from '@modules/miete/web';
import wca from '@modules/wca/web';

const available: WebModule[] = [beispiel, transport, tco, miete, wca];

export function enabledModules(ids: string[]): WebModule[] {
  return available.filter((m) => ids.includes(m.id));
}

/** alle eingebauten Module (auch inaktive) – z. B. um öffentliche Pfade zu erkennen, bevor der Server gefragt ist */
export const allModules = (): WebModule[] => available;

/** Modul der Seite (Kontext für Paperless-Suche, Ablagefeld …) – reine Logik in modul-pfad.ts */
export const modulVonPfad = (pfad: string): string | null => modulAusPfad(pfad, available.map((m) => m.id));
/** App, zu der eine Adresse gehört (WebModule.appPfad), sonst die Adresse selbst */
export const appAdresse = (pfad: string): string => { for (const m of available) { const a = m.appPfad?.(pfad); if (a) return a; } return pfad; };
export const imKontext = (modulId: string, pfad: string): boolean => bausteinImKontext(modulId, pfad, available.map((m) => m.id));
