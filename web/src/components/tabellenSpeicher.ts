import { createContext } from 'react';
import { standLesen, type TabellenStand } from './tabellenAnsicht';

/**
 * Filter und Sortierung aller Tabellen einer App-Seite in der Ansichtsvariante (Feld `tabellen` in `ansicht`).
 *
 * AppPage stellt den Speicher bereit; jede ResponsiveTable/PortalTabelle der Seite meldet sich mit einer Kennung an
 * (ansichtId, sonst aus den Spalten gebildet) und legt dort ihren Stand ab. Hat die App selbst keine Varianten, zeigt
 * AppPage die Variantenauswahl, sobald sich eine Tabelle angemeldet hat (Kennung aus der Adresse, siehe `seitenRepid`).
 * Tabellen in Dialogen melden sich nicht an – sie filtern und sortieren, gespeichert wird das nicht.
 */
export interface TabellenSpeicher {
  stand: Record<string, TabellenStand>;
  setzen: (id: string, s: TabellenStand) => void;
  /** Tabelle an- (true) oder abmelden (false) */
  melden: (id: string, da: boolean) => void;
}

export const TabellenSpeicherContext = createContext<TabellenSpeicher | null>(null);

/** Stände aus einer gespeicherten Variante (Form prüfen; die Spalten prüft jede Tabelle selbst) */
export function tabellenLesen(wert: unknown): Record<string, TabellenStand> {
  if (!wert || typeof wert !== 'object' || Array.isArray(wert)) return {};
  const out: Record<string, TabellenStand> = {};
  for (const [id, s] of Object.entries(wert as Record<string, unknown>)) {
    const st = standLesen(s);
    if (st.filter.length || st.sortierung.length || st.aus.length) out[id] = st;
  }
  return out;
}

/** Kennung einer Tabelle aus ihren Spalten (Ids in Reihenfolge, gekürzt) */
export function tabellenKennung(ids: string[]): string {
  const roh = ids.filter(Boolean).join(',');
  if (roh.length <= 80) return roh;
  let h = 0;
  for (let i = 0; i < roh.length; i++) h = (h * 31 + roh.charCodeAt(i)) | 0;
  return `${roh.slice(0, 60)}…${(h >>> 0).toString(36)}`;
}

/**
 * Kennung der Varianten einer Seite ohne eigene Varianten: aus der Adresse, z. B. /tco/sponsoren → „seite.tco.sponsoren“.
 * Zahlen in der Adresse (Datensätze) zählen nicht mit, damit alle Datensätze dieselben Varianten teilen.
 */
export function seitenRepid(pfad: string): string {
  const teile = pfad.split('/').filter(Boolean).map((t) => (/^\d+$/.test(t) ? '_' : t.toLowerCase().replace(/[^a-z0-9_-]/g, '-')));
  return `seite.${teile.join('.') || 'start'}`.slice(0, 60);
}
