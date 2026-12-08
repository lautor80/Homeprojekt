import { ObjectStatus } from '@ui5/webcomponents-react';
import { zeitpunkt, type Anmerkung } from './typen';
import './vorstand.css';

/** geteilte Anmerkungen, neueste oben (nur lesen) */
export function AnmerkungenKurz({ l }: { l: Pick<Anmerkung, 'id' | 'erstellt_von' | 'erstellt_am' | 'text' | 'art' | 'zurueckgenommen' | 'weg'>[] }) {
  if (!l.length) return null;
  return (
    <div className="portal-vs__anm">
      {[...l].reverse().map((a) => (
        <article key={a.id} className={`portal-vs__anm-eintrag portal-vs__anm-eintrag--${a.art.toLowerCase()}${a.zurueckgenommen ? ' portal-vs__anm-eintrag--zurueck' : ''}`}>
          <header><b>{a.erstellt_von}</b><span className="portal-muted">{zeitpunkt(a.erstellt_am)}</span>{a.zurueckgenommen && <ObjectStatus state="Critical">zurückgenommen</ObjectStatus>}</header>
          <div className="portal-vs__anm-text">{a.text}</div>
        </article>
      ))}
    </div>
  );
}

