import type { ReactNode } from 'react';
import { Button, Icon } from '@ui5/webcomponents-react';
import { MAX_EBENEN, quelleAmPfad, TYP_ICON, verknuepfungText, type FeldMitRef, type QuelleInfo } from '../werte/typen';

/**
 * Datenbaum des Designers „Auswertungen“ (#656): Felder der Start-Tabelle und darunter die Verknüpfungen „gehört zu“ (n:1),
 * aufklappbar bis MAX_EBENEN tief – z. B. Buchung › Konto › Tätigkeitsbereich. Die Felder selbst zeichnet der Designer
 * (feld), damit Klicken und Ziehen wie bisher funktionieren.
 */
export type Kind = NonNullable<QuelleInfo['kinder']>[number];

/** Gesperrter Weg (Stufe 3): sichtbar, aber nicht aufklappbar; der Grund steht im Tooltip und für Screenreader im Text */
function Gesperrt({ g }: { g: NonNullable<QuelleInfo['gesperrt']>[number] }) {
  return (
    <li>
      <span className="portal-aw__knoten portal-aw__knoten--gesperrt" title={g.grund}>
        <Icon name="locked" className="portal-aw__feld-icon" accessibleName="gesperrt" />
        <Icon name={g.art === 'EINS' ? 'chain-link' : 'list'} className="portal-aw__feld-icon" />
        <span className="portal-aw__knoten-text">{g.name}</span>
        <span className="portal-aw__grund">{g.grund}</span>
      </span>
    </li>
  );
}

export function Datenbaum({ quellen, start, offen, onUmschalten, feld, felder, onWert, onHat }: {
  quellen: QuelleInfo[];
  start: QuelleInfo;
  /** aufgeklappte Pfade („konto“, „konto.profitcenter“) */
  offen: Set<string>;
  onUmschalten: (pfad: string) => void;
  /** ein Feld als Knopf (Klicken/Ziehen) */
  feld: (f: FeldMitRef) => ReactNode;
  /** alle Felder mit Bezug (alleFelder) */
  felder: FeldMitRef[];
  /** „hat viele“: Wert je Zeile der Quelle anlegen (feld = null: Anzahl Einträge) */
  onWert?: (k: Kind, feld: { name: string; text: string } | null) => void;
  /** „hat viele“: Filter „hat Einträge“ anlegen */
  onHat?: (k: Kind) => void;
}) {
  const kinder = onWert ? (start.kinder ?? []) : [];
  const ast = (pfad: string, ebene: number, herkunft: string | null): ReactNode => {
    const q = quelleAmPfad(quellen, start, pfad);
    if (!q || ebene >= MAX_EBENEN) return null;
    // nicht direkt zurück zur Tabelle, von der man kommt (Mitglied › Verkauf › Mitglied)
    const vs = q.verknuepfungen.filter((v) => v.tabelle !== herkunft);
    const zu = (q.gesperrt ?? []).filter((g) => g.art === 'EINS' && g.grund && g.tabelle !== herkunft);
    if (!vs.length && !zu.length) return null;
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
        {zu.map((g) => <Gesperrt key={`-${g.feld}`} g={g} />)}
      </ul>
    );
  };
  const kinderZu = onWert ? (start.gesperrt ?? []).filter((g) => g.art === 'VIELE' && g.grund) : [];
  return (
    <>
      {ast('', 0, null)}
      {(kinder.length > 0 || kinderZu.length > 0) && (
        <ul className="portal-aw__baum" aria-label="Tabellen „hat viele“">
          {kinder.map((k) => {
            const p = `*${k.tabelle}.${k.feld}`;
            const auf = offen.has(p);
            const mehrfach = kinder.filter((x) => x.tabelle === k.tabelle).length > 1;
            return (
              <li key={p}>
                <button type="button" className="portal-aw__knoten" aria-expanded={auf} onClick={() => onUmschalten(p)}
                        title={`Zu einer Zeile von „${start.name}“ gehören mehrere Zeilen von „${k.name}“ (über ${k.feld}) – Werte werden je Zeile zusammengefasst`}>
                  <Icon name={auf ? 'navigation-down-arrow' : 'navigation-right-arrow'} className="portal-aw__feld-icon" />
                  <Icon name="list" className="portal-aw__feld-icon portal-aw__beziehung--viele" accessibleName="hat viele" />
                  <span className="portal-aw__knoten-text">{k.name}{mehrfach ? ` (${k.feld})` : ''}</span>
                  {k.personenbezogen && <Icon name="person-placeholder" className="portal-aw__feld-icon" title="personenbezogen" />}
                </button>
                {auf && (
                  <div className="portal-aw__felder portal-aw__felder--ast" role="list" aria-label={`Werte aus ${k.name}`}>
                    <span className="portal-muted portal-small">Wert je Zeile von „{start.name}“:</span>
                    <button type="button" role="listitem" className="portal-aw__feld portal-aw__feld--wert" onClick={() => onWert!(k, null)}>
                      <span className="portal-aw__feld-icon" aria-hidden="true">Σ</span>Anzahl Einträge
                    </button>
                    {k.felder.filter((f) => f.typ === 'ZAHL').map((f) => (
                      <button key={f.name} type="button" role="listitem" className="portal-aw__feld portal-aw__feld--wert" onClick={() => onWert!(k, f)}>
                        <Icon name={TYP_ICON[f.typ]} className="portal-aw__feld-icon" />{f.text}
                      </button>
                    ))}
                    {onHat && <Button design="Transparent" icon="filter" onClick={() => onHat(k)}>Nur mit Einträgen</Button>}
                  </div>
                )}
              </li>
            );
          })}
          {kinderZu.map((g) => <Gesperrt key={`-*${g.tabelle}.${g.feld}`} g={g} />)}
        </ul>
      )}
    </>
  );
}
