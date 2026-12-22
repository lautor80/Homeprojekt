import { useState } from 'react';
import { Button, MessageStrip, Text } from '@ui5/webcomponents-react';
import { CenterCard } from '../pages/AuthPages';
import { ZweiFaktorDialog } from './ZweiFaktorDialog';

/**
 * Zwei-Faktor-Pflicht über eine Rolle (22.12.2026, Administration → Rollen, Standard aus): Vor dem Weiterarbeiten richtet der
 * Benutzer die Zwei-Faktor-Anmeldung ein. Der Server lässt bis dahin nur /api/auth/… zu (Code ZWEI_FAKTOR_PFLICHT).
 */
export function ZweiFaktorPflichtSeite({ onDone, onLogout }: { onDone: () => void; onLogout: () => void }) {
  const [offen, setOffen] = useState(false);
  return (
    <CenterCard title="Zwei-Faktor-Anmeldung einrichten" subtitle="Für eine deiner Rollen ist sie Pflicht.">
      <MessageStrip hideCloseButton design="Information" style={{ marginBottom: '0.75rem' }}>
        Du brauchst eine Authenticator-App auf dem Handy (z. B. Google oder Microsoft Authenticator, 2FAS, die Passwort-App des iPhones).
      </MessageStrip>
      <Text style={{ display: 'block', marginBottom: '1rem' }}>
        Nach dem Einrichten fragt die Anmeldung zusätzlich nach dem Code aus der App. Die Notfallcodes, die am Ende angezeigt werden, bitte sicher aufbewahren.
      </Text>
      <Button design="Emphasized" style={{ width: '100%' }} onClick={() => setOffen(true)}>Jetzt einrichten</Button>
      <Button design="Transparent" style={{ width: '100%', marginTop: '0.5rem' }} onClick={onLogout}>Abmelden</Button>
      {offen && <ZweiFaktorDialog pflicht onClose={() => { setOffen(false); onDone(); }} />}
    </CenterCard>
  );
}
