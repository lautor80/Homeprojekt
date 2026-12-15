import { useEffect, useState } from 'react';
import { Icon } from '@ui5/webcomponents-react';
import type { HomeTile, TileKpi } from '../platform';

/**
 * Kachel der Startseite im Stil des Fiori Launchpad (Horizon):
 * Titel und Untertitel oben, Symbol unten links, optionale Kennzahl unten rechts.
 */
export interface TileStern { an: boolean; onUmschalten: () => void }

/** `stern`: Stern oben rechts zum Anpinnen als Favorit (eigener Knopf neben der Kachel, nicht in ihr) */
/** `anker`: Kennung für den Rücksprung auf der Startseite (startRuecksprung.ts) */
export function Tile({ tile, onOpen, stern, zusatz, anker }: { tile: HomeTile; onOpen: () => void; stern?: TileStern; zusatz?: string; anker?: string }) {
  const [kpi, setKpi] = useState<TileKpi | null | undefined>(tile.kpi ? undefined : null);

  // nur bei anderer Kennzahl-Funktion neu laden – die Startseite baut die Kachel-Objekte bei jedem Rendern neu
  const laden = tile.kpi;
  useEffect(() => {
    if (!laden) return;
    let aktiv = true;
    laden().then((k) => aktiv && setKpi(k)).catch(() => aktiv && setKpi(null));
    return () => { aktiv = false; };
  }, [laden]);

  const kachel = (
    <button type="button" className="portal-tile" onClick={onOpen} aria-label={tile.text} data-start-anker={stern ? undefined : anker}>
      <div>
        <div className="portal-tile__title">{tile.text}</div>
        {tile.subtitle && <div className="portal-tile__subtitle">{tile.subtitle}</div>}
        {zusatz && <div className="portal-tile__zusatz">{zusatz}</div>}
      </div>
      <div className="portal-tile__foot">
        <Icon name={tile.icon} className="portal-tile__icon" />
        {kpi === undefined && <div className="portal-tile__kpi"><div className="portal-tile__kpi-skeleton" /></div>}
        {kpi && (
          <div className="portal-tile__kpi">
            <div className={`portal-tile__kpi-value portal-tile__kpi-value--${kpi.state ?? 'None'}`}>{kpi.value}</div>
            {kpi.label && <div className="portal-tile__kpi-label">{kpi.label}</div>}
          </div>
        )}
      </div>
    </button>
  );
  if (!stern) return kachel;
  return (
    <div className="portal-tile-rahmen" data-start-anker={anker}>
      {kachel}
      <button type="button" className={`portal-tile__stern${stern.an ? ' portal-tile__stern--an' : ''}`} aria-pressed={stern.an} onClick={stern.onUmschalten}
              title={stern.an ? 'Aus den Favoriten lösen' : 'Als Favorit anpinnen'} aria-label={`${tile.text}: ${stern.an ? 'aus den Favoriten lösen' : 'als Favorit anpinnen'}`}>
        <Icon name={stern.an ? 'favorite' : 'unfavorite'} />
      </button>
    </div>
  );
}
