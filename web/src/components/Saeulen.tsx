import { achse, DUNKEL, FARBE, GRID, TEXT, beschriftungsSchritt, legende, zeichenBreite } from './diagramm';
import { useBreite, useUnterGrenze } from './useBreite';

/** Teil einer gestapelten Säule: Name (Legende), Farbe (Nummer 1…11 der Palette oder CSS-Farbe), Wert je Säule; blass = nur angedeutet */
export interface SaeulenStapel { name: string; farbe: number | string; werte: number[]; blass?: boolean }
/** Linie über den Säulen als Stufe je Säule (z. B. ein Angebot oder Ziel); null = an dieser Säule keine */
export interface SaeulenLinie { name: string; werte: (number | null)[] }

/**
 * Säulendiagramm über eine Zeitleiste (Kern, ohne Zusatzbibliothek) – Aufbau wie
 * modules/tco/web/zaehler/Diagramme.tsx (SaeulenDiagramm): Theme-Farben, Raster, Achse, Wert als Tooltip (<title>),
 * gezeichnet in der gemessenen Breite (useBreite) – die Schrift bleibt auf dem Handy lesbar. Beschriftung jeder n-ten Säule, damit
 * sich die Texte nicht überlappen.
 *
 * Eine Reihe: `wert` je Punkt. Gestapelt: `stapel` (Teile von unten nach oben, dann mit Legende); dazu optional eine `linie`
 * als gestrichelte Stufe (z. B. Kapazitätsplanung: Bedarf gestapelt, Angebot als Linie). `onKlick` macht die Säulen anklickbar.
 */
export function Saeulen({ titel, punkte, achsenText, tooltip, farbe = 1, stapel, linie, onKlick, gewaehlt, hoehe, ohneLegende }: {
  titel: string;
  punkte: { key: string; label: string; wert?: number }[];
  /** Beschriftung der Werteachse (z. B. „12 Tsd.“) */
  achsenText: (v: number) => string;
  /** Tooltip je Säule */
  tooltip: (i: number) => string;
  /** Farbnummer 1…11 (eine Reihe) */
  farbe?: number;
  stapel?: SaeulenStapel[];
  linie?: SaeulenLinie;
  onKlick?: (i: number) => void;
  /** hervorgehobene Säule */
  gewaehlt?: number | null;
  /** Höhe der Zeichenfläche in Pixeln (Vorgabe 260, schmal 220) – kleiner z. B. in einer Karte der Startseite */
  hoehe?: number;
  /** ohne Legende, wenn die Farben schon daneben erklärt sind */
  ohneLegende?: boolean;
}) {
  const [ref, breite] = useBreite();
  const schmal = useUnterGrenze(zeichenBreite(breite, 960), 500);
  if (!punkte.length) return null;
  const teile: SaeulenStapel[] = stapel ?? [{ name: titel, farbe, werte: punkte.map((p) => p.wert ?? 0) }];
  const summe = (i: number) => teile.reduce((s, t) => s + Math.max(0, t.werte[i] ?? 0), 0);
  const W = zeichenBreite(breite, 960);
  const L = schmal ? 52 : 64, R = 10, T = 12, B = 30;
  const namen = [...(stapel ? teile.map((t) => t.name) : []), ...(linie ? [linie.name] : [])];
  const leg = namen.length && !ohneLegende ? legende(namen, L, W - R, 0) : null;
  const H0 = hoehe ?? (schmal ? 220 : 260), H = H0 + (leg ? leg.hoehe + 6 : 0);
  const hoechst = Math.max(1e-9, ...punkte.map((_, i) => summe(i)), ...(linie?.werte.filter((v): v is number => v != null) ?? []));
  const a = achse(0, hoechst);
  const slot = (W - L - R) / punkte.length, bw = Math.max(1.5, slot * 0.72);
  const y = (v: number) => T + (H0 - T - B) * (1 - (v - a.lo) / (a.hi - a.lo || 1));
  const jede = beschriftungsSchritt(punkte.length, W - L - R, Math.max(...punkte.map((p) => p.label.length)));
  const fuellung = (f: number | string) => (typeof f === 'number' ? FARBE(f) : f);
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
        {punkte.map((p, i) => {
          let unten = 0;
          const x0 = L + slot * i + (slot - bw) / 2;
          return (
            <g key={p.key} style={onKlick ? { cursor: 'pointer' } : undefined} onClick={onKlick ? () => onKlick(i) : undefined}>
              {gewaehlt === i && <rect x={L + slot * i} y={T} width={slot} height={H0 - T - B} fill="var(--sapList_SelectionBackgroundColor, #ebf8ff)" />}
              {teile.map((t, k) => {
                const v = Math.max(0, t.werte[i] ?? 0);
                if (v <= 0) return null;
                const oben = unten + v, r = (
                  <rect key={k} x={x0} y={y(oben)} width={bw} height={Math.max(1, y(unten) - y(oben))} rx={k === teile.length - 1 || summe(i) === oben ? Math.min(3, bw / 2) : 0}
                        fill={fuellung(t.farbe)} fillOpacity={t.blass ? 0.3 : 1} stroke={t.blass ? fuellung(t.farbe) : 'none'} strokeDasharray={t.blass ? '3 2' : undefined} pointerEvents="none" />
                );
                unten = oben;
                return r;
              })}
              {linie && linie.werte[i] != null && (
                <line x1={L + slot * i + 1} x2={L + slot * (i + 1) - 1} y1={y(linie.werte[i]!)} y2={y(linie.werte[i]!)} stroke={DUNKEL} strokeWidth={2} strokeDasharray="5 3" pointerEvents="none" />
              )}
              {/* volle Höhe als Trefferfläche: Tooltip auch bei kleinen Säulen */}
              <rect x={L + slot * i} y={T} width={slot} height={H0 - T - B} fill="transparent"><title>{tooltip(i)}</title></rect>
              {i % jede === 0 && <text x={L + slot * i + slot / 2} y={H0 - 10} textAnchor="middle" fontSize={10} fill={TEXT}>{p.label}</text>}
            </g>
          );
        })}
        {leg && namen.map((n, k) => {
          const pos = leg.pos[k], istLinie = !!linie && k === namen.length - 1, t = teile[k];
          return (
            <g key={n} transform={`translate(0 ${H0 + 6})`}>
              {istLinie ? <line x1={pos.x} x2={pos.x + 14} y1={pos.y + 9} y2={pos.y + 9} stroke={DUNKEL} strokeWidth={2} strokeDasharray="5 3" />
                : <rect x={pos.x} y={pos.y + 3} width={14} height={12} rx={2} fill={fuellung(t.farbe)} fillOpacity={t.blass ? 0.3 : 1} stroke={t.blass ? fuellung(t.farbe) : 'none'} />}
              <text x={pos.x + 20} y={pos.y + 13} fontSize={11} fill={TEXT}>{n}</text>
            </g>
          );
        })}
      </svg>}
    </div>
  );
}
