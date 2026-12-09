import { Icon } from '@ui5/webcomponents-react';
import type { Kpi } from './typen';
import { KpiVarianten } from './KpiVarianten';

/**
 * KPI-Kachel wie sap.m.GenericTile (TwoByOne) mit NumericContent: Titel/Untertitel oben,
 * Wert groß mit Einheit, Veränderung und Trendpfeil, Fußzeile unten (Port von render_tile).
 */
/** `app`: die Kachel springt in diese App (Vereinsübersicht) – Pfeil unten rechts und Hinweis für Screenreader */
export function KpiTile({ kpi, onPress, onVariante, app }: { kpi: Kpi; onPress?: () => void; onVariante?: (key: string) => void; app?: string }) {
  const state = kpi.todo ? 'None' : kpi.state;
  const trend = !kpi.todo && kpi.trend !== 'None' ? kpi.trend : null;
  const press = (kpi.hasDetail || app) && onPress ? onPress : undefined;
  const klasse = `portal-kpitile${press ? ' portal-kpitile--press' : ''}${kpi.todo ? ' portal-kpitile--todo' : ''}`;
  const inhalt = (
    <>
      <div>
        <div className="portal-kpitile__title">{kpi.title}</div>
        {kpi.subtitle && <div className="portal-kpitile__subtitle">{kpi.subtitle}</div>}
      </div>
      <div className="portal-kpitile__content">
        <div className="portal-kpitile__number">
          <span className={`portal-kpitile__value portal-kpitile__value--${state}`}>{kpi.value}</span>
          {kpi.delta && <span className="portal-kpitile__scale">{kpi.delta}</span>}
          {trend && <Icon name={trend === 'Up' ? 'trend-up' : 'trend-down'} className={`portal-kpitile__trend portal-kpitile__trend--${state}`} />}
        </div>
        {/* mit Auswahl (z. B. Zeitraum) steht sie an der Stelle des Symbols – die Kachel bleibt gleich hoch */}
        {kpi.varianten?.length && onVariante ? <KpiVarianten kpi={kpi} onVariante={onVariante} />
          : kpi.icon && <Icon name={kpi.icon} className="portal-kpitile__icon" />}
      </div>
      <div className="portal-kpitile__foot">
        <span className="portal-kpitile__footer" title={kpi.details}>{kpi.todo ? `${kpi.details} (Platzhalter)` : kpi.details}</span>
        {kpi.unit && <span className="portal-kpitile__unit">{kpi.unit}</span>}
        {press && <Icon name={kpi.hasDetail ? 'detail-view' : 'navigation-right-arrow'} className="portal-kpitile__pfeil" />}
      </div>
    </>
  );
  if (press) {
    return <button type="button" className={klasse} onClick={press} aria-label={`${kpi.title}: ${kpi.hasDetail ? 'Details anzeigen' : `${app} öffnen`}`} title={kpi.hasDetail ? 'Details anzeigen' : `${app} öffnen`}>{inhalt}</button>;
  }
  return <div className={klasse}>{inhalt}</div>;
}
