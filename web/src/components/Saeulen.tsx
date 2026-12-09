import { achse, FARBE, GRID, TEXT, beschriftungsSchritt, zeichenBreite } from './diagramm';
import { useBreite } from './useBreite';

/**
 * Einfaches Säulendiagramm einer Reihe über eine Zeitleiste (Kern, ohne Zusatzbibliothek) – Aufbau wie
 * modules/tco/web/zaehler/Diagramme.tsx (SaeulenDiagramm): Theme-Farben, Raster, Achse, Wert als Tooltip (<title>),
 * gezeichnet in der gemessenen Breite (useBreite) – die Schrift bleibt auf dem Handy lesbar. Beschriftung jeder n-ten Säule, damit
 * sich die Texte nicht überlappen.
 */
export function Saeulen({ titel, punkte, achsenText, tooltip, farbe = 1 }: {
  titel: string;
  punkte: { key: string; label: string; wert: number }[];
  /** Beschriftung der Werteachse (z. B. „12 Tsd.“) */
  achsenText: (v: number) => string;
  /** Tooltip je Säule */
  tooltip: (i: number) => string;
  /** Farbnummer 1…11 */
  farbe?: number;
}) {
  const [ref, breite] = useBreite();
  if (!punkte.length) return null;
  const W = zeichenBreite(breite, 960), schmal = W < 500;
  const H = schmal ? 220 : 260, L = schmal ? 52 : 64, R = 10, T = 12, B = 30;
  const a = achse(0, Math.max(1e-9, ...punkte.map((p) => p.wert)));
  const slot = (W - L - R) / punkte.length, bw = Math.max(1.5, slot * 0.72);
  const y = (v: number) => T + (H - T - B) * (1 - (v - a.lo) / (a.hi - a.lo || 1));
  const jede = beschriftungsSchritt(punkte.length, W - L - R, Math.max(...punkte.map((p) => p.label.length)));
  return (
    <div className="portal-saeulen" ref={ref}>
      {breite > 0 && <svg viewBox={`0 0 ${W} ${H}`} fontFamily="var(--sapFontFamily)" role="img" aria-label={titel}>
        <title>{titel}</title>
        {a.linien.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v === 0 ? TEXT : GRID} strokeWidth={1} />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize={10} fill={TEXT}>{achsenText(v)}</text>
          </g>
        ))}
        {punkte.map((p, i) => (
          <g key={p.key}>
            {/* volle Höhe als Trefferfläche: Tooltip auch bei kleinen Säulen */}
            <rect x={L + slot * i} y={T} width={slot} height={H - T - B} fill="transparent"><title>{tooltip(i)}</title></rect>
            {p.wert > 0 && (
              <rect x={L + slot * i + (slot - bw) / 2} y={y(p.wert)} width={bw} height={Math.max(1, y(0) - y(p.wert))} rx={Math.min(3, bw / 2)}
                    fill={FARBE(farbe)} pointerEvents="none" />
            )}
            {i % jede === 0 && <text x={L + slot * i + slot / 2} y={H - 10} textAnchor="middle" fontSize={10} fill={TEXT}>{p.label}</text>}
          </g>
        ))}
      </svg>}
    </div>
  );
}
