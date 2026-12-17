import './heatmap.css';

/**
 * Heatmap (Kern, ohne Zusatzbibliothek): Matrix Zeilen × Spalten, Hintergrund je Zelle nach dem Wert zwischen min und max
 * (color-mix aus Listenhintergrund und Akzentfarbe). Für die Hallenauswertung (Wochentag × Uhrzeit) und die Darstellung „Heatmap“
 * im Auswertungs-Designer. null = keine Daten (schraffiert). `onKlick` macht die Zellen anklickbar (Tastatur über button).
 */
export function Heatmap({ titel, zeilen, spalten, werte, text, tooltip, min, max, farbe = 'var(--sapChart_OrderedColor_2, #e2701f)', onKlick, gewaehlt, skala, ohneZahl }: {
  titel: string;
  zeilen: string[];
  spalten: string[];
  /** werte[zeile][spalte] */
  werte: (number | null)[][];
  /** Text in der Zelle */
  text: (v: number) => string;
  /** Tooltip der Zelle */
  tooltip?: (zeile: number, spalte: number, v: number | null) => string;
  /** Skala; ohne Angabe kleinster bzw. größter Wert */
  min?: number; max?: number;
  farbe?: string;
  onKlick?: (zeile: number, spalte: number) => void;
  gewaehlt?: [number, number] | null;
  /** Beschriftung der Skala (links, rechts) */
  skala?: [string, string];
  /** nur Farbe, keine Zahl (schmale Darstellung) */
  ohneZahl?: boolean;
}) {
  const alle = werte.flat().filter((v): v is number => v !== null);
  if (!zeilen.length || !spalten.length) return null;
  const lo = min ?? (alle.length ? Math.min(...alle) : 0);
  const hi = max ?? (alle.length ? Math.max(...alle) : 1);
  const anteil = (v: number) => (hi === lo ? (v > 0 ? 1 : 0) : Math.max(0, Math.min(1, (v - lo) / (hi - lo))));
  return (
    <div className="portal-heatmap" style={{ ['--portal-heatmap-farbe' as string]: farbe }}>
      <div className="portal-heatmap__raster" role="table" aria-label={titel}
           style={{ gridTemplateColumns: `max-content repeat(${spalten.length}, minmax(2.25rem, 1fr))` }}>
        <div role="row" style={{ display: 'contents' }}>
          <span role="columnheader" />
          {spalten.map((s) => <span key={s} role="columnheader" className="portal-heatmap__kopf">{s}</span>)}
        </div>
        {zeilen.map((z, i) => (
          <div key={z} role="row" style={{ display: 'contents' }}>
            <span role="rowheader" className="portal-heatmap__zeile">{z}</span>
            {spalten.map((s, j) => {
              const v = werte[i]?.[j] ?? null;
              const a = v === null ? 0 : anteil(v);
              const klasse = `portal-heatmap__zelle${v === null ? ' portal-heatmap__zelle--leer' : a > 0.6 ? ' portal-heatmap__zelle--hell' : ''}`
                + (gewaehlt && gewaehlt[0] === i && gewaehlt[1] === j ? ' portal-heatmap__zelle--gewaehlt' : '');
              const stil = v === null ? undefined : { background: `color-mix(in srgb, ${farbe} ${Math.round(8 + a * 92)}%, var(--sapList_Background, #fff))` };
              const titelZ = tooltip ? tooltip(i, j, v) : `${z} · ${s}: ${v === null ? 'keine Daten' : text(v)}`;
              const inhalt = v === null || ohneZahl ? '' : text(v);
              return onKlick
                ? <button key={s} type="button" role="cell" className={klasse} style={stil} title={titelZ} aria-label={titelZ} onClick={() => onKlick(i, j)}>{inhalt}</button>
                : <span key={s} role="cell" className={klasse} style={stil} title={titelZ}>{inhalt}</span>;
            })}
          </div>
        ))}
      </div>
      <div className="portal-heatmap__skala">
        <span>{skala?.[0] ?? text(lo)}</span><span className="portal-heatmap__verlauf" /><span>{skala?.[1] ?? text(hi)}</span>
      </div>
    </div>
  );
}
