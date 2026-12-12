import type { CSSProperties, ReactNode } from 'react';
import { Children, Fragment, isValidElement } from 'react';

/**
 * Filterzeile im Kopfbereich einer Seite (Beschriftung klein über dem Feld).
 * Kennzahlen (HeaderKpi) stehen gesammelt in einer eigenen Gruppe rechts (12.12.2026): Vorher lagen sie einzeln zwischen den
 * Filtern und jede schob sich mit margin-left:auto nach rechts – beim Umbruch (Handy, Tablet) entstand ein zerrissenes Raster.
 * Jetzt: am Rechner rechts neben den Filtern, auf dem Handy als sauberes Raster mit zwei Spalten (styles.css).
 */
export function Filters({ children }: { children: ReactNode }) {
  const aufloesen = (n: ReactNode): ReactNode[] => Children.toArray(n).flatMap((c) =>
    (isValidElement<{ children?: ReactNode }>(c) && c.type === Fragment ? aufloesen(c.props.children) : [c]));
  const alle = aufloesen(children);
  const istKpi = (c: ReactNode) => isValidElement(c) && c.type === HeaderKpi;
  const kpis = alle.filter(istKpi);
  return (
    <div className="portal-filters">
      {alle.filter((c) => !istKpi(c))}
      {/* ab vier Kennzahlen auf dem Tablet gleichmäßig verteilt (6 → 3 + 3 statt 5 + 1), Spaltenzahl für styles.css */}
      {kpis.length > 0 && (
        <div className="portal-filters__kennzahlen" data-viele={kpis.length > 3 || undefined}
             style={{ '--portal-kpi-spalten': kpis.length <= 4 ? kpis.length : Math.ceil(kpis.length / 2) } as CSSProperties}>{kpis}</div>
      )}
    </div>
  );
}

/** Ein Filterfeld; `end` schiebt es an den rechten Rand (z. B. für eine Kennzahl). */
export function Filter({ label, width, end, children }: { label: string; width?: string; end?: boolean; children: ReactNode }) {
  return (
    <div className={`portal-filter${end ? ' portal-filter--end' : ''}`} style={width ? { width } : undefined}>
      <div className="portal-filter__label">{label}</div>
      {children}
    </div>
  );
}

/** Kennzahl im Kopfbereich, z. B. „Gesamt offen 1.250,00 €“ */
export function HeaderKpi({ label, value, state = 'None' }: { label: string; value: ReactNode; state?: 'None' | 'Positive' | 'Negative' | 'Critical' }) {
  return (
    <div className="portal-filter portal-filter--end">
      <div className="portal-filter__label">{label}</div>
      <div className={`portal-kpi__value portal-kpi__value--${state}`}>{value}</div>
    </div>
  );
}
