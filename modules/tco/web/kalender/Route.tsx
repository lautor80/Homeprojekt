import { useEffect, useState } from 'react';
import { Button, Icon } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { toast } from '@core/toast';
import { TCO } from '../util';
import type { RouteDaten } from '../../server/kalender/route';

/**
 * Vereinskalender, Anfahrt (20.12.2026): Block „Route“ oben in der Seitenleiste – Karte (OpenStreetMap-Kacheln über das Portal)
 * mit der Strecke vom Clubhaus zum Spielort, Kilometer und Fahrzeit, „Da sein“ und „Losfahren“, Knöpfe „Route ab Clubhaus“,
 * „Ab meinem Standort“ und „Teilen“.
 */
const K = `${TCO}/kalender`;

/** Route eines Termins laden (nur, wenn `an`) */
export function useRoute(id: number, an: boolean) {
  const [r, setR] = useState<RouteDaten | null>(null);
  useEffect(() => {
    if (!an) { setR(null); return; }
    api.get<{ route: RouteDaten | null }>(`${K}/${id}/route`).then((x) => setR(x.route)).catch(() => setR(null));
  }, [id, an]);
  return r;
}

const ca = (r: RouteDaten) => (r.quelle === 'OSRM' ? '' : 'ca. ');
export const routeKurz = (r: RouteDaten) => `${ca(r)}${r.minuten} Min. · losfahren ${r.losfahren}`;

// Web-Mercator: Pixel auf Zoomstufe z
const px = (lng: number, z: number) => ((lng + 180) / 360) * 256 * 2 ** z;
const py = (lat: number, z: number) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z;
};

/** Karte als SVG: Kacheln als Bilder, darüber die Strecke, Start (Kreis) und Ziel (Punkt) */
export function RoutenKarte({ r, breite = 360, hoehe = 170 }: { r: RouteDaten; breite?: number; hoehe?: number }) {
  const pkt = r.linie.length ? r.linie : [[r.start.lat, r.start.lng], [r.ziel.lat, r.ziel.lng]] as [number, number][];
  const lats = pkt.map((p) => p[0]), lngs = pkt.map((p) => p[1]);
  const [n, s, w, o] = [Math.max(...lats), Math.min(...lats), Math.min(...lngs), Math.max(...lngs)];
  let z = 15;
  while (z > 5 && (px(o, z) - px(w, z) > breite - 50 || py(s, z) - py(n, z) > hoehe - 50)) z--;
  const cx = (px(w, z) + px(o, z)) / 2, cy = (py(n, z) + py(s, z)) / 2;
  const x0 = cx - breite / 2, y0 = cy - hoehe / 2;
  const kacheln: { x: number; y: number }[] = [];
  for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + breite) / 256); tx++)
    for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + hoehe) / 256); ty++) kacheln.push({ x: tx, y: ty });
  const P = (lat: number, lng: number) => [px(lng, z) - x0, py(lat, z) - y0] as const;
  const linie = pkt.map(([la, ln]) => P(la, ln).map((v) => v.toFixed(1)).join(',')).join(' ');
  const [sx, sy] = P(r.start.lat, r.start.lng), [zx, zy] = P(r.ziel.lat, r.ziel.lng);
  return (
    <a className="portal-route__karte" href={r.links.ab_clubhaus} target="_blank" rel="noreferrer" title="Route in Google Maps öffnen">
      <svg viewBox={`0 0 ${breite} ${hoehe}`} role="img" aria-label={`Karte: ${r.start.name} nach ${r.ziel.name}`}>
        {kacheln.map((k) => (
          <image key={`${k.x}-${k.y}`} href={`${K}/karte/${z}/${k.x}/${k.y}`}
                 x={k.x * 256 - x0} y={k.y * 256 - y0} width={256} height={256}
                 onError={(ev) => { (ev.currentTarget as SVGImageElement).style.display = 'none'; }} />
        ))}
        <polyline points={linie} fill="none" stroke="#fff" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" opacity={0.85} />
        <polyline points={linie} fill="none" stroke="#0a6ed1" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={r.quelle === 'OSRM' ? undefined : '6 5'} />
        <circle cx={sx} cy={sy} r={6} fill="#fff" stroke="#0854a0" strokeWidth={3} />
        <circle cx={zx} cy={zy} r={7} fill="#d20a0a" stroke="#fff" strokeWidth={2} />
      </svg>
      <span className="portal-route__osm">{r.quelle === 'OSRM' ? '© OpenStreetMap · Route: OSRM/FOSSGIS' : '© OpenStreetMap'}</span>
    </a>
  );
}

export function RouteBlock({ r, titel }: { r: RouteDaten; titel: string }) {
  async function teilen() {
    const text = `${titel}: ${r.start.name} → ${r.ziel.name}, ${ca(r)}${r.km} km / ${r.minuten} Min. Da sein ${r.da_sein}, losfahren spätestens ${r.losfahren}.`;
    const nav = navigator as Navigator & { share?: (d: { title?: string; text?: string; url?: string }) => Promise<void> };
    try {
      if (nav.share) { await nav.share({ title: titel, text, url: r.links.ab_clubhaus }); return; }
      await navigator.clipboard.writeText(`${text}\n${r.links.ab_clubhaus}`);
      toast('Route kopiert – zum Beispiel in WhatsApp einfügen.', 4000);
    } catch { /* abgebrochen */ }
  }
  return (
    <div className="portal-route">
      <RoutenKarte r={r} />
      <div className="portal-route__info">
        <strong className="portal-route__weg">{r.start.name} <Icon name="arrow-right" className="portal-fg__ico" /> {r.ziel.name}</strong>
        <span className="portal-small">{ca(r)}{r.km.toLocaleString('de-DE')} km · {ca(r)}{r.minuten} Min.{r.ziel.adresse ? ` · ${r.ziel.adresse}` : ''}</span>
        <div className="portal-route__zeiten">
          <span>Spielbeginn</span><strong>{r.beginn}</strong>
          <span>Da sein</span><strong>{r.da_sein} <span className="portal-muted portal-small">({r.vorlauf_minuten} Min. vorher)</span></strong>
          <span>Losfahren</span><strong>spätestens {r.losfahren}</strong>
        </div>
        {r.quelle !== 'OSRM' && <span className="portal-muted portal-small">Fahrzeit geschätzt (Luftlinie).</span>}
        {r.ziel.hinweis && <span className="portal-muted portal-small">Hinweis: {r.ziel.hinweis}</span>}
        <div className="portal-fg__knoepfe">
          <Button design="Emphasized" icon="journey-depart" onClick={() => window.open(r.links.ab_clubhaus, '_blank', 'noopener')}>Route ab {r.start.name}</Button>
          <Button icon="locate-me" onClick={() => window.open(r.links.ab_standort, '_blank', 'noopener')}>Ab meinem Standort</Button>
          <Button icon="share" design="Transparent" onClick={teilen}>Teilen</Button>
        </div>
      </div>
    </div>
  );
}
