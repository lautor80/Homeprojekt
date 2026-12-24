import { useEffect, useState } from 'react';
import { Icon } from '@ui5/webcomponents-react';
import type { HomeTile, KachelBlock, KachelInhalt, StartKachel, TileKpi } from '../platform';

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

/** Balken (Anteil) und Zeile (z. B. Reichweite) unter der Kennzahl */
function BalkenZeile({ v }: { v: KachelInhalt }) {
  return (
    <>
      {v.anteil != null && (
        <div className="portal-tile__balken" role="img" aria-label={`${Math.round(v.anteil * 100)} % verbraucht`}>
          <div className={`portal-tile__balken-wert${v.zeileState === 'Critical' ? ' portal-tile__balken-wert--kritisch' : ''}`}
               style={{ width: `${Math.min(100, Math.max(v.anteil > 0 ? 2 : 0, v.anteil * 100))}%` }} />
        </div>
      )}
      {v.zeile && <div className={`portal-tile__zeile portal-tile__zeile--${v.zeileState ?? 'None'}`}>{v.zeile}</div>}
    </>
  );
}

/**
 * Zusatzkachel (StartKachel) im Format der übrigen Kacheln: Titel und Untertitel oben, unten links das Symbol, rechts die
 * Kennzahl, darunter über die ganze Breite ein Balken (Anteil) und eine Zeile (z. B. Reichweite).
 * Mit `breit` doppelt so breit: statt einer Kennzahl stehen Blöcke nebeneinander (z. B. je Anbieter).
 */
export function ZusatzTile({ kachel, onOpen, stern, zusatz, anker }: { kachel: StartKachel; onOpen: () => void; stern?: TileStern; zusatz?: string; anker?: string }) {
  const [v, setV] = useState<KachelInhalt | KachelBlock[] | null | undefined>(undefined);
  const laden = kachel.inhalt;
  useEffect(() => {
    let aktiv = true;
    laden().then((x) => aktiv && setV(x)).catch(() => aktiv && setV(null));
    return () => { aktiv = false; };
  }, [laden]);

  const bloecke = Array.isArray(v) ? v : null, einzeln = v && !Array.isArray(v) ? v : null;
  const kachelKnopf = (
    <button type="button" className={`portal-tile${kachel.breit ? ' portal-tile--breit' : ''}`} onClick={onOpen} aria-label={kachel.text} data-start-anker={stern ? undefined : anker}>
      <div>
        <div className="portal-tile__title">{kachel.text}</div>
        {kachel.subtitle && <div className="portal-tile__subtitle">{kachel.subtitle}</div>}
        {zusatz && <div className="portal-tile__zusatz">{zusatz}</div>}
      </div>
      {bloecke ? (
        <div className="portal-tile__bloecke">
          {bloecke.map((b) => (
            <div key={b.name} className="portal-tile__block">
              <div className="portal-tile__block-name">{b.name}</div>
              <div className={`portal-tile__kpi-value portal-tile__kpi-value--${b.kpi.state ?? 'None'}`}>{b.kpi.value}</div>
              {b.kpi.label && <div className="portal-tile__kpi-label">{b.kpi.label}</div>}
              <BalkenZeile v={b} />
            </div>
          ))}
        </div>
      ) : (
        <div>
          <div className="portal-tile__foot">
            <Icon name={kachel.icon} className="portal-tile__icon" />
            {v === undefined && <div className="portal-tile__kpi"><div className="portal-tile__kpi-skeleton" /></div>}
            {einzeln && (
              <div className="portal-tile__kpi">
                <div className={`portal-tile__kpi-value portal-tile__kpi-value--${einzeln.kpi.state ?? 'None'}`}>{einzeln.kpi.value}</div>
                {einzeln.kpi.label && <div className="portal-tile__kpi-label">{einzeln.kpi.label}</div>}
              </div>
            )}
          </div>
          {einzeln && <BalkenZeile v={einzeln} />}
        </div>
      )}
    </button>
  );
  if (!stern) return kachelKnopf;
  return (
    <div className={`portal-tile-rahmen${kachel.breit ? ' portal-tile-rahmen--breit' : ''}`} data-start-anker={anker}>
      {kachelKnopf}
      <button type="button" className={`portal-tile__stern${stern.an ? ' portal-tile__stern--an' : ''}`} aria-pressed={stern.an} onClick={stern.onUmschalten}
              title={stern.an ? 'Aus den Favoriten lösen' : 'Als Favorit anpinnen'} aria-label={`${kachel.text}: ${stern.an ? 'aus den Favoriten lösen' : 'als Favorit anpinnen'}`}>
        <Icon name={stern.an ? 'favorite' : 'unfavorite'} />
      </button>
    </div>
  );
}
