import type { ReactNode } from 'react';
import { Icon } from '@ui5/webcomponents-react';
import { MAX_EBENEN, quelleAmPfad, verknuepfungText, type FeldMitRef, type QuelleInfo } from '../werte/typen';

/**
 * Datenbaum des Designers „Auswertungen“ (#656): Felder der Start-Tabelle und darunter die Verknüpfungen „gehört zu“ (n:1),
 * aufklappbar bis MAX_EBENEN tief – z. B. Buchung › Konto › Tätigkeitsbereich. Die Felder selbst zeichnet der Designer
 * (feld), damit Klicken und Ziehen wie bisher funktionieren.
 */
export function Datenbaum({ quellen, start, offen, onUmschalten, feld, felder }: {
  quellen: QuelleInfo[];
  start: QuelleInfo;
  /** aufgeklappte Pfade („konto“, „konto.profitcenter“) */
  offen: Set<string>;
  onUmschalten: (pfad: string) => void;
  /** ein Feld als Knopf (Klicken/Ziehen) */
  feld: (f: FeldMitRef) => ReactNode;
  /** alle Felder mit Bezug (alleFelder) */
  felder: FeldMitRef[];
}) {
  const ast = (pfad: string, ebene: number, herkunft: string | null): ReactNode => {
    const q = quelleAmPfad(quellen, start, pfad);
    if (!q || ebene >= MAX_EBENEN) return null;
    // nicht direkt zurück zur Tabelle, von der man kommt (Mitglied › Verkauf › Mitglied)
    const vs = q.verknuepfungen.filter((v) => v.tabelle !== herkunft);
    if (!vs.length) return null;
    return (
      <ul className="portal-aw__baum">
        {vs.map((v) => {
          const p = pfad ? `${pfad}.${v.feld}` : v.feld;
          const auf = offen.has(p);
          const ziel = quellen.find((x) => x.tabelle === v.tabelle);
          const text = verknuepfungText(q, v);
          return (
            <li key={p}>
              <button type="button" className="portal-aw__knoten" aria-expanded={auf} onClick={() => onUmschalten(p)}
                      title={`${q.name} gehört zu ${v.name} (über ${v.feld})`}>
                <Icon name={auf ? 'navigation-down-arrow' : 'navigation-right-arrow'} className="portal-aw__feld-icon" />
                <Icon name="chain-link" className="portal-aw__feld-icon portal-aw__beziehung" accessibleName="gehört zu" />
                <span className="portal-aw__knoten-text">{text}</span>
                {ziel?.personenbezogen && <Icon name="person-placeholder" className="portal-aw__feld-icon" title="personenbezogen" />}
              </button>
              {auf && (
                <>
                  <div className="portal-aw__felder portal-aw__felder--ast" role="list" aria-label={`Felder von ${text}`}>
                    {felder.filter((f) => f.ref.slice(0, f.ref.lastIndexOf('.')) === p).map(feld)}
                  </div>
                  {ast(p, ebene + 1, q.tabelle)}
                </>
              )}
            </li>
          );
        })}
      </ul>
    );
  };
  return <>{ast('', 0, null)}</>;
}
