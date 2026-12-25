import { Button, Title } from '@ui5/webcomponents-react';
import { ANLEITUNG, type Erklaerung } from './anleitung';
import { UEBUNGEN } from './logik/uebungen';

/**
 * Tennissimulator – Textseiten der Anleitung (die Schritte auf dem Platz zeigt `Platz` mit einer `Lektion`) und die
 * Regeltabelle der Schwerpunkte. Welche Seite gerade dran ist, hält `Tennis`.
 */
export function Erklaerungen({ liste }: { liste: Erklaerung[] }) {
  return <dl>{liste.map((e) => <div key={e.titel}><dt>{e.titel}</dt><dd>{e.text}</dd></div>)}</dl>;
}

export function AnleitungSeite({ nr, onWeiter, onZurueck, onEnde }: { nr: number; onWeiter: () => void; onZurueck: () => void; onEnde: () => void }) {
  const s = ANLEITUNG[nr], letzter = nr === ANLEITUNG.length - 1;
  return (
    <section className="tco-tennis-block tco-tennis-anleitung" aria-label="Anleitung">
      <Title level="H4">{s.titel}</Title>
      {s.text?.map((t, i) => <p key={i}>{t}</p>)}
      {s.liste && <Erklaerungen liste={s.liste} />}
      <div className="tco-tennis-anleitung__fuss">
        <span className="portal-muted portal-small" role="status">Anleitung · Schritt {nr + 1} von {ANLEITUNG.length}</span>
        {!letzter && <Button design="Transparent" onClick={onEnde}>{nr === 0 ? 'Überspringen' : 'Anleitung beenden'}</Button>}
        {nr > 0 && <Button onClick={onZurueck}>Zurück</Button>}
        <Button design="Emphasized" onClick={letzter ? onEnde : onWeiter}>{nr === 0 ? 'Anleitung starten' : letzter ? 'Fertig' : 'Weiter'}</Button>
      </div>
    </section>
  );
}

/** Regeln aller Übungen: Schwerpunkt, was der Partner spielt, was den Punkt kostet */
export function SchwerpunktRegeln() {
  return (
    <div className="portal-tabrahmen">
      <table className="tco-tennis-regeln">
        <thead><tr><th scope="col">Übung</th><th scope="col">Schwerpunkt</th><th scope="col">Dein Partner</th><th scope="col">Punkt weg, wenn</th></tr></thead>
        <tbody>
          {UEBUNGEN.map((u) => <tr key={u.id}><th scope="row">{u.name}</th><td>{u.schwerpunkt.name}</td><td>{u.schwerpunkt.partnerText}</td><td>{u.schwerpunkt.verstossText}</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}
