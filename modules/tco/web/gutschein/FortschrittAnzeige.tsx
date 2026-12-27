import { Icon, ObjectStatus } from '@ui5/webcomponents-react';
import '@ui5/webcomponents-icons/dist/accept.js';
import '@ui5/webcomponents-icons/dist/less.js';
import type { FortschrittStatus } from '../../server/gutschein/regeln';
import { dat } from '../util';
import type { Gutschein } from './typen';
import './gutscheine.css';

const FARBE: Record<FortschrittStatus, 'None' | 'Positive' | 'Negative' | 'Information' | 'Critical'> = {
  BESTELLT: 'Critical', NEU: 'None', VERSENDET: 'Information', GEZAHLT: 'Information', GESPIELT: 'Information', ABGESCHLOSSEN: 'Positive', ABGELAUFEN: 'Negative', STORNIERT: 'Negative',
};

/** Fortschritt eines Gutscheins: Status mit Balken (Anteil gespielt), darunter die Schritte „versendet“ und „gezahlt“ mit Haken */
export function FortschrittAnzeige({ g }: { g: Gutschein }) {
  const f = g.fortschritt;
  const wann = f.versendet_durch === 'VERMERK' ? `versendet am ${dat(g.versendet_am)}` : f.versendet_durch === 'PORTAL' ? 'steht dem Käufer im Portal bereit'
    : f.versendet_durch === 'EINGELOEST' ? 'einer Person gutgeschrieben, also angekommen' : 'Versand nicht vermerkt';
  const gezahlt = g.preis <= 0 ? 'kostenlos' : g.bezahlt_am ? `bezahlt am ${dat(g.bezahlt_am)}` : 'Zahlung nicht vermerkt';
  return (
    <span className="gs-fortschritt">
      <span className="gs-fortschritt__oben">
        <ObjectStatus state={FARBE[f.status]}>{f.text}</ObjectStatus>
        {f.prozent > 0 && f.status !== 'GESPIELT' && f.status !== 'ABGESCHLOSSEN' && <small>{f.prozent} % gespielt</small>}
      </span>
      <span className="gs-fortschritt__balken" aria-hidden="true"><i className={f.status === 'ABGESCHLOSSEN' ? 'fertig' : undefined} style={{ width: `${f.prozent}%` }} /></span>
      <span className="gs-fortschritt__schritte">
        <Schritt da={f.versendet} text={f.versendet ? 'versendet' : 'nicht versendet'} titel={wann} />
        <Schritt da={f.gezahlt} text={g.preis <= 0 ? 'kostenlos' : f.gezahlt ? 'gezahlt' : 'nicht gezahlt'} titel={gezahlt} />
      </span>
    </span>
  );
}

function Schritt({ da, text, titel }: { da: boolean; text: string; titel: string }) {
  return <span className={da ? 'gs-schritt gs-schritt--da' : 'gs-schritt'} title={titel}><Icon name={da ? 'accept' : 'less'} mode="Decorative" />{text}</span>;
}
