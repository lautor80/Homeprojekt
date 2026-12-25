/**
 * Schrittleiste für Abläufe (Importe, Jahresabrechnung der Vermietung): zeigt, wo man steht und was erledigt ist.
 * Mit `onWahl` sind die Schritte anklickbar, sonst reine Anzeige.
 */
export interface Schritt { text: string; fertig?: boolean }

export function Schritte({ schritte, aktiv, name, onWahl }: { schritte: Schritt[]; /** 1 … n */ aktiv?: number; name: string; onWahl?: (nr: number) => void }) {
  return (
    <ol className="portal-import__schritte" aria-label={name}>
      {schritte.map((s, i) => {
        const inhalt = <>{s.fertig ? <span className="portal-import__nr" role="img" aria-label="erledigt">✓</span> : <span className="portal-import__nr">{i + 1}</span>}{s.text}</>;
        const klasse = `portal-import__schritt${aktiv === i + 1 ? ' portal-import__schritt--aktiv' : ''}${s.fertig ? ' portal-import__schritt--fertig' : ''}`;
        return onWahl
          ? <li key={s.text}><button type="button" className={`${klasse} portal-import__schritt--knopf`} aria-current={aktiv === i + 1 ? 'step' : undefined} onClick={() => onWahl(i + 1)}>{inhalt}</button></li>
          : <li key={s.text} className={klasse} aria-current={aktiv === i + 1 ? 'step' : undefined}>{inhalt}</li>;
      })}
    </ol>
  );
}
