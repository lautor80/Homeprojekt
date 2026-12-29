import { useEffect, useState } from 'react';
import { api } from './api';
import type { Anordnung } from './anordnung-regel';

/**
 * Persönliche Einstellungen je Benutzer (#646) – auf dem Server gespeichert, gelten also auf allen Geräten.
 * Schlüssel und erlaubte Werte stehen in server/src/lib/benutzerEinstellungen.ts. Der Stand kommt mit /api/auth/me
 * (App.tsx ruft einstellungenUebernehmen) und ist danach synchron lesbar – auch außerhalb von React.
 */
export type Navigation = 'auto' | 'kacheln' | 'leiste';
export interface Einstellungen {
  navigation: Navigation;
  'arbeitsvorrat.gesehen': string[] | null;
  /** FI-Belege: bisherige oder neue Ansicht */
  'fi.ansicht': 'bisher' | 'neu';
  'clubhaus.ansicht': 'bisher' | 'neu';
  /** Rechnungen verwalten (früher Hallenabrechnung): bisherige oder neue Ansicht */
  'halle.ansicht': 'bisher' | 'neu';
  /** Onlinezahlungen (früher Zahlungen und Zahlungsauswertung): bisherige oder neue Ansicht */
  'zahlung.ansicht': 'bisher' | 'neu';
  /** angepinnte Apps (Pfade), siehe favoriten.ts */
  favoriten: string[];
  /** persönliche Anordnung der Kacheln (Reihenfolge, Ordner, Ausgeblendete), siehe anordnung-regel.ts */
  'startseite.anordnung': Anordnung;
}
const VORGABE: Einstellungen = { navigation: 'auto', 'arbeitsvorrat.gesehen': null, 'fi.ansicht': 'bisher', 'clubhaus.ansicht': 'bisher', 'halle.ansicht': 'bisher', 'zahlung.ansicht': 'neu', favoriten: [], 'startseite.anordnung': {} };
const EREIGNIS = 'portal-benutzer-einstellung';

let stand: Einstellungen = { ...VORGABE };
/** ohne Anmeldung am Server (API-Schlüssel, Tests): nur im Speicher dieser Seite */
let speichern = true;

let quelle: unknown;
/** Stand aus /api/auth/me übernehmen – nur bei neuer Antwort (App.tsx ruft es bei jedem Zeichnen) */
export function einstellungenUebernehmen(e: Partial<Einstellungen> | null | undefined) {
  if (e === quelle) return;
  quelle = e;
  speichern = !!e;
  stand = { ...VORGABE, ...(e ?? {}) };
  window.dispatchEvent(new Event(EREIGNIS));
}

export const einstellung = <K extends keyof Einstellungen>(k: K): Einstellungen[K] => stand[k];

/** setzen: sofort im Speicher (Oberfläche reagiert gleich), dann auf dem Server – Fehler meldet der Aufrufer */
export async function einstellungSetzen<K extends keyof Einstellungen>(k: K, wert: Einstellungen[K]): Promise<void> {
  stand = { ...stand, [k]: wert };
  window.dispatchEvent(new Event(EREIGNIS));
  if (speichern) await api.put(`/api/auth/einstellungen/${encodeURIComponent(k)}`, { wert });
}

/** Hook: Einstellung lesen und bei Änderung neu zeichnen */
export function useEinstellung<K extends keyof Einstellungen>(k: K): Einstellungen[K] {
  const [w, setW] = useState(() => stand[k]);
  useEffect(() => {
    const neu = () => setW(stand[k]);
    window.addEventListener(EREIGNIS, neu);
    neu();
    return () => window.removeEventListener(EREIGNIS, neu);
  }, [k]);
  return w;
}
