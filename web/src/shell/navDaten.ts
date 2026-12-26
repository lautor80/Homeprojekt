import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { NavEntry, WebModule } from '../platform';
import { navAufbauen } from './nav';

/**
 * Menüeinträge und Kacheln, die von Daten eines Moduls abhängen (26.12.2026, zuerst: je Haus der Vermietung einer) –
 * `WebModule.navDaten`. Die Daten werden einmal geladen und je Benutzer für die Sitzung gemerkt, damit das Menü nach dem
 * Neuladen nicht springt. `navDatenNeu` nach einer Änderung (Haus angelegt, umbenannt) lädt sie neu.
 *
 * Rechte, Funktionsschalter, Hilfe, Suche und Statistik kennen weiter die festen Apps aus `WebModule.nav`.
 */
const K = 'portal.navdaten';
type Stand = { benutzer: string; daten: Record<string, unknown> };
let stand: Stand = { benutzer: '', daten: {} };
const laeuft = new Set<string>();
const hoerer = new Set<() => void>();

function setzen(modul: string, daten: unknown) {
  if (JSON.stringify(stand.daten[modul]) === JSON.stringify(daten)) return;
  stand = { ...stand, daten: { ...stand.daten, [modul]: daten } };
  try { sessionStorage.setItem(K, JSON.stringify(stand)); } catch { /* privater Modus */ }
  hoerer.forEach((h) => h());
}
function fuerBenutzer(benutzer: string): Stand {
  if (stand.benutzer === benutzer) return stand;
  let alt: Stand | null = null;
  try { alt = JSON.parse(sessionStorage.getItem(K) ?? 'null') as Stand | null; } catch { /* unlesbar: neu laden */ }
  laeuft.clear();
  stand = alt?.benutzer === benutzer ? alt : { benutzer, daten: {} };
  return stand;
}
async function laden(m: WebModule) {
  const { benutzer } = stand;
  let daten: unknown = null;
  try { daten = await m.navDaten!.laden(); } catch { /* ohne Daten bleiben die festen Apps */ }
  // inzwischen ein anderer Benutzer: seine Daten nicht überschreiben
  if (stand.benutzer === benutzer) setzen(m.id, daten);
}

const bekannt = new Map<string, WebModule>();
/** Daten eines Moduls für das Menü neu laden */
export function navDatenNeu(modul: string): void {
  const m = bekannt.get(modul);
  if (m) void laden(m);
}

/** Menü des Benutzers samt der Einträge aus Daten – für Seitenleiste, Startseite und Favoriten */
export function useNav(modules: WebModule[], benutzer: string, can: (p?: string) => boolean, an: (id: string) => boolean, schluessel: unknown): NavEntry[] {
  const { daten } = useSyncExternalStore((h) => { hoerer.add(h); return () => { hoerer.delete(h); }; }, () => fuerBenutzer(benutzer));
  useEffect(() => {
    for (const m of modules) {
      if (!m.navDaten || !can(m.navDaten.permission) || laeuft.has(m.id)) continue;
      laeuft.add(m.id); bekannt.set(m.id, m);
      void laden(m);
    }
  }, [benutzer, schluessel]); // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => navAufbauen(modules, can, an, (m, eintraege) => (m.navDaten && can(m.navDaten.permission) ? m.navDaten.bauen(eintraege, daten[m.id], can) : eintraege)),
    [schluessel, daten]); // eslint-disable-line react-hooks/exhaustive-deps
}
