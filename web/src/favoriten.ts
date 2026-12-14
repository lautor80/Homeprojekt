import { useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { einstellungSetzen, useEinstellung } from './benutzerEinstellungen';
import type { NavEntry } from './platform';
import { favoritUmschalten, favoritenBilden, type Favorit, type Haeufig } from './favoriten-regel';
import { toast } from './toast';

/** Apps des Menüs (Einträge mit Ziel), ohne die Startseite */
export function appsAusMenue(nav: NavEntry[]): NavEntry[] {
  return nav.flatMap((e) => [...(e.path && e.path !== '/' ? [e] : []), ...appsAusMenue(e.children ?? [])]);
}

// häufig genutzte Apps: einmal je Seitenaufruf des Portals laden, Startseite und Seitenleiste teilen sich die Antwort
let geladen: Promise<Haeufig[]> | null = null;
const haeufigLaden = () => (geladen ??= api.get<Haeufig[]>('/api/nutzung/haeufig').catch(() => []));

/**
 * Favoriten des Benutzers: angepinnte Apps (persönliche Einstellung, gilt auf allen Geräten), aufgefüllt mit den häufig
 * genutzten. `umschalten` setzt bzw. löst den Stern einer App.
 */
export function useFavoriten(nav: NavEntry[]): { favoriten: (Favorit & { eintrag: NavEntry })[]; angepinnt: string[]; umschalten: (pfad: string) => void } {
  const angepinnt = useEinstellung('favoriten');
  const [aufrufe, setAufrufe] = useState<Haeufig[]>([]);
  useEffect(() => { let aktiv = true; haeufigLaden().then((h) => aktiv && setAufrufe(h)); return () => { aktiv = false; }; }, []);
  const apps = useMemo(() => appsAusMenue(nav), [nav]);
  const favoriten = useMemo(() => {
    const jePfad = new Map(apps.map((a) => [a.path!, a]));
    return favoritenBilden(angepinnt, aufrufe, [...jePfad.keys()]).map((f) => ({ ...f, eintrag: jePfad.get(f.pfad)! }));
  }, [angepinnt, aufrufe, apps]);
  const umschalten = (pfad: string) => {
    einstellungSetzen('favoriten', favoritUmschalten(angepinnt, pfad)).catch((e) => toast((e as Error).message));
  };
  return { favoriten, angepinnt, umschalten };
}
