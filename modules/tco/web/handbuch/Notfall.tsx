import { useEffect, useState } from 'react';
import { BusyIndicator, Button, MessageStrip, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { CenterCard } from '@core/pages/AuthPages';
import type { OeffentlichProps } from '@core/platform';
import { NichtVerfuegbar, istAbgeschaltet } from '@core/components/NichtVerfuegbar';
import { TCO } from '../util';
import { FormatText } from '../vorstand/FormatText';
import '../vorstand/vorstand.css';
import './handbuch.css';

/**
 * Öffentliche Notfallseite /notfall (Vereinshandbuch, Issue 715): Ziel des QR-Codes am Aushang. Zeigt ohne Anmeldung die
 * Kapitel mit der Sicht „öffentlich“ – Notrufnummern als große Wähltasten. Telefonnummern aus dem Mitgliederstamm stehen hier
 * nie (der Server ersetzt sie durch „über den Vorstand“); was öffentlich sein darf, steht direkt im Kapiteltext.
 */
interface Info { verein: string; kapitel: { id: number; titel: string; text: string }[] }

export function Notfall({ orgName, logo, onFertig }: OeffentlichProps) {
  const [info, setInfo] = useState<Info | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [aus, setAus] = useState(false);
  useEffect(() => {
    api.get<Info>(`${TCO}/handbuch/oeffentlich`).then(setInfo)
      .catch((e) => (istAbgeschaltet(e) ? setAus(true) : setFehler((e as Error).message)));
  }, []);

  if (aus) return <NichtVerfuegbar orgName={orgName} logo={logo} titel="Notfall" onFertig={onFertig} />;
  return (
    <CenterCard title={orgName} subtitle="Notfall auf der Anlage" logo={logo} breit>
      <div style={{ display: 'grid', gap: '0.75rem' }}>
        <div className="portal-notfall__band">
          <h2>Im Notfall zuerst</h2>
          <div className="portal-notfall__ruf">
            <a href="tel:112">112<small>Rettungsdienst, Feuerwehr</small></a>
            <a href="tel:110">110<small>Polizei</small></a>
            <a href="tel:116117">116 117<small>Ärztlicher Bereitschaftsdienst</small></a>
          </div>
        </div>
        {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
        {!info && !fehler && <BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} />}
        {info && !info.kapitel.length && <Text>Der Verein hat noch keine Hinweise für Notfälle veröffentlicht.</Text>}
        {info?.kapitel.map((k) => (
          <section key={k.id} className="portal-notfall__kapitel">
            <h3>{k.titel}</h3>
            <FormatText text={k.text} />
          </section>
        ))}
      </div>
      <Button design="Transparent" style={{ width: '100%', marginTop: '1rem' }} onClick={onFertig}>Zum Vereinsportal</Button>
    </CenterCard>
  );
}
