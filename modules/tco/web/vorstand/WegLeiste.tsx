import type { WegStation } from '../../server/vorstand/weg-regeln';
import './weg.css';

export type { WegStation };

/**
 * Weg-Leiste (Zusammenspiel, Punkt 7): Thema → Sitzung bzw. Umlauf → Beschluss → Projekt → Aufgaben → Abschluss.
 * Steht oben im Thema und im Projekt. Stationen mit Ziel sind anklickbar (onZiel), „Aufgaben“ springt über onAufgaben.
 */
export function WegLeiste({ stationen, onZiel, onAufgaben, style }: {
  stationen: WegStation[] | null | undefined; onZiel?: (z: NonNullable<WegStation['ziel']>) => void; onAufgaben?: () => void; style?: React.CSSProperties;
}) {
  if (!stationen?.length) return null;
  return (
    <ol className="portal-weg" aria-label="Weg des Vorhabens" style={style}>
      {stationen.map((s) => {
        const klick = s.art === 'AUFGABEN' ? onAufgaben : s.ziel && onZiel ? () => onZiel(s.ziel!) : undefined;
        const inhalt = <><b>{s.titel}</b><span>{s.text}</span></>;
        const stand = s.stand === 'FERTIG' ? 'erledigt' : s.stand === 'AKTIV' ? 'ist dran' : 'offen';
        return (
          <li key={s.art} className={`portal-weg__station portal-weg__station--${s.stand.toLowerCase()}`} aria-current={s.stand === 'AKTIV' ? 'step' : undefined}>
            {klick ? <button type="button" onClick={klick} title={`${s.titel}: ${s.text} (${stand}) – öffnen`}>{inhalt}</button> : <div title={`${s.titel}: ${s.text} (${stand})`}>{inhalt}</div>}
          </li>
        );
      })}
    </ol>
  );
}
