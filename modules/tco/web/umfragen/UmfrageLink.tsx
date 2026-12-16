import { useState } from 'react';
import { Button, MessageStrip } from '@ui5/webcomponents-react';
import { CenterCard } from '@core/pages/AuthPages';
import type { OeffentlichProps } from '@core/platform';
import { Ausfuellen } from './Ausfuellen';

/**
 * Öffentliche Seite /umfrage?k=… : Eingeladene beantworten eine Umfrage über den persönlichen Link aus der E-Mail – auch
 * ohne Portalzugang. Wer angemeldet ist, findet die Umfrage auch unter „Mein Bereich → Meine Umfragen“.
 */
export function UmfrageLink({ orgName, logo }: OeffentlichProps) {
  const [k] = useState(() => new URLSearchParams(window.location.search).get('k') ?? '');
  return (
    <CenterCard title={orgName} subtitle="Umfrage" logo={logo} breit>
      {!k ? <MessageStrip design="Negative" hideCloseButton>Der Link ist unvollständig – es fehlt der persönliche Schlüssel.</MessageStrip> : <Ausfuellen schluessel={k} />}
      <div style={{ marginTop: '1rem' }}>
        <Button design="Transparent" icon="home" onClick={() => { window.location.href = '/'; }}>Zum Portal</Button>
      </div>
    </CenterCard>
  );
}
