import { CheckBox, MessageStrip } from '@ui5/webcomponents-react';
import { gebuehrText } from '../../server/fi/sumup-gebuehr';
import { gebuehrFrage, type Row } from './bankimport';

/** Rückfrage bei auffällig hoher SumUp-Gebühr – gebucht wird erst nach Korrektur oder Bestätigung (beide Ansichten des Bankimports) */
export function GebuehrHinweis({ r, onOk }: { r: Row; onOk: (gebuehr: number | null) => void }) {
  const g = gebuehrFrage(r);
  if (!g) return null;
  return <>
    <MessageStrip design="Critical" hideCloseButton>{gebuehrText(g)}</MessageStrip>
    <CheckBox text="Die Gebühr stimmt trotzdem" wrappingType="Normal" checked={r.gebuehrOk === g.gebuehr} onChange={(e) => onOk(e.target.checked ? g.gebuehr : null)} />
  </>;
}
