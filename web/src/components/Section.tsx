import { useId, useState, type ReactNode } from 'react';
import { Icon } from '@ui5/webcomponents-react';

interface Props {
  title?: string;
  /** Anzahl hinter dem Titel, z. B. Zeilen einer Tabelle */
  count?: number | string;
  /** Symbole/Status direkt neben dem Titel */
  status?: ReactNode;
  /** Buttons rechts in der Titelzeile */
  actions?: ReactNode;
  /** Inhalt ohne Innenabstand (Tabellen, Listen) */
  flush?: boolean;
  /** Ohne Karte – nur Titelzeile und Inhalt */
  plain?: boolean;
  /** Titelzeile klappt den Inhalt auf und zu; beim Öffnen der Seite immer geschlossen */
  einklappbar?: boolean;
  /** mit `einklappbar`: zu Beginn offen statt geschlossen (z. B. nur wenige Einträge) */
  anfangsOffen?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Abschnitt im Stil einer Fiori Object Page: weiße Karte mit Titelzeile,
 * optionaler Anzahl, Status und Aktionen. Ersetzt die Kombination
 * Panel + Toolbar + Title in den Modulseiten. Mit `einklappbar` ist der Inhalt zunächst zu und öffnet sich über die Titelzeile.
 */
export function Section({ title, count, status, actions, flush, plain, einklappbar, anfangsOffen, className, children }: Props) {
  const hatKopf = title || status || actions;
  const [offen, setOffen] = useState(!!anfangsOffen);
  const id = useId();
  const zu = !!einklappbar && !offen;
  const titel = <>{title}{count !== undefined && <span className="portal-section__count"> ({count})</span>}</>;
  return (
    <section className={`portal-section${plain ? ' portal-section--plain' : ''}${zu ? ' portal-section--zu' : ''}${className ? ` ${className}` : ''}`}>
      {hatKopf && (
        <div className="portal-section__head">
          {title && (
            <h3 className="portal-section__title">
              {einklappbar ? (
                <button type="button" className="portal-section__klapp" aria-expanded={offen} aria-controls={id} onClick={() => setOffen(!offen)}>
                  <Icon name={offen ? 'navigation-down-arrow' : 'navigation-right-arrow'} />{titel}
                </button>
              ) : titel}
            </h3>
          )}
          {status}
          {actions && <div className="portal-section__actions">{actions}</div>}
        </div>
      )}
      {!zu && <div id={id} className={`portal-section__body${flush ? ' portal-section__body--flush' : ''}`}>{children}</div>}
    </section>
  );
}

/** Hinweistext für leere Abschnitte */
export function Empty({ children }: { children: ReactNode }) {
  return <div className="portal-empty">{children}</div>;
}
