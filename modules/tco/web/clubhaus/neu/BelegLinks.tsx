import { Link } from '@ui5/webcomponents-react';

/** Zugeordnete Paperless-Dokumente als Links; die Vorschau öffnet die Seite (ClubhausNeu), damit Klicks darin keine Tabellenzeile treffen */
export function BelegLinks({ doks, oeffnen }: { doks: (string | number)[]; oeffnen: (dok: string) => void }) {
  return <>{doks.map((d, i) => (
    <span key={d}>{i ? ', ' : ''}<Link accessibleName={`Beleg ${d} öffnen`} onClick={(e) => { e.stopPropagation(); oeffnen(String(d)); }}>{String(d)}</Link></span>
  ))}</>;
}
