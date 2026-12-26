import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@ui5/webcomponents-react';

/**
 * Flussgrafik (wie ein Belegfluss): Knoten als Karten mit farbiger Statusleiste links, verbunden durch Pfeile mit Beschriftung,
 * von links nach rechts nach Stufen angeordnet. Zoom (+/−), Einpassen. Wiederverwendbar – erste Nutzung: Beziehungen in der
 * Tabellenansicht (#641). Die Anordnung ergibt sich aus `stufe` (Spalte) und der Reihenfolge der Knoten; innerhalb einer Stufe
 * werden Knoten nahe an die Knoten gelegt, mit denen sie verbunden sind.
 */
export type FlussStatus = 'Positive' | 'Critical' | 'Negative' | 'Information' | 'None';
export interface FlussGrafikKnoten {
  id: string;
  /** Spalte von links nach rechts (darf negativ sein) */
  stufe: number;
  /** kleine Kopfzeile, z. B. „Rechnungen verwalten · rgkopf“ */
  kopf: string;
  /** Hauptzeile (fett), z. B. Schlüssel */
  titel: string;
  /** Zusatzzeile, z. B. Name und Status */
  text?: string;
  status?: FlussStatus;
  /** blass (z. B. „+ 5 weitere“) */
  blass?: boolean;
}
export interface FlussGrafikKante { von: string; nach: string; text?: string; gestrichelt?: boolean }

const B = 230; const H = 66; const ABST_X = 100; const ABST_Y = 20; const RAND = 24;
const FARBE: Record<FlussStatus, string> = {
  Positive: 'var(--sapPositiveColor)', Critical: 'var(--sapCriticalColor)', Negative: 'var(--sapNegativeColor)',
  Information: 'var(--sapInformativeColor)', None: 'var(--sapNeutralBorderColor)',
};
const kuerzen = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function Flussgrafik({ knoten, kanten, aktiv, onKlick, hoehe = 'calc(100vh - 360px)' }: {
  knoten: FlussGrafikKnoten[]; kanten: FlussGrafikKante[]; aktiv?: string | null; onKlick?: (id: string) => void; hoehe?: string;
}) {
  // ------------------------------------------------------------ Anordnung
  const lage = useMemo(() => {
    const stufen = [...new Set(knoten.map((k) => k.stufe))].sort((a, b) => a - b);
    const nachbarn = new Map<string, string[]>();
    for (const k of kanten) {
      nachbarn.set(k.von, [...(nachbarn.get(k.von) ?? []), k.nach]);
      nachbarn.set(k.nach, [...(nachbarn.get(k.nach) ?? []), k.von]);
    }
    const y = new Map<string, number>();
    const spalten = new Map(stufen.map((s) => [s, knoten.filter((k) => k.stufe === s)]));
    // von der Stufe mit den meisten Knoten nahe 0 nach außen: Knoten nach mittlerer Lage ihrer schon gesetzten Nachbarn ordnen
    const reihenfolge = [...stufen].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
    for (const s of reihenfolge) {
      const liste = spalten.get(s)!;
      const schwer = (k: FlussGrafikKnoten) => {
        const ys = (nachbarn.get(k.id) ?? []).map((n) => y.get(n)).filter((v): v is number => v !== undefined);
        return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : Infinity;
      };
      const sortiert = liste.map((k, i) => ({ k, i, w: schwer(k) })).sort((a, b) => (a.w === b.w ? a.i - b.i : a.w - b.w));
      sortiert.forEach(({ k }, i) => y.set(k.id, i));
    }
    const maxZeilen = Math.max(1, ...[...spalten.values()].map((l) => l.length));
    const pos = new Map<string, { x: number; y: number }>();
    for (const s of stufen) {
      const liste = spalten.get(s)!;
      const versatz = ((maxZeilen - liste.length) * (H + ABST_Y)) / 2;
      for (const k of liste) pos.set(k.id, { x: RAND + stufen.indexOf(s) * (B + ABST_X), y: RAND + versatz + y.get(k.id)! * (H + ABST_Y) });
    }
    return { pos, breite: RAND * 2 + stufen.length * B + Math.max(0, stufen.length - 1) * ABST_X, hoehe: RAND * 2 + maxZeilen * H + (maxZeilen - 1) * ABST_Y };
  }, [knoten, kanten]);

  // ------------------------------------------------------------ Zoom
  const rahmen = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const einpassen = () => {
    const r = rahmen.current;
    if (!r) return;
    setZoom(Math.max(0.2, Math.min(1.5, (r.clientWidth - 8) / lage.breite, (r.clientHeight - 8) / lage.hoehe)));
  };
  // bei neuer Grafik (andere Knotenzahl) in der Breite einpassen (lesbar bleiben: 70–100 %), in der Höhe wird gescrollt
  const anzahl = knoten.length;
  useEffect(() => {
    const r = rahmen.current;
    if (r) setZoom(Math.max(0.7, Math.min(1, (r.clientWidth - 8) / lage.breite)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anzahl]);

  return (
    <div style={{ position: 'relative', border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem', background: 'var(--sapBackgroundColor)' }}>
      <div style={{ position: 'absolute', right: '0.5rem', top: '0.5rem', display: 'grid', gap: '0.25rem', zIndex: 1 }}>
        <Button icon="add" tooltip="Vergrößern" onClick={() => setZoom((z) => Math.min(3, z * 1.25))} />
        <Button icon="less" tooltip="Verkleinern" onClick={() => setZoom((z) => Math.max(0.2, z / 1.25))} />
        <Button icon="full-screen" tooltip="Einpassen" onClick={einpassen} />
      </div>
      <div ref={rahmen} style={{ overflow: 'auto', height: hoehe, minHeight: '16rem' }}>
        <svg width={lage.breite * zoom} height={lage.hoehe * zoom} viewBox={`0 0 ${lage.breite} ${lage.hoehe}`} role="img" aria-label="Flussgrafik"
             style={{ display: 'block', fontFamily: 'var(--sapFontFamily)' }}>
          <defs>
            <marker id="fluss-pfeil" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="var(--sapContent_IconColor)" />
            </marker>
          </defs>
          {kanten.map((k, i) => {
            const a = lage.pos.get(k.von); const b = lage.pos.get(k.nach);
            if (!a || !b) return null;
            const x1 = a.x + B; const y1 = a.y + H / 2; const x2 = b.x; const y2 = b.y + H / 2;
            // rechtwinklig: waagerecht bis zur Mitte des Abstands, senkrecht, waagerecht zum Ziel; rückwärts als Bogen
            const vorwaerts = x2 > x1;
            const mx = x1 + ABST_X / 2 - 10;
            const d = vorwaerts ? `M${x1},${y1} H${mx} V${y2} H${x2 - 2}`
              : `M${a.x + B / 2},${a.y + H} C${a.x + B / 2},${a.y + H + 60} ${b.x + B / 2},${b.y + H + 60} ${b.x + B / 2},${b.y + H + 2}`;
            return (
              <g key={i}>
                <path d={d} fill="none" stroke="var(--sapContent_IconColor)" strokeWidth={1.3} strokeDasharray={k.gestrichelt ? '5 4' : undefined} markerEnd="url(#fluss-pfeil)" />
                {k.text && vorwaerts && (
                  <text x={mx + 4} y={y2 - 5} fontSize={10} fill="var(--sapContent_LabelColor)">{kuerzen(k.text, 16)}</text>
                )}
              </g>
            );
          })}
          {knoten.map((k) => {
            const p = lage.pos.get(k.id)!;
            const istAktiv = k.id === aktiv;
            return (
              <g key={k.id} transform={`translate(${p.x},${p.y})`} style={{ cursor: onKlick ? 'pointer' : undefined, opacity: k.blass ? 0.6 : 1 }}
                 role={onKlick ? 'button' : undefined} tabIndex={onKlick ? 0 : undefined} aria-label={`${k.kopf} ${k.titel} ${k.text ?? ''}`}
                 onClick={() => onKlick?.(k.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onKlick?.(k.id); } }}>
                <title>{[k.kopf, k.titel, k.text].filter(Boolean).join('\n')}</title>
                <rect width={B} height={H} rx={6} fill="var(--sapTile_Background)"
                      stroke={istAktiv ? 'var(--sapSelectedColor)' : 'var(--sapTile_BorderColor)'} strokeWidth={istAktiv ? 2.5 : 1} />
                <rect width={5} height={H} rx={2} fill={FARBE[k.status ?? 'None']} />
                <text x={B / 2 + 2} y={18} textAnchor="middle" fontSize={10.5} fill="var(--sapContent_LabelColor)">{kuerzen(k.kopf, 38)}</text>
                <text x={B / 2 + 2} y={37} textAnchor="middle" fontSize={12.5} fontWeight={600} fill="var(--sapTextColor)">{kuerzen(k.titel, 30)}</text>
                {k.text && <text x={B / 2 + 2} y={55} textAnchor="middle" fontSize={11} fill="var(--sapTextColor)">{kuerzen(k.text, 36)}</text>}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
